// 全部刪除：匯入資料清掉、手動資料預設保留、刪除記憶一併清掉。虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { wipe, wipeCounts, wipeRoster, rosterWipeCounts, attendanceWipeCounts, hasAttendanceToWipe } from '../app/wipe.js';
import { emptyData, newClass, classView } from '../app/model.js';
import { classesView } from '../app/views/classes.js';
import { demoData } from './helpers/demo-fixture.js';
import { stepHead } from '../app/views/shell.js';
import { wipeDialog, wipeCards, wipeButton, wipeUndoNote, rosterWipeDialog, attendanceWipeDialog } from '../app/views/wipe.js';
import { leaveView } from '../app/views/leave.js';
import { calendarView } from '../app/views/calendar.js';
import { movesView } from '../app/views/moves.js';
import { timetableView } from '../app/views/timetable.js';
import { readFileSync } from 'node:fs';
import { appSource } from './helpers/app-source.js';

const data = () => ({
  settings: { movesConfirmed: { sig: 'x' } },
  attendance: { imports: [{ id: 'f' }] },
  pendingDone: [{ id: '1', action: 'del', kind: 'move' }, { id: '2', action: 'ack', key: 'movenote|a' }, { id: '3', action: 'del', kind: 'absence' }],
  school: {
    calendar: { dayMarks: [{ source: 'ics:a', date: '2026-09-07' }, { date: '2026-09-08', manual: true }], periodMarks: [], pending: [{ source: 'ics:a' }], removed: ['k'] },
    classes: { 虛構班: { moves: [{ id: 'i', sheetId: 's1' }, { id: 'h', sheetId: '人工', source: '人工登記' }], timetableVersions: [{ id: 'v' }] } },
    sources: [{ kind: 'calendar' }, { kind: 'moves' }, { kind: 'timetable' }],
    deletedMoves: [{ key: 'z' }],
  },
  classes: [{ id: 'c', calendarExcluded: ['ics:a'], absences: [{ id: 'a' }], rollEdits: [{}], dayMarks: [{ date: '2026-09-09' }], periodMarks: [] }],
});

test('行事曆：匯入的清掉，手動的預設保留、勾選才刪；刪除記憶清空', () => {
  const d = data();
  assert.deepEqual(wipeCounts(d, 'calendar'), { imported: 2, manual: 2, unit: '筆' });
  wipe(d, 'calendar');
  assert.equal(d.school.calendar.dayMarks.length, 1);
  assert.deepEqual([d.school.calendar.pending, d.school.calendar.removed, d.classes[0].calendarExcluded], [[], [], []]);
  assert.equal(d.classes[0].dayMarks.length, 1);
  assert.deepEqual(d.school.sources.map((s) => s.kind), ['moves', 'timetable']);
  wipe(d, 'calendar', { includeManual: true });
  assert.deepEqual([d.school.calendar.dayMarks, d.classes[0].dayMarks], [[], []]);
});

test('調課單與課表', () => {
  const d = data();
  wipe(d, 'moves');
  assert.deepEqual(d.school.classes.虛構班.moves.map((m) => m.id), ['h']);
  assert.deepEqual(d.school.deletedMoves, []);
  assert.deepEqual(d.pendingDone.map((x) => x.id), ['3']);
  wipe(d, 'timetable');
  assert.deepEqual(d.school.classes.虛構班.timetableVersions, []);
});

test('缺曠記錄：登記的請假與補登預設保留', () => {
  const d = data();
  wipe(d, 'attendance');
  assert.deepEqual([d.attendance.imports.length, d.classes[0].absences.length, d.classes[0].rollEdits.length], [0, 1, 1]);
  wipe(d, 'attendance', { includeManual: true });
  assert.deepEqual([d.classes[0].absences.length, d.classes[0].rollEdits.length], [0, 0]);
});

test('整批刪除集中在設定的資料與備份；各步驟頁的入口收在頁首「更多 ▾」最底；按下去先出現確認視窗（#303）', () => {
  const app = { data: demoData(), rev: 1, ui: { cross: true } };
  for (const kind of ['calendar', 'moves', 'timetable']) {
    const head = String(stepHead(kind, '標題', '', '', [], wipeButton(app, kind)));
    assert.match(head, /更多 ▾<\/summary>[\s\S]*class="more-danger"><a class="link" href="#\/settings\?tab=data#bulk">[\s\S]*data-action="wipe-open"[\s\S]*<\/details>/);
  }
  // 列序：學生名冊、課表、行事曆、調課單、缺曠（使用者 2026-12-29）
  assert.match(String(wipeCards(app)), /id="bulk"[\s\S]*data-action="roster-wipe-open" data-all="1"[\s\S]*data-kind="timetable"[\s\S]*data-kind="calendar"[\s\S]*data-kind="moves"[\s\S]*data-kind="attendance"/);
  app.ui.wipe = { kind: 'calendar', manual: false };
  assert.match(String(wipeDialog(app)), /全校所有班級[\s\S]*下載備份[\s\S]*data-action="wipe-confirm"/);
});

