// 設計稿第二份（第 20～36 項，v1.18.0）的守門測試（範例虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView, readinessChecks } from '../app/model.js';
import { freshUi, joinArrows } from '../app/ui.js';
import { overviewView, ovLine } from '../app/views/overview.js';
import { GROUPS, issuesFor } from '../app/issues.js';
import { undoBar } from '../app/views/undo.js';
import { startDaySummary } from '../app/school.js';
import { mvWarnings } from '../app/views/importview.js';
import { recordCount } from '../app/views/attendance.js';
import { appSource } from './helpers/app-source.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r/g, '');
const main = appSource();
const css = read('app/styles.css');

test('復原列不再是 .page，所以位置列不會畫兩次；復原列接在位置列下面（第 20 項）', () => {
  const app = { rev: 3, ui: { undo: { rev: 3, label: '已套用 5 筆調課' } } };
  const s = String(undoBar(app));
  assert.match(s, /^<div class="undo-bar no-print">/);
  assert.doesNotMatch(s, /class="page/);
  assert.match(main, /loc\?\.insertAdjacentHTML\('afterend', \(undo \? joinArrows\(undo\) : ''\) \+ scopeNote\(r\.name\)\);/);
});

test('要注意的細節放在復原列：浮動提示只寫一句話（第 28 項）', () => {
  const app = { rev: 1, ui: { undo: { rev: 1, label: '已套用 12 筆調課', undoText: '復原這次匯入', notes: [{ tone: 'warn', text: '2 筆待確認（確認前不套用）', href: '#/moves', link: '看待確認' }] } } };
  const s = String(undoBar(app));
  assert.match(s, /note warn/);
  assert.match(s, /! 2 筆待確認（確認前不套用） <a class="fix-link" href="#\/moves">看待確認 ›<\/a>/);
  assert.match(s, /data-action="apply-undo">復原這次匯入/);
  assert.match(main, /toast\(`調課單已匯入：\$\{done\}`\)/);
  // 浮動提示放在頂端導覽（含步驟條）下面，不遮住步驟條
  assert.match(main, /document\.querySelector\('\.nav'\)/);
});

test('待處理分組：資料還沒齊／調課單／驗算不一致／缺曠登記要核對／其他要核對（修課名單那組 2026-12-28 拿掉：跑班課不用核對）', () => {
  assert.deepEqual(GROUPS.map(([k]) => k), ['ready', 'slip', 'crosscheck', 'attendance', 'other']);
  assert.deepEqual(GROUPS.map(([, t]) => t), ['資料還沒齊', '調課單', '驗算不一致', '缺曠登記要核對', '其他要核對']);
  const d = demoData();
  delete d.settings.movesConfirmed;
  const c = d.classes[0];
  const app = { data: d, rev: 1, ui: freshUi() };
  const issues = issuesFor(app, classView(d, c), compute(d, c, 1));
  // 調課單還沒確認匯入完不算待處理（2026-12-29 第五批第 3 項）
  assert.ok(!issues.items.some((x) => x.id.endsWith(':ready|moves_imported')));
});

test('判定前檢查沒過時寫「還沒做什麼」，做好了寫完成的樣子（第 22 項）', () => {
  const d = demoData();
  delete d.settings.movesConfirmed;
  const c = d.classes[0];
  const checks = readinessChecks(d, c, compute(d, c, 1));
  const mv = checks.find((x) => x.code === 'moves_imported');
  assert.equal(mv.ok, false);
  assert.equal(mv.label, '還沒確認調課單都已匯入');
  assert.equal(mv.goal, '調課單都已匯入');
  assert.match(mv.message, /才能下載缺課明細表與總表/);
  for (const x of checks.filter((y) => y.ok)) assert.equal(x.label, x.goal);
});

test('打錯或舊的網址：舊名稱轉到新頁，其他顯示「找不到這個頁面」（第 24 項）', () => {
  assert.match(main, /const ROUTE_ALIAS = \{[^}]*semester: 'calendar'/);
  assert.match(main, /default: body = notFound\(\(app\.ui\.trail \?\? \[\]\)\.at\(-1\) \?\? null\);/);
  assert.match(main, /找不到這個頁面[\s\S]*網址可能打錯，或是舊版的連結/);
});

test('多份課表：依發布日列出各班從哪天起用，第一版從開學日起（第 25 項）', () => {
  const sem = { startDate: '2026-08-31', endDate: '2027-01-20' };
  const plan = [
    { status: 'first', at: '' }, { status: 'first', at: '' },
    { status: 'new', at: '2026-09-07' },
    { status: 'needdate', at: '' },
    { duplicate: true, status: 'first', at: '' },
  ];
  assert.deepEqual(startDaySummary(plan, sem), [
    { at: '2026-08-31', n: 2, opening: true, remark: false, first: true },
    { at: '2026-09-07', n: 1, opening: false, remark: false, first: false },
  ]);
  // 第一版但不是從開學日起（備註寫了起用日）：前面那段會沒有課表
  const late = startDaySummary([{ status: 'first', at: '2026-09-14', startDate: '2026-09-14', tc: { version: { startsFromRemark: true, startDate: '2026-09-14' } } }], sem);
  assert.deepEqual(late, [{ at: '2026-09-14', n: 1, opening: false, remark: true, first: true }]);
  const view = read('app/views/importview.js');
  assert.match(view, /各班從哪天起用/);
  assert.doesNotMatch(view, /生效日/);
});

test('調課單匯入說明：檢核的班列出來，其他班的收起來（第 27 項）', () => {
  const mv = {
    rows: [{ tracked: true, className: '高一甲' }, { tracked: false, className: '高二乙' }],
    warnings: [
      { className: '高一甲', severity: 'warning', message: '甲班的說明' },
      { className: '高二乙', severity: 'warning', message: '乙班要留意' },
      { className: '高二乙', severity: 'info', message: '乙班的說明' },
      { severity: 'info', message: '整份檔案的說明' },
    ],
  };
  const s = String(mvWarnings(mv));
  const [open, folded] = s.split('<details');
  assert.match(open, /甲班的說明[\s\S]*整份檔案的說明/);
  assert.doesNotMatch(open, /乙班/);
  assert.match(folded, /其他班級的匯入說明 2 則（1 則要留意）[\s\S]*乙班要留意/);
});

test('缺曠預覽寫「有紀錄幾人」，名單上其他人是沒有缺曠，不是對不到（第 30 項）', () => {
  const cls = { name: '甲', students: Array.from({ length: 35 }, (_, i) => ({ id: `s${i}` })) };
  assert.equal(recordCount({ matched: 33, classes: [cls] }), '有紀錄 33 人（全班 35 人，另 2 人在這份檔案沒有缺曠紀錄）');
  assert.equal(recordCount({ matched: 35, classes: [cls] }), '有紀錄 35 人');
  assert.equal(recordCount({ matched: 60, classes: [cls, { ...cls, name: '乙' }] }), '有紀錄 60 人（名單 70 人，另 10 人在這份檔案沒有缺曠紀錄）');
});

test('檢核結果：結論句的「要預警」不含已達的人，卡片寫已達的人列在左邊（第 31 項）', () => {
  const d = demoData();
  const c = d.classes[0];
  const s = String(overviewView({ data: d, rev: 1, ui: freshUi() }, classView(d, c), compute(d, c, 1)));
  const sentence = s.match(/<h2[^>]*>(截至[^<]*)<\/h2>/)?.[1] ?? '';
  assert.match(sentence, /2 人已達 1\/3、(另 \d+ 人要預警|沒有其他人要預警)/);
  assert.doesNotMatch(s, /不含已達的人/);
});

test('檢核結果：調課單還沒確認只用一行灰字提一次（第 33 項；第五批第 3 項）', () => {
  const d = demoData();
  delete d.settings.movesConfirmed;
  const c = d.classes[0];
  const s = String(overviewView({ data: d, rev: 1, ui: freshUi() }, classView(d, c), compute(d, c, 1)));
  assert.doesNotMatch(s, /下載前要先確認調課單/);
  assert.equal((s.match(/調課單是否都匯入了，下載報告時會再問一次/g) ?? []).length, 1);
  assert.doesNotMatch(s, /note warn moves-status/);
});

test('預警卡一科兩行：第一行科目＋關鍵數字，第二行明細，數字不拆行（第 34 項）', () => {
  const s = String(ovLine('warn', '#/x', '數學', '再缺 3 節', { numerator: 28, total: 93, absent: 20, personal: 8, missing: 0 }));
  assert.match(s, /<span class="ov-top"><b>數學<\/b><span class="ov-key">再缺 3 節 ›<\/span><\/span>/);
  assert.match(s, /<span class="nw">缺 28<\/span>[\s\S]*<span class="nw">應出席節數 93<\/span>・<span class="nw">門檻 31<\/span>/);
  assert.match(css, /\.ov-line \.ov-key \{[^}]*white-space: nowrap;/);
  assert.match(css, /\.nw \{ white-space: nowrap; \}/);
});

test('手動存檔還沒改過也沒下載過：寫「還沒有修改」，不說已下載（第 35 項）', () => {
  assert.match(main, /app\.manualDownloaded \? html`✓ 已下載\$\{wide\('最新存檔'\)\}` : '還沒有修改'/);
  assert.match(main, /app\.manualDirty = 0; app\.manualDownloaded = true;/);
});


test('連結結尾的 › 不單獨換行（第 36 項）', () => {
  assert.equal(joinArrows('<a href="#">到計算設定改學分 ›</a>'), '<a href="#">到計算設定改學分\u00a0›</a>');
  assert.equal(joinArrows('<button>看待處理 ›\n</button>'), '<button>看待處理\u00a0›\n</button>');
  assert.equal(joinArrows('<p>A › B</p>'), '<p>A › B</p>', '句子中間的 › 不動');
});

test('復原鈕寫清楚復原什麼：每一處整批套用都有自己的字，不出現「復原這次套用」（#488）', () => {
  const files = ['import', 'attendance', 'evidence', 'moves', 'settings'].map((f) => readFileSync(new URL(`../app/actions/${f}.js`, import.meta.url), 'utf8'));
  for (const src of files) {
    const body = src.replace(/^import .*$/gm, '');
    const calls = body.match(/\bapplyUndoable\(/g)?.length ?? 0;
    assert.ok(calls > 0);
    assert.equal(body.match(/undoText\b/g)?.length ?? 0, calls, '每個 applyUndoable 都要給 undoText');
    assert.doesNotMatch(src, /復原這次套用/);
  }
  assert.doesNotMatch(String(undoBar({ rev: 1, ui: { undo: { rev: 1, label: '已改' } } })), /復原這次套用/);
});
