// 導師：補匯較早的課表不蓋掉較新的；使用者改過的導師，預警單照改過的印。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, timetableTable } from './helpers/docx-builder.js';
import { parseTimetableDocx } from '../src/import/index.js';
import { emptyData } from '../app/model.js';
import { applyTimetableImport } from '../app/school.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const grid = (s) => ({ 1: { 1: s, 2: '國語文|陳二華' }, 2: { 1: '英語文|張三明' } });
const sheet = async (teacher, note, name, subject) => {
  const body = p(`一一五學年度第一學期領域課程表　高三甲班${teacher ? `　導師：${teacher}` : ''}`) + timetableTable(grid(subject)) + (note ? p(note) : '');
  const tt = await parseTimetableDocx(docx(body));
  tt.fileName = name;
  return tt;
};
const files = async () => ({
  opening: await sheet('甲師', '', 'a.docx', '數學|林一中'),
  early: await sheet('乙師', '※自11/23開始調課至期末。', 'b.docx', '物理|黃五德'),
  late: await sheet('丙師', '※自11/30開始調課至期末。', 'c.docx', '化學|何十全'),
});
const run = (list) => {
  const d = emptyData();
  d.semester = { ...d.semester, ...SEM };
  for (const tt of list) applyTimetableImport(d, tt, ['高三甲'], { semester: SEM });
  return [d, d.school.classes['高三甲'].homeroomTeacher, d.classes[0].homeroomTeacher];
};

test('先匯新課表、再補匯較早的：導師不變回舊的', async () => {
  const { opening, early, late } = await files();
  for (const order of [[opening, early, late], [late, early, opening], [late, opening, early], [early, late, opening]]) {
    const [, school, cls] = run(order);
    assert.deepEqual([school, cls], ['丙師', '丙師'], order.map((t) => t.fileName).join('→'));
  }
});

test('重匯一次舊檔也不蓋掉較新的導師', async () => {
  const { early, late } = await files();
  const [, school, cls] = run([early, late, early]);
  assert.deepEqual([school, cls], ['丙師', '丙師']);
});

test('使用者自己改過的導師，之後匯新課表不覆蓋', async () => {
  const { early, late } = await files();
  const [d] = run([early]);
  d.classes[0].homeroomTeacher = '自改師';
  applyTimetableImport(d, late, ['高三甲'], { semester: SEM });
  assert.equal(d.classes[0].homeroomTeacher, '自改師');
  assert.equal(d.school.classes['高三甲'].homeroomTeacher, '丙師');
});

test('較新的課表沒寫導師時，較早那份的導師照樣帶入', async () => {
  const { early } = await files();
  const none = await sheet('', '※自11/30開始調課至期末。', 'c.docx', '化學|何十全');
  const [, school, cls] = run([none, early]);
  assert.deepEqual([school, cls], ['乙師', '乙師']);
});
