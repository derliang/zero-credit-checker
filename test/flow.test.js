// 工作流程導覽的狀態（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flowStatus, stepOfRoute, canGoNext } from '../app/flow.js';
import { emptyData, normalizeData, newClass } from '../app/model.js';
import { demoData } from '../app/demo.js';

const by = (f) => Object.fromEntries(f.steps.map((s) => [s.key, s]));

test('流程：空白資料 → 一次準備三步都未開始，檢核結果寫缺什麼', () => {
  const f = flowStatus(emptyData());
  const s = by(f);
  assert.equal(f.prepDone, false);
  assert.equal(f.prepCount, 0);
  assert.deepEqual(['classes', 'timetable', 'calendar', 'moves', 'leave'].map((k) => s[k].state), ['todo', 'todo', 'todo', 'todo', 'todo']);
  assert.equal(s.overview.state, 'blocked');
  assert.equal(s.overview.summary, '需要 0 學分檢核對象');
  assert.equal(s.classes.summary, '尚未開始');
});

test('流程：範例資料 → 一次準備完成、摘要帶數字與日期', () => {
  const d = demoData();
  const f = flowStatus(d, { students: 2 });
  const s = by(f);
  assert.equal(f.prepDone, true);
  assert.equal(f.prepCount, 3);
  assert.match(s.classes.summary, /^檢核 \d+ 位學生$/);
  assert.match(s.timetable.summary, /^全校 \d+ 班$/);
  assert.match(s.calendar.summary, /^\d+\/\d+～\d+\/\d+$/);
  assert.equal(s.overview.summary, '已達 2 人');
  assert.equal(s.leave.state, 'done');
  assert.match(s.leave.summary, /^最新請假 \d+\/\d+$/);
});

test('流程：挑學生但沒挑人 → 待確認；調課有待確認 → 待確認並計入待處理數', () => {
  const d = demoData();
  d.classes[0].scope = 'students';
  d.classes[0].trackedStudentIds = [];
  const ck = d.classes[0].classKey;
  d.school.classes[ck].moves = [...d.school.classes[ck].moves, { id: 'mx', pending: true, from: { date: '2026-10-01', period: 1 }, to: { date: '2026-10-02', period: 1 } }];
  const f = flowStatus(d);
  const s = by(f);
  assert.equal(s.classes.state, 'attn');
  assert.equal(s.classes.summary, '1 班還沒挑學生');
  assert.equal(s.moves.state, 'attn');
  assert.match(s.moves.summary, /^\d+ 筆待確認$/);
  assert.equal(f.attention, 2);
});

test('流程：「本學期沒有調課」算完成；舊存檔沒有這個設定時預設未完成', () => {
  const d = normalizeData({ ...emptyData(), settings: { near: { numerator: 1, denominator: 4 } } });
  assert.equal(d.settings.noMoves, false);
  assert.equal(by(flowStatus(d)).moves.state, 'todo');
  d.settings.noMoves = true;
  const m = by(flowStatus(d)).moves;
  assert.equal(m.state, 'done');
  assert.equal(m.summary, '本學期沒有調課');
});

test('流程：有 0 學分檢核對象但沒有課表的班 → 課表待確認；不檢核的班不算', () => {
  const d = emptyData();
  const a = newClass('高一甲班'); a.students = [{ id: 's1', name: '甲' }];
  const b = newClass('高一乙班', 'none');
  d.classes = [a, b];
  d.school.classes['其他'] = { className: '高二丙班', timetableVersions: [{ id: 'v', cells: {} }], moves: [] };
  const s = by(flowStatus(d));
  assert.equal(s.classes.state, 'done');
  assert.equal(s.timetable.state, 'attn');
  assert.equal(s.timetable.summary, '1 班沒有課表');
});

test('流程：路由對應步驟；下一步只在本步完成後可按（請假紀錄可略過）', () => {
  assert.equal(stepOfRoute('student'), 'overview');
  assert.equal(stepOfRoute('subject'), 'overview');
  assert.equal(stepOfRoute('calendar'), 'calendar');
  assert.equal(stepOfRoute('settings'), null);
  assert.equal(canGoNext({ key: 'classes', state: 'todo' }), false);
  assert.equal(canGoNext({ key: 'classes', state: 'done' }), true);
  assert.equal(canGoNext({ key: 'leave', state: 'todo' }), true);
});
