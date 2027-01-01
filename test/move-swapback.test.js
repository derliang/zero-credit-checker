// 換回原時段之後，整批重匯調課單不可改變原本的結果。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { suggestedKeys } from '../app/views/mvreview.js';
import { normalizeData } from '../app/model.js';
import { loadData, fixPendingMove } from '../app/school.js';
import { buildActualSchedule } from '../src/schedule.js';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 週一第1節國文、第2節化學；週四第1節英文
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells: { 1: { 1: { subject: '國文' }, 2: { subject: '化學' } }, 4: { 1: { subject: '英文' } } } };
const [MON, THU] = ['2026-09-07', '2026-09-10'];
const slot = ([date, period]) => ({ date, period });
const sheet = (no, issuedDate, rows) => ({
  classKey: '甲', className: '甲', classText: '甲', id: `甲#${no}@${issuedDate}`, issuedDate, sheetNo: no, source: { tableIndex: no }, substitutes: [],
  moves: rows.map(([subject, from, to], i) => ({ id: `甲#${no}@${issuedDate}-${i + 1}`, subject, from: slot(from), to: slot(to), warnings: [] })),
});
const SWAP = sheet(1, '2026-09-01', [['國', [MON, '1'], [MON, '2']], ['化', [MON, '2'], [MON, '1']]]);
const BACK = sheet(2, '2026-09-02', [['國', [MON, '2'], [MON, '1']], ['化', [MON, '1'], [MON, '2']]]);
const AGAIN = sheet(3, '2026-09-03', [['化', [MON, '2'], [THU, '1']], ['英', [THU, '1'], [MON, '2']]]);

const reads = (sheets) => sheets.map((s) => ({ fileName: `調課單${s.sheetNo}.docx`, modified: s.sheetNo, digest: `d${s.sheetNo}`, preview: { sheets: [structuredClone(s)], skipped: [], warnings: [], temps: [], stats: {} } }));
function run(data, sheets) {
  const mv = previewMoves(data, reads(sheets), [], SEM);
  applyMovesBatch(data, mv, suggestedKeys(mv), []);
}
const fresh = () => {
  const d = normalizeData({});
  d.semester = { ...d.semester, ...SEM };
  d.school = { ...d.school, sources: [], classes: { 甲: { className: '甲', timetableVersions: [V], moves: [] } } };
  return d;
};
const moves = (d) => d.school.classes.甲.moves;
const week = (list) => {
  const s = buildActualSchedule({ semester: SEM, timetableVersions: [V], moves: list.filter((m) => !m.pending) });
  return [[MON, '1'], [MON, '2'], [THU, '1']].map(([d, p]) => s.days.get(d).get(p)?.subject ?? null);
};

test('換回原時段再調一次：逐張匯入全部套用，整批重匯結果不變', () => {
  const data = fresh();
  for (const s of [SWAP, BACK, AGAIN]) run(data, [s]);
  assert.deepEqual(moves(data).filter((m) => m.pending), []);
  assert.deepEqual(week(moves(data)), ['國文', '英文', '化學']);
  const before = week(moves(data));
  run(data, [SWAP, BACK, AGAIN]);
  assert.deepEqual(moves(data).filter((m) => m.pending), []);
  assert.equal(moves(data).length, 6);
  assert.deepEqual(week(moves(data)), before);
});

test('換回之後再調：原本的互換不被當成重發而停掉，第二套算法一致', () => {
  const data = fresh();
  for (const s of [SWAP, BACK, AGAIN]) run(data, [s]);
  const input = { semester: SEM, timetableVersions: [V], moves: moves(data), ceremonies: { opening: false, closing: false }, students: [{ id: 's', name: '虛構生' }], absences: [] };
  const res = computeClass(input);
  assert.ok(res.moveLog.every((m) => m.status === 'applied'), res.moveLog.map((m) => m.status).join());
  assert.equal(crossCheck(input, res).ok, true);
});

test('舊存檔裡因此卡在待確認的換回單：開檔重新核對後自動套用', () => {
  const data = fresh();
  run(data, [SWAP]);
  const back = BACK.moves.map((m) => ({ ...m, sheetId: BACK.id, issuedDate: BACK.issuedDate, source: '調課單2.docx', pending: true, pendingReason: '原訂節次課表與單據不符' }));
  data.school.classes.甲.moves.push(...back);
  const loaded = loadData(data);
  assert.deepEqual(moves(loaded).filter((m) => m.pending), []);
  assert.deepEqual(week(moves(loaded)), ['國文', '化學', '英文']);
});

test('按過「修正後套用」的列，重新匯入同一張單仍是改過的內容', () => {
  const data = fresh();
  const wrong = sheet(9, '2026-09-04', [['英', [MON, '1'], [THU, '2']]]);
  run(data, [wrong]);
  assert.equal(moves(data)[0].pending, true);
  fixPendingMove(data, '甲', moves(data)[0].id, { subject: '國', from: slot([MON, '1']), to: slot([THU, '3']) });
  const fixed = structuredClone(moves(data));
  for (const list of [fixed, fixed.map(({ orig, ...m }) => m)]) {   // 第二輪：舊存檔沒有 orig
    data.school.classes.甲.moves = structuredClone(list);
    const mv = previewMoves(data, reads([wrong]), [], SEM);
    assert.equal(mv.files[0].rows[0].status, 'ok');
    assert.deepEqual(mv.missing, [], '改過的列不可列成「更正單少掉的舊列」');
    applyMovesBatch(data, mv, suggestedKeys(mv), []);
    assert.deepEqual(moves(data).map((m) => [m.subject, m.to.period, !!m.pending, !!m.fixed]), [['國', 3, false, true]]);
  }
});
