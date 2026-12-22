// 由實作畫面產生「檢核結果」模擬頁：docs/design/mockups/檢核結果.html（範例資料，全部虛構）。
// 用法：node scripts/build-overview-mockup.mjs
import fs from 'node:fs';
import { demoData } from '../app/demo.js';
import { compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { overviewView } from '../app/views/overview.js';

const css = fs.readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
const d = demoData();
const cls = d.classes[0];
const result = compute(d, cls, 1);
const view = classView(d, cls);
const render = (ui) => String(overviewView({ data: d, rev: 1, ui: { ...freshUi(), ...ui } }, view, result));

const page = (body) => `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div id="app">${body}</div></body></html>`;
const frame = (title, note, w, h, body) => `<section class="frame"><h2>${title}</h2><p class="note-line">${note}</p><iframe title="${title}" width="${w}" height="${h}" srcdoc="${page(body).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe></section>`;

const out = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>檢核結果・0 學分檢核模擬頁</title>
<meta name="claude:search" content="檢核結果頁（表格優先）的模擬頁：資料狀態一條、三格摘要、全班矩陣；手機是學生清單。所有班級、姓名與數字都是虛構的。">
<style>
body{margin:0;padding:24px;background:#EEF0F3;font-family:"Noto Sans TC","Microsoft JhengHei","PingFang TC",system-ui,sans-serif;color:#1E2430}
h1{font-size:24px;margin:0 0 8px}.lead{max-width:880px;line-height:24px;margin:0 0 24px}
.frame{margin:0 0 40px}.frame h2{font-size:18px;margin:0}.note-line{margin:4px 0 12px;font-size:13px;color:#3A4250}
iframe{display:block;border:1px solid #C9CED5;border-radius:12px;background:#fff;max-width:100%}
</style>
</head>
<body>
<h1>檢核結果（模擬頁）</h1>
<p class="lead">由實作畫面以範例資料產生，全部虛構；不含頂部兩列。畫面是靜態快照；實際可操作的版本在 app 的「試用範例資料」。設計規範見 docs/design/DESIGN.md §5〈檢核結果〉。</p>
${frame('桌機・全班矩陣', '資料狀態一條、三格摘要、矩陣；正式判定的格子只寫缺課節數。', 1280, 1130, render({}))}
${frame('桌機・三種並列', '格子兩行：三種算法的缺課節數與還能缺幾節。', 1280, 1430, render({ mode: 'all' }))}
${frame('手機 390・學生清單', '有警示的學生一人一張卡，條上的直線是 1/3；下方固定「更多」與下載。', 390, 1100, render({}))}
${frame('手機 390・矩陣', '切到矩陣時姓名欄固定在左側，左右滑看各科。', 390, 1500, render({ mobileView: 'matrix', ovFilters: true }))}
</body>
</html>
`;
fs.writeFileSync(new URL('../docs/design/mockups/檢核結果.html', import.meta.url), out);
console.log('已產生 docs/design/mockups/檢核結果.html', out.length);
