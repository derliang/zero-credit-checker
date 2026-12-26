// 學生缺曠預警單（給家長）：一頁 A4 的 Word 與 Excel。
// 不論缺課比例多少都可下載；數字一律取自引擎結果，和明細對不起來就停止輸出。
import { para, table, buildDocx } from './docx-writer.js';
import { Sheet, buildXlsx } from './xlsx-writer.js';
import { MODE_LABELS, LEAVE_TYPES, COUNTED_LEAVE_TYPES, officialModeOf, ELECTIVE_NAMES, ELECTIVE_NOTE } from '../constants.js';
import { enrollmentText } from '../enrollment.js';
import { REGULATIONS, formatShortDate, taiwanDate } from './model.js';

const COUNTED_TEXT = COUNTED_LEAVE_TYPES.map((t) => LEAVE_TYPES[t]).join('、');
const STATUS_TEXT = { reached: '✕ 已達', near: '! 預警', remind: '△ 提醒', safe: '注意', no_sessions: '無上課節數' };
const RANK = { reached: 0, near: 1, remind: 2, safe: 3, no_sessions: 4 };
/** Word 第一頁放得下的表格列數（各科累計＋日期明細，日期換行算多列）；超過就把日期明細整段移到附頁 */
const WORD_FRONT_ROWS = 34;
/** Excel 第一頁縮放到一頁時，列高總和（點）超過這個值（縮得比約 85% 還小）就把日期明細移到附頁 */
const XLSX_FRONT_PT = 880;
const LINE_UNITS = 62;   // 日期欄一行約可放的半形字數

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

