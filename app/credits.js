// 每週節數與學分統計、學期應有學分驗算（使用者 2026-12-26）。純函式，不碰畫面。
import { isCredited, resolveCredits, periodKey, DEFAULT_COUNTED_PERIODS } from '../src/index.js';
import { normGrade, schoolClassOf } from './model.js';

/** 每學期應有學分：高一 31、高二與高三 30（三年 182） */
export const SEMESTER_CREDITS = Object.freeze({ 1: 31, 2: 30, 3: 30 });

/** 版本依生效日期排序：第一個是原始課表（版本 1），每換一次多一版 */
export const versionsByDate = (versions = []) => [...versions].sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)) || String(a.endDate).localeCompare(String(b.endDate)));
export const versionNo = (versions, id) => versionsByDate(versions).findIndex((v) => v.id === id) + 1;

/** 一個版本裡各科每週節數（只算計入的節次，第 8、9 節不算） */
export function weeklyCounts(version, counted = new Set(DEFAULT_COUNTED_PERIODS.map(periodKey))) {
  const out = new Map();
  const add = (subject, odd, even) => {
    const name = subject?.trim();
    if (!name) return;
    const n = out.get(name) ?? { odd: 0, even: 0 };
    out.set(name, { odd: n.odd + odd, even: n.even + even });
  };
  for (const row of Object.values(version?.cells ?? {})) {
    for (const [p, cell] of Object.entries(row ?? {})) {
      if (!counted.has(periodKey(p)) || !cell) continue;
      if (cell.odd !== undefined || cell.even !== undefined) { add(cell.odd?.subject, 1, 0); add(cell.even?.subject, 0, 1); }
      else add(cell.subject, 1, 1);
    }
  }
  return out;
}

export const weeklyText = ({ odd, even }) => (odd === even ? String(odd) : `單 ${odd}／雙 ${even}`);

/**
 * @param {object} data 存檔資料
 * @param {object} cls 班級
 * @param {object} [version] 節數看哪一版（沒給＝最新的一版）
 */
export function creditStats(data, cls, version) {
  const school = schoolClassOf(data, cls);
  const versions = school?.timetableVersions ?? cls.timetableVersions ?? [];
  const v = version ?? versionsByDate(versions).at(-1);
  const counted = new Set((data.settings.countedPeriods ?? DEFAULT_COUNTED_PERIODS).map(periodKey));
  const settings = cls.subjectSettings ?? {};
  const weekly = weeklyCounts(v, counted);
  const names = new Set(weekly.keys());
  for (const other of versions) for (const name of weeklyCounts(other, counted).keys()) names.add(name);   // 其他版本才有的科目也列出
  const rows = [...names].map((subject) => {
    const credited = isCredited(subject, settings);
    const r = credited ? resolveCredits(subject, settings, versions, data.semester ?? {}, counted) : null;
    return { subject, weekly: weekly.get(subject) ?? { odd: 0, even: 0 }, credited, credits: credited ? r.credits : 0, source: r?.source ?? null, reason: r?.reason ?? null };
  });
  const total = rows.reduce((n, r) => n + (r.credited && r.credits != null ? r.credits : 0), 0);
  const unfilled = rows.filter((r) => r.credited && r.credits == null).length;
  const expected = SEMESTER_CREDITS[normGrade(cls.grade ?? school?.grade)] ?? null;
  return { rows, total, unfilled, expected, version: v ?? null, versions };
}

/** 合計是否等於應有：ok／over／under／unfilled／nograde */
export function creditCheck({ total, unfilled, expected }) {
  if (expected == null) return { state: 'nograde', text: `合計 ${total} 學分（未設定年級，無法核對）` };
  const diff = total - expected;
  const parts = [`合計 ${total}／應 ${expected}`];
  if (unfilled) parts.push(`另 ${unfilled} 科未填`);
  if (diff > 0) return { state: 'over', text: `✕ ${parts.join('，')}，多 ${diff} 學分` };
  if (diff < 0) return { state: unfilled ? 'unfilled' : 'under', text: `${unfilled ? '!' : '✕'} ${parts.join('，')}，少 ${-diff} 學分` };
  if (unfilled) return { state: 'unfilled', text: `! ${parts.join('，')}` };
  return { state: 'ok', text: `✓ ${parts[0]}` };
}

/** 學分欄輸入後的設定：大於 0 自動納入、0 自動不納入、清空＝改回推算 */
export function creditsInput(current, value) {
  const n = parseInt(value, 10);
  const cur = { ...(current ?? {}) };
  if (Number.isFinite(n) && n > 0) { cur.credits = n; cur.credited = true; }
  else if (n === 0) { delete cur.credits; cur.credited = false; }
  else delete cur.credits;
  return cur;
}
