// 欄名同義字與略過列規則（#319）：解析與第二套驗算兩條路徑、記成規則、名單套用紀錄、定案提醒。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';
import { makeXlsx } from './helpers/xlsx-builder.js';
import { readAttendanceFile, withFixes, importSummary, applyAttendanceImport, mergedAttendance } from '../app/attendance.js';
import { headerRulesOf, skipRulesOf, ruleConflict, saveRule, setRuleOn, removeRule, exportRules, importRules } from '../app/rules.js';
import { noReadPicks, readOptions, readReview, rememberReadPicks, readFilesOf, studentNoChoices, skipCount, rosterRuleUse, rememberRosterPicks, noChoices } from '../app/rulepicks.js';
import { logRuleUse, logRosterUse, ruleCells, ruleUsage, surgeOf } from '../app/ruleuse.js';
import { columnsState, columnsReady, columnsPicked } from '../app/readcols.js';
import { columnsView } from '../app/views/readcols.js';
import { storedReading } from '../app/originals.js';
import { addRoster, rosterFileCandidates, classifyFile } from '../app/importbatch.js';
import { finalCard } from '../app/views/finalcard.js';
import { finalize } from '../app/final.js';
import { freshUi } from '../app/ui.js';
import { parseRosterFile } from '../src/import/roster.js';
import { parseAttendanceRows } from '../src/attendance/import.js';
import { verifyAttendance, countLeaveCells } from '../src/attendance/verify.js';
import { emptyData } from '../app/model.js';

