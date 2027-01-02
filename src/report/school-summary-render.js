// 全校總表的兩種輸出：Word（.docx）與列印版面（瀏覽器另存 PDF）。內容都來自 buildSchoolSummary 的區塊，這裡只管版型。
// 版型照定案稿 docs/design/mockups/全校總表報表.html：欄寬以 px 寫（內容寬 698px），Word 換成 twips（1px＝15）。

import { buildDocx, para, table, pageFooter } from './docx-writer.js';
import { SZ, PAGE, PT } from './theme.js';
import { INK, MUTE, LINE, HEAD, NOTE_BG, WHITE, SCHOOL, HEAT, LEAVE_BAR } from './palette.js';
import { esc } from './xlsx-writer.js';

const TW = 15;
const PAGE_W = 11906 - PAGE.denseMargin * 2;
const BAR_FILL = [SCHOOL.reached, SCHOOL.barNear, SCHOOL.barRemind];
const NONE = { val: 'nil' };
const NO_BORDERS = { top: NONE, left: NONE, bottom: NONE, right: NONE };
const around = (b) => ({ top: b, left: b, bottom: b, right: b });

// ---------- Word ----------
/** 級別小方塊：已達實心、預警淺底實線框、提醒虛線框；onDark 是印在已達實心底上時反白 */
function symRun(level, onDark, tight) {
  const pad = tight ? '' : ' ';
  const base = { text: `${pad}${{ reached: '✕', near: '!', remind: '△' }[level]}${pad}`, b: true, sz: SZ.note };
  if (level === 'reached') return onDark ? { ...base, color: SCHOOL.reached, shade: WHITE } : { ...base, color: WHITE, shade: SCHOOL.reached };
  if (level === 'near') return { ...base, color: INK, shade: SCHOOL.nearBg, bdr: { color: SCHOOL.nearLine } };
  return { ...base, color: INK, bdr: { val: 'dashed', color: SCHOOL.nearLine } };
}
/** 片段陣列 → run 陣列；小方塊後面空一點 */
function runs(parts, o = {}) {
  return parts.flatMap((p) => {
    if (typeof p === 'string') return [{ text: p, ...o }];
    if (p.s) return [symRun(p.s, o.onDark, o.tight), { text: ' ', sz: o.sz }];
    return [{ ...o, text: p.t, ...(p.b ? { b: true } : {}), ...(p.small ? { b: false, sz: SZ.note } : {}), ...(p.box ? { b: true, sz: SZ.note, bdr: { color: INK } } : {}) }];
  }).map(({ onDark, tight, ...r }) => r);
}
const P = (content, o = {}) => para(content, { after: 0, before: 0, line: 240, ...o });
const gapPara = (after = 120) => `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="${after}" w:lineRule="exact"/></w:pPr></w:p>`;

/** 儲存格裡的分段長條（巢狀表格）；label 是長條右邊的合計數 */
function barTable(bar, cellWidth) {
  const scale = (bar.width * TW) / bar.max;
  const segs = bar.segments.map((n, i) => ({ w: Math.round(n * scale), fill: bar.fill ?? BAR_FILL[i] })).filter((x) => x.w > 0);
  const labelW = bar.label != null ? (bar.fill ? 900 : 560) : 0;
  const used = segs.reduce((a, x) => a + x.w, 0);
  const rest = Math.max(0, cellWidth - 160 - used - labelW);
  if (!segs.length && bar.label == null) return P('');
  const tiny = `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>`;
  const cells = [
    ...segs.map((x) => ({ paras: [tiny], fill: x.fill, borders: NO_BORDERS })),
    ...(labelW ? [{ paras: [P([{ text: ` ${bar.label}`, b: true, sz: SZ.dense }])], borders: NO_BORDERS }] : []),
    ...(rest ? [{ paras: [tiny], borders: NO_BORDERS }] : []),
  ];
  const widths = [...segs.map((x) => x.w), ...(labelW ? [labelW] : []), ...(rest ? [rest] : [])];
  return table([cells], widths, { noBorders: true, padV: 0, padH: 0, rowHeight: labelW ? 280 : 150, rowRule: labelW ? 'atLeast' : 'exact' }) + tiny;
}

function wordCell(c, width, o = {}) {
  const align = c.align === 'left' ? 'left' : 'center';
  if (c.bar) return { paras: [barTable(c.bar, width)], ...o.cell };
  return {
    paras: c.lines.map((l) => P(runs(l, o.text), { align, keepNext: o.keepNext })),
    ...(c.span ? { span: c.span } : {}),
    ...o.cell,
  };
}

