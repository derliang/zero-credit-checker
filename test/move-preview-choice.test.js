// 匯入調課單預覽（#487）：每張單直接選「照單調課／照單取消／之後再決定」，選之前看得到會受影響的每一列。全部用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMovesDocx } from '../src/import/index.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { importDialog } from '../app/views/importview.js';
import { cancelKeys, suggestedKeys, pickMoves, sheetKeys, reviewBlock, choiceOf } from '../app/views/mvreview.js';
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
const BOTH = '更改　調　課　通　知　單已取消';
const read = async (body, fileName = '調課單.docx') => ({ preview: await parse(body, { fileName }), fileName });
const view = (data, mv, ui = {}) => String(importDialog({ data, ui: { impMvConfirm: suggestedKeys(mv), impMvCancel: cancelKeys(mv), ...ui, imp: { mv } } }));
const saved = (data) => data.school.classes.高一甲.moves;
const state = (data) => saved(data).map((m) => (m.pending ? '待確認' : m.cancelled ? '取消' : '調課'));
const apply = (data, mv, { confirmed = suggestedKeys(mv), cancelled = cancelKeys(mv) } = {}) => applyMovesBatch(data, mv, confirmed, [], { cancelledKeys: cancelled });
const radios = (out) => [...out.matchAll(/<input type="radio" name="mvc-[^"]*" value="(\w+)"[^>]*?(checked)?> ([^<]*)</g)].map((m) => [m[1], !!m[2], m[3]]);

test('標題同時寫更改與取消：三種都能選，預設「照單取消」，每個選項寫出結果', async () => {
  const { data } = await school();
  const mv = previewMoves(data, [await read(slip({ rows: SWAP, title: BOTH }))], [], SEM);
  const out = view(data, mv);
  assert.deepEqual(radios(out), [
    ['apply', false, '照單調課（2 筆都調，照新節次算）'],
    ['cancel', true, '照單取消（2 筆不調課，先前的調課單照舊）'],
    ['later', false, '之後再決定（先存成待確認，還沒調課）'],
  ]);
  const unit = out.slice(out.indexOf('mv-group'), out.indexOf('mv-choice'));
  assert.equal(unit.match(/待確認：可能已取消/g).length, 1, '每一列原因相同時只寫一次');
  assert.match(out, /匯入：調課 0 筆、取消 2 筆</);
  const n = apply(data, mv);
  assert.deepEqual([n.applied, n.pending, n.cancelled], [0, 0, 2]);
  assert.deepEqual(state(data), ['取消', '取消']);
  assert.ok(saved(data).every((m) => m.log.at(-1).action === 'reject' && !m.slipCancel), '和按「不調課」同一種紀錄');
});

test('照單取消：先前的原單照舊有效；選照單調課才取代原單', async () => {
  const changed = () => slip({ rows: [row('國', [9, 7, '一', 1], [9, 9, '三', 2])], title: BOTH, issued: [9, 3] });
  for (const [pick, want] of [['cancel', ['調課', '調課', '取消']], ['apply', ['調課', '調課', '調課']], ['later', ['調課', '調課', '待確認']]]) {
    const { data } = await school();
    apply(data, previewMoves(data, [await read(slip({ rows: SWAP }))], [], SEM));
    const mv = previewMoves(data, [await read(changed(), '更改.docx')], [], SEM);
    const keys = mv.rows.map((r) => r.key);
    const next = pickMoves(mv, { confirmed: [], cancelled: cancelKeys(mv) }, keys, pick);
    apply(data, mv, next);
    assert.deepEqual(state(data), want, pick);
  }
});

test('新舊單並排那塊不再另放一顆按鈕，寫出目前選的結果', async () => {
  const { data } = await school();
  apply(data, previewMoves(data, [await read(slip({ rows: SWAP }))], [], SEM));
  const mv = previewMoves(data, [await read(slip({ rows: [row('國', [9, 7, '一', 1], [9, 9, '三', 2])], title: BOTH, issued: [9, 3] }), '更改.docx')], [], SEM);
  const out = view(data, mv);
  assert.doesNotMatch(out, /確認取代/);
  assert.match(out, /目前選「照單取消」：舊單照舊，新單不調課。/);
  assert.match(view(data, mv, { impMvCancel: [], impMvConfirm: mv.rows.map((r) => r.key) }), /目前選「照單調課」：舊單停用的列不再算，改照新單。/);
});

test('重新匯入：沿用取消；這次明確選「照單調課」就改成調課，之後再匯入也不變回取消', async () => {
  const { data } = await school();
  const make = async () => previewMoves(data, [await read(slip({ rows: SWAP, title: BOTH }))], [], SEM);
  apply(data, await make());
  apply(data, await make());
  assert.deepEqual(state(data), ['取消', '取消']);
  let mv = await make();
  apply(data, mv, { confirmed: mv.rows.map((r) => r.key), cancelled: [] });
  assert.deepEqual(state(data), ['調課', '調課']);
  mv = await make();
  assert.equal(radios(view(data, mv)).length, 0, '決定過的不再問');
  apply(data, mv);
  assert.deepEqual(state(data), ['調課', '調課']);
});

test('取消單還沒有原單：直接記成取消，不詢問也不列待確認（使用者 2027-01-02）', async () => {
  const { data } = await school();
  const mv = previewMoves(data, [await read(slip({ rows: SWAP, title: '取消　調　課　通　知　單' }))], [], SEM);
  const page = view(data, mv);
  assert.deepEqual(radios(page), []);
  assert.match(page, /真正需要你看的 0 筆/);
  assert.match(page, /● 取消，照原課表 2</);
  assert.match(page, /匯入：調課 0 筆、取消 2 筆</);
  const n = apply(data, mv);
  assert.deepEqual([n.applied, n.pending, n.cancelled], [0, 0, 2]);
  assert.ok(saved(data).every((m) => m.slip === 'cancel' && !m.pending));
});

test('單上沒寫取消的（科目不符）：沒有「照單取消」，預設之後再決定', async () => {
  const { data } = await school();
  const mv = previewMoves(data, [await read(slip({ rows: [row('體', [9, 7, '一', 1], [9, 8, '二', 2])] }))], [], SEM);
  assert.deepEqual(radios(view(data, mv)).map(([k, on]) => [k, on]), [['apply', false], ['later', true]]);
  assert.match(view(data, mv), /匯入：調課 0 筆、待確認 1 筆</);
});

test('備註只有一列寫取消：那一列自己一份、預設取消，不跟著同張其他列一起調課', async () => {
  const { data } = await school();
  const mv = previewMoves(data, [await read(slip({ rows: [row('體', [9, 7, '一', 1], [9, 8, '二', 2]), row('體', [9, 9, '三', 1], [9, 10, '四', 1], { note: '取消' })] }))], [], SEM);
  const [odd, off] = ['mismatch', 'cancelled'].map((s) => mv.rows.find((r) => r.status === s));
  assert.ok(odd && off);
  assert.deepEqual(sheetKeys(mv, odd.key), [odd.key]);
  apply(data, mv, pickMoves(mv, { confirmed: [], cancelled: cancelKeys(mv) }, sheetKeys(mv, odd.key), 'apply'));
  assert.deepEqual(state(data), ['調課', '取消']);
});

test('選之前看得到會受影響的每一列，不只前四列', () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({ key: `0|m${i + 1}`, sheetId: 'S1', className: '虛構班', subject: `科目${i + 1}`, status: 'mismatch', cause: 'subject', sheetHeld: true, message: `虛構原因 ${i + 1}`, from: { date: '2026-10-05', period: i + 1 }, to: { date: '2026-10-06', period: i + 1 } }));
  const out = String(reviewBlock({ rows, pairs: [], many: false }, rows, 7, new Set()));
  for (let i = 1; i <= 7; i++) { assert.match(out, new RegExp(`科目${i}<`)); assert.match(out, new RegExp(`虛構原因 ${i}<`)); }
  assert.match(out, /照單調課（7 筆都調/);
});

