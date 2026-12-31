// 修正規則清單（#319）：使用者改過一次就記住的對應，集中放在 data.rules，跟著資料檔與備份走。
// 一條規則：{ id, kind, scope: { file, classKey?, studentKey? }, match, to, from: { at, file?, row?, by? }, on }
// kind：subject＝調課單科目寫法、name＝缺曠檔姓名改正、code＝缺曠代碼對照、
//   scope 有 classKey 的 code 規則只算在那一班，每份檔案確認過才套用（app/classcodes.js）；沒有的是全校代碼對照、
//   student＝缺曠檔學號 match 就是名單上學號 to 的那位（改「是誰」：限一班，每份檔案確認過才套用）、
//   class＝缺曠檔的班級寫法 match 是 classKey 為 to 的那一班（改「哪一班」：match 存 classWriting 後的形式，每份檔案確認過才套用）。
//   header＝欄名 match 就是 to 欄（USER_FIELDS；缺曠檔與名單共用）、skip＝缺曠檔開頭是 match 的列略過（to 固定 'skip'）。
//     兩種都只改寫法、直接生效；匯入時用到的存進那一份（imp.headers／imp.skips），之後停用或刪除不影響已匯入的檔。
// 新增、修改、停用、刪除都記在 data.rulesLog：{ at, act, rule, note? }。只換掉陣列，不改原物件。

import { cleanClassName, cleanText, HEADERS, SKIP_MIN, USER_FIELDS } from '../src/import/clean.js';
import { periodFromHeader } from '../src/attendance/import.js';

/** 班名寫法的比對用形式（缺曠檔對班與班名對應規則共用） */
export const classWriting = (v) => cleanClassName(cleanText(v).replace(/\s+/g, ''));

export const rulesOf = (data) => data.rules ?? [];
export const rulesLogOf = (data) => data.rulesLog ?? [];
const active = (data, kind) => rulesOf(data).filter((r) => r.kind === kind && r.on !== false);

const log = (data, act, rule, note) => {
  data.rulesLog = [...rulesLogOf(data), { at: new Date().toISOString(), act, rule, ...(note ? { note } : {}) }];
};

/** 編號不重複使用（刪掉的仍在紀錄裡） */
const nextId = (data) => `r${[...rulesOf(data).map((r) => r.id), ...rulesLogOf(data).map((l) => l.rule)]
  .reduce((n, id) => Math.max(n, Number(String(id).slice(1)) || 0), 0) + 1}`;

/** 依影響分級：3＝改「是誰」或「算不算」、2＝改「哪一班、哪一科」、1＝只改寫法 */
export const ruleLevel = (r) => ({ student: 3, code: 3, class: 2, subject: 2, name: 1, header: 1, skip: 1 })[r.kind] ?? 3;

/** 確認是確認「這個內容」：規則改了指到的人或班，之前的確認就不算 */
export const ruleStamp = (r) => [r.id, r.scope?.classKey ?? '', r.match, r.to].join('|');

/** 和現有規則衝突就回傳原因（同一個寫法指到不同地方是「修改」那一條，不算） */
export function ruleConflict(data, { kind, scope, match, to }) {
  if (kind === 'header') {
    if (!(to in USER_FIELDS)) return '欄名只能指定成日期、學號、座號、姓名、班級。';
    if (periodFromHeader(match) != null) return `「${match}」是節次欄，不能指定成別的欄。`;
    return Object.values(HEADERS).some((names) => names.includes(match)) ? `「${match}」本來就是認得的欄名。` : null;
  }
  if (kind === 'skip') return match.length < SKIP_MIN ? `開頭文字至少 ${SKIP_MIN} 個字。` : null;
  if (kind === 'class') {
    const taken = (data.classes ?? []).find((c) => c.classKey !== to && (classWriting(c.name) === match || classWriting(c.classKey) === match));
    return taken ? `「${match}」已經是${taken.name}的班名。` : null;
  }
  if (kind === 'code') {
    // 同一個代碼，全校和限班指到不同假別：不知道要聽誰的，新增時就擋下
    const other = active(data, 'code').find((r) => r.match === match && r.to !== to && !r.scope.classKey !== !scope?.classKey);
    return other ? `代碼「${match}」在規則 ${other.id.toUpperCase()} 指到不同的假別。` : null;
  }
  if (kind !== 'student') return null;
  if (!scope?.classKey) return '學生對應要限定在一個班。';
  if (match === to) return '兩個學號相同，不需要規則。';
  const other = active(data, 'student').find((r) => r.scope.classKey === scope.classKey && r.to === to && r.match !== match);
  return other ? `規則 ${other.id.toUpperCase()} 已經把另一個學號對到同一位學生。` : null;
}