// 跨頁重印的表名要加「（續）」。Word 的重印表頭每一頁一模一樣，欄位也不會逐頁重算，
// 所以表名列固定寫「（續）」，再用一塊和表名同底色、不佔版面的小矩形蓋住第一頁那一個（矩形跟著第一筆資料列，不會重印）。
const TITLE_ROW = 480;   // 表名列、欄名列固定高度（twips），矩形的位置才算得準
const LINE_TWIPS = 320;    // 名單一行字（10pt 正黑體）大約的高度
const HEAD_ROW = 360;
const COVER_W = 48;      // pt
function coverShape(tableWidth, headHeight, color) {
  const top = -((TITLE_ROW + headHeight + 30) / 20) + 3;
  const left = tableWidth / 20 - COVER_W - 5;
  return `<w:r><w:pict><v:rect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" o:allowincell="f" style="position:absolute;margin-left:${left}pt;margin-top:${top}pt;width:${COVER_W}pt;height:15pt;z-index:251660000;mso-position-horizontal-relative:margin;mso-position-vertical-relative:text" fillcolor="#${color}" stroked="f"/></w:pict></w:r>`;
}

function wordTable(b) {
  const widths = b.widths.map((w) => Math.round(w * TW));
  const n = widths.length;
  const total = widths.reduce((a, w) => a + w, 0);
  const rows = [];
  let cover = '';
  if (b.title) {
    const dark = b.level === 'reached';
    const fill = dark ? SCHOOL.reached : b.level === 'near' ? SCHOOL.nearBg : undefined;
    const line = b.level === 'near' ? { sz: 12, color: SCHOOL.nearLine } : b.level === 'remind' ? { val: 'dashed', sz: 12, color: SCHOOL.nearLine } : { sz: 8, color: dark ? SCHOOL.reached : INK };
    const color = dark ? WHITE : INK;
    const heading = P([...runs(b.title, { b: true, sz: SZ.head, color, onDark: dark }), { text: '\t（續）', sz: SZ.note, color }], { keepNext: true, tabRight: total - 250 });
    rows.push([{ paras: [heading], span: n, fill, borders: around(line) }]);
    cover = coverShape(total, b.head ? HEAD_ROW : 0, fill ?? WHITE);
  }
  if (b.head) rows.push(b.head.map((h) => ({ paras: [P(runs([].concat(h), { b: true, sz: SZ.note, tight: true }), { align: 'center', keepNext: true })], fill: HEAD })));
  const headerRows = rows.length;
  for (const row of b.rows) {
    let col = 0;
    rows.push(row.cells.map((c) => {
      const at = col;
      const span = c.span ?? 1;
      col += span;
      const text = { sz: SZ.dense, ...(row.cls === 'nodata' ? { color: MUTE } : {}), ...(row.cls === 'total' ? { b: true } : {}), ...(c.heat >= 4 ? { color: WHITE } : {}) };
      const cell = {
        ...(c.heat ? { fill: HEAT[c.heat - 1] } : {}),
        ...(row.cls === 'nodata' ? { fill: NOTE_BG } : {}),
        ...(row.cls === 'total' ? { borders: { top: { sz: 12, color: INK } } } : {}),
        ...(b.split === at ? { borders: { left: { sz: 12, color: INK } } } : {}),
      };
      return wordCell(c, widths.slice(at, at + span).reduce((a, w) => a + w, 0), { text, cell });
    }));
  }
  if (cover && rows[headerRows]) {
    // 掛在第一格並靠上對齊：段落貼著列頂，矩形位置才準（掛在別格，Word 16 的水平位置會跑掉）
    const row = rows[headerRows];
    const host = row[0];
    // 這一格因此不能置中對齊；同一列有多行時，上面墊半個高度差的空白段落（矩形掛在它上面），班名才不會偏高
    const lines = Math.max(...b.rows[0].cells.map((c) => c.lines?.length ?? 1));
    const push = Math.round(((lines - (b.rows[0].cells[0].lines?.length ?? 1)) * LINE_TWIPS) / 2);
    host.paras = push > 0
      ? [gapPara(push).replace('</w:p>', `${cover}</w:p>`), ...host.paras]
      : [host.paras[0].replace('</w:p>', `${cover}</w:p>`), ...host.paras.slice(1)];
    host.valign = 'top';
  }
  const xml = table(rows, widths, { headerRows, padV: 30, padH: Math.min(...b.widths) < 40 || b.widths.length > 8 ? 30 : 75, borderColor: LINE });
  if (!b.title) return xml;
  // 表名列、欄名列固定高度
  let k = 0;
  return xml.replace(/<w:tblHeader\/><w:cantSplit\/>/g, (m) => `${m}<w:trHeight w:val="${k++ ? HEAD_ROW : TITLE_ROW}" w:hRule="exact"/>`);
}

