// 重匯一份匯過、當時被別張單自動取代或扣下部分列的調課單：原本套用的列不可改列待確認。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { suggestedKeys } from '../app/views/mvreview.js';
import { emptyData, newClass, newSchoolClass, engineInput } from '../app/model.js';
import { autoSupersede } from '../src/schedule.js';
import { computeClass } from '../src/engine.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 節位 0..9：0–4＝週一到週五第 1 節（國數英物化），5–9＝第 2 節（生地歷公體）
const DAYS = ['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18'];
const NAMES = [['國文', '數學', '英文', '物理', '化學'], ['生物', '地理', '歷史', '公民', '體育']];
const cells = Object.fromEntries(DAYS.map((_, i) => [i + 1, { 1: { subject: NAMES[0][i] }, 2: { subject: NAMES[1][i] } }]));
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells };
const pos = (x) => ({ date: DAYS[x % 5], period: String(Math.floor(x / 5) + 1) });

function data() {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  const c = newClass('高三甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [structuredClone(V)] });
  return d;
}
const sc = (d) => d.school.classes[d.classes[0].classKey];

/** 一個檔一張單；rows＝[科目, 原節位, 改節位][]；day＝null 是沒寫發單日 */
function slip(no, day, rows) {
  const issuedDate = day ? `2026-09-0${day}` : null;
  const id = `高三甲#${no}@${issuedDate}`;
  return { fileName: `${no}.docx`, preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, sheetNo: no, source: { tableIndex: no }, warnings: [],
    moves: rows.map(([subject, a, b], i) => ({ id: `${id}-${i + 1}`, order: no, row: i + 1, subject, from: pos(a), to: pos(b), warnings: [] })) }] } };
}
const imp = (d, f) => { const mv = previewMoves(d, [structuredClone(f)], [], SEM); applyMovesBatch(d, mv, suggestedKeys(mv), []); return mv; };
const state = (d) => {
  const moves = autoSupersede({ semester: SEM, timetableVersions: sc(d).timetableVersions, moves: sc(d).moves }).moves;
  const r = computeClass(engineInput(d, d.classes[0]));
  const grid = Array.from({ length: 10 }, (_, x) => { const s = r.schedule.days.get(pos(x).date)?.get(pos(x).period); return s ? [...(s.displaced ?? []).map((o) => o.subject), s.subject].sort().join('+') : '空'; });
  return { pending: sc(d).moves.filter((m) => m.pending).length, held: moves.filter((m) => m.held).length, auto: moves.filter((m) => m.autoReplacedBy).length, grid };
};
const reimportKeeps = (d, f) => {
  const before = state(d);
  const mv = imp(d, f);
  assert.deepEqual(mv.rows.filter((r) => r.status !== 'ok').map((r) => r.message), []);
  assert.deepEqual(state(d), before);
};

// 第 1 張被自動取代；第 3 張發單日比第 2 張早、卻最後匯入
const AUTO = [slip(1, 1, [['公', 8, 5], ['生', 5, 8]]), slip(2, 3, [['地', 6, 5], ['公', 5, 6]]), slip(3, 2, [['歷', 7, 8], ['公', 8, 7]])];

test('被別張單自動取代過：重匯任一張，待確認與課表都不變', () => {
  const d = data();
  for (const f of AUTO) imp(d, f);
  assert.deepEqual([state(d).pending, state(d).auto > 0], [0, true]);
  for (const f of AUTO) reimportKeeps(d, f);
});

test('扣下部分列的情形：重匯後扣下的列仍是扣下，不變成待確認', () => {
  const files = [slip(1, 1, [['英', 2, 8], ['公', 8, 2]]), slip(2, null, [['國', 0, 2], ['公', 2, 1], ['數', 1, 0]]), slip(3, 2, [['生', 5, 0]]), slip(4, 4, [['公', 8, 6], ['地', 6, 8]])];
  const d = data();
  for (const f of files) imp(d, f);
  assert.deepEqual([state(d).pending, state(d).held > 0], [0, true]);
  reimportKeeps(d, files[1]);
});

test('舊存檔沒有檔案指紋：整張每一列都匯過，一樣維持原狀', () => {
  const d = data();
  for (const f of AUTO) imp(d, f);
  sc(d).moves = sc(d).moves.map(({ fp, ...m }) => m);
  reimportKeeps(d, AUTO[1]);
});

test('改過內容的單（不同檔、有一列沒匯過）仍照目前的課表核對', () => {
  const d = data();
  for (const f of AUTO) imp(d, f);
  const changed = slip(2, 3, [['地', 6, 5], ['公', 5, 6], ['體', 4, 3]]);
  changed.fileName = '更正.docx';
  const mv = previewMoves(d, [changed], [], SEM);
  assert.ok(mv.rows.some((r) => r.status === 'mismatch'));
});

test('取消過的列重匯仍是取消，不再列待確認', () => {
  const d = data();
  for (const f of AUTO) imp(d, f);
  sc(d).moves = sc(d).moves.map((m) => (m.sheetId === AUTO[1].preview.sheets[0].id ? { ...m, cancelled: true } : m));
  reimportKeeps(d, AUTO[1]);
  assert.equal(sc(d).moves.filter((m) => m.cancelled).length, 2);
});
