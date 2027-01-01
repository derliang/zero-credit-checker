// 學生缺曠預警單（給家長）：一頁 A4 的 Word 與 Excel。
// 不論缺課比例多少都可下載；數字一律取自引擎結果，和明細對不起來就停止輸出。
import { appealNote } from './appeal-note.js';
import { noticeSummary } from '../move-notices.js';
import { para, table, buildDocx, docHead, docSection, pageFooter } from './docx-writer.js';
import { SZ, PAGE, fitWidths } from './theme.js';
import { HEAD, LINE, MUTE, STATUS, NOTE_BG, GAUGE } from './palette.js';
import { Sheet, buildXlsx, ref } from './xlsx-writer.js';
import { MODE_LABELS, LEAVE_TYPES, COUNTED_LEAVE_TYPES, officialModeOf, ELECTIVE_NAMES, ELECTIVE_NOTE, electiveMark, actualCourseOf } from '../constants.js';
import { GAP_HEAD, LAST_ONE, periodsText, MISSING_RULE } from '../wording.js';
import { enrollmentText } from '../enrollment.js';
import { REGULATIONS, formatShortDate, taiwanDate, weekdayLabel } from './model.js';
import { weekNo } from '../weeks.js';
import { creditShare } from '../credit-share.js';
import { cleanOmit, picker } from './items.js';
import { basisDocx, basisSheets } from './basis-section.js';
import { gaugeCell } from './gauge.js';

export { periodsText };
const COUNTED_TEXT = COUNTED_LEAVE_TYPES.map((t) => LEAVE_TYPES[t]).join('、');
const STATUS_TEXT = { reached: '✕ 已達', near: '! 預警', remind: '△ 提醒', safe: '未達', no_sessions: '無上課節數' };
const RANK = { reached: 0, near: 1, remind: 2, safe: 3, no_sessions: 4 };
/** Word 第一頁放得下的表格列數（各科累計＋日期明細，日期換行算多列）；超過就把日期明細整段移到附頁 */
const WORD_FRONT_ROWS = 22;
/** Excel 第一頁縮放到一頁時，列高總和（點）超過這個值（縮得比約 85% 還小）就把日期明細移到附頁 */
const XLSX_FRONT_PT = 850;
/** 本校附註最多幾個字（太長會擠到第二頁） */
export const SCHOOL_NOTE_MAX = 100;
/** 缺曠紀錄到哪一天：預排（還沒到的日期）不算（#312） */
const recordsThrough = (result) => (result.students ?? []).flatMap((s) => (s.absences ?? []).filter((a) => !a.planned).map((a) => a.date)).sort().at(-1) ?? '';

export const cleanSchoolNote = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, SCHOOL_NOTE_MAX);
/** 第一頁以三段說明為準；多出的每一段（含本校附註）約佔兩列表格的高度 */
const noteRows = (m) => Math.max(m.schoolNote ? 2 : 0, ((m.notes?.length ?? 0) - 3) * 2);
/** 累計表下的學分一行佔一列 */
const creditRows = (m) => (m.creditLine ? 1 : 0);

const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
/** 1～99 的中文數字（十、十一、二十一）；其他回傳 null */
function cnNumber(n) {
  if (!Number.isInteger(n) || n < 1 || n > 99) return null;
  if (n < 10) return CN_DIGITS[n];
  const t = Math.floor(n / 10);
  return `${t === 1 ? '' : CN_DIGITS[t]}十${n % 10 ? CN_DIGITS[n % 10] : ''}`;
}

/** 預警門檻 {numerator, denominator} → 「四分之一」「五分之二」；無法用中文表示時寫「1/4」 */
export function fractionText(near) {
  const num = Number(near?.numerator);
  const den = Number(near?.denominator);
  const a = cnNumber(num);
  const b = cnNumber(den);
  if (a && b && num < den) return `${b}分之${a}`;
  if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return `${num}/${den}`;
  return '四分之一';
}

/** [{date, period}] → ['9/3(2,3)', '9/10(2)']（依日期、節次） */
export function dateItems(records) {
  const byDate = new Map();
  for (const r of [...records].sort((a, b) => a.date.localeCompare(b.date) || Number(a.period) - Number(b.period))) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r.period);
  }
  return [...byDate].map(([date, ps]) => `${formatShortDate(date)}(${ps.join(',')})`);
}

/** 日期明細要不要整段移到附頁（第一頁列不下時；全部日期都列出，不省略） */
export function needsAppendix(m) {
  const has = picker(m.omit);
  if (!has('detail')) return false;
  return (has('summary') ? m.subjects.length + creditRows(m) : 0) + m.detail.length > WORD_FRONT_ROWS - noteRows(m);
}

