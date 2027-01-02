// 同一批調課單，不論匯入順序、分批或一次匯入，課表與待確認都要相同（權威化計畫第一項）。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildActualSchedule } from '../src/schedule.js';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { confirmPendingMove, confirmPendingGroup, fixPendingMove, setMovesCancelled, rejectPendingMoves } from '../app/school.js';
import { emptyData, newClass, newSchoolClass, autoSupersededOf, engineInput } from '../app/model.js';
import { importDialog } from '../app/views/importview.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 第 1 節：週一國文、週二數學、週三英文、週四物理、週五化學；第 8 節沒課
const SUB = { 國: '國文', 數: '數學', 英: '英文', 物: '物理', 化: '化學' };
const cells = Object.fromEntries(Object.values(SUB).map((s, i) => [i + 1, { 1: { subject: s } }]));
const DAY = { 一: '2026-09-14', 二: '2026-09-15', 三: '2026-09-16', 四: '2026-09-17', 五: '2026-09-18' };

function data() {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  const c = newClass('高三甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [{ id: 'v', ...SEM, cells }] });
  return d;
}
const sc = (d) => d.school.classes[d.classes[0].classKey];

/**
 * 一個檔一張單。rows＝'國一>二'（科目、原訂星期、改訂星期，第 1 節；要別節寫 一8）。
 * opt.teacher＝任課教師聯（單號帶「師」）；opt.cancel＝取消單
 */
const slip = (day, rows, { teacher = false, cancel = false, name = '' } = {}) => {
  const issuedDate = `2026-09-0${day}`;
  const id = `高三甲#${teacher ? '師' : ''}1@${issuedDate}`;
  const at = (x) => ({ date: DAY[x[0]], period: x[1] ?? '1' });
  const fileName = name || `${day}日發${teacher ? '教師聯' : cancel ? '取消單' : ''}.docx`;
  return { fileName, preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, teacherCopy: teacher, ...(cancel ? { slip: 'cancel' } : {}), source: { tableIndex: 1 }, warnings: [], substitutes: [],
    moves: rows.map((t, i) => { const [, subject, from, to] = /^(.)(..?)>(..?)$/.exec(t); return { id: `${id}-${i + 1}`, order: 1, row: i + 1, subject, from: at(from), to: at(to), warnings: [], ...(cancel ? { slip: 'cancel' } : {}) }; }) }] } };
};

const preview = (d, files) => previewMoves(d, files.map((f) => structuredClone(f)), [], SEM);
const put = (d, ...files) => applyMovesBatch(d, preview(d, files));

const live = (d) => autoSupersededOf(d, sc(d)).moves.filter((m) => !m.pending);
function week(d) {
  const s = buildActualSchedule({ semester: SEM, timetableVersions: sc(d).timetableVersions, moves: live(d), dayMarks: [] });
  return Object.values(DAY).flatMap((x) => ['1', '8'].map((p) => {
    const slot = s.days.get(x).get(p);
    return slot ? [...(slot.displaced ?? []).map((o) => o.subject), slot.subject].sort().join('+') : '空';
  })).join();
}
/** 待確認的內容（不看單號、檔名、存放順序） */
const pending = (d) => [...new Set(sc(d).moves.filter((m) => m.pending && !m.cancelled).map((m) => `${m.subject} ${m.from.date}#${m.from.period}>${m.to.date}#${m.to.period}`))].sort();
const outcome = (d) => ({ week: week(d), pending: pending(d) });

const permutations = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));
/** 依序切成幾批的所有切法 */
const batchings = (list) => (list.length < 2 ? [[list]] : list.slice(0, -1).flatMap((_, i) => batchings(list.slice(i + 1)).map((rest) => [list.slice(0, i + 1), ...rest])).concat([[list]]));

