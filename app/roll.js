// 週課表出缺補登（DESIGN.md §5〈週課表補登〉）。純函式，畫面與測試共用，不碰 DOM、不 import model.js（model.js 會用到這裡）。
//
// 補登是疊在學務處匯入檔（底稿）上的一層，不改寫匯入的原始格子：
// - 每次補登存成一筆事件 { id, batch, studentId, date, period, code, reason, at }，存在班級的 rollEdits。
// - 同一格以最後一筆事件為準：code＝假別字（曠事病公遲早理缺…）、'到'＝標為出席（蓋掉底稿的缺曠）、''＝還原成底稿。
// - 復原＝把最後一批（同一個 batch）事件拿掉。事件只增不改，所以「補登了什麼、何時、為什麼」都留得下來。
// - 補登的優先權高於匯入檔與手動登記：同一格有補登時，底稿與手動登記那一筆不送進每科計算（見 model.js absencesOf）。

import { buildAttendance, classifyCode, normalizeRules } from '../src/attendance/index.js';
import { periodKey } from '../src/schedule.js';

/**
 * 筆刷：代碼 → 假別。順序＝畫面順序（鍵盤 1～8 選取）。計入 1/3 的是 曠、事、缺（見 src/attendance/engine.js）。
 * 沒有「出席」「還原底稿」鈕：同一假別再按一次就取消（planBrush 的 erase）。早退不能再新增，既有的早退補登照常顯示。
 */
export const BRUSHES = Object.freeze([
  { code: '曠', type: 'absent', label: '曠課', counted: true },
  { code: '事', type: 'personal', label: '事假', counted: true },
  { code: '病', type: 'sick', label: '病假', counted: false },
  { code: '公', type: 'official', label: '公假', counted: false },
  { code: '遲', type: 'late', label: '遲到', counted: false },
  { code: '理', type: 'menstrual', label: '生理假', counted: false },
  { code: '喪', type: 'bereavement', label: '喜喪假', counted: false },
  { code: '調', type: 'wellbeing', label: '身心調適假', counted: false },
]);
export const PRESENT = '到';
export const RESET = '';
/** 這一格的假別和筆刷算同一種嗎：底稿的「缺」沒有自己的鈕，視同「曠」（按曠就能取消）；學校寫的「身」就是筆刷的「調」 */
export const sameCode = (now, brush) => now === brush || (brush === '曠' && now === '缺') || (brush === '調' && now === '身');

/** 底稿可能出現、但不在筆刷裡的代碼 */
const CODE_TYPE = Object.freeze({
  曠: 'absent', 事: 'personal', 病: 'sick', 公: 'official', 遲: 'late', 早: 'early', 理: 'menstrual',
  缺: 'missing', 喪: 'bereavement', 婚: 'bereavement', 自: 'self', 災: 'disaster', 調: 'wellbeing', 身: 'wellbeing', 產: 'maternity', 他: 'other',
});
const TYPE_CODE = Object.freeze({
  absent: '曠', personal: '事', sick: '病', official: '公', late: '遲', early: '早', menstrual: '理',
  missing: '缺', bereavement: '喪', self: '自', disaster: '災', wellbeing: '調', maternity: '產', other: '他',
});
const TYPE_LABEL = Object.freeze({
  曠: '曠課', 事: '事假', 病: '病假', 公: '公假', 遲: '遲到', 早: '早退', 理: '生理假', 缺: '缺', 喪: '喜喪假', 自: '自', 災: '天災假', 調: '身心調適假', 身: '身心調適假', 產: '產假／育嬰假', 他: '其他', [PRESENT]: '出席',
});
export const codeType = (code) => CODE_TYPE[code] ?? null;
export const typeCode = (type) => TYPE_CODE[type] ?? '他';
export const codeLabel = (code) => TYPE_LABEL[code] ?? String(code ?? '');
/** 樣式用：缺＝曠（使用者 2026-12-11） */
export const codeClass = (code) => (code === '缺' ? 'absent' : codeType(code) ?? (code === PRESENT ? 'present' : ''));

export const cellKey = (studentId, date, period) => `${studentId}|${date}|${periodKey(period)}`;

/** 事件紀錄 → 每格最後一筆有效補登（code 不是「還原」的）。回傳 Map<key, event> */
export function overlayOf(cls) {
  const last = new Map();
  for (const e of cls?.rollEdits ?? []) last.set(cellKey(e.studentId, e.date, e.period), e);
  for (const [k, e] of last) if (e.code === RESET) last.delete(k);
  return last;
}

/**
 * 補登轉成每科計算的 absences（只含被檢核的學生；「到」不送）。
 * id 用事件編號，source＝「週課表補登」，備註放原因。
 */
export function rollAbsences(overlay, trackedIds) {
  const out = [];
  for (const e of overlay.values()) {
    if (e.code === PRESENT || !trackedIds.has(e.studentId)) continue;
    const type = codeType(e.code);
    if (!type) continue;
    out.push({ id: `roll-${e.id}`, studentId: e.studentId, date: e.date, period: e.period, type, source: '週課表補登', ...(e.reason ? { note: e.reason } : {}) });
  }
  return out;
}

