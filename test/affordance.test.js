// 可點的東西要看得出可點（DESIGN.md §4〈看得出可點〉）：掃描畫面範本裡的 <button>／<a>，再核對樣式有視覺提示
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { appFiles, appSource } from './helpers/app-source.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = read('app/styles.css');
const main = appSource();
const sources = [...appFiles().map((f) => `app/${f}`), ...readdirSync(new URL('../app/views/', import.meta.url)).map((f) => `app/views/${f}`)];

/** 取出範本裡的開始標籤；${…} 裡的 > 不算標籤結束 */
function openTags(text, name) {
  const out = [];
  const re = new RegExp(`<${name}(?=[\\s>])`, 'g');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let depth = 0, i = m.index;
    for (; i < text.length; i++) {
      if (text[i] === '{' && (depth || text[i - 1] === '$')) depth++;
      else if (text[i] === '}' && depth) depth--;
      else if (text[i] === '>' && !depth) break;
    }
    out.push(text.slice(m.index, i + 1));
  }
  return out;
}
const tags = sources.flatMap((file) => ['button', 'a'].flatMap((name) => openTags(read(file), name).map((tag) => ({ file, name, tag }))));
const attr = (tag, key) => tag.match(new RegExp(`\\s${key}="((?:\\$\\{[^}]*\\}|[^"$])*)`))?.[1] ?? '';
const classesOf = (tag) => attr(tag, 'class').replace(/\$\{[^}]*\}/g, ' ').split(/\s+/).filter(Boolean);

/** 本身看得出可點的樣式 */
const CLICKABLE = ['btn', 'ov-tile', 'tt-card', 'scope-chip', 'cal-chip', 'edit-cell', 'editable', 'cellbtn', 'link', 'dash-link', 'st-link', 'fix-link', 'chip', 'bb', 'cell', 'dh', 'ph', 'rc', 'rs', 'rseat', 'pill',
  'brand', 'ov-group-head', 'hm-fold-head', 'cov-gap', 'cal-day', 'flow-home', 'flow-prev', 'flow-next', 'flow-m-now', 'cap', 'pend-title', 'ov-name', 'ov-bar', 'ov-line', 'rm-x', 'dash-pick', 'dash-stu', 'sline', 'scard-name', 'st', 'sr', 'c', 'mx-head', 'term-btn', 'term-item'];
/** 沒有 class 的按鈕只能是分段切換、分頁籤裡的選項（外框在父層） */
const SEGMENT = ['theme', 'ui', 'drawer', 'ded-set', 'pick-mode', 'scope-set', 'scope-seg', 'scope-tab', 'fx-filter', 'orig-choose', 'home-tab', 'rule'];
/** 只調字的 class，連結仍保有底線 */
const TEXT_ONLY = ['strong', 'small', 'muted', 'st-warn'];

test('每顆按鈕、每個連結都有看得出可點的外觀', () => {
  assert.ok(tags.length > 150, `只掃到 ${tags.length} 個標籤，掃描器壞了`);
  const bad = tags.filter(({ name, tag }) => {
    const cls = classesOf(tag);
    if (cls.some((c) => CLICKABLE.includes(c))) return false;
    if (name === 'a') return !cls.every((c) => TEXT_ONLY.includes(c));
    if (!cls.length && SEGMENT.includes(attr(tag, 'data-action'))) return false;
    return !attr(tag, 'class').startsWith('${');   // class 整個由變數組成（課表格）
  }).map((t) => `${t.file}: ${t.tag.slice(0, 120)}`);
  assert.deepEqual(bad, []);
});

test('名單上的樣式在 CSS 裡真的有框線、底色、底線或 ›', () => {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ sel, body }));
  const cue = /(?:^|;)\s*(?:border(?:-[a-z]+)?:\s*(?!0|none|transparent|radius)\S|box-shadow:|background(?:-color)?:\s*(?!none|transparent)\S|text-decoration:\s*underline|content:\s*'›')/;
  const linkOnly = ['scard-name', 'fix-link'];   // 只用在 <a>，保留預設底線
  for (const name of CLICKABLE) {
    const own = rules.filter((r) => new RegExp(`\\.${name}(?![\\w-])`).test(r.sel));
    if (linkOnly.includes(name)) assert.ok(!own.some((r) => /text-decoration:\s*none/.test(r.body)), `.${name} 拿掉了底線`);
    else assert.ok(own.some((r) => cue.test(r.body)), `.${name} 沒有視覺提示`);
  }
  assert.doesNotMatch(css.match(/\.btn\.ghost \{[^}]*\}/)[0], /border-color:\s*transparent/);
  assert.match(css.match(/button\.pill \{[^}]*\}/)[0], /border:\s*1px solid/);
  assert.match(css.match(/summary:not\(\.btn\) \{[^}]*\}/)[0], /border:\s*1px solid/);
});

test('頂端列：計算設定是圖示＋文字的按鈕，配色切換在最右邊；缺曠儀表板已併入檢核結果，不再有按鈕', () => {
  const top = main.slice(main.indexOf('<div class="top">'), main.indexOf('${flowNav(flow, cur)}'));
  assert.doesNotMatch(main, /href="#\/dashboard"|缺曠儀表板<\/a>/);
  assert.match(top, /class="btn sm top-settings [^>]*>\$\{icon\('gear', 16\)\} 設定<\/a>/);
  assert.match(top, /\$\{themeSwitch\(app\.theme\)\}\n\s*<\/div>/);
});

test('範例模式：頁首最上方一條細線，含「離開範例」（v1.20 設計系統：頁首變薄）', () => {
  const head = main.slice(main.indexOf('<header class="nav no-print">'), main.indexOf('<div class="top">'));
  assert.match(head, /app\.mode === 'demo' \? html`<div class="demo-strip">範例模式：虛構資料，修改不會存檔。<button type="button" class="link" data-action="goto-setup">離開範例<\/button><\/div>`/);
  assert.doesNotMatch(main, /demo-note/);
});

test('版號固定在每一頁的頁尾，含開始頁與沒載入資料時的版權聲明頁', () => {
  assert.match(main, /import \{ appFoot \} from '\.\/foot\.js';/);
  assert.equal(main.split('String(appFoot())').length - 1, 3);
});
