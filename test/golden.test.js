// 驗算機制 C：標準案例。每個案例的答案都是依評量辦法第 25 條與本專案規則「用手算出來的」，
// 寫在註解裡；計算引擎和第二套算法（src/crosscheck.js）都必須算出同樣的數字。
// 改規則時先改這裡的手算答案，再改程式。
//
// 共同資料（test/fixtures.js，虛構）：學期 2026-09-07～10-30，8 週。
// 數學每週 3 節：週一第 1、2 節、週三第 3 節 → 3 學分。預設總節數＝學分 × 週數，零星週算整週。
// 判定：(曠課＋事假＋缺) × 3 ≥ 總節數 → 已達 1/3。只算第 1～7 節。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { recompute } from '../src/crosscheck.js';
import { baseInput } from './fixtures.js';
import { demoInput } from '../examples/demo-input.js';

// 數學沒被任何標記扣到的節次（W1～W4 前段），依時間排序
const MATH = [
  ['2026-09-07', 1], ['2026-09-07', 2], ['2026-09-09', 3], ['2026-09-14', 1], ['2026-09-14', 2], ['2026-09-16', 3],
  ['2026-09-21', 1], ['2026-09-21', 2], ['2026-09-23', 3], ['2026-09-30', 3],
];
const leave = (types, extra = {}) => types.map((t, i) => ({ id: `g${i + 1}`, studentId: 's1', date: MATH[i][0], period: MATH[i][1], type: t, ...extra }));
/** 學分 × 週數（預設算法）、不自動扣始業式與休業式 */
const input = (over = {}) => { const x = baseInput(over); delete x.totalBasis; return x; };

/** 兩套算法都要等於手算答案 expected：{ mode: [分子, 總節數, 是否達標] }，variant 預設不排除重大變故 */
function check(inp, subject, expected, variant = 'noExclusion') {
  const eng = computeClass(inp);
  const sr = eng.students[0].subjects.find((s) => s.subject === subject);
  const indep = recompute(inp).students.get('s1').get(subject);
  for (const [mode, [n, total, reached]] of Object.entries(expected)) {
    const e = sr.modes[mode][variant];
    assert.deepEqual([e.numerator, e.total, e.reached], [n, total, reached], `計算引擎 ${mode}`);
    const i = indep[mode][variant];
    assert.deepEqual([i.numerator, i.total, i.reached], [n, total, reached], `第二套算法 ${mode}`);
  }
  return sr;
}

test('標準案例 1：剛好 1/3 算達標。3 學分 × 8 週＝24 節，缺 8 節：8×3＝24 ≥ 24', () => {
  check(input({ absences: leave(Array(8).fill('曠課')) }), '數學', { narrow: [8, 24, true], broad: [8, 24, true], loose: [8, 24, true] });
});

test('標準案例 2：差一節不算。缺 7 節：7×3＝21 < 24，還能再缺 floor(23/3)−7＝0 節', () => {
  const sr = check(input({ absences: leave(Array(7).fill('曠課')) }), '數學', { narrow: [7, 24, false], broad: [7, 24, false], loose: [7, 24, false] });
  assert.equal(sr.modes.narrow.noExclusion.remaining, 0);
});

test('標準案例 3：曠課、事假、缺都計入，病假不計入。6 曠＋1 事＋1 缺＝8 節達標；把缺換成病假只剩 7 節', () => {
  check(input({ absences: leave([...Array(6).fill('曠課'), '事假', '缺']) }), '數學', { narrow: [8, 24, true], broad: [8, 24, true], loose: [8, 24, true] });
  check(input({ absences: leave([...Array(6).fill('曠課'), '事假', '病假']) }), '數學', { narrow: [7, 24, false], broad: [7, 24, false], loose: [7, 24, false] });
});

test('標準案例 4：重大變故事假（經會議通過）可不計入。6 曠＋2 重大變故事假：不排除 8 節達標，排除後 6 節未達', () => {
  const absences = [...leave(Array(6).fill('曠課')), ...leave(Array(8).fill('事假'), { majorEvent: true }).slice(6)];
  const inp = input({ absences });
  check(inp, '數學', { narrow: [8, 24, true], broad: [8, 24, true], loose: [8, 24, true] });
  check(inp, '數學', { narrow: [6, 24, false], broad: [6, 24, false], loose: [6, 24, false] }, 'majorExcluded');
});

test('標準案例 5：第 0 節、課後輔導不計入。7 節第 1～7 節曠課＋週一課後輔導曠課＝仍是 7 節', () => {
  const absences = [...leave(Array(7).fill('曠課')), { id: 'x1', studentId: 's1', date: '2026-10-05', period: 'after1', type: '曠課' }, { id: 'x2', studentId: 's1', date: '2026-10-05', period: 0, type: '曠課' }];
  check(input({ absences }), '數學', { narrow: [7, 24, false], broad: [7, 24, false], loose: [7, 24, false] });
});

