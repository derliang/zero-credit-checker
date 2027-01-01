// 缺課二分之一提示（高級中等學校學生學習評量辦法第26條；使用者 2026-12-25 裁示要提示）。
// 條文：「除公假外，全學期缺課節數達修習總節數二分之一」者，經學生事務相關會議後進行適性輔導與適性教育處置。
// 只是提示，不影響 1/3 判定。算法（條文沒定義「修習總節數」，見 docs/SPEC.md §2.8）：
// - 應出席節數：全部課（含無學分課）在正式判定算法裡的節數；有學分各科沿用 1/3 的應出席節數（result.enrolled）。
// - 缺課節數：公假以外的假別（曠、事、缺、病、喪、生理、身心調適、產假、天災、其他），只算上面那些節次（第 1～7 節）。
//   遲到、早退、「自」、無法辨識的代碼不算缺課。
// - 資料來源與 1/3 相同：同一節 週課表補登 ＞ 缺曠檔 ＞ 手動登記。
import { normalizeLeaveType } from '../src/constants.js';
import { attendanceOf, canCompute, compute } from './model.js';
import { hasAbsenceData } from './flow.js';
import { html, raw } from './ui.js';
import { typeLabel } from './leavecounts.js';
import { overlayOf, codeType, PRESENT, cellKey } from './roll.js';
import { inRange } from '../src/attendance/index.js';

const NOT_ABSENCE = new Set(['official', 'late', 'early', 'self']);

const HARD_TYPES = new Set(['absent', 'personal', 'missing']);

const RULE = '評量辦法第26條';

/**
 * 假別組成的三段橫條（DESIGN §53.3）：曠課・事假・缺 深色／其他假別 淺色／公假 虛線框（不算 1/2）。
 * scale＝整條代表應出席節數的幾成；黃色刻度＝1/2。
 */
export function mixBar(h, scale = 1) {
  const w = (n) => (h.total > 0 && scale > 0 ? Math.min(100, (n / h.total / scale) * 100).toFixed(1) : '0.0');
  const seg = (cls, n) => (n ? raw(`<i class="${cls}" style="width:${w(n)}%"></i>`) : '');
  return html`<span class="mix-track" aria-hidden="true"><span class="home-bar">${seg('hard', h.hard)}${seg('soft', h.missed - h.hard)}${seg('gov', h.official)}</span>${scale >= 0.5 ? raw(`<b class="mix-half" style="left:${((0.5 / scale) * 100).toFixed(1)}%"></b>`) : ''}</span>`;
}
/** 各假別幾節（依節數多到少） */
export const typeText = (types) => [...types].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${typeLabel(t)} ${n}`).join('・') || '沒有缺課';

/** 學生頁、缺曠儀表板的學生層：這位學生的缺課節數與二分之一提示（沒有缺曠資料時什麼都不說） */
export function halfStudentNote(data, cls, result, studentId) {
  const real = data.classes.find((c) => c.id === cls?.id) ?? cls;
  if (!real || !hasAbsenceData(data, [real])) return '';
  const h = halfAbsences(data, real, result).get(studentId);
  if (!h) return '';
  const bar = h.missed || h.official ? html`<div class="mix-own">${mixBar(h, Math.max(0.6, (h.missed + h.official) / (h.total || 1)))}<p class="small muted">${typeText(h.types)}。深色＝曠課・事假・缺，淺色＝其他假別，虛線框＝公假（不算 1/2）；黃線＝二分之一。</p></div>` : '';
  return h.reached
    ? html`${bar}<div class="note warn half-note">! 缺課（公假除外）${h.missed} 節，已達應出席節數 ${h.total} 節的二分之一（${RULE}）：應經學生事務相關會議後，進行適性輔導及適性教育處置。</div>`
    : html`${bar}<p class="small muted half-note">缺課（公假除外）${h.missed} 節／全學期應出席節數 ${h.total} 節；達 ${Math.ceil(h.total / 2)} 節（二分之一）要適性輔導（${RULE}）。</p>`;
}

/** 缺曠儀表板全校、年級、班級層：列出缺課已達二分之一的學生；沒有就不顯示 */
export function halfListNote(data, rev, classIds) {
  const hits = [];
  for (const id of classIds) {
    const cls = data.classes.find((c) => c.id === id);
    if (!cls || !canCompute(data, cls) || !hasAbsenceData(data, [cls])) continue;
    const result = compute(data, cls, rev);
    if (!result || result.error) continue;
    for (const [sid, h] of halfAbsences(data, cls, result)) {
      const s = h.reached && cls.students.find((x) => x.id === sid);
      if (s) hits.push({ cls, s, h });
    }
  }
  if (!hits.length) return '';
  return html`<div class="note warn half-note">! ${hits.length} 位學生缺課（公假除外）已達應出席節數二分之一（${RULE}，應進行適性輔導及適性教育處置）：${hits.map(({ cls, s, h }, i) => html`${i ? '、' : ''}<a href="#/student/${encodeURIComponent(s.id)}">${cls.name} ${s.seat ?? ''} ${s.name}</a>（${h.missed}／${h.total} 節）`)}</div>`;
}

/**
 * 每一格實際生效的缺曠紀錄（週課表補登 ＞ 缺曠檔 ＞ 手動登記，和 1/3 同一套來源），含病假、公假等全部假別。
 * @returns {Map<string, { sid: string, at: string, type: string|null }>} at＝「日期#節次」
 */
export function absenceCells(data, real, result) {
  const att = attendanceOf(data, real, result);
  const cells = new Map();   // 學生|日期|節次 → 假別代號
  const put = (sid, date, period, type) => cells.set(cellKey(sid, date, period), { sid, at: `${date}#${period}`, type });
  for (const a of real.absences ?? []) {
    const covered = (att.coverOf.get(a.studentId) ?? []).some((r) => inRange(r, a.date));   // 缺曠檔涵蓋的日期，手動登記不算
    if (!covered) put(a.studentId, a.date, a.period, normalizeLeaveType(a.type));
  }
  for (const { student, att: x } of att.students) for (const r of x.records ?? []) put(student.id, r.date, r.period, r.type);
  for (const e of overlayOf(real).values()) {
    if (e.code === PRESENT) cells.delete(cellKey(e.studentId, e.date, e.period));
    else put(e.studentId, e.date, e.period, codeType(e.code));
  }
  return cells;
}

