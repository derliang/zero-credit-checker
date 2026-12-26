// 扣除清單（使用者 2026-12-23）：單筆指定實際上課扣不扣、始業式休業式兩列、刪除可復原、重匯保留。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, entryImpact, isDeducted, weeklyBreakdown } from '../src/index.js';
import { crossCheck } from '../src/crosscheck.js';
import { compute, emptyData, engineInput, newClass, normalizeData, DATA_VERSION } from '../app/model.js';
import { applyCalendarImport } from '../app/school.js';
import {
  listEntries, saveEntry, deleteEntry, listTrash, restoreEntry, setActual, ceremonyEntries,
  planActualCarry, deductsActual, isPinned, adoptEntry,
} from '../app/calendar-list.js';
import { serialize, unwrap } from '../app/storage.js';
import { baseInput, subjectOf, studentSubject, T } from './fixtures.js';
import { rng, randomCase } from './helpers/random-case.js';

// 學分制、啟用預設始業式／休業式。學期 09/07～10/30 共 8 週；數學 3 學分（週一 1、2 節，週三第 3 節）
const input = (o = {}) => {
  const b = baseInput();
  delete b.totalBasis;
  delete b.ceremonies;
  return { ...b, ...o };
};
const EXAM = { date: '2026-10-14', type: 'exam', label: '期中考', source: 'ics:x:2026-10-14' };   // 週三：數學 1 節
const MOCK = { date: '2026-10-19', type: 'mock', label: '模擬考', source: 'ics:m:2026-10-19' };   // 週一：數學 2 節
const HOLIDAY = { date: '2026-09-28', type: 'holiday', label: '虛構紀念日', source: 'ics:h:2026-09-28' }; // 週一：數學 2 節
const leave = (date, period, type = '曠課') => ({ id: `${date}#${period}`, studentId: 's1', date, period, type });
const math = (r) => subjectOf(r, '數學').totals;
const agree = (i) => {
  const r = computeClass(i);
  const c = crossCheck(i, r);
  assert.equal(c.skipped, null);
  assert.deepEqual(c.mismatches, []);
  return r;
};

test('一筆指定「不扣」：只有實際上課節數變多、那幾節缺課改為計入；應上、表定不變', () => {
  const absences = [leave('2026-10-14', 3), leave('2026-10-19', 1)];
  const all = agree(input({ dayMarks: [EXAM, MOCK], absences }));
  const off = agree(input({ dayMarks: [EXAM, { ...MOCK, actual: false }], absences }));
  // 3×8＝24；到校都算扣考試 1＝23；只算授課扣始業式 2、考試 1、模擬考 2
  assert.deepEqual(math(all), { loose: 24, broad: 23, narrow: 19 });
  assert.deepEqual(math(off), { loose: 24, broad: 23, narrow: 21 });
  assert.equal(studentSubject(all, '數學').modes.narrow.noExclusion.numerator, 0);
  assert.equal(studentSubject(off, '數學').modes.narrow.noExclusion.numerator, 1);
  assert.equal(studentSubject(off, '數學').modes.broad.noExclusion.numerator, 1);   // 考試節的缺席不算
  assert.deepEqual(subjectOf(off, '數學').deductedByType.narrow, { opening: 2, exam: 1 });
  // 週次表合計和判定用的總節數、分子一致
  const wb = weeklyBreakdown(off, 's1', '數學', 'narrow');
  assert.equal(wb.totalSessions, 21);
  assert.equal(wb.totalCounted, 1);
});

test('整類不扣（模擬考不勾）但某一次指定要扣；依類別歸類，沒有 undefined', () => {
  const modeRules = { narrow: ['holiday', 'typhoon', 'opening', 'closing', 'exam'] };
  const second = { ...MOCK, date: '2026-10-05', source: 'ics:m2:2026-10-05' };
  const r = agree(input({ modeRules, dayMarks: [EXAM, MOCK, { ...second, actual: true }] }));
  assert.equal(math(r).narrow, 19);   // 24 − 始業式2 − 期中考1 − 指定的那次模擬考2
  assert.deepEqual(subjectOf(r, '數學').deductedByType.narrow, { opening: 2, exam: 1, mock: 2 });
  assert.equal(isDeducted({ type: 'mock', actual: true }, 'broad', { broad: [] }), true, '到校都算也照單筆指定');
  assert.equal(isDeducted({ type: 'mock', actual: true }, 'loose', { loose: [] }), false, '照學分算不扣任何日子');
});

