// 缺課達 1/3 科目總表（使用者 2026-12-26）：每生一張、全班一張，只列已達 1/3 的科目，依下載時選的那一種算法。
// 不做新的判定，數字直接取自引擎結果；輸出前核對「合計＝曠＋事＋缺」，不一致就停止。

import { buildDocx, para, table } from './docx-writer.js';
import { Sheet, buildXlsx, colName } from './xlsx-writer.js';
import { MODES, MODE_LABELS, officialModeOf, deductionText } from '../constants.js';
import { formatDate, formatDateTime, TRIAL_TEXT, COUNTED_LEAVE_TEXT, dataFingerprint } from './model.js';
import { dateItems } from './warning.js';
import { enrollmentText } from '../enrollment.js';

/**
 * @param {object} result computeClass(input) 的結果
 * @param {object} opts
 * @param {string} [opts.studentId] 給了就是個人總表，省略是全班總表
 * @param {'narrow'|'broad'|'loose'} [opts.mode] 省略＝學校正式判定的算法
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

  const rows = [];
  const warned = [];    // 預警名單：達預警門檻、未達 1/3
  const details = [];   // 零分與預警名單每一筆缺席的日期與節次（使用者 2026-12-26）
  const skipped = [];   // 沒列入的要寫在表上，避免看起來像「沒有」
  for (const st of students) {
    const who = { studentId: st.student.id, seat: st.student.seat ?? '', name: st.student.name ?? '' };
    if (st.pendingVerify) { skipped.push({ ...who, subject: '全部科目', reason: '缺曠待驗算' }); continue; }
    for (const sr of [...st.subjects].sort((a, b) => order.indexOf(a.subject) - order.indexOf(b.subject))) {
      if (sr.hold?.length) { skipped.push({ ...who, subject: sr.subject, reason: `暫停判定（${sr.hold[0].message}）` }); continue; }
      const r = sr.modes[mode].noExclusion;
      if (!r.reached && r.level !== 'near') continue;
      const used = new Set(r.absenceIds);
      const marks = [
        r.provisionalMissing ? `含${r.awaitingLeave ? '待補假' : '暫定'}的缺 ${r.provisionalMissing} 節` : '',
        enrollmentText(st.student),
        result.subjects.find((s) => s.subject === sr.subject)?.elective ? '請人工對照修課名單' : '',
      ].filter(Boolean).join('；');
      details.push({
        ...who, subject: sr.subject, list: r.reached ? 'reached' : 'near',
        numerator: r.numerator, total: r.total,
        dates: dateItems(st.absences.filter((a) => used.has(a.id))).join('、'), marks,
      });
      if (!r.reached) { warned.push({ ...who, subject: sr.subject, numerator: r.numerator, total: r.total }); continue; }
      const counted = r.absent + r.personal + (r.missing ?? 0);
      if (counted !== r.numerator || r.absenceIds.length !== r.numerator) {
        throw new Error(`總表自我核對不一致，已停止輸出：${who.name} ${sr.subject}`);
      }
      const ex = sr.modes[mode].majorExcluded;
      const threshold = Math.ceil(r.total / 3);
      rows.push({
        ...who, subject: sr.subject,
        teachers: (result.subjects.find((s) => s.subject === sr.subject)?.teachers ?? []).join('、'),
        total: r.total, absent: r.absent, personal: r.personal, missing: r.missing ?? 0, numerator: r.numerator,
        ratio: r.numerator / r.total, ratioText: `${((r.numerator * 100) / r.total).toFixed(1)}%`,
        threshold, over: r.numerator - threshold,
        reachedOn: r.crossing ? `${fd(r.crossing.date)} 第${r.crossing.period}節` : '—',
        majorCount: r.numerator - ex.numerator,
        stillReached: ex.reached,
      });
    }
  }

  const types = meta.markTypes ?? {};
  const generatedAt = opts.generatedAt ?? new Date().toISOString();
  const fingerprint = opts.fingerprint ?? dataFingerprint(opts.input);
  const hasMajor = rows.some((r) => r.majorCount > 0);
  const student = scope === 'student' ? { ...students[0].student } : null;
  const ruleText = deductionText(meta.modeRules, types, mode);
  return {
    scope, mode, modeLabel: MODE_LABELS[mode], officialMode, trial, ruleText,
    title: `缺課達 1/3 科目總表${trial ? `（${TRIAL_TEXT}）` : ''}`,
    schoolName: opts.schoolName ?? '', termLabel: opts.termLabel ?? '', className: opts.className ?? '',
    dataDates: opts.dataDates ?? '',
    student, rows, warned, details, skipped, hasMajor,
    studentCount: new Set(rows.map((r) => r.studentId)).size,
    generatedAt, generatedAtText: formatDateTime(generatedAt, ds),
    fingerprintShort: fingerprint ? fingerprint.slice(0, 16) : '',
    notes: [
      `算法：「${MODE_LABELS[mode]}」（${ruleText}）${trial ? `。${TRIAL_TEXT}；本校正式判定依「${MODE_LABELS[officialMode]}」` : ''}。`,
      `上表只列缺課已達該科總節數三分之一的科目（合計 × 3 ≥ 總節數）；缺課只計${COUNTED_LEAVE_TEXT}。「超過門檻」0 表示剛好達到。缺席明細另含預警（達預警門檻、未達 1/3）。`,
      ...(hasMajor ? ['本表含勾選「重大變故」的事假；是否排除須經學生事務相關會議通過（評量辦法第25條第1項但書）。'] : []),
      ...(scope === 'class' ? ['本表含全班資料，不可提供給家長。'] : []),
    ],
  };
}

/** 表格欄位：Word 與 Excel 共用（width 是 Word 欄寬比重） */
function columns(m) {
  return [
    ...(m.scope === 'class' ? [{ key: 'seat', label: '座號', width: 5, num: true }, { key: 'name', label: '姓名', width: 9 }] : []),
    { key: 'subject', label: '科目', width: 9 },
    { key: 'teachers', label: '任課教師', width: 9 },
    { key: 'total', label: '總節數', width: 6, num: true },
    { key: 'absent', label: '曠課', width: 5, num: true },
    { key: 'personal', label: '事假', width: 5, num: true },
    { key: 'missing', label: '缺', width: 5, num: true },
    { key: 'numerator', label: '合計', width: 5, num: true },
    { key: 'ratio', label: '缺席比例', width: 7, num: true },
    { key: 'over', label: '超過門檻', width: 7.5, num: true },
    { key: 'reachedOn', label: '達標日期', width: 14 },
    ...(m.hasMajor ? [{ key: 'still', label: '排除重大變故後', width: 11.5 }] : []),
  ];
}
const cellOf = (r, key) => (key === 'ratio' ? r.ratioText : key === 'still' ? (r.stillReached ? '仍達標' : '未達') : r[key]);
/** 名單下方的缺席明細：先列已達 1/3，再列預警 */
const detailLines = (m) => ['reached', 'near'].flatMap((list) => m.details.filter((d) => d.list === list).map((d) => [
  list === 'reached' ? '已達 1/3' : '預警',
  m.scope === 'class' ? `${d.seat} ${d.name}` : d.name,
  d.subject,
  `${d.numerator}／${d.total}`,
  `${d.dates}${d.marks ? `（${d.marks}）` : ''}`,
]));
const DETAIL_HEAD = ['名單', '學生', '科目', '缺課／總節數', '缺席日期（節次）'];
const emptyText = (m) => (m.scope === 'class' ? '目前沒有學生有科目缺課達 1/3' : '目前沒有缺課達 1/3 的科目');
const skippedText = (m) => (m.skipped.length
  ? `下列未列入（尚未能判定）：${m.skipped.map((s) => `${m.scope === 'class' ? `${s.seat} ${s.name} ` : ''}${s.subject}（${s.reason}）`).join('；')}`
  : '');
