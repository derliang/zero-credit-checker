// 清單 26、28：選了哪一種算法，學生頁與單科頁就依它顯示；非正式算法標「參考試算」且不能下載缺課明細表（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView } from '../app/model.js';
import { freshUi, officialOf, modeLabel } from '../app/ui.js';
import { studentView } from '../app/views/student.js';
import { subjectView } from '../app/views/subject.js';
import { MODES } from '../src/index.js';

const data = demoData();
const cls = data.classes[0];
const result = compute(data, cls, 1);
const view = classView(data, cls);
const id = result.students[0].student.id;
const official = officialOf(data);
const other = MODES.find((m) => m !== official);
const app = (reportMode) => ({ data, rev: 1, ui: { ...freshUi(), reportMode } });
const stu = (mode) => String(studentView(app(mode), view, result, id));
const sub = (mode) => String(subjectView(app(mode), view, result, id, '數學'));

test('學生頁、單科頁一律依正式算法，標題下標「依…（正式）・改算法」，頁面上沒有算法下拉（設計稿第 9 項）', () => {
  for (const page of [stu(other), sub(other)]) {
    assert.doesNotMatch(page, /pill info">參考試算|data-action="report-mode"/);
    assert.ok(page.includes(`依「${modeLabel(official)}」（正式）<a href="#/settings?tab=rules">改算法</a>`));
  }
  assert.doesNotMatch(stu(other), /data-action="report-bundle"[^>]*disabled/);
  assert.ok(sub(other).includes(`正式判定：`));
});

test('重大變故事假的切換只在「看其他算法比較」展開後出現', () => {
  assert.doesNotMatch(stu(), /data-key="variant"/);
  const open = String(studentView({ data, rev: 1, ui: { ...freshUi(), allModes: true } }, view, result, id));
  assert.match(open, /data-key="variant"/);
});

test('學生頁摘要：標籤與數值兩欄條列，班級不重複，驗算結果獨立標示', () => {
  const s = stu();
  const summary = s.slice(s.indexOf('stu-summary'), s.indexOf('</dl>'));
  assert.match(summary, /<dt>學號<\/dt>[\s\S]*<dt>事假・曠課<\/dt>/);
  assert.ok(!summary.includes(cls.name));
  // 設計稿 P08（2026-12-28）：姓名下一行寫算法與資料截至日，不重複班名
  const lead = s.slice(s.indexOf('<p class="sub">'), s.indexOf('</p>', s.indexOf('<p class="sub">')));
  assert.match(lead, /依「[^」]+」（正式）/);
  assert.ok(!lead.includes(cls.name));
});
