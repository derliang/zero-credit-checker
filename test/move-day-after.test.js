// 待確認清單的「當天課表」小表：「套用後」是整張單按確認之後的結果，不是只套點的那一列。虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movesView } from '../app/views/moves.js';
import { emptyData, newClass, newSchoolClass, compute } from '../app/model.js';
import { freshUi } from '../app/ui.js';

// 第 1 節：週一國文、週四物理
const V = { id: 'v', startDate: '2026-08-31', endDate: '2026-10-30', cells: { 1: { 1: { subject: '國文' } }, 4: { 1: { subject: '物理' } } } };
const row = (id, subject, from, to) => ({ id, sheetId: 's1', subject, from: { date: from, period: 1 }, to: { date: to, period: 1 }, issuedDate: '2026-09-01', pending: true, pendingReason: '同一張調課單連帶待確認' });

function page(openId) {
  const d = emptyData();
  d.semester = { ...d.semester, startDate: '2026-08-31', endDate: '2026-10-30' };
  const c = newClass('高三甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [V], moves: [row('m1', '國', '2026-09-14', '2026-09-17'), row('m2', '物', '2026-09-17', '2026-09-14')] });
  const before = JSON.stringify(d);
  const app = { data: d, rev: 1, ui: { ...freshUi(), mvDay: `${c.classKey}|${openId}` } };
  const out = String(movesView(app, c, compute(d, c, 'after')));
  assert.equal(JSON.stringify(d), before, '看小表不可改到資料');
  return out;
}
const cellsOf = (out, label) => [...out.matchAll(new RegExp(`<th scope="row">${label}</th>(.*?)</tr>`, 'g'))].map((m) => m[1].replace(/<[^>]+>/g, ''));

test('同一張單兩列互換：點哪一列，套用後都是整張互換完的課表，沒有空堂或同節兩科', () => {
  for (const id of ['m1', 'm2']) {
    const out = page(id);
    assert.deepEqual(cellsOf(out, '套用前').sort(), ['國文', '物理']);
    assert.deepEqual(cellsOf(out, '套用後').sort(), ['國文', '物理']);
    assert.match(out, /→ <b>物理<\/b>/);
    assert.match(out, /→ <b>國文<\/b>/);
    assert.doesNotMatch(out, /→ <b>(空堂|[^<]*＋)/);
    assert.match(out, /整張調課單 2 筆待確認都套用的結果/);
  }
});
