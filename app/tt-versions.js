// 第 2 步首頁「課表版本」（使用者 2026-12-29）：全校以版本為主，一版一列。純函式，畫面與測試共用。
// 課表版本實際上存在各班底下；生效日期相同的視為全校的同一版。
import { addDays } from './model.js';
import { compareClassName } from './dashboard.js';
import { isTemporaryVersion, withResumes } from '../src/import/common.js';

// 接回段（resumes）是推出來的，不算一版；這裡只看匯入或手動建的版本
const real = (list) => (list ?? []).filter((v) => !v.resumes);
const classesOfSchool = (data) => Object.entries(data.school?.classes ?? {})
  .map(([key, sc]) => ({ key, name: sc.className ?? key, sc, list: real(sc.timetableVersions) }))
  .sort((a, b) => compareClassName(a.name, b.name));
const startOf = (v) => v.startDate || '';
const fileLabel = (v) => (v.source && v.archive ? `${v.source}（壓縮檔 ${v.archive}）` : v.source || '');

/**
 * 版本清單的「來源」寫法（#485）：檔名＋壓縮檔名。同一班有兩版寫法相同時（舊資料沒記壓縮檔，
 * 或分兩次選了同名的檔），再加上各版的發布日（沒記就用起用日）。
 * @returns {(v: object) => string} 手動建立的版本回空字串
 */
export function sourceLabels(data) {
  const twice = new Set();
  for (const sc of Object.values(data.school?.classes ?? {})) {
    const seen = new Set();
    for (const v of real(sc.timetableVersions)) {
      const name = fileLabel(v);
      if (name && seen.has(name)) twice.add(name);
      seen.add(name);
    }
  }
  const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  return (v) => {
    const name = fileLabel(v);
    if (!twice.has(name)) return name;
    if (v.published) return `${name}（${md(v.published)} 發布版）`;
    return v.startDate ? `${name}（${md(v.startDate)} 起用版）` : name;
  };
}

/**
 * partial：只涵蓋部分班、而且那些班本來就有課表（補充）；resumes：到期後會接回原課表。
 * @returns {Array<{ no: number, startDate: string, endDates: string[], classKeys: string[], items: {key, id}[], sources: string[], importedAt: string|null, partial: boolean, resumes: boolean }>}
 */
export function schoolVersions(data) {
  const groups = new Map();
  const label = sourceLabels(data);
  const classes = classesOfSchool(data);
  const total = classes.filter((c) => c.list.length).length;
  for (const c of classes) {
    for (const v of c.list) {
      const start = startOf(v);
      if (!groups.has(start)) groups.set(start, { startDate: start, items: [], ends: new Set(), sources: new Set(), files: new Set() });
      const g = groups.get(start);
      g.items.push({ key: c.key, id: v.id });
      if (v.endDate) g.ends.add(v.endDate);
      g.sources.add(label(v));
      g.files.add(v.source || '');
    }
  }
  const imported = (data.school?.sources ?? []).filter((s) => s.kind === 'timetable');
  return [...groups.values()].sort((a, b) => a.startDate.localeCompare(b.startDate)).map((g, i) => {
    const sources = [...g.sources].filter(Boolean);
    const at = imported.filter((s) => g.files.has(s.fileName)).map((s) => s.importedAt).filter(Boolean).sort().at(-1) ?? null;
    const classKeys = [...new Set(g.items.map((x) => x.key))];
    const partial = classKeys.length < total && classKeys.every((k) => classes.find((c) => c.key === k).list.some((v) => startOf(v) < g.startDate));
    const resumes = g.items.some(({ key, id }) => data.school.classes[key].timetableVersions.some((v) => v.id === `${id}~back`));
    return { no: i + 1, startDate: g.startDate, endDates: [...g.ends].sort(), classKeys, items: g.items, sources, importedAt: at, partial, resumes };
  });
}

/** 某班在某一天用的版本：生效日不晚於那天的最後一版（沒有就是 null） */
export function versionAt(data, classKey, date) {
  const list = data.school?.classes?.[classKey]?.timetableVersions ?? [];
  return list.filter((v) => startOf(v) <= date).sort((a, b) => startOf(a).localeCompare(startOf(b))).at(-1) ?? null;
}

const before = (list, v) => list.filter((x) => x.id !== v.id && startOf(x) < startOf(v)).sort((a, b) => startOf(a).localeCompare(startOf(b))).at(-1) ?? null;
const after = (list, v) => list.filter((x) => x.id !== v.id && startOf(x) > startOf(v)).sort((a, b) => startOf(a).localeCompare(startOf(b)))[0] ?? null;
const DATED = /（\d\d\/\d\d起）$/;
/** 有原版可接回的短期版：它的結束日是寫明的，調整別版時不往後延 */
const heldShort = (list, v, semester) => isTemporaryVersion(v, semester) && list.some((x) => startOf(x) < startOf(v) && !isTemporaryVersion(x, semester));

