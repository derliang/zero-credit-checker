// U9（DESIGN.md §53.4）：資料表的詞表、欄序、操作欄表頭、側欄分欄、差異清單週次。全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui-state.js';
import { overviewView } from '../app/views/overview.js';
import { drawerView } from '../app/views/drawer.js';
import { officialModeOf } from '../src/constants.js';

const views = readdirSync(new URL('../app/views/', import.meta.url)).filter((f) => f.endsWith('.js'))
  .map((f) => [f, readFileSync(new URL(`../app/views/${f}`, import.meta.url), 'utf8')]);

test('表頭與手機欄名用詞表的詞，不用舊稱', () => {
  for (const [name, src] of views) {
    const heads = [...src.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g), ...src.matchAll(/data-label="([^"]*)"/g)].map((m) => m[1]);
    for (const h of heads) assert.doesNotMatch(h, /上不上課|算不算|扣掉幾節|^扣節$|生效期間|生效（發布）日期|來源檔|核對|事＋曠/, `${name}：${h.slice(0, 40)}`);
  }
});

test('畫面上的表格最右欄有表頭（不留空白 th）', () => {
  for (const [name, src] of views) {
    if (name === 'attendance.js') continue;   // attendanceList 已沒有頁面使用
    assert.doesNotMatch(src, /<th( class="no-print")?><\/th><\/tr><\/thead>/, name);
  }
});

const setup = () => {
  const data = demoData();
  const cls = classView(data, data.classes[0]);
  const result = compute(data, data.classes[0], 'u9');
  return { data, cls, result, app: { data, rev: 'u9', ui: { ...freshUi(), ovMatrix: true, ovTable: true } } };
};

test('矩陣欄序：曠課→事假→事曠累計', () => {
  const s = setup();
  const out = String(overviewView(s.app, s.cls, s.result, {}));
  assert.match(out, />曠課<div class="h2">含缺[^<]*<\/div><\/th><th[^>]*>事假<div class="h2">節<\/div><\/th><th[^>]*>事曠累計/);
});

test('明細抽屜的缺曠紀錄：週次｜日期｜節次｜假別｜計入 1/3，同一週只寫一次', () => {
  const s = setup();
  const st = s.result.students[0];
  const subject = [...st.subjects].sort((a, b) => b.modes.broad.noExclusion.numerator - a.modes.broad.noExclusion.numerator)[0].subject;
  const out = String(drawerView({ ...s.app, ui: { ...freshUi(), drawer: { student: st.student.id, subject } } }, s.result, { variant: 'noExclusion', mode: officialModeOf(s.data.settings.officialMode), seatName: (x) => x.name, actions: () => '' }));
  assert.match(out, />週次 [▲▼⇅]<\/button><\/th><th[^>]*><button[^>]*>日期 ▲<\/button><\/th><th[^>]*><button[^>]*>節次 ⇅<\/button><\/th><th[^>]*><button[^>]*>假別 ⇅<\/button><\/th><th scope="col">計入 1\/3<\/th>/);
  const bodies = out.slice(out.indexOf('dr-days')).split('<tbody class="week-group">').slice(1).map((b) => b.split('</tbody>')[0]);
  assert.ok(bodies.length >= 1);
  for (const b of bodies) {
    const rows = (b.match(/<tr /g) ?? []).length;
    assert.equal((b.match(/week-cell/g) ?? []).length, 1);
    assert.match(b, new RegExp(`rowspan="${rows}"`));
  }
});
