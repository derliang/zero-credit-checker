// 人工決定紀錄（#330）：每一次資料變更前後各拍一張「決定項目」的快照，不同的地方記進 data.decisions。
// 集中在這裡比對，任何一條改資料的路徑（含復原、清除）都記得到，不必在每個按鈕各寫一次。
// 一筆紀錄：{ at, by?, act: 'add'|'change'|'remove', kind, key, value? }。只記代號不記姓名。紀錄只增不刪。
// 另有兩種學校端的事實：預警通知（data.warnings）、申復申訴結果（data.appeals），以及重大變故的審議資料。
// 名單、轉入休學日期、班級、課表版本與格子只在「手動修改」時比對（change(fn, { manual: true })）：匯入整批換掉的不算人工決定。
// 這幾種的 change／remove 另記 was（改之前的值）；姓名與任課老師只存雜湊，看得出改過、不留字。
import { sha256Hex } from '../src/report/sha256.js';

export const decisionsOf = (data) => data.decisions ?? [];
export const warningsOf = (data) => data.warnings ?? [];
export const appealsOf = (data) => data.appeals ?? [];

const MANUAL = '人工登記';
/** 只影響報表版面或畫面、不影響計算與認定的設定，改了不記 */
const UI_SETTINGS = new Set(['schoolName', 'signers', 'schoolSummarySign', 'reportSections', 'warningNote', 'backupKeep', 'backupDays', 'defaultScope', 'defaultPage', 'defaultSort', 'autoSeat']);

const fromImport = (m) => String(m.source ?? '').startsWith('ics:') && !m.edited;

const code = (text) => (text ? sha256Hex(String(text)).slice(0, 8) : '');
const slotCode = (x) => (x?.subject ? { s: x.subject, ...(x.teacher ? { t: code(x.teacher) } : {}) } : null);
const cellCode = (cell) => (cell?.odd || cell?.even ? { odd: slotCode(cell.odd), even: slotCode(cell.even) } : slotCode(cell));

/** 手動改得到、但匯入也會整批換掉的資料：名單、班級、課表版本與格子（解除休學產生的版本是推算的，不算） */
function manualSnapshot(data, put) {
  for (const c of data.classes ?? []) {
    put('class', c.id, { name: c.name, grade: c.grade ?? null });
    for (const s of c.students ?? []) put('student', `${c.id}|${s.id}`, { seat: s.seat ?? null, studentNo: s.studentNo ?? '', name: code(s.name), enrolledFrom: s.enrolledFrom ?? '', suspendFrom: s.suspendFrom ?? '', suspendTo: s.suspendTo ?? '' });
  }
  for (const [k, sc] of Object.entries(data.school?.classes ?? {})) {
    for (const v of sc.timetableVersions ?? []) {
      if (v.resumes) continue;
      put('ttver', `${k}|${v.id}`, { startDate: v.startDate, endDate: v.endDate, label: v.label ?? '' });
      for (const [wd, row] of Object.entries(v.cells ?? {})) {
        for (const [p, cell] of Object.entries(row ?? {})) if (cell) put('ttcell', `${k}|${v.id}|${wd}|${p}`, cellCode(cell));
      }
    }
  }
}
const MANUAL_KINDS = new Set(['class', 'student', 'ttver', 'ttcell']);

