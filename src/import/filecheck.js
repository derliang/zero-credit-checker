// 匯入檔案的第一道檢查：大小、檔頭（魔術數字）與副檔名。選錯檔時給白話訊息，不讓內部錯誤字眼出現在畫面上。
// 只看檔案開頭幾個位元組，不解析內容；通過不代表內容正確，內容由各匯入器判讀。

/** 單一匯入檔案大小上限（位元組）。真實檔案都在數 MB 以內 */
export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

const KIND_LABEL = { tt: '課表', mv: '調課單', att: '缺曠檔', ics: '行事曆', backup: '備份檔', roster: '名單' };
const EXPECT = { tt: '.docx（Word 文件）或 .pdf', mv: '.docx（Word 文件）或 .pdf', att: '.xls（學校系統匯出的缺曠檔）', roster: '.xlsx、.xls、.csv、.txt、.docx 或 .pdf', ics: '.ics（行事曆檔）', backup: '.json（本程式的存檔）' };

const startsWith = (b, sig) => sig.every((x, i) => b[i] === x);
const isZip = (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]);
const isPdfHead = (b) => startsWith(b, [0x25, 0x50, 0x44, 0x46]);
const isOle = (b) => startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);   // 舊版 Office（.doc、.xls）
const extOf = (name) => (/\.([^.\\/]+)$/.exec(String(name ?? ''))?.[1] ?? '').toLowerCase();

/**
 * 檢查選到的檔案。
 * @param {'tt'|'mv'|'att'|'ics'|'backup'} kind 要匯入的種類
 * @param {{ name: string, size: number, head: Uint8Array }} file head＝檔案開頭至少 8 個位元組（文字檔給前 64 個位元組即可）
 * @returns {string|null} 有問題時回傳給使用者看的訊息；沒問題回傳 null
 */
export function checkImportFile(kind, { name, size, head }) {
  const label = KIND_LABEL[kind] ?? '檔案';
  const want = EXPECT[kind] ?? '';
  const ext = extOf(name);
  if (!size) return `「${name}」是空檔案（0 位元組），請重新選擇${label}。`;
  if (size > MAX_IMPORT_BYTES) return `「${name}」太大（${(size / 1048576).toFixed(1)} MB），超過 ${MAX_IMPORT_BYTES / 1048576} MB，不像是${label}。請確認選對檔案。`;
  const b = head ?? new Uint8Array(0);

  if ((kind === 'tt' || kind === 'mv') && isPdfHead(b)) return null;
  if (kind === 'tt' || kind === 'mv') {
    if (ext === 'pdf') return `「${name}」的副檔名是 .pdf，但內容損壞或不是真正的 PDF。${label}要選 ${want}；請重新下載，或由原始檔另存 PDF。`;
    if (isOle(b)) return `「${name}」是舊版 Word 檔（.doc）。請用 Word 開啟後「另存新檔」成 .docx，再匯入${label}。`;
    if (!isZip(b) && (ext === 'docx' || ext === 'docm')) return `「${name}」的副檔名是 .${ext}，但內容損壞或不是真正的 Word 檔。請重新下載，或用 Word 開啟後另存新檔，再匯入${label}。`;
    if (!isZip(b)) return `「${name}」不是 Word 文件（.docx）或 PDF。${label}要選 ${want}${ext ? `；這個檔案的副檔名是 .${ext}` : ''}。`;
    if (ext && ext !== 'docx' && ext !== 'docm') return `「${name}」的副檔名是 .${ext}，不是 .docx。${label}要選 ${want}。`;
  } else if (kind === 'roster') {
    if (isOle(b) && ext === 'doc') return `「${name}」是舊版 Word 檔（.doc）。請用 Word 開啟後「另存新檔」成 .docx，再匯入${label}。`;
    if (['jpg', 'jpeg', 'png', 'heic', 'gif', 'bmp', 'webp'].includes(ext)) return `「${name}」是圖片。本工具不做文字辨識（OCR）；${label}要選 ${want}。`;
  } else if (kind === 'att') {
    if (isZip(b)) return `「${name}」是 .xlsx 或其他壓縮格式的檔案。目前缺曠檔只支援學校系統匯出的 .xls；請用原本匯出的 .xls，不要另存成 .xlsx。`;
    if (!isOle(b) && ext === 'xls') return `「${name}」的副檔名是 .xls，但內容損壞或不是真正的 Excel 檔。請從學校系統重新匯出缺曠檔再匯入。`;
    if (!isOle(b)) return `「${name}」不是 .xls 檔（Excel 97-2003）。缺曠檔要選 ${want}${ext ? `；這個檔案的副檔名是 .${ext}` : ''}。`;
  } else if (kind === 'ics') {
    if (isZip(b) || isOle(b)) return `「${name}」不是行事曆文字檔。行事曆要選 ${want}。`;
    const text = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(0, 64)).replace(/^\ufeff/, '').trimStart();
    if (!/^BEGIN:VCALENDAR/i.test(text)) return `「${name}」開頭不是行事曆格式（BEGIN:VCALENDAR）。行事曆要選 ${want}。`;
  } else if (kind === 'backup') {
    if (isZip(b) || isOle(b)) return `「${name}」不是本程式的存檔。要選 ${want}。`;
  }
  return null;
}

/** 讀 File 物件開頭，給 checkImportFile 用 */
export async function checkFile(kind, file) {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  return checkImportFile(kind, { name: file.name, size: file.size, head });
}
