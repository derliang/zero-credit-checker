// 報表附錄「判定依據」的資料（#327）：版本、法規與校內規則、本次使用的資料。
import { rulebook, LAW, RULEBOOK_VERSION } from '../src/rulebook.js';
import { ENGINE_VERSION } from '../src/index.js';
import { formatShortDate } from '../src/report/model.js';
import { issuedDateOf } from '../src/schedule.js';
import { calendarBasis } from './dashboard.js';
import { timetableOf, movesOf } from './model.js';
import { finalsOf, lockedFinal } from './final.js';

/** 定案當時的規則版本；舊程式沒辦法重算舊版規則，版本不同時照實寫出來 */
function finalText(data) {
  const last = lockedFinal(data);
  if (!last?.rulebook) return '';
  const head = `第 ${finalsOf(data).length} 版定案時的規則版本 ${last.rulebook}`;
  return last.rulebook === RULEBOOK_VERSION ? head : `${head}；本報表依目前版本 ${RULEBOOK_VERSION} 計算`;
}

// 課表與調課在全校資料（data.school.classes）裡，不在班級紀錄上
function timetableText(data, classes) {
  const lists = classes.map((c) => timetableOf(data, c).filter((v) => !v.resumes));
  const list = lists.flat();
  if (!list.length) return '沒有課表版本紀錄';
  const starts = [...new Set(list.map((v) => v.startDate).filter(Boolean))].sort().map(formatShortDate);
  const many = classes.length > 1 ? `${lists.filter((l) => l.length).length} 班共 ` : '';
  return `${many}${list.length} 個版本${starts.length ? `（${starts.join('、')} 起）` : ''}`;
}

function movesText(data, classes) {
  const moves = classes.flatMap((c) => movesOf(data, c)).filter((m) => !m.cancelled);
  const typed = (m) => m.sheetId === '人工' || m.source === '人工登記';
  const sheets = new Set(moves.filter((m) => !typed(m)).map((m) => m.sheetId)).size;
  const manual = moves.filter(typed).length;
  return `${sheets} 張${manual ? `，另有人工登記 ${manual} 筆` : ''}`;
}

/** 最後一張通知單上調動的科目、日期與節次（班級總表附錄，#530） */
function lastNoticeText(data, classes) {
  const moves = classes.flatMap((c) => movesOf(data, c)).filter((m) => !m.cancelled && issuedDateOf(m));
  const last = moves.map(issuedDateOf).sort().at(-1);
  if (!last) return '';
  const at = (s) => `${formatShortDate(s.date)} 第${s.period}節`;
  const rows = moves.filter((m) => issuedDateOf(m) === last).map((m) => `${m.subject ?? ''} ${at(m.from)}${m.to ? `→${at(m.to)}` : ''}`.trim());
  return `；最後通知 ${formatShortDate(last)}：${rows.join('、')}`;
}

function calendarText(data) {
  const c = calendarBasis(data);
  if (!c.fileName) return c.imported || c.manual ? '沒有匯入紀錄的檔名（含手動標記）' : '沒有匯入行事曆';
  return `${c.fileName}${c.importedAt ? `，${formatShortDate(c.importedAt)} 匯入` : ''}`;
}

/** cls＝一班；全校總表給一串班級 */
export function basisFor(data, cls) {
  const classes = [cls].flat().filter(Boolean);
  const rows = rulebook(data.settings ?? {});
  return {
    version: `規則版本 ${RULEBOOK_VERSION}・程式版本 ${ENGINE_VERSION}`,
    final: finalText(data),
    lawName: LAW,
    law: rows.filter((r) => r.source === 'law').map((r) => [r.basis.replace(`${LAW} `, ''), r.text]),
    // 曠課門檻改過就不是法規值，改列在本校設定
    own: rows.filter((r) => r.source !== 'law').map((r) => [r.label, r.text]),
    data: [['課表', timetableText(data, classes)], ['調課單', movesText(data, classes)], ['行事曆', calendarText(data)]],
    // 班級總表只列這兩列（#530）：調課單寫到最後通知，行事曆不放
    classData: [['課表', timetableText(data, classes)], ['調課單', `${movesText(data, classes)}${lastNoticeText(data, classes)}`]],
  };
}
