// 缺課達 1/3、預警與提醒科目總表（使用者 2026-12-26；Issue 503 改成三段）：每生一張、全班一張，依下載時選的那一種算法。
// 不做新的判定，數字直接取自引擎結果；輸出前核對「合計＝曠＋事＋缺」，不一致就停止。

import { appealNote } from './appeal-note.js';
import { noticeSummary } from '../move-notices.js';
import { buildDocx, para, table, docHead, docSection, pageFooter } from './docx-writer.js';
import { SZ, PAGE, fitWidths } from './theme.js';
import { cleanOmit, picker } from './items.js';
import { INK, MUTE, HEAD, STATUS } from './palette.js';
import { Sheet, buildXlsx, colName } from './xlsx-writer.js';
import { MODES, MODE_LABELS, officialModeOf, deductionText, ELECTIVE_NOTE, electiveMark, actualCourseOf } from '../constants.js';
import { formatDate, formatDateTime, TRIAL_TEXT, COUNTED_LEAVE_TEXT, dataFingerprint } from './model.js';
import { dateItems } from './warning.js';
import { enrollmentText } from '../enrollment.js';
import { gaugeCell } from './gauge.js';
import { GAUGE } from './palette.js';
import { basisDocx, basisSheets } from './basis-section.js';

/**
 * @param {object} result computeClass(input) 的結果
 * @param {object} opts
 * @param {string} [opts.studentId] 給了就是個人總表，省略是全班總表
 * @param {'broad'|'loose'} [opts.mode] 省略＝學校正式判定的算法
 * @param {string[]} [opts.omit] 取消勾選的條項（items.js 的 summary／class），省略＝全部印
 * 其餘同 buildSubjectReport：input、fingerprint、generatedAt、schoolName、termLabel、className、dataDates、dateStyle
 */
