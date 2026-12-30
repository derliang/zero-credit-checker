// 課表讀取漏課與錯誤閘門（Issue #266～#270）。全部使用程式合成的虛構樣本。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, tbl, movesTable } from './helpers/docx-builder.js';
import { parseTimetableDocx, parseMovesDocx, readDocx, tableGrid } from '../src/import/index.js';
import { applyTimetableImport, applyTimetableFiles, planTimetableImport } from '../app/school.js';
import { emptyData, normalizeData, compute, countedReadIssues, unreadVersions } from '../app/model.js';
import { confirmReadIssues, restorePending } from '../app/pending.js';
import { issuesFor } from '../app/issues.js';
import { classView } from '../app/model.js';
import { importDialog } from '../app/views/importview.js';
import { timetableView } from '../app/views/timetable.js';
import { todoView } from '../app/views/todo.js';
import { freshUi } from '../app/ui.js';
import { wipe } from '../app/wipe.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const TITLE = (cls = '高一甲班') => p(`一一五學年度第一學期領域課程表　${cls}　導師：王小明`);
const HEADER = ['時間', '週一', '週二', '週三', '週四', '週五'];
const label = (n) => `第${n}節|0${7 + n}:00|0${7 + n}:50`;
const FIVE = ['國文|林一中', '數學|陳二華', '英文|張三明', '物理|黃五德', '化學|何十全'];
/** rows：[節次欄文字, 週一, …] 或 { cells, after } */
const sheet = (rows, header = HEADER, cls) => TITLE(cls) + tbl([header, ...rows]);
// 檔名和網頁匯入一樣掛在解析結果上
const parse = async (body) => ({ ...await parseTimetableDocx(docx(body), { semester: SEM }), fileName: '虛構課表.docx' });
const first = async (body) => { const r = await parse(body); return { r, c: r.classes[0], cells: r.classes[0].version.cells }; };
const subject = (cells, wd, n) => cells[wd]?.[n]?.subject ?? null;
const week = (cells, n) => [1, 2, 3, 4, 5].map((wd) => subject(cells, wd, n));
const errors = (r) => r.warnings.filter((w) => w.severity === 'error');

// ───────────── #270 最左欄「課後(輔)」 ─────────────

test('#270 課後輔導的各種寫法（含分成兩段）從 docx 讀到第 8 節；課後營隊是第 9 節', async () => {
  for (const text of ['課後輔導', '輔導課', '課後(輔)', '課後（輔）', '課輔', '課後|(輔)|15:50|16:40', '課後|（輔）', '課後|輔導|15:50|16:40', '|課後輔導']) {
    const { r, cells } = await first(sheet([[label(1), ...FIVE], [text, ...FIVE]]));
    assert.deepEqual(week(cells, 8), ['國文', '數學', '英文', '物理', '化學'], text);
    assert.deepEqual(errors(r), [], text);
  }
  const camp = await first(sheet([[label(1), ...FIVE], ['課後|營隊', ...FIVE]]));
  assert.deepEqual(week(camp.cells, 9), ['國文', '數學', '英文', '物理', '化學']);
});

test('#270 只寫「課後」不猜是第幾節，照舊提醒', async () => {
  for (const text of ['課後', '課後|15:50|16:40']) {
    const { r, cells } = await first(sheet([[label(1), ...FIVE], [text, ...FIVE]]));
    assert.equal(subject(cells, 1, 8), null, text);
    assert.deepEqual(errors(r).map((w) => w.code), ['timetable_row_unread'], text);
  }
});

// ───────────── #266 橫跨兩個星期欄 ─────────────

const spanWarnings = (r) => r.warnings.filter((w) => w.code === 'cell_span');

