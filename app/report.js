// 證據報告下載：單科 Word／Excel，或多科打包成 zip。產生前報表模組會自我核對，不一致就停止輸出。
import { exportSubjectReport, exportSummary, formatDate, createZip, taiwanDate, fileNamePart, uniqueFileNames, dataFingerprint, MIME } from '../src/report/index.js';
import { engineInput } from './model.js';
import { dataDates, dataDatesText } from './datadates.js';

/** 報表共用選項 */
export function reportOptions(data, cls, studentId, subject, sections, input = engineInput(data, cls)) {
  const s = data.settings ?? {};
  const signers = String(s.signers ?? '').split(/[、,，\s]+/).map((x) => x.trim()).filter(Boolean);
  return {
    studentId, subject,
    input,
    schoolName: s.schoolName ?? '',
    termLabel: data.semester?.label ?? '',
    className: cls.name,
    dateStyle: 'roc',
    dataDates: dataDatesText(dataDates(data), (d) => formatDate(d, 'roc', false)),
    ...(signers.length ? { signers } : {}),
    ...(sections ? { sections } : {}),
  };
}

/** 單科報告 → { docx, xlsx, model } */
export function subjectReport(data, cls, result, studentId, subject, sections, extra = {}) {
  const st = (result.students ?? []).find((x) => x.student.id === studentId);
  if (st?.pendingVerify) throw new Error(`${st.student.name ?? ''}的缺曠待驗算（${st.pendingVerify}），先不出報告`);
  const sr = st?.subjects.find((x) => x.subject === subject);
  if (sr?.hold?.length) throw new Error(`${st.student.name ?? ''} ${subject}暫停判定（${sr.hold[0].message}），先不出報告`);
  return exportSubjectReport(result, { ...reportOptions(data, cls, studentId, subject, sections, extra.input), ...extra });
}

/** 缺課達 1/3 總表 → { docx, xlsx, model }。studentId 省略＝全班 */
export function summaryReport(data, cls, result, studentId, extra = {}) {
  const { studentId: _s, subject: _j, sections: _x, ...opts } = reportOptions(data, cls, studentId, undefined, undefined, extra.input);
  return exportSummary(result, { ...opts, ...(studentId ? { studentId } : {}), ...extra });
}

/** 打包清單：flagged＝依所選算法已達 1/3 的科目；student＝本生各科。暫停判定的科目不出報告 */
export function reportItems(result, { mode, variant = 'noExclusion', scope = 'flagged', studentId }) {
  const items = [];
  for (const st of result.students ?? []) {
    if (scope === 'student' ? st.student.id !== studentId : st.pendingVerify) continue;
    for (const sr of st.subjects) {
      if (sr.hold?.length) continue;
      if (scope === 'student' || sr.modes[mode][variant].reached) items.push({ studentId: st.student.id, subject: sr.subject });
    }
  }
  return items;
}

/**
 * 多科報告打包。items: [{studentId, subject}]，kinds: ['docx','xlsx']，sections 省略＝完整版。
 * mode 省略＝正式算法；summaries=true 時，清單裡每位有達標科目的學生另附一份總表。
 * 回傳 { file: {bytes, fileName, mime}, count, summaryCount, failed: [{studentId, subject, message}] }
 */
export function bundleReports(data, cls, result, items, kinds = ['docx', 'xlsx'], label = '證據報告', sections, now = new Date(), { mode, summaries = false } = {}) {
  const files = [];
  const failed = [];
  // 同一批共用：輸入資料與資料指紋只算一次（每份都重算 SHA-256 在整班打包時很慢）、同一個產生時間
  const input = engineInput(data, cls);
  const shared = { input, fingerprint: dataFingerprint(input), generatedAt: now.toISOString(), ...(mode ? { mode } : {}) };
  for (const it of items) {
    try {
      const out = subjectReport(data, cls, result, it.studentId, it.subject, sections, shared);
      for (const k of kinds) files.push({ name: out[k].fileName, data: out[k].bytes });
    } catch (err) {
      failed.push({ ...it, message: err.message });
    }
  }
  let summaryCount = 0;
  for (const studentId of summaries ? [...new Set(items.map((x) => x.studentId))] : []) {
    try {
      const out = summaryReport(data, cls, result, studentId, shared);
      if (!out.model.rows.length) continue;
      for (const k of kinds) files.push({ name: out[k].fileName, data: out[k].bytes });
      summaryCount++;
    } catch (err) {
      failed.push({ studentId, subject: '總表', message: err.message });
    }
  }
  const day = taiwanDate(now).replace(/-/g, ''); // 台灣日期（UTC+8），與報告內文一致
  const names = uniqueFileNames(files.map((f) => f.name)); // 同名檔案（例如兩位同名同座號）不互相覆蓋
  files.forEach((f, i) => { f.name = names[i]; });
  return {
    file: { bytes: createZip(files, now), fileName: `${fileNamePart(label)}_${fileNamePart(cls.name)}_${day}.zip`, mime: 'application/zip' },
    count: items.length - failed.filter((f) => f.subject !== '總表').length,
    summaryCount,
    failed,
  };
}

export { MIME };