test('同一節被兩筆扣到只算一次；關掉一筆，另一筆仍扣', () => {
  const activity = { date: '2026-10-14', periods: [3], kind: 'activity', label: '演講', source: 'ics:v:2026-10-14' };
  const rules = input().modeRules ?? { narrow: ['holiday', 'typhoon', 'opening', 'closing', 'exam', 'mock', 'activity'] };
  const entry = (m) => ({ date: m.date, endDate: m.date, periods: m.periods ?? null, type: m.type ?? m.kind, label: m.label, source: m.source });
  const both = agree(input({ dayMarks: [EXAM], periodMarks: [activity] }));
  assert.equal(math(both).narrow, 21);
  const s = subjectOf(both, '數學');
  assert.equal(entryImpact(s, entry(EXAM), rules).deducted.length, 1);
  assert.equal(entryImpact(s, entry(activity), rules).covered.length, 1);
  const off = agree(input({ dayMarks: [{ ...EXAM, actual: false }], periodMarks: [activity] }));
  assert.equal(math(off).narrow, 21);
  const t = subjectOf(off, '數學');
  assert.equal(entryImpact(t, entry(EXAM), rules).covered.length, 1);
  assert.equal(entryImpact(t, entry(activity), rules).deducted.length, 1);
  const none = agree(input({ dayMarks: [{ ...EXAM, actual: false }], periodMarks: [{ ...activity, actual: false }] }));
  assert.equal(math(none).narrow, 22);
  assert.equal(entryImpact(subjectOf(none, '數學'), entry(EXAM), rules).free.length, 1);
});

test('放假日指定列為上課：只算授課、到校都算都算進去，照學分算不變（跟著正式算法）', () => {
  const r = agree(input({ dayMarks: [{ ...HOLIDAY, actual: false }] }));
  assert.deepEqual([math(r).narrow, math(r).broad, math(r).loose], [22, 24, 24]);
  const pinned = agree(input({ dayMarks: [{ ...EXAM, actual: false }] }));
  assert.ok(math(pinned).narrow <= math(pinned).broad);
});

test('始業式、休業式：可切開關、改日期節次、停用；第二套算法一致', () => {
  const run = (ceremonies) => agree(input({ ceremonies }));
  assert.equal(math(run({})).narrow, 22);
  const off = run({ opening: { actual: false, actualAt: '2026-12-23' } });
  assert.deepEqual([math(off).narrow, math(off).broad], [24, 24]);
  assert.equal(off.meta.ceremonies[0].actual, false);
  assert.ok(!off.anomalies.some((x) => x.code === 'mark_actual_not_nested'), '到校都算本來就不扣始業式');
  assert.equal(math(run({ opening: false })).narrow, 24);
  assert.equal(math(run({ opening: { periods: [1] } })).narrow, 23);
  assert.equal(math(run({ opening: { periods: [] } })).narrow, 22, '整天');
  assert.equal(math(run({ opening: { date: '2026-09-14' } })).narrow, 22);
  assert.equal(math(run({ opening: { date: '2026-09-14' } })).broad, 24);
  // 休業式 10/30（五）第 6 節雙週音樂：改成只扣第 5 節後，那節音樂回來
  assert.equal(subjectOf(run({}), '音樂').totals.narrow, 3);
  assert.equal(subjectOf(run({}), '音樂').totals.broad, 4);
  assert.equal(subjectOf(run({ closing: { periods: [5] } }), '音樂').totals.narrow, 4);
  assert.equal(subjectOf(run({ closing: { actual: false } }), '音樂').totals.narrow, 4);
});

test('週末補課：有任何一筆要扣時才把補課節數加回，兩套算法一致', () => {
  const extra = {
    ceremonies: { opening: false, closing: false },
    modeRules: { narrow: [], broad: [], loose: [] },
    dayMarks: [{ date: '2026-10-17', type: 'makeup', followWeekday: 1 }],
  };
  assert.equal(math(agree(input(extra))).narrow, 24);
  const forced = agree(input({ ...extra, dayMarks: [...extra.dayMarks, { ...EXAM, actual: true }] }));
  assert.equal(math(forced).narrow, 24 - 1 + 2);
  assert.equal(math(forced).broad, 24 - 1 + 2);
  assert.equal(math(forced).loose, 24);
});