export function buildSummary(result, opts = {}) {
  const meta = result.meta;
  const officialMode = officialModeOf(meta.officialMode);
  const mode = opts.mode ?? officialMode;
  if (!MODES.includes(mode)) throw new Error(`未知的算法：${mode}`);
  const trial = mode !== officialMode;
  const ds = opts.dateStyle ?? 'roc';
  const fd = (d) => formatDate(d, ds, false);
  const scope = opts.studentId ? 'student' : 'class';
  const students = result.students
    .filter((s) => !opts.studentId || s.student.id === opts.studentId)
    .sort((a, b) => (a.student.seat ?? 999) - (b.student.seat ?? 999));
  if (opts.studentId && !students.length) throw new Error(`找不到學生：${opts.studentId}`);
  const order = result.subjects.map((s) => s.subject);
  // 自訂下載可只挑幾科（opts.subjects）：只列這幾科；勾了但未達預警、有缺課的科目也照實列在缺課明細
  const pick = Array.isArray(opts.subjects) ? new Set(opts.subjects) : null;

  const rows = [];
  const warned = [];    // 預警名單：達預警門檻、未達 1/3
  const details = [];   // 零分與預警名單每一筆缺席的日期與節次（使用者 2026-12-26）
  const skipped = [];   // 沒列入的要寫在表上，避免看起來像「沒有」
  for (const st of students) {
    const who = { studentId: st.student.id, seat: st.student.seat ?? '', name: st.student.name ?? '' };
    if (st.pendingVerify) { skipped.push({ ...who, subject: '全部科目', reason: '缺曠待驗算' }); continue; }
    for (const sr of [...st.subjects].filter((x) => !pick || pick.has(x.subject)).sort((a, b) => order.indexOf(a.subject) - order.indexOf(b.subject))) {
      if (sr.hold?.length) { skipped.push({ ...who, subject: sr.subject, reason: `暫停判定（${sr.hold[0].message}）` }); continue; }
      const r = sr.modes[mode].noExclusion;
      const early = r.level === 'near' || r.level === 'remind';   // 預警、提醒（還沒達 1/3）
      const chosenOther = pick && !r.reached && !early && r.numerator > 0;
      if (!r.reached && !early && !chosenOther) continue;
      const used = new Set(r.absenceIds);
      const elective = result.subjects.find((s) => s.subject === sr.subject)?.elective;
      const mark = elective ? electiveMark(elective, r.reached, actualCourseOf(opts.actualCourses, st.student.id, sr.subject)) : '';
      const marks = [
        r.provisionalMissing ? `含${r.awaitingLeave ? '待補假' : '暫定'}的缺 ${r.provisionalMissing} 節` : '',
        enrollmentText(st.student),
        mark,
        noticeSummary(sr.notices),
      ].filter(Boolean).join('；');
      details.push({
        ...who, subject: sr.subject, appeal: appealNote(opts.overturned, who.studentId, sr.subject), list: r.reached ? 'reached' : early ? r.level : 'other',
        numerator: r.numerator, total: r.total, short: Math.max(0, Math.ceil(r.total / 3) - r.numerator),
        dates: dateItems(st.absences.filter((a) => used.has(a.id))).join('、'), marks,
      });
      if (chosenOther) continue;
      if (!r.reached) { warned.push({ ...who, subject: sr.subject, level: r.level, numerator: r.numerator, total: r.total }); continue; }
      const counted = r.absent + r.personal + (r.missing ?? 0);
      if (counted !== r.numerator || r.absenceIds.length !== r.numerator) {
        throw new Error(`總表自我核對不一致，已停止輸出：${who.name} ${sr.subject}`);
      }
      const ex = sr.modes[mode].majorExcluded;
      const threshold = Math.ceil(r.total / 3);
      rows.push({
        ...who, subject: sr.subject, appeal: appealNote(opts.overturned, who.studentId, sr.subject), ...(mark ? { mark } : {}),
        teachers: (result.subjects.find((s) => s.subject === sr.subject)?.teachers ?? []).join('、'),
        total: r.total, absent: r.absent, personal: r.personal, missing: r.missing ?? 0, numerator: r.numerator,
        ratio: r.numerator / r.total, ratioText: `${((r.numerator * 100) / r.total).toFixed(1)}%`,
        threshold, over: r.numerator - threshold,
        reachedOn: r.crossing ? `${fd(r.crossing.date)} 第${r.crossing.period}節` : '—',
        majorCount: r.numerator - ex.numerator,
        stillReached: ex.reached,
        decision: opts.schoolDecisions?.find((d) => d.studentId === who.studentId && d.subject === sr.subject) ?? null,
      });
    }
  }

  const types = meta.markTypes ?? {};
  const generatedAt = opts.generatedAt ?? new Date().toISOString();
  const fingerprint = opts.fingerprint ?? dataFingerprint(opts.input);
  const hasMajor = rows.some((r) => r.majorCount > 0);
  const student = scope === 'student' ? { ...students[0].student } : null;
  const ruleText = deductionText(meta.modeRules, types, mode);
  const omit = cleanOmit('summary', opts.omit);
  return {
    ...(omit.length ? { omit } : {}),
    scope, mode, modeLabel: MODE_LABELS[mode], officialMode, trial, ruleText,
    // 班級總表的大標寫學期與班級（#530）
    title: `${scope === 'class' ? [opts.termLabel, opts.className, '班級總表'].filter(Boolean).join('　') : '缺課達 1/3、預警與提醒科目總表'}${trial ? `（${TRIAL_TEXT}）` : ''}`,
    schoolName: opts.schoolName ?? '', termLabel: opts.termLabel ?? '', className: opts.className ?? '',
    dataDates: opts.dataDates ?? '',
    student, rows, warned, details, skipped, hasMajor,
    hasDecision: rows.some((r) => r.decision), appendix: appendixOf(opts.appendix, scope),
    studentCount: new Set(rows.map((r) => r.studentId)).size,
    generatedAt, generatedAtText: formatDateTime(generatedAt, ds),
    fingerprintShort: fingerprint ? fingerprint.slice(0, 16) : '',
    notes: [
      `算法：「${MODE_LABELS[mode]}」（${ruleText}）${trial ? `。${TRIAL_TEXT}；本校正式判定依「${MODE_LABELS[officialMode]}」` : ''}。`,
      `「已達 1/3」列缺課已達該科應出席節數三分之一的科目；缺課只計${COUNTED_LEAVE_TEXT}。「超過門檻」0 表示剛好達到。「預警」「提醒」兩段還沒達 1/3，另列出達 1/3 還差幾節。`,
      ...(hasMajor ? ['本表含勾選「重大變故」的事假；是否排除須經學生事務相關會議通過（評量辦法第25條第1項但書）。'] : []),
      ...(rows.some((r) => r.mark) || details.some((d) => d.marks.includes('實際課名')) ? [`多元選修、分組課程：${ELECTIVE_NOTE}。`] : []),
      ...(scope === 'class' ? [CLASS_WARNING] : []),
    ],
  };
}

