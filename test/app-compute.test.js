// 重算的效能（#62）：缺曠結果共用、快取依班級分開（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, engineInput } from '../app/model.js';

test('compute 只取一次缺曠匯入結果（引擎輸入與缺曠狀態共用）', () => {
  const d = demoData();
  const att = d.attendance;
  let reads = 0;
  // 沒有匯入時 attendanceFor 只讀一次 data.attendance 就返回；另一次是比對資料有沒有變（attendanceSignature）
  Object.defineProperty(d, 'attendance', { get() { reads++; return att; }, configurable: true, enumerable: true });
  const r = compute(d, d.classes[0], 'perf-1');
  assert.ok(r && !r.error);
  assert.equal(reads, 2);
  assert.ok(r.attendance && r.attendance.pending instanceof Map);
});

test('引擎輸入不受影響：engineInput 與 compute 用的是同一份請假', () => {
  const d = demoData();
  const input = engineInput(d, d.classes[0]);
  const r = compute(d, d.classes[0], 'perf-2');
  assert.ok(input.absences.length > 0);
  assert.equal(r.attendance.skippedManual, 0);
});

test('計算快取依班級分開：換班再換回來、資料版本沒變就不重算', () => {
  const d = demoData();
  const [a, b] = d.classes;
  const ra = compute(d, a, 'perf-3');
  compute(d, b, 'perf-3');
  d.currentClassId = b.id;   // 換班不是資料變動
  assert.equal(compute(d, a, 'perf-3'), ra);
  assert.equal(compute(d, a, 'perf-4'), ra);   // 版本變了、這班用到的資料沒變：不重算
});

test('改一班只重算那一班；改共用的設定、學期、行事曆、缺曠匯入則全部重算', () => {
  const d = demoData();
  const [a, b] = d.classes;
  let rev = 0;
  const run = () => { rev++; return [compute(d, a, `iso-${rev}`), compute(d, b, `iso-${rev}`)]; };
  /** 改完後甲、乙兩班各有沒有重算 */
  const changed = (fn) => { const before = run(); fn(); const after = run(); return before.map((r, i) => r !== after[i]); };
  const sc = (c) => d.school.classes[c.classKey];

  // 只影響甲班：每一種這班自己的資料
  assert.deepEqual(changed(() => { a.absences = [...a.absences, { id: 'n1', studentId: a.students[0].id, date: '2026-09-03', period: '2', type: 'absent' }]; }), [true, false]);
  assert.deepEqual(changed(() => { a.absences.at(-1).type = 'personal'; }), [true, false], '直接改內容、沒有換掉陣列，也要重算');
  assert.deepEqual(changed(() => { a.subjectSettings = { ...a.subjectSettings, 國文: { credits: 5 } }; }), [true, false]);
  assert.deepEqual(changed(() => { a.dayMarks = [...a.dayMarks, { date: '2026-10-06', type: 'holiday', label: '虛構停課' }]; }), [true, false]);
  assert.deepEqual(changed(() => { a.students[0].seat = 99; }), [true, false]);
  assert.deepEqual(changed(() => { sc(a).timetableVersions[0].cells[1][1] = { subject: '虛構科' }; }), [true, false]);
  assert.deepEqual(changed(() => { sc(a).moves = [...sc(a).moves, { id: 'm-new', from: { date: '2026-09-07', period: '1' }, to: { date: '2026-09-08', period: '2' } }]; }), [true, false]);

  // 共用的資料：兩班都要重算
  assert.deepEqual(changed(() => { d.settings.near = { numerator: 1, denominator: 5 }; }), [true, true]);
  assert.deepEqual(changed(() => { d.semester.endDate = '2027-01-15'; }), [true, true]);
  assert.deepEqual(changed(() => { d.school.calendar.dayMarks.push({ date: '2026-10-07', type: 'holiday', label: '虛構假日' }); }), [true, true]);
  assert.deepEqual(changed(() => { d.attendance = { imports: [{ id: 'x', fileName: 'x.xls', rows: [], date1904: false }] }; }), [true, true]);
  assert.deepEqual(changed(() => {}), [false, false]);
});