test('標準案例 6：三種總節數。9/28 放假（扣數學 2 節）、10/14 期中考（扣數學 1 節）、9/30 學校活動（扣數學 1 節）', () => {
  // 照學分＝3×8＝24；到校都算＝24−2（放假）−1（考試）＝21；只算授課＝21−1（活動）＝20
  // 缺 7 節：授課 7×3＝21≥20、到校 21≥21 → 已達；學分 21<24 → 未達
  const dayMarks = [{ date: '2026-09-28', type: 'holiday', label: '虛構假日' }, { date: '2026-10-14', type: 'exam', label: '期中考' }, { date: '2026-09-30', type: 'activity', label: '虛構活動' }];
  const absences = leave(Array(7).fill('曠課'));
  const sr = check(input({ dayMarks, absences }), '數學', { narrow: [7, 20, true], broad: [7, 21, true], loose: [7, 24, false] });
  // 正式判定依「到校都算」（使用者 2026-12-26 定案）
  assert.equal(sr.verdict.noExclusion.mode, 'broad');
  assert.equal(sr.verdict.noExclusion.status, 'reached');
  assert.deepEqual(sr.verdict.noExclusion.reachedModes, ['narrow', 'broad']);
});

test('標準案例 7：缺課落在被扣除的節次，只算在沒扣那節的模式。10/14 期中考當節曠課：授課與到校不算、學分算', () => {
  const dayMarks = [{ date: '2026-10-14', type: 'exam', label: '期中考' }];
  const absences = [{ id: 'e1', studentId: 's1', date: '2026-10-14', period: 3, type: '曠課' }];
  check(input({ dayMarks, absences }), '數學', { narrow: [0, 23, false], broad: [0, 23, false], loose: [1, 24, false] });
});

test('標準案例 8：調課後依實際課表對科目。9/9 第 3 節數學調到 9/10 第 2 節：9/10 第 2 節曠課算數學，9/9 第 3 節曠課對不到課', () => {
  const moves = [{ id: 'm1', from: { date: '2026-09-09', period: 3 }, to: { date: '2026-09-10', period: 2 } }];
  const absences = [
    { id: 'm-a', studentId: 's1', date: '2026-09-10', period: 2, type: '曠課' },
    { id: 'm-b', studentId: 's1', date: '2026-09-09', period: 3, type: '曠課' },
  ];
  const eng = check(input({ moves, absences }), '數學', { narrow: [1, 24, false], broad: [1, 24, false], loose: [1, 24, false] });
  assert.deepEqual(eng.countedAbsenceIds, ['m-a']);
});

test('標準案例 9：學期外的請假不算。11/2（學期結束後）曠課不計入', () => {
  const absences = [{ id: 'o1', studentId: 's1', date: '2026-11-02', period: 1, type: '曠課' }];
  check(input({ absences }), '數學', { narrow: [0, 24, false], broad: [0, 24, false], loose: [0, 24, false] });
});

