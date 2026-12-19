// 隱私防線：資料只在本機。網頁不得有對外連線的程式，且 app/index.html 要有禁止外連的 CSP。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
function jsFiles(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? jsFiles(p) : p.endsWith('.js') ? [p] : [];
  });
}
// 註解與字串外的呼叫才算；這裡用簡單的字面比對，寧可誤報（誤報時改寫法或在此註明理由）
const FORBIDDEN = [/\bfetch\s*\(/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\bsendBeacon\b/, /\bEventSource\b/, /\bimportScripts\b/, /\bnew\s+Worker\s*\(/, /\bimport\s*\(\s*['"`]https?:/];

test('app/ 與 src/ 沒有任何對外連線的程式', () => {
  const hits = [];
  for (const f of [...jsFiles(join(root, 'app')), ...jsFiles(join(root, 'src'))]) {
    const text = readFileSync(f, 'utf8');
    for (const re of FORBIDDEN) if (re.test(text)) hits.push(`${f.slice(root.length + 1)}：${re}`);
  }
  assert.deepEqual(hits, []);
});

test('app/ 不引用外部腳本、樣式或字型', () => {
  for (const f of ['app/index.html', 'app/styles.css']) {
    const text = readFileSync(join(root, f), 'utf8');
    assert.ok(!/(src|href)\s*=\s*["']https?:\/\//i.test(text), `${f} 有外部資源`);
    assert.ok(!/url\(\s*["']?https?:/i.test(text) && !/@import\s+(url\()?["']?https?:/i.test(text), `${f} 有外部 CSS 資源`);
  }
});

test('app/index.html 有 CSP：預設全擋、不准對外連線', () => {
  const html = readFileSync(join(root, 'app/index.html'), 'utf8');
  const m = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
  assert.ok(m, '缺 CSP meta');
  const csp = m[1];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /script-src 'self';/);
});
