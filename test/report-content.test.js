// 各報表要列什麼（#513、#521、#530）。虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { summaryReport } from '../app/report.js';
import { readZip } from '../src/report/index.js';

const text = (bytes) => [...readZip(bytes)].filter(([n]) => n.endsWith('.xml')).map(([, b]) => new TextDecoder().decode(b)).join('').replace(/<[^>]+>/g, '');

function reports() {
  const data = demoData();
  const cls = data.classes[0];
  const result = compute(data, cls, 'rc');
  const student = result.students.find((s) => s.student.name === '林一帆').student.id;
  return { data, cls, one: summaryReport(data, cls, result, student), all: summaryReport(data, cls, result, undefined) };
}

test('#521 各科總表：不列人工決定清單，附錄只有法規', () => {
  const { one } = reports();
  for (const bytes of [one.docx.bytes, one.xlsx.bytes]) {
    const t = text(bytes);
    assert.ok(t.includes('一、法規'));
    for (const gone of ['人工決定清單', '校內規則與本工具預設', '本次使用的資料']) assert.ok(!t.includes(gone), gone);
  }
});

test('#530 班級總表：欄名、大標，附錄的本次使用資料沒有行事曆、調課單寫到最後通知', () => {
  const { all } = reports();
  for (const bytes of [all.docx.bytes, all.xlsx.bytes]) {
    const t = text(bytes).replace(/\s/g, '');
    for (const s of ['班級總表', '缺曠事假節數', '缺曠事假比例', '超過1/3節數', '二、本次使用的資料', '最後通知']) assert.ok(t.includes(s), s);
    for (const gone of ['人工決定清單', '校內規則與本工具預設']) assert.ok(!t.includes(gone), gone);
  }
  assert.deepEqual(all.model.appendix.data.map(([k]) => k), ['課表', '調課單']);
});
