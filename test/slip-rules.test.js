// 調課單通案規則（2026-12-27）：依單排序、更改／取消單找原單、整張暫緩、跨檔一起核對。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildActualSchedule, resolveMoves, subjectMatches } from '../src/schedule.js';
import { pairSheets } from '../src/slips.js';
import { checkMovesAgainstTimetable, checkMoveFiles } from '../src/import/moves.js';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 週一到週五第1節：國文、數學、英文、物理、化學
const cells = Object.fromEntries(['國文', '數學', '英文', '物理', '化學'].map((s, i) => [i + 1, { 1: { subject: s } }]));
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells };
const [MON, TUE, WED, THU, FRI] = ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10', '2026-09-11'];
const slot = (date) => ({ date, period: '1' });
const mv = (id, no, issuedDate, subject, from, to, extra = {}) => ({ id, sheetId: `甲#${no}${issuedDate ? `@${issuedDate}` : ''}`, order: no, subject, from: slot(from), to: slot(to), ...(issuedDate ? { issuedDate } : {}), ...extra });
const input = (moves, extra = {}) => ({ semester: SEM, timetableVersions: [V], moves, ceremonies: { opening: false, closing: false }, students: [{ id: 's', name: '虛構生' }], absences: [], ...extra });
const week = (moves) => { const s = buildActualSchedule(input(moves)); return [MON, TUE, WED, THU, FRI].map((d) => s.days.get(d).get('1')?.subject?.[0] ?? '－').join(''); };
const agree = (moves) => { const inp = input(moves); const r = crossCheck(inp, computeClass(inp)); assert.deepEqual(r.mismatches, []); };
/** 一張單：rows 是 [科目, 原訂, 改訂] */
const sheet = (no, issuedDate, rows, extra = {}) => ({ id: `甲#${no}@${issuedDate}`, classKey: '甲', className: '甲班', issuedDate, source: { tableIndex: no }, warnings: [],
  moves: rows.map(([subject, from, to], i) => ({ id: `甲#${no}@${issuedDate}-${i + 1}`, order: no, subject, from: slot(from), to: slot(to), warnings: [], ...extra })) });
const preview = (...sheets) => ({ sheets, warnings: [], skipped: [] });
const check = (p, context = {}) => checkMovesAgainstTimetable(p, { 甲: [V] }, SEM, context);

// 原單：三節循環（國→二、數→三、英→一）＋另一組互換（物↔化）
const ORIGINAL = [mv('a1', 1, '2026-09-01', '國', MON, TUE), mv('a2', 1, '2026-09-01', '數', TUE, WED), mv('a3', 1, '2026-09-01', '英', WED, MON),
  mv('a4', 1, '2026-09-01', '物', THU, FRI), mv('a5', 1, '2026-09-01', '化', FRI, THU)];

test('依發單日逐張套用：後面的單看到的是調整過的課表', () => {
  const later = [mv('b1', 2, '2026-09-02', '國', TUE, THU), mv('b2', 2, '2026-09-02', '化', THU, TUE)];
  assert.equal(week([...later, ...ORIGINAL]), '英化數國物');
  agree([...later, ...ORIGINAL]);
});

test('更改單找到原單：原單重疊列所在的整條鏈停用，其他鏈照常', () => {
  // 只有兩列和原單重疊（一、二的原訂節次），整條三節循環要停
  const fix = [mv('b1', 2, '2026-09-03', '國', MON, TUE, { note: '更改' }), mv('b2', 2, '2026-09-03', '數', TUE, MON)];
  const moves = [...ORIGINAL, ...fix];
  const r = resolveMoves(moves);
  assert.deepEqual(moves.map((m) => r.get(m)?.status ?? 'live'), ['corrected', 'corrected', 'corrected', 'live', 'live', 'live', 'live']);
  assert.equal(week(moves), '數國英化物');
  agree(moves);
});

test('取消單：只照抄原單＝原單那一串取消，取消單本身不當調課', () => {
  const cancel = [mv('c1', 2, null, '物', THU, FRI, { slip: 'cancel', orderDate: '2026-09-01' }), mv('c2', 2, null, '化', FRI, THU, { slip: 'cancel', orderDate: '2026-09-01' })];
  const moves = [...ORIGINAL, ...cancel];
  const r = resolveMoves(moves);
  assert.deepEqual(moves.map((m) => r.get(m)?.status ?? 'live'), ['live', 'live', 'live', 'withdrawn', 'withdrawn', 'notice', 'notice']);
  assert.equal(week(moves), '英國數物化');
  agree(moves);
});

