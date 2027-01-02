// 調課單讀取容錯：能讀就讀、讀不準標「待確認」，不整張丟掉。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMovesDocx, checkMovesAgainstTimetable, toEngineMoves } from '../src/import/index.js';
import { previewMoves, applyMovesBatch, kindsForDrop, planDrop, readMoves } from '../app/importbatch.js';
import { importDialog } from '../app/views/importview.js';
import { recheckPendingMoves } from '../app/school.js';
import { pendingKind } from '../app/views/moves.js';
import { scanFile } from '../app/folderimport.js';
import { docx, tbl, p, timetableTable } from './helpers/docx-builder.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };

// ───────────── 合成單據 ─────────────

/** 一個時段的 9 格；值給空字串就是只剩印好的字。原訂欄的「月」占兩格（和實際單據相同） */
const slot = ([m, d, wd, period], wide) => [String(m), wide ? { text: '月', span: 2 } : '月', String(d), '日', '星期', String(wd), '第', String(period), '節'];
const HEADER = ['班級', '科目', { text: '原訂時間', span: 10 }, { text: '改訂時間', span: 9 }, '備註'];
/** 資料列；f、t 給 null＝整個空白 */
const row = (subject, f, t, { cls = '', note = '' } = {}) => [cls, subject, ...slot(f ?? ['', '', '', ''], true), ...slot(t ?? ['', '', '', ''], false), note];
const RANGE = ['115', '9', '7', '115', '9', '11'];

/** 調動日期行。cross＝跨年寫法：結束年份擠在「日至」那一格 */
function rangeRow([y1, m1, d1, y2, m2, d2], cross) {
  return [{ text: '※調動日期自', span: 2 }, y1, { text: '年', span: 2 }, m1, '月', d1, { text: cross ? `日至${y2}` : '日至', span: 2 }, m2, '月', d2, { text: '日止。', span: 2 }, { text: '', span: 7 }];
}

/**
 * sign：班級通知單／教師聯的署名（「老師」「班」共用一格）；teacher＋klass：兩列分開寫。
 * closing：和「此　致」寫在同一列的資料列；after：「此致」之後、署名之前的資料列。
 */
function slip({ rows, sign = '高一甲', teacher = null, klass = null, range = RANGE, cross = false, title = '調　課　通　知　單', remark = '', closing = null, after = [], issued = [9, 1] }) {
  const split = teacher !== null || klass !== null;
  const footer = (name, label, merge) => [
    split || !merge ? { text: name, span: 2 } : { text: name, span: 2, vMerge: merge },
    { text: label, span: 2 }, { text: label === '老師' ? remark : '', span: 10 }, { text: '教務處', span: 3 }, String(issued[0]), '月', String(issued[1]), '日', '',
  ];
  const tail = [
    footer(split ? (teacher ?? '') : sign, '老師', 'restart'),
    footer(split ? (klass ?? '') : '', '班', 'continue'),
  ];
  const last = closing ? ['此　致', ...closing.slice(1)] : ['此　致', ...Array(20).fill('')];
  return p(title) + tbl([HEADER, ...rows, last, ...after, ...tail, ...(range ? [rangeRow(range, cross)] : [])]);
}

const parse = (body, options = {}) => parseMovesDocx(docx(body), { semester: SEM, ...options });
const movesOf = (r) => r.sheets.flatMap((s) => s.moves);
const bad = (r) => r.warnings.filter((w) => w.severity !== 'info');
const ymdPairs = (r) => movesOf(r).map((m) => [m.from.date, m.from.period, m.to.date, m.to.period]);

// 課表：週一 1 國、2 英；週二 1 數；週三 1 體
async function school() {
  const { parseTimetableDocx } = await import('../src/import/index.js');
  const tt = await parseTimetableDocx(docx(p('一一五學年度第一學期領域課程表　高一甲班　導師：王測試') + timetableTable({
    1: { 1: '國語文|甲老師', 2: '英語文|乙老師' }, 2: { 1: '數學|丙老師' }, 3: { 1: '體育|丁老師' },
  })), { semester: SEM });
  const version = tt.classes[0].version;
  return {
    data: { school: { semester: SEM, sources: [], classes: { 高一甲: { className: '高一甲班', grade: 1, timetableVersions: [{ ...version, startDate: SEM.startDate, endDate: SEM.endDate }], moves: [] } } }, classes: [] },
    versions: { 高一甲: [{ ...version, startDate: SEM.startDate, endDate: SEM.endDate }] },
  };
}
const SWAP = [row('國', [9, 7, '一', 1], [9, 8, '二', 1]), row('數', [9, 8, '二', 1], [9, 7, '一', 1])];
const view = (data, mv, ui = {}) => String(importDialog({ data, ui: { ...ui, imp: { mv } } }));
const read = async (body, fileName = '調課單.docx') => ({ preview: await parse(body, { fileName }), fileName });

