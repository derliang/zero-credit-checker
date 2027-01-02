// 單科缺課明細表：把引擎結果整理成報表用的資料模型（Word 與 Excel 共用）。
// 這裡不做任何新的判定計算，所有數字都直接取自引擎結果；只做彙整、排版用的文字與核對。

import { noticeSummary } from '../move-notices.js';
import { rangeText } from '../uncertainty.js';
import { weeklyBreakdown, ENGINE_VERSION } from '../engine.js';
import { MODES, MODE_LABELS, LEAVE_TYPES, COUNTED_LEAVE_TYPES, officialModeOf, ELECTIVE_NOTE, electiveMark, actualCourseOf, CLOSING_PM_LABEL, CLOSING_PM_SOURCE, ABSENT_ALERT_THRESHOLD, typeCounts } from '../constants.js';
import { enrollmentText } from '../enrollment.js';
import { missingNote } from '../pending-leave.js';
import { REPORT_SECTIONS, cleanOmit } from './items.js';
import { movedText, movedNotes, MOVED_IN_LABEL, MOVED_IN_REASON, MOVED_IN_NOTE, MOVED_IN_TALLY, MISSING_RULE, ratioPercent } from '../wording.js';
import { ABSENT_TALLY_TYPES } from '../engine.js';

/** 計入 1/3 的假別名稱（依 COUNTED_LEAVE_TYPES，報表說明文字一律用這個，不寫死） */
export const COUNTED_LEAVE_TEXT = COUNTED_LEAVE_TYPES.map((t) => LEAVE_TYPES[t]).join('、');
/** 列出但不計入的假別名稱 */
export const OTHER_LEAVE_TEXT = Object.keys(LEAVE_TYPES).filter((t) => !COUNTED_LEAVE_TYPES.includes(t) && t !== 'other').map((t) => LEAVE_TYPES[t]).join('、');
import { weekdayOf, addDays, weekSpan } from '../date.js';
import { abbreviationMatches } from '../schedule.js';
import { isDeducted } from '../deduction.js';
import { sha256Hex, stableStringify } from './sha256.js';

export const REPORT_VERSION = '1.3.0';

const WEEKDAY = ['', '一', '二', '三', '四', '五', '六', '日'];

/** 法規依據（全國法規資料庫／教育部主管法規查詢系統，114 年 12 月 18 日修正版本） */
export const REGULATIONS = Object.freeze([
  {
    title: '高級中等學校學生學習評量辦法 第5條第2項',
    text: '每一科目學分之計算，以每學期每週修習一節或總修習節數達十八節，為一學分。',
  },
  {
    title: '高級中等學校學生學習評量辦法 第25條第1項',
    text: '學生曠課及事假之缺課節數合計達該科目全學期總修習節數三分之一者，該科目學期學業成績以零分計算。但因學生或其家庭發生重大變故所請事假而缺課之節數，經提學生事務相關會議通過後，得不納入計算。',
  },
  {
    title: '高級中等學校學生學習評量辦法 第25條第2項',
    text: '學生缺課致影響課業時，學校應視其情形提供預警措施，並給予個別輔導。',
  },
]);

export { REPORT_SECTIONS };

/** sections：區塊代碼陣列；省略＝完整版（全選） */
export function resolveSections(sections) {
  const keys = REPORT_SECTIONS.map((x) => x.key);
  if (sections == null) return Object.fromEntries(keys.map((k) => [k, true]));
  for (const k of sections) if (!keys.includes(k)) throw new Error(`未知的報表區塊：${k}`);
  return Object.fromEntries(keys.map((k) => [k, sections.includes(k)]));
}

export const VARIANTS = Object.freeze(['noExclusion', 'majorExcluded']);
export const VARIANT_LABELS = Object.freeze({ noExclusion: '不排除重大變故事假', majorExcluded: '排除重大變故事假（經學生事務相關會議通過者）' });

const LEVEL_LABELS = { reached: '已達 1/3', near: '預警', remind: '提醒', safe: '低風險', no_sessions: '無課' };
const STATUS_LABELS = {
  counted: '計入',
  not_counted_type: '不計入（假別）',
  planned: '預排請假（日期未到，未計入）',
  activity_skipped: '活動上的曠課，導師設為不計',
  no_class: '該節無課',
  non_counted_period: '非計算節次',
  moved_non_counted: `${MOVED_IN_LABEL}，${MOVED_IN_REASON}`,
  non_credit: '無學分科目',
  duplicate: '重複登記',
  outside_semester: '學期外',
  after_term: '休業式中午以後（學期結束）',
  not_enrolled: '轉入前／休學期間',
  unknown_type: '假別無法辨識',
  invalid: '資料錯誤',
};
const MOVE_STATUS = { applied: '已套用', cancelled: '已取消', superseded: '未套用（被後發單取代）', duplicate: '重複（只算一次）', corrected: '未套用（已被更正單取代）', withdrawn: '未套用（已被取消單取消）', notice: '取消單（不調課）', copy: '未套用（以班級通知單為準）', waiting: '取消單（不調課）', restored: '取消單（已恢復調課）', from_empty: '未套用（原節次無課）', outside_semester: '未套用（學期外）', invalid: '未套用（資料不完整）' };

