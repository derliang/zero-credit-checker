// #327 畫面與報表附錄
import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, formalResult } from '../app/model.js';
import { demoData } from '../app/demo.js';
import { basisFor } from '../app/basis.js';
import { subjectReport, summaryReport } from '../app/report.js';
import { rulebookCard } from '../app/views/rulebook.js';
import { RULEBOOK_VERSION } from '../src/rulebook.js';
import { basisDocx, basisSheets } from '../src/report/basis-section.js';

const data = demoData();
const cls = data.classes[0];

test('依據資料：版本、法規、校內規則、本次使用的資料', () => {
  const b = basisFor(data, cls);
  assert.ok(b.version.includes(RULEBOOK_VERSION));
  assert.equal(b.final, '');
  assert.ok(b.law.some(([a]) => a === '第25條第1項'));
  assert.ok(b.own.every(([label]) => label !== '法規'));
  assert.deepEqual(b.data.map(([k]) => k), ['課表', '調課單', '行事曆']);
});

test('定案時的版本和目前不同時照實寫出', () => {
  const b = basisFor({ ...data, finals: [{ id: 'f1', at: '', rulebook: '2026-01-01.1' }] }, cls);
  assert.match(b.final, /2026-01-01\.1/);
  assert.ok(b.final.includes(`依目前版本 ${RULEBOOK_VERSION}`));
});

test('沒帶依據的報表不加附錄', () => {
  assert.deepEqual(basisDocx(null, 9866), []);
  assert.deepEqual(basisSheets(null), []);
});

test('單科明細表與總表的最後都有附錄', () => {
  const result = formalResult(data, cls, compute(data, cls, 1));
  const st = result.students.find((s) => !s.pendingVerify && !s.blocked && s.subjects.some((x) => !x.hold?.length));
  const subject = st.subjects.find((x) => !x.hold?.length).subject;
  const one = subjectReport(data, cls, result, st.student.id, subject);
  assert.equal(one.model.appendix.data.length, 3);
  const all = summaryReport(data, cls, result);
  assert.equal(all.model.appendix.law.length, one.model.appendix.law.length);
  for (const bytes of [one.docx, one.xlsx, all.docx, all.xlsx]) assert.ok(bytes);
  assert.ok(basisDocx(one.model.appendix, 9866).join('').includes('附錄：判定依據'));
  assert.equal(basisSheets(one.model.appendix)[0].name, '判定依據');
});

test('設定頁卡列出兩張表', () => {
  const text = String(rulebookCard({ data }));
  for (const s of ['判定依據版本表', '第25條第1項', '本工具預設', RULEBOOK_VERSION]) assert.ok(text.includes(s), s);
});
