// 版權聲明：LICENSE、README、網頁三處一致；聲明與頁尾不露出姓名以外的帳號、email、網址。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appFoot } from '../app/foot.js';
import { COPYRIGHT_HREF, COPYRIGHT_SECTIONS, copyrightText, copyrightView } from '../app/copyright.js';
import { appSource } from './helpers/app-source.js';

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
  for (const must of ['本程式是替聖功女中量身打造的工具', '歡迎非商業用途自由使用本網站。', '不得修改原始碼。', '不得作為商業用途。', '不得另外架設網站，也不得自行複製或散布本程式。', '本程式只能透過本網站使用。', '同意自行承擔一切風險', '除法律另有強制規定外，開發者不負賠償責任', '依現狀提供，不附任何明示或默示的擔保', '僅供參考，實際成績與學分以學校核定為準']) {
    assert.ok(page.includes(must), must);
  }
});

test('README 的授權段和聲明同一份意思', () => {
  const readme = read('README.md');
  const license = readme.slice(readme.indexOf('## 授權'));
  for (const must of ['本程式是替聖功女中量身打造的工具', '非商業用途自由使用', '不得修改原始碼', '商業用途', '不得另外架設網站', '不得自行複製或散布', '開發者不負賠償責任', '依現狀提供', '以學校核定為準', '[LICENSE](LICENSE)']) {
    assert.ok(license.includes(must), must);
  }
});

test('舊的署名寫法沒有留在四處', () => {
  for (const out of [read('LICENSE'), read('README.md'), String(copyrightView()), String(appFoot())]) assert.doesNotMatch(out, /聖功女中開發/);
});

test('聲明與頁尾文字沒有帳號、email、網址', () => {
  assert.doesNotMatch(copyrightText(), PRIVATE);
  assert.doesNotMatch(String(copyrightView({ home: true })), PRIVATE);
  assert.doesNotMatch(visible(appFoot()), PRIVATE);
});

test('頁尾有站內的版權聲明連結；路由接得到，沒載入資料也能開', () => {
  assert.ok(String(appFoot()).includes(`<a href="${COPYRIGHT_HREF}">版權聲明</a>`));
  const main = appSource();
  assert.match(main, /if \(!app\.data && r\.name === 'copyright'\)/);
  assert.match(main, /case 'copyright': body = copyrightView\(\); break;/);
  assert.match(main, /KNOWN_ROUTES = \[[^\]]*'copyright'/);
});