// ───────────── 1. 代課 ─────────────

test('改訂時間整個空白＝代課：略過、不列錯誤，結果清單顯示「代課，不影響課表」', async () => {
  const body = slip({ rows: [row('體', [12, 28, '一', 1], null), row('體', [1, 4, '一', 1], null)], range: ['115', '12', '28', '116', '1', '4'], cross: true, title: '代課　調　課　通　知　單' });
  const r = await parse(body);
  assert.deepEqual(bad(r), []);
  assert.equal(movesOf(r).length, 0);
  assert.equal(r.stats.substitutes, 2);
  assert.deepEqual(r.sheets[0].substitutes.map((x) => [x.subject, x.from.date, x.from.period]), [['體', '2026-12-28', '1'], ['體', '2027-01-04', '1']]);

  const { data } = await school();
  const mv = previewMoves(data, [{ preview: r, fileName: 'a.docx' }], [], SEM);
  assert.match(view(data, mv), /data-value="sub">● 代課 2</);   // 代課有自己的膠囊
  const page = view(data, mv, { mvFilter: 'sub' });
  assert.match(page, /代課，不影響課表/);
  assert.match(page, /0 筆調課、2 筆代課/);
  assert.doesNotMatch(page, /✕ |note danger|note warn/);
  assert.equal(applyMovesBatch(data, mv).applied, 0);
  assert.equal(data.school.classes.高一甲.moves.length, 0);
  assert.equal(data.school.sources[0].unapplied.length, 0);
});

test('改訂只填一部分仍是錯誤；備註「(代)」但兩個時段都有的列照常調課', async () => {
  const r = await parse(slip({ rows: [row('國', [9, 7, '一', 1], [9, '', '', '']), row('數', [9, 8, '二', 1], [9, 7, '一', 1], { note: '(代)' })] }));
  assert.equal(r.stats.substitutes, 0);
  assert.equal(movesOf(r).length, 2);
  assert.deepEqual(r.warnings.filter((w) => w.severity === 'error').map((w) => w.code), ['move_row_incomplete']);
  assert.ok(movesOf(r)[1].to);
});

// ───────────── 2、3. 調動日期行 ─────────────

test('調動日期跨年：「日至116」擠在同一格、結束月份小於開始月份', async () => {
  const rows = [row('國', [12, 28, '一', 1], [1, 4, '一', 2]), row('數', [1, 4, '一', 2], [12, 28, '一', 1])];
  for (const [range, cross] of [[['115', '12', '28', '116', '1', '4'], true], [['115', '12', '28', '', '1', '4'], false], [['１１５', '１２', ' ２８ ', '１１６', '１', '４'], true]]) {
    const r = await parse(slip({ rows, range, cross }));
    assert.deepEqual([r.sheets[0].range.startDate, r.sheets[0].range.endDate], ['2026-12-28', '2027-01-04'], range.join());
    assert.deepEqual(ymdPairs(r)[0], ['2026-12-28', '1', '2027-01-04', '2']);
    assert.deepEqual(r.warnings, []);
  }
});

test('調動日期缺日、整行空白、缺結束日、沒有這一行：依各列日期推算，只給提示', async () => {
  const rows = [row('國', [9, 7, '一', 1], [9, 9, '三', 1]), row('體', [9, 9, '三', 1], [9, 7, '一', 1])];
  for (const range of [['115', '9', '', '', '9', ''], ['', '', '', '', '', ''], ['115', '9', '7', '', '9', ''], null]) {
    const r = await parse(slip({ rows, range }));
    assert.deepEqual(bad(r), [], String(range));
    assert.deepEqual(r.warnings.map((w) => [w.severity, w.code]), [['info', 'moves_no_range']]);
    assert.match(r.warnings[0].message, /調動日期不完整，已依各列日期推算/);
    assert.deepEqual(r.sheets[0].range, { startDate: '2026-09-07', endDate: '2026-09-09', inferred: true });
    assert.equal(movesOf(r).length, 2);
  }
});

