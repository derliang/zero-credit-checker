// Issue #289：三張以上調課單互相重疊時，舊單只失效一部分，剩下那幾列會和別張單湊成錯的課表。
// 規則：一張單有的列已被較新的單取代、有的列還在套用 → 剩下的列整張待確認（不套用），會影響結論的科目暫停。
// 全部虛構資料，期望值手算。
import test from 'node:test';
import assert from 'node:assert/strict';
import { autoSupersede } from '../src/schedule.js';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { confirmPendingMove, cancelPendingSheet, rejectPendingMoves } from '../app/school.js';
import { flowStatus } from '../app/flow.js';
import { emptyData, newClass, newSchoolClass, compute, engineInput, classView } from '../app/model.js';
import { issuesFor } from '../app/issues.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
const SUB = ['國文', '數學', '英文', '物理', '化學'];
// 第 1 節：週一國文、週二數學、週三英文、週四物理、週五化學
const DAYS = ['2026-09-14', '2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18'];
const cells = Object.fromEntries(SUB.map((s, i) => [i + 1, { 1: { subject: s } }]));
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells };
const [CHI, MATH, ENG, PHY, CHEM] = [0, 1, 2, 3, 4];
const sw = (a, b) => [[a, b], [b, a]];

function data(version = V) {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  d.school.calendar = { dayMarks: [{ date: '2026-10-09', type: 'holiday', label: '虛構假日' }], periodMarks: [] };
  const c = newClass('高三甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [version] });
  return d;
}
const sc = (d) => d.school.classes[d.classes[0].classKey];

/** 一個檔一張單；rows＝[原科目序, 調去第幾天, 節次（省略＝1）][] */
const slip = (no, day, rows) => {
  const issuedDate = day ? `2026-09-0${day}` : null;
  const id = `高三甲#${no}${issuedDate ? `@${issuedDate}` : ''}`;
  const fileName = `${no}-${day}.docx`;
  return { fileName, preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, sheetNo: no, source: { tableIndex: no }, warnings: [],
    moves: rows.map(([a, b, p = 1], i) => ({ id: `${id}-${i + 1}`, order: no, subject: SUB[a].slice(0, 1), from: { date: DAYS[a], period: String(p) }, to: { date: DAYS[b], period: String(p) }, warnings: [] })) }] } };
};
const imp = (d, ...files) => { for (const f of files) applyMovesBatch(d, previewMoves(d, [f], [], SEM)); return d; };

function week(d) {
  const input = engineInput(d, d.classes[0]);
  const result = computeClass(input);
  assert.deepEqual(crossCheck(input, result).mismatches, []);
  return DAYS.map((date) => {
    const slot = result.schedule.days.get(date)?.get('1');
    return slot ? [...(slot.displaced ?? []).map((o) => o.subject), slot.subject].join('+') : '空';
  }).join();
}
const open = (d) => {
  const r = compute(d, d.classes[0], String(Math.random()));
  return issuesFor({ data: d, ui: freshUi() }, classView(d, d.classes[0]), r).items.filter((i) => i.status === 'open');
};
const heldRows = (d) => autoSupersede({ semester: SEM, timetableVersions: sc(d).timetableVersions, moves: sc(d).moves }).moves.filter((m) => m.held);

// 1 國↔物、2 國↔英、3 英↔物：第 3 張最新，只有英↔物 → 英文、物理對調
const ISSUE = [slip(4, 1, sw(CHI, PHY)), slip(5, 1, sw(CHI, ENG)), slip(1, 1, sw(ENG, PHY))];
const ISSUE_WEEK = [SUB[CHI], SUB[MATH], SUB[PHY], SUB[ENG], SUB[CHEM]].join();

test('#289 重現：三張互換單彼此重疊，舊單剩下的列不套用，列待確認', () => {
  const d = imp(data(), ...ISSUE);
  assert.equal(week(d), ISSUE_WEEK);
  assert.ok(heldRows(d).length > 0);
  assert.ok(open(d).length > 0, '要有待處理，不可無聲');
});

