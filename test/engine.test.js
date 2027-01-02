// 標準答案測試：每個期望值都是依 fixtures.js 註解中的課表人工推算，非由程式反推。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, judge, weeklyBreakdown, daySlots, abbreviationMatches, dates } from '../src/index.js';
import { ALL_TICKED, baseInput, baseCells, T, mathSlots, absencesAt, subjectOf, studentSubject, codes } from './fixtures.js';

const allModes = (r, mode, v = 'noExclusion') => r.modes[mode][v];

// ───────────── 判定公式（整數）─────────────
test('判定：剛好 1/3 算達標、差一節未達標、還能缺幾節', () => {
  assert.deepEqual(judge(8, 24), { reached: true, remaining: 0, level: 'reached' }); // 8×3=24 ≥ 24
  assert.deepEqual(judge(7, 24), { reached: false, remaining: 0, level: 'near' }); // 21 < 24；再缺 1 節即達標
  assert.deepEqual(judge(5, 24), { reached: false, remaining: 2, level: 'remind' }); // 5×4=20 < 24，5×5=25 ≥ 24 → 提醒
  assert.deepEqual(judge(4, 24), { reached: false, remaining: 3, level: 'safe' }); // 4×5=20 < 24
  assert.deepEqual(judge(6, 24), { reached: false, remaining: 1, level: 'near' }); // 6×4=24 ≥ 24 → 接近
  assert.deepEqual(judge(8, 25), { reached: false, remaining: 0, level: 'near' }); // 24 < 25
  assert.deepEqual(judge(9, 25), { reached: true, remaining: 0, level: 'reached' });
  assert.deepEqual(judge(0, 30), { reached: false, remaining: 9, level: 'safe' });
  assert.deepEqual(judge(10, 30), { reached: true, remaining: 0, level: 'reached' });
  assert.deepEqual(judge(0, 0), { reached: false, remaining: null, level: 'no_sessions' });
  assert.throws(() => judge(1.5, 24));
});

