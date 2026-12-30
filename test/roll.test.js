// 週課表出缺補登（app/roll.js、model.js 的疊加、app/views/roll.js）。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, attendanceState, engineInput, normalizeData, addDays, newClass } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';
import {
  PRESENT, RESET, BRUSHES, overlayOf, baseCodes, effectiveCode, cellKey, planBrush, strokeMode, toEvents, undoLast, diffRows, diffCsv, parseSeats, planCopyWeek, rollAbsences, planCopyUntil, rectCells,
} from '../app/roll.js';
import { rollView, weekModel, fullDiff } from '../app/views/roll.js';
import { classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { effectiveAttendance } from '../app/roll.js';
import { attendanceTab } from '../app/views/attendance.js';

const A = { cls: '101', clsName: '高一甲班' };
const file = (rows) => buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]);
let n = 0;
const ev = (o) => ({ id: `e${++n}`, batch: `b${n}`, at: `2026-12-1${n % 9}T08:00:00Z`, ...o });
const cell = (sid, date, period) => ({ studentId: sid, date, period });

test('疊加層：同一格以最後一筆為準；還原（空字串）拿掉；「到」蓋掉底稿', () => {
  const cls = { rollEdits: [
    ev({ ...cell('s1', '2026-11-03', 2), code: '曠' }),
    ev({ ...cell('s1', '2026-11-03', 2), code: '事' }),
    ev({ ...cell('s1', '2026-11-03', 3), code: '病' }),
    ev({ ...cell('s1', '2026-11-03', 3), code: RESET }),
    ev({ ...cell('s2', '2026-11-03', 2), code: PRESENT }),
  ] };
  const o = overlayOf(cls);
  assert.equal(o.get(cellKey('s1', '2026-11-03', 2)).code, '事');
  assert.equal(o.has(cellKey('s1', '2026-11-03', 3)), false);
  assert.equal(o.get(cellKey('s2', '2026-11-03', 2)).code, PRESENT);
  const base = new Map([[cellKey('s2', '2026-11-03', 2), { code: '曠', src: '匯入' }], [cellKey('s1', '2026-11-03', 3), { code: '遲', src: '匯入' }]]);
  assert.equal(effectiveCode(o, base, cellKey('s2', '2026-11-03', 2)), PRESENT);
  assert.equal(effectiveCode(o, base, cellKey('s1', '2026-11-03', 3)), '遲');   // 還原後回到底稿
  assert.equal(effectiveCode(o, base, cellKey('s9', '2026-11-03', 1)), '');
});

test('刷格：補上、擦掉、標出席、還原，沒有變化的格子不產生事件', () => {
  const base = new Map([[cellKey('s1', 'd', 1), { code: '曠', src: '匯入' }]]);
  const none = new Map();
  // 補上
  assert.deepEqual(planBrush([cell('s1', 'd', 2), cell('s1', 'd', 3)], '病', none, base).map((p) => p.code), ['病', '病']);
  // 和底稿一樣：不用寫
  assert.deepEqual(planBrush([cell('s1', 'd', 1)], '曠', none, base), []);
  // 沒有記錄的格子標「到」：不用寫
  assert.deepEqual(planBrush([cell('s1', 'd', 2)], PRESENT, none, base), []);
  // 底稿的缺曠標「到」：要寫
  assert.deepEqual(planBrush([cell('s1', 'd', 1)], PRESENT, none, base).map((p) => p.code), [PRESENT]);
  // 擦掉：沒有補登但有底稿 → 標出席；有補登 → 還原
  assert.deepEqual(planBrush([cell('s1', 'd', 1)], '曠', none, base, 'erase').map((p) => p.code), [PRESENT]);
  const over = overlayOf({ rollEdits: [ev({ ...cell('s1', 'd', 2), code: '事' })] });
  assert.deepEqual(planBrush([cell('s1', 'd', 2)], '事', over, base, 'erase').map((p) => p.code), [RESET]);
  assert.deepEqual(planBrush([cell('s1', 'd', 2)], RESET, over, base).map((p) => p.code), [RESET]);
  assert.deepEqual(planBrush([cell('s1', 'd', 3)], RESET, over, base), []);   // 本來就沒有補登
  // 起手那格已經是這支筆刷 → 這一筆拖曳是擦掉
  assert.equal(strokeMode(cellKey('s1', 'd', 2), '事', over, base), 'erase');
  assert.equal(strokeMode(cellKey('s1', 'd', 3), '事', over, base), 'paint');
  // 同一格重複只算一次
  assert.equal(planBrush([cell('s1', 'd', 2), cell('s1', 'd', 2)], '病', none, base).length, 1);
});

