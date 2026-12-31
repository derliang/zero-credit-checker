// 版權聲明：LICENSE、README、網頁三處一致；聲明與頁尾不露出姓名以外的帳號、email、網址。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appFoot } from '../app/foot.js';
import { COPYRIGHT_HREF, COPYRIGHT_SECTIONS, copyrightText, copyrightView } from '../app/copyright.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PRIVATE = /derliang|github|https?:|@|\/\//i;
/** 畫面上看得到的字（連結網址不算） */
const visible = (out) => String(out).replace(/<[^>]*>/g, '');

test('LICENSE 就是網頁版權聲明的純文字版', () => {
  assert.equal(read('LICENSE'), copyrightText());
});

test('網頁列出每一節每一條；定案條款都在', () => {
  const page = visible(copyrightView());
  for (const s of COPYRIGHT_SECTIONS) {
    assert.ok(page.includes(s.heading), s.heading);
    for (const line of s.lines) assert.ok(page.includes(line), line);
  }
  for (const must of ['聖功女中開發', '歡迎非商業用途自由使用。', '不得修改原始碼。', '不得作為商業用途。', '依現狀提供，不附任何明示或默示的擔保', '僅供參考，實際成績與學分以學校核定為準']) {
    assert.ok(page.includes(must), must);
  }
});

test('README 的授權段和聲明同一份意思', () => {
  const readme = read('README.md');
  const license = readme.slice(readme.indexOf('## 授權'));
  for (const must of ['聖功女中開發', '非商業用途自由使用', '不得修改原始碼', '商業用途', '依現狀提供', '以學校核定為準', '[LICENSE](LICENSE)']) {
    assert.ok(license.includes(must), must);
  }
});

test('聲明與頁尾文字沒有帳號、email、網址', () => {
  assert.doesNotMatch(copyrightText(), PRIVATE);
  assert.doesNotMatch(String(copyrightView({ home: true })), PRIVATE);
  assert.doesNotMatch(visible(appFoot()), PRIVATE);
});

test('頁尾有站內的版權聲明連結；路由接得到，沒載入資料也能開', () => {
  assert.ok(String(appFoot()).includes(`<a href="${COPYRIGHT_HREF}">版權聲明</a>`));
  const main = read('app/main.js');
  assert.match(main, /if \(!app\.data && r\.name === 'copyright'\)/);
  assert.match(main, /case 'copyright': body = copyrightView\(\); break;/);
  assert.match(main, /KNOWN_ROUTES = \[[^\]]*'copyright'/);
});
