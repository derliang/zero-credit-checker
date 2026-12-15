// 行事曆清單（全校總表）：列出、手動新增、編輯、刪除、採用待確認項目。
// 全校項目存在 data.school.calendar（dayMarks／periodMarks／pending／removed）；
// 課表頁點格子標的單班項目存在班級裡，一併列出；在清單改過就搬到全校，適用範圍仍是那一班。
import { classKeyOf, normGrade, uid } from './model.js';
import { eachDay, isValidDate, weekdayOf } from '../src/date.js';

export const markKey = (m) => `${m.source}|${m.date}`;
export const isImported = (m) => String(m.source ?? '').startsWith('ics:');

const calOf = (data) => {
  const cal = data.school.calendar;
  cal.pending ??= [];
  cal.removed ??= [];
  return cal;
};

function storeOf(data, ref) {
  if (ref.store === 'clsDay' || ref.store === 'clsPeriod') {
    const c = data.classes.find((x) => x.id === ref.classId);
    return { list: ref.store === 'clsDay' ? c?.dayMarks : c?.periodMarks, cls: c };
  }
  const cal = calOf(data);
  return { list: { day: cal.dayMarks, period: cal.periodMarks, pending: cal.pending }[ref.store], cls: null };
}

/** 全部項目，依日期、節次排序 */
export function listEntries(data) {
  const out = [];
  const add = (m, ref, extra = {}) => out.push({
    ref, date: m.date, endDate: m.endDate ?? null, periods: m.periods?.length ? m.periods.map(Number) : null,
    type: m.type ?? m.kind, label: m.label ?? '', followWeekday: m.followWeekday ?? null,
    grades: m.grades?.length ? m.grades.map(Number) : null, classes: m.classes?.length ? m.classes : null,
    source: m.source ?? '', edited: !!m.edited, reason: m.reason ?? '', pending: ref.store === 'pending', ...extra,
  });
  const cal = data.school?.calendar ?? {};
  (cal.dayMarks ?? []).forEach((m, i) => add(m, { store: 'day', i }));
  (cal.periodMarks ?? []).forEach((m, i) => add(m, { store: 'period', i }));
  (cal.pending ?? []).forEach((m, i) => add(m, { store: 'pending', i }));
  for (const c of data.classes ?? []) {
    (c.dayMarks ?? []).forEach((m, i) => add(m, { store: 'clsDay', i, classId: c.id }, { classes: [c.name] }));
    (c.periodMarks ?? []).forEach((m, i) => add(m, { store: 'clsPeriod', i, classId: c.id }, { classes: [c.name] }));
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.periods?.[0] ?? -1) - (b.periods?.[0] ?? -1) || a.label.localeCompare(b.label));
}

/** 班名 → 年級 1～3（先看全校課表，沒有就看班名） */
export function gradeOfName(data, name) {
  const g = normGrade(data.school?.classes?.[classKeyOf(name)]?.grade);
  if (g != null) return g;
  const i = '一二三'.indexOf(/^高([一二三])/.exec(name)?.[1] ?? '?');
  return i < 0 ? null : i + 1;
}

/** 這筆項目會不會套到某年級（全校項目算每個年級） */
export function appliesToGrade(data, e, grade) {
  if (e.classes) return e.classes.some((n) => gradeOfName(data, n) === grade);
  return !e.grades || e.grades.includes(grade);
}

/** 已被使用者改過、刪掉的行事曆原始項目；重新匯入時不要蓋回來 */
function block(data, m) {
  const cal = calOf(data);
  const key = m.origin ?? (isImported(m) ? markKey(m) : null);
  if (key && !cal.removed.includes(key)) cal.removed.push(key);
}

export function deleteEntry(data, ref) {
  const { list } = storeOf(data, ref);
  const m = list?.[ref.i];
  if (!m) return false;
  block(data, m);
  list.splice(ref.i, 1);
  return true;
}

