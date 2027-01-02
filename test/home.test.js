// 首頁（DESIGN.md §52）：資料與畫面，全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { flowStatus } from '../app/flow.js';
import { homeModel, allLeaves, weekly, weekTotals, streaks, studentWeeks, calendarGrid, halfSummary, reachedAsOf, levelStudents, subjectMargins } from '../app/home.js';
import { homeView, tileOf } from '../app/views/home.js';
import { maskText, studentNames, MASK } from '../app/projection.js';
import { compareSubjects, subjectRank } from '../src/subject-order.js';
import { heatLevel } from '../app/views/chartcard.js';
import { weekNo, weekCount, weekMonday } from '../src/weeks.js';
import { normalizeData } from '../app/model.js';
import { countedPeriodsOf } from '../app/model.js';

const TODAY = '2026-12-07';
const data = demoData();
const ids = data.classes.map((c) => c.id);
const cls = data.classes[0];
const model = (today = TODAY, classIds = ids, d = data) => homeModel(d, 1, { classIds, today });
const app = (d = data, ui = {}) => ({ data: d, rev: 1, ui });
const view = (o = {}) => {
  const m = o.model ?? model();
  return String(homeView(app(), { flow: flowStatus(data, null, null, null), issues: { open: [] }, model: m, members: data.classes, scope: { cross: true, range: null }, ...o }));
};

test('科目排序：同一班先依學分，再照國英數理化生地歷地公的固定順序', () => {
  assert.deepEqual(['音樂', '公民', '數學', '國語文', '地球科學', '物理'].sort((a, b) => compareSubjects(a, b)),
    ['國語文', '數學', '物理', '地球科學', '公民', '音樂']);
  const credits = { 音樂: 6, 國文: 4, 數學: 4 };
  assert.deepEqual(['數學', '國文', '音樂'].sort((a, b) => compareSubjects(a, b, (n) => credits[n])), ['音樂', '國文', '數學']);
  assert.ok(subjectRank('數學A') < subjectRank('歷史'));
});

test('首頁資料：請假節數只到今天、只算計入節次，每週加總和明細一致', () => {
  const m = model();
  assert.equal(m.ready, true);
  const leaves = allLeaves(m);
  assert.ok(leaves.length > 0);
  const periods = countedPeriodsOf(data.settings).map(Number);
  assert.ok(leaves.every((x) => x.date <= TODAY && periods.includes(x.period)));
  const sum = weekly(data, leaves, m.week).reduce((n, w) => n + w.hard + w.soft, 0);
  assert.equal(sum, leaves.length);
});

test('缺資料超過 5 個上課日：本週寫「—」，頁首提示只算到哪天', () => {
  const late = model('2027-01-06');
  assert.ok(late.stale);
  assert.equal(weekTotals(data, allLeaves(late), late), null);
  const out = view({ model: late });
  assert.match(out, /缺曠資料只到 /);
  assert.match(out, /本週還沒有缺曠資料/);
  assert.doesNotMatch(out, />0 節</);
});

