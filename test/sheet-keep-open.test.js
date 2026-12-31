// #256 在「整張調課單與前後課表」取消一筆後，表格保持展開。全部虛構資料。
// main.js 的捲動還原（keepSheetPlace）測試不執行，需開瀏覽器驗。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { computeAll, trackedClasses } from '../app/model.js';
import { movesView } from '../app/views/moves.js';
import { freshUi } from '../app/ui.js';

const setup = () => {
  const data = demoData();
  const app = { data, rev: 1, ui: { ...freshUi(), cross: true } };
  const view = () => {
    app.rev += 1;
    const members = trackedClasses(data);
    const all = computeAll(data, app.rev, members);
    const pseudo = { id: '__all__', name: '全校', members, timetableVersions: [] };
    return String(movesView(app, pseudo, null, { cross: true, members, all, pseudo }));
  };
  return { data, app, view };
};
const foldOf = (out) => out.match(/<details class="small sheet-fold" [^>]*>/)?.[0];
const attr = (tag, name) => tag.match(new RegExp(`data-${name}="([^"]*)"`))[1];

test('#256 開合狀態以班級＋單號記住，重畫後照舊', () => {
  const { app, view } = setup();
  const before = foldOf(view());
  assert.ok(before && !/ open>/.test(before), before);
  app.ui.sheetOpen = { [attr(before, 'sheet')]: true };
  assert.match(foldOf(view()), / open>/);
});

test('#256 取消後那張單沒有要處理的事：原位置留著展開的表格', () => {
  const { data, app, view } = setup();
  const tag = foldOf(view());
  const ids = attr(tag, 'ids').split(',');
  app.ui.sheetPin = { classId: attr(tag, 'class'), ids, at: 0 };
  // 那張單全部取消（不再待確認）→ 清單沒有這件了
  for (const c of Object.values(data.school.classes)) {
    c.moves = c.moves.map((m) => (m.sheetId === c.moves.find((x) => ids.includes(x.id))?.sheetId ? { ...m, pending: false, cancelled: true } : m));
  }
  const out = view();
  assert.match(out, /<li class="mv-issue open mv-resting">/);
  assert.match(out, /這張單目前沒有要處理的事/);
  assert.match(foldOf(out), / open>/);
  assert.match(out, /data-action="sheet-pin-close"/);
  assert.match(out, /恢復這[筆組]/);
  assert.match(out, /待處理的調課單問題 <span class="small muted">（0 件）/);
  // 收起後整張卡消失
  app.ui.sheetPin = null;
  assert.doesNotMatch(view(), /id="mv-issues"/);
});

test('#256 那張單還有要處理的事：停在那一件，不多一格', () => {
  const { app, view } = setup();
  const tag = foldOf(view());
  app.ui.sheetPin = { classId: attr(tag, 'class'), ids: attr(tag, 'ids').split(','), at: 0 };
  app.ui.mvKind = 'conflict';   // 就算篩選的類型對不上，正在處理的那件也不能被藏起來
  const out = view();
  assert.doesNotMatch(out, /mv-resting/);
  assert.match(foldOf(out), / open>/);
});
