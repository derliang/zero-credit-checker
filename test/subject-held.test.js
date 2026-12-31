// 單科明細：暫停判定的科目也要開得起來（漏匯入 fixLink 時整頁當掉）。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, timetableTable } from './helpers/docx-builder.js';
import { parseTimetableDocx } from '../src/import/index.js';
import { emptyData, compute } from '../app/model.js';
import { applyTimetableImport } from '../app/school.js';
import { subjectView } from '../app/views/subject.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };

test('暫停判定的科目：明細頁顯示原因與處理入口', async () => {
  const grid = { 1: { 1: '數學|林一中' } };
  const tt = await parseTimetableDocx(docx(p('一一五學年度第一學期領域課程表　高三甲班　導師：王小明') + timetableTable(grid)), { semester: SEM });
  const data = { ...emptyData(), semester: { ...SEM, label: '' } };
  applyTimetableImport(data, tt, ['高三甲'], { semester: SEM });
  const cls = data.classes[0];
  cls.students = [{ id: 's1', seat: 1, name: '虛構生' }];
  const result = compute(data, cls);
  const out = String(subjectView({ data, ui: freshUi(), rev: 1 }, cls, result, 's1', '數學'));
  assert.match(out, /暫停判定/);
  assert.match(out, /class="fix-link"/);
});
