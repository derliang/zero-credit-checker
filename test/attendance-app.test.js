// 介面包 C：缺曠 .xls 接到網頁（app/attendance.js、model.js 的請假合併、報告拒出）。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, attendanceState, engineInput } from '../app/model.js';
import { subjectReport } from '../app/report.js';
import { buildSubjectReport, buildWarningSlip } from '../src/report/index.js';
import { readAttendanceFile, importSummary, applyAttendanceImport, matchStudents, mergedAttendance, classesOfFile, rememberNameEdit } from '../app/attendance.js';
import { attPreview } from '../app/views/attendance.js';
import { rosterCandidates, addRoster } from '../app/importbatch.js';
import { normalizeData } from '../app/model.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '101', clsName: '高一甲班' };
const file = (rows) => buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]);

function setup(rows) {
  const d = demoData();
  const cls = d.classes[0];
  const { imp, analysis } = readAttendanceFile(file(rows), '缺曠.xls');
  return { d, cls, imp, analysis };
}

test('對名單：學號優先，其次班級＋座號；名字不同只提醒', () => {
  const { d, analysis } = setup([
    attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: '曠' } }),
    attendanceRow({ ...A, seat: 2, no: '', name: '陳二立', date: '2026-09-07', cells: { 2: '事' } }),
    attendanceRow({ ...A, seat: 3, no: '915003', name: '別名字', date: '2026-09-07', cells: { 3: '病' } }),
    attendanceRow({ ...A, seat: 40, no: '999999', name: '名單沒有', date: '2026-09-07', cells: { 3: '曠' } }),
  ]);
  const m = matchStudents(d, analysis);
  assert.equal(m.size, 3);
  const sum = importSummary(d, analysis);
  assert.equal(sum.matched, 3);
  assert.deepEqual(sum.unmatched.map((s) => s.name), ['名單沒有']);
  assert.deepEqual(sum.nameDiffers.map((x) => [x.roster, x.file]), [['張三和', '別名字']]);
  assert.deepEqual(sum.classes.map((c) => c.name), ['高一甲班']);
  assert.equal(sum.replaces.length, 0);
});

test('匯入後：計入缺席交給每科計算；同一節手動登記以匯入檔為準', () => {
  const { d, cls, imp, analysis } = setup([
    attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-08-31', cells: { 3: '事', 8: '曠' } }),
    attendanceRow({ ...A, seat: 2, no: '915002', name: '陳二立', date: '2026-09-01', cells: { 1: '病', 2: '曠' } }),
  ]);
  const before = engineInput(d, cls).absences.length;
  applyAttendanceImport(d, imp, analysis, { id: 'att1', now: '2026-12-14T00:00:00Z' });
  const att = attendanceState(d, cls);
  assert.equal(att.pending.size, 0);
  // 計入：林一帆 8/31 第3節 事、陳二立 9/1 第2節 曠（病假不計入）；第8節曠課不計入 1/3，只送去算曠課累計（#44）
  assert.deepEqual(att.absences.map((a) => [a.studentId, a.date, String(a.period), a.type]).sort(),
    [['s1', '2026-08-31', '3', 'personal'], ['s1', '2026-08-31', '8', 'absent'], ['s2', '2026-09-01', '2', 'absent']]);
  // 範例資料 s1 在 8/31 第3節有手動「曠課」：被匯入檔取代
  assert.equal(att.skippedManual, 1);
  const input = engineInput(d, cls);
  assert.equal(input.absences.length, before - 1 + 3);
  assert.equal(input.absences.filter((a) => a.studentId === 's1' && a.date === '2026-08-31' && String(a.period) === '3').length, 1);
  const r = compute(d, cls, 7);
  assert.ok(!r.error, r.error?.message);
  assert.ok(r.attendance.reconcile.ok, JSON.stringify(r.attendance.reconcile.issues));
  assert.ok(r.students.every((s) => !s.pendingVerify));
});

