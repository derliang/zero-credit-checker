// #324：畫面狀態欄位集中定義在 app/ui-state.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { UI_FIELDS, freshUi, resetUi, leaveRoute } from '../app/ui-state.js';

const app = new URL('../app/', import.meta.url);
const files = readdirSync(app, { recursive: true }).map(String).filter((f) => f.endsWith('.js'));

test('app/ 用到的每個畫面狀態欄位都有定義', () => {
  const missing = new Set();
  for (const f of files) {
    const src = readFileSync(new URL(f.replaceAll('\\', '/'), app), 'utf8');
    for (const [, name] of src.matchAll(/\bui\??\.([A-Za-z_]\w*)(?![\w/])/g)) {
      if (name !== 'js' && !Object.hasOwn(UI_FIELDS, name)) missing.add(`${f}: ${name}`);
    }
    // 畫面上 data-key 指定的欄位（ui、ui-toggle 等動作直接寫進 app.ui）
    for (const [, name] of src.matchAll(/data-action="(?:ui|ui-toggle|ui-check|ui-input|cal-filter|pick-format)" data-key="([A-Za-z]\w*)"/g)) {
      if (!Object.hasOwn(UI_FIELDS, name)) missing.add(`${f}: ${name}`);
    }
  }
  assert.deepEqual([...missing], []);
});

test('freshUi：只有有預設值的欄位，物件每次是新的一份', () => {
  const a = freshUi();
  assert.deepEqual(a, {
    mode: 'combined', variant: 'noExclusion', overviewView: 'matrix', onlyAlerts: false, pickMode: 'full', pickWord: true, pickExcel: true,
    pick: null, ttTab: 'actual', ttDate: '', ttTool: '', ttLabel: '', ttSel: '', ttVersion: '', ttVCell: '',
    absDate: '', selAbs: '', showAnomalies: false, ovMatrix: true, imp: {}, impTtFrom: '',
  });
  assert.notEqual(a.imp, freshUi().imp);
});

test('resetUi：只帶過去顯示偏好', () => {
  const out = resetUi({ mobileView: 'x', attDir: -1, pickModeSet: true, calForm: {}, sheetOpen: { a: 1 } });
  assert.equal(out.mobileView, 'x');
  assert.equal(out.attDir, -1);
  assert.equal(out.pickModeSet, true);
  assert.equal('calForm' in out, false);
  assert.equal('sheetOpen' in out, false);
});

test('leaveRoute：換頁清掉上一頁的暫存；進出明細頁保留名單搜尋字', () => {
  const ui = { dashQuery: '甲', armed: 'x', sel: { mv: ['1'] }, mvPick: ['a'], calForm: {}, attWipe: true, setTab: 'rules', variant: 'withExclusion' };
  leaveRoute(ui, { keepList: true });
  assert.equal(ui.dashQuery, '甲');
  assert.deepEqual([ui.armed, ui.sel, ui.mvPick, ui.calForm, ui.attWipe], ['', {}, [], null, false]);
  assert.deepEqual([ui.setTab, ui.variant], ['rules', 'withExclusion']);
  const first = ui.sel;
  leaveRoute(ui);
  assert.equal(ui.dashQuery, '');
  assert.notEqual(ui.sel, first);
});
