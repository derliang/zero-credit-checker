// 判定改變（#321，DESIGN.md §40）：和上次按「知道了」時的判定比。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentVerdicts, sourceSignature, sourcesBetween, updateVerdicts, acknowledgeVerdicts, verdictChanges } from '../app/verdicts.js';
import { verdictCard, verdictLogDialog } from '../app/views/verdictcard.js';
import { demoData } from './helpers/demo-fixture.js';

// 手做的判定：只驗比對本身
const info = (subject, seat) => ({ classId: 'c', studentId: `s${seat}`, subject, className: '高一甲班', seat, name: `虛構生${seat}` });
const current = (items) => ({
  items,
  info: new Map(Object.keys(items).map((k) => { const [, s, subject] = k.split('|'); return [k, info(subject, Number(s.slice(1)))]; })),
});
const SIG = { day: '2026-11-02', version: '1.0.0', mode: 'attend', attN: 1, att: 'a', leave: 'l', roster: 'r', subjects: 's', timetable: 't', moves: 'm', calendar: 'c', settings: 'x' };
const sig = (over = {}) => ({ ...SIG, ...over });

const BASE = { 'c|s1|數學': ['near', 30, 93], 'c|s2|化學': ['safe', 13, 55], 'c|s3|歷史': ['all', 13, 37], 'c|s4|生物': ['near', 10, 38] };
const AFTER = { 'c|s1|數學': ['all', 32, 93], 'c|s2|化學': ['near', 14, 55], 'c|s3|歷史': ['near', 11, 37], 'c|s4|生物': ['safe', 10, 41] };
const started = () => { const d = {}; updateVerdicts(d, current(BASE), sig(), '2026-11-02T08:00:00.000Z'); return d; };

test('第一次沒有基準：靜默建立，沒有卡、沒有紀錄；沒有改變時不寫任何東西', () => {
  const d = started();
  assert.equal(d.verdictLog, undefined);
  assert.equal(verdictChanges(d, current(BASE)), null);
  assert.equal(updateVerdicts(d, current(BASE), sig({ day: '2026-11-09' })), false);
  assert.equal(verdictCard(verdictChanges(d, current(BASE))), '');
  assert.equal(updateVerdicts({}, current({}), sig()), false);
});

test('升高與降低分開列；本來已達、現在沒達另外提醒；單一來源寫原因', () => {
  const d = started();
  assert.equal(updateVerdicts(d, current(AFTER), sig({ att: 'b', attN: 2 }), '2026-11-03T08:00:00.000Z'), true);
  const m = verdictChanges(d, current(AFTER));
  assert.deepEqual(m.up.map((r) => [r.subject, r.was[0], r.now[0], r.reason]), [['數學', 'near', 'all', '匯入缺曠檔'], ['化學', 'safe', 'near', '匯入缺曠檔']]);
  assert.deepEqual(m.down.map((r) => [r.subject, r.was[0], r.now[0]]), [['歷史', 'all', 'near'], ['生物', 'near', 'safe']]);
  assert.equal(m.lost, 1);
  assert.deepEqual(m.sources, ['匯入缺曠檔']);
  assert.deepEqual(d.verdictLog.map((x) => [x.up, x.down, x.sources]), [[2, 2, ['匯入缺曠檔']]]);
  const html = String(verdictCard(m));
  assert.match(html, /判定改變 4 筆/);
  assert.match(html, /13／55 → 14／55/);
  assert.match(html, /本來已達 1\/3、現在沒有達/);
  assert.match(html, /看全部 4 筆/);
  assert.doesNotMatch(String(verdictCard(m, { all: true })), /看全部/);
});

test('基準是上次按「知道了」：之後又改仍和基準比，原因不只一項就說看紀錄', () => {
  const d = started();
  updateVerdicts(d, current(AFTER), sig({ att: 'b' }), '2026-11-03T08:00:00.000Z');
  const later = { ...AFTER, 'c|s1|數學': ['near', 30, 93], 'c|s2|化學': ['all', 20, 55] };
  updateVerdicts(d, current(later), sig({ att: 'b', calendar: 'd' }), '2026-11-04T08:00:00.000Z');
  const m = verdictChanges(d, current(later));
  assert.deepEqual(m.up.map((r) => [r.subject, r.was[0], r.reason]), [['化學', 'safe', '原因不只一項，請看變動紀錄']]);
  assert.ok(!m.down.some((r) => r.subject === '數學'), '回到基準就不列');
  assert.deepEqual(m.sources, ['缺曠紀錄有變動', '行事曆有變動']);

  acknowledgeVerdicts(d, current(later), sig({ att: 'b', calendar: 'd' }), '2026-11-05T08:00:00.000Z');
  assert.equal(verdictChanges(d, current(later)), null);
  assert.equal(d.verdictLog.length, 2, '紀錄留著');
  assert.match(String(verdictLogDialog(d.verdictLog, true)), /缺曠紀錄有變動[\s\S]*升高/);
  assert.equal(verdictLogDialog(d.verdictLog, false), '');
});

