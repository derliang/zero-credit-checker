// 學期週曆（DESIGN.md §53.3；模擬頁 ui-第二輪 V6）：哪一天扣節。純資料，畫面在 app/views/weekcal.js；
// 資料覆蓋時間軸的「行事曆」那一列也用這裡的判斷。
import { listEntries, ceremonyEntries, entriesForClass, deductsActual, appliesToGrade } from './calendar-list.js';
import { gradeOfClass } from './dashboard.js';
import { trackedClasses } from './model.js';
import { eachDay, weekdayOf, addDays, monthDay as md } from '../src/date.js';
import { weekCount, weekMonday, weekNo } from '../src/weeks.js';

const GRADE = { 1: '高一', 2: '高二', 3: '高三' };
/** 格子的種類：字、圖例、優先順序（同一天有好幾筆時顯示最大的） */
export const KINDS = Object.freeze({
  off: { mark: '假', name: '放假（扣節）', rank: 5 },
  exam: { mark: '考', name: '考試（扣節）', rank: 4 },
  part: { mark: '半', name: '部分節次不上課', rank: 3 },
  pending: { mark: '!', name: '待確認（還沒計入）', rank: 2 },
  mock: { mark: '模', name: '模擬考（照常上課）', rank: 1 },
});

/** 這一筆在週曆上是哪一種；照常上課（模擬考以外）與補課日回傳空字串 */
export function kindOf(data, e) {
  if (e.type === 'makeup') return '';
  if (e.pending) return 'pending';
  if (!deductsActual(data, e)) return e.type === 'mock' ? 'mock' : '';
  if (e.type === 'exam') return 'exam';
  return e.periods?.length ? 'part' : 'off';
}

export const hasSemester = (data) => {
  const { startDate, endDate } = data.semester ?? {};
  return !!(startDate && endDate && startDate <= endDate);
};

const inSemester = (data, d) => d >= data.semester.startDate && d <= data.semester.endDate;

/** 日期 → { kind, items }；只收學期內的週一到週五 */
export function dayMap(data, entries) {
  const out = new Map();
  for (const e of entries) {
    const kind = kindOf(data, e);
    if (!kind) continue;
    for (const d of eachDay(e.date, e.endDate || e.date)) {
      if (!inSemester(data, d) || weekdayOf(d) > 5) continue;
      const hit = out.get(d) ?? { kind, items: [] };
      if (KINDS[kind].rank > KINDS[hit.kind].rank) hit.kind = kind;
      hit.items.push(e);
      out.set(d, hit);
    }
  }
  return out;
}

const sameAs = (days) => JSON.stringify([...days].sort(([a], [b]) => a.localeCompare(b))
  .map(([d, v]) => [d, v.kind, v.items.map((e) => `${e.label}|${e.periods ?? ''}`).sort()]));

/** 全校項目（含自動的始業式、休業式）中套得到某年級的；單一班自己的項目不算在年級的圖上 */
export const gradeEntries = (data, grade) => [...listEntries(data), ...ceremonyEntries(data)]
  .filter((e) => !e.classes && appliesToGrade(data, e, grade));

function classEntries(data, cls) {
  const grade = gradeOfClass(data, cls);
  const waiting = listEntries(data).filter((e) => e.pending
    && (e.classes ? e.classes.includes(cls.name) : !e.grades || e.grades.includes(grade)));
  return [...entriesForClass(data, cls), ...waiting];
}

/**
 * 週曆的每一塊：選一班＝那一班；否則每個年級一塊，內容一樣的年級併成一塊（例如「高一、高二」）。
 * @returns {{ key: string, label: string, days: Map }[]}
 */
export function calendarBlocks(data, { cls = null, grade = null } = {}) {
  if (cls) return [{ key: 'cls', label: cls.name, days: dayMap(data, classEntries(data, cls)) }];
  let grades = grade ? [Number(grade)]
    : [...new Set(trackedClasses(data).map((c) => gradeOfClass(data, c)))].filter((g) => GRADE[g]).sort();
  if (!grades.length) grades = [1, 2, 3];
  const blocks = [];
  for (const g of grades) {
    const days = dayMap(data, gradeEntries(data, g));
    const sig = sameAs(days);
    const hit = blocks.find((b) => b.sig === sig);
    if (hit) hit.grades.push(g);
    else blocks.push({ sig, grades: [g], days });
  }
  return blocks.map((b) => ({ key: `g${b.grades.join('')}`, label: b.grades.map((g) => GRADE[g]).join('、'), days: b.days }));
}

/** 學期的每一週：[{ no, dates: [週一…週五，學期外是 ''] }] */
export function semesterGrid(data) {
  return Array.from({ length: weekCount(data) }, (_, i) => {
    const monday = weekMonday(data, i + 1);
    return { no: i + 1, monday, dates: [0, 1, 2, 3, 4].map((n) => { const d = addDays(monday, n); return inSemester(data, d) ? d : ''; }) };
  });
}

/** 補課日（多在週末，週曆上沒有格子，另外列） */
export const makeupDays = (data) => listEntries(data).filter((e) => e.type === 'makeup' && !e.pending && inSemester(data, e.date));

const fullDays = (days) => [...days].filter(([, v]) => v.kind === 'off' || v.kind === 'exam').map(([d]) => d);

/** 重點那一句：各塊放假、考試幾天；年級之間哪幾天不一樣；有沒有待確認 */
export function calendarPoint(data, blocks) {
  const out = [];
  if (blocks.length > 1) {
    out.push(`放假或考試的上課日：${blocks.map((b) => `${b.label} ${fullDays(b.days).length} 天`).join('、')}。`);
    const all = [...new Set(blocks.flatMap((b) => [...b.days.keys()]))].sort();
    const differ = all.filter((d) => new Set(blocks.map((b) => { const k = b.days.get(d)?.kind; return k === 'mock' ? '' : k ?? ''; })).size > 1);
    if (differ.length) out.push(`年級之間有 ${differ.length} 天扣法不同（${differ.slice(0, 4).map(md).join('、')}${differ.length > 4 ? ' 等' : ''}）。`);
  } else {
    const full = fullDays(blocks[0].days);
    const part = [...blocks[0].days.values()].filter((v) => v.kind === 'part').length;
    const byWeek = new Map();
    for (const d of full) byWeek.set(weekNo(data, d), (byWeek.get(weekNo(data, d)) ?? 0) + 1);
    const top = [...byWeek].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    out.push(full.length ? `整學期放假或考試 ${full.length} 天${part ? `，另有 ${part} 天只有部分節次不上課` : ''}；第 ${top[0]} 週最多（${top[1]} 天）。`
      : part ? `有 ${part} 天只有部分節次不上課。` : '目前沒有任何扣節的日子，請確認行事曆是否匯入完整。');
  }
  const waiting = new Set(blocks.flatMap((b) => [...b.days].filter(([, v]) => v.kind === 'pending').map(([d]) => d))).size;
  if (waiting) out.push(`另有 ${waiting} 天待確認，還沒計入。`);
  return out.join('');
}
