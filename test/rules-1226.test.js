// 分母規則定案（使用者 2026-12-26）：第 1～14 條與 K。全部虛構資料。
// 共同課表見 fixtures.js：學期 09/07～10/30 共 8 週；數學 3 學分（週一第 1、2 節，週三第 3 節）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, judge, electiveKind, halfDayPeriods, MODE_LABELS, DEFAULT_OFFICIAL_MODE } from '../src/index.js';
import { outsideDenominator } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { addMonths, returnDate, missingNote } from '../src/pending-leave.js';
import { enrollmentError, enrollmentText, isEnrolled } from '../src/enrollment.js';
import { emptyData, normalizeData, newClass, newSchoolClass, compute, movesConfirmed, movesSignature, DATA_VERSION } from '../app/model.js';
import { saveEntry, checkValues, gradeGroups, entriesForClass, listEntries } from '../app/calendar-list.js';
import { demoData } from './helpers/demo-fixture.js';
import { issuesFor } from '../app/issues.js';
import { overviewView } from '../app/views/overview.js';
import { freshUi } from '../app/ui.js';
import { ALL_TICKED, baseInput, subjectOf, studentSubject, codes, T } from './fixtures.js';

/** 學分×週數、不自動扣始業式休業式、用預設扣除規則 */
const input = (o = {}) => {
  const x = baseInput(o);
  delete x.totalBasis;
  if (!('modeRules' in o)) delete x.modeRules;
  return x;
};
const agree = (i) => {
  const r = computeClass(i);
  const c = crossCheck(i, r);
  assert.equal(c.skipped, null);
  assert.deepEqual(c.mismatches, []);
  return r;
};
const leave = (date, period, type = '曠課') => ({ id: `${date}#${period}`, studentId: 's1', date, period, type });
const math = (r) => studentSubject(r, '數學');
const broad = (r) => math(r).modes.broad.noExclusion;

// ───────── 第 1、2 條：名稱與正式判定預設 ─────────
test('名稱與預設：到校都算／照學分算，正式判定預設到校都算', () => {
  assert.deepEqual(MODE_LABELS, { broad: '到校都算', loose: '照學分算' });
  assert.equal(DEFAULT_OFFICIAL_MODE, 'broad');
  assert.equal(emptyData().settings.officialMode, 'broad');
});

// ───────── 第 3 條：考試逐節 ─────────
test('到校都算：期中考只扣考試節次，考完照常上課的節次照算；考試節缺席不計、考完的缺席要計', () => {
  const i = input({
    periodMarks: [{ date: '2026-10-12', periods: [1], kind: 'exam', label: '期中考', dismiss: false }],   // 週一第 1 節考試、第 2 節照常上課
    absences: [leave('2026-10-12', 1), leave('2026-10-12', 2)],
  });
  const r = agree(i);
  assert.equal(subjectOf(r, '數學').totals.broad, 23);
  assert.equal(subjectOf(r, '數學').totals.loose, 24);
  assert.equal(broad(r).numerator, 1);
  assert.deepEqual(r.students[0].absences.map((a) => [a.period, a.counted.broad]), [['1', false], ['2', true]]);
});

test('到校都算：始業式、休業式、學校活動留在分母', () => {
  const x = input({ periodMarks: [{ date: '2026-10-26', periods: [2], kind: 'activity', label: '虛構活動' }] });
  delete x.ceremonies;
  const t = subjectOf(agree(x), '數學').totals;
  assert.equal(t.broad, 24);
  assert.equal(subjectOf(agree({ ...x, modeRules: ALL_TICKED }), '數學').totals.broad, 21);   // 勾起來：始業式 2、活動 1
});

// ───────── 第 7 條：「缺」暫定與轉曠課 ─────────
test('加一個月照日曆算；沒有那一天取月底', () => {
  assert.equal(addMonths('2026-10-05', 1), '2026-11-05');
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
});

