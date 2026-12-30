// 缺曠引擎測試。學生、班級、導師全部虛構；格式照學校系統匯出的 .xls 欄位自編。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildXls, attendanceRow, ATTENDANCE_HEADER, isoToSerial } from './helpers/xls-builder.js';
import { baseInput } from './fixtures.js';
import {
  readXls, excelSerialToIso, openCfb, parseAttendanceXls, parseAttendanceRows, analyzeAttendance, parseAttendanceDate, periodFromHeader,
  classifyCode, attendanceDetails, toEngineAbsences, toEngineStudents, reconcileWithEngine, engineSupport,
  DEFAULT_ATTENDANCE_RULES, verifyAttendance, buildAttendance,
} from '../src/attendance/index.js';
import { computeClass, COUNTED_LEAVE_TYPES, normalizeLeaveType } from '../src/index.js';
import { isoOfCell, locateColumns } from '../src/attendance/verify.js';

// ───────────── 虛構樣本 ─────────────
// 甲生（座號1）：涵蓋所有假別、第 0／8／9 節、同日多節
// 乙生（座號2）：重複列（同假別）、衝突列（不同假別）、未知假別「假」
// 丙生（座號3）：只有第 0、8、9 節與不計入假別 → 計入 0
const A = { seat: '01', no: '900001', name: '虛構甲' };
const B = { seat: '02', no: '900002', name: '虛構乙' };
const C = { seat: '03', no: '900003', name: '虛構丙' };

function sampleRows() {
  return [
    ATTENDANCE_HEADER,
    attendanceRow({ ...A, date: '2026-09-07', cells: { 0: '遲', 1: '曠', 2: '曠', 3: '事', 9: '自' } }), // 週一
    attendanceRow({ ...A, date: '2026-09-08', cells: { 1: '病', 2: '病', 3: '病', 4: '病', 5: '病', 6: '病', 7: '病', 8: '病' } }),
    attendanceRow({ ...A, date: '2026-09-09', cells: { 4: '公', 5: '理', 6: '缺', 7: '事', 8: '曠', 9: '缺' } }),
    attendanceRow({ ...A, date: '2026-09-10', cells: { 1: '喪', 2: '早', 0: '缺', 7: '曠' } }),
    ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''], // 空白列
    attendanceRow({ ...B, date: '2026-09-07', cells: { 1: '曠', 2: '事' } }),
    attendanceRow({ ...B, date: '2026-09-07', cells: { 1: '曠', 3: '事' } }), // 重複列：第1節同假別、第3節新格
    attendanceRow({ ...B, date: '2026-09-14', cells: { 2: '事' } }),
    attendanceRow({ ...B, date: '2026-09-14', cells: { 2: '病' } }), // 衝突：以前一列「事」為準
    attendanceRow({ ...B, date: '2026-09-15', cells: { 1: '假' } }), // 未知假別
    attendanceRow({ ...B, date: '2026-09-16', weekday: '五', cells: { 1: '曠' } }), // 星期不符（9/16 是週三）
    attendanceRow({ ...C, date: '2026-09-07', cells: { 0: '曠', 8: '事', 9: '曠' } }),
    attendanceRow({ ...C, date: '2026-09-08', cells: { 1: '遲', 2: '公' } }),
  ];
}

const analyze = (rows) => analyzeAttendance({ rows, preview: parseAttendanceRows(rows) });
const stu = (a, no) => a.attendance.students.find((s) => s.student.studentNo === no);
const type = (s, key) => s.types.find((t) => t.key === key);

// ───────────── .xls 讀取 ─────────────

test('xls：BIFF5（Big5 文字、學校匯出格式）讀回與原始內容一致', () => {
  const rows = sampleRows();
  const wb = readXls(buildXls([{ name: '缺曠', rows }], { biff: 5 }));
  assert.equal(wb.biff, 5);
  assert.equal(wb.codepage, 950);
  assert.equal(wb.sheets[0].name, '缺曠');
  assert.deepEqual(wb.sheets[0].rows[0], ATTENDANCE_HEADER);
  assert.deepEqual(wb.sheets[0].rows[1], rows[1]);
  assert.equal(excelSerialToIso(wb.sheets[0].rows[1][6]), '2026-09-07');
});

