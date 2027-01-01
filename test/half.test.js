// 缺課二分之一提示（評量辦法第26條；2026-12-25 使用者裁示）
import test from 'node:test';
import assert from 'node:assert/strict';
import { halfAbsences, halfStudentNote, halfListNote } from '../app/half.js';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';

/** 示範資料清掉缺曠，重新指定某位學生缺哪些節 */
function setup() {
  const d = demoData();
  delete d.attendance;
  for (const c of d.classes) { c.absences = []; c.rollEdits = []; }
  const cls = d.classes[0];
  const result = compute(d, cls, 1);
  const sid = result.students[0].student.id;
  const need = Math.ceil(result.enrolled.total / 2);
  const slots = [...result.enrolled.slots].sort();
  const give = (n, type) => { cls.absences = slots.slice(0, n).map((k, i) => { const [date, period] = k.split('#'); return { id: `h${i}`, studentId: sid, date, period: Number(period), type }; }); };
  return { d, cls, result, sid, need, slots, give };
}

test('應出席節數不分科，含無學分課', () => {
  const { result, need, slots } = setup();
  const credit = result.subjects.reduce((n, s) => n + s.totals.broad, 0);
  assert.ok(result.enrolled.total >= credit);
  assert.ok(slots.length >= need, '實際節次數足夠測到二分之一');
});

test('公假以外都算缺課；剛好到二分之一就提示，少一節不提示', () => {
  const t = setup();
  const of = () => halfAbsences(t.d, t.cls, t.result).get(t.sid);
  t.give(t.need, 'sick');
  const { missed, total, reached } = of();
  assert.deepEqual({ missed, total, reached }, { missed: t.need, total: t.result.enrolled.total, reached: true });
  t.give(t.need - 1, 'sick');
  assert.equal(of().reached, false);
  for (const type of ['official', 'late', 'early']) { t.give(t.need, type); assert.equal(of().missed, 0, type); }
  t.give(t.need, '曠課');   // 中文假別名稱
  assert.equal(of().missed, t.need);
});

test('週課表補登標「到」的節次不算缺課', () => {
  const t = setup();
  t.give(t.need, 'personal');
  const a = t.cls.absences[0];
  t.cls.rollEdits = [{ id: 'r1', studentId: t.sid, date: a.date, period: a.period, code: '到', at: '2026-12-01T00:00:00Z' }];
  assert.equal(halfAbsences(t.d, t.cls, t.result).get(t.sid).missed, t.need - 1);
});

test('畫面：沒有缺曠資料不顯示；達到時學生頁與儀表板列出', () => {
  const t = setup();
  assert.equal(halfStudentNote(t.d, t.cls, t.result, t.sid), '');
  assert.equal(halfListNote(t.d, 2, [t.cls.id]), '');
  t.give(t.need, 'sick');
  const result = compute(t.d, t.cls, 3);
  assert.match(String(halfStudentNote(t.d, t.cls, result, t.sid)), /已達應出席節數/);
  const list = String(halfListNote(t.d, 3, [t.cls.id]));
  assert.match(list, /1 位學生缺課/);
  assert.ok(list.includes(t.result.students[0].student.name));
  t.give(1, 'sick');
  const low = compute(t.d, t.cls, 4);
  assert.match(String(halfStudentNote(t.d, t.cls, low, t.sid)), /缺課（公假除外）1 節／全學期應出席節數/);
  assert.equal(halfListNote(t.d, 4, [t.cls.id]), '');
});

test('計算後核對不一致的學生不列入，和其他頁一致（沿用計算結果的缺曠狀態，#179）', () => {
  const t = setup();
  t.give(t.need, 'sick');
  const att = t.result.attendance;
  const result = { ...t.result, attendance: { ...att, pending: new Map([...att.pending, [t.sid, '核對不一致']]) } };
  assert.equal(halfAbsences(t.d, t.cls, result).get(t.sid), undefined);
});
