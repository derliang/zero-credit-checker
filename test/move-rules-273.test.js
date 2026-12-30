// 使用者新增的判定規則（Issue #273）：同一原訂節次的調課單以發單日晚者為準，同一天或沒寫發單日以後匯入的為準；
// 颱風日的調課照算。第 8 節不計見 test/moved-periods.test.js，缺曠整段取代見 test/attendance-merge.test.js。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMoves, buildActualSchedule } from '../src/schedule.js';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { buildSubjectReport } from '../src/report/model.js';
import { applyMovesImport, deleteMove, cancelMoves } from '../app/school.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { emptyData, newClass, newSchoolClass, classView, compute, engineInput } from '../app/model.js';
import { movesView } from '../app/views/moves.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 週一到週五第1節：國文、數學、英文、物理、化學；第5節都是空堂
const cells = Object.fromEntries(['國文', '數學', '英文', '物理', '化學'].map((s, i) => [i + 1, { 1: { subject: s } }]));
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells };
const [MON, TUE, WED, THU] = ['2026-09-07', '2026-09-08', '2026-09-09', '2026-09-10'];
const at = (s) => { const [date, period] = s.split('#'); return { date, period }; };

function data() {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  const c = newClass('高三甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [V] });
  return d;
}
const ck = (d) => d.classes[0].classKey;
const stored = (d) => d.school.classes[ck(d)].moves;
/** 一個檔一張單；rows：[科目, 原訂, 改訂]，時段寫「日期#節次」 */
const file = (fileName, issuedDate, rows, { modified, no = 1 } = {}) => {
  const id = `高三甲#${no}${issuedDate ? `@${issuedDate}` : ''}`;
  return { fileName, ...(modified ? { modified } : {}), preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, source: { tableIndex: no }, warnings: [],
    moves: rows.map(([subject, from, to], i) => ({ id: `${id}-${i + 1}`, order: no, subject, from: at(from), to: at(to), warnings: [] })) }] } };
};
/** 匯入一批（預覽 → 套用），回傳預覽各列狀態 */
const imp = (d, ...files) => { const mv = previewMoves(d, files, [], SEM); applyMovesBatch(d, mv); return mv.rows.map((r) => r.status); };
/** 國文實際排在第5節的日期；兩套算法要一致、沒有調課錯誤 */
function where(d) {
  const input = engineInput(d, d.classes[0]);
  const result = computeClass(input);
  assert.deepEqual(crossCheck(input, result).mismatches, []);
  assert.deepEqual(result.anomalies.filter((a) => a.code.startsWith('move_') && a.severity === 'error'), []);
  return [...result.schedule.days].filter(([, day]) => day.get('5')?.subject === '國文').map(([date]) => date);
}

const toTue = (date, opts) => file('a.docx', date, [['國', `${MON}#1`, `${TUE}#5`]], opts);
const toWed = (date, opts) => file('b.docx', date, [['國', `${MON}#1`, `${WED}#5`]], opts);

test('發單日不同：不論匯入順序，都以發單日晚者為準', () => {
  for (const order of [[0, 1], [1, 0]]) {
    const files = [toTue('2026-09-01'), toWed('2026-09-03')];
    const d = data();
    for (const i of order) imp(d, files[i]);
    assert.deepEqual(where(d), [WED]);
  }
});

for (const [name, a, b] of [['發單日相同', '2026-09-01', '2026-09-01'], ['都沒寫發單日', null, null], ['只有一邊寫發單日', '2026-09-01', null], ['只有另一邊寫發單日', null, '2026-09-01']]) {
  test(`${name}：以後匯入的為準（正反順序）`, () => {
    const d1 = data();
    imp(d1, toTue(a)); assert.deepEqual(imp(d1, toWed(b)), ['ok']);
    assert.deepEqual(where(d1), [WED]);
    const d2 = data();
    imp(d2, toWed(b)); assert.deepEqual(imp(d2, toTue(a)), ['ok']);
    assert.deepEqual(where(d2), [TUE]);
    assert.equal(stored(d2).length, 2, '被蓋掉的那一筆仍留在調課紀錄');
  });
}