test('隨機 1500 組單筆指定與始業式休業式調整：引擎和第二套算法完全一致', () => {
  const R = rng(20261223);
  let changed = 0;
  for (let n = 0; n < 1500; n++) {
    const c = randomCase(R);
    const pin = (m) => (R.next() < 0.4 ? { ...m, actual: R.next() < 0.5 } : m);
    const marked = { ...c, dayMarks: c.dayMarks.map(pin), periodMarks: c.periodMarks.map(pin) };
    const cfg = () => {
      const x = R.next();
      if (x < 0.15) return false;
      return {
        ...(R.next() < 0.3 ? { periods: R.next() < 0.3 ? [] : [1, 2, 3, 4, 5, 6, 7].filter(() => R.next() < 0.4) } : {}),
        ...(R.next() < 0.2 ? { date: c.semester.startDate } : {}),
        ...(R.next() < 0.4 ? { actual: R.next() < 0.5 } : {}),
      };
    };
    if (R.next() < 0.6) marked.ceremonies = { opening: cfg(), closing: cfg() };
    if (R.next() < 0.1) marked.modeRules = { narrow: [], broad: [], loose: [] };
    const r = computeClass(marked);
    const x = crossCheck(marked, r);
    assert.deepEqual(x.mismatches.slice(0, 2), [], `第 ${n} 組`);
    const plain = computeClass(c);
    if (r.subjects.some((s) => s.totals.narrow !== plain.subjects.find((p) => p.subject === s.subject)?.totals.narrow)) changed++;
  }
  assert.ok(changed > 300, `單筆指定要真的有影響到夠多組：${changed}`);
});

// ---------------- 網頁端資料 ----------------
const ics = (over = {}) => ({
  dayMarks: [
    { date: '2026-10-14', endDate: '2026-10-15', type: 'exam', label: '第一次期中考', source: 'ics:x:2026-10-14', accepted: true },
    { date: '2026-10-19', type: 'mock', label: '模擬考', source: 'ics:m:2026-10-19', accepted: true },
    { date: '2026-09-28', type: 'holiday', label: '虛構紀念日', source: 'ics:h:2026-09-28', accepted: true },
  ],
  periodMarks: [],
  ...over,
});
const moveExam = (cal, date, end) => ({ ...cal, dayMarks: cal.dayMarks.map((m) => (m.label === '第一次期中考' ? { ...m, date, endDate: end, source: `ics:x:${date}` } : m)) });
const make = () => {
  const d = emptyData();
  // 這組測試要有「整類照扣」的模擬考（新資料預設不扣，見 mock-default.test.js）
  d.settings.modeRules = { ...d.settings.modeRules, narrow: [...d.settings.modeRules.narrow, 'mock'] };
  d.settings.officialMode = 'narrow';   // 開關與清單跟著正式算法（另一組見下方「到校都算」）
  d.semester = { startDate: '2026-09-07', endDate: '2026-10-30', label: '虛構學期' };
  const cls = newClass('高一甲班');
  cls.grade = 10;
  cls.students = [{ id: 's1', studentNo: 'T0001', seat: 1, name: '測試生甲' }];
  d.classes = [cls];
  d.currentClassId = cls.id;
  d.school.classes[cls.classKey] = { className: cls.name, grade: 1, homeroomTeacher: '', moves: [],
    timetableVersions: [{ id: 'v1', label: '課表', startDate: '2026-09-07', endDate: '2026-10-30', cells: { 1: { 1: T('數學'), 2: T('數學') }, 3: { 3: T('數學') } } }] };
  return d;
};
const withCal = (cal = ics()) => { const d = make(); applyCalendarImport(d, cal, {}); return d; };
const find = (d, label) => listEntries(d).find((e) => e.label === label);
const totals = (d) => subjectOf(compute(d, d.classes[0], Math.random()), '數學').totals;
const form = (e, extra = {}) => ({ date: e.date, endDate: e.endDate ?? '', periods: e.periods ?? [], type: e.type, label: e.label, followWeekday: e.followWeekday, grades: e.grades ?? [], classes: e.classes ?? [], ...extra });