test('沒有設定學期：缺日的調動日期行仍提供年份', async () => {
  const r = await parseMovesDocx(docx(slip({ rows: SWAP, range: ['115', '9', '', '', '9', ''] })));
  assert.deepEqual(ymdPairs(r)[0], ['2026-09-07', '1', '2026-09-08', '1']);
  assert.equal(r.stats.errors, 0);
});

// ───────────── 4、5. 班級 ─────────────

test('班級：列的第一欄 > 「班」那列 > 「老師」那列', async () => {
  const one = [row('國', [9, 7, '一', 1], [9, 8, '二', 1])];
  const nameOf = async (o) => (await parse(slip({ rows: one, ...o }))).sheets[0].className;
  assert.equal(await nameOf({ teacher: '高二乙', klass: '高一甲' }), '高一甲班');
  assert.equal(await nameOf({ teacher: '高二乙', klass: '' }), '高二乙班');
  assert.equal(await nameOf({ teacher: '陳測試', klass: '高一甲' }), '高一甲班');
  assert.equal(await nameOf({ teacher: '高二乙', klass: '高一甲', rows: [row('國', [9, 7, '一', 1], [9, 8, '二', 1], { cls: '高三丙' })] }), '高三丙班');
});

test('「老師」那列是姓名（即使像「高一鳴」）不當班級，改用各列第一欄', async () => {
  for (const sign of ['陳測試', '高一鳴', '王初一']) {
    const r = await parse(slip({ sign, rows: [row('國', [9, 7, '一', 1], [9, 8, '二', 1], { cls: '高一甲' })] }));
    assert.deepEqual(r.sheets.map((s) => [s.className, s.teacherCopy]), [['高一甲班', true]], sign);
  }
});

test('列的班級欄讀不出來：依表尾署名，標請確認', async () => {
  const r = await parse(slip({ rows: [row('國', [9, 7, '一', 1], [9, 8, '二', 1], { cls: '甲班？' }), row('數', [9, 8, '二', 1], [9, 7, '一', 1])] }));
  assert.equal(r.sheets[0].className, '高一甲班');
  assert.match(bad(r)[0].message, /班級欄「甲班\?」讀不出班級/);
  assert.equal(r.stats.errors, 0);
});

test('表尾署名不必寫「班」：高／初＋一二三＋班別字就算班級', async () => {
  for (const c of '勤儉恭誠溫良') assert.equal((await parse(slip({ sign: `高二${c}`, rows: SWAP }))).sheets[0].className, `高二${c}班`);
});

test('班名後綴：換行、括號編號、空白一律去掉', async () => {
  for (const [sign, name] of [['高一丁|(1)', '高一丁班'], ['高三戊(2)', '高三戊班'], ['高三 丙 （１）', '高三丙班'], ['高二己2-(1)', '高二己班']]) {
    const r = await parse(slip({ sign, rows: SWAP }));
    assert.equal(r.sheets[0].className, name, sign);
    assert.equal(r.sheets[0].classKey, name.slice(0, -1));
  }
});

// ───────────── 6. 列數 ─────────────

test('列數不固定：超過 8 列、第 9 筆寫在「此致」那列、其後還有資料列，全部讀到', async () => {
  const nth = (i) => row('國', [9, 7, '一', (i % 7) + 1], [9, 8, '二', (i % 7) + 1]);
  const r = await parse(slip({ rows: Array.from({ length: 8 }, (_, i) => nth(i)), closing: nth(8), after: [nth(9)] }));
  assert.equal(movesOf(r).length, 10);
  assert.equal(r.stats.errors, 0);
});

// ───────────── 7. 數字 ─────────────

