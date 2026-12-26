// 常變動資料的最後匯入日（頁首與匯出都要有）與三個實測小項。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { dataDates, dataDatesText } from '../app/datadates.js';
import { demoData } from '../app/demo.js';
import { stepMenu } from '../app/views/shell.js';
import { flowStatus } from '../app/flow.js';
import { checkImportFile } from '../src/import/filecheck.js';
import { computeClass } from '../src/index.js';
import { exportSubjectReport, readZip } from '../src/report/index.js';
import { buildWarningSlip, renderWarningDocx, renderWarningXlsx } from '../src/report/warning.js';
import { demoInput, demoOptions } from '../examples/demo-input.js';

const xmlOf = (bytes) => [...readZip(bytes).values()].map((b) => new TextDecoder().decode(b)).join('');
const day = (d) => d.slice(5);
const empty = () => ({ school: { sources: [], classes: {} }, classes: [] });

test('沒匯入寫「未匯入」、有資料但沒有匯入時間寫「日期未知」', () => {
  assert.equal(dataDatesText(dataDates(empty()), day), '課表 未匯入・調課單 未匯入・缺曠 未匯入');
  const d = demoData();
  d.school.sources = [];
  assert.equal(dataDatesText(dataDates(d), day), '課表 日期未知・調課單 日期未知・缺曠 未匯入');
  d.attendance = { imports: [{ rows: [] }] };
  assert.equal(dataDates(d).attendance.state, 'unknown');
});

test('各取最後一次匯入；手動登記的調課不算匯入', () => {
  const d = empty();
  d.school.sources = [
    { kind: 'timetable', importedAt: '2026-09-01T12:00:00' }, { kind: 'timetable', importedAt: '2026-09-20T12:00:00' },
    { kind: 'moves', importedAt: '2026-10-05T12:00:00' }, { kind: 'calendar', importedAt: '2026-12-01T12:00:00' },
  ];
  d.attendance = { imports: [{ importedAt: '2026-12-10T12:00:00' }, { importedAt: '2026-11-02T12:00:00' }] };
  assert.equal(dataDatesText(dataDates(d), day), '課表 09-20・調課單 10-05・缺曠 12-10');
  const manual = empty();
  manual.school.classes = { 甲: { moves: [{ sheetId: '人工' }] } };
  assert.equal(dataDates(manual).moves.state, 'none');
});

test('單科報告與預警單的 Word、Excel 都寫出資料更新日期', () => {
  const dataDatesLine = '課表 115/09/01・調課單 未匯入・缺曠 日期未知';
  const report = exportSubjectReport(computeClass(demoInput), { studentId: 'st01', subject: '數學', input: demoInput, ...demoOptions, dataDates: dataDatesLine });
  const slip = buildWarningSlip(computeClass(demoInput), { studentId: 'st01', dataDates: dataDatesLine });
  for (const bytes of [report.docx.bytes, report.xlsx.bytes, renderWarningDocx(slip), renderWarningXlsx(slip)]) assert.ok(xmlOf(bytes).includes(dataDatesLine));
});

test('手機的 0 學分檢核對象在工作流程選單裡', () => {
  const flow = flowStatus(demoData());
  assert.match(String(stepMenu(flow, 'leave', '甲班＋2 人（14）')), /data-action="scope-open"[\s\S]*甲班＋2 人（14）/);
  assert.doesNotMatch(String(stepMenu(flow, 'leave')), /scope-open/);
});

test('Excel 不露出課表的內部代碼，兩張續頁表有重複標題列', () => {
  const input = structuredClone(demoInput);
  const ids = new Map(input.timetableVersions.map((v, i) => [v.id, `v_zz9x${i}`]));
  input.timetableVersions = input.timetableVersions.map((v) => ({ ...v, id: ids.get(v.id), label: '' }));
  const out = exportSubjectReport(computeClass(input), { studentId: 'st01', subject: '數學', input, ...demoOptions });
  const xml = xmlOf(out.xlsx.bytes);
  assert.ok(!xml.includes('v_zz9x'));
  assert.ok(xml.includes('課表版本 1'));
  assert.ok(xml.includes("'行事曆依據'!$3:$3"));
  assert.match(xml, /'調課與課表'!\$\d+:\$\d+/);
});

test('副檔名正確但內容壞掉：不說「要選 .docx，你的是 .docx」', () => {
  const head = new TextEncoder().encode('garbage');
  for (const [kind, name] of [['tt', 'a.docx'], ['mv', 'a.docx'], ['att', 'a.xls']]) {
    const msg = checkImportFile(kind, { name, size: 7, head });
    assert.match(msg, /內容損壞或不是真正的/);
    assert.doesNotMatch(msg, /要選/);
  }
  assert.match(checkImportFile('tt', { name: 'a.pdf', size: 7, head }), /要選/);
});
