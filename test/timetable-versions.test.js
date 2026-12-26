// 「新增班級課表」：課表版本可以一直加（E），且不覆蓋其他班或舊版本（D）。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTimetableImport, planTimetableImport, fillVersionDates } from '../app/school.js';
import { emptyData } from '../app/model.js';
import { importDialog } from '../app/views/importview.js';
import { classesView } from '../app/views/classes.js';
import { timetableView } from '../app/views/timetable.js';
import { classSelect } from '../app/views/shell.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2026-12-31' };
const cells = (subject) => ({ 1: { 1: { subject, teacher: '王虛構' } } });
/** classes：[班名代號, 科目, 備註生效日或 null] */
const tt = (...classes) => ({
  fileName: '虛構課表.docx', warnings: [], skipped: [],
  classes: classes.map(([key, subject, date = null]) => ({ classKey: key, className: `${key}班`, grade: 1, warnings: [], version: { label: subject, startDate: date ?? SEM.startDate, endDate: SEM.endDate, startsFromRemark: !!date, endsAtSemesterEnd: true, cells: cells(subject) } })),
});
const data = () => { const d = emptyData(); d.semester = { ...SEM, label: '' }; return d; };
const imp = (d, t, opts) => applyTimetableImport(d, t, [], { semester: SEM, ...opts });
const versions = (d, k = '甲') => d.school.classes[k].timetableVersions.map((v) => [v.cells[1][1].subject, v.startDate, v.endDate]);

test('備註生效日不同的課表一版一版加上去：三版、四版都在', () => {
  const d = data();
  imp(d, tt(['甲', '數學']));
  imp(d, tt(['甲', '國文', '2026-09-07']));
  imp(d, tt(['甲', '物理', '2026-10-05']));
  const out = imp(d, tt(['甲', '化學', '2026-11-02']));
  assert.equal(out.versions, 1);
  assert.deepEqual(versions(d), [
    ['數學', '2026-08-31', '2026-09-06'], ['國文', '2026-09-07', '2026-10-04'],
    ['物理', '2026-10-05', '2026-11-01'], ['化學', '2026-11-02', '2026-12-31'],
  ]);
});

test('同一份課表再匯一次：不新增並說明已經匯入過；改生效日就另記一版', () => {
  const d = data();
  imp(d, tt(['甲', '數學']));
  imp(d, tt(['甲', '國文', '2026-10-05']));
  const again = tt(['甲', '國文', '2026-10-05']);
  assert.deepEqual(planTimetableImport(d, again, SEM).map((p) => p.status), ['same']);
  assert.deepEqual([imp(d, again).unchanged, versions(d).length], [1, 2]);
  const view = String(importDialog({ data: d, ui: { ...freshUi(), imp: { tt: again } } }));
  assert.match(view, /新增班級課表/);
  assert.match(view, /1 班已經匯入過，不會重複新增/);
  assert.match(view, /已經匯入過（版本 2），不重複新增/);
  assert.match(view, /id="tt-from" value="2026-10-05"/);
  assert.match(view, /套用：沒有新版本/);
  const dated = String(importDialog({ data: d, ui: { ...freshUi(), imp: { tt: again }, impTtFrom: '2026-11-02' } }));
  assert.match(dated, /套用：1 班新增課表版本/);
  assert.equal(imp(d, again, { from: '2026-11-02' }).versions, 1);
  assert.deepEqual(versions(d), [['數學', '2026-08-31', '2026-10-04'], ['國文', '2026-10-05', '2026-11-01'], ['國文', '2026-11-02', '2026-12-31']]);
  // 同一天、同內容再匯一次不會重複
  assert.equal(imp(d, again, { from: '2026-11-02' }).versions, 0);
  // 之後再匯入別的版本，前面內容相同的兩版不會被併掉
  imp(d, tt(['甲', '物理', '2026-12-07']));
  assert.equal(versions(d).length, 4);
});