// 同一個位置只能有一條規則；科目寫法例外：同一寫法可以記兩個科目（沿用舊行為，都只帶入建議）
const slotOf = (r) => JSON.stringify([r.kind, r.scope?.classKey ?? '', r.scope?.studentKey ?? '', r.kind === 'name' ? '' : r.match, r.kind === 'subject' ? r.to : '']);

/** 新增；同一位置已有規則就改它。完全相同（且啟用中）不重複記。回傳規則 */
export function saveRule(data, { kind, scope, match, to, from = {} }, note) {
  const next = { kind, scope, match, to };
  const conflict = ruleConflict(data, next);
  if (conflict) throw new Error(conflict);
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
/** 全校代碼對照（不含限班的） */
export const codesOf = (data) => Object.fromEntries(active(data, 'code').filter((r) => !r.scope.classKey).map((r) => [r.match, r.to]));
export const classCodeRulesOf = (data) => active(data, 'code').filter((r) => r.scope.classKey);
export const nameRuleOf = (data, studentKey) => active(data, 'name').find((r) => r.scope.studentKey === studentKey);
export const nameRulesOf = (data) => active(data, 'name');
export const studentRulesOf = (data) => active(data, 'student');
export const classRulesOf = (data) => active(data, 'class');
export const headerRulesOf = (data) => active(data, 'header');
export const skipRulesOf = (data) => active(data, 'skip');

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

// ---- 停用、修改、匯出、匯入

/** 只改「改成什麼」；衝突丟中文訊息，沒改回傳 false */
export function editRule(data, id, to) {
  const old = rulesOf(data).find((r) => r.id === id);
  if (!old || !to || old.to === to) return false;
  const conflict = ruleConflict({ ...data, rules: rulesOf(data).filter((r) => r !== old) }, { ...old, to });
  if (conflict) throw new Error(conflict);
  data.rules = rulesOf(data).map((r) => (r === old ? { ...old, to } : r));
  log(data, 'edit', id);
  return true;
}

/** 停用（on=false）或重新啟用；狀態沒變回傳 false */
export function setRuleOn(data, id, on, note) {
  const old = rulesOf(data).find((r) => r.id === id);
  if (!old || (old.on !== false) === on) return false;
  data.rules = rulesOf(data).map((r) => (r === old ? { ...old, on } : r));
  log(data, on ? 'on' : 'off', id, note);
  return true;
}

/** 規則清單的匯出內容。姓名改正與學生對應綁在某一位學生身上，換學期、換處室沿用沒有意義又帶個資，不匯出 */
export const exportRules = (data) => ({
  zccRules: 1,
  rules: rulesOf(data).filter((r) => r.kind !== 'name' && r.kind !== 'student').map(({ kind, scope, match, to }) => ({ kind, scope, match, to })),
});

const str = (v) => typeof v === 'string' && v !== '';
const valid = (r) => !!r && str(r.match) && str(r.to) && str(r.scope?.file)
  && (r.kind === 'code' || r.kind === 'class' || (r.kind === 'subject' && str(r.scope.classKey))
    || (r.kind === 'header' && r.to in USER_FIELDS) || (r.kind === 'skip' && r.to === 'skip' && r.match.length >= SKIP_MIN));

/**
 * 匯入規則清單。已有的規則（同一位置）不蓋掉，避免匯入悄悄改掉判定。
 * 回傳 { added, same, conflicts: [匯入檔裡和現有不同的規則] }；格式不對丟中文訊息，什麼都不改。
 */
export function importRules(data, file) {
  if (file?.zccRules !== 1 || !Array.isArray(file.rules) || !file.rules.every(valid)) throw new Error('這不是規則清單的匯出檔，沒有匯入任何東西。');
  const out = { added: 0, same: 0, conflicts: [] };
  for (const r of file.rules) {
    const { kind, scope, match, to } = r;
    const old = rulesOf(data).find((x) => slotOf(x) === slotOf({ kind, scope, match, to }));
    if (!old && ruleConflict(data, r)) out.conflicts.push({ kind, scope, match, to });
    else if (!old) { saveRule(data, { kind, scope: { file: scope.file, ...(scope.classKey ? { classKey: scope.classKey } : {}) }, match, to, from: { by: '匯入規則清單' } }); out.added++; }
    else if (old.to === to) out.same++;
    else out.conflicts.push({ kind, scope, match, to });
  }
  return out;
}
