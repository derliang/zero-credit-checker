// #325 載入失敗時換掉「載入中…」
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (f) => readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8');
const UA = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.1.2';

function boot({ modules = true } = {}) {
  const last = { textContent: '' };
  const box = { innerHTML: '載入中…', firstChild: { lastChild: last } };
  const on = {};
  let timer = null;
  const window = {
    addEventListener: (t, f) => { on[t] = f; },
    removeEventListener: (t) => { delete on[t]; },
  };
  vm.runInNewContext(read('boot.js'), {
    window,
    navigator: { userAgent: UA },
    document: { getElementById: () => box, createElement: () => (modules ? { noModule: false } : {}) },
    setTimeout: (f, ms) => { timer = { f, ms }; return 1; },
    clearTimeout: () => { timer = null; },
  });
  return { window, box, last, on, timer: () => timer };
}
const failed = (b) => /程式沒有載入成功.*新版 Chrome 或 Edge/.test(b.box.innerHTML);

test('10 秒沒啟動、模組讀不到或丟錯：換成說明並附瀏覽器版本', () => {
  for (const fail of [(b) => b.timer().f(), (b) => b.on.error(), (b) => b.on.unhandledrejection()]) {
    const b = boot();
    assert.equal(b.timer().ms, 10000);
    assert.ok(!failed(b));
    fail(b);
    assert.ok(failed(b));
    assert.match(b.last.textContent, /Edge 140\.0\.1\.2/);
  }
});

test('不支援 module 的瀏覽器立刻顯示說明', () => {
  assert.ok(failed(boot({ modules: false })));
});

test('啟動後清掉計時器與監聽，之後的錯誤不蓋掉畫面', () => {
  const b = boot();
  const { error } = b.on;
  b.window.zccBooted();
  assert.equal(b.timer(), null);
  assert.deepEqual(Object.keys(b.on), []);
  error();
  assert.ok(!failed(b));
});

test('index.html 先載入 boot.js，main.js 畫完第一個畫面才回報啟動；boot.js 不用新語法', () => {
  const html = read('index.html');
  assert.ok(html.indexOf('<script src="boot.js">') > 0 && html.indexOf('<script src="boot.js">') < html.indexOf('src="main.js"'));
  assert.match(read('main.js'), /\n  render\(\);\r?\n  window\.zccBooted\?\.\(\);/);
  assert.doesNotMatch(read('boot.js').replace(/\/\/.*$/gm, ''), /=>|\b(const|let)\b|`|\?\./);
});
