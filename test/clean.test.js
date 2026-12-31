// 匯入資料清洗（#318）：缺曠檔與名單的常見髒資料。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';
import { compute, attendanceState } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport, analysisOf, withFixes, noOf, seatCandidates } from '../app/attendance.js';
import { prepareAttendance } from '../app/importbatch.js';
import { attPreview } from '../app/views/attendance.js';
import { parseAttendanceDate } from '../src/attendance/index.js';
import { rosterFromSheets, parseRosterFile } from '../src/import/roster.js';
import { cleanClassName } from '../src/import/clean.js';

const A = { cls: '101', clsName: '高一甲班' };
const S1 = { ...A, seat: 1, no: '915001', name: '林一帆' };
const S2 = { ...A, seat: 2, no: '915002', name: '陳二立' };
const row = (s, date = '2026-09-07', cells = { 1: '曠' }) => attendanceRow({ ...s, date, cells });
const at = (name) => ATTENDANCE_HEADER.indexOf(name);
const set = (r, name, value) => { const x = [...r]; x[at(name)] = value; return x; };
const read = (rows, header = ATTENDANCE_HEADER) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [header, ...rows] }]), '缺曠.xls');
/** 收下、而且兩條路徑驗算一致 */
const ok = (r) => {
  assert.equal(r.analysis.verification.ok, true, JSON.stringify(r.analysis.verification.checks.filter((c) => !c.ok)));
  return r.analysis.preview;
};
const periods = (data, sid) => attendanceState(data, data.classes[0]).absences.filter((a) => a.studentId === sid).map((a) => `${a.date}#${a.period}`).sort();
const holds = (data, sid, rev) => compute(data, data.classes[0], rev).students.find((s) => s.student.id === sid).subjects.some((s) => s.hold.length);
const store = (data, r) => applyAttendanceImport(data, r.imp, r.analysis);

test('#318 欄名有空白、括號、同義字：照樣認得，預覽記下改了什麼', () => {
  const header = [...ATTENDANCE_HEADER];
  header[at('學號')] = '學 號';
  header[at('日期')] = '日期(民國)';
  const p = ok(read([row(S1)], header));
  assert.equal(p.students[0].studentNo, '915001');
  assert.equal(p.records.length, 1);
  assert.equal(p.cleaned.header.n, 2);
  header[at('學號')] = '學生學號';
  assert.equal(ok(read([row(S1)], header)).students[0].studentNo, '915001');
});

test('#318 全形、引號開頭的學號：和名單同一個鍵', () => {
  for (const no of ['９１５００１', "'915001", ' 915001 ']) {
    const p = ok(read([row({ ...S1, no })]));
    assert.equal(p.students[0].key, '915001', JSON.stringify(no));
    assert.equal(p.cleaned.value.n, no.trim() === '915001' ? 0 : 1);   // 前後空白讀格子時就去掉了
    assert.equal(noOf(no), '915001');
  }
  assert.equal(noOf('915001\u200b'), '915001');
});

test('#318 日期帶星期、時間、「民國」：收下', () => {
  for (const d of ['2026-09-07 00:00:00', '115/9/7(一)', '115/9/7（一）', '民國115年09月07日', '中華民國115年9月7日', '115/9/7 星期一', '2026/09/07T08:00']) {
    assert.equal(parseAttendanceDate(d), '2026-09-07', d);
    const p = ok(read([set(row(S1), '日期', d)]));
    assert.equal(p.records[0].date, '2026-09-07', d);
    assert.equal(p.stats.invalidRows, 0);
    assert.equal(p.cleaned.date.n, 1, d);
  }
  assert.equal(parseAttendanceDate('9/7'), null);
  assert.equal(parseAttendanceDate('115/9/31(四)'), null);
});

