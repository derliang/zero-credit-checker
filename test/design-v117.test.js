// 設計稿 19 項（v1.17.0）的守門測試：規範外的字級、字重、顏色、寫死樣式，以及導覽與頁面分工的規則。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { nextTrail, routeKey, locBar, TRAIL_MAX } from '../app/trail.js';
import { noteStack, stepHead, todoButton } from '../app/views/shell.js';
import { checkCell } from '../app/views/leave.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r/g, '');
const css = read('app/styles.css');
const views = readdirSync(new URL('../app/views/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => [f, read(`app/views/${f}`)]);

test('字級只有 6 級（28／20／16／15／13／12），字重只有一般與粗體（設計稿第 1、2 項）', () => {
  const sizes = new Set([...css.matchAll(/font-size:\s*([\d.]+)px/g)].map((m) => Number(m[1])));
  assert.deepEqual([...sizes].filter((n) => ![12, 13, 15, 16, 20, 28].includes(n)), []);
  assert.doesNotMatch(css, /font-size:\s*[\d.]+(rem|em)\b/);
  const weights = new Set([...css.matchAll(/font-weight:\s*([\w-]+)/g)].map((m) => m[1]));
  assert.deepEqual([...weights].filter((w) => !['400', '700', 'normal', 'bold', 'inherit'].includes(w)), []);
});

test('頁面程式不寫死樣式：style 只能放算出來的值（設計稿第 3 項）', () => {
  for (const [f, src] of [...views, ['main.js', read('app/main.js')]]) {
    const fixed = [...src.matchAll(/style="([^"]*)"/g)].map((m) => m[1]).filter((v) => !v.includes('${'));
    assert.deepEqual(fixed, [], f);
  }
});

test('只有品牌標誌用赤陶色；選取與主要按鈕用 --select（設計稿第 4 項）', () => {
  const uses = css.split('\n').filter((l) => /var\(--accent\)/.test(l));
  assert.ok(uses.every((l) => l.includes('.brand-mark')), uses.join('\n'));
});

test('匯出檔的顏色只從共用色票來（設計稿第 16 項）', () => {
  for (const f of readdirSync(new URL('../src/report/', import.meta.url)).filter((x) => x.endsWith('.js') && x !== 'palette.js')) {
    assert.doesNotMatch(read(`src/report/${f}`), /['"](?![0-9]{6}['"])[0-9A-Fa-f]{6}['"]/, f);
  }
});

test('位置列：往下走記住上一頁與捲動位置，回去時還原；從導覽或步驟條進來就重新開始（設計稿第 7 項）', () => {
  const a = { hash: '#/overview', label: '檢核結果', y: 640 };
  let t = nextTrail([], { from: a, to: '#/student/s1' }).trail;
  assert.deepEqual(t, [a]);
  const b = { hash: '#/student/s1', label: '1 號 林一帆', y: 0 };
  t = nextTrail(t, { from: b, to: '#/subject/s1/數學' }).trail;
  assert.equal(t.length, 2);
  const back = nextTrail(t, { from: { hash: '#/subject/s1/數學', label: '數學', y: 0 }, to: '#/overview' });
  assert.deepEqual(back.trail, []);
  assert.equal(back.restoreY, 640);
  assert.deepEqual(nextTrail(t, { from: b, to: '#/leave', kind: 'root' }).trail, []);
  assert.deepEqual(nextTrail(t, { from: b, to: '#/student/s2', kind: 'same' }).trail, t);
  assert.equal(routeKey('#/student/s1?class=c1&tab=leave'), '#/student/s1');
  let long = [];
  for (let i = 0; i < TRAIL_MAX + 5; i++) long = nextTrail(long, { from: { hash: `#/p${i}`, label: `p${i}`, y: 0 }, to: `#/p${i + 1}` }).trail;
  assert.equal(long.length, TRAIL_MAX);
  // 返回鈕寫「回到：…」；上一頁就是麵包屑上一層時不重複出現
  const crumbs = [{ label: '第 6 步 檢核結果', href: '#/overview?range=school' }, { label: '林一帆・各科判定' }];
  const bar = String(locBar({ label: '第 5 步 請假與缺曠', hash: '#/leave' }, crumbs));
  assert.match(bar, /class="btn sm loc-back" href="#\/leave" data-nav="back" title="回到：第 5 步 請假與缺曠">‹ 返回<\/a>/);
  assert.match(bar, /aria-current="page">林一帆・各科判定/);
  assert.doesNotMatch(String(locBar({ label: '檢核結果', hash: '#/overview' }, crumbs)), /loc-back/);
});

test('缺曠儀表板併入檢核結果：沒有頂端按鈕、舊網址轉到檢核結果（設計稿第 11 項）', () => {
  const main = read('app/main.js');
  assert.doesNotMatch(main, /top-dash|dashboardView/);
  assert.match(main, /r\.name === 'dashboard'[\s\S]{0,400}location\.replace/);   // 舊書籤轉址
  assert.ok(!views.some(([f]) => f === 'dashboard.js'));
});

test('第 5 步只核對資料：核對欄寫一致、驗算不一致或待確認的「缺」（設計稿第 12 項）', () => {
  assert.match(String(checkCell({ absences: [] })), /✓ 一致/);
  assert.match(String(checkCell({ pendingVerify: true })), /驗算不一致/);
  const st = { absences: [{ status: 'counted', date: '2026-11-03', period: 2, pendingLeave: {} }, { status: 'counted', date: '2026-11-03', period: 2, pendingLeave: {} }, { status: 'counted', date: '2026-11-04', period: 1 }] };
  assert.match(String(checkCell(st)), /1 節「缺」待確認/);
  assert.doesNotMatch(read('app/views/leave.js'), /<th>距門檻|data-label="距門檻"/);
});

test('待辦只在有事時出現一行（設計稿第 13 項）', () => {
  assert.doesNotMatch(String(todoButton({ open: [] })), / has/);
  assert.match(String(todoButton({ open: [1, 2, 3, 4] })), /待處理 <b>4<\/b>/);
  assert.doesNotMatch(read('app/main.js'), /nowCard/);
});

test('同一區提示合成一則、依嚴重度排；頁首最多一顆主要按鈕，其他收進「其他方式」（設計稿第 19 項）', () => {
  const merged = String(noteStack('<p class="note info">● 資訊</p>', '', '<div class="note warn">! 要處理</div>', '<div class="note ok">✓ 完成</div>'));
  assert.match(merged, /^<div class="note-stack"><div class="note warn">! 要處理<\/div><details class="note-rest"><summary>資料狀態還有 2 則<\/summary><p class="note info">● 資訊<\/p><div class="note ok">✓ 完成<\/div><\/details><\/div>$/);
  assert.equal(String(noteStack('', '<p class="note info">x</p>')), '<p class="note info">x</p>');
  const head = String(stepHead('moves', '調課單', '說明', '<label class="btn primary">匯入</label>', ['<button class="btn ghost">手動</button>']));
  assert.equal((head.match(/btn primary/g) ?? []).length, 1);
  assert.match(head, /<details class="more head-more"><summary class="btn">更多 ▾<\/summary>[\s\S]*手動[\s\S]*匯入整個資料夾/, '#303（取代第 13 項）：其他做法收進「更多 ▾」');
});

test('各步驟頁頁首實際畫出來最多一顆主要按鈕（設計稿第 19 項）', async () => {
  const { demoData } = await import('./helpers/demo-fixture.js');
  const { compute, classView } = await import('../app/model.js');
  const { timetableView } = await import('../app/views/timetable.js');
  const { calendarView } = await import('../app/views/calendar.js');
  const { movesView } = await import('../app/views/moves.js');
  const { leaveView } = await import('../app/views/leave.js');
  const d = demoData();
  const c = d.classes[0];
  const app = { data: d, rev: 1, ui: { mode: 'combined', variant: 'noExclusion', ttTab: 'actual', ttDate: '2026-11-23', ttVersion: '' } };
  const r = compute(d, c, 1);
  const view = classView(d, c);
  for (const [name, page] of Object.entries({ timetable: timetableView(app, view, r), calendar: calendarView(app, view), moves: movesView(app, view, r), leave: leaveView(app, view, r) })) {
    const head = /<div class="page-head">[\s\S]*?<\/div>\s*<\/div>/.exec(String(page))?.[0] ?? '';
    assert.ok((head.match(/class="btn primary"/g) ?? []).length <= 1, `${name} 頁首有兩顆主要按鈕`);
    assert.doesNotMatch(head, /其他方式 ▾|<details/, `${name}：第 13 項不收進下拉`);
  }
});

test('內容寬度全站一致，矩陣在卡片裡左右捲（設計稿第 18 項）', () => {
  assert.match(css, /\.page \{ max-width: 1392px;/);
  assert.doesNotMatch(css, /\.page:has\([^)]*\) \{ max-width/);
  assert.match(css, /\.ov-matrix \.scroll \{ max-width: 100%; \}/);
  assert.match(css, /\.scroll \{ position: relative; overflow-x: clip; \}/, 'v1.21.3：左右改由視窗底部的水平捲軸帶動');
});

test('返回原頁時先套上頂端收起的版面再捲回原位，避免畫面上移', () => {
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.match(main, /moved\.restoreY > 220\) document\.body\.classList\.add\('scrolled'\);\s*window\.scrollTo\(0, moved\.restoreY\)/);
});
