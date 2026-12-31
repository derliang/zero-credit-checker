// 學生對應規則（#319，改「是誰」）：確認前暫停判定、自動檢查、衝突、資料指紋。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { attendanceState, engineInput, normalizeData } from '../app/model.js';
import { applyAttendanceImport, classRuleHits, matchStudents, readAttendanceFile, studentRuleHits, withFixes } from '../app/attendance.js';
import { exportRules, ruleLevel, ruleStamp, rulesOf, saveRule, setRuleOn } from '../app/rules.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '101', clsName: '高一甲班', date: '2026-09-07', cells: { 1: '曠' } };
const read = (...people) => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...people.map((p) => attendanceRow({ ...A, ...p }))] }]), '缺曠.xls');
const WRONG = { seat: 1, no: '815001', name: '林一帆' };

function setup() {
  const d = demoData();
  const cls = d.classes[0];
  const rule = saveRule(d, { kind: 'student', scope: { file: 'attendance', classKey: cls.classKey }, match: '815001', to: '915001' });
  return { d, cls, rule };
}
const why = (d, r) => [...studentRuleHits(d, r.analysis).values()].map((x) => x.why);
const store = (d, r) => applyAttendanceImport(d, r.imp, r.analysis, { id: 'att1', now: '2026-12-14T00:00:00Z' });
const state = (d, cls) => {
  const att = attendanceState(d, cls);
  return { held: att.unreadable.map((x) => x.studentId), sent: att.absences.map((x) => x.studentId), text: att.unreadable.map((x) => x.invalidReason).join() };
};

test('沒確認：不算給任何人，那位學生暫停判定', () => {
  const { d, cls } = setup();
  const r = read(WRONG);
  assert.deepEqual(why(d, r), ['unconfirmed']);
  assert.equal(matchStudents(d, r.analysis).size, 0);
  store(d, r);
  const s = state(d, cls);
  assert.deepEqual([s.held, s.sent], [['s1'], []]);
  assert.match(s.text, /規則 R\d+.*還沒有確認/);
});

test('這份檔案確認過：算給那位學生；存檔再開仍然算；下一份檔案要重新確認', () => {
  const { d, cls, rule } = setup();
  const r = withFixes(read(WRONG), { ruleOk: [ruleStamp(rule)] });
  store(d, r);
  assert.deepEqual([state(d, cls).held, state(d, cls).sent], [[], ['s1']]);
  const again = normalizeData(JSON.parse(JSON.stringify(d)));
  assert.deepEqual(state(again, again.classes[0]).sent, ['s1']);
  assert.deepEqual(why(d, read({ ...WRONG, date: '2026-09-08' })), ['unconfirmed']);
});

test('停用或改了指到的人：已確認的匯入跟著重算', () => {
  const { d, cls, rule } = setup();
  store(d, withFixes(read(WRONG), { ruleOk: [ruleStamp(rule)] }));
  assert.deepEqual(state(d, cls).sent, ['s1']);
  saveRule(d, { kind: 'student', scope: rule.scope, match: '815001', to: '915002' });
  assert.deepEqual([state(d, cls).held, state(d, cls).sent], [['s2'], []]);   // 姓名不同、確認也不算數
  setRuleOn(d, rule.id, false);
  // 沒有規則了：回到原本「學號對不到、座號對得到」的暫停判定
  assert.match(state(d, cls).text, /改用班級＋座號/);
});

test('和新資料矛盾：姓名、班級不同，或學號已是別人的，即使確認過也不套用', () => {
  const { d, rule } = setup();
  const ok = { ruleOk: [ruleStamp(rule)] };
  const check = (p, reason) => {
    const r = withFixes(read(p), ok);
    assert.deepEqual(why(d, r), [reason]);
  };
  check({ ...WRONG, name: '別名字' }, 'name');
  check({ ...WRONG, name: '' }, 'name');
  check({ ...WRONG, cls: '102', clsName: '高一乙班' }, 'class');
  d.classes[0].students.push({ id: 'sx', seat: 30, studentNo: '815001', name: '林一帆' });
  const r = withFixes(read(WRONG), ok);
  assert.deepEqual(why(d, r), ['owned']);
  assert.equal([...matchStudents(d, r.analysis).values()][0].student.id, 'sx');
});