const who = (m) => (m.scope === 'student'
  ? `${m.className}　${m.student.seat ?? ''} 號　${m.student.name ?? ''}（學號 ${m.student.studentNo ?? '—'}）`
  : `${m.className}　${m.studentCount} 人、${m.rows.length} 科次`);

export function renderSummaryDocx(m) {
  const landscape = m.scope === 'class';
  const W = landscape ? 15138 : 10466;
  const cols = columns(m);
  const sum = cols.reduce((a, c) => a + c.width, 0);
  const widths = cols.map((c) => Math.floor((W * c.width) / sum));
  widths[widths.length - 1] += W - widths.reduce((a, b) => a + b, 0);
  const th = (content) => ({ content, fill: '1F3A5F', color: 'FFFFFF', b: true, align: 'center', sz: 16 });
  const td = (content, c) => ({ content: content ?? '', sz: 17, align: c.num ? 'center' : undefined });
  const body = [
    para({ text: [m.schoolName, m.termLabel].filter(Boolean).join('　'), color: '667085', sz: 20 }, { align: 'center', after: 40 }),
    para({ text: m.title, b: true, sz: 32, color: m.trial ? 'B54708' : '1F3A5F' }, { align: 'center', after: 60 }),
    para({ text: who(m), sz: 22 }, { align: 'center', after: 40 }),
    para({ text: [m.dataDates, `製表 ${m.generatedAtText}`].filter(Boolean).join('　｜　'), color: '667085', sz: 16 }, { align: 'center', after: 120 }),
    table([
      cols.map((c) => th(c.label)),
      ...(m.rows.length ? m.rows.map((r) => cols.map((c) => td(cellOf(r, c.key), c))) : [[{ content: emptyText(m), span: cols.length, align: 'center', sz: 18 }]]),
    ], widths, { headerRows: 1 }),
    ...(m.details.length ? [
      para({ text: `缺席明細（已達 1/3 與預警，括號為節次）`, b: true, sz: 20 }, { before: 160, after: 60 }),
      table([DETAIL_HEAD.map(th), ...detailLines(m).map((d) => d.map((v, i) => ({ content: v, sz: 17, align: i === 3 ? 'center' : undefined })))],
        [0.09, 0.13, 0.13, 0.11].map((k) => Math.floor(W * k)).concat(W - [0.09, 0.13, 0.13, 0.11].reduce((a, k) => a + Math.floor(W * k), 0)), { headerRows: 1 }),
    ] : []),
    ...m.notes.map((n) => para({ text: n, color: '667085', sz: 16 }, { before: 60, after: 0 })),
    ...(m.skipped.length ? [para({ text: skippedText(m), color: 'B42318', sz: 17, b: true }, { before: 80, after: 0 })] : []),
    para({ text: `資料指紋 ${m.fingerprintShort || '—'}`, color: '667085', sz: 14 }, { before: 80, after: 0 }),
  ];
  return buildDocx({ body, landscape, margins: { top: 800, bottom: 800, left: 720, right: 720 }, title: m.title, created: m.generatedAt });
}

