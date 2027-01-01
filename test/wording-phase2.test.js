// 介面文字第二階段（#244～#254）：文字要跟著設定與資料狀態走（虛構資料）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { studentView, verdictBar } from '../app/views/student.js';
import { helpSide } from '../app/views/shell.js';
import { settingsView } from '../app/views/settings.js';
import { periodsText, pmText } from '../src/wording.js';

const setup = (patch = {}) => {
  const d = demoData();
  Object.assign(d.settings, patch);
  const c = classView(d, d.classes[0]);
  const app = { data: d, ui: { ...freshUi() }, rev: 1 };
  return { d, c, app, r: compute(d, c, 1) };
};

test('#244 預警文字跟著設定的門檻走（1/4、1/5、1/6）', () => {
  for (const denominator of [4, 5, 6]) {
    const { app, c, r } = setup({ near: { numerator: 1, denominator } });
    const all = r.students.map((st) => String(studentView(app, c, r, st.student.id))).join('');
    for (const other of [4, 5, 6].filter((n) => n !== denominator)) assert.ok(!all.includes(`缺課達 1/${other}）`) || other === denominator + 1, `門檻 1/${denominator} 不該寫 1/${other}`);
  }
});

test('#244 計入節次與休業式下午依設定寫出', () => {
  assert.equal(periodsText([1, 2, 3, 4, 5, 6, 7]), '第 1～7 節');
  assert.equal(periodsText([1, 2, 4, 6]), '第 1、2、4、6 節');
  assert.equal(pmText(4), '第 5～7 節');
  assert.equal(pmText(3), '第 4～7 節');
  const { app, c, r } = setup({ countedPeriods: [1, 2, 3, 4, 5, 6], amLast: 3 });
  assert.ok(String(helpSide('leave', app.data)).includes('在第 1～6 節才計入缺課'));
  const help = String(helpSide('calendar', app.data));
  assert.ok(help.includes('下午第 4～7 節不列入'));
  app.ui.setTab = 'rules';
  assert.ok(!String(settingsView(app, c, r)).includes('下午第 5～7 節固定'));
});

const sub = (level, hold) => ({ subject: `科${level}`, hold: hold ? [{ message: '合成待確認' }] : [], modes: { broad: { noExclusion: { level, numerator: 3, total: 18 } } } });
const bar = (subjects, extra = {}) => String(verdictBar({ subjects }, { mode: 'broad', variant: 'noExclusion', near: { numerator: 1, denominator: 4 }, ...extra }));

test('#245 缺資料、暫停判定、只有提醒都不顯示綠色安心訊息', () => {
  const held = bar([sub('safe', true), sub('safe', true)]);
  assert.ok(held.includes('暫停判定') && !held.includes('status-bar ok'));
  const partial = bar([sub('safe', true), sub('safe')]);
  assert.ok(partial.includes('另 1 科暫停判定') && !partial.includes('status-bar ok'));
  const none = bar([sub('safe')], { noData: true });
  assert.ok(none.includes('還沒有缺曠資料') && !none.includes('status-bar ok'));
  const remind = bar([sub('remind')]);
  assert.ok(remind.includes('提醒門檻') && remind.includes('1/5') && !remind.includes('status-bar ok'));
  assert.ok(bar([sub('safe')]).includes('status-bar ok'));
  assert.ok(bar([sub('near'), sub('safe', true)]).includes('另 1 科暫停判定'));
});

test('結論列把改判「不以零分計」的科目和要 0 分的分開算', () => {
  const two = [sub('reached'), { ...sub('reached'), subject: '科改' }];
  const mixed = bar(two, { waived: new Set(['科改']) });
  assert.ok(mixed.includes('status-bar danger') && mixed.includes('✕ 1 科已達 1/3（要 0 分）'));
  assert.ok(mixed.includes('另 1 科改判：不以零分計（科改 3／18）'));
  assert.ok(mixed.includes('<span>科reached 3／18</span>'), '紅字那段只列要 0 分的科目');
  const all = bar(two, { waived: new Set(['科改', '科reached']) });
  assert.ok(all.includes('status-bar info') && !all.includes('status-bar danger') && !all.includes('要 0 分'));
  assert.ok(all.includes('● 2 科已達 1/3，改判：不以零分計') && all.includes('科改 3／18'));
  assert.ok(bar(two).includes('✕ 2 科已達 1/3（要 0 分）'));
});

test('結論列寫出要 0 分的科目合計幾學分（改判的不算；有一科看不出學分就不寫）', () => {
  const two = [sub('reached'), { ...sub('reached'), subject: '科乙' }];
  const credits = new Map([['科reached', 3], ['科乙', 2]]);
  assert.ok(bar(two, { credits }).includes('✕ 2 科已達 1/3（共 5 學分，要 0 分）'));
  assert.ok(bar(two, { credits, waived: new Set(['科乙']) }).includes('✕ 1 科已達 1/3（共 3 學分，要 0 分）'));
  assert.ok(bar(two, { credits: new Map([['科reached', 3]]) }).includes('✕ 2 科已達 1/3（要 0 分）'));
  const { app, c, r } = setup();
  const pages = r.students.map((st) => String(studentView(app, c, r, st.student.id))).filter((x) => x.includes('要 0 分）'));
  assert.ok(pages.length && pages.every((x) => /科已達 1\/3（共 \d+ 學分，要 0 分）/.test(x)));
});

test('學生頁依最新一筆申復結果決定結論列', () => {
  const { d, c, app, r } = setup();
  const st = r.students.find((s) => s.subjects.some((x) => !x.hold?.length && x.modes[r.meta.officialMode ?? 'broad']?.noExclusion.level === 'reached'));
  const page = () => String(studentView(app, c, r, st.student.id));
  const names = st.subjects.map((s) => s.subject);
  d.appeals = names.map((subject, i) => ({ id: `a${i}`, classId: c.id, studentId: st.student.id, subject, date: '2026-01-05', result: 'changed', basis: '虛構決議' }));
  assert.ok(!page().includes('要 0 分）') && page().includes('科已達 1/3，改判：不以零分計'));
  d.appeals.push(...names.map((subject, i) => ({ id: `b${i}`, classId: c.id, studentId: st.student.id, subject, date: '2026-01-06', result: 'upheld', basis: '虛構決議' })));
  assert.ok(page().includes('要 0 分）'));
});

