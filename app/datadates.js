// 常變動資料（課表、調課單、缺曠）最後一次匯入日：每一頁頁首與匯出的報告共用。
import { localDate } from './dashboard.js';

export const DATA_DATE_LABELS = { timetable: '課表', moves: '調課單', attendance: '缺曠' };

/** 匯入紀錄的最後一天；沒有時間紀錄時，看資料本身分「日期未知」或「未匯入」 */
function lastOf(records, hasData) {
  const latest = records.map((x) => String(x.importedAt ?? '')).sort().at(-1) ?? '';
  const date = localDate(latest);
  if (date) return { date, state: 'date' };
  return { date: '', state: records.length || hasData ? 'unknown' : 'none' };
}

export function dataDates(data) {
  const sources = (kind) => (data.school?.sources ?? []).filter((s) => s.kind === kind);
  const classes = [...Object.values(data.school?.classes ?? {}), ...(data.classes ?? [])];
  const imports = data.attendance?.imports ?? [];
  return {
    timetable: lastOf(sources('timetable'), classes.some((c) => c.timetableVersions?.length)),
    // 手動登記的調課（sheetId「人工」）不算匯入過
    moves: lastOf(sources('moves'), classes.some((c) => (c.moves ?? []).some((m) => m.sheetId !== '人工'))),
    attendance: lastOf(imports, false),
  };
}

/** 「課表 9/1・調課單 日期未知・缺曠 未匯入」；fmt 決定日期寫法 */
export function dataDatesText(dates, fmt) {
  return Object.entries(DATA_DATE_LABELS)
    .map(([key, label]) => `${label} ${dates[key].state === 'date' ? fmt(dates[key].date) : dates[key].state === 'unknown' ? '日期未知' : '未匯入'}`)
    .join('・');
}