test('同班再匯入累計檔：舊的那份整份被蓋掉就移除，不重複計算', () => {
  const rows = [attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: '曠' } })];
  const { d, cls, imp, analysis } = setup(rows);
  applyAttendanceImport(d, imp, analysis, { id: 'att1' });
  const again = readAttendanceFile(file([...rows, attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-08', cells: { 2: '曠' } })]), '缺曠2.xls');
  assert.equal(importSummary(d, again.analysis).replaces.length, 1);
  assert.equal(applyAttendanceImport(d, again.imp, again.analysis, { id: 'att2' }).replaced, 1);
  assert.deepEqual(d.attendance.imports.map((x) => x.id), ['att2']);
  assert.equal(attendanceState(d, cls).absences.length, 2);
});

test('只檢核挑選的學生：沒被檢核的學生不送進計算', () => {
  const { d, imp, analysis } = setup([
    attendanceRow({ cls: '102', clsName: '高一乙班', seat: 5, no: '915205', name: '何小青', date: '2026-09-07', cells: { 1: '曠' } }),
    attendanceRow({ cls: '102', clsName: '高一乙班', seat: 30, no: '915230', name: '虛構生', date: '2026-09-07', cells: { 1: '曠' } }),
  ]);
  const b = d.classes[1];
  b.students.push({ id: 'b9', seat: 30, studentNo: '915230', name: '虛構生' });
  b.trackedStudentIds = ['b1'];
  applyAttendanceImport(d, imp, analysis, { id: 'att1' });
  const att = attendanceState(d, b);
  assert.equal(att.students.length, 2, '缺曠清單列出全部對到的學生');
  assert.deepEqual(att.absences.map((a) => a.studentId), ['b1']);
});

test('驗算不一致：學生標待驗算，不送計入缺席，也不出報告', () => {
  const { d, cls, imp, analysis } = setup([
    attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: '曠' } }),
  ]);
  // 模擬兩條路徑不一致（真實情況是解析與獨立重算結果不同）
  analysis.verification.ok = false;
  applyAttendanceImport(d, imp, analysis, { id: 'attX' });
  const att = attendanceState(d, cls);
  assert.equal(att.pending.get('s1'), '缺曠驗算兩條路徑不一致');
  assert.equal(att.absences.length, 0);
  const r = compute(d, cls, 9);
  const s1 = r.students.find((s) => s.student.id === 's1');
  assert.equal(s1.pendingVerify, '缺曠驗算兩條路徑不一致');
  assert.ok(r.students.filter((s) => s.student.id !== 's1').every((s) => !s.pendingVerify));
  assert.throws(() => subjectReport(d, cls, r, 's1', s1.subjects[0].subject), /待驗算/);
});

test('存檔再開：重新解析原始格子，結果相同', () => {
  const { d, cls, imp, analysis } = setup([
    attendanceRow({ ...A, seat: 2, no: '915002', name: '陳二立', date: '2026-09-07', cells: { 1: '曠', 2: '事', 0: '曠' } }),
  ]);
  applyAttendanceImport(d, imp, analysis, { id: 'attR' });
  const reopened = JSON.parse(JSON.stringify(d));
  const a1 = attendanceState(d, cls), a2 = attendanceState(reopened, reopened.classes[0]);
  assert.deepEqual(a2.absences, a1.absences);
  assert.equal(a2.absences.length, 3);   // 計入 2 節（第1節曠、第2節事）＋第0節曠（曠課累計）
});

test('流程導覽：匯入缺曠後第 5 步顯示匯入日期；驗算不一致改為待處理', async () => {
  const { flowStatus } = await import('../app/flow.js');
  const { d, imp, analysis } = setup([
    attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: '曠' } }),
  ]);
  applyAttendanceImport(d, imp, analysis, { id: 'attF', now: '2026-12-09T08:00:00Z' });
  let leave = flowStatus(d).steps.find((s) => s.key === 'leave');
  assert.deepEqual([leave.state, leave.summary], ['done', '缺曠匯入 12/9']);
  analysis.verification.ok = false;
  leave = flowStatus(d).steps.find((s) => s.key === 'leave');
  assert.deepEqual([leave.state, leave.summary], ['attn', '缺曠驗算不一致']);
});

