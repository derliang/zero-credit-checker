// 範本字串 html``：跳脫與屬性裡的布林值
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { html } from '../app/ui.js';

test('html``：屬性值裡的布林值寫成 true／false，其他地方的 false 不輸出；值一律跳脫', () => {
  const on = false;
  assert.equal(String(html`<button aria-pressed="${on}">a</button>`), '<button aria-pressed="false">a</button>');
  assert.equal(String(html`<button aria-pressed="${!on}">a</button>`), '<button aria-pressed="true">a</button>');
  assert.equal(String(html`<p>${on && html`<b>x</b>`}</p>`), '<p></p>');
  assert.equal(String(html`<p title="${'A&B "x"'}">${'<i>'}</p>`), '<p title="A&amp;B &quot;x&quot;">&lt;i&gt;</p>');
});
