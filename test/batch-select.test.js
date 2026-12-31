// #302 批次勾選。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchBar, toggleSel, selected } from '../app/batch.js';
import { confirmMoveWithGroup } from '../app/school.js';

const app = (sel) => ({ ui: { sel: { x: sel } } });
const bar = (sel) => String(batchBar(app(sel), 'x', ['a', 'b', 'c'], [{ action: 'do', label: (n) => `刪除 ${n} 筆`, keys: ['a', 'b'] }]));

test('沒勾時只有全選，勾了才出現動作；只算能處理的那幾筆', () => {
  assert.match(bar([]), />全選</);
  assert.doesNotMatch(bar([]), /data-action="do"/);
  assert.match(bar(['a', 'c']), /data-keys="a"[^>]*>刪除 1 筆</);
  assert.doesNotMatch(bar(['c']), /data-action="do"/);
  assert.match(bar(['a', 'b', 'c']), />全不選</);
});

test('Shift 選一段', () => {
  const sel = toggleSel({}, 'x', 'd', true, { last: 'b', order: ['a', 'b', 'c', 'd'] });
  assert.deepEqual(selected({ ui: { sel } }, 'x', ['a', 'b', 'c', 'd']), ['b', 'c', 'd']);
  assert.deepEqual(toggleSel(sel, 'x', 'c', false).x.sort(), ['b', 'd']);
});

test('批次確認套用時，互換組一起套；整張決定的單整張套', () => {
  const at = (d, p) => ({ date: d, period: p });
  const mv = (id, from, to, reason) => ({ id, sheetId: 's', source: 'f', from, to, pending: true, pendingReason: reason });
  const run = (reason) => {
    const data = { school: { classes: { k: { timetableVersions: [], moves: [
      mv('a', at('d1', 1), at('d1', 2), reason), mv('b', at('d1', 2), at('d1', 1), reason), mv('c', at('d2', 1), at('d3', 1), reason),
    ] } } } };
    confirmMoveWithGroup(data, 'k', 'a');
    return data.school.classes.k.moves.map((m) => !!m.pending);
  };
  assert.deepEqual(run('同一張調課單的其他筆有問題'), [false, false, true]);
  assert.deepEqual(run('可能是改回原安排'), [false, false, false]);
});
