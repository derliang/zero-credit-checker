// 缺曠檔與名單的配對：學號不同不可用座號配對、名單重複、轉班後舊班名單還在、貼上名單多了班級欄（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, newClass, duplicateMessages } from '../app/model.js';
import { readAttendanceFile, importSummary, applyAttendanceImport } from '../app/attendance.js';
import { parseRoster, skipExisting } from '../app/views/classes.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const row = (seat, no, name, cells) => attendanceRow({ cls: '101', clsName: '高一甲班', seat, no, name, date: '2026-09-07', cells });
const read = (...rows) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), 'a.xls');
function base() {
  const d = demoData();
  d.attendance = { imports: [] };
  d.classes[0].absences = [];
  return d;
}
let rev = 1000;
const absent = (d, id) => compute(d, d.classes[0], ++rev).students.find((s) => s.student.id === id).absentTotal;

test('座號相同但學號不同：不配對，列在對不到', () => {
  const d = base();
  const s = d.classes[0].students[0];
  const f = read(row(s.seat, '999999', '外人甲', { 1: '曠', 2: '曠' }), row(2, d.classes[0].students[1].studentNo, d.classes[0].students[1].name, { 1: '曠' }));
  const sum = importSummary(d, f.analysis, f.imp);
  assert.equal(sum.matched, 1);
  assert.deepEqual(sum.unmatched.map((x) => x.name), ['外人甲']);
  applyAttendanceImport(d, f.imp, f.analysis);
  assert.equal(absent(d, s.id), 0);
});

test('任一邊沒有學號：仍用班級＋座號配對；前導零不影響學號比對', () => {
  const d = base();
  const s = d.classes[0].students[0];
  assert.equal(importSummary(d, read(row(s.seat, '', s.name, { 1: '曠' })).analysis).matched, 1);
  assert.equal(importSummary(d, read(row(30, `0${s.studentNo}`, s.name, { 1: '曠' })).analysis).matched, 1);
  s.studentNo = '';
  assert.equal(importSummary(d, read(row(s.seat, '915001', s.name, { 1: '曠' })).analysis).matched, 1);
});

test('名單有兩筆相同學號：缺曠不歸零，並提醒重複', () => {
  const d = base();
  const s = d.classes[0].students[0];
  const f = read(row(s.seat, s.studentNo, s.name, { 1: '曠', 2: '曠' }));
  applyAttendanceImport(d, f.imp, f.analysis);
  assert.equal(absent(d, s.id), 2);
  d.classes[0].students = [...d.classes[0].students, { ...s, id: 'dup' }];
  assert.equal(absent(d, s.id), 2);
  assert.match(duplicateMessages(d).join(), /2 筆相同學號 915001/);
});

test('同班兩筆相同學號、姓名不同又對不出來：不猜', () => {
  const d = base();
  const s = d.classes[0].students[0];
  d.classes[0].students = [...d.classes[0].students, { ...s, id: 'dup', seat: 40, name: '別人' }];
  assert.equal(importSummary(d, read(row(33, s.studentNo, '第三人', { 1: '曠' })).analysis).matched, 0);
});

test('轉班後舊班（不檢核）名單還在：依檔案寫的班級對到新班，座號不同也對得到', () => {
  const d = base();
  const s = d.classes[0].students[0];
  const old = newClass('高一乙班');
  old.scope = 'none';
  old.students = [{ id: 'old', seat: 5, studentNo: s.studentNo, name: s.name }];
  d.classes.push(old);
  const f = read(row(30, s.studentNo, s.name, { 1: '曠', 2: '曠' }));
  applyAttendanceImport(d, f.imp, f.analysis);
  assert.equal(absent(d, s.id), 2);
});

test('貼上名單：多了班級代號、班名欄也讀得對；已在名單上的學號略過', () => {
  assert.deepEqual(parseRoster('班級\t座號\t學號\t姓名\n101\t1\t915001\t林一帆\n高一甲班\t2\t915002\t陳二立'),
    [{ studentNo: '915001', seat: 1, name: '林一帆' }, { studentNo: '915002', seat: 2, name: '陳二立' }]);
  const rows = parseRoster('1 915001 林一帆\n2 915002 陳二立\n3 915002 陳二立\n4 王小虛');
  const r = skipExisting([{ studentNo: '915001' }], rows);
  assert.deepEqual([r.rows.map((x) => x.name), r.skipped], [['陳二立', '王小虛'], 2]);
});