test('xls：BIFF8 共用字串表跨 CONTINUE 分段、RK 數字也讀得對', () => {
  const rows = [['名稱', '數'], ...Array.from({ length: 40 }, (_, i) => [`虛構字串第${i}號甲乙丙丁戊己庚辛`, i * 3])];
  const wb = readXls(buildXls([{ name: 'S1', rows }, { name: 'S2', rows: [['二', 1.5]] }], { biff: 8, sstChunk: 101, rk: true }));
  assert.equal(wb.biff, 8);
  assert.equal(wb.sheets.length, 2);
  assert.deepEqual(wb.sheets[0].rows, rows);
  assert.deepEqual(wb.sheets[1].rows, [['二', 1.5]]);
});

test('xls：不是 OLE 檔、不是缺曠格式時給清楚的錯誤', () => {
  assert.throws(() => readXls(new TextEncoder().encode('hello world'.repeat(100))), /不是有效的 \.xls/);
  assert.throws(() => parseAttendanceXls(buildXls([{ name: 'x', rows: [['甲', '乙'], ['1', '2']] }])), /沒有缺曠記錄格式/);
  const cfb = openCfb(buildXls([{ name: 'x', rows: [['a']] }]));
  assert.deepEqual(cfb.names, ['Book']);
});

test('日期與欄名：Excel 序號、民國、西元；o／一～九／第N節', () => {
  assert.equal(excelSerialToIso(isoToSerial('2026-12-11')), '2026-12-11');
  assert.equal(excelSerialToIso(isoToSerial('2027-01-19') + 0.75), '2027-01-19');
  assert.equal(parseAttendanceDate('115/8/31'), '2026-08-31');
  assert.equal(parseAttendanceDate('1150831'), '2026-08-31');
  assert.equal(parseAttendanceDate('2026-08-31'), '2026-08-31');
  assert.equal(parseAttendanceDate('115/2/30'), null);
  assert.deepEqual(['o', 'O', '0', '早自習', '一', '五', '九', '第3節', '７'].map(periodFromHeader), [0, 0, 0, 0, 1, 5, 9, 3, 7]);
  assert.equal(periodFromHeader('週別'), null);
  assert.equal(periodFromHeader('十'), null);
});

test('日期欄是數字（#42）：7 位民國、8 位西元先判斷，其餘才當序號；序號超出合理年份＝看不懂', () => {
  assert.equal(parseAttendanceDate(1150907), '2026-09-07');
  assert.equal(parseAttendanceDate(20260908), '2026-09-08');
  assert.equal(parseAttendanceDate(1150230), null);           // 民國 115/2/30 不存在
  assert.equal(parseAttendanceDate(isoToSerial('2026-09-07')), '2026-09-07');
  assert.equal(excelSerialToIso(1150907), null);               // 當序號是 5051 年 → 不合理
  assert.equal(excelSerialToIso(200000), null);
  // 整份檔：日期欄是數字，讀成正確日期；超出範圍的序號列為日期無效（不靜默丟格）
  const rows = [ATTENDANCE_HEADER,
    attendanceRow({ ...A, date: '2026-09-07', cells: { 1: '曠' } }),
    attendanceRow({ ...A, date: '2026-09-08', cells: { 2: '曠' } }),
    attendanceRow({ ...A, date: '2026-09-09', cells: { 3: '曠' } })];
  rows[1][6] = 1150907;
  rows[2][6] = 20260908;
  rows[3][6] = 500000;
  const a = analyzeAttendance(parseAttendanceXls(buildXls([{ name: 's', rows }])));
  assert.deepEqual(a.preview.records.map((r) => r.date), ['2026-09-07', '2026-09-08']);
  assert.deepEqual(a.preview.anomalies.filter((x) => x.code === 'invalid_date').map((x) => x.row), [4]);
  assert.deepEqual(a.preview.dateRange, { from: '2026-09-07', to: '2026-09-08' });
  assert.ok(a.verification.ok);
});

test('核對（#42）：計入缺席落在學期外，另列在 notices，不算不一致', () => {
  const rows = [ATTENDANCE_HEADER, attendanceRow({ ...A, date: '2026-08-24', cells: { 1: '曠' } })];
  const a = analyze(rows);
  const absences = toEngineAbsences(a);
  const input = baseInput({ students: toEngineStudents(a), absences });
  const r = reconcileWithEngine(absences, computeClass(input));
  assert.equal(r.ok, true);
  assert.deepEqual(r.notices.map((i) => i.code), ['outside_semester']);
});