test('取消單還沒有原單：先記著，不調課也不提示（使用者 2027-01-02）', () => {
  const lone = [mv('c1', 2, '2026-09-02', '物', THU, FRI, { slip: 'cancel' }), mv('c2', 2, '2026-09-02', '化', FRI, THU, { slip: 'cancel' })];
  assert.equal(pairSheets(lone).orphans.length, 1);
  assert.deepEqual(lone.map((m) => resolveMoves(lone).get(m)?.status), ['waiting', 'waiting']);
  const s = buildActualSchedule(input(lone));
  assert.ok(!s.anomalies.some((a) => a.code === 'move_correction_no_original'));
  assert.deepEqual(s.moveLog.map((m) => m.status), ['waiting', 'waiting']);
  assert.equal(week(lone), week([]));
  agree(lone);
});

test('取消單先存、原單後存：結果和原單先存相同；被人按過取消的取消單照樣算', () => {
  const cancel = [mv('c1', 2, '2026-09-02', '物', THU, FRI, { slip: 'cancel' }), mv('c2', 2, '2026-09-02', '化', FRI, THU, { slip: 'cancel' })];
  const want = week([...ORIGINAL, ...cancel]);
  assert.notEqual(want, week(ORIGINAL));
  for (const moves of [[...cancel, ...ORIGINAL], [...cancel.map((m) => ({ ...m, cancelled: true })), ...ORIGINAL]]) {
    assert.equal(week(moves), want);
    agree(moves);
  }
});

test('取消單先認內容完全相同的原單，不被同一天、只碰到同一節的別張單搶走', () => {
  const first = [mv('a1', 1, '2026-09-01', '國', MON, TUE), mv('a2', 1, '2026-09-01', '數', TUE, MON)];
  const other = [mv('b1', 1, '2026-09-02', '英', WED, TUE), mv('b2', 1, '2026-09-02', '國', TUE, WED)];
  const cancel = [mv('c1', 1, '2026-09-02', '國', MON, TUE, { slip: 'cancel', source: '取消' }), mv('c2', 1, '2026-09-02', '數', TUE, MON, { slip: 'cancel', source: '取消' })];
  for (const moves of [[...first, ...other, ...cancel], [...cancel, ...other, ...first], [...other, ...first, ...cancel]]) {
    const r = resolveMoves(moves);
    assert.deepEqual([...first, ...other, ...cancel].map((m) => r.get(m)?.status ?? 'live'), ['withdrawn', 'withdrawn', 'live', 'live', 'notice', 'notice']);
    agree(moves);
  }
});

test('班級通知單和教師聯分開存：取消單一起取消兩聯，和只存班級通知單的結果相同', () => {
  const notice = [mv('a1', 1, '2026-09-01', '國', MON, WED), mv('a2', 1, '2026-09-01', '英', WED, TUE), mv('a3', 1, '2026-09-01', '數', TUE, MON)];
  const teacher = [mv('t1', 1, '2026-09-01', '國', MON, TUE, { sheetId: '甲#師1@2026-09-01', source: '教師聯' }), mv('t2', 1, '2026-09-01', '數', TUE, MON, { sheetId: '甲#師1@2026-09-01', source: '教師聯' })];
  const cancel = [mv('c1', 1, '2026-09-02', '國', MON, TUE, { slip: 'cancel' }), mv('c2', 1, '2026-09-02', '數', TUE, MON, { slip: 'cancel' })];
  for (const moves of [[...notice, ...cancel], [...teacher, ...cancel, ...notice], [...cancel, ...notice, ...teacher], [...notice, ...teacher, ...cancel]]) {
    assert.equal(week(moves), week([]));
    agree(moves);
  }
});

test('取消單寫的內容和原單不完全相同：仍是回到原課表，取消單上的列不當調課', () => {
  const cancel = [mv('c1', 2, '2026-09-02', '國', MON, WED, { slip: 'cancel' })];
  for (const moves of [[...ORIGINAL.slice(0, 3), ...cancel], [...cancel, ...ORIGINAL.slice(0, 3)]]) {
    assert.equal(week(moves), week([]));
    agree(moves);
  }
});

