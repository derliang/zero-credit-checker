// 班級頁「刪除班級」收進頁首「更多」（使用者 2027-01-01）。虛構資料。
import { reset, run, app } from './helpers/action-ctx.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classesView } from '../app/views/classes.js';
import { rosterClick } from '../app/actions/roster.js';

const page = () => String(classesView(app));
const menu = () => page().match(/<details class="more head-more"[\s\S]*?<\/details>/)[0];

test('刪除班級只在「更多」裡；按第一次選單保持打開並要求再按一次', async () => {
  const data = reset();
  data.currentClassId = data.classes[0].id;
  const name = data.classes[0].name;
  assert.equal(page().match(/data-action="class-del"/g).length, 1);
  assert.match(menu(), new RegExp(`data-action="class-del">[\\s\\S]*?刪除班級「${name}」`));
  assert.doesNotMatch(menu(), /<details class="more head-more" open/);

  const n = data.classes.length;
  await run(rosterClick, 'class-del');
  assert.equal(app.data.classes.length, n, '第一次只是確認');
  assert.match(menu(), /<details class="more head-more" open/);
  assert.match(menu(), /再按一次確定刪除/);

  await run(rosterClick, 'class-del');
  assert.equal(app.data.classes.length, n - 1);
  assert.equal(app.ui.confirmDelClass, '');
});
