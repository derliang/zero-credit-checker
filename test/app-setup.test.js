// 換資料來源前的未存修改確認（#64）（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unsavedCount, needsSwitchConfirm } from '../app/storage.js';
import { setupView } from '../app/views/setup.js';
import { emptyData } from '../app/model.js';

test('未存的修改：手動模式看未下載數、資料夾模式看還沒寫入、範例模式不算', () => {
  assert.equal(unsavedCount({ mode: 'manual', manualDirty: 3 }), 3);
  assert.equal(unsavedCount({ mode: 'manual', manualDirty: 0 }), 0);
  assert.equal(unsavedCount({ mode: 'folder', saver: { dirty: true } }), 1);
  assert.equal(unsavedCount({ mode: 'folder', saver: { dirty: false } }), 0);
  assert.equal(unsavedCount({ mode: 'demo', manualDirty: 5 }), 0);
  assert.equal(unsavedCount({ mode: null }), 0);
});

test('有未存的修改時換資料來源要再按一次：同一個動作第二次才放行', () => {
  const app = { mode: 'manual', manualDirty: 1, ui: {} };
  assert.equal(needsSwitchConfirm(app, 'manual-new'), true);
  app.ui.confirmSource = 'manual-new';
  assert.equal(needsSwitchConfirm(app, 'manual-new'), false);
  assert.equal(needsSwitchConfirm(app, 'demo'), true);   // 換成別的動作要重新確認
  assert.equal(needsSwitchConfirm({ mode: 'manual', manualDirty: 0, ui: {} }, 'demo'), false);
});

test('第一次準備頁：有未存的修改時提醒並提供下載，按過一次的按鈕改成「再按一次確定」，開檔要先按一次', () => {
  const app = { data: emptyData(), mode: 'manual', manualDirty: 2, ui: {} };
  let out = String(setupView(app, { folderAccess: false }));
  assert.match(out, /目前的資料有 2 項修改還沒下載/);
  assert.match(out, /data-action="manual-download"/);
  assert.doesNotMatch(out, /data-action="manual-open"/);   // 選檔欄先藏起來
  assert.match(out, /data-action="confirm-source" data-value="manual-open"/);
  assert.doesNotMatch(out, /再按一次/);
  app.ui.confirmSource = 'manual-new';
  out = String(setupView(app, { folderAccess: false }));
  assert.match(out, /再按一次確定開始建立（從空白）（未下載的修改會遺失）/);
  app.ui.confirmSource = 'manual-open';
  out = String(setupView(app, { folderAccess: false }));
  assert.match(out, /data-action="manual-open"/);
  assert.match(out, /再按一次選擇資料檔/);
  // 沒有未存的修改：照常顯示
  out = String(setupView({ data: emptyData(), mode: 'manual', manualDirty: 0, ui: {} }, { folderAccess: false }));
  assert.doesNotMatch(out, /還沒下載|再按一次|confirm-source/);
  assert.match(out, /data-action="manual-open"/);
  out = String(setupView({ data: null, mode: null, ui: {} }, { folderAccess: true }));
  assert.match(out, /data-action="pick-folder"/);
});
