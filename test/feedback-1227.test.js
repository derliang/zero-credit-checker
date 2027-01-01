import { readFileSync } from 'node:fs';
// 使用者 2026-12-27 回饋：新增行事曆對話框的勾選（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { ALL_PERIODS, formEntry, quickPressed, pickScope, checkValues, saveEntry } from '../app/calendar-list.js';

const form = (x = {}) => ({ date: '2026-10-20', endDate: '', type: 'activity', followWeekday: null, label: '虛構活動', periods: [...ALL_PERIODS], grades: [], classes: [], allSchool: true, actual: null, ...x });
const half = { am: [1, 2, 3, 4], pm: [5, 6, 7] };

test('節次全勾＝整天（存成一整天的標記）', () => {
  const d = demoData();
  const v = formEntry(form());
  assert.deepEqual(v.periods, []);
  assert.equal(saveEntry(d, null, v), null);
  const mark = d.school.calendar.dayMarks.at(-1);
  assert.equal(mark.label, '虛構活動');
  assert.equal(mark.grades, undefined);
});

test('一節都沒勾、或年級與全校都沒勾：不能存', () => {
  assert.match(checkValues(formEntry(form({ periods: [] }))), /請選節次/);
  assert.match(checkValues(formEntry(form({ allSchool: false }))), /請選適用年級/);
  assert.equal(checkValues(formEntry(form({ allSchool: false, classes: ['高一甲班'] }))), null);
  assert.equal(checkValues(formEntry(form({ type: 'makeup', followWeekday: 1, periods: [] }))), null);
  assert.match(checkValues(formEntry(form({ byGrade: { 1: [1], 2: [] } }))), /請選節次/);
  assert.deepEqual(formEntry(form({ byGrade: { 1: [...ALL_PERIODS], 2: [1, 2] } })).byGrade, { 1: [], 2: [1, 2] });
});

test('整天／上午／下午哪一顆變色', () => {
  assert.equal(quickPressed([...ALL_PERIODS], half), 'all');
  assert.equal(quickPressed([1, 2, 3, 4], half), 'am');
  assert.equal(quickPressed([5, 6, 7], half), 'pm');
  assert.equal(quickPressed([1, 2], half), '');
  assert.equal(quickPressed([], half), '');
});

test('全校與年級連動：改選年級取消全校，三個都勾回到全校', () => {
  assert.deepEqual(pickScope({ allSchool: true, grades: [2], classes: [] }, 'grade'), { allSchool: false, grades: [2], classes: [] });
  assert.deepEqual(pickScope({ allSchool: false, grades: [1, 2, 3], classes: [] }, 'grade'), { allSchool: true, grades: [], classes: [] });
  assert.deepEqual(pickScope({ allSchool: true, grades: [2], classes: [] }, 'all'), { allSchool: true, grades: [], classes: [] });
  assert.deepEqual(pickScope({ allSchool: true, grades: [], classes: ['高一甲班'] }, 'class'), { allSchool: false, grades: [], classes: ['高一甲班'] });
  assert.deepEqual(pickScope({ allSchool: false, grades: [], classes: [] }, 'class'), { allSchool: true, grades: [], classes: [] });
});

// ---------- 匯入調課單：膠囊篩選、問題訊息另起一列 ----------
import { importDialog } from '../app/views/importview.js';

const mvRow = (key, status, tracked, message = '') => ({ key, status, tracked, message, deleted: false, className: `${key}班`, classKey: key, subject: '數', from: { date: '2026-09-07', period: '1' }, to: { date: '2026-09-08', period: '2' } });
const preview = (ui = {}) => String(importDialog({
  data: { school: { classes: {} }, classes: [] },
  ui: { ...ui, imp: { mv: { rows: [mvRow('甲', 'ok', false), mvRow('乙', 'mismatch', false, '虛構：簡稱不符'), mvRow('丙', 'ok', true)], unmatched: [], failed: [], warnings: [] } } },
}));
const listed = (html) => [...html.matchAll(/<td class="nw">([甲乙丙])班<\/td>/g)].map((m) => m[1]);

test('預設列全部調課，檢核班排前面；點膠囊只列那一類，筆數和膠囊一致', () => {
  const all = preview();
  assert.deepEqual(listed(all), ['丙', '甲', '乙']);
  assert.match(all, /aria-pressed="true" data-action="ui" data-key="mvFilter" data-value="all">全部調課 3</);
  const mis = preview({ mvFilter: 'mismatch' });
  assert.deepEqual(listed(mis), ['乙']);
  assert.match(mis, /aria-pressed="true" data-action="ui" data-key="mvFilter" data-value="mismatch">! 簡稱不符 1</);
});

test('問題訊息放在該筆下面一整列', () => {
  assert.match(preview(), /<tr class="row-msg row-warn"><td class="l td-full warn" colspan="7"><div>虛構：簡稱不符<\/div>/);
});

test('調課紀錄的操作欄固定在右邊，刪除鈕不被擠出畫面', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.equal(read('../app/views/moves.js').split('<table class="t stack moves-t" data-freeze="2">').length - 1, 1, '第 6 項：明細表共用一個');
  assert.match(read('../app/styles.css'), /table\.t\.moves-t :is\(thead th, tr:not\(\.row-msg\) > td\):last-child \{ position: relative; z-index: 1; transform: translateX\(var\(--sxr, 0px\)\);/);
});
