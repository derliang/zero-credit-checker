// 導師：補匯較早的課表不蓋掉較新的；使用者改過的導師，預警單照改過的印。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, timetableTable } from './helpers/docx-builder.js';
import { parseTimetableDocx } from '../src/import/index.js';
import { emptyData } from '../app/model.js';
import { applyTimetableImport } from '../app/school.js';
import { appFiles } from './helpers/app-source.js';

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

test('使用者自己改過導師後，預警單（檢核結果、自訂下載）與班級總表都印改過的', async () => {
  const { demoData } = await import('../app/demo.js');
  const { compute } = await import('../app/model.js');
  const { dashboardData } = await import('../app/dashboard.js');
  const { dialogRoster, overKeys, planDownload, buildDownload } = await import('../app/download.js');
  const data = demoData();
  const cls = data.classes[0];
  cls.homeroomTeacher = '自改師';   // 全校課表上的仍是原本那位
  assert.notEqual(data.school.classes[cls.classKey].homeroomTeacher, '自改師');

  const row = dashboardData(data, 1).classes.find((c) => c.id === cls.id).students.find((s) => s.model);
  assert.equal(row.model.homeroom, '自改師');

  const result = compute(data, cls, 'homeroom');
  const roster = dialogRoster([{ cls, result }], result.meta.officialMode, 'noExclusion');
  const prefs = { reports: ['slip'], formats: ['pdf'], subjectMode: 'over', subjects: [], split: 'student', byClass: true, omit: {} };
  const plan = planDownload(roster, overKeys(roster), prefs, { mode: result.meta.officialMode, scopeName: cls.name, day: '20261228' });
  const out = buildDownload(data, plan, { mode: result.meta.officialMode, variant: 'noExclusion', today: '2026-12-28', zipName: 'x.zip' });
  const text = JSON.stringify(out.prints);
  assert.match(text, /導師 ?自改師/);
});

test('預警單導師一律走 homeroomOf（單張下載在動作模組，測試不執行它）', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of [...appFiles(), 'dashboard.js', 'download.js']) {
    const src = readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8');
    for (const [line] of src.matchAll(/homeroom: .*/g)) assert.match(line, /^homeroom: homeroomOf\(/, `${f}: ${line}`);
  }
});
