// 三種節數算法（使用者 2026-12-11 定案、2026-12-26 改到校都算的扣除項目）的標準答案測試，全部虛構資料。
//   照學分算（loose）＝學分 × 學期涵蓋週數（零星週算整週），不扣任何日子
//   到校都算（broad）＝照學分 − 假日、颱風假、考試節次、休業式下午（沒有課）；始業式、休業式上午留在分母
//   只算授課（narrow）＝照學分 − 假日、颱風假、始業式第 1～3 節、休業式（上午第 1～4 節＋下午沒有課）、考試、學校活動
// 預設規則下 只算授課 ≤ 到校都算 ≤ 照學分算。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass, DEFAULT_MODE_RULES, MODE_LABELS } from '../src/index.js';
import { baseInput, subjectOf, studentSubject, codes, T } from './fixtures.js';

// 學分制、啟用預設始業式／休業式（fixtures 的 baseInput 為了舊答案把它關掉，這裡拿掉）
const modeInput = (o = {}) => {
  const b = baseInput();
  delete b.totalBasis;
  delete b.ceremonies;
  return { ...b, ...o };
};

// 學期 09/07（一）開學～10/30（五）休業式，共 8 週
//   始業式 09/07 第1～3節：數學 2（一1、一2）、國文 1（一3）
//   休業式 10/30（五）下午沒有課：第5節社團（無學分）、第6節第8週雙週＝音樂 1
const marks = {
  dayMarks: [
    { date: '2026-09-28', type: 'holiday', label: '虛構紀念日' },  // 週一：數學 2、國文 1
    { date: '2026-10-08', type: 'typhoon', label: '颱風停課' },     // 週四：物理 1
    { date: '2026-10-14', type: 'exam', label: '期中考' },          // 週三：數學 1
    { date: '2026-10-20', type: 'mock', label: '模擬考' },          // 週二：英文 2
  ],
  periodMarks: [{ date: '2026-10-26', periods: [2], kind: 'activity', label: '校慶預演' }], // 週一第2節：數學 1
};

test('名稱：只算授課、到校都算、照學分算（程式代號 narrow／broad／loose 不變）', () => {
  assert.deepEqual(MODE_LABELS, { narrow: '只算授課', broad: '到校都算', loose: '照學分算' });
});

test('預設扣除：到校都算扣假日、颱風假、考試；只算授課再扣始業式、休業式、學校活動（模擬考預設列為上課）；照學分算不扣', () => {
  assert.deepEqual([...DEFAULT_MODE_RULES.broad], ['holiday', 'typhoon', 'exam']);
  assert.deepEqual([...DEFAULT_MODE_RULES.narrow], ['holiday', 'typhoon', 'opening', 'closing', 'exam', 'activity']);
  assert.deepEqual([...DEFAULT_MODE_RULES.loose], []);
  // 包含關係保證 實際 ≤ 應上 ≤ 表定
  for (const t of DEFAULT_MODE_RULES.broad) assert.ok(DEFAULT_MODE_RULES.narrow.includes(t));
});

test('標準答案：三種節數與各類扣除（含始業式第1～3節、休業式只上半天）', () => {
  const r = computeClass(modeInput(marks));
  assert.equal(r.meta.weekRule, 'whole');
  // 數學 3×8＝24；到校都算 24−假日2−考試1＝21；只算授課 24−始業式2−假日2−考試1−活動1＝18
  assert.deepEqual(subjectOf(r, '數學').totals, { loose: 24, broad: 21, narrow: 18 });
  assert.deepEqual(subjectOf(r, '數學').deductedByType.broad, { holiday: 2, exam: 1 });
  assert.deepEqual(subjectOf(r, '數學').deductedByType.narrow, { opening: 2, holiday: 2, exam: 1, activity: 1 });
  // 國文 1×8＝8；到校都算 8−假日1＝7；只算授課再扣始業式1＝6
  assert.deepEqual(subjectOf(r, '國文').totals, { loose: 8, broad: 7, narrow: 6 });
  // 英文 2×8＝16；到校都算 16；只算授課 16−模擬考2＝14（本檔的 narrow 勾了模擬考）
  assert.deepEqual(subjectOf(r, '英文').totals, { loose: 16, broad: 16, narrow: 14 });
  // 物理 1×8＝8；兩種都扣颱風假1＝7
  assert.deepEqual(subjectOf(r, '物理').totals, { loose: 8, broad: 7, narrow: 7 });
  // 音樂（單雙週，學分無法推算，暫以逐節計數）：休業式下午那節沒有課，兩種都扣
  assert.deepEqual(subjectOf(r, '音樂').deductedByType.narrow, { closing: 1 });
  assert.deepEqual(subjectOf(r, '音樂').deductedByType.broad, { closing: 1 });
  assert.deepEqual(subjectOf(r, '音樂').totals, { loose: 4, broad: 3, narrow: 3 });
  // 每一科都必須 實際 ≤ 應上 ≤ 表定
  for (const s of r.subjects) assert.ok(s.totals.narrow <= s.totals.broad && s.totals.broad <= s.totals.loose, s.subject);
  assert.deepEqual(r.meta.ceremonies, [
    { type: 'opening', date: '2026-09-07', periods: ['1', '2', '3'], source: 'semester' },
    { type: 'closing', date: '2026-10-30', periods: ['1', '2', '3', '4'], source: 'semester' },
    { type: 'closing', date: '2026-10-30', periods: ['5', '6', '7'], source: 'fixed', noClass: true },
  ]);
  assert.ok(!r.anomalies.some((a) => a.code === 'mode_rules_not_nested' || a.code.startsWith('ceremony_')));
});

