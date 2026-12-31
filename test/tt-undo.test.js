// 第二輪第 6 條：課表頁的修改可以逐步還原。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView, ensureSchoolClass } from '../app/model.js';
import { ttSnapshot, ttEntry, ttRevert } from '../app/tt-undo.js';
import { timetableView } from '../app/views/timetable.js';
import { freshUi } from '../app/ui.js';

const setup = () => {
  const data = demoData();
  const cls = data.classes[0];
  return { data, cls, school: ensureSchoolClass(data, cls.classKey, cls.name) };
};
const edit = (label, cls, school, fn) => { const before = ttSnapshot(cls, school); fn(); return ttEntry(label, before, ttSnapshot(cls, school)); };

test('逐步還原：刪版本、節次標示依相反順序回到原樣', () => {
  const { cls, school } = setup();
  delete cls.calendarExcluded;
  const origin = ttSnapshot(cls, school);
  const a = edit('節次標示', cls, school, () => { cls.periodMarks = [...cls.periodMarks, { date: '2026-11-24', periods: [2], kind: 'exam' }]; cls.calendarExcluded = ['示範']; });
  const b = edit('刪除版本', cls, school, () => { school.timetableVersions = school.timetableVersions.slice(1); });
  assert.equal(ttRevert(b, cls, school), true);
  assert.equal(ttRevert(a, cls, school), true);
  assert.deepEqual(ttSnapshot(cls, school), origin);
  assert.equal('calendarExcluded' in cls, false);
});

test('沒有改到東西不記；之後又被別處改過的不硬蓋', () => {
  const { cls, school } = setup();
  assert.equal(edit('無', cls, school, () => {}), null);
  const a = edit('學分', cls, school, () => { cls.subjectSettings = { ...cls.subjectSettings, 國文: { credits: 9 } }; });
  cls.subjectSettings = { 國文: { credits: 1 } };
  assert.equal(ttRevert(a, cls, school), false);
  assert.deepEqual(cls.subjectSettings, { 國文: { credits: 1 } });
});

test('課表頁有「還原上一步」，沒有可還原時停用；課表頁的寫入都走 ttChange', () => {
  const { data, cls } = setup();
  const view = classView(data, cls);
  const app = { data, ui: freshUi(), rev: 1 };
  const page = () => String(timetableView(app, view, compute(data, cls, 1)));
  assert.match(page(), /data-action="tt-undo" disabled/);
  app.ttUndo = [{ data, classId: cls.id, changes: [] }];
  assert.doesNotMatch(page(), /data-action="tt-undo" disabled/);
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  for (const name of ['tt-day', 'tt-cell', 'tt-unmark', 'ver-add', 'ver-del', 'ver-cell-save', 'ver-field', 'ver-parity', 'subj-credits', 'subj-credited']) {
    const at = main.indexOf(`case '${name}'`);
    assert.ok(at > 0, name);
    const body = main.slice(at + 8, main.indexOf("case '", at + 30) < 0 ? undefined : main.indexOf("case '", at + 30));
    assert.match(body, /ttChange\(/, name);
  }
});

test('#301 標示工具收成下拉；選了工具時保持展開，畫得出來', () => {
  const { data, cls } = setup();
  const app = { data, ui: { ...freshUi(), ttTab: 'actual' }, rev: 1 };
  const page = () => String(timetableView(app, classView(data, cls), compute(data, cls, 1)));
  assert.match(page(), /<details class="tools-fold no-print" >/);
  app.ui.ttTool = 'clear';
  assert.match(page(), /<details class="tools-fold no-print" open>/);
});
