// 報表附錄「判定依據」的資料（#327）：版本、法規與校內規則、本次使用的資料。
import { rulebook, LAW, RULEBOOK_VERSION } from '../src/rulebook.js';
import { ENGINE_VERSION } from '../src/index.js';
import { formatShortDate } from '../src/report/model.js';
import { calendarBasis } from './dashboard.js';
import { finalsOf, lockedFinal } from './final.js';

/** 定案當時的規則版本；舊程式沒辦法重算舊版規則，版本不同時照實寫出來 */
function finalText(data) {
  const last = lockedFinal(data);
  if (!last?.rulebook) return '';
  const head = `第 ${finalsOf(data).length} 版定案時的規則版本 ${last.rulebook}`;
  return last.rulebook === RULEBOOK_VERSION ? head : `${head}；本報表依目前版本 ${RULEBOOK_VERSION} 計算`;
}

function timetableText(cls) {
  const list = cls?.timetableVersions ?? [];
  if (!list.length) return '沒有課表版本紀錄';
  const starts = list.map((v) => v.startDate).filter(Boolean).sort().map(formatShortDate);
  return `${list.length} 個版本${starts.length ? `（${starts.join('、')} 起）` : ''}`;
}

function movesText(cls) {
  const moves = cls?.moves ?? [];
  const sheets = new Set(moves.filter((m) => m.sheetId !== '人工').map((m) => m.sheetId)).size;
  const manual = moves.filter((m) => m.sheetId === '人工').length;
  return `${sheets} 張${manual ? `，另有人工登記 ${manual} 筆` : ''}`;
}

function calendarText(data) {
  const c = calendarBasis(data);
  if (!c.fileName) return c.imported || c.manual ? '沒有匯入紀錄的檔名（含手動標記）' : '沒有匯入行事曆';
  return `${c.fileName}${c.importedAt ? `，${formatShortDate(c.importedAt)} 匯入` : ''}`;
}

export function basisFor(data, cls) {
  const rows = rulebook(data.settings ?? {});
  return {
    version: `規則版本 ${RULEBOOK_VERSION}・程式版本 ${ENGINE_VERSION}`,
    final: finalText(data),
    lawName: LAW,
    law: rows.filter((r) => r.source === 'law').map((r) => [r.basis.replace(`${LAW} `, ''), r.text]),
    // 曠課門檻改過就不是法規值，改列在本校設定
    own: rows.filter((r) => r.source !== 'law').map((r) => [r.label, r.text]),
    data: [['課表', timetableText(cls)], ['調課單', movesText(cls)], ['行事曆', calendarText(data)]],
  };
}
