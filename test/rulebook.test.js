// #327：法規與校內規則版本表
import test from 'node:test';
import assert from 'node:assert/strict';
import { LAW, RULEBOOK_VERSION, rulebook } from '../src/rulebook.js';
import { emptyData } from '../app/model.js';
import { finalChecks, finalize } from '../app/final.js';

test('每條法規都寫明條文與修正日期文號；本工具預設和本校設定分開', () => {
  const rows = rulebook(emptyData().settings);
  for (const r of rows.filter((x) => x.source === 'law')) assert.ok(r.basis.startsWith(LAW) && /第\d+條/.test(r.basis), r.id);
  assert.deepEqual([...new Set(rows.map((r) => r.source))].sort(), ['law', 'tool']);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
});

test('改過的設定標「本校設定」並寫出值', () => {
  const rows = rulebook({ ...emptyData().settings, absentAlert: 36, countedPeriods: [1, 2], finalWait: { n: 1, unit: 'month' } });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.absent.source, 'school');
  assert.match(by.absent.text, /36 節/);
  assert.equal(by.countedPeriods.text, '計入缺課的節次：第 1、2 節');
  assert.equal(by.finalWait.text, '缺曠定案等待期：最後上課日起 1 個月');
  assert.equal(by.amLast.source, 'tool');
});

test('定案記下當時的規則版本', () => {
  const d = emptyData();
  d.operator = '承辦甲';
  finalize(d, finalChecks({ classes: [{ name: '甲', lastDay: '2027-01-20', deadline: '2027-01-29', coveredTo: '2027-01-20', exportedOn: '2027-02-01', blocked: '', held: 0 }], movesOk: true, calendarTo: '2027-01-20', operator: '承辦甲' }));
  assert.equal(d.finals[0].rulebook, RULEBOOK_VERSION);
});