test('筆刷八種假別（#第二輪第 9 條）；「曠」按在底稿的「缺」上也能取消', () => {
  assert.deepEqual(BRUSHES.map((b) => b.code), ['曠', '事', '病', '公', '遲', '理', '喪', '調']);
  assert.deepEqual(BRUSHES.filter((b) => b.counted).map((b) => b.code), ['曠', '事']);
  const base = new Map([[cellKey('s1', 'd', 1), { code: '缺', src: '匯入' }]]);
  const none = new Map();
  assert.equal(strokeMode(cellKey('s1', 'd', 1), '曠', none, base), 'erase');
  assert.deepEqual(planBrush([cell('s1', 'd', 1)], '曠', none, base, 'erase').map((p) => p.code), [PRESENT]);
  assert.deepEqual(planBrush([cell('s1', 'd', 1)], '曠', none, base), [], '缺視同曠，不必再寫一筆');
  assert.equal(strokeMode(cellKey('s1', 'd', 1), '事', none, base), 'paint');
});

test('復原一次退一批；事件保留時間與原因', () => {
  const evs = [
    ...toEvents([cell('s1', 'd', 1)], { newId: () => 'x1', batch: 'B1', reason: '電話請假', now: '2026-12-19T01:00:00Z' }).map((e) => ({ ...e, code: '病' })),
    ...toEvents([cell('s1', 'd', 2), cell('s1', 'd', 3)], { newId: (() => { let i = 0; return () => `y${++i}`; })(), batch: 'B2', now: '2026-12-19T02:00:00Z' }).map((e) => ({ ...e, code: '曠' })),
  ];
  assert.equal(evs[0].reason, '電話請假');
  assert.equal(evs[0].at, '2026-12-19T01:00:00Z');
  assert.equal('reason' in evs[1], false);
  const one = undoLast(evs);
  assert.equal(one.undone, 2);
  assert.deepEqual(one.events.map((e) => e.batch), ['B1']);
  const two = undoLast(one.events);
  assert.equal(two.undone, 1);
  assert.equal(undoLast([]).undone, 0);
});

test('座號輸入：空白、逗號、範圍；看不懂就說哪一段', () => {
  assert.deepEqual(parseSeats('3 12 25').seats, [3, 12, 25]);
  assert.deepEqual(parseSeats('3,12、25；3').seats, [3, 12, 25]);
  assert.deepEqual(parseSeats('3-6 9').seats, [3, 4, 5, 6, 9]);
  assert.match(parseSeats('3 abc').error, /abc/);
  assert.deepEqual(parseSeats('').seats, []);
});

test('差異清單：只列和底稿不同的格；CSV 有 BOM、逗號與引號會跳脫', () => {
  const base = new Map([[cellKey('s1', '2026-11-03', 1), { code: '曠', src: '匯入' }], [cellKey('s1', '2026-11-03', 2), { code: '病', src: '匯入' }]]);
  const cls = { rollEdits: [
    ev({ ...cell('s1', '2026-11-03', 1), code: PRESENT, reason: '誤標，家長來電' }),
    ev({ ...cell('s1', '2026-11-03', 2), code: '病' }),             // 和底稿一樣：不算差異
    ev({ ...cell('s1', '2026-11-03', 3), code: '事', reason: '有"引號",逗號' }),
    ev({ ...cell('s1', '2026-11-03', 4), code: PRESENT }),           // 本來就沒有記錄：不算差異
  ] };
  const rows = diffRows(cls, base);
  assert.deepEqual(rows.map((r) => [r.period, r.was, r.now]).sort(), [[1, '曠', PRESENT], [3, '', '事']]);
  const csv = diffCsv(rows.map((r) => ({ ...r, className: '高一甲班', seat: 1, studentNo: '9150', name: '林一帆', weekday: '週二', subject: '國文' })));
  assert.ok(csv.startsWith('\ufeff班級,座號'));
  assert.match(csv, /"有""引號"",逗號"/);
  assert.match(csv, /（無記錄）/);
});

