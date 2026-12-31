// 導覽第一批（#299、#298、#305、#300）的回歸測試，全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from '../app/demo.js';
import { flowStatus, STEPS } from '../app/flow.js';
import { crumbsFor } from '../app/crumbs.js';
import { locBar, nextTrail } from '../app/trail.js';
import { flowNav, flowMobile, todoButton, todoSide } from '../app/views/shell.js';

const data = demoData();
const cls = data.classes.find((c) => c.id === data.currentClassId);
const stu = cls.students[0];
const labels = (where) => crumbsFor(data, where).map((c) => c.label);
const school = { cross: true, range: null };

test('#298 步驟頁兩層；第一格是「首頁」', () => {
  assert.deepEqual(labels({ route: 'leave', ui: school }), ['首頁', '第 5 步 請假與缺曠']);
  assert.deepEqual(labels({ route: 'overview', ui: school }), ['首頁', '第 6 步 檢核結果']);
  assert.deepEqual(labels({ route: 'roll', ui: school }), ['首頁', '第 5 步 請假與缺曠', '週課表補登']);
  assert.deepEqual(labels({ route: 'todo', ui: school }), ['首頁', '待處理']);
  assert.deepEqual(labels({ route: 'settings', ui: { setTab: 'data' } }), ['首頁', '設定', '資料與備份']);
});

test('#298 年級、班級、學生、科目逐層往下；上層可點、本頁不是連結', () => {
  assert.deepEqual(labels({ route: 'overview', ui: { cross: true, range: { grade: 1 } } }), ['首頁', '第 6 步 檢核結果', '高一']);
  assert.deepEqual(labels({ route: 'overview', ui: { cross: false } }), ['首頁', '第 6 步 檢核結果', '高一', cls.name]);
  const list = crumbsFor(data, { route: 'subject', args: [stu.id, '數學'], ui: school });
  assert.deepEqual(list.map((c) => c.label), ['首頁', '第 6 步 檢核結果', '高一', cls.name, `${stu.seat} 號 ${stu.name}`, '數學']);
  assert.deepEqual(list.map((c) => !!c.href), [true, true, true, true, true, false]);
  assert.equal(list[1].href, '#/overview?range=school');
  assert.equal(list[3].href, `#/overview?class=${encodeURIComponent(cls.id)}`);
  assert.equal(list[4].href, `#/student/${encodeURIComponent(stu.id)}?tab=subjects`);
});

test('#298 學生頁的麵包屑只看學生與分頁，和從哪裡進來、目前查看哪裡都無關', () => {
  const at = (ui) => crumbsFor(data, { route: 'student', args: [stu.id], ui });
  const want = at(school);
  assert.deepEqual(at({ cross: false, trail: [{ hash: '#/moves', label: '第 4 步 調課單' }] }), want);
  assert.equal(want.at(-1).label, `${stu.seat} 號 ${stu.name}・各科判定`);
  assert.equal(at({ ...school, stuTab: 'leave' }).at(-1).label, `${stu.seat} 號 ${stu.name}・缺曠紀錄`);
});

test('#298 位置列：報讀得出階層；返回鈕寫目的地；點上層不讓返回指向下層', () => {
  const list = crumbsFor(data, { route: 'subject', args: [stu.id, '數學'], ui: school });
  const out = String(locBar({ hash: '#/moves', label: '第 4 步 調課單' }, list));
  assert.match(out, /<nav class="crumbs loc no-print" aria-label="位置">/);
  assert.match(out, /title="回到：第 4 步 調課單">‹ 返回/);
  assert.equal(out.match(/<li/g).length, 6);
  assert.match(out, /aria-current="page">數學/);
  assert.match(out, /data-key="crumbOpen"/);
  assert.deepEqual(nextTrail([{ hash: '#/moves', label: 'x', y: 0 }], { from: { hash: '#/subject/s1/a', label: 'a' }, to: '#/overview?class=c', kind: 'up' }).trail, []);
});

const issues = { open: [{ title: '虛構事項', href: '#/moves', group: 'moves' }] };
const flow = flowStatus(data, null, issues, null);