test('#289 重現：缺課在門檻邊緣時暫停判定，不寫可出報告', () => {
  const d = imp(data(), ...ISSUE);
  // 國文 9 個週一，缺 3 節即達 1/3。其中 9/14 那節：待確認的列照套就不是國文課了，只剩 2 節
  d.classes[0].absences = ['2026-09-07', '2026-09-21', DAYS[0]].map((date, i) => ({ id: `a${i}`, studentId: 's', date, period: 1, type: '曠課' }));
  const r = compute(d, d.classes[0], 'edge');
  const holds = r.students[0].subjects.filter((s) => s.hold?.length).map((s) => s.subject);
  assert.ok(holds.includes('國文'), `國文應暫停，實際暫停：${holds}`);
});

test('#289 整張確認套用：剩下的列照單套用，不再重問', () => {
  const d = imp(data(), ...ISSUE);
  // 第 4、5 張各剩「國→」一列待確認。確認第 5 張＝國文照第 5 張調到週三
  const m = heldRows(d).find((x) => x.sheetId.startsWith('高三甲#5'));
  assert.ok(confirmPendingMove(d, d.classes[0].classKey, m.id));
  assert.equal(heldRows(d).length, 0);
  assert.equal(sc(d).moves.find((x) => x.id === m.id).cancelled, undefined);
  assert.equal(week(d).split(',')[2], `${SUB[PHY]}+${SUB[CHI]}`);
});

test('#289 整張不套用：剩下的列取消', () => {
  const d = imp(data(), ...ISSUE);
  const m = heldRows(d).find((x) => x.sheetId.startsWith('高三甲#5'));
  assert.equal(cancelPendingSheet(d, d.classes[0].classKey, m.id), 1);
  // 第 5 張整個不套用後，第 4 張剩下的那列和第 1 張撞同一節，照「較新的單」取代
  assert.equal(heldRows(d).length, 0);
  assert.equal(week(d), ISSUE_WEEK);
});

test('#289 確認過之後又有新單改掉更多列：重新列待確認', () => {
  // 第 1、2 節都是同樣的課
  const two = { ...V, cells: Object.fromEntries(SUB.map((x, i) => [i + 1, { 1: { subject: x }, 2: { subject: x } }])) };
  const d = imp(data(two), slip(1, 1, [...sw(CHI, MATH), ...sw(ENG, PHY), ...sw(CHI, MATH).map(([a, b]) => [a, b, 2])]), slip(2, 2, sw(CHI, CHEM)));
  const first = heldRows(d);
  assert.equal(first.length, 4, '第 1 節的英↔物、第 2 節的國↔數還在套用');
  confirmPendingMove(d, d.classes[0].classKey, first[0].id);
  assert.equal(heldRows(d).length, 0);
  imp(d, slip(3, 3, sw(CHI, CHEM).map(([a, b]) => [a, b, 2])));
  assert.equal(heldRows(d).length, 2, '第 2 節也被改掉後，剩下的英↔物要重新確認');
});

test('#289 新單只重寫舊單其中一列（內容相同）：那一列照常套用', () => {
  const d = imp(data(), slip(1, 1, sw(CHI, MATH)), slip(2, 2, sw(CHI, MATH)));
  assert.equal(heldRows(d).length, 0);
  assert.equal(week(d), [SUB[MATH], SUB[CHI], SUB[ENG], SUB[PHY], SUB[CHEM]].join());
});

test('#289 不重疊的兩張單、整張被取代的單：不問', () => {
  for (const files of [[slip(1, 1, sw(CHI, MATH)), slip(2, 1, sw(ENG, PHY))], [slip(1, 1, sw(CHI, MATH)), slip(2, 2, sw(CHI, MATH))], [slip(1, 1, sw(CHI, MATH)), slip(2, 2, [[CHI, ENG], [ENG, MATH], [MATH, CHI]])]]) {
    const d = imp(data(), ...files);
    assert.equal(heldRows(d).length, 0);
    assert.equal(open(d).length, 0);
  }
});