test('#318 換頁重複標題與頁尾：略過，不算錯誤列', () => {
  const footer = (text) => { const r = ATTENDANCE_HEADER.map(() => ''); r[0] = text; return r; };
  const p = ok(read([row(S1), ATTENDANCE_HEADER, row(S2), footer('合計'), footer('製表人：虛構　列印日期：115/9/30')]));
  assert.equal(p.stats.invalidRows, 0);
  assert.equal(p.stats.dataRows, 2);
  assert.equal(p.cleaned.skipped.n, 3);
  assert.deepEqual(p.cleaned.skipped.rows, [3, 5, 6]);
  assert.equal(p.anomalies.filter((a) => a.severity === 'error').length, 0);
});

test('#318 合併儲存格：預設不採用、上一列那位暫停判定；勾了才沿用', () => {
  const blank = { ...A, seat: '', no: '', name: '' };
  const r = read([row(S1), row(blank, '2026-09-08', { 2: '曠' }), row(S2)]);
  const off = ok(r);
  assert.equal(off.merged.length, 1);
  assert.equal(off.merged[0].row, 3);
  assert.equal(off.stats.invalidRows, 1);
  const d = demoData();
  store(d, r);
  assert.equal(holds(d, 's1', 1), true);
  assert.equal(holds(d, 's2', 2), false);

  const filled = withFixes(r, { fillDown: true });
  const on = ok(filled);
  assert.equal(on.stats.invalidRows, 0);
  assert.equal(filled.imp.fillDown, true);
  const e = demoData();
  store(e, filled);
  assert.deepEqual(periods(e, 's1'), ['2026-09-07#1', '2026-09-08#2']);
  assert.equal(holds(e, 's1', 3), false);
  // 存檔只有原始格子和勾選：重新開檔照勾選重讀
  const again = analysisOf(structuredClone(e.attendance.imports[0]));
  assert.equal(again.verification.ok, true);
  assert.equal(again.attendance.totals.records, 3);
});

test('#318 空白列之後、或班級不同的無名列：不當成合併儲存格', () => {
  const blank = { ...A, seat: '', no: '', name: '' };
  const empty = ATTENDANCE_HEADER.map(() => '');
  assert.equal(ok(read([row(S1), empty, row(blank)])).merged.length, 0);
  assert.equal(ok(read([row(S1), row({ ...blank, clsName: '高一乙班', cls: '102' })])).merged.length, 0);
});

test('#318 學號對不到、班級＋座號與姓名相同：預設不採用並暫停判定；勾了才採用', () => {
  const typo = { ...S1, no: '915091' };
  const r = read([row(typo), row(S2)]);
  const d = demoData();
  assert.equal(seatCandidates(d, r.analysis).length, 1);
  const [item] = prepareAttendance(d, [r]);
  assert.equal(item.skip, null);
  store(d, item);
  assert.deepEqual(periods(d, 's1'), []);
  assert.equal(holds(d, 's1', 4), true);
  assert.equal(holds(d, 's2', 5), false);

  const e = demoData();
  store(e, withFixes(r, { seatMatch: true }));
  assert.deepEqual(periods(e, 's1'), ['2026-09-07#1']);
  assert.equal(holds(e, 's1', 6), false);
});

test('#318 只有這一位、學號又對不到：勾了就能匯入', () => {
  const r = read([row({ ...S1, no: '915091' })]);
  assert.match(prepareAttendance(demoData(), [r])[0].skip, /找不到/);
  assert.equal(prepareAttendance(demoData(), [withFixes(r, { seatMatch: true })])[0].skip, null);
});

test('#318 座號相同但姓名不同（轉出後遞補）：不建議改用座號', () => {
  const r = read([row({ ...S1, no: '915091', name: '某某某' })]);
  assert.equal(seatCandidates(demoData(), r.analysis).length, 0);
});

test('#318 全形座號、班名「高１甲」：對得到名單', () => {
  assert.equal(cleanClassName('高１甲班'), '高一甲班');
  assert.equal(cleanClassName('高三12'), '高三12');
  assert.equal(cleanClassName('高110學年度'), '高110學年度');
  const r = read([row({ cls: '', clsName: '高１甲班', seat: '０１', no: '', name: '林一帆' })]);
  ok(r);
  const d = demoData();
  store(d, r);
  assert.deepEqual(periods(d, 's1'), ['2026-09-07#1']);
});

