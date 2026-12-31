// 修正規則清單（#319）：舊資料的三種修正搬進 data.rules、判定用的形狀不變、紀錄。
import test from 'node:test';
import assert from 'node:assert/strict';
import { DATA_VERSION, emptyData, newClass, normalizeData } from '../app/model.js';
import { aliasesOf, codesOf, exportRules, importRules, nameRuleOf, removeRule, rulesLogOf, rulesOf, saveRule, setRuleOn } from '../app/rules.js';
import { fixedName } from '../app/attendance.js';
import { carryOver } from '../app/terms.js';

const oldSave = () => {
  const d = emptyData();
  d.dataVersion = 14;
  d.classes = [newClass('虛構甲班')];
  d.settings.attendanceCodes = { Ｘ: 'absent' };
  d.nameFixes = { 'no:999001': { from: '王錯字', to: '王正字' } };
  d.school.learnedAliases = [{ classKey: '甲', hint: '史', subject: '歷史' }, { classKey: '甲', hint: '史', subject: '國文' }];
  return JSON.parse(JSON.stringify(d));
};

test('舊資料的三種修正搬進規則清單，取出來的內容和原本一樣，原欄位拿掉', () => {
  const d = normalizeData(oldSave());
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.deepEqual(codesOf(d), { Ｘ: 'absent' });
  assert.deepEqual(aliasesOf(d).map(({ id, ...a }) => a), oldSave().school.learnedAliases);
  assert.equal(fixedName(d, { studentNo: '999001', name: '王錯字' }), '王正字');
  assert.equal(fixedName(d, { studentNo: '999001', name: '王別字' }), '王別字');
  assert.ok(!('nameFixes' in d) && !('learnedAliases' in d.school) && !('attendanceCodes' in d.settings));
  assert.equal(new Set(rulesOf(d).map((r) => r.id)).size, 4);
  assert.equal(rulesLogOf(d).length, 4);
  // 存檔再開一次不會重搬
  const again = normalizeData(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(again.rules, d.rules);
  assert.deepEqual(again.rulesLog, d.rulesLog);
});

test('新增、修改、刪除都有紀錄；同一位置只有一條；編號不重用', () => {
  const d = emptyData();
  const code = (to) => saveRule(d, { kind: 'code', scope: { file: 'attendance' }, match: 'Ｘ', to });
  const a = code('absent');
  code('absent');
  assert.equal(rulesLogOf(d).length, 1);
  assert.equal(code('personal').id, a.id);
  assert.deepEqual(codesOf(d), { Ｘ: 'personal' });
  removeRule(d, a.id);
  assert.equal(removeRule(d, a.id), false);
  assert.notEqual(code('absent').id, a.id);
  assert.deepEqual(rulesLogOf(d).map((l) => l.act), ['add', 'edit', 'delete', 'add']);
});

test('停用的規則不套用', () => {
  const d = emptyData();
  saveRule(d, { kind: 'name', scope: { file: 'attendance', studentKey: 'no:1' }, match: '甲', to: '乙' });
  d.rules = d.rules.map((r) => ({ ...r, on: false }));
  assert.equal(nameRuleOf(d, 'no:1'), undefined);
});

test('開新學期只帶代碼對照，科目寫法與姓名改正和原本一樣不帶', () => {
  const next = carryOver(normalizeData(oldSave()), { year: 116, term: 1 });
  assert.deepEqual(codesOf(next), { Ｘ: 'absent' });
  assert.equal(rulesOf(next).length, 1);
});

test('停用與啟用有紀錄，停用的不套用', () => {
  const d = emptyData();
  const { id } = saveRule(d, { kind: 'code', scope: { file: 'attendance' }, match: 'Ｘ', to: 'absent' });
  assert.equal(setRuleOn(d, id, false), true);
  assert.equal(setRuleOn(d, id, false), false);
  assert.deepEqual(codesOf(d), {});
  assert.equal(setRuleOn(d, id, true), true);
  assert.deepEqual(codesOf(d), { Ｘ: 'absent' });
  assert.deepEqual(rulesLogOf(d).map((l) => l.act), ['add', 'off', 'on']);
});

test('匯出不帶姓名改正；匯入不蓋掉現有規則，衝突列出來；格式不對什麼都不改', () => {
  const file = JSON.parse(JSON.stringify(exportRules(normalizeData(oldSave()))));
  assert.deepEqual(file.rules.map((r) => r.kind).sort(), ['code', 'subject', 'subject']);
  assert.ok(!JSON.stringify(file).includes('王'));
  const d = emptyData();
  saveRule(d, { kind: 'code', scope: { file: 'attendance' }, match: 'Ｘ', to: 'personal' });
  const out = importRules(d, file);
  assert.deepEqual([out.added, out.same, out.conflicts.length], [2, 0, 1]);
  assert.deepEqual(codesOf(d), { Ｘ: 'personal' });
  assert.deepEqual(importRules(d, file).same, 2);
  const before = JSON.stringify(d);
  assert.throws(() => importRules(d, { zccRules: 1, rules: [file.rules[0], { kind: 'code' }] }), /沒有匯入/);
  assert.equal(JSON.stringify(d), before);
});