// 隨機：2～4 張互換／三節輪調，任意匯入順序與發單日。
// 期望（保守解）：由新到舊逐張看，和「整張還有效的較新單」碰到同一節的舊單整張失效。
// 算出來和期望不同時，一定要有待確認（不可無聲）。
test('#289 隨機多張重疊單：兩套算法一致，排法和期望不同時一定有提示', () => {
  let seed = 289;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const ri = (n) => Math.floor(rnd() * n);
  let silent = 0, same = 0, total = 0;
  for (let q = 0; q < 250; q++) {
    const nos = [1, 2, 3, 4, 5].sort(() => rnd() - 0.5);
    const slips = Array.from({ length: 2 + ri(3) }, (_, i) => {
      const len = rnd() < 0.75 ? 2 : 3;
      const pick = [0, 1, 2, 3, 4].sort(() => rnd() - 0.5).slice(0, len);
      return { i, day: [1, 1, 2, 3, 0][ri(5)], no: nos[i], rows: pick.map((a, j) => [a, pick[(j + 1) % len]]) };
    });
    const newer = (a, b) => (a.day && b.day && a.day !== b.day ? a.day > b.day : a.i > b.i);
    const order = [];
    const rest = [...slips];
    while (rest.length) {
      const top = rest.find((x) => rest.every((y) => y === x || newer(x, y)));
      if (!top) break;
      order.push(top); rest.splice(rest.indexOf(top), 1);
    }
    if (rest.length) continue;   // 先後有循環，沒有標準答案
    // 被較新的單碰過原節次的舊單一律不復活（即使那張新單自己後來也失效，Issue #289 第二輪）
    const live = [];
    for (const [n, s] of order.entries()) if (!order.slice(0, n).some((x) => x.rows.some(([a]) => s.rows.some(([b]) => a === b)))) live.push(s);
    const at = [...SUB];
    for (const s of live) for (const [f, t] of s.rows) at[t] = SUB[f];
    const d = imp(data(), ...slips.map((s) => slip(s.no, s.day, s.rows)));
    total++;
    if (week(d) === at.join()) same++;
    else if (!open(d).length) silent++;
  }
  assert.equal(silent, 0, `${total} 組裡有 ${silent} 組排錯卻沒有任何提示`);
  assert.ok(same / total > 0.95, `${same}/${total} 和期望相同`);
});

test('#289 第二套算法獨立判斷：前處理漏掉、扣下的列照套時，兩套會對不上', () => {
  const d = imp(data(), ...ISSUE);
  const input = engineInput(d, d.classes[0]);
  // 沒有扣下任何列：已被取代的照前處理的結果，扣下的列用原資料
  const leaked = { ...input, moves: sc(d).moves.map((m) => input.moves.find((x) => x.id === m.id && x.autoReplacedBy) ?? m) };
  leaked.absences = [{ id: 'x', studentId: leaked.students[0].id, date: DAYS[0], period: '1', type: '曠課' }];
  assert.ok(crossCheck(leaked, computeClass(leaked)).mismatches.length > 0);
  assert.deepEqual(crossCheck(input, computeClass(input)).mismatches, []);
});

test('#289 畫面用的動作：扣下的列算在調課步驟的待處理，「整張不套用」取消得掉', () => {
  const d = imp(data(), ...ISSUE);
  assert.equal(flowStatus(d).steps.find((s) => s.key === 'moves').state, 'attn');
  const ids = heldRows(d).map((m) => m.id);
  assert.equal(rejectPendingMoves(d, d.classes[0].classKey, ids), ids.length);
  assert.equal(week(d), ISSUE_WEEK);
});