test('原單沒寫發單日：取消單照樣認得', () => {
  const bare = ORIGINAL.slice(3).map((m) => ({ ...m, issuedDate: undefined, sheetId: '甲#1' }));
  const cancel = [mv('c1', 2, '2026-09-02', '物', THU, FRI, { slip: 'cancel' }), mv('c2', 2, '2026-09-02', '化', FRI, THU, { slip: 'cancel' })];
  for (const moves of [[...bare, ...cancel], [...cancel, ...bare]]) { assert.equal(week(moves), week([])); agree(moves); }
});

test('更改單找不到原單：照舊套用並提示', () => {
  const lone = [mv('c1', 2, '2026-09-02', '物', THU, FRI, { slip: 'correct' }), mv('c2', 2, '2026-09-02', '化', FRI, THU, { slip: 'correct' })];
  assert.ok(buildActualSchedule(input(lone)).anomalies.some((a) => a.code === 'move_correction_no_original'));
});

test('兩份彙整檔重複的同一張單只算一次', () => {
  const twin = ORIGINAL.map((m) => ({ ...m, id: `z${m.id}`, source: '另一個檔' }));
  assert.equal(week([...ORIGINAL, ...twin]), week(ORIGINAL));
  agree([...ORIGINAL, ...twin]);
});

test('跨檔：後匯入的檔裡有較早的單，仍照發單日先套用', () => {
  const late = preview(sheet(1, '2026-09-02', [['國', TUE, THU], ['物', THU, TUE]]));
  const early = preview(sheet(2, '2026-09-01', [['國', MON, TUE], ['數', TUE, MON]]));
  assert.ok(check(late).results.some((r) => r.status === 'mismatch'), '單獨核對看不到較早的單');
  const [a, b] = checkMoveFiles([late, early], { 甲: [V] }, SEM);
  assert.deepEqual([...a.results, ...b.results].map((r) => r.status), ['ok', 'ok', 'ok', 'ok']);
  assert.deepEqual(a.results.map((r) => r.moveId), ['甲#1@2026-09-02-1', '甲#1@2026-09-02-2'], '單號維持原樣');
});

test('一張單任一列不符：整張暫緩，訊息指出哪一列', () => {
  const r = check(preview(sheet(1, '2026-09-01', [['國', MON, TUE], ['物', TUE, MON]]))).results;
  assert.deepEqual(r.map((x) => [x.status, x.accepted, x.sheetHeld]), [['mismatch', false, true], ['mismatch', false, true]]);
  assert.match(r[0].message, /整張待確認/);
  assert.match(r[1].message, /課表是「數學」/);
});

test('兩科剛好對調：提示課表版本可能不同；改用前一版課表比對就相符', () => {
  const swapped = { ...V, id: 'v2', startDate: '2026-09-07', cells: { ...cells, 1: cells[2], 2: cells[1] } };
  const p = preview(sheet(1, '2026-09-01', [['國', MON, TUE], ['數', TUE, MON]]));
  const versions = { 甲: [V, swapped] };
  const first = checkMovesAgainstTimetable(p, versions, SEM).results;
  assert.ok(first.every((r) => r.versionHint && r.cause === 'version'), first.map((r) => r.message).join());
  const again = checkMovesAgainstTimetable(p, versions, SEM, {}, { previousVersion: ['甲#1@2026-09-01'] }).results;
  assert.deepEqual(again.map((r) => r.status), ['ok', 'ok']);
  assert.ok(again.every((r) => r.previousVersion));
});

test('兩科剛好對調、但那一天之前沒有別版課表：不出「改用前一版」，照科目不符處理', () => {
  const p = preview(sheet(1, '2026-09-01', [['數', MON, TUE], ['國', TUE, MON]]));
  const r = checkMovesAgainstTimetable(p, { 甲: [V] }, SEM).results;
  assert.ok(r.every((x) => x.status === 'mismatch' && !x.versionHint && x.cause === 'subject'), r.map((x) => x.message).join());
});

test('科目別名與近形字', () => {
  assert.ok(subjectMatches('靈', '靈智教育'));
  assert.ok(subjectMatches('數彈', '數學'));
  assert.ok(subjectMatches('英作', '英文作文'));
  assert.ok(subjectMatches('曆', '歷史'));
  assert.ok(!subjectMatches('靈', '體育'));
});

test('早於最早課表版本的學期內日期：用最早版本推定並標示', () => {
  const late = { ...V, startDate: TUE };
  const r = checkMovesAgainstTimetable(preview(sheet(1, '2026-09-01', [['國', MON, TUE], ['數', TUE, MON]])), { 甲: [late] }, SEM).results;
  assert.deepEqual(r.map((x) => [x.status, !!x.versionAssumed]), [['ok', true], ['ok', false]]);
});

