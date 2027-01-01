// 三視角清單 A、D、E、F：全校動作只在全校視角；名冊與判定改變只看目前範圍。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, newClass } from '../app/model.js';
import { isSchoolView, viewFilter } from '../app/views/scope.js';
import { classesView, rosterIssues } from '../app/views/classes.js';
import { wipeButton } from '../app/views/wipe.js';
import { finalCard, finalLine } from '../app/views/finalcard.js';
import { verdictCard } from '../app/views/verdictcard.js';
import { scopeChanges } from '../app/verdicts.js';
import { overviewView } from '../app/views/overview.js';
import { finalize } from '../app/final.js';
import { demoData } from './helpers/demo-fixture.js';
import { computeAll, classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';

function data() {
  const d = emptyData();
  const mk = (name, grade, students) => Object.assign(newClass(name), { id: name, grade, students });
  d.classes = [
    mk('高一甲班', 10, [{ id: 'a1', seat: 1, studentNo: '9001', name: '虛構甲' }]),
    mk('高一乙班', 10, []),
    mk('高二甲班', 11, [{ id: 'c1', seat: 1, studentNo: '9003', name: '虛構丙' }]),
  ];
  d.currentClassId = '高一甲班';
  return d;
}
const SCHOOL = { cross: true, range: null };
const GRADE = { cross: true, range: { grade: 1 } };
const CLASS = { cross: false, range: null };
const appOf = (d, view) => ({ data: d, rev: 1, ui: { ...freshUi(), ...view } });

test('哪些算全校視角；年級的範圍含名單是空的班', () => {
  const d = data();
  assert.equal(isSchoolView(appOf(d, SCHOOL)), true);
  assert.equal(isSchoolView(appOf(d, GRADE)), false);
  assert.equal(isSchoolView(appOf(d, CLASS)), false);
  assert.equal(isSchoolView(appOf(emptyData(), CLASS)), true, '還沒有任何班時當全校');
  assert.equal(viewFilter(appOf(d, SCHOOL)), null);
  assert.deepEqual(d.classes.filter(viewFilter(appOf(d, GRADE))).map((c) => c.name), ['高一甲班', '高一乙班']);
  assert.deepEqual(d.classes.filter(viewFilter(appOf(d, CLASS))).map((c) => c.name), ['高一甲班']);
});

test('A：名冊全校全列；年級只列該年級；班級只有本班名單', () => {
  const d = data();
  const school = String(classesView(appOf(d, SCHOOL), { cross: true }));
  assert.match(school, /全校名冊/);
  assert.match(school, /高二甲班/);
  const grade = String(classesView(appOf(d, GRADE), { cross: true }));
  assert.match(grade, /高一名冊<\/h2><span class="small muted">2 班・1 人/);
  assert.match(grade, /高一乙班/);
  assert.doesNotMatch(grade, /高二甲班|全校名冊|data-action="class-add"/);
  assert.match(grade, /只顯示高一相關，共 2 班／全校 3 班/);
  const one = String(classesView(appOf(d, CLASS), {}));
  assert.match(one, /高一甲班的名單與設定/);
  assert.doesNotMatch(one, /高一乙班|高二甲班|全校名冊|cls-check/);
  assert.match(one, /只顯示高一甲班相關，共 1 班／全校 3 班/);
});

test('A：狀態列「還差幾班」也只看目前範圍', () => {
  const d = data();
  assert.equal(rosterIssues(d).length, 3, '沒有課表，三班都要補');
  assert.deepEqual(rosterIssues(d, viewFilter(appOf(d, GRADE))).map((r) => r.name).sort(), ['高一乙班', '高一甲班'].sort());
  assert.deepEqual(rosterIssues(d, viewFilter(appOf(d, CLASS))).map((r) => r.name), ['高一甲班']);
});

test('D：年級、班級視角不放「刪除全校…」', () => {
  const d = demoData();
  d.currentClassId = d.classes[0].id;
  for (const kind of ['calendar', 'moves', 'timetable']) {
    assert.match(String(wipeButton(appOf(d, SCHOOL), kind)), /data-action="wipe-open"/, kind);
    assert.equal(String(wipeButton(appOf(d, GRADE), kind)), '', kind);
    assert.equal(String(wipeButton(appOf(d, CLASS), kind)), '', kind);
  }
});

const row = (classId, level, was = 'near') => ({ classId, studentId: `${classId}1`, className: classId, seat: 1, name: '虛構生', subject: '數學', was: [was, 30, 93], now: [level, 32, 93], reason: '匯入缺曠檔' });
const model = () => ({ since: '2026-11-02T08:00:00.000Z', sources: ['匯入缺曠檔'], up: [row('高一甲班', 'all')], down: [row('高二甲班', 'near', 'all')], lost: 1 });

test('E：判定改變卡只過濾顯示；「知道了」只在全校', () => {
  const m = model();
  assert.equal(scopeChanges(m, null), m);
  const one = scopeChanges(m, ['高一甲班']);
  assert.deepEqual([one.up.length, one.down.length, one.lost, one.schoolTotal], [1, 0, 0, 2]);
  assert.equal(m.down.length, 1, '不改原本的資料');
  assert.equal(scopeChanges(m, ['高三甲班']), null);
  assert.equal(scopeChanges(null, ['高一甲班']), null);
  const html = String(verdictCard(one, { school: false }));
  assert.match(html, /判定改變 1 筆/);
  assert.match(html, /全校共 2 筆[\s\S]*data-action="view-school"/);
  assert.doesNotMatch(html, /verdict-ack|高二甲班|本來已達/);
  assert.match(String(verdictCard(m)), /data-action="verdict-ack"/);
});

test('F：定案卡只在全校視角；其他視角一行狀態', () => {
  const d = demoData();
  d.currentClassId = d.classes[0].id;
  const page = (view) => {
    const app = appOf(d, view);
    app.verdictModel = null;
    const members = d.classes;
    if (!view.cross) return String(overviewView(app, classView(d, d.classes[0]), computeAll(d, 1, [d.classes[0]]).classes[0].result));
    const pseudo = { id: '__all__', name: '全校', members, timetableVersions: members.flatMap((x) => classView(d, x).timetableVersions) };
    return String(overviewView(app, pseudo, computeAll(d, 1, members), { cross: true }));
  };
  assert.match(page(SCHOOL), /class="card final-card/);
  const one = page(CLASS);
  assert.doesNotMatch(one, /final-card|data-action="final-do"/);
  assert.match(one, /學期最終定案：尚未定案[\s\S]*到全校查看/);
  d.operator = '承辦甲';
  finalize(d, [{ code: 'x', label: 'x', ok: true, detail: [] }]);
  assert.match(String(finalLine(appOf(d, CLASS), '115-1')), /115-1 學期最終定案：已定案/);
  assert.doesNotMatch(page(CLASS), /data-action="final-unlock"/);
  assert.match(String(finalCard(appOf(d, SCHOOL), '115-1')), /data-action="final-unlock"/);
});
