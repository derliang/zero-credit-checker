// PR #278 檢核不通過的三項（Issue #273：調課單重複時發單日晚者為準，同一天或沒寫以後匯入的為準；分不出來不可無聲決定）。
// 互換單、多列單據、正反匯入順序、有無發單日的組合。全部虛構資料，期望值手算。
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveMoves } from '../src/schedule.js';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { previewMoves, applyMovesBatch } from '../app/importbatch.js';
import { confirmPendingMove, cancelPendingSheet, recheckPendingMoves } from '../app/school.js';
import { emptyData, newClass, newSchoolClass, classView, compute, engineInput } from '../app/model.js';
import { issuesFor } from '../app/issues.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
// 週一第1節國文、週二第1節數學、週三第1節英文、週四物理、週五化學（第1節）
const cells = Object.fromEntries(['國文', '數學', '英文', '物理', '化學'].map((s, i) => [i + 1, { 1: { subject: s } }]));
const V = { id: 'v', startDate: SEM.startDate, endDate: SEM.endDate, cells };
const [MON, TUE, WED] = ['2026-09-07', '2026-09-08', '2026-09-09'];
const at = (s) => { const [date, period] = s.split('#'); return { date, period }; };

// A＝國文(9/7)和數學(9/8)互換；B＝國文(9/7)和英文(9/9)互換
const A = [['國', `${MON}#1`, `${TUE}#1`], ['數', `${TUE}#1`, `${MON}#1`]];
const B = [['國', `${MON}#1`, `${WED}#1`], ['英', `${WED}#1`, `${MON}#1`]];
// 只套 A：9/7 數學、9/8 國文、9/9 英文。只套 B：9/7 英文、9/8 數學、9/9 國文
const ONLY_A = '9/7=數學 9/8=國文 9/9=英文';
const ONLY_B = '9/7=英文 9/8=數學 9/9=國文';

function data() {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  const c = newClass('高三甲班');
  c.students = [{ id: 's', seat: 1, name: '虛構生', studentNo: '' }];
  d.classes = [c]; d.currentClassId = c.id;
  d.school.classes[c.classKey] = newSchoolClass('高三甲班', { grade: 3, timetableVersions: [V] });
  // 缺曠：9/1、9/15（週二數學）與 9/8 第1節
  c.absences = ['2026-09-01', '2026-09-15', TUE].map((date, i) => ({ id: `a${i}`, studentId: 's', date, period: 1, type: '曠課' }));
  return d;
}
const sc = (d) => d.school.classes[d.classes[0].classKey];

/** 一個檔一張單 */
const file = (fileName, issuedDate, rows, { no = 1, digest, printed = false } = {}) => {
  const id = `高三甲#${no}${issuedDate ? `@${issuedDate}` : ''}`;
  return { fileName, ...(digest ? { digest } : {}), preview: { warnings: [], skipped: [], sheets: [{ id, classKey: '高三甲', className: '高三甲班', issuedDate, ...(printed ? { sheetNo: no } : {}), source: { tableIndex: no }, warnings: [],
    moves: rows.map(([subject, from, to], i) => ({ id: `${id}-${i + 1}`, order: no, subject, from: at(from), to: at(to), warnings: [] })) }] } };
};
const preview = (d, ...files) => previewMoves(d, files, [], SEM);
const imp = (d, ...files) => { const mv = preview(d, ...files); applyMovesBatch(d, mv); return mv; };

/** 三天第1節各是什麼科目（同節兩科用「+」）；兩套算法一致 */
function week(d) {
  const input = engineInput(d, d.classes[0]);
  const result = computeClass(input);
  assert.deepEqual(crossCheck(input, result).mismatches, []);
  return [[MON, '9/7'], [TUE, '9/8'], [WED, '9/9']].map(([date, label]) => {
    const slot = result.schedule.days.get(date)?.get('1');
    return `${label}=${slot ? [...(slot.displaced ?? []).map((o) => o.subject), slot.subject].join('+') : '空'}`;
  }).join(' ');
}
const math = (d) => {
  const r = compute(d, d.classes[0], String(Math.random()));
  const sr = r.students[0].subjects.find((s) => s.subject === '數學');
  const m = sr.modes.broad.noExclusion;
  return `${m.numerator}/${m.total} ${m.reached ? '已達' : '未達'}`;
};
const errors = (d) => compute(d, d.classes[0], String(Math.random())).anomalies.filter((a) => a.code.startsWith('move_') && a.severity === 'error');

