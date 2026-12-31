// main.js 拆成多個模組後（#324），檢查原始碼寫法的測試改讀「網頁介面的入口與動作」全部這些檔
import { readFileSync, readdirSync, existsSync } from 'node:fs';

const app = new URL('../../app/', import.meta.url);
const SPLIT = ['main.js', 'state.js', 'core.js', 'render.js', 'nav.js', 'route.js', 'feedback.js', 'focus.js', 'pickboxes.js', 'session.js', 'theme.js'];

/** 相對於 app/ 的檔名 */
export function appFiles() {
  const actions = existsSync(new URL('actions/', app)) ? readdirSync(new URL('actions/', app)).sort().map((f) => `actions/${f}`) : [];
  return [...SPLIT.filter((f) => existsSync(new URL(f, app))), ...actions];
}

export const appSource = () => appFiles().map((f) => readFileSync(new URL(f, app), 'utf8').replace(/\r/g, '')).join('\n');
