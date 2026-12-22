// 調課單：「此致」列的最後一筆（Issue #78）、任課教師聯逐列採班級欄並去重（Issue #79）。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { docx, movesTable } from './helpers/docx-builder.js';
import { parseMovesDocx, parseMovesBlocks, checkMovesAgainstTimetable, toEngineMoves } from '../src/import/moves.js';
import { applyMovesImport } from '../app/school.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const OPT = { semester: SEM, classNames: ['高一甲班', '高一乙班'] };
const brief = (sheet) => sheet.moves.map((m) => `${m.subject}|${m.from?.date}#${m.from?.period}>${m.to?.date}#${m.to?.period}`);
const range = [115, 9, 7, 9, 11];
const issued = [9, 3];

test('#78 最後一筆和「此致」同一列：照樣讀到，不漏', async () => {
  const rows = [['數', [9, 7, 1, 1], [9, 8, 2, 1]], ['英', [9, 8, 2, 1], [9, 7, 1, 1]], ['音', [9, 9, 3, 1], [9, 10, 4, 2]]];
  const r = await parseMovesDocx(docx(movesTable({ className: '高一甲', rows, range, issued, full: true })), OPT);
  assert.deepEqual(brief(r.sheets[0]), ['數|2026-09-07#1>2026-09-08#1', '英|2026-09-08#1>2026-09-07#1', '音|2026-09-09#1>2026-09-10#2']);
  assert.equal(r.sheets[0].className, '高一甲班');
  assert.equal(r.sheets[0].issuedDate, '2026-09-03');
  assert.equal(r.warnings.length, 0);
});

test('#78 「此致」列讀不懂的內容要報錯，不默默略過；空的「此致」列不產生資料', async () => {
  const bad = await parseMovesDocx(docx(movesTable({ className: '高一甲', rows: [['數', [9, 7, 1, 1], [9, 8, 2, 1]], ['音', [9, 9, 3, ''], [9, 10, 4, 2]]], range, issued, full: true })), OPT);
  assert.equal(bad.sheets[0].moves.length, 2);
  assert.ok(bad.warnings.some((w) => w.code === 'move_row_incomplete' && w.severity === 'error'));
  const ok = await parseMovesDocx(docx(movesTable({ className: '高一甲', rows: [['數', [9, 7, 1, 1], [9, 8, 2, 1]]], range, issued })), OPT);
  assert.equal(ok.sheets[0].moves.length, 1);
  assert.equal(ok.warnings.length, 0);
});

test('沒寫科目、日期寫國字的列：讀不懂也要報錯；只有備註的列提醒', async () => {
  const cell = (t) => ({ gridStart: 0, span: 1, vMerge: null, diagonal: null, paragraphs: [t], text: t });
  const table = (rows) => ({ type: 'table', rows: rows.map((r) => r.map((t, i) => ({ ...cell(t), gridStart: i }))) });
  const r = parseMovesBlocks([table([
    ['班級', '科目', '原訂', '改訂', '備註'],
    ['', '', '九月七日第一節', '九月八日第一節', ''],
    ['', '', '月日星期第節', '月日星期第節', ''],
    ['', '', '', '', '另行通知'],
    ['此致', '', '', '', ''],
    ['高一甲', '老師', '', '教務處9月3日', ''],
  ])], OPT);
  assert.equal(r.sheets[0].moves.length, 1);
  assert.equal(r.warnings.filter((w) => w.code === 'move_row_incomplete').length, 2);
  assert.ok(r.warnings.some((w) => w.code === 'move_note_only'));
});

/** 甲、乙兩班通知單＋一張任課教師聯（同時有兩班的列） */
const both = () => docx(
  movesTable({ className: '高一甲', rows: [['音', [9, 7, 1, 1], [9, 8, 2, 2]], ['數', [9, 8, 2, 2], [9, 7, 1, 1]]], range, issued })
  + movesTable({ teacher: '王小明', rows: [['音', [9, 7, 1, 1], [9, 8, 2, 2], '', '高一甲'], ['美', [9, 9, 3, 3], [9, 10, 4, 4], '', '高一乙']], range, issued })
  + movesTable({ className: '高一乙', rows: [['美', [9, 9, 3, 3], [9, 10, 4, 4]]], range, issued }),
);

test('#79 教師聯：他班的列不記到別班，和班級通知單重複的只算一次', async () => {
  const r = await parseMovesDocx(both(), OPT);
  assert.deepEqual(r.sheets.map((s) => [s.className, brief(s)]), [
    ['高一甲班', ['音|2026-09-07#1>2026-09-08#2', '數|2026-09-08#2>2026-09-07#1']],
    ['高一乙班', ['美|2026-09-09#3>2026-09-10#4']],
  ]);
  assert.equal(r.stats.teacherDuplicates, 2);
  assert.equal(r.warnings.length, 0);
});

test('#79 只在教師聯出現的：歸到那一列的班級並提醒；國中部的列略過；此致佔掉班級欄時對班級通知單', async () => {
  const r = await parseMovesDocx(docx(
    movesTable({ className: '高一甲', rows: [['音', [9, 7, 1, 1], [9, 8, 2, 2]]], range, issued })
    + movesTable({ teacher: '王小明', full: true, rows: [['美', [9, 9, 3, 3], [9, 10, 4, 4], '', '高一乙'], ['體', [9, 9, 3, 1], [9, 10, 4, 1], '', '國二甲'], ['音', [9, 7, 1, 1], [9, 8, 2, 2], '', '']], range, issued }),
  ), OPT);
  assert.deepEqual(r.sheets.map((s) => [s.classKey, s.moves.length, s.teacherCopy]), [['高一甲', 1, false], ['高一乙', 1, true]]);
  assert.deepEqual(r.warnings.map((w) => w.code), ['move_teacher_only']);
  assert.deepEqual(r.skipped.map((s) => s.reason), ['國中部班級']);
});

