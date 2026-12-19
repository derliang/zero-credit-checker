// 由實作畫面產生「週課表補登」模擬頁：docs/design/mockups/週課表補登.html（範例資料，全部虛構）。
// 用法：node scripts/build-roll-mockup.mjs
import fs from 'node:fs';
import { demoData } from '../app/demo.js';
import { compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { rollView } from '../app/views/roll.js';

const css = fs.readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
const d = demoData();
const cls = d.classes[0];
let n = 0;
const ev = (o) => ({ id: `m${++n}`, batch: `b${o.batch ?? n}`, at: '2026-11-24T09:30:00Z', ...o });
cls.rollEdits = [
  ev({ studentId: 's1', date: '2026-11-24', period: 3, code: '曠', reason: '家長電話：早上沒到校', batch: 1 }),
  ...[1, 2, 3, 4, 5, 6, 7].map((p) => ev({ studentId: 's1', date: '2026-11-26', period: p, code: '病', reason: '病假（整天）', batch: 2 })),
  ev({ studentId: 's2', date: '2026-11-24', period: 3, code: '曠', batch: 3 }),
  ev({ studentId: 's4', date: '2026-11-24', period: 3, code: '遲', batch: 4 }),
];
const result = compute(d, cls, 1);
const view = classView(d, cls);
const render = (ui) => String(rollView({ data: d, ui: { ...freshUi(), rollDate: '2026-11-24', rollSid: 's1', rollBrush: '曠', ...ui } }, view, result));

const page = (body) => `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div id="app">${body}</div></body></html>`;
const frame = (title, note, w, h, body) => `<section class="frame"><h2>${title}</h2><p class="note-line">${note}</p><iframe title="${title}" width="${w}" height="${h}" srcdoc="${page(body).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe></section>`;

const out = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>週課表補登・0 學分檢核模擬頁</title>
<meta name="claude:search" content="週課表出缺補登的定案模擬頁：以學生為主（選筆刷、點或拖曳刷格）、以節為主（全班座號大按鈕、輸入座號）、手機版。所有班級、姓名與數字都是虛構的。">
<style>
body{margin:0;padding:24px;background:#EEF0F3;font-family:"Noto Sans TC","Microsoft JhengHei","PingFang TC",system-ui,sans-serif;color:#1E2430}
h1{font-size:24px;margin:0 0 8px}.lead{max-width:880px;line-height:24px;margin:0 0 24px}
.frame{margin:0 0 40px}.frame h2{font-size:18px;margin:0}.note-line{margin:4px 0 12px;font-size:13px;color:#3A4250}
iframe{display:block;border:1px solid #C9CED5;border-radius:12px;background:#fff;max-width:100%}
</style>
</head>
<body>
<h1>週課表補登（模擬頁）</h1>
<p class="lead">由實作畫面以範例資料產生，全部虛構。畫面是靜態快照；實際可操作的版本在 app 的「試用範例資料」→ 請假紀錄 → 週課表補登。設計規範見 docs/design/DESIGN.md §5〈週課表補登〉。</p>
${frame('桌機・以學生為主', '左：學生清單（附累計節數與 1/3 門檻預警）；上：筆刷列；課表格上粗框＋「補登」＝和學務處底稿不同。', 1180, 1500, render({}))}
${frame('桌機・以節為主', '點一節課，右邊出現全班座號大按鈕；也可輸入「3 12 25」按 Enter。', 1180, 1280, render({ rollMode: 'period', rollSlot: '2026-11-24#3' }))}
${frame('手機 390・以學生為主', '學生清單收成下拉選單與上下一位；課表五天一次看完，不用橫向捲動。', 390, 2000, render({}))}
</body>
</html>
`;
fs.writeFileSync(new URL('../docs/design/mockups/週課表補登.html', import.meta.url), out);
console.log('已產生 docs/design/mockups/週課表補登.html', out.length);
