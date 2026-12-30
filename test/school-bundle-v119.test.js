// 第 1 項（v1.19）：全校整批缺課明細表，每班一個資料夾
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bundleSchool } from '../app/report.js';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';
import { reportItems } from '../app/report.js';

test('全校打包：每班一個資料夾，沒有要出報告的班不建資料夾', () => {
  const d = demoData();
  const parts = d.classes.map((cls) => { const result = compute(d, cls, 1); return { cls, result, items: reportItems(result, { mode: 'broad', variant: 'noExclusion', scope: 'flagged' }) }; });
  const withItems = parts.filter((p) => p.items.length);
  assert.ok(withItems.length >= 1, '範例至少一班有已達的科目');
  const out = bundleSchool(d, parts, ['xlsx'], '缺課明細表_已達', '全校', undefined, new Date('2026-12-28T00:00:00Z'), { mode: 'broad', summaries: false });
  assert.equal(out.classCount, withItems.length);
  assert.equal(out.file.fileName, '缺課明細表_已達_全校_20261228.zip');
  const text = Buffer.from(out.file.bytes).toString('utf8');
  for (const p of withItems) assert.ok(text.includes(`${p.cls.name}/缺課明細表_`), `${p.cls.name} 有資料夾`);
  for (const p of parts.filter((x) => !x.items.length)) assert.ok(!text.includes(`${p.cls.name}/`), `${p.cls.name} 沒有要出的報告，不建資料夾`);
});
