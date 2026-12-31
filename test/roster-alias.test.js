// 名單匯入套用班名對應（#319）：認不出班名的列另外留著，指定或照規則併到某一班。全部使用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeXlsx } from './helpers/xlsx-builder.js';
import { parseRosterFile } from '../src/import/index.js';
import { addRoster, rosterFileCandidates } from '../app/importbatch.js';
import { keepPick, noChoices, pickClass, rememberRosterPicks, rosterAliases, rosterClassOptions, toggleRule } from '../app/rulepicks.js';
import { classRulesOf, ruleStamp, saveRule } from '../app/rules.js';
import { emptyData, newClass } from '../app/model.js';

const HEAD = ['班級', '座號', '學號', '姓名'];
const parse = (rows, extra = {}) => parseRosterFile(makeXlsx([{ name: '名單', rows: [HEAD, ...rows], ...extra }]));
const sample = () => parse([
  ['高一甲班', 1, '900001', '王小明'],
  ['101', 2, '900002', '陳小華'],
  ['', 3, '900003', '林美麗'],
]);
const studentNos = (roster) => roster.classes.map((c) => [c.classKey, c.students.map((s) => s.studentNo)]);
const dataWithClass = () => {
  const data = emptyData();
  data.classes = [newClass('高一甲班')];
  return data;
};

test('認不出班名的列（含合併儲存格的下一列）另外留著；隱藏列、刪除線不留', async () => {
  const roster = await parse([
    ['高一甲班', 1, '900001', '王小明'],
    ['101', 2, '900002', '陳小華'],
    ['', 3, '900003', '林美麗'],
    ['101', 4, '900004', '藏起來'],
    ['101', 5, '900005', { v: '張轉出', struck: true }],
    ['高一甲班', 6, '900006', '李大同'],
  ], { hiddenRows: [4] });
  assert.deepEqual(roster.unknown.map((u) => [u.writing, u.students.map((s) => s.studentNo)]), [['101', ['900002', '900003']]]);
  assert.deepEqual(studentNos(roster).map(([, nos]) => nos), [['900001', '900006']]);
  assert.equal(roster.problems.filter((p) => p.writing === '101').length, 2);
  assert.equal(roster.problems.filter((p) => !p.writing).length, 2);
});

test('沒有認不出的班名時 unknown 是空的，名單原樣傳回', async () => {
  const roster = await parse([['高一甲班', 1, '900001', '王小明']]);
  assert.deepEqual(roster.unknown, []);
  const out = rosterAliases(dataWithClass(), roster);
  assert.equal(out.roster, roster);
  assert.deepEqual([out.applied, out.unknown], [[], []]);
});

test('沒指定不匯入；指定後併到那一班，原名單不改動，問題清單拿掉已處理的列', async () => {
  const data = dataWithClass();
  const roster = await sample();
  const before = JSON.stringify(roster);
  const none = rosterAliases(data, roster);
  assert.equal(none.roster, roster);
  assert.deepEqual(none.unknown, [{ writing: '101', cells: 2, pick: null }]);

  const [{ classKey }] = rosterClassOptions(data, roster);
  const out = rosterAliases(data, roster, pickClass(noChoices(), '101', classKey));
  assert.deepEqual(studentNos(out.roster), [[classKey, ['900001', '900002', '900003']]]);
  assert.equal(out.roster.problems.length, 0);
  assert.equal(JSON.stringify(roster), before);

  const { groups } = rosterFileCandidates(data, out.roster);
  addRoster(data, groups, groups.map((g) => g.key));
  assert.deepEqual(data.classes[0].students.map((s) => s.studentNo), ['900001', '900002', '900003']);
});

test('併過去時學號重複的不再讀一次，列出原因', async () => {
  const data = dataWithClass();
  const roster = await parse([['高一甲班', 1, '900001', '王小明'], ['101', 2, '900002', '陳小華']]);
  roster.unknown[0].students.push({ ...roster.unknown[0].students[0], studentNo: '900001' });
  const [{ classKey }] = rosterClassOptions(data, roster);
  const out = rosterAliases(data, roster, pickClass(noChoices(), '101', classKey));
  assert.deepEqual(studentNos(out.roster), [[classKey, ['900001', '900002']]]);
  assert.match(out.roster.problems.map((p) => p.reason).join('；'), /學號 900001 重複/);
});

test('已有班名對應規則：預設套用，「這次不要用」就不併', async () => {
  const data = dataWithClass();
  const roster = await sample();
  const [{ classKey }] = rosterClassOptions(data, roster);
  saveRule(data, { kind: 'class', scope: { file: 'attendance' }, match: '101', to: classKey });
  const [rule] = classRulesOf(data);

  const on = rosterAliases(data, roster);
  assert.deepEqual(on.applied.map((a) => [a.cells, a.on, a.cls.name]), [[2, true, '高一甲班']]);
  assert.deepEqual(on.unknown, []);
  assert.deepEqual(studentNos(on.roster), [[classKey, ['900001', '900002', '900003']]]);

  const off = rosterAliases(data, roster, toggleRule(noChoices(), ruleStamp(rule), 2, false));
  assert.deepEqual(off.applied.map((a) => a.on), [false]);
  assert.equal(off.roster, roster);
});

test('rememberRosterPicks：「以後都這樣」才記成規則，和現有班名衝突的不記', async () => {
  const data = dataWithClass();
  data.classes.push(newClass('高一乙班'));
  const roster = await sample();
  const [a, b] = rosterClassOptions(data, roster);
  const picked = pickClass(noChoices(), '101', a.classKey);

  rememberRosterPicks(data, roster, keepPick(picked, 'cls', '101', false));
  assert.equal(classRulesOf(data).length, 0);

  rememberRosterPicks(data, roster, picked);
  assert.deepEqual(classRulesOf(data).map((r) => [r.match, r.to]), [['101', a.classKey]]);

  const clash = { ...roster, unknown: [{ writing: a.classKey, sheet: '名單', students: [] }] };
  rememberRosterPicks(data, clash, pickClass(noChoices(), a.classKey, b.classKey));
  assert.equal(classRulesOf(data).length, 1);
});
