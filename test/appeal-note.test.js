// 申復改判「不以零分計」：照算在已達 1/3、人數不變，名單上在該科旁加註（使用者 2027-01-01）。虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView } from '../app/model.js';
import { freshUi, officialResult } from '../app/ui.js';
import { officialModeOf } from '../src/constants.js';
import { addAppeal } from '../app/decisions.js';
import { waivedNote, waivedTag, WAIVED_TEXT } from '../app/decisionlist.js';
import { overviewView } from '../app/views/overview.js';
import { homeModel } from '../app/home.js';
import { leaveView } from '../app/views/leave.js';

function reachedOne(data) {
  const mode = officialModeOf(data.settings.mode);
  for (const cls of data.classes) {
    const result = compute(data, cls);
    for (const st of result.students ?? []) {
      const sr = st.subjects.find((x) => !x.hold?.length && officialResult(x, 'noExclusion', mode).reached);
      if (sr) return { cls, result, studentId: st.student.id, subject: sr.subject };
    }
  }
  return null;
}
const appOf = (data, ui = {}) => ({ data, rev: 1, ui: { ...freshUi(), ...ui }, route: { name: 'overview', params: {} } });
const view = (data, x, ui) => String(overviewView(appOf(data, ui), classView(data, x.cls), compute(data, x.cls)));

test('結論名單：改判的科目照列在已達 1/3，人數不變，科目旁加註', () => {
  const data = demoData();
  const x = reachedOne(data);
  assert.ok(x, '虛構資料要有人已達 1/3');
  const before = view(data, x);
  const count = (s) => s.match(/<h2>✕ 已達 1\/3<\/h2><span class="small muted">([^<]*)</)[1];
  assert.doesNotMatch(before, /改判：不以零分計/);
  addAppeal(data, { classId: x.cls.id, studentId: x.studentId, subject: x.subject, date: '2027-01-01', result: 'changed', basis: '申評會決議' });
  assert.equal(waivedNote(data, x.cls.id, x.studentId, x.subject), WAIVED_TEXT);
  data.rev = (data.rev ?? 0) + 1;
  const after = view(data, x);
  assert.equal(count(after), count(before), '人數不變');
  const card = after.slice(after.indexOf('id="ov-reached"'), after.indexOf('id="ov-near"'));
  assert.match(card, /<span class="tag waived">改判：不以零分計<\/span>/);
});

test('維持原判定不加註', () => {
  const data = demoData();
  const x = reachedOne(data);
  addAppeal(data, { classId: x.cls.id, studentId: x.studentId, subject: x.subject, date: '2027-01-01', result: 'upheld', basis: '申評會決議' });
  assert.equal(String(waivedTag(data, x.cls.id, x.studentId, x.subject)), '');
});

test('首頁模型的班級帶 id，列印名單才查得到改判', () => {
  const data = demoData();
  const model = homeModel(data, 1, { classIds: data.classes.map((c) => c.id) });
  assert.deepEqual(model.classes.map((c) => c.id).sort(), data.classes.map((c) => c.id).sort());
});

test('請假與缺曠名單：科數不變，旁邊寫出改判的科目', () => {
  const data = demoData();
  const x = reachedOne(data);
  const render = () => String(leaveView(appOf(data), classView(data, x.cls), compute(data, x.cls), {}));
  const pills = (s) => s.match(/<span class="pill danger">✕ \d+ 科<\/span>/g);
  const before = render();
  addAppeal(data, { classId: x.cls.id, studentId: x.studentId, subject: x.subject, date: '2027-01-01', result: 'changed', basis: '申評會決議' });
  data.rev = (data.rev ?? 0) + 1;
  const after = render();
  assert.deepEqual(pills(after), pills(before));
  assert.ok(after.includes(`<span class="tag waived">${x.subject} 改判：不以零分計</span>`));
});