/**
 * @param {object} result computeClass 的結果
 * @param {{studentId, mode?, variant?, className?, termLabel?, homeroom?, through?, generatedAt?, schoolNote?, omit?}} opts
 *   omit：取消勾選的條項（items.js 的 slip），省略＝全部印
 *   appendix：判定依據附錄（app/basis.js），有給才在最後多一頁（#327）
 *   semester：學期起訖（data.semester），日期明細的週次用；沒給一律當第 1 週
 *   skipHeld：有科目暫停判定時不停止，改把那些科目拿掉、列在 held（只給儀表板；下載的預警單一律停止輸出）
 */
export function buildWarningSlip(result, opts) {
  const officialMode = officialModeOf(result.meta?.officialMode);
  const { studentId, mode = officialMode, variant = 'noExclusion' } = opts;
  const trial = mode !== officialMode;   // 不是學校的正式算法：只供參考
  const st = result.students.find((s) => s.student.id === studentId);
  if (!st) throw new Error('找不到這位學生');
  if (st.pendingVerify) throw new Error('缺曠驗算不一致，請先處理後再下載');
  if (st.blocked && !opts.skipHeld) throw new Error(`${st.blocked}，結果是暫定的，請先補齊課表再下載`);
  // 自訂下載可只挑幾科（opts.subjects）；沒給＝全部科目
  const pick = Array.isArray(opts.subjects) ? new Set(opts.subjects) : null;
  const mySubjects = pick ? st.subjects.filter((s) => pick.has(s.subject)) : st.subjects;
  const held = mySubjects.filter((s) => s.hold?.length);
  if (held.length && !opts.skipHeld) throw new Error(`${held.map((s) => s.subject).join('、')}暫停判定（${held[0].hold[0].message}），請先處理後再下載`);
  const excludeMajor = variant === 'majorExcluded';
  const isCounted = (a) => a.status === 'counted' && a.counted?.[mode] && !(excludeMajor && a.majorEvent);

  // 「到校都算」有沒有「使用者指定扣不扣」的事項（影響本生科目的才算）
  const pins = new Set();
  if (mode === 'broad') {
    const mine = new Set(st.subjects.map((s) => s.subject));
    for (const s of result.subjects) {
      if (!mine.has(s.subject)) continue;
      for (const x of s.sessions) for (const d of x.deductions) {
        if (typeof d.actual === 'boolean' && d.actual !== result.meta.modeRules.broad.includes(d.type)) pins.add(`${d.source ?? ''}|${d.type}|${d.label}`);
      }
    }
  }

  const omit = cleanOmit('slip', opts.omit);
  const subjects = [];
  const detail = [];
  const creditsOf = new Map(result.subjects.map((x) => [x.subject, x.credits]));   // 學分在全班科目表上
  const electiveField = (subject, reached) => {
    const kind = result.subjects.find((x) => x.subject === subject)?.elective;
    return kind ? { mark: electiveMark(kind, reached, actualCourseOf(opts.actualCourses, st.student.id, subject)) } : {};
  };
  for (const s of mySubjects) {
    if (s.hold?.length) continue;
    const m = s.modes[mode][variant];
    const records = st.absences.filter((a) => a.subject === s.subject && isCounted(a));
    if (records.length !== m.numerator) throw new Error(`${s.subject} 明細 ${records.length} 節和累計 ${m.numerator} 節不一致，已停止輸出`);
    if (!records.length) continue;
    const threshold = m.total > 0 ? Math.ceil(m.total / 3) : null;
    const level = m.total <= 0 ? 'no_sessions' : m.level;
    subjects.push({
      subject: s.subject, credits: creditsOf.get(s.subject) ?? null, total: m.total, threshold, counted: m.numerator,
      absent: m.absent, personal: m.personal, missing: m.missing,
      // 有待確認事項時「還差幾節達 0 學分」取最壞的情況（m.remaining 已是最壞值）
      left: threshold == null ? null : m.reached ? 0 : (m.remaining ?? threshold - m.numerator - 1) + 1,
      ratio: m.total > 0 ? `${((m.numerator / m.total) * 100).toFixed(1)}%` : '—',
      fraction: m.total > 0 ? m.numerator / m.total : null,
      level, status: STATUS_TEXT[level],
      ...electiveField(s.subject, m.reached),
      appeal: appealNote(opts.overturned, st.student.id, s.subject),
    });
  }
  // 日期明細一天一列：同一天同一科同一假別併一列，依週次→日期→節次（DESIGN.md §53.4）
  const byDay = new Map();
  subjects.forEach((s, order) => {
    for (const a of st.absences.filter((x) => x.subject === s.subject && isCounted(x))) {
      // 不印假別欄時，同一天同一科併成一列（不然會出現看不出差別的兩列）
      const type = omit.includes('detail.type') ? '' : a.typeLabel ?? LEAVE_TYPES[a.type] ?? a.type;
      const key = `${a.date}|${order}|${type}`;
      if (!byDay.has(key)) byDay.set(key, { date: a.date, order, subject: s.subject, credits: creditsOf.get(s.subject) ?? null, type, periods: [] });
      byDay.get(key).periods.push(a.period);
    }
  });
  for (const d of byDay.values()) {
    d.periods.sort((a, b) => Number(a) - Number(b));
    detail.push({ week: weekNo({ semester: opts.semester }, d.date), ...d, count: d.periods.length });
  }
  detail.sort((a, b) => a.date.localeCompare(b.date) || Number(a.periods[0]) - Number(b.periods[0]) || a.order - b.order);
  // 固定列出的不計入假別（病公理喪身遲），沒有紀錄也寫 0 節
  const other = new Map(['sick', 'official', 'menstrual', 'bereavement', 'wellbeing', 'late'].map((t) => [LEAVE_TYPES[t] ?? t, 0]));
  for (const a of [...st.absences, ...(st.otherRecords ?? [])]) {
    if (isCounted(a) || a.status === 'duplicate' || (pick && a.subject && !pick.has(a.subject))) continue;
    const type = `${a.planned ? '預排' : ''}${a.typeLabel ?? LEAVE_TYPES[a.type] ?? a.type}`;   // 日期未到的請假另列（#312）
    other.set(type, (other.get(type) ?? 0) + 1);
  }

  // 分子裡有暫定的缺、跨班選修／分組上課、轉入或休學：說明欄各補一句
  const pendingMissing = st.absences.filter((a) => a.pendingLeave && isCounted(a)).length;
  const electives = result.subjects.filter((s) => s.elective && subjects.some((x) => x.subject === s.subject));
  const enrolledText = enrollmentText(st.student);
  // 表上學分取自開學版課表的科目（短期補充課表期間，#320）：和畫面單科明細一樣寫明
  const opening = subjects.filter((s) => result.subjects.some((x) => x.subject === s.subject && x.creditsSource === 'opening'));
  const nearText = fractionText(result.meta?.near);
  const periodText = periodsText(result.meta?.countedPeriods);
  const say = (s) => (s.level === 'reached' ? `「${s.subject}」缺課已達全學期三分之一${s.appeal}`
    : `「${s.subject}」還差 ${s.left} 節達 0 學分`);
  // 表格照共用的科目順序；開頭那句只點名 4 科，所以照嚴重程度挑（已達在前），不會漏掉已達的
  const urgent = subjects.filter((s) => s.level === 'reached' || s.level === 'near')
    .sort((a, b) => RANK[a.level] - RANK[b.level] || (a.left ?? 0) - (b.left ?? 0));
  const headline = urgent.length ? `提醒您：貴子弟${urgent.slice(0, 4).map(say).join('；')}${urgent.length > 4 ? `；另有 ${urgent.length - 4} 科缺課也達${nearText}以上，見下表` : ''}。`
    : held.length ? `${subjects.length ? `其餘科目缺課都未達${nearText}；` : ''}${held.length} 科暫停判定，處理後才知道是否達到。`
      : subjects.length ? `貴子弟目前各科缺課都未達${nearText}，請留意出席。` : '目前沒有計入缺課的紀錄。';

  const schoolNote = cleanSchoolNote(opts.schoolNote);

  // 累計表下的學分一行（V11）：本學期全部有學分的科目，和自訂下載挑哪幾科無關
  const share = creditShare(result, st, mode, variant);
  const creditNotes = [share.held.length ? `${share.held.length} 科暫停判定，未列入` : '', share.unknown.length ? `${share.unknown.length} 科沒有學分，未計入` : ''].filter(Boolean);
  const creditLine = share.total ? `本學期 ${share.total} 學分中，已達 ${share.reachedCredits} 學分、預警 ${share.nearCredits} 學分${creditNotes.length ? `（${creditNotes.join('；')}）` : ''}。` : '';

  // 有缺課列在表上的科目若有調課待處理，預警單上寫明（不擋下載）
  const moveNotices = [...new Map(mySubjects.flatMap((s) => s.notices ?? []).map((n) => [n.key, n])).values()];

  return {
    student: { name: st.student.name ?? '', seat: st.student.seat ?? '' },
    className: opts.className ?? '', termLabel: opts.termLabel ?? '', homeroom: opts.homeroom ?? '',
    creditLine,
    through: opts.through ?? recordsThrough(result), generatedAt: opts.generatedAt ?? taiwanDate(),
    dataDates: opts.dataDates ?? '',
    mode, modeLabel: trial ? `${MODE_LABELS[mode]}（參考試算）` : MODE_LABELS[mode], trial,
    nearText, periodText,
    ...([...st.absences, ...(st.otherRecords ?? [])].some((a) => a.planned && (!pick || !a.subject || pick.has(a.subject))) ? { planned: true } : {}),
    ...(schoolNote ? { schoolNote } : {}),
    ...(omit.length ? { omit } : {}),
    held: held.map((s) => { const r = s.modes[mode][variant]; return { subject: s.subject, counted: r.numerator, absent: r.absent, personal: r.personal, missing: r.missing, reasons: s.hold }; }),
    moveNotices,
    ...(opts.appendix ? { appendix: opts.appendix } : {}),
    headline: trial ? `【參考試算，非正式判定】${headline}` : headline, subjects, detail: detail.map(({ order, ...d }) => d),
    other: [...other].map(([type, n]) => `${type} ${n} 節`).join('、'),
    notes: [
      ...mySubjects.filter((s) => s.notices?.length).map((s) => `「${s.subject}」${noticeSummary(s.notices)}；確認前節數可能再調整。`),
      `節數算法：${MODE_LABELS[mode]}${trial ? `（參考試算，非正式判定；本校正式判定依「${MODE_LABELS[officialMode]}」）` : ''}。計入${COUNTED_TEXT}，只算${periodText}${excludeMajor ? '；重大變故事假經學生事務相關會議通過者不計' : ''}${pins.size ? `；扣除事項有 ${pins.size} 筆由使用者指定扣除與否` : ''}。`,
      ...(pendingMissing ? [`上表含暫定的「缺」${pendingMissing} 節：返校日起超過一個月仍未請假才轉曠課（本校學生請假規則第十三點），完成請假後節數會減少。`] : []),
      ...(enrolledText ? [`在校期間：${enrolledText}；應出席節數與缺課只算在校期間。`] : []),
      ...(electives.length ? [`${electives.map((s) => `${s.subject}（${ELECTIVE_NAMES[s.elective]}）`).join('、')}：${ELECTIVE_NOTE}。`] : []),
      ...(opening.length ? [`${opening.map((s) => `「${s.subject}」`).join('、')}的學分（依開學版課表）。`] : []),
      `${REGULATIONS[1].title}：${REGULATIONS[1].text}`,
      '學期成績未達及格基準時：依同辦法第10條，及格基準 50～60 分者達 40 分以上、40～49 分者達 30 分以上才予補考；第11條，可申請重修。',
      ...(schoolNote ? [`本校附註：${schoolNote}`] : []),
    ],
  };
}

