// 匯出檔的學分註記（#320）：學分取自開學版課表時，Word、Excel 和畫面單科明細一樣寫「依開學版課表」。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { subjectReport } from '../app/report.js';
import { readZip } from '../src/report/index.js';
import { buildWarningSlip, renderWarningDocx, renderWarningXlsx } from '../src/report/warning.js';

const text = (bytes) => [...readZip(bytes).values()].map((b) => new TextDecoder().decode(b)).join('');

/** 範例資料裡第一位有計入缺課、可出報告的學生與科目 */
function sample() {
  const data = demoData();
  const cls = data.classes[0];
  const result = compute(data, cls, 1);
  for (const st of result.students) {
    if (st.pendingVerify) continue;
    const slip = buildWarningSlip(result, { studentId: st.student.id });
    if (slip.subjects.length) return { data, cls, result, studentId: st.student.id, subject: slip.subjects[0].subject };
  }
  throw new Error('範例資料沒有可出報告的缺課');
}

test('#320 缺課明細表與預警單：開學版學分寫「依開學版課表」', () => {
  const { data, cls, result, studentId, subject } = sample();
  const outputs = () => {
    const report = subjectReport(data, cls, result, studentId, subject);
    const slip = buildWarningSlip(result, { studentId });
    return [text(report.docx.bytes), text(report.xlsx.bytes), text(renderWarningDocx(slip)), text(renderWarningXlsx(slip))];
  };
  for (const out of outputs()) assert.doesNotMatch(out, /依開學版課表/);
  result.subjects.find((s) => s.subject === subject).creditsSource = 'opening';
  for (const s of result.students) for (const sr of s.subjects) if (sr.subject === subject) sr.creditsSource = 'opening';
  for (const out of outputs()) assert.match(out, /依開學版課表/);
  assert.ok(buildWarningSlip(result, { studentId }).notes.includes(`「${subject}」的學分（依開學版課表）。`));
});
