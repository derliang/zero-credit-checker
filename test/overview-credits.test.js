// #500：名單卡姓名旁的學分總計
import test from 'node:test';
import assert from 'node:assert/strict';
import { creditTotals } from '../app/views/overview.js';

const credits = (s) => ({ 國文: 4, 數學: 4, 英文: 2, 音樂: 1 })[s];
const subjects = (...names) => names.map((subject) => ({ subject }));

test('同一科只算在目前那一級，0 不顯示', () => {
  const out = creditTotals({ reached: subjects('國文', '數學'), near: subjects('英文'), remind: [] }, credits);
  assert.deepEqual(out.map((x) => [x.label, x.sum]), [['達學期 0 分', 8], ['達學期預警', 2]]);
  assert.deepEqual(creditTotals({}, credits), []);
});

test('改判不以零分計的不算進學期 0 分；沒填學分的另外寫幾科', () => {
  const out = creditTotals({ reached: subjects('國文', '數學'), remind: subjects('美術') }, credits, (s) => s === '國文');
  assert.deepEqual(out.map((x) => [x.key, x.sum, x.unknown]), [['reached', 4, 0], ['remind', 0, 1]]);
});
