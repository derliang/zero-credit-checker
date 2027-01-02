// 第二輪介面修正：範圍卡、課表版本清單、人次用語（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { computeAll, compute, classView, trackedClasses, ensureSchoolClass } from '../app/model.js';
import { rangeClasses, rangeName, crossOptions } from '../app/views/rangecard.js';
import { classSelect } from '../app/views/shell.js';
import { overviewView } from '../app/views/overview.js';
import { timetableView } from '../app/views/timetable.js';
import { freshUi } from '../app/ui.js';

const setup = () => {
  const data = demoData();
  const app = { data, rev: 1, ui: freshUi() };
  const cls = data.classes.find((c) => c.id === data.currentClassId);
  return { data, app, cls };
};

test('範圍只在頂端選單：全校、各年級、各班都在同一個選單裡，頁面不再有範圍卡（設計稿第 8 項）', () => {
  const { data, app, cls } = setup();
  const opts = crossOptions(data);
  assert.equal(opts[0].value, '__all__');
  assert.match(opts[0].label, /^全校（\d+ 人）$/);
  const sel = String(classSelect(data, { allowCross: true, cross: true, range: null }));
  if (trackedClasses(data).length > 1) assert.match(sel, /<option value="__all__" selected>全校（/);
  const out = String(overviewView(app, classView(data, cls), compute(data, cls, 1)));
  assert.doesNotMatch(out, /scope-card|data-action="range"/);
  assert.match(out, /<h1>高一甲班檢核結果<\/h1>/);
});

test('範圍：自選班級只算勾到的班，全部勾掉或班級不存在就退回全部', () => {
  const { data } = setup();
  const all = trackedClasses(data);
  assert.deepEqual(rangeClasses(data, { ids: [all[0].id] }).map((c) => c.id), [all[0].id]);
  assert.equal(rangeClasses(data, { ids: ['沒有這班'] }).length, all.length);
  assert.equal(rangeClasses(data, null).length, all.length);
  assert.equal(rangeName(data, { cross: true, range: { ids: [all[0].id] } }), '自選 1 班');
  assert.equal(rangeName(data, { cross: true, range: null }), '全校');
});

test('範圍：computeAll 只算指定的班', () => {
  const { data } = setup();
  const one = trackedClasses(data).slice(0, 1);
  const out = computeAll(data, 2, one);
  assert.deepEqual(out.classes.map((x) => x.cls.id), [one[0].id]);
});

test('檢核結果名單卡寫「N 人・M 人次」，不寫「人次科」（#258）', () => {
  const { data, app, cls } = setup();
  const out = String(overviewView(app, classView(data, cls), compute(data, cls, 1)));
  assert.doesNotMatch(out, /人次科/);
  assert.match(out, /\d+ 人・\d+ 人次/);
  assert.doesNotMatch(out, /\d+ 科次/);
});

test('課表版本清單：整列可點、沒有查看按鈕與欄位、寫「共 N 版本」', () => {
  const { data, app, cls } = setup();
  ensureSchoolClass(data, cls.classKey, cls.name);
  const view = classView(data, cls);
  app.ui.ttTab = 'versions';
  const out = String(timetableView(app, view, compute(data, cls, 1)));
  assert.match(out, /<tr class="pick [^"]*" data-action="ui" data-key="ttVersion"[^>]*tabindex="0"/);
  assert.doesNotMatch(out, /<th class="no-print">查看<\/th>|>查看<\/button>/);
  assert.match(out, /共 \d+ 版本）/);
});
