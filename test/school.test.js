// Issue #9：全校每日正式課表＋彈性 0 學分檢核對象（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, timetableTable, movesTable } from './helpers/docx-builder.js';
import { computeClass } from '../src/engine.js';
import { parseTimetableDocx, parseMovesDocx, checkMovesAgainstTimetable, importCalendar } from '../src/import/index.js';
import {
  normalizeData, emptyData, newClass, compute, computeAll, engineInput, timetableOf, movesOf, marksOf,
  trackedStudents, DATA_VERSION,
} from '../app/model.js';
import {
  applyTimetableImport, applyMovesImport, applyCalendarImport, confirmPendingMove, defaultTimetableChoice,
  versionsByClass, ensureClassRecord, setScope, setTracked, fillVersionDates,
} from '../app/school.js';
import { demoData } from '../app/demo.js';
import { scopeSummary } from '../app/views/classes.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };

// ───────────── 遷移 v2 → v3 ─────────────

/** 第 2 版存檔：課表、調課、行事曆標記都在班級底下 */
function v2Data() {
  const demo = demoData();
  const sc = demo.school.classes['高一甲'];
  const cal = demo.school.calendar;
  const a = demo.classes[0];
  const cls1 = {
    id: 'c1', name: '高一甲班', grade: 10, homeroomTeacher: '導師',
    timetableVersions: sc.timetableVersions, moves: sc.moves,
    // 行事曆標記：全部（含只有甲班才有的「戶外教學」）＋一筆手動標記
    dayMarks: [...cal.dayMarks, { date: '2026-10-21', type: 'activity', label: '戶外教學', source: 'ics:only-a:2026-10-21' }, { date: '2026-11-11', type: 'holiday', label: '手動放假', source: '人工標示' }],
    periodMarks: cal.periodMarks,
    subjectSettings: a.subjectSettings, students: a.students, absences: a.absences,
  };
  const cls2 = {
    id: 'c2', name: '高一乙班', grade: 10, homeroomTeacher: '',
    timetableVersions: demo.school.classes['高一乙'].timetableVersions,
    moves: demo.school.classes['高一乙'].moves.filter((m) => !m.pending),
    dayMarks: [...cal.dayMarks], periodMarks: [...cal.periodMarks],
    subjectSettings: {}, students: demo.classes[1].students, absences: demo.classes[1].absences,
  };
  return { dataVersion: 2, semester: demo.semester, settings: demo.settings, classes: [cls1, cls2], currentClassId: 'c1' };
}

/** 第 2 版的引擎輸入（照舊版 engineInput 組法） */
function v2Input(d, c) {
  return {
    semester: { startDate: d.semester.startDate, endDate: d.semester.endDate }, weekRule: 'whole',
    timetableVersions: c.timetableVersions, moves: c.moves, dayMarks: c.dayMarks, periodMarks: c.periodMarks,
    markTypes: d.settings.markTypes, modeRules: d.settings.modeRules, subjectSettings: c.subjectSettings,
    near: d.settings.near, students: c.students, absences: c.absences,
  };
}

const essence = (r) => JSON.stringify({
  subjects: r.subjects.map((s) => [s.subject, s.totals, s.credits]),
  students: r.students.map((s) => [s.student.id, s.absentTotal, s.subjects.map((x) => [x.subject, x.verdict, x.modes])]),
  anomalies: r.anomalies.map((a) => a.message).sort(),
});