/** 還差幾節達 0 學分（left 就是「再缺幾節就達」）；和網頁、缺課明細表同一個說法（src/wording.js） */
export const canMiss = (s) => (s.left == null ? '—' : s.left === 0 ? '已達' : s.left === 1 ? LAST_ONE : `${s.left} 節`);

const dateText = (iso) => (iso ? formatShortDate(iso) : '—');
const metaLine = (m) => [m.termLabel, `${m.className}　${m.student.seat} 號　${m.student.name}`, m.homeroom ? `導師 ${m.homeroom}` : '', `缺曠紀錄到 ${dateText(m.through)}`, `製表 ${dateText(m.generatedAt)}`].filter(Boolean).join('　｜　');
const SUMMARY_HEAD = ['科目', '學分', '應出席節數', '1/3 門檻', '缺課節數', GAP_HEAD, '缺課比例', '狀態'];
// 預警單上已達的科目「還差幾節達 0 學分」寫「—」（狀態欄已寫已達，不重複）；網頁與缺課明細表照 canMiss
const slipCanMiss = (s) => (s.level === 'reached' ? '—' : canMiss(s));
const summaryRow = (s) => [`${s.mark ? `${s.subject}（${s.mark}）` : s.subject}${s.appeal ?? ''}`, s.credits ?? '—', s.total, s.threshold ?? '—', s.counted, slipCanMiss(s), s.ratio, s.status];
/** 狀態格的色（只有狀態格上色，其他格不上底色）：已達紅、預警橘、提醒黃、其他不上色 */
const STATUS_TONE = { reached: STATUS.reached, near: STATUS.near, remind: STATUS.remind };
const XLSX_TONE = { reached: 'bad', near: 'warn', remind: 'warn' };
/**
 * Word 版面密度：第一頁表格列數多時縮字級與行距，維持第一頁 A4 放得下。
 */
