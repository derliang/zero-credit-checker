// 同一天發的調課單，班級通知單和任課教師聯寫得不一樣時，一律以班級通知單為準、自動套用（使用者 2026-12-30、2026-12-31 裁示）。
// 同一批匯入與分批匯入、先後兩種順序。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { emptyData, newClass, newSchoolClass, engineInput, pendingMovesOf } from '../app/model.js';
import { recheckPendingMoves } from '../app/school.js';
import { moveRows, movesView } from '../app/views/moves.js';
import { freshUi } from '../app/ui.js';
import { importDialog } from '../app/views/importview.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 週一第1節國文、週二第1節數學、週三第1節英文
const cells = Object.fromEntries(['國文', '數學', '英文', '物理', '化學'].map((s, i) => [i + 1, { 1: { subject: s } }]));
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells };
const [MON, TUE, WED] = ['2026-09-07', '2026-09-08', '2026-09-09'];
const ISSUED = '2026-09-01';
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
const stored = (d) => d.school.classes[d.classes[0].classKey].moves;

/** 一個檔一張單；teacher＝任課教師聯（單號帶「師」） */
const file = (fileName, rows, { teacher = false, issuedDate = ISSUED, cancel = false } = {}) => {
  const id = `高三甲#${teacher ? '師' : ''}1${issuedDate ? `@${issuedDate}` : ''}`;
  return { fileName, preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, teacherCopy: teacher, ...(cancel ? { slip: 'cancel' } : {}), source: { tableIndex: 1 }, warnings: [], substitutes: [],
    moves: rows.map(([subject, from, to], i) => ({ id: `${id}-${i + 1}`, order: 1, row: i + 1, subject, from: at(from), to: at(to), warnings: [], ...(cancel ? { slip: 'cancel' } : {}) })) }] } };
};
// 班級通知單：國文(9/7) 和 數學(9/8) 互換
const notice = () => file('班級.docx', [['國', `${MON}#1`, `${TUE}#1`], ['數', `${TUE}#1`, `${MON}#1`]]);
// 教師聯寫成 國文調到 9/9
const copy = (rows = [['國', `${MON}#1`, `${WED}#1`]]) => file('教師.pdf', rows, { teacher: true });
const AS_NOTICE = '9/7=數學 9/8=國文 9/9=英文';

const preview = (d, ...files) => previewMoves(d, files, [], SEM);
const imp = (d, ...files) => { const mv = preview(d, ...files); applyMovesBatch(d, mv); return mv; };
function week(d) {
  const input = engineInput(d, d.classes[0]);
  const result = computeClass(input);
  assert.deepEqual(crossCheck(input, result).mismatches, []);
  return [[MON, '9/7'], [TUE, '9/8'], [WED, '9/9']].map(([date, label]) => {
    const slot = result.schedule.days.get(date)?.get('1');
    return `${label}=${slot ? [...(slot.displaced ?? []).map((o) => o.subject), slot.subject].join('+') : '空'}`;
  }).join(' ');
}
const rowsOf = (mv, fileName) => mv.rows.filter((r) => r.fileName === fileName);

for (const [name, order] of [['班級通知單在前', (a, b) => [a, b]], ['教師聯在前', (a, b) => [b, a]]]) {
  test(`同一批匯入兩聯改訂不同（${name}）：班級通知單自動套用，教師聯不套用、不必勾選`, () => {
    const d = data();
    const mv = imp(d, ...order(notice(), copy()));
    assert.ok(rowsOf(mv, '班級.docx').every((r) => r.status === 'ok' && r.accepted && !r.sheetHeld), '整張不暫緩');
    assert.match(rowsOf(mv, '班級.docx')[0].copiesWarning, /教師聯寫調到 09\/09 第 1 節.*以班級通知單為準/);
    const [t] = rowsOf(mv, '教師.pdf');
    assert.equal(t.superseded, true);
    assert.equal(mv.warnings.filter((w) => w.code === 'move_copies_differ').length, 1, '只提醒一次');
    assert.equal(stored(d).length, 2);
    assert.ok(stored(d).every((m) => !m.pending && !m.sheetId.includes('#師')));
    assert.equal(week(d), AS_NOTICE);
  });
}

test('教師聯那列的科目和班級通知單不同（同一原訂節次、同一天發）：仍以班級通知單為準', () => {
  const d = data();
  const mv = imp(d, notice(), copy([['物', `${MON}#1`, `${WED}#1`]]));
  assert.equal(rowsOf(mv, '教師.pdf')[0].superseded, true);
  assert.equal(week(d), AS_NOTICE);
});

