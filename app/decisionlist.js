// 人工決定紀錄的白話版（#330）：清單、下載、報表附件共用。只把 data.decisions 翻成看得懂的句子，不改任何資料。
import { decisionsOf, majorReviewOf, appealsOf, APPEAL_RESULTS } from './decisions.js';
import { html, fmtDate } from './ui.js';
import { settingLabel, NOT_DECISIONS } from './settings-reset.js';
import { csvCell, taiwanStamp } from './roll.js';
import { LEAVE_TYPES } from '../src/index.js';

/** 和某位學生有關的事（依 key 的 classId、studentId） */
const STUDENT_KINDS = new Set(['major', 'absence', 'roll', 'warning', 'appeal', 'student']);
/** 全校共用的事，任何報表都要列 */
const SCHOOL_KINDS = new Set(['calendar', 'calendarDeleted', 'rule', 'setting', 'semester', 'final']);

const ACT = { add: '', change: '修改', remove: '刪除' };
const md = (date) => (date ? fmtDate(date, false) : '');

/** 會議名稱、日期、字號、決議 → 一句依據 */
export function reviewText(r) {
  if (!r) return '';
  return [`${md(r.date)} ${r.meeting}`.trim(), r.resolution, r.docNo ? `字號 ${r.docNo}` : ''].filter(Boolean).join('・');
}

/** 紀錄的對象：班級、學生、內容。移除的紀錄沒有值，往前找同一鍵最後一次的值 */
function subjectsOf(data, list, i) {
  const rec = list[i];
  const [kind, a, b, c, d] = rec.key.split('|');
  let value = rec.value;
  for (let j = i - 1; value === undefined && j >= 0; j--) if (list[j].key === rec.key) value = list[j].value;
  let classId = null;
  let studentId = null;
  if (kind === 'major' || kind === 'student') { classId = a; studentId = b; }
  else if (kind === 'absence' || kind === 'roll') { classId = a; studentId = value?.studentId ?? null; }
  else if (kind === 'warning' || kind === 'appeal') { classId = value?.classId ?? null; studentId = value?.studentId ?? null; }
  else if (kind === 'mark' || kind === 'subject' || kind === 'class') classId = a;
  return { kind, a, b, c, d, value, classId, studentId };
}

const nameOf = (data, classId, studentId) => {
  const cls = (data.classes ?? []).find((x) => x.id === classId);
  const st = cls?.students?.find((s) => s.id === studentId);
  return st?.name ?? (studentId ? '（名單已移除的學生）' : '');
};
const className = (data, classId) => (data.classes ?? []).find((x) => x.id === classId)?.name ?? '（已移除的班級）';
const moveClass = (data, key) => data.school?.classes?.[key]?.className ?? key;
const slot = (s) => (s?.date ? `${md(s.date)} 第 ${s.period} 節` : '');

const WEEKDAY = { 1: '週一', 2: '週二', 3: '週三', 4: '週四', 5: '週五', 6: '週六', 7: '週日' };
const STUDENT_FIELDS = { seat: '座號', studentNo: '學號', name: '姓名', enrolledFrom: '轉入日期', suspendFrom: '休學起日', suspendTo: '復學日期' };
const DATE_FIELDS = new Set(['enrolledFrom', 'suspendFrom', 'suspendTo']);
/** 改了哪幾欄：「座號 3 → 4」；姓名只說改過（紀錄裡沒有字） */
function studentChanges(was = {}, now = {}) {
  const show = (k, v) => (v === '' || v === null || v === undefined ? '空白' : DATE_FIELDS.has(k) ? md(v) : v);
  return Object.entries(STUDENT_FIELDS).filter(([k]) => (was[k] ?? '') !== (now[k] ?? ''))
    .map(([k, label]) => (k === 'name' ? '姓名改過' : `${label} ${show(k, was[k])} → ${show(k, now[k])}`)).join('、');
}
const cellText = (c) => {
  if (!c) return '沒課';
  if ('odd' in c || 'even' in c) return `單週 ${c.odd?.s ?? '沒課'}／雙週 ${c.even?.s ?? '沒課'}`;
  return c.s;
};
const versionText = (v) => (v ? `${md(v.startDate)}～${md(v.endDate)}` : '');

