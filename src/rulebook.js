// 法規與校內規則版本表（#327）：每一條判定規則的依據。法規（law）和可由學校決定的部分（school／tool）分開。
// 改了任何一條判定規則（或它的預設值）就要改 RULEBOOK_VERSION。定案時記下當時的版本（app/final.js）。
import { ABSENT_ALERT_THRESHOLD, DEFAULT_AM_LAST, DEFAULT_OFFICIAL_MODE, MODE_LABELS } from './constants.js';

export const RULEBOOK_VERSION = '2026-12-31.1';

export const LAW = '高級中等學校學生學習評量辦法（114-12-18 修正，臺教授國部字第1145406544A號）';

/** 依據的標示：法規、本校設定（改過預設）、本工具預設（沒有學校另行指定） */
export const SOURCE_LABELS = Object.freeze({ law: '法規', school: '本校設定', tool: '本工具預設' });

const LAW_RULES = [
  { id: 'credit', article: '第5條第2項', text: '每學期每週修習一節或總修習節數達十八節為一學分' },
  { id: 'third', article: '第25條第1項', text: '曠課及事假的缺課節數合計達該科全學期總修習節數三分之一，該科學期學業成績以零分計算' },
  { id: 'major', article: '第25條第1項但書', text: '重大變故所請事假的節數，經學生事務相關會議通過後，得不納入計算' },
  { id: 'warn', article: '第25條第2項', text: '缺課影響課業時，學校應提供預警措施並給予個別輔導' },
  { id: 'half', article: '第26條', text: '缺課節數達全部修習節數二分之一的提示' },
];

const UNITS = { school: '個上課日', day: '個日曆天', month: '個月' };

/** 可設定的規則：[id, 名稱, 取目前值, 預設值, 值 → 文字] */
const SETTING_RULES = [
  ['officialMode', '正式判定的算法', (s) => s.officialMode, DEFAULT_OFFICIAL_MODE, (v) => MODE_LABELS[v] ?? v],
  ['amLast', '停課半天的上午', (s) => s.amLast, DEFAULT_AM_LAST, (v) => `第 1～${v} 節`],
  ['countedPeriods', '計入缺課的節次', (s) => s.countedPeriods, null, (v) => (v ? `第 ${v.join('、')} 節` : '第 1～7 節（第 0、8、9 節不計）')],
  ['near', '接近門檻的提醒', (s) => `${s.near?.numerator}/${s.near?.denominator}`, '1/4', (v) => `缺課達 ${v}`],
  ['finalWait', '缺曠定案等待期', (s) => `${s.finalWait?.n}|${s.finalWait?.unit}`, '7|school', (v) => { const [n, u] = v.split('|'); return `最後上課日起 ${n} ${UNITS[u] ?? u}`; }],
];

/**
 * 目前資料適用的規則表。
 * @returns {{ id, source: 'law'|'school'|'tool', label: string, basis: string, text: string }[]}
 */
export function rulebook(settings = {}) {
  const law = LAW_RULES.map((r) => ({ id: r.id, source: 'law', label: SOURCE_LABELS.law, basis: `${LAW} ${r.article}`, text: r.text }));
  const n = settings.absentAlert ?? ABSENT_ALERT_THRESHOLD;
  law.push({
    id: 'absent', source: n === ABSENT_ALERT_THRESHOLD ? 'law' : 'school',
    label: n === ABSENT_ALERT_THRESHOLD ? SOURCE_LABELS.law : SOURCE_LABELS.school,
    basis: `${LAW} 第26條`, text: `曠課（含缺）累積達 ${n} 節提示進行適性輔導`,
  });
  const own = SETTING_RULES.map(([id, name, get, def, show]) => {
    const value = get(settings) ?? def;
    const source = JSON.stringify(value) === JSON.stringify(def) || value === 'undefined/undefined' || value === 'undefined|undefined' ? 'tool' : 'school';
    const shown = value === 'undefined/undefined' || value === 'undefined|undefined' ? def : value;
    return { id, source, label: SOURCE_LABELS[source], basis: '', text: `${name}：${show(shown)}` };
  });
  return [...law, ...own];
}
