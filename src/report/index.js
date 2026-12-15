// 單科證據報告：公開介面（瀏覽器與 Node 皆可用，無相依套件）
import { buildSubjectReport, taiwanDate } from './model.js';
import { renderDocx } from './docx.js';
import { renderXlsx } from './xlsx.js';

export { buildSubjectReport, REGULATIONS, REPORT_VERSION, REPORT_SECTIONS, resolveSections, formatDate, taiwanDate } from './model.js';
export { renderDocx } from './docx.js';
export { buildWarningSlip, renderWarningDocx, renderWarningXlsx } from './warning.js';
export { renderXlsx } from './xlsx.js';
export { createZip, readZip, crc32 } from './zip.js';
export { sha256Hex, stableStringify } from './sha256.js';

export const MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

/** 建議檔名：證據報告_班級_座號_姓名_科目_產生日期（台灣時間）.docx */
export function reportFileName(model, ext) {
  const h = model.header;
  const clean = (s) => String(s ?? '').replace(/[\\/:*?"<>|\s]+/g, '');
  const day = taiwanDate(h.generatedAt).replace(/-/g, ''); // 與內文「產生時間」同為台灣日期
  return `證據報告${model.edition.full ? '' : '(選擇版)'}_${clean(h.className)}_${clean(h.student.seat)}_${clean(h.student.name)}_${clean(h.subject)}_${day}.${ext}`;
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