test('日期欄是數字（#42）：民國 1150907 讀對並計入；學期外的計入缺席不擋（整學年匯出檔），但記下日期', () => {
  const r1 = attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: '曠', 2: '曠' } });
  r1[6] = 1150907;
  const r2 = attendanceRow({ ...A, seat: 2, no: '915002', name: '陳二立', date: '2026-08-24', cells: { 1: '曠' } });   // 學期（8/31 起）外
  const { d, cls, imp, analysis } = setup([r1, r2]);
  applyAttendanceImport(d, imp, analysis, { id: 'att1' });
  const r = compute(d, cls, 42);
  assert.ok(!r.error, r.error?.message);
  const s1 = r.students.find((s) => s.student.id === 's1');
  assert.ok(!s1.pendingVerify);
  assert.deepEqual(s1.absences.filter((a) => a.date === '2026-09-07' && a.source === '缺曠匯入').map((a) => a.status), ['counted', 'counted']);
  assert.equal(r.attendance.reconcile.ok, true);
  assert.deepEqual(r.attendance.reconcile.notices.map((i) => i.code), ['outside_semester']);
  const s2 = r.students.find((s) => s.student.id === 's2');
  assert.ok(!s2.pendingVerify);
  assert.ok(s2.anomalies.some((a) => a.code === 'absence_outside_semester'));
});

test('曠課累計（#44）：曠課＋缺，第 0～7 節算、第 8、9 節輔導課不算（2026-12-15 定案）；計入 1/3 不變', () => {
  const { d, cls, imp, analysis } = setup([
    attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 0: '曠', 3: '缺', 4: '曠', 8: '曠', 9: '曠' } }),
  ]);
  d.classes[0].absences = (d.classes[0].absences ?? []).filter((a) => a.studentId !== 's1');
  const before = compute(d, cls, 440).students.find((s) => s.student.id === 's1');
  assert.equal(before.absentTotal, 0);
  const countedBefore = before.subjects.reduce((n, s) => n + s.countedAbsenceIds.length, 0);
  applyAttendanceImport(d, imp, analysis, { id: 'att44' });
  const st = compute(d, cls, 441).students.find((s) => s.student.id === 's1');
  assert.ok(!st.pendingVerify, st.pendingVerify);
  assert.equal(st.absentTotal, 3);   // 第 0、4 節曠＋第 3 節缺；第 8、9 節不算
  // 計入 1/3 只有第 3、4 節
  assert.equal(st.subjects.reduce((n, s) => n + s.countedAbsenceIds.length, 0) - countedBefore, 2);
  assert.deepEqual(st.absences.filter((a) => a.source === '缺曠匯入' && a.status !== 'counted').map((a) => [a.period, a.status]),
    [['0', 'non_counted_period'], ['8', 'non_counted_period'], ['9', 'non_counted_period']]);
});

test('班名（#45）：「高一1」先找完全相同的班，不會因為「高一10」「高一11」開頭相同而對不到；開頭比對後面不能接數字', () => {
  const mk = (id, name) => ({ id, name, classKey: name, students: [{ id: `${id}-5`, seat: 5, name: `${name}虛構生` }] });
  const data = { classes: [mk('c1', '高一1'), mk('c10', '高一10'), mk('c11', '高一11'), mk('c2', '高一2班')], attendance: { imports: [] } };
  const one = (clsName, no = '') => readAttendanceFile(buildXls([{ name: 's', rows: [ATTENDANCE_HEADER,
    attendanceRow({ cls: '', clsName, seat: 5, no, name: '虛構生', date: '2026-09-07', cells: { 1: '曠' } })] }]), 'x.xls');
  // 沒有學號：班級＋座號
  let { imp, analysis } = one('高一1');
  assert.deepEqual([...matchStudents(data, analysis).values()].map((v) => v.student.id), ['c1-5']);
  applyAttendanceImport(data, imp, analysis, { id: 'a1' });
  assert.deepEqual([...mergedAttendance(data).sources[0].who.values()], [{ sid: 'c1-5', ownerClass: 'c1', coverClass: 'c1' }]);
  // 開頭比對：「高一2」對到「高一2班」；「高一1」不會對到「高一10」
  assert.deepEqual(classesOfFile(data.classes, { className: '高一2' }).map((c) => c.id), ['c2']);
  assert.deepEqual(classesOfFile([mk('c10', '高一10')], { className: '高一1' }), []);
});

