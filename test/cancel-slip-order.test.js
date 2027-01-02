// 取消單比原單早匯入也有效（使用者 2027-01-02）：存檔記單據種類，原單先到、後到、一次匯入的結果都相同；舊存檔照舊。全部用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMovesDocx } from '../src/import/index.js';
import { buildActualSchedule, resolveMoves } from '../src/schedule.js';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { deleteMove, restoreCancelled, recheckPendingMoves, setMovesCancelled } from '../app/school.js';
import { autoSupersededOf } from '../app/model.js';
import { importDialog } from '../app/views/importview.js';
import { cancelKeys, suggestedKeys } from '../app/views/mvreview.js';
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
const CANCEL = '取消　調　課　通　知　單';
const read = async (opts, fileName) => ({ preview: await parseMovesDocx(docx(slip({ rows: SWAP, ...opts })), { semester: SEM, fileName }), fileName });
const original = (opts = {}) => read(opts, '原單.docx');
const cancel = (opts = {}) => read({ title: CANCEL, issued: [9, 3], ...opts }, '取消單.docx');
const class1 = (data) => data.school.classes.高一甲;
/** 一批匯入；沒有指定就用預覽的預設選擇 */
function put(data, files, { confirmed = null, cancelled = null } = {}) {
  const mv = previewMoves(data, structuredClone(files), [], SEM);
  const n = applyMovesBatch(data, mv, confirmed?.(mv) ?? suggestedKeys(mv), [], { cancelledKeys: cancelled?.(mv) ?? cancelKeys(mv) });
  return { mv, n };
}
const engineInput = (data) => ({ semester: SEM, timetableVersions: class1(data).timetableVersions, moves: autoSupersededOf(data, class1(data)).moves.filter((m) => !m.pending), dayMarks: [] });
/** 9/7、9/8 第 1 節實際上什麼課 */
const arranged = (data) => { const s = buildActualSchedule(engineInput(data)); return ['2026-09-07', '2026-09-08'].map((d) => s.days.get(d).get('1').subject[0]).join(''); };
const ORIG = '國數', MOVED = '數國';
const anomalies = (data) => buildActualSchedule(engineInput(data)).anomalies.map((a) => a.code);
/** 每一列最後怎麼算（不看存放順序） */
const result = (data) => { const r = resolveMoves(class1(data).moves); return class1(data).moves.map((m) => `${m.source}:${m.pending ? '待確認' : m.cancelled ? '取消' : r.get(m)?.status ?? '調課'}`).sort(); };
const VOID = ['原單.docx:withdrawn', '原單.docx:withdrawn', '取消單.docx:notice', '取消單.docx:notice'];

test('取消單先到、原單先到、一次匯入、再重匯：原單都自動取消，結果相同', async () => {
  const [o, c] = [await original(), await cancel()];
  for (const [name, batches] of [['一次匯入', [[o, c]]], ['一次匯入（取消單在前）', [[c, o]]], ['原單先到', [[o], [c]]], ['取消單先到', [[c], [o]]], ['取消單先到後全部重匯', [[c], [o], [c], [o]]]]) {
    const { data } = await school();
    for (const files of batches) put(data, files);
    assert.deepEqual(result(data), VOID, name);
    assert.equal(arranged(data), ORIG, name);
    assert.deepEqual(anomalies(data), [], name);
  }
});

test('同一天發、或取消單的列順序不同：取消單先到一樣有效', async () => {
  for (const [name, o, c] of [['同一天發', await original({ issued: [9, 3] }), await cancel()], ['列順序不同', await original({ issued: [9, 3] }), await cancel({ rows: [...SWAP].reverse() })]]) {
    for (const batches of [[[c], [o]], [[o], [c]], [[o, c]], [[c, o]]]) {
      const { data } = await school();
      for (const files of batches) put(data, files);
      assert.equal(arranged(data), ORIG, name);
      assert.deepEqual(result(data), VOID, name);
    }
  }
});

test('取消單先到：原單還沒匯入時不調課、不列待確認；匯入原單的預覽寫明已有取消單', async () => {
  const { data } = await school();
  const first = put(data, [await cancel()]);
  assert.deepEqual([first.n.applied, first.n.pending, first.n.cancelled], [0, 0, 2]);
  assert.ok(class1(data).moves.every((m) => m.slip === 'cancel' && !m.pending && !m.cancelled));
  assert.deepEqual(result(data), ['取消單.docx:waiting', '取消單.docx:waiting']);
  assert.equal(arranged(data), ORIG);
  const mv = previewMoves(data, [await original()], [], SEM);
  const page = String(importDialog({ data, ui: { impMvConfirm: [], impMvCancel: [], imp: { mv } } }));
  assert.match(page, /● 已有取消單，不調課/);
  assert.match(page, /真正需要你看的 0 筆/);
  assert.match(page, /匯入：調課 0 筆、取消 2 筆</);
});

test('取消單之後又發新單（發單日較晚）：新單照常調課，和匯入先後無關', async () => {
  const [o, c, n] = [await original(), await cancel(), await read({ issued: [9, 4] }, '新單.docx')];
  for (const batches of [[[c], [n], [o]], [[c], [o], [n]], [[o], [c], [n]], [[o, c, n]], [[n], [c], [o]]]) {
    const { data } = await school();
    for (const files of batches) put(data, files);
    assert.equal(arranged(data), MOVED, batches.map((b) => b.map((f) => f.fileName)).join('／'));
  }
});

