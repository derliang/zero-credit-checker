// #260 下載可勾選條項：取消的段落與欄位不印，認出那一列的欄與警語照印（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { ITEMS, itemKeys, cleanOmit } from '../src/report/items.js';
import { reportOptions } from '../app/report.js';
import { readZip, buildWarningSlip, renderWarningDocx, renderWarningXlsx, buildSummary, renderSummaryDocx, renderSummaryXlsx } from '../src/report/index.js';

const data = demoData();
const cls = data.classes[0];
const result = compute(data, cls, 'items');
const studentId = result.students.find((s) => s.student.name === '林一帆').student.id;

const xml = (bytes, part = 'word/document.xml') => new TextDecoder().decode(readZip(bytes).get(part));
/** 文件裡看得到的文字（跨 run 接起來） */
const words = (bytes, part) => [...xml(bytes, part).matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
/** 第一張工作表的文字格 */
const sheet = (bytes) => [...xml(bytes, 'xl/worksheets/sheet1.xml').matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]);
const slip = (omit, extra = {}) => buildWarningSlip(result, { studentId, className: cls.name, generatedAt: '2026-12-28', through: '2026-12-20', omit, ...extra });

test('條項清單：每種資料的代碼不重複；不認得的代碼丟掉', () => {
  assert.deepEqual(Object.keys(ITEMS), ['slip', 'evidence', 'summary', 'class', 'school', 'todo']);
  for (const kind of Object.keys(ITEMS)) assert.equal(new Set(itemKeys(kind)).size, itemKeys(kind).length, kind);
  assert.deepEqual(cleanOmit('slip', ['detail', 'detail', 'summary.ratio', 'x', 'summary.subject']), ['detail', 'summary.ratio']);
  assert.deepEqual(cleanOmit('slip', 'detail'), []);
  assert.deepEqual(cleanOmit('x', ['detail']), []);
});

test('預警單：取消的欄位不印，科目與日期照印', () => {
  const m = slip(['summary.ratio', 'summary.credits', 'detail.credits', 'detail.count']);
  const doc = words(renderWarningDocx(m));
  assert.ok(!doc.includes('缺課比例') && !doc.includes('學分學期') && doc.includes('1/3 門檻'));
  assert.ok(doc.includes('科目') && doc.includes('日期（節次）') && doc.includes('假別'));
  const cells = sheet(renderWarningXlsx(m));
  assert.ok(!cells.includes('缺課比例') && !cells.includes('學分') && !cells.includes('節數'));
  assert.ok(cells.includes('日期（節次）') && cells.includes('狀態'));
});

test('預警單：取消段落後小節序號往前遞補；不印假別時同一科併成一列', () => {
  const doc = words(renderWarningDocx(slip(['summary', 'other'])));
  assert.ok(doc.includes('一、缺曠日期明細') && doc.includes('二、說明') && !doc.includes('各科累計') && !doc.includes('另有未列入'));
  assert.ok(sheet(renderWarningXlsx(slip(['summary']))).some((t) => t.startsWith('一、缺曠日期明細')));
  const full = slip();
  const merged = slip(['detail.type']);
  assert.equal(merged.detail.length, merged.subjects.length);
  assert.equal(merged.detail.reduce((n, d) => n + d.count, 0), full.detail.reduce((n, d) => n + d.count, 0));
});

test('預警單：提醒句取消了，參考試算仍要寫明', () => {
  const mode = result.meta.officialMode === 'loose' ? 'broad' : 'loose';
  const m = slip(['headline', 'notes'], { mode });
  assert.ok(words(renderWarningDocx(m)).includes('參考試算，非正式判定'));
  assert.ok(sheet(renderWarningXlsx(m)).some((t) => t.includes('參考試算，非正式判定')));
});

test('預警單：累計表只剩科目欄時，日期明細的欄仍排得下', () => {
  const m = slip(itemKeys('slip').filter((k) => k.startsWith('summary.')));
  const cells = sheet(renderWarningXlsx(m));
  assert.ok(cells.includes('日期（節次）') && cells.includes('節數') && cells.includes('假別'));
});

// ---------- 各科總表／班級總表 ----------
const summary = (omit, extra = {}) => {
  const { subject, sections, ...opts } = reportOptions(data, cls, undefined);
  return buildSummary(result, { ...opts, generatedAt: '2026-12-28T00:00:00.000Z', omit, ...extra });
};

test('班級總表：取消的欄位不印，公式用到的欄不在就改寫數值', () => {
  const m = summary(['list.teachers', 'list.total', 'details.level']);
  const doc = words(renderSummaryDocx(m));
  assert.ok(!doc.includes('任課教師') && !doc.includes('名單學生') && doc.includes('座號') && doc.includes('缺席日期（節次）'));
  const bytes = renderSummaryXlsx(m);
  assert.ok(!sheet(bytes).includes('應出席節數'));
  const formulas = [...xml(bytes, 'xl/worksheets/sheet1.xml').matchAll(/<f>([^<]*)<\/f>/g)].map((x) => x[1]);
  assert.ok(formulas.length && formulas.every((f) => !f.includes('/') && !f.includes('ROUNDUP')), formulas.join());
});

test('班級總表：整段說明取消，不得提供家長的警語照印', () => {
  const m = summary(['list', 'details', 'notes']);
  const doc = words(renderSummaryDocx(m));
  assert.ok(doc.includes('本表含全班資料，不可提供給家長') && !doc.includes('算法：') && !doc.includes('任課教師'));
  const cells = sheet(renderSummaryXlsx(m));
  assert.ok(cells.includes('本表含全班資料，不可提供給家長。') && !cells.includes('科目'));
  assert.equal(readZip(renderSummaryXlsx(m)).has('xl/worksheets/sheet2.xml'), false);
});