/** 改生效日期行不行；不行回傳原因 */
export function startError(data, startDate, next) {
  const all = schoolVersions(data);
  const i = all.findIndex((g) => g.startDate === startDate);
  if (i < 0) return '找不到這個版本';
  if (!/^\d{4}-\d\d-\d\d$/.test(next)) return '請填日期';
  const sem = data.semester ?? {};
  if ((sem.startDate && next < sem.startDate) || (sem.endDate && next > sem.endDate)) return '要在學期起訖之內';
  // 只看同一班前後的版本：別班的補充課表不限制這一班（#320）
  const mine = all[i].items.map(({ key, id }) => {
    const list = real(data.school.classes[key].timetableVersions);
    const v = list.find((x) => x.id === id);
    return { name: data.school.classes[key].className ?? key, v, prev: before(list, v), next: after(list, v) };
  });
  const why = (hit, side, text) => {
    const no = all.find((g) => g.startDate === startOf(hit[0][side]))?.no;
    const who = hit.length < mine.length ? `（${hit.slice(0, 3).map((x) => x.name).join('、')}${hit.length > 3 ? ` 等 ${hit.length} 班` : ''}）` : '';
    return `要${text}第 ${no} 版的生效日期${who}`;
  };
  const early = mine.filter((x) => x.prev && next <= startOf(x.prev));
  if (early.length) return why(early, 'prev', '晚於');
  const late = mine.filter((x) => x.next && next >= startOf(x.next));
  if (late.length) return why(late, 'next', '早於');
  if (mine.some((x) => x.v.endDate && next > x.v.endDate)) return '超過這一版的結束日';
  return null;
}

/** 改全校某一版的生效日期：原本接在它前面的版本跟著延長或縮短。直接修改 data */
export function setVersionStart(data, startDate, next) {
  const group = schoolVersions(data).find((g) => g.startDate === startDate);
  if (!group) return;
  for (const { key, id } of group.items) {
    const sc = data.school.classes[key];
    const list = real(sc.timetableVersions).map((v) => ({ ...v }));
    const v = list.find((x) => x.id === id);
    const prev = before(list, v);
    // 補充課表寫明的結束日不往後延，空出來的期間由接回段補
    const fixed = prev && heldShort(list, prev, data.semester);
    if (prev?.endDate && ((!fixed && addDays(prev.endDate, 1) >= startDate) || prev.endDate >= next)) prev.endDate = addDays(next, -1);
    v.startDate = next;
    if (DATED.test(v.label ?? '')) v.label = v.label.replace(DATED, `（${next.slice(5).replace('-', '/')}起）`);
    sc.timetableVersions = withResumes(list, data.semester);
  }
}

/** 刪除全校某一版：那段期間改用前一版（沒有前一版就用下一版）。直接修改 data */
export function removeSchoolVersion(data, startDate) {
  const group = schoolVersions(data).find((g) => g.startDate === startDate);
  if (!group) return;
  for (const { key, id } of group.items) {
    const sc = data.school.classes[key];
    const list = real(sc.timetableVersions).map((v) => ({ ...v }));
    const v = list.find((x) => x.id === id);
    if (!v) continue;
    const prev = before(list, v);
    const next = after(list, v);
    if (prev) {
      if (!heldShort(list, prev, data.semester) && (!prev.endDate || addDays(prev.endDate, 1) >= startDate)) {
        // 刪掉補充課表：原版接回原本的期間，不能跟著變成短期
        if (isTemporaryVersion(v, data.semester)) prev.endDate = next ? addDays(next.startDate, -1) : data.semester.endDate;
        else {
          prev.endDate = v.endDate;
          if (v.endsAtSemesterEnd === false) prev.endsAtSemesterEnd = false; else delete prev.endsAtSemesterEnd;
        }
      }
    } else if (next && startDate) next.startDate = startDate;
    sc.timetableVersions = withResumes(list.filter((x) => x.id !== id), data.semester);
  }
}

const PERIODS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
export const cellText = (c, field = 'subject') => {
  if (!c) return '';
  if (c.odd || c.even) return `${c.even?.[field] ?? '—'}／${c.odd?.[field] ?? '—'}`;
  return c[field] ?? '';
};

/**
 * 兩份課表格子（週一～週五）。b 省略＝只看 a。
 * @returns {{ rows: { period: number, days: { from, to, fromTeacher, toTeacher, changed }[] }[], count: number }}
 */
export function gridRows(a, b = a) {
  let count = 0;
  const rows = PERIODS.map((period) => ({
    period,
    days: [1, 2, 3, 4, 5].map((wd) => {
      const x = a?.[wd]?.[period];
      const y = b?.[wd]?.[period];
      const d = { from: cellText(x), to: cellText(y), fromTeacher: cellText(x, 'teacher'), toTeacher: cellText(y, 'teacher') };
      d.changed = d.from !== d.to || d.fromTeacher !== d.toTeacher;
      if (d.changed) count++;
      return d;
    }),
  })).filter((r) => (r.period >= 1 && r.period <= 7) || r.days.some((d) => d.from || d.to));
  return { rows, count };
}