/** 任意順序、任意分批，結果都和「依發單日一次一張」相同 */
function anyOrder(files) {
  const base = data();
  for (const f of files) put(base, f);
  const want = outcome(base);
  const input = engineInput(base, base.classes[0]);
  assert.deepEqual(crossCheck(input, computeClass(input)).mismatches, []);
  const bad = [];
  for (const order of permutations(files)) {
    for (const batches of batchings(order)) {
      const d = data();
      for (const batch of batches) put(d, ...batch);
      const got = outcome(d);
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${batches.map((b) => b.map((f) => f.fileName).join('＋')).join('／')} → ${JSON.stringify(got)}`);
    }
  }
  assert.deepEqual(bad.slice(0, 3), [], `${bad.length} 種匯入方式結果不同；應為 ${JSON.stringify(want)}`);
  return want;
}

// ───────── 1. 調課單每一列都是「原訂節次沒課」 ─────────

const INTO8 = () => slip(1, ['國一>一8']);                 // 國文調到週一第 8 節（原本沒課）
const FROM8 = () => slip(3, ['國一8>三', '英三>一']);       // 再把它換到週三：前一張沒匯入時，第 1 列原訂節次沒課
const ONLY8 = () => slip(3, ['國一8>一']);                 // 整張只有「原訂節次沒課」的列

test('整張都是「原訂節次沒課」也要存成待確認；前一張匯入後自動解除，不必重匯', () => {
  const d = data();
  const n = put(d, ONLY8());
  assert.deepEqual([n.pending, pending(d).length], [1, 1]);
  assert.match(sc(d).moves[0].pendingReason, /原訂 .*第8節 課表上沒有課/);
  put(d, INTO8());
  assert.deepEqual(pending(d), []);
});

test('匯入預覽：原訂節次沒課的列寫明先存成待確認，筆數算在待確認', () => {
  const d = data();
  const mv = preview(d, [ONLY8()]);
  const page = String(importDialog({ data: d, ui: { imp: { mv } } }));
  assert.match(page, /<h3>原訂節次沒課（先存成待確認）/);
  assert.match(page, /先存成待確認，前一張調課單匯入後自動解除/);
  assert.match(page, /匯入：調課 0 筆、待確認 1 筆</);
});

test('原訂節次沒課的列：兩張單任意順序、任意分批，結果相同', () => {
  anyOrder([INTO8(), ONLY8()]);
  anyOrder([INTO8(), FROM8()]);
});

test('三張接力：中間那兩張原訂節次都沒課，任意順序、任意分批相同', () => {
  const want = anyOrder([INTO8(), slip(3, ['國一8>二8']), slip(5, ['國二8>三8'])]);
  assert.deepEqual(want.pending, []);
});

test('原訂節次沒課的單被取消單取消：不論先後都不列待確認', () => {
  const want = anyOrder([INTO8(), ONLY8(), slip(4, ['國一8>一'], { cancel: true })]);
  assert.deepEqual(want.pending, []);
});

// ───────── 2. 按確認之後當下重核相依的單 ─────────

/** first 科目寫錯（整張待確認）；second 要調走 first 調進週二的國文，也跟著待確認 */
function blocked() {
  const d = data();
  put(d, slip(1, ['國一>二', '化二>一']));
  put(d, slip(3, ['國二>三', '英三>二']));
  assert.equal(pending(d).length, 4);
  return d;
}
const rowsOf = (d, day) => sc(d).moves.filter((m) => m.issuedDate === `2026-09-0${day}`).map((m) => m.id);

for (const [name, act] of [
  ['整張照單調課', (d) => confirmPendingGroup(d, '高三甲', rowsOf(d, 1))],
  ['這筆照單調課', (d) => confirmPendingMove(d, '高三甲', rowsOf(d, 1)[0])],
  ['修正後調課', (d) => fixPendingMove(d, '高三甲', rowsOf(d, 1)[1], { subject: '數', from: { date: DAY.二, period: 1 }, to: { date: DAY.一, period: 1 } })],
]) {
  test(`按「${name}」之後，相依的單當下就解除待確認，不必重開檔`, () => {
    const d = blocked();
    act(d);
    assert.deepEqual(pending(d), []);
    assert.equal(week(d).split(',').filter((_, i) => i % 2 === 0).join(), '數學,英文,國文,物理,化學');
  });
}

test('前一張整張不調課：相依的單仍對不上，照舊待確認', () => {
  const d = blocked();
  rejectPendingMoves(d, '高三甲', rowsOf(d, 1));
  assert.equal(pending(d).length, 2);
  setMovesCancelled(d, '高三甲', rowsOf(d, 1), false);   // 恢復這筆：前一張又調課了
  assert.deepEqual(pending(d), []);
});

// ───────── 3. 不同天發、內容相同的教師聯與班級通知單 ─────────

const NOTICE = () => slip(1, ['國一>二', '數二>一']);
const LATE_COPY = () => slip(5, ['國一>二', '數二>一'], { teacher: true });   // 內容相同、5 日發
const MIDDLE = () => slip(3, ['國一>三', '英三>一']);                         // 3 日改調到週三

test('不同天發、內容相同的教師聯是另一張單：同一批匯入和分批匯入算出同一份課表', () => {
  const want = anyOrder([NOTICE(), MIDDLE(), LATE_COPY()]);
  // 5 日那份最晚發：照它（發單日較晚者覆蓋）
  assert.equal(want.week.split(',').filter((_, i) => i % 2 === 0).join(), '數學,國文,英文,物理,化學');
});

test('不同天發、內容相同的教師聯同一批匯入：不提醒「只出現在任課教師聯」', () => {
  const mv = preview(data(), [NOTICE(), LATE_COPY()]);
  assert.deepEqual(mv.warnings.filter((w) => w.code === 'move_teacher_only'), []);
});

test('同一天發的兩聯仍以班級通知單為準，任意順序、任意分批相同', () => {
  anyOrder([NOTICE(), slip(1, ['國一>三'], { teacher: true }), slip(3, ['物四>五', '化五>四'])]);
});

// ───────── 混合情境 ─────────

test('互換、接力、教師聯、取消單混在一起：任意順序、任意分批相同', () => {
  anyOrder([NOTICE(), slip(2, ['國二>三', '英三>二']), slip(3, ['物四>五', '化五>四']), slip(4, ['物四>五', '化五>四'], { teacher: true }), slip(6, ['物四>五', '化五>四'], { cancel: true })]);
});