/** 附錄只留需要的節（#521、#530）：各科總表只有法規；班級總表是法規和本次使用的資料（不含行事曆） */
const appendixOf = (b, scope) => (b ? { ...b, own: [], data: scope === 'class' ? b.classData ?? [] : [] } : null);

const CLASS_WARNING = '本表含全班資料，不可提供給家長。';
/** 要印的說明：整段取消時，不得提供家長的警語照印 */
const notesOf = (m) => (picker(m.omit)('notes') ? m.notes : m.notes.filter((n) => n === CLASS_WARNING));
/** 表格欄位：Word 與 Excel 共用（width 是 Word 欄寬比重）。座號、姓名、科目固定印出 */
function columns(m) {
  const has = picker(m.omit);
  return [
    ...(m.scope === 'class' ? [{ key: 'seat', label: '座號', width: 5, num: true }, { key: 'name', label: '姓名', width: 9 }] : []),
    { key: 'subject', label: '科目', width: 8 },
    { key: 'teachers', label: '任課教師', width: 9 },
    { key: 'total', label: '應出席節數', width: 8, num: true },
    { key: 'absent', label: '曠課', width: 5, num: true },
    { key: 'personal', label: '事假', width: 5, num: true },
    { key: 'missing', label: '缺', width: 4, num: true },
    { key: 'numerator', label: m.scope === 'class' ? '缺曠事假節數' : '缺課節數', width: m.scope === 'class' ? 7 : 5, num: true },
    { key: 'ratio', label: m.scope === 'class' ? '缺曠事假比例' : '缺課比例', width: m.scope === 'class' ? 13 : 7, num: true },   // 班級總表這欄多一條短條
    { key: 'over', label: m.scope === 'class' ? '超過 1/3 節數' : '超過門檻', width: 6, num: true },
    { key: 'reachedOn', label: '達標日期', width: 13 },
    ...(m.hasMajor ? [{ key: 'still', label: '排除重大變故後', width: 11.5 }] : []),
    ...(m.hasDecision ? [{ key: 'decision', label: '學校決定', width: 16 }] : []),
  ].filter((c) => ['seat', 'name', 'subject', 'decision'].includes(c.key) || has(`list.${c.key}`));
}
const cellOf = (r, key) => (key === 'subject' ? `${r.mark ? `${r.subject}（${r.mark}）` : r.subject}${r.appeal}`
  : key === 'decision' ? (r.decision ? `${r.decision.text}${r.decision.basis ? `（${r.decision.basis}）` : ''}` : '')
  : key === 'ratio' ? r.ratioText : key === 'still' ? (r.stillReached ? '仍達標' : '未達') : r[key]);
