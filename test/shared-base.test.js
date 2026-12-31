// UI 第二輪共用基礎（DESIGN.md §53）：科目排序、週次、詞表、圖表卡。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import { compareSubjects, compareSubjectRows } from '../src/subject-order.js';
import { weekNo, weekCount, semesterWeeks } from '../src/weeks.js';
import { TERMS } from '../src/wording.js';
import { buildWarningSlip } from '../src/report/warning.js';
import { chartCard, heatLevel, heatCell } from '../app/views/chartcard.js';
import { subjectStats } from '../app/download.js';
import { sortedRows } from '../app/views/creditstats.js';
import { computeAll, trackedClasses } from '../app/model.js';
import { demoData } from '../app/demo.js';
import { html } from '../app/ui.js';
import { baseInput } from './fixtures.js';

const names = (list) => list.map((s) => s.subject);

test('科目排序：學分多到少；同學分照固定順序；前綴對應；其他依名稱；沒有學分的排最後', () => {
  const fixed = ['公民與社會', '地理', '歷史', '地球科學', '生物', '化學', '物理', '數學B', '英語文', '國語文', '體育', '美術'];
  assert.deepEqual([...fixed].sort(compareSubjects).slice(0, 10),
    ['國語文', '英語文', '數學B', '物理', '化學', '生物', '地球科學', '歷史', '地理', '公民與社會']);
  const others = ['體育', '美術'];
  assert.deepEqual([...fixed].sort(compareSubjects).slice(10), others.sort((a, b) => a.localeCompare(b, 'zh-Hant')));
  assert.deepEqual(names([
    { subject: '公社', credits: 2 }, { subject: '國文', credits: null }, { subject: '地科', credits: 2 }, { subject: '音樂', credits: 4 },
  ].sort(compareSubjectRows)), ['音樂', '地科', '公社', '國文']);
});