test('舊存檔（沒有新欄位）：讀進來後輸入與結果和以前相同', () => {
  const old = JSON.parse(JSON.stringify(withCal()));
  old.dataVersion = 3;
  delete old.settings.ceremonies;
  delete old.school.calendar.trash;
  const d = normalizeData(old);
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.equal(d.settings.mockNotice, true);   // 第 5 版：模擬考改列為上課
  assert.deepEqual(d.settings.ceremonies, {});
  const i = engineInput(d, d.classes[0]);
  assert.ok(!('ceremonies' in i), '沒動過就不帶，報告指紋不變');
  assert.ok([...i.dayMarks, ...i.periodMarks].every((m) => !('actual' in m)));
  // 3×8＝24；假日 2、考試 1；只算授課再扣始業式 2（模擬考 2 節改列為上課）
  assert.deepEqual(totals(d), { loose: 24, broad: 21, narrow: 19 });
  assert.deepEqual(listTrash(d), []);
});

test('切開關：不算修改；和類別相同時回到跟類別', () => {
  const d = withCal();
  assert.ok(setActual(d, find(d, '模擬考').ref, false, { now: new Date('2026-12-23T03:00:00Z') }));
  let e = find(d, '模擬考');
  assert.deepEqual([e.actual, e.actualAt, e.edited], [false, '2026-12-23', false]);
  assert.ok(isPinned(d, e) && !deductsActual(d, e));
  assert.deepEqual(totals(d), { loose: 24, broad: 21, narrow: 19 });
  setActual(d, e.ref, true);
  e = find(d, '模擬考');
  assert.deepEqual([e.actual, isPinned(d, e)], [null, false]);
});

test('計算結果通過驗算與判定閘門（不會因單筆指定整班暫停判定）', () => {
  const d = withCal();
  d.classes[0].absences = [{ id: 'a1', studentId: 's1', date: '2026-10-19', period: 1, type: '曠課' }];
  setActual(d, find(d, '模擬考').ref, false);
  setActual(d, find(d, '虛構紀念日').ref, false);
  setActual(d, ceremonyEntries(d)[0].ref, false);
  const r = compute(d, d.classes[0], 1);
  assert.equal(r.crosscheck.ok, true);
  assert.equal(r.gate.held, 0);
  assert.equal(r.students[0].subjects[0].modes.narrow.noExclusion.numerator, 1);
});

test('修改視窗只改了開關不標修改；改了事由才算修改且保留指定', () => {
  const d = withCal();
  let e = find(d, '模擬考');
  assert.equal(saveEntry(d, e.ref, form(e, { actual: false })), null);
  e = find(d, '模擬考');
  assert.deepEqual([e.actual, e.edited, e.source], [false, false, 'ics:m:2026-10-19']);
  assert.equal(saveEntry(d, e.ref, form(e, { label: '學測模擬考' })), null);
  e = find(d, '學測模擬考');
  assert.deepEqual([e.actual, e.edited], [false, true]);
  assert.equal(saveEntry(d, e.ref, form(e, { periods: [1, 2], actual: null })), null);
  assert.equal(find(d, '學測模擬考').actual, null);
  assert.equal(saveEntry(d, null, { date: '2026-10-07', type: 'activity', label: '校外教學', periods: [3], actual: false }), null);
  assert.equal(find(d, '校外教學').actual, false);
});

test('重新匯入：同一筆的開關保留；手動、改過、刪掉的照舊', () => {
  const d = withCal();
  setActual(d, find(d, '模擬考').ref, false);
  saveEntry(d, null, { date: '2026-10-07', type: 'activity', label: '校外教學', periods: [3], actual: false });
  const h = find(d, '虛構紀念日');
  saveEntry(d, h.ref, form(h, { label: '改名紀念日', actual: false }));
  applyCalendarImport(d, ics(), {});
  assert.equal(find(d, '模擬考').actual, false);
  assert.equal(find(d, '校外教學').actual, false);
  assert.equal(find(d, '改名紀念日').actual, false);
  assert.equal(listEntries(d).length, 4);
});

test('學校改了日期：預覽列出來、預設帶到新日期，也可以選擇不帶', () => {
  const d = withCal();
  setActual(d, find(d, '第一次期中考').ref, false);
  const next = moveExam(ics(), '2026-10-21', '2026-10-22');
  const plan = planActualCarry(d, next);
  assert.deepEqual(plan.map((c) => [c.label, c.moved, c.targets.map((t) => t.date)]), [['第一次期中考', true, ['2026-10-21']]]);
  assert.equal(find(d, '第一次期中考').date, '2026-10-14', '預覽不改資料');
  const keep = normalizeData(JSON.parse(JSON.stringify(d)));
  applyCalendarImport(keep, next, {});
  assert.equal(find(keep, '第一次期中考').actual, false);
  applyCalendarImport(d, next, { dropMovedActual: [plan[0].key] });
  assert.equal(find(d, '第一次期中考').actual, null);
});

