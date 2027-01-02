// 報表最後一頁「附錄：判定依據」（#327）：Word、Excel、缺課明細表、總表共用。資料由 app/basis.js 帶進來，沒帶就什麼都不加。
import { para, table } from './docx-writer.js';
import { Sheet } from './xlsx-writer.js';
import { SZ, fitWidths } from './theme.js';
import { HEAD, INK, MUTE } from './palette.js';

export const BASIS_TITLE = '附錄：判定依據';
// 沒有列的節整節不印，序號往前遞補（各科總表、班級總表只留部分節次，#513、#521、#530）
export const basisParts = (b) => [
  { title: '法規', note: b.lawName, head: ['條文', '本程式的用法'], rows: b.law },
  { title: '校內規則與本工具預設', head: ['依據', '規則'], rows: b.own },
  { title: '本次使用的資料', head: ['資料', '內容'], rows: b.data },
].filter((p) => p.rows?.length).map((p, i) => ({ ...p, title: `${'一二三'[i]}、${p.title}` }));
export const basisLead = (b) => [b.version, b.final].filter(Boolean);

export function basisDocx(b, W) {
  if (!b) return [];
  const th = (content) => ({ content, fill: HEAD, color: INK, b: true, sz: SZ.dense });
  const td = (content) => ({ content, sz: SZ.dense });
  return [
    para({ text: BASIS_TITLE, b: true, color: INK }, { pageBreakBefore: true, after: 40, keepNext: true, sz: SZ.body }),
    ...basisLead(b).map((t) => para({ text: t, color: MUTE, sz: SZ.note }, { after: 20, keepNext: true })),
    ...basisParts(b).flatMap((p) => [
      para({ text: p.title, b: true, color: INK }, { before: 120, after: 40, keepNext: true, sz: SZ.body }),
      ...(p.note ? [para({ text: p.note, color: MUTE, sz: SZ.note }, { after: 20, keepNext: true })] : []),
      table([p.head.map(th), ...p.rows.map((r) => r.map(td))], fitWidths([2000, 7866], W), { headerRows: 1 }),
    ]),
    para('', { after: 0 }),
  ];
}

/** 沒帶依據回傳空陣列，方便直接展開進工作表清單 */
export function basisSheets(b) {
  if (!b) return [];
  const sh = new Sheet('判定依據');
  sh.width(1, 18);
  sh.width(2, 90);
  sh.merge(1, 1, 1, 2, { v: BASIS_TITLE, s: 'title' });
  let r = 2;
  for (const t of basisLead(b)) { sh.merge(r, 1, r, 2, { v: t, s: 'note' }); r++; }
  for (const p of basisParts(b)) {
    r++;
    sh.merge(r, 1, r, 2, { v: p.note ? `${p.title}　${p.note}` : p.title, s: 'note' });
    sh.row(++r, p.head, 'th');
    for (const row of p.rows) sh.row(++r, row, 'td');
    r++;
  }
  sh.layout();
  return [sh];
}