test('#266 一格橫跨兩天、三天：每一天都讀到，並提醒確認', async () => {
  const two = await first(sheet([[label(3), { text: '體育|錢萬里', span: 2 }, '英文|張三明', '物理|黃五德', '化學|何十全']]));
  assert.deepEqual(week(two.cells, 3), ['體育', '體育', '英文', '物理', '化學']);
  assert.equal(spanWarnings(two.r).length, 1);
  assert.match(spanWarnings(two.r)[0].message, /週一、週二第3節：一格橫跨週一、週二/);
  const three = await first(sheet([[label(3), '國文|林一中', { text: '體育|錢萬里', span: 3 }, '化學|何十全']]));
  assert.deepEqual(week(three.cells, 3), ['國文', '體育', '體育', '體育', '化學']);
  assert.match(spanWarnings(three.r)[0].message, /週二、週三、週四/);
});

test('#266 同一星期占兩欄是正常版面：只算一節、不提醒；跨到它時兩天都讀', async () => {
  const header = ['時間', '週一', '週二', { text: '週三', span: 2 }, '週四', '週五'];
  const normal = await first(sheet([[label(1), '國文|林一中', '數學|陳二華', { text: '英文|張三明', span: 2 }, '物理|黃五德', '化學|何十全']], header));
  assert.deepEqual(week(normal.cells, 1), ['國文', '數學', '英文', '物理', '化學']);
  assert.deepEqual(normal.r.warnings.filter((w) => w.severity !== 'info'), []);
  const cross = await first(sheet([[label(1), '國文|林一中', { text: '體育|錢萬里', span: 3 }, '物理|黃五德', '化學|何十全']], header));
  assert.deepEqual(week(cross.cells, 1), ['國文', '體育', '體育', '物理', '化學']);
  assert.equal(spanWarnings(cross.r).length, 1);
});

test('#266 整列合併的午餐、朝會照舊不讀', async () => {
  const { r, cells } = await first(sheet([
    [label(1), ...FIVE],
    [{ text: '午餐與午休' }, { text: '午餐11:50-12:20', span: 5 }],
    ['第0節', { text: '朝會', span: 5 }],
  ]));
  assert.deepEqual(week(cells, 0), [null, null, null, null, null]);
  assert.deepEqual(r.warnings.filter((w) => w.severity !== 'info'), []);
});

// ───────────── #267 少儲存格 ─────────────

test('#267 少最後一格、少中間一格、多一格：整列不讀，列出是哪一班哪一節', async () => {
  for (const row of [FIVE.slice(0, 4), [FIVE[0], ...FIVE.slice(2)], [...FIVE, '音樂|李四方']]) {
    const { r, c, cells } = await first(sheet([[label(1), ...FIVE], [label(3), ...row]]));
    assert.deepEqual(week(cells, 3), [null, null, null, null, null], '不猜少的是哪一天');
    assert.deepEqual(week(cells, 1), ['國文', '數學', '英文', '物理', '化學'], '其他列照讀');
    assert.deepEqual(errors(r).map((w) => [w.code, w.period, w.className]), [['timetable_row_width', '3', '高一甲班']]);
    assert.match(errors(r)[0].message, /第3節/);
    assert.deepEqual(c.version.readIssues.map((i) => i.period), ['3']);
  }
});

test('#267 gridAfter 留下的缺格不當成空堂，列出是哪一天', async () => {
  const { r, cells } = await first(sheet([[label(1), ...FIVE], { cells: [label(3), ...FIVE.slice(0, 4)], after: 1 }]));
  assert.deepEqual(week(cells, 3), ['國文', '數學', '英文', '物理', null]);
  assert.deepEqual(errors(r).map((w) => [w.code, w.period, w.weekday]), [['timetable_cell_missing', '3', 5]]);
});

test('#267 gridBefore 少掉的是節次欄的一格：星期欄齊全就照讀', async () => {
  const header = ['高中部', '初中部', ...HEADER.slice(1)];
  const { r, cells } = await first(sheet([[label(1), label(1), ...FIVE], { cells: [label(3), ...FIVE], before: 1 }], header));
  assert.deepEqual(week(cells, 3), ['國文', '數學', '英文', '物理', '化學']);
  assert.deepEqual(errors(r), []);
});

