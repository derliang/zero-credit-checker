// Issue #289 第二輪、#490：不套用／被取代的列仍占住它取代過的舊列，舊單不復活；
// 一張單只有被取代的列失效，其餘照套、不詢問；結果與匯入順序無關；兩聯不同時以班級通知單為準（整條換課鏈）。
// 全部虛構資料，期望值手算。
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { confirmPendingMove } from '../app/school.js';
import { emptyData, newClass, newSchoolClass, compute, engineInput, classView, movesOf } from '../app/model.js';
import { issuesFor } from '../app/issues.js';
import { freshUi } from '../app/ui.js';
import { movesView } from '../app/views/moves.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 節位 0..9：0–4＝週一到週五第 1 節（國數英物化），5–9＝第 2 節（生地歷公體）
const DAYS = ['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18'];
const NAMES = [['國文', '數學', '英文', '物理', '化學'], ['生物', '地理', '歷史', '公民', '體育']];
const cells = Object.fromEntries(DAYS.map((_, i) => [i + 1, { 1: { subject: NAMES[0][i] }, 2: { subject: NAMES[1][i] } }]));
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells };
const ORIGINAL = [...NAMES[0], ...NAMES[1]];

const pos = (x) => ({ date: DAYS[x % 5], period: String(Math.floor(x / 5) + 1) });
const swap = (a, b) => [[a, b], [b, a]];
const rot = (...xs) => xs.map((x, i) => [x, xs[(i + 1) % xs.length]]);

function data() {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  d.school.calendar = { dayMarks: [{ date: '2026-10-09', type: 'holiday', label: '虛構假日' }], periodMarks: [] };
  const c = newClass('高三甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [structuredClone(V)] });
  return d;
}
const sc = (d) => d.school.classes[d.classes[0].classKey];
const ck = (d) => d.classes[0].classKey;

/** 一個檔一張單；rows＝[原節位, 改節位][] */
function slip(no, day, rows, { teacher = false } = {}) {
  const issuedDate = `2026-09-0${day}`;
  const id = `高三甲#${teacher ? '師' : ''}${no}@${issuedDate}`;
  const fileName = `${teacher ? '師' : ''}${no}-${day}.docx`;
  return { fileName, preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, sheetNo: no, ...(teacher ? { teacherCopy: true } : {}), source: { tableIndex: no }, warnings: [],
    moves: rows.map(([a, b], i) => ({ id: `${id}-${i + 1}`, order: no, row: i + 1, subject: ORIGINAL[a].slice(0, 1), from: pos(a), to: pos(b), warnings: [] })) }] } };
}
const imp = (d, ...files) => { for (const f of files) applyMovesBatch(d, previewMoves(d, [structuredClone(f)], [], SEM)); return d; };
const together = (d, ...files) => { applyMovesBatch(d, previewMoves(d, structuredClone(files), [], SEM)); return d; };

/** 10 個節位現在上什麼（一節兩科以「+」相連），同時要求兩套算法一致 */
function grid(d) {
  const input = engineInput(d, d.classes[0]);
  const result = computeClass(input);
  assert.deepEqual(crossCheck(input, result).mismatches, []);
  return Array.from({ length: 10 }, (_, x) => {
    const slot = result.schedule.days.get(pos(x).date)?.get(pos(x).period);
    return slot ? [...(slot.displaced ?? []).map((o) => o.subject), slot.subject].sort().join('+') : '空';
  });
}
const after = (changes) => ORIGINAL.map((s, i) => changes[i] ?? s);
const open = (d) => {
  const r = compute(d, d.classes[0], String(Math.random()));
  return issuesFor({ data: d, ui: freshUi() }, classView(d, d.classes[0]), r).items.filter((i) => i.status === 'open');
};
const pendingRows = (d) => movesOf(d, d.classes[0], { withPending: true }).filter((m) => m.pending);
const orders = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.filter((_, j) => j !== i)).map((rest) => [x, ...rest])));

/* ── A：扣下的列讓舊單復活 ── */
const A = [
  slip(1, 1, swap(0, 1)),
  slip(2, 2, [...swap(0, 2), ...swap(3, 4)]),
  slip(3, 3, swap(3, 8)),
];
// 第 1 張整張被第 2 張取代；第 2 張只有「物↔化」被第 3 張取代，「國↔英」照套；第 3 張（週四 1↔週四 2）照套（#490）
const A_GRID = after({ 0: '英文', 2: '國文', 3: '公民', 8: '物理' });

