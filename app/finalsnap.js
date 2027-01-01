// 定案快照（使用者 2027-01-01）：定案那一刻的全校資料、每人每科結果、定案人與檢查碼。
// 格式沿用報表存證（app/proof.js），所以設定裡的「重現」也讀得到。這裡只做純計算，存檔在 actions/evidence.js。
import { buildProof, hashText, sourcesOf } from './proof.js';
import { trackedClasses, trackedStudents } from './model.js';
import { finalsOf } from './final.js';
import { officialOf } from './ui.js';
import { localDay } from '../src/date.js';

/** 檢查碼：時間、定案人、資料、結果任何一項改過，重算就對不起來 */
export const checkCode = (record) => hashText(JSON.stringify([record.at, record.by, record.dataHash, record.figures]));

/** 抄在簽核紙本上的寫法：前 16 碼，四碼一組 */
export const shortCheck = (check) => String(check ?? '').slice(0, 16).replace(/(.{4})(?=.)/g, '$1 ');

/** 定案前取下當下內容（不含這一次定案本身）。回傳 { record, dataText } */
export function finalSnapshot(data, { now = new Date(), version = '', rev = 'final' } = {}) {
  const scopes = trackedClasses(data).filter((c) => trackedStudents(c).length).map((c) => ({ classId: c.id }));
  const spec = { kind: 'final', label: `定案快照第 ${finalsOf(data).length + 1} 版`, mode: officialOf(data), variant: 'noExclusion', scopes, school: true, today: localDay() };
  const { record, dataText } = buildProof(data, spec, { now, version, term: data.semester?.label ?? '', rev });
  record.sources = sourcesOf(data);
  record.by = String(data.operator ?? '').trim();
  record.dataHash = hashText(dataText);
  record.check = checkCode(record);
  return { record, dataText };
}
