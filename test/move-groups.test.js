// #308 互換組逐組套用。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swapGroups, canSplitSheet, isSwapPair } from '../app/move-groups.js';
import { confirmPendingGroup, setMovesCancelled } from '../app/school.js';

const at = (date, period) => ({ date, period });
const mv = (id, from, to, extra = {}) => ({ id, subject: id, sheetId: 's1', source: 'f', from, to, ...extra });
const pend = (reason = '同一張調課單的其他筆有問題') => ({ pending: true, pendingReason: reason });
const sheet = () => [
  mv('a', at('2026-12-09', 6), at('2026-12-10', 3), pend()),
  mv('c', at('2026-12-11', 1), at('2026-12-11', 4), pend('單據「國」和課表「物」不同')),
  mv('b', at('2026-12-10', 3), at('2026-12-09', 6), pend()),
  mv('d', at('2026-12-11', 4), at('2026-12-11', 1), pend()),
  mv('e', at('2026-12-14', 2), at('2026-12-15', 2), pend()),
];

test('互為對調的兩筆同組，單向調課自己一組', () => {
  const groups = swapGroups(sheet());
  assert.deepEqual(groups.map((g) => g.map((m) => m.id)), [['a', 'b'], ['c', 'd'], ['e']]);
  assert.equal(isSwapPair(groups[0]), true);
  assert.equal(isSwapPair(groups[2]), false);
});

test('三方輪調合成一組，不會只換一部分', () => {
  const ring = [mv('a', at('d1', 1), at('d1', 2)), mv('c', at('d1', 3), at('d1', 1)), mv('b', at('d1', 2), at('d1', 3))];
  assert.equal(swapGroups(ring).length, 1);
});

test('舊單部分失效、改回舊安排、可能已取消維持整張決定', () => {
  assert.equal(canSplitSheet(sheet()), true);
  for (const reason of ['已被較新的單取代', '可能是改回原安排', '可能已取消（檔名寫取消）']) {
    assert.equal(canSplitSheet([...sheet(), mv('x', at('d', 1), at('d', 2), pend(reason))]), false, reason);
  }
  assert.equal(canSplitSheet(sheet(), new Set(['a'])), false);
});

test('只套用一組，其他組維持待確認', () => {
  const data = { school: { classes: { k: { moves: sheet(), timetableVersions: [] } } } };
  assert.equal(confirmPendingGroup(data, 'k', ['a', 'b']), 2);
  const state = Object.fromEntries(data.school.classes.k.moves.map((m) => [m.id, [!!m.pending, !!m.confirmed]]));
  assert.deepEqual(state, { a: [false, true], b: [false, true], c: [true, false], d: [true, false], e: [true, false] });
  assert.equal(setMovesCancelled(data, 'k', ['a', 'b'], true), 2);
  assert.ok(data.school.classes.k.moves.filter((m) => m.cancelled).every((m) => ['a', 'b'].includes(m.id)));
  assert.equal(setMovesCancelled(data, 'k', ['a', 'b'], false), 2);
});