test('分兩次匯入，班級通知單先：後匯的教師聯不可蓋掉它', () => {
  const d = data();
  imp(d, notice());
  const mv = imp(d, copy());
  assert.equal(mv.rows[0].superseded, true);
  assert.match(mv.rows[0].message, /班級通知單.*為準/);
  assert.equal(stored(d).length, 2);
  assert.equal(week(d), AS_NOTICE);
});

test('分兩次匯入，後匯的教師聯內容相同：存的仍是班級通知單那筆，之後改訂不同的教師聯照樣蓋不掉', () => {
  const d = data();
  imp(d, notice());
  imp(d, copy([['國', `${MON}#1`, `${TUE}#1`]]));
  assert.ok(stored(d).every((m) => !m.sheetId.includes('#師')));
  imp(d, copy());
  assert.equal(week(d), AS_NOTICE);
});

test('分兩次匯入，教師聯先：後匯的班級通知單蓋掉它', () => {
  const d = data();
  imp(d, copy());
  imp(d, notice());
  assert.equal(week(d), AS_NOTICE);
});

test('不同天發的教師聯是另一張單：照舊以後發的為準', () => {
  const d = data();
  imp(d, notice());
  const mv = imp(d, file('教師.pdf', [['國', `${MON}#1`, `${WED}#1`]], { teacher: true, issuedDate: '2026-09-03' }));
  assert.ok(!mv.rows[0].superseded);
  assert.match(week(d), /9\/9=(英文\+國文|國文\+英文)/);
});

test('教師聯只有它自己有的節次：照常套用', () => {
  const d = data();
  imp(d, notice());
  const mv = imp(d, copy([['英', `${WED}#1`, '2026-09-11#1']]));
  assert.ok(!mv.rows[0].superseded);
  assert.equal(stored(d).length, 3);
});

test('匯入預覽畫面：班級通知單那列寫兩邊各寫什麼、教師聯那列沒有勾選框，沒有「需要看」的分組', () => {
  const d = data();
  const mv = preview(d, notice(), copy());
  const page = String(importDialog({ data: d, ui: { imp: { mv } } }));
  assert.match(page, /! 相符，請留意/);
  assert.match(page, /教師聯寫調到 09\/09 第 1 節.*以班級通知單為準/);
  assert.match(page, /● 以班級通知單為準/);
  assert.doesNotMatch(page, /data-action="mv-confirm"/);
  assert.doesNotMatch(page, /教師聯與班級通知單內容不一致/);
  assert.match(page, /匯入：調課 2 筆</);
});

// ───────── 一律以班級通知單為準，和匯入先後無關（使用者 2027-01-02：「班級聯才是對學生公告的」） ─────────

const THU = '2026-09-10', FRI = '2026-09-11';
const swap = (subject, a, subject2, b) => [[subject, `${a}#1`, `${b}#1`], [subject2, `${b}#1`, `${a}#1`]];
/** 依這個順序逐檔匯入、再倒過來匯入一次：五天的課表、待確認筆數都要一樣 */
function bothWays(...files) {
  const [a, b] = [files, [...files].reverse()].map((list) => {
    const d = data();
    for (const f of list) imp(d, structuredClone(f));
    const result = computeClass(engineInput(d, d.classes[0]));
    assert.deepEqual(crossCheck(engineInput(d, d.classes[0]), result).mismatches, []);
    return { d, days: [MON, TUE, WED, THU, FRI].map((x) => result.schedule.days.get(x)?.get('1')?.subject ?? '空').join(), pending: pendingMovesOf(d, d.classes[0]).length };
  });
  assert.deepEqual([b.days, b.pending], [a.days, a.pending]);
  return { first: a, last: b };
}
const stateOf = (d, pick) => moveRows({ data: d, ui: freshUi() }, d.classes[0], {}).filter((r) => pick(r.m)).map((r) => r.by?.status ?? (r.m.pending ? 'pending' : 'applied'));
const teacherRow = (m) => m.sheetId.includes('#師');

test('教師聯先匯入、內容相同：班級通知單生效並顯示為主，教師聯標重複', () => {
  const rows = swap('國', MON, '數', TUE);
  const { last } = bothWays(file('班級.docx', rows), file('教師.pdf', rows, { teacher: true }));
  assert.equal(last.days, '數學,國文,英文,物理,化學');
  assert.deepEqual(stateOf(last.d, (m) => !teacherRow(m)), ['applied', 'applied']);
  assert.deepEqual(stateOf(last.d, teacherRow), ['duplicate', 'duplicate']);
});