test('全形數字、國字星期、「第1節」同一格、多餘空白與換行都讀得到', async () => {
  const r = await parse(slip({
    range: ['115', '9', '7', '115', '9', '13'],
    rows: [
      ['', '國', '９', { text: '月', span: 2 }, ' ７ ', '日', '星期', '一', { text: '第1節', span: 3 }, '９', '月', '1|3', '日', '星期', '日', '第', ' ２|', '節', ''],
      row('數', [9, 13, '日', '二'], [9, 12, '六', 2]),
      row('英', [9, 12, '六', '二'], [9, 7, '一', 1]),
    ],
  }));
  assert.deepEqual(ymdPairs(r), [['2026-09-07', '1', '2026-09-13', '2'], ['2026-09-13', '2', '2026-09-12', '2'], ['2026-09-12', '2', '2026-09-07', '1']]);
  assert.deepEqual(movesOf(r).map((m) => m.from.weekday), [1, 7, 6]);
  assert.deepEqual(r.warnings, []);
});

test('星期和日期對不上：以日期為準照樣套用，另提示「星期與日期不符」', async () => {
  const { data } = await school();
  const r = await parse(slip({ rows: [row('國', [9, 7, '五', 1], [9, 8, '二', 1]), row('數', [9, 8, '二', 1], [9, 7, '一', 1])] }));
  assert.equal(r.stats.errors, 0);
  assert.match(bad(r)[0].message, /星期與日期不符.*以日期為準/);
  const mv = previewMoves(data, [{ preview: r, fileName: 'a.docx' }], [], SEM);
  assert.equal(mv.rows[0].status, 'ok');
  assert.match(view(data, mv), /星期與日期不符，以日期為準/);
  assert.equal(applyMovesBatch(data, mv).applied, 2);
});

// ───────────── 8. 合併儲存格、欄位位移 ─────────────

test('合併儲存格與表頭欄位對不齊：用「月、日、星期、第、節」定位', async () => {
  // 原訂的最後兩格超出表頭「原訂時間」的範圍，落進「改訂時間」
  const shifted = ['', '國', '', '', '', '9', '月', '7', '日', '星期', '一', '第', '1', '節', '9', '月', '8日', '星期二', '第', '2節', ''];
  const merged = ['', { text: '數', span: 1 }, { text: '9月8日星期二第1節', span: 10 }, { text: '9月7日星期一第1節', span: 9 }, ''];
  const r = await parse(slip({ rows: [shifted, merged] }));
  assert.deepEqual(ymdPairs(r), [['2026-09-07', '1', '2026-09-08', '2'], ['2026-09-08', '1', '2026-09-07', '1']]);
  assert.equal(r.stats.errors, 0);
});

// ───────────── 9. 非調課單 ─────────────

const otherTable = tbl([['高中部|時間', '週一', '週二'], ['第1節', '地理探究', '']]);
const file = (name, bytes) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer, slice: (a, b) => ({ arrayBuffer: async () => bytes.slice(a, b).buffer }) });

test('時刻表、連堂安排表整張略過：列出「非調課單格式，已略過」，不算錯誤', async () => {
  const r = await parse(otherTable + slip({ rows: SWAP }));
  assert.deepEqual(r.skipped, [{ tableIndex: 1, reason: '非調課單格式，已略過' }]);
  assert.equal(movesOf(r).length, 2);
  assert.deepEqual(bad(r), []);

  const { data } = await school();
  const mv = previewMoves(data, [{ preview: r, fileName: 'a.docx' }], [], SEM);
  assert.deepEqual(mv.unmatched, []);
  const page = view(data, mv);
  assert.match(page, /非調課單格式，已略過/);
  assert.doesNotMatch(page, /✕ |note danger|note warn/);
  applyMovesBatch(data, mv);
  assert.equal(data.school.sources[0].unreadable, 0);
});

test('有「調動日期」但表頭壞掉的表要列出警告，不能當成無關表格', async () => {
  const r = await parse(tbl([['班級', '科目', '原時間', '新時間'], rangeRow(RANGE).slice(0, 4)]));
  assert.match(r.skipped[0].reason, /表頭讀不出/);
});

