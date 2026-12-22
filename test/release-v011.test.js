// v0.11.0 併版後的交互案例：週課表補登 × 1/3 判定新規則，以及學期中分批匯入。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { demoData } from '../app/demo.js';
import { compute, attendanceState, engineInput, normalizeData, toggleImportedMajor, readinessChecks } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { applyMovesImport, applyCalendarImport, confirmPendingMove } from '../app/school.js';
import { listEntries, saveEntry } from '../app/calendar-list.js';
import { dashboardData } from '../app/dashboard.js';
import { effectiveAttendance } from '../app/roll.js';
import { weekModel, rollView } from '../app/views/roll.js';
import { attendanceList } from '../app/views/attendance.js';
import { studentView } from '../app/views/student.js';
import { classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '101', clsName: '高一甲班' };
const file = (rows) => buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]);
const row = (seat, date, cells) => attendanceRow({ ...A, seat, no: `91500${seat}`, name: ['林一帆', '陳二立', '張三和'][seat - 1], date, cells });
let serial = 0;
const roll = (cls, studentId, date, period, code) => {
  serial++;
  cls.rollEdits = [...(cls.rollEdits ?? []), { id: `r${serial}`, batch: `b${serial}`, studentId, date, period, code, at: '2026-12-01T00:00:00Z' }];
};
const importAtt = (d, rows, id, name = `${id}.xls`) => {
  const { imp, analysis } = readAttendanceFile(file(rows), name);
  applyAttendanceImport(d, imp, analysis, { id, now: `2026-12-${String(10 + Number(id.replace(/\D/g, ''))).padStart(2, '0')}T00:00:00Z` });
};
/** 範例資料拿掉手動請假，只留每個案例自己放的 */
function clean() {
  const d = demoData();
  d.classes[0].absences = [];
  return d;
}
let rev = 0;
const run = (d) => {
  const r = compute(d, d.classes[0], `v011-${++rev}`);
  assert.ok(!r.error, r.error?.message);
  assert.ok(r.crosscheck.ok, JSON.stringify(r.crosscheck.mismatches.slice(0, 3)));   // 第二套算法要和引擎一致
  assert.ok(r.attendance.reconcile.ok, JSON.stringify(r.attendance.reconcile.issues));
  return r;
};
const studentOf = (r, sid) => r.students.find((s) => s.student.id === sid);
const subjectOf = (r, sid, subject) => studentOf(r, sid).subjects.find((s) => s.subject === subject);
const absenceAt = (r, sid, date, period) => studentOf(r, sid).absences.filter((a) => a.date === date && String(a.period) === String(period));

// 範例課表：週一第 1 節國文、第 2 節英文、第 3 節數學、第 8 節輔導課；第 0 節晨讀
const MON = '2026-09-07';

test('週末補課日可以補登：週六多出一欄，補登計入該科，兩套算法一致', () => {
  const d = clean();
  const SAT = '2026-09-12';
  const cls = d.classes[0];
  cls.dayMarks = [...cls.dayMarks, { date: SAT, type: 'makeup', label: '補課', followWeekday: 1, source: '人工標示' }];
  const before = run(d);
  const view = classView(d, cls);
  const wk = weekModel({ data: d, ui: { rollDate: MON } }, view, before);
  assert.equal(wk.days.length, 6);
  assert.equal(wk.days[5], SAT);
  assert.ok(wk.usable(SAT, 3), '補課日的課可以點');
  // 沒有補課的週仍是週一～週五
  assert.equal(weekModel({ data: d, ui: { rollDate: '2026-09-14' } }, view, before).days.length, 5);
  const html = String(rollView({ data: d, ui: { ...freshUi(), rollDate: MON } }, view, before));
  assert.match(html, /--days:6/);

  roll(cls, 's2', SAT, 3, '曠');
  const r = run(d);
  const [a] = absenceAt(r, 's2', SAT, 3);
  assert.equal(a.subject, '數學');
  assert.equal(a.status, 'counted');
  assert.equal(subjectOf(r, 's2', '數學').modes.narrow.noExclusion.numerator, 1);
});