test('教師聯先匯入、換課對象不同：教師聯整條換課鏈都不算，不留下半條', () => {
  // 班級：國文（一）↔數學（二）。教師聯：國文（一）→三、英文（三）→四、物理（四）→一，和班級聯接在週一
  const t = file('教師.pdf', [['國', `${MON}#1`, `${WED}#1`], ['英', `${WED}#1`, `${THU}#1`], ['物', `${THU}#1`, `${MON}#1`]], { teacher: true });
  const { last } = bothWays(notice(), t);
  assert.equal(last.days, '數學,國文,英文,物理,化學');
  assert.deepEqual(stateOf(last.d, teacherRow), ['copy', 'copy', 'copy']);
  const page = (mvView) => String(movesView({ data: last.d, rev: 1, ui: { ...freshUi(), mvView } }, last.d.classes[0], null, {}));
  assert.match(page('sheet').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '), /9\/1 發第1張 2 ✓ 已核對 看明細 9\/1 發第1張（教師聯） 3 ● 以班級通知單為準 看明細/);
  const list = page('list');
  assert.equal(list.match(/● 以班級通知單為準/g).length, 3);
  assert.match(list, /教師聯只留紀錄；照班級通知單（9\/1 發第1張）調課/);
});

test('和班級通知單沒有交集的教師聯列照常調課；還沒有班級通知單時先照教師聯', () => {
  const t = file('教師.pdf', swap('物', THU, '化', FRI), { teacher: true });
  const { last } = bothWays(notice(), t);
  assert.equal(last.days, '數學,國文,英文,化學,物理');
  const d = data();
  imp(d, copy(swap('國', MON, '英', WED)));
  assert.equal(week(d), '9/7=英文 9/8=數學 9/9=國文');
  imp(d, notice());
  assert.equal(week(d), AS_NOTICE, '班級通知單匯入後改過來');
});

test('後面又有別張單時，教師聯先匯入也不影響後面那張', () => {
  const t = file('教師.pdf', swap('國', MON, '英', WED), { teacher: true });
  const later = file('後發.docx', swap('國', TUE, '物', THU), { issuedDate: '2026-09-03' });   // 調的是班級聯調進週二的國文
  const { first } = bothWays(notice(), t);
  assert.equal(first.days, '數學,國文,英文,物理,化學');
  for (const order of [[notice(), t, later], [t, notice(), later], [t, later, notice()], [later, t, notice()]]) {
    const d = data();
    for (const f of order) imp(d, structuredClone(f));
    assert.equal(week(d), '9/7=數學 9/8=物理 9/9=英文', order.map((f) => f.fileName).join());
    assert.equal(pendingMovesOf(d, d.classes[0]).length, 0);
  }
});

test('班級通知單還待確認：不可改照教師聯調課；教師聯待確認、班級通知單已匯入：不必再問', () => {
  const odd = file('班級.docx', swap('體', MON, '數', TUE));                     // 科目對不上，待確認
  const t = file('教師.pdf', swap('國', MON, '英', WED), { teacher: true });
  const held = bothWays(odd, t);
  assert.equal(held.last.days, '國文,數學,英文,物理,化學');
  assert.equal(held.last.pending, 2, '只剩班級通知單那兩筆要確認');

  const d = data();
  imp(d, file('教師.pdf', swap('體', MON, '英', WED), { teacher: true }));
  assert.equal(pendingMovesOf(d, d.classes[0]).length, 2);
  imp(d, notice());
  assert.equal(pendingMovesOf(d, d.classes[0]).length, 0);
  assert.equal(week(d), AS_NOTICE);
  assert.equal(recheckPendingMoves(d), 0);
});

test('取消班級通知單那幾筆：教師聯不會接手調課；刪掉班級通知單才回到教師聯', () => {
  const d = data();
  imp(d, file('教師.pdf', swap('國', MON, '數', TUE), { teacher: true }));
  imp(d, notice());
  const sc = d.school.classes[d.classes[0].classKey];
  const all = sc.moves;
  sc.moves = all.map((m) => (teacherRow(m) ? m : { ...m, cancelled: true }));
  assert.equal(week(d), '9/7=國文 9/8=數學 9/9=英文');
  sc.moves = all.filter(teacherRow);
  assert.equal(week(d), AS_NOTICE);
});

test('班級通知單是取消單：同一天發、寫法不同的教師聯整條不調課，匯入先後相同', () => {
  const c = file('班級取消.docx', swap('國', MON, '數', TUE), { cancel: true });
  const t = file('教師.pdf', [['國', `${MON}#1`, `${WED}#1`], ['英', `${WED}#1`, `${THU}#1`], ['物', `${THU}#1`, `${MON}#1`]], { teacher: true });
  assert.equal(bothWays(c, t).last.days, '國文,數學,英文,物理,化學');
});
