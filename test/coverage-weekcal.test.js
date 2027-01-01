// #427 U6：資料覆蓋時間軸與學期週曆（DESIGN.md §53.3）。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { applyAttendanceImport, readAttendanceFile } from '../app/attendance.js';
import { dashboardData, findGaps } from '../app/dashboard.js';
import { coverageModel, coveragePoint, manyGaps, place, monthTicks, awaySegments } from '../app/coverage.js';
import { calendarBlocks, semesterGrid, calendarPoint, kindOf } from '../app/weekcal.js';
import { coverageTab, coverageCard } from '../app/views/coverage.js';
import { weekCalendarCard, calendarTab } from '../app/views/weekcal.js';
import { calendarView } from '../app/views/calendar.js';
import { chartCard } from '../app/views/chartcard.js';
import { freshUi } from '../app/ui-state.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆' };
const imported = (dates) => {
  const d = demoData();
  const rows = dates.map((date) => attendanceRow({ ...A, date, cells: { 1: '曠' } }));
  const { imp, analysis } = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), 'a.xls');
  applyAttendanceImport(d, imp, analysis, { id: 'a', now: '2026-12-12T03:00:00Z' });
  return d;
};
const app = (data, ui = {}) => ({ data, rev: 1, ui: { ...freshUi(), variant: 'noExclusion', ...ui } });

test('缺口：開學後沒匯到、之後沒更新，和 findGaps 是同一份', () => {
  const d = imported(['2026-09-14', '2026-09-15', '2026-10-01']);
  const model = coverageModel(d, d.classes, { today: '2026-11-02' });
  const row = model.rows[0];
  const tail = row.gaps.find((g) => g.kind === 'stale');
  assert.equal(row.gaps[0].kind, 'head');
  assert.equal(row.gaps[0].from, '2026-08-31');
  assert.equal(tail.from, '2026-10-02');
  assert.equal(tail.to, '2026-11-02');
  assert.equal(tail.text, '10/2 起未匯入');
  const said = findGaps(d, dashboardData(d, 1).classes, '2026-11-02').filter((g) => g.classId === d.classes[0].id).map((g) => g.text).join('\n');
  assert.match(said, /缺曠匯入從 9\/14 起/);
  assert.match(said, /缺曠只到 10\/1，之後 \d+ 個上課日沒有匯入紀錄/);
  assert.match(coveragePoint(model), /高一甲班 10\/2 起還沒匯入/);
});

test('缺口多才預設開資料覆蓋；只用手動登記是正常用法，不算', () => {
  const manual = demoData();
  const m = coverageModel(manual, manual.classes, { today: '2026-11-02' });
  assert.deepEqual(m.rows.map((r) => r.gaps[0].kind), ['manual', 'manual']);
  assert.equal(manyGaps(m), false);
  const empty = demoData();
  for (const c of empty.classes) { c.absences = []; delete c.overlay; delete c.roll; }
  const e = coverageModel(empty, empty.classes, { today: '2026-11-02' });
  assert.deepEqual(e.rows.map((r) => r.gaps[0].kind), ['none', 'none']);
  assert.equal(manyGaps(e), true);
  assert.match(coveragePoint(e), /高一甲班、高一乙班完全沒有缺曠資料/);
  assert.deepEqual(coverageModel(empty, empty.classes, { today: '2026-08-01' }).rows.map((r) => r.gaps), [[], []], '學期還沒開始不算缺口');
});

test('時間軸位置與月份刻度；學期日期沒填就不畫', () => {
  const d = demoData();
  assert.deepEqual(place(d, d.semester.startDate, d.semester.endDate), { left: 0, width: 100 });
  assert.equal(monthTicks(d)[0].month, 9, '開學日離 9/1 很近時只標 9 月');
  d.semester.startDate = '';
  assert.equal(coverageModel(d, d.classes), null);
  assert.equal(coverageTab(app(d), d.classes), null);
  assert.equal(String(coverageCard(app(d), d.classes)), '');
});

test('畫面：缺口是黃色加「!」的連結、不用紅；表格版有同樣的內容', () => {
  const d = imported(['2026-09-14', '2026-10-01']);
  const tab = coverageTab(app(d), [d.classes[0]], { today: '2026-11-02' });
  const body = String(tab.body);
  assert.match(body, /<a class="cov-seg cov-gap" style="left:[\d.]+%;width:[\d.]+%" href="#\/leave\?class=[^"]+"[^>]*>! 10\/2 起未匯入<\/a>/);
  assert.match(body, /class="cov-seg cov-data"/);
  assert.match(body, /今天 11\/2/);
  assert.doesNotMatch(body, /danger/);
  assert.match(String(tab.table), /! 10\/2 起未匯入/);
  assert.match(String(coverageCard(app(d), d.classes)), /class="no-print"><section class="card chart-card" aria-label="資料覆蓋">/);
});

