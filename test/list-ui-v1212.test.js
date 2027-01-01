// 1.21.2 全站介面通案（使用者 2026-12-28）：
//  - 長清單：標題與欄名黏在頁首下方、依日期排的加月份分隔列、矮畫面只黏欄名、每頁一條捲軸
//  - 頁首六張步驟卡同高、狀態最多一行、兩組之間一條淡分隔線
//  - 用詞：行事曆只說「不上課／照常上課」；1/3、1/2 的分母一律叫「應出席節數」（法規原文照舊）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { demoData } from './helpers/demo-fixture.js';
import { withMonthRows, monthLabel, html } from '../app/ui.js';
import { calendarView } from '../app/views/calendar.js';
import { flowNav } from '../app/views/shell.js';
import { flowStatus } from '../app/flow.js';
import { scrollState } from '../app/widetable.js';
import { appFiles, appSource } from './helpers/app-source.js';

const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
const src = (f) => readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8');

test('月份分隔列：月份一換才插一列，寫「9 月」；同一份清單有兩個同月份才加年份', () => {
  const rows = ['2026-09-01', '2026-09-20', '2026-10-02', '2027-01-15'].map((date) => ({ date }));
  const out = String(html`${withMonthRows(rows, (r) => r.date, 3, (r) => html`<tr><td>${r.date}</td></tr>`)}`);
  assert.deepEqual([...out.matchAll(/<tr class="month-row"><th colspan="3" scope="colgroup">([^<]+)<\/th><\/tr>/g)].map((m) => m[1]), ['9 月', '10 月', '1 月']);
  assert.equal(out.match(/<td>/g).length, 4, '原本的列一列都不少');
  const twoYears = [{ date: '2026-09-01' }, { date: '2027-09-01' }];
  assert.match(String(html`${withMonthRows(twoYears, (r) => r.date, 1, () => '')}`), /2026 年 9 月[\s\S]*2027 年 9 月/);
  assert.equal(monthLabel('2026-12'), '12 月');
});

test('行事曆：全校清單是長清單（標題、欄名會黏住），逐筆清單、年級並排、照常上課的行事都是週次首欄、用月份篩選', () => {
  for (const calView of ['list', 'grade']) {
    const data = demoData();
    const app = { data, rev: 1, ui: { variant: 'noExclusion', calView, calNormal: true } };
    const page = String(calendarView(app, data.classes[0]));
    const sec = page.slice(page.indexOf('id="ded-school"') - 60);
    assert.match(sec, /^[\s\S]*?<section class="card sticky-list" id="ded-school">/, calView);
    assert.match(sec, /不上課的節次（不算進應出席節數）・全校/);
    const main = sec.slice(0, sec.indexOf('class="cal-normal'));
    assert.match(main, /<th[^>]*>(<button[^>]*>)?週次/, calView);
    assert.match(main, /<fieldset class="pick-radios day-months no-print">/, calView);
    assert.doesNotMatch(main, /month-row/, calView);
    const bodies = main.split('<tbody class="week-group">').slice(1).map((x) => x.split('</tbody>')[0]);
    assert.ok(bodies.length >= 2, calView);
    for (const x of bodies) assert.equal((x.match(/class="num week-cell"/g) ?? []).length, 1, `${calView} 一週只寫一次週次`);
    const normal = sec.slice(sec.indexOf('class="cal-normal'));
    if (normal.includes('<tbody')) assert.match(normal, /class="num week-cell"/);
  }
});