/** 目前資料裡所有「人做的決定」：鍵 → { kind, value（字串）, onlyChange? } */
function snapshot(data, manual = false) {
  const out = new Map();
  // onlyChange＝新增、刪除是匯入造成的（不是決定），只有內容改了才記
  const put = (kind, id, value, onlyChange = false) => out.set(`${kind}|${id}`, { kind, value: JSON.stringify(value ?? null), onlyChange });
  for (const c of data.classes ?? []) {
    for (const a of c.absences ?? []) {
      const at = `${c.id}|${a.studentId}|${a.date}|${a.period}`;
      if (a.majorEvent) put('major', at, { review: a.review });
      if (a.source === MANUAL) put('absence', `${c.id}|${a.id}`, { studentId: a.studentId, date: a.date, period: a.period, type: a.type, note: a.note });
    }
    for (const m of c.majorEventMarks ?? []) put('major', `${c.id}|${m.studentId}|${m.date}|${m.period}`, { review: m.review });
    for (const e of c.rollEdits ?? []) put('roll', `${c.id}|${e.id}`, { studentId: e.studentId, date: e.date, period: e.period, code: e.code, reason: e.reason });
    for (const m of [...(c.dayMarks ?? []), ...(c.periodMarks ?? [])]) put('mark', `${c.id}|${m.date}|${m.periods ?? ''}|${m.type ?? m.kind}`, { label: m.label });
    if (c.subjectSettings) put('subject', c.id, c.subjectSettings, true);
  }
  for (const [k, sc] of Object.entries(data.school?.classes ?? {})) {
    for (const m of sc.moves ?? []) {
      put('move', `${k}|${m.id}`, { from: m.from, to: m.to, subject: m.subject, pending: !!m.pending, cancelled: !!m.cancelled, keep: !!m.keep }, m.source !== MANUAL);
    }
  }
  const cal = data.school?.calendar ?? {};
  for (const m of [...(cal.dayMarks ?? []), ...(cal.periodMarks ?? [])]) {
    if (fromImport(m)) continue;
    put('calendar', `${m.date}|${m.endDate ?? ''}|${m.periods ?? ''}|${m.type ?? m.kind}|${JSON.stringify([m.grades, m.classes])}`, { label: m.label, followWeekday: m.followWeekday });
  }
  for (const t of cal.trash ?? []) put('calendarDeleted', JSON.stringify(t.mark ?? t), null);
  for (const r of data.rules ?? []) put('rule', r.id, { kind: r.kind, match: r.kind === 'name' ? undefined : r.match, to: r.kind === 'name' ? undefined : r.to, on: r.on !== false });
  for (const [k, v] of Object.entries(data.settings ?? {})) if (!UI_SETTINGS.has(k)) put('setting', k, v);
  // semester.src 只記日期是哪裡來的（行事曆、規定、手動），不是人工決定（#504）
  for (const [k, v] of Object.entries(data.semester ?? {})) if (k !== 'src') put('semester', k, v);
  for (const w of warningsOf(data)) put('warning', w.id, w);
  for (const a of appealsOf(data)) put('appeal', a.id, a);
  for (const f of data.finals ?? []) put('final', f.id, f);
  if (manual) manualSnapshot(data, put);
  return out;
}

/**
 * 包住一次資料變更：回傳 finish(變更後的資料)，把這次多出的決定接在原本的紀錄後面。
 * fn 可能整份換掉資料（復原、清除），所以紀錄以變更前的為準，不會跟著被復原掉。
 */
export function trackDecisions(before, { manual = false } = {}) {
  const snap = snapshot(before, manual);
  const log = decisionsOf(before);
  return (after, at = new Date().toISOString()) => {
    const next = snapshot(after, manual);
    const by = after.operator || before.operator;
    const added = [];
    const add = (act, key, { kind, value }, was) => added.push({ at, ...(by ? { by } : {}), act, kind, key, ...(act === 'remove' ? {} : { value: JSON.parse(value) }), ...(was && MANUAL_KINDS.has(kind) ? { was: JSON.parse(was.value) } : {}) });
    // 整個班、整個版本新增或刪除時只記那一筆，裡面的學生、格子不逐一列
    const whole = (key, other) => {
      const [kind, a, b] = key.split('|');
      if (kind === 'student') return !other.has(`class|${a}`);
      if (kind === 'ttcell') return !other.has(`ttver|${a}|${b}`);
      return false;
    };
    for (const [key, x] of next) {
      const old = snap.get(key);
      if (!old) { if (!x.onlyChange && !whole(key, snap)) add('add', key, x); } else if (old.value !== x.value) add('change', key, x, old);
    }
    for (const [key, x] of snap) if (!next.has(key) && !x.onlyChange && !whole(key, next)) add('remove', key, x, x);
    if (added.length || log.length) after.decisions = [...log, ...added];
    return added;
  };
}

// ---- 重大變故的審議資料（第 25 條但書：經學校會議審議通過才不計入）

const text = (v) => String(v ?? '').trim();
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(text(v));

