// 每個網頁與解析模組都要能被當成 ES module 載入（例如 app/main.js 重複宣告，整個網站會停在「載入中」）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const jsFiles = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? jsFiles(p) : p.endsWith('.js') ? [p] : [];
});

test('app/ 與 src/ 的每個檔案語法都正確', () => {
  const broken = [];
  for (const f of [...jsFiles(join(root, 'app')), ...jsFiles(join(root, 'src'))]) {
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); }
    catch (err) { broken.push(`${relative(root, f)}：${String(err.stderr).split('\n').find((l) => /Error/.test(l)) ?? '語法錯誤'}`); }
  }
  assert.deepEqual(broken, []);
});
