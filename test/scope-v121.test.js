// 2026-12-28 使用者回報：行事曆頁頁首選全校，卻寫「共扣欄是某一班的節數」「只列適用某班的項目」。
// 通案：範圍只由頁首決定（第 8 項）；全校／年級時不拿任何一班代表全校（虛構範例資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from '../app/demo.js';
import { classView, trackedClasses } from '../app/model.js';
import { calendarView } from '../app/views/calendar.js';
import { schoolEntries } from '../app/views/deductions.js';
import { appSource } from './helpers/app-source.js';

const ui = (extra = {}) => ({ variant: 'noExclusion', calView: 'list', ...extra });

test('行事曆：頁首選全校時列出全部項目、共扣欄依年級，不寫任何一班的班名', () => {
  const d = demoData();
  const cur = d.classes.find((c) => c.id === d.currentClassId);
  const members = trackedClasses(d);
  const page = String(calendarView({ data: d, rev: 9101, ui: ui() }, classView(d, cur), { cross: true, members }));
  assert.doesNotMatch(page, /只列適用/);
  assert.doesNotMatch(page, new RegExp(`${cur.name}(扣掉節數|的節數)`));
  assert.match(page, /各班扣掉節數（有學分的課）/);
  assert.match(page, /高[一二三] \d+(～\d+)? 節/);
  // 1.21.2：照常上課的行事移到下方收合區塊；表上的加收合區塊的＝全部項目
  const [, shown, total] = page.match(/顯示 (\d+)／(\d+) 筆/);
  const normal = Number(page.match(/照常上課的行事（(\d+) 筆）/)?.[1] ?? 0);
  assert.equal(shown, total);
  assert.ok(Number(total) + normal >= schoolEntries(d).length);
});

test('行事曆：頁首選一班時才篩那一班，並寫出班名', () => {
  const d = demoData();
  const cur = d.classes.find((c) => c.id === d.currentClassId);
  const page = String(calendarView({ data: d, rev: 9102, ui: ui() }, classView(d, cur), { cross: false }));
  assert.match(page, new RegExp(`${cur.name}扣掉節數`));
});

test('全校範圍可用的頁面都收到頁首範圍（scoped），不靠目前班級', () => {
  const main = appSource();
  for (const v of ['timetableView', 'calendarView', 'movesView', 'leaveView', 'rollView', 'settingsView', 'classesView']) {
    assert.match(main, new RegExp(`${v}\\([^)]*scoped\\)`), `${v} 要收到頁首範圍`);
  }
});