for (const date of ['2026-09-01', null]) {
  test(`重新匯入舊的那批不會蓋掉後匯入的（${date ? '同一發單日' : '沒寫發單日'}）`, () => {
    const d = data();
    imp(d, toTue(date));
    imp(d, toWed(date));
    assert.deepEqual(imp(d, toTue(date)), ['ok']);
    assert.deepEqual(where(d), [WED]);
    // 改了檔名的同一份、另一份彙整檔裡的同一筆，也算舊的那批
    imp(d, file('彙整.docx', date, [['國', `${MON}#1`, `${TUE}#5`]]));
    assert.deepEqual(where(d), [WED]);
  });
}

test('一次匯入多檔：依檔案修改時間、再依檔名，結果和分批匯入相同，不受選檔順序影響', () => {
  const early = toTue('2026-09-01', { modified: 1000 });
  const late = toWed('2026-09-01', { modified: 2000 });
  const one = data();
  imp(one, early); imp(one, late);
  for (const files of [[early, late], [late, early]]) {
    const d = data();
    assert.deepEqual(imp(d, ...files), ['ok', 'ok']);
    assert.deepEqual(where(d), [WED]);
    assert.deepEqual(stored(d), stored(one));
  }
  // 修改時間相同（或拿不到）：依檔名，10 排在 2 之後
  const d = data();
  imp(d, { ...toWed('2026-09-01'), fileName: '第10週.docx' }, { ...toTue('2026-09-01'), fileName: '第2週.docx' });
  assert.deepEqual(where(d), [WED]);
});

test('彙整檔裡同一發單日的兩張單：後面那張為準', () => {
  const both = toTue('2026-09-01');
  both.preview.sheets.push(toWed('2026-09-01', { no: 2 }).preview.sheets[0]);
  const d = data();
  assert.deepEqual(imp(d, both), ['ok', 'ok']);
  assert.deepEqual(where(d), [WED]);
});

test('沒寫發單日、每週同檔名、列的位置不同：後匯入的為準', () => {
  const d = data();
  imp(d, file('調課單.docx', null, [['國', `${MON}#1`, `${TUE}#5`]]));
  imp(d, file('調課單.docx', null, [['數', `${TUE}#1`, `${THU}#5`], ['國', `${MON}#1`, `${WED}#5`]]));
  assert.deepEqual(where(d), [WED]);
});

test('同一張單自己把同一節寫了兩次、手動登記：不猜，照舊列出', () => {
  const row = (id, to, extra = {}) => ({ id, subject: '國', from: at(`${MON}#1`), to: at(to), ...extra });
  const live = (list) => { const r = resolveMoves(list); return list.map((m) => r.get(m)?.status ?? 'live'); };
  const paper = { sheetId: '高三甲#1@2026-09-01', issuedDate: '2026-09-01', source: 'a.docx', importSeq: 1 };
  assert.deepEqual(live([row('a', `${TUE}#5`, paper), row('b', `${WED}#5`, paper)]), ['live', 'live']);
  const manual = row('m', `${WED}#5`, { sheetId: '人工', source: '人工登記' });
  assert.deepEqual(live([row('a', `${TUE}#5`, paper), manual]), ['live', 'live']);
  assert.deepEqual(live([manual, row('a', `${TUE}#5`, paper)]), ['live', 'live']);
});

const swap = (date) => file('a.docx', date, [['國', `${MON}#1`, `${TUE}#1`], ['數', `${TUE}#1`, `${MON}#1`]]);

test('同一天另一張單再調「調進來的那一科」：不算重複，兩張都套用', () => {
  for (const date of ['2026-09-01', null]) {
    const d = data();
    imp(d, swap(date));
    imp(d, file('b.docx', date, [['國', `${TUE}#1`, `${THU}#5`]], { no: 2 }));
    assert.deepEqual(where(d), [THU]);
    assert.equal(where(d).length, 1);
    const s = buildActualSchedule({ semester: SEM, timetableVersions: [V], moves: stored(d) });
    assert.equal(s.days.get(MON).get('1').subject, '數學');
  }
});

test('同一天發的更正（科目相同、改到別處）：後匯入的覆蓋', () => {
  const d = data();
  imp(d, swap('2026-09-01'));
  imp(d, file('b.docx', '2026-09-01', [['國', `${MON}#1`, `${WED}#5`], ['數', `${TUE}#1`, `${MON}#1`]], { no: 2 }));
  assert.deepEqual(where(d), [WED]);
});

