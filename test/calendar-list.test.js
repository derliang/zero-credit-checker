import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, newClass, marksOf, normalizeData } from '../app/model.js';
import { applyCalendarImport } from '../app/school.js';
import { listEntries, saveEntry, deleteEntry, adoptEntry, appliesToGrade } from '../app/calendar-list.js';

const cls = (name, grade) => ({ ...newClass(name), grade });
const make = () => {
  const d = emptyData();
  d.classes = [cls('高一甲班', 10), cls('高三乙班', 12)];
  return d;
};
const ics = () => ({
  dayMarks: [
    { date: '2026-10-09', type: 'holiday', label: '補假', source: 'ics:a:2026-10-09', accepted: true },
    { date: '2026-10-13', type: 'activity', label: '戶外教學', source: 'ics:b:2026-10-13', accepted: false, needsReview: true, reason: '請確認', grades: [1] },
  ],
  periodMarks: [{ date: '2026-09-04', periods: [7], kind: 'activity', label: '圖書館利用', source: 'ics:c:2026-09-04', accepted: true, grades: [1] }],
});
const form = (extra) => ({ date: '2026-11-02', endDate: '', periods: [], type: 'holiday', label: '', followWeekday: null, grades: [], classes: [], ...extra });
const find = (d, label) => listEntries(d).find((e) => e.label === label);
const labels = (d, c) => { const m = marksOf(d, c); return [...m.dayMarks, ...m.periodMarks].map((x) => x.label).sort(); };

test('匯入時沒勾的待確認項目留在清單、不計入；採用後依年級計入', () => {
  const d = make();
  applyCalendarImport(d, ics(), {});
  assert.equal(find(d, '戶外教學').pending, true);
  assert.deepEqual(labels(d, d.classes[0]), ['圖書館利用', '補假']);
  assert.equal(adoptEntry(d, find(d, '戶外教學').ref), null);
  assert.deepEqual(labels(d, d.classes[0]), ['圖書館利用', '戶外教學', '補假']);
  assert.deepEqual(labels(d, d.classes[1]), ['補假']);
});

test('手動新增：整天、節次（跨週末只取上課日）、年級與班級範圍', () => {
  const d = make();
  assert.equal(saveEntry(d, null, form({ label: '高三模考', type: 'mock', grades: [3] })), null);
  assert.equal(saveEntry(d, null, form({ label: '班會活動', type: 'activity', date: '2026-11-06', endDate: '2026-11-09', periods: [7, 6], classes: ['高一甲班'] })), null);
  assert.deepEqual(labels(d, d.classes[1]), ['高三模考']);
  assert.deepEqual(marksOf(d, d.classes[0]).periodMarks.map((m) => [m.date, m.periods]), [['2026-11-06', [6, 7]], ['2026-11-09', [6, 7]]]);
});

test('表單檢查：缺日期、結束日早於開始日、補課日沒指定星期都不能存', () => {
  const d = make();
  assert.ok(saveEntry(d, null, form({ date: '' })));
  assert.ok(saveEntry(d, null, form({ endDate: '2026-11-01' })));
  assert.ok(saveEntry(d, null, form({ type: 'makeup' })));
  assert.ok(saveEntry(d, null, form({ date: '2026-11-07', periods: [1] })));
  assert.equal(listEntries(d).length, 0);
});

test('重新匯入：改過、刪掉、手動新增的都維持原樣', () => {
  const d = make();
  applyCalendarImport(d, ics(), {});
  saveEntry(d, find(d, '補假').ref, form({ date: '2026-10-12', label: '改期補假' }));
  deleteEntry(d, find(d, '圖書館利用').ref);
  saveEntry(d, null, form({ label: '臨時停課', type: 'typhoon' }));
  applyCalendarImport(d, ics(), {});
  assert.deepEqual(listEntries(d).map((e) => e.label).sort(), ['戶外教學', '改期補假', '臨時停課']);
  assert.equal(listEntries(d).filter((e) => e.label === '改期補假').length, 1);
});

test('課表頁標的單班項目也列在清單，編輯後仍只套用該班', () => {
  const d = make();
  d.classes[0].periodMarks = [{ date: '2026-11-03', periods: [2], kind: 'exam', label: '小考', source: '人工標示' }];
  const e = find(d, '小考');
  assert.deepEqual(e.classes, ['高一甲班']);
  assert.equal(saveEntry(d, e.ref, form({ date: '2026-11-04', periods: [2], type: 'exam', label: '小考', classes: e.classes })), null);
  assert.equal(d.classes[0].periodMarks.length, 0);
  assert.deepEqual(labels(d, d.classes[0]), ['小考']);
  assert.deepEqual(labels(d, d.classes[1]), []);
});

test('年級篩選；舊存檔沒有 pending 欄位照常', () => {
  const d = make();
  applyCalendarImport(d, ics(), {});
  const by = (g) => listEntries(d).filter((e) => appliesToGrade(d, e, g)).map((e) => e.label).sort();
  assert.deepEqual(by(3), ['補假']);
  assert.deepEqual(by(1), ['圖書館利用', '戶外教學', '補假']);
  const old = normalizeData({ dataVersion: 3, school: { calendar: { dayMarks: [], periodMarks: [] } }, classes: [] });
  assert.deepEqual(listEntries(old), []);
});
