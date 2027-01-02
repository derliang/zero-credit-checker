// 匯入預覽的分組、整張一起勾、姓名確認。全部用虛構資料。
import { nameRuleOf } from '../app/rules.js';
const fixOf = (d, k) => { const r = nameRuleOf(d, k); return r && { from: r.match, to: r.to }; };
import test from 'node:test';
import assert from 'node:assert/strict';
import { sheetKeys, suggestedKeys, causeOf, reviewBlock } from '../app/views/mvreview.js';
import { confirmSameName } from '../app/attendance.js';

const row = (n, over = {}) => ({ key: `0|m${n}`, sheetId: 'S1', className: '虛構班', status: 'mismatch', cause: 'subject', sheetHeld: true, message: `虛構 ${n}`, from: { date: '2026-10-05', period: n }, to: { date: '2026-10-06', period: n }, ...over });
const mv = (rows, pairs = []) => ({ rows, pairs, many: false });

test('整張暫緩的單：勾一列＝同一張的待確認列一起勾', () => {
  const m = mv([row(1), row(2), row(3, { sheetId: 'S2', sheetHeld: false })]);
  assert.deepEqual(sheetKeys(m, '0|m1'), ['0|m1', '0|m2']);
  assert.deepEqual(sheetKeys(m, '0|m3'), ['0|m3']);
});

test('學過的對應才預先勾好；同一張還有別的問題就不勾', () => {
  assert.deepEqual(suggestedKeys(mv([row(1, { suggested: true }), row(2, { hold: true })])), ['0|m1', '0|m2']);
  assert.deepEqual(suggestedKeys(mv([row(1, { suggested: true }), row(2, { hold: true, cause: 'pair' })])), []);
});

test('要看的列依原因分組，寫出自動判斷幾筆；新舊單並排', () => {
  const rows = [row(1), row(2, { sheetId: 'S2', cause: 'version', versionHint: true }), row(3, { sheetId: 'S3', cause: undefined })];
  assert.equal(causeOf(rows[2]), 'other');
  const move = (id, subject) => ({ id, sheetId: 'S1', subject, from: { date: '2026-10-05', period: 1 }, to: { date: '2026-10-06', period: 1 } });
  const pairs = [{ key: '0|S9', sheetId: 'S9', className: '虛構班', kind: 'correct', ambiguous: true, oldRows: [move('o1', '甲')], newRows: [move('n1', '乙')], stopped: ['o1'], applied: ['n1'] }];
  const out = String(reviewBlock(mv(rows, pairs), rows, 10, new Set()));
  assert.match(out, /程式已自動判斷 7 筆，真正需要你看的 3 筆/);
  for (const t of ['科目與課表不符', '課表版本', '其他', '改用前一版課表比對', '新單取代舊單', '停用', '預設「照單取消」']) assert.ok(out.includes(t), t);
});

test('姓名確認：記住缺曠檔的寫法；輸入別的姓名時名單一併改', () => {
  const data = { classes: [{ id: 'c1', students: [{ id: 's1', name: '王小明' }] }] };
  const diff = { fixKey: 'no:1', file: '王小名', roster: '王小明', classId: 'c1', studentId: 's1' };
  confirmSameName(data, diff);
  assert.deepEqual(fixOf(data, 'no:1'), { from: '王小名', to: '王小明' });
  confirmSameName(data, diff, '王曉明');
  assert.equal(data.classes[0].students[0].name, '王曉明');
  assert.deepEqual(fixOf(data, 'no:1'), { from: '王小名', to: '王曉明' });
});