test('補登送進每科計算：補上一節、蓋掉手動登記、「到」＝不算缺席、不重複', () => {
  const d = demoData();
  const cls = d.classes[0];
  const sch = compute(d, cls, 1).schedule;
  const manual = cls.absences.find((a) => a.studentId === 's1' && a.type === '曠課');
  const before = engineInput(d, cls).absences.length;
  // s2 本來沒有缺席：找一個有課的日子補一筆曠
  const date = '2026-10-20';
  const slot = [...sch.days.get(date).values()].find((s) => s.subject === '國文');
  const period = Number(slot.period);
  cls.rollEdits = [
    ev({ ...cell('s2', date, period), code: '曠' }),
    ev({ ...cell('s1', manual.date, manual.period), code: PRESENT }),   // 把手動登記的那節改標出席
  ];
  const input = engineInput(d, cls);
  assert.equal(input.absences.length, before);   // 加一筆、減一筆
  assert.ok(input.absences.some((a) => a.studentId === 's2' && a.date === date && a.source === '週課表補登' && a.type === 'absent'));
  assert.ok(!input.absences.some((a) => a.studentId === 's1' && a.date === manual.date && String(a.period) === String(manual.period)));
  const r = compute(d, cls, 11);
  assert.ok(!r.error, r.error?.message);
  const s2 = r.students.find((s) => s.student.id === 's2');
  assert.equal(s2.absences.filter((a) => a.source === '週課表補登').length, 1);
  assert.ok(s2.absences.find((a) => a.source === '週課表補登').status === 'counted');
  // 沒被檢核的學生不送
  assert.equal(rollAbsences(overlayOf({ rollEdits: [ev({ ...cell('x', date, 1), code: '曠' })] }), new Set(['s1'])).length, 0);
});

test('補登蓋掉缺曠匯入底稿：匯入的缺席不再計入，且缺曠核對不會誤報漏收', () => {
  const d = demoData();
  const cls = d.classes[0];
  const { imp, analysis } = readAttendanceFile(file([
    attendanceRow({ ...A, seat: 6, no: '915006', name: '吳六安', date: '2026-09-07', cells: { 1: '曠', 2: '事', 3: '病' } }),
  ]), '缺曠.xls');
  applyAttendanceImport(d, imp, analysis, { id: 'att1', now: '2026-12-14T00:00:00Z' });
  const base = baseCodes(attendanceState(d, cls), cls);
  assert.equal(base.get(cellKey('s6', '2026-09-07', 1)).code, '曠');
  assert.equal(base.get(cellKey('s6', '2026-09-07', 1)).src, '匯入');
  const count = (c) => engineInput(d, c).absences.filter((a) => a.studentId === 's6' && a.date === '2026-09-07').length;
  const was = count(cls);
  assert.equal(was, 2);                           // 曠、事送去計算；病不計入，不送
  cls.rollEdits = [ev({ ...cell('s6', '2026-09-07', 1), code: PRESENT }), ev({ ...cell('s6', '2026-09-07', 3), code: '曠' })];
  assert.equal(count(cls), 2);                    // 第 1 節拿掉、第 3 節補上
  const r = compute(d, cls, 21);
  assert.ok(!r.error, r.error?.message);
  assert.ok(r.attendance.reconcile.ok, JSON.stringify(r.attendance.reconcile.issues));
  assert.ok(r.students.every((s) => !s.pendingVerify));
  // 底稿本身一格都沒被改
  assert.equal(d.attendance.imports.length, 1);
  assert.equal(attendanceState(d, cls).students[0].att.records.length, 3);
  // 差異清單：第 1 節（曠→到）、第 3 節（病→曠）
  const diff = fullDiff({ data: d }, classView(d, cls), r);
  assert.deepEqual(diff.map((x) => [x.period, x.was, x.now]).sort(), [[1, '曠', PRESENT], [3, '病', '曠']]);
});