const WHO = {
  林: { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆' },
  陳: { cls: '101', clsName: '高一甲班', seat: 2, no: '915002', name: '陳二立' },
};
const row = (who, date, cells = {}) => attendanceRow({ ...WHO[who], date, cells });
/** 把標題列的欄名換掉 */
const headerAs = (map) => ATTENDANCE_HEADER.map((h) => map[h] ?? h);
const xls = (rows, header = ATTENDANCE_HEADER) => buildXls([{ name: '缺曠', rows: [header, ...rows] }]);
const BASE = [row('林', '2026-09-07', { 1: '曠' }), row('陳', '2026-09-08', { 2: '事', 3: '事' })];
const codesOf = (a) => a.preview.records.map((r) => `${r.date}|${r.period}|${r.code}`).sort();
const plain = () => readAttendanceFile(xls(BASE), '原版.xls');

const needOf = (fn) => {
  try { fn(); } catch (err) { if (err.needColumns) return err.needColumns; throw err; }
  return assert.fail('應該要回報需要指定欄位');
};

test('日期欄改名：回報可指定的欄，指定後兩條路徑都讀得到、結果和原版相同', () => {
  const file = xls(BASE, headerAs({ 日期: '缺課日' }));
  const need = needOf(() => readAttendanceFile(file, '改名.xls'));
  assert.ok(need.free.some((c) => c.title === '缺課日'));
  assert.ok(!need.free.some((c) => ['一', 'o', '九'].includes(c.title)), '節次欄不能拿來指定');
  const state = columnsState('att', '改名.xls', need);
  assert.equal(state.known.date, null);
  assert.equal(state.known.studentNo.title, '學號');
  assert.equal(state.known.cls.title, '班級');
  assert.equal(columnsReady(state), false);
  assert.match(String(columnsView(state).body), /data-action="col-pick"/);
  assert.match(String(columnsView(state).apply), /disabled/);
  state.chosen.date = '缺課日';
  assert.equal(columnsReady(state), true);
  const picks = columnsPicked(state, noReadPicks());
  assert.deepEqual(picks.cols, { 缺課日: { to: 'date', keep: true } });

  const { imp, analysis } = readAttendanceFile(file, '改名.xls', readOptions(emptyData(), picks));
  assert.deepEqual(imp.headers, { 缺課日: 'date' });
  assert.deepEqual(codesOf(analysis), codesOf(plain().analysis));
  assert.equal(analysis.verification.ok, true, JSON.stringify(analysis.verification));
});

test('學號、座號、姓名、班級欄的同義字：兩條路徑一致，合併後的對帳也過', () => {
  const headers = { 學生代號: 'studentNo', 位子: 'seat', 稱呼: 'name', 所屬班: 'cls' };
  const file = xls(BASE, headerAs({ 學號: '學生代號', 座號: '位子', 姓名: '稱呼', 班級: '所屬班' }));
  const { imp, analysis } = readAttendanceFile(file, '全改.xls', { headers });
  assert.deepEqual(imp.headers, headers);
  assert.equal(analysis.verification.ok, true, JSON.stringify(analysis.verification));
  const students = analysis.preview.students.map((s) => [s.studentNo, s.seat, s.name, s.classCode].join('/')).sort();
  assert.deepEqual(students, plain().analysis.preview.students.map((s) => [s.studentNo, s.seat, s.name, s.classCode].join('/')).sort());
  const d = demoData();
  applyAttendanceImport(d, imp, analysis, { id: 'a' });
  assert.equal(mergedAttendance(d).check.ok, true, JSON.stringify(mergedAttendance(d).check.mismatches));
});

test('第二套驗算自己認欄：沒給欄名同義字就對不起來', () => {
  const headers = { 缺課日: 'date' };
  const { imp, analysis } = readAttendanceFile(xls(BASE, headerAs({ 日期: '缺課日' })), '改名.xls', { headers });
  const blind = verifyAttendance(imp.rows, analysis.preview, analysis.attendance, analysis.rules, imp.date1904, {});
  assert.equal(blind.ok, false);
});

test('節次欄不做同義字：就算規則寫了也不理', () => {
  const file = xls(BASE, headerAs({ 一: '第1堂' }));
  const { analysis } = readAttendanceFile(file, '節次.xls', { headers: { 第1堂: 'date' } });
  assert.ok(!analysis.preview.records.some((r) => r.period === 1));
  const d = emptyData();
  assert.ok(ruleConflict(d, { kind: 'header', scope: { file: 'any' }, match: '三', to: 'date' }));
  assert.ok(ruleConflict(d, { kind: 'header', scope: { file: 'any' }, match: '日期', to: 'name' }), '本來就認得的欄名');
  assert.ok(ruleConflict(d, { kind: 'header', scope: { file: 'any' }, match: '缺課日', to: 'week' }), '只開放五種欄');
  assert.ok(ruleConflict(d, { kind: 'skip', scope: { file: 'attendance' }, match: '以', to: 'skip' }), '開頭太短');
});

test('換頁重複的同義字標題列不是資料', () => {
  const header = headerAs({ 日期: '缺課日' });
  const { analysis } = readAttendanceFile(xls([BASE[0], header, BASE[1]], header), '重複.xls', { headers: { 缺課日: 'date' } });
  assert.equal(analysis.preview.invalidRows.length, 0);
  assert.equal(analysis.verification.ok, true, JSON.stringify(analysis.verification));
});

const NOTE = ['以上資料僅供參考'];
const LEAVE_NOTE = ['以上補登', '', '', '', '', '', '', '', '', '', '曠'];   // 第一格同開頭，但節次欄有假別
const DATA_NOTE = () => { const r = row('林', '2026-09-09'); r[0] = '以上101'; return r; };   // 有學號有日期的資料列

test('略過列：只略過沒有假別、也不是資料的列；兩條路徑一致', () => {
  const rows = [...BASE, NOTE, LEAVE_NOTE, DATA_NOTE()];
  const before = readAttendanceFile(xls(rows), '頁尾.xls');
  const bad = before.analysis.preview.anomalies.find((a) => a.footer === NOTE[0]);
  assert.ok(bad, '沒有假別的無法採用列可以按「這是頁尾」');
  assert.ok(!before.analysis.preview.anomalies.some((a) => a.footer === '以上補登'), '有假別的列不提供略過');
  assert.equal(skipCount(before.imp, '以上'), 1);
  assert.equal(skipCount(before.imp, '以'), 0);

  const { imp, analysis } = readAttendanceFile(xls(rows), '頁尾.xls', { skips: ['以上'] });
  assert.deepEqual(analysis.preview.ruleSkipped.map((x) => x.match), ['以上']);
  assert.deepEqual(analysis.preview.ruleKept.map((x) => x.why).sort(), ['data', 'leave']);
  assert.deepEqual(imp.skips, ['以上']);
  assert.equal(analysis.preview.stats.rawCells, before.analysis.preview.stats.rawCells, '假別格一格都沒少');
  assert.equal(countLeaveCells(imp.rows, { skips: ['以上'] }), countLeaveCells(imp.rows, {}));
  assert.equal(analysis.verification.ok, true, JSON.stringify(analysis.verification));
});

test('改勾選重新解析帶著讀法；讀不出欄位時丟 needColumns', () => {
  const read = readAttendanceFile(xls([...BASE, NOTE]), '頁尾.xls');
  const next = withFixes(read, { reading: { headers: {}, skips: ['以上'] } });
  assert.deepEqual(next.imp.skips, ['以上']);
  assert.equal(next.analysis.preview.ruleSkipped.length, 1);
  assert.equal(withFixes(next, { reading: { headers: {}, skips: [] } }).imp.skips, undefined);
  assert.equal(withFixes(next, { fillDown: true }).analysis.preview.ruleSkipped.length, 1, '沒給讀法就照原本的');
  const renamed = readAttendanceFile(xls(BASE, headerAs({ 日期: '缺課日' })), '改名.xls', { headers: { 缺課日: 'date' } });
  needOf(() => withFixes(renamed, { reading: { headers: {}, skips: [] } }));
});

/** 照畫面的順序：讀 → 記規則 → 套用 → 記紀錄 */
function importWith(d, file, name, picks) {
  const item = readAttendanceFile(file, name, readOptions(d, picks));
  rememberReadPicks(d, readFilesOf([item]), picks);
  importSummary(d, item.analysis, item.imp);
  applyAttendanceImport(d, item.imp, item.analysis, { id: name });
  logRuleUse(d, [item.analysis]);
  return item;
}

test('「以後都這樣」記成規則、下次直接生效並列在畫面；停用不影響已匯入的檔', () => {
  const d = demoData();
  const file = xls([...BASE, NOTE], headerAs({ 日期: '缺課日' }));
  const picks = { cols: { 缺課日: { to: 'date', keep: true } }, skip: { 以上: { keep: true } }, off: [] };
  importWith(d, file, '一.xls', picks);
  assert.deepEqual(headerRulesOf(d).map((r) => [r.match, r.to]), [['缺課日', 'date']]);
  assert.deepEqual(skipRulesOf(d).map((r) => r.match), ['以上']);
  const [h] = headerRulesOf(d);
  const [s] = skipRulesOf(d);
  assert.deepEqual(d.rulesLog.filter((l) => l.act === 'apply').map((l) => [l.rule, l.cells, l.unit]).sort(), [[h.id, 1, '欄'], [s.id, 1, '列']].sort());

  const again = readAttendanceFile(file, '二.xls', readOptions(d));
  assert.equal(again.analysis.verification.ok, true);
  const review = readReview(d, readFilesOf([again]));
  assert.deepEqual(review.applied.map((x) => [x.rule.id, x.on]).sort(), [[h.id, true], [s.id, true]].sort());
  assert.equal(ruleCells(d, again.analysis).get(s.id), 1);

  setRuleOn(d, h.id, false);
  removeRule(d, s.id);
  assert.equal(mergedAttendance(d).check.ok, true, '讀法存在那一份匯入裡');
  assert.equal(mergedAttendance(d).check.mismatches.length, 0);
  needOf(() => readAttendanceFile(file, '三.xls', readOptions(d)));
  assert.deepEqual(storedReading(d, readOptions(d), '一.xls'), { headers: { 缺課日: 'date' }, skips: ['以上'] });
});

test('沒勾「以後都這樣」不記；「這次不要用」略過那一條；清單匯出匯入含兩種新規則', () => {
  const d = demoData();
  importWith(d, xls([...BASE, NOTE]), '一.xls', { cols: {}, skip: { 以上: { keep: false } }, off: [] });
  assert.equal(skipRulesOf(d).length, 0);
  saveRule(d, { kind: 'header', scope: { file: 'any' }, match: '缺課日', to: 'date' });
  saveRule(d, { kind: 'skip', scope: { file: 'attendance' }, match: '以上', to: 'skip' });
  const [h] = headerRulesOf(d);
  const off = `${h.id}||缺課日|date`;
  assert.deepEqual(readOptions(d, { ...noReadPicks(), off: [off] }).headers, {});
  assert.deepEqual(readReview(d, [], { ...noReadPicks(), off: [off] }).applied.map((x) => x.on), [false]);
  const other = emptyData();
  importRules(other, exportRules(d));
  assert.deepEqual([headerRulesOf(other).length, skipRulesOf(other).length], [1, 1]);
});

test('缺曠檔沒有認到學號欄：列出可以指定的欄', () => {
  const item = readAttendanceFile(xls(BASE, headerAs({ 學號: '學生代號' })), '無學號.xls');
  assert.equal(item.imp.headers, undefined);
  assert.ok(studentNoChoices([item]).some((c) => c.title === '學生代號'));
  assert.deepEqual(studentNoChoices([plain()]), []);
});

const rosterFile = (rows) => makeXlsx([{ name: '名單', rows }]);

test('名單：欄名認不出來列進 unread，指定後讀得到；自動分辨仍算名單', async () => {
  const rows = [['班級', '座號', '代號', '姓名'], ['高一甲班', 1, '915001', '林一帆'], ['班級', '座號', '代號', '姓名'], ['高一甲班', 2, '915002', '陳二立']];
  const headers = { 代號: 'studentNo' };
  const named = [['班級', '號次', '代號', '稱呼'], ['高一甲班', 1, '915001', '林一帆']];
  const blind = await parseRosterFile(rosterFile(named));
  assert.equal(blind.classes.length, 0);
  assert.equal(blind.unread.length, 1);
  const state = columnsState('roster', '名單.xlsx', blind.unread[0]);
  assert.deepEqual(Object.keys(state.known), ['studentNo', 'seat', 'name', 'cls']);
  assert.equal(columnsReady(state), false);
  state.chosen.name = '稱呼';
  state.chosen.seat = '號次';
  assert.equal(columnsReady(state), true);
  assert.equal((await classifyFile(new File([rosterFile(rows.map((r) => r.map((v) => (v === '姓名' ? '稱呼' : v))))], '名單.xlsx'))).kind, 'roster');

  const out = await parseRosterFile(rosterFile(rows), { headers });
  assert.deepEqual(out.headers, headers);
  assert.deepEqual(out.classes[0].students.map((s) => s.studentNo), ['915001', '915002']);
  assert.equal(out.problems.length, 0);
});

test('名單匯入寫套用紀錄；人數不拿來判斷缺曠的突然大量命中', async () => {
  const d = demoData();
  saveRule(d, { kind: 'header', scope: { file: 'any' }, match: '代號', to: 'studentNo' });
  saveRule(d, { kind: 'class', scope: { file: 'attendance' }, match: '甲班隊', to: d.classes[0].classKey });
  const [h] = headerRulesOf(d);
  const c = d.rules.find((r) => r.kind === 'class');
  const rows = [['班級', '座號', '代號', '姓名'], ['甲班隊', 1, '915001', '林一帆'], ['甲班隊', 2, '915002', '陳二立']];
  const roster = await parseRosterFile(rosterFile(rows), readOptions(d));
  const uses = rosterRuleUse(d, roster, noChoices());
  assert.deepEqual([...uses].sort(), [[c.id, { cells: 2, unit: '人' }], [h.id, { cells: 1, unit: '欄' }]].sort());
  assert.equal(rosterRuleUse(d, roster, noChoices(), [c.to]).has(c.id), false, '取消勾選的班不算');
  rememberRosterPicks(d, roster, noChoices());
  addRoster(d, rosterFileCandidates(d, roster).groups, []);
  logRosterUse(d, uses);
  assert.deepEqual(ruleUsage(d, c), { last: 2, unused: false, unit: '人' });
  assert.equal(surgeOf(d, c.id, 500), null);
});

test('學期最終定案畫面提醒整理規則', () => {
  const data = demoData();
  const app = { data, rev: 1, ui: { ...freshUi() } };
  data.operator = '承辦甲';
  finalize(data, [{ code: 'x', label: 'x', ok: true, detail: [] }]);
  assert.doesNotMatch(String(finalCard(app, '115-1')), /我的規則/);
  data.rules = [{ id: 'r1', kind: 'header', scope: { file: 'any' }, match: '缺課日', to: 'date', on: true, from: {} }];
  const card = String(finalCard(app, '115-1'));
  assert.match(card, /修正規則：共 1 條/);
  assert.match(card, /href="#\/settings\?tab=import"/);
});

test('parseAttendanceRows：讀不出欄位的錯誤仍是原本的說明', () => {
  assert.throws(() => parseAttendanceRows([['沒有欄位']]), /看不出缺曠記錄的欄位/);
});
