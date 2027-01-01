import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { weekNo } from '../src/weeks.js';
import { buildWarningSlip, renderWarningDocx, renderWarningXlsx, readZip } from '../src/report/index.js';

const data = demoData();
const cls = data.classes[0];
const result = compute(data, cls, 1);
const unzipText = (bytes) => [...readZip(bytes).values()].map((d) => new TextDecoder().decode(d.data ?? d)).join('');
const slips = () => result.students.filter((s) => !s.pendingVerify).map((s) => buildWarningSlip(result, { studentId: s.student.id, className: cls.name, generatedAt: '2026-12-14' }));

test('每位學生兩種算法都能產生，累計和明細節數一致、還差幾節正確', () => {
  for (const mode of ['broad', 'loose']) {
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
  const calmSt = result.students.find((s) => !s.pendingVerify && s.subjects.some((x) => x.modes.broad.noExclusion.numerator > 0)
    && s.subjects.every((x) => !['reached', 'near'].includes(x.modes.broad.noExclusion.level)));
  const calm = buildWarningSlip({ ...result, meta: { ...meta, near: { numerator: 1, denominator: 5 } } }, { studentId: calmSt.student.id });
  assert.equal(calm.headline, '貴子弟目前各科缺課都未達五分之一，請留意出席。');
});

test('日期明細一天一列：週次→日期→節次，週次照開學日算（#427）', () => {
  const semester = data.semester;
  const st = result.students.find((s) => !s.pendingVerify && s.subjects.some((x) => x.modes.broad.noExclusion.numerator > 1));
  const m = buildWarningSlip(result, { studentId: st.student.id, semester });
  const keys = m.detail.map((d) => `${d.date}|${d.periods[0].padStart(2, '0')}`);
  assert.deepEqual(keys, [...keys].sort());
  for (const d of m.detail) {
    assert.equal(d.count, d.periods.length);
    assert.equal(d.week, weekNo(data, d.date));
  }
  const word = unzipText(renderWarningDocx(m));
  assert.match(word, /週次<\/w:t>/);
  assert.match(word, /\d+\/\d+（[一二三四五六日]）/);
  // 同一週的週次格直向合併
  if (m.detail.some((d, i) => i && m.detail[i - 1].week === d.week)) assert.match(word, /<w:vMerge w:val="restart"\/>/);
});

test('學分一行與缺課比例進度條（#427，模擬稿 E1、V11）', () => {
  const st = result.students.find((s) => !s.pendingVerify && s.subjects.some((x) => x.modes.broad.noExclusion.level === 'reached'));
  const m = buildWarningSlip(result, { studentId: st.student.id });
  assert.match(m.creditLine, /^本學期 \d+ 學分中，已達 \d+ 學分、預警 \d+ 學分/);
  const word = unzipText(renderWarningDocx(m));
  assert.ok(word.includes(m.creditLine));
  assert.match(word, /w:fill="8A919C"|w:fill="1E2430"/);
  const excel = unzipText(renderWarningXlsx(m));
  assert.ok(excel.includes(m.creditLine));
  assert.match(excel, /<conditionalFormatting sqref="[A-Z]+\d+[^"]*"><cfRule type="dataBar"/);
});

test('Word 預警單：列數越多版面越緊，避免跨到第二頁', async () => {
  const { warningDensity } = await import('../src/report/warning.js');
  const m = (s, d) => ({ subjects: Array(s).fill({}), detail: Array(d).fill({}) });
  assert.equal(warningDensity(m(5, 5)).tight, false);
  assert.equal(warningDensity(m(5, 16)).sz, 18);   // 縮到附註級 9pt 為止（DESIGN.md §35：紙上最小 9pt）
  // 超過第一頁的列數：明細移到附頁，第一頁只剩科目列，不再壓字
  assert.equal(warningDensity(m(15, 25)).tight, false);
  assert.equal(warningDensity(m(8, 26)).tight, false);
});
