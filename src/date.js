// 日期工具：全部以「日序數」(自 1970-01-01 起的整數天數) 運算，不受時區影響。
// 日期一律使用 'YYYY-MM-DD' 字串。

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 'YYYY-MM-DD' → 日序數（整數）。格式或日期不合法時拋出錯誤。 */
export function toDayNumber(iso) {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`日期格式錯誤（應為 YYYY-MM-DD）：${iso}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const n = daysFromCivil(y, mo, d);
  // 反算驗證，擋掉 2026-02-30 這類不存在的日期
  if (fromDayNumber(n) !== iso) throw new Error(`不存在的日期：${iso}`);
  return n;
}

/** 日序數 → 'YYYY-MM-DD' */
export function fromDayNumber(n) {
  const { y, m, d } = civilFromDays(n);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function isValidDate(iso) {
  try {
    toDayNumber(iso);
    return true;
  } catch {
    return false;
  }
}

/** 星期：1=週一 … 7=週日 */
export function weekdayOf(iso) {
  const n = toDayNumber(iso);
  // 1970-01-01 是週四(4)
  return ((((n + 3) % 7) + 7) % 7) + 1;
}

/** '2026-09-01' → '9/1'；空值回傳空字串。src/crosscheck.js 刻意不共用本檔 */
export const monthDay = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '');

/** 這台電腦的某個時間點（預設現在）是哪一天。只有「今天」「匯入那天」這類需要時鐘的地方用 */
export function localDay(when = Date.now()) {
  const d = new Date(when);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(iso, k) {
  return fromDayNumber(toDayNumber(iso) + k);
}

/** 週次表的日期範圍：週一～週五，超出學期的部分裁掉（畫面與報告共用） */
export function weekSpan(monday, semester) {
  const friday = addDays(monday, 4);
  return {
    first: semester.startDate && monday < semester.startDate ? semester.startDate : monday,
    last: semester.endDate && friday > semester.endDate ? semester.endDate : friday,
  };
}

/** 該日所在週的週一 */
export function mondayOf(iso) {
  return addDays(iso, 1 - weekdayOf(iso));
}

/** 回傳 a 到 b（含兩端）的每一天 */
export function eachDay(a, b) {
  const out = [];
  const end = toDayNumber(b);
  for (let n = toDayNumber(a); n <= end; n++) out.push(fromDayNumber(n));
  return out;
}

export function compareDate(a, b) {
  return a < b ? -1 : a > b ? 1 : 0; // ISO 字串可直接比較
}

/** 週次：以 weekOneMonday 所在週為第 1 週 */
export function weekIndex(iso, weekOneMonday) {
  return Math.floor((toDayNumber(mondayOf(iso)) - toDayNumber(weekOneMonday)) / 7) + 1;
}

// Howard Hinnant 演算法（純整數）
function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function civilFromDays(z) {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return { y: y + (m <= 2 ? 1 : 0), m, d };
}