test('返校日＝連續缺席後第一個到校日；資料沒涵蓋的日子不算到校', () => {
  const absentAt = new Set(['2026-09-08#1', '2026-09-08#2']);
  const opts = { through: '2026-09-11', absentAt, schoolPeriods: (d) => (d === '2026-09-12' ? [] : ['1', '2']) };
  assert.equal(returnDate('2026-09-07', opts), '2026-09-09');
  assert.equal(returnDate('2026-09-07', { ...opts, known: (d) => d !== '2026-09-09' }), '2026-09-10');
  assert.equal(returnDate('2026-09-07', { ...opts, through: '2026-09-08' }), null);
});

const COVER = (to) => ({ s1: [{ from: '2026-09-07', to }] });

test('「缺」自返校日起超過一個月仍未請假 → 轉曠課；未滿一個月標暫定', () => {
  const absences = [leave('2026-09-07', 1, '缺')];   // 9/8 返校，10/8 前可補請假
  const early = broad(computeClass(input({ absences, attendanceCoverage: COVER('2026-10-08') })));
  assert.deepEqual([early.numerator, early.missing, early.absent, early.provisionalMissing], [1, 1, 0, 1]);
  const lateRun = computeClass(input({ absences, attendanceCoverage: COVER('2026-10-09') }));
  const late = broad(lateRun);
  assert.deepEqual([late.numerator, late.missing, late.absent, late.provisionalMissing], [1, 0, 1, 0]);
  const rec = lateRun.students[0].absences[0];
  assert.deepEqual([rec.type, rec.originalType, rec.overdue.returnDate, rec.overdue.deadline], ['absent', 'missing', '2026-09-08', '2026-10-08']);
  assert.match(missingNote(rec), /超過一個月.*轉曠課/);
});

test('學期定案時仍未滿一個月的「缺」列待補假，結果標暫定', () => {
  const r = computeClass(input({ absences: [leave('2026-10-05', 1, '缺')], attendanceCoverage: COVER('2026-10-30') }));
  const m = broad(r);
  assert.deepEqual([m.missing, m.provisionalMissing, m.awaitingLeave], [1, 1, true]);
  assert.match(missingNote(r.students[0].absences[0]), /^待補假/);
});

test('沒有匯入缺曠資料：「缺」一直是暫定', () => {
  const r = computeClass(input({ absences: [leave('2026-09-07', 1, '缺')] }));
  const m = broad(r);
  assert.deepEqual([m.missing, m.provisionalMissing, m.awaitingLeave], [1, 1, false]);
});

// ───────── 第 8 條：兩段預警 ─────────
test('提醒 1/5、預警 1/4、零分 1/3 的邊界', () => {
  const level = (n, total) => judge(n, total).level;
  assert.deepEqual([4, 5, 6, 7, 8].map((n) => level(n, 24)), ['safe', 'remind', 'near', 'near', 'reached']);
  assert.deepEqual([5, 6, 7, 8, 9, 10].map((n) => level(n, 30)), ['safe', 'remind', 'remind', 'near', 'near', 'reached']);
});

// ───────── 第 9 條：轉入、休學、復學 ─────────
const MONDAYS = ['2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12'];
const student = (extra) => [{ id: 's1', seat: 1, name: '測試生甲', ...extra }];

test('轉入生：轉入前的節次分母分子都不算', () => {
  const r = agree(input({ students: student({ enrolledFrom: '2026-10-05' }), absences: MONDAYS.map((d) => leave(d, 1)) }));
  // 第 1～4 週共 12 節拿掉
  assert.equal(broad(r).total, 12);
  assert.equal(broad(r).numerator, 2);   // 10/05、10/12
  assert.equal(math(r).removed.broad, 12);
  assert.equal(r.students[0].absences.filter((a) => a.status === 'not_enrolled').length, 4);
  assert.ok(codes(r.students[0].anomalies).includes('absence_not_enrolled'));
  assert.equal(subjectOf(r, '數學').totals.broad, 24, '全班的應出席節數不變');
});

