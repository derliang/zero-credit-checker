// 匯入資料清洗（#318）：缺曠檔與名單共用的整理規則。
// 缺曠的第二套驗算（src/attendance/verify.js）刻意不引用這裡，照同一份規格另外實作；改規則兩邊都要改、並補測試。
import { toHalfWidth } from './common.js';

/** 全形轉半形；零寬字元拿掉、不換行空白當一般空白；去前後空白 */
export const cleanText = (v) => toHalfWidth(String(v ?? '').replace(/[\u200b-\u200d\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ')).trim();

/** 欄名：去括號註記與所有空白（「日期(民國)」「學 號」） */
export const cleanHeader = (v) => cleanText(v).replace(/[(【[][^)】\]]*[)】\]]/g, '').replace(/\s+/g, '');

/** 欄名同義字（缺曠與名單共用） */
export const HEADERS = {
  classCode: ['班級', '班級代碼', '班級代號'],
  className: ['班級名稱', '班別'],
  seat: ['座號', '號碼', '座位號碼'],
  studentNo: ['學號', '學生學號', '學生證號'],
  name: ['姓名', '學生姓名', '中文姓名'],
  teacher: ['導師姓名', '導師'],
  date: ['日期', '缺曠日期', '請假日期'],
  week: ['週別', '週次'],
  weekday: ['星期'],
  registered: ['登錄日期', '登錄時間'],
};

/**
 * 使用者可以指定「哪一欄是什麼」的欄（#319 欄名規則）。只有這五種；節次欄不做同義字，指錯會直接改到缺課節數。
 * cls＝班級欄。
 */
export const USER_FIELDS = { date: '日期', studentNo: '學號', seat: '座號', name: '姓名', cls: '班級' };

/** 一列的開頭字樣：第一個有字的格子、去空白（略過列規則與頁尾判斷共用） */
export const startText = (v) => cleanText(v).replace(/\s+/g, '');
export const leadText = (row) => startText((row ?? []).find((v) => cleanText(v) !== ''));
/** 略過列規則的開頭字樣至少幾個字：太短會吃到別的列 */
export const SKIP_MIN = 2;

/** 學號：去引號（Excel 的文字標記）、空白、全形 */
export const cleanStudentNo = (v) => cleanText(v).replace(/^['’‘`´"]+|['’‘`´"]+$/g, '').replace(/\s+/g, '');

/** 日期文字：拿掉開頭的「民國」、結尾的星期與時間 */
export const cleanDateText = (v) => cleanText(v)
  .replace(/^(中華)?民國\s*/, '')
  .replace(/[\sT]+\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?$/, '')
  .replace(/\s*\((週|周|星期|禮拜)?[一二三四五六日天]\)$/, '')
  .replace(/\s*(星期|週|周|禮拜)[一二三四五六日天]$/, '');

/** 班名裡年級位置的阿拉伯數字（「高１甲」）→ 中文；後面要接班別（「高1甲」），單獨的數字不猜 */
export const cleanClassName = (v) => String(v ?? '').replace(/([高初國])\s*([123１２３])(?=[^\d０-９\s班年學])/g, (_, a, n) => a + '一二三'[Number(toHalfWidth(n)) - 1]);

/** 清洗紀錄：改了幾處、一兩個「前 → 後」（清洗預覽用） */
export const tally = () => ({ n: 0, examples: [] });
export function noteClean(t, from, to) {
  t.n++;
  if (t.examples.length < 2 && !t.examples.some((x) => x[0] === from)) t.examples.push([from, to]);
}

const FOOTER_RE = /^(合計|總計|小計|共計|製表|製單|列印|印表|頁次|第\d+頁|承辦人|備註)/;
/** 頁尾列：第一個有字的格子是合計、製表、列印、頁次之類 */
export const isFooterRow = (row) => FOOTER_RE.test(leadText(row));

const letterOf = (i) => (i < 26 ? '' : letterOf(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/**
 * 標題列裡還沒認到的欄（給使用者指定用）：[{ index, letter, title, sample }]。
 * title＝cleanHeader 之後的欄名（欄名規則用它比對）；沒有欄名、或已被認走的欄不列。sample＝底下第一個有字的格子。
 */
export function freeColumns(rows, headerRow, used) {
  const taken = new Set(used);
  const seen = new Set();
  const out = [];
  (rows[headerRow] ?? []).forEach((v, index) => {
    const title = cleanHeader(v);
    if (!title || taken.has(index) || seen.has(title)) return;
    seen.add(title);
    const sample = rows.slice(headerRow + 1, headerRow + 8).map((r) => r?.[index]).find((x) => cleanText(x) !== '') ?? '';
    out.push({ index, letter: letterOf(index), title, sample });
  });
  return out;
}

/** 姓名後面的註記：「王小明(轉出)」「王小明*」 */
const NOTE_RE = /[(（【[][^)）】\]]*(轉出|轉入|轉學|休學|復學|退學|延修|重讀|借讀)[^)）】\]]*[)）】\]]|[*＊※▲△★☆#＃]|(轉出|休學|退學)$/;

/** 名單裡要人看一下、但照樣收的事：同班同座號、姓名帶註記。classes＝[{ classKey, name, sheet?, students: [{ seat, name }] }] */
export function rosterWarnings(classes) {
  const out = [];
  for (const c of classes) {
    const add = (text) => out.push({ classKey: c.classKey, text: `${c.name ?? `「${c.sheet}」`}${text}` });
    const seats = new Map();
    for (const s of c.students ?? []) if (s.seat != null && s.seat !== '') (seats.get(Number(s.seat)) ?? seats.set(Number(s.seat), []).get(Number(s.seat))).push(s.name);
    for (const [seat, names] of seats) if (names.length > 1) add(`有 ${names.length} 位 ${seat} 號：${names.join('、')}`);
    const marked = (c.students ?? []).filter((s) => NOTE_RE.test(s.name ?? '')).map((s) => s.name);
    if (marked.length) add(`姓名帶註記：${marked.join('、')}，目前照原樣收`);
  }
  return out;
}
