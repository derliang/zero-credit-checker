// 換資料、換班後清掉上一份資料的畫面暫存（#66）（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetUi, freshUi } from '../app/ui.js';
import { applyLeaveRecords } from '../app/model.js';
import { demoData } from '../app/demo.js';

test('resetUi：清掉預覽、表單、草稿、日期與選取，保留顯示偏好', () => {
  const ui = {
    ...freshUi(), variant: 'withExclusion', mode: 'narrow', pickWord: false, attSort: 'name', attDir: -1,
    absDate: '2026-11-26', ttDate: '2026-11-23', calForm: { ref: null }, leavePreview: { rows: [] }, leaveText: 'x',
    pastePreview: [{ name: '測試甲' }], pasteText: '測試甲', pasteFor: 'c1', scopeDraft: {}, imp: { backup: {} }, cross: true,
    selAbs: 'a1', attSel: { sid: 's1' }, confirmDelClass: 'c1', ttVersion: 'v1', stuFor: 's1', pick: { scope: 'class' },
  };
  const out = resetUi(ui);
  assert.equal(out.variant, 'withExclusion');
  assert.equal(out.mode, 'narrow');
  assert.equal(out.pickWord, false);
  assert.equal(out.attSort, 'name');
  for (const k of ['absDate', 'ttDate', 'ttVersion', 'selAbs']) assert.equal(out[k], '', k);
  for (const k of ['calForm', 'leavePreview', 'leaveText', 'pastePreview', 'pasteText', 'pasteFor', 'scopeDraft', 'cross', 'attSel', 'confirmDelClass', 'stuFor']) assert.ok(!out[k], k);
  assert.deepEqual(out.imp, {});
  assert.equal(out.pick, null);
  assert.notEqual(out, ui);
});

test('套用請假預覽：班級已不存在或學生不在該班時略過，不會改套到目前班級', () => {
  const d = demoData();
  const [a, b] = d.classes;
  const sa = a.students[0].id, sb = b.students[0].id;
  const before = { a: a.absences.length, b: b.absences.length };
  const rec = (x) => ({ date: '2026-11-02', period: 1, type: 'personal', source: '批次貼上', ...x });
  const n = applyLeaveRecords(d, [
    rec({ studentId: sb, classId: b.id }),         // 寫到 B 班
    rec({ studentId: sa }),                        // 沒寫班級：目前班級 A
    rec({ studentId: 'gone', classId: 'gone-c' }), // 班級不存在：略過
    rec({ studentId: sb }),                        // 沒寫班級但不是 A 班的學生：略過
  ], a.id);
  assert.deepEqual(n, { added: 2, skipped: 2 });
  assert.equal(a.absences.length, before.a + 1);
  assert.equal(b.absences.length, before.b + 1);
  assert.ok(a.absences.every((x) => x.studentId !== 'gone' && x.studentId !== sb));
});