test('休學與復學：只算在校期間；部分週只拿掉不在校那幾天的節次', () => {
  const two = agree(input({ students: student({ suspendFrom: '2026-09-14', suspendTo: '2026-09-25' }), absences: [leave('2026-09-14', 1), leave('2026-09-28', 1)] }));
  assert.equal(broad(two).total, 18);
  assert.equal(broad(two).numerator, 1);
  const day = agree(input({ students: student({ suspendFrom: '2026-09-09', suspendTo: '2026-09-09' }) }));
  assert.equal(broad(day).total, 23);
});

test('休學期間剛好有假日：不重複扣', () => {
  const r = agree(input({
    students: student({ suspendFrom: '2026-09-28', suspendTo: '2026-10-02' }),
    dayMarks: [{ date: '2026-09-28', type: 'holiday', label: '虛構假日' }],
  }));
  assert.equal(subjectOf(r, '數學').totals.broad, 22);
  assert.equal(broad(r).total, 21);   // 那一週只剩週三 1 節可拿
});

test('沒填日期＝全學期；日期填錯要擋下', () => {
  assert.equal(isEnrolled({}, '2026-09-07'), true);
  assert.equal(enrollmentText({ enrolledFrom: '2026-10-05' }), '10/5 轉入');
  assert.match(enrollmentError({ suspendFrom: '2026-10-05', suspendTo: '2026-10-01' }), /早於起日/);
  const r = computeClass(input({ students: student({ suspendFrom: '2026-10-05', suspendTo: '2026-10-01' }) }));
  assert.equal(r.students[0].anomalies.find((a) => a.code === 'enrollment_invalid').severity, 'error');
  assert.equal(broad(r).total, 24);
});

// ───────── 第 10 條：跨班選修、分組上課 ─────────
test('跨班選修、分組上課的科目照算並標記提醒', () => {
  assert.equal(electiveKind('跨班選修'), 'cross');
  assert.equal(electiveKind('多元選修'), 'cross');
  assert.equal(electiveKind('分組上課'), 'group');
  assert.equal(electiveKind('虛構甲／虛構乙'), 'group');
  assert.equal(electiveKind('數學'), null);
  const x = input();
  x.timetableVersions[0].cells[4][2] = T('多元選修', '虛構老師');
  const r = computeClass(x);
  assert.equal(subjectOf(r, '多元選修').elective, 'cross');
  assert.equal(subjectOf(r, '數學').elective, null);
});

test('多元選修、跑班課不列待處理：照課表名稱算，不請使用者核對（使用者 2026-12-28）', () => {
  const d = demoData();
  const cls = d.classes[0];
  const result = compute(d, cls, 'elective');
  const app = { data: d, rev: 1, ui: freshUi() };
  const before = issuesFor(app, cls, result).open.length;
  result.subjects[0].elective = 'cross';
  result.subjects[1].elective = 'group';
  const list = issuesFor(app, cls, result);
  assert.equal(list.open.length, before, '跑班課不多出待處理');
  assert.ok(!list.open.some((x) => /修課名單|elective/.test(`${x.id} ${x.title}`)));
  assert.ok(!String(overviewView(app, cls, result)).includes('請對照修課名單'));
});

// ───────── 第 13 條：第四道鎖 ─────────
test('計入分子的缺席一定在該模式分母內；不在的挑得出來', () => {
  const records = [{ date: '2026-10-12', period: '1' }, { date: '2026-10-12', period: '2' }];
  assert.deepEqual(outsideDenominator(records, new Set(['2026-10-12#2'])), [records[0]]);
  assert.deepEqual(outsideDenominator(records, new Set(['2026-10-12#1', '2026-10-12#2'])), []);
});