test('整批拖放：安排表、讀不了的 PDF 併進調課單那批，讀不了的列檔名，其他照常', async () => {
  const slips = file('調課單.docx', docx(slip({ rows: SWAP })));
  const arrange = file('連堂安排.docx', docx(p('一一五學年度第一學期領域課程表　地理探究') + otherTable));
  const broken = file('掃描.pdf', new TextEncoder().encode('%PDF-1.4\n壞掉的內容'));
  const list = await kindsForDrop([slips, arrange, broken]);
  assert.deepEqual(list.map((f) => f.kind), ['mv', 'mv', 'mv']);
  assert.deepEqual(planDrop(list), { kind: 'mv' });
  assert.equal((await readMoves(arrange, { semester: SEM })).skipped[0].reason, '非調課單格式，已略過');

  // 沒有調課單時不改判
  assert.equal((await kindsForDrop([arrange]))[0].kind, 'tt');

  // 讀得開但沒有任何表格的檔也要列出檔名
  const { data } = await school();
  const mv = previewMoves(data, [await read(p('這是一段說明文字'), '說明.docx'), await read(slip({ rows: SWAP }))], [{ fileName: '掃描.pdf', message: '「掃描.pdf」讀不了' }], SEM);
  const page = view(data, mv);
  assert.match(page, /說明\.docx：讀不到調課單表格，請人工處理/);
  assert.match(page, /「掃描\.pdf」讀不了/);
  assert.equal(applyMovesBatch(data, mv).applied, 2);
});

test('整個資料夾：只有代課的單照樣列為調課單', async () => {
  const only = file('代課.docx', docx(slip({ rows: [row('體', [9, 7, '一', 1], null)] })));
  const item = await scanFile({ file: only, path: '代課.docx' }, { semester: SEM });
  assert.equal(item.kind, 'mv');
  assert.match(item.detail, /1 筆代課/);
});

// ───────────── 10. 取消 ─────────────

test('檔名含「取消」又找不到原單：預設不套用，勾選後才套用', async () => {
  const { data, versions } = await school();
  const fileName = '調課單(取消).docx';
  const r = await parse(slip({ rows: SWAP }), { fileName });
  const check = checkMovesAgainstTimetable(r, versions, SEM);
  assert.deepEqual(check.results.map((x) => [x.status, x.accepted, x.hold]), [['mismatch', false, true], ['mismatch', false, true]]);
  assert.deepEqual(toEngineMoves(r, check), []);

  const mv = previewMoves(data, [{ preview: r, fileName }], [], SEM);
  const page = view(data, mv);
  assert.match(page, /待確認：可能已取消/);
  assert.match(page, /data-action="mv-confirm"/);
  assert.match(page, /匯入：調課 0 筆、取消 2 筆</);
  const n = applyMovesBatch(data, mv, mv.rows.map((x) => x.key));
  assert.deepEqual([n.applied, n.pending], [2, 0]);
  assert.deepEqual(data.school.classes.高一甲.moves.map((m) => [!!m.pending, !!m.confirmed]), [[false, true], [false, true]]);
});

test('標題只寫取消又找不到原單：直接記成取消，不給勾選（使用者 2027-01-02）', async () => {
  const { data, versions } = await school();
  const r = await parse(slip({ rows: SWAP, title: '取消　調　課　通　知　單' }), { fileName: '調課單.docx' });
  assert.ok(checkMovesAgainstTimetable(r, versions, SEM).results.every((x) => x.status === 'ok' && x.notice && !x.hold));
  const mv = previewMoves(data, [{ preview: r, fileName: '調課單.docx' }], [], SEM);
  assert.doesNotMatch(view(data, mv), /data-action="mv-confirm"/);
  assert.deepEqual([applyMovesBatch(data, mv)].map((n) => [n.applied, n.pending, n.cancelled]), [[0, 0, 2]]);
});

test('標題同時寫更改與已取消：預設不套用、列待確認；確認後才套用（#311）', async () => {
  const { data, versions } = await school();
  const title = '更改　調　課　通　知　單已取消';
  const r = await parse(slip({ rows: SWAP, title }));
  assert.ok(r.warnings.concat(r.sheets.flatMap((s) => s.warnings)).some((w) => w.code === 'moves_title_ambiguous' && /預設「照單取消」，不調課/.test(w.message) && !/預設不套用/.test(w.message)));
  const check = checkMovesAgainstTimetable(r, versions, SEM);
  assert.deepEqual(check.results.map((x) => [x.status, x.accepted, x.hold]), [['mismatch', false, true], ['mismatch', false, true]]);
  assert.match(check.results[0].message, /可能已取消（標題.*同時寫更改與取消）/);
  assert.deepEqual(toEngineMoves(r, check), []);

  const mv = previewMoves(data, [await read(slip({ rows: SWAP, title }))], [], SEM);
  assert.match(view(data, mv), /data-action="mv-confirm"/);
  assert.match(view(data, mv), /匯入：調課 0 筆、取消 2 筆</);
  const n = applyMovesBatch(data, mv);
  assert.deepEqual([n.applied, n.pending], [0, 2]);
  assert.ok(data.school.classes.高一甲.moves.every((m) => m.pending));
});