/** 日期文字：roc → 115/09/14（一）；iso → 2026-09-14（一） */
export function formatDate(iso, style = 'roc', withWeekday = true) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  const base = style === 'roc' ? `${Number(y) - 1911}/${m}/${d}` : iso;
  return withWeekday ? `${base}（${WEEKDAY[weekdayOf(iso)]}）` : base;
}
export function formatShortDate(iso) {
  const [, m, d] = iso.split('-');
  return `${Number(m)}/${Number(d)}`;
}
/** 報表的「資料來源」：行事曆與手動標記的內部代碼（ics:UID:日期、manual:…）換成看得懂的字 */
export function sourceText(source, label) {
  const s = String(source ?? '');
  if (s.startsWith('ics:')) {
    const day = /:(\d{4}-\d{2}-\d{2})$/.exec(s);
    return `行事曆${label ? `「${label}」` : ''}${day ? ` ${formatShortDate(day[1])}` : ''}`;
  }
  return s.startsWith('manual:') ? '手動標記' : s;
}
/** Word 表格用的短調課單號（完整單號在 Excel）：高一甲#2@2026-09-01 → 9/1 發第2張 */
export function slipShort(sheetId) {
  const m = /#(師?)(\d+)(?:@(\d{4}-\d{2}-\d{2}))?$/.exec(String(sheetId ?? ''));
  if (!m) return sheetId ?? '';
  return `${m[3] ? `${formatShortDate(m[3])} 發` : ''}第${m[2]}張${m[1] ? '（教師聯）' : ''}`;
}
/** 行事曆判讀的信心度寫中文（報告用） */
export const confidenceText = (c) => ({ high: '高', medium: '中', low: '低' })[c] ?? c ?? '';
export function weekdayLabel(iso) {
  return WEEKDAY[weekdayOf(iso)];
}

const VERDICT_SHORT = { reached: '達標', none: '未達標', no_sessions: '無課' };
const VERDICT_LABEL = { reached: '已達 1/3', none: '未達 1/3', no_sessions: '無上課節數' };
/** 選到的算法不是學校正式算法時，整份報告都標這句（使用者 2026-12-26 定案） */
export const TRIAL_TEXT = '參考試算，非正式判定';
const VERDICT_TONE = { reached: 'bad', none: 'ok', no_sessions: 'muted' };

/** 本報告的判定：依所選的那一種算法（使用者 2026-12-26：只輸出被選擇的算法）；不是正式算法時標明是參考試算 */
function reportVerdict(r, mode, officialMode) {
  const status = r.level === 'no_sessions' ? 'no_sessions' : r.reached ? 'reached' : 'none';
  const name = `「${MODE_LABELS[mode]}」`;
  const body = status === 'reached' ? `依${name}已達 1/3` : status === 'none' ? `依${name}未達 1/3` : `${name}的節數為 0，無法判定`;
  const explain = mode === officialMode ? body : `${TRIAL_TEXT}：${body}（本校正式判定依「${MODE_LABELS[officialMode]}」）`;
  return { status, code: status, label: VERDICT_LABEL[status], mode, short: VERDICT_SHORT[status], tone: VERDICT_TONE[status], explain };
}

/** 輸入資料指紋（SHA-256，鍵排序後序列化）；沒有輸入資料時為 null */
export function dataFingerprint(input) {
  return input ? sha256Hex(stableStringify(input)) : null;
}

/**
 * 組出單科缺課明細表資料模型。
 * @param {object} result computeClass(input) 的結果
 * @param {object} opts
 * @param {string} opts.studentId
 * @param {string} opts.subject
 * @param {object} [opts.input] 原始輸入資料（計算資料指紋、列出行事曆依據）
 * @param {string} [opts.fingerprint] 已算好的 dataFingerprint(opts.input)（整批輸出時共用；省略則由 input 計算）
 * @param {string} [opts.generatedAt] ISO 時間；預設現在
 * @param {string} [opts.schoolName] @param {string} [opts.termLabel] @param {string} [opts.className]
 * @param {'roc'|'iso'} [opts.dateStyle] 預設 roc（民國）
 * @param {{absenceId, raisedOn, claim, handling, result, decidedOn}[]} [opts.disputes] 家長異議
 * @param {string[]} [opts.signers] 簽核欄
 * @param {string[]} [opts.sections] 要包含的區塊（REPORT_SECTIONS 的 key）；省略＝完整版
 * @param {'broad'|'loose'} [opts.mode] 本報告用哪一種算法；省略＝學校正式判定的算法
 */