test('手動登記落在缺曠檔涵蓋的日期、缺曠檔卻沒有這一節：以缺曠檔為準，列出但不計入（報告問題 5）', () => {
  const { d, cls, imp, analysis } = setup([
    attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: '曠' } }),
    attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-11', cells: {} }),
  ]);
  cls.absences = [
    { id: 'm-in', studentId: 's1', date: '2026-09-09', period: 2, type: '曠課' },    // 檔案涵蓋 9/7～9/11，檔裡沒有 → 以檔為準
    { id: 'm-out', studentId: 's1', date: '2026-09-21', period: 2, type: '曠課' },   // 檔案沒涵蓋 → 照常計入
    { id: 'm-other', studentId: 's2', date: '2026-09-09', period: 2, type: '曠課' }, // 陳二立不在檔裡：範圍看班級，一樣以檔為準（使用者 2026-12-25 裁示，報告 B8）
  ];
  applyAttendanceImport(d, imp, analysis, { id: 'att5' });
  const att = attendanceState(d, cls);
  assert.equal(att.supersededManual, 2);
  const input = engineInput(d, cls);
  assert.deepEqual(input.absences.filter((a) => a.superseded).map((a) => a.id), ['m-in', 'm-other']);
  const r = compute(d, cls, 501);
  assert.ok(!r.error, r.error?.message);
  const s1 = r.students.find((s) => s.student.id === 's1');
  const rec = s1.absences.find((a) => a.id === 'm-in');
  assert.equal(rec.status, 'superseded');
  assert.ok(s1.subjects.every((s) => !s.countedAbsenceIds.includes('m-in')));
  assert.ok(s1.anomalies.some((w) => w.code === 'absence_superseded_by_import'), JSON.stringify(s1.anomalies.map((w) => w.code)));
  assert.equal(s1.absences.find((a) => a.id === 'm-out').status, 'counted');
  assert.equal(r.students.find((s) => s.student.id === 's2').absences.find((a) => a.id === 'm-other').status, 'superseded');
  assert.equal(s1.absentTotal, 2);   // 9/7 第 1 節（檔）＋ 9/21 第 2 節（手動）；9/9 那筆不算
});

test('重大變故（報告問題 2）：缺曠檔的事假可以標重大變故；被取代的手動事假上的標記會帶過去；可以取消', async () => {
  const { toggleImportedMajor } = await import('../app/model.js');
  const { d, cls, imp, analysis } = setup([
    attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells: { 1: '事', 2: '事' } }),
  ]);
  cls.absences = [{ id: 'm-major', studentId: 's1', date: '2026-09-07', period: 2, type: '事假', majorEvent: true }];
  applyAttendanceImport(d, imp, analysis, { id: 'att2x' });
  const majorOf = () => engineInput(d, cls).absences.filter((a) => a.studentId === 's1' && a.date === '2026-09-07')
    .map((a) => [String(a.period), !!a.majorEvent]).sort();
  // 第 2 節：手動那筆被檔取代，重大變故帶到檔裡那筆
  assert.deepEqual(majorOf(), [['1', false], ['2', true]]);
  toggleImportedMajor(cls, 's1', '2026-09-07', 1);
  assert.deepEqual(majorOf(), [['1', true], ['2', true]]);
  const st = compute(d, cls, 502).students.find((s) => s.student.id === 's1');
  // 計算結果也帶著重大變故（科目設定「重大變故事假不計入」時就排除）
  assert.ok(st.absences.filter((a) => a.date === '2026-09-07').every((a) => a.majorEvent));
  // 取消：第 2 節手動事假上的標記一併取消
  toggleImportedMajor(cls, 's1', '2026-09-07', 2);
  toggleImportedMajor(cls, 's1', '2026-09-07', 1);
  assert.deepEqual(majorOf(), [['1', false], ['2', false]]);
  assert.equal(cls.absences[0].majorEvent, false);
});

