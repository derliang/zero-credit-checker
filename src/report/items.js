// 下載時可勾選的條項（#260）：每種資料有哪些段落、哪些欄位。預設全部輸出，只記「取消了哪些」，
// 之後新增的項目自然是勾選的。抬頭、「參考試算」標示、個資與不得給家長的警語，以及認出那一列用的欄
// （科目、座號、姓名、日期、週次、事項），以及缺課明細表的產生時間與資料指紋，固定印出，不在這張清單裡。
// 段落的代碼是一個字（'detail'）；欄位是「表.欄」（'detail.type'）。

import { GAP_HEAD } from '../wording.js';

/** 報表可選的區塊（基本資料、頁首頁尾與資料指紋一律保留） */
export const REPORT_SECTIONS = Object.freeze([
  { key: 'conclusion', label: '正式判定與結論算式' },
  { key: 'crossing', label: '達標時間點' },
  { key: 'weekly', label: '週次對照表（含每週缺課明細）' },
  { key: 'totals', label: '全學期應出席節數明細（含行事曆依據）' },
  { key: 'moves', label: '調課紀錄與課表版本' },
  { key: 'disputes', label: '家長異議與處理結果' },
  { key: 'anomalies', label: '需人工核對的事項' },
  { key: 'regulations', label: '規定依據與資料版本' },
  { key: 'signoff', label: '簽核欄' },
]);

const list = (pairs) => pairs.map(([key, label]) => ({ key, label }));
const cols = (key, label, pairs) => ({ key, label, items: list(pairs) });

const SUMMARY_ITEMS = {
  sections: list([['list', '已達名單'], ['details', '缺課明細'], ['notes', '說明']]),
  tables: [
    cols('list', '名單', [['teachers', '任課教師'], ['total', '應出席節數'], ['absent', '曠課'], ['personal', '事假'], ['missing', '缺'], ['numerator', '缺課節數'], ['ratio', '缺課比例'], ['over', '超過門檻'], ['reachedOn', '達標日期'], ['still', '排除重大變故後']]),
    cols('details', '缺課明細', [['level', '名單級別'], ['count', '缺課／應出席節數'], ['dates', '缺課日期（節次）']]),
  ],
};

const CLASS_LABEL = { numerator: '缺曠事假節數', ratio: '缺曠事假比例', over: '超過 1/3 節數' };

/** 鍵＝資料種類：預警單、缺課明細表、各科總表（每生）、班級總表、全校總表、待處理清單 */
export const ITEMS = Object.freeze({
  slip: {
    sections: list([['headline', '提醒句'], ['summary', '各科累計'], ['detail', '缺曠日期明細'], ['other', '未列入的紀錄'], ['notes', '說明']]),
    tables: [
      cols('summary', '各科累計', [['credits', '學分'], ['total', '應出席節數'], ['threshold', '1/3 門檻'], ['counted', '缺課節數'], ['left', GAP_HEAD], ['ratio', '缺課比例'], ['status', '狀態']]),
      cols('detail', '日期明細', [['credits', '學分'], ['type', '假別'], ['count', '節數']]),
    ],
  },
  evidence: {
    sections: REPORT_SECTIONS.map(({ key, label }) => ({ key, label })),
    tables: [
      cols('info', '基本資料', [['studentNo', '學號'], ['teachers', '任課教師'], ['semester', '學期期間'], ['dataDates', '資料更新']]),
      cols('result', '結論表', [['total', '應出席節數'], ['absent', '曠課'], ['personal', '事假'], ['missing', '缺'], ['numerator', '缺課節數'], ['percent', '缺課比例'], ['threshold', '1/3 門檻'], ['verdict', '判定'], ['gap', '還差幾節']]),
      cols('week', '週次表', [['range', '日期'], ['allotted', '學分節數'], ['sessions', '應上課節數'], ['counted', '缺曠事假節數'], ['cumulative', '累計缺曠事假']]),
    ],
  },
  summary: SUMMARY_ITEMS,
  // 班級總表的三個欄名不同（#530）
  class: { ...SUMMARY_ITEMS, tables: SUMMARY_ITEMS.tables.map((t) => (t.key === 'list' ? { ...t, items: t.items.map((c) => ({ ...c, label: CLASS_LABEL[c.key] ?? c.label })) } : t)) },
  school: {
    sections: list([['tiles', '人數總覽'], ['todo', '要先處理的'], ['grades', '各年級'], ['charts', '圖表頁'], ['reached', '已達名單'], ['near', '預警名單'], ['remind', '提醒名單'], ['classes', '班級分布'], ['subjects', '科目分布'], ['complete', '資料完整度'], ['basis', '計算依據'], ['sign', '簽核欄']]),
    tables: [
      cols('list', '名單', [['ratio', '缺／應出席'], ['leave', '曠・事'], ['gap', '超過／還差幾節'], ['crossing', '達標日']]),
      cols('classes', '班級分布', [['teacher', '導師'], ['absent', '曠課節'], ['personal', '事假節'], ['status', '資料狀態']]),
      cols('subjects', '科目分布', [['classes', '班數'], ['absent', '曠課節'], ['personal', '事假節'], ['total', '人次合計']]),
    ],
  },
  todo: {
    sections: [],
    tables: [cols('table', '欄位', [['class', '班級'], ['group', '分類'], ['detail', '說明'], ['state', '狀態']])],
  },
});

/** 這種資料可取消的全部代碼 */
export function itemKeys(kind) {
  const it = ITEMS[kind];
  return it ? [...it.sections.map((s) => s.key), ...it.tables.flatMap((t) => t.items.map((c) => `${t.key}.${c.key}`))] : [];
}

/** 只留認得的代碼（舊設定或打錯的忽略） */
export function cleanOmit(kind, omit) {
  const known = new Set(itemKeys(kind));
  return Array.isArray(omit) ? [...new Set(omit.filter((k) => known.has(k)))] : [];
}

/**
 * 產生報表時用：has('detail') 段落要不要印；has('detail.type') 欄位要不要印。
 * 省略 omit＝全部都印。
 */
export function picker(omit) {
  const off = new Set(omit ?? []);
  return Object.assign((key) => !off.has(key), { any: off.size > 0 });
}
