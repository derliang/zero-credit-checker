// 介面：科目頁逐週表含「缺」欄，曠課＋事假＋缺＝累計（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';
import { subjectView } from '../app/views/subject.js';
import { daySlots } from '../src/index.js';
import { readFileSync } from 'node:fs';

test('科目頁逐週表：有「缺」時每週、小計、總計都分欄，且曠＋事＋缺＝累計', () => {
  const d = demoData();
  const cls = d.classes[0];
  const r0 = compute(d, cls, 1);
  const st = r0.students[0].student;
  // 找一科，在它實際有課的前三個第 1～7 節各加一筆「缺」
  const sem = d.classes[0].semester ?? d.semester;
  let subject = null;
  const added = [];
  for (let day = 0; added.length < 3 && day < 200; day++) {
    const date = new Date(Date.UTC(2026, 8, 7 + day)).toISOString().slice(0, 10);
    if (sem?.endDate && date > sem.endDate) break;
    for (const sl of daySlots(r0.schedule, date)) {
      if (sl.period < 1 || sl.period > 7) continue;
      if (!subject && /數學|國語文|英語文|國文|英文/.test(sl.subject)) subject = sl.subject;
      if (sl.subject !== subject || added.length >= 3) continue;
      if (cls.absences.some((a) => a.studentId === st.id && a.date === date && a.period === sl.period)) continue;
      added.push({ id: `miss${added.length}`, studentId: st.id, date, period: sl.period, type: 'missing', source: '測試' });
    }
  }
  assert.equal(added.length, 3, '虛構範例資料找得到 3 節可加「缺」');
  cls.absences = [...cls.absences, ...added];
  const r = compute(d, cls, 2); // 版本號不同才會重算（compute 依版本號快取）
  const out = String(subjectView({ data: d, ui: { variant: 'noExclusion', selAbs: null } }, cls, r, st.id, subject));

  assert.match(out, /<th class="num">事假<\/th><th class="num">缺<\/th><th class="num">累計<\/th>/);
  assert.match(out, /曠課、事假、缺、累計以正式判定的「到校都算」計/);
  // 計入的「缺」標籤用 missing 樣式，與曠課同色（缺就是曠）
  assert.match(out, /class="chip missing"/);
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf-8');
  assert.match(css, /\.chip\.absent, \.chip\.missing \{ background: var\(--danger-soft\)/);
  // 全學期總計列：三個總節數之後依序是 曠課、事假、缺、累計
  const tot = out.match(/全學期總計<\/td>[\s\S]*?<\/tr>/)[0];
  const nums = [...tot.matchAll(/<td class="num">(\d+)<\/td>/g)].map((m) => Number(m[1]));
  const [a, p, m, cum] = nums.slice(-4);
  assert.ok(m >= 1, `缺欄總計應 ≥ 1（實得 ${m}）`);
  assert.equal(a + p + m, cum, `曠課 ${a}＋事假 ${p}＋缺 ${m} 應等於累計 ${cum}`);
  const official = r.students.find((x) => x.student.id === st.id).subjects.find((x) => x.subject === subject).modes.broad.noExclusion;
  assert.equal(cum, official.numerator);
  assert.equal(m, official.missing);
});