test('遷移 v2→v3：課表、調課、行事曆標記搬到全校；手動標記留班級；舊班級設為整班', () => {
  const old = v2Data();
  const d = normalizeData(structuredClone(old));
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.equal(DATA_VERSION, 6);
  assert.deepEqual(Object.keys(d.school.classes).sort(), ['高一乙', '高一甲']);
  assert.equal(d.school.classes['高一甲'].timetableVersions.length, 2);
  assert.equal(d.school.classes['高一甲'].moves.length, 5);
  const [a, b] = d.classes;
  assert.equal(a.timetableVersions, undefined);
  assert.equal(a.moves, undefined);
  assert.deepEqual([a.scope, b.scope], ['class', 'class']);
  assert.deepEqual(a.trackedStudentIds, []);
  assert.deepEqual(a.dayMarks.map((m) => m.label), ['手動放假']);
  assert.equal(a.classKey, '高一甲');
  // 兩班都有的標記：不加範圍；只有甲班有的：加上 classes
  const cal = d.school.calendar;
  assert.equal(cal.dayMarks.length, old.classes[1].dayMarks.length + 1);
  assert.equal(cal.dayMarks.find((m) => m.label === '教師節').classes, undefined);
  assert.deepEqual(cal.dayMarks.find((m) => m.label === '戶外教學').classes, ['高一甲']);
  assert.equal(marksOf(d, b).dayMarks.some((m) => m.label === '戶外教學'), false);
  assert.equal(marksOf(d, a).dayMarks.some((m) => m.label === '戶外教學'), true);
});

test('遷移 v2→v3：遷移前後計算結果相同（每一班）', () => {
  const old = v2Data();
  const d = normalizeData(structuredClone(old));
  for (const oc of old.classes) {
    const before = computeClass(v2Input(old, oc));
    const after = compute(d, d.classes.find((c) => c.id === oc.id), 1);
    assert.ok(!after.error, after.error?.message);
    assert.equal(essence(after), essence(before), `${oc.name} 結果不同`);
  }
});

test('遷移 v2→v3：同名班級合併課表版本、調課去重，並留提醒', () => {
  const old = v2Data();
  old.classes[1] = { ...old.classes[0], id: 'c9', name: '高一甲', timetableVersions: [{ ...old.classes[0].timetableVersions[0], id: 'vx' }], moves: [old.classes[0].moves[0]] };
  const d = normalizeData(old);
  assert.equal(Object.keys(d.school.classes).length, 1);
  assert.equal(d.school.classes['高一甲'].timetableVersions.length, 3);
  assert.equal(d.school.classes['高一甲'].moves.length, 5);
  assert.equal(d.school.notes.length, 1);
});