test('沒寫生效日、內容不同的課表：填生效日就新增一版，不動舊版本', () => {
  const d = data();
  imp(d, tt(['甲', '數學']));
  assert.deepEqual(planTimetableImport(d, tt(['甲', '國文']), SEM).map((p) => p.status), ['needdate']);
  assert.deepEqual(planTimetableImport(d, tt(['甲', '國文']), SEM, '2026-10-05').map((p) => p.status), ['new']);
  imp(d, tt(['甲', '國文']), { from: '2026-10-05' });
  imp(d, tt(['甲', '物理']), { from: '2026-11-02' });
  assert.deepEqual(versions(d), [['數學', '2026-08-31', '2026-10-04'], ['國文', '2026-10-05', '2026-11-01'], ['物理', '2026-11-02', '2026-12-31']]);
});

test('和舊版本同一天、內容不同（備註日期一樣）：填生效日就另存新版本，不必取代', () => {
  const d = data();
  imp(d, tt(['甲', '數學']));
  imp(d, tt(['甲', '國文', '2026-10-05']));
  const fixed = tt(['甲', '物理', '2026-10-05']);
  assert.deepEqual(planTimetableImport(d, fixed, SEM).map((p) => p.status), ['conflict']);
  assert.deepEqual(planTimetableImport(d, fixed, SEM, '2026-11-02').map((p) => p.status), ['new']);
  imp(d, fixed, { from: '2026-11-02' });
  assert.deepEqual(versions(d).map((v) => [v[0], v[1]]), [['數學', '2026-08-31'], ['國文', '2026-10-05'], ['物理', '2026-11-02']]);
});

test('生效日只用在沒標日期或內容沒變的班；備註有日期且內容有改的班照備註，沒有版本的班照檔案', () => {
  const d = data();
  imp(d, tt(['甲', '數學'], ['乙', '音樂']));
  imp(d, tt(['甲', '國文', '2026-10-05'], ['乙', '音樂'], ['丙', '美術']), { from: '2026-11-02' });
  assert.deepEqual(versions(d, '甲').map((v) => v[1]), ['2026-08-31', '2026-10-05']);
  assert.deepEqual(versions(d, '乙').map((v) => v[1]), ['2026-08-31', '2026-11-02']);
  assert.deepEqual(versions(d, '丙').map((v) => v[1]), ['2026-08-31']);
});

test('只匯入一個班的課表：其他班和舊版本原封不動', () => {
  const d = data();
  imp(d, tt(['甲', '數學'], ['乙', '音樂']));
  const before = structuredClone(d.school.classes.乙);
  const old = structuredClone(d.school.classes.甲.timetableVersions[0]);
  imp(d, tt(['甲', '國文', '2026-10-05']));
  assert.deepEqual(d.school.classes.乙, before);
  assert.deepEqual(d.school.classes.甲.timetableVersions[0], { ...old, endDate: '2026-10-04' });
});

test('學期還沒設定時分次匯入，設定學期後內容相同的版本不會被併掉', () => {
  const d = emptyData();
  const add = (t, from = '') => applyTimetableImport(d, t, [], { from });
  add(tt(['甲', '數學']));
  add(tt(['甲', '國文', '2026-10-05']));
  add(tt(['甲', '國文', '2026-10-05']), '2026-11-02');
  d.semester = { ...SEM, label: '' };
  fillVersionDates(d);
  assert.deepEqual(versions(d), [['數學', '2026-08-31', '2026-10-04'], ['國文', '2026-10-05', '2026-11-01'], ['國文', '2026-11-02', '2026-12-31']]);
});

test('第 2 步匯入課表但一班都沒勾：畫面說明已匯入，班級選單不假裝已選', () => {
  const d = data();
  imp(d, tt(['甲', '數學'], ['乙', '音樂']));
  const page = String(timetableView({ data: d, ui: freshUi() }, undefined, null));
  assert.match(page, /全校課表已匯入 2 班/);
  assert.match(page, /新增班級課表/);
  assert.match(page, /href="#\/classes"/);
  assert.match(String(classSelect(d)), /<option value="" disabled selected>選一班/);
});

test('第一步不匯入全校課表：空白時新增班級或到第 2 步，有資料後頁首也沒有匯入鈕', () => {
  const view = (d) => String(classesView({ data: d, ui: freshUi() }));
  const empty = view(emptyData());
  assert.doesNotMatch(empty, /data-kind="tt"/);
  assert.match(empty, /data-action="class-add"/);
  assert.match(empty, /href="#\/timetable"/);
  const d = data();
  imp(d, tt(['甲', '數學']));
  assert.doesNotMatch(view(d), /data-kind="tt"/);
});