test('在調課紀錄按「恢復」：調課成立；取消單或原單哪一列按都一樣，重匯、原單後到都維持，也能改回取消', async () => {
  const slipIds = (data) => class1(data).moves.filter((m) => m.slip === 'cancel').map((m) => m.id);
  // 還沒有原單：照單上寫的調
  const { data } = await school();
  put(data, [await cancel()]);
  assert.equal(restoreCancelled(data, '高一甲', slipIds(data)[0]), 2, '整張一起');
  assert.equal(arranged(data), MOVED);
  put(data, [await cancel()]);
  assert.equal(arranged(data), MOVED, '重匯取消單不變回取消');
  put(data, [await original()]);
  assert.equal(arranged(data), MOVED, '原單後到照調');
  assert.equal(class1(data).moves.length, 4);
  assert.equal(restoreCancelled(data, '高一甲', slipIds(data)[0], false), 2);
  assert.equal(arranged(data), ORIG, '改回取消');
  // 從被取消的原單按
  const id = class1(data).moves.find((m) => m.source === '原單.docx').id;
  assert.equal(restoreCancelled(data, '高一甲', id), 2);
  assert.equal(arranged(data), MOVED);
  const input = { ...engineInput(data), ceremonies: { opening: false, closing: false }, students: [{ id: 's', name: '虛構生' }], absences: [] };
  assert.deepEqual(crossCheck(input, computeClass(input)).mismatches, []);
});

test('同一份取消單存了兩份：恢復時一起恢復', async () => {
  const { data } = await school();
  put(data, [await original()]);
  put(data, [await cancel()]);
  put(data, [{ ...(await cancel()), fileName: '取消單副本.docx' }]);
  restoreCancelled(data, '高一甲', class1(data).moves.find((m) => m.slip === 'cancel').id);
  assert.equal(arranged(data), MOVED);
});

test('同一張取消單裡，有的列備註寫更改：那一列照單調課，其他列取消', async () => {
  const c = await cancel({ rows: [SWAP[0], row('英', [9, 7, '一', 2], [9, 9, '三', 1], { note: '更改' }), row('體', [9, 9, '三', 1], [9, 7, '一', 2], { note: '更改' })] });
  assert.deepEqual(c.preview.sheets[0].moves.map((m) => m.slip), ['cancel', 'correct', 'correct']);
  const { data } = await school();
  assert.deepEqual((({ applied, pending, cancelled }) => [applied, pending, cancelled])(put(data, [c]).n), [2, 0, 1], '取消的那列換課湊不成對也不列待確認');
  const s = buildActualSchedule(engineInput(data));
  assert.equal(arranged(data), ORIG);
  assert.deepEqual([s.days.get('2026-09-07').get('2').subject, s.days.get('2026-09-09').get('1').subject], ['體育', '英語文']);
});

test('取消單刪掉：原單恢復調課；取消單按過取消：原單仍是取消', async () => {
  const { data } = await school();
  put(data, [await cancel()]);
  put(data, [await original()]);
  const ids = class1(data).moves.filter((m) => m.slip === 'cancel').map((m) => m.id);
  setMovesCancelled(data, '高一甲', ids, true);
  assert.equal(arranged(data), ORIG);
  for (const id of ids) deleteMove(data, '高一甲', id);
  assert.equal(arranged(data), MOVED);
});

/** 改成升級前的樣子：沒有單據種類 */
const old = (data) => { class1(data).moves = JSON.parse(JSON.stringify(class1(data).moves)).map(({ slip: _, ...m }) => m); };

test('舊存檔（沒有單據種類）：重開後行為不變；重匯取消單才補上種類', async () => {
  const { data } = await school();
  put(data, [await original()]);
  put(data, [await cancel()]);
  old(data);
  class1(data).moves = class1(data).moves.map((m) => ({ ...m, fp: ['舊版指紋'] }));   // 解析器改版後，同一份檔的指紋會不同
  const before = JSON.stringify(class1(data).moves);
  assert.equal(recheckPendingMoves(data), 0);
  assert.equal(JSON.stringify(class1(data).moves), before, '載入不改舊存檔');
  assert.equal(arranged(data), MOVED, '沒有種類的舊列照一般調課算，和升級前相同');
  put(data, [await cancel()]);
  assert.equal(class1(data).moves.length, 4, '補種類，不多存一份');
  assert.deepEqual(result(data), VOID);
  assert.equal(arranged(data), ORIG);
});

test('舊存檔裡待確認或已按不調課的取消單：重開不變；重匯後等原單，不多存一份', async () => {
  for (const state of [{ pending: true, pendingReason: '取消單找不到要取消的原單', fileHold: true }, { cancelled: true }]) {
    const { data } = await school();
    put(data, [await cancel()]);
    old(data);
    class1(data).moves = class1(data).moves.map((m) => ({ ...m, ...state }));
    const before = JSON.stringify(class1(data).moves);
    recheckPendingMoves(data);
    assert.equal(JSON.stringify(class1(data).moves), before);
    put(data, [await original()]);
    assert.equal(arranged(data), MOVED, '舊列沒有種類，原單照常調課（和升級前相同）');
    put(data, [await cancel()]);
    assert.equal(class1(data).moves.length, 4);
    assert.equal(arranged(data), ORIG);
  }
});

test('第二套演算法（交叉核對）和主引擎一致', async () => {
  const [o, c] = [await original(), await cancel()];
  for (const batches of [[[c]], [[c], [o]], [[o], [c]], [[o, c]]]) {
    const { data } = await school();
    for (const files of batches) put(data, files);
    const input = { ...engineInput(data), ceremonies: { opening: false, closing: false }, students: [{ id: 's', name: '虛構生' }], absences: [] };
    assert.deepEqual(crossCheck(input, computeClass(input)).mismatches, [], JSON.stringify(batches.map((b) => b.length)));
  }
});
