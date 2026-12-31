// 無障礙（#63）：重繪後找回焦點、對話框焦點、aria-current 不被跳脫（虛構資料，用簡單的假元件）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { focusKeyOf, saveFocus, findFocus, focusablesIn, initialFocusIn, tabTarget } from '../app/ui.js';
import { flowNav, stepMenu } from '../app/views/shell.js';
import { flowStatus } from '../app/flow.js';
import { demoData } from './helpers/demo-fixture.js';
import { appFiles } from './helpers/app-source.js';

function el(tagName, { id = '', data = {}, attrs = {}, focusable = true } = {}) {
  const a = { ...attrs };
  return {
    tagName: tagName.toUpperCase(), id, dataset: { ...data }, focusable,
    getAttribute: (n) => (n in a ? a[n] : null), hasAttribute: (n) => n in a, setAttribute: (n, v) => { a[n] = String(v); },
    closest: () => null, classList: { contains: () => false },
  };
}
function box(children, attrs = {}) {
  return {
    ...el('section', { attrs }),
    contains: (x) => children.includes(x),
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
    querySelectorAll(sel) {
      if (sel === '[id]') return children.filter((x) => x.id);
      if (sel === '[autofocus]') return children.filter((x) => x.hasAttribute('autofocus'));
      if (/^[a-z]+$/.test(sel)) return children.filter((x) => x.tagName === sel.toUpperCase());
      return children.filter((x) => x.focusable);
    },
  };
}

test('焦點穩定鍵：data-* 屬性相同就是同一個元件；勾選框再看 value；沒有可辨識屬性回傳 null', () => {
  const a = el('input', { data: { action: 'student-field', id: 's2', key: 'seat' } });
  const b = el('input', { data: { key: 'seat', id: 's2', action: 'student-field' } });
  assert.equal(focusKeyOf(a), focusKeyOf(b));
  assert.notEqual(focusKeyOf(a), focusKeyOf(el('input', { data: { action: 'student-field', id: 's2', key: 'name' } })));
  const c1 = el('input', { attrs: { name: 'absPeriod', type: 'checkbox', value: '1' } });
  const c2 = el('input', { attrs: { name: 'absPeriod', type: 'checkbox', value: '2' } });
  assert.notEqual(focusKeyOf(c1), focusKeyOf(c2));
  assert.equal(focusKeyOf(el('input', { id: 'cal-date' })), '#cal-date');
  assert.equal(focusKeyOf(el('a')), null);
});

test('重繪後找回焦點：依鍵與第幾個找回新畫面上的同一個元件', () => {
  const mk = () => [
    el('button', { data: { action: 'ui', key: 'mode', value: 'combined' } }),
    el('button', { data: { action: 'ui', key: 'mode', value: 'loose' } }),
    el('button', { data: { action: 'print' } }),
    el('button', { data: { action: 'print' } }),
  ];
  const before = mk(), after = mk();
  const s1 = saveFocus(box(before), before[1]);
  assert.equal(findFocus(box(after), s1), after[1]);
  const s2 = saveFocus(box(before), before[3]);   // 同鍵的第 2 個
  assert.equal(findFocus(box(after), s2), after[3]);
  assert.equal(findFocus(box(after.slice(0, 2)), s2), null);   // 元件已不在畫面上
  assert.equal(saveFocus(box(before), el('button', { data: { action: 'x' } })), null);   // 不在範圍內
});

test('對話框打開時聚焦第一個欄位；沒有欄位時聚焦標題（補上 tabindex）', () => {
  const title = el('h2', { id: 'imp-title', focusable: false });
  const close = el('button', { data: { action: 'import-clear' } });
  const date = el('input', { id: 'cal-date' });
  assert.equal(initialFocusIn(box([title, close, date], { 'aria-labelledby': 'imp-title' })), date);
  const dlg = box([title, close], { 'aria-labelledby': 'imp-title' });
  assert.equal(initialFocusIn(dlg), title);
  assert.equal(title.getAttribute('tabindex'), '-1');
  assert.deepEqual(focusablesIn(dlg), [close]);
});

test('Tab 在對話框裡循環：最後一個再按 Tab 回到第一個，第一個按 Shift+Tab 到最後一個', () => {
  const [a, b, c] = [el('input'), el('button'), el('button')];
  const title = el('h2');
  const outside = el('button');
  const list = [a, b, c];
  const inside = (x) => [title, ...list].includes(x);
  assert.equal(tabTarget(list, c, false, inside), a);
  assert.equal(tabTarget(list, a, true, inside), c);
  assert.equal(tabTarget(list, b, false, inside), null);   // 中間照瀏覽器預設
  assert.equal(tabTarget(list, outside, false, inside), a);   // 焦點跑到外面：拉回來
  assert.equal(tabTarget(list, title, true, inside), c);      // 標題按 Shift+Tab 不會跑出去
  assert.equal(tabTarget(list, title, false, inside), null);
});

test('aria-current 不被跳脫：流程導覽與手機步驟選單寫成 aria-current="page"', () => {
  const flow = flowStatus(demoData());
  for (const out of [String(flowNav(flow, 'leave')), String(stepMenu(flow, 'leave'))]) {
    assert.ok(!out.includes('&quot;page&quot;'), out);
    assert.equal(out.match(/aria-current="page"/g)?.length, 1);
  }
});

test('樣板裡沒有把「屬性="值"」整段放進 ${} 的寫法（會被跳脫成 &quot;）', () => {
  const app = new URL('../app/', import.meta.url);
  const files = [...appFiles(), ...readdirSync(new URL('views/', app)).map((f) => `views/${f}`)];
  for (const f of files) {
    const src = readFileSync(new URL(f, app), 'utf8');
    const bad = src.match(/\$\{[^}`]*\?\s*'[a-z-]+="[^']*'/g);
    assert.equal(bad, null, `${f}: ${bad}`);
  }
});
