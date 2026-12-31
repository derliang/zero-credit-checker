// 第 2 步首頁「課表版本」（使用者 2026-12-29）與單班課表的麵包屑。虛構資料。
import { crumbsFor } from '../app/crumbs.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, newClass, newSchoolClass } from '../app/model.js';
import { schoolVersions, versionAt, startError, setVersionStart, removeSchoolVersion, gridRows } from '../app/tt-versions.js';
import { versionsCard, versionDialog } from '../app/views/tt-versions.js';
import { timetableView } from '../app/views/timetable.js';

const cells = (s) => ({ 1: { 1: { subject: s, teacher: '虛構師' } } });
const v = (id, startDate, endDate, subject, source) => ({ id, label: '高一甲班', startDate, endDate, cells: cells(subject), ...(source ? { source } : {}) });

function data() {
  const d = emptyData();
  d.semester = { ...d.semester, startDate: '2026-09-01', endDate: '2027-01-20' };
  d.school.classes = {
    高一甲班: newSchoolClass('高一甲班', { timetableVersions: [v('a1', '2026-09-01', '2026-10-11', '歷史', '開學.docx'), v('a2', '2026-10-12', '2027-01-20', '地理', '更新.docx')] }),
    高一乙班: newSchoolClass('高一乙班', { timetableVersions: [v('b1', '2026-09-01', '2027-01-20', '數學', '開學.docx')] }),
  };
  d.school.sources = [{ kind: 'timetable', fileName: '更新.docx', importedAt: '2026-10-09T08:00:00Z' }];
  d.classes = [{ ...newClass('高一甲班'), id: 'a' }, { ...newClass('高一乙班'), id: 'b' }];
  d.currentClassId = 'a';
  return d;
}
const list = (d, k) => d.school.classes[k].timetableVersions.map((x) => [x.id, x.startDate, x.endDate]);

test('全校版本：依生效日期併成一版一列，寫涵蓋班數、來源檔、匯入日', () => {
  const [one, two] = schoolVersions(data());
  assert.deepEqual([one.no, one.startDate, one.endDates, one.classKeys.length, one.sources, one.importedAt], [1, '2026-09-01', ['2026-10-11', '2027-01-20'], 2, ['開學.docx'], null]);
  assert.deepEqual([two.no, two.classKeys, two.sources, two.importedAt], [2, ['高一甲班'], ['更新.docx'], '2026-10-09T08:00:00Z']);
  assert.equal(versionAt(data(), '高一乙班', '2026-10-12').id, 'b1');
});

test('改生效日期：前一版跟著延長；不能越過前後版或超出學期', () => {
  const d = data();
  assert.match(startError(d, '2026-10-12', '2026-09-01'), /晚於第 1 版/);
  assert.match(startError(d, '2026-10-12', '2027-02-01'), /學期起訖/);
  assert.equal(startError(d, '2026-10-12', '2026-10-19'), null);
  setVersionStart(d, '2026-10-12', '2026-10-19');
  assert.deepEqual(list(d, '高一甲班'), [['a1', '2026-09-01', '2026-10-18'], ['a2', '2026-10-19', '2027-01-20']]);
  assert.deepEqual(list(d, '高一乙班'), [['b1', '2026-09-01', '2027-01-20']]);
});

test('刪除版本：那段期間改用前一版；刪第一版改用下一版', () => {
  const d = data();
  removeSchoolVersion(d, '2026-10-12');
  assert.deepEqual(list(d, '高一甲班'), [['a1', '2026-09-01', '2027-01-20']]);
  const e = data();
  removeSchoolVersion(e, '2026-09-01');
  assert.deepEqual(list(e, '高一甲班'), [['a2', '2026-09-01', '2027-01-20']]);
  assert.deepEqual(list(e, '高一乙班'), []);
});

test('比較兩版：只算不同的格子，寫「舊→新」', () => {
  const d = data();
  assert.equal(gridRows(cells('歷史'), cells('地理')).count, 1);
  assert.equal(gridRows(cells('歷史'), cells('歷史')).count, 0);
  const app = { data: d, rev: 1, ui: { verDlg: { kind: 'diff', start: '2026-09-01', other: '2026-10-12', cls: '' } } };
  const out = String(versionDialog(app));
  assert.match(out, /比較：第 1 版 → 第 2 版/);
  assert.match(out, /class="chg">歷史→地理</);
  assert.match(out, /共 1 格不同/);
});

test('版本表與確認窗：比較勾兩版才能按；改日期、刪除先寫出影響', () => {
  const app = { data: data(), rev: 1, ui: {} };
  const card = String(versionsCard(app));
  assert.match(card, /課表版本・共 2 版/);
  assert.match(card, /data-action="ver-school-diff" disabled/);
  assert.match(card, /更新\.docx[\s\S]*10\/9 匯入/);
  app.ui.verPick = ['2026-09-01', '2026-10-12'];
  assert.doesNotMatch(String(versionsCard(app)), /data-action="ver-school-diff" disabled/);
  app.ui.verDlg = { kind: 'date', start: '2026-10-12', date: '2026-10-19' };
  assert.match(String(versionDialog(app)), /第 1 版會延到 10\/18。10\/12～10\/18 的節數改照第 1 版重算。/);
  app.ui.verDlg = { kind: 'del', start: '2026-10-12' };
  assert.match(String(versionDialog(app)), /刪除第 2 版？[\s\S]*共 1 班[\s\S]*改用第 1 版[\s\S]*可以復原[\s\S]*確定刪除/);
});

test('單班課表的麵包屑：第 2 步 課表（點了回全校）› 班名', () => {
  const d = data();
  d.currentClassId = d.classes[0].id;
  const list = crumbsFor(d, { route: 'timetable', ui: { cross: false } });
  assert.deepEqual(list, [{ label: '首頁', href: '#/home' }, { label: '第 2 步 課表', href: '#/timetable', action: 'tt-home' }, { label: d.classes[0].name }]);
});