/**
 * 底稿：學務處匯入檔（合併後）與手動登記的每一格。
 * @param {{ students: Array<{ student, att }> }} att attendanceState 的結果
 * @returns {Map<string, { code, src: '匯入'|'手動' }>}
 */
export function baseCodes(att, cls) {
  const out = new Map();
  for (const { student, att: a } of att?.students ?? []) {
    for (const r of a.records ?? []) out.set(cellKey(student.id, r.date, r.period), { code: String(r.code ?? '') || typeCode(r.type), src: '匯入' });
  }
  for (const a of cls?.absences ?? []) {
    const k = cellKey(a.studentId, a.date, a.period);
    if (!out.has(k)) out.set(k, { code: typeCode(a.type), src: '手動' });
  }
  return out;
}

/** 這一格現在的假別字：補登優先，其次底稿；沒有記錄＝''。 */
export function effectiveCode(overlay, base, key) {
  return overlay.get(key)?.code ?? base.get(key)?.code ?? '';
}

/**
 * 刷一批格子。
 * @param {Array<{ studentId, date, period }>} cells
 * @param {string} brush 筆刷代碼；PRESENT＝標為出席；RESET＝還原底稿
 * @param {Map} overlay overlayOf
 * @param {Map} base baseCodes
 * @param {'paint'|'erase'} mode erase：同一筆刷再刷一次＝擦掉（有補登就還原底稿，沒有補登卻有底稿就標為出席）
 * @returns {Array<{ studentId, date, period, code }>} 要新增的事件（已略過不會改變任何東西的格子）
 */
export function planBrush(cells, brush, overlay, base, mode = 'paint') {
  const out = [];
  const seen = new Set();
  for (const c of cells) {
    const key = cellKey(c.studentId, c.date, c.period);
    if (seen.has(key)) continue;
    seen.add(key);
    const now = effectiveCode(overlay, base, key);
    const hasOverlay = overlay.has(key);
    let code;
    if (mode === 'erase' || brush === RESET) code = hasOverlay ? RESET : base.has(key) ? PRESENT : null;
    else code = brush;
    if (code == null) continue;
    if (code === RESET && !hasOverlay) continue;
    if (code !== RESET && sameCode(now, code)) continue;
    if (code === PRESENT && !now) continue;   // 本來就沒有缺曠記錄，不必標出席
    out.push({ studentId: c.studentId, date: c.date, period: c.period, code });
  }
  return out;
}

/** 起手那一格已經是這支筆刷 → 這一筆拖曳是「擦掉」 */
export function strokeMode(firstKey, brush, overlay, base) {
  return brush !== PRESENT && brush !== RESET && sameCode(effectiveCode(overlay, base, firstKey), brush) ? 'erase' : 'paint';
}

/** 事件清單 → 新增到存檔的事件（補上編號、批次、原因、時間） */
export function toEvents(plan, { newId, batch, reason = '', now = new Date().toISOString() }) {
  return plan.map((p) => ({ id: newId(), batch, ...p, ...(reason ? { reason } : {}), at: now }));
}

/** 復原最後一批；回傳 { events, undone: 拿掉幾筆 } */
export function undoLast(events) {
  const list = events ?? [];
  if (!list.length) return { events: list, undone: 0 };
  const batch = list.at(-1).batch;
  const keep = list.filter((e) => e.batch !== batch);
  return { events: keep, undone: list.length - keep.length };
}

/** 與底稿有差異的格子（補登後 ≠ 底稿；都沒有記錄的不算）。依補登時間新的在前。 */
export function diffRows(cls, base) {
  const rows = [];
  for (const e of overlayOf(cls).values()) {
    const b = base.get(cellKey(e.studentId, e.date, e.period));
    const was = b?.code ?? '';
    const now = e.code;
    if ((was || PRESENT) === now) continue;
    rows.push({ ...e, was, now, wasSrc: b?.src ?? '' });
  }
  return rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.date < b.date ? 1 : a.date > b.date ? -1 : b.period - a.period));
}