test('複製到下週：只複製缺曠假別，沒課的日子略過，已經一樣的不重複', () => {
  const o = overlayOf({ rollEdits: [
    ev({ ...cell('s1', '2026-11-02', 1), code: '病' }),
    ev({ ...cell('s1', '2026-11-03', 2), code: '病' }),
    ev({ ...cell('s1', '2026-11-04', 2), code: PRESENT }),
    ev({ ...cell('s2', '2026-11-02', 1), code: '病' }),
  ] });
  const week = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'];
  const hasSlot = (date) => date !== '2026-11-10';   // 下週二放假
  const base = new Map();
  const r = planCopyWeek(o, 's1', week, 7, addDays, hasSlot, base);
  assert.deepEqual(r.plan.map((p) => [p.date, p.period, p.code]), [['2026-11-09', 1, '病']]);
  assert.equal(r.skipped, 1);
});

test('舊存檔沒有補登紀錄也能開；備份還原保留補登', () => {
  const d = demoData();
  d.classes[0].rollEdits = [ev({ ...cell('s1', '2026-10-20', 2), code: '病', reason: '測試' })];
  const back = normalizeData(JSON.parse(JSON.stringify(d)));
  assert.equal(back.classes[0].rollEdits.length, 1);
  assert.equal(back.classes[0].rollEdits[0].reason, '測試');
  delete back.classes[0].rollEdits;
  assert.doesNotThrow(() => engineInput(back, back.classes[0]));
  assert.deepEqual(newClass('新班').rollEdits, []);
});

test('補登頁：兩種模式都能畫出，格子與鍵盤標籤齊全；沒有 0 學分檢核對象時給提示', () => {
  const d = demoData();
  const cls = d.classes[0];
  const r = compute(d, cls, 31);
  const ui = { ...freshUi(), rollDate: '2026-11-24', rollSid: 's1', rollBrush: '曠' };
  cls.rollEdits = [ev({ ...cell('s1', '2026-11-24', 3), code: '曠' })];
  const app = { data: d, ui };
  const view = classView(d, cls);
  const a = String(rollView(app, view, r));
  assert.match(a, /週課表補登/);
  assert.match(a, /data-action="roll-cell"/);
  assert.match(a, /補登/);
  assert.match(a, /aria-label="[^"]*11\/24[^"]*第 3 節[^"]*曠課/);
  assert.match(a, /林一帆/);
  assert.match(a, /複製到/);
  const b = String(rollView({ data: d, ui: { ...ui, rollMode: 'period', rollSlot: '2026-11-24#3' } }, view, r));
  assert.match(b, /data-action="roll-seat"/);
  assert.match(b, /roll-seats/);
  assert.equal((b.match(/data-action="roll-seat"/g) ?? []).length, 12);
  const none = String(rollView(app, null, null));
  assert.match(none, /請先到第 1 步/);
  const empty = { ...view, students: [] };
  assert.match(String(rollView(app, empty, r)), /沒有 0 學分檢核對象/);
  assert.equal(weekModel(app, view, r).days.length, 5);
});