test('#267 空白儲存格仍是空堂，不多出提醒', async () => {
  const { r, c, cells } = await first(sheet([[label(1), ...FIVE], [label(3), '國文|林一中', '', '', '', '']]));
  assert.deepEqual(week(cells, 3), ['國文', null, null, null, null]);
  assert.deepEqual(r.warnings.filter((w) => w.severity !== 'info'), []);
  assert.equal(c.version.readIssues, undefined);
});

test('#267 第 8 節少格只提醒', async () => {
  const { r, c } = await first(sheet([[label(1), ...FIVE], ['第8節', ...FIVE.slice(0, 4)]]));
  assert.deepEqual(errors(r), []);
  assert.deepEqual(c.version.readIssues.map((i) => [i.code, i.period]), [['timetable_row_width', '8']]);
});

// ───────────── #268 巢狀表格 ─────────────

const nestedRow = (cell) => sheet([[label(1), ...FIVE], [label(3), '國文|林一中', cell, '英文|張三明', '物理|黃五德', '化學|何十全']]);

test('#268 小表格裡的課讀進來並提醒確認（單格、上下排、左右排、和段落混用）', async () => {
  for (const cell of [
    { text: '', nested: [['數學|陳二華']] },
    { text: '', nested: [['數學'], ['陳二華']] },
    { text: '', nested: [['數學', '陳二華']] },
    { text: '數學', nested: [['陳二華']] },
  ]) {
    const { r, c, cells } = await first(nestedRow(cell));
    assert.deepEqual(cells[2][3], { subject: '數學', teacher: '陳二華' });
    assert.ok(r.warnings.some((w) => w.code === 'cell_nested' && w.severity === 'warning' && /第3節.*「數學」（陳二華）/.test(w.message)));
    assert.equal(c.version.readIssues, undefined, '讀得出來的只提醒，不暫停');
  }
});

test('#268 排不出單一科目：列為讀不到，不當成空堂', async () => {
  for (const nested of [[['數學', '英文'], ['陳二華', '張三明']], [['數學', '英文']], [['數學|陳二華|／|英文|張三明']]]) {
    const { r, c, cells } = await first(nestedRow({ text: '', nested }));
    assert.equal(subject(cells, 2, 3), null);
    assert.deepEqual(errors(r).map((w) => [w.code, w.weekday, w.period]), [['timetable_nested_unread', 2, '3']]);
    assert.deepEqual(c.version.readIssues.map((i) => i.code), ['timetable_nested_unread']);
  }
});

test('#268 只有巢狀表格的列、節次又看不懂：照樣提醒', async () => {
  const { r } = await first(sheet([[label(1), ...FIVE], ['課後', { text: '', nested: [['數學|陳二華']] }, '', '', '', '']]));
  assert.deepEqual(errors(r).map((w) => w.code), ['timetable_row_unread']);
});

test('#268 沒有文字的小表格不影響結果；儲存格的段落維持原樣（名冊、調課單共用的讀取不變）', async () => {
  const plain = await first(nestedRow('數學|陳二華'));
  const empty = await first(nestedRow({ text: '數學|陳二華', nested: [['']] }));
  assert.deepEqual(empty.cells, plain.cells);
  assert.deepEqual(empty.r.warnings, plain.r.warnings);
  const table = (await readDocx(docx(tbl([[{ text: '甲', nested: [['乙']] }]]))))[0];
  const cell = tableGrid(table)[0][0];
  assert.deepEqual(cell.paragraphs, ['甲', ''], '小表格的字只記在 nested');
  assert.equal(cell.text, '甲\n');
  assert.deepEqual(cell.nested.paragraphs, ['甲', '乙', '']);
});

test('#268 調課單裡有巢狀表格，讀出的調課不變', async () => {
  const body = movesTable({ className: '高一甲', sheetNo: 1, range: [115, 9, 2, 9, 3], issued: [8, 28], rows: [['數', [9, 2, '三', 2], [9, 3, '四', 3]]] });
  const options = { semester: SEM, classNames: ['高一甲班'] };
  const before = await parseMovesDocx(docx(body), options);
  const after = await parseMovesDocx(docx(body.replace('</w:p></w:tc>', '</w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>備</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:tc>')), options);
  assert.deepEqual(after.sheets, before.sheets);
});