test('表定上課節數：3 學分、學期跨 21 週（兩端零星週）＝63 節', () => {
  // 09/02（三）開學～116/01/20（三）休業式：08/31 那週到 01/18 那週共 21 週
  const r = computeClass(modeInput({
    semester: { startDate: '2026-09-02', endDate: '2027-01-20' },
    timetableVersions: [{ id: 'v1', startDate: '2026-09-02', endDate: '2027-01-20', cells: { 1: { 4: T('地理') }, 3: { 4: T('地理') }, 5: { 4: T('地理') } } }],
  }));
  assert.equal(r.meta.weeks, 21);
  const g = subjectOf(r, '地理');
  assert.equal(g.credits, 3);
  assert.equal(g.totals.loose, 63);
  assert.equal(g.creditFormula, '3學分×21週（含零星週2週，算整週）＝63');
  // 第4節不在始業式第1～3節；休業式 01/20（三）第4節是上午：只算授課扣 1 節，到校都算留在分母
  assert.equal(g.totals.narrow, 62);
  assert.equal(g.totals.broad, 63);
});

test('缺席落在始業式節次：只算授課不計（該節不在分母），到校都算、照學分算要計', () => {
  const r = computeClass(modeInput({
    absences: [
      { id: 'o1', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' },
      { id: 'o2', studentId: 's1', date: '2026-09-14', period: 1, type: '曠課' },
    ],
  }));
  const a = r.students[0].absences.find((x) => x.id === 'o1');
  assert.deepEqual(a.counted, { narrow: false, broad: true, loose: true });
  assert.equal(a.deductions[0].type, 'opening');
  const m = studentSubject(r, '數學').modes;
  assert.equal(m.loose.noExclusion.numerator, 2);
  assert.equal(m.broad.noExclusion.numerator, 2);
  assert.equal(m.narrow.noExclusion.numerator, 1);
});

test('颱風假與始業式同一天：同一節只扣一次，總節數不變，扣除原因歸到排在前面的颱風假', () => {
  const r = computeClass(modeInput({ dayMarks: [{ date: '2026-09-07', type: 'typhoon', label: '颱風停課' }] }));
  const m = subjectOf(r, '數學');
  assert.deepEqual(m.totals, { loose: 24, broad: 22, narrow: 22 });
  assert.deepEqual(m.deductedByType.narrow, { typhoon: 2 });
  // 該節同時列出兩個原因供追溯
  assert.deepEqual(m.sessions[0].deductions.map((d) => d.type).sort(), ['opening', 'typhoon']);
});

test('行事曆有始業式標記時，以行事曆為準（不再由開學日自動產生）', () => {
  const r = computeClass(modeInput({
    periodMarks: [{ date: '2026-09-08', periods: [1, 2], kind: 'opening', label: '始業式（行事曆）', source: 'ICS' }],
  }));
  assert.deepEqual(subjectOf(r, '數學').totals, { loose: 24, broad: 24, narrow: 24 });
  assert.deepEqual(subjectOf(r, '英文').totals, { loose: 16, broad: 16, narrow: 14 });
  assert.deepEqual(r.meta.ceremonies[0], { type: 'opening', date: '2026-09-08', periods: ['1', '2'], source: 'calendar' });
});

test('ceremonies 設定：可關閉、可指定日期與節次', () => {
  const off = computeClass(modeInput({ ceremonies: { opening: false, closing: false } }));
  assert.deepEqual(subjectOf(off, '數學').totals, { loose: 24, broad: 24, narrow: 24 });
  // 停用的是「扣休業式上午」；下午沒有課是事實，仍在
  assert.deepEqual(off.meta.ceremonies, [{ type: 'closing', date: '2026-10-30', periods: ['5', '6', '7'], source: 'fixed', noClass: true }]);
  const set = computeClass(modeInput({ ceremonies: { opening: { date: '2026-09-08', periods: [1] }, closing: { date: '2026-10-29' } } }));
  // 始業式 09/08（二）第1節：英文 1；休業式 10/29（四）上午第1～4節：物理 1
  assert.deepEqual(subjectOf(set, '英文').totals, { loose: 16, broad: 16, narrow: 15 });
  assert.deepEqual(subjectOf(set, '物理').totals, { loose: 8, broad: 8, narrow: 7 });
  assert.deepEqual(subjectOf(set, '數學').totals, { loose: 24, broad: 24, narrow: 24 });
  assert.equal(set.meta.ceremonies[0].source, 'settings');
});

test('始業式不是上課日（週六）→ 不扣並提示；日期在學期外 → 錯誤', () => {
  const r = computeClass(modeInput({ ceremonies: { opening: { date: '2026-09-12' } } }));
  assert.ok(r.anomalies.some((a) => a.code === 'ceremony_not_school_day' && a.type === 'opening'));
  assert.deepEqual(subjectOf(r, '數學').totals.broad, 24);
  const bad = computeClass(modeInput({ ceremonies: { closing: { date: '2026-11-30' } } }));
  assert.ok(bad.anomalies.some((a) => a.code === 'ceremony_invalid_date' && a.type === 'closing'));
});

test('使用者改勾讓扣除不再逐層包含 → 提示可能違反 實際 ≤ 應上 ≤ 表定', () => {
  const r = computeClass(modeInput({ modeRules: { broad: ['holiday', 'typhoon', 'opening', 'closing', 'exam'], narrow: ['holiday'] } }));
  const w = r.anomalies.find((a) => a.code === 'mode_rules_not_nested');
  assert.ok(w);
  assert.deepEqual(w.pairs, [['broad', 'narrow']]);
  assert.deepEqual(codes(computeClass(modeInput()).anomalies).filter((c) => c === 'mode_rules_not_nested'), []);
});