const DATES = [['發單日相同', '2026-09-01', '2026-09-01'], ['都沒寫發單日', null, null], ['A 寫、B 沒寫', '2026-09-01', null], ['A 沒寫、B 寫', null, '2026-09-01']];
for (const [name, da, db] of DATES) {
  test(`互換單（${name}）：後匯入的整組為準，正反順序`, () => {
    for (const [first, then, expected, mathCount] of [
      [file('1.docx', da, A, { no: 1 }), file('2.docx', db, B, { no: 2 }), ONLY_B, '3/9 已達'],
      [file('2.docx', db, B, { no: 2 }), file('1.docx', da, A, { no: 1 }), ONLY_A, '2/9 未達'],
    ]) {
      const d = data();
      imp(d, first);
      imp(d, then);
      assert.equal(week(d), expected);
      assert.equal(math(d), mathCount);
      assert.deepEqual(errors(d), []);
    }
  });
}

test('互換單：發單日不同時以日期晚者為準，不論匯入順序', () => {
  for (const order of [[0, 1], [1, 0]]) {
    const files = [file('1.docx', '2026-09-01', A, { no: 1 }), file('2.docx', '2026-09-02', B, { no: 2 })];
    const d = data();
    for (const i of order) imp(d, files[i]);
    assert.equal(week(d), ONLY_B);
  }
});

test('互換單：一次匯入兩個檔、同單號同檔名（沒寫發單日），後面的為準', () => {
  const d = data();
  imp(d, file('調課單.docx', null, A));
  imp(d, file('調課單.docx', null, B));
  assert.equal(week(d), ONLY_B);
  assert.equal(math(d), '3/9 已達');
  assert.deepEqual(errors(d), []);
});

test('單列單 9/1 到甲、9/2 到乙、沒寫發單日再到甲：停在甲，不必問', () => {
  const to = (date, time, no) => file(`${no}.docx`, date, [['國', `${MON}#1`, `${time}#5`]], { no });
  const d = data();
  imp(d, to('2026-09-01', TUE, 1));
  imp(d, to('2026-09-02', WED, 2));
  const mv = imp(d, to(null, TUE, 3));
  assert.deepEqual(mv.rows.map((r) => r.status), ['ok']);
  const days = () => [...computeClass(engineInput(d, d.classes[0])).schedule.days].filter(([, day]) => day.get('5')?.subject === '國文').map(([x]) => x);
  assert.deepEqual(days(), [TUE]);
  assert.equal(week(d), '9/7=空 9/8=數學 9/9=英文');
});

test('隨機單列單（內容與發單日相同視為同一筆）：有發單日取最晚、再和沒寫的比匯入先後，兩套算法一致', () => {
  let seed = 41;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const ri = (n) => Math.floor(rnd() * n);
  const to = ['2026-09-15', '2026-09-16', '2026-09-17', '2026-09-18'];
  const issued = ['2026-09-01', '2026-09-02', null];
  for (let round = 0; round < 500; round++) {
    const moves = Array.from({ length: 2 + ri(4) }, (_, i) => {
      const date = issued[ri(3)];
      return { id: `m${i}`, sheetId: `高三甲#${i + 1}${date ? `@${date}` : ''}`, ...(date ? { issuedDate: date } : {}), source: `${i}.docx`, importSeq: i + 1, subject: '國文', from: at(`${MON}#1`), to: at(`${to[ri(4)]}#5`) };
    });
    const seen = [];
    for (const m of moves) if (!seen.some((x) => x.to.date === m.to.date && x.issuedDate === m.issuedDate)) seen.push(m);
    const dated = seen.filter((m) => m.issuedDate).reduce((a, b) => (!a || b.issuedDate > a.issuedDate || (b.issuedDate === a.issuedDate && b.importSeq > a.importSeq) ? b : a), null);
    const want = seen.filter((m) => !m.issuedDate).reduce((a, b) => (!a || b.importSeq > a.importSeq ? b : a), dated);
    const input = { semester: SEM, ceremonies: { opening: false, closing: false }, timetableVersions: [V], moves, dayMarks: [], periodMarks: [], students: [{ id: 's', name: 'x' }], absences: [] };
    const result = computeClass(input);
    assert.deepEqual(crossCheck(input, result).mismatches, []);
    const got = [...result.schedule.days].filter(([, day]) => day.get('5')?.subject === '國文').map(([date]) => date);
    assert.deepEqual(got, [want.to.date], `第 ${round} 組 ${JSON.stringify(moves.map((m) => [m.issuedDate ?? '-', m.to.date]))}`);
  }
});