// 暫緩原因只在原始檔裡，開檔重新核對看不到，不可自動放行（#311）
test('可能已取消、刪除線的待確認，開檔重新核對後仍待確認', async () => {
  for (const flag of [{ maybeCancelled: '標題寫取消' }, { struck: true }, { unclosed: true }, { classGuess: '虛構' }]) {
    const { data } = await school();
    data.semester = { ...SEM };
    const preview = await parse(slip({ rows: SWAP }));
    for (const m of movesOf(preview)) Object.assign(m, flag);
    applyMovesBatch(data, previewMoves(data, [{ preview, fileName: '調課單.docx' }], [], SEM));
    const moves = () => data.school.classes.高一甲.moves;
    assert.equal(recheckPendingMoves(data), 0);
    assert.deepEqual(moves().map((m) => [m.pending, m.fileHold]), [[true, true], [true, true]]);
    // 舊存檔沒有 fileHold：看原因文字
    for (const m of moves()) delete m.fileHold;
    assert.equal(recheckPendingMoves(data), 0);
  }
});

test('科目本來就不符的取消單：原因寫出可能已取消，不預設勾選（#311）', async () => {
  const { data, versions } = await school();
  const r = await parse(slip({ rows: [row('國語', [9, 8, '二', 1], [9, 7, '一', 1])], title: '更改調課通知單已取消' }));
  const [x] = checkMovesAgainstTimetable(r, versions, SEM, {}, { learned: [{ classKey: '高一甲', hint: '國語', subject: '數學' }] }).results;
  assert.deepEqual([x.status, x.hold, x.suggested], ['mismatch', true, undefined]);
  assert.match(x.message, /可能已取消（.*另外：.*課表是「數學」/);
  applyMovesBatch(data, previewMoves(data, [{ preview: r, fileName: '調課單.docx' }], [], SEM));
  const [m] = data.school.classes.高一甲.moves;
  assert.equal(pendingKind(m), 'maybe');
  assert.equal(m.seen, undefined);
});

test('舊版照新單套用過的，重匯同一個檔會改回待確認（#311）', async () => {
  const { data } = await school();
  const make = async () => previewMoves(data, [await read(slip({ rows: SWAP, title: '更改調課通知單已取消' }))], [], SEM);
  const old = await make();
  applyMovesBatch(data, old, old.rows.map((x) => x.key));
  for (const m of data.school.classes.高一甲.moves) delete m.confirmed;   // 舊版是自動套用，沒有確認記號
  applyMovesBatch(data, await make());
  assert.deepEqual(data.school.classes.高一甲.moves.map((m) => !!m.pending), [true, true]);
});

test('標題同時寫更改與已取消、檔名也寫取消：仍不套用（#311）', async () => {
  const { versions } = await school();
  const r = await parse(slip({ rows: SWAP, title: '更改調課通知單已取消' }), { fileName: '調課單（取消）.docx' });
  const check = checkMovesAgainstTimetable(r, versions, SEM);
  assert.ok(check.results.every((x) => !x.accepted && x.hold));
});

test('更改單標題加註已取消：原單照常有效，確認前不被取代（#311）', async () => {
  const { data } = await school();
  const first = previewMoves(data, [await read(slip({ rows: SWAP }))], [], SEM);
  assert.equal(applyMovesBatch(data, first).applied, 2);
  const changed = slip({ rows: [row('國', [9, 7, '一', 1], [9, 9, '三', 2])], title: '更改　調　課　通　知　單已取消', issued: [9, 3] });
  const second = previewMoves(data, [await read(changed)], [], SEM);
  applyMovesBatch(data, second);
  const moves = data.school.classes.高一甲.moves;
  assert.equal(moves.filter((m) => !m.pending && !m.cancelled).length, 2, '原單兩筆照舊');
  assert.equal(moves.filter((m) => m.pending).length, 1);
});