test('早於最早課表版本、推定的科目對不上：歸課表版本問題，不當成單據寫錯', () => {
  const late = { ...V, startDate: TUE };
  const r = checkMovesAgainstTimetable(preview(sheet(1, '2026-09-01', [['英', MON, TUE], ['數', TUE, MON]])), { 甲: [late] }, SEM).results;
  assert.equal(r[0].cause, 'version');
  assert.ok(!r[0].versionHint, '沒有更早的版本可改用，不出「改用前一版」');
  assert.match(r[0].message, /早於最早的課表版本/);
  assert.equal(r[1].cause, 'version');
});

test('使用者確認過的科目寫法：記住、下次只帶入建議、可刪除', async () => {
  const { emptyData, newSchoolClass } = await import('../app/model.js');
  const { applyMovesImport, forgetAlias } = await import('../app/school.js');
  const { aliasesOf } = await import('../app/rules.js');
  const p = () => preview(sheet(1, '2026-09-01', [['史', MON, TUE], ['數', TUE, MON]]));
  const d = emptyData();
  d.school.classes.甲 = newSchoolClass('甲班', { timetableVersions: [V] });
  const first = check(p());
  assert.equal(first.results[0].status, 'mismatch');
  applyMovesImport(d, p(), first, { confirmedIds: first.results.map((r) => r.moveId) });
  assert.deepEqual(aliasesOf(d).map(({ id, ...a }) => a), [{ classKey: '甲', hint: '史', subject: '國文' }]);
  const again = checkMovesAgainstTimetable(p(), { 甲: [V] }, SEM, {}, { learned: aliasesOf(d) });
  assert.deepEqual([again.results[0].status, again.results[0].suggested, again.results[0].accepted], ['mismatch', true, false]);
  forgetAlias(d, 0);
  assert.deepEqual(aliasesOf(d), []);
});

test('公式和逐節計數的差：單雙週能解釋只寫明細；學分與課表不合才列待確認；驗算不一致指出哪一節、哪一步', () => {
  const alt = { ...V, cells: { ...cells, 1: { 1: { odd: { subject: '國文' }, even: null } }, 2: { 1: { odd: { subject: '數學' }, even: { subject: '國文' } } } } };
  const run = (versions, credits) => computeClass(input([], { timetableVersions: versions, subjectSettings: { 國文: { credits } } }));
  const ok = run([alt], 1).subjects.find((x) => x.subject === '國文');
  assert.equal(ok.basisNote, null);
  const bad = run([V], 2);
  const s = bad.subjects.find((x) => x.subject === '國文');
  assert.ok(s.basisNote.unexplained.length);
  assert.match(bad.anomalies.find((a) => a.code === 'total_basis_mismatch' && a.subject === '國文').message, /課表每週 1 節，學分是 2/);

  const inp = input([]);
  const res = computeClass(inp);
  res.subjects.find((x) => x.subject === '國文').sessions.pop();
  res.subjects.find((x) => x.subject === '國文').totals.broad -= 1;
  const m = crossCheck(inp, res).mismatches.find((x) => x.kind === 'total');
  assert.equal(m.step, '課表');
  assert.equal(m.where.length, 1);
  assert.doesNotMatch(m.message, /broad|loose/);
});

test('兩套算法數字不同：結論一樣照常判定並加註，結論不一樣才只擋那位學生那一科', async () => {
  const { applyHolds } = await import('../src/gate.js');
  const r = computeClass(input([], { students: [{ id: 's', name: '虛構生' }, { id: 't', name: '虛構生二' }] }));
  const rec = (studentId, a, b) => ({ kind: 'student', studentId, subject: '國文', mode: r.meta.officialMode, variant: 'noExclusion', expected: { reached: a }, actual: { reached: b }, message: 'x' });
  applyHolds(r, { crosscheck: { ok: false, mismatches: [{ kind: 'total', subject: '國文', message: 'y' }, rec('s', false, false), rec('t', true, false)] } });
  const of = (id) => r.students.find((x) => x.student.id === id).subjects.find((x) => x.subject === '國文');
  assert.equal(of('s').hold.length, 0);
  assert.match(of('s').uncertain[0].title, /結論相同/);
  assert.equal(of('t').hold.length, 1);
  assert.equal(r.students[0].subjects.find((x) => x.subject === '數學').hold.length, 0);
});
