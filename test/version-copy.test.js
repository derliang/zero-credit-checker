import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyVersion } from '../app/school.js';
import { addDays } from '../app/model.js';

const semester = { startDate: '2026-08-31', endDate: '2027-01-20' };
const v1 = { id: 'a', label: '開學版', startDate: '2026-08-31', endDate: '2026-10-04', cells: { 1: { 1: { subject: '國文' } } }, source: '課表.docx', published: '2026-08-31' };
const v2 = { id: 'b', label: '第二版', startDate: '2026-10-05', endDate: '2027-01-20', cells: {} };
const copy = (base, today) => copyVersion([v1, v2], base, { id: 'c', today, addDays, semester });

test('新增版本：今天在原版期間內，從今天切成兩段，不重疊、不留空', () => {
  const r = copy(v2, '2026-12-26');
  assert.equal(r.split, true);
  assert.deepEqual(r.versions.map((v) => [v.id, v.startDate, v.endDate]), [['a', '2026-08-31', '2026-10-04'], ['b', '2026-10-05', '2026-12-25'], ['c', '2026-12-26', '2027-01-20']]);
});

test('新增版本：複製較早的版本時留在它自己的期間內，不壓到下一版', () => {
  const r = copy(v1, '2026-12-26');
  assert.deepEqual(r.versions.map((v) => [v.id, v.startDate, v.endDate]), [['a', '2026-08-31', '2026-10-03'], ['b', '2026-10-05', '2027-01-20'], ['c', '2026-10-04', '2026-10-04']]);
});

test('新增版本：內容照抄但各自獨立，不帶原檔名與發布日', () => {
  const c = copy(v1, '2026-09-10').versions.at(-1);
  assert.deepEqual(c.cells, v1.cells);
  assert.notEqual(c.cells[1], v1.cells[1]);
  assert.equal(c.source, undefined);
  assert.equal(c.published, undefined);
});

test('新增版本：原版只有一天時切不開，原版不動', () => {
  const one = { ...v2, startDate: '2027-01-20' };
  const r = copyVersion([one], one, { id: 'c', today: '2026-12-26', addDays, semester });
  assert.equal(r.split, false);
  assert.deepEqual(r.versions.map((v) => [v.startDate, v.endDate]), [['2027-01-20', '2027-01-20'], ['2027-01-20', '2027-01-20']]);
});