export function buildSubjectReport(result, opts) {
  const { studentId, subject } = opts;
  const omit = cleanOmit('evidence', opts.omit);
  // 條項清單裡取消的段落和 opts.sections 一樣處理
  const sections = Object.fromEntries(Object.entries(resolveSections(opts.sections)).map(([k, v]) => [k, v && !omit.includes(k)]));
  const full = REPORT_SECTIONS.every((x) => sections[x.key]);
  const ds = opts.dateStyle ?? 'roc';
  const fd = (d, w = true) => formatDate(d, ds, w);
  const st = result.students.find((s) => s.student.id === studentId);
  if (!st) throw new Error(`找不到學生：${studentId}`);
  const subj = result.subjects.find((s) => s.subject === subject);
  if (!subj) throw new Error(`找不到科目：${subject}`);
  const sr = st.subjects.find((s) => s.subject === subject);
  const meta = result.meta;
  const officialMode = officialModeOf(meta.officialMode);
  const mode = opts.mode ?? officialMode;
  if (!MODES.includes(mode)) throw new Error(`未知的算法：${mode}`);
  const trial = mode !== officialMode;
  const picked = [mode];   // 報告只放這一種算法
  const markTypes = meta.markTypes ?? {};
  const typeLabel = (t) => markTypes[t] ?? t;

  // ---- 缺席（本科全部，含不計入者），依時間排序 ----
  // otherRecords：病假、公假、遲到等未送進計算的缺曠紀錄（#130），只列出、不計入
  const absences = st.absences
    .filter((a) => a.subject === subject && a.status !== 'duplicate')
    .map((a) => ({ ...a }));
  const others = (st.otherRecords ?? []).filter((a) => a.subject === subject).map((a) => ({ ...a }));
  // 有其他紀錄才重排（依日期、節次）；沒有時維持引擎原本的順序
  if (others.length) {
    absences.push(...others);
    absences.sort((a, b) => a.date.localeCompare(b.date) || Number(a.period) - Number(b.period));
  }
  const sessionAt = new Map(subj.sessions.map((x) => [`${x.date}#${x.period}`, x]));
  const disputes = new Map((opts.disputes ?? []).map((d) => [d.absenceId, d]));
  const used = {};
  for (const v of VARIANTS) used[`${mode}.${v}`] = new Set(sr.modes[mode][v].absenceIds);
  const cum = { [mode]: 0 };
  absences.forEach((a, i) => {
    const sess = sessionAt.get(`${a.date}#${a.period}`);
    a.seq = i + 1;
    a.week = sess?.week ?? (a.status === 'moved_non_counted' ? result.movedFromUncounted?.get(`${a.date}#${a.period}`)?.week ?? null : null);
    a.weekday = weekdayLabel(a.date);
    a.dateText = fd(a.date);
    a.shortDate = `${formatShortDate(a.date)}(${a.weekday})`;
    a.statusLabel = a.planned ? `預排${a.typeLabel}（日期未到，未計入）` : STATUS_LABELS[a.status] ?? a.status;
    a.tallyNote = a.status === 'moved_non_counted' && ABSENT_TALLY_TYPES.includes(a.type) ? MOVED_IN_TALLY : '';
    if (a.tallyNote) a.statusLabel += `；${a.tallyNote}`;
    a.countsIn = {};
    a.countsInExcluded = {};
    a.countsIn[mode] = used[`${mode}.noExclusion`].has(a.id);
    a.countsInExcluded[mode] = used[`${mode}.majorExcluded`].has(a.id);
    if (a.countsIn[mode]) cum[mode]++;
    a.cumulative = { ...cum };
    // 不計節次調入的課寫最早的原訂節次（中間可能又調過），看得出為什麼不計
    const from = a.movedFrom ?? (a.move && { date: a.move.fromDate, period: a.move.fromPeriod });
    a.originText = a.slotOrigin === 'move' && from ? `調課（原訂 ${fd(from.date)} 第${from.period}節）` : '課表';
    a.deductionText = (a.deductions ?? []).map((d) => d.label).join('、');
    a.dispute = disputes.get(a.id) ?? null;
    a.crossingIn = [];
  });
  const absById = new Map(absences.map((a) => [a.id, a]));

  // ---- 結論（兩種排除方式 × 所選算法） ----
  const conclusion = VARIANTS.map((variant) => {
    const rows = picked.map((mode) => {
      const r = sr.modes[mode][variant];
      const threshold = Math.ceil(r.total / 3); // 達到此節數即達 1/3（整數：n×3 ≥ total ⇔ n ≥ ceil(total/3)）
      if (r.crossing && absById.has(r.crossing.absenceId) && variant === 'noExclusion') absById.get(r.crossing.absenceId).crossingIn.push(mode);
      return {
        mode, modeLabel: MODE_LABELS[mode],
        total: r.total, absent: r.absent, personal: r.personal, missing: r.missing ?? 0, numerator: r.numerator, excludedMajor: r.excludedMajor,
        threshold, reached: r.reached, remaining: r.remaining, level: r.level, levelLabel: LEVEL_LABELS[r.level] ?? r.level,
        noSessions: r.level === 'no_sessions', // 應出席節數為 0：不判定（不算達標，也沒有「還差幾節達 0 學分」）
        percentText: r.total > 0 ? ratioPercent(r.numerator, r.total) : '—',
        fractionText: `${r.numerator}／${r.total}`,
        formula: r.level === 'no_sessions' ? `應出席節數 ${r.total}，無上課節數，不判定` : r.formula,
        crossing: r.crossing ? { ...r.crossing, dateText: fd(r.crossing.date), typeLabel: absById.get(r.crossing.absenceId)?.typeLabel ?? '' } : null,
      };
    });
    if (!['reached', 'none', 'no_sessions'].includes(sr.verdict?.[variant]?.status)) throw new Error('引擎版本過舊：缺少正式判定 verdict（需 0.11.0 以上）');
    const verdict = reportVerdict(sr.modes[mode][variant], mode, officialMode);
    const pending = sr.modes[mode][variant].provisionalMissing;
    if (pending) verdict.explain += sr.modes[mode][variant].awaitingLeave
      ? `（含待補假的缺 ${pending} 節，結果暫定，請生輔組確認）` : `（含暫定的缺 ${pending} 節，返校後一個月內仍可補請假）`;
    if (subj.totalDoubt) verdict.explain += `（應出席節數待確認：${subj.totalDoubt}）`;
    if (sr.notices?.length) verdict.explain += `（${noticeSummary(sr.notices)}）`;
    if (sr.uncertain?.length) verdict.explain += `（有 ${sr.uncertain.length} 筆待確認，不影響結果：${rangeText(sr.range?.[mode]?.[variant]) || '這個算法的數字不受影響'}）`;
    return { variant, label: VARIANT_LABELS[variant], rows, verdict };
  });
  const majorCount = absences.filter((a) => a.majorEvent && a.type === 'personal' && a.status === 'counted').length;
  // 每筆缺席的白話說明（Excel 缺課明細「說明」欄）：為何不計、調課來源、達標點、異議、備註
  for (const a of absences) {
    const parts = [];
    if (a.status === 'not_counted_type') parts.push(`${a.typeLabel}不列入 1/3`);
    else if (a.status !== 'counted') parts.push(a.statusLabel);
    else {
      if (!a.countsIn[mode]) parts.push(`不計：${a.deductionText || '該節不在應出席節數內'}`);
      if (a.countsIn[mode] && !a.countsInExcluded[mode]) parts.push('重大變故事假：排除後不計');
    }
    if (a.crossingIn.length) parts.push('◆ 在此節達 1/3');
    if (a.status === 'counted' && missingNote(a)) parts.push(missingNote(a));
    if (a.slotOrigin === 'move' && a.move) parts.push(a.originText);
    if (a.dispute) parts.push(`家長異議（${a.dispute.result}）：${a.dispute.claim}`);
    if (a.note) parts.push(`備註：${a.note}`);
    a.explainText = parts.join('；');
  }

  // ---- 應出席節數明細 ----
  const totalsDetail = picked.map((mode) => {
    const add = subj.basis === 'credits' ? (subj.added?.[mode] ?? 0) : 0;
    const movedOut = subj.movedOut?.length ?? 0;
    const base = subj.basis === 'credits' ? subj.creditTotals[mode] + subj.deducted[mode] - add + movedOut : subj.slotTotals[mode] + subj.deducted[mode];
    // 勾選的類別都列出（0 節也列），勾了新類別公式就跟著多一項
    const byType = typeCounts(meta.modeRules[mode] ?? [], subj.deductedByType?.[mode]).map(([type, count]) => ({ type, label: typeLabel(type), count }));
    const ded = subj.deducted[mode];
    const removed = sr.removed?.[mode] ?? 0;   // 轉入前、休學期間的節次
    const total = sr.totals?.[mode] ?? subj.totals[mode];
    const moved = movedText(movedOut);
    const plus = `${add ? ` ＋ 週末補課 ${add}` : ''}${removed ? ` − 不在校期間 ${removed}` : ''}`;
    return {
      mode, modeLabel: MODE_LABELS[mode],
      rule: (meta.modeRules[mode] ?? []).map(typeLabel),
      base, movedOut, deducted: ded, added: add, removed, byType, total,
      formula: byType.length ? `${base}${moved} − ${ded}（${byType.map((b) => `${b.label}${b.count}`).join('、')}）${plus} ＝ ${total}`
        : `${base}${moved}（沒有不上課的節次）${plus} ＝ ${total}`,
    };
  });
  const versionLabel = new Map((opts.input?.timetableVersions ?? []).map((v, i) => [v.id, v.label || `課表版本 ${i + 1}`]));
  const sessions = subj.sessions.map((x) => ({
    date: x.date, dateText: fd(x.date, false), weekday: weekdayLabel(x.date), period: x.period, week: x.week, teacher: x.teacher,
    originText: x.origin === 'move' && x.move ? `調課（原訂 ${formatShortDate(x.move.fromDate)} 第${x.move.fromPeriod}節）` : '課表',
    versionLabel: versionLabel.get(x.versionId) ?? x.versionId ?? '',
    reasons: x.deductions.map((d) => d.label).join('、'),
    sources: [...new Set(x.deductions.map((d) => sourceText(d.source, d.label)).filter(Boolean))].join('、'),
    deductedIn: { [mode]: !x.inMode[mode] },
    conflict: x.conflict,
    makeup: !!x.makeup,
  }));
  const deductedSessions = subj.sessions
    .filter((x) => !x.inMode[mode])
    .map((x) => ({ shortDate: `${formatShortDate(x.date)}(${weekdayLabel(x.date)})`,
      date: x.date, dateText: fd(x.date), period: x.period, week: x.week,
      reasons: x.deductions.map((d) => d.label).join('、'),
      types: x.deductions.map((d) => typeLabel(d.type)).join('、'),
      sources: [...new Set(x.deductions.map((d) => sourceText(d.source, d.label)).filter(Boolean))].join('、'),
      confidence: [...new Set(x.deductions.map((d) => d.confidence).filter((c) => c != null))].join('、'),
      deductedIn: { [mode]: true },
      origin: x.origin,
    }));

  // ---- 週次對照表（不排除版本為主） ----
  // loose 只用來取每週的日期與實際課表節數，不寫進報告的數字
  const wb = Object.fromEntries([...new Set([mode, 'loose'])].map((m) => [m, weeklyBreakdown(result, studentId, subject, m, 'noExclusion')]));
  const weekNums = [...new Set(Object.values(wb).flatMap((x) => x.rows.map((r) => r.week)))].sort((a, b) => a - b);
  const allot = new Map((subj.weekAllotment ?? []).map((w) => [w.week, w]));
  const plan = new Map((meta.weekPlan ?? []).map((w) => [w.week, w]));
  const weeks = weekNums.map((w) => {
    const rowOf = (m) => wb[m].rows.find((r) => r.week === w);
    const monday = rowOf('loose')?.monday ?? addDays(meta.semester.weekOneMonday, (w - 1) * 7);
    const { first, last: lastDay } = weekSpan(monday, meta.semester);
    const out = {
      week: w, monday, firstDay: first, lastDay,
      rangeText: `${formatShortDate(first)}～${formatShortDate(lastDay)}`,
      firstDayText: fd(first, false), lastDayText: fd(lastDay, false),
      full: plan.get(w)?.full ?? true,
      allotted: allot.get(w)?.periods ?? null,
      switched: !!allot.get(w)?.switched,   // 換課表週：照實際上課日數節
      slotSessions: rowOf('loose')?.slotSessions ?? 0,
      sessions: {}, deducted: {}, counted: {}, cumulativeSessions: {}, cumulativeCounted: {},
      notEnrolled: {},   // 轉入前、休學期間拿掉的節數
      movedOut: rowOf('loose')?.movedOut ?? 0,
      // 這一週調出／調入計入節次的各筆（附註用）
      movedNotes: movedNotes(subj, (m) => m.week === w, formatShortDate),
    };
    for (const m of picked) {
      const r = rowOf(m);
      out.sessions[m] = r?.sessions ?? 0;
      out.deducted[m] = r?.deducted ?? 0;
      out.notEnrolled[m] = r?.notEnrolled ?? 0;
      if (r?.shifted) (out.shifted ??= {})[m] = r.shifted;
      out.counted[m] = r?.counted ?? 0;
      out.cumulativeSessions[m] = r?.cumulativeSessions ?? 0;
      out.cumulativeCounted[m] = r?.cumulativeCounted ?? 0;
    }
    out.absences = absences.filter((a) => a.week === w);
    out.deductions = deductedSessions.filter((d) => d.week === w);
    return out;
  });
  const weekTotals = {
    allotted: subj.basis === 'credits' ? weeks.reduce((a, w) => a + (w.allotted ?? 0), 0) : null,
    sessions: { [mode]: wb[mode].totalSessions },
    counted: { [mode]: wb[mode].totalCounted },
    deducted: { [mode]: weeks.reduce((a, w) => a + w.deducted[mode], 0) },
    movedOut: weeks.reduce((a, w) => a + w.movedOut, 0),
  };

  // ---- 調課紀錄與課表版本 ----
  const own = (mv) => mv.resolvedSubject === subject || (!mv.resolvedSubject && mv.subject && abbreviationMatches(mv.subject, subject));
  const slotKey = (p) => (p ? `${p.date}#${p.period}` : '');
  const ownTo = new Set(result.moveLog.filter(own).map((mv) => slotKey(mv.to)));
  const ownFrom = new Set(result.moveLog.filter(own).map((mv) => slotKey(mv.from)));
  const moves = result.moveLog
    .filter((mv) => own(mv) || ownTo.has(slotKey(mv.from)) || ownFrom.has(slotKey(mv.to)))
    .map((mv) => ({
      id: mv.id, sheetId: mv.sheetId ?? '', sheetShort: slipShort(mv.sheetId), subjectOnSheet: mv.subject ?? '', resolvedSubject: mv.resolvedSubject ?? '',
      role: own(mv) ? '本科' : '對調科目',
      from: mv.from ? `${fd(mv.from.date)} 第${mv.from.period}節` : '',
      to: mv.to ? `${fd(mv.to.date)} 第${mv.to.period}節` : '',
      fromDate: mv.from?.date ?? '', toDate: mv.to?.date ?? '',
      status: mv.status, statusLabel: mv.replacedBy?.byImport ? '未套用（被後匯入的單取代）' : MOVE_STATUS[mv.status] ?? mv.status, note: mv.note ?? '',
    }))
    .sort((a, b) => (a.fromDate < b.fromDate ? -1 : a.fromDate > b.fromDate ? 1 : a.role === '本科' ? -1 : 1));
  const versions = (opts.input?.timetableVersions ?? []).map((v, i) => ({
    id: v.id, no: i + 1, label: v.label || `課表版本 ${i + 1}`, startDate: v.startDate, endDate: v.endDate,
    rangeText: `${fd(v.startDate, false)} ～ ${fd(v.endDate, false)}`,
    sessions: subj.sessions.filter((x) => x.versionId === v.id).length,
  }));

  // ---- 行事曆依據（本科有扣除事由的標記，逐筆寫出所選算法扣不扣） ----
  const withReason = subj.sessions.filter((x) => x.deductions.length);
  const modeRule = meta.modeRules[mode] ?? [];
  const effectOf = (type, m, from, to, periods) => {
    if (m.noClass) return { pinned: false, effect: '不列入節數' };   // 學期已結束
    // 單筆指定只影響「到校都算」
    const pinned = mode !== 'loose' && typeof m.actual === 'boolean' && m.actual !== modeRule.includes(type);
    const on = isDeducted({ type, actual: m.actual }, mode, meta.modeRules);
    const wanted = periods?.length ? new Set(periods.map(String)) : null;
    const other = on ? 0 : withReason.filter((x) => x.date >= from && x.date <= to && (!wanted || wanted.has(String(x.period))) && !x.inMode[mode]).length;
    const who = pinned ? `（使用者指定${m.actualAt ? `，${fd(m.actualAt, false)}` : ''}）` : '';
    return { pinned, effect: `${on ? '不上課' : '照常上課'}${who}${other ? `；其中 ${other} 節另有事由不上課` : ''}` };
  };
  const calendar = [];
  const reasonDates = new Set([...deductedSessions, ...withReason].map((d) => d.date));
  if (opts.input) {
    const touched = reasonDates;
    for (const m of opts.input.dayMarks ?? []) {
      if (m.type === 'makeup') {
        calendar.push({ dateText: fd(m.date), type: '補課日', label: m.label ?? '', scope: `依星期${WEEKDAY[m.followWeekday]}課表`, source: sourceText(m.source, m.label), confidence: m.confidence ?? '', effect: '—', pinned: false });
        continue;
      }
      const end = m.endDate ?? m.date;
      const hit = [...touched].some((d) => d >= m.date && d <= end);
      if (!hit) continue;
      calendar.push({
        dateText: end !== m.date ? `${fd(m.date)}～${fd(end)}` : fd(m.date), type: typeLabel(m.type), label: m.label ?? '',
        scope: '整天', source: sourceText(m.source, m.label), confidence: m.confidence ?? '', ...effectOf(m.type, m, m.date, end, null),
      });
    }
    for (const m of opts.input.periodMarks ?? []) {
      if (!touched.has(m.date)) continue;
      calendar.push({ dateText: fd(m.date), type: typeLabel(m.kind ?? 'activity'), label: m.label ?? '', scope: `第${(m.periods ?? []).join('、')}節`, source: sourceText(m.source, m.label), confidence: m.confidence ?? '', ...effectOf(m.kind ?? 'activity', m, m.date, m.date, m.periods) });
    }
  }
  // 由學期設定（開學日、休業式日期）或計算設定自動產生的始業式、休業式（行事曆來源的已在上面列出）
  {
    const touched = reasonDates;
    for (const c of meta.ceremonies ?? []) {
      if (c.source === 'calendar' || !touched.has(c.date)) continue;
      calendar.push({
        dateText: fd(c.date), type: typeLabel(c.type), label: c.noClass ? CLOSING_PM_LABEL : c.type === 'opening' ? '始業式' : '休業式',
        scope: c.periods ? `第${c.periods.join('、')}節` : '整天',
        source: c.source === 'fixed' ? CLOSING_PM_SOURCE : c.source === 'semester' ? (c.type === 'opening' ? '學期設定：開學日' : '學期設定：休業式') : '計算設定', confidence: '', ...effectOf(c.type, c, c.date, c.date, c.periods),
      });
    }
  }

  // ---- 異常（與本科、本生有關者） ----
  const relatedMoveIds = new Set(moves.map((m) => m.id));
  const absIds = new Set(absences.map((a) => a.id));
  const anomalies = [
    ...result.anomalies.filter((x) => x.subject === subject || relatedMoveIds.has(x.moveId) || (x.moveIds ?? []).some((id) => relatedMoveIds.has(id))),
    ...st.anomalies.filter((x) => absIds.has(x.absenceId) || (x.absenceId && !st.absences.find((a) => a.id === x.absenceId)?.subject)),
  ].map((x) => ({ code: x.code, severity: x.severity, severityLabel: x.severity === 'error' ? '錯誤' : '提醒', message: x.message }));

  // ---- 版本與指紋 ----
  const generatedAt = opts.generatedAt ?? new Date().toISOString();
  // 整批報告可先算好一次指紋傳進來（opts.fingerprint），不必每份報告都重算整班資料的 SHA-256
  const fingerprint = opts.fingerprint ?? dataFingerprint(opts.input);

  // 自我核對：週次表總計必須等於判定用應出席節數與分子；不符就是報表或引擎錯誤，不可輸出
  const checks = [];
  for (const m of picked) {
    const r = sr.modes[m].noExclusion;
    checks.push({ name: `${MODE_LABELS[m]}：週次表上課節數合計＝應出席節數`, expected: r.total, actual: weekTotals.sessions[m] });
    checks.push({ name: `${MODE_LABELS[m]}：週次表計入缺課合計＝曠課＋事假＋缺`, expected: r.numerator, actual: weekTotals.counted[m] });
    checks.push({ name: `${MODE_LABELS[m]}：缺課明細計入筆數＝曠課＋事假＋缺`, expected: r.numerator, actual: absences.filter((a) => a.countsIn[m]).length });
  }
  for (const c of checks) c.ok = c.expected === c.actual;

  return {
    reportVersion: REPORT_VERSION,
    sections,
    ...(omit.length ? { omit } : {}),
    edition: {
      full,
      label: full ? '完整版' : '選擇版',
      included: REPORT_SECTIONS.filter((x) => sections[x.key]).map((x) => x.label),
      text: full ? '完整版（包含全部項目）' : `選擇版：${REPORT_SECTIONS.filter((x) => sections[x.key]).map((x) => x.label).join('、') || '只有基本資料'}`,
    },
    header: {
      title: trial ? `單科缺課明細表（${TRIAL_TEXT}）` : '單科缺課明細表',
      schoolName: opts.schoolName ?? '',
      termLabel: opts.termLabel ?? '',
      className: opts.className ?? '',
      dataDates: opts.dataDates ?? '',   // 課表、調課單、缺曠的最後匯入日
      student: { ...st.student },
      subject, teachers: subj.teachers, credits: subj.credits, creditsSource: subj.creditsSource,
      // 轉入／休學的在校期間、跨班選修與分組上課的提醒（沒有就是空字串）
      note: [enrollmentText(st.student) ? `在校期間：${enrollmentText(st.student)}，缺課和應出席節數只算在校期間` : '',
        subj.elective ? `${electiveMark(subj.elective, sr.modes[mode].noExclusion.reached, actualCourseOf(opts.actualCourses, st.student.id, subject))}（${ELECTIVE_NOTE}）` : ''].filter(Boolean).join('；'),
      semester: { ...meta.semester, rangeText: `${fd(meta.semester.startDate)} ～ ${fd(meta.semester.endDate)}` },
      generatedAt, generatedAtText: formatDateTime(generatedAt, ds),
      engineVersion: meta.engineVersion ?? ENGINE_VERSION,
      fingerprint, fingerprintShort: fingerprint ? fingerprint.slice(0, 16) : '',
      dateStyle: ds,
    },
    officialMode, mode, trial,
    basis: subj.basis,
    basisText: subj.basis === 'credits' ? '學分 × 週數（第5條第2項：每週修習一節為一學分）' : '實際課表逐節計數',
    creditFormula: subj.creditFormula,
    movedNotes: movedNotes(subj, () => true, formatShortDate),
    slotTotals: subj.slotTotals,
    weekRule: meta.weekRule,
    weekRuleText: { partialActual: '完整週以學分計；開學週、休業式週等不滿一週的週按實際上課日的課表節數；週中換課表的那一週也照實際節數；休業式中午以後學期結束，不列入', whole: '學分 × 學期涵蓋週數，開學週、休業式週等零星週也算整週', fixed: `依行事曆週數 ${meta.weeks} 週` }[meta.weekRule] ?? meta.weekRule,
    conclusion, majorCount,
    // 待確認但不影響結論的事項（附錄列出兩種算法的數字）
    ...(sr.uncertain?.length ? { uncertain: sr.uncertain.map((i) => ({ title: i.title, detail: i.detail })), uncertainRange: rangeText(sr.range?.[mode]?.[VARIANTS[0]]) } : {}),
    hasMajor: majorCount > 0,
    totalsDetail, sessions, deductedSessions, calendar,
    weeks, weekTotals,
    absences,
    otherLeaveCount: absences.filter((a) => a.status === 'not_counted_type').length,
    moves, versions,
    disputes: absences.filter((a) => a.dispute).map((a) => ({ ...a.dispute, raisedOnText: a.dispute.raisedOn ? fd(a.dispute.raisedOn, false) : '', decidedOnText: a.dispute.decidedOn ? fd(a.dispute.decidedOn, false) : '', absence: a })),
    anomalies,
    absentTotal: st.absentTotal, absentAlert: st.absentAlert, leaveAbsentTotal: st.leaveAbsentTotal,
    absentAlertText: absentAlertText(st.absentAlert, meta.absentAlert),
    regulations: REGULATIONS,
    regulationNote: subj.basis === 'credits'
      ? '本報表依第5條第2項「每學期每週修習一節……為一學分」，以「學分 × 週數」推算基準節數，本報告依「' + MODE_LABELS[mode] + '」' + ((meta.modeRules[mode] ?? []).length ? '再減去依設定不上課的節數（' + meta.modeRules[mode].map(typeLabel).join('、') + '）' : '不另扣不上課類別') + '。調到第 8 節等不計節次的課不列入；' + MOVED_IN_NOTE + '。本校規定：' + MISSING_RULE + '。'
      : '本科學分數無法由課表確定，本報表暫以實際課表逐節計數作為全學期應出席節數，請核對學分設定。本校規定：' + MISSING_RULE + '。',
    settings: {
      modeRules: { [mode]: (meta.modeRules[mode] ?? []).map(typeLabel) },
      near: meta.near, countedPeriods: meta.countedPeriods,
    },
    signers: opts.signers ?? ['製表人', '導師', '教務處', '學務處'],
    checks, checksOk: checks.every((c) => c.ok),
    modes: [{ mode, label: MODE_LABELS[mode] }],
    leaveTypes: LEAVE_TYPES,
    // 學校決定與人工決定清單（#330）：有才帶，沒有的報表版面不變
    schoolDecision: opts.schoolDecisions?.find((d) => d.studentId === studentId && d.subject === subject) ?? null,
    decisionList: opts.decisionList ?? [],
    appendix: opts.appendix ?? null,   // #327
  };
}