export function warningDensity(m) {
  const has = picker(m.omit);
  const rows = (has('summary') ? m.subjects.length + creditRows(m) : 0) + (!has('detail') || needsAppendix(m) ? 0 : m.detail.length);
  if (rows > 18 - noteRows(m)) return { rows, tight: true, sz: SZ.note, line: 228, margin: PAGE.denseMargin };
  return { rows, tight: false, margin: PAGE.margin };
}

const DETAIL_HEAD = ['週次', '日期', '節次', '科目', '學分', '假別', '節數'];
const DETAIL_WIDTHS = [800, 1500, 1500, 2400, 900, 1700, 900];
// 各欄在 items.js 的代碼；null＝固定印出
const SUMMARY_KEYS = [null, 'credits', 'total', 'threshold', 'counted', 'left', 'ratio', 'status'];
const DETAIL_KEYS = [null, null, null, null, 'credits', 'type', 'count'];
/** 12/7（一） */
const dayText = (iso) => `${formatShortDate(iso)}（${weekdayLabel(iso)}）`;
const detailCells = (d) => [d.week, dayText(d.date), d.periods.join('、'), d.subject, d.credits ?? '—', d.type, d.count];
/** 小節序號「一、二、三」固定是累計、明細、說明；有段落被取消時，後面的往前遞補 */
const sectionTitle = (has, i, title) => `${['一', '二', '三'][i - ['summary', 'detail'].slice(0, i).filter((k) => !has(k)).length]}、${title}`;
const SUMMARY_WIDTHS = [1150, 600, 1300, 950, 900, 1750, 2150, 970];
/** 只留勾選的欄 */
const pickCols = (cells, keys, table, has) => cells.filter((_, i) => keys[i] == null || has(`${table}.${keys[i]}`));
/** Word 日期明細：一天一列；同一週的週次欄直向合併，週與週之間畫線（DESIGN.md §53.4） */
function detailRows(m, head, has = picker(m.omit)) {
  const week = (i) => m.detail[i]?.week;
  return [head(DETAIL_HEAD), ...m.detail.map((d, i) => {
    const first = i === 0 || week(i - 1) !== d.week;
    const keepNext = week(i + 1) === d.week;   // 同一週不拆在兩頁
    const merged = !first || keepNext;
    const rule = first && i ? { borderTop: MUTE } : {};
    return detailCells(d).map((v, k) => ({
      content: k === 0 && !first ? '' : String(v), align: k === 3 ? 'left' : 'center', keepNext, ...rule,
      ...(k === 0 && merged ? { vMerge: first ? 'restart' : 'continue' } : {}),
    }));
  })].map((row) => pickCols(row, DETAIL_KEYS, 'detail', has));
}

