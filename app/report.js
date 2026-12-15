// 證據報告下載：單科 Word／Excel，或多科打包成 zip。產生前報表模組會自我核對，不一致就停止輸出。
import { exportSubjectReport, createZip, taiwanDate, fileNamePart, uniqueFileNames, MIME } from '../src/report/index.js';
import { engineInput } from './model.js';

/** 報表共用選項 */
export function reportOptions(data, cls, studentId, subject, sections) {
  const s = data.settings ?? {};
  const signers = String(s.signers ?? '').split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);
  return {
    studentId, subject,
    input: engineInput(data, cls),
    schoolName: s.schoolName ?? '',
    termLabel: data.semester?.label ?? '',
    className: cls.name,
    dateStyle: 'roc',
    ...(signers.length ? { signers } : {}),
    ...(sections ? { sections } : {}),
  };
}

/** 單科報告 → { docx, xlsx, model } */
export function subjectReport(data, cls, result, studentId, subject, sections, extra = {}) {
  const st = (result.students ?? []).find((x) => x.student.id === studentId);
  if (st?.pendingVerify) throw new Error(`${st.student.name ?? ''}的缺曠待驗算（${st.pendingVerify}），先不出報告`);
  return exportSubjectReport(result, { ...reportOptions(data, cls, studentId, subject, sections), ...extra });
}

/**
 * 多科報告打包。items: [{studentId, subject}]，kinds: ['docx','xlsx']，sections 省略＝完整版。
 * 回傳 { file: {bytes, fileName, mime}, count, failed: [{studentId, subject, message}] }
 */
export function bundleReports(data, cls, result, items, kinds = ['docx', 'xlsx'], label = '證據報告', sections, now = new Date()) {
  const files = [];
  const failed = [];
  for (const it of items) {
    try {
      const out = subjectReport(data, cls, result, it.studentId, it.subject, sections, { generatedAt: now.toISOString() }); // 同一批同一個產生時間
      for (const k of kinds) files.push({ name: out[k].fileName, data: out[k].bytes });
    } catch (err) {
      failed.push({ ...it, message: err.message });
    }
  }
  const day = taiwanDate(now).replace(/-/g, ''); // 台灣日期（UTC+8），與報告內文一致
  const names = uniqueFileNames(files.map((f) => f.name)); // 同名檔案（例如兩位同名同座號）不互相覆蓋
  files.forEach((f, i) => { f.name = names[i]; });
  return {
    file: { bytes: createZip(files, now), fileName: `${fileNamePart(label)}_${fileNamePart(cls.name)}_${day}.zip`, mime: 'application/zip' },
    count: items.length - failed.length,
    failed,
  };
}

export { MIME };