function wordBlock(b) {
  switch (b.k) {
    case 'header': {
      const lineTop = { top: { sz: 16, color: INK }, left: NONE, bottom: NONE, right: NONE };
      const plain = NO_BORDERS;
      const lineBottom = { top: NONE, left: NONE, bottom: { sz: 4, color: LINE }, right: NONE };
      const rows = b.info.map(([k, v], j) => {
        const borders = j === 0 ? lineTop : j === b.info.length - 1 ? lineBottom : plain;
        return [{ paras: [P([{ text: k, color: MUTE, sz: SZ.dense }])], borders, valign: 'top' }, { paras: [P(runs(v, { sz: SZ.dense }))], borders }];
      });
      return [
        b.school ? P([{ text: b.school, color: MUTE, sz: SZ.note }]) : '',
        P([{ text: b.title, b: true, sz: SZ.title }, { text: `　${b.sub}`, color: MUTE, sz: SZ.body }], { after: 80 }),
        b.trial ? P([{ text: b.trial, b: true, sz: SZ.body }], { box: INK, after: 120 }) : '',
        table(rows, [56 * TW, PAGE_W - 56 * TW], { noBorders: true, padV: 15, padH: 0 }),
        gapPara(180),
      ].join('');
    }
    case 'tiles': {
      const w = 226 * TW;
      const g = (PAGE_W - w * 3) / 2;
      const cells = b.tiles.flatMap((t, j) => {
        const dark = t.level === 'reached';
        const color = dark ? WHITE : INK;
        const line = dark ? { sz: 8, color: SCHOOL.reached } : t.level === 'near' ? { sz: 12, color: SCHOOL.nearLine } : { val: 'dashed', sz: 12, color: SCHOOL.nearLine };
        const tile = {
          paras: [
            P([symRun(t.level, dark), { text: ` ${t.label}`, b: true, sz: SZ.head, color }]),
            P([{ text: t.value, b: true, sz: SZ.figure, color }, { text: ' 人', b: true, sz: SZ.body, color }]),
            P([{ text: t.sub, sz: SZ.dense, color }]),
          ],
          borders: around(line), ...(dark ? { fill: SCHOOL.reached } : t.level === 'near' ? { fill: SCHOOL.nearBg } : {}),
        };
        return j ? [{ content: '', borders: NO_BORDERS }, tile] : [tile];
      });
      return table([cells], [w, g, w, g, w], { noBorders: true, padV: 90, padH: 150 }) + gapPara(120);
    }
    case 'p': return P(runs(b.parts, { sz: SZ.note, color: MUTE }), { after: 80, line: 250 });
    case 'h2': return P([{ text: b.text, b: true, sz: SZ.head }], { keepNext: true, before: 160, after: 60 });
    case 'box': return table([[{ paras: [P([{ text: b.head, b: true, sz: SZ.body }]), ...(b.lines ?? [b.text]).map((t) => P([{ text: t, sz: SZ.dense }]))], borders: around({ sz: 16, color: INK }) }]], [PAGE_W], { noBorders: true, padV: 60, padH: 150 }) + gapPara(120);
    case 'table': return wordTable(b) + gapPara(150);
    case 'break': return '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';
    case 'sign': {
      const w = Math.floor(PAGE_W / b.names.length);
      return gapPara(200) + table([b.names.map((name) => ({ paras: [P([{ text: name, color: MUTE, sz: SZ.dense }], { keepNext: true })], valign: 'top', borders: around({ sz: 4, color: SCHOOL.tileLine }) }))], b.names.map(() => w), { rowHeight: 58 * TW });
    }
    default: throw new Error(`未知的區塊：${b.k}`);
  }
}

