// 首頁合併檢核結果（DESIGN.md §61，#505、#498、#528）：全部虛構資料
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { normalizeData, computeAll, compute, classView, trackedClasses } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { overviewView } from '../app/views/overview.js';
import { barDates } from '../app/views/homebar.js';
import { startHash } from '../app/route.js';
import { withToastNote } from '../app/feedback.js';
import { importDialog } from '../app/views/importview.js';
import { app as state } from '../app/state.js';

const data = normalizeData(demoData());
const members = trackedClasses(data);
const pseudo = { id: '__all__', name: '全校', members, timetableVersions: members.flatMap((x) => classView(data, x).timetableVersions) };
const all = computeAll(data, 1, members);
const app = (ui = {}) => ({ data, rev: 1, ui: { ...freshUi(), ...ui } });
const school = (ui = {}) => String(overviewView(app({ cross: true, ...ui }), pseudo, all, { cross: true }));
const one = (ui = {}) => String(overviewView(app(ui), classView(data, members[0]), compute(data, members[0], 1)));
const panel = (s, id) => s.slice(s.indexOf(`id="pg-${id}"`), s.indexOf('role="tabpanel"', s.indexOf(`id="pg-${id}"`) + 20));
const tabs = (s) => [...s.matchAll(/<button type="button" role="tab" aria-selected="(true|false)"[^>]*>([^<]+)</g)].map((m) => [m[2], m[1] === 'true']);

test('五個分頁，預設「總覽」；細列與五張數字卡在分頁上面（#528）', () => {
  const s = school();
  assert.deepEqual(tabs(s), [['總覽', true], ['名單', false], ['圖表', false], ['各班', false], ['待辦與定案', false]]);
  assert.deepEqual(tabs(one()).map((t) => t[0]), ['總覽', '名單', '圖表', '全班每科', '待辦與定案']);
  assert.ok(s.indexOf('class="card hm-bar') < s.indexOf('class="card ov-verdict"'));
  assert.ok(s.indexOf('class="ov-tiles"') < s.indexOf('class="pg-tabs'));
  assert.equal([...s.matchAll(/class="ov-tile [a-z]+( static)?"/g)].length, 5);
  assert.deepEqual(tabs(school({ ovPage: 'chart' })).filter((t) => t[1]).map((t) => t[0]), ['圖表']);
});

test('全校名單按班收合，點開那一班才展開；單一班不分組（#528）', () => {
  const closed = panel(school({ ovPage: 'list' }), 'list');
  assert.match(closed, /data-action="ov-group" data-id="ov-reached\|[^"]+" aria-expanded="false"/);
  const id = /data-action="ov-group" data-id="([^"]+)"/.exec(closed)[1];
  const open = panel(school({ ovPage: 'list', ovGroups: [id] }), 'list');
  assert.equal([...open.matchAll(/aria-expanded="true"/g)].length, 1);
  assert.doesNotMatch(one({ ovPage: 'list' }), /class="ov-group-head"/);
});

test('「待辦與定案」四個區塊預設收合，可各自展開（#528）', () => {
  const heads = (s) => [...s.matchAll(/data-action="ov-fold" data-id="([a-z]+)" aria-expanded="(true|false)"/g)].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(heads(school()), ['review:false', 'final:false', 'reasons:false', 'basis:false']);
  assert.deepEqual(heads(school({ ovFolds: ['reasons'] })).filter((x) => x.endsWith('true')), ['reasons:true']);
});

test('最上面那一列寫缺曠、調課單、課表三個資料日期（#498）', () => {
  const d = barDates(data, members, 1, '2026-12-07');
  assert.match(d.absence.date, /^2026-\d\d-\d\d$/);
  assert.match(d.timetable, /^2026-\d\d-\d\d$/);
  assert.match(school(), /class="card hm-bar[\s\S]*調課單[\s\S]*課表[\s\S]*本週該做[\s\S]*class="hm-dl/);
});

test('舊的「打開時看檢核結果」改開首頁（#505）', () => {
  for (const [value, want] of [['results', '#/home'], ['home', '#/home'], ['todo', '#/todo']]) {
    state.data = { settings: { defaultPage: value } };
    assert.equal(startHash(), want);
  }
  state.data = null;
});

test('匯入視窗開著時，上一次的浮動提示收進視窗內文，不蓋住警示；關掉就忘掉', () => {
  const toast = { textContent: '已匯入缺曠檔', querySelector: () => null, remove() { globalThis.document.querySelector = () => null; } };
  globalThis.document = { querySelector: () => toast };
  try {
    const ui = { imp: { error: '虛構錯誤' } };
    const draw = () => importDialog({ data, rev: 1, ui });
    const out = withToastNote(ui, draw);
    assert.match(out, /<div class="body">\s*<div class="note info imp-said">● 已匯入缺曠檔<\/div>/);
    assert.match(withToastNote(ui, draw), /imp-said/);   // 下一次重畫還在
    ui.imp = {};
    assert.equal(withToastNote(ui, draw), '');
    assert.equal(ui.impNote, '');
    // 有按鈕的提示（例如復原）留著，不收
    globalThis.document.querySelector = () => ({ querySelector: () => ({}) });
    ui.imp = { error: '虛構錯誤' };
    assert.doesNotMatch(withToastNote(ui, draw), /imp-said/);
  } finally { delete globalThis.document; }
});

test('「全班每科細節」點進班級才有；全校、年級只放一行怎麼看（#505）', () => {
  const cross = panel(school({ ovPage: 'cls', ovMatrix: true }), 'cls');
  assert.doesNotMatch(cross, /class="card ov-matrix/);
  assert.match(cross, /要看每科細節/);
  const single = panel(one({ ovPage: 'cls', ovMatrix: true }), 'cls');
  assert.match(single, /class="card ov-matrix/);
  assert.doesNotMatch(single, /要看每科細節/);
});