test('缺曠檔涵蓋日期內：以檔為準只適用手動登記，補登是事後更正、以補登為準', () => {
  const d = clean();
  const cls = d.classes[0];
  importAtt(d, [row(1, MON, { 3: '曠' }), row(1, '2026-09-11', { 1: '曠' })], 'att1');
  // 手動登記落在檔案涵蓋日期、檔裡沒有 → 不計入
  cls.absences = [{ id: 'm1', studentId: 's1', date: '2026-09-09', period: 2, type: 'absent', source: '人工登記' }];
  let r = run(d);
  assert.equal(absenceAt(r, 's1', '2026-09-09', 2)[0].status, 'superseded');
  assert.equal(attendanceState(d, cls).supersededManual, 1);

  // 同一格補登 → 以補登為準，計入，不再列為被取代
  roll(cls, 's1', '2026-09-09', 2, '曠');
  r = run(d);
  assert.deepEqual(absenceAt(r, 's1', '2026-09-09', 2).map((a) => [a.source, a.status]), [['週課表補登', 'counted']]);
  assert.equal(attendanceState(d, cls).supersededManual, 0);

  // 檔裡沒有、手動也沒有的格子，涵蓋日期內補登一樣算
  roll(cls, 's1', '2026-09-08', 1, '曠');
  r = run(d);
  assert.equal(absenceAt(r, 's1', '2026-09-08', 1)[0].status, 'counted');

  // 補登「到」蓋掉檔案的曠課
  assert.equal(absenceAt(r, 's1', MON, 3).length, 1);
  roll(cls, 's1', MON, 3, '到');
  r = run(d);
  assert.equal(absenceAt(r, 's1', MON, 3).length, 0);

  // 手動與檔案同一格、又有補登：畫面的「以缺曠檔為準」筆數不把它算進去
  cls.absences = [...cls.absences, { id: 'm2', studentId: 's1', date: '2026-09-11', period: 1, type: 'sick', source: '人工登記' }];
  assert.equal(attendanceState(d, cls).skippedManual, 1);
  roll(cls, 's1', '2026-09-11', 1, '事');
  assert.equal(attendanceState(d, cls).skippedManual, 0);
  r = run(d);
  assert.deepEqual(absenceAt(r, 's1', '2026-09-11', 1).map((a) => a.type), ['personal']);
});

test('全形節次的手動登記和補登是同一格，不會擋掉補登', () => {
  const d = clean();
  const cls = d.classes[0];
  cls.absences = [{ id: 'm1', studentId: 's2', date: MON, period: '１', type: 'sick', source: '批次貼上' }];
  roll(cls, 's2', MON, 1, '曠');
  const r = run(d);
  assert.deepEqual(studentOf(r, 's2').absences.map((a) => [a.source, a.status]), [['週課表補登', 'counted']]);
});

test('第 8、9 節補登不計入 1/3 與曠課累計；第 0 節照算進曠課累計', () => {
  const d = clean();
  const cls = d.classes[0];
  const before = studentOf(run(d), 's2');
  roll(cls, 's2', MON, 8, '曠');
  roll(cls, 's2', '2026-09-08', 9, '曠');
  let st = studentOf(run(d), 's2');
  assert.equal(st.absentTotal, before.absentTotal);
  assert.ok(st.absences.every((a) => a.status !== 'counted'));
  roll(cls, 's2', MON, 0, '曠');
  st = studentOf(run(d), 's2');
  assert.equal(st.absentTotal, before.absentTotal + 1);
  assert.ok(st.absences.every((a) => a.status !== 'counted'), '第 0 節不計入 1/3');
  assert.equal(effectiveAttendance(undefined, st.student, cls).att.counted, 0);
});