test('備註寫取消：預設「照單取消」；選「照單調課」才套用，重新匯入不蓋回', async () => {
  const { data } = await school();
  const body = slip({ rows: [row('國', [9, 7, '一', 1], [9, 8, '二', 2], { note: '取消' })] });
  const make = async () => previewMoves(data, [await read(body)], [], SEM);
  let mv = await make();
  assert.match(mv.rows[0].message, /待確認：可能已取消/);
  assert.match(view(data, mv), /照單取消（1 筆不調課，記成已取消）/);
  assert.equal(applyMovesBatch(data, mv).cancelled, 1);
  assert.equal(data.school.classes.高一甲.moves[0].cancelled, true);

  mv = await make();
  assert.equal(applyMovesBatch(data, mv, [mv.rows[0].key]).applied, 1);
  const saved = () => data.school.classes.高一甲.moves;
  assert.deepEqual(saved().map((m) => [!!m.cancelled, !!m.confirmed]), [[false, true]]);

  mv = await make();
  assert.match(view(data, mv), /已匯入，你已確認/);
  applyMovesBatch(data, mv);
  assert.deepEqual(saved().map((m) => [!!m.cancelled, !!m.confirmed]), [[false, true]]);
});

test('表尾備註提到取消先前的調課：本張照常套用，只提示', async () => {
  const r = await parse(slip({ rows: SWAP, remark: '※原週四調國文取消調課，謝謝。' }));
  assert.deepEqual(bad(r), []);
  assert.match(r.warnings.find((w) => w.code === 'moves_footer_remark').message, /原週四調國文取消調課/);
  assert.ok(movesOf(r).every((m) => !m.maybeCancelled && !m.cancelled));
});

// ───────────── 11. 單據期間只當參考、換課要接得回起點 ─────────────

test('各列日期落在單據期間外：照常套用、不列警告，只給一則「單據期間填得較窄」', async () => {
  const { data } = await school();
  const r = await parse(slip({ rows: SWAP, range: ['115', '9', '8', '115', '9', '8'] }));
  assert.deepEqual(r.warnings.map((w) => [w.severity, w.code]), [['info', 'moves_range_narrow']]);
  assert.match(r.warnings[0].message, /單據期間填得較窄，已依各列日期套用/);
  const mv = previewMoves(data, [{ preview: r, fileName: 'a.docx' }], [], SEM);
  assert.deepEqual(mv.rows.map((x) => x.status), ['ok', 'ok']);
  assert.equal(applyMovesBatch(data, mv).applied, 2);
});

test('三節循環接得回起點不提示；接不回的那一串列待確認，整張一起暫緩', async () => {
  const cycle = [row('國', [9, 7, '一', 1], [9, 7, '一', 2]), row('英', [9, 7, '一', 2], [9, 8, '二', 1]), row('數', [9, 8, '二', 1], [9, 7, '一', 1])];
  assert.deepEqual(bad(await parse(slip({ rows: cycle }))), []);

  const r = await parse(slip({ rows: [...SWAP, row('體', [9, 9, '三', 1], [9, 10, '四', 1])] }));
  assert.deepEqual(movesOf(r).map((m) => !!m.unclosed), [false, false, true]);
  assert.match(bad(r)[0].message, /第 4 列的換課和同一張單其他列對不上.*待確認/);
  const { data, versions } = await school();
  assert.deepEqual(checkMovesAgainstTimetable(r, versions, SEM).results.map((x) => [x.status, !!x.hold, !!x.sheetHeld]), [['mismatch', true, true], ['mismatch', true, true], ['mismatch', true, true]]);
  const mv = previewMoves(data, [{ preview: r, fileName: 'a.docx' }], [], SEM);
  assert.match(view(data, mv), /待確認：和同一張單其他列的換課對不上/);
  assert.equal(applyMovesBatch(data, mv, mv.rows.map((x) => x.key)).applied, 3);
});

test('原樣打兩次的列只算一次，不因此標待確認', async () => {
  const r = await parse(slip({ rows: [SWAP[0], SWAP[0], SWAP[1]] }));
  assert.deepEqual(bad(r), []);
});

test('同班一組互換分成兩張單：併著看接得回來，不提示', async () => {
  const r = await parse(slip({ rows: [SWAP[0]] }) + slip({ rows: [SWAP[1]] }));
  assert.deepEqual(bad(r), []);
});