test('驗算路徑 B（#47）：標題列有「日期」、同一天寫成序號與文字、全形欄名，兩條路徑一致', () => {
  const title = ['115學年度第1學期 缺曠明細', null, null, null, null, null, '日期', '115/09/01~115/09/30'];
  const head = ATTENDANCE_HEADER.map((h) => (h === 'o' ? 'ｏ' : h === '三' ? '第３節' : h));
  const r1 = attendanceRow({ ...A, date: '2026-09-07', cells: { 0: '曠', 1: '曠', 3: '事' } });
  const r2 = attendanceRow({ ...A, date: '2026-09-07', cells: { 1: '曠', 2: '事' } });
  r2[6] = '115/09/07';                                              // 同一天，寫成文字
  const r3 = attendanceRow({ ...A, date: '2026-09-08', cells: { 4: '曠' } });
  r3[6] = 1150908;                                                  // 民國數字
  const a = analyzeAttendance(parseAttendanceXls(buildXls([{ name: 's', rows: [title, head, r1, r2, r3] }])));
  assert.equal(a.preview.headerRow, 2);
  assert.equal(a.attendance.totals.duplicates, 1);
  assert.equal(stu(a, A.no).total, 5);
  assert.ok(a.verification.ok, JSON.stringify(a.verification.checks.filter((c) => !c.ok)));
});

test('驗算路徑 B 的日期與表頭判讀（獨立實作）與匯入判讀結果一致（#47）', () => {
  const samples = [isoToSerial('2026-09-07'), isoToSerial('2026-09-07') + 0.4, 1150907, 20260908, 1150230, 500000, 30,
    '115/9/7', '115/09/07', '2026-09-07', '2026/9/7', '115年9月7日', '115.9.7', '1150907', '20260907', '１１５/９/７', '115/2/30', '明天', ''];
  for (const v of samples) assert.equal(isoOfCell(v), parseAttendanceDate(v), `日期 ${JSON.stringify(v)}`);
  const title = ['標題', '日期'];
  assert.equal(locateColumns([title, ATTENDANCE_HEADER]).hi, 1);
  assert.equal(locateColumns([['日期', '學號']]), null, '沒有節次欄不是表頭');
});

// ───────────── 假別代碼 ─────────────

