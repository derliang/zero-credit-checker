// 原始檔核對（#310）：匯入記解析版號與指紋、找出舊版規則讀的資料、用原始檔重讀逐項比對。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { docx, p, timetableTable } from './helpers/docx-builder.js';
import { parseTimetableDocx } from '../src/import/index.js';
import { PARSER_REV, parserStamp, sha256Hex } from '../src/import/rev.js';
import { emptyData, normalizeData, newClass, newSchoolClass, DATA_VERSION } from '../app/model.js';
import { applyTimetableImport, cancelMoves } from '../app/school.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { staleImports, staleSummary, staleReason, acceptStale, acceptedAt, markChecked, missingFiles, compareOriginals, applyChoices, diffRows } from '../app/originals.js';
import { staleBanner, originalsDialog } from '../app/views/originals.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const KEY = '高三甲';

async function timetable(name, { subject = '數學', last = '體育', note = '', stamp = true } = {}) {
  const grid = { 1: { 1: `${subject}|虛構師`, 2: '國語文|虛構師' }, 2: { 1: '英語文|虛構師', 8: `${last}|虛構師` } };
  const body = p('一一五學年度第一學期領域課程表　高三甲班　導師：虛構導') + timetableTable(grid) + (note ? p(note) : '');
  const tt = await parseTimetableDocx(docx(body), { semester: SEM });
  tt.fileName = name;
  if (stamp) tt.parser = parserStamp('timetable', 'abc');
  return tt;
}
const fresh = () => ({ ...emptyData(), semester: { ...SEM, label: '' } });
const put = (d, ...tts) => { for (const tt of tts) applyTimetableImport(d, tt, [KEY], { semester: SEM }); return d; };
const versions = (d) => d.school.classes[KEY].timetableVersions;
const moves = (d) => d.school.classes[KEY].moves;
const later = () => timetable('課表.docx', { subject: '物理', note: '※自11/23開始調課至期末。' });

test('匯入時記解析版號與指紋；沒版號的舊資料列出來，重匯同一個檔就算核對過', async () => {
  const d = put(fresh(), await timetable('課表.docx', { stamp: false }));
  assert.equal(versions(d)[0].parser, undefined);
  assert.deepEqual(staleImports(d).map((x) => [x.kind, x.classKey, x.fileName]), [['timetable', KEY, '課表.docx']]);
  put(d, await timetable('課表.docx'));
  assert.equal(versions(d).length, 1);
  assert.deepEqual(versions(d)[0].parser, { kind: 'timetable', rev: PARSER_REV.timetable, sha256: 'abc' });
  assert.deepEqual(staleImports(d), []);
  // 之後再匯別版，原本那版的版號還在
  put(d, await later());
  assert.deepEqual(versions(d).map((v) => v.parser?.rev), [1, 1]);
});

test('同名的兩版課表只存到一版：核對列出原始檔多一版', async () => {
  const d = put(fresh(), await timetable('課表.docx'));
  const out = compareOriginals(d, { tt: [{ tt: await timetable('課表.docx') }, { tt: await later() }] });
  assert.equal(out.same, false);
  assert.deepEqual(out.diffs.map((x) => [x.kind, x.type, x.classKey, x.startDate]), [['timetable', 'only-original', KEY, '2026-11-23']]);
});

test('第 8 節整列沒讀到：逐格列出，存檔不被改動；沒有差異時 same', async () => {
  const d = put(fresh(), await timetable('課表.docx'));
  delete versions(d)[0].cells[2][8];
  const before = JSON.stringify(d);
  const out = compareOriginals(d, { tt: [{ tt: await timetable('課表.docx') }] });
  assert.deepEqual(out.diffs.map((x) => [x.type, x.cells.map((c) => [c.day, c.period, c.stored, c.original?.subject])]), [['cells', [[2, '8', null, '體育']]]]);
  assert.equal(JSON.stringify(d), before);
  put(d, await timetable('課表.docx'));
  const same = put(fresh(), await timetable('課表.docx'));
  assert.deepEqual(compareOriginals(same, { tt: [{ tt: await timetable('課表.docx') }] }), { diffs: [], same: true });
});

