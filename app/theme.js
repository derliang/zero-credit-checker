// 配色（#324）：只記在這台裝置的外觀偏好，不含任何資料
import { app } from './state.js';

const THEME_KEY = 'zcc-theme';

export function readTheme() {
  try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : 'system'; } catch { return 'system'; }
}

export function setTheme(v) {
  app.theme = v;
  if (v === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v;
  try { localStorage.setItem(THEME_KEY, v); } catch { /* 隱私模式不能寫入：這次仍套用 */ }
}