test('沒有事件代碼的行事曆用名稱認；重複事件對到多筆時不猜', () => {
  const byHash = ics({ dayMarks: [{ date: '2026-10-14', type: 'exam', label: '期中考', source: 'ics:h1a2b3c4d:2026-10-14', accepted: true }] });
  const d = withCal(byHash);
  setActual(d, find(d, '期中考').ref, false);
  applyCalendarImport(d, ics({ dayMarks: [{ date: '2026-10-21', type: 'exam', label: '期中考', source: 'ics:h99999999:2026-10-21', accepted: true }] }), {});
  assert.equal(find(d, '期中考').actual, false);

  const d2 = withCal();
  setActual(d2, find(d2, '模擬考').ref, false);
  const twice = ics({ dayMarks: ['2026-10-05', '2026-10-12'].map((date) => ({ date, type: 'mock', label: '模擬考', source: `ics:m:${date}`, accepted: true })) });
  assert.deepEqual(planActualCarry(d2, twice)[0].targets, []);
  applyCalendarImport(d2, twice, {});
  assert.ok(listEntries(d2).every((e) => e.actual === null));
});

test('逐節的多日事件整個改期：只有指定過的那一天跟著走', () => {
  const two = (a, b, start) => ics({ dayMarks: [], periodMarks: [a, b].map((date) => ({ date, periods: [1, 2], kind: 'activity', label: '營隊', source: `ics:camp:${start}`, accepted: true })) });
  const d = withCal(two('2026-10-05', '2026-10-07', '2026-10-05'));
  setActual(d, listEntries(d)[1].ref, false);
  applyCalendarImport(d, two('2026-10-19', '2026-10-21', '2026-10-19'), {});
  assert.deepEqual(listEntries(d).map((e) => [e.date, e.actual]), [['2026-10-19', null], ['2026-10-21', false]]);
});

test('待確認項目帶著指定，採用後仍在', () => {
  const d = withCal();
  setActual(d, find(d, '模擬考').ref, false);
  const unsure = ics();
  unsure.dayMarks = unsure.dayMarks.map((m) => (m.label === '模擬考' ? { ...m, accepted: false, needsReview: true, reason: '請確認' } : m));
  applyCalendarImport(d, unsure, {});
  const p = find(d, '模擬考');
  assert.equal(p.pending, true);
  adoptEntry(d, p.ref);
  assert.equal(find(d, '模擬考').actual, false);
});

test('刪除可復原：匯入、手動、單班、始業式；復原後重匯仍在', () => {
  const d = withCal();
  saveEntry(d, null, { date: '2026-10-07', type: 'holiday', label: '臨時停課', periods: [] });
  d.classes[0].periodMarks = [{ date: '2026-10-21', periods: [3], kind: 'exam', label: '小考', source: '人工標示' }];
  const before = totals(d);
  for (const label of ['模擬考', '臨時停課', '小考']) deleteEntry(d, find(d, label).ref);
  deleteEntry(d, ceremonyEntries(d)[0].ref);
  assert.deepEqual(listTrash(d).map((t) => t.label), ['模擬考', '臨時停課', '小考', '始業式']);
  assert.deepEqual(totals(d), { loose: 24, broad: 21, narrow: 21 });
  assert.equal(ceremonyEntries(d).some((e) => e.type === 'opening'), false);
  applyCalendarImport(d, ics(), {});
  assert.equal(find(d, '模擬考'), undefined, '刪掉的重匯不會回來');
  assert.equal(listTrash(d).length, 4, '重匯保留已刪除清單');
  while (listTrash(d).length) assert.equal(restoreEntry(d, 0), null);
  assert.deepEqual(totals(d), before);
  applyCalendarImport(d, ics(), {});
  assert.deepEqual(totals(d), before);
  assert.equal(listEntries(d).filter((e) => e.label === '模擬考').length, 1);
});