export function renderSummaryXlsx(m) {
  const cols = columns(m);
  const n = cols.length;
  const sh = new Sheet('總表');
  sh.merge(1, 1, 1, n, { v: m.title, s: 'title' });
  sh.merge(2, 1, 2, n, { v: [m.schoolName, m.termLabel, who(m)].filter(Boolean).join('　'), s: 'sub' });
  sh.merge(3, 1, 3, n, { v: [m.dataDates, `製表 ${m.generatedAtText}`, `資料指紋 ${m.fingerprintShort || '—'}`].filter(Boolean).join('　｜　'), s: 'note' });
  sh.row(5, cols.map((c) => c.label), 'th');
  sh.freeze = { row: 6, col: 1 };
  sh.printTitleRows = [5, 5];
  const L = (key) => colName(cols.findIndex((c) => c.key === key) + 1);
  let r = 6;
  for (const row of m.rows) {
    sh.row(r, cols.map((c) => {
      if (c.key === 'numerator') return { v: row.numerator, f: `${L('absent')}${r}+${L('personal')}${r}+${L('missing')}${r}`, s: 'tdn' };
      if (c.key === 'ratio') return { v: row.ratio, f: `${L('numerator')}${r}/${L('total')}${r}`, s: 'pct' };
      if (c.key === 'over') return { v: row.over, f: `${L('numerator')}${r}-ROUNDUP(${L('total')}${r}/3,0)`, s: 'tdn' };
      return { v: cellOf(row, c.key), s: c.num ? 'tdn' : 'td' };
    }));
    r++;
  }
  if (!m.rows.length) { sh.merge(r, 1, r, n, { v: emptyText(m), s: 'tdc' }); r++; }
  r++;
  for (const note of [...m.notes, ...(m.skipped.length ? [skippedText(m)] : [])]) { sh.merge(r, 1, r, n, { v: note, s: 'note' }); r++; }
  sh.layout({ caps: {} });
  if (!m.details.length) return buildXlsx([sh], { title: m.title, created: m.generatedAt });
  const d = new Sheet('缺席明細');
  [10, 16, 16, 14, 80].forEach((w, i) => d.width(i + 1, w));
  d.merge(1, 1, 1, 5, { v: '缺席明細（已達 1/3 與預警，括號為節次）', s: 'title' });
  d.row(3, DETAIL_HEAD, 'th');
  d.freeze = { row: 4, col: 1 };
  d.printTitleRows = [3, 3];
  detailLines(m).forEach((line, i) => d.row(4 + i, line, 'td'));
  d.layout();
  return buildXlsx([sh, d], { title: m.title, created: m.generatedAt });
}
