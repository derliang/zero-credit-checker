// 計算深度複查（v0.11.0 後）：原本會「不扣也不提醒」或「總節數多算」的情況。全部是虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/engine.js';
import { crossCheck } from '../src/crosscheck.js';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';

const T = (subject) => ({ subject, teacher: '虛構師' });
const SEM = { startDate: '2026-09-07', endDate: '2026-10-30' };   // 8 個完整週
const input = (o = {}) => ({
  semester: SEM, ceremonies: { opening: false, closing: false }, subjectSettings: {}, moves: [], students: [{ id: 's' }], absences: [],
  timetableVersions: [{ id: 'v1', ...SEM, cells: { 1: { 1: T('國文') }, 2: { 1: T('數學') } } }], ...o,
});
const codes = (r) => r.anomalies.filter((a) => a.severity === 'error').map((a) => a.code);
const subj = (r, name) => r.subjects.find((s) => s.subject === name);

test('只出現在部分課表版本的科目：不可拿每週節數乘整學期，要請使用者設定學分', () => {
  const versions = [
    { id: 'v1', startDate: '2026-09-07', endDate: '2026-10-04', cells: { 1: { 1: T('國文') }, 2: { 1: T('音樂') } } },
    { id: 'v2', startDate: '2026-10-05', endDate: '2026-10-30', cells: { 1: { 1: T('國文') }, 2: { 1: T('美術') } } },
  ];
  const absences = ['2026-09-08', '2026-09-15'].map((date, i) => ({ id: `a${i}`, studentId: 's', date, period: 1, type: '曠課' }));
  const i1 = input({ timetableVersions: versions, absences });
  const r = computeClass(i1);
  assert.deepEqual(codes(r), ['credits_unknown', 'credits_unknown']);
  assert.equal(subj(r, '國文').totals.loose, 8);
  assert.equal(subj(r, '音樂').totals.loose, 4, '實際只上 4 節，不是 1×8');
  assert.equal(r.students[0].subjects.find((s) => s.subject === '音樂').modes.narrow.noExclusion.reached, true, '缺 2／4 已達，以前算成 2／8 未達');
  assert.equal(crossCheck(i1, r).ok, true);
  // 設定學分後照 學分×週數
  const i2 = input({ timetableVersions: versions, subjectSettings: { 音樂: { credits: 1 }, 美術: { credits: 1 } } });
  const r2 = computeClass(i2);
  assert.deepEqual(codes(r2), []);
  assert.equal(subj(r2, '音樂').totals.loose, 8);
  assert.equal(crossCheck(i2, r2).ok, true);
});

test('不在學期內的課表版本不影響學分推算', () => {
  const base = input();
  const i = input({ timetableVersions: [...base.timetableVersions, { id: 'old', startDate: '2026-02-01', endDate: '2026-06-30', cells: { 1: { 1: T('公民') } } }] });
  assert.deepEqual(codes(computeClass(i)), []);
});

test('行事曆標記有問題（日期、區間、節次）一律列錯誤，不可默默不扣', () => {
  const bad = {
    結束日早於開始日: { dayMarks: [{ date: '2026-09-18', endDate: '2026-09-14', type: 'activity', label: '虛構活動' }] },
    節次標記日期不存在: { periodMarks: [{ date: '2026-09-31', periods: [1], kind: 'activity' }] },
    節次標記沒日期: { periodMarks: [{ periods: [1], kind: 'activity' }] },
    節次標記沒節次: { periodMarks: [{ date: '2026-09-14', periods: [], kind: 'activity' }] },
    節次標記帶結束日: { periodMarks: [{ date: '2026-09-14', endDate: '2026-09-15', periods: [1], kind: 'activity' }] },
    補課日日期不存在: { dayMarks: [{ date: '2026-09-31', type: 'makeup', followWeekday: 1 }] },
  };
  for (const [name, o] of Object.entries(bad)) {
    const i = input(o);
    const r = computeClass(i);
    assert.deepEqual(codes(r), ['mark_invalid_date'], name);
    assert.equal(crossCheck(i, r).ok, true, name);
  }
  const same = computeClass(input({ periodMarks: [{ date: '2026-09-14', endDate: '2026-09-14', periods: ['１'], kind: 'activity' }] }));
  assert.deepEqual(codes(same), [], '結束日同一天、全形節次可用');
  assert.equal(subj(same, '國文').totals.narrow, 7);
});

test('同一個補課日指定上不同星期幾的課：列錯誤；內容相同的重複標記不算', () => {
  const mk = (followWeekday) => ({ date: '2026-09-19', type: 'makeup', followWeekday });
  assert.deepEqual(codes(computeClass(input({ dayMarks: [mk(1), mk(2)] }))), ['makeup_conflict']);
  const r = computeClass(input({ dayMarks: [mk(1), mk(1)] }));
  assert.deepEqual(codes(r), []);
  assert.equal(subj(r, '國文').totals.narrow, 9);
});

test('標記錯誤會讓整班暫停判定', () => {
  const d = demoData();
  d.school.calendar.periodMarks.push({ date: '2026-11-31', periods: ['1'], kind: 'activity', label: '虛構活動' });
  const r = compute(d, d.classes[0], 'cr1');
  assert.ok(r.students.every((s) => s.subjects.every((x) => x.hold.length)));
});

test('weekRule 寫錯時，訊息列出全部可用的值', () => {
  assert.throws(() => computeClass(input({ weekRule: 'x' })), /fixed、partialActual、whole/);
});