test('改過的匯入項目刪掉再復原：重匯不會多出原始那一筆', () => {
  const d = withCal();
  const e = find(d, '模擬考');
  saveEntry(d, e.ref, form(e, { date: '2026-10-20' }));
  deleteEntry(d, find(d, '模擬考').ref);
  assert.equal(restoreEntry(d, 0), null);
  applyCalendarImport(d, ics(), {});
  assert.deepEqual(listEntries(d).filter((x) => x.label === '模擬考').map((x) => x.date), ['2026-10-20']);
});

test('班級已刪除時，單班項目無法復原並說明', () => {
  const d = withCal();
  d.classes[0].dayMarks = [{ date: '2026-10-07', type: 'holiday', label: '單班放假', source: '人工標示' }];
  deleteEntry(d, find(d, '單班放假').ref);
  d.classes = [];
  assert.match(restoreEntry(d, 0), /班級/);
  assert.equal(listTrash(d).length, 1);
});

test('始業式、休業式兩列：修改只存和預設不同的；行事曆已有時不列', () => {
  const d = withCal();
  const [open, close] = ceremonyEntries(d);
  assert.deepEqual([open.date, open.periods, close.date, close.periods, open.actual], ['2026-09-07', [1, 2, 3], '2026-10-30', null, null]);
  assert.equal(saveEntry(d, open.ref, form(open)), null);
  assert.deepEqual(d.settings.ceremonies, {});
  assert.equal(saveEntry(d, open.ref, form(open, { periods: [1] })), null);
  assert.deepEqual(d.settings.ceremonies, { opening: { periods: [1] } });
  assert.equal(totals(d).broad, 21);
  assert.match(saveEntry(d, open.ref, form(open, { date: '2027-03-01' })), /學期/);
  setActual(d, close.ref, false);
  assert.equal(ceremonyEntries(d)[1].actual, false);
  setActual(d, close.ref, null);
  assert.ok(!('closing' in d.settings.ceremonies));
  // 改類別：自動列停用（可復原），新增一筆一般項目
  assert.equal(saveEntry(d, close.ref, form(close, { type: 'activity', label: '期末活動' })), null);
  assert.equal(d.settings.ceremonies.closing, false);
  assert.equal(find(d, '期末活動').type, 'activity');
  assert.equal(listTrash(d).at(-1).type, 'closing');
  // 行事曆或手動已有始業式 → 不再列自動
  saveEntry(d, null, { date: '2026-09-08', type: 'opening', label: '始業式', periods: [1], grades: [1] });
  assert.ok(ceremonyEntries(d).some((e) => e.type === 'opening'), '只限高一：全校清單仍列自動');
  assert.ok(!ceremonyEntries(d, d.classes[0]).some((e) => e.type === 'opening'), '高一班已有，不列');
});

test('先匯行事曆勾選再匯新檔，和直接匯新檔再勾選，結果相同；請假分兩批匯和一次匯相同', () => {
  const extra = { date: '2026-10-26', type: 'activity', label: '新增活動', source: 'ics:n:2026-10-26', accepted: true };
  const v2 = ics();
  v2.dayMarks = [...v2.dayMarks, extra];
  const leaves = [['2026-10-19', 1], ['2026-10-19', 2], ['2026-10-05', 1]].map(([date, period], i) => ({ id: `a${i}`, studentId: 's1', date, period, type: '曠課' }));
  const a = withCal();
  setActual(a, find(a, '模擬考').ref, false);
  a.classes[0].absences = leaves.slice(0, 1);
  applyCalendarImport(a, v2, {});
  a.classes[0].absences = [...a.classes[0].absences, ...leaves.slice(1)];
  const b = withCal(v2);
  setActual(b, find(b, '模擬考').ref, false);
  b.classes[0].absences = leaves;
  const essence = (d) => { const r = compute(d, d.classes[0], Math.random()); return { t: r.subjects.map((s) => s.totals), s: r.students[0].subjects.map((x) => x.modes) }; };
  assert.deepEqual(essence(a), essence(b));
});

test('備份匯出再讀回：開關、始業式設定、已刪除清單都在', () => {
  const d = withCal();
  setActual(d, find(d, '模擬考').ref, false);
  setActual(d, ceremonyEntries(d)[0].ref, false);
  deleteEntry(d, find(d, '虛構紀念日').ref);
  const back = normalizeData(unwrap(serialize(d)).data);
  assert.deepEqual(back.settings.ceremonies, d.settings.ceremonies);
  assert.equal(find(back, '模擬考').actual, false);
  assert.deepEqual(listTrash(back), listTrash(d));
  assert.deepEqual(totals(back), totals(d));
});
