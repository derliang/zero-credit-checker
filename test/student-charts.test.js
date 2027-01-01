// #427 U5：學生頁與單科明細的圖（DESIGN.md §53.3）。圖只整理引擎結果，數字要和判定一致。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView, marksOf, modeRulesOf } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { studentView } from '../app/views/student.js';
import { subjectView } from '../app/views/subject.js';
import { studentCharts, subjectCharts } from '../app/views/studentcharts.js';
import {
  projectReach, cumulativeByWeek, denominatorSteps, creditShare, studentCalendar, dataWeek, remainingLessons,
} from '../app/studentcharts.js';
import { weekCount } from '../src/weeks.js';

const d = demoData();
const c = Object.values(d.classes)[0];
const result = compute(d, classView(d, c));
const app = (ui = {}) => ({ data: d, ui: { ...freshUi(), ...ui }, rev: 1 });
const modes = Object.keys(result.students[0].subjects[0].modes);

test('推估：資料不到兩週、已達、最近沒缺課都不推估；用最近 4 週平均', () => {
  assert.equal(projectReach([0, 2], 1, 10, 20), null);
  assert.equal(projectReach([0, 5, 10], 2, 10, 20), null);
  assert.equal(projectReach([0, 1, 1, 1, 1, 1, 1], 6, 10, 20), null);
  assert.deepEqual(projectReach([0, 0, 0, 2, 4, 6, 8], 6, 12, 20), { from: 6, span: 4, speed: 2, week: 8, within: true });
  assert.equal(projectReach([0, 1, 2], 2, 40, 20).within, false);
});

test('累計曲線的終點等於引擎算出的缺課節數', () => {
  for (const st of result.students) {
    for (const sr of st.subjects) {
      for (const mode of modes) {
        for (const variant of Object.keys(sr.modes[mode]).filter((k) => sr.modes[mode][k]?.numerator != null)) {
          const cum = cumulativeByWeek(d, result, st.student.id, sr.subject, mode, variant);
          assert.equal(cum.length, weekCount(d) + 1);
          assert.equal(cum.at(-1), sr.modes[mode][variant].numerator, `${st.student.id} ${sr.subject} ${mode} ${variant}`);
        }
      }
    }
  }
});

test('拆解圖：原定節數加減各段等於應出席節數', () => {
  const rules = modeRulesOf(d);
  for (const st of result.students) {
    for (const sr of st.subjects) {
      const subject = result.subjects.find((s) => s.subject === sr.subject);
      for (const mode of modes) {
        const variant = freshUi().variant;
        const r = denominatorSteps(subject, sr, mode, variant, rules, {});
        assert.equal(r.base + r.steps.reduce((n, s) => n + s.n, 0), r.total, `${sr.subject} ${mode}`);
        assert.equal(r.total, sr.modes[mode][variant].total);
      }
    }
  }
});

test('學分占比：已達＋預警不超過總學分；暫停判定不算進缺課比例', () => {
  const st = result.students[0];
  const variant = freshUi().variant;
  const share = creditShare(result, st, modes[0], variant);
  assert.ok(share.reachedCredits + share.nearCredits <= share.total);
  const held = { ...st, subjects: st.subjects.map((s) => ({ ...s, hold: ['測試'] })) };
  const none = creditShare(result, held, modes[0], variant);
  assert.equal(none.lessons, 0);
  assert.equal(none.reachedCredits + none.nearCredits, 0);
  assert.equal(none.held.length, st.subjects.length);
});

test('缺曠日曆：格子加週末的節數等於清單節數；沒有缺曠就是第 0 週', () => {
  for (const st of result.students) {
    const cal = studentCalendar(d, classView(d, c), result, st.student.id, '2027-01-20');
    const inGrid = cal.weeks.flatMap((w) => w.days).reduce((n, x) => n + x.list.length, 0);
    assert.equal(inGrid + cal.weekend, cal.leaves.length);
    assert.equal(cal.weeks.length, weekCount(d));
  }
  assert.equal(dataWeek(d, { absences: [] }, ''), 0);
  assert.ok(marksOf(d, c).dayMarks.length > 0);
});

test('本學期還剩：只算指定日期之後的節數', () => {
  const st = result.students[0];
  const subject = result.subjects[0];
  assert.equal(remainingLessons(subject, st.student, modes[0], '2027-12-31'), 0);
  assert.ok(remainingLessons(subject, st.student, modes[0], '2026-01-01') > 0);
});

test('學生頁圖表卡：三個頁籤；表格版欄序週次→日期→節次；推估要標「推估」', () => {
  const st = result.students[0];
  const opts = { mode: modes[0], variant: freshUi().variant, through: '2026-12-18', today: '2026-12-18' };
  const page = (ui) => String(studentCharts(app(ui), classView(d, c), result, st, opts));
  const first = page();
  assert.match(first, /缺曠日曆/);
  assert.match(first, /各科離 1\/3 多遠/);
  assert.match(first, /學分與缺課比例/);
  assert.match(page({ stucTable: 'calendar' }), /<th>週次<\/th><th>日期<\/th><th>節次<\/th>/);
  const margin = page({ stucTab: 'margin' });
  assert.match(margin, /本學期還剩/);
  for (const line of margin.match(/照最近[^<]*/g) ?? []) assert.match(line, /（推估）/);
  assert.match(page({ stucTab: 'credit' }), /學期缺課比例/);
});

test('單科圖表卡：累計曲線是主圖；拆解圖只列目前的算法', () => {
  const st = result.students[0];
  const sr = st.subjects[0];
  const subject = result.subjects.find((s) => s.subject === sr.subject);
  const opts = { mode: modes[0], variant: freshUi().variant, through: '2026-12-18', rules: modeRulesOf(d), types: {} };
  const page = (ui) => String(subjectCharts(app(ui), result, st, subject, sr, opts));
  assert.match(page(), /cum-chart/);
  const steps = page({ subjcTab: 'steps' });
  assert.match(steps, /原定節數/);
  assert.equal(steps.match(/class="step-row total"/g).length, 1);
});

test('學生頁和單科頁放得進圖表卡；單科逐週表預設收合、列印仍在', () => {
  const st = result.students[0];
  const a = app();
  assert.match(String(studentView(a, classView(d, c), result, st.student.id)), /・圖表/);
  const html = String(subjectView(a, classView(d, c), result, st.student.id, st.subjects[0].subject));
  assert.match(html, /・圖表/);
  assert.match(html, /data-key="subjWeeks"/);
  assert.match(html, /cols screen-hidden/);
});