// ---------- 改回舊安排：分不出是重匯舊檔還是改回時，列待確認讓人選 ----------
const holdOf = (d) => compute(d, d.classes[0], String(Math.random())).students[0].subjects.find((s) => s.subject === '數學').hold?.filter((h) => h.code !== 'calendar') ?? [];   // 測試資料沒放行事曆
const pending = (d) => sc(d).moves.filter((m) => m.pending);

for (const date of ['2026-09-01', null]) {
  const label = date ? '同一發單日' : '沒寫發單日';
  const three = () => [file('1.docx', date, A, { digest: 'a1' }), file('2.docx', date, B, { digest: 'b1' }), file('3.docx', date, A, { digest: 'a2' })];

  test(`A→B→A（${label}）：第三份列待確認，確認前維持 B，影響結果的科目不定案`, () => {
    const d = data();
    const [a, b, again] = three();
    imp(d, a); imp(d, b);
    const mv = preview(d, again);
    assert.deepEqual(mv.rows.map((r) => [r.status, r.cause, r.hold]), [['mismatch', 'revert', true], ['mismatch', 'revert', true]]);
    assert.match(mv.rows[0].message, /改回/);
    applyMovesBatch(d, mv);
    assert.equal(pending(d).length, 2);
    assert.equal(week(d), ONLY_B);
    // 數學：現在 3/9 已達，改回後 2/9 未達 → 不能定案
    assert.deepEqual(holdOf(d).map((h) => h.code), ['range_open']);
    assert.equal(issuesFor({ data: d, ui: freshUi() }, classView(d, d.classes[0]), compute(d, d.classes[0], 'r')).items.filter((i) => i.status === 'open').length >= 1, true);
    // 載入資料時的重新核對不可替使用者解除
    assert.equal(recheckPendingMoves(d), 0);
    assert.equal(pending(d).length, 2);
  });

  test(`A→B→A（${label}）：按確認改回 A；按不套用維持 B，再匯同一份檔不再問`, () => {
    const d = data();
    const [a, b, again] = three();
    imp(d, a); imp(d, b); imp(d, again);
    confirmPendingMove(d, d.classes[0].classKey, pending(d)[0].id);
    assert.equal(week(d), ONLY_A);
    assert.equal(math(d), '2/9 未達');
    assert.deepEqual(errors(d), []);
    assert.deepEqual(holdOf(d), []);

    const e = data();
    imp(e, a); imp(e, b); imp(e, again);
    cancelPendingSheet(e, e.classes[0].classKey, pending(e)[0].id);
    assert.equal(week(e), ONLY_B);
    assert.deepEqual(holdOf(e), []);
    const mv = imp(e, again);
    assert.deepEqual(mv.rows.map((r) => r.status), ['ok', 'ok']);
    assert.equal(week(e), ONLY_B);
    assert.equal(pending(e).length, 0);
    // 原本的 A 沒有被「不套用」牽連成取消：取消 B 之後仍是 A
    for (const m of sc(e).moves) if (m.source === '2.docx') m.cancelled = true;
    assert.equal(week(e), ONLY_A);
  });

  test(`A→B→A（${label}）：預覽勾了確認就直接改回`, () => {
    const d = data();
    const [a, b, again] = three();
    imp(d, a); imp(d, b);
    const mv = preview(d, again);
    applyMovesBatch(d, mv, mv.rows.map((r) => r.key));
    assert.equal(week(d), ONLY_A);
    assert.equal(pending(d).length, 0);
  });

  test(`重匯同一份舊檔（內容相同，${label}）：不問、維持 B`, () => {
    const d = data();
    const [a, b] = three();
    imp(d, a); imp(d, b);
    for (const again of [a, { ...a, fileName: '改名.docx' }]) {
      const mv = imp(d, again);
      assert.deepEqual(mv.rows.map((r) => r.status), ['ok', 'ok']);
      assert.equal(week(d), ONLY_B);
    }
    assert.equal(pending(d).length, 0);
  });

  test(`彙整檔把 A、B 依原本順序再寫一次（${label}）：兩種解讀結果相同，不問`, () => {
    const d = data();
    const [a, b] = three();
    imp(d, a); imp(d, b);
    const both = file('彙整.docx', date, A, { no: 1, digest: 'c' });
    both.preview.sheets.push(file('彙整.docx', date, B, { no: 2 }).preview.sheets[0]);
    const mv = imp(d, both);
    assert.deepEqual([...new Set(mv.rows.map((r) => r.status))], ['ok']);
    assert.equal(week(d), ONLY_B);
    assert.equal(pending(d).length, 0);
  });
}