test('#318 沒有認到學號欄：提醒改用班級＋座號', () => {
  const header = [...ATTENDANCE_HEADER];
  header[at('學號')] = '編號';
  const p = ok(read([row(S1)], header));
  assert.ok(p.anomalies.some((a) => a.code === 'no_student_no_column'));
});

test('#318 缺曠預覽：要勾的兩項預設不勾，按鈕寫節數', () => {
  const blank = { ...A, seat: '', no: '', name: '' };
  const data = demoData();
  const reads = [read([row(S1), row(blank, '2026-09-08'), row({ ...S2, no: '915092' })])];
  const view = (ui, items) => attPreview({ data, ui }, { items, failed: [], roster: null });
  const items = prepareAttendance(data, reads);
  const page = String(view({}, items).body);
  assert.match(page, /空白的學號、座號、姓名沿用上一列/);
  assert.match(page, /第 3 列 → 沿用「1 號 林一帆」/);
  assert.match(page, /學號對不到時，改用班級＋座號對名單/);
  assert.match(page, /沒勾的列不採用/);
  assert.doesNotMatch(page, /data-key="impAttFill" checked/);
  assert.match(String(view({}, items).apply), /確定匯入 2 列、2 節/);
  const on = prepareAttendance(data, reads.map((r) => withFixes(r, { fillDown: true, seatMatch: true })));
  assert.match(String(view({ impAttFill: true, impAttSeat: true }, on).apply), /確定匯入 3 列、3 節/);
  assert.match(String(view({ impAttFill: true, impAttSeat: true }, on).body), /data-key="impAttFill" checked/);
});

test('#318 沒有任何整理、建議或提醒：整塊不出現', () => {
  const data = demoData();
  const items = prepareAttendance(data, [read([row(S1)])]);
  assert.doesNotMatch(String(attPreview({ data, ui: {} }, { items, failed: [], roster: null }).body), /clean-block/);
});

const roster = (rows, head = ['班級', '座號', '學號', '姓名']) => rosterFromSheets([{ name: '名單', rows: [head, ...rows] }]);

test('#318 名單：欄名空白與括號、全形與引號學號、班名「高１甲」、換頁標題與頁尾', () => {
  const r = roster([
    ['高１甲', '１', "'９１５００１", '林一帆'],
    ['班 級', '座號', '學號', '姓名'],
    ['高一甲', 2, '915002', '陳二立'],
    ['合計', '', '', '2 人'],
    ['製表人：虛構　列印日期：115/9/1', '', '', ''],
  ], ['班級(代碼)', '座 號', '學生學號', '姓 名']);
  assert.equal(r.classes.length, 1);
  assert.equal(r.classes[0].name, '高一甲');
  assert.deepEqual(r.classes[0].students.map((s) => [s.seat, s.studentNo, s.name]), [[1, '915001', '林一帆'], [2, '915002', '陳二立']]);
  assert.equal(r.problems.length, 0);
  assert.equal(r.cleaned.skipped.n, 3);
  assert.ok(r.cleaned.value.n >= 3);
  assert.ok(r.cleaned.header.n >= 3);
});

test('#318 名單：同班同座號、姓名帶註記要提醒（照樣收）', () => {
  const r = roster([['高一甲', 5, '915001', '王小明(轉出)'], ['高一甲', 5, '915002', '陳二立'], ['高一甲', 6, '915003', '李四方*']]);
  assert.equal(r.classes[0].students.length, 3);
  const text = r.warnings.map((w) => w.text).join('\n');
  assert.match(text, /2 位 5 號/);
  assert.match(text, /王小明\(轉出\)、李四方\*/);
});

test('#318 名單：分號分隔的 CSV', async () => {
  const bytes = new TextEncoder().encode('班級;座號;學號;姓名\r\n高一甲;1;915001;林一帆\r\n');
  const r = await parseRosterFile(bytes);
  assert.equal(r.classes[0].students[0].studentNo, '915001');
});