test('#79 教師聯有讀不出班級、也對不到通知單的列：報錯並列為未能套用', async () => {
  const r = await parseMovesDocx(docx(movesTable({ teacher: '王小明', full: true, rows: [['美', [9, 9, 3, 3], [9, 10, 4, 4], '', '高一乙'], ['音', [9, 7, 1, 1], [9, 8, 2, 2]]], range, issued })), OPT);
  assert.ok(r.warnings.some((w) => w.code === 'moves_no_class' && w.severity === 'error'));
  const d = { school: { classes: { 高一乙: { className: '高一乙班', moves: [] } }, sources: [] } };
  applyMovesImport(d, r, { results: r.sheets.flatMap((s) => s.moves.map((m) => ({ moveId: m.id, accepted: s.classKey === '高一乙' }))) }, { fileName: 'a.docx' });
  assert.equal(d.school.classes.高一乙.moves.length, 1);
  assert.deepEqual(d.school.sources[0].unapplied.map((x) => [x.subject, x.reason]), [['音', '讀不出班級']]);
});

test('教師聯與班級通知單改訂時段不同：兩筆都留，由引擎報錯，不猜', async () => {
  const r = await parseMovesDocx(docx(
    movesTable({ className: '高一甲', rows: [['音', [9, 7, 1, 1], [9, 8, 2, 2]]], range, issued })
    + movesTable({ teacher: '王小明', rows: [['音', [9, 7, 1, 1], [9, 8, 2, 3], '', '高一甲']], range, issued }),
  ), OPT);
  assert.equal(r.stats.moves, 2);
  assert.ok(r.warnings.some((w) => w.code === 'move_teacher_only'));
});

test('同班兩張單互相讓出節次：不誤報「改訂節次原本有課」；單號重複時各自獨立', async () => {
  const r = await parseMovesDocx(docx(
    movesTable({ className: '高一甲', sheetNo: 1, rows: [['音', [9, 7, 1, 1], [9, 8, 2, 2]]], range, issued })
    + movesTable({ className: '高一甲', sheetNo: 1, rows: [['數', [9, 8, 2, 2], [9, 7, 1, 1]]], range, issued }),
  ), OPT);
  assert.equal(new Set(r.sheets.flatMap((s) => s.moves.map((m) => m.id))).size, 2);
  const v = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells: { 1: { 1: { subject: '音樂' } }, 2: { 2: { subject: '數學' } } } };
  const chk = checkMovesAgainstTimetable(r, { 高一甲: [v] }, SEM);
  assert.deepEqual(chk.results.map((x) => [x.status, !!x.targetWarning]), [['ok', false], ['ok', false]]);
  assert.equal(toEngineMoves(r, chk).length, 2);
});

const stored = (id, subject, from, to, extra = {}) => ({ id, sheetId: id.replace(/-\d+$/, ''), subject, from: { date: from[0], period: from[1] }, to: { date: to[0], period: to[1] }, issuedDate: '2026-09-03', source: '調課單.docx', ...extra });

test('重新匯入同一個檔：清掉舊版記錯班與重複的紀錄，保留使用者的取消與其他檔的調課', async () => {
  const r = await parseMovesDocx(both(), OPT);
  const d = { school: { sources: [], classes: {
    高一甲: { className: '高一甲班', moves: [
      stored('高一甲#1@2026-09-03-1', '音', ['2026-09-07', '1'], ['2026-09-08', '2']),
      stored('高一甲#1@2026-09-03-2', '數', ['2026-09-08', '2'], ['2026-09-07', '1']),
      stored('高一甲#2@2026-09-03-1', '音', ['2026-09-07', '1'], ['2026-09-08', '2']),                      // 教師聯重複
      stored('高一甲#2@2026-09-03-2', '美', ['2026-09-09', '3'], ['2026-09-10', '4'], { pending: true }),   // 乙班的列
      stored('高一甲#9@2026-09-03-1', '體', ['2026-09-10', '7'], ['2026-09-11', '7']),                      // 這次檔案沒有：不動
      stored('高一甲#2@2026-09-03-2', '美', ['2026-09-09', '3'], ['2026-09-10', '4'], { id: '別檔', source: '別的.docx' }),
    ] },
    高一乙: { className: '高一乙班', moves: [stored('高一乙#3@2026-09-03-1', '美', ['2026-09-09', '3'], ['2026-09-10', '4'], { cancelled: true })] },
  } } };
  const check = { results: r.sheets.flatMap((s) => s.moves.map((m) => ({ moveId: m.id, accepted: true }))) };
  const n = applyMovesImport(d, r, check, { fileName: '調課單.docx' });
  assert.equal(n.cleaned, 3);
  assert.deepEqual(d.school.classes.高一甲.moves.map((m) => m.id).sort(), ['別檔', '高一甲#1@2026-09-03-1', '高一甲#1@2026-09-03-2', '高一甲#9@2026-09-03-1']);
  const yi = d.school.classes.高一乙.moves;
  assert.deepEqual(yi.map((m) => [m.id, !!m.cancelled]), [['高一乙#1@2026-09-03-1', true]], '使用者按過的取消要留著');
  const again = applyMovesImport(d, r, check, { fileName: '調課單.docx' });
  assert.equal(again.cleaned, 0);
  assert.equal(d.school.classes.高一甲.moves.length, 4);
});