/** 已達 1/3 名單下方的缺課明細（含勾選但沒達任何門檻的其他科目） */
const detailLines = (m) => ['reached', 'other'].flatMap((list) => m.details.filter((d) => d.list === list).map((d) => [
  ({ reached: '已達 1/3', other: '未達提醒' })[list],
  m.scope === 'class' ? `${d.seat} ${d.name}` : d.name,
  `${d.subject}${d.appeal}`,
  `${d.numerator}／${d.total}`,
  `${d.dates}${d.marks ? `（${d.marks}）` : ''}`,
]));
/** 預警、提醒兩段（Issue 503）：各有標題，寫明達 1/3 還差幾節 */
const EARLY = [['near', '預警'], ['remind', '提醒']];
const earlyTitle = (label) => `${label}（尚未達 1/3）`;
const earlyEmpty = (label) => `目前沒有${label}的科目`;
const earlyHead = (m) => ['學生', '科目', '缺課／應出席節數', '達 1/3 還差幾節', '缺課日期（節次）'].slice(m.scope === 'class' ? 0 : 1);
const earlyLines = (m, list) => m.details.filter((d) => d.list === list).map((d) => [
  `${d.seat} ${d.name}`,
  `${d.subject}${d.appeal}`,
  `${d.numerator}／${d.total}`,
  `還差 ${d.short} 節`,
  `${d.dates}${d.marks ? `（${d.marks}）` : ''}`,
].slice(m.scope === 'class' ? 0 : 1));
const EARLY_WIDTH = [0.12, 0.13, 0.12, 0.11, 0.52];
const DETAIL_HEAD = ['名單', '學生', '科目', '缺課／應出席節數', '缺課日期（節次）'];
const DETAIL_KEYS = ['level', null, null, 'count', 'dates'];
/** 缺課明細只留勾選的欄 */
const pickDetail = (m, cells) => cells.filter((_, i) => DETAIL_KEYS[i] == null || picker(m.omit)(`details.${DETAIL_KEYS[i]}`));
const detailTitle = (m) => `缺課明細（已達 1/3${m.details.some((d) => d.list === 'other') ? '與勾選的其他科目' : ''}，括號為節次）`;
const emptyText = (m) => (m.scope === 'class' ? '目前沒有學生有科目缺課達 1/3' : '目前沒有缺課達 1/3 的科目');
const skippedText = (m) => (m.skipped.length
  ? `下列未列入（尚未能判定）：${m.skipped.map((s) => `${m.scope === 'class' ? `${s.seat} ${s.name} ` : ''}${s.subject}（${s.reason}）`).join('；')}`
  : '');
const who = (m) => (m.scope === 'student'
  ? `${m.className}　${m.student.seat ?? ''} 號　${m.student.name ?? ''}（學號 ${m.student.studentNo ?? '—'}）`
  : `${m.className}　已達 1/3：${m.studentCount} 人、${m.rows.length} 人次　預警 ${m.warned.filter((w) => w.level === 'near').length} 人次　提醒 ${m.warned.filter((w) => w.level === 'remind').length} 人次`);

/** 最後一張表的末兩列、後面的空行與說明（最後一段除外）加 keepNext */
function keepTail(body, notes) {
  if (!notes) return body;
  const add = (xml) => xml.replace(/<w:p>(<w:pPr>(<w:pStyle [^>]*\/>)?)?/g, (all, ppr, style) => (ppr ? `<w:p><w:pPr>${style ?? ''}<w:keepNext/>` : '<w:p><w:pPr><w:keepNext/></w:pPr>')).replace(/<w:keepNext\/><w:keepNext\/>/g, '<w:keepNext/>');
  let t = -1;
  body.forEach((x, i) => { if (x.startsWith('<w:tbl>')) t = i; });
  return body.map((x, i) => {
    if (i === t) { const rows = x.split('<w:tr>'); const n = Math.max(1, rows.length - 2); return [...rows.slice(0, n), ...rows.slice(n).map(add)].join('<w:tr>'); }
    return i > t && i < body.length - 1 && x.startsWith('<w:p>') ? add(x) : x;
  });
}