test('假別代碼表：每個代碼的對應與預設計入規則（鎖定，改了要同步改 SPEC）', () => {
  const map = Object.fromEntries(['曠', '事', '缺', '病', '公', '理', '遲', '自', '喪', '早', '曠課', '事假', '假', ''].map((c) => [c, classifyCode(c).type]));
  assert.deepEqual(map, { 曠: 'absent', 事: 'personal', 缺: 'missing', 病: 'sick', 公: 'official', 理: 'menstrual', 遲: 'late', 自: 'self', 喪: 'bereavement', 早: 'early', 曠課: 'absent', 事假: 'personal', 假: null, '': null });
  assert.deepEqual([...DEFAULT_ATTENDANCE_RULES.countedPeriods], [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([...DEFAULT_ATTENDANCE_RULES.countedTypes], ['absent', 'personal', 'missing']);
  assert.deepEqual([...DEFAULT_ATTENDANCE_RULES.periods], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // 每科計算（computeClass）的計入假別與缺曠規則一致
  assert.deepEqual([...COUNTED_LEAVE_TYPES].sort(), [...DEFAULT_ATTENDANCE_RULES.countedTypes].sort());
  assert.deepEqual(engineSupport(), { ok: true, unsupported: [] });
  assert.deepEqual(engineSupport({ countedTypes: ['absent', 'sick'] }), { ok: false, unsupported: ['sick'] });
  assert.deepEqual(['缺', '遲到', '早退', '自'].map(normalizeLeaveType), ['missing', 'late', 'early', 'self']);
});

// ───────────── 解析與異常 ─────────────

test('解析：完整保留第 0～9 節每一格，異常逐項列出不丟資料', () => {
  const pv = parseAttendanceRows(sampleRows());
  assert.equal(pv.headerRow, 1);
  assert.equal(pv.students.length, 3);
  assert.equal(pv.stats.blankRows, 1);
  assert.equal(pv.stats.dataRows, 12);
  assert.equal(pv.stats.rawCells, 5 + 8 + 6 + 4 + 2 + 2 + 1 + 1 + 1 + 1 + 3 + 2);
  assert.equal(pv.stats.records, pv.stats.rawCells); // 每一格都成為一筆記錄（含重複）
  assert.equal(pv.stats.duplicates, 2);
  const codes = pv.anomalies.map((a) => a.code).sort();
  assert.deepEqual(codes, ['blank_rows', 'conflicting_cell', 'duplicate_cell', 'duplicate_row', 'duplicate_row', 'unknown_code', 'weekday_mismatch']);
  assert.equal(pv.anomalies.find((a) => a.code === 'conflicting_cell').severity, 'error');
  assert.equal(pv.anomalies.find((a) => a.code === 'unknown_code').severity, 'error');
  const p0 = pv.records.filter((r) => r.period === 0).length;
  const p9 = pv.records.filter((r) => r.period === 9).length;
  assert.equal(p0, 3);
  assert.equal(p9, 3);
  const rec = pv.records.find((r) => r.studentKey === '900001' && r.date === '2026-09-07' && r.period === 1);
  assert.deepEqual([rec.row, rec.code, rec.type, rec.weekday, rec.week], [2, '曠', 'absent', 1, '1']);
  assert.equal(rec.registered, '2026-09-07');
});

test('解析：日期看不懂、沒有學號座號的列列為錯誤，格數另計', () => {
  const rows = sampleRows();
  rows.push(['301', '高三虛構班', '', '', '無名', '', '', '1', '一', '', '曠', '', '', '', '', '', '', '', '', '']);
  rows.push(['301', '高三虛構班', '04', '900004', '虛構丁', '', '亂寫', '1', '一', '', '曠', '事', '', '', '', '', '', '', '', '']);
  const a = analyze(rows);
  assert.equal(a.preview.stats.invalidRows, 2);
  assert.equal(a.preview.stats.droppedCells, 3);
  assert.ok(a.preview.anomalies.some((x) => x.code === 'missing_student'));
  assert.ok(a.preview.anomalies.some((x) => x.code === 'invalid_date'));
  assert.equal(a.verification.ok, true);
});

// ───────────── 檢核（兩套數字） ─────────────

test('檢核：全部節次與計入 1/3（第1～7節 × 曠事缺）分開，數字逐格正確', () => {
  const a = analyze(sampleRows());
  assert.equal(a.verification.ok, true, JSON.stringify(a.verification.mismatches));
  const sa = stu(a, '900001');
  // 全部：遲1 曠4(1,2,8,7) 事2 自1 病8 公1 理1 缺3(6,9,0) 喪1 早1
  assert.equal(sa.total, 23);
  assert.deepEqual(Object.fromEntries(sa.types.map((t) => [t.key, t.total])), { absent: 4, personal: 2, missing: 3, sick: 8, official: 1, menstrual: 1, bereavement: 1, late: 1, early: 1, self: 1 });
  // 計入：曠(9/7 第1、2節、9/10 第7節)=3；事(9/7 第3、9/9 第7)=2；缺(9/9 第6)=1；曠第8節、缺第0／9節不計
  assert.equal(sa.counted, 6);
  assert.deepEqual(sa.countedByType, { absent: 3, personal: 2, missing: 1 });
  assert.equal(type(sa, 'absent').periods[8], 1);
  assert.equal(type(sa, 'missing').periods[0], 1);
  assert.equal(type(sa, 'missing').periods[9], 1);
  assert.equal(type(sa, 'sick').countedTotal, 0);
  assert.deepEqual(sa.byPeriod, { 0: 2, 1: 3, 2: 3, 3: 2, 4: 2, 5: 2, 6: 2, 7: 3, 8: 2, 9: 2 });
  // 乙：重複不重算、衝突以第一筆為準、未知假別記錄但不計入
  const sb = stu(a, '900002');
  assert.equal(sb.total, 6); // 9/7：1曠 2事 3事；9/14：2事；9/15：1假；9/16：1曠
  assert.equal(sb.counted, 5);
  assert.equal(sb.duplicates.length, 2);
  assert.equal(type(sb, '?假').total, 1);
  assert.equal(type(sb, '?假').countedTotal, 0);
  assert.equal(sb.records.find((r) => r.date === '2026-09-14').code, '事');
  // 丙：第 0／8／9 節的曠事都不計入
  const sc = stu(a, '900003');
  assert.equal(sc.total, 5);
  assert.equal(sc.counted, 0);
  assert.equal(a.attendance.totals.counted, 11);
  assert.equal(a.attendance.totals.records, 34);
});

test('明細：點假別列出日期、星期、節次與計入原因；可再限定節次', () => {
  const a = analyze(sampleRows());
  const d = attendanceDetails(a.attendance, '900001', 'missing');
  assert.deepEqual(d.map((r) => [r.date, r.weekday, r.period, r.counted, r.reason]), [
    ['2026-09-09', 3, 6, true, 'counted'],
    ['2026-09-09', 3, 9, false, 'period_not_counted'],
    ['2026-09-10', 4, 0, false, 'period_not_counted'],
  ]);
  assert.equal(d[1].reasonText, '第9節不計入 1/3');
  const sick = attendanceDetails(a.attendance, '900001', 'sick', { period: 8 });
  assert.deepEqual(sick.map((r) => [r.date, r.reasonText]), [['2026-09-08', '第8節不計入 1/3']]);
  assert.equal(attendanceDetails(a.attendance, '900001', 'official')[0].reasonText, '公假不計入 1/3');
  assert.equal(attendanceDetails(a.attendance, '900001', null, { countedOnly: true }).length, 6);
  assert.deepEqual(attendanceDetails(a.attendance, 'nobody', 'absent'), []);
});

test('規則可設定：計入節次與假別集中一處，改了兩條路徑同步', () => {
  const rows = sampleRows();
  const a = analyzeAttendance({ rows, preview: parseAttendanceRows(rows) }, { countedPeriods: [0, 1, 2, 3, 4, 5, 6, 7, 8], countedTypes: ['absent', 'personal'] });
  assert.equal(a.verification.ok, true);
  // 甲：曠 1,2,7 = 3（第 8 節固定不計）；事 3,7 = 2；缺不計
  assert.equal(stu(a, '900001').counted, 5);
  // 丙：曠第0節計入；第8節固定不計，第9節沒勾
  assert.equal(stu(a, '900003').counted, 1);
});

// ───────────── 驗算機制 ─────────────

test('驗算：彙總被竄改（多算、少算、搬節次）一律抓到，並拒絕交給每科計算', () => {
  const tamper = [
    (s) => { s.counted += 1; },
    (s) => { s.types[0].periods[1] -= 1; s.types[0].periods[8] += 1; }, // 合計不變、只搬節次
    (s) => { s.records.pop(); },
    (s) => { s.types.find((t) => t.key === 'sick').countedTotal = 1; s.counted += 1; },
  ];
  for (const f of tamper) {
    const rows = sampleRows();
    const preview = parseAttendanceRows(rows);
    const att = buildAttendance(preview);
    f(att.students.find((s) => s.student.studentNo === '900001'));
    const v = verifyAttendance(rows, preview, att, att.rules);
    assert.equal(v.ok, false);
    assert.equal(v.studentOk['900001'], false);
    assert.equal(v.studentOk['900003'], true);
    assert.throws(() => toEngineAbsences({ attendance: att, verification: v }), /驗算未通過/);
  }
});

test('驗算：解析漏掉一格（模擬匯入 Bug）也會不一致', () => {
  const rows = sampleRows();
  const preview = parseAttendanceRows(rows);
  preview.records = preview.records.filter((r) => !(r.studentKey === '900003' && r.period === 9));
  const att = buildAttendance(preview);
  const v = verifyAttendance(rows, preview, att, att.rules);
  assert.equal(v.ok, false);
  assert.ok(v.checks.some((c) => !c.ok && c.name.startsWith('原始非空格數')));
});

// ───────────── 銜接每科計算 ─────────────

test('銜接：計入的缺席（含「缺」）交給 computeClass，逐筆核對一致；「缺」計入分子', () => {
  // 虛構學期 2026-09-07～10-30；週一 第1、2節數學、第3節國文；週二 第1、2節英文、第3節自主學習
  const rows = [
    ATTENDANCE_HEADER,
    attendanceRow({ ...A, date: '2026-09-07', cells: { 0: '曠', 1: '曠', 2: '缺', 3: '事', 8: '曠', 9: '自' } }),
    attendanceRow({ ...A, date: '2026-09-08', cells: { 1: '病', 2: '曠', 3: '事' } }),
    attendanceRow({ ...A, date: '2026-09-14', cells: { 1: '缺', 2: '遲' } }),
  ];
  const a = analyzeAttendance(parseAttendanceXls(buildXls([{ name: '缺曠', rows }])));
  assert.equal(a.verification.ok, true);
  assert.equal(stu(a, '900001').counted, 6); // 9/7 1,2,3；9/8 2,3；9/14 1
  const absences = toEngineAbsences(a);
  assert.equal(absences.length, 8); // 計入 6 節＋曠課累計要算的第 0、8 節曠課（#44）
  const result = computeClass(baseInput({ students: toEngineStudents(a), absences }));
  const rec = reconcileWithEngine(absences, result);
  assert.equal(rec.ok, true, JSON.stringify(rec.issues));
  assert.deepEqual(rec.statusCount, { counted: 5, non_credit: 1, non_counted_period: 2 }); // 9/8 第3節是自主學習（無學分）
  assert.equal(result.students[0].absentTotal, 4); // 曠 9/7 1；9/8 2；缺 9/7 2；9/14 1（第 0、8 節不算，2026-12-27 定案）
  assert.deepEqual(result.students[0].anomalies, [], '第 0、8 節沒課是常態，不列異常');
  const math = result.students[0].subjects.find((s) => s.subject === '數學').modes.loose.noExclusion;
  assert.deepEqual([math.absent, math.personal, math.missing, math.numerator], [1, 0, 2, 3]);
  assert.match(math.formula, /^\(1 \+ 0 \+ 2\) × 3 = 9/);
  // include 'all'：全部 11 格都是引擎認得的假別，都帶入；不計入的由引擎判為不計入，分子不變
  const all = toEngineAbsences(a, { include: 'all' });
  assert.equal(all.length, 11);
  const r2 = computeClass(baseInput({ students: toEngineStudents(a), absences: all }));
  assert.equal(r2.students[0].subjects.find((s) => s.subject === '數學').modes.loose.noExclusion.numerator, 3);
});

test('銜接：缺曠規則計入、每科計算卻不計入的假別，整批拒絕轉交（不給少算的結果）', () => {
  const rows = [ATTENDANCE_HEADER, attendanceRow({ ...A, date: '2026-09-07', cells: { 1: '曠', 2: '病' } })];
  const a = analyzeAttendanceRules(rows, { countedTypes: ['absent', 'sick'] });
  assert.equal(a.verification.ok, true);
  assert.equal(stu(a, '900001').counted, 2);
  assert.throws(() => toEngineAbsences(a), /1 節「病假」要計入 1\/3/);
});

const analyzeAttendanceRules = (rows, rules) => analyzeAttendance({ rows, preview: parseAttendanceRows(rows) }, rules);

test('銜接：引擎判為假別不計入時，核對會標出不一致', () => {
  const fake = [{ id: 'x1', studentId: '900001', date: '2026-09-07', period: 1, type: 'sick' }];
  const result = computeClass(baseInput({ students: [{ id: '900001', name: '虛構甲' }], absences: fake }));
  const rec = reconcileWithEngine(fake, result);
  assert.equal(rec.ok, false);
  assert.match(rec.issues[0].message, /not_counted_type/);
  assert.equal(reconcileWithEngine([{ id: 'zz', date: '2026-09-07', period: 1, type: 'absent' }], result).ok, false);
});

test('姓名含 Big5 擴充字／造字區：匯入時提醒核對姓名；一般姓名不提醒', () => {
  const odd = new TextDecoder('big5').decode(new Uint8Array([0x98, 0x51])); // 擴充區的字，各系統解出來不同
  const read = (name) => parseAttendanceXls(buildXls([{ name: 's', rows: [ATTENDANCE_HEADER,
    attendanceRow({ seat: 7, no: 'S007', name, date: '2026-09-07', cells: { 1: '曠' } })] }])).preview;
  const flagged = (p) => p.anomalies.filter((a) => a.code === 'name_extended_chars');
  assert.equal(flagged(read(`虛${odd}名`)).length, 1);
  assert.match(flagged(read(`虛${odd}名`))[0].message, /座號 7 /);
  assert.equal(flagged(read('虛構名')).length, 0);
});