test('學生頁「缺曠檢核」併入補登：數字與各科判定一致，明細標補登，底稿被蓋掉的不列', () => {
  const d = demoData();
  const cls = d.classes[0];
  const { imp, analysis } = readAttendanceFile(file([
    attendanceRow({ ...A, seat: 2, no: '915002', name: '陳二立', date: '2026-10-20', cells: { 3: '曠', 5: '病' } }),
  ]), '缺曠.xls');
  applyAttendanceImport(d, imp, analysis, { id: 'att1', now: '2026-12-14T00:00:00Z' });
  const sch = compute(d, cls, 1).schedule;
  const slots = [...sch.days.get('2026-10-20').values()].filter((s) => Number(s.period) >= 1 && Number(s.period) <= 7);
  const [p1, p2, p3] = slots.map((s) => Number(s.period));
  const student = cls.students.find((s) => s.id === 's2');
  assert.equal(effectiveAttendance(attendanceState(d, cls).students.find((r) => r.student.id === 's2'), student, cls), null);   // 沒補登＝null
  cls.rollEdits = [
    ev({ ...cell('s2', '2026-10-20', p1), code: '事', reason: '電話請假' }),
    ev({ ...cell('s2', '2026-10-20', p2), code: '曠' }),
    ev({ ...cell('s2', '2026-10-20', 3), code: PRESENT }),   // 把底稿第 3 節的曠改成出席
  ];
  const att = attendanceState(d, cls);
  const row = att.students.find((r) => r.student.id === 's2');
  const eff = effectiveAttendance(row, student, cls);
  const r = compute(d, cls, 41);
  const s2 = r.students.find((x) => x.student.id === 's2');
  const counted = s2.absences.filter((a) => a.status === 'counted').length;
  assert.equal(eff.att.counted, counted);
  assert.equal(eff.att.records.filter((x) => x.roll).length, eff.rolled);
  assert.equal(eff.att.records.some((x) => x.period === 3 && x.code === '曠'), p1 === 3 || p2 === 3);
  const app = { data: d, ui: freshUi() };
  assert.match(String(attendanceTab(app, classView(d, cls), s2, att)), /補登/);
  app.ui.attSel = { sid: 's2', type: 'personal', period: null };   // 展開「事假」明細
  const html = String(attendanceTab(app, classView(d, cls), s2, att));
  assert.match(html, /電話請假/);
  assert.match(html, /tag ed-tag/);
  assert.match(html, /學務處底稿的兩條路徑都是/);
  // 完全沒有匯入、只有補登的學生也看得到
  cls.rollEdits.push(ev({ ...cell('s3', '2026-10-20', p1), code: '曠' }));
  const s3 = r.students.find((x) => x.student.id === 's3');
  assert.match(String(attendanceTab(app, classView(d, cls), s3, attendanceState(d, cls))), /補登/);
});

test('補登頁：點格選類別（預設）會就地顯示類別選單，筆刷連刷模式則顯示筆刷列', () => {
  const d = demoData();
  const cls = d.classes[0];
  const r = compute(d, cls, 31);
  const view = classView(d, cls);
  const base = { ...freshUi(), rollDate: '2026-11-24', rollSid: 's1' };
  const cells = [{ studentId: 's1', date: '2026-11-24', period: 2 }, { studentId: 's1', date: '2026-11-24', period: 3 }];
  const m = String(rollView({ data: d, ui: { ...base, rollMenu: { cells, x: 10, y: 20 } } }, view, r));
  assert.match(m, /class="roll-menu"/);
  assert.match(m, /已選 2 格/);
  assert.equal((m.match(/data-action="roll-menu-pick"/g) ?? []).length, 8);
  for (const word of ['出席', '早退', '還原底稿']) assert.doesNotMatch(m, new RegExp(`<span>${word}</span>`), word);
  assert.equal((m.match(/class="rc [^"]*\bpicked\b/g) ?? []).length, 2);
  assert.doesNotMatch(m, /data-action="roll-brush"/);
  const none = String(rollView({ data: d, ui: base }, view, r));
  assert.doesNotMatch(none, /class="roll-menu"/);
  const b = String(rollView({ data: d, ui: { ...base, rollTool: 'brush' } }, view, r));
  assert.match(b, /data-action="roll-brush"/);
  assert.doesNotMatch(b, /class="roll-menu"/);
});

test('差異清單 CSV 的補登時間是台灣時間（#86）', () => {
  const row = { className: '高一甲班', seat: 1, studentNo: '9150', name: '林一帆', date: '2026-03-02', weekday: '週一', period: 1, subject: '國文', was: '', now: PRESENT };
  assert.match(diffCsv([{ ...row, at: '2026-03-02T06:26:00.000Z' }]), /,2026-03-02 14:26\r\n/);
  assert.match(diffCsv([{ ...row, at: '2026-03-01T23:30:00.000Z' }]), /,2026-03-02 07:30\r\n/);   // 早上 8 點前不會變前一天
  assert.match(diffCsv([{ ...row, at: '' }]), /,\r\n$/);
});