/** 表單值 → 錯誤訊息（null＝可以存） */
export function checkValues(v) {
  if (!isValidDate(v.date ?? '')) return '請填日期';
  if (v.endDate && !isValidDate(v.endDate)) return '結束日期不正確';
  if (v.endDate && v.endDate < v.date) return '結束日期不能早於開始日期';
  if (!v.type) return '請選類別';
  if (v.type === 'makeup' && !v.followWeekday) return '補課日要指定上星期幾的課';
  if (v.type !== 'makeup' && v.periods?.length && !periodDates(v).length) return '指定節次時，日期範圍裡至少要有一個週一到週五';
  return null;
}

const periodDates = (v) => eachDay(v.date, v.endDate || v.date).filter((d) => weekdayOf(d) <= 5);

/**
 * 新增（ref 為 null）或修改一筆。回傳錯誤訊息；null＝已存。
 * v = { date, endDate, periods: number[]（空＝整天）, type, label, followWeekday, grades: number[], classes: string[] }
 */
export function saveEntry(data, ref, v, { typeName = '' } = {}) {
  const error = checkValues(v);
  if (error) return error;
  const cal = calOf(data);
  let old = null;
  if (ref) {
    const { list } = storeOf(data, ref);
    old = list?.[ref.i];
    if (!old) return '找不到這筆項目，請重新整理清單';
    list.splice(ref.i, 1);
  }
  const origin = old ? old.origin ?? (isImported(old) ? markKey(old) : null) : null;
  const imported = old && isImported(old);
  const base = {
    label: String(v.label ?? '').trim() || typeName || v.type,
    source: imported ? old.source : `manual:${uid('m')}`,
    ...(imported ? { edited: true, origin } : { manual: true, ...(origin ? { origin } : {}) }),
    ...(v.classes?.length ? { classes: [...v.classes] } : v.grades?.length ? { grades: v.grades.map(Number) } : {}),
  };
  // 原本是行事曆項目但改成手動來源時（例如單班已調整的副本），仍記住原始項目
  if (origin && !imported) block(data, { origin });
  const periods = v.type === 'makeup' ? [] : (v.periods ?? []).map(Number).sort((a, b) => a - b);
  if (periods.length) {
    for (const date of periodDates(v)) cal.periodMarks.push({ date, periods, kind: v.type, ...base });
  } else {
    const range = v.type !== 'makeup' && v.endDate && v.endDate !== v.date ? { endDate: v.endDate } : {};
    cal.dayMarks.push({ date: v.date, ...range, type: v.type, ...(v.type === 'makeup' ? { followWeekday: Number(v.followWeekday) } : {}), ...base });
  }
  return null;
}

/** 採用待確認項目。回傳錯誤訊息（例如補課日還沒指定星期）；null＝已採用。 */
export function adoptEntry(data, ref) {
  const cal = calOf(data);
  const m = cal.pending[ref.i];
  if (!m) return '找不到這筆項目，請重新整理清單';
  if (m.type === 'makeup' && !m.followWeekday) return '補課日要先指定上星期幾的課';
  cal.pending.splice(ref.i, 1);
  const { reason, ...rest } = m;
  const mark = { ...rest, edited: true, origin: m.origin ?? markKey(m) };
  if (m.periods?.length) cal.periodMarks.push(mark);
  else cal.dayMarks.push(mark);
  return null;
}

/**
 * 重新匯入行事曆檔：新內容取代舊的匯入項目，但保留手動新增的、改過的、採用過的，刪掉的不再出現。
 * accepted：這次要採用的；pending：這次沒採用的待確認項目。
 */
export function mergeImport(prev = {}, accepted, pending) {
  const kept = (list) => (list ?? []).filter((m) => m.manual || m.edited);
  const day = kept(prev.dayMarks);
  const per = kept(prev.periodMarks);
  const blocked = new Set([...(prev.removed ?? []), ...[...day, ...per].map((m) => m.origin).filter(Boolean)]);
  const fresh = (list) => (list ?? []).filter((m) => !blocked.has(markKey(m)));
  return {
    dayMarks: [...day, ...fresh(accepted.dayMarks)],
    periodMarks: [...per, ...fresh(accepted.periodMarks)],
    pending: fresh([...(pending.dayMarks ?? []), ...(pending.periodMarks ?? [])]),
    removed: [...(prev.removed ?? [])],
  };
}