test('沒有判定改變的變動也留紀錄但不提示；只有日期往後時原因寫預排假日期已到', () => {
  const d = started();
  assert.equal(updateVerdicts(d, current(BASE), sig({ version: '1.1.0' })), true);
  assert.equal(verdictChanges(d, current(BASE)), null);
  assert.deepEqual(d.verdictLog.map((x) => [x.up, x.down, x.sources]), [[0, 0, ['程式更新到 1.1.0']]]);
  updateVerdicts(d, current(AFTER), sig({ version: '1.1.0', day: '2026-11-09' }));
  assert.equal(verdictChanges(d, current(AFTER)).up[0].reason, '預排假日期已到');
});

test('暫停判定（不在目前判定裡）沿用原本的基準，解除後照樣比得出來', () => {
  const d = started();
  const held = current({ 'c|s2|化學': BASE['c|s2|化學'] });
  updateVerdicts(d, held, sig({ calendar: 'd' }));
  acknowledgeVerdicts(d, held, sig({ calendar: 'd' }));
  const m = (updateVerdicts(d, current(AFTER), sig()), verdictChanges(d, current(AFTER)));
  assert.equal(m.lost, 1);
});

test('改了什麼：匯入、設定、程式更新各有說法', () => {
  assert.deepEqual(sourcesBetween(sig(), sig({ day: '2027-01-01' })), []);
  assert.deepEqual(sourcesBetween(sig(), sig({ timetable: 'u', moves: 'n', leave: 'm', roster: 'q', settings: 'y' })), ['請假紀錄有變動', '名單有變動', '課表有變動', '調課有變動', '設定有變動']);
  assert.match(sourcesBetween(sig(), sig({ mode: 'credit' }))[0], /^設定改成「/);
});

test('真的資料：拿掉請假紀錄會列為降低、指紋指出來源；只改校名不算；快照不含姓名', () => {
  const d = demoData();
  const sigOf = () => sourceSignature(d, '2026-12-31');
  const first = currentVerdicts(d, 'v1');
  assert.ok(Object.values(first.items).some(([level]) => level === 'all'), '示範資料要有已達的人');
  updateVerdicts(d, first, sigOf());
  d.settings.schoolName = '虛構高中';
  d.school.fixedMarks = { dayMarks: [], periodMarks: [] };   // 程式自己產生的固定行事
  assert.equal(updateVerdicts(d, currentVerdicts(d, 'v2'), sigOf()), false);

  const [key] = Object.entries(first.items).find(([, [level]]) => level === 'all');
  const [classId, studentId] = key.split('|');
  const cls = d.classes.find((c) => c.id === classId);
  cls.absences = cls.absences.filter((a) => a.studentId !== studentId);
  const fewer = currentVerdicts(d, 'v3');
  updateVerdicts(d, fewer, sigOf());
  const m = verdictChanges(d, fewer);
  assert.ok(m.lost >= 1 && m.down.every((r) => r.studentId === studentId && r.reason === '請假紀錄有變動'));
  assert.match(String(verdictCard(m)), new RegExp(`#/subject/${studentId}/`));

  for (const c of d.classes) { c.absences = []; c.rollEdits = []; }
  delete d.attendance.imports;
  assert.deepEqual(currentVerdicts(d, 'v3b').items, {}, '沒有任何缺曠資料的班不是判定，不比');

  const e = demoData();
  updateVerdicts(e, currentVerdicts(e, 'v4'), sourceSignature(e, '2026-12-31'));
  const names = e.classes.flatMap((c) => c.students.map((s) => s.name)).filter(Boolean);
  const stored = JSON.stringify(e.verdicts);
  assert.ok(names.every((n) => !stored.includes(n)));
  e.settings.near = { numerator: 9, denominator: 28 };
  const now = currentVerdicts(e, 'v5');
  updateVerdicts(e, now, sourceSignature(e, '2026-12-31'));
  assert.deepEqual(e.verdictLog.at(-1).sources, ['設定有變動']);
});
