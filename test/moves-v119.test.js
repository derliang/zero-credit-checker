// 第 7 項（v1.19）：待確認調課點一列看當天小課表、換一版課表比對、問題類型可篩選
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movesView } from '../app/views/moves.js';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';

function setup(ui = {}, issuedDate = '2026-12-01') {
  const data = demoData();
  const cls = data.classes[0];
  const sc = data.school.classes[cls.classKey];
  sc.moves.push({ id: 'pz', sheetId: '99', subject: '體育', issuedDate, from: { date: '2026-10-20', period: 1 }, to: { date: '2026-10-21', period: 3 }, pending: true, pendingReason: 'subject' });
  sc.timetableVersions.push({ ...structuredClone(sc.timetableVersions[0]), id: 'v-old', label: '舊版', startDate: '2026-08-01', endDate: '2026-08-30' });
  const app = { data, rev: 1, ui: { variant: 'noExclusion', ...ui } };
  return { app, cls, out: () => String(movesView(app, cls, compute(data, cls, 1))), key: `${cls.classKey}|pz` };
}

test('待確認的每一列可以點開看當天小課表，標出移走、移入的位置', () => {
  const s = setup();
  assert.match(s.out(), new RegExp(`data-action="mv-day" data-value="${s.key}" aria-expanded="false"`));
  s.app.ui.mvDay = s.key;
  const out = s.out();
  // 一天一張橫向表：列是套用前／套用後，欄是節次；有變的格子標色，上面逐節寫「誰 → 誰」
  assert.match(out, /<th scope="row">套用前<\/th>[\s\S]*<th scope="row">套用後<\/th>/);
  assert.match(out, /class="day-diff"/);
  assert.match(out, /<ul class="day-changes">[\s\S]* → <b>/);
  assert.doesNotMatch(out, /（移走）|（移入）/);
});

test('被較新的調課單蓋掉的那一筆：寫明原因，不假裝有移走、移入', () => {
  const s = setup({}, '2026-10-01');
  s.app.ui.mvDay = s.key;
  const out = s.out();
  assert.match(out, /套用不了，課表不會改變：/);
  assert.doesNotMatch(out, /套用後<\/th>|（移走）|（移入）/);
});

test('有兩版以上課表時可以「換一版課表比對」，列出各版那一節的科目', () => {
  const s = setup();
  assert.match(s.out(), /data-action="mv-ver"[^>]*>換一版課表比對/);
  s.app.ui.mvVer = s.key;
  const out = s.out();
  assert.match(out, /<th>課表版本<\/th><th>原訂那節<\/th><th>改訂那節<\/th>/);
  assert.match(out, /舊版/);
  assert.match(out, /單據寫「體育」/);
});

test('四種處理都在：修正後調課、只調這一筆、換一版比對、不調課', () => {
  const s = setup();
  const out = s.out();
  // 設計稿 P06：科目不符時主按鈕直接寫「改成○○再調課…」
  assert.match(out, /data-action="move-fix"[^>]*>(修正後調課…|改成[^<]+再調課…)/);
  assert.match(out, /data-action="move-confirm-one"[^>]*>這筆照單調課/);
  assert.match(out, /data-action="move-cancel"[^>]*>這筆不調課/);
  assert.match(out, /class="pend-why">[^<]+。/);
});
