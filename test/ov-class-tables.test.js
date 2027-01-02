// 班級總表（使用者 2026-12-29）：只列該班有上的科目；全校視角不放矩陣（#505，見 home-merge.test.js）。範例資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { normalizeData, computeAll, compute, classView, trackedClasses } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { overviewView } from '../app/views/overview.js';

const data = () => {
  const d = normalizeData(demoData());
  // 讓第二班少一科：課表裡拿掉「數學」
  const [, b] = trackedClasses(d);
  for (const v of d.school.classes[b.classKey].timetableVersions) {
    for (const day of Object.values(v.cells)) for (const [p, c] of Object.entries(day)) if (c?.subject === '數學') delete day[p];
  }
  return d;
};
const heads = (html) => [...html.matchAll(/<div class="s">(?:<span[^>]*>! <\/span>)?([^<]+)<\/div>/g)].map((m) => m[1]);

test('看單一班：一張表，只列這班有上的科目', () => {
  const d = data();
  const c = trackedClasses(d)[1];
  const out = String(overviewView({ data: d, rev: 2, ui: { ...freshUi(), ovMatrix: true } }, classView(d, c), compute(d, c, 2)));
  assert.doesNotMatch(out, /class="ov-class"/);
  assert.ok(heads(out).length > 1 && !heads(out).includes('數學'));
});
