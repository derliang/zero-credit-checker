// 第二輪第 12 條：待人工確認清單可以確認、刪除、取回。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, classView, ensureSchoolClass, movesOf } from '../app/model.js';
import { pendKey, pendSource, isAcked, ackPending, deletePending, restorePending } from '../app/pending.js';
import { overviewView, openItems } from '../app/views/overview.js';
import { freshUi } from '../app/ui.js';

const setup = () => {
  const data = demoData();
  const cls = data.classes[0];
  return { data, cls };
};

test('確認只把提醒移走，取回後再出現；訊息改了就要重新確認', () => {
  const { data, cls } = setup();
  const a = { code: 'move_subject_mismatch', severity: 'warning', classId: cls.id, message: '示範提醒' };
  assert.equal(isAcked(data, a), false);
  ackPending(data, a);
  assert.equal(isAcked(data, a), true);
  assert.equal(isAcked(data, { ...a, message: '示範提醒（改過）' }), false);
  assert.equal(restorePending(data, data.pendingDone[0].id), true);
  assert.equal(isAcked(data, a), false);
});

test('刪除調課＝取消那一筆，復原後回來', () => {
  const { data, cls } = setup();
  const school = ensureSchoolClass(data, cls.classKey, cls.name);
  school.moves = [{ id: 'm-test', sheetId: '人工', from: { date: '2026-11-24', period: 1 }, to: { date: '2026-11-25', period: 2 } }];
  const a = { code: 'move_invalid', severity: 'error', classId: cls.id, moveId: 'm-test', message: '示範錯誤' };
  assert.equal(pendSource(data, a).kind, 'move');
  assert.equal(deletePending(data, a), true);
  const flag = () => movesOf(data, cls, { withPending: true }).find((m) => m.id === 'm-test').cancelled;
  assert.equal(flag(), true);
  assert.equal(pendSource(data, a), null);
  restorePending(data, data.pendingDone[0].id);
  assert.equal(flag(), false);
  assert.deepEqual(data.pendingDone, []);
});

test('刪除手動請假可以復原；沒有來源資料的項目不能刪', () => {
  const { data, cls } = setup();
  cls.absences = [{ id: 'ab-test', studentId: 's1', date: '2026-11-24', period: 1, type: 'sick' }];
  const a = { code: 'absence_no_class', severity: 'error', classId: cls.id, absenceId: 'ab-test', message: '示範錯誤' };
  assert.equal(deletePending(data, a), true);
  assert.deepEqual(cls.absences, []);
  restorePending(data, data.pendingDone[0].id);
  assert.equal(cls.absences[0].id, 'ab-test');
  assert.equal(deletePending(data, { code: 'no_timetable_version', classId: cls.id, message: 'x' }), false);
});

test('清單：錯誤只有修改／刪除，提醒多「確認」；點開看得到詳細說明', () => {
  const { data, cls } = setup();
  const view = classView(data, cls);
  const result = compute(data, cls, 1);
  result.anomalies = [
    { code: 'no_timetable_version', severity: 'error', date: '2026-11-24', message: '示範錯誤' },
    { code: 'ceremony_not_school_day', severity: 'warning', date: '2026-11-28', message: '示範提醒' },
  ];
  result.students = result.students.map((s) => ({ ...s, anomalies: [] }));
  const app = { data, ui: { ...freshUi(), showAnomalies: true }, rev: 1 };
  const items = openItems(app, view, result, result.students);
  app.ui.pendOpen = pendKey(items[0]);
  const page = String(overviewView(app, view, result));
  assert.match(page, /待人工確認（2）/);
  assert.equal((page.match(/data-action="pend-ack"/g) ?? []).length, 1);
  assert.match(page, /class="pend-detail small"/);
  assert.match(page, /暫停判定，處理後才顯示/);
  ackPending(data, items[1]);
  assert.match(String(overviewView(app, view, result)), /待人工確認（1）[\s\S]*已確認／已刪除（1）/);
});