test('需要上下捲動多頁的清單都標 sticky-list：學生頁兩張、請假與缺曠、缺曠明細、調課紀錄、全班每科細節、單科不上課清單', () => {
  const has = (file, re) => assert.match(src(file), re, file);
  has('views/student.js', /class="card stu-judge sticky-list"/);
  has('views/student.js', /class="card main sticky-list">\s*<div class="card-head"><h2>缺曠紀錄/);
  has('views/student.js', /monthFilter\(days, 'absMonth', month\)/);   // 月份改成表上方篩選（§53.4）
  has('views/leave.js', /class="card flush leave-card sticky-list"/);
  has('views/attendance.js', /<section class="card sticky-list">\s*<div class="card-head"><span class="small muted">0 學分檢核對象/);
  has('views/attendance.js', /const days = groupByDay\(details\);[\s\S]*dayGrid\(\{\s*days,/);
  has('views/moves.js', /<section class="card sticky-list">\s*<div class="card-head"><h2 class="title-bar">調課紀錄/);
  has('views/moves.js', /withMonthRows\(list, \(\[, g\]\) => issuedDateOf/);
  has('views/overview.js', /class="card ov-matrix sticky-list"/);
  has('views/deductions.js', /<section class="card sticky-list">\s*<div class="card-head"><h2>不上課的節次<\/h2>/);
});

test('長清單樣式：位移用頁首高度變數，矮畫面只黏欄名；捲動容器不擋住黏住；每頁一條捲軸', () => {
  assert.match(css, /\.sticky-list > \.card-head \{ position: sticky; top: var\(--nav-h\);/);
  assert.match(css, /\.scroll > table > thead > tr > th \{ position: sticky; top: calc\(var\(--nav-h\) \+ var\(--sl-title-h, 0px\) \+ var\(--th-y, 0px\) - 1px\);/, 'v1.21.3：每張表的欄名都固定，不只長清單');
  assert.match(css, /\.sticky-list tr\.month-row > :is\(th, td\) \{ position: sticky; top: calc\(var\(--nav-h\) \+ var\(--sl-title-h\) \+ var\(--sl-thead-h\) - 1px\);/);
  // 量高度不取整數，欄名、月份列之間才不會露縫（v1.21.2 線上實測）
  const js = readFileSync(new URL('../app/stickylist.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /Math\.round/);
  assert.match(js, /fonts\?\.ready/);
  const short = css.slice(css.indexOf('@media screen and (max-height: 700px)'));
  assert.match(short.slice(0, 400), /\.sticky-list > \.card-head \{ position: static;[\s\S]*thead > tr > th \{ top: calc\(var\(--nav-h\) \+ var\(--th-y, 0px\)\); \}[\s\S]*month-row > :is\(th, td\) \{ position: static; \}/);
  assert.match(css, /\.card\.flush \{ padding: 0; overflow: clip; \}/, 'overflow:hidden 會讓裡面的 sticky 失效');
  assert.match(css, /html \{ scroll-padding-top: calc\(var\(--nav-h, 96px\) \+ var\(--sp-sm\)\); \}/, '跳到篩選列、錨點時不被頁首蓋住');
  assert.match(src('widetable.js'), /classList\.toggle\('fits', !s\.over\)/);
  assert.equal(scrollState({ scrollLeft: 0, scrollWidth: 800, clientWidth: 800 }).over, false);
  // 一般頁面的內容區不用固定高度的內層捲動框（對話框、底部選單、側欄抽屜、彈出選單是疊在上面的，不算）
  const inner = [...css.matchAll(/^([^{@\n]+)\{[^}]*max-height:[^;}]*;[^}]*overflow(-y)?: ?(auto|scroll)/gm)].map((m) => m[1].trim())
    .filter((sel) => !/scope-pop|trace-pop|section\.pick|\.sheet|\.drawer|\.dialog|zip-note/.test(sel));
  assert.deepEqual(inner, []);
  assert.doesNotMatch(appSource() + src('stickylist.js'), /--nav-h['"]?, ?['"]?\d/, '頁首高度是量的，不寫死');
});

test('頁首六張步驟卡：同高、狀態最多一行、完整文字在 title；兩組之間一條淡分隔線，太窄時藏起來', () => {
  const out = String(flowNav(flowStatus(demoData()), 'leave', { leave: '缺曠檔匯入到 12/2' }));
  assert.match(out, /<\/div><span class="flow-div" aria-hidden="true"><\/span><div class="flow-group" role="group" aria-label="每週例行">/);
  assert.match(out, /aria-label="一次準備"[\s\S]*aria-label="每週例行"/);
  const cards = [...out.matchAll(/<a [^>]*class="st[^"]*"[^>]*title="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  assert.equal(cards.length, 6);
  for (const [, title, body] of cards) {
    assert.match(body, /^<span class="num[^"]*" aria-hidden="true">\d<\/span><b class="st-t">[^<]+<\/b><small class="st-sum">/, '號碼圈、標題、狀態的順序六張都一樣');
    assert.ok(title.length > 3);
  }
  assert.match(css, /\.st \{ flex: 1 1 0; min-width: 0; box-sizing: border-box; height: var\(--st-h\); display: grid;/);
  assert.match(css, /:root \{ --st-h: calc\(var\(--lh-base\) \+ var\(--lh-xs\) \+ 2 \* var\(--sp-md\)\); \}/);
  assert.match(css, /\.st small\.st-sum \{[^}]*-webkit-line-clamp: 1;/);
  assert.match(css, /\.flow-div \{ flex: none; width: 1px; background: var\(--line\); \}/);
  assert.match(css, /@container flow \(max-width: 820px\) \{[\s\S]*?\.flow-div \{ display: none; \}/);
});

test('用詞：行事曆只用「不上課／照常上課」，分母一律「應出席節數」；學生缺課那側的「計入」不動', () => {
  const files = [...readdirSync(new URL('../app/views/', import.meta.url)).map((f) => `app/views/${f}`), ...appFiles().map((f) => `app/${f}`), 'app/half.js', 'src/constants.js', 'src/calendar-rules.js',
    ...readdirSync(new URL('../src/report/', import.meta.url)).map((f) => `src/report/${f}`)];
  for (const f of files) {
    // 報告的「規定依據」逐字引官方原文（原文就寫「總修習節數」），不受本站用詞限制
    const lines = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/export const REGULATIONS[\s\S]*?\]\);/, '').split('\n')
      .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l) && !l.includes('條文'));
    for (const word of ['總節數', '修習總節數', '總修習節數', '教學總節數', '不計入總節數', '列為上課', '不列上課', '整天扣', '扣下午']) {
      const hit = lines.find((l) => l.replace(/\/\/.*$/, '').includes(word));
      assert.equal(hit, undefined, `${f} 還有「${word}」`);
    }
  }
  assert.match(src('half.js'), /條文：「除公假外，全學期缺課節數達修習總節數二分之一」/, '法規原文照舊');
  assert.match(src('half.js'), /全學期應出席節數/);
  assert.match(src('views/settings.js'), /'應出席節數較少、較嚴格', '應出席節數較多、較寬鬆'/);
  assert.match(src('views/student.js'), /計入 1\/3/, '學生缺課那側照舊');
});
