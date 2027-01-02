// Issue #490（取代 #289 的整張待確認）：一張單可以同時講很多事，只有被較新的單取代的列失效，
// 其餘的列照單套用、不詢問。三張以上的單互相重疊時也不可排錯或讓失效的列復活。
// 全部虛構資料，期望值手算。
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { flowStatus } from '../app/flow.js';
import { emptyData, normalizeData, newClass, newSchoolClass, compute, engineInput, classView, movesOf } from '../app/model.js';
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
const pendingRows = (d) => movesOf(d, d.classes[0], { withPending: true }).filter((m) => m.pending);
const quiet = (d) => { assert.equal(pendingRows(d).length, 0); assert.deepEqual(open(d).map((x) => x.title), []); };

// 1 國↔物、2 國↔英、3 英↔物：第 3 張最新，只有英↔物 → 英文、物理對調
const ISSUE = [slip(4, 1, sw(CHI, PHY)), slip(5, 1, sw(CHI, ENG)), slip(1, 1, sw(ENG, PHY))];
const ISSUE_WEEK = [SUB[CHI], SUB[MATH], SUB[PHY], SUB[ENG], SUB[CHEM]].join();

// 第 1、2 節都是同樣的課
const two = { ...V, cells: Object.fromEntries(SUB.map((x, i) => [i + 1, { 1: { subject: x }, 2: { subject: x } }])) };
// 舊單同時寫兩組互換（國↔數、英↔物），新單只改其中一組（國↔化）
const OLD = slip(1, 1, [...sw(CHI, MATH), ...sw(ENG, PHY)]);
const NEW = slip(2, 2, sw(CHI, CHEM));
const PART_WEEK = [SUB[CHEM], SUB[MATH], SUB[PHY], SUB[ENG], SUB[CHI]].join();

test('#490 一張舊單寫好幾件事、只被取代一件：其他列照套，不進待確認', () => {
  const d = imp(data(), OLD, NEW);
  assert.equal(week(d), PART_WEEK);
  quiet(d);
  assert.notEqual(flowStatus(d).steps.find((s) => s.key === 'moves').state, 'attn');
  const log = new Map(compute(d, d.classes[0], 'log').moveLog.map((m) => [m.id, m.status]));
  assert.deepEqual(sc(d).moves.filter((m) => m.sheetId.startsWith('高三甲#1')).map((m) => log.get(m.id)), ['superseded', 'superseded', 'applied', 'applied']);
});

test('#490 分批匯入、一次匯入、重匯舊單：結果相同', () => {
  const once = data();
  applyMovesBatch(once, previewMoves(once, [OLD, NEW], [], SEM));
  assert.equal(week(once), PART_WEEK);
  quiet(once);
  const again = imp(data(), NEW, OLD, NEW);   // 先匯新單再匯舊單：發單日晚者為準
  assert.equal(week(again), PART_WEEK);
  quiet(again);
});

test('#490 舊存檔重新開啟後行為一致：沒決定過的不再待確認，決定過的維持原決定', () => {
  const reopen = (d) => normalizeData(JSON.parse(JSON.stringify(d)));
  const saved = imp(data(), OLD, NEW);
  const kept = sc(saved).moves.filter((m) => m.sheetId.startsWith('高三甲#1')).slice(2).map((m) => m.id);   // 英↔物
  const with_ = (extra) => { const d = structuredClone(saved); sc(d).moves = sc(d).moves.map((m) => (kept.includes(m.id) ? { ...m, ...extra } : m)); return reopen(d); };
  assert.equal(week(reopen(saved)), PART_WEEK);
  quiet(reopen(saved));
  // 舊版按過「整張確認套用」
  const yes = with_({ confirmed: true, partialOk: ['x'] });
  assert.equal(week(yes), PART_WEEK);
  quiet(yes);
  // 舊版按過「整張不套用」：那是使用者的決定，照舊不套用，也不再問
  const no = with_({ cancelled: true, voided: true });
  assert.equal(week(no), [SUB[CHEM], SUB[MATH], SUB[ENG], SUB[PHY], SUB[CHI]].join());
  quiet(no);
});

test('#490 再來一張新單改掉另一件：那一件才失效，仍不詢問', () => {
  const d = imp(data(two), slip(1, 1, [...sw(CHI, MATH), ...sw(ENG, PHY), ...sw(CHI, MATH).map(([a, b]) => [a, b, 2])]), NEW);
  assert.equal(week(d), PART_WEEK);
  imp(d, slip(3, 3, sw(CHI, CHEM).map(([a, b]) => [a, b, 2])));
  assert.equal(week(d), PART_WEEK);
  quiet(d);
});

test('#490 三張互換單彼此重疊：只有最新那張還有效，失效的列不復活', () => {
  const d = imp(data(), ...ISSUE);
  assert.equal(week(d), ISSUE_WEEK);
  quiet(d);
});

test('#490 互換的兩節只有一節被取代：另一節照套，同一節兩門課時照「同節多課」提示', () => {
  // 新單單向把國文調到週五：舊單剩下「數→國」照套；週二空出來
  const d = imp(data(), slip(1, 1, sw(CHI, MATH)), slip(2, 2, [[CHI, CHEM]]));
  assert.equal(pendingRows(d).length, 0);
  assert.equal(week(d).split(',')[0], SUB[MATH], '舊單剩下的那一列照單套用');
  assert.ok(open(d).some((x) => /同節|兩門|化學/.test(x.title + x.detail)), '週五國文、化學同一節要有提示');
});

test('新單只重寫舊單其中一列（內容相同）、不重疊、整張被取代：都照算，不問', () => {
  for (const files of [[slip(1, 1, sw(CHI, MATH)), slip(2, 1, sw(ENG, PHY))], [slip(1, 1, sw(CHI, MATH)), slip(2, 2, sw(CHI, MATH))], [slip(1, 1, sw(CHI, MATH)), slip(2, 2, [[CHI, ENG], [ENG, MATH], [MATH, CHI]])]]) quiet(imp(data(), ...files));
});

// 隨機：2～4 張互換／三節輪調，任意匯入順序與發單日。
// 對照組：由新到舊逐張看，和「整張還有效的較新單」碰到同一節的舊單整張失效（每張只有一條換課鏈，多半和逐列取代相同）。
// 逐列取代後湊不成完整課表、和對照組不同時，一定要有「同節多課」提示（不可無聲）。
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
  assert.ok(same / total > 0.85, `${same}/${total} 和期望相同`);
});

test('第二套算法獨立判斷：失效的列復活時，兩套會對不上', () => {
  const d = imp(data(), ...ISSUE);
  const input = engineInput(d, d.classes[0]);
  input.absences = [{ id: 'x', studentId: input.students[0].id, date: DAYS[0], period: '1', type: '曠課' }];
  // 被撞節取代的列整列拿掉：它取代過的舊列就會復活
  const leaked = { ...input, moves: input.moves.filter((m) => !m.autoReplacedBy) };
  assert.ok(leaked.moves.length < input.moves.length);
  assert.ok(crossCheck(input, computeClass(leaked)).mismatches.length > 0);
  assert.deepEqual(crossCheck(input, computeClass(input)).mismatches, []);
});
