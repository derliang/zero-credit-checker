// 檢核結果頁（表格優先）：資料狀態、摘要、手機學生清單（範例虛構資料）
import { finalStatus } from '../app/issues.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView } from '../app/model.js';
import { freshUi, officialOf } from '../app/ui.js';
import { overviewView } from '../app/views/overview.js';

const d = demoData();
const cls = d.classes[0];
const result = compute(d, cls, 1);
const view = classView(d, cls);
const render = (ui = {}) => String(overviewView({ data: d, rev: 1, ui: { ...freshUi(), ...ui } }, view, result));

test('第一屏：結論句、狀態標籤、進度與資料範圍；下面是三張名單卡與原因清單', () => {
  const s = render();
  assert.match(s, /(可出報告|還不能出報告|部分可出報告)[\s\S]*class="card ov-verdict"[\s\S]*2 人已達 1\/3/);
  // 第 3 項（v1.19）：資料來源移到下方「計算依據」，結論卡只留結論與原因
  const verdict = s.slice(s.indexOf('class="card ov-verdict"'), s.indexOf('class="ov-cards"'));
  assert.doesNotMatch(verdict, /尚未匯入缺曠檔|調課單已匯入到|扣除清單/);
  assert.match(s, /class="card ov-basis"[\s\S]*<h2>計算依據<\/h2>[\s\S]*查看哪些節不上課[\s\S]*尚未匯入缺曠檔[\s\S]*調課單已匯入到[\s\S]*不上課的節次/);
  assert.match(s, /ov-reached[\s\S]*ov-near[\s\S]*ov-matrix[\s\S]*ov-absent[\s\S]*id="reasons"/);
  assert.ok(!s.includes('aria-label="判定前檢查"'));
});

test('名單卡：座號姓名、各科缺課與應上節數；「調課單都已匯入」沒確認時下載鈕照常可按，按下去出確認框', () => {
  const s = render();
  // 休業式上午照常上課（1/20 週三上午有數學），應出席節數 93
  // 設計稿第二份第 34 項：第一行「科目＋超過 N 節 ›」，第二行明細，數字不拆行
  assert.match(s, /1 號 林一帆[\s\S]*<b>數學（\d+ 學分）<\/b><span class="ov-key">超過 6 節 ›<\/span>[\s\S]*<span class="nw">缺 37<\/span>（曠課 \d+・事假 \d+）／<span class="nw">應出席節數 93<\/span>・<span class="nw">門檻 31<\/span>/);
  assert.doesNotMatch(s, /data-scope="student-flagged"[^>]*disabled/);
  const other = demoData();
  delete other.settings.movesConfirmed;
  const c = other.classes[0];
  const unconfirmed = String(overviewView({ data: other, rev: 1, ui: freshUi() }, classView(other, c), compute(other, c, 9001)));
  assert.doesNotMatch(unconfirmed, /data-scope="student-flagged"[^>]*disabled/);
  // 設計稿第二份第 33 項：只在頁首與原因清單講一次，不在每個人、卡底重複
  assert.doesNotMatch(unconfirmed, /下載前要先確認調課單|還差一步：還沒確認調課單/);
  // 還沒確認不算待處理（2026-12-29 第五批第 3 項）：不因此「還不能定案」，只留一行灰字
  assert.match(unconfirmed, /調課單是否都匯入了，下載報告時會再問一次[\s\S]*data-action="moves-confirm"/);
  assert.doesNotMatch(unconfirmed, /還不能出報告（/);
});