/** 一筆紀錄 → { what, basis } */
function describe(data, rec, x) {
  const who = () => nameOf(data, x.classId, x.studentId);
  const v = x.value;
  const verb = (add) => (rec.act === 'add' ? add : `${ACT[rec.act]}${add}`);
  switch (x.kind) {
    case 'class': {
      const label = v?.name ?? rec.was?.name ?? className(data, x.a);
      const grade = rec.act === 'change' && rec.was?.grade !== v?.grade ? `（年級 ${rec.was?.grade ?? '空白'} → ${v?.grade ?? '空白'}）` : '';
      const renamed = rec.act === 'change' && rec.was?.name !== v?.name ? `${rec.was?.name} → ` : '';
      return { what: `${{ add: '新增', change: '修改', remove: '刪除' }[rec.act]}班級：${renamed}${label}${grade}`, basis: '' };
    }
    case 'student': {
      const now = v ?? rec.was ?? {};
      const name = nameOf(data, x.classId, x.studentId);
      const head = `${{ add: '名單新增', change: '修改名單', remove: '名單刪除' }[rec.act]}：${className(data, x.a)} ${now.seat ? `${now.seat} 號 ` : ''}${name}`.replace(/ +$/, '');
      return { what: rec.act === 'change' ? `${head}（${studentChanges(rec.was, v)}）` : head, basis: '' };
    }
    case 'ttver': return { what: `${{ add: '新增', change: '修改', remove: '刪除' }[rec.act]}課表版本：${moveClass(data, x.a)} ${rec.act === 'change' ? `${versionText(rec.was)} → ` : ''}${versionText(v ?? rec.was)}`, basis: '' };
    case 'ttcell': {
      const now = rec.act === 'remove' ? null : v;
      const old = rec.act === 'add' ? null : rec.was;
      const change = cellText(old) === cellText(now) ? `${cellText(now)}（任課老師改過）` : `${cellText(old)} → ${cellText(now)}`;
      return { what: `修改課表格子：${moveClass(data, x.a)} ${WEEKDAY[x.c] ?? x.c}第 ${x.d} 節 ${change}`, basis: '' };
    }
    case 'major': return { what: `${verb('重大變故')}${v?.review ? '審議資料' : '標記'}：${who()} ${md(x.c)} 第 ${x.d} 節`, basis: reviewText(v?.review) };
    case 'absence': return { what: `${verb('手動登記缺曠')}：${who()} ${md(v?.date)} 第 ${v?.period} 節 ${LEAVE_TYPES[v?.type] ?? v?.type ?? ''}`, basis: v?.note ?? '' };
    case 'roll': return { what: `${verb('點名修改')}：${who()} ${md(v?.date)} 第 ${v?.period} 節`, basis: v?.reason ?? '' };
    case 'move': return { what: `${verb('調課')}：${moveClass(data, x.a)} ${slot(v?.from)} → ${slot(v?.to)}${v?.cancelled ? '（取消）' : v?.pending ? '（待確認）' : ''}`, basis: '' };
    case 'mark': return { what: `${verb('課表標記')}：${className(data, x.a)} ${md(x.b)} ${v?.label ?? ''}`.trim(), basis: '' };
    case 'subject': return { what: `${verb('科目設定')}：${className(data, x.a)}`, basis: '' };
    case 'calendar': return { what: `${verb('行事曆手動標記')}：${md(x.a)}${v?.label ? ` ${v.label}` : ''}`, basis: '' };
    case 'calendarDeleted': return { what: rec.act === 'remove' ? '復原刪掉的行事曆標記' : '刪除行事曆標記', basis: '' };
    case 'rule': return { what: verb('修正規則'), basis: '' };
    case 'setting': return { what: `修改設定：${settingLabel(x.a)}`, basis: '' };
    case 'semester': return { what: `${verb('學期資料')}：${{ startDate: '開學日', endDate: '休業式日', label: '學期名稱', year: '學年度', term: '學期' }[x.a] ?? '其他'}${v ? ` ${v}` : ''}`, basis: '' };
    case 'warning': return { what: `${verb('預警通知')}：${who()} ${md(v?.date)} ${v?.method ?? ''}（${v?.subject || '不分科'}）`, basis: '—' };
    case 'appeal': return { what: `${verb('申復結果')}：${who()} ${md(v?.date)} ${v?.subject ?? ''} ${APPEAL_RESULTS[v?.result] ?? ''}`, basis: v?.basis ?? '' };
    case 'final': return { what: v?.unlocked ? '解除學期最終定案' : '學期最終定案', basis: v?.unlocked?.reason ?? '' };
    default: return { what: rec.key, basis: '' };
  }
}

/**
 * 清單（新的在前）：[{ at, time, by, kind, what, basis }]
 * @param {{ classId?: string, studentIds?: Iterable<string> }} [scope] 只留和這些學生、這一班有關的，加上全校性的；不給＝全部
 */