test('規則指的學生不在名單上：不套用', () => {
  const { d, rule } = setup();
  d.classes[0].students = d.classes[0].students.filter((s) => s.id !== 's1');
  const r = withFixes(read(WRONG), { ruleOk: [ruleStamp(rule)] });
  assert.deepEqual(why(d, r), ['target']);
  assert.equal(matchStudents(d, r.analysis).size, 0);
});

test('一對多：檔案裡兩個號碼指到同一位就都不套用', () => {
  const { d, rule } = setup();
  const r = withFixes(read(WRONG, { seat: 1, no: '915001', name: '林一帆', cells: { 2: '曠' } }), { ruleOk: [ruleStamp(rule)] });
  assert.deepEqual(why(d, r), ['many']);
});

test('衝突在新增時擋下；分級；匯出不帶學生對應', () => {
  const { d, rule } = setup();
  const add = (match, to, scope = rule.scope) => saveRule(d, { kind: 'student', scope, match, to });
  assert.throws(() => add('715001', '915001'), /同一位學生/);
  assert.throws(() => add('915002', '915002'), /不需要規則/);
  assert.throws(() => add('715001', '915002', { file: 'attendance' }), /限定在一個班/);
  assert.equal(rulesOf(d).length, 1);
  assert.equal(ruleLevel(rule), 3);
  assert.deepEqual(exportRules(d).rules, []);
});

test('資料指紋：有學生對應規則才帶，只帶這一班的', () => {
  const { d, cls, rule } = setup();
  assert.deepEqual(engineInput(d, cls).rules, [ruleStamp(rule)]);
  setRuleOn(d, rule.id, false);
  assert.ok(!('rules' in engineInput(d, cls)));
});

// ---- 班名對應（改「哪一班」）：缺曠檔沒有學號、班級寫成名單不認得的樣子

const ODD = { cls: '', clsName: '一年甲班', seat: 1, no: '', name: '林一帆' };
function classSetup() {
  const d = demoData();
  const cls = d.classes[0];
  const rule = saveRule(d, { kind: 'class', scope: { file: 'attendance' }, match: '一年甲班', to: cls.classKey });
  return { d, cls, rule };
}
const classWhy = (d, r) => [...classRuleHits(d, r.analysis).values()].map((x) => x.why);

test('班名對應沒確認：不算給任何人，座號對得到的那位暫停判定', () => {
  const { d, cls } = classSetup();
  const r = read(ODD);
  assert.deepEqual(classWhy(d, r), ['unconfirmed']);
  assert.equal(matchStudents(d, r.analysis).size, 0);
  store(d, r);
  assert.deepEqual([state(d, cls).held, state(d, cls).sent], [['s1'], []]);
});

test('班名對應確認過：照座號對到那一班；停用後回到沒有規則的樣子', () => {
  const { d, cls, rule } = classSetup();
  store(d, withFixes(read(ODD), { ruleOk: [ruleStamp(rule)] }));
  assert.deepEqual([state(d, cls).held, state(d, cls).sent], [[], ['s1']]);
  assert.deepEqual(engineInput(d, cls).rules, [ruleStamp(rule)]);
  setRuleOn(d, rule.id, false);
  assert.deepEqual([state(d, cls).held, state(d, cls).sent], [[], []]);
});

test('班名對應：座號超過那班人數就整條不套用；名單認得的班名新增時擋下', () => {
  const { d, cls, rule } = classSetup();
  const r = withFixes(read(ODD, { ...ODD, seat: 90, name: '虛構生' }), { ruleOk: [ruleStamp(rule)] });
  assert.deepEqual(classWhy(d, r), ['seatover']);
  assert.equal(matchStudents(d, r.analysis).size, 0);
  assert.throws(() => saveRule(d, { kind: 'class', scope: { file: 'attendance' }, match: cls.name, to: '別班' }), /已經是/);
  assert.equal(ruleLevel(rule), 2);
});