const APPENDIX_NOTE = '缺曠日期明細較多，全部列在附頁。';
const APPENDIX_TITLE = '缺曠日期明細（附頁）';
const APPENDIX_TITLE_MORE = '缺曠日期明細（附頁，續）';
// 附頁排兩欄（使用者 2027-01-01）：各欄寬（週次、日期、節次、科目、學分、假別、節數）與一頁每欄放得下幾行
const APPENDIX_WIDTHS = [450, 1180, 860, 1200, 450, 450, 450];   // Word，twips（9pt，一個全形字 180）
const APPENDIX_GAP = 120;
const APPENDIX_PAD = 40;   // 儲存格左右內距：欄窄，省一點才不會讓日期、科目折行
const APPENDIX_LINES = 30;   // 每列另有內距與框線，抓滿會掉一兩列到下一頁
const APPENDIX_XLSX_WIDTHS = [4.5, 12.5, 8, 13.5, 4.5, 5.5, 4.5];   // 日期、6 字科目一行放得下
const APPENDIX_XLSX_GAP = 1.5;
const APPENDIX_XLSX_PT = 780;   // 直向縮成一頁寬後，一頁資料列高加總的上限（點）

/** 一段文字約幾個全形字寬 */
const units = (v) => [...String(v)].reduce((n, c) => n + (c.codePointAt(0) > 0x2e7f ? 1 : 0.55), 0);
/** 這一列明細約佔幾行（看最會換行的那一格）；capacity[k]＝第 k 個印出的欄一行放幾個全形字 */
const linesOf = (fields, capacity) => (d) => { const cells = detailCells(d); return Math.max(1, ...fields.map((f, k) => Math.ceil(units(cells[f]) / capacity[k]))); };

/**
 * 明細分頁排兩欄：由上到下排左欄、再排右欄，一頁排滿換下一頁；最後一頁左右均分。
 * 左右同一列的高度取比較高的那一邊。回傳每頁 [左欄, 右欄]。
 */