test('考試逐節＋轉入＋休學混在一起：沒有分子超出分母的錯誤，兩套算法一致', () => {
  const r = agree(input({
    students: student({ enrolledFrom: '2026-09-14', suspendFrom: '2026-10-19', suspendTo: '2026-10-23' }),
    periodMarks: [{ date: '2026-10-12', periods: [1], kind: 'exam', label: '期中考', dismiss: false }],
    absences: ['2026-09-07', '2026-09-14', '2026-10-12', '2026-10-19'].flatMap((d) => [leave(d, 1), leave(d, 2)]),
  }));
  assert.equal(broad(r).numerator, 3);   // 9/14 兩節＋10/12 第 2 節
  assert.ok(!r.students[0].anomalies.some((a) => a.code === 'numerator_outside_denominator'));
});

// ───────── 第 14 條與 K：半天停課、分年級節次 ─────────
test('上午＝第 1～4 節、下午＝第 5～7 節，上午最後一節可調整', () => {
  assert.deepEqual(halfDayPeriods(), { am: [1, 2, 3, 4], pm: [5, 6, 7] });
  assert.deepEqual(halfDayPeriods(5), { am: [1, 2, 3, 4, 5], pm: [6, 7] });
});

test('颱風停課半天：只扣停課的節次，分子分母同一把尺', () => {
  const r = agree(input({
    periodMarks: [{ date: '2026-10-12', periods: halfDayPeriods().pm, kind: 'typhoon', label: '下午停課' }],
    absences: [leave('2026-10-12', 1)],
  }));
  assert.equal(subjectOf(r, '數學').totals.broad, 24, '數學在上午，下午停課不扣');
  assert.equal(broad(r).numerator, 1);
  const am = agree(input({ periodMarks: [{ date: '2026-10-12', periods: halfDayPeriods().am, kind: 'typhoon' }], absences: [leave('2026-10-12', 1)] }));
  assert.equal(subjectOf(am, '數學').totals.broad, 22);
  assert.equal(broad(am).numerator, 0);
});

const school = () => {
  const d = emptyData();
  d.semester = { startDate: '2026-09-07', endDate: '2026-10-30', label: '虛構學期' };
  d.classes = ['高一甲班', '高二甲班', '高三甲班'].map((name, i) => {
    const c = newClass(name);
    c.grade = 10 + i;
    d.school.classes[c.classKey] = newSchoolClass(name, { grade: i + 1, timetableVersions: [] });
    return c;
  });
  return d;
};
const value = (o) => ({ date: '2026-10-07', endDate: '', type: 'activity', label: '虛構演講', followWeekday: null, periods: [], grades: [], classes: [], actual: null, ...o });

test('同一活動分年級設不同節次：各年級套到自己的節次，節次相同的併成一筆', () => {
  assert.deepEqual(gradeGroups({ 1: [2, 1], 2: [5, 6], 3: [1, 2] }), [{ grades: [1, 3], periods: [1, 2] }, { grades: [2], periods: [5, 6] }]);
  const d = school();
  assert.equal(saveEntry(d, null, value({ byGrade: { 1: [1, 2], 2: [5, 6], 3: [1, 2] } })), null);
  const periodsFor = (i) => entriesForClass(d, d.classes[i]).filter((e) => e.label === '虛構演講').map((e) => e.periods);
  assert.deepEqual([periodsFor(0), periodsFor(1), periodsFor(2)], [[[1, 2]], [[5, 6]], [[1, 2]]]);
  assert.equal(listEntries(d).length, 2);
});

test('分年級設定：某一年級整天、沒勾的年級不套用；一個都沒勾不能存', () => {
  const d = school();
  assert.equal(saveEntry(d, null, value({ byGrade: { 1: [], 2: [3] } })), null);
  const mine = (i) => entriesForClass(d, d.classes[i]).filter((e) => e.label === '虛構演講').map((e) => e.periods);
  assert.deepEqual([mine(0), mine(1), mine(2)], [[null], [[3]], []]);
  assert.match(checkValues(value({ byGrade: {} })), /至少要勾一個年級/);
});

