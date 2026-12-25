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

test('預警單文字依計算設定的接近門檻與計入節次產生，不寫死四分之一、第 1～7 節', async () => {
  const { fractionText, periodsText } = await import('../src/report/warning.js');
  assert.equal(fractionText({ numerator: 1, denominator: 4 }), '四分之一');
  assert.equal(fractionText({ numerator: 1, denominator: 5 }), '五分之一');
  assert.equal(fractionText({ numerator: 1, denominator: 6 }), '六分之一');
  assert.equal(fractionText({ numerator: 2, denominator: 9 }), '九分之二');
  assert.equal(fractionText({ numerator: 1, denominator: 12 }), '十二分之一');
  assert.equal(fractionText({ numerator: 3, denominator: 200 }), '3/200');
  assert.equal(fractionText(undefined), '四分之一');
  assert.equal(periodsText(['1', '2', '3', '4', '5', '6', '7']), '第 1～7 節');
  assert.equal(periodsText([1, 2, 4]), '第 1、2、4 節');
  assert.equal(periodsText(['1', '2', '3', '5', '6', '7']), '第 1～3、5～7 節');

  const meta = { ...result.meta, near: { numerator: 1, denominator: 6 }, countedPeriods: ['1', '2', '3', '4', '5', '6'] };
  const st = result.students.find((s) => !s.pendingVerify);
  const m = buildWarningSlip({ ...result, meta }, { studentId: st.student.id });
  assert.equal(m.nearText, '六分之一');
  assert.match(m.notes[0], /只算第 1～6 節/);
  assert.doesNotMatch(m.headline, /四分之一/);
  const text = unzipText(renderWarningDocx({ ...m, other: '病假 1 節' }));
  assert.match(text, /第 1～6 節以外/);
  assert.doesNotMatch(text, /第 1～7 節/);
  // 都沒到接近門檻時的句子
  const calmSt = result.students.find((s) => !s.pendingVerify && s.subjects.some((x) => x.modes.narrow.noExclusion.numerator > 0)
    && s.subjects.every((x) => !['reached', 'near'].includes(x.modes.narrow.noExclusion.level)));
  const calm = buildWarningSlip({ ...result, meta: { ...meta, near: { numerator: 1, denominator: 5 } } }, { studentId: calmSt.student.id });
  assert.equal(calm.headline, '貴子弟目前各科缺課都未達五分之一，請留意出席。');
});

test('預警單 Excel：日期換行時列高放得下全部行數（#82）', () => {
  const d = demoData();
  const r = compute(d, d.classes[0], 'xh');
  const slip = buildWarningSlip(r, { studentId: 's1', className: '高一甲班' });
  const dates = Array.from({ length: 27 }, (_, i) => `${9 + Math.floor(i / 9)}/${(i % 9) * 3 + 1}(${1 + (i % 7)})`);
  const heightOf = (n) => {
    slip.detail = [{ subject: '數學', type: '曠課', dates: dates.slice(0, n).join('、'), count: n }];
    const xml = unzipText(renderWarningXlsx(slip));
    const row = xml.match(/<row r="\d+"(?: ht="(\d+)" customHeight="1")?>(?:(?!<\/row>).)*9\/1\(1\)/);
    return Number(row[1] ?? 16.5);
  };
  // 欄寬約 39 個半形字，一行最多 5 個日期，每行至少 15 點
  for (const n of [1, 5, 6, 14, 27]) assert.ok(heightOf(n) >= Math.ceil(n / 5) * 15, `${n} 個日期列高 ${heightOf(n)}`);
});

test('Word 預警單：列數越多版面越緊，避免跨到第二頁', async () => {
  const { warningDensity } = await import('../src/report/warning.js');
  const m = (s, d) => ({ subjects: Array(s).fill({}), detail: Array(d).fill({ dates: '12/1(1)' }) });
  assert.equal(warningDensity(m(5, 5)).tight, false);
  assert.equal(warningDensity(m(8, 16)).sz, 13);
  const dense = warningDensity(m(15, 25));
  assert.deepEqual([dense.sz, dense.line, dense.margin], [12, 180, 400]);
  assert.equal(warningDensity(m(15, 45)).sz, 11);
});