export function twoColumnPages(items, lines, budget) {
  const pages = [];
  for (let at = 0; at < items.length;) {
    const height = (k) => { let h = 0; for (let i = 0; i < k; i++) h += Math.max(lines(items[at + i]), at + k + i < items.length ? lines(items[at + k + i]) : 0); return h; };
    let k = Math.ceil((items.length - at) / 2);
    while (k > 1 && height(k) > budget) k--;
    pages.push([items.slice(at, at + k), items.slice(at + k, at + 2 * k)]);
    at += 2 * k;
  }
  return pages;
}

/** Word 附頁：每頁一張「左欄｜空隙｜右欄」的表 */
function appendixDocx(m, head, width) {
  const has = picker(m.omit);
  const fields = pickCols(DETAIL_KEYS.map((_, i) => i), DETAIL_KEYS, 'detail', has);
  const side = Math.floor((width - APPENDIX_GAP) / 2);
  const widths = fitWidths(pickCols(APPENDIX_WIDTHS, DETAIL_KEYS, 'detail', has), side);
  const gap = { content: '', borders: { top: { val: 'nil' }, bottom: { val: 'nil' } } };
  const blank = widths.map(() => ({ content: '', borders: { left: { val: 'nil' }, right: { val: 'nil' }, bottom: { val: 'nil' } } }));
  const block = (detail) => detailRows({ ...m, detail }, head, has).map((row) => row.map((c) => ({ ...c, keepNext: false, sz: SZ.note, line: 240 })));
  const pages = twoColumnPages(m.detail, linesOf(fields, widths.map((w) => (w - APPENDIX_PAD * 2) / (SZ.note * 10))), APPENDIX_LINES);
  return pages.flatMap(([left, right], n) => {
    const other = block(right);
    return [
      para(n ? APPENDIX_TITLE_MORE : APPENDIX_TITLE, { b: true, sz: SZ.head, after: 40, pageBreakBefore: true }),
      para(metaLine(m), { sz: SZ.note, after: 120, border: LINE }),
      table(block(left).map((row, i) => [...row, gap, ...(other[i] ?? blank)]), [...widths, width - side * 2, ...widths], { headerRows: 1, sz: SZ.note, padV: 20, padH: APPENDIX_PAD, borderColor: LINE }),
    ];
  });
}

/** Excel 附頁（獨立工作表）：左右兩欄，照頁插分頁線，每頁重印標題列 */
function appendixSheet(m) {
  const has = picker(m.omit);
  const fields = pickCols(DETAIL_KEYS.map((_, i) => i), DETAIL_KEYS, 'detail', has);
  const n = fields.length;
  const widths = fields.map((f) => APPENDIX_XLSX_WIDTHS[f]);
  const all = [...widths, APPENDIX_XLSX_GAP, ...widths];
  const sh = new Sheet('日期明細附頁');
  all.forEach((w, i) => sh.width(i + 1, w));
  sh.merge(1, 1, 1, all.length, { v: APPENDIX_TITLE, s: 'title' });
  sh.height(1, 24);
  sh.merge(2, 1, 2, all.length, { v: metaLine(m), s: 'note' });
  const starts = [1, n + 2];
  for (const start of starts) fields.forEach((f, k) => sh.set(3, start + k, { v: DETAIL_HEAD[f], s: 'th' }));
  const breaks = [];
  let r = 4;
  const lines = linesOf(fields, widths.map((w) => (w - 1) / 2));
  const pt = (d) => (d ? lines(d) * 16 + 6 : 0);   // 列高自己給，分頁才和實際一致
  twoColumnPages(m.detail, pt, APPENDIX_XLSX_PT).forEach((page, p) => {
    if (p) breaks.push(r);
    page[0].forEach((first, i) => {
      sh.height(r, Math.max(pt(first), pt(page[1][i])));
      page.forEach((list, side) => {
        const d = list[i];
        if (!d) return;
        const values = detailCells(d);
        fields.forEach((f, k) => {
          sh.set(r, starts[side] + k, { v: values[f], s: f === 3 ? 'td' : 'tdc' });
          if (i && d.week !== list[i - 1].week) sh.get(r, starts[side] + k).weekTop = true;
        });
      });
      r++;
    });
  });
  sh.printTitleRows = [3, 3];
  sh.layout();
  sh.landscape = false;   // 兩欄總寬只比直向多一點，直向縮到一頁寬
  sh.rowBreaks = breaks;   // 分頁跟著左右兩欄走，不用依列高估的那一套
  return sh;
}