test('被蓋掉的那一筆看得到原因；取消或刪掉後匯入的那筆，舊的恢復套用；重匯不蓋掉使用者的取消', () => {
  const d = data();
  imp(d, toTue('2026-09-01'));
  imp(d, toWed('2026-09-01'));
  const c = d.classes[0];
  const result = compute(d, c, Math.random());
  const old = result.moveLog.find((m) => m.to.date === TUE);
  assert.equal(old.status, 'superseded');
  assert.equal(old.replacedBy.byImport, true);
  const view = (mvView) => String(movesView({ data: d, ui: { ...freshUi(), mvView }, rev: 1 }, classView(d, c), result));
  assert.match(view('sheet'), /1 筆被後匯入的單取代/);
  assert.match(view('list'), /● 被後匯入的單取代/);
  const report = buildSubjectReport(result, { studentId: 's', subject: '國文', input: engineInput(d, c), generatedAt: '2026-10-01T00:00:00Z' });
  assert.ok(report.moves.some((m) => m.statusLabel === '未套用（被後匯入的單取代）'));

  const newer = stored(d).find((m) => m.to.date === WED);
  cancelMoves(d, ck(d), [newer.id]);
  assert.deepEqual(where(d), [TUE]);
  imp(d, toWed('2026-09-01'));
  assert.deepEqual(where(d), [TUE], '重新匯入同一張，取消仍保留');
  deleteMove(d, ck(d), newer.id);
  assert.deepEqual(where(d), [TUE]);
});

test('舊存檔沒有 importSeq：照清單順序算匯入先後，之後匯入的排在後面', () => {
  const d = data();
  const old = (n, to) => ({ id: `高三甲#1@2026-09-01-${n}`, sheetId: '高三甲#1@2026-09-01', subject: '國', from: at(`${MON}#1`), to: at(to), issuedDate: '2026-09-01', source: `${n}.docx` });
  stored(d).push(old(1, `${TUE}#5`), old(2, `${WED}#5`));
  assert.deepEqual(where(d), [WED]);
  // 重新匯入清單裡較早的那一筆：位置不動
  applyMovesImport(d, file('1.docx', '2026-09-01', [['國', `${MON}#1`, `${TUE}#5`]]).preview, { results: [{ moveId: '高三甲#1@2026-09-01-1', accepted: true }] }, { fileName: '1.docx' });
  assert.deepEqual(where(d), [WED]);
  imp(d, file('3.docx', '2026-09-01', [['國', `${MON}#1`, `${THU}#5`]]));
  assert.deepEqual(where(d), [THU]);
});

test('調課遇到颱風假照算：換到上課日的那堂算授課，換到颱風日的那堂因停課不列（到校都算）', () => {
  const moves = [
    { id: 'm1', subject: '國', from: at(`${MON}#1`), to: at(`${TUE}#1`) },
    { id: 'm2', subject: '數', from: at(`${TUE}#1`), to: at(`${MON}#1`) },
  ];
  const input = { semester: SEM, timetableVersions: [V], moves, dayMarks: [{ date: TUE, type: 'typhoon', label: '虛構颱風假' }], ceremonies: { opening: false, closing: false }, students: [{ id: 's', name: '虛構生' }], weekRule: 'whole',
    absences: [{ id: 'x', studentId: 's', date: MON, period: '1', type: '曠課' }, { id: 'y', studentId: 's', date: TUE, period: '1', type: '曠課' }] };
  const result = computeClass(input);
  assert.deepEqual(crossCheck(input, result).mismatches, []);
  assert.deepEqual(result.moveLog.map((m) => m.status), ['applied', 'applied']);
  const plain = computeClass({ ...input, moves: [], dayMarks: [], absences: [] });
  const total = (r, name) => r.subjects.find((s) => s.subject === name).totals.broad;
  assert.equal(total(result, '數學'), total(plain, '數學'), '數學換到週一上課日，照算');
  assert.equal(total(result, '國文'), total(plain, '國文') - 1, '國文換到颱風日，那堂停課');
  const missed = (name) => result.students[0].subjects.find((s) => s.subject === name).modes.broad.noExclusion.numerator;
  assert.equal(missed('數學'), 1);
  assert.equal(missed('國文'), 0);
});
