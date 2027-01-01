// U7（DESIGN.md §53.3、§53.4）：缺曠組成卡、補登差異卡、唯一名單的欄位、差異清單全部顯示。全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui-state.js';
import { leaveView } from '../app/views/leave.js';
import { rollView } from '../app/views/roll.js';
import { diffCard, diffClassesCard, diffKind } from '../app/views/diffcard.js';
import { halfAbsences, mixBar } from '../app/half.js';

const setup = () => {
  const data = demoData();
  const cls = data.classes[0];
  return { data, cls, result: compute(data, cls, 'u7'), app: { data, rev: 'u7', ui: freshUi() } };
};
const leave = (s, ui = {}, scoped = {}) => String(leaveView({ ...s.app, ui: { ...freshUi(), ...ui } }, classView(s.data, s.cls), s.result, scoped));

test('缺課分三段：曠課・事假・缺／其他假別／公假，公假不算缺課', () => {
  const s = setup();
  for (const h of halfAbsences(s.data, s.cls, s.result).values()) {
    const sum = (keys) => keys.reduce((n, k) => n + (h.types.get(k) ?? 0), 0);
    assert.equal(h.hard, sum(['absent', 'personal', 'missing']));
    assert.equal(h.official, sum(['official']));
    assert.equal(h.missed, [...h.types.values()].reduce((a, b) => a + b, 0) - h.official);
  }
  const out = String(mixBar({ hard: 30, missed: 40, official: 10, total: 100 }, 0.6));
  assert.match(out, /<i class="hard" style="width:50\.0%"><\/i><i class="soft" style="width:16\.7%"><\/i><i class="gov" style="width:16\.7%"><\/i>/);
  assert.match(out, /mix-half" style="left:83\.3%"/);
});

test('缺曠組成卡：一人一條、可看表格；名單欄名是驗算、操作，三個去處', () => {
  const s = setup();
  const out = leave(s);
  assert.match(out, /・缺曠組成<\/h2>/);
  assert.match(out, /黃色刻度＝1\/2/);
  assert.ok(out.indexOf('缺曠組成') < out.indexOf('檢核對象'), '圖在名單上面');
  const table = leave(s, { mixTable: 'mix' });
  assert.match(table, /<th class="num">缺課（公假除外）<\/th><th class="num">應出席節數<\/th>/);
  assert.match(out, /<th>驗算<\/th><th class="no-print">操作<\/th>/);
  assert.match(out, />缺曠紀錄<\/a><a class="btn sm" href="[^"]*tab=att"[^>]*>缺曠檢核<\/a><a class="btn sm" href="#\/roll\?[^"]*"[^>]*>補登<\/a>/);
});

test('缺曠組成卡：全校一班一條（全班平均），點班級進入', () => {
  const s = setup();
  const out = leave(s, {}, { cross: true, members: s.data.classes, range: null });
  assert.match(out, /href="#\/leave\?class=[^"]+">[^<]+ ›<\/a>/);
  assert.match(out, /平均 [\d.]+ 節/);
});

test('有人缺課達二分之一：圖上方列名提醒，重點句寫要適性輔導', () => {
  const s = setup();
  const student = s.cls.students.find((x) => halfAbsences(s.data, s.cls, s.result).has(x.id));
  const slots = [...s.result.enrolled.slots].filter((at) => at.slice(0, 10) <= '2026-12-23');   // 今天以後的是預排，不算缺課
  const need = Math.ceil(s.result.enrolled.total / 2);
  assert.ok(slots.length >= need, '實際節次數足夠測到二分之一');
  s.cls.absences = slots.slice(0, need).map((at, i) => { const [date, period] = at.split('#'); return { id: `half-${i}`, studentId: student.id, date, period: Number(period), type: 'sick' }; });
  const result = compute(s.data, s.cls, 'u7-half');
  const out = String(leaveView({ data: s.data, rev: 'u7-half', ui: freshUi() }, classView(s.data, s.cls), result, {}));
  assert.match(out, /1 位學生缺課（公假除外）已達應出席節數二分之一：<a href="#\/student\//);
  assert.match(out, /1 位學生缺課已達二分之一，要適性輔導。/);
});

const rows = [
  { studentId: 's1', seat: 1, name: '林一帆', date: '2026-11-30', period: 3, was: '', now: '曠' },
  { studentId: 's1', seat: 1, name: '林一帆', date: '2026-12-02', period: 1, was: '曠', now: '到' },
  { studentId: 's2', seat: 2, name: '王二明', date: '2026-11-30', period: 3, was: '', now: '曠' },
];

test('補登差異分三類，日期×節次與學生×日期都畫得出來', () => {
  const s = setup();
  assert.deepEqual([diffKind({ was: '', now: '曠' }), diffKind({ was: '曠', now: '到' }), diffKind({ was: '曠', now: '事' })], ['add', 'del', 'chg']);
  const out = String(diffCard(s.app, s.cls, rows));
  assert.match(out, /兩邊有 3 節不一致：補登多記 2 節，改成到課 1 節。/);
  assert.match(out, /<summary class="add" aria-label="補登多記 2 節">＋2<\/summary>/);
  assert.match(out, /<summary class="del" aria-label="改成到課 1 節">−<\/summary>/);
  const byStudent = String(diffCard({ ...s.app, ui: { ...freshUi(), diffTab: 'student' } }, s.cls, rows));
  assert.match(byStudent, /學生＼日期/);
  assert.equal(String(diffCard(s.app, s.cls, [])), '');
});

test('全校補登頁：有差異的班各一條', () => {
  const s = setup();
  const out = String(diffClassesCard(s.app, '全校', [{ cls: { id: 'a', name: '甲班' }, diff: rows }, { cls: { id: 'b', name: '乙班' }, diff: [] }]));
  assert.match(out, /甲班 ›/);
  assert.doesNotMatch(out, /乙班/);
  s.cls.rollEdits = [{ id: 'e1', at: '2026-12-01T00:00:00.000Z', cells: [] }];
  assert.doesNotThrow(() => rollView(s.app, classView(s.data, s.cls), s.result, { cross: true, members: s.data.classes, range: null }));
});