// ---------------- 第 1 步「刪除目前名單」（使用者 2026-12-29）
const HEADER = ['班級', '班級名稱', '座號', '學號', '姓名', '日期', 'o', '一', '二'];
const row = (cls, seat, no, date) => ['101', cls, seat, no, `虛構${seat}`, date, '', '曠', ''];
const stu = (id, seat, no) => ({ id, seat, studentNo: no, name: `虛構${seat}` });
function rosterData() {
  const d = emptyData();
  d.classes = [
    { ...newClass('高一甲班'), id: 'a', students: [stu('a1', 1, '900001'), stu('a2', 2, '900002')], absences: [{ id: 'm1', studentId: 'a1', date: '2026-09-07', period: 3, type: 'absent' }], rollEdits: [{}], vacantSeats: [3], majorEventMarks: [{ studentId: 'a1' }] },
    { ...newClass('高一乙班'), id: 'b', students: [stu('b1', 1, '900101')], absences: [{ id: 'm2', studentId: 'b1', date: '2026-09-07', period: 3, type: 'absent' }] },
  ];
  const imp = (id, rows) => ({ id, fileName: `${id}.xls`, rows: [HEADER, ...rows], date1904: false, sheetName: null });
  d.attendance = { imports: [
    imp('only-a', [row('高一甲班', 1, '900001', '2026-09-08')]),
    imp('mixed', [row('高一甲班', 2, '900002', '2026-09-09'), row('高一乙班', 1, '900101', '2026-09-09')]),
  ] };
  return d;
}

test('刪除一班名單：該班的學生、請假與缺曠紀錄一起刪，別班不動；班級、課表、行事曆、調課單保留', () => {
  const d = rosterData();
  const school = structuredClone(d.school);
  assert.deepEqual(rosterWipeCounts(d, ['a']), { classes: 1, students: 2, records: 4 });   // 缺曠檔 2＋手動 1＋補登 1
  wipeRoster(d, ['a']);
  const [a, b] = d.classes;
  assert.deepEqual([a.students, a.absences, a.rollEdits, a.majorEventMarks, a.trackedStudentIds, a.vacantSeats], [[], [], [], [], [], undefined]);
  assert.equal(a.name, '高一甲班');
  assert.deepEqual([b.students.length, b.absences.length], [1, 1]);
  assert.deepEqual(d.attendance.imports.map((i) => [i.id, i.rows.length]), [['mixed', 2]]);   // 只有甲班的檔移除；混合檔只留標頭與乙班
  assert.equal(d.attendance.imports[0].rows[1][1], '高一乙班');
  assert.deepEqual(d.school, school);
  assert.deepEqual(rosterWipeCounts(d, ['a']), { classes: 0, students: 0, records: 0 });
});

test('刪除全校名單：缺曠檔整批清掉', () => {
  const d = rosterData();
  assert.deepEqual(rosterWipeCounts(d, ['a', 'b']), { classes: 2, students: 3, records: 6 });
  wipeRoster(d, ['a', 'b']);
  assert.deepEqual(d.attendance.imports, []);
  assert.ok(d.classes.every((c) => !c.students.length && !c.absences.length));
});

test('第 1 步有「刪除目前名單」，確認窗寫範圍、人數、紀錄筆數與下載備份；範圍跟著目前查看', () => {
  const data = rosterData();
  data.currentClassId = 'a';
  const app = { data, rev: 1, ui: { cross: false, rosterWipe: true } };
  assert.match(String(classesView(app, {})), /data-action="roster-wipe-open"[\s\S]*?刪除目前名單/);
  const one = String(rosterWipeDialog(app));
  assert.match(one, /刪除高一甲班的學生名單？/);
  assert.match(one, /共 2 人/);
  assert.match(one, /請假與缺曠紀錄 <b>4 筆/);
  assert.match(one, /data-action="export-backup"/);
  assert.match(one, /確定刪除 2 人/);
  app.ui.cross = true;
  assert.match(String(rosterWipeDialog(app)), /刪除全校的學生名單？[\s\S]*全校 2 班，共 3 人/);
  app.ui.rosterUndo = { name: '高一甲班', rev: 1 };
  assert.match(String(classesView(app, { cross: true })), /已刪除高一甲班的名單。[\s\S]*data-action="roster-wipe-undo"/);
});

// ---------------- 第 5 步「刪除所有缺曠」（使用者 2026-12-29）
function attData() {
  const d = rosterData();
  const [a] = d.classes;
  a.absences.push({ id: 'p1', studentId: 'a2', date: '2026-09-07', period: 4, type: 'personal', source: '批次貼上' });
  a.rollEdits = [{ id: 'r1', studentId: 'a1', date: '2026-09-10', period: 1, code: '曠' }];
  d.pendingDone = [{ id: 'x', action: 'del', kind: 'absence', classId: 'a', record: {} }, { id: 'y', action: 'del', kind: 'absence', classId: 'b', record: {} }, { id: 'z', action: 'ack', key: 'k' }];
  return d;
}