export function renderSummaryDocx(m) {
  const landscape = m.scope === 'class';
  const W = landscape ? PAGE.landscapeWidth : PAGE.width;
  const cols = columns(m);
  const sum = cols.reduce((a, c) => a + c.width, 0);
  const widths = cols.map((c) => Math.floor((W * c.width) / sum));
  widths[widths.length - 1] += W - widths.reduce((a, b) => a + b, 0);
  const BREAK = { 應出席節數: '應出席\n節數', 缺課比例: '缺課\n比例', 超過門檻: '超過\n門檻', 缺曠事假節數: '缺曠事假\n節數', 缺曠事假比例: '缺曠事假\n比例', '超過 1/3 節數': '超過 1/3\n節數', 排除重大變故後: '排除重大\n變故後', '缺課／應出席節數': '缺課／\n應出席節數' };
  const th = (content) => ({ content: BREAK[content] ?? content, fill: HEAD, color: INK, b: true, align: 'center', sz: SZ.dense });
  const td = (content, c) => ({ content: (c.key === 'reachedOn' ? String(content).replace(' ', '\n') : content) ?? '', sz: SZ.dense, align: c.num ? 'center' : undefined });
  const has = picker(m.omit);
  const notes = notesOf(m);
  const detailW = [0.11, 0.12, 0.11, 0.12].map((k) => Math.floor(W * k)).concat(W - [0.11, 0.12, 0.11, 0.12].reduce((a, k) => a + Math.floor(W * k), 0));
  const body = [
    docHead({ org: [m.schoolName, m.scope === 'class' ? '' : m.termLabel].filter(Boolean).join('　'), title: m.title, who: who(m), status: [m.dataDates, `製表 ${m.generatedAtText}`].filter(Boolean).join('　｜　') }),
    ...(has('list') ? [docSection(m.scope === 'class' ? '缺課已達 1/3' : '已達 1/3'), table([
      cols.map((c) => th(c.label)),
      ...(m.rows.length ? m.rows.map((r) => cols.map((c, i) => (c.key === 'ratio' && m.scope === 'class'
        ? gaugeCell({ fraction: r.ratio, ratio: r.ratioText, level: 'reached' }, widths[i])
        : td(cellOf(r, c.key), c)))) : [[{ content: emptyText(m), span: cols.length, align: 'center' }]]),
    ], widths, { headerRows: 1 })] : []),
    ...(detailLines(m).length && has('details') ? [
      docSection(detailTitle(m)),
      table([DETAIL_HEAD.map(th), ...detailLines(m).map((d) => d.map((v, i) => ({ content: v, sz: SZ.dense, align: i === 3 ? 'center' : undefined })))].map((row) => pickDetail(m, row)),
        fitWidths(pickDetail(m, detailW), W), { headerRows: 1 }),
    ] : []),
    ...(has('list') ? EARLY.flatMap(([list, label]) => {
      const head = earlyHead(m);
      const lines = earlyLines(m, list);
      const widths = fitWidths(EARLY_WIDTH.slice(m.scope === 'class' ? 0 : 1).map((k) => Math.floor(W * k)), W);
      return [docSection(earlyTitle(label)), table([
        head.map(th),
        ...(lines.length ? lines.map((line) => line.map((v, i) => ({ content: v, sz: SZ.dense, align: i < line.length - 1 && i > 0 ? 'center' : undefined })))
          : [[{ content: earlyEmpty(label), span: head.length, align: 'center' }]]),
      ], widths, { headerRows: 1 })];
    }) : []),
    para('', { after: 0 }),
    ...notes.map((n) => para({ text: n, color: MUTE, sz: SZ.note }, { after: 20 })),
    ...(m.skipped.length ? [para({ text: skippedText(m), color: STATUS.reached.text, sz: SZ.dense, b: true }, { before: 80, after: 0 })] : []),
  ];
  return buildDocx({ body: [...keepTail(body, notes.length), ...basisDocx(m.appendix, W)], footer: pageFooter(`資料指紋 ${m.fingerprintShort || '—'}`, W), landscape, title: m.title, created: m.generatedAt });
}

