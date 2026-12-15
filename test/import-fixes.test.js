// 匯入解析層的回歸測試（v0.9.1 審查發現的問題）。全部為程式合成的虛構樣本。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, movesTable, p, tbl } from './helpers/docx-builder.js';
import { parseMovesDocx, parseMovesBlocks } from '../src/import/moves.js';
import { parseTimetableDocx } from '../src/import/timetable.js';
import { toHalfWidth } from '../src/import/common.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };

/** 合成 blocks 用的儲存格與表格（不經 docx） */
const cell = (t, extra = {}) => ({ gridStart: 0, span: 1, vMerge: null, diagonal: null, paragraphs: String(t).split('|'), text: String(t).replace(/\|/g, '\n'), ...extra });
function table(rows) {
  return {
    type: 'table',
    rows: rows.map((r) => { let c = 0; return r.map((x) => { const o = typeof x === 'string' ? cell(x) : cell(x.t, x); o.gridStart = c; c += o.span; return o; }); }),
  };
}

// ───────────── #49 調課單時段 ─────────────

test('#49 toHalfWidth：全形標點（）／～－：也轉半形', () => {
  assert.equal(toHalfWidth('１０／２７（二）～：－'), '10/27(二)~:-');
  assert.equal(toHalfWidth('高一　甲'), '高一 甲');
});

test('#49 調課單時段：全形括號、斜線、國字節次正確；星期空白照讀；節次空白或沒有節次報欄位不完整', () => {
  const cases = [
    ['10月27日（二）第3節', { date: '2026-10-27', weekday: 2, period: '3' }],
    ['10／27（二）3', { date: '2026-10-27', weekday: 2, period: '3' }],
    ['10月27日(二)第三節', { date: '2026-10-27', weekday: 2, period: '3' }],
    ['10月27日星期第3節', { date: '2026-10-27', weekday: null, period: '3' }],
    ['10月27日二第3節', { date: '2026-10-27', weekday: 2, period: '3' }],
    ['10月27日三節', { date: '2026-10-27', weekday: null, period: '3' }],
    ['10月13日星期二第節', null],
    ['10/27', null],
  ];
  for (const [from, want] of cases) {
    const r = parseMovesBlocks([table([['班級', '科目', '原訂', '改訂', '備註'], ['高一甲', '數', from, '10月28日星期三第5節', '']])], { semester: SEM });
    const m = r.sheets[0].moves[0];
    assert.deepEqual(m.from, want, from);
    if (!want) assert.ok(m.warnings.some((w) => w.code === 'move_row_incomplete'), `${from} 應報欄位不完整`);
  }
});

test('#49 調課單 docx：星期空白、節次空白', async () => {
  const buf = docx(movesTable({ className: '高一甲', rows: [['數', [10, 27, '', 3], [10, 28, '三', 5]], ['英', [10, 13, '二', ''], [10, 14, '三', 2]]], range: [115, 10, 26, 10, 30], issued: [10, 22] }));
  const r = await parseMovesDocx(buf, {});
  const [a, b] = r.sheets[0].moves;
  assert.deepEqual(a.from, { date: '2026-10-27', weekday: null, period: '3' });
  assert.equal(b.from, null);
  assert.ok(b.warnings.some((w) => w.code === 'move_row_incomplete'));
});

// ───────────── #50 課表節次欄 ─────────────

test('#50 課表：最左欄是合併的「上午／下午」時，仍以星期欄左邊的節次欄讀出每一格', async () => {
  const rows = [
    ['', '節次', '週一', '週二', '週三', '週四', '週五'],
    [{ text: '上午', vMerge: 'restart' }, '第1節|08:00|08:50', '國文|甲老師', '數學|乙老師', '英文|丙老師', '物理|丁老師', '化學|戊老師'],
    [{ text: '', vMerge: 'continue' }, '第2節|09:00|09:50', '國文|甲老師', '數學|乙老師', '英文|丙老師', '物理|丁老師', '化學|戊老師'],
    [{ text: '下午', vMerge: 'restart' }, '第5節|13:00|13:50', '體育|己老師', '', '', '', ''],
  ];
  const r = await parseTimetableDocx(docx(p('一一五學年度第一學期領域課程表　高一甲班') + tbl(rows)));
  const c = r.classes[0];
  assert.equal(c.stats.cells, 11);
  assert.deepEqual(c.version.cells[1]['1'], { subject: '國文', teacher: '甲老師' });
  assert.deepEqual(c.version.cells[1]['5'], { subject: '體育', teacher: '己老師' });
  assert.deepEqual(c.periodTimes['2'], { start: '09:00', end: '09:50' });
  assert.ok(!r.warnings.some((w) => w.severity === 'error'));
});

test('#50 課表：找到星期標頭卻一格都讀不到 → 錯誤，不是只有提示', async () => {
  const rows = [['', '週一', '週二', '週三'], ['甲', '國文|甲老師', '數學|乙老師', '英文|丙老師']];
  const r = await parseTimetableDocx(docx(p('一一五學年度第一學期領域課程表　高一甲班') + tbl(rows)));
  assert.equal(r.classes[0].stats.cells, 0);
  assert.ok(r.warnings.some((w) => w.code === 'timetable_no_cells' && w.severity === 'error'));
});
