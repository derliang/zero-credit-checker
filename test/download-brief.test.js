// 下載版本與範圍（#517、#524）、PDF 依報表種類分開（#514）。虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { dialogRoster, planDownload, buildDownload, downloadPrefs, splitPrints, overKeys } from '../app/download.js';
import { readZip } from '../src/report/index.js';

const text = (bytes) => [...readZip(bytes)].filter(([n]) => n.endsWith('.xml')).map(([, b]) => new TextDecoder().decode(b)).join('').replace(/<[^>]+>/g, '').replace(/\s/g, '');

function setup(more = {}) {
  const data = demoData();
  const parts = data.classes.map((cls) => ({ cls, result: compute(data, cls, 'brief') }));
  const mode = parts[0].result.meta.officialMode;
  const roster = dialogRoster(parts, mode, 'noExclusion');
  const prefs = { ...downloadPrefs(data), reports: ['evidence'], ...more };
  const plan = planDownload(roster, overKeys(roster), prefs, { mode, day: '20270102' });
  const ctx = { mode, variant: 'noExclusion', today: '2027-01-02', zipName: '報表_x.zip' };
  return { data, roster, prefs, plan, ctx };
}
const levelsOf = (plan) => plan.units.flatMap((u) => u.entries.flatMap((e) => e.subjects.map((s) => e.entry.levels.get(s))));

test('預設：簡要版、只出已達 1/3、簽收欄不勾、PDF 分開', () => {
  const p = downloadPrefs(demoData());
  assert.deepEqual([p.version, p.levels, p.sign, p.pdfSplit, p.extra], ['brief', ['reached'], false, true, []]);
});

test('缺課明細表只放已達 1/3；預警單照舊包含預警與提醒', () => {
  const { plan } = setup();
  assert.ok(plan.units.length && levelsOf(plan).every((l) => l === 'reached'));
  const slip = setup({ reports: ['slip'] }).plan;
  assert.ok(levelsOf(slip).some((l) => l !== 'reached'));
});

test('簡要版一位學生一份、多科同一張；沒勾簽收欄就沒有', () => {
  const { data, plan, ctx } = setup({ split: 'student-subject', formats: ['docx'] });
  const students = new Set(plan.units.map((u) => u.entries[0].entry.key));
  assert.equal(plan.units.length, students.size);
  assert.ok(plan.files.every((f) => f.name.startsWith('缺課通知_')));
  const one = { ...plan, units: plan.units.slice(0, 1), files: plan.files.slice(0, 1) };
  const plain = text(buildDownload(data, one, ctx).file.bytes);
  for (const s of ['缺課通知', '缺曠事假節數', '達到1/3日期', '資料指紋']) assert.ok(plain.includes(s), s);
  assert.ok(!plain.includes('簽收欄') && !plain.includes('行事曆依據') && !plain.includes('判定依據'));
  assert.ok(text(buildDownload(data, { ...one, sign: true }, ctx).file.bytes).includes('學生簽名家長簽章導師'));
});

test('PDF 依報表種類分開', () => {
  const { data, plan, ctx } = setup({ reports: ['slip', 'evidence'], formats: ['pdf'] });
  const out = buildDownload(data, plan, ctx);
  assert.deepEqual(splitPrints(out.prints, ctx.zipName).map((j) => j.name), ['預警單_x', '缺課明細表_x']);
});

test('從存證印出當時的詳細版（#517）', async () => {
  const { buildProof, detailReports, hasEvidence } = await import('../app/proof.js');
  const { data, plan } = setup({ formats: ['docx'] });
  const u = plan.units[0];
  const { cls, entry, subjects } = u.entries[0];
  const scopes = [{ classId: cls.id, pairs: subjects.map((s) => [entry.st.student.id, s]) }];
  const { record, dataText } = buildProof(data, { kind: 'custom', label: '缺課明細表・高一甲班', mode: plan.units.mode ?? 'broad', variant: 'noExclusion', scopes, today: '2027-01-02' }, { now: new Date('2027-01-02T00:00:00Z') });
  assert.ok(hasEvidence(record));
  const { files, failed } = detailReports(record, JSON.parse(dataText));
  assert.deepEqual(failed, []);
  assert.equal(files.length, subjects.length);
  const t = text(files[0].data);
  assert.ok(t.includes(record.prints[0].sha256.slice(0, 16)), '指紋和當時一樣');
});
