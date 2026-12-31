// 使用者 2026-12-30：分母公式依目前勾選的扣除項目產生（含自訂類別），不寫死。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, engineInput } from '../app/model.js';
import { settingsView } from '../app/views/settings.js';
import { subjectView } from '../app/views/subject.js';
import { buildSubjectReport, readZip, renderDocx, renderXlsx } from '../src/report/index.js';
import { buildSchoolSummary } from '../src/report/school-summary.js';
import { denominatorFormula } from '../src/wording.js';

const dec = new TextDecoder();
const NAME = '虛構校外參訪';

/** 勾一個自訂類別（沒有任何一天標它：0 節也要列在公式裡） */
function page() {
  const data = demoData();
  data.settings.officialMode = 'broad';
  data.settings.markTypes = { ...(data.settings.markTypes ?? {}), trip: NAME };
  data.settings.modeRules = { ...data.settings.modeRules, broad: ['holiday', 'trip'] };
  const cls = data.classes[0];
  const app = { data, rev: 1, ui: { variant: 'noExclusion', selAbs: null, setTab: 'rules' } };
  const result = compute(data, cls, 1);
  const st = result.students[0];
  return { data, cls, app, result, st };
}
const text = (files) => [...files].filter(([k]) => k.endsWith('.xml')).map(([, v]) => dec.decode(v)).join('');

test('公式：勾選的類別逐項列出；沒勾任何類別就沒有週末補課', () => {
  assert.equal(denominatorFormula(['假日', NAME]), `學分 × 週數 − 假日 − ${NAME} − 休業式下午 − 調到不計節次 ＋ 週末補課`);
  assert.equal(denominatorFormula([]), '學分 × 週數 − 休業式下午 − 調到不計節次');
});

test('設定頁兩處：不上課的類別卡、正式判定算法卡', () => {
  const s = page();
  const out = String(settingsView(s.app, s.cls, s.result));
  const want = denominatorFormula(['假日', NAME]);
  assert.equal(out.split(want).length - 1, 2);
  assert.ok(out.includes(denominatorFormula([])), '照學分算那張卡');
  assert.doesNotMatch(out, /勾選類別的不上課節數/);
});

test('單科明細的算法卡列出自訂類別，不再列算式與推導（使用者 2026-12-31）', () => {
  const s = page();
  const out = String(subjectView(s.app, s.cls, s.result, s.st.student.id, '數學'));
  assert.ok(out.includes(`到校都算（不上課：假日、${NAME}）`));
  const card = out.match(/<div class="mode-card">[\s\S]*?<\/ul>/)?.[0] ?? '';
  assert.doesNotMatch(card, /× 3 [=＝≥]|應出席節數：|不上課 \d+（/);
});

test('Word、Excel：公式說明列出自訂類別', () => {
  const s = page();
  const model = buildSubjectReport(s.result, { studentId: s.st.student.id, subject: '數學', input: engineInput(s.data, s.cls) });
  assert.match(model.totalsDetail[0].formula, new RegExp(`${NAME}0`));
  assert.match(model.regulationNote, new RegExp(NAME));
  const word = text(readZip(renderDocx(model)));
  assert.match(word, new RegExp(`該週被扣除的節數（假日、${NAME}）`));
  assert.match(word, new RegExp(`${NAME} 0`));
  const excel = text(readZip(renderXlsx(model)));
  assert.match(excel, new RegExp(`該週不上課節數（假日、${NAME}）`));
  assert.match(excel, new RegExp(`${NAME} 0 節`));
});

test('全校總表「計算依據」列出自訂類別', () => {
  const m = buildSchoolSummary([], { modeRules: { broad: ['holiday', 'trip'], loose: [] }, markTypes: { holiday: '假日', trip: NAME }, generatedAt: '2026-12-30T00:00:00.000Z' });
  const rows = JSON.stringify(m.blocks.find((b) => b.name === 'basis'));
  assert.ok(rows.includes(denominatorFormula(['假日', NAME])), rows);
});