/** 計入節次 → 「第 1～7 節」（連續數字）或「第 1、2、4 節」「第 1～7、午休 節」 */
export function periodsText(periods) {
  const list = [...new Set((periods ?? []).map((p) => String(p).trim()).filter(Boolean))];
  if (!list.length) return '第 1～7 節';
  const nums = list.filter((p) => /^\d+$/.test(p)).map(Number).sort((x, y) => x - y);
  const others = list.filter((p) => !/^\d+$/.test(p));
  const runs = [];
  for (const n of nums) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  const parts = [
    ...runs.flatMap(([a, b]) => (b - a >= 2 ? [`${a}～${b}`] : a === b ? [String(a)] : [String(a), String(b)])),
    ...others,
  ];
  return `第 ${parts.join('、')} 節`;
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

const linesOf = (items) => Math.max(1, Math.ceil(items.join('、').length / LINE_UNITS));

/** 日期明細要不要整段移到附頁（第一頁列不下時；全部日期都列出，不省略） */
export function needsAppendix(m) {
  return m.subjects.length + m.detail.reduce((n, d) => n + linesOf([d.dates]), 0) > WORD_FRONT_ROWS;
}

/**
 * @param {object} result computeClass 的結果
 * @param {{studentId, mode?, variant?, className?, termLabel?, homeroom?, through?, generatedAt?}} opts
 *   skipHeld：有科目暫停判定時不停止，改把那些科目拿掉、列在 held（只給儀表板；下載的預警單一律停止輸出）
 */
export function buildWarningSlip(result, opts) {
  const officialMode = officialModeOf(result.meta?.officialMode);
  const { studentId, mode = officialMode, variant = 'noExclusion' } = opts;
  const trial = mode !== officialMode;   // 不是學校的正式算法：只供參考
  const st = result.students.find((s) => s.student.id === studentId);
  if (!st) throw new Error('找不到這位學生');
  if (st.pendingVerify) throw new Error('缺曠驗算不一致，請先處理後再下載');
  const held = st.subjects.filter((s) => s.hold?.length);
  if (held.length && !opts.skipHeld) throw new Error(`${held.map((s) => s.subject).join('、')}暫停判定（${held[0].hold[0].message}），請先處理後再下載`);
  const excludeMajor = variant === 'majorExcluded';
  const isCounted = (a) => a.status === 'counted' && a.counted?.[mode] && !(excludeMajor && a.majorEvent);

  // 「只算授課」有沒有「使用者指定扣不扣」的事項（影響本生科目的才算）
  const pins = new Set();
  if (mode === 'narrow') {
    const mine = new Set(st.subjects.map((s) => s.subject));
    for (const s of result.subjects) {
      if (!mine.has(s.subject)) continue;
      for (const x of s.sessions) for (const d of x.deductions) {
        if (typeof d.actual === 'boolean' && d.actual !== result.meta.modeRules.narrow.includes(d.type)) pins.add(`${d.source ?? ''}|${d.type}|${d.label}`);
      }
    }
  }

  const subjects = [];
  const detail = [];
  for (const s of st.subjects) {
    if (s.hold?.length) continue;
    const m = s.modes[mode][variant];
    const records = st.absences.filter((a) => a.subject === s.subject && isCounted(a));
    if (records.length !== m.numerator) throw new Error(`${s.subject} 明細 ${records.length} 節和累計 ${m.numerator} 節不一致，已停止輸出`);
    if (!records.length) continue;
    const threshold = m.total > 0 ? Math.ceil(m.total / 3) : null;
    const level = m.total <= 0 ? 'no_sessions' : m.level;
    subjects.push({
      subject: s.subject, total: m.total, threshold, counted: m.numerator,
      left: threshold == null ? null : Math.max(0, threshold - m.numerator),
      ratio: m.total > 0 ? `${((m.numerator / m.total) * 100).toFixed(1)}%` : '—',
      level, status: STATUS_TEXT[level],
    });
  }
  subjects.sort((a, b) => RANK[a.level] - RANK[b.level] || (a.left ?? 0) - (b.left ?? 0));
  for (const s of subjects) {
    const mine = st.absences.filter((a) => a.subject === s.subject && isCounted(a));
    for (const type of [...new Set(mine.map((a) => a.typeLabel ?? LEAVE_TYPES[a.type] ?? a.type))]) {
      const rs = mine.filter((a) => (a.typeLabel ?? LEAVE_TYPES[a.type] ?? a.type) === type);
      detail.push({ subject: s.subject, type, count: rs.length, items: dateItems(rs) });
    }
  }
  const other = new Map();
  for (const a of [...st.absences, ...(st.otherRecords ?? [])]) {
    if (isCounted(a) || a.status === 'duplicate') continue;
    const type = a.typeLabel ?? LEAVE_TYPES[a.type] ?? a.type;
    other.set(type, (other.get(type) ?? 0) + 1);
  }

  // 分子裡有暫定的缺、跨班選修／分組上課、轉入或休學：說明欄各補一句
  const pendingMissing = st.absences.filter((a) => a.pendingLeave && isCounted(a)).length;
  const electives = result.subjects.filter((s) => s.elective && subjects.some((x) => x.subject === s.subject));
  const enrolledText = enrollmentText(st.student);
  const nearText = fractionText(result.meta?.near);
  const periodText = periodsText(result.meta?.countedPeriods);
  const say = (s) => (s.level === 'reached' ? `「${s.subject}」缺課已達全學期三分之一`
    : `「${s.subject}」還能再缺 ${canMiss(s)} 節，超過就達三分之一`);
  const urgent = subjects.filter((s) => s.level === 'reached' || s.level === 'near');
  const headline = urgent.length ? `提醒您：貴子弟${urgent.slice(0, 4).map(say).join('；')}${urgent.length > 4 ? `；另有 ${urgent.length - 4} 科缺課也達${nearText}以上，見下表` : ''}。`
    : held.length ? `${subjects.length ? `其餘科目缺課都未達${nearText}；` : ''}${held.length} 科暫停判定，處理後才知道是否達到。`
      : subjects.length ? `貴子弟目前各科缺課都未達${nearText}，請留意出席。` : '目前沒有計入缺課的紀錄。';

  return {
    student: { name: st.student.name ?? '', seat: st.student.seat ?? '' },
    className: opts.className ?? '', termLabel: opts.termLabel ?? '', homeroom: opts.homeroom ?? '',
    through: opts.through ?? '', generatedAt: opts.generatedAt ?? taiwanDate(),
    dataDates: opts.dataDates ?? '',
    mode, modeLabel: trial ? `${MODE_LABELS[mode]}（參考試算）` : MODE_LABELS[mode], trial,
    nearText, periodText,
    held: held.map((s) => ({ subject: s.subject, counted: s.modes[mode][variant].numerator, reasons: s.hold })),
    headline: trial ? `【參考試算，非正式判定】${headline}` : headline, subjects, detail: detail.map((d) => ({ ...d, dates: d.items.join('、') })),
    other: [...other].map(([type, n]) => `${type} ${n} 節`).join('、'),
    notes: [
      `節數算法：${MODE_LABELS[mode]}${trial ? `（參考試算，非正式判定；本校正式判定依「${MODE_LABELS[officialMode]}」）` : ''}。計入${COUNTED_TEXT}，只算${periodText}${excludeMajor ? '；重大變故事假不計' : ''}${pins.size ? `；扣除事項有 ${pins.size} 筆由使用者指定扣除與否` : ''}。`,
      ...(pendingMissing ? [`上表含暫定的「缺」${pendingMissing} 節：返校日起超過一個月仍未請假才轉曠課（本校學生請假規則第十三點），完成請假後節數會減少。`] : []),
      ...(enrolledText ? [`在校期間：${enrolledText}；總節數與缺課只算在校期間。`] : []),
      ...(electives.length ? [`${electives.map((s) => `${s.subject}（${ELECTIVE_NAMES[s.elective]}）`).join('、')}：${ELECTIVE_NOTE}。`] : []),
      `${REGULATIONS[1].title}：${REGULATIONS[1].text}`,
      '學期成績未達及格基準時：依同辦法第10條，及格基準 50～60 分者達 40 分以上、40～49 分者達 30 分以上才予補考；第11條，可申請重修。',
    ],
  };
}

/** 還能再缺幾節仍不達標（left 是「再缺幾節就達」）；和網頁、證據報告同一個說法 */
export const canMiss = (s) => (s.left == null ? '—' : s.left === 0 ? '已達' : s.left - 1);

const dateText = (iso) => (iso ? formatShortDate(iso) : '—');
const metaLine = (m) => [m.termLabel, `${m.className}　${m.student.seat} 號　${m.student.name}`, `缺曠紀錄到 ${dateText(m.through)}`, `製表 ${dateText(m.generatedAt)}`].filter(Boolean).join('　｜　');
const SUMMARY_HEAD = ['科目', '學期總節數', '1/3 門檻', '已累計', '還能再缺', '缺課比例', '狀態'];
const summaryRow = (s) => [s.subject, s.total, s.threshold ?? '—', s.counted, canMiss(s), s.ratio, s.status];
const FILL = { reached: 'F9E5E2', near: 'FBF1DC', remind: 'FDF8EC' };
const slipLines = (m) => [
  '家長回條（請於　　月　　日前交回導師）',
  `${m.className}　${m.student.seat} 號　${m.student.name}　本人已知悉上述缺曠情形。`,
  '家長簽名：______________　聯絡電話：______________　日期：______________',
  '意見：______________________________________________________',
  `導師：${m.homeroom || '______________'}　聯絡方式：______________`,
];

/**
 * Word 版面密度：第一頁表格列數多時（日期換行算多列）縮字級與行距，維持第一頁 A4 放得下。
 */
export function warningDensity(m) {
  const rows = m.subjects.length + (needsAppendix(m) ? 0 : m.detail.reduce((n, d) => n + linesOf([d.dates]), 0));
  if (rows > 20) return { rows, tight: true, sz: 13, line: 200, margin: 560, small: 16, gap: 1 };
  return { rows, tight: false, margin: 560, small: 16, gap: 1 };
}

const DETAIL_HEAD = ['科目', '假別', '日期（節次）', '節數'];
const DETAIL_WIDTHS = [1700, 800, 6300, 800];
const detailRows = (m, head) => [head(DETAIL_HEAD), ...m.detail.map((d) => [d.subject, d.type, d.dates, { content: String(d.count), align: 'center' }])];
const APPENDIX_NOTE = '缺曠日期明細（括號為節次）較多，全部列在附頁。';
const APPENDIX_TITLE = '缺曠日期明細（附頁）';

export function renderWarningDocx(m) {
  const d = warningDensity(m);
  const appendix = needsAppendix(m);
  const { tight } = d;
  const fit = (rows) => (tight ? rows.map((r) => r.map((c) => ({ ...(typeof c === 'object' ? c : { content: c }), line: d.line, sz: d.sz }))) : rows);
  const sp = (n) => Math.round(n * d.gap);
  const head = (row) => row.map((content) => ({ content, fill: 'EEEEEE', b: true, align: 'center' }));
  const body = [
    para('學生缺曠預警單', { align: 'center', b: true, sz: 32, after: sp(40) }),
    para(metaLine(m), { align: 'center', sz: 18, after: sp(m.dataDates ? 20 : 80) }),
    ...(m.dataDates ? [para(`資料更新：${m.dataDates}`, { align: 'center', sz: 16, after: sp(80) })] : []),
    para(m.headline, { b: true, sz: 22, after: sp(120), shade: 'EEEEEE' }),
  ];
  if (m.subjects.length) {
    body.push(
      para('一、各科累計（只列有計入缺曠的科目）', { b: true, sz: 20, after: sp(40) }),
      table(fit([head(SUMMARY_HEAD), ...m.subjects.map((s) => summaryRow(s).map((v, i) => ({ content: String(v), align: i ? 'center' : 'left', fill: FILL[s.level] })))]),
        [2400, 1300, 1100, 1000, 1100, 1200, 1500], { headerRows: 1, sz: 17, padV: tight ? 0 : 10, borderColor: '666666' }),
      para('二、缺曠日期明細（括號為節次）', { b: true, sz: 20, before: sp(120), after: sp(40) }),
      appendix ? para(APPENDIX_NOTE, { sz: 18, after: sp(40) }) : table(fit(detailRows(m, head)), DETAIL_WIDTHS, { headerRows: 1, sz: 16, padV: tight ? 0 : 10, borderColor: '666666' }),
    );
  }
  if (m.other) body.push(para(`另有未列入上表的紀錄（假別不計入、${m.periodText ?? '計入節次'}以外、該節沒課或該日已扣除）：${m.other}。`, { sz: 17, before: sp(60), after: sp(40) }));
  body.push(para('三、說明', { b: true, sz: 20, before: sp(120), after: sp(40) }), ...m.notes.map((n) => para(n, { sz: d.small, after: sp(10), line: d.gap < 1 ? 220 : 240 })));
  const [title, ...rest] = slipLines(m);
  body.push(para(`－－－－－－－－－－－－－－－－－－－－－－－－－－－－－－`, { sz: 16, before: sp(120), after: sp(40), align: 'center' }),
    para(title, { b: true, sz: 20, after: sp(40) }), ...rest.map((t) => para(t, { sz: 18, after: sp(20), ...(d.gap < 1 ? { line: 260 } : {}) })));
  if (appendix) {
    body.push(
      para(APPENDIX_TITLE, { align: 'center', b: true, sz: 28, after: 60, pageBreakBefore: true }),
      para(metaLine(m), { align: 'center', sz: 18, after: 120 }),
      table(detailRows(m, head), DETAIL_WIDTHS, { headerRows: 1, sz: 18, padV: 20, borderColor: '666666' }),
    );
  }
  return buildDocx({ body, margins: { top: d.margin, bottom: d.margin, left: 800, right: 800 }, title: '學生缺曠預警單' });
}

export function renderWarningXlsx(m) {
  // 先試全部放第一頁；列高太高（縮放後字會太小）才把日期明細移到附頁
  let sh = warningSheet(m, false);
  if (m.detail.length && heightOf(sh) > XLSX_FRONT_PT) sh = warningSheet(m, true);
  return buildXlsx([sh], { title: '學生缺曠預警單' });
}

const heightOf = (sh) => { let h = 0; for (let r = 1; r <= Math.max(...sh.cells.keys()); r++) h += sh.heights[r] ?? 16.5; return h; };

function warningSheet(m, appendix) {
  const sh = new Sheet('缺曠預警單');
  sh.onePage = !appendix;   // 只有一頁時整張縮放成一頁 A4；有附頁時照頁寬、分頁
  // 欄寬合計約等於直向 A4 可印寬度，列印不用再縮小
  [16, 13, 14, 12, 13, 13, 14].forEach((w, i) => sh.width(i + 1, w));
  let r = 1;
  // 沒指定高度的列由 layout() 依內容估列高，換行的日期才不會上下被切掉（#82）
  const full = (text, style = 'note', height) => { sh.merge(r, 1, r, 7, { v: text, s: style }); if (height) sh.height(r, height); r++; };
  const detailTable = () => {
    sh.row(r, DETAIL_HEAD.slice(0, 3), 'th'); sh.merge(r, 3, r, 6); sh.set(r, 7, { v: DETAIL_HEAD[3], s: 'th' }); r++;
    for (const d of m.detail) {
      sh.row(r, [d.subject, d.type], 'td');
      sh.merge(r, 3, r, 6, { v: d.dates, s: 'td' });
      sh.set(r, 7, { v: d.count, s: 'td' });
      r++;
    }
  };
  full('學生缺曠預警單', 'title', 24);
  full(metaLine(m), 'note');
  if (m.dataDates) full(`資料更新：${m.dataDates}`, 'note');
  full(m.headline, 'lead');
  if (m.subjects.length) {
    sh.row(r++, SUMMARY_HEAD, 'th');
    for (const s of m.subjects) sh.row(r++, summaryRow(s), 'td');
    r++;
    if (appendix) full(APPENDIX_NOTE);
    else detailTable();
  }
  r++;
  if (m.other) full(`另有未列入上表的紀錄（假別不計入、${m.periodText ?? '計入節次'}以外、該節沒課或該日已扣除）：${m.other}。`);
  for (const n of m.notes) full(n);
  r++;
  for (const t of slipLines(m)) full(t, 'note', 24);
  let breakAt = 0;
  if (appendix) {
    breakAt = r;
    full(APPENDIX_TITLE, 'title', 24);
    full(metaLine(m), 'note');
    const headRow = r;
    detailTable();
    sh.printTitleRows = null;
    sh.keep(breakAt, headRow + 1);
  }
  sh.layout();
  if (breakAt && !sh.rowBreaks.includes(breakAt)) sh.rowBreaks = [...sh.rowBreaks, breakAt].sort((a, b) => a - b);
  return sh;
}
