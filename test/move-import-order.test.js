// 調課單逐檔匯入時，順序和發單日相反，結果也要一樣：待確認、實際課表都和照順序匯入相同。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildActualSchedule } from '../src/schedule.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { recheckPendingMoves } from '../app/school.js';
import { emptyData, newClass, newSchoolClass, autoSupersededOf } from '../app/model.js';
import { movesView } from '../app/views/moves.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 第 1 節：週一國文、週二數學、週三英文、週四物理、週五化學
const SUB = { 國: '國文', 數: '數學', 英: '英文', 物: '物理', 化: '化學' };
const cells = Object.fromEntries(Object.values(SUB).map((s, i) => [i + 1, { 1: { subject: s } }]));
const DAY = { 一: '2026-09-14', 二: '2026-09-15', 三: '2026-09-16', 四: '2026-09-17', 五: '2026-09-18' };

function data() {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  const c = newClass('高三甲班');
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [{ id: 'v', ...SEM, cells }] });
  return d;
}
const sc = (d) => d.school.classes[d.classes[0].classKey];

/** 一個檔一張單；rows＝'國一>二'（科目、原訂星期、改訂星期，都是第 1 節；要別節寫 二8） */
const slip = (day, rows) => {
  const issuedDate = `2026-09-0${day}`;
  const id = `高三甲#1@${issuedDate}`;
  const at = (x) => ({ date: DAY[x[0]], period: x[1] ?? '1' });
  return { fileName: `${day}日發.docx`, preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, source: { tableIndex: 1 }, warnings: [],
    moves: rows.map((t, i) => { const [, subject, from, to] = /^(.)(..?)>(..?)$/.exec(t); return { id: `${id}-${i + 1}`, row: i + 1, subject, from: at(from), to: at(to), warnings: [] }; }) }] } };
};
/** 逐檔匯入；pick(mv)＝預覽裡選「照單調課」的列 */
const put = (d, files, pick = () => []) => files.map((f) => { const mv = previewMoves(d, [structuredClone(f)], [], SEM); return applyMovesBatch(d, mv, pick(mv, f)); });
const state = (d) => sc(d).moves.map((m) => `${m.id}：${m.pending ? '待確認' : '調課'}`).sort();
const reasons = (d) => sc(d).moves.map((m) => `${m.id}：${m.pendingReason ?? ''}`).sort();
function week(d) {
  const s = buildActualSchedule({ semester: SEM, timetableVersions: sc(d).timetableVersions, moves: autoSupersededOf(d, sc(d)).moves.filter((m) => !m.pending), dayMarks: [] });
  return Object.values(DAY).map((x) => s.days.get(x).get('1')?.subject ?? '空').join();
}

test('後發的單要調走前一張單調進來的課：先匯入後發的，前一張匯入後就解除待確認，不必重新開檔', () => {
  const first = slip(1, ['國一>二', '數二>一']);        // 國文調到週二
  const second = slip(3, ['國二>三', '英三>二']);       // 再把週二的國文調到週三
  const third = slip(5, ['國三>四', '物四>三']);        // 再調到週四
  const d = data();
  put(d, [first, second, third]);
  const want = [state(d), week(d)];
  assert.equal(want[1], '數學,英文,物理,國文,化學');
  for (const order of [[third, second, first], [second, third, first], [second, first, third], [third, first, second], [first, third, second]]) {
    const x = data();
    put(x, order);
    assert.deepEqual([state(x), week(x)], want, order.map((f) => f.fileName).join());
  }
  // 筆數：先匯入的先算待確認，前一張匯入時另外報「先前待確認的 N 筆」
  const [late, early] = put(data(), [second, first]);
  assert.deepEqual([late.applied, late.pending, late.freed], [0, 2, undefined]);
  assert.deepEqual([early.applied, early.pending, early.freed], [2, 0, 2]);
});

test('前一張匯入後仍對不上的照舊待確認，原因保留原始檔第幾列', () => {
  const bad = slip(3, ['國二>三', '化三>二']);          // 週三是英文，單據寫化學
  const d = data();
  put(d, [bad]);
  put(d, [slip(1, ['國一>二', '數二>一'])]);
  assert.ok(sc(d).moves.filter((m) => m.issuedDate === '2026-09-03').every((m) => m.pending));
  const e = data();
  put(e, [slip(1, ['國一>二', '數二>一']), bad]);
  assert.deepEqual(state(d), state(e));
  assert.match(reasons(e).join('\n'), /第 2 列/);
  assert.equal(recheckPendingMoves(e), 0);
  assert.match(reasons(e).join('\n'), /第 2 列/);
  assert.doesNotMatch(reasons(e).join('\n'), /第 \? 列/);
});

test('別天發的單確認過同樣的一列：這張還有列待確認時，不可只放行那一列，匯入先後結果相同', () => {
  const old = slip(1, ['國一>二', '化二>一', '物四>五', '化五>四']);   // 第 2 列科目不符：整張待確認
  const later = slip(3, ['物四>五', '英五>四']);                         // 第 2 列科目不符，使用者選「照單調課」
  const pick = (mv, f) => (f.fileName === later.fileName ? mv.rows.map((r) => r.key) : []);
  const states = [[old, later], [later, old]].map((order) => { const d = data(); put(d, order, pick); return [state(d), week(d)]; });
  assert.deepEqual(states[1], states[0]);
  assert.ok(states[0][0].filter((x) => x.includes('09-01')).every((x) => x.endsWith('待確認')));
});

test('有一列原訂節次沒課：整張都存成待確認，前一張匯入後一起解除，不必重匯', () => {
  const into8 = slip(1, ['國一>一8']);                   // 調進原本沒課的第 8 節
  const from8 = slip(3, ['國一8>三', '英三>一']);
  const d = data();
  put(d, [from8]);
  assert.deepEqual(state(d), ['高三甲#1@2026-09-03-1：待確認', '高三甲#1@2026-09-03-2：待確認']);
  put(d, [into8]);
  assert.ok(state(d).every((x) => x.endsWith('調課')));
  const e = data();
  put(e, [into8]);
  put(e, [from8]);
  assert.deepEqual([state(d), week(d)], [state(e), week(e)]);
});

test('依調課單分組的摘要：發單日較新的單逐列取代時，收合就看得到幾筆被取代、取代先前幾筆', () => {
  const d = data();
  put(d, [slip(1, ['國一>二', '數二>一', '英三>四', '物四>三']), slip(3, ['國一>五', '化五>一'])]);
  const app = { data: d, rev: 1, mode: 'manual', ui: { ...freshUi(), mvView: 'sheet' } };
  const text = String(movesView(app, d.classes[0], null, {})).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  // 9/1 的國文列由 9/3 的同一節取代（replacedBy），接在同一組互換的數學列撞節、自動取代：共 2 筆；英文、物理照調
  assert.match(text, /9\/3 發第1張 2 ✓ 已核對 取代先前 2 筆/);
  assert.match(text, /9\/1 發第1張 4 ✓ 已核對 2 筆已由較新的單取代/);
});
