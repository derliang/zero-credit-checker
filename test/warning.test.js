import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';
import { buildWarningSlip, renderWarningDocx, renderWarningXlsx, readZip } from '../src/report/index.js';
import { fitDetail } from '../src/report/warning.js';

const data = demoData();
const cls = data.classes[0];
const result = compute(data, cls, 1);
const unzipText = (bytes) => [...readZip(bytes).values()].map((d) => new TextDecoder().decode(d.data ?? d)).join('');
const slips = () => result.students.filter((s) => !s.pendingVerify).map((s) => buildWarningSlip(result, { studentId: s.student.id, className: cls.name, generatedAt: '2026-12-14' }));

test('每位學生三種算法都能產生，累計和明細節數一致、還差幾節正確', () => {
  for (const mode of ['narrow', 'broad', 'loose']) {
    for (const st of result.students.filter((s) => !s.pendingVerify)) {
      const m = buildWarningSlip(result, { studentId: st.student.id, mode });
      for (const s of m.subjects) {
        assert.equal(m.detail.filter((d) => d.subject === s.subject).reduce((n, d) => n + d.count, 0), s.counted);
        if (s.threshold != null) {
          assert.equal(s.left, Math.max(0, s.threshold - s.counted));
          assert.equal(s.level === 'reached', s.counted * 3 >= s.total);
        }
      }
    }
  }
});

test('缺課很少或沒有缺課也能下載；Word、Excel 都產生，Excel 設成一頁', () => {
  const list = slips();
  const few = list.find((m) => !m.subjects.some((s) => s.level !== 'safe')) ?? list[0];
  assert.ok(renderWarningDocx(few).length > 1000);
  const none = { ...few, subjects: [], detail: [], headline: '目前沒有計入缺課的紀錄。' };
  assert.ok(renderWarningDocx(none).length > 1000);
  assert.ok(renderWarningXlsx(none).length > 1000);
  assert.match(unzipText(renderWarningXlsx(few)), /fitToHeight="1"/);
});

test('明細太長時省略較早日期並註明天數', () => {
  const items = Array.from({ length: 300 }, (_, i) => `9/${i}(1,2)`);
  const [row] = fitDetail([{ subject: '數學', type: '事假', count: 600, items }], 10);
  assert.ok(row.omitted > 0);
  assert.equal(row.omitted + row.items.length, 300);
  assert.match(row.dates, /較早 \d+ 天未列/);
});