test('全班表格預設展開、列全班；有缺課的格子寫合計與曠事分列，點了開明細（使用者 2026-12-27）', () => {
  const s = render();
  assert.match(s, /<table class="mx/);
  const count = (html) => (html.match(/<th scope="row" class="name">/g) ?? []).length;
  assert.equal(count(s), result.students.length);
  assert.match(s, /✕ 缺課 37／93<\/b><span>曠 \d+・事 \d+<\/span>/);
  // 沒達預警、但有缺課的格子也要有數字，而且點得開
  const plain = result.students.flatMap((st) => st.subjects.map((sr) => ({ st, sr, r: sr.modes.broad.noExclusion })))
    .find((x) => x.r.numerator && !['reached', 'near'].includes(x.r.level));
  assert.ok(plain, '範例資料要有「有缺課但沒達預警」的格子');
  assert.match(s, new RegExp(`class="c plain" data-action="drawer" data-student="${plain.st.student.id}" data-subject="${plain.sr.subject}"`));
  // 三顆快速篩選（全部／已達 1/3／已達預警），各帶人數
  for (const [value, label] of [['', '全部學生'], ['all', '已達 1\/3'], ['near', '已達預警']]) {
    const n = Number(s.match(new RegExp(`data-key="ovFilter" data-value="${value}">${label}　<b>(\\d+)</b>`))?.[1]);
    assert.equal(count(render({ ovFilter: value })), n, label);
  }
  assert.ok(count(render({ ovFilter: 'all' })) < count(s));
  assert.ok(!render({ ovMatrix: false }).includes('<table class="mx'));
});

test('事假和曠課分開寫：合計旁列出各假別，不把事假算成曠課', () => {
  const r = result.students[0].subjects.find((x) => x.subject === '數學').modes[officialOf(d)].noExclusion;
  assert.ok(r.personal > 0 && r.absent > 0);
  assert.equal(r.absent + r.personal + r.missing, r.numerator);
  assert.ok(render().includes(`缺 ${r.numerator}</span>（曠課 ${r.absent}・事假 ${r.personal}）`));
  const drawer = render({ drawer: { student: result.students[0].student.id, subject: '數學' } });
  assert.ok(drawer.includes(`曠課 ${r.absent}・事假 ${r.personal}`));
});

test('明細抽屜：點姓名打開，寫缺／應上、門檻與每次缺席', () => {
  const id = result.students[0].student.id;
  const s = render({ drawer: { student: id, subject: '數學' } });
  // 科目列以下照 v1.26.0 改版前
  assert.match(s, /role="dialog"[\s\S]*曠課 <b>[\s\S]*事假 <b>[\s\S]*事曠累計 <b>[\s\S]*缺 37 節<\/b>／應出席節數 93（門檻 31）[\s\S]*達 1\/3 是 31 節[\s\S]*<h3>每週缺課<\/h3>\s*<ul class="dr-weeks">[\s\S]*<h3>缺曠紀錄<\/h3>[\s\S]*<th scope="col">計入 1\/3<\/th>[\s\S]*不算進應出席節數的節次[\s\S]*到學生頁下載個人檔案[\s\S]*>到學生頁<\/a>/);
  assert.doesNotMatch(s, /dr-caps|dr-abs|看其餘/);
});

test('明細抽屜的科目列直接列出該生全部科目，預警與已達標出，不再左右切換', () => {
  const st = result.students[0];
  const s = render({ drawer: { student: st.student.id, subject: '數學' } });
  assert.doesNotMatch(s, /dr-prev|dr-next|drawer-menu/);
  const menu = s.slice(s.indexOf('class="dr-menu"'), s.indexOf('class="dr-big"'));
  const names = [...menu.matchAll(/data-subject="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names, st.subjects.map((x) => x.subject));
  assert.match(menu, /id="dr-cur" class="cap d" aria-pressed="true"[^>]*>✕ 數學（\d+ 學分） 37／93<\/button>/);
});

test('頁首與結論卡不寫「可定案」（定案由定案卡另外判斷）', () => {
  for (const key of [
    finalStatus({ students: [], classes: null, readiness: [] }, { open: [] }).label,
    finalStatus({ students: [{ pendingVerify: true, subjects: [] }, { subjects: [] }], readiness: [] }, { open: [1] }).label,
    finalStatus({ students: [{ pendingVerify: true, subjects: [] }], readiness: [] }, { open: [1] }).label,
  ]) assert.doesNotMatch(key, /可定案|能定案/);
});