test('#130：病假、公假、遲到列在證據報告與預警單，不影響缺課數字、曠課累計與核對', () => {
  const rows = (cells) => [attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells })];
  const run = (cells) => {
    const { d, cls, imp, analysis } = setup(rows(cells));
    cls.absences = [];   // 示範資料的手動登記會和匯入檔互相取代，這裡只看匯入
    applyAttendanceImport(d, imp, analysis);
    const result = compute(d, cls, Symbol('rev'));
    const st = result.students.find((s) => s.student.studentNo === '915001');
    return { d, cls, result, st };
  };
  const base = run({ 1: '曠' });
  const full = run({ 1: '曠', 2: '病', 3: '公', 4: '遲', 9: '自' });
  assert.deepEqual(full.st.otherRecords.map((r) => r.typeLabel), ['病假', '公假', '遲到', '自']);
  const slots = (x) => x.st.absences.map((a) => `${a.date}#${a.period} ${a.type} ${a.status}`);
  assert.deepEqual(slots(full), slots(base));
  assert.equal(full.st.absentTotal, base.st.absentTotal);
  assert.deepEqual(full.st.subjects, base.st.subjects);
  assert.equal(full.result.attendance.reconcile.ok, true);

  const slip = buildWarningSlip(full.result, { studentId: full.st.student.id, skipHeld: true });
  for (const t of ['病假 1 節', '公假 1 節', '遲到 1 節']) assert.ok(slip.other.includes(t), slip.other);

  const subject = full.st.otherRecords.find((r) => r.typeLabel === '病假').subject;
  assert.ok(subject, '病假那一節要對得到科目');
  const model = buildSubjectReport(full.result, { studentId: full.st.student.id, subject });
  const sick = model.absences.find((a) => a.typeLabel === '病假');
  assert.equal(sick.status, 'not_counted_type');
  assert.equal(model.otherLeaveCount, model.absences.filter((a) => a.status === 'not_counted_type').length);
  assert.ok(model.otherLeaveCount >= 1);
});

test('#131：建名單時改正的姓名記住了，之後匯入、重建名單都沿用，也不再提醒姓名不同', () => {
  const rows = [attendanceRow({ cls: '999', clsName: '虛構班', seat: 1, no: '999001', name: '王錯字', date: '2026-09-07', cells: { 1: '曠' } })];
  const { d, imp, analysis } = setup(rows);
  const roster = rosterCandidates(d, [{ analysis }]);
  const [s] = roster.groups[0].students;
  addRoster(d, roster.groups, [roster.groups[0].key], { [s.nameKey]: '王正字' });
  applyAttendanceImport(d, imp, analysis);
  assert.equal(d.classes.flatMap((c) => c.students).find((x) => x.studentNo === '999001').name, '王正字');
  assert.deepEqual(d.nameFixes[s.nameKey], { from: '王錯字', to: '王正字' });
  assert.equal(importSummary(d, analysis, imp).nameDiffers.length, 0);

  // 名單拿掉這人再用同一個檔建：直接用改正過的姓名
  for (const c of d.classes) c.students = c.students.filter((x) => x.studentNo !== '999001');
  assert.equal(rosterCandidates(d, [{ analysis }]).groups[0].students[0].name, '王正字');
  // 存檔讀回後仍在
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(d))).nameFixes, d.nameFixes);
});

test('#131：在名單上改掉缺曠檔帶進來的姓名，一併記住；手打的名單改名不記', () => {
  const rows = [attendanceRow({ cls: '999', clsName: '虛構班', seat: 1, no: '999001', name: '王錯字', date: '2026-09-07', cells: { 1: '曠' } })];
  const { d, imp, analysis } = setup(rows);
  const roster = rosterCandidates(d, [{ analysis }]);
  addRoster(d, roster.groups, [roster.groups[0].key]);
  applyAttendanceImport(d, imp, analysis);
  const st = d.classes.flatMap((c) => c.students).find((x) => x.studentNo === '999001');
  rememberNameEdit(d, st, '王正字');
  assert.deepEqual(d.nameFixes['no:999001'], { from: '王錯字', to: '王正字' });
  rememberNameEdit(d, d.classes[0].students[0], '另一個名字');
  assert.equal(Object.keys(d.nameFixes).length, 1);
});

test('#131：匯入預覽勾了建名單後，可以逐字改正姓名', () => {
  const { d, analysis, imp } = setup([attendanceRow({ cls: '999', clsName: '虛構班', seat: 1, no: '999001', name: '王錯字', date: '2026-09-07', cells: { 1: '曠' } })]);
  const roster = rosterCandidates(d, [{ analysis }]);
  const item = { imp, analysis, summary: importSummary(d, analysis, imp), stale: [] };
  const out = attPreview({ data: d, ui: { impAttRoster: [roster.groups[0].key] } }, { items: [item], failed: [], roster });
  assert.match(String(out.body), /data-action="att-name" data-key="no:999001" value="王錯字"/);
});