export function renderSchoolDocx(model) {
  const note = { color: MUTE, sz: SZ.note };
  return buildDocx({
    body: model.blocks.map(wordBlock),
    header: para([{ ...note, text: `${model.runLeft}\t${model.runRight}` }], { tabRight: PAGE_W, border: LINE, after: 0 }),
    footer: pageFooter(model.footer, PAGE_W),
    titlePg: true,
    margins: { top: PAGE.margin, bottom: PAGE.margin, left: PAGE.denseMargin, right: PAGE.denseMargin },
    title: model.title,
    created: model.generatedAt,
  });
}

// ---------- 列印版面（PDF） ----------
const symHtml = (level) => `<i class="s ${level}">${{ reached: '✕', near: '!', remind: '△' }[level]}</i>`;
const html = (parts) => parts.map((p) => {
  if (typeof p === 'string') return esc(p);
  if (p.s) return symHtml(p.s);
  const t = esc(p.t);
  return p.b ? `<b>${t}</b>` : p.box ? `<em>${t}</em>` : p.small ? `<span>${t}</span>` : t;
}).join('');

function barHtml(bar) {
  const scale = bar.width / bar.max;
  const cls = ['reached', 'near', 'remind'];
  const segs = bar.segments.map((n, i) => (n ? `<i class="${bar.fill ? 'leave' : cls[i]}" style="width:${(n * scale).toFixed(1)}px"></i>` : '')).join('');
  return `${segs ? `<span class="bar">${segs}</span>` : ''}${bar.label != null ? `<span class="sum">${esc(String(bar.label))}</span>` : ''}`;
}
function cellHtml(c, extra = '') {
  const cls = [c.align === 'left' ? 'l' : '', c.wrap ? 'wrap' : '', c.heat ? `heat${c.heat}` : '', extra].filter(Boolean).join(' ');
  const body = c.bar ? barHtml(c.bar) : c.lines.length > 1 ? c.lines.map((l) => `<div>${html(l)}</div>`).join('') : html(c.lines[0] ?? []);
  return `<td${cls ? ` class="${cls}"` : ''}${c.span ? ` colspan="${c.span}"` : ''}>${body}</td>`;
}
function tableHtml(b) {
  const cols = `<colgroup>${b.widths.map((w) => `<col style="width:${w}px">`).join('')}</colgroup>`;
  const title = b.title ? `<tr class="title ${b.level ?? ''}"><th colspan="${b.widths.length}">${html(b.title)}<span class="cont">（續）</span></th></tr>` : '';
  const head = b.head ? `<tr class="cols">${b.head.map((h) => `<th>${html([].concat(h))}</th>`).join('')}</tr>` : '';
  const rows = b.rows.map((row, ri) => {
    let col = 0;
    const cells = row.cells.map((c) => {
      const at = col;
      col += c.span ?? 1;
      let out = cellHtml(c, b.split === at ? 'split' : '');
      // 表格第一列的最後一格往上蓋住表名的「（續）」；換頁重印的表頭沒有這塊，就看得到
      if (ri === 0 && b.title && col === b.widths.length) out = out.replace(/<td([^>]*)>/, `<td$1><i class="hide-cont ${b.level ?? ''}"></i>`);
      return out;
    }).join('');
    return `<tr${row.cls ? ` class="${row.cls}"` : ''}>${cells}</tr>`;
  }).join('');
  return `<table class="t ${b.name}">${cols}${title || head ? `<thead>${title}${head}</thead>` : ''}<tbody>${rows}</tbody></table>`;
}

