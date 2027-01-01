// #324：調課、課表、行事曆、檢核結果的動作模組，直接呼叫看資料變成什麼（全部虛構資料）
import { app, cls, reset, run, movesOf, painted } from './helpers/action-ctx.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { movesClick, movesChange } from '../app/actions/moves.js';
import { timetableClick } from '../app/actions/timetable.js';
import { calendarClick } from '../app/actions/calendar.js';
import { resultsClick } from '../app/actions/results.js';
import { rosterChange } from '../app/actions/roster.js';

beforeEach(() => reset());

// ---------- 調課單 ----------
test('調課：確認待確認的一筆、取消與恢復、刪除後可復原的資料', () => {
  const m8 = () => movesOf('高一乙').find((m) => m.id === 'm8');
  run(movesClick, 'move-confirm', { d: { ck: '高一乙', id: 'm8' } });
  assert.ok(!m8().pending, '確認後開始套用');
  assert.ok(app.manualDirty > 0, '手動存檔要記有修改');
  const t = { closest: () => null, dataset: { ck: '高一甲', id: 'm1' } };
  run(movesClick, 'move-cancel', { d: t.dataset, t });
  assert.equal(movesOf('高一甲')[0].cancelled, true);
  run(movesClick, 'move-cancel', { d: t.dataset, t });
  assert.equal(movesOf('高一甲')[0].cancelled, false);
  run(movesClick, 'move-del', { d: { ck: '高一甲', id: 'm1' } });
  assert.ok(!movesOf('高一甲').some((m) => m.id === 'm1'));
});

test('調課：批次取消；勾選互換的兩筆一起勾', () => {
  run(movesClick, 'mv-batch-cancel', { d: { keys: '高一甲|m1,高一甲|m2' } });
  assert.deepEqual(movesOf('高一甲').filter((m) => m.cancelled).map((m) => m.id), ['m1', 'm2', 'm5']);
  const t = { checked: true, dataset: { ck: '高一乙', ids: 'm6,m7' }, closest: () => null };
  run(movesChange, 'mvg-pick', { d: t.dataset, t });
  assert.deepEqual(app.ui.mvPick, ['高一乙:m6', '高一乙:m7']);
  run(movesClick, 'mvg-clear', { d: { ck: '高一乙', ids: 'm6,m7' } });
  assert.deepEqual(app.ui.mvPick, []);
});

test('調課：標記本學期沒有調課、撤銷已匯入確認', () => {
  run(movesClick, 'no-moves', { d: { value: '1' } });
  assert.equal(app.data.settings.noMoves, true);
  run(movesClick, 'moves-revoke');
  assert.equal(app.data.settings.movesConfirmed, null);
});

// ---------- 課表 ----------
test('課表：整天標示寫進本班，可以逐步還原', () => {
  app.ui.ttTool = 'holiday';
  const before = cls().dayMarks.length;
  run(timetableClick, 'tt-day', { d: { date: '2026-11-04' } });
  assert.equal(cls().dayMarks.length, before + 1);
  assert.equal(cls().dayMarks.at(-1).source, '人工標示');
});

test('課表：沒選標示工具時點日期只切換日期，不改資料', () => {
  run(timetableClick, 'tt-day', { d: { date: '2026-11-04' } });
  assert.equal(app.ui.ttDate, '2026-11-04');
  assert.equal(app.manualDirty, 0);
  assert.ok(painted.count > 0);
});

// ---------- 行事曆 ----------
test('行事曆：清單單筆設為照常上課；固定行事表刪除後可還原', () => {
  const i = String(app.data.school.calendar.dayMarks.findIndex((m) => m.date === '2026-10-09'));
  const t = { getAttribute: () => 'false', dataset: { store: 'day', i, v: 'on' } };
  const before = JSON.stringify(app.data.school.calendar);
  run(calendarClick, 'ded-set', { d: t.dataset, t });
  assert.notEqual(JSON.stringify(app.data.school.calendar), before);
  run(calendarClick, 'fx-restore');
  assert.ok(app.manualDirty >= 2);
});

test('行事曆：開新增表單只改畫面', () => {
  run(calendarClick, 'cal-new', { d: { scope: 'class' } });
  assert.deepEqual(app.ui.calForm.values.classes, [cls().name]);
  assert.equal(app.manualDirty, 0);
});

// ---------- 檢核結果、待處理 ----------
test('重大變故：一筆缺曠的標記切換', () => {
  const a = cls().absences[0];
  a.majorEvent = false;
  run(resultsClick, 'toggle-major', { d: { id: a.id } });
  assert.equal(cls().absences.find((x) => x.id === a.id).majorEvent, true);
});

test('預警通知：日期必填；記下與按兩下刪除', () => {
  const field = (rec, value) => ({ dataset: { rec }, value });
  const form = (date) => ({ closest: () => ({ querySelectorAll: () => [field('date', date), field('method', '紙本')] }), dataset: { student: 's1' } });
  run(resultsClick, 'warn-add', { d: { student: 's1' }, t: form('') });
  assert.equal(app.manualDirty, 0);
  assert.ok(app.ui.problem);
  run(resultsClick, 'warn-add', { d: { student: 's1' }, t: form('2026-11-02') });
  const [w] = app.data.warnings;
  assert.equal(w.studentId, 's1');
  run(resultsClick, 'warn-del', { d: { id: w.id } });
  assert.equal(app.data.warnings.length, 1, '第一下只換成確認');
  run(resultsClick, 'warn-del', { d: { id: w.id } });
  assert.equal(app.data.warnings.length, 0);
});

test('解除定案要寫原因', () => {
  run(resultsClick, 'final-unlock');
  assert.match(app.ui.problem.msg, /原因/);
  assert.equal(app.manualDirty, 0);
});

// ---------- 手動修改紀錄（使用者 2027-01-01） ----------
test('名單欄位與課表格子的手動動作都會記一筆', () => {
  app.data.operator = '承辦甲';
  const s = cls().students[0];
  const count = () => (app.data.decisions ?? []).length;
  const n = count();
  run(rosterChange, 'enroll-field', { d: { student: s.id, key: 'enrolledFrom' }, t: { value: '2026-10-01' } });
  assert.deepEqual(app.data.decisions.slice(n).map((x) => [x.kind, x.act, x.by]), [['student', 'change', '承辦甲']]);
  app.ui.ttTool = '';
  const version = app.data.school.classes[cls().classKey].timetableVersions[0];
  app.ui.ttVersion = version.id;
  app.ui.ttVCell = '1#1';
  run(timetableClick, 'ver-cell-clear', { d: {} });
  run(timetableClick, 'ver-cell-clear', { d: {} });
  assert.ok(app.data.decisions.slice(n + 1).some((x) => x.kind === 'ttcell' && x.act === 'remove'), '清掉格子要記');
});