test('#299 明細頁不標任何一步為目前，只在所屬步驟標「你在這一步底下」，沒有大按鈕', () => {
  const out = String(flowNav(flow, null, {}, '', 'overview'));
  assert.doesNotMatch(out, /aria-current="page"|flow-next|flow-prev| on /);
  assert.equal(out.match(/● 你在這一步底下/g).length, 1);
  assert.match(out, /class="st under"[^>]*aria-label="第 6 步 檢核結果：[^"]*你在這一步底下"/);
  const m = String(flowMobile(flow, null, false, '', 'overview'));
  assert.match(m, /6／6 檢核結果/);
  assert.match(m, /你在這一步底下/);
  assert.doesNotMatch(m, /flow-next|class="now"/);
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.match(main, /const DETAIL_ROUTES = \['student', 'subject', 'roll'\]/);
  assert.doesNotMatch(main, /app\.ui\.from\b/);
});

test('#305 每張步驟卡的報讀文字和畫面上的狀態一致', () => {
  const words = { done: '已完成', attn: '待處理' };
  for (const current of STEPS.map((s) => s.key)) {
    const warn = current === 'classes' ? { count: 1, text: '虛構班名單是空的' } : '';
    const out = String(flowNav(flow, current, {}, warn));
    const cards = [...out.matchAll(/<a href="[^"]*" data-nav="root" class="st[^"]*" aria-current="([^"]*)" aria-label="([^"]*)"[\s\S]*?<small class="st-sum">([^<]*)/g)];
    assert.equal(cards.length, 6);
    for (const [, cur, spoken, shown] of cards) {
      const text = shown.trim();
      assert.ok(spoken.includes(text.replace(/^[✓!●]\s*/, '')), `${current}：畫面「${text}」，報讀「${spoken}」`);
      if (cur === 'page' && /還差/.test(text)) assert.doesNotMatch(spoken, /已完成/);
      if (cur !== 'page' && text.startsWith('✓')) assert.ok(spoken.includes(words.done));
      if (cur !== 'page' && text.startsWith('!')) assert.ok(spoken.includes(words.attn));
    }
  }
});

test('#300 範圍縮小時，待處理另寫全校件數，不會只顯示 0', () => {
  const out = String(todoButton({ open: [] }, false, 2));
  assert.match(out, /todo-btn has/);
  assert.match(out, /待處理 <b>0<\/b><span class="todo-all">（全校 2）<\/span>/);
  assert.doesNotMatch(String(todoButton({ open: [] }, false, 0)), /全校/);
  assert.doesNotMatch(String(todoButton(issues, false, null)), /全校/);
  assert.match(String(todoSide({ open: [] }, { stepOf: () => 'moves', hrefOf: () => '#', school: 2 })), /data-action="todo-school">看全校 2 件/);
});

test('#300 點卡片或連結換範圍會留下提示，頁首選單換的不提示', () => {
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.match(main, /case 'pick-class':[^\n]*narrowTo\(d\.id\)/);
  assert.match(main, /case 'class-switch': \{[\s\S]{0,120}app\.ui\.scopeNote = ''/);
  assert.match(main, /改回全校/);
});

test('#299：步驟列壓窄時，「你在這一步底下」留在同一欄，不另開第二欄', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.st\.under small\.st-under \{ display: block; grid-column: 1; \}/);
});

test('#298 首頁的麵包屑：首頁、首頁 › 班、首頁 › 班 › 學生', () => {
  assert.deepEqual(labels({ route: 'home', ui: school }), ['首頁']);
  assert.deepEqual(labels({ route: 'home', ui: { cross: true, range: { grade: 1 } } }), ['首頁', '高一']);
  assert.deepEqual(labels({ route: 'home', ui: { cross: false } }), ['首頁', cls.name]);
  const list = crumbsFor(data, { route: 'home', args: [stu.id], ui: { cross: false } });
  assert.deepEqual(list.map((c) => c.label), ['首頁', cls.name, `${stu.seat} 號 ${stu.name}`]);
  assert.deepEqual(list.map((c) => !!c.href), [true, true, false]);
});