/**
 * 曠課累計提示的那一句（Word、Excel 共用）。只有門檻是預設的 42 節時才寫「依規定」；
 * 改成別的節數是學校自己的提示，另外附上法規的節數。
 */
function absentAlertText(alert, threshold) {
  if (threshold === ABSENT_ALERT_THRESHOLD) return alert ? `已達 ${threshold} 節（含暫記的「缺」，請先核對是否已轉曠）；曠課累積達 ${threshold} 節者，依第26條經會議後應進行適性輔導` : `未達 ${threshold} 節`;
  return `${alert ? '已達' : '未達'}設定的提示節數 ${threshold} 節；法規要求適性輔導的節數是 ${ABSENT_ALERT_THRESHOLD} 節（進修部 36 節）`;
}

/** 台灣時間（固定 UTC+8，不看執行環境的時區，輸出才可重現）的 ISO 字串：2026-12-22T07:30:00.000 */
function taiwanIso(when) {
  const d = when instanceof Date ? when : new Date(when ?? Date.now());
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getTime() + TAIWAN_OFFSET_MS).toISOString().slice(0, 23);
}
export const TAIWAN_OFFSET_MS = 8 * 3600 * 1000;
/** 台灣日期 YYYY-MM-DD；when 可為 Date、ISO 字串或省略（現在） */
export function taiwanDate(when) {
  return taiwanIso(when)?.slice(0, 10) ?? String(when ?? '').slice(0, 10);
}

export function formatDateTime(iso, ds) {
  const t = taiwanIso(iso);
  if (!t) return iso;
  return `${formatDate(t.slice(0, 10), ds, false)} ${t.slice(11, 16)}`;
}
