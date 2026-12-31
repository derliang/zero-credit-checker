// 使用者 2026-12-29／30 裁示：分子分母用同一個標準。原訂或調課後任一邊是不計節次（第 8、9、0 節、沒勾的節次、休業式下午），
// 那一堂不算授課、也不算缺席，兩種算法都套用。全部虛構資料。
//
// 學期 2026-09-07（一）～10-30（五）共 8 週。數學每週 3 節（週一第1、2節、週三第3節）＝24 節。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, weeklyBreakdown } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { buildSubjectReport } from '../src/report/model.js';
import { renderDocx } from '../src/report/index.js';
import { openZip } from '../src/import/zip.js';
import { splitByMonth, subjectView } from '../app/views/subject.js';
import { compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { studentView } from '../app/views/student.js';
import { MOVED_IN_NOTE } from '../src/wording.js';
import { demoData } from './helpers/demo-fixture.js';
import { rowEffect } from '../app/leavepaste.js';
import { attachOtherRecords } from '../app/attendance.js';
import { buildWarningSlip } from '../src/report/warning.js';
import { baseInput, baseCells, subjectOf, studentSubject } from './fixtures.js';

const MON = '2026-09-14';
const WED = '2026-09-16';
const move = (id, from, to) => ({ id, from: { date: from[0], period: from[1] }, to: { date: to[0], period: to[1] } });
const input = (o = {}) => baseInput({ totalBasis: 'credits', ...o });
const run = (o) => {
  const i = input(o);
  const r = computeClass(i);
  const check = crossCheck(i, r);
  assert.deepEqual(check.mismatches.map((m) => m.message), [], '兩套算法要一致');
  return r;
};
const math = (r) => subjectOf(r, '數學');
const movedOf = (r) => [math(r).movedOut.length, math(r).movedIn.length];

test('沒有調課：數學 24 節，沒有調出調入', () => {
  const r = run();
  assert.deepEqual(math(r).totals, { loose: 24, broad: 24 });
  assert.deepEqual(movedOf(r), [0, 0]);
});

for (const [name, period] of [['第8節', 8], ['第9節', 9], ['第0節', 0]]) {
  test(`正課調到${name}：兩種算法分母各少 1；該節缺席不進分子`, () => {
    const r = run({
      moves: [move('m1', [MON, 1], [WED, period])],
      absences: [{ id: 'a1', studentId: 's1', date: WED, period, type: '曠課' }],
    });
    assert.deepEqual(math(r).totals, { loose: 23, broad: 23 });
    assert.deepEqual(movedOf(r), [1, 0]);
    assert.equal(studentSubject(r, '數學').modes.broad.noExclusion.numerator, 0);
    assert.equal(studentSubject(r, '數學').modes.loose.noExclusion.numerator, 0);
    assert.deepEqual(math(r).movedOut[0], { week: 2, date: MON, period: '1', toDate: WED, toPeriod: String(period) });
  });
}

test('設定裡沒勾的節次（只算第1～6節）：調到第 7 節一樣扣', () => {
  const r = run({ countedPeriods: [1, 2, 3, 4, 5, 6], moves: [move('m1', [MON, 1], [WED, 7])] });
  assert.equal(math(r).totals.loose, 23);
  assert.equal(math(r).totals.broad, 23);
});

test('原定那一節本來就是假日：調到第 8 節只扣一次（不再另扣假日）', () => {
  const dayMarks = [{ date: MON, type: 'holiday', label: '虛構假日' }];
  const before = run({ dayMarks });
  assert.deepEqual(math(before).totals, { loose: 24, broad: 22 });
  const after = run({ dayMarks, moves: [move('m1', [MON, 1], [WED, 8])] });
  assert.deepEqual(math(after).totals, { loose: 23, broad: 22 });
  assert.equal(math(after).deducted.broad, 1);
});

test('調到假日的第 8 節：只扣一次（調出），不再扣假日', () => {
  const r = run({ dayMarks: [{ date: WED, type: 'holiday', label: '虛構假日' }], moves: [move('m1', [MON, 1], [WED, 8])] });
  // 週三第3節的數學本來就在假日扣 1；調出的那節只扣 1
  assert.deepEqual(math(r).totals, { loose: 23, broad: 22 });
});

test('第8節調走又調回來：分母不變', () => {
  const r = run({ moves: [{ ...move('m1', [MON, 1], [WED, 8]), issuedDate: '2026-09-08' }, { ...move('m2', [WED, 8], [MON, 1]), issuedDate: '2026-09-11' }] });
  assert.deepEqual(math(r).totals, { loose: 24, broad: 24 });
  assert.deepEqual(movedOf(r), [0, 0]);
});

test('第 1～7 節之間對調：分母不變', () => {
  const r = run({ moves: [move('m1', [MON, 1], [WED, 5]), move('m2', [MON, 2], [WED, 6])] });
  assert.deepEqual(math(r).totals, { loose: 24, broad: 24 });
  assert.deepEqual(movedOf(r), [0, 0]);
});

// 數學的課後輔導（週一 after1）調到週三第 4 節
const intoFour = () => move('m1', [MON, 'after1'], [WED, 4]);
const absentAt = (date, period, type = '曠課', id = 'a1') => ({ id, studentId: 's1', date, period, type });
const rec = (r, id = 'a1') => r.students[0].absences.find((a) => a.id === id);

for (const totalBasis of ['credits', 'slots']) {
  test(`不計節次的課調進第 1～7 節：分母不加、缺課不進分子（${totalBasis === 'slots' ? '逐節計數' : '學分×週數'}）`, () => {
    const plain = run({ totalBasis });
    const r = run({ totalBasis, moves: [intoFour()], absences: [absentAt(WED, 4)] });
    assert.deepEqual(math(r).totals, math(plain).totals);
    assert.deepEqual(movedOf(r), [0, 1]);
    for (const mode of ['broad', 'loose']) assert.equal(studentSubject(r, '數學').modes[mode].noExclusion.numerator, 0);
    assert.equal(rec(r).status, 'moved_non_counted');
    assert.deepEqual(rec(r).movedFrom, { date: MON, period: 'after1' });
    // 分子分母不算，但曠課仍進第 26 條的曠課累計（#313），事曠累計跟著（事假 0 節）
    assert.equal(r.students[0].absentTotal, 1);
    assert.equal(r.students[0].leaveAbsentTotal, 1);
    assert.ok(!math(r).sessions.some((x) => x.date === WED && x.period === '4'));
  });
}

test('原訂第 8 節的課調進第 3 節：一樣不算；中間多調一次也不算', () => {
  const cells = baseCells();
  cells[2][8] = { subject: '數學', teacher: '張老師' };
  const versions = [{ id: 'v1', startDate: '2026-09-07', endDate: '2026-10-30', cells }];
  const r = run({
    timetableVersions: versions, subjectSettings: { 數學: { credits: 3 } },
    moves: [{ ...move('m1', ['2026-09-15', 8], [WED, 2]), issuedDate: '2026-09-08' }, { ...move('m2', [WED, 2], [WED, 5]), issuedDate: '2026-09-11' }],
    absences: [absentAt(WED, 5)],
  });
  assert.equal(math(r).totals.loose, 24);
  assert.equal(rec(r).status, 'moved_non_counted');
  assert.deepEqual(rec(r).movedFrom, { date: '2026-09-15', period: '8' });
});

test('第 3 節和第 8 節對調：兩堂都不算', () => {
  const cells = baseCells();
  cells[2][8] = { subject: '英文', teacher: '陳老師' };
  const versions = [{ id: 'v1', startDate: '2026-09-07', endDate: '2026-10-30', cells }];
  const TUE = '2026-09-15';
  const o = { timetableVersions: versions, subjectSettings: { 數學: { credits: 3 }, 英文: { credits: 2 } } };
  const plain = run(o);
  const r = run({
    ...o, moves: [move('m1', [WED, 3], [TUE, 8]), move('m2', [TUE, 8], [WED, 3])],
    absences: [absentAt(WED, 3), absentAt(TUE, 8, '曠課', 'a2')],
  });
  assert.equal(math(r).totals.loose, math(plain).totals.loose - 1);
  assert.equal(math(r).totals.broad, math(plain).totals.broad - 1);
  assert.deepEqual(subjectOf(r, '英文').totals, subjectOf(plain, '英文').totals);
  for (const name of ['數學', '英文']) assert.equal(studentSubject(r, name).modes.loose.noExclusion.numerator, 0);
  assert.equal(rec(r, 'a1').status, 'moved_non_counted');
  assert.equal(rec(r, 'a2').status, 'non_counted_period');
});

test('無學分的課從不計節次調進來：第26條的修習節數也不算', () => {
  const cells = baseCells();
  cells[2][8] = { subject: '自主學習', teacher: '導師甲' };
  const versions = [{ id: 'v1', startDate: '2026-09-07', endDate: '2026-10-30', cells }];
  const o = { timetableVersions: versions };
  const plain = run(o);
  const r = run({ ...o, moves: [move('m1', ['2026-09-15', 8], [WED, 5])] });
  assert.equal(r.enrolled.total, plain.enrolled.total);
  assert.ok(!r.enrolled.slots.has(`${WED}#5`));
});

test('轉入學生：有調進來的不計節次課，扣除量不受影響', () => {
  const students = [{ id: 's1', studentNo: 'T0001', seat: 1, name: '測試生甲', enrolledFrom: '2026-09-21' }];
  const r = run({ students, moves: [intoFour()] });
  assert.equal(studentSubject(r, '數學').totals.loose, 18);
});

test('逐週表、報表、登記畫面：看得出為什麼不計', () => {
  const i = input({ moves: [intoFour()], absences: [absentAt(WED, 4)] });
  const r = computeClass(i);
  const w2 = weeklyBreakdown(r, 's1', '數學', 'broad').rows.find((x) => x.week === 2);
  assert.deepEqual([w2.allotted, w2.sessions, w2.counted], [3, 3, 0]);
  assert.deepEqual(w2.absences.map((a) => [a.id, a.countsTowardThird]), [['a1', false]]);
  const model = buildSubjectReport(r, { studentId: 's1', subject: '數學', input: i });
  assert.ok(model.checksOk, JSON.stringify(model.checks));
  assert.equal(model.absences[0].week, 2);
  assert.match(model.absences[0].explainText, /不算授課、也不算缺課.*9\/14.*after1/);
  assert.doesNotMatch(model.totalsDetail[0].formula, /調入/);
  assert.match(model.movedNotes.join(), /不計節次調入.*不算/);
  const effect = rowEffect({ date: WED, period: 4, subject: '數學', type: 'absent' }, { result: r, mode: 'broad' });
  assert.match(effect.text, /不計節次調入/);
  assert.equal(effect.warn, true);
});

test('預警單與其他假別紀錄：分母、缺課節數和明細一致', () => {
  // 一節照常的缺課（週一第1節）＋一節調入的缺課：預警單只算前一節
  const r = computeClass(input({ moves: [intoFour()], absences: [absentAt(MON, 1), absentAt(WED, 4, '曠課', 'a2')] }));
  const slip = buildWarningSlip(r, { studentId: 's1' });
  const row = slip.subjects.find((x) => x.subject === '數學');
  assert.deepEqual([row.total, row.counted, row.left], [24, 1, 7]);
  // 病假等不送進計算的紀錄，一樣寫出是不計節次調入
  const other = computeClass(input({ moves: [intoFour()] }));
  attachOtherRecords({ others: [{ id: 'o1', studentId: 's1', date: WED, period: 4, type: 'sick', typeLabel: '病假' }] }, other);
  assert.equal(other.students[0].otherRecords[0].status, 'moved_non_counted');
});

test('無學分科目不受影響', () => {
  const r = run({ moves: [move('m1', ['2026-09-15', 3], [WED, 8])] });   // 週二第3節自主學習
  assert.equal(subjectOf(r, '自主學習'), undefined);
  assert.deepEqual(math(r).totals, { loose: 24, broad: 24 });
});

test('週末的課（週末補課）調到第 8 節：公式本來就沒有算它，不扣', () => {
  const r = run({
    dayMarks: [{ date: '2026-09-19', type: 'makeup', followWeekday: 1, label: '補課日' }],
    moves: [move('m1', ['2026-09-19', 1], ['2026-09-19', 8])],
  });
  assert.equal(math(r).totals.loose, 24);
  assert.deepEqual(movedOf(r), [0, 0]);
});

for (const [name, extra, base] of [
  ['零星週按實際上課日', { weekRule: 'partialActual' }, null],
  ['指定週數', { semester: { startDate: '2026-09-07', endDate: '2026-10-30', weekCount: 8 } }, 24],
]) {
  test(`${name}：一樣扣 1 節`, () => {
    const plain = run(extra);
    const after = run({ ...extra, moves: [move('m1', [MON, 1], [WED, 8])] });
    if (base) assert.equal(math(plain).totals.loose, base);
    assert.equal(math(after).totals.loose, math(plain).totals.loose - 1);
  });
}

test('零星週（開學週沒有那一節的課表）調出：不重複扣', () => {
  // 開學日在週三：第 1 週是零星週，週一的課不在基準裡
  const semester = { startDate: '2026-09-09', endDate: '2026-10-30' };
  const versions = [{ id: 'v1', startDate: '2026-09-09', endDate: '2026-10-30', cells: baseCells() }];
  const o = { semester, timetableVersions: versions, weekRule: 'partialActual' };
  const plain = run(o);
  const after = run({ ...o, moves: [move('m1', ['2026-09-09', 3], ['2026-09-10', 8])] });
  assert.equal(math(after).totals.loose, math(plain).totals.loose - 1);
});

test('轉入學生：整週不在校的那一週有調出，扣除量不重複', () => {
  const students = [{ id: 's1', studentNo: 'T0001', seat: 1, name: '測試生甲', enrolledFrom: '2026-09-21' }];
  const r = run({ students, moves: [move('m1', [MON, 1], [WED, 8])] });
  // 在校 6 週 × 3＝18；第 2 週（含調出）整週不在校
  assert.equal(studentSubject(r, '數學').totals.loose, 18);
  assert.equal(studentSubject(r, '數學').totals.broad, 18);
});

test('逐週表與報表：合計等於應出席節數，算式只寫調出', () => {
  const i = input({
    moves: [move('m1', [MON, 1], [WED, 8]), move('m2', ['2026-09-21', 'after1'], ['2026-09-23', 4])],
  });
  const r = computeClass(i);
  const bd = weeklyBreakdown(r, 's1', '數學', 'broad');
  assert.equal(bd.totalSessions, studentSubject(r, '數學').totals.broad);
  const w2 = bd.rows.find((x) => x.week === 2);
  assert.deepEqual([w2.allotted, w2.movedOut, w2.sessions], [3, 1, 2]);
  const w3 = bd.rows.find((x) => x.week === 3);
  assert.deepEqual([w3.allotted, w3.movedOut, w3.sessions], [3, 0, 3]);
  const model = buildSubjectReport(r, { studentId: 's1', subject: '數學', input: i });
  assert.ok(model.checksOk, JSON.stringify(model.checks));
  const t = model.totalsDetail[0];
  assert.deepEqual([t.base, t.movedOut, t.total], [24, 1, 23]);
  assert.match(t.formula, /24 − 調到不計節次 1.*＝ 23/);
});

test('照逐節計數（學分無法確定）：本來就照實數，不再加減', () => {
  const r = run({ totalBasis: 'slots', moves: [move('m1', [MON, 1], [WED, 8])] });
  assert.equal(math(r).totals.loose, 23);
  assert.deepEqual(movedOf(r), [0, 0]);
});

test('調到第 8 節不再讓「學分公式和逐節計數為什麼不同」出現', () => {
  const r = run({ moves: [move('m1', [MON, 1], [WED, 8])] });
  assert.equal(math(r).basisNote, null);
  assert.equal(math(r).totalDoubt, null);
  assert.ok(!r.anomalies.some((a) => a.code === 'total_basis_mismatch'));
});


test('跨月的週拆成兩列：原定與各月附註落在發生的那個月，合計不變', () => {
  // 9/28（一）～10/2（五）跨 9、10 月：9/30（三）第3節數學調到 10/1 第 8 節
  const r = run({ moves: [move('m1', ['2026-09-30', 3], ['2026-10-01', 8])] });
  const s = math(r);
  const w = weeklyBreakdown(r, 's1', '數學', 'loose').rows.find((x) => x.week === 4);
  const rows = splitByMonth([{ ...w, loose: w.sessions, broad: w.sessions, allotted: w.allotted, absences: [] }], s, { id: 's1' }, input().semester, { mode: 'loose', rules: r.meta.modeRules });
  assert.deepEqual(rows.map((x) => [x.month, x.allotted, x.loose, x.moved.length]), [['2026-09', 3, 2, 1], ['2026-10', 0, 0, 0]]);
});

test('說明文字不得寫回已否決的「反方向加 1」', async () => {
  const { readFile } = await import('node:fs/promises');
  const view = await readFile(new URL('../app/views/subject.js', import.meta.url), 'utf8');
  assert.ok(!view.includes('調進來的加上'));
});

// 只看原始碼有沒有寫 MOVED_IN_NOTE 抓不到「寫在單引號字串裡、沒內插」，要看實際畫出來的內容
test('單科明細畫出來的內容沒有未內插的 ${，逐週表下方印出調進來的課那句', () => {
  const data = demoData();
  const cls = data.classes[0];
  const app = { data, rev: 1, ui: { variant: 'noExclusion', selAbs: null } };
  const result = compute(data, cls, 1);
  const pages = result.students.flatMap((st) => st.subjects.map((sr) => String(subjectView(app, cls, result, st.student.id, sr.subject))));
  for (const p of pages) assert.ok(!p.includes('${'), p.match(/.{0,60}\$\{.{0,60}/)?.[0]);
  assert.ok(pages.some((p) => p.includes(`週末補課加回；${MOVED_IN_NOTE}）`)), '示範資料要有照學分算的科目');
});

test('缺課明細表 Word 週次明細也寫「曠課仍算進曠課累計」（#313）', async () => {
  const o = { moves: [intoFour()], absences: [absentAt(WED, 4)] };
  const doc = renderDocx(buildSubjectReport(run(o), { studentId: 's1', subject: '數學', input: input(o) }));
  assert.match((await (await openZip(doc)).readText('word/document.xml')).replace(/<[^>]+>/g, ''), /（不計入；曠課仍算進曠課累計）/);
});

test('曠課累計（第26條 42 節）：調進第 1～7 節的曠課、缺都算，事假不算；分子分母照舊不收（#313）', () => {
  for (const [type, total] of [['曠課', 1], ['缺', 1], ['事假', 0]]) {
    const r = run({ moves: [intoFour()], absences: [absentAt(WED, 4, type)] });
    assert.equal(r.students[0].absentTotal, total, type);
    assert.equal(r.students[0].leaveAbsentTotal, total, `${type}：事曠累計裡的曠課和曠課累計一致`);
    assert.equal(studentSubject(r, '數學').modes.broad.noExclusion.numerator, 0, type);
  }
  const report = buildSubjectReport(run({ moves: [intoFour()], absences: [absentAt(WED, 4)] }), { studentId: 's1', subject: '數學', input: input({ moves: [intoFour()], absences: [absentAt(WED, 4)] }) });
  assert.match(JSON.stringify(report), /曠課仍算進曠課累計/);
  // 原本就在第 8、9 節上的曠課照舊不算
  assert.equal(run({ moves: [move('m1', [MON, 1], [WED, 8])], absences: [absentAt(WED, 8)] }).students[0].absentTotal, 0);
});

test('曠課累計由第二套算法自己算：引擎數字不同會被抓出來', () => {
  const i = input({ moves: [intoFour()], absences: [absentAt(WED, 4)] });
  const r = computeClass(i);
  r.students[0].absentTotal = 0;
  const [m, ...rest] = crossCheck(i, r).mismatches;
  assert.equal(rest.length, 0);
  assert.deepEqual([m.kind, m.expected, m.actual, m.step], ['absentTotal', 1, 0, '曠課累計']);
});

test('學生頁缺曠紀錄收合時：不計節次調入的曠課也寫出仍算曠課累計（#313）', () => {
  const data = demoData();
  const cls = data.classes[0];
  const view = classView(data, cls);
  const base = compute(data, cls, 1);
  const first = base.students[0];
  const collapsed = (type) => {
    const one = { ...first, absences: [{ ...first.absences[0], type, status: 'moved_non_counted', counted: {}, movedFrom: { date: MON, period: '8' } }] };
    const result = { ...base, students: [one, ...base.students.slice(1)] };
    return String(studentView({ data, rev: 1, ui: { ...freshUi(), stuTab: 'leave' } }, view, result, first.student.id)).split('day-detail')[0];
  };
  assert.match(collapsed('absent'), /不算授課也不算缺課；曠課仍算進曠課累計/);
  assert.doesNotMatch(collapsed('personal'), /曠課仍算進曠課累計/);
});