test('選擇互斥：改選一種就離開另一種；回到預設', () => {
  const r = { key: '0|a', sheetId: 'S', status: 'mismatch', cause: 'pair', saysCancel: 'maybe', from: {}, to: {} };
  const mv = { rows: [r] };
  const now = (s) => choiceOf(r, new Set(s.confirmed), new Set(s.cancelled));
  let s = { confirmed: [], cancelled: cancelKeys(mv) };
  assert.equal(now(s), 'cancel');
  for (const pick of ['apply', 'later', 'cancel', 'apply']) { s = pickMoves(mv, s, ['0|a'], pick); assert.equal(now(s), pick); }
  assert.equal(now(pickMoves(mv, s, ['0|a'], '')), 'cancel');
});

test('預覽的說明寫出三種選擇與預設，寫明取消的單不再說「預設不套用」', async () => {
  for (const file of [await read(slip({ rows: SWAP, title: BOTH })), await read(slip({ rows: SWAP }), '調課單(取消).docx'), await read(slip({ rows: [row('國', [9, 7, '一', 1], [9, 8, '二', 1], { note: '取消' }), SWAP[1]] }))]) {
    const { data } = await school();
    const mv = previewMoves(data, [file], [], SEM);
    const out = String(importDialog({ data, ui: { imp: { mv } } }));
    assert.match(out, /逐張選：「照單調課」、「照單取消」（單上寫了取消才有）或「之後再決定」/);
    assert.match(out, /單上寫明取消的預設「照單取消」，其他的預設「之後再決定」/);
    assert.doesNotMatch(out, /預設不套用|確認後再勾選|請核對原調課單/);
  }
  const { data } = await school();
  const both = String(importDialog({ data, ui: { imp: { mv: previewMoves(data, [await read(slip({ rows: SWAP, title: BOTH }))], [], SEM) } } }));
  assert.match(both, /同時寫更改與取消：預設「照單取消」，不調課；學校仍照這張單上課才改選「照單調課」/);
});

test('取消單的換課接不回起點：不列待確認，也不出現「對不上，待確認」警語；一般的單照舊提醒', async () => {
  const half = [row('國', [9, 7, '一', 1], [9, 8, '二', 1])];   // 只有一半，接不回起點
  const { data } = await school();
  const page = async (title) => {
    const mv = previewMoves(data, [await read(slip({ rows: half, ...(title ? { title } : {}) }))], [], SEM);
    return { mv, out: view(data, mv) };
  };
  const cancel = await page('取消　調　課　通　知　單');
  assert.doesNotMatch(cancel.out, /對不上（改訂沒有接回原訂）|和同一張單其他列的換課對不上/);
  assert.ok(cancel.mv.rows.every((r) => r.status === 'ok' && r.notice && !r.hold));
  const normal = await page();
  assert.match(normal.out, /第 \d+ 列的換課和同一張單其他列對不上（改訂沒有接回原訂），待確認/);
  assert.ok(normal.mv.rows.some((r) => r.status !== 'ok'));
});
