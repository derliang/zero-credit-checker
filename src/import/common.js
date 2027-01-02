// 匯入共用工具：中文數字、民國年、班級名稱、警示。
import { fromDayNumber, toDayNumber, isValidDate } from '../date.js';

const CN_DIGIT = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

/** 全形 ASCII（數字、英文、（）／～－：等標點，U+FF01～FF5E）與全形空白轉半形 */
export function toHalfWidth(s) {
  return String(s ?? '').replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/　/g, ' ');
}

/** '一一五' → 115、'十二' → 12、'115' → 115；無法解析回傳 null */
export function parseChineseNumber(s) {
  const t = toHalfWidth(s).trim();
  if (/^\d+$/.test(t)) return Number(t);
  if (!t) return null;
  if (/^[〇零一二三四五六七八九]+$/.test(t)) return Number([...t].map((c) => CN_DIGIT[c]).join(''));
  const m = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(t);
  if (m) return (m[1] ? CN_DIGIT[m[1]] : 1) * 10 + (m[2] ? CN_DIGIT[m[2]] : 0);
  return null;
}

/** 星期文字 → 1～7（一/1/週一/星期一） */
export function parseWeekday(s) {
  const t = toHalfWidth(s).replace(/星期|週|周|禮拜/g, '').trim();
  if (/^[1-7]$/.test(t)) return Number(t);
  const i = '一二三四五六日'.indexOf(t);
  if (i >= 0 && t.length === 1) return i + 1;
  if (t === '天') return 7;
  return null;
}

export function ymd(y, m, d) {
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidDate(iso) ? iso : null;
}

/**
 * 學年度＋學期 → 該學期大約涵蓋的西元年月範圍（用來把「月/日」補上年份）。
 * 第一學期：8月～隔年1月；第二學期：2月～7月。
 */
export function termYearFor(academicYear, term, month) {
  const y = academicYear + 1911;
  if (term === 2) return y + 1;
  return month >= 7 ? y : y + 1;
}

/** 只有月日時，挑最接近 anchor 日期的年份 */
export function nearestYearDate(month, day, anchorIso) {
  const ay = Number(anchorIso.slice(0, 4));
  let best = null;
  for (const y of [ay - 1, ay, ay + 1]) {
    const iso = ymd(y, month, day);
    if (!iso) continue;
    const dist = Math.abs(toDayNumber(iso) - toDayNumber(anchorIso));
    if (!best || dist < best.dist) best = { iso, dist };
  }
  return best?.iso ?? null;
}

export function addDaysIso(iso, k) {
  return fromDayNumber(toDayNumber(iso) + k);
}

/** 寫明提早結束的課表版本（補充課表）：到期後要接回原課表（#320） */
export const isTemporaryVersion = (v, semester) => v.endsAtSemesterEnd === false && !!v.endDate && !!semester?.endDate && v.endDate < semester.endDate;

/**
 * 重排「接回原課表」段：補充課表結束的隔天起、到下一版開始前（或學期末），接回它之前最近的一版非短期課表。
 * 接回段帶 resumes（原版的 id），每次都丟掉重推，所以和匯入順序無關。沒有短期版時清單原樣回傳。
 */
export function withResumes(versions, semester) {
  if (!versions.some((v) => v.resumes || isTemporaryVersion(v, semester))) return versions;
  const list = versions.filter((v) => !v.resumes).sort((a, b) => String(a.startDate ?? '').localeCompare(String(b.startDate ?? '')));
  const out = [];
  list.forEach((v, i) => {
    out.push(v);
    if (!isTemporaryVersion(v, semester)) return;
    const from = addDaysIso(v.endDate, 1);
    const next = list[i + 1];
    const to = next?.startDate ? addDaysIso(next.startDate, -1) : semester.endDate;
    const base = list.slice(0, i).reverse().find((x) => !isTemporaryVersion(x, semester));
    if (!base || from > to) return;
    // 讀取問題、發布日、來源檔留在原版上就好
    const { published, source, archive, readIssues, readIssuesOk, endsAtSemesterEnd, ...rest } = base;
    const md = base.startDate ? `${Number(base.startDate.slice(5, 7))}/${Number(base.startDate.slice(8, 10))} ` : '';
    out.push({ ...rest, id: `${v.id}~back`, label: `接回 ${md}版`, startDate: from, endDate: to, resumes: base.id });
  });
  return out;
}

/** 班級名稱正規化（比對用）：去空白、全形轉半形、去掉結尾「班」 */
export function classKey(name) {
  return toHalfWidth(name).replace(/\s/g, '').replace(/班$/, '');
}

/**
 * 班名關鍵字後面接的文字是否算「到此為止」：班名以數字結尾時，後面緊接數字不算（「高一1」不是「高一10」）。
 * 調課單班級欄（matchOfficialClass）與行事曆標題（classesOf）共用這條規則。
 */
export function classKeyBoundaryOk(key, rest) {
  return !(/\d$/.test(key) && /^\d/.test(rest));
}

/** 年級：高一=1、高二=2、高三=3；國中部回傳 null */
export function gradeOfClass(name) {
  const m = /^高([一二三])/.exec(classKey(name));
  return m ? '一二三'.indexOf(m[1]) + 1 : null;
}

export function isJuniorClassName(name) {
  return /^(初|國)[一二三中]?/.test(classKey(name)) || /^[789]年/.test(classKey(name));
}

/** 統一的警示格式。severity：error＝紅（必須處理）、warning＝黃（待確認）、info＝提示 */
export function warn(list, severity, code, message, extra = {}) {
  const w = { severity, code, message, ...extra };
  list.push(w);
  return w;
}

/**
 * 匯入時沒預期到的程式錯誤（TypeError、RangeError，多半是檔案壞了）換成中文；原始訊息留在 detail，畫面收在可展開的細節裡（#316）。
 * 自己寫的中文訊息照原樣。
 */
export function importError(err) {
  const raw = String(err?.message ?? err);
  if ((err instanceof TypeError || err instanceof RangeError) && !/[\u4e00-\u9fff]/.test(raw)) {
    return { message: '檔案可能損毀，讀不出內容；請重新匯出或重新下載後再匯入', detail: `${err.name}: ${raw}` };
  }
  return { message: raw, detail: '' };
}