// ───────── 第 12 條：調課單都已匯入 ─────────
test('調課單確認：調課內容或缺曠匯入有變動就要重新確認', () => {
  const d = demoData();
  assert.equal(movesConfirmed(d), true);   // 範例資料視為已確認
  const sig = movesSignature(d);
  d.school.classes['高一甲'].moves.push({ id: 'new', from: { date: '2026-12-21', period: 1 }, to: { date: '2026-12-22', period: 1 } });
  assert.notEqual(movesSignature(d), sig);
  assert.equal(movesConfirmed(d), false);
  const r = compute(d, d.classes[0], 'moves');
  const item = r.readiness.find((c) => c.code === 'moves_imported');
  assert.deepEqual([item.ok, item.blocking], [false, false]);
  assert.match(String(overviewView({ data: d, rev: 1, ui: freshUi() }, d.classes[0], r)), /data-action="moves-confirm"/);
  d.attendance = { imports: [{ id: 'x', importedAt: '2026-12-22T00:00:00Z', rows: [] }] };
  assert.notEqual(movesSignature(d), sig);
});

// ───────── 舊存檔換新預設 ─────────
const saved = (extra, dataVersion = 5) => ({ ...emptyData(), dataVersion, settings: { ...emptyData().settings, ...extra } });

test('舊存檔：到校都算的扣除項目換新預設（自訂類別保留）、正式判定改到校都算，並記下要提示', () => {
  const d = normalizeData(saved({
    markTypes: { fieldtrip: '校外教學' },
    modeRules: { broad: ['holiday', 'typhoon', 'opening', 'closing', 'fieldtrip'], loose: [] },
    officialMode: 'narrow',
  }));
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.deepEqual(d.settings.modeRules.broad, ['holiday', 'typhoon', 'exam', 'fieldtrip']);
  assert.equal(d.settings.officialMode, 'broad');
  assert.equal(d.settings.denomNotice, true);
});

test('原本選照學分算的保留；已是新版的存檔不再改', () => {
  const old = normalizeData(saved({ officialMode: 'loose' }));
  assert.equal(old.settings.officialMode, 'loose');
  const now = normalizeData(saved({ modeRules: { broad: ['holiday'], loose: [] }, officialMode: 'broad' }, DATA_VERSION));
  assert.deepEqual(now.settings.modeRules.broad, ['holiday']);
  assert.equal(now.settings.officialMode, 'broad');
  assert.equal(now.settings.denomNotice, undefined);
});

test('多元選修、跑班課：明細頁不再有「已對照名單」按鈕；達 1/3 才標「多元選修 1/3」（使用者 2026-12-28）', async () => {
  const { subjectView } = await import('../app/views/subject.js');
  const { ELECTIVE_NOTE } = await import('../src/constants.js');
  const d = demoData();
  const cls = d.classes[0];
  const result = compute(d, cls, 'elective-note');
  const app = { data: d, rev: 1, ui: freshUi() };
  const sr0 = result.students[0].subjects[0];
  result.subjects.find((x) => x.subject === sr0.subject).elective = 'cross';
  const page = () => String(subjectView(app, cls, result, result.students[0].student.id, sr0.subject));
  // 沒達：只說照課表名稱算
  sr0.hold = [];
  const setVerdict = (status) => { for (const v of Object.values(sr0.verdict)) v.status = status; };
  setVerdict('safe');
  let out = page();
  assert.ok(out.includes(ELECTIVE_NOTE));
  assert.ok(out.includes('多元選修') && !out.includes('多元選修 1/3'));
  assert.ok(!out.includes('elective-ok') && !out.includes('修課名單'));
  // 達到：寫該時段的課表名稱已達 1/3
  setVerdict('reached');
  out = page();
  assert.ok(out.includes('多元選修 1/3'));
  assert.ok(!out.includes('elective-ok'));
});
