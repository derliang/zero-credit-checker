// 時間欄一律 週次→日期（星期）→節次（使用者 2027-01-01，DESIGN.md §53.4）。全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { reportOptions } from '../app/report.js';
import { flowStatus } from '../app/flow.js';
import { homeModel } from '../app/home.js';
import { homeView } from '../app/views/home.js';
import { dayGrid, semesterWeek } from '../app/views/daygrid.js';
import { readZip, buildSubjectReport, renderDocx, renderXlsx } from '../src/report/index.js';

const source = (f) => readFileSync(new URL(`../app/${f}`, import.meta.url), 'utf8');

test('日格表：欄序 週次｜日期（附星期）｜節次，週次寫數字，兩欄凍結', () => {
  const days = [{ date: '2026-09-09', list: [{ date: '2026-09-09', period: 2 }] }];
  const out = String(dayGrid({ days, cell: () => ({ text: '曠', counted: true }), week: semesterWeek({ semester: { startDate: '2026-09-01' } }) }));
  const heads = [...out.matchAll(/<th scope="col"[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(heads, ['週次', '日期', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '附註']);
  assert.match(out, /data-freeze="2"/);
  assert.match(out, /<td class="num">2<\/td><td class="day-date"><span class="nw">9\/9（三）<\/span><\/td>/);
  assert.match(out, /<th colspan="13" scope="colgroup">/);
});

test('日格表的週次按開學日推算；沒設開學日或開學週之前留白', () => {
  const week = semesterWeek({ semester: { startDate: '2026-09-01' } });
  assert.equal(week({ date: '2026-09-01' }), 1);
  assert.equal(week({ date: '2026-09-07' }), 2);
  assert.equal(week({ date: '2026-08-28' }), '');
  assert.equal(semesterWeek({ semester: {} })({ date: '2026-09-07' }), '');
});

test('首頁頁首：週次寫在日期前面', () => {
  const data = demoData();
  const model = homeModel(data, 1, { classIds: data.classes.map((c) => c.id), today: '2026-12-07' });
  const out = String(homeView({ data, rev: 1, ui: {} }, { flow: flowStatus(data, null, null, null), issues: { open: [] }, model, members: data.classes, scope: { cross: true, range: null } }));
  assert.match(out, /缺曠資料到第 \d+ 週　\d+\/\d+（.）/);
});

test('週課表（課表頁、補登頁）欄頭：日期在上、星期在下', () => {
  for (const f of ['views/timetable.js', 'views/roll.js']) {
    assert.match(source(f), /<span class="dn">\$\{fmtDate\(d, false\)\}<\/span><span class="small">\$\{wdName\(/, f);
  }
});

test('缺課明細表下載檔：Word、Excel 的欄序都是 週次→日期→節次', () => {
  const data = demoData();
  const cls = data.classes[0];
  const result = compute(data, cls, 'order');
  const studentId = result.students.find((s) => s.student.name === '林一帆').student.id;
  const m = buildSubjectReport(result, { ...reportOptions(data, cls, studentId, '數學'), generatedAt: '2026-12-28T00:00:00.000Z' });
  const xml = (bytes, part) => new TextDecoder().decode(readZip(bytes).get(part));

  const doc = [...xml(renderDocx(m), 'word/document.xml').matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((x) => x[1]);
  const week = doc.indexOf('週次', doc.indexOf('原定') - 3);
  assert.equal(doc[week + 1], '日期', 'Word 週次表');

  const book = renderXlsx(m);
  const parts = [...readZip(book).keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k));
  const rows = parts.flatMap((part) => [...xml(book, part).matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map((r) => [...r[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((t) => t[1])));
  const heads = rows.filter((r) => r.includes('週次') && r.includes('日期'));
  assert.equal(heads.length, 3, '週次對照、缺席明細、每節明細');
  for (const r of heads) {
    const at = (t) => r.indexOf(t);
    assert.ok(at('週次') < at('日期'), r.join('｜'));
    if (r.includes('節次')) assert.ok(at('日期') < at('節次'), r.join('｜'));
  }
});
