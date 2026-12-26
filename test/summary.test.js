// 單一算法報告與缺課達 1/3 總表（使用者 2026-12-26）。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { buildSubjectReport, exportSubjectReport, buildSummary, exportSummary, readZip, TRIAL_TEXT } from '../src/report/index.js';
import { demoInput as rawDemo, demoOptions } from '../examples/demo-input.js';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';
import { bundleReports, reportItems, summaryReport } from '../app/report.js';
import { overviewView } from '../app/views/overview.js';
import { studentView } from '../app/views/student.js';
import { subjectView } from '../app/views/subject.js';

const GEN = '2026-12-22T02:30:00Z';
// 範例資料在「只算授課」才有達標的科目，本檔把它當正式判定算法（驗的是總表與參考試算的機制）
const demoInput = { ...rawDemo, officialMode: 'narrow' };
const dec = new TextDecoder();
const textOf = (bytes) => [...readZip(bytes).entries()].filter(([n]) => /^(word|xl)\/.*\.xml$/.test(n)).map(([, d]) => dec.decode(d)).join('');
const base = { input: demoInput, generatedAt: GEN, ...demoOptions };

test('非正式算法的證據報告：標題、檔名、判定都寫「參考試算」，且不帶其他算法', () => {
  const result = computeClass(demoInput);
  const out = exportSubjectReport(result, { studentId: 'st01', subject: '數學', ...base, mode: 'broad' });
  assert.equal(out.model.trial, true);
  assert.equal(out.model.title, undefined);
  assert.ok(out.model.header.title.includes(TRIAL_TEXT));
  assert.match(out.docx.fileName, /^證據報告\(參考試算\)_/);
  assert.match(out.model.conclusion[0].verdict.explain, /^參考試算，非正式判定：依「到校都算」未達 1\/3（本校正式判定依「只算授課」）$/);
  assert.deepEqual(out.model.modes, [{ mode: 'broad', label: '到校都算' }]);
  for (const bytes of [out.docx.bytes, out.xlsx.bytes]) {
    const t = textOf(bytes);
    assert.ok(t.includes(TRIAL_TEXT));
    assert.ok(!t.includes('照學分算'));
  }
});

test('不認得的算法直接報錯', () => {
  const result = computeClass(demoInput);
  assert.throws(() => buildSubjectReport(result, { studentId: 'st01', subject: '數學', ...base, mode: 'x' }), /未知的算法/);
  assert.throws(() => buildSummary(result, { mode: 'x' }), /未知的算法/);
});

test('總表：只列已達 1/3 的科目，數字和引擎一致', () => {
  const result = computeClass(demoInput);
  const m = buildSummary(result, { studentId: 'st01', ...base });
  const want = result.students[0].subjects.filter((s) => !s.hold?.length && s.modes.narrow.noExclusion.reached).map((s) => s.subject);
  assert.deepEqual(m.rows.map((r) => r.subject), want);
  const math = m.rows.find((r) => r.subject === '數學');
  assert.deepEqual([math.total, math.numerator, math.threshold, math.over], [71, 24, 24, 0]);
  assert.equal(math.absent + math.personal + math.missing, math.numerator);
  assert.equal(math.majorCount, 4);
  assert.equal(math.stillReached, false);
  assert.match(math.reachedOn, /115\/12\/11 第1節/);
  assert.equal(m.hasMajor, true);
});

test('總表 Word／Excel：內容、公式、檔名；全班總表標明不可給家長', () => {
  const result = computeClass(demoInput);
  const one = exportSummary(result, { studentId: 'st01', ...base });
  const all = exportSummary(result, base);
  assert.match(one.docx.fileName, /^缺課總表_高一示範班_99_王小明（虛構）_20261222\.docx$/);
  assert.match(all.xlsx.fileName, /^缺課總表_高一示範班_全班_20261222\.xlsx$/);
  assert.ok(!textOf(one.docx.bytes).includes('不可提供給家長'));
  assert.ok(textOf(all.docx.bytes).includes('不可提供給家長'));
  assert.match(dec.decode(readZip(all.docx.bytes).get('word/document.xml')), /w:orient="landscape"/);
  const sheet = dec.decode(readZip(one.xlsx.bytes).get('xl/worksheets/sheet1.xml'));
  assert.match(sheet, /<f>D6\+E6\+F6<\/f><v>24<\/v>/);
  assert.match(sheet, /<f>G6-ROUNDUP\(C6\/3,0\)<\/f><v>0<\/v>/);
});

test('總表：暫停判定的科目寫在表上，不默默漏掉', () => {
  const result = computeClass(demoInput);
  result.students[0].subjects[0].hold = [{ code: 'x', message: '虛構問題' }];
  const m = buildSummary(result, { studentId: 'st01', ...base });
  assert.ok(!m.rows.some((r) => r.subject === result.students[0].subjects[0].subject));
  assert.equal(m.skipped.length, 1);
  assert.ok(textOf(exportSummary(result, { studentId: 'st01', ...base }).docx.bytes).includes('虛構問題'));
});

const app = () => {
  const data = demoData();
  data.settings.officialMode = 'narrow';
  const cls = data.classes[0];
  const a = { data, rev: 1, ui: { variant: 'noExclusion', selAbs: null, mode: 'combined', overviewView: 'list' } };
  return { data, cls, app: a, result: compute(data, cls, 1) };
};

test('打包清單跟著所選算法；打包另附每位達標學生的總表', () => {
  const s = app();
  const count = (mode) => reportItems(s.result, { mode }).length;
  const want = (mode) => s.result.students.filter((st) => !st.pendingVerify).flatMap((st) => st.subjects.filter((x) => !x.hold?.length && x.modes[mode].noExclusion.reached)).length;
  for (const mode of ['narrow', 'broad', 'loose']) assert.equal(count(mode), want(mode), mode);
  const items = reportItems(s.result, { mode: 'narrow' });
  const out = bundleReports(s.data, s.cls, s.result, items, ['docx'], '證據報告_已達', undefined, new Date(GEN), { mode: 'narrow', summaries: true });
  const names = [...readZip(out.file.bytes).keys()];
  const people = new Set(items.map((x) => x.studentId)).size;
  assert.equal(out.summaryCount, people);
  assert.equal(names.filter((n) => n.startsWith('缺課總表_')).length, people);
  assert.equal(out.count, items.length);
  assert.ok(!names.some((n) => n.includes('全班')), '打包檔不放全班總表（可能發給家長）');
});

test('畫面：三個下載處都有算法下拉；總表按鈕在學生頁與檢核結果', () => {
  const s = app();
  const st = s.result.students[0];
  s.app.ui.reportMode = 'broad';
  const pages = {
    overview: String(overviewView(s.app, s.cls, s.result)),
    student: String(studentView(s.app, s.cls, s.result, st.student.id)),
    subject: String(subjectView(s.app, s.cls, s.result, st.student.id, '數學')),
  };
  for (const [name, html] of Object.entries(pages)) assert.match(html, /data-action="report-mode"[^>]*>.*<option value="broad" selected>到校都算（參考試算）/s, name);
  assert.match(pages.overview, /data-action="report-summary" data-scope="class" data-kind="xlsx"/);
  assert.match(pages.student, /data-action="report-summary" data-scope="student"/);
  assert.ok(summaryReport(s.data, s.cls, s.result, st.student.id).model.scope === 'student');
});
