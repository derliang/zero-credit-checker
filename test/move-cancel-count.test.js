// 按過「取消這筆」的待確認調課不再算「待確認」；手動新增沒寫單據科目，提示仍寫出科目。全部虛構資料。
import { app, cls, reset, run, movesOf } from './helpers/action-ctx.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { movesClick } from '../app/actions/moves.js';
import { flowStatus } from '../app/flow.js';
import { movesBasis, findGaps, dashboardData } from '../app/dashboard.js';
import { issuesFor } from '../app/issues.js';
import { classView, compute, pendingMovesOf } from '../app/model.js';
import { moveRows } from '../app/views/moves.js';

beforeEach(() => reset());

const count = () => {
  const d = app.data;
  const items = d.classes.flatMap((c) => { const view = classView(d, c); return issuesFor(app, view, compute(d, view, app.rev)).items; });
  return {
    step: flowStatus(d).steps.find((s) => s.key === 'moves').summary,
    files: movesBasis(d).files.reduce((n, f) => n + f.pending, 0),
    issues: items.filter((i) => i.moveIds?.includes('m8') && /待確認/.test(i.title)).length,
    waiting: d.classes.flatMap((c) => pendingMovesOf(d, c)).length,
  };
};

test('取消待確認的那一筆：各處的待確認筆數跟著少，恢復後回到待確認', () => {
  const m8 = () => movesOf('高一乙').find((m) => m.id === 'm8');
  assert.ok(m8().pending, '虛構資料的 m8 是待確認');
  const before = count();
  assert.equal(before.waiting, 1);
  assert.match(before.step, /1 件待處理/);
  assert.equal(before.files, 1);
  assert.ok(before.issues > 0);
  const results = () => JSON.stringify(app.data.classes.map((c) => compute(app.data, c, ++app.rev).students.map((s) => s.subjects.map((x) => x.modes))));
  const judged = results();

  const t = { closest: () => null, dataset: { ck: '高一乙', id: 'm8' } };
  run(movesClick, 'move-cancel', { d: t.dataset, t });
  app.rev++;
  assert.equal(m8().cancelled, true);
  const after = count();
  assert.deepEqual([after.waiting, after.files, after.issues], [0, 0, 0]);
  assert.doesNotMatch(after.step, /待處理/);
  assert.ok(!findGaps(app.data, dashboardData(app.data, app.rev).classes).some((x) => /筆待確認，確認前不計入/.test(x.text)));
  const row = moveRows(app).find((r) => r.m.id === 'm8');
  assert.equal(row.state, 'cancelled', '調課單頁照「已取消」列');
  assert.equal(results(), judged, '判定不因此改變');

  run(movesClick, 'move-cancel', { d: t.dataset, t });
  app.rev++;
  assert.ok(m8().pending && !m8().cancelled);
  assert.equal(count().waiting, 1);
});

test('手動新增調課沒寫單據科目：提示寫原訂那節的科目，存的資料不補', () => {
  const view = classView(app.data, cls());
  const result = compute(app.data, view, app.rev);
  const [date, slots] = [...result.schedule.days].find(([d, m]) => d > '2026-09-07' && m.get('1'));
  const subject = slots.get('1').subject;
  app.ui.mv = { 'from-m': date.slice(0, 7), 'from-day': String(Number(date.slice(8))), 'from-p': '1', 'to-m': date.slice(0, 7), 'to-day': String(Number(date.slice(8))), 'to-p': '8' };
  run(movesClick, 'move-add', { d: { confirmed: '1' } });
  const added = app.data.school.classes[cls().classKey].moves.at(-1);
  assert.equal(added.sheetId, '人工');
  assert.equal(added.subject, undefined);
  assert.ok(app.ui.undo.label.includes(` ${subject} → `), app.ui.undo.label);
});