test('計算結果的科目列就照共用順序：畫面與報表不必各自重排', () => {
  const absences = [{ id: 'a1', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' }];
  const r = computeClass(baseInput({ absences }));
  assert.deepEqual(names(r.subjects).slice(0, 4), ['數學', '英文', '國文', '物理']);
  assert.deepEqual(names(r.students[0].subjects), names(r.subjects));
  const set = computeClass(baseInput({ absences, subjectSettings: { 物理: { credits: 9 } } }));
  assert.equal(set.subjects[0].subject, '物理');
});

test('跨班：各班學分不同時只照固定順序；都相同時仍先依學分', () => {
  const d = demoData();
  const classes = trackedClasses(d);
  // 示範資料兩班的物理、化學學分不同
  const mixed = computeAll(d, 'mixed', classes);
  assert.equal(mixed.subjects.find((s) => s.subject === '物理').credits, null);
  assert.deepEqual(names(mixed.subjects), names(mixed.subjects).slice().sort((a, b) => compareSubjects(a, b)));
  const one = computeAll(d, 'one', classes.slice(0, 1));
  assert.deepEqual(names(one.subjects), names([...one.subjects].sort(compareSubjectRows)));
  assert.equal(one.subjects.at(-1).credits, 1);
});

test('預警單累計表照科目順序；開頭那句仍先講已達的科目', () => {
  // 英文（週二第 1、2 節）缺 6 節＝已達；數學缺 1 節
  const absences = [
    ...['2026-09-08', '2026-09-15', '2026-09-22'].flatMap((date) => [1, 2].map((period) => ({ id: `e${date}${period}`, studentId: 's1', date, period, type: '曠課' }))),
    { id: 'm', studentId: 's1', date: '2026-09-07', period: 1, type: '曠課' },
  ];
  const slip = buildWarningSlip(computeClass(baseInput({ absences })), { studentId: 's1' });
  assert.deepEqual(names(slip.subjects), ['數學', '英文']);
  assert.equal(slip.subjects[1].level, 'reached');
  assert.match(slip.headline, /^提醒您：貴子弟「英文」/);
});

test('下載視窗的科目清單：超標的在前，各組內照科目順序', () => {
  const g = (credits, over) => ({ result: { subjects: Object.entries(credits).map(([subject, c]) => ({ subject, credits: c })) }, students: [{ over }] });
  const one = subjectStats([g({ 物理: 2, 國文: 4, 數學: 4, 音樂: 1 }, ['音樂', '物理'])]);
  assert.deepEqual(names(one), ['物理', '音樂', '國文', '數學']);
  const two = subjectStats([g({ 物理: 6, 國文: 4 }, []), g({ 物理: 2, 國文: 4 }, [])]);
  assert.deepEqual(names(two), ['國文', '物理']);
});

test('科目與學分列：納入檢核的在前，各組照科目順序，學分以老師設定的為準', () => {
  const rows = [
    { subject: '社團', credits: null, credited: false },
    { subject: '國文', credits: 4, credited: true },
    { subject: '音樂', credits: 1, credited: true },
    { subject: '數學', credits: 4, credited: true },
  ];
  assert.deepEqual(names(sortedRows({}, rows)), ['國文', '數學', '音樂', '社團']);
  assert.deepEqual(names(sortedRows({ subjectSettings: { 音樂: { credits: 6 } } }, rows)), ['音樂', '國文', '數學', '社團']);
});

test('週次：第 1 週是開學日那一週；跨月同一週、補課週六算在同一週', () => {
  const data = { semester: { startDate: '2026-09-09', endDate: '2027-01-20' } };   // 週三開學
  assert.equal(weekNo(data, '2026-09-07'), 1);
  assert.equal(weekNo(data, '2026-09-30'), 4);
  assert.equal(weekNo(data, '2026-10-02'), 4);   // 9/28 那一週跨到 10 月
  assert.equal(weekNo(data, '2026-10-03'), 4);   // 補課的週六
  assert.equal(weekNo(data, '2026-10-05'), 5);
  assert.equal(semesterWeeks('2026-09-09', '2027-01-20'), 20);
  assert.equal(weekCount(data), 20);
  assert.equal(semesterWeeks('2026-09-09', '2026-09-09'), 1);
  assert.equal(semesterWeeks('2027-01-20', '2026-09-09'), 0);
  assert.equal(semesterWeeks('', '2026-09-09'), 0);
  assert.equal(weekCount({ semester: {} }), 1);
});

test('詞表：幾個不同的數各有自己的詞', () => {
  const five = [TERMS.leaveAbsent, TERMS.inSubjects, TERMS.missed, TERMS.counts, TERMS.eligible];
  assert.deepEqual(five, ['事曠累計', '計入缺課節數', '缺課節數', '計入 1/3', '符合缺課條件']);
  assert.equal(new Set(Object.values(TERMS)).size, Object.values(TERMS).length);
});

test('圖表卡：分頁、看表格、收合都記在自己的 id 底下，同一頁兩張不撞號', () => {
  const tabs = [
    { key: 'trend', label: '趨勢', body: html`<i>圖</i>`, table: html`<i>表</i>`, point: '甲' },
    { key: 'rank', label: '排行', body: html`<i>排行圖</i>`, point: '乙' },
  ];
  const card = (ui, id = 'a') => String(chartCard({ id, ui, title: '每週請假', tabs }));
  const first = card({});
  assert.match(first, /role="tablist"/);
  assert.match(first, /id="chart-a-tab-trend" aria-selected="true" tabindex="0" aria-controls="chart-a-panel"/);
  assert.match(first, /id="chart-a-tab-rank" aria-selected="false" tabindex="-1"/);
  assert.match(first, /data-action="ui" data-key="aTable" data-value="trend" aria-pressed="false">看表格/);
  assert.match(first, /<i>圖<\/i>/);
  const table = card({ aTable: 'trend' });
  assert.match(table, /<i>表<\/i>/);
  assert.match(table, /data-value="" aria-pressed="true">看圖/);
  const rank = card({ aTable: 'trend', aTab: 'rank' });
  assert.match(rank, /<i>排行圖<\/i>/);
  assert.doesNotMatch(rank, /看表格|看圖/);
  const folded = card({ aFold: true });
  assert.match(folded, /aria-expanded="false">展開/);
  assert.doesNotMatch(folded, /role="tablist"/);
  assert.doesNotMatch(card({ aTab: 'rank' }, 'b'), /chart-a-/);
  assert.match(card({ aTab: 'rank' }, 'b'), /<i>圖<\/i>/);
});

test('量的色階 0～5，格內一定有文字', () => {
  assert.deepEqual([0, 1, 5, 10].map((n) => heatLevel(n, 10)), [0, 1, 3, 5]);
  assert.match(String(heatCell(heatLevel(3, 10), 3)), /^<td class="heat2" >3<\/td>$/);
});