test('首頁全校、班級、學生三個視角畫得出來，判定表不放在首頁', () => {
  const school = view();
  assert.match(school, /全校請假情形/);
  assert.match(school, /控制中心/);
  assert.equal(school.match(/class="home-tile /g).length, 6);
  const one = model(TODAY, [cls.id]);
  const byClass = view({ model: one, scope: { cross: false, cls }, members: [cls] });
  assert.match(byClass, /學生×週/);
  assert.match(byClass, /#\/home\/s1\?class=/);
  const bySt = view({ model: one, scope: { cross: false, cls }, members: [cls], studentId: 's1' });
  assert.match(bySt, /缺曠日曆/);
  assert.match(bySt, /下載預警單/);
  assert.match(bySt, /<details class="card home-center">/);
});

test('還不能計算時仍有控制中心，不寫數字', () => {
  const out = view({ model: { ready: false } });
  assert.match(out, /控制中心/);
  assert.doesNotMatch(out, /已達 1\/3/);
});

test('拼圖狀態：完成＝ok、待確認＝warn、缺資料＝gap', () => {
  const m = { ready: false };
  assert.equal(tileOf({ key: 'classes', state: 'done', summary: '檢核 1 位學生' }, m).kind, 'ok');
  assert.equal(tileOf({ key: 'moves', state: 'attn', summary: '1 件待處理' }, m).kind, 'warn');
  assert.equal(tileOf({ key: 'calendar', state: 'todo', summary: '尚未開始' }, m).kind, 'gap');
});

test('連續缺課：計入節次每節都有公假以外的紀錄才算一天，假日不中斷', () => {
  const d = demoData();
  const c = d.classes[0];
  const periods = countedPeriodsOf(d.settings);
  const full = ['2026-11-30', '2026-12-01', '2026-12-04'];
  c.absences = [];
  for (const date of ['2026-12-02', '2026-12-03', ...full]) for (const p of periods) c.absences.push({ id: `x${date}${p}`, studentId: 's2', date, period: p, type: '病假' });
  const m = homeModel(d, 2, { classIds: [c.id], today: TODAY });
  const got = streaks(d, m);
  assert.equal(got.length, 1);
  assert.equal(got[0].student.id, 's2');
  assert.ok(got[0].days >= 5, `假日不中斷，實得 ${got[0].days}`);
});

test('熱度色階 0～5；學生×週、日曆、各科餘裕、二分之一、上週已達', () => {
  assert.equal(heatLevel(0, 10), 0);
  assert.equal(heatLevel(1, 10), 1);
  assert.equal(heatLevel(10, 10), 5);
  const m = model(TODAY, [cls.id]);
  const one = m.classes[0];
  const sw = studentWeeks(data, one);
  assert.equal(sw.weeks.length, 10);
  assert.ok(sw.rows[0].sum >= sw.rows.at(-1).sum);
  assert.equal(calendarGrid(data, one, 's1', m.week).at(-1).days.length, 5);
  const row = one.students.find((s) => s.student.id === 's1');
  assert.ok(subjectMargins(row).length > 0);
  assert.equal(typeof halfSummary(m).reached, 'number');
  const now = reachedAsOf(m, 'broad', TODAY);
  assert.equal(now.students, levelStudents(m, 'reached').length);
  assert.equal(reachedAsOf(m, 'broad', '2026-08-31').students, 0);
});

test('投影模式只換姓名，長的名字先換，資料不動', () => {
  const names = studentNames(data);
  assert.ok(names.includes('林一帆'));
  assert.equal(maskText('1 號 林一帆', names), `1 號 ${MASK}`);
  assert.equal(maskText('課表', ['表']), `課${MASK}`);
  assert.ok(!studentNames({ classes: [{ students: [{ name: '甲' }] }] }).length);
  assert.equal(data.classes[0].students[0].name, '林一帆');
});

test('舊存檔的打開時頁面「檢核結果」是當時的預設值：改成首頁；之後選的 results 保留', () => {
  const old = demoData();
  old.settings.defaultPage = 'overview';
  assert.equal(normalizeData(structuredClone(old)).settings.defaultPage, 'home');
  old.settings.defaultPage = 'results';
  assert.equal(normalizeData(structuredClone(old)).settings.defaultPage, 'results');
});

test('週次：開學日那一週是第 1 週，週一起算', () => {
  const data = { semester: { startDate: '2026-09-02', endDate: '2026-09-18' } };
  assert.equal(weekNo(data, '2026-08-31'), 1);
  assert.equal(weekNo(data, '2026-09-06'), 1);
  assert.equal(weekNo(data, '2026-09-07'), 2);
  assert.equal(weekMonday(data, 2), '2026-09-07');
  assert.equal(weekCount(data), 3);
  assert.equal(weekNo({}, '2026-09-07'), 1);
  assert.equal(weekCount({}), 1);
});

test('學生×週的合計是本學期累計；可依座號與合計排序、切全部假別（#495）', () => {
  const m = model(TODAY, [cls.id]);
  const one = m.classes[0];
  const front = studentWeeks(data, one, { sort: 'seat' });
  assert.deepEqual(front.rows.map((r) => r.student.seat), [...front.rows].map((r) => r.student.seat).sort((a, b) => a - b));
  const back = studentWeeks(data, one, { from: 11, to: 21, sort: 'seat' });
  assert.deepEqual(back.rows.map((r) => r.sum), front.rows.map((r) => r.sum));
  const total = (rows) => rows.reduce((n, r) => n + r.sum, 0);
  assert.equal(total(front.rows), one.leaves.filter((x) => x.hard).length);
  assert.equal(total(studentWeeks(data, one, { all: true }).rows), one.leaves.length);
  const asc = studentWeeks(data, one, { sort: 'sum-asc' }).rows.map((r) => r.sum);
  assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
});