export function renderWarningDocx(m) {
  const has = picker(m.omit);
  const d = warningDensity(m);
  const appendix = needsAppendix(m);
  const summaryWidths = () => pickCols(SUMMARY_WIDTHS, SUMMARY_KEYS, 'summary', has);
  const detailWidths = () => pickCols(DETAIL_WIDTHS, DETAIL_KEYS, 'detail', has);
  const section = (i, title) => docSection(sectionTitle(has, i, title));
  const { tight } = d;
  const fit = (rows) => rows.map((r) => r.map((c) => ({ ...(typeof c === 'object' ? c : { content: c }), line: d.line ?? 228, ...(tight ? { sz: d.sz } : {}) })));
  const width = 11906 - d.margin * 2;
  const head = (row) => row.map((content) => ({ content, fill: HEAD, b: true, align: 'center', sz: SZ.dense }));
  const whoLine = `${m.className}　${m.student.seat} 號　${m.student.name}${m.homeroom ? `　　導師 ${m.homeroom}` : ''}`;
  const body = [
    docHead({ org: m.termLabel, title: '學生缺曠預警單', who: whoLine, status: [`缺曠紀錄到 ${dateText(m.through)}`, `製表 ${dateText(m.generatedAt)}`, m.dataDates ? `資料更新：${m.dataDates}` : ''].filter(Boolean).join('　｜　') }),
    // 提醒句可以不印，但參考試算一定要寫明
    has('headline') ? para(m.headline, { b: true, sz: SZ.head, after: 80, shade: HEAD }) : m.trial ? para('【參考試算，非正式判定】', { b: true, sz: SZ.head, after: 80, shade: HEAD }) : '',
  ];
  if (m.subjects.length && has('summary')) {
    const widths = fitWidths(summaryWidths(), width);
    const ratioAt = pickCols(SUMMARY_KEYS, SUMMARY_KEYS, 'summary', has).indexOf('ratio');
    const cells = (s) => summaryRow(s).map((v, i) => (i === 6 && s.fraction != null && ratioAt >= 0
      ? gaugeCell(s, widths[ratioAt])
      : { content: String(v), align: i ? 'center' : 'left', ...(i === 7 && STATUS_TONE[s.level] ? { fill: STATUS_TONE[s.level].bg, color: STATUS_TONE[s.level].text, b: true } : {}) }));
    body.push(
      section(0, '各科累計（只列有計入缺曠的科目）'),
      table(fit([head(SUMMARY_HEAD), ...m.subjects.map(cells)].map((row) => pickCols(row, SUMMARY_KEYS, 'summary', has))),
        widths, { headerRows: 1, padV: tight ? 0 : 20, borderColor: LINE }),
    );
    if (m.creditLine && has('summary.credits')) body.push(para(m.creditLine, { b: true, sz: tight ? d.sz : SZ.dense, before: 40, after: 40 }));
  }
  if (m.subjects.length && has('detail')) {
    body.push(
      section(1, '缺曠日期明細'),
      appendix ? para(APPENDIX_NOTE) : table(fit(detailRows(m, head)), fitWidths(detailWidths(), width), { headerRows: 1, sz: tight ? d.sz : SZ.dense, padV: 0, borderColor: LINE }),
    );
  }
  if (m.other && has('other')) body.push(para(`另有未列入上表的紀錄（假別不計入、${m.periodText ?? '計入節次'}以外、該節沒課或該日不上課${m.planned ? '，以及日期未到的預排請假' : ''}）：${m.other}。`, { sz: SZ.note, before: 60, after: 60, shade: NOTE_BG }));
  if (has('notes')) body.push(section(2, '說明'), ...m.notes.map((n) => para(n, { sz: SZ.note, after: 20, line: 240 })));
  if (appendix) body.push(...appendixDocx(m, head, width));
  body.push(...basisDocx(m.appendix, width));
  return buildDocx({ body, footer: pageFooter(`${m.className}　${m.student.seat} 號　${m.student.name}`, width), margins: { top: d.margin, bottom: d.margin, left: d.margin, right: d.margin }, title: '學生缺曠預警單' });
}

export function renderWarningXlsx(m) {
  // 先試全部放第一頁；列高太高（縮放後字會太小）才把日期明細移到附頁
  let sheets = warningSheets(m, false);
  if (m.detail.length && picker(m.omit)('detail') && heightOf(sheets[0]) > XLSX_FRONT_PT) sheets = warningSheets(m, true);
  return buildXlsx([...sheets, ...basisSheets(m.appendix)], { title: '學生缺曠預警單' });
}

const heightOf = (sh) => { let h = 0; for (let r = 1; r <= Math.max(...sh.cells.keys()); r++) h += sh.heights[r] ?? 16.5; return h; };