test('重大變故標記跟著那一節走：缺曠檔事假、補登事假、被取代的手動事假都帶得到', () => {
  const d = clean();
  const cls = d.classes[0];
  importAtt(d, [row(1, MON, { 3: '事' }), row(1, '2026-09-11', { 1: '曠' })], 'att1');
  toggleImportedMajor(cls, 's1', MON, 3);
  let r = run(d);
  assert.equal(absenceAt(r, 's1', MON, 3)[0].majorEvent, true);

  // 同一格被補登改成曠課 → 不帶；改回事假 → 標記還在
  roll(cls, 's1', MON, 3, '曠');
  assert.equal(absenceAt(run(d), 's1', MON, 3)[0].majorEvent, false);
  roll(cls, 's1', MON, 3, '事');
  r = run(d);
  assert.deepEqual(absenceAt(r, 's1', MON, 3).map((a) => [a.source, a.majorEvent]), [['週課表補登', true]]);
  const sr = subjectOf(r, 's1', '數學');
  assert.equal(sr.modes.narrow.noExclusion.numerator - sr.modes.narrow.majorExcluded.numerator, 1);

  // 純補登的事假也能標、能取消
  roll(cls, 's1', '2026-09-14', 3, '事');
  toggleImportedMajor(cls, 's1', '2026-09-14', 3);
  assert.equal(absenceAt(run(d), 's1', '2026-09-14', 3)[0].majorEvent, true);
  toggleImportedMajor(cls, 's1', '2026-09-14', 3);
  assert.equal(absenceAt(run(d), 's1', '2026-09-14', 3)[0].majorEvent, false);

  // 學生頁請假紀錄：補登列給「重大變故」鈕與補登頁連結，不給按了沒作用的「刪除」
  const view = String(studentView({ data: d, ui: { ...freshUi(), stuTab: 'leave' }, mode: 'demo' }, classView(d, cls), run(d), 's1'));
  assert.match(view, /data-action="toggle-major-att" data-student="s1" data-date="2026-09-14"/);
  assert.doesNotMatch(view, /data-action="(del-absence|toggle-major)" data-id="roll-/);
});

test('缺曠儀表板、清單的節數和補登一致，不重複計', () => {
  const d = clean();
  const cls = d.classes[0];
  importAtt(d, [row(1, MON, { 3: '曠', 4: '曠' })], 'att1');
  cls.absences = [{ id: 'm1', studentId: 's1', date: '2026-09-09', period: 2, type: 'absent', source: '人工登記' }];   // 被缺曠檔取代
  const all = () => dashboardData(d, `dash-${++rev}`).classes[0].students.find((s) => s.student.id === 's1').all;
  importAtt(d, [row(1, MON, { 3: '曠', 4: '曠' }), row(1, '2026-09-11', {})], 'att2');
  assert.equal(all(), 2, '被取代的手動登記不算');
  roll(cls, 's1', MON, 3, '事');    // 改假別：仍是 2 節
  assert.equal(all(), 2);
  roll(cls, 's1', MON, 4, '到');    // 拿掉 1 節
  assert.equal(all(), 1);
  roll(cls, 's1', '2026-09-10', 1, '曠');   // 新增 1 節
  assert.equal(all(), 2);
  const att = attendanceState(d, cls);
  const list = String(attendanceList({ data: d, ui: freshUi() }, cls, att, cls.students));
  const tr = list.match(/林一帆<\/a><\/td>\s*<td class="num[^"]*"[^>]*>(\d+)<\/td>\s*<td class="num[^"]*"[^>]*>(\d+)<\/td>/);
  assert.deepEqual([tr[1], tr[2]], ['2', '2']);
});

test('只有補登的班：儀表板算有資料，判定前檢查不再說沒有缺曠資料', () => {
  const d = clean();
  const cls = d.classes[0];
  roll(cls, 's1', MON, 1, '曠');
  const c = dashboardData(d, `only-${++rev}`).classes[0];
  assert.equal(c.hasData, true);
  assert.equal(c.manualCount, 1);
  assert.ok(readinessChecks(d, cls, run(d)).find((x) => x.code === 'leave').ok);
});

// ---------------------------------------------------------------- 學期中持續匯入

const SEPT = [row(1, MON, { 3: '事', 4: '曠' }), row(2, '2026-09-08', { 1: '曠' })];
const OCT = [row(1, '2026-10-05', { 3: '曠' }), row(3, '2026-10-06', { 2: '事' })];
const sheet = (moves) => ({ classKey: '高一甲', id: '高一甲#調課', issuedDate: '2026-10-20', moves });
const importMoves = (d, moves, mismatch = [], fileName = '調課單.docx') => applyMovesImport(d, { sheets: [sheet(moves)] },
  { results: moves.map((m) => (mismatch.includes(m.id) ? { moveId: m.id, status: 'mismatch', accepted: false, message: '科目與課表不符' } : { moveId: m.id, accepted: true })) }, { fileName });
const MV1 = { id: 'n1', subject: '數', from: { date: '2026-11-04', period: 2 }, to: { date: '2026-11-05', period: 4 } };
const MV2 = { id: 'n2', subject: '理', from: { date: '2026-11-09', period: 3 }, to: { date: '2026-11-10', period: 4 } };
const MV3 = { id: 'n3', subject: '國', from: { date: '2026-12-07', period: 1 }, to: { date: '2026-12-08', period: 2 } };

/** 比對用：每位學生每科的節數、曠課累計 */
const snapshot = (r) => r.students.map((s) => [s.student.id, s.absentTotal, ...s.subjects.map((x) => `${x.subject}:${['narrow', 'broad', 'loose'].map((m) => `${x.modes[m].noExclusion.numerator}/${x.modes[m].noExclusion.total}/${x.modes[m].majorExcluded.numerator}`).join(',')}`)]);

test('再匯入缺曠與調課單後，補登、重大變故、調課確認與取消、行事曆編輯都保留', () => {
  const d = clean();
  const cls = () => d.classes[0];
  applyCalendarImport(d, { dayMarks: [{ date: '2026-10-09', type: 'holiday', label: '虛構補假', source: 'ics:h1', accepted: true }], periodMarks: [] }, {});
  importAtt(d, SEPT, 'att1');
  importMoves(d, [MV1, MV2], ['n2']);
  // 使用者在網站上做的事
  assert.ok(confirmPendingMove(d, '高一甲', 'n2'));
  d.school.classes['高一甲'].moves = d.school.classes['高一甲'].moves.map((m) => (m.id === 'n1' ? { ...m, cancelled: true } : m));
  roll(cls(), 's1', MON, 4, '到');
  roll(cls(), 's2', MON, 1, '曠');
  toggleImportedMajor(cls(), 's1', MON, 3);
  const entry = listEntries(d).find((e) => e.label === '虛構補假');
  assert.equal(saveEntry(d, entry.ref, { date: '2026-10-12', endDate: '', periods: [], type: 'holiday', label: '改期補假', followWeekday: '', grades: [], classes: [] }), null);
  const edits = structuredClone(cls().rollEdits);

  // 之後又拿到新的缺曠檔與累計的調課單、重新匯入行事曆
  importAtt(d, OCT, 'att2');
  const n = importMoves(d, [MV1, MV2, MV3], ['n2'], '調課單-累計.docx');
  applyCalendarImport(d, { dayMarks: [{ date: '2026-10-09', type: 'holiday', label: '虛構補假', source: 'ics:h1', accepted: true }], periodMarks: [] }, {});

  assert.equal(n.pending, 0, '已確認過的調課不再變回待確認');
  const moves = new Map(d.school.classes['高一甲'].moves.map((m) => [m.id, m]));
  assert.ok(moves.get('n2').confirmed && !moves.get('n2').pending);
  assert.equal(moves.get('n1').cancelled, true);
  assert.ok(moves.has('n3'));
  assert.deepEqual(cls().rollEdits, edits);
  assert.deepEqual(listEntries(d).filter((e) => ['虛構補假', '改期補假'].includes(e.label)).map((e) => [e.date, e.label]), [['2026-10-12', '改期補假']]);
  const r = run(d);
  assert.equal(absenceAt(r, 's1', MON, 3)[0].majorEvent, true);
  assert.equal(absenceAt(r, 's1', MON, 4).length, 0);
  assert.equal(absenceAt(r, 's2', MON, 1)[0].source, '週課表補登');
});

test('缺曠與調課單分兩批匯入，和一次匯入結果相同；存檔讀回後也相同', () => {
  const build = (steps) => {
    const d = clean();
    for (const step of steps) step(d);
    roll(d.classes[0], 's1', MON, 4, '到');
    roll(d.classes[0], 's2', '2026-10-05', 1, '曠');
    toggleImportedMajor(d.classes[0], 's1', MON, 3);
    return d;
  };
  const split = build([
    (d) => importAtt(d, SEPT, 'att1'), (d) => importMoves(d, [MV1], [], '第一批.docx'),
    (d) => importAtt(d, OCT, 'att2'), (d) => importMoves(d, [MV3], [], '第二批.docx'),
  ]);
  const once = build([(d) => importAtt(d, [...SEPT, ...OCT], 'att3'), (d) => importMoves(d, [MV1, MV3])]);
  // 第三種：第二批缺曠檔是累計檔（含第一批的日期）
  const cumulative = build([(d) => importAtt(d, SEPT, 'att1'), (d) => importAtt(d, [...SEPT, ...OCT], 'att2'), (d) => importMoves(d, [MV1]), (d) => importMoves(d, [MV1, MV3])]);
  const want = snapshot(run(once));
  assert.deepEqual(snapshot(run(split)), want);
  assert.deepEqual(snapshot(run(cumulative)), want);
  assert.deepEqual(snapshot(run(normalizeData(JSON.parse(JSON.stringify(split))))), want);
  assert.equal(engineInput(split, split.classes[0]).absences.length, engineInput(once, once.classes[0]).absences.length);
});

test('週課表補登的樣式名稱不和其他頁面撞名，座號鈕保有假別顏色', () => {
  const d = demoData();
  const cls = d.classes[0];
  roll(cls, 's1', '2026-11-24', 3, '曠');
  const result = compute(d, cls, 1);
  const view = classView(d, cls);
  const render = (ui) => String(rollView({ data: d, ui: { ...freshUi(), rollDate: '2026-11-24', rollSid: 's1', ...ui } }, view, result));
  const period = render({ rollMode: 'period', rollSlot: '2026-11-24#3' });
  const tokens = [...(render({}) + period).matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/));
  // .seat 是檢核矩陣的座號欄、.pick 是匯出項目面板、.st 是頁首步驟列
  for (const taken of ['seat', 'pick', 'st']) assert.ok(!tokens.includes(taken), taken);
  assert.match(period, /class="rseat c-absent ed"/);
  assert.match(period, /class="rc [^"]*picked/);
  const css = fs.readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /^\.seat\b/m);
  const base = css.match(/^\.rseat \{[^}]*\}/m)[0];
  assert.doesNotMatch(base, /[{;]\s*(background|color)\s*:/);
});
