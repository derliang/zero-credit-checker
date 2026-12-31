// 修正規則清單（#319）：使用者改過一次就記住的對應，集中放在 data.rules，跟著資料檔與備份走。
// 一條規則：{ id, kind, scope: { file, classKey?, studentKey? }, match, to, from: { at, file?, row?, by? }, on }
// kind：subject＝調課單科目寫法、name＝缺曠檔姓名改正、code＝缺曠代碼對照。
// 新增、修改、停用、刪除都記在 data.rulesLog：{ at, act, rule, note? }。只換掉陣列，不改原物件。

export const rulesOf = (data) => data.rules ?? [];
export const rulesLogOf = (data) => data.rulesLog ?? [];
const active = (data, kind) => rulesOf(data).filter((r) => r.kind === kind && r.on !== false);

const log = (data, act, rule, note) => {
  data.rulesLog = [...rulesLogOf(data), { at: new Date().toISOString(), act, rule, ...(note ? { note } : {}) }];
};

/** 編號不重複使用（刪掉的仍在紀錄裡） */
const nextId = (data) => `r${[...rulesOf(data).map((r) => r.id), ...rulesLogOf(data).map((l) => l.rule)]
  .reduce((n, id) => Math.max(n, Number(String(id).slice(1)) || 0), 0) + 1}`;

// 同一個位置只能有一條規則；科目寫法例外：同一寫法可以記兩個科目（沿用舊行為，都只帶入建議）
const slotOf = (r) => JSON.stringify([r.kind, r.scope?.classKey ?? '', r.scope?.studentKey ?? '', r.kind === 'name' ? '' : r.match, r.kind === 'subject' ? r.to : '']);

/** 新增；同一位置已有規則就改它。完全相同（且啟用中）不重複記。回傳規則 */
export function saveRule(data, { kind, scope, match, to, from = {} }, note) {
  const next = { kind, scope, match, to };
  const old = rulesOf(data).find((r) => slotOf(r) === slotOf(next));
  if (old && old.match === match && old.to === to && old.on !== false) return old;
  const rule = { id: old?.id ?? nextId(data), ...next, from: { at: new Date().toISOString(), ...from }, on: true };
  data.rules = old ? rulesOf(data).map((r) => (r === old ? rule : r)) : [...rulesOf(data), rule];
  log(data, old ? 'edit' : 'add', rule.id, note);
  return rule;
}

export function removeRule(data, id, note) {
  if (!rulesOf(data).some((r) => r.id === id)) return false;
  data.rules = rulesOf(data).filter((r) => r.id !== id);
  log(data, 'delete', id, note);
  return true;
}

// ---- 各判讀路徑取用的形狀

export const aliasesOf = (data) => active(data, 'subject').map((r) => ({ id: r.id, classKey: r.scope.classKey, hint: r.match, subject: r.to }));
export const codesOf = (data) => Object.fromEntries(active(data, 'code').map((r) => [r.match, r.to]));
export const nameRuleOf = (data, studentKey) => active(data, 'name').find((r) => r.scope.studentKey === studentKey);
export const nameRulesOf = (data) => active(data, 'name');

// ---- 第 15 版：舊資料的三種修正搬進清單

/** data.school.learnedAliases、data.nameFixes、data.settings.attendanceCodes → data.rules，原欄位拿掉 */
export function migrateRules(data) {
  const from = { by: '舊版資料' };
  for (const a of data.school?.learnedAliases ?? []) saveRule(data, { kind: 'subject', scope: { file: 'moves', classKey: a.classKey }, match: a.hint, to: a.subject, from });
  for (const [studentKey, f] of Object.entries(data.nameFixes ?? {})) saveRule(data, { kind: 'name', scope: { file: 'attendance', studentKey }, match: f.from, to: f.to, from });
  for (const [code, type] of Object.entries(data.settings?.attendanceCodes ?? {})) saveRule(data, { kind: 'code', scope: { file: 'attendance' }, match: code, to: type, from });
  if (data.school) delete data.school.learnedAliases;
  delete data.nameFixes;
  if (data.settings) delete data.settings.attendanceCodes;
}
