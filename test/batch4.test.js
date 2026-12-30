// 第四批回饋（使用者 2026-12-27）。資料全部虛構。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { studentView } from '../app/views/student.js';
import { movesView } from '../app/views/moves.js';
import { backTo } from '../app/backto.js';
import { leaveCounts, countsText } from '../app/leavecounts.js';

const setup = (ui = {}) => {
  const data = demoData();
  const cls = classView(data, data.classes[0]);
  return { app: { data, rev: 8100, ui: { ...freshUi(), ...ui } }, cls, result: compute(data, cls, 8100) };
};
const page = (ui) => { const { app, cls, result } = setup(ui); return String(studentView(app, cls, result, cls.students[0].id)); };

test('各假別分開計數，第 8、9 節不算', () => {
  const rec = (period, key) => ({ date: '2026-09-01', period, type: key, typeKey: key });
  const counts = leaveCounts({ row: { statRecords: [] }, student: { id: 'p1' }, cls: null, manual: [rec(1, 'sick'), rec(2, 'sick'), rec(3, 'personal'), rec(8, 'sick'), rec(9, 'personal')] });
  const text = countsText(counts);
  assert.match(text, /事假 1/);
  assert.match(text, /病假 2/);
  assert.doesNotMatch(text, /缺曠/);
});

test('學生頁：匯出只在各科判定；三個分頁的標題各不相同', () => {
  const subjects = page({ stuTab: 'subjects' });
  assert.match(subjects, /匯出這位學生的資料/);
  assert.match(subjects, /data-action="export-jump"/);
  assert.match(subjects, /・各科判定/);
  for (const [tab, name] of [['att', '缺曠檢核'], ['leave', '缺曠紀錄']]) {
    const other = page({ stuTab: tab });
    assert.ok(other.includes(`・${name}`));
    assert.doesNotMatch(other, /匯出這位學生的資料|data-action="export-jump"/);
  }
});

test('學生頁的回上一層跟著進來的那一頁', () => {
  assert.deepEqual(backTo({ ui: {} }).hash, '#/overview');
  const trail = [{ hash: '#/leave', label: '第 5 步 請假與缺曠', y: 0 }];
  const from = backTo({ ui: { trail } });
  assert.equal(from.hash, '#/leave');
  assert.match(page({ trail }), /href="#\/leave" data-nav="back">‹ 回第 5 步 請假與缺曠/);
});

test('手動新增調課：平常只有按鈕，按了才開視窗', () => {
  const closed = setup();
  const before = String(movesView(closed.app, closed.cls, closed.result));
  assert.match(before, /data-action="mv-open"/);
  assert.doesNotMatch(before, /aria-labelledby="mv-title"/);
  const open = setup({ mvOpen: true });
  const after = String(movesView(open.app, open.cls, open.result));
  assert.match(after, /aria-labelledby="mv-title"/);
  assert.match(after, /data-action="move-add"/);
});

test('Esc 與換頁會關掉手動新增視窗', () => {
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.match(main, /else if \(app\.ui\.mvOpen\) \{ app\.ui\.mvOpen = false; render\(\); \}/);
  assert.match(main, /if \(r\.name !== 'moves'\) app\.ui\.mvOpen = false;/);
});
