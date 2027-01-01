// 唯一依據（使用者 2027-01-01）：四項不能定案、定案快照、手動修改紀錄。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { emptyData, compute } from '../app/model.js';
import { pendKey } from '../app/pending.js';
import { trackDecisions } from '../app/decisions.js';
import { decisionRows } from '../app/decisionlist.js';
import { readAttendanceFile } from '../app/attendance.js';
import { prepareAttendance, applyAttendanceBatch } from '../app/importbatch.js';
import { calendarGaps, finalChecks, finalFacts, finalize, unfinalize } from '../app/final.js';
import { BUILTIN_ITEMS } from '../src/fixed-events.js';
import { currentVerdicts, sourceSignature, updateVerdicts, acknowledgeVerdicts } from '../app/verdicts.js';
import { movesSignature } from '../app/model.js';
import { finalSnapshot, checkCode, shortCheck } from '../app/finalsnap.js';
import { hashText, replayProof } from '../app/proof.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

let rev = 0;   // compute 依 rev 快取，每次給新的
const factsOf = (data) => finalFacts(data, `t${++rev}`);
const failed = (data) => finalChecks(factsOf(data)).filter((x) => !x.ok);
const codes = (data) => failed(data).map((x) => x.code);

/** 範例資料整理成每一項定案條件都符合：一班、缺曠到最後一天、匯出在期限後、固定行事表不留項目 */
function ready() {
  const data = demoData();
  data.classes = [data.classes[0]];
  data.semester.endDate = '2026-12-18';   // 用過去的日期：未來的缺曠算預排，不算涵蓋到
  data.currentClassId = data.classes[0].id;
  data.classes[0].absences = [];
  const s = data.classes[0].students[0];
  const read = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, attendanceRow({ cls: '101', clsName: data.classes[0].name, seat: s.seat, no: s.studentNo ?? '915001', name: s.name, date: '2026-12-18', cells: { 1: '曠' } })] }]), '缺曠.xls');
  applyAttendanceBatch(data, prepareAttendance(data, [read]));
  data.attendance.imports[0] = { ...data.attendance.imports[0], modified: new Date(2026, 11, 31, 12).getTime() };
  data.settings.fixedItems = { removed: BUILTIN_ITEMS.map((x) => x.id).filter((id) => !['start', 'end'].includes(id)), custom: [] };
  data.school.sources = [...(data.school.sources ?? []), { kind: 'calendar', fileName: '行事曆.ics', importedAt: '2026-09-01T00:00:00Z', covers: { from: '2026-08-31', to: '2027-01-31' } }];
  data.settings.movesConfirmed = { sig: movesSignature(data), at: '2027-01-21T00:00:00Z' };
  data.operator = '承辦甲';
  updateVerdicts(data, currentVerdicts(data, 'r1'), sourceSignature(data, '2027-01-21'));
  acknowledgeVerdicts(data, currentVerdicts(data, 'r2'));
  return data;
}

test('整理好的資料可以定案', () => {
  assert.deepEqual(failed(ready()).map((x) => [x.code, x.detail]), []);
});

test('調課單套不上：不能定案，列出是哪一節；平時的結果照算', () => {
  const data = demoData();
  const slips = failed(data).find((x) => x.code === 'slips');
  assert.ok(slips.detail.some((d) => /^高一乙班：12\/\d+（.） 第 6 節/.test(d)));
  assert.ok(factsOf(data).classes.every((c) => c.blocked === ''));
});

test('有曠課但課表沒課：缺也算、事假不算；待處理按過確認就清掉', () => {
  const data = ready();
  const cls = data.classes[0];
  const id = cls.students[0].id;
  cls.absences.push({ id: 'n1', studentId: id, date: '2026-09-16', period: 7, type: 'absent' });
  cls.absences.push({ id: 'n2', studentId: id, date: '2026-09-23', period: 7, type: 'personal' });
  for (const v of data.school.classes[cls.classKey].timetableVersions) delete v.cells[3][7];   // 週三第 7 節改成沒課
  const bad = failed(data).find((x) => x.code === 'noclass');
  assert.deepEqual(bad.detail.length, 1);
  assert.match(bad.detail[0], /9\/16 第 7 節/);
  const st = compute(data, cls, `t${++rev}`).students.find((x) => x.student.id === id);
  const anomaly = st.anomalies.find((a) => a.code === 'absence_no_class');
  data.pendingDone = [{ key: pendKey({ ...anomaly, studentId: id, classId: cls.id }), action: 'ack' }];   // 和待處理頁按「確認」記的一樣
  assert.ok(!codes(data).includes('noclass'));
});

test('行事曆不齊：待確認項目、看不出日期的固定行事、沒有不上課標記的國定假日', () => {
  const data = ready();
  data.school.calendar.pending = [{ date: '2026-11-02', label: '全校活動', source: 'ics:範例-x' }];
  data.settings.fixedItems = { removed: BUILTIN_ITEMS.map((x) => x.id).filter((id) => !['start', 'end', 'h-midautumn', 'x1-mid1'].includes(id)), custom: [] };
  data.school.calendar.dayMarks = data.school.calendar.dayMarks.filter((m) => !/中秋|段考|期中/.test(m.label ?? ''));
  const bad = failed(data).find((x) => x.code === 'calendar');
  assert.ok(bad, '要列行事曆');
  assert.ok(bad.detail.some((d) => /1 筆待確認/.test(d)));
  assert.ok(bad.detail.some((d) => /中秋節 9\/25：行事曆上沒有/.test(d)));
  data.school.calendar.dayMarks.push({ date: '2026-09-25', type: 'holiday', label: '中秋節', source: 'manual' });
  assert.ok(!calendarGaps(data, factsOf(data).classes).some((d) => d.startsWith('中秋節')));
});

