// 班級總表三段（Issue 503）、人工決定清單不出現英文設定鍵名（Issue 504）、格式色與下載字樣（Issue 499）。虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, emptyData, formalResult } from '../app/model.js';
import { summaryReport } from '../app/report.js';
import { settingLabel, NOT_DECISIONS } from '../app/settings-reset.js';
import { fileLabel, fmtClass } from '../app/filebtn.js';
import { readZip } from '../src/report/index.js';

const xml = (bytes) => [...readZip(bytes)].filter(([n]) => n.endsWith('.xml')).map(([, b]) => new TextDecoder().decode(b)).join('').replace(/<[^>]+>/g, '');

test('Issue 503：班級總表分已達、預警、提醒三段，預警與提醒寫還差幾節', () => {
  const data = demoData();
  const levels = new Set();
  for (const cls of data.classes) {
    const result = compute(data, cls, 'i503');
    if (result.error) continue;
    const out = summaryReport(data, cls, result, undefined);
    const m = out.model;
    assert.equal(m.title, [data.semester.label, cls.name, '班級總表'].join('　'));
    const shown = formalResult(data, cls, result).students.flatMap((s) => s.subjects).filter((s) => !s.hold?.length);
    assert.equal(m.details.filter((d) => d.list === 'near' || d.list === 'remind').length,
      shown.filter((s) => ['near', 'remind'].includes(s.modes[m.mode].noExclusion.level)).length);
    for (const d of m.details.filter((x) => x.list !== 'reached')) {
      levels.add(d.list);
      assert.equal(d.short, Math.ceil(d.total / 3) - d.numerator);
    }
    for (const bytes of [out.docx.bytes, out.xlsx.bytes]) {
      const text = xml(bytes);
      for (const s of ['已達 1/3', '預警（尚未達 1/3）', '提醒（尚未達 1/3）']) assert.ok(text.includes(s), s);
      if (m.details.some((d) => d.list !== 'reached')) assert.ok(text.includes('達 1/3 還差幾節') && /還差 \d+ 節/.test(text));
    }
  }
  assert.ok(levels.size, '範例資料要有預警或提醒');
});

test('Issue 504：設定鍵一律有中文名稱；畫面記住的狀態不列進清單', () => {
  for (const key of Object.keys(emptyData().settings)) assert.ok(!/^[A-Za-z]+$/.test(settingLabel(key)), key);
  assert.equal(settingLabel('movesConfirmed'), '確認調課單都已匯入');
  assert.equal(settingLabel('somethingNew'), '其他設定');
  assert.ok(NOT_DECISIONS.has('downloadPrefs'));
});

test('Issue 499：下載鈕寫「下載○○檔」帶圖示；只有 Word、Excel、PDF 有格式色', () => {
  assert.match(String(fileLabel('docx')), /^<svg[\s\S]*<\/svg>下載Word檔$/);
  assert.match(String(fileLabel('zip', '預警單')), /下載預警單ZIP檔$/);
  assert.deepEqual(['docx', 'xlsx', 'pdf', 'zip', 'csv'].map(fmtClass), ['fmt-word', 'fmt-excel', 'fmt-pdf', '', '']);
});
