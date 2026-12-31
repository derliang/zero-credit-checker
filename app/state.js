// 整個網頁共用的狀態（#324）：目前資料、存檔方式、畫面狀態。只放資料，不放邏輯。
import { freshUi } from './ui.js';

// 按著 Shift 勾選時連選一段
export const input = { shiftDown: false };
// 整頁重畫由 main.js 接上（動作模組不直接認識畫面，測試可以換成自己的）
export const host = { paint: () => {} };
// 整批勾選中：方塊逐個處理，畫面最後只重畫一次
export const painting = { batch: null };

export const root = globalThis.document?.getElementById('app') ?? null;

export const app = {
  data: null, rev: 0,
  mode: null,              // 'folder' | 'manual' | 'demo'
  store: null, saver: null,
  save: { state: 'idle' }, manualDirty: 0,
  recalled: null,          // 上次的資料夾（待重新允許）
  ui: freshUi(),
  // 第 21 項：學期切換
  terms: [],               // 資料夾裡的學期檔（新的在前）
  termKey: null,           // 範例、手動存檔模式目前的學期（資料夾模式看 store.term）
  demoTerms: null,         // 範例模式：分頁裡的各學期資料 Map
  unlocked: new Set(),     // 這次解除唯讀的舊學期（不存檔，重新打開又唯讀）
  otherTab: false,         // 另一個分頁正在編輯這個資料檔，這裡只能看（#323）
};