for (const date of ['2026-09-01', null]) {
  test(`單上印的張次不同（第1張、第2張、第3張又寫 A）：是新的一張單，後匯入的為準、不必問（${date ? '同一發單日' : '沒寫發單日'}）`, () => {
    const d = data();
    const slip = (no, rows) => file(`${no}.docx`, date, rows, { no, printed: true });
    imp(d, slip(1, A)); imp(d, slip(2, B));
    const mv = imp(d, slip(3, A));
    assert.deepEqual(mv.rows.map((r) => r.status), ['ok', 'ok']);
    assert.equal(week(d), ONLY_A);
    assert.equal(pending(d).length, 0);
    assert.deepEqual(errors(d), []);
    // 再匯第2張的舊檔不會蓋回去
    imp(d, slip(2, B));
    assert.equal(week(d), ONLY_A);
  });
}

test('沒有別的單蓋掉它時，另一份檔寫同樣內容不用問', () => {
  const d = data();
  imp(d, file('1.docx', '2026-09-01', A));
  const mv = imp(d, file('2.docx', '2026-09-01', A));
  assert.deepEqual(mv.rows.map((r) => r.status), ['ok', 'ok']);
  assert.equal(week(d), ONLY_A);
});

test('舊存檔沒有檔案指紋：重匯舊檔且會改變結果時列待確認，不會無聲改回', () => {
  const d = data();
  imp(d, file('1.docx', '2026-09-01', A));
  imp(d, file('2.docx', '2026-09-01', B));
  for (const m of sc(d).moves) delete m.fp;
  const mv = imp(d, file('1.docx', '2026-09-01', A));
  assert.deepEqual(mv.rows.map((r) => r.cause), ['revert', 'revert']);
  assert.equal(week(d), ONLY_B);
});

test('resolveMoves：同一改訂時段被後來沒寫發單日的單重述，算那次陳述', () => {
  const m = (id, to, date, seq) => ({ id, sheetId: `甲#${seq}`, source: `${seq}.docx`, importSeq: seq, subject: '國', from: at(`${MON}#1`), to: at(`${to}#5`), ...(date ? { issuedDate: date } : {}) });
  const list = [m('a', TUE, '2026-09-01', 1), m('b', WED, null, 2), m('c', TUE, null, 3)];
  const r = resolveMoves(list);
  assert.deepEqual(list.map((x) => r.get(x)?.status ?? 'live'), ['live', 'superseded', 'duplicate']);
});
