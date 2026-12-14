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

test('舊頁面不再雙重跳脫：名稱有 & 與引號時，畫面上只跳脫一次', async () => {
  const { demoData } = await import('../app/demo.js');
  const { compute, classView } = await import('../app/model.js');
  const { studentView } = await import('../app/views/student.js');
  const { subjectView } = await import('../app/views/subject.js');
  const { classesView } = await import('../app/views/classes.js');
  const { settingsView } = await import('../app/views/settings.js');
  const d = demoData();
  const cls = d.classes[0];
  cls.homeroomTeacher = '王&李 "導師"';
  d.settings.schoolName = 'A&B 高中';
  const r = compute(d, cls, 1);
  const st = r.students[0];
  const app = { data: d, ui: { variant: 'noExclusion', mode: 'combined' }, rev: 1 };
  const pages = [
    String(classesView(app)),
    String(settingsView(app, classView(d, cls), r)),
    String(studentView(app, classView(d, cls), r, st.student.id)),
    String(subjectView(app, classView(d, cls), r, st.student.id, st.subjects[0].subject)),
  ];
  for (const p of pages) assert.ok(!/&amp;amp;|&amp;quot;|&amp;lt;/.test(p), p.match(/.{40}&amp;(amp|quot|lt);.{20}/)?.[0]);
  assert.match(pages[0], /王&amp;李 &quot;導師&quot;/);
  assert.match(pages[1], /A&amp;B 高中/);
});
