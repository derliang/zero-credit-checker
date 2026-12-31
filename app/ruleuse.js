// 規則的套用紀錄與用量（#319）：每次匯入各用了幾格、突然大量命中、最近沒用到。純函式，畫面與測試共用。
// 套用紀錄和新增、修改一起記在 data.rulesLog：{ at, act: 'apply', rule, cells, confirmed? }。
// 科目寫法只帶入建議，不算套用，不記也不標「最近沒用到」。

import { classRuleHits, nameKey, studentRuleHits, writingsOf } from './attendance.js';
import { headerRulesOf, nameRuleOf, ruleLevel, rulesLogOf, rulesOf, skipRulesOf } from './rules.js';
import { classCodeHits } from './classcodes.js';

/** 連續幾次缺曠匯入沒用到就標「最近沒用到」 */
export const UNUSED_AFTER = 3;
/** 這次的格數至少這麼多、而且超過平常的幾倍，才算突然大量命中 */
export const SURGE_MIN = 20;
export const SURGE_TIMES = 3;

const norm = (s) => String(s ?? '').replace(/\s+/g, '');

/** 一份檔案每位學生有幾格（重複列不算） */
export function cellCounts(analysis) {
  const count = new Map();
  for (const r of analysis.preview.records) if (!r.duplicate) count.set(r.studentKey, (count.get(r.studentKey) ?? 0) + 1);
  return count;
}

/** 班名對應這一條在這份檔案牽涉幾格 */
export function classCells(analysis, match, count = cellCounts(analysis)) {
  return analysis.attendance.students.reduce((n, { student: st }) => n + (writingsOf(st).includes(match) ? count.get(st.key) ?? 0 : 0), 0);
}

/** 這份檔案各規則實際套用了幾格：Map(規則編號 → 格數) */
export function ruleCells(data, analysis) {
  const count = cellCounts(analysis);
  const out = new Map();
  const add = (id, cells) => { if (id && cells) out.set(id, (out.get(id) ?? 0) + cells); };
  for (const x of studentRuleHits(data, analysis).values()) if (!x.why && !x.rule.once) add(x.rule.id, count.get(x.st.key) ?? 0);
  for (const x of classRuleHits(data, analysis).values()) if (!x.why && !x.rule.once) add(x.rule.id, classCells(analysis, x.rule.match, count));
  // 全校代碼看解析出的紀錄；限班代碼只算實際套用到的那一班
  for (const x of classCodeHits(data, analysis).values()) if (!x.why && !x.rule.once) add(x.rule.id, x.records.length);
  for (const rule of rulesOf(data).filter((r) => r.kind === 'code' && r.on !== false && !r.scope?.classKey)) {
    add(rule.id, analysis.preview.records.filter((r) => !r.duplicate && r.code === rule.match).length);
  }
  for (const { student: st } of analysis.attendance.students) {
    const rule = nameRuleOf(data, nameKey(st));
    if (rule && norm(rule.match) === norm(st.name)) add(rule.id, count.get(st.key) ?? 0);
  }
  // 欄名規則算欄、略過列規則算列
  for (const [title, field] of Object.entries(analysis.preview.usedHeaders ?? {})) add(headerRulesOf(data).find((r) => r.match === title && r.to === field)?.id, 1);
  for (const rule of skipRulesOf(data)) add(rule.id, (analysis.preview.ruleSkipped ?? []).filter((x) => x.match === rule.match).length);
  return out;
}

/** 紀錄與清單上的單位；缺曠的格數是預設，不另外存 */
export const UNIT_OF = { header: '欄', skip: '列' };

/** 匯入時用到的規則寫進紀錄；一個檔一條規則一筆。整批算完才寫，同一批的檔案不會互相算成「沒用到」 */
export function logRuleUse(data, analyses, now = new Date().toISOString()) {
  const byId = new Map(rulesOf(data).map((r) => [r.id, r]));
  const entries = analyses.flatMap((analysis) => [...ruleCells(data, analysis)].map(([rule, cells]) => {
    const r = byId.get(rule);
    const unit = UNIT_OF[r.kind];
    return { at: now, act: 'apply', rule, cells, ...(unit ? { unit } : {}), ...(ruleLevel(r) > 1 && (analysis.ruleOk ?? []).some((s) => s.startsWith(`${rule}|`)) ? { confirmed: true } : {}) };
  }));
  if (entries.length) data.rulesLog = [...rulesLogOf(data), ...entries];
}

/** 名單匯入套用的紀錄（#319）：uses＝Map(規則編號 → { cells, unit }) */
export function logRosterUse(data, uses, now = new Date().toISOString()) {
  const entries = [...uses].map(([rule, { cells, unit }]) => ({ at: now, act: 'apply', rule, cells, unit }));
  if (entries.length) data.rulesLog = [...rulesLogOf(data), ...entries];
}

const applies = (data, id) => rulesLogOf(data).filter((l) => l.act === 'apply' && l.rule === id);

/** 突然大量命中：比之前幾次的平均多很多就回傳平常的格數，否則 null（沒有紀錄的新規則不算） */
export function surgeOf(data, id, cells) {
  const past = applies(data, id).filter((l) => !l.unit).slice(-5);   // 名單匯入算人數，不能拿來比格數
  if (!past.length || cells < SURGE_MIN) return null;
  const usual = past.reduce((n, l) => n + l.cells, 0) / past.length;
  return cells > usual * SURGE_TIMES ? Math.round(usual) : null;
}

/** 清單上的用量：last＝最近一次用了幾格（沒用過 null）；unused＝最近幾次缺曠匯入都沒用到。科目寫法回傳 null */
export function ruleUsage(data, rule) {
  if (rule.kind === 'subject') return null;
  const last = applies(data, rule.id).at(-1);
  const since = last?.at ?? rule.from?.at ?? '';
  const later = (data.attendance?.imports ?? []).filter((i) => String(i.importedAt ?? '') > since).length;
  return { last: last?.cells ?? null, unused: rule.on !== false && later >= UNUSED_AFTER, ...(last?.unit ? { unit: last.unit } : {}) };
}