// ───────────── #269 讀取錯誤跟著版本保存、暫停判定 ─────────────

const dataWith = () => {
  const d = emptyData();
  d.semester = { ...SEM, label: '' };
  d.school.calendar = { dayMarks: [{ date: '2026-10-09', type: 'holiday', label: '虛構假日', source: '虛構' }], periodMarks: [] };
  return d;
};
const classOf = (d) => d.classes.find((c) => c.classKey === d.school && c.classKey) ?? d.classes[0];
const apply = (d, tt, options = {}) => {
  applyTimetableImport(d, tt, tt.classes.map((c) => c.classKey), { semester: SEM, ...options });
  const c = d.classes[0];
  if (!c.students.length) c.students = [{ id: 's1', seat: 1, name: '林虛構', studentNo: '900001' }];
  return c;
};
const version = (d) => d.school.classes[d.classes[0].classKey].timetableVersions[0];
const held = (d) => compute(d, d.classes[0], `${Math.random()}`).students[0].subjects.filter((s) => s.hold?.length).length;
const bad = () => parse(sheet([[label(1), ...FIVE], [label(3), ...FIVE.slice(0, 4)]]));
const good = () => parse(sheet([[label(1), ...FIVE], [label(3), ...FIVE]]));
const badEight = () => parse(sheet([[label(1), ...FIVE], ['第8節', ...FIVE.slice(0, 4)]]));