test('刪除所有缺曠：全校的匯入、貼上、手動、補登分開算；名單、課表、調課、行事曆不動', () => {
  const d = attData();
  const school = structuredClone(d.school);
  const before = structuredClone(d);
  assert.equal(hasAttendanceToWipe(d), true);
  assert.deepEqual(attendanceWipeCounts(d), { imported: 3, pasted: 1, manual: 2, roll: 1, total: 7, files: 2 });
  assert.deepEqual(d, before, '只是數筆數不改資料');
  wipe(d, 'attendance', { includeManual: true });
  assert.deepEqual(d.attendance.imports, []);
  assert.ok(d.classes.every((c) => !c.absences.length && !c.rollEdits.length && c.students.length));
  assert.deepEqual(d.school, school);
  assert.deepEqual(d.pendingDone.map((x) => x.id), ['z']);
  assert.equal(hasAttendanceToWipe(d), false);
});

test('請假與缺曠頁有「刪除所有缺曠」；確認窗分開寫筆數與下載備份，選單一班也是全校；刪後可復原', () => {
  const data = attData();
  data.currentClassId = 'a';
  const app = { data, rev: 1, ui: { cross: false, attWipe: true } };
  app.ui.cross = true;
  assert.match(String(leaveView(app, data.classes[0], null, {})), /class="btn row-del" data-action="att-wipe-open">[\s\S]*?刪除全校缺曠紀錄…/);
  app.ui.cross = false;
  const one = String(attendanceWipeDialog(app));
  assert.match(one, /role="alertdialog"[\s\S]*刪除全校缺曠紀錄？[\s\S]*全校所有班級/);
  assert.match(one, /缺曠檔匯入 <b>3 筆[\s\S]*從 Excel 貼上 <b>1 筆[\s\S]*手動登記 <b>2 筆[\s\S]*週課表補登 <b>1 筆/);
  assert.match(one, /data-action="export-backup"[\s\S]*data-action="att-wipe-cancel"[\s\S]*data-action="att-wipe-confirm"/);
  assert.doesNotMatch(String(leaveView(app, data.classes[0], null, {})), /data-action="att-wipe-open"/, '班級視角不放刪除全校');
  app.ui.cross = true;
  app.ui.attUndo = { rev: 1 };
  assert.match(String(leaveView(app, data.classes[0], null, {})), /已刪除全校缺曠紀錄。[\s\S]*data-action="att-wipe-undo"/);
  const main = appSource();
  assert.match(main, /'att-wipe-confirm': [\s\S]{0,400}JSON\.stringify\(app\.data\)[\s\S]{0,300}wipe\(data, 'attendance', \{ includeManual: true \}\)/);
});

test('課表、調課單、行事曆頁首有「刪除全部」鈕（和設定同一個確認窗），刪後在該頁可復原', () => {
  const data = demoData();
  const cls = data.classes[0];
  data.currentClassId = cls.id;
  const app = { data, rev: 1, ui: { ttTab: 'actual', cross: true } };
  const views = { timetable: ['課表', () => timetableView(app, classView(data, cls), null, {})], moves: ['調課單', () => movesView(app, classView(data, cls), null, {})], calendar: ['行事曆', () => calendarView(app, classView(data, cls))] };
  for (const [kind, [name, view]] of Object.entries(views)) {
    assert.match(String(view()), new RegExp(`class="btn row-del" data-action="wipe-open" data-kind="${kind}">[\\s\\S]*?刪除全校${name}`), name);
    app.ui.wipeUndo = { kind, rev: 1 };
    assert.match(String(view()), new RegExp(`已刪除全校${name}。[\\s\\S]*?data-action="wipe-undo"`), name);
    delete app.ui.wipeUndo;
    app.ui.wipe = { kind, manual: false };
    assert.match(String(wipeDialog(app)), new RegExp(`刪除全校${name}？[\\s\\S]*全校所有班級`), name);
    delete app.ui.wipe;
  }
  const empty = { data: emptyData(), rev: 1, ui: {} };
  for (const kind of Object.keys(views)) assert.equal(String(wipeButton(empty, kind)), '');
  assert.equal(wipeUndoNote(empty, 'moves'), '');
});

test('畫面拼接沒有多出的加號（「+ +」會把後面的字串變成 0 或 NaN，確認窗出不來）', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const root = new URL('../app/', import.meta.url);
  for (const f of readdirSync(root, { recursive: true }).filter((x) => x.endsWith('.js'))) {
    const src = readFileSync(new URL(f.replaceAll('\\', '/'), root), 'utf8');
    assert.doesNotMatch(src, /\+[ \t\r\n]+\+(?!\+)/, f);
  }
  const main = appSource();
  const line = main.split('\n').find((l) => l.includes('root.innerHTML = slotSpacing('));
  for (const name of ['wipeDialog', 'rosterWipeDialog', 'attendanceWipeDialog']) assert.match(line, new RegExp(`\\+ String\\(${name}\\(app\\)\\)`));
});
