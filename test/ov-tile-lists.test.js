// #259 三張數字卡點下去一定看得到名單或原因。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, classView } from '../app/model.js';
import { overviewView } from '../app/views/overview.js';
import { freshUi } from '../app/ui.js';

const setup = () => {
  const data = demoData();
  const cls = data.classes.find((c) => c.id === data.currentClassId);
  const result = compute(data, cls, 1);
  const view = () => String(overviewView({ data, rev: 1, ui: freshUi() }, classView(data, cls), result));
  return { data, cls, result, view };
};
/** 把所有科目的判定改成同一級 */
const setAll = (result, pick) => {
  for (const st of result.students) for (const sr of st.subjects) {
    const level = pick(st, sr);
    const reached = level === 'reached';
    sr.hold = [];
    for (const v of Object.values(sr.verdict)) v.status = reached ? 'reached' : 'safe';
    for (const m of Object.values(sr.modes)) for (const r of Object.values(m)) Object.assign(r, { reached, level });
  }
};
/** 名單卡那一段（到下一張卡為止） */
const part = (out, id) => out.slice(out.indexOf(`id="${id}"`), out.indexOf('<section class="card', out.indexOf(`id="${id}"`) + 1));
const targets = (out) => [...out.matchAll(/class="ov-tile [a-z]+" data-action="goto-reasons" data-v="([a-z-]+)"/g)].map((m) => m[1]);

test('#259 三張卡各跳到自己那一段，人數是 0 也在', () => {
  const { result, view } = setup();
  setAll(result, () => 'safe');
  const out = view();
  assert.deepEqual(targets(out), ['ov-reached', 'ov-near', 'ov-remind']);
  for (const id of targets(out)) assert.equal(out.split(`id="${id}"`).length, 2, id);
  assert.match(part(out, 'ov-reached'), /目前沒有人達 1\/3。/);
  assert.match(part(out, 'ov-near'), /目前沒有人要預警。/);
  assert.match(part(out, 'ov-remind'), /目前沒有人只達提醒。/);
});

test('#259 預警只剩已達的人：寫明並列出名單', () => {
  const { result, view } = setup();
  const [first] = result.students;
  setAll(result, (st, sr) => (st !== first ? 'safe' : sr === st.subjects[0] ? 'reached' : sr === st.subjects[1] ? 'near' : sr === st.subjects[2] ? 'remind' : 'safe'));
  const out = view();
  assert.match(out, /class="ov-tile warn"[^>]*><span>[^<]*<\/span><b><span>0 人<\/span>/);
  assert.match(part(out, 'ov-near'), /沒有其他人要預警；已達 1\/3 的人另有科目要預警，列在下面。[\s\S]*已達的人，另有這些科要預警[\s\S]*看明細/);
  assert.match(part(out, 'ov-remind'), /有科目達提醒的人已列在已達或預警名單。/);
});

test('#259 有科目暫停判定時，空名單寫明那些不在名單裡', () => {
  const { result, view } = setup();
  setAll(result, () => 'safe');
  result.students[0].subjects[0].hold = [{ kind: 'x', message: '測試用暫停' }];
  const out = view();
  for (const id of ['ov-near', 'ov-remind']) assert.match(part(out, id), /（1 科暫停判定，不列在名單裡）/);
});

test('抽屜清單的焦點框畫在留白裡，不壓到座號', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  const box = css.match(/\.drawer > \.exc-scroll \{ flex:[^}]*\}/)[0];
  assert.match(box, /margin-inline: calc\(-1 \* var\(--sp-sm\)\); padding-inline: var\(--sp-sm\)/);
  const sm = Number(css.match(/--sp-sm: (\d+)px/)[1]);
  const inset = -Number(css.match(/\.exc-scroll:focus-visible \{ outline-offset: (-\d+)px/)[1]);
  assert.ok(sm > inset, `留白 ${sm}px 要大於焦點框內縮 ${inset}px`);
});

test('#307 三欄和三張數字卡同順序、同名稱；曠課達提示節數移到三欄下方', () => {
  const out = setup().view();
  const tiles = [...out.matchAll(/class="ov-tile [a-z]+"[^>]*><span>([^<]+)<\/span>/g)].map((m) => m[1]);
  const heads = [...out.matchAll(/class="card ov-card ov-(?:reached|near|remind-col)[^"]*"[^>]*>\s*<div class="card-head"><h2>([^<]+)<\/h2>/g)].map((m) => m[1]);
  assert.deepEqual(heads, tiles);
  assert.ok(out.indexOf('ov-card ov-absent') > out.indexOf('</section></div>', out.indexOf('class="ov-cards"')));
});

test('#307 一欄超過 10 人先列前 10 人，按「看全部」列全部', () => {
  const { data, cls, result } = setup();
  setAll(result, () => 'reached');
  const app = { data, rev: 1, ui: freshUi() };
  const n = result.students.length;
  assert.ok(n > 10);
  const out = part(String(overviewView(app, classView(data, cls), result)), 'ov-reached');
  assert.equal(out.split('ov-person ov-extra').length - 1, n - 10);
  assert.match(out, new RegExp(`data-action="ov-all" data-v="ov-reached"[^>]*>看全部 ${n} 人<`));
  app.ui.ovAll = { 'ov-reached': true };
  assert.doesNotMatch(part(String(overviewView(app, classView(data, cls), result)), 'ov-reached'), /ov-extra/);
});