function warningSheets(m, appendix) {
  const has = picker(m.omit);
  const sh = new Sheet('缺曠預警單');
  sh.onePage = true;   // 第一頁整張縮放成一頁 A4；附頁另一張表
  // 欄寬合計約等於直向 A4 可印寬度，列印不用再縮小
  const ALL = [11, 5, 9, 12, 11, 12, 12, 12];
  const cols = has('summary') ? pickCols(SUMMARY_KEYS.map((_, i) => i), SUMMARY_KEYS, 'summary', has) : ALL.map((_, i) => i);
  // 整張表共用欄：累計表欄數少時補足日期明細需要的欄；累計表欄比明細多時，多的併給「日期」
  const fields = pickCols(DETAIL_KEYS.map((_, i) => i), DETAIL_KEYS, 'detail', has);
  const N = Math.max(cols.length, fields.length);
  const WIDTHS = Array.from({ length: N }, (_, i) => (i < cols.length ? ALL[cols[i]] : 12));
  const dateSpan = 1 + N - fields.length;
  const dateWide = () => WIDTHS.slice(1, 1 + dateSpan).reduce((a, w) => a + w, 0);
  if (dateWide() < 12) WIDTHS[1] += 12 - dateWide();
  // 拿掉欄之後空出來的寬度給日期欄，整張仍是一頁寬
  WIDTHS[1] += Math.max(0, ALL.reduce((a, w) => a + w, 0) - WIDTHS.reduce((a, w) => a + w, 0));
  WIDTHS.forEach((w, i) => sh.width(i + 1, w));
  let r = 1;
  // 沒指定高度的列由 layout() 依內容估列高，換行的日期才不會上下被切掉（#82）
  const full = (text, style = 'note', height) => { sh.merge(r, 1, r, N, { v: text, s: style }); if (height) sh.height(r, height); r++; };
  /** 第 k 個明細欄從哪一欄開始（日期佔 dateSpan 欄） */
  const colOf = (k) => (k < 2 ? k + 1 : k + dateSpan);
  const detailTable = () => {
    const line = (values, styleOf) => {
      values.forEach((v, k) => {
        if (k === 1 && dateSpan > 1) sh.merge(r, 2, r, 1 + dateSpan, { v, s: styleOf(k) });
        else sh.set(r, colOf(k), { v, s: styleOf(k) });
      });
      r++;
    };
    line(fields.map((i) => DETAIL_HEAD[i]), () => 'th');
    m.detail.forEach((d, n) => {
      const values = detailCells(d);
      line(fields.map((i) => values[i]), (k) => (fields[k] === 3 ? 'td' : 'tdc'));
      // 週次每格都寫（排序、篩選要用，不合併），換週那一列上框畫粗線
      if (n && d.week !== m.detail[n - 1].week) sh.weekRule(r - 1, N);
    });
  };
  const section = (i, title) => full(sectionTitle(has, i, title), 'section');
  full('學生缺曠預警單', 'title', 24);
  full(metaLine(m), 'note');
  if (m.dataDates) full(`資料更新：${m.dataDates}`, 'note');
  if (has('headline')) full(m.headline, 'lead');
  else if (m.trial) full('【參考試算，非正式判定】', 'lead');
  if (m.subjects.length && has('summary')) {
    section(0, '各科累計（只列有計入缺曠的科目）');
    sh.row(r++, cols.map((i) => SUMMARY_HEAD[i]), 'th');
    const ratioCol = cols.indexOf(6) + 1;
    const bars = [];
    for (const s of m.subjects) {
      const row = summaryRow(s);
      sh.row(r, cols.map((i) => (i === 6 && s.fraction != null ? { v: s.fraction, s: 'pct' } : { v: row[i], s: i ? 'tdc' : 'td' })));
      if (XLSX_TONE[s.level] && cols.includes(7)) sh.set(r, cols.indexOf(7) + 1, { v: s.status, s: XLSX_TONE[s.level] });
      if (ratioCol && s.fraction != null) bars.push(ref(r, ratioCol));
      r++;
    }
    sh.dataBar(bars.join(' '), GAUGE.fill);   // 數字印在條上，一律用淺灰才讀得到；已達看狀態欄
    if (m.creditLine && has('summary.credits')) full(m.creditLine, 'lead');
    r++;
  }
  if (m.subjects.length && has('detail')) {
    section(1, '缺曠日期明細');
    if (appendix) full(APPENDIX_NOTE);
    else detailTable();
  }
  r++;
  if (m.other && has('other')) {
    full(`另有未列入上表的紀錄（假別不計入、${m.periodText ?? '計入節次'}以外、該節沒課或該日不上課${m.planned ? '，以及日期未到的預排請假' : ''}）：${m.other}。`);
    r++;
  }
  if (has('notes')) {
    section(2, '說明');
    for (const n of m.notes) full(n);
  }
  sh.layout();
  return appendix ? [sh, appendixSheet(m)] : [sh];
}