export function decisionRows(data, scope) {
  const list = decisionsOf(data);
  const ids = scope?.studentIds ? new Set(scope.studentIds) : null;
  const rows = [];
  list.forEach((rec, i) => {
    const x = subjectsOf(data, list, i);
    if (x.kind === 'setting' && NOT_DECISIONS.has(x.a)) return;
    if (x.kind === 'semester' && x.a === 'src') return;   // 舊版記進去的日期來源（#504），清單不列
    if (scope && !SCHOOL_KINDS.has(x.kind)) {
      if (scope.classId && x.classId !== null && x.classId !== scope.classId) return;
      if (['move', 'ttver', 'ttcell'].includes(x.kind) && scope.classKey && x.a !== scope.classKey) return;
      if (STUDENT_KINDS.has(x.kind) && ids && !ids.has(x.studentId)) return;
    }
    rows.push({ at: rec.at, time: taiwanStamp(rec.at), by: rec.by ?? '', kind: x.kind, ...describe(data, rec, x) });
  });
  return rows.reverse();
}

export function decisionCsv(rows) {
  const lines = [['時間', '操作者', '決定', '依據'], ...rows.map((r) => [r.time, r.by, r.what, r.basis])];
  return `\ufeff${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

// ---- 事實與學校決定

/** 同一科有多筆申復結果時，以日期最晚的為準（同一天以後記的為準） */
export function latestAppeal(data, classId, studentId, subject) {
  return appealsOf(data).filter((a) => a.classId === classId && a.studentId === studentId && a.subject === subject)
    .sort((a, b) => a.date.localeCompare(b.date)).at(-1) ?? null;
}

/** 這一班申復改判「不以零分計」的 ['學生id|科目']（同科以最新一筆為準），下載的名單加註用 */
export function overturnedSubjects(data, classId) {
  const keys = appealsOf(data).filter((a) => a.classId === classId && latestAppeal(data, classId, a.studentId, a.subject)?.result === 'changed')
    .map((a) => `${a.studentId}|${a.subject}`);
  return [...new Set(keys)];
}

export const WAIVED_TEXT = '改判：不以零分計';

/** 申復改判的科目照算在已達 1/3、人數不變，名單上在該科旁加註（使用者 2027-01-01「照算但加註」）。沒改判回傳空字串 */
export const waivedNote = (data, classId, studentId, subject) => (latestAppeal(data, classId, studentId, subject)?.result === 'changed' ? WAIVED_TEXT : '');
export const waivedTag = (data, classId, studentId, subject) => {
  const note = waivedNote(data, classId, studentId, subject);
  return note ? html` <span class="tag waived">${note}</span>` : '';
};

/**
 * 某學生某科的「學校決定」：有審議通過的重大變故不計、或有申復結果時才有；沒有回傳 null。
 * result 要用正式結果（model.js 的 formalResult：沒審議的重大變故不算）。
 * 暫停判定的科目算不出事實，只帶申復結果（numerator、total 是 null）。
 * @returns {{ excluded: number, numerator: number|null, total: number|null, reached: boolean|null, appeal: object|null, basis: string[] }|null}
 */
export function schoolDecision(data, cls, result, studentId, subject, mode) {
  const st = result?.students?.find((s) => s.student.id === studentId);
  const sr = st?.subjects.find((s) => s.subject === subject);
  if (!sr) return null;
  const appeal = latestAppeal(data, cls.id, studentId, subject);
  const m = sr.hold?.length ? null : sr.modes[mode].majorExcluded;
  if (!m?.excludedMajor && !appeal) return null;
  const used = st.absences.filter((a) => a.subject === subject && a.majorEvent && a.type === 'personal' && a.counted?.[mode]);
  const basis = [...new Set(used.map((a) => reviewText(majorReviewOf(cls, studentId, a.date, a.period))).filter(Boolean))];
  if (appeal) basis.push(`${md(appeal.date)} ${appeal.basis}`);
  return { excluded: m?.excludedMajor ?? 0, numerator: m?.numerator ?? null, total: m?.total ?? null, reached: appeal?.result === 'changed' ? false : m?.reached ?? null, appeal, basis };
}

/** 一句話：「不計 2 節（重大變故）→ 24／72，未達」。申復改判後一律只寫「不以零分計」（使用者 2027-01-01） */
export function decisionText(d) {
  if (d.appeal?.result === 'changed') return '改判：不以零分計';
  const parts = [];
  if (d.excluded) parts.push(`不計 ${d.excluded} 節（重大變故）→ ${d.numerator}／${d.total}，${d.reached ? '已達 1/3' : '未達 1/3'}`);
  if (d.appeal) parts.push('申復維持原判定');
  return parts.join('；');
}