// 調課單（虛構的解析結果）：週一第 1 節數學 ↔ 週二第 1 節英語文
const slip = (stamp = true) => {
  const id = '高三甲#1@2026-09-01';
  const from = { date: '2026-09-14', period: '1' };
  const to = { date: '2026-09-15', period: '1' };
  const mv = (n, subject, a, b) => ({ id: `${id}-${n}`, order: 1, row: n, subject, from: a, to: b, warnings: [] });
  return { fileName: '調課.docx', ...(stamp ? { parser: parserStamp('moves', 'def') } : {}),
    preview: { warnings: [], skipped: [], sheets: [{ id, classKey: KEY, className: '高三甲班', issuedDate: '2026-09-01', sheetNo: 1, source: { tableIndex: 1 }, warnings: [], moves: [mv(1, '數', from, to), mv(2, '英', to, from)] }] } };
};
const withClass = () => {
  const d = fresh();
  const c = newClass('高三甲班');
  d.classes = [c];
  d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [{ id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells: { 1: { 1: { subject: '數學' } }, 2: { 1: { subject: '英語文' } } } }] });
  return d;
};
const importSlip = (d, s) => { applyMovesBatch(d, previewMoves(d, [s], [], SEM)); return d; };

test('調課記版號；手動取消記時間，重匯不蓋掉紀錄；核對列出狀態不同', () => {
  const d = importSlip(withClass(), slip(false));
  assert.deepEqual(staleImports(d).map((x) => x.kind), ['moves', 'moves']);
  assert.deepEqual(compareOriginals(d, { mv: [slip()] }), { diffs: [], same: true });
  cancelMoves(d, KEY, [moves(d)[0].id]);
  assert.deepEqual(moves(d)[0].log.map((x) => x.action), ['cancel']);
  assert.match(moves(d)[0].log[0].at, /^\d{4}-\d\d-\d\dT/);
  importSlip(d, slip());
  assert.deepEqual(moves(d).map((m) => [m.parser?.rev, !!m.cancelled, m.log?.length ?? 0]), [[1, true, 1], [1, false, 0]]);
  assert.deepEqual(staleImports(d), []);
  const out = compareOriginals(d, { mv: [slip()] });
  assert.deepEqual(out.diffs.map((x) => [x.kind, x.stored, x.original, x.log?.map((l) => l.action)]), [['moves', 'cancelled', 'applied', ['cancel']]]);
});

