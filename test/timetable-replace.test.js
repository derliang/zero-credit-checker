// 同一生效日重匯修正過的課表：問要不要取代舊版本。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTimetableImport, sameDateVersions } from '../app/school.js';
import { emptyData, newClass, compute } from '../app/model.js';
import { importDialog } from '../app/views/importview.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-10-30' };
const cells = (subject) => ({ 1: { 1: { subject, teacher: '王虛構' } } });
/** startDate 給值＝備註標了生效日 */
const tt = (subject, startDate = null, key = '甲') => ({
  fileName: `${subject}.docx`, warnings: [], skipped: [],
  classes: [{ classKey: key, className: `${key}班`, grade: 1, warnings: [], version: { label: subject, startDate: startDate ?? SEM.startDate, endDate: SEM.endDate, startsFromRemark: !!startDate, endsAtSemesterEnd: true, cells: cells(subject) } }],
});
const data = () => { const d = emptyData(); d.semester = { ...SEM, label: '' }; return d; };
const imp = (d, t, opts) => applyTimetableImport(d, t, [], { semester: SEM, ...opts });
const versions = (d) => d.school.classes.甲.timetableVersions.map((v) => [v.cells[1][1].subject, v.startDate, v.endDate]);

test('找出同一生效日、內容不同的班；相同內容、不同生效日不問', () => {
  const d = data();
  imp(d, tt('數學'));
  assert.deepEqual(sameDateVersions(d, tt('數學'), SEM), []);
  assert.deepEqual(sameDateVersions(d, tt('國文', '2026-10-01'), SEM), []);
  assert.deepEqual(sameDateVersions(d, tt('國文', null, '乙'), SEM), []);
  // 沒有任何日期的檔要先填生效日；填開學日才是「同一天」
  assert.deepEqual(sameDateVersions(d, tt('國文'), SEM), []);
  assert.deepEqual(sameDateVersions(d, tt('國文'), SEM, SEM.startDate).map((s) => [s.className, s.startDate, s.old.length]), [['甲班', SEM.startDate, 1]]);
  // 備註寫「開學日起」和沒寫是同一天
  assert.equal(sameDateVersions(d, tt('國文', SEM.startDate), SEM).length, 1);
});

test('取代：只剩新版本，不再重疊；其他生效日的版本不動', () => {
  const d = data();
  imp(d, tt('數學'));
  imp(d, tt('物理', '2026-10-01'));
  const out = imp(d, tt('國文'), { replaceSameDate: true, from: SEM.startDate });
  assert.equal(out.replaced, 1);
  assert.deepEqual(versions(d), [['國文', '2026-08-31', '2026-09-30'], ['物理', '2026-10-01', '2026-10-30']]);
  const c = newClass('甲班');
  d.classes = [c];
  assert.ok(!compute(d, c, 1).anomalies.some((a) => a.code === 'timetable_version_overlap'));
});

test('兩份都保留：和以前相同（重疊並提示），之後選取代可以收掉', () => {
  const d = data();
  imp(d, tt('數學'));
  imp(d, tt('國文'), { from: SEM.startDate });
  assert.equal(versions(d).length, 2);
  const c = newClass('甲班');
  d.classes = [c];
  assert.ok(compute(d, c, 1).anomalies.some((a) => a.code === 'timetable_version_overlap'));
  imp(d, tt('國文'), { replaceSameDate: true });
  assert.deepEqual(versions(d), [['國文', SEM.startDate, SEM.endDate]]);
});

test('學期還沒設定：同一生效日的重匯一樣會問、也能取代', () => {
  const d = emptyData();
  applyTimetableImport(d, tt('數學'), []);
  applyTimetableImport(d, tt('物理', '2026-10-01'), []);
  assert.equal(sameDateVersions(d, tt('國文', '2026-10-01'), null).length, 1);
  applyTimetableImport(d, tt('國文', '2026-10-01'), [], { replaceSameDate: true });
  assert.deepEqual(d.school.classes.甲.timetableVersions.map((v) => v.cells[1][1].subject), ['數學', '國文']);
});

test('預覽：有衝突時要先選才能套用；沒有衝突不出現', () => {
  const d = data();
  const view = (t, choice) => String(importDialog({ data: d, ui: { ...freshUi(), imp: { tt: t }, impTtReplace: choice, impTtFrom: SEM.startDate } }));
  assert.doesNotMatch(view(tt('數學'), ''), /tt-replace/);
  imp(d, tt('數學'));
  const asking = view(tt('國文'), '');
  assert.match(asking, /要取代舊版本嗎/);
  assert.match(asking, /data-action="tt-apply" disabled/);
  assert.doesNotMatch(view(tt('國文'), 'replace'), /data-action="tt-apply" disabled/);
});
