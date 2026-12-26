// 休業式只上半天（使用者 2026-12-26）：下午（預設第 5～7 節）放學沒有課。
// 到校都算、只算授課的總節數與缺席都不含這幾節；第 1～4 節照模式（到校都算計、只算授課扣）；照學分算不受影響。
// 全部虛構資料。學期 2026-09-07～10-30 共 8 週，只有週五有課：第 1、4、5、6 節地理（逐節計數 8×4＝32）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { demoData } from '../app/demo.js';
import { compute, normalizeData, emptyData, engineInput, DATA_VERSION } from '../app/model.js';
import { settingsView } from '../app/views/settings.js';
import { schoolDeductions } from '../app/views/deductions.js';
import { baseInput, subjectOf, T } from './fixtures.js';

const CLOSING = '2026-10-30';
const input = (o = {}) => {
  const b = baseInput();
  delete b.ceremonies;
  delete b.modeRules;
  const cells = { 5: { 1: T('地理'), 4: T('地理'), 5: T('地理'), 6: T('地理') } };
  return { ...b, timetableVersions: [{ id: 'v1', startDate: '2026-09-07', endDate: CLOSING, cells }], ...o };
};
const run = (o) => {
  const i = input(o);
  const r = computeClass(i);
  const c = crossCheck(i, r);
  assert.equal(c.skipped, null);
  assert.deepEqual(c.mismatches, []);
  return r;
};
const totals = (r) => subjectOf(r, '地理').totals;
const leave = (date, period) => ({ id: `${date}#${period}`, studentId: 's1', date, period, type: '曠課' });

test('總節數：休業式下午兩節，到校都算與只算授課都扣；照學分算不動', () => {
  // 調整前是 照學分 32、到校都算 32、只算授課 28
  assert.deepEqual(totals(run()), { loose: 32, broad: 30, narrow: 28 });
});

test('缺席：第 5～7 節不計；第 1～4 節到校都算要計、只算授課不計；曠課累計不含下午', () => {
  const r = run({ absences: [1, 4, 5, 6].map((p) => leave(CLOSING, p)) });
  const of = (p) => r.students[0].absences.find((a) => a.id === `${CLOSING}#${p}`).counted;
  for (const p of [1, 4]) assert.deepEqual(of(p), { narrow: false, broad: true, loose: true }, `第${p}節`);
  for (const p of [5, 6]) assert.deepEqual(of(p), { narrow: false, broad: false, loose: true }, `第${p}節`);
  const modes = r.students[0].subjects.find((s) => s.subject === '地理').modes;
  assert.deepEqual(['narrow', 'broad', 'loose'].map((m) => modes[m].noExclusion.numerator), [0, 2, 4]);
  assert.equal(r.students[0].absentTotal, 2, '下午沒有課，不算曠課');
});

test('下午沒有課不受任何設定影響：停用、指定節次、指定不扣、取消勾選休業式', () => {
  const cases = [
    [{ ceremonies: { closing: false } }, { loose: 32, broad: 30, narrow: 30 }],
    [{ ceremonies: { closing: { periods: [1] } } }, { loose: 32, broad: 30, narrow: 29 }],
    [{ ceremonies: { closing: { actual: false, actualAt: '2026-12-26' } } }, { loose: 32, broad: 30, narrow: 30 }],
    [{ modeRules: { narrow: ['holiday'], broad: ['holiday'] } }, { loose: 32, broad: 30, narrow: 30 }],
  ];
  for (const [o, expected] of cases) assert.deepEqual(totals(run(o)), expected, JSON.stringify(o));
});

test('休業式那天以行事曆／手動標記為準：下午固定沒有課的日子跟著換', () => {
  const absences = [leave('2026-10-23', 6), leave(CLOSING, 6)];
  const r = run({ periodMarks: [{ date: '2026-10-23', periods: [1, 2], kind: 'closing', label: '休業式（行事曆）', source: 'ICS' }], absences });
  const of = (date) => r.students[0].absences.find((a) => a.id === `${date}#6`).counted.broad;
  assert.equal(of('2026-10-23'), false);
  assert.equal(of(CLOSING), true, '學期結束日不是休業式時照常上課');
  assert.deepEqual(totals(r), { loose: 32, broad: 30, narrow: 29 });
  // 行事曆標整天：只算授課整天扣；到校都算只扣下午
  assert.deepEqual(totals(run({ dayMarks: [{ date: CLOSING, type: 'closing', label: '休業式', source: '人工標示' }] })), { loose: 32, broad: 30, narrow: 28 });
});

test('上午到第幾節跟著設定：amLast＝5 時下午從第 6 節起', () => {
  const r = run({ amLast: 5 });
  assert.deepEqual(totals(r), { loose: 32, broad: 31, narrow: 28 });
  assert.deepEqual(r.meta.ceremonies.at(-1), { type: 'closing', date: CLOSING, periods: ['6', '7'], source: 'fixed', noClass: true });
  const data = emptyData();
  data.settings.amLast = 5;
  assert.equal(engineInput(data, { students: [], absences: [] }).amLast, 5);
});

test('舊存檔：讀進來提示一次；新資料不提示', () => {
  const old = emptyData();
  old.dataVersion = 6;
  const d = normalizeData(old);
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.equal(d.settings.closingNotice, true);
  assert.equal(normalizeData(emptyData()).settings.closingNotice, undefined);
});

test('扣除節次表：沒有自訂類別時整個「操作」欄隱藏；有自訂類別才顯示，內建列標「內建」', () => {
  const data = demoData();
  const view = () => String(settingsView({ data, rev: 1, ui: {} }, data.classes[0], compute(data, data.classes[0], 1)));
  data.settings.markTypes = {};
  assert.doesNotMatch(view(), /<th>操作<\/th>|內建|td-end/);
  data.settings.markTypes = { fieldtrip: '校外教學' };
  assert.match(view(), /<th>操作<\/th>/);
  assert.match(view(), /內建/);
  assert.match(view(), /data-action="marktype-del" data-type="fieldtrip"/);
});

test('扣除清單：休業式下午固定列出，沒有開關也沒有修改刪除', () => {
  const data = demoData();
  const html = String(schoolDeductions({ data, rev: 1, ui: {} }, data.classes[0]));
  assert.match(html, /沒有課，固定不列/);
  assert.doesNotMatch(html, /data-ref="fixed:/);
});