/** 會議名稱、日期、決議都填了才算有審議資料 */
export const isReviewed = (review) => !!(text(review?.meeting) && isDate(review?.date) && text(review?.resolution));

/** 把審議資料記在某一節的重大變故標記上（缺曠檔的標記或手動登記的事假）。那一節沒有標記回傳 false */
export function setMajorReview(cls, studentId, date, period, review) {
  const same = (m) => m.studentId === studentId && m.date === date && String(m.period) === String(period);
  const clean = { meeting: text(review.meeting), date: text(review.date), resolution: text(review.resolution), ...(text(review.docNo) ? { docNo: text(review.docNo) } : {}) };
  let hit = false;
  const stamp = (m) => { hit = true; return { ...m, review: clean }; };
  if (cls.majorEventMarks) cls.majorEventMarks = cls.majorEventMarks.map((m) => (same(m) ? stamp(m) : m));
  cls.absences = (cls.absences ?? []).map((a) => (same(a) && a.majorEvent ? stamp(a) : a));
  return hit;
}

export function majorReviewOf(cls, studentId, date, period) {
  const same = (m) => m.studentId === studentId && m.date === date && String(m.period) === String(period) && m.review;
  return (cls.majorEventMarks ?? []).find(same)?.review ?? (cls.absences ?? []).find((a) => a.majorEvent && same(a))?.review ?? null;
}

// ---- 預警通知、申復申訴

const nextId = (data, prefix, list) => `${prefix}${[...list.map((x) => x.id), ...decisionsOf(data).map((d) => d.key?.split('|')[1])]
  .reduce((n, id) => (String(id).startsWith(prefix) ? Math.max(n, Number(String(id).slice(prefix.length)) || 0) : n), 0) + 1}`;

export const NOTICE_METHODS = Object.freeze(['紙本通知單', '電話', '簡訊／通訊軟體', '面談', '其他']);

/** 記一次預警通知：日期、方式。不收通知內容（含個資） */
export function addWarning(data, { classId, studentId, subject, date, method }) {
  if (!classId || !studentId || !isDate(date) || !text(method)) throw new Error('預警紀錄要有學生、通知日期與方式。');
  const rec = { id: nextId(data, 'w', warningsOf(data)), classId, studentId, ...(subject ? { subject } : {}), date: text(date), method: text(method) };
  data.warnings = [...warningsOf(data), rec];
  return rec;
}

export const APPEAL_RESULTS = Object.freeze({ upheld: '維持', changed: '改判' });

/** 記一次申復／申訴結果。只記學校的決定，不改動任何計算用的資料 */
export function addAppeal(data, { classId, studentId, subject, date, result, basis }) {
  if (!classId || !studentId || !subject || !isDate(date) || !(result in APPEAL_RESULTS) || !text(basis)) throw new Error('申復結果要有學生、科目、日期、結果與依據。');
  const rec = { id: nextId(data, 'p', appealsOf(data)), classId, studentId, subject, date: text(date), result, basis: text(basis) };
  data.appeals = [...appealsOf(data), rec];
  return rec;
}

/** 某些學生或整班的預警通知、申復紀錄有幾筆（刪名單前要講清楚） */
export function studentRecordCount(data, { studentIds, classId } = {}) {
  const hit = hitOf(studentIds, classId);
  return [...warningsOf(data), ...appealsOf(data)].filter(hit).length;
}

/** 學生或班級刪掉時，他們的預警通知與申復紀錄一起刪（人工決定紀錄只增不刪，會記下這次刪除） */
export function dropStudentRecords(data, { studentIds, classId } = {}) {
  const hit = hitOf(studentIds, classId);
  for (const k of ['warnings', 'appeals']) if (data[k]) data[k] = data[k].filter((x) => !hit(x));
}

const hitOf = (studentIds, classId) => {
  const ids = new Set(studentIds ?? []);
  return (x) => ids.has(x.studentId) || (!!classId && x.classId === classId);
};

export function removeRecord(data, list, id) {
  if (!(data[list] ?? []).some((x) => x.id === id)) return false;
  data[list] = data[list].filter((x) => x.id !== id);
  return true;
}
