// 挑選 0 學分檢核對象（DESIGN.md §5〈0 學分檢核對象〉、模擬頁 檢核對象挑選.html）。
// 對話框先改「草稿」，按套用才寫回資料；這裡全是純函式，畫面與測試共用。
import { trackedStudents } from './model.js';
import { setScope } from './school.js';

/** 全校課表的班＋已有班級資料的班，依課表匯入順序；沒有課表的班接在後面 */
export function scopeClassKeys(data) {
  return [...new Set([...Object.keys(data.school?.classes ?? {}), ...data.classes.map((c) => c.classKey)])];
}

const recOf = (data, k) => data.classes.find((c) => c.classKey === k) ?? null;
const nameOf = (data, k) => recOf(data, k)?.name ?? data.school?.classes?.[k]?.className ?? k;

/** 目前設定 → 草稿 { [classKey]: { scope, ids } } */
export function draftFromData(data) {
  return Object.fromEntries(scopeClassKeys(data).map((k) => {
    const c = recOf(data, k);
    const scope = c?.scope ?? 'none';
    return [k, { scope, ids: scope === 'students' ? trackedStudents(c).map((s) => s.id) : [] }];
  }));
}

/** 草稿的一班會檢核幾人 */
export function draftClassCount(data, draft, k) {
  const d = draft[k]; const c = recOf(data, k);
  if (!d || d.scope === 'none') return 0;
  if (d.scope === 'class') return c?.students?.length ?? 0;
  const ids = new Set(c?.students?.map((s) => s.id) ?? []);
  return d.ids.filter((id) => ids.has(id)).length;
}

export function draftTotal(data, draft) {
  return Object.keys(draft).reduce((n, k) => n + draftClassCount(data, draft, k), 0);
}

/** 已選清單：整班與個別（右欄／手機「已選」分頁） */
export function draftSelected(data, draft) {
  const out = [];
  for (const k of Object.keys(draft)) {
    const d = draft[k]; const c = recOf(data, k);
    if (d.scope === 'class') out.push({ key: k, name: nameOf(data, k), kind: 'class', count: draftClassCount(data, draft, k), students: [] });
    else if (d.scope === 'students') {
      const set = new Set(d.ids);
      out.push({ key: k, name: nameOf(data, k), kind: 'students', count: draftClassCount(data, draft, k), students: (c?.students ?? []).filter((s) => set.has(s.id)) });
    }
  }
  return out;
}

/** 改一班的狀態；改成「挑學生」時沿用原本挑的人 */
export function draftSetScope(draft, k, scope) {
  draft[k] = { ...(draft[k] ?? { ids: [] }), scope };
  return draft;
}

/** 勾選或取消一位學生；這班原本不檢核時改成「挑學生」 */
export function draftToggleStudent(draft, k, id, on) {
  const d = draft[k] ?? { scope: 'none', ids: [] };
  if (d.scope === 'class') return draft;   // 整班時每個人都已在內
  const ids = new Set(d.ids);
  if (on) ids.add(id); else ids.delete(id);
  draft[k] = { scope: ids.size || d.scope === 'students' ? 'students' : d.scope, ids: [...ids] };
  return draft;
}

/** 跨班搜尋學生：姓名、學號包含關鍵字，或座號相同 */
export function searchStudents(data, q) {
  const t = String(q ?? '').trim();
  if (!t) return [];
  const out = [];
  for (const k of scopeClassKeys(data)) {
    const c = recOf(data, k);
    for (const s of c?.students ?? []) {
      if (String(s.name ?? '').includes(t) || String(s.studentNo ?? '').includes(t) || (/^\d{1,3}$/.test(t) && Number(s.seat) === Number(t))) {
        out.push({ key: k, className: c.name, student: s });
      }
    }
  }
  return out;
}

/** 套用草稿：只寫有改的班；不檢核又沒有班級資料的班不建立資料 */
export function applyDraft(data, draft) {
  let changed = 0;
  for (const [k, d] of Object.entries(draft)) {
    const c = recOf(data, k);
    const now = c?.scope ?? 'none';
    const nowIds = now === 'students' ? trackedStudents(c).map((s) => s.id).sort().join(',') : '';
    const newIds = d.scope === 'students' ? [...d.ids].sort().join(',') : '';
    if (now === d.scope && nowIds === newIds) continue;
    if (!c && d.scope === 'none') continue;
    const rec = setScope(data, k, d.scope);
    if (d.scope === 'students') {
      const set = new Set(d.ids);
      rec.trackedStudentIds = (rec.students ?? []).map((s) => s.id).filter((id) => set.has(id));
    }
    changed++;
  }
  if (!data.currentClassId || !data.classes.some((c) => c.id === data.currentClassId)) data.currentClassId = data.classes[0]?.id ?? null;
  return changed;
}

/** 手機縮寫：「甲班＋3 人（15）」「3 班＋5 人（107）」 */
export function scopeShort(data) {
  const whole = data.classes.filter((c) => c.scope === 'class');
  const pickedN = data.classes.filter((c) => c.scope === 'students').reduce((n, c) => n + trackedStudents(c).length, 0);
  const total = data.classes.reduce((n, c) => n + trackedStudents(c).length, 0);
  if (!whole.length && !pickedN) return '未設定';
  const head = whole.length === 1 ? (whole[0].name.replace(/^[高初國][一二三]/, '') || whole[0].name) : whole.length ? `${whole.length} 班` : '';
  return `${head}${head && pickedN ? '＋' : ''}${pickedN ? `${pickedN} 人` : ''}（${total}）`;
}