test('#269 有讀取錯誤照樣可以套用；錯誤存進版本、重新開啟還在、整班暫停判定', async () => {
  const d = dataWith();
  const preview = String(importDialog({ data: d, ui: { ...freshUi(), imp: { tt: await bad() } } }));
  assert.match(preview, /1 班的課表有地方沒讀對：高一甲班/);
  assert.doesNotMatch(preview, /data-action="tt-apply" disabled/);
  apply(d, await bad());
  assert.equal(version(d).readIssues.length, 1);
  const again = normalizeData(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(version(again).readIssues, version(d).readIssues);
  const r = compute(again, again.classes[0], 'p1');
  assert.ok(r.readiness.some((c) => c.code === 'timetable_errors' && c.blocking && !c.ok));
  assert.ok(r.students[0].subjects.length && r.students[0].subjects.every((s) => s.hold.some((h) => h.code === 'timetable_errors')));
});

test('#269 待處理列出沒讀對的地方、課表版本頁標出來；按「確認無誤」解除、可取回', async () => {
  const d = dataWith();
  const c = apply(d, await bad());
  const app = () => ({ data: d, ui: { ...freshUi(), ttTab: 'versions' } });
  const item = issuesFor(app(), classView(d, c), compute(d, c, 'q1')).items.find((x) => x.title === '課表有讀取錯誤');
  assert.equal(item.lines.length, 1);
  assert.match(item.lines[0], /第3節/);
  assert.equal(item.students.size, 1);
  assert.deepEqual(item.actions.map((a) => [a.label, a.action]), [['確認無誤', 'tt-issues-ok']]);
  assert.match(String(todoView(app(), classView(d, c), compute(d, c, 'q1'))), /沒有讀對的地方 1 處/);
  const page = () => String(timetableView(app(), classView(d, c), compute(d, c, `${Math.random()}`)));
  assert.match(page(), /匯入時有 1 處沒有讀對，這班暫停判定/);

  assert.equal(confirmReadIssues(d, c.classKey), 1);
  assert.equal(held(d), 0);
  assert.match(page(), /已確認無誤/);
  const log = d.pendingDone.at(-1);
  assert.match(log.label, /高一甲班：課表讀取錯誤/);
  restorePending(d, log.id);
  assert.ok(held(d) > 0);
});

test('#269 只影響第 8 節的錯誤只提醒；第 8 節固定不計（#273），舊設定勾了也不暫停', async () => {
  const d = dataWith();
  apply(d, await badEight());
  assert.equal(version(d).readIssues.length, 1);
  assert.equal(held(d), 0);
  assert.equal(countedReadIssues(d, version(d)).length, 0);
  d.settings.countedPeriods = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.equal(countedReadIssues(d, version(d)).length, 0);
  assert.equal(held(d), 0);
});

test('#269 看不出是哪一節的列（row_unread）也暫停', async () => {
  const d = dataWith();
  apply(d, await parse(sheet([[label(1), ...FIVE], ['課後', ...FIVE]])));
  assert.equal(version(d).readIssues[0].period, undefined);
  assert.ok(held(d) > 0);
});

test('#269 重新匯入沒有錯誤的同一份課表就解除；同樣有錯誤的再匯一次，確認過的不用重按', async () => {
  const d = dataWith();
  const c = apply(d, await bad());
  confirmReadIssues(d, c.classKey);
  const same = await bad();
  assert.equal(planTimetableImport(d, same, SEM)[0].duplicate, true);
  assert.doesNotMatch(String(importDialog({ data: d, ui: { ...freshUi(), imp: { tt: same } } })), /暫停判定，直到/);
  apply(d, same);
  assert.ok(version(d).readIssuesOk, '內容與問題都一樣：保留確認');
  // 修好的檔：格子不同；這種檔沒有日期，要填原本那版的起用日並選「取代」
  const fixed = await good();
  assert.equal(planTimetableImport(d, fixed, SEM, SEM.startDate)[0].status, 'conflict');
  apply(d, fixed, { replaceSameDate: true, from: SEM.startDate });
  assert.equal(d.school.classes[c.classKey].timetableVersions.length, 1);
  assert.equal(version(d).readIssues, undefined);
  assert.equal(held(d), 0);
});

test('#269 格子相同、只是這次讀得完整：版本上的舊問題清掉', async () => {
  const d = dataWith();
  // 第 3 節週二在小表格裡排不出科目 → 這一格沒讀；修好的檔週二本來就空堂，格子相同
  const unread = await first(nestedRow({ text: '', nested: [['數學', '英文']] }));
  apply(d, unread.r);
  assert.ok(held(d) > 0);
  const clean = await parse(nestedRow(''));
  apply(d, clean);
  assert.equal(version(d).readIssues, undefined);
  assert.equal(held(d), 0);
});

test('#269 舊存檔（版本沒有這個欄位）照常判定；重新匯入同一份有問題的課表會補上', async () => {
  const d = dataWith();
  apply(d, await bad());
  delete version(d).readIssues;
  const old = normalizeData(JSON.parse(JSON.stringify(d)));
  assert.equal(held(old), 0);
  assert.equal(unreadVersions(old, old.classes[0]).length, 0);
  apply(old, await bad());
  assert.ok(held(old) > 0);
});

test('#269 分批匯入與一次匯入結果相同；刪除全部課表時一併清掉確認紀錄', async () => {
  const files = async () => [{ tt: await bad(), from: '' }, { tt: await good(), from: '2026-10-05' }];
  const once = dataWith();
  applyTimetableFiles(once, await files(), ['高一甲'], { semester: SEM });
  const steps = dataWith();
  for (const f of await files()) applyTimetableImport(steps, f.tt, ['高一甲'], { semester: SEM, from: f.from });
  const shape = (d) => Object.values(d.school.classes)[0].timetableVersions.map(({ id, ...v }) => v);
  assert.deepEqual(shape(once), shape(steps));
  assert.deepEqual(shape(once).map((v) => !!v.readIssues), [true, false]);
  const c = once.classes[0];
  confirmReadIssues(once, c.classKey);
  assert.equal(once.pendingDone.length, 1);
  wipe(once, 'timetable');
  assert.equal(once.pendingDone.length, 0);
});

test('#269 同一個檔有兩張內容不同的同班課表：只有差在計入節次時暫停', async () => {
  const twice = (n) => parse(sheet([[label(n), ...FIVE]]) + sheet([[label(n), ...FIVE.slice(0, 4), '音樂|李四方']]));
  assert.deepEqual((await twice(3)).classes[0].version.readIssues.map((i) => i.period), ['3']);
  assert.deepEqual((await twice(8)).classes[0].version.readIssues.map((i) => i.period), ['8']);
});
