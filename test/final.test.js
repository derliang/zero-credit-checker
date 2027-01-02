// #328：學期最終定案的條件、等待期、定案與解除
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, normalizeData, DATA_VERSION } from '../app/model.js';
import { demoData } from '../app/demo.js';
import { demoData as demoFixture } from './helpers/demo-fixture.js';
import { attendanceState } from '../app/model.js';
import { readAttendanceFile } from '../app/attendance.js';
import { prepareAttendance, applyAttendanceBatch } from '../app/importbatch.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';
import { canFinalize, finalChecks, finalFacts, finalize, isClassDay, lastClassDay, lockedFinal, unfinalize, waitDeadline, waitOf } from '../app/final.js';

const cls = { name: '甲班', lastDay: '2027-01-20', deadline: '2027-01-29', coveredTo: '2027-01-20', exportedOn: '2027-02-01', blocked: '', held: 0 };
const facts = (over = {}, c = {}) => ({ classes: [{ ...cls, ...c }], movesOk: true, calendarTo: '2027-01-20', unseen: false, operator: '承辦甲', ...over });
const failed = (f) => finalChecks(f).filter((x) => !x.ok).map((x) => x.code);

test('條件全過才能定案', () => {
  assert.deepEqual(failed(facts()), []);
  assert.ok(canFinalize(finalChecks(facts())));
});

test('缺曠只到倒數第二天、匯出早於期限（含當天）都不能定案，並說明缺什麼', () => {
  assert.deepEqual(failed(facts({}, { coveredTo: '2027-01-19' })), ['coverage']);
  assert.deepEqual(failed(facts({}, { exportedOn: '2027-01-29' })), ['fresh']);
  assert.deepEqual(failed(facts({}, { coveredTo: '', exportedOn: '' })), ['coverage', 'fresh']);
  assert.match(finalChecks(facts({}, { coveredTo: '2027-01-19' }))[0].detail[0], /1\/19.*1\/20/);
});

test('其他條件：調課單、行事曆、暫停判定、未看過的改變、沒有班級', () => {
  assert.deepEqual(failed(facts({ movesOk: false })), ['moves']);
  assert.deepEqual(failed(facts({ calendarTo: '' })), ['calendar']);
  assert.deepEqual(failed(facts({ calendarTo: '2027-01-19' })), ['calendar']);
  assert.deepEqual(failed(facts({}, { held: 1 })), ['held']);
  assert.deepEqual(failed(facts({ unseen: true })), ['seen']);
  assert.ok(!canFinalize(finalChecks(facts({ classes: [] }))));
});

test('上課日與等待期：週末、假日不算，補課日算；日曆天與月', () => {
  const marks = [{ date: '2027-01-22', type: 'holiday' }, { date: '2027-01-23', type: 'makeup' }];
  assert.equal(isClassDay('2027-01-22', marks), false);
  assert.equal(isClassDay('2027-01-23', marks), true);
  assert.equal(lastClassDay('2026-08-30', '2027-01-24'), '2027-01-22');
  assert.equal(waitDeadline('2027-01-20', { n: 7, unit: 'school' }), '2027-01-29');
  assert.equal(waitDeadline('2027-01-20', { n: 2, unit: 'school' }, marks), '2027-01-23');
  assert.equal(waitDeadline('2027-01-20', { n: 7, unit: 'day' }), '2027-01-27');
  assert.equal(waitDeadline('2027-01-31', { n: 1, unit: 'month' }), '2027-02-28');
  assert.deepEqual(waitOf({ finalWait: { n: -1, unit: 'x' } }), { n: 7, unit: 'school' });
});

test('定案要全過；解除要寫原因，紀錄保留', () => {
  const d = emptyData();
  assert.throws(() => finalize(d, finalChecks(facts())), /定案人/);
  d.operator = '承辦甲';
  assert.throws(() => finalize(d, finalChecks(facts({ movesOk: false }))));
  assert.throws(() => finalize(d, []));
  finalize(d, finalChecks(facts()));
  assert.ok(lockedFinal(d));
  assert.throws(() => finalize(d, finalChecks(facts())));
  assert.throws(() => unfinalize(d, ' '));
  unfinalize(d, '學生補請假');
  assert.equal(lockedFinal(d), null);
  assert.equal(finalize(d, finalChecks(facts())).id, 'f2');
  assert.equal(d.finals[0].unlocked.reason, '學生補請假');
});

test('範例資料：讀得出事實，沒匯缺曠檔就不能定案', () => {
  const f = finalFacts(demoData());
  assert.ok(f.classes.length);
  assert.ok(failed(f).includes('coverage'));
});

test('舊存檔升級：等待期用預設、沒有定案紀錄', () => {
  const old = JSON.parse(JSON.stringify(emptyData()));
  old.dataVersion = 15;
  delete old.finals; delete old.settings.finalWait;
  const d = normalizeData(old);
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.deepEqual([d.finals, d.settings.finalWait], [[], { n: 7, unit: 'school' }]);
});

test('缺曠匯入後讀得到涵蓋日與匯出日；匯入那天不算匯出日', () => {
  const d = demoFixture();
  const read = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, attendanceRow({ cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆', date: '2026-09-15', cells: { 1: '曠' } })] }]), '缺曠.xls');
  applyAttendanceBatch(d, prepareAttendance(d, [read]));
  const registered = attendanceState(d, d.classes[0]);
  assert.equal(registered.coveredTo, '2026-09-15');
  d.attendance.imports[0] = { ...d.attendance.imports[0], modified: new Date(2027, 1, 3, 12).getTime() };
  assert.equal(attendanceState(d, d.classes[0]).exportedOn, '2027-02-03');
});

test('#529 期限前不逐班列重新匯出，只寫一行；期限後才標仍是舊檔的班', () => {
  const two = (today) => finalChecks({ ...facts({ today }), classes: [{ ...cls, exportedOn: '2026-12-01', coveredTo: '2026-12-01' }, { ...cls, name: '乙班', exportedOn: '2026-12-01', coveredTo: '2026-12-01' }] });
  const detail = (list, code) => list.find((x) => x.code === code).detail;
  assert.deepEqual(detail(two('2027-01-02'), 'fresh'), ['1/29 之後才能定案']);
  assert.deepEqual(detail(two('2027-01-02'), 'coverage'), ['1/20 最後上課日之後才能核對']);
  assert.equal(two('2027-01-02').find((x) => x.code === 'fresh').ok, false);
  assert.equal(detail(two('2027-01-30'), 'fresh').length, 2);
  assert.match(detail(two('2027-01-30'), 'fresh')[0], /甲班：請在 1\/29 之後重新匯出缺曠檔/);
});
