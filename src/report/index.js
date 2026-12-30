// 單科缺課明細表：公開介面（瀏覽器與 Node 皆可用，無相依套件）
import { buildSubjectReport, taiwanDate } from './model.js';
import { renderDocx } from './docx.js';
import { renderXlsx } from './xlsx.js';
import { buildSummary, renderSummaryDocx, renderSummaryXlsx } from './summary.js';

export { buildSubjectReport, TRIAL_TEXT, REGULATIONS, REPORT_VERSION, REPORT_SECTIONS, resolveSections, formatDate, taiwanDate, dataFingerprint } from './model.js';
export { renderDocx } from './docx.js';
export { buildWarningSlip, renderWarningDocx, renderWarningXlsx } from './warning.js';
export { renderXlsx } from './xlsx.js';
export { buildSummary, renderSummaryDocx, renderSummaryXlsx } from './summary.js';
export { buildSchoolSummary, SCHOOL_SIGNERS } from './school-summary.js';
export { renderSchoolDocx, schoolHtmlDocument } from './school-summary-render.js';
export { printDocument } from './print-html.js';
export { createZip, readZip, crc32 } from './zip.js';
export { captureDocx, buildDocxSections } from './docx-writer.js';
export { captureXlsx, mergeXlsx } from './xlsx-writer.js';
export { sha256Hex, stableStringify } from './sha256.js';

export const MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/**
 * 檔名的一段文字：去掉 Windows 檔名不允許的字元（\ / : * ? " < > |）、空白、控制字元、
 * U+FFFE／U+FFFF 與落單的代理字元，以及首尾的句點（Windows 解壓縮遇到結尾句點會失敗）。
 */
export function fileNamePart(s) {
  return String(s ?? '')
    .replace(/[\\/:*?"<>|\s\u0000-\u001f\u007f\uFFFE\uFFFF]+|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/^\.+|\.+$/g, '');
}

/** 壓縮檔內同名檔案加上（2）、（3）…（不分大小寫比對，Windows 解壓縮才不會互相覆蓋） */
export function uniqueFileNames(names) {
  const used = new Set();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let out = name;
    for (let k = 2; used.has(out.toLowerCase()); k++) out = `${base}(${k})${ext}`;
    used.add(out.toLowerCase());
    return out;
  });
}

/** 建議檔名：缺課明細表_班級_座號_姓名_科目_產生日期（台灣時間）.docx */
export function reportFileName(model, ext) {
  const h = model.header;
  const clean = fileNamePart;
  const day = taiwanDate(h.generatedAt).replace(/-/g, ''); // 與內文「產生時間」同為台灣日期
  return `缺課明細表${model.trial ? '(參考試算)' : ''}${model.edition.full ? '' : '(選擇版)'}_${clean(h.className)}_${clean(h.student.seat)}_${clean(h.student.name)}_${clean(h.subject)}_${day}.${ext}`;
}

/** 一次產生 Word 與 Excel */
export function exportSubjectReport(result, opts) {
  const model = buildSubjectReport(result, opts);
  if (!model.checksOk) {
    const bad = model.checks.filter((c) => !c.ok).map((c) => `${c.name}：應為 ${c.expected}，報表 ${c.actual}`);
    throw new Error(`報表自我核對不一致，已停止輸出：${bad.join('；')}`);
  }
  return {
    model,
    docx: { bytes: renderDocx(model), fileName: reportFileName(model, 'docx'), mime: MIME.docx },
    xlsx: { bytes: renderXlsx(model), fileName: reportFileName(model, 'xlsx'), mime: MIME.xlsx },
  };
}

/** 建議檔名：缺課總表_班級_座號_姓名_產生日期.docx（全班總表沒有座號姓名，寫「全班」） */
export function summaryFileName(model, ext) {
  const clean = fileNamePart;
  const day = taiwanDate(model.generatedAt).replace(/-/g, '');
  const whom = model.student ? `${clean(model.student.seat)}_${clean(model.student.name)}` : '全班';
  return `缺課總表${model.trial ? '(參考試算)' : ''}_${clean(model.className)}_${whom}_${day}.${ext}`;
}

/** 一次產生總表的 Word 與 Excel */
export function exportSummary(result, opts) {
  const model = buildSummary(result, opts);
  return {
    model,
    docx: { bytes: renderSummaryDocx(model), fileName: summaryFileName(model, 'docx'), mime: MIME.docx },
    xlsx: { bytes: renderSummaryXlsx(model), fileName: summaryFileName(model, 'xlsx'), mime: MIME.xlsx },
  };
}

/** 瀏覽器下載（Node 環境不可用） */
export function downloadFile({ bytes, fileName, mime }) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export { renderTodoXlsx, renderTodoDocx } from './todo-list.js';