test('學生視角多標轉入前、休學', () => {
  const d = demoData();
  const student = { ...d.classes[0].students[0], enrolledFrom: '2026-10-01', suspendFrom: '2026-12-01', suspendTo: '2026-12-31' };
  assert.deepEqual(awaySegments(d, student).map((x) => [x.label, x.from, x.to]), [['轉入前', '2026-08-31', '2026-09-30'], ['休學', '2026-12-01', '2026-12-31']]);
  const tab = coverageTab(app(d), [d.classes[0]], { student, today: '2026-11-02' });
  assert.match(String(tab.body), /class="cov-seg cov-away"[^>]*>轉入前<\/i>/);
  assert.match(tab.point, /轉入：/);
  const e = imported(['2026-09-14', '2026-10-01']);
  assert.match(String(coverageTab(app(e), [e.classes[0]], { today: '2026-10-02' }).body), /8\/31～9\/11 沒有資料/);
  const late = coverageTab(app(e), [e.classes[0]], { student: { enrolledFrom: '2026-09-14' }, today: '2026-10-02' });
  assert.doesNotMatch(String(late.body), /9\/11 沒有資料/, '轉入前的缺口跟這位學生無關');
});

test('只有一個分頁的圖表卡不畫分頁籤；可以指定預設分頁', () => {
  const t = (key) => ({ key, label: key, body: `body-${key}`, point: '' });
  const one = String(chartCard({ id: 'x', ui: {}, title: '卡', tabs: [t('a')] }));
  assert.doesNotMatch(one, /role="tablist"|role="tabpanel"/);
  assert.match(one, /body-a/);
  assert.match(String(chartCard({ id: 'x', ui: {}, title: '卡', tabs: [t('a'), t('b')], initial: 'b' })), /body-b/);
  assert.match(String(chartCard({ id: 'x', ui: { xTab: 'a' }, title: '卡', tabs: [t('a'), t('b')], initial: 'b' })), /body-a/, '使用者選過就照選的');
});

const withMarks = () => {
  const d = demoData();
  d.classes[1].grade = 3;
  d.school.calendar.dayMarks.push({ date: '2026-11-10', type: 'exam', label: '高三模考週', grades: [3], source: 'manual:x' });
  d.school.calendar.dayMarks.push({ date: '2026-11-11', type: 'mock', label: '模擬考', source: 'manual:y' });
  d.school.calendar.pending = [{ date: '2026-11-12', type: 'holiday', label: '待確認假', source: 'ics:z', reason: '看不出' }];
  return d;
};

test('週曆：年級內容不同就分開畫，相同併成一塊；模擬考標「模」、待確認標「!」', () => {
  const d = withMarks();
  const blocks = calendarBlocks(d);
  assert.deepEqual(blocks.map((b) => b.label), ['高一', '高三']);
  assert.equal(blocks[1].days.get('2026-11-10').kind, 'exam');
  assert.equal(blocks[0].days.get('2026-11-10'), undefined);
  assert.equal(blocks[0].days.get('2026-11-11').kind, 'mock');
  assert.equal(blocks[0].days.get('2026-11-12').kind, 'pending');
  assert.match(calendarPoint(d, blocks), /年級之間有 \d+ 天扣法不同.*待確認/);
  const same = demoData();
  same.classes[1].grade = 3;
  assert.deepEqual(calendarBlocks(same, { grade: 1 }).map((b) => b.label), ['高一']);
  assert.equal(kindOf(d, { type: 'makeup', date: '2026-11-07' }), '');
  assert.equal(semesterGrid(d)[0].dates[0], '2026-08-31');
});

test('週曆卡：點格子看那天的項目，修改和清單同一套按鈕；手機改成一週一列', () => {
  const d = withMarks();
  const out = String(weekCalendarCard(app(d), null, { cross: true }));
  assert.match(out, /學期週曆（第 1～\d+ 週）/);
  assert.match(out, /class="wk-exam[^"]*"><button[^>]*data-key="calDay" data-value="g3\|2026-11-10">考</);
  const open = String(weekCalendarCard(app(d, { calDay: 'g3|2026-11-10' }), null, { cross: true }));
  assert.match(open, /高三・第 \d+ 週 11\/10[\s\S]*高三模考週[\s\S]*data-action="cal-edit"[\s\S]*data-action="cal-new" data-date="2026-11-10"/);
  const before = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  try { assert.match(String(weekCalendarCard(app(d), null, { cross: true })), /class="weekcal tall"/); }
  finally { if (before === undefined) delete globalThis.window; else globalThis.window = before; }
});

test('行事曆頁預設週曆，清單在另一個分頁（列印照印）；有待確認或篩選過就開清單', () => {
  const d = demoData();
  assert.equal(calendarTab(app(d)), 'week');
  assert.equal(calendarTab(app(withMarks())), 'list');
  assert.equal(calendarTab(app(d, { calType: 'exam' })), 'list');
  const page = String(calendarView(app(d), d.classes[0], { cross: true }));
  assert.match(page, /data-key="calMain" data-value="week" aria-pressed="true"/);
  assert.match(page, /class="card sticky-list screen-hidden" id="ded-school"/);
  const list = String(calendarView(app(d, { calMain: 'list' }), d.classes[0], { cross: true }));
  assert.match(list, /class="card sticky-list" id="ded-school"/);
  assert.match(list, /<div class="screen-hidden"><section class="card chart-card" aria-label="學期週曆/);
});