// Excel 會把 = + - @ 開頭的格子當公式（原因欄打「-家長來電」會變 #NAME?），前面墊一個定位字元讓它維持文字
export const csvCell = (v) => {
  const raw = String(v ?? '');
  const s = /^[=+\-@\t\r]/.test(raw) ? `\t${raw}` : raw;
  return /[",\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** ISO 時間 → 台灣時間「2026-03-02 14:26」；看不懂就原樣輸出 */
export const taiwanStamp = (iso) => { const t = Date.parse(iso); return Number.isNaN(t) ? String(iso ?? '') : new Date(t + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' '); };
/** 差異清單 CSV（Excel 直接開得了：前面加 BOM） */
export function diffCsv(rows) {
  const head = ['班級', '座號', '學號', '姓名', '日期', '星期', '節次', '科目', '學務處底稿', '補登後', '原因', '補登時間'];
  const lines = [head, ...rows.map((r) => [r.className, r.seat, r.studentNo, r.name, r.date, r.weekday, r.period, r.subject, r.was ? codeLabel(r.was) : '（無記錄）', codeLabel(r.now), r.reason ?? '', taiwanStamp(r.at)])];
  return `\ufeff${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** 「3 12 25」「3,12、25」「3-6」 → 座號陣列 */
export function parseSeats(text) {
  const out = [];
  for (const part of String(text ?? '').split(/[\s,，、;；]+/).map((x) => x.trim()).filter(Boolean)) {
    const r = part.match(/^(\d{1,3})\s*[-~～－]\s*(\d{1,3})$/);
    if (r) { for (let i = Number(r[1]); i <= Number(r[2]) && out.length < 200; i++) out.push(i); }
    else if (/^\d{1,3}$/.test(part)) out.push(Number(part));
    else return { error: `「${part}」看不懂，請輸入座號，例如 3 12 25` };
  }
  return { seats: [...new Set(out)] };
}

/**
 * 把某位學生這週的補登複製到之後的週（長期請假用）。只複製「有缺曠假別」的補登，不複製「到」。
 * @param {(date) => boolean} hasSlot 目標那一天那一節有課嗎：(date, period) => boolean
 * @returns {{ plan: Array, skipped: number }}
 */
export function planCopyWeek(overlay, studentId, fromDates, shiftDays, addDays, hasSlot, base) {
  const dates = new Set(fromDates);
  const plan = [];
  let skipped = 0;
  for (const e of overlay.values()) {
    if (e.studentId !== studentId || !dates.has(e.date) || e.code === PRESENT) continue;
    const date = addDays(e.date, shiftDays);
    if (!hasSlot(date, e.period)) { skipped++; continue; }
    const key = cellKey(studentId, date, e.period);
    if (effectiveCode(overlay, base, key) === e.code) continue;
    plan.push({ studentId, date, period: e.period, code: e.code });
  }
  return { plan, skipped };
}

/**
 * 複製到指定日期為止（含當天）：之後每一週都照 planCopyWeek 複製，超過 until 的那幾天不複製（也不算略過）。
 * @returns {{ plan: Array, skipped: number, weeks: number }} weeks＝有算到的週數
 */
export function planCopyUntil(overlay, studentId, fromDates, until, addDays, hasSlot, base) {
  const plan = [];
  let skipped = 0, weeks = 0;
  for (let w = 1; w <= 60; w++) {
    const inRange = fromDates.filter((d) => addDays(d, 7 * w) <= until);
    if (!inRange.length) break;
    const r = planCopyWeek(overlay, studentId, inRange, 7 * w, addDays, hasSlot, base);
    plan.push(...r.plan); skipped += r.skipped; weeks = w;
  }
  return { plan, skipped, weeks };
}

/** 多選模式的兩個角落 → 矩形範圍裡可以補登的格子（days、rows 是畫面上的欄與列） */
export function rectCells(a, b, days, rows, usable) {
  const span = (list, x, y) => { const i = list.indexOf(x), j = list.indexOf(y); return i < 0 || j < 0 ? [] : list.slice(Math.min(i, j), Math.max(i, j) + 1); };
  return span(days, a.date, b.date).flatMap((date) => span(rows, a.period, b.period)
    .filter((period) => usable(date, period)).map((period) => ({ studentId: b.studentId, date, period })));
}

/**
 * 學生頁「缺曠檢核」用：把補登疊到這位學生的缺曠檢核上，重新彙總（計入規則與匯入時相同，所以和各科判定一致）。
 * @param {{ att }|undefined} row attendanceState().students 裡這位學生的那一列（沒有匯入紀錄時為 undefined）
 * @param {{ id, name, seat, studentNo }} student
 * @returns {{ att, rolled: number, cleared: number, keys: Set<string> }|null} 這位學生沒有補登時回傳 null
 */
export function effectiveAttendance(row, student, cls) {
  const mine = [...overlayOf(cls).values()].filter((e) => e.studentId === student.id);
  if (!mine.length) return null;
  const key = student.id;
  const info = { ...(row?.att?.student ?? { name: student.name, seat: student.seat, studentNo: student.studentNo }), key };
  const keys = new Set(mine.map((e) => cellKey(e.studentId, e.date, e.period)));
  const kept = (row?.att?.records ?? []).filter((r) => !keys.has(cellKey(student.id, r.date, r.period)));
  const cleared = (row?.att?.records ?? []).length - kept.length;
  const added = mine.filter((e) => e.code !== PRESENT).map((e) => {
    const c = classifyCode(e.code);
    return { studentKey: key, date: e.date, period: e.period, code: e.code, type: c.type, typeLabel: c.label, duplicate: false, row: null, file: '週課表補登', roll: true, rollReason: e.reason ?? '', rollAt: e.at };
  });
  const rules = row?.att?.rules ?? normalizeRules();
  const [att] = buildAttendance({ students: [info], records: [...kept.map((r) => ({ ...r, studentKey: key })), ...added] }, rules).students;
  const rolled = added.length;
  return { att, rolled, cleared: cleared - 0, keys };
}