/**
 * @returns {Map<string, { missed: number, total: number, reached: boolean }>} 學生 id → 缺課與應出席節數（只含 0 學分檢核對象）。
 *   缺曠驗算不一致（待驗算）的學生不列。
 */
export function halfAbsences(data, cls, result) {
  const out = new Map();
  const real = data.classes.find((c) => c.id === cls?.id) ?? cls;
  const enrolled = result?.enrolled;
  if (!real || !enrolled?.total) return out;
  const cells = absenceCells(data, real, result);
  // 有轉入／休學日期的學生，應出席節數只算在校期間（st.enrolled）
  const own = new Map((result.students ?? []).filter((st) => st.enrolled).map((st) => [st.student.id, st.enrolled]));
  const types = new Map();   // 學生 → 假別 → 節數（公假也記，圖上畫虛線框、不算 1/2）
  const { asOf } = result.meta ?? {};
  for (const c of cells.values()) {
    if (asOf && c.at.slice(0, 10) > asOf) continue;   // 預排的未來請假還沒缺課（#312）
    if (!c.type || (NOT_ABSENCE.has(c.type) && c.type !== 'official') || !(own.get(c.sid) ?? enrolled).slots.has(c.at)) continue;
    const mine = types.get(c.sid) ?? types.set(c.sid, new Map()).get(c.sid);
    mine.set(c.type, (mine.get(c.type) ?? 0) + 1);
  }
  const { pending } = attendanceOf(data, real, result);
  for (const st of result.students ?? []) {
    const id = st.student.id;
    if (pending.has(id)) continue;
    const mine = types.get(id) ?? new Map();
    const sum = (keep) => [...mine].reduce((n, [t, v]) => n + (keep(t) ? v : 0), 0);
    const n = sum((t) => t !== 'official');
    const total = (own.get(id) ?? enrolled).total;
    out.set(id, { missed: n, hard: sum((t) => HARD_TYPES.has(t)), official: mine.get('official') ?? 0, types: mine, total, reached: total > 0 && n * 2 >= total });
  }
  return out;
}
