// 防誤放真實資料：repo 是公開的，只收程式、文件與虛構範例。
// .gitignore 擋得住一般的 git add，擋不住 git add -f、改副檔名或貼上大檔；這裡再檢查一次已被 git 追蹤的檔案。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BYTES = 500 * 1024;
const EXT = new Set(['js', 'mjs', 'css', 'html', 'md', 'py', 'yml']);
const NO_EXT = new Set(['.gitignore', '.gitattributes', '.nojekyll', 'LICENSE', '.githooks/pre-push']);
/** 存檔與備份就是 .json，所以只收這幾個 */
const JSON_OK = [/^package\.json$/, /^version\.json$/, /^\.ci\/scopes\.json$/, /^samples\/.+\.json$/];

/** 不該出現在 repo 的檔案回傳原因；可以就回傳 null */
export function whyNotAllowed(path, bytes) {
  const name = path.split('/').at(-1);
  const ext = /[^.]\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? '';
  if (!ext) { if (!NO_EXT.has(path)) return '沒有副檔名，也不在允許的清單'; }
  else if (ext === 'json') { if (!JSON_OK.some((re) => re.test(path))) return '.json 可能是真實存檔，只收 package.json、version.json、.ci/scopes.json 與 samples/'; }
  else if (!EXT.has(ext)) return `不收 .${ext} 檔`;
  if (bytes > MAX_BYTES) return `檔案 ${Math.round(bytes / 1024)} KB，超過 ${MAX_BYTES / 1024} KB`;
  return null;
}

test('判斷規則：真實資料常見的格式與大檔都擋下', () => {
  for (const f of ['課表.docx', '缺曠.xls', 'docs/名單.xlsx', 'docs/截圖.png', '行事曆.ics', '調課單.PDF', '0學分資料.json', 'docs/資料.json', 'samples/a.csv', '名單', 'docs/照片.jpg', 'a.zip']) {
    assert.ok(whyNotAllowed(f, 10), f);
  }
  for (const f of ['app/main.js', 'docs/a.b.md', 'package.json', 'version.json', '.ci/scopes.json', 'samples/範例.json', '.gitignore', 'LICENSE', '.githooks/pre-push']) {
    assert.equal(whyNotAllowed(f, 10), null, f);
  }
  assert.match(whyNotAllowed('docs/a.md', MAX_BYTES + 1), /超過 500 KB/);
});

test('已追蹤的檔案只有程式、文件與虛構範例，而且沒有大檔', (t) => {
  // hook 裡執行時 git 會帶入 GIT_DIR 等變數，先清掉，才會查到這個資料夾自己的 repo
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  let out;
  try { out = execFileSync('git', ['ls-files', '-z'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { t.skip('這裡不是 git repo（例如下載的 zip），略過'); return; }
  const files = out.split('\0').filter(Boolean);
  const bad = files.flatMap((f) => {
    const p = join(root, f);
    const why = whyNotAllowed(f, existsSync(p) ? statSync(p).size : 0);
    return why ? [`${f}：${why}`] : [];
  });
  assert.deepEqual(bad, [], `這些檔案不該放進公開的 repo：\n${bad.join('\n')}\n`
    + '如果是真實資料：git rm --cached 檔名，並確認還沒推上 GitHub。\n'
    + '如果確定是程式或虛構範例、需要放行：改 test/repo-files.test.js 開頭的允許清單，並在 PR 說明原因。');
});