test('學分和課表節數差超過一成：不能定案', () => {
  const data = ready();
  const cls = data.classes[0];
  cls.subjectSettings = { ...cls.subjectSettings, 國文: { ...cls.subjectSettings?.國文, credits: 8 } };
  const bad = failed(data).find((x) => x.code === 'credits');
  assert.ok(bad, '要列學分');
  assert.match(bad.detail[0], /國文.*差超過一成/);
});

test('定案人必填；解除記下是誰', () => {
  const data = ready();
  data.operator = '  ';
  assert.deepEqual(codes(data), ['operator']);
  assert.throws(() => finalize(data, [{ code: 'x', ok: true, detail: [] }]), /定案人/);
  data.operator = '承辦甲';
  const rec = finalize(data, finalChecks(factsOf(data)), '2027-02-01T00:00:00.000Z');
  assert.equal(rec.by, '承辦甲');
  unfinalize(data, '補請假', '2027-02-02T00:00:00.000Z', '複核乙');
  assert.equal(data.finals[0].unlocked.by, '複核乙');
});

test('定案快照：全校資料、結果、定案人、檢查碼；改過就對不起來，重算一致', () => {
  const data = ready();
  const { record, dataText } = finalSnapshot(data, { now: new Date('2027-02-01T03:00:00Z'), version: 'test' });
  assert.equal(record.by, '承辦甲');
  assert.equal(record.label, '定案快照第 1 版');
  assert.equal(record.figures.length, 1);
  assert.ok(record.figures[0].rows.length > 0);
  assert.equal(record.dataHash, hashText(dataText));
  assert.equal(record.check, checkCode(record));
  assert.match(shortCheck(record.check), /^[0-9a-f]{4}( [0-9a-f]{4}){3}$/);
  assert.notEqual(checkCode({ ...record, by: '別人' }), record.check);
  assert.notEqual(checkCode({ ...record, figures: [] }), record.check);
  const again = replayProof(record, JSON.parse(dataText));
  assert.deepEqual([again.diffs, again.failed, again.sameFingerprint], [[], [], true]);
  assert.equal(emptyData().finals.length, 0);
});

// ── 手動修改紀錄 ──

const logged = (data, fn) => {
  const finish = trackDecisions(data, { manual: true });
  fn(data);
  return finish(data, '2026-11-02T00:00:00.000Z');
};

test('名單與轉入休學日期的手動修改：記誰、何時、改了什麼，不留姓名', () => {
  const data = demoData();
  data.operator = '承辦甲';
  const cls = data.classes[0];
  const s = cls.students[0];
  const added = logged(data, () => { cls.students = cls.students.map((x) => (x.id === s.id ? { ...x, name: '虛構改名', enrolledFrom: '2026-10-01' } : x)); });
  assert.equal(added.length, 1);
  assert.deepEqual([added[0].kind, added[0].act, added[0].by, added[0].at], ['student', 'change', '承辦甲', '2026-11-02T00:00:00.000Z']);
  assert.ok(!JSON.stringify(added).includes('虛構改名') && !JSON.stringify(added).includes(s.name));
  const [row] = decisionRows(data);
  assert.match(row.what, /修改名單：高一甲班 1 號 虛構改名（姓名改過、轉入日期 空白 → 10\/1）/);
  logged(data, () => { cls.students = cls.students.filter((x) => x.id !== s.id); });
  assert.match(decisionRows(data)[0].what, /名單刪除：高一甲班 1 號 （名單已移除的學生）/);
});

test('課表格子與版本的手動修改有紀錄；匯入整批換掉的不記；刪整班只記一筆', () => {
  const data = demoData();
  const cls = data.classes[0];
  const v = data.school.classes[cls.classKey].timetableVersions[0];
  const added = logged(data, () => { v.cells[1][1] = { subject: '美術', teacher: '虛構師' }; });
  assert.deepEqual(added.map((x) => [x.kind, x.act]), [['ttcell', 'change']]);
  assert.ok(!JSON.stringify(added).includes('虛構師'));
  assert.match(decisionRows(data)[0].what, /修改課表格子：高一甲班 週一第 1 節 國文 → 美術/);
  assert.equal(decisionRows(data, { classId: data.classes[1].id, classKey: data.classes[1].classKey }).length, 0);
  // 不是手動修改（匯入）：不比對名單與課表
  const finish = trackDecisions(data);
  v.cells[1][2] = { subject: '音樂', teacher: '虛構師' };
  assert.equal(finish(data).length, 0);
  const gone = logged(data, () => { data.classes = data.classes.slice(1); });
  assert.deepEqual(gone.filter((x) => x.kind === 'student' || x.kind === 'class').map((x) => x.kind), ['class']);
  assert.match(decisionRows(data)[0].what, /刪除班級：高一甲班/);
});