test('複製到指定日期為止：含當天、超過的不複製也不算略過，放假照樣略過', () => {
  const o = overlayOf({ rollEdits: [ev({ ...cell('s1', '2026-11-02', 1), code: '病' }), ev({ ...cell('s1', '2026-11-04', 2), code: '事' })] });
  const week = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'];
  const r = planCopyUntil(o, 's1', week, '2026-11-17', addDays, (date) => date !== '2026-11-09', new Map());
  assert.deepEqual(r.plan.map((p) => [p.date, p.period, p.code]), [['2026-11-11', 2, '事'], ['2026-11-16', 1, '病']]);
  assert.deepEqual([r.skipped, r.weeks], [1, 2]);
  assert.equal(planCopyUntil(o, 's1', week, '2026-11-08', addDays, () => true, new Map()).plan.length, 0, '還在本週');
});

test('補登頁：有教師資料才顯示姓名（第二輪第 10 條），選單標題寫「科目・教師」', () => {
  const d = demoData();
  const c = d.classes[0];
  const r = compute(d, c, 1);
  const view = classView(d, c);
  const ui = { ...freshUi(), rollDate: '2026-11-23', rollSid: 's1' };
  const wk = weekModel({ data: d, ui, rev: 1 }, view, r);
  const day = wk.days[0];
  const slot = wk.slotAt(day, 1);
  const before = slot.teacher;
  slot.teacher = '示範師';
  const html = String(rollView({ data: d, ui: { ...ui, rollMenu: { cells: [{ studentId: 's1', date: day, period: 1 }], x: 0, y: 0 } }, rev: 1 }, view, r));
  assert.match(html, /<span class="tch">示範師<\/span>/);
  assert.match(html, new RegExp(`第 1 節 ${slot.subject}・示範師`));
  slot.teacher = before;
});

test('多選模式：兩個角落框出矩形，只含可補登的格子，順序反過來也一樣', () => {
  const days = ['d1', 'd2', 'd3'], rows = [1, 2, 3, 4];
  const usable = (d, p) => !(d === 'd2' && p === 2);
  const got = rectCells(cell('s1', 'd3', 3), cell('s1', 'd2', 2), days, rows, usable).map((c) => `${c.date}#${c.period}`);
  assert.deepEqual(got, ['d2#3', 'd3#2', 'd3#3']);
  assert.deepEqual(rectCells(cell('s1', 'd1', 1), cell('s1', 'd1', 1), days, rows, usable), [cell('s1', 'd1', 1)]);
  assert.deepEqual(rectCells(cell('s1', '別週', 1), cell('s1', 'd1', 1), days, rows, usable), []);
});

test('補登頁：多選模式開關、複製到指定日期、「缺視同曠」提示', () => {
  const d = demoData();
  const c = d.classes[0];
  const r = compute(d, c, 1);
  const page = (ui) => String(rollView({ data: d, ui: { ...freshUi(), rollDate: '2026-11-23', ...ui }, rev: 1 }, classView(d, c), r));
  const off = page({});
  assert.match(off, /data-action="roll-multi" aria-pressed="false">多選模式：關/);
  assert.match(off, /id="roll-until"/);
  assert.match(off, /data-action="roll-copy-until"/);
  assert.match(off, /缺和曠一樣先算缺課（本校規定；按「曠」即取消）/);
  const sid = c.students[0].id;
  assert.match(page({ rollMulti: true, rollSid: sid, rollAnchor: { studentId: sid, date: '2026-11-23', period: 2 } }), /起點 11\/23 第 2 節/);
  assert.doesNotMatch(page({ rollMode: 'period' }), /roll-multi/);
});

test('CSV：= + - @ 開頭的文字墊定位字元，Excel 不會當公式；其他照原樣', () => {
  const row = { className: '高一甲班', seat: 1, studentNo: '9150', name: '林一帆', date: '2026-03-02', weekday: '週一', period: 1, subject: '國文', was: '', now: '病', at: '' };
  for (const reason of ['=1+1', '+886', '-家長來電', '@導師']) assert.ok(diffCsv([{ ...row, reason }]).includes(`,"\t${reason}",`), reason);
  assert.ok(diffCsv([{ ...row, reason: '家長來電-請假' }]).includes(',家長來電-請假,'));
});
