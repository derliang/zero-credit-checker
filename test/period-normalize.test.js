// 盤點建議 7：節次正規化與無法辨識的節次、補課日缺星期的警示（不可靜默少算）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, periodKey } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { applyHolds, isHeld } from '../src/gate.js';
import { baseInput } from './fixtures.js';

const abs = (period, type = '曠課') => [{ id: 'a1', studentId: 's1', date: '2026-09-07', period, type }];
const mathRec = (r) => r.students[0].absences[0];

test('periodKey：全形數字與前後空白視為同一節', () => {
  assert.equal(periodKey('１'), '1');
  assert.equal(periodKey(' 2 '), '2');
  assert.equal(periodKey('　３　'), '3');
  assert.equal(periodKey('after1'), 'after1');
});

test('缺曠節次寫成全形「１」：與半形相同，計入數學', () => {
  const half = computeClass(baseInput({ absences: abs(1) }));
  const full = computeClass(baseInput({ absences: abs('１') }));
  assert.equal(mathRec(full).status, 'counted');
  assert.equal(mathRec(full).subject, '數學');
  const num = (r) => r.students[0].subjects.find((s) => s.subject === '數學').modes.narrow.noExclusion.numerator;
  assert.equal(num(full), num(half));
  assert.equal(num(full), 1);
});

test('第二套算法也認全形節次，兩套結果一致', () => {
  const input = baseInput({ absences: abs('１') });
  const r = computeClass(input);
  assert.equal(crossCheck(input, r).ok, true);
});

test('節次無法辨識（不是數字、課表也沒有）：錯誤，該生暫停判定，不是靜默略過', () => {
  const r = computeClass(baseInput({ absences: abs('第一節') }));
  assert.equal(mathRec(r).status, 'unknown_period');
  assert.ok(r.students[0].anomalies.some((a) => a.code === 'absence_period_unrecognized' && a.severity === 'error'));
  applyHolds(r);
  assert.ok(r.students[0].subjects.every(isHeld), '該生所有科目暫停判定');
});

test('課表有的特殊節次（課後輔導 after1）沒課那天登記缺曠：仍是不計入，不報錯', () => {
  const r = computeClass(baseInput({ absences: abs('after1') }));
  assert.equal(mathRec(r).status, 'non_counted_period');
  assert.ok(!r.students[0].anomalies.some((a) => a.code === 'absence_period_unrecognized'));
});

test('補課日沒指定星期幾：錯誤；有指定則無此錯誤', () => {
  const bad = computeClass(baseInput({ dayMarks: [{ type: 'makeup', date: '2026-09-12' }] }));
  assert.ok(bad.anomalies.some((a) => a.code === 'makeup_invalid_follow' && a.severity === 'error'));
  const bad2 = computeClass(baseInput({ dayMarks: [{ type: 'makeup', date: '2026-09-12', followWeekday: 6 }] }));
  assert.ok(bad2.anomalies.some((a) => a.code === 'makeup_invalid_follow'));
  const ok = computeClass(baseInput({ dayMarks: [{ type: 'makeup', date: '2026-09-12', followWeekday: 1 }] }));
  assert.ok(!ok.anomalies.some((a) => a.code === 'makeup_invalid_follow'));
});