test('遷移過的存檔再讀一次不變；第 1 版存檔也能一路遷移到目前版本', () => {
  const d = normalizeData(structuredClone(v2Data()));
  const again = normalizeData(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(again.school, d.school);
  assert.deepEqual(again.classes, d.classes);
  const v1 = normalizeData({ classes: [{ id: 'x', name: '測試班', timetableVersions: [{ id: 'v', label: '課表', startDate: '2026-09-01', endDate: '2026-12-31', cells: {} }], moves: [], dayMarks: [], periodMarks: [], students: [], absences: [], subjectSettings: {} }] });
  assert.equal(v1.dataVersion, DATA_VERSION);
  assert.equal(v1.school.classes['測試'].timetableVersions.length, 1);
  assert.equal(v1.classes[0].scope, 'class');
});

// ───────────── 0 學分檢核對象 ─────────────

test('挑學生：只算被挑的人；沒被挑的人請假不影響結果；名單可只有被挑的人', () => {
  const d = demoData();
  const b = d.classes[1];
  assert.equal(b.scope, 'students');
  const r = compute(d, b, 1);
  assert.deepEqual(r.students.map((s) => s.student.id), ['b1', 'b2']);
  const input = engineInput(d, b);
  assert.ok(input.absences.every((a) => a.studentId !== 'b3'));
  // 拿掉 b3 的請假紀錄，結果完全相同
  const before = essence(r);
  b.absences = b.absences.filter((a) => a.studentId !== 'b3');
  assert.equal(essence(compute(d, b, 2)), before);
  // 名單只有被挑的兩位也能算
  const d3 = demoData();
  d3.classes[1].students = d3.classes[1].students.filter((s) => s.id !== 'b3');
  assert.equal(compute(d3, d3.classes[1], 3).students.length, 2);
});

test('整班：名單新增的學生自動被檢核；不檢核：沒有人被檢核但課表照常', () => {
  const d = demoData();
  const a = d.classes[0];
  a.students = [...a.students, { id: 'new', seat: 13, studentNo: '', name: '新同學' }];
  assert.ok(trackedStudents(a).some((s) => s.id === 'new'));
  assert.ok(compute(d, a, 9).students.some((s) => s.student.id === 'new'));
  setScope(d, a.classKey, 'none');
  assert.equal(trackedStudents(a).length, 0);
  const r = compute(d, a, 10);
  assert.equal(r.students.length, 0);
  assert.ok(r.schedule, '不檢核的班仍有實際課表');
  assert.ok(a.absences.length > 0, '請假紀錄保留');
});

test('挑學生勾選與取消；摘要文字', () => {
  const d = demoData();
  const b = d.classes[1];
  setTracked(b, 'b3', true);
  assert.deepEqual(trackedStudents(b).map((s) => s.id), ['b1', 'b2', 'b3']);
  setTracked(b, 'b1', false);
  assert.deepEqual(b.trackedStudentIds, ['b2', 'b3']);
  assert.equal(scopeSummary(demoData()), '高一甲班＋2 位學生（14 人）');
  const e = emptyData();
  assert.equal(scopeSummary(e), '尚未設定 0 學分檢核對象');
});

test('跨班總覽：合併兩班被檢核的學生，每位附班級', () => {
  const d = demoData();
  const all = computeAll(d, 1);
  assert.equal(all.students.length, 14);
  assert.deepEqual([...new Set(all.students.map((s) => s.className))], ['高一甲班', '高一乙班']);
  assert.ok(all.students.every((s) => s.classId));
  assert.ok(!all.students.some((s) => s.student.id === 'b3'));
  // 科目為聯集（美術只有甲班 11/23 起的課表有）
  assert.ok(all.subjects.some((s) => s.subject === '美術'));
  assert.ok(!all.classes.find((c) => c.cls.name === '高一乙班').result.subjects.some((s) => s.subject === '美術'));
});

// ───────────── 全校匯入（虛構 3 班 docx） ─────────────

const TITLE = (cls) => p(`一一五學年度第一學期領域課程表　${cls}　導師：王小明`);
const grid = (first) => ({
  1: { 1: first, 2: '國語文|陳二華' },
  2: { 1: '英語文|張三明', 2: '數學|林一中' },
  3: { 1: '物理|黃五德' },
  4: { 3: '英語文|張三明', 4: '地理|孫百川' },
  5: { 1: '體育|錢萬里' },
});
async function threeClasses() {
  const body = ['高一甲班', '高一乙班', '高一丙班'].map((c, i) => TITLE(c) + timetableTable(grid(['數學|林一中', '化學|何十全', '歷史|鄭八達'][i]))).join('');
  const tt = await parseTimetableDocx(docx(body), { semester: SEM });
  tt.fileName = '全校課表.docx';
  return tt;
}
function base() {
  const d = emptyData();
  d.semester = { ...SEM, label: '測試' };
  return d;
}

test('全校課表匯入：未勾選的班也存進全校；勾選的建立整班檢核；預設勾選規則', async () => {
  const tt = await threeClasses();
  assert.equal(tt.classes.length, 3);
  const d = base();
  assert.deepEqual(defaultTimetableChoice(d, tt), [], '尚無任何班級時全不勾');
  const out = applyTimetableImport(d, tt, ['高一甲'], { semester: SEM });
  assert.deepEqual(out, { added: 1, stored: 3, versions: 3, unchanged: 0 });
  assert.deepEqual(Object.keys(d.school.classes).sort(), ['高一丙', '高一乙', '高一甲'].sort());
  assert.equal(d.classes.length, 1);
  assert.equal(d.classes[0].scope, 'class');
  assert.equal(d.classes[0].grade, 10);
  assert.deepEqual(defaultTimetableChoice(d, tt), ['高一甲'], '已在檢核的班級預設勾');
  // 之後新增同名班級：自動帶入全校課表
  const c = newClass('高一乙班');
  d.classes.push(c);
  assert.equal(timetableOf(d, c).length, 1);
  assert.equal(timetableOf(d, c)[0].cells[1][1].subject, '化學');
  // 重新匯入：已是「挑學生」的班不會被改成整班
  setScope(d, '高一乙', 'students');
  applyTimetableImport(d, tt, ['高一甲', '高一乙'], { semester: SEM });
  assert.equal(d.classes.find((x) => x.classKey === '高一乙').scope, 'students');
});

test('先匯入課表、後設定學期（第 2 步在第 3 步前）：設定學期後補上課表起訖，才算得出來', async () => {
  const body = ['高一甲班', '高一乙班'].map((c) => TITLE(c) + timetableTable(grid('數學|林一中'))).join('');
  const tt = await parseTimetableDocx(docx(body));   // 匯入時還沒有學期
  const d = emptyData();
  const c = newClass('高一甲班');
  c.students = [{ id: 's1', seat: 1, name: '甲' }];
  d.classes = [c]; d.currentClassId = c.id;
  applyTimetableImport(d, tt, ['高一甲']);
  assert.ok(timetableOf(d, c).every((v) => !v.startDate), '匯入時沒有起訖');
  assert.equal(fillVersionDates(d), 0, '還沒有學期就不動');
  d.semester = { ...d.semester, ...SEM };
  assert.equal(fillVersionDates(d), 2);
  assert.deepEqual(timetableOf(d, c).map((v) => [v.startDate, v.endDate]), [[SEM.startDate, SEM.endDate]]);
  assert.equal(d.school.classes['高一乙'].timetableVersions[0].startDate, SEM.startDate, '沒檢核的班也補');
  assert.ok(!compute(d, c).error, '補完就能計算');
  assert.equal(fillVersionDates(d), 0, '已有日期就不再動');
  // 行事曆匯入帶學期日期時也會補
  const d2 = emptyData();
  applyTimetableImport(d2, tt, []);
  applyCalendarImport(d2, { dayMarks: [], periodMarks: [] }, { startDate: SEM.startDate, endDate: SEM.endDate });
  assert.equal(d2.school.classes['高一甲'].timetableVersions[0].endDate, SEM.endDate);
});

test('調課：用全校課表核對；不在檢核的班簡稱不符存成待確認、不套用；確認後才套用', async () => {
  const tt = await threeClasses();
  const d = base();
  applyTimetableImport(d, tt, ['高一甲'], { semester: SEM });
  // 9/1（二）第1節英語文、9/2（三）第1節物理
  const mv = await parseMovesDocx(docx(
    movesTable({ className: '高一甲', range: [115, 9, 1, 9, 2], rows: [['英', [9, 1, 2, 1], [9, 2, 3, 1]], ['物', [9, 2, 3, 1], [9, 1, 2, 1]]] })
    + movesTable({ className: '高一丙', range: [115, 9, 1, 9, 2], rows: [['國', [9, 1, 2, 1], [9, 2, 3, 1]], ['物', [9, 2, 3, 1], [9, 1, 2, 1]]] }),
  ));
  const check = checkMovesAgainstTimetable(mv, versionsByClass(d), SEM);
  assert.deepEqual(check.results.map((r) => r.status), ['ok', 'ok', 'mismatch', 'ok'], '其他班也能核對（不是 no_timetable）');
  const n = applyMovesImport(d, mv, check, { fileName: '調課單.docx' });
  assert.deepEqual(n, { applied: 3, pending: 1, cancelled: 0, cleaned: 0 });
  const bing = ensureClassRecord(d, '高一丙');
  assert.equal(bing.scope, 'none');
  assert.equal(movesOf(d, bing).length, 1, '待確認的不給引擎');
  assert.equal(movesOf(d, bing, { withPending: true }).length, 2);
  assert.equal(engineInput(d, bing).moves.length, 1);
  // 改成檢核並確認後才套用
  setScope(d, '高一丙', 'class');
  const pendingId = movesOf(d, bing, { withPending: true }).find((m) => m.pending).id;
  assert.ok(confirmPendingMove(d, '高一丙', pendingId));
  assert.equal(engineInput(d, bing).moves.length, 2);
  const r = compute(d, bing, 1);
  assert.ok(!r.error);
  assert.equal(r.moveLog.filter((m) => m.status === 'applied').length, 2);
});

test('行事曆：全校一份，依年級、班級套到各班；之後新增的班也帶入；本班排除不影響他班', () => {
  const ics = ['BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260831', 'DTEND;VALUE=DATE:20260901', 'SUMMARY:開學日', 'UID:e1', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270120', 'DTEND;VALUE=DATE:20270121', 'SUMMARY:休業式', 'UID:e2', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261009', 'DTEND;VALUE=DATE:20261010', 'SUMMARY:國慶日補假', 'UID:e3', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261124', 'DTEND;VALUE=DATE:20261125', 'SUMMARY:高二期中考', 'UID:e4', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261013', 'DTEND;VALUE=DATE:20261014', 'SUMMARY:戶外教學-高一甲', 'UID:e5', 'END:VEVENT',
    'END:VCALENDAR'].join('\r\n');
  const cal = importCalendar(ics, { referenceDate: '2026-12-01', classNames: ['高一甲班', '高一乙班', '高二甲班'] });
  const d = base();
  const a = newClass('高一甲班'); a.grade = 10;
  d.classes.push(a);
  const trip = cal.dayMarks.find((m) => m.label.includes('戶外教學'));
  assert.ok(trip, '行事曆判讀出戶外教學');
  applyCalendarImport(d, cal, { startDate: SEM.startDate, endDate: SEM.endDate, acceptedSources: [trip.source] });
  assert.equal(a.dayMarks.length, 0, '行事曆標記不存在班級裡');
  const labels = (c) => marksOf(d, c).dayMarks.map((m) => m.label).sort();
  assert.ok(labels(a).includes('國慶日補假'));
  assert.ok(labels(a).includes('戶外教學-高一甲'));
  assert.ok(!labels(a).includes('高二期中考'));
  const b2 = newClass('高二甲班'); b2.grade = 11;
  d.classes.push(b2);
  assert.ok(labels(b2).includes('高二期中考'), '之後新增的班也帶入（依年級）');
  assert.ok(!labels(b2).includes('戶外教學-高一甲'));
  // 甲班排除「國慶日補假」：只影響甲班
  const src = d.school.calendar.dayMarks.find((m) => m.label === '國慶日補假').source;
  a.calendarExcluded = [src];
  assert.ok(!labels(a).includes('國慶日補假'));
  assert.ok(labels(b2).includes('國慶日補假'));
});

// ───────────── 轉班提醒（2026-12-14 調度員同意：不自動轉班，只提醒） ─────────────

test('同一學號在兩班都被檢核 → 列提醒；舊班取消勾選後提醒消失；沒有學號的不比對', async () => {
  const { duplicateTracked, duplicateMessages } = await import('../app/model.js');
  const d = demoData();
  assert.deepEqual(duplicateTracked(d), []);
  // 甲班的林一帆（學號 915001）轉到乙班：乙班加入並勾選，甲班還沒取消
  const b = d.classes[1];
  b.students = [...b.students, { id: 'b9', seat: 30, studentNo: '915001', name: '林一帆' }];
  setTracked(b, 'b9', true);
  const dup = duplicateTracked(d);
  assert.equal(dup.length, 1);
  assert.equal(dup[0].studentNo, '915001');
  assert.deepEqual(dup[0].entries.map((e) => e.className), ['高一甲班', '高一乙班']);
  assert.match(duplicateMessages(d)[0], /學號 915001 在 高一甲班（林一帆）、高一乙班（林一帆） 都被檢核/);
  // 甲班改成挑學生、不勾林一帆 → 提醒消失
  const a = d.classes[0];
  a.scope = 'students';
  a.trackedStudentIds = a.students.filter((s) => s.id !== 's1').map((s) => s.id);
  assert.deepEqual(duplicateTracked(d), []);
  // 沒有學號的學生不比對
  b.students = [...b.students, { id: 'b10', seat: 31, studentNo: '', name: '無學號' }];
  a.students = [...a.students, { id: 'a10', seat: 31, studentNo: ' ', name: '無學號' }];
  setTracked(b, 'b10', true);
  a.trackedStudentIds = [...a.trackedStudentIds, 'a10'];
  assert.deepEqual(duplicateTracked(d), []);
});