function blockHtml(b) {
  switch (b.k) {
    case 'header': return `<header class="rh">${b.school ? `<p class="school">${esc(b.school)}</p>` : ''}<h1>${esc(b.title)}<small>${esc(b.sub)}</small></h1>${b.trial ? `<p class="trial">${esc(b.trial)}</p>` : ''}<dl>${b.info.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${html(v)}</dd></div>`).join('')}</dl></header>`;
    case 'tiles': return `<div class="tiles">${b.tiles.map((t) => `<div class="tile ${t.level}"><p>${symHtml(t.level)}${esc(t.label)}</p><b>${esc(t.value)}<span> 人</span></b><p class="sub">${esc(t.sub)}</p></div>`).join('')}</div>`;
    case 'p': return `<p class="${b.style}">${html(b.parts)}</p>`;
    case 'h2': return `<h2>${esc(b.text)}</h2>`;
    case 'box': return `<div class="box"><p class="bh">${esc(b.head)}</p>${(b.lines ?? [b.text]).map((t) => `<p>${esc(t)}</p>`).join('')}</div>`;
    case 'table': return tableHtml(b);
    case 'break': return '<div class="page-break"></div>';
    case 'sign': return `<table class="sign"><tr>${b.names.map((n) => `<td>${esc(n)}</td>`).join('')}</tr></table>`;
    default: throw new Error(`未知的區塊：${b.k}`);
  }
}

/** 列印版面的內容（放進 .school-print 容器） */
const renderSchoolHtml = (model) => model.blocks.map(blockHtml).join('\n');

// 列印版面的樣式。紙上固定黑字白底，不跟網頁的深色模式
const SCHOOL_PRINT_CSS = `
body{margin:0;background:#fff}
.school-print{width:698px;margin:0 auto;background:#fff;color:#${INK};color-scheme:light;font:${PT.dense}pt/1.4 "Microsoft JhengHei","PingFang TC","Noto Sans TC",system-ui,sans-serif;font-variant-numeric:tabular-nums;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.school-print *{box-sizing:border-box}
.school-print .rh .school{margin:0;color:#${MUTE};font-size:${PT.note}pt}
.school-print .rh h1{margin:2px 0 8px;font-size:${PT.title}pt;line-height:1.4;color:#${INK}}
.school-print .rh h1 small{font-size:${PT.body}pt;font-weight:400;margin-left:12px;color:#${MUTE}}
.school-print .rh .trial{margin:0 0 8px;border:2px solid #${INK};padding:4px 10px;font-weight:700;font-size:${PT.body}pt}
.school-print .rh dl{margin:0 0 14px;border-top:2px solid #${INK};border-bottom:1px solid #${LINE};padding:6px 0}
.school-print .rh dl div{display:flex;gap:10px}
.school-print .rh dt{width:56px;flex:none;color:#${MUTE}}
.school-print .rh dd{margin:0}
.school-print .tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:8px;break-inside:avoid}
.school-print .tile{border:1px solid #${SCHOOL.tileLine};border-radius:6px;padding:8px 12px}
.school-print .tile p{margin:0;font-weight:700;font-size:${PT.head}pt}
.school-print .tile b{display:block;font-size:${PT.figure}pt;line-height:1.4}
.school-print .tile b span{font-size:${PT.body}pt}
.school-print .tile .sub{font-weight:400;font-size:${PT.dense}pt}
.school-print .tile.reached{background:#${SCHOOL.reached};border-color:#${SCHOOL.reached};color:#fff}
.school-print .tile.near{background:#${SCHOOL.nearBg};border:2px solid #${SCHOOL.nearLine}}
.school-print .tile.remind{border:2px dashed #${SCHOOL.nearLine}}
.school-print p.defn,.school-print p.foot{margin:0 0 10px;font-size:${PT.note}pt;line-height:1.45;color:#${MUTE}}
.school-print p.toc{margin:0;color:#${MUTE};font-size:${PT.note}pt}
.school-print h2{font-size:${PT.head}pt;line-height:1.4;margin:10px 0 4px;color:#${INK};break-after:avoid}
.school-print .s{font-style:normal;display:inline-block;width:14px;height:14px;line-height:13px;text-align:center;font-size:${PT.note}pt;font-weight:700;margin-right:5px;vertical-align:-2px;border-radius:2px}
.school-print .s.reached{background:#${SCHOOL.reached};color:#fff}
.school-print .s.near{background:#${SCHOOL.nearBg};border:1px solid #${SCHOOL.nearLine};line-height:12px;color:#${INK}}
.school-print .s.remind{border:1px dashed #${SCHOOL.nearLine};line-height:12px;color:#${INK}}
.school-print .tile.reached .s,.school-print tr.title.reached .s{background:#fff;color:#${SCHOOL.reached}}
.school-print table.t{border-collapse:collapse;table-layout:fixed;width:698px;margin:0 0 14px}
.school-print .t th,.school-print .t td{border:1px solid #${LINE};padding:3px 5px;text-align:center;vertical-align:middle;white-space:nowrap;overflow:hidden;color:#${INK}}
.school-print .t th{background:#${HEAD};font-weight:700;line-height:17px;font-size:${PT.note}pt}
.school-print .t .l{text-align:left}
.school-print .t .wrap{white-space:normal;overflow-wrap:anywhere}
.school-print .t tr{break-inside:avoid}
.school-print .t.class,.school-print .t.subject{break-inside:avoid}
.school-print .t td{position:relative;overflow:visible}
.school-print .t td div{line-height:17px;min-height:17px;white-space:nowrap}
.school-print .t tr.title th{position:relative;height:32px;text-align:left;font-size:${PT.head}pt;line-height:21px;padding:3px 8px;background:#fff;border:1px solid #${INK}}
.school-print .t tr.title th span{font-weight:400;font-size:${PT.note}pt}
.school-print .t tr.title th .cont{position:absolute;right:8px;top:4px}
.school-print .t tr.cols th{height:24px}
.school-print .t tr.title.reached th{background:#${SCHOOL.reached};color:#fff;border-color:#${SCHOOL.reached}}
.school-print .t tr.title.near th{background:#${SCHOOL.nearBg};border:2px solid #${SCHOOL.nearLine}}
.school-print .t tr.title.remind th{border:2px dashed #${SCHOOL.nearLine}}
.school-print .t .hide-cont{position:absolute;right:4px;bottom:calc(100% + 32px);width:48px;height:20px;background:#fff}
.school-print .t .hide-cont.reached{background:#${SCHOOL.reached}}
.school-print .t .hide-cont.near{background:#${SCHOOL.nearBg}}
.school-print .t.list-remind th:nth-child(5),.school-print .t .split{border-left:2px solid #${INK}}
.school-print .t.list-remind th,.school-print .t.list-remind td{padding-left:3px;padding-right:3px}
.school-print .t tr.nodata td{color:#${MUTE};background:#${NOTE_BG}}
.school-print .t tr.total td{font-weight:700;border-top:2px solid #${INK}}
.school-print .t em{font-style:normal;font-weight:700;border:1px solid #${INK};border-radius:2px;padding:0 2px;font-size:${PT.note}pt}
.school-print .bar{display:inline-flex;height:10px;vertical-align:middle;gap:1px}
.school-print .bar i{display:block;height:100%}
.school-print .bar i.reached{background:#${SCHOOL.reached}}
.school-print .bar i.near{background:#${SCHOOL.barNear}}
.school-print .bar i.remind{background:#${SCHOOL.barRemind};box-shadow:inset 0 0 0 1px #${SCHOOL.nearLine}}
.school-print .bar i.leave{background:#${LEAVE_BAR}}
.school-print .sum{margin-left:6px;font-weight:700}
${HEAT.map((fill, i) => `.school-print .t td.heat${i + 1}{background:#${fill}${i >= 3 ? ';color:#fff' : ''}}`).join('\n')}
.school-print .box{border:2px solid #${INK};border-radius:4px;padding:6px 10px;margin:4px 0 10px;break-inside:avoid}
.school-print .box p{margin:0}
.school-print .box .bh{font-weight:700;font-size:${PT.body}pt}
.school-print .page-break{break-after:page;height:0}
.school-print table.sign{width:698px;border-collapse:collapse;margin-top:14px;break-inside:avoid}
.school-print .sign td{border:1px solid #${SCHOOL.tileLine};height:58px;width:20%;vertical-align:top;padding:3px 6px;color:#${MUTE}}
`;

const cssString = (s) => `"${String(s).replace(/[\\"]/g, '\\$&').replace(/[\r\n]+/g, ' ')}"`;
/** 每頁的頁首頁尾與頁碼（@page 邊界框，文字隨資料變，所以另外產生） */
function schoolPageCss(model) {
  const box = (content) => `{content:${content};font:${PT.note}pt/1.4 "Microsoft JhengHei","Noto Sans TC",sans-serif;color:#${MUTE};white-space:nowrap}`;
  return `@page:first{@top-left{content:""}@top-right{content:""}}
@page{size:A4;margin:15mm 12.7mm 15mm;
@top-left ${box(cssString(model.runLeft))}
@top-right ${box(cssString(model.runRight))}
@bottom-left ${box(cssString(model.footer))}
@bottom-right ${box('"第 " counter(page) " 頁／共 " counter(pages) " 頁"')}}`;
}

/** 列印用的整頁：網頁放進獨立的框架再列印，站上的樣式表不會影響版面 */
export const schoolHtmlDocument = (model) => `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${esc(model.title)}</title><style>${SCHOOL_PRINT_CSS}\n${schoolPageCss(model)}</style></head><body><div class="school-print">${renderSchoolHtml(model)}</div></body></html>`;
