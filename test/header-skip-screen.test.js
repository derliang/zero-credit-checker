// 欄名與略過列的畫面流程（#319）：真的載入 app/main.js、按畫出來的按鈕。全部虛構資料。
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './helpers/load-main.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const { dom, app } = await loadMain();
afterEach(() => assert.deepEqual(dom.logged, []));

const fileInput = (kind) => dom.$(`input[data-action="import-file"][data-kind="${kind}"]`);
const settle = async () => { for (let i = 0; i < 30; i++) await dom.tick(); };
const who = { cls: '101', clsName: '高一甲班' };
const rowsOf = () => [
  attendanceRow({ ...who, seat: 1, no: '900101', name: '虛構一號', date: '2026-09-07', cells: { 1: '曠' } }),
  attendanceRow({ ...who, seat: 2, no: '900102', name: '虛構二號', date: '2026-09-08', cells: { 2: '事' } }),
];
const xlsFile = (name, rows, map) => new File([buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER.map((h) => map[h] ?? h), ...rows] }])], name, { lastModified: Date.UTC(2026, 8, 30) });
const file = () => xlsFile('缺曠.xls', [...rowsOf(), ['以上資料僅供參考']], { 日期: '缺課日', 學號: '學生代號' });

test('建資料 → 名單匯入（欄名認不出來時指定欄位）', async () => {
  await dom.goto('#/setup');
  await dom.click(dom.$('#app [data-action="manual-new"]'));
  await dom.goto('#/classes');
  const csv = '班級,座號,代號,稱呼\r\n高一甲班,1,900101,虛構一號\r\n高一甲班,2,900102,虛構二號\r\n';
  await dom.change(fileInput('roster'), [new File([`﻿${csv}`], '名單.csv')]);
  await settle();
  assert.ok(app.ui.imp.columns, '應該進指定欄位畫面');
  assert.ok(dom.$('[data-action="col-apply"]').disabled);
  await dom.change(dom.$('select[data-action="col-pick"][data-key="studentNo"]'), '代號');
  await dom.change(dom.$('select[data-action="col-pick"][data-key="name"]'), '稱呼');
  await dom.click('col-apply');
  await settle();
  assert.ok(app.ui.imp.roster, '指定後進名單預覽');
  await dom.click('roster-apply');
  await settle();
  assert.deepEqual(app.data.rules.map((r) => [r.kind, r.match, r.to]), [['header', '代號', 'studentNo'], ['header', '稱呼', 'name']]);
  assert.deepEqual(app.data.rulesLog.filter((l) => l.act === 'apply').map((l) => l.unit), ['欄', '欄']);
});

test('缺曠匯入：指定日期欄 → 選學號欄 → 略過頁尾 → 套用記成規則', async () => {
  await dom.goto('#/absences');
  await dom.change(fileInput('att'), [file()]);
  await settle();
  assert.ok(app.ui.imp.columns, '日期欄改名要進指定欄位畫面');
  await dom.change(dom.$('select[data-action="col-pick"][data-key="date"]'), '缺課日');
  await dom.change(dom.$('input[data-action="col-keep"][data-key="date"]'), true);
  await dom.click('col-apply');
  await settle();
  assert.ok(app.ui.imp.att, '指定後進缺曠預覽');

  await dom.change(dom.$('select[data-action="att-no-col"]'), '學生代號');
  await settle();
  assert.equal(app.ui.imp.att.items[0].imp.headers.學生代號, 'studentNo');
  assert.equal(dom.exists('select[data-action="att-no-col"]'), false);

  await dom.click(dom.$('[data-action="foot-open"]'));
  assert.ok(dom.$('.foot-form'));
  await dom.click(dom.$('[data-action="foot-apply"]'));
  await settle();
  assert.deepEqual(app.ui.imp.att.items[0].imp.skips, ['以上資料僅供參考']);
  await dom.click(dom.$('[data-action="read-drop"][data-group="skip"]'));
  await settle();
  assert.equal(app.ui.imp.att.items[0].imp.skips, undefined, '取消指定就不略過');
  await dom.click(dom.$('[data-action="foot-open"]'));
  await dom.click(dom.$('[data-action="foot-apply"]'));
  await settle();

  await dom.click('att-apply');
  await settle();
  assert.equal(app.data.attendance.imports.length, 1);
  assert.deepEqual(app.data.rules.filter((r) => r.kind !== 'header').map((r) => [r.kind, r.match]), [['skip', '以上資料僅供參考']]);
  assert.ok(app.data.rules.some((r) => r.match === '缺課日' && r.to === 'date'));
});

test('下次匯入同樣的檔直接套用，畫面列出並可「這次不要用」；我的規則列得出來', async () => {
  await dom.goto('#/absences');
  await dom.change(fileInput('att'), [file()]);
  await settle();
  assert.ok(app.ui.imp.att, '不用再指定欄位');
  const off = dom.all('[data-action="read-off"]');
  assert.equal(off.length, 3, '日期欄、學號欄、略過列三條都列出');
  const skip = app.data.rules.find((r) => r.kind === 'skip');
  await dom.click(dom.$(`[data-action="read-off"][data-key^="${skip.id}|"]`));
  await settle();
  assert.equal(app.ui.imp.att.items[0].imp.skips, undefined);
  await dom.click('import-clear');
  await dom.goto('#/settings?tab=import');
  await settle();
  const text = dom.$('#app').textContent;
  assert.match(text, /缺課日/);
  assert.match(text, /以上資料僅供參考/);
});