// 缺曠原始表（虛構學生）：一列一天，節次欄填假別
const HEAD = ['班級', '座號', '學號', '姓名', '日期', 'o', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const day = (seat, date, ...codes) => ['高三甲', String(seat), `90000${seat}`, `虛構生${seat}`, date, '', ...Array.from({ length: 9 }, (_, i) => codes[i] ?? '')];
const sheet = (...rows) => [HEAD, ...rows];
const withAttendance = (rows) => ({ ...fresh(), attendance: { imports: [{ id: 'a', fileName: '缺曠.xls', sheetName: 'S', rows }] } });
const read = (rows) => ({ att: [{ imp: { fileName: '缺曠.xls', sheetName: 'S', rows, parser: parserStamp('attendance', 'ghi') } }] });

test('缺曠逐筆比；缺版號的舊匯入列為舊規則；只挑幾格時其他格照舊', () => {
  const rows = sheet(day(1, '2026/9/14', '曠', '曠'), day(2, '2026/9/14', '事'));
  const d = withAttendance(rows);
  assert.deepEqual(staleImports(d), [{ kind: 'attendance', id: 'a', fileName: '缺曠.xls' }]);
  assert.equal(compareOriginals(d, read(structuredClone(rows))).same, true);
  const original = sheet(day(1, '2026/9/14', '曠'), day(2, '2026/9/14', '病'));
  const out = compareOriginals(d, read(original));
  assert.deepEqual(out.diffs.map((x) => [x.type, x.studentKey, x.period, x.stored, x.original]), [['cell', '900001', 2, '曠', null], ['cell', '900002', 1, '事', '病']]);
  const list = diffRows(out.diffs);
  assert.deepEqual(list.map((r) => r.def), ['original', 'original']);
  const part = structuredClone(d);
  assert.equal(applyChoices(part, out.diffs, { [list[0].key]: 'stored' }, read(original)), 1);
  assert.deepEqual(compareOriginals(part, read(original)).diffs.map((x) => x.studentKey), ['900001']);
  assert.deepEqual(staleImports(part), []);
  const all = structuredClone(d);
  applyChoices(all, out.diffs, {}, read(original));
  assert.deepEqual(all.attendance.imports[0].rows, original);
});

test('確認沿用舊資料：記時間、解除阻擋；可以只確認找不到的原始檔', async () => {
  const d = put(fresh(), await timetable('課表.docx', { stamp: false }));
  d.attendance = { imports: [{ id: 'a', fileName: '缺曠.xls', sheetName: 'S', rows: sheet(day(1, '2026/9/14', '曠')) }] };
  assert.equal(staleSummary(d).text, '課表 1 份、缺曠 1 份');
  assert.match(staleReason(d), /原始檔核對/);
  const reads = { tt: [{ tt: await timetable('課表.docx') }] };
  assert.deepEqual(missingFiles(d, reads), ['缺曠.xls']);
  assert.equal(acceptStale(d, '2026-12-31T01:00:00.000Z', ['缺曠.xls']), 1);
  assert.equal(staleSummary(d).text, '課表 1 份');
  markChecked(d, reads);
  assert.equal(staleSummary(d), null);
  assert.equal(staleReason(d), '');
  assert.equal(acceptedAt(d), '2026-12-31T01:00:00.000Z');
});

test('套用選擇：課表格子、調課狀態照預選；整版刪掉的預設留存檔', async () => {
  const d = put(fresh(), await timetable('課表.docx', { stamp: false }));
  delete versions(d)[0].cells[2][8];
  const reads = { tt: [{ tt: await timetable('課表.docx') }] };
  const out = compareOriginals(d, reads);
  assert.equal(applyChoices(d, out.diffs, {}, reads), 1);
  assert.equal(versions(d)[0].cells[2][8].subject, '體育');
  assert.equal(versions(d)[0].parser.rev, PARSER_REV.timetable);

  const m = importSlip(withClass(), slip(false));
  cancelMoves(m, KEY, [moves(m)[0].id]);
  const mv = { mv: [slip()] };
  const diff = compareOriginals(m, mv).diffs;
  const kept = structuredClone(m);
  assert.equal(applyChoices(kept, diff, {}, mv), 0);
  assert.equal(moves(kept)[0].cancelled, true);
  assert.equal(staleSummary(kept), null);
  assert.equal(applyChoices(m, diff, { r0: 'original' }, mv), 1);
  assert.equal(!!moves(m)[0].cancelled, false);
  assert.deepEqual(moves(m)[0].log.map((x) => x.action), ['cancel', 'original']);
});

test('提示與核對視窗：舊資料寫份數；沿用後寫時間；差異畫面列出兩邊', async () => {
  const d = put(fresh(), await timetable('課表.docx', { stamp: false }));
  delete versions(d)[0].cells[2][8];
  const app = { data: d, ui: {} };
  assert.match(String(staleBanner(app)), /課表 1 份[\s\S]*去原始檔核對[\s\S]*確認沿用舊資料/);
  assert.equal(String(originalsDialog(app)), '');
  const reads = { tt: [{ tt: await timetable('課表.docx') }] };
  app.ui.orig = { step: 'diff', reads, missing: [], counts: { tt: 1, mv: 0, att: 0, unused: 0 }, ...compareOriginals(d, reads), choices: {} };
  assert.match(String(originalsDialog(app)), /體育/);
  acceptStale(d, '2026-12-31T01:00:00.000Z');
  assert.match(String(staleBanner(app)), /確認沿用舊資料。/);
});

test('第 13 版舊存檔：內容不變、版本升到 14', async () => {
  const d = put(fresh(), await timetable('課表.docx', { stamp: false }));
  const old = { ...structuredClone(d), dataVersion: 13 };
  const now = normalizeData(structuredClone(old));
  assert.equal(now.dataVersion, DATA_VERSION);
  assert.equal(DATA_VERSION, 14);
  assert.deepEqual(versions(now), versions(d));
});

test('SHA-256 和 Node 算的一樣', async () => {
  const bytes = new TextEncoder().encode('虛構內容');
  assert.equal(await sha256Hex(bytes), createHash('sha256').update(bytes).digest('hex'));
});
