// 直接呼叫動作模組（#324）：假 DOM＋虛構資料，不載入 main.js、不畫畫面。
// 測試檔要「先」匯入本檔，再匯入 app/actions/ 的模組。
import { dom } from './install-dom.js';
import { app, host } from '../../app/state.js';
import { freshUi } from '../../app/ui-state.js';
import { cls } from '../../app/core.js';
import { demoData } from './demo-fixture.js';

export { app, dom, cls };
export const painted = { count: 0 };
host.paint = () => { painted.count++; };

/** 手動存檔模式、一份新的虛構資料 */
export function reset(data = demoData()) {
  Object.assign(app, { data, ui: freshUi(), mode: 'manual', store: null, saver: null, manualDirty: 0, rev: app.rev + 1, unlocked: new Set(), termKey: null, ttUndo: [], lastIssues: null });
  painted.count = 0;
  dom.document.querySelector('#app').innerHTML = '';
  return data;
}

/** 像按了一顆 data-action 的按鈕（或改了一個欄位） */
export function run(map, action, { d = {}, t, e } = {}) {
  const el = t ?? { dataset: d, getAttribute: () => null };
  return map[action]({ a: action, d, t: el, c: cls(), e: e ?? { detail: 1, target: el, preventDefault() {} } });
}

/** 目前 app 裡某班的全校調課 */
export const movesOf = (classKey) => app.data.school.classes[classKey].moves;
