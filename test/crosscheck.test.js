// 驗算機制 B：第二套算法（src/crosscheck.js）和計算引擎逐項比對
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { crossCheck, recompute } from '../src/crosscheck.js';
import { baseInput, mathSlots, absencesAt } from './fixtures.js';
import { rng, randomCase } from './helpers/random-case.js';

test('隨機 600 組虛構資料：兩套算法的應出席節數、分子、是否達標全部一致', () => {
  const R = rng(20261215);
  let checked = 0;
  for (let i = 0; i < 600; i++) {
    const input = randomCase(R);
    const result = computeClass(input);
    const cc = crossCheck(input, result);
    assert.equal(cc.skipped, null);
    assert.deepEqual(cc.mismatches, [], `第 ${i} 組不一致`);
    checked += cc.checked;
  }
  assert.ok(checked > 100000);
});

test('隨機 600 組含轉入、休學學生（調課、假日、考試都混在一起）：兩套算法一致', () => {
  const R = rng(20261230);
  for (let i = 0; i < 600; i++) {
    const input = randomCase(R, { enrollment: true });
    const cc = crossCheck(input, computeClass(input));
    assert.equal(cc.skipped, null);
    assert.deepEqual(cc.mismatches, [], `第 ${i} 組不一致`);
  }
});

test('逼近門檻的資料（同一科剛好差一節、剛好達標、多一節）：兩套算法一致', () => {
  const R = rng(7);
  for (let i = 0; i < 200; i++) {
    const input = randomCase(R, { maxAbsences: 0 });
    const first = computeClass(input);
    const subject = first.subjects.find((s) => s.totals.broad > 0);
    if (!subject) continue;
    const slots = subject.sessions.filter((s) => s.inMode.broad);
    const need = Math.ceil(subject.totals.broad / 3);
    const n = Math.max(0, Math.min(slots.length, need + R.int(-1, 1)));
    input.absences = slots.slice(0, n).map((s, k) => ({ id: `b${k}`, studentId: 's0', date: s.date, period: s.period, type: R.pick(['曠課', '事假', '缺']), majorEvent: R.next() < 0.3 }));
    const result = computeClass(input);
    assert.deepEqual(crossCheck(input, result).mismatches, [], `第 ${i} 組不一致`);
  }
});

test('計算引擎的應出席節數被改動時，第二套算法抓得到', () => {
  const input = baseInput({ absences: absencesAt(mathSlots(), ['曠課', '曠課']) });
  const result = computeClass(input);
  result.subjects.find((s) => s.subject === '數學').totals.broad -= 1;
  const cc = crossCheck(input, result);
  assert.equal(cc.ok, false);
  assert.ok(cc.mismatches.some((m) => m.kind === 'total' && m.subject === '數學' && m.mode === 'broad'));
});

test('學生分子被改動時，第二套算法抓得到', () => {
  const input = baseInput({ absences: absencesAt(mathSlots(), ['曠課', '曠課']) });
  const result = computeClass(input);
  const sr = result.students[0].subjects.find((s) => s.subject === '數學');
  sr.modes.broad.noExclusion.numerator = 9;
  const cc = crossCheck(input, result);
  assert.ok(cc.mismatches.some((m) => m.kind === 'student' && m.studentId === 's1' && m.subject === '數學' && m.mode === 'broad' && m.variant === 'noExclusion'));
});

test('達標與否被改動時，第二套算法抓得到', () => {
  const input = baseInput({ absences: absencesAt(mathSlots(), ['曠課']) });
  const result = computeClass(input);
  result.students[0].subjects.find((s) => s.subject === '數學').modes.loose.majorExcluded.reached = true;
  assert.equal(crossCheck(input, result).ok, false);
});

test('不支援的週數算法：不比對，回傳略過原因', () => {
  const input = { ...baseInput(), weekRule: 'count' };
  assert.match(recompute(input).skipped, /週數算法/);
  const cc = crossCheck(input, computeClass(baseInput()));
  assert.equal(cc.ok, true);
  assert.match(cc.skipped, /週數算法/);
});