export function renderSummaryXlsx(m) {
  const cols = columns(m);
  const n = cols.length;
  const sh = new Sheet('總表');
  sh.merge(1, 1, 1, n, { v: m.title, s: 'title' });
  sh.merge(2, 1, 2, n, { v: [m.schoolName, m.scope === 'class' ? '' : m.termLabel, who(m)].filter(Boolean).join('　'), s: 'sub' });
  sh.merge(3, 1, 3, n, { v: [m.dataDates, `製表 ${m.generatedAtText}`, `資料指紋 ${m.fingerprintShort || '—'}`].filter(Boolean).join('　｜　'), s: 'note' });
  const has = picker(m.omit);
  const L = (key) => colName(cols.findIndex((c) => c.key === key) + 1);
  const shown = (...keys) => keys.every((k) => cols.some((c) => c.key === k));   // 公式用到的欄都有印才寫公式
  let r = 5;
  if (has('list')) {
    sh.merge(4, 1, 4, n, { v: m.scope === 'class' ? '缺課已達 1/3' : '已達 1/3', s: 'sub' });
    sh.row(5, cols.map((c) => c.label), 'th');
    sh.freeze = { row: 6, col: 1 };
    sh.printTitleRows = [5, 5];
    r = 6;
  }
  for (const row of has('list') ? m.rows : []) {
    sh.row(r, cols.map((c) => {
      if (c.key === 'numerator') return { v: row.numerator, ...(shown('absent', 'personal', 'missing') ? { f: `${L('absent')}${r}+${L('personal')}${r}+${L('missing')}${r}` } : {}), s: 'tdn' };
      if (c.key === 'ratio') return { v: row.ratio, ...(shown('numerator', 'total') ? { f: `${L('numerator')}${r}/${L('total')}${r}` } : {}), s: 'pct' };
      if (c.key === 'over') return { v: row.over, ...(shown('numerator', 'total') ? { f: `${L('numerator')}${r}-ROUNDUP(${L('total')}${r}/3,0)` } : {}), s: 'tdn' };
      return { v: cellOf(row, c.key), s: c.num ? 'tdn' : 'td' };
    }));
    r++;
  }
  if (has('list') && !m.rows.length) { sh.merge(r, 1, r, n, { v: emptyText(m), s: 'tdc' }); r++; }
  // 班級總表：缺課比例加 Excel 內建的資料橫條，排序、篩選後條還是對的
  if (has('list') && m.scope === 'class' && m.rows.length && shown('ratio')) sh.dataBar(`${L('ratio')}6:${L('ratio')}${r - 1}`, GAUGE.fill);
  r++;
  for (const note of [...notesOf(m), ...(m.skipped.length ? [skippedText(m)] : [])]) { sh.merge(r, 1, r, n, { v: note, s: 'note' }); r++; }
  sh.layout({ caps: {} });
  const early = has('list') ? EARLY.map(([list, label]) => {
    const e = new Sheet(label);
    const head = earlyHead(m);
    const lines = earlyLines(m, list);
    (m.scope === 'class' ? [12, 16, 16, 16, 70] : [16, 16, 16, 70]).forEach((w, i) => e.width(i + 1, w));
    e.merge(1, 1, 1, head.length, { v: earlyTitle(label), s: 'title' });
    e.row(3, head, 'th');
    e.freeze = { row: 4, col: 1 };
    e.printTitleRows = [3, 3];
    lines.forEach((line, i) => e.row(4 + i, line, 'td'));
    if (!lines.length) e.merge(4, 1, 4, head.length, { v: earlyEmpty(label), s: 'tdc' });
    e.layout();
    return e;
  }) : [];
  const extra = [...early, ...basisSheets(m.appendix)];
  if (!detailLines(m).length || !has('details')) return buildXlsx([sh, ...extra], { title: m.title, created: m.generatedAt });
  const d = new Sheet('缺課明細');
  const detailW = pickDetail(m, [10, 16, 16, 14, 80]);
  detailW.forEach((w, i) => d.width(i + 1, w));
  d.merge(1, 1, 1, detailW.length, { v: detailTitle(m), s: 'title' });
  d.row(3, pickDetail(m, DETAIL_HEAD), 'th');
  d.freeze = { row: 4, col: 1 };
  d.printTitleRows = [3, 3];
  detailLines(m).forEach((line, i) => d.row(4 + i, pickDetail(m, line), 'td'));
  d.layout();
  return buildXlsx([sh, d, ...extra], { title: m.title, created: m.generatedAt });
}