test('標準案例 10：始業式第 1～3 節、休業式全日（預設）。始業式 9/7 扣數學 2 節，休業式 10/30 週五沒數學', () => {
  // 學分 24；只算授課扣始業式 2 節＝22；到校都算始業式留在分母＝24。始業式當節曠課：授課不算、到校與學分算
  const x = input({ absences: [{ id: 'c1', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' }] });
  delete x.ceremonies;
  check(x, '數學', { narrow: [0, 22, false], broad: [1, 24, false], loose: [1, 24, false] });
});

test('標準案例 11：examples/demo-input.js 的王小明（虛構）數學（手算見 1/3 判定正確性檢核報告）', () => {
  // 4 學分 × 21 週＝84（表定）
  // 假日、颱風假扣 4 節：9/25 中秋、9/28 颱風 2 節、10/9 補假
  // 考試扣 5 節：10/14 期中考、12/3 期中考 2 節、1/18、1/19 期末考
  // 到校都算＝84−4−5＝75；只算授課再扣 12/24 聖誕活動 2 節、1/21 休業式 2 節＝71
  // 分子：授課 24、到校 24（12/3 考試節的缺席兩種都不算）、學分 25 → 24×3＝72 ≥ 71 達；72 < 75、75 < 84 未達
  // 正式判定依到校都算（2026-12-26 定案）→ 未達
  // 排除重大變故事假：20／20／21 → 都未達
  const inp = structuredClone(demoInput);
  const r = computeClass(inp);
  const sr = r.students.find((s) => s.student.id === 'st01').subjects.find((s) => s.subject === '數學');
  const got = (v) => Object.fromEntries(['narrow', 'broad', 'loose'].map((m) => [m, [sr.modes[m][v].numerator, sr.modes[m][v].total, sr.modes[m][v].reached]]));
  assert.deepEqual(got('noExclusion'), { narrow: [24, 71, true], broad: [24, 75, false], loose: [25, 84, false] });
  assert.deepEqual(got('majorExcluded'), { narrow: [20, 71, false], broad: [20, 75, false], loose: [21, 84, false] });
  assert.equal(sr.verdict.noExclusion.status, 'none');
  assert.equal(sr.verdict.majorExcluded.status, 'none');
  const indep = recompute(inp).students.get('st01').get('數學');
  for (const v of ['noExclusion', 'majorExcluded']) {
    assert.deepEqual(['narrow', 'broad', 'loose'].map((m) => [indep[m][v].numerator, indep[m][v].total, indep[m][v].reached]),
      ['narrow', 'broad', 'loose'].map((m) => got(v)[m]), `第二套算法 ${v}`);
  }
});

test('標準案例 12：週六補課加回總節數（2026-12-15 定案）。9/28（一）放假，9/26（六）補上週一的課', () => {
  // 表定＝3×8＝24（不扣不加）；應上、實際＝24−2（放假）＋2（週六補課）＝24
  // 7 節曠課（其中 1 節在週六補課第 1 節）：7×3＝21 < 24 → 三種都未達
  const dayMarks = [
    { date: '2026-09-28', type: 'holiday', label: '虛構假日' },
    { date: '2026-09-26', type: 'makeup', label: '補課', followWeekday: 1 },
  ];
  const absences = [...leave(Array(6).fill('曠課')), { id: 'sat', studentId: 's1', date: '2026-09-26', period: 1, type: '曠課' }];
  const sr = check(input({ dayMarks, absences }), '數學', { narrow: [7, 24, false], broad: [7, 24, false], loose: [7, 24, false] });
  assert.ok(sr.countedAbsenceIds.includes('sat'));
  const r = computeClass(input({ dayMarks }));
  const math = r.subjects.find((s) => s.subject === '數學');
  assert.deepEqual([math.makeupCount, math.added], [2, { narrow: 2, broad: 2, loose: 0 }]);
  assert.ok(!r.anomalies.some((a) => a.code === 'total_basis_mismatch' && a.subject === '數學'), '補課節數不該被當成學分與課表不符');
  // 8 節：再缺 1 節 → 8×3＝24 ≥ 24 三種都達
  check(input({ dayMarks, absences: [...absences, { id: 'g9', studentId: 's1', date: MATH[6][0], period: MATH[6][1], type: '曠課' }] }), '數學',
    { narrow: [8, 24, true], broad: [8, 24, true], loose: [8, 24, true] });
});

test('標準案例 13：調過的節再調一次（2026-12-15 修正）。9/7 第 1 節數學與 9/8 第 1 節英文互換，之後再把 9/8 第 1 節調到 9/10 第 2 節', () => {
  // 9/1 發單：9/7 第1節 數學 ↔ 9/8 第1節 英文；9/3 發單：9/8 第1節（此時是數學）→ 9/10（四）第2節
  // 結果：數學在 9/10 第 2 節，9/8 第 1 節沒課，9/7 第 1 節是英文
  const moves = [
    { id: 'w1', from: { date: '2026-09-07', period: 1 }, to: { date: '2026-09-08', period: 1 }, issuedDate: '2026-09-01' },
    { id: 'w2', from: { date: '2026-09-08', period: 1 }, to: { date: '2026-09-07', period: 1 }, issuedDate: '2026-09-01' },
    { id: 'w3', from: { date: '2026-09-08', period: 1 }, to: { date: '2026-09-10', period: 2 }, issuedDate: '2026-09-03' },
  ];
  const absences = [
    { id: 'ch-a', studentId: 's1', date: '2026-09-10', period: 2, type: '曠課' },   // 數學
    { id: 'ch-b', studentId: 's1', date: '2026-09-08', period: 1, type: '曠課' },   // 沒課
    { id: 'ch-c', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' },   // 英文
  ];
  const sr = check(input({ moves, absences }), '數學', { narrow: [1, 24, false], broad: [1, 24, false], loose: [1, 24, false] });
  assert.deepEqual(sr.countedAbsenceIds, ['ch-a']);
  check(input({ moves, absences }), '英文', { narrow: [1, 16, false], broad: [1, 16, false], loose: [1, 16, false] });
  const r = computeClass(input({ moves, absences }));
  assert.equal(r.students[0].absences.find((a) => a.id === 'ch-b').status, 'no_class');
  assert.equal(r.moveLog.find((m) => m.id === 'w3').resolvedSubject, '數學');
});

test('標準案例 14：曠課累計 42 節提示不算第 8、9 節（2026-12-15 定案），第 0 節照算', () => {
  const absences = [
    { id: 'p0', studentId: 's1', date: '2026-09-07', period: 0, type: '曠課' },
    { id: 'p1', studentId: 's1', date: '2026-09-07', period: 1, type: '缺' },
    { id: 'p8', studentId: 's1', date: '2026-09-07', period: 8, type: '曠課' },
    { id: 'p9', studentId: 's1', date: '2026-09-07', period: 9, type: '缺' },
  ];
  assert.equal(computeClass(input({ absences })).students[0].absentTotal, 2);
});