test('#490 A：第 2 張沒被取代的列照套、不詢問，任何匯入順序都不讓第 1 張復活', () => {
  for (const order of orders(A)) {
    const d = imp(data(), ...order);
    assert.deepEqual(grid(d), A_GRID, order.map((f) => f.fileName).join(' '));
    assert.equal(pendingRows(d).length, 0);
    assert.equal(open(d).length, 0);
  }
});

/* ── B：三、四張單 ── */
const B6 = [
  slip(3, 3, rot(0, 1, 6)),
  slip(2, 1, rot(1, 3, 7)),
  slip(5, 1, rot(3, 7, 6)),
];
// 只有最新的第 3 張照套：週一 1 地理、週二 1 國文、週二 2 數學
const B6_GRID = after({ 0: '地理', 1: '國文', 6: '數學' });

test('#289 B：三節輪調互相重疊，任何匯入順序都只套最新那張，不詢問', () => {
  for (const order of orders(B6)) {
    const d = imp(data(), ...order);
    assert.deepEqual(grid(d), B6_GRID, order.map((f) => f.fileName).join(' '));
    assert.equal(pendingRows(d).length, 0);
  }
});

const B4 = [
  slip(1, 1, swap(1, 4)),
  slip(4, 3, rot(4, 2, 3)),
  slip(5, 2, swap(3, 1)),
  slip(2, 2, swap(1, 3)),
];
// 只有最新的第 4 張照套：週三 1 化學、週四 1 英文、週五 1 物理
const B4_GRID = after({ 2: '化學', 3: '英文', 4: '物理' });

test('#289 B：兩張內容相同、單號不同的單不能互相放行', () => {
  for (const order of orders(B4)) assert.deepEqual(grid(imp(data(), ...order)), B4_GRID, order.map((f) => f.fileName).join(' '));
});

/* ── 兩聯不同：以班級通知單為準 ── */
const notice = (rows) => slip(1, 1, rows);
const copy = (rows) => slip(1, 1, rows, { teacher: true });

test('#292：教師聯和班級通知單同一條換課鏈上的列都不套用，任何匯入順序結果相同', () => {
  const cases = {
    別節: [swap(0, 1), swap(0, 2)],
    輪調: [swap(0, 1), rot(0, 1, 2)],
    只有改訂節次撞到: [swap(0, 1), [[0, 2], [1, 0], [2, 1]]],
    鏈的尾端: [swap(0, 1), [[0, 2], [2, 3], [3, 1], [1, 0]]],
  };
  for (const [name, [cls, tea]] of Object.entries(cases)) {
    const want = grid(imp(data(), notice(cls)));
    for (const [tag, run] of Object.entries({
      同批班先: (d) => together(d, notice(cls), copy(tea)),
      同批師先: (d) => together(d, copy(tea), notice(cls)),
      分批班先: (d) => imp(d, notice(cls), copy(tea)),
      分批師先: (d) => imp(d, copy(tea), notice(cls)),
    })) assert.deepEqual(grid(run(data())), want, `${name} ${tag}`);
  }
});

test('#292：和班級通知單沒有交集的教師聯列照常套用', () => {
  const d = together(data(), notice(swap(0, 1)), copy([...swap(0, 1), ...swap(3, 4)]));
  assert.deepEqual(grid(d), after({ 0: '數學', 1: '國文', 3: '化學', 4: '物理' }));
});

test('當天課表小表的「套用前」＝實際課表：被取代的舊單不在小表裡復活', () => {
  // 第 3 張科目寫得和課表不同（存成待確認），看它那天的小課表
  const d = together(data(), slip(1, 1, swap(0, 1)), slip(2, 2, [...swap(0, 2), ...swap(3, 4)]));
  sc(d).moves = [...sc(d).moves, { id: 'w', sheetId: '高三甲#9@2026-09-04', issuedDate: '2026-09-04', subject: '美', from: pos(0), to: pos(9), pending: true, pendingReason: '單據「美」與課表「英文」不符', source: '9.docx' }];
  assert.equal(grid(d)[0], '英文', '實際課表：週一第 1 節照第 2 張');
  const row = pendingRows(d)[0];
  const app = { data: d, rev: 1, ui: { ...freshUi(), mvDay: `${ck(d)}|${row.id}` } };
  const out = String(movesView(app, classView(d, d.classes[0]), compute(d, d.classes[0], 'day')));
  // 「套用後」＝整張按確認之後的實際課表（用同一個動作算一次當期望值）
  const done = structuredClone(d);
  confirmPendingMove(done, ck(done), row.id);
  assert.ok(out.includes(`9/14（一） 第 1 節</span>：英文 → <b>${grid(done)[0]}</b>`), grid(done)[0]);
  assert.match(out, /<caption>[^<]*9\/14（一）<\/caption>[\s\S]*?<th scope="row">套用前<\/th><td class="">英文</);
});