// ───────────── 日期 ─────────────
test('日期：星期、不存在日期、閏年', () => {
  assert.equal(dates.weekdayOf('2024-01-01'), 1);
  assert.equal(dates.weekdayOf('2026-09-07'), 1);
  assert.equal(dates.weekdayOf('2026-12-05'), 6);
  assert.equal(dates.weekdayOf('2027-01-19'), 2);
  assert.throws(() => dates.toDayNumber('2026-02-30'));
  assert.equal(dates.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(dates.weekIndex('2026-10-30', '2026-09-07'), 8);
});

// ───────────── 基本應出席節數 ─────────────
test('應出席節數：無假日時兩種算法相同；第0節、課後輔導、無學分科目不計', () => {
  const r = computeClass(baseInput());
  const got = Object.fromEntries(r.subjects.map((s) => [s.subject, s.totals.loose]));
  assert.deepEqual(got, { 數學: 24, 英文: 16, 國文: 8, 物理: 8, 美術: 4, 音樂: 3 });
  // 10/30 是休業式（學期結束日），中午以後學期結束，下午第6節的音樂兩種算法都不列入（2026-12-27 裁決）
  for (const s of r.subjects) assert.deepEqual([s.totals.broad, s.totals.broad], [s.totals.loose, s.totals.loose], s.subject);
  assert.deepEqual(r.nonCreditSubjects, ['國文彈性', '自主學習', '社團']);   // 共用科目順序：國在前，其他依名稱
  assert.ok(!r.subjects.some((s) => s.subject === '晨讀')); // 第0節
  assert.equal(r.anomalies.length, 0);
});

// ───────────── 差一節／剛好達標 ─────────────
test('剛好 1/3：數學 24 節，曠課5＋事假3＝8 → 達標，跨過點為第 8 筆', () => {
  const slots = mathSlots();
  const input = baseInput({ absences: absencesAt(slots, ['曠課', '曠課', '事假', '曠課', '事假', '曠課', '曠課', '事假']) });
  const m = allModes(studentSubject(computeClass(input), '數學'), 'broad');
  assert.equal(m.total, 24);
  assert.equal(m.absent, 5);
  assert.equal(m.personal, 3);
  assert.equal(m.reached, true);
  assert.equal(m.level, 'reached');
  assert.deepEqual(m.crossing, { absenceId: 'a8', date: '2026-09-21', period: '2', cumulative: 8 });
  assert.equal(m.formula, '缺 8 節 ÷ 應出席 24 節 ＝ 33.3%');
});

test('差一節：數學 24 節，缺 7 節 → 未達標、還能缺 0 節、接近', () => {
  const input = baseInput({ absences: absencesAt(mathSlots(), Array(7).fill('曠課')) });
  const m = allModes(studentSubject(computeClass(input), '數學'), 'broad');
  assert.equal(m.numerator, 7);
  assert.equal(m.reached, false);
  assert.equal(m.remaining, 0);
  assert.equal(m.level, 'near');
  assert.equal(m.crossing, null);
});

test('應出席節數 25：缺 8 節未達標，缺 9 節達標', () => {
  // 化學 週一、二、三 第4節；學期延到 11/02（一）→ 8×3 + 1 = 25
  const cells = baseCells();
  cells[1][4] = T('化學', '黃老師');
  cells[2][4] = T('化學', '黃老師');
  cells[3][4] = T('化學', '黃老師');
  const mk = (n) =>
    baseInput({
      semester: { startDate: '2026-09-07', endDate: '2026-11-02' },
      timetableVersions: [{ id: 'v1', startDate: '2026-09-07', endDate: '2026-11-02', cells }],
      absences: ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-14', '2026-09-15', '2026-09-16', '2026-09-21', '2026-09-22', '2026-09-23']
        .slice(0, n)
        .map((date, i) => ({ id: `c${i + 1}`, studentId: 's1', date, period: 4, type: '曠課' })),
    });
  const m8 = allModes(studentSubject(computeClass(mk(8)), '化學'), 'loose');
  assert.equal(m8.total, 25);
  assert.equal(m8.reached, false);
  assert.equal(m8.remaining, 0);
  const m9 = allModes(studentSubject(computeClass(mk(9)), '化學'), 'loose');
  assert.equal(m9.reached, true);
  assert.equal(m9.crossing.absenceId, 'c9');
});

test('只有曠課、事假計入；病假、公假、喜喪等不計', () => {
  const input = baseInput({ absences: absencesAt(mathSlots(), ['病假', '公假', '喜喪', '生理假', '天災', '曠課', '事假']) });
  const sr = studentSubject(computeClass(input), '數學');
  assert.equal(allModes(sr, 'broad').numerator, 2);
  assert.deepEqual(sr.otherLeaveIds, ['a1', 'a2', 'a3', 'a4', 'a5']);
});

test('跨過 1/3 的時間點依日期節次排序，與輸入順序無關', () => {
  const slots = mathSlots().slice(0, 8);
  const abs = absencesAt(slots, Array(8).fill('曠課')).reverse();
  const m = allModes(studentSubject(computeClass(baseInput({ absences: abs })), '數學'), 'broad');
  assert.equal(m.crossing.date, '2026-09-21'); // 第8節數學：W1×3、W2×3、09/21 第1、2節
  assert.equal(m.crossing.period, '2');
});

// ───────────── 兩種算法 ─────────────
test('兩種算法：假日、期中考、模擬考、學校活動的扣除差異', () => {
  const input = baseInput({
    dayMarks: [
      { date: '2026-09-28', type: 'holiday', label: '虛構紀念日' },
      { date: '2026-10-14', type: 'exam', label: '期中考' },
      { date: '2026-10-19', endDate: '2026-10-20', type: 'mock', label: '模擬考' },
    ],
    periodMarks: [{ date: '2026-10-26', periods: [2, 3], kind: 'activity', label: '校慶預演' }],
    absences: [
      { id: 'h1', studentId: 's1', date: '2026-09-28', period: 1, type: '曠課' }, // 假日
      { id: 'e1', studentId: 's1', date: '2026-10-14', period: 3, type: '事假' }, // 考試日
    ],
  });
  const r = computeClass(input);
  // 數學：照學分 24；到校都算 24−2(09/28)−1(10/14 考試)=21；類別全勾再扣 2(10/19 模擬考)−1(10/26 第2節 活動)＝18
  const all = computeClass({ ...input, modeRules: ALL_TICKED });
  assert.deepEqual(['數學', '英文', '國文', '物理'].map((s) => subjectOf(all, s).totals.broad), [18, 14, 5, 8]);
  assert.deepEqual(subjectOf(r, '數學').totals, { broad: 21, loose: 24 });
  // 英文：模擬考 10/20 週二 2 節 → 實際上課 14
  assert.deepEqual(subjectOf(r, '英文').totals, { broad: 16, loose: 16 });
  // 國文（週一第3節）：09/28 假日、10/19 模擬考、10/26 活動
  assert.deepEqual(subjectOf(r, '國文').totals, { broad: 7, loose: 8 });
  // 物理（週四）不受影響
  assert.deepEqual(subjectOf(r, '物理').totals, { broad: 8, loose: 8 });

  const sr = studentSubject(r, '數學');
  assert.equal(allModes(sr, 'loose').numerator, 2); // 假日、考試日的缺席都在全學期分母內
  assert.equal(allModes(sr, 'broad').numerator, 0); // 假日、考試節都不在分母，分子也不算
  assert.equal(allModes(sr, 'broad').numerator, 0);
  const st = r.students[0];
  // 假日、考試上的缺曠照節次規則算，不另列提醒（2026-12-28 第 5 項）
  assert.deepEqual(codes(st.anomalies), []);

  // 可追溯：被扣除的節次附原因
  const ded = subjectOf(all, '數學').sessions.filter((s) => !s.inMode.broad);
  assert.equal(ded.length, 6);
  assert.deepEqual(
    ded.map((s) => `${s.date}#${s.period}:${s.deductions.map((d) => d.label).join('+')}`),
    ['2026-09-28#1:虛構紀念日', '2026-09-28#2:虛構紀念日', '2026-10-14#3:期中考', '2026-10-19#1:模擬考', '2026-10-19#2:模擬考', '2026-10-26#2:校慶預演'],
  );
});

test('模式規則可由使用者覆寫（例：學校活動在扣除假日也扣）', () => {
  const input = baseInput({
    periodMarks: [{ date: '2026-10-26', periods: [2], kind: 'activity' }],
    modeRules: { broad: ['holiday', 'activity'] },
  });
  assert.deepEqual(subjectOf(computeClass(input), '數學').totals, { broad: 23, loose: 24 });
});

// ───────────── 調課 ─────────────
const swapMoves = (cancelled = false) => [
  { id: 'm1', sheetId: 'sheet1', subject: '數', from: { date: '2026-09-21', period: 1 }, to: { date: '2026-09-22', period: 1 }, cancelled },
  { id: 'm2', sheetId: 'sheet1', subject: '英', from: { date: '2026-09-22', period: 1 }, to: { date: '2026-09-21', period: 1 }, cancelled },
];

test('調課互換：缺席依實際課表對應科目，應出席節數不變', () => {
  const input = baseInput({
    moves: swapMoves(),
    absences: [
      { id: 'x1', studentId: 's1', date: '2026-09-22', period: 1, type: '曠課' }, // 原英文 → 調後數學
      { id: 'x2', studentId: 's1', date: '2026-09-21', period: 1, type: '事假' }, // 原數學 → 調後英文
    ],
  });
  const r = computeClass(input);
  assert.equal(r.anomalies.length, 0);
  assert.equal(subjectOf(r, '數學').totals.broad, 24);
  assert.equal(subjectOf(r, '英文').totals.broad, 16);
  const abs = Object.fromEntries(r.students[0].absences.map((a) => [a.id, a.subject]));
  assert.deepEqual(abs, { x1: '數學', x2: '英文' });
  assert.equal(allModes(studentSubject(r, '數學'), 'broad').absent, 1);
  assert.equal(allModes(studentSubject(r, '英文'), 'broad').personal, 1);

  const day = daySlots(r.schedule, '2026-09-21');
  assert.equal(day.find((s) => s.period === '1').subject, '英文');
  assert.deepEqual(day.find((s) => s.period === '1').move, { id: 'm2', fromDate: '2026-09-22', fromPeriod: '1' });
  assert.deepEqual(r.moveLog.map((m) => [m.id, m.status, m.resolvedSubject]), [['m1', 'applied', '數學'], ['m2', 'applied', '英文']]);
});

test('取消調課：不套用，缺席仍對應原課表', () => {
  const input = baseInput({ moves: swapMoves(true), absences: [{ id: 'x1', studentId: 's1', date: '2026-09-22', period: 1, type: '曠課' }] });
  const r = computeClass(input);
  assert.equal(r.students[0].absences[0].subject, '英文');
  assert.deepEqual(r.moveLog.map((m) => m.status), ['cancelled', 'cancelled']);
  assert.equal(daySlots(r.schedule, '2026-09-21').find((s) => s.period === '1').subject, '數學');
});

test('單向調課到假日：該節移到假日後，扣除假日應出席節數隨之減少並提示', () => {
  const input = baseInput({
    dayMarks: [{ date: '2026-09-28', type: 'holiday', label: '虛構紀念日' }],
    moves: [{ id: 'm9', subject: '數', from: { date: '2026-09-30', period: 3 }, to: { date: '2026-09-28', period: 5 } }],
  });
  const r = computeClass(input);
  // 原本扣除假日 22，09/30 第3節移到假日 09/28 第5節 → 21；全學期仍 24
  assert.deepEqual(subjectOf(r, '數學').totals, { broad: 21, loose: 24 });
  assert.deepEqual(codes(r.anomalies), ['move_on_marked_day']);
});

// 使用者 2027-01-02（#489）：「算法不變，拿掉核對」
test('調課落在天災停課日：算法不變（停課那一堂不列節數），不再要求核對；考試日照舊提示', () => {
  const moves = [   // 數學 9/21 第1節 ↔ 英文 9/22 第1節（9/21 停課）
    { id: 't1', subject: '數', from: { date: '2026-09-21', period: 1 }, to: { date: '2026-09-22', period: 1 } },
    { id: 't2', subject: '英', from: { date: '2026-09-22', period: 1 }, to: { date: '2026-09-21', period: 1 } },
  ];
  const run = (type, label, m) => computeClass(baseInput({ dayMarks: [{ date: '2026-09-21', type, label }], moves: m }));
  const plain = run('typhoon', '虛構颱風假', []);
  const moved = run('typhoon', '虛構颱風假', moves);
  assert.deepEqual(codes(moved.anomalies), []);
  // 數學換到上課日多算一節，英文換到停課日少算一節
  assert.equal(subjectOf(moved, '數學').totals.broad, subjectOf(plain, '數學').totals.broad + 1);
  assert.equal(subjectOf(moved, '英文').totals.broad, subjectOf(plain, '英文').totals.broad - 1);
  assert.deepEqual(codes(run('exam', '虛構段考', moves).anomalies), ['move_on_marked_day', 'move_on_marked_day']);
});

test('跨週調課（單向移到空堂）：應出席節數不變、該節科目正確', () => {
  const input = baseInput({
    moves: [{ id: 'm3', subject: '數', from: { date: '2026-09-23', period: 3 }, to: { date: '2026-10-01', period: 2 } }],
    absences: [
      { id: 'y1', studentId: 's1', date: '2026-10-01', period: 2, type: '曠課' },
      { id: 'y2', studentId: 's1', date: '2026-09-23', period: 3, type: '曠課' }, // 已調走 → 沒課
    ],
  });
  const r = computeClass(input);
  assert.equal(subjectOf(r, '數學').totals.broad, 24);
  const a = Object.fromEntries(r.students[0].absences.map((x) => [x.id, [x.status, x.subject]]));
  assert.deepEqual(a, { y1: ['counted', '數學'], y2: ['no_class', null] });
  assert.deepEqual(codes(r.students[0].anomalies), ['absence_no_class']);
});

// ───────────── 單雙週 ─────────────
test('單雙週：第1週為單週（美術），第2週為雙週（音樂）', () => {
  const r = computeClass(baseInput());
  assert.equal(daySlots(r.schedule, '2026-09-11').find((s) => s.period === '6').subject, '美術');
  assert.equal(daySlots(r.schedule, '2026-09-18').find((s) => s.period === '6').subject, '音樂');
  assert.deepEqual(subjectOf(r, '美術').sessions.map((s) => s.date), ['2026-09-11', '2026-09-25', '2026-10-09', '2026-10-23']);
});

test('單雙週：可指定第一週的週一（例如開學週不算第1週）', () => {
  const r = computeClass(baseInput({ semester: { startDate: '2026-09-07', endDate: '2026-10-30', weekOneMonday: '2026-09-14' } }));
  // 09/07 為第0週（雙）→ 音樂；09/18 為第1週（單）→ 美術
  assert.equal(daySlots(r.schedule, '2026-09-11').find((s) => s.period === '6').subject, '音樂');
  assert.equal(daySlots(r.schedule, '2026-09-18').find((s) => s.period === '6').subject, '美術');
  assert.equal(subjectOf(r, '美術').totals.loose, 3);   // 10/30 下午不列入
  assert.equal(subjectOf(r, '音樂').totals.loose, 4);
});

// ───────────── 課表版本 ─────────────
test('課表版本切換：10/05 起地理由週五第1節改為週五第2節＋週四第3節', () => {
  const v1 = { 5: { 1: T('地理', '許老師') } };
  const v2 = { 4: { 3: T('地理', '許老師') }, 5: { 2: T('地理', '許老師') } };
  const input = baseInput({
    timetableVersions: [
      { id: 'v1', startDate: '2026-09-07', endDate: '2026-10-04', cells: v1 },
      { id: 'v2', startDate: '2026-10-05', endDate: '2026-10-30', cells: v2 },
    ],
    absences: [
      { id: 'g1', studentId: 's1', date: '2026-10-02', period: 2, type: '曠課' }, // 舊版第2節沒課
      { id: 'g2', studentId: 's1', date: '2026-10-09', period: 2, type: '曠課' }, // 新版地理
      { id: 'g3', studentId: 's1', date: '2026-10-02', period: 1, type: '事假' }, // 舊版地理
    ],
  });
  const r = computeClass(input);
  assert.equal(subjectOf(r, '地理').totals.loose, 12); // 4 + 4 + 4
  const sr = allModes(studentSubject(r, '地理'), 'broad');
  assert.equal(sr.absent, 1);
  assert.equal(sr.personal, 1);
  assert.deepEqual(codes(r.students[0].anomalies), ['absence_no_class']);
});

test('課表版本缺漏與重疊會列為異常', () => {
  const cells = baseCells();
  const gap = computeClass(baseInput({
    timetableVersions: [
      { id: 'v1', startDate: '2026-09-07', endDate: '2026-10-02', cells },
      { id: 'v2', startDate: '2026-10-12', endDate: '2026-10-30', cells },
    ],
  }));
  assert.equal(gap.anomalies.filter((a) => a.code === 'no_timetable_version').length, 5); // 10/05-10/09
  assert.equal(subjectOf(gap, '數學').totals.loose, 21);
  const overlap = computeClass(baseInput({
    timetableVersions: [
      { id: 'v1', startDate: '2026-09-07', endDate: '2026-10-09', cells },
      { id: 'v2', startDate: '2026-10-05', endDate: '2026-10-30', cells },
    ],
  }));
  assert.deepEqual(codes(overlap.anomalies), ['timetable_version_overlap']);
});

// ───────────── 補課日 ─────────────
test('補課日：週六依週一課表上課，兩種算法都計入', () => {
  const r = computeClass(baseInput({ dayMarks: [{ date: '2026-10-17', type: 'makeup', followWeekday: 1, label: '補行上課' }] }));
  assert.deepEqual(subjectOf(r, '數學').totals, { broad: 26, loose: 26 });
});

// ───────────── 重大變故 ─────────────
test('重大變故事假：同時輸出「不排除」與「排除」兩種結果', () => {
  const abs = absencesAt(mathSlots(), ['曠課', '曠課', '曠課', '曠課', '曠課', '事假', '事假', '事假']);
  abs[6].majorEvent = true;
  abs[6].note = '家庭重大變故，學務會議通過';
  const sr = studentSubject(computeClass(baseInput({ absences: abs })), '數學');
  const a = sr.modes.broad.noExclusion;
  const b = sr.modes.broad.majorExcluded;
  assert.equal(a.numerator, 8);
  assert.equal(a.reached, true);
  assert.equal(b.numerator, 7);
  assert.equal(b.reached, false);
  assert.equal(b.excludedMajor, 1);
  assert.deepEqual(b.excludedAbsenceIds, ['a7']);
});

test('重大變故勾在曠課上不會被排除（只排除事假）', () => {
  const abs = absencesAt(mathSlots(), ['曠課']);
  abs[0].majorEvent = true;
  const sr = studentSubject(computeClass(baseInput({ absences: abs })), '數學');
  assert.equal(sr.modes.broad.majorExcluded.numerator, 1);
});

// ───────────── 無學分與節次 ─────────────
test('無學分科目可由使用者修正；第0節、課後輔導、無學分科目的缺席不計', () => {
  const input = baseInput({
    subjectSettings: { 國文彈性: { credited: true }, 物理: { credited: false } },
    absences: [
      { id: 'n1', studentId: 's1', date: '2026-09-08', period: 3, type: '曠課' }, // 自主學習
      { id: 'n2', studentId: 's1', date: '2026-09-07', period: 0, type: '曠課' }, // 第0節
      { id: 'n3', studentId: 's1', date: '2026-09-07', period: 'after1', type: '曠課' }, // 課後輔導（數學）
      { id: 'n4', studentId: 's1', date: '2026-09-09', period: 4, type: '曠課' }, // 國文彈性（已改為計入）
      { id: 'n5', studentId: 's1', date: '2026-09-10', period: 1, type: '曠課' }, // 物理（已改為不計入）
    ],
  });
  const r = computeClass(input);
  assert.equal(subjectOf(r, '國文彈性').totals.broad, 8);
  assert.equal(subjectOf(r, '物理'), undefined);
  const st = Object.fromEntries(r.students[0].absences.map((a) => [a.id, a.status]));
  assert.deepEqual(st, { n1: 'non_credit', n2: 'non_counted_period', n3: 'non_counted_period', n4: 'counted', n5: 'non_credit' });
  assert.equal(allModes(studentSubject(r, '數學'), 'broad').numerator, 0);
  assert.equal(allModes(studentSubject(r, '國文彈性'), 'broad').numerator, 1);
  assert.equal(r.students[0].absentTotal, 4); // 曠課累計含沒對到科目的節次，但第 0 節不算
});

// ───────────── 曠課 42 節 ─────────────
test('曠課累計 42 節提示（41 節不提示，重複登記不重算）', () => {
  // 數學 24 + 英文 16 + 國文 8 = 48 個有課節次
  const r0 = computeClass(baseInput());
  const all = r0.subjects.filter((s) => ['數學', '英文', '國文'].includes(s.subject)).flatMap((s) => s.sessions);
  const mk = (n, dup = false) => {
    const abs = all.slice(0, n).map((s, i) => ({ id: `z${i}`, studentId: 's1', date: s.date, period: s.period, type: '曠課' }));
    if (dup) abs.push({ ...abs[0], id: 'zdup' });
    return computeClass(baseInput({ absences: abs })).students[0];
  };
  assert.equal(mk(41).absentAlert, false);
  assert.equal(mk(41, true).absentTotal, 41);
  assert.equal(mk(42).absentAlert, true);
  assert.equal(mk(42).absentTotal, 42);
});

test('曠課累計（#44）：曠課＋缺都算（缺就是曠），第 0、8、9 節不算（2026-12-27 定案）且不列異常；病、事、遲不算；1/3 分子不變', () => {
  const input = baseInput({
    absences: [
      { id: 'k1', studentId: 's1', date: '2026-09-07', period: 1, type: '缺' },     // 數學，計入
      { id: 'k2', studentId: 's1', date: '2026-09-07', period: 8, type: '曠課' },   // 第 8 節沒課
      { id: 'k3', studentId: 's1', date: '2026-09-07', period: 9, type: '缺' },     // 第 9 節沒課
      { id: 'k8', studentId: 's1', date: '2026-09-08', period: 0, type: '曠課' },   // 第 0 節：不算
      { id: 'k4', studentId: 's1', date: '2026-09-08', period: 1, type: '事假' },
      { id: 'k5', studentId: 's1', date: '2026-09-08', period: 2, type: '病假' },
      { id: 'k6', studentId: 's1', date: '2026-09-07', period: 2, type: '遲到' },
      { id: 'k7', studentId: 's1', date: '2026-11-02', period: 1, type: '缺' },     // 學期外：不算
    ],
  });
  const r = computeClass(input);
  const st = r.students[0];
  assert.equal(st.absentTotal, 1);   // 只有 k1；第 0、8、9 節（k8、k2、k3）不算
  const status = Object.fromEntries(st.absences.map((a) => [a.id, a.status]));
  assert.equal(status.k2, 'non_counted_period');
  assert.equal(status.k3, 'non_counted_period');
  assert.deepEqual(codes(st.anomalies), ['absence_outside_semester']);
  assert.equal(allModes(studentSubject(r, '數學'), 'broad').numerator, 1);
});

// ───────────── 異常偵測 ─────────────
test('異常：重複請假（同假別警告、不同假別錯誤），以第一筆為準', () => {
  const input = baseInput({
    absences: [
      { id: 'd1', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' },
      { id: 'd2', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' },
      { id: 'd3', studentId: 's1', date: '2026-09-07', period: 1, type: '病假' },
    ],
  });
  const r = computeClass(input);
  const an = r.students[0].anomalies;
  assert.deepEqual(an.map((a) => [a.code, a.severity, a.absenceId]), [
    ['absence_duplicate', 'warning', 'd2'],
    ['absence_duplicate', 'error', 'd3'],
  ]);
  assert.equal(allModes(studentSubject(r, '數學'), 'broad').numerator, 1);
});

test('異常：沒課、學期外、假別無法辨識、學生不在名單', () => {
  const input = baseInput({
    absences: [
      { id: 'q1', studentId: 's1', date: '2026-09-10', period: 5, type: '曠課' }, // 週四第5節沒課
      { id: 'q2', studentId: 's1', date: '2026-11-02', period: 1, type: '曠課' }, // 學期外
      { id: 'q3', studentId: 's1', date: '2026-09-07', period: 1, type: '翹課' }, // 無法辨識
      { id: 'q4', studentId: 'nobody', date: '2026-09-07', period: 1, type: '曠課' },
      { id: 'q5', studentId: 's1', date: '2026-09-12', period: 1, type: '曠課' }, // 週六
    ],
  });
  const r = computeClass(input);
  assert.deepEqual(codes(r.students[0].anomalies), ['absence_no_class', 'absence_no_class', 'absence_outside_semester', 'absence_unknown_type']);
  assert.deepEqual(codes(r.anomalies), ['absence_unknown_student']);
  assert.equal(allModes(studentSubject(r, '數學'), 'broad').numerator, 0);
});

test('異常：調課原訂沒課、科目簡稱不符、同節多課（調入有課節次／兩筆調入同一節）', () => {
  const input = baseInput({
    moves: [
      { id: 'e1', subject: '數', from: { date: '2026-09-10', period: 5 }, to: { date: '2026-09-11', period: 1 } }, // 原訂沒課
      { id: 'e2', subject: '英', from: { date: '2026-09-14', period: 1 }, to: { date: '2026-09-17', period: 2 } }, // 簡稱不符（實為數學）
      { id: 'e3', subject: '國', from: { date: '2026-09-14', period: 3 }, to: { date: '2026-09-15', period: 1 } }, // 週二第1節英文未調走 → 同節多課
      { id: 'e4', subject: '數', from: { date: '2026-09-16', period: 3 }, to: { date: '2026-09-17', period: 2 } }, // 與 e2 調入同一節
    ],
    absences: [{ id: 'k1', studentId: 's1', date: '2026-09-15', period: 1, type: '曠課' }],
  });
  const r = computeClass(input);
  assert.deepEqual(codes(r.anomalies), ['move_from_empty', 'move_subject_mismatch', 'move_target_conflict', 'move_target_conflict']);
  // 同節多課讓英文少 1 節（15）、數學少 1 節（23）：原因已經在「同節多課」，公式差異只寫在科目明細
  for (const name of ['數學', '英文']) assert.ok(r.subjects.find((x) => x.subject === name).basisNote.lines.some((l) => l.includes('同節多課少算 1 節')), name);
  assert.equal(r.moveLog.find((m) => m.id === 'e1').status, 'from_empty');
  const conflict = daySlots(r.schedule, '2026-09-15').find((s) => s.period === '1');
  assert.equal(conflict.subject, '國文');
  assert.deepEqual(conflict.displaced.map((d) => d.subject), ['英文']);
  assert.deepEqual(codes(r.students[0].anomalies), ['absence_on_conflict']);
  // 英文該節被擠掉 → 英文 15 節；國文仍 8 節（移動）
  assert.equal(subjectOf(r, '英文').totals.loose, 15);
  assert.equal(subjectOf(r, '國文').totals.loose, 8);
  assert.ok(subjectOf(r, '國文').sessions.find((s) => s.date === '2026-09-15').conflict);
});

test('調課科目簡稱比對', () => {
  assert.equal(abbreviationMatches('數', '數學'), true);
  assert.equal(abbreviationMatches('公', '公民與社會'), true);
  assert.equal(abbreviationMatches('公社', '公民與社會'), true);
  assert.equal(abbreviationMatches('英', '數學'), false);
  assert.equal(abbreviationMatches('', '數學'), true);
});

// ───────────── 可追溯與週報表 ─────────────
test('可追溯：各模式應出席節數＝節次清單計數；週彙整小計累計正確', () => {
  const input = baseInput({
    dayMarks: [{ date: '2026-09-28', type: 'holiday', label: '虛構紀念日' }, { date: '2026-10-14', type: 'exam', label: '期中考' }],
    absences: [
      ...absencesAt(mathSlots(), ['曠課', '事假', '病假']), // 9/7 一1 曠、9/7 一2 事、9/9 三3 病
      { id: 'w1', studentId: 's1', date: '2026-10-12', period: 1, type: '曠課' },
    ],
  });
  const r = computeClass(input);
  for (const s of r.subjects) for (const m of ['broad', 'loose']) assert.equal(s.sessions.filter((x) => x.inMode[m]).length, s.totals[m]);

  const wb = weeklyBreakdown(r, 's1', '數學', 'broad');
  assert.equal(wb.rows.length, 8);
  assert.deepEqual(wb.rows.map((x) => x.sessions), [3, 3, 3, 1, 3, 2, 3, 3]); // W4 假日扣2、W6 期中考扣1
  assert.deepEqual(wb.rows.map((x) => x.counted), [2, 0, 0, 0, 0, 1, 0, 0]);
  assert.equal(wb.totalSessions, 21);
  assert.equal(wb.totalCounted, 3);
  assert.equal(wb.rows[0].absences.length, 3); // 含病假明細
  assert.deepEqual(wb.rows[0].absences.map((a) => a.countsTowardThird), [true, true, false]);
  assert.equal(wb.rows[5].cumulativeCounted, 3);
  assert.equal(wb.rows[3].monday, '2026-09-28');
});

// ───────────── 「缺」計入（2026-12-11 使用者裁決）─────────────
test('缺計入 1/3：數學 24 節，曠3＋事2＋缺3＝8 → 達標；病、遲、早、自不計入', () => {
  const slots = mathSlots();
  const types = ['曠課', '缺', '事假', '病假', '曠課', '缺', '遲到', '事假', '早退', '曠課', '自', '缺'];
  const r = computeClass(baseInput({ absences: absencesAt(slots, types) }));
  const m = allModes(studentSubject(r, '數學'), 'loose');
  assert.deepEqual([m.absent, m.personal, m.missing, m.numerator, m.total], [3, 2, 3, 8, 24]);
  assert.equal(m.reached, true);
  assert.equal(m.formula, '缺 8 節 ÷ 應出席 24 節 ＝ 33.3%');
  assert.equal(m.crossing.cumulative, 8);
  assert.equal(m.crossing.absenceId, 'a12'); // 第 12 筆（第 3 個「缺」）跨過 1/3
  const st = r.students[0];
  assert.deepEqual(['a4', 'a7', 'a9', 'a11'].map((id) => st.absences.find((a) => a.id === id).status), ['not_counted_type', 'not_counted_type', 'not_counted_type', 'not_counted_type']);
});

test('分子不寫死假別：每個模式、兩種排除方式，分子＝計入筆數＝各假別加總＝算式寫的缺節數', () => {
  const slots = mathSlots();
  const types = ['缺', '缺', '事假', '曠課', '缺', '事假', '病假', '曠課', '缺'];
  const absences = absencesAt(slots, types).map((a, i) => (a.type === '事假' && i === 2 ? { ...a, majorEvent: true } : a));
  const r = computeClass(baseInput({ absences }));
  const sub = studentSubject(r, '數學');
  for (const mode of ['broad', 'loose']) {
    for (const v of ['noExclusion', 'majorExcluded']) {
      const x = sub.modes[mode][v];
      assert.equal(x.numerator, x.absenceIds.length, `${mode}/${v} 分子＝計入筆數`);
      assert.equal(x.numerator, Object.values(x.byType).reduce((a, b) => a + b, 0), `${mode}/${v} 分子＝各假別加總`);
      assert.equal(x.numerator, x.absent + x.personal + x.missing, `${mode}/${v} 分子＝曠＋事＋缺`);
      assert.ok(x.formula.startsWith(`缺 ${x.numerator} 節 ÷ 應出席 ${x.total} 節`), `${mode}/${v} 算式寫的缺節數＝分子`);
    }
  }
  const all = sub.modes.loose.noExclusion;
  assert.deepEqual([all.absent, all.personal, all.missing, all.numerator], [2, 2, 4, 8]);
  const ex = sub.modes.loose.majorExcluded;
  assert.deepEqual([ex.personal, ex.numerator, ex.excludedMajor], [1, 7, 1]); // 只排除勾了重大變故的事假，缺不受影響
});
