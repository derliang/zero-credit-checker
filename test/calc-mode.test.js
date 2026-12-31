// 清單 26、28：選了哪一種算法，學生頁與單科頁就依它顯示；非正式算法標「參考試算」且不能下載缺課明細表（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, classView } from '../app/model.js';
import { freshUi, officialOf, modeLabel } from '../app/ui.js';
import { studentView } from '../app/views/student.js';
import { subjectView } from '../app/views/subject.js';
import { leaveRows } from '../app/views/leave.js';
import { MODES } from '../src/index.js';
import { thirdText } from '../src/wording.js';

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

test('只呈現選定的算法：沒有另一種算法的欄位、卡片與「看其他算法比較」（使用者 2026-12-31）', () => {
  for (const page of [stu(), sub()]) {
    // 「應出席節數待確認：照學分算…」是資料核對提醒，不是並列兩種算法
    assert.ok(!new RegExp(`<th[^>]*>${modeLabel(other)}|data-label="${modeLabel(other)}"|<h3>${modeLabel(other)}|${modeLabel(other)}＝`).test(page), modeLabel(other));
    assert.doesNotMatch(page, /看其他算法比較|data-key="allModes"/);
  }
});

test('重大變故事假的切換只在這位學生有重大變故事假時出現', () => {
  const withAbs = (fn) => ({ ...result, students: [{ ...result.students[0], absences: fn(result.students[0].absences) }, ...result.students.slice(1)] });
  const none = withAbs((list) => list.map((a) => ({ ...a, majorEvent: false })));

  assert.doesNotMatch(String(studentView(app(), view, none, id)), /data-key="variant"/);
  const marked = withAbs((list) => [...list, { ...list[0], majorEvent: true }]);
  assert.match(String(studentView(app(), view, marked, id)), /data-key="variant"/);
});

test('單科明細的算法卡下方只有三項條列', () => {
  const card = sub().match(/<div class="mode-card">[\s\S]*?<\/ul>/)?.[0] ?? '';
  const items = [...card.matchAll(/<li>([^：]+)：/g)].map((m) => m[1]);
  assert.deepEqual(items, ['應出席節數', '曠課＋事假＋缺節數', '達標時間點']);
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

test('缺曠名單的「計入缺課節數」和各科判定同一把尺：扣掉的節次不算', () => {
  const sum = (officialMode) => {
    const d = demoData();
    d.settings.officialMode = officialMode;
    return leaveRows({ data: d, rev: 2, ui: { ...freshUi() } }, d.classes).reduce((n, r) => n + r.counted, 0);
  };
  assert.ok(sum('loose') > sum('broad'), '照學分算不扣日子；到校都算要扣掉考試、假日那幾節');
});

test('缺課比例：剛好三分之一算已達；差一節未達；百分比不進位（虛構數字）', () => {
  assert.equal(thirdText(12, 36, 12 * 3 >= 36), '缺 12 節 ÷ 應出席 36 節 ＝ 33.3%，已達 33.3%（門檻 12 節）');
  assert.equal(thirdText(11, 36, false), '缺 11 節 ÷ 應出席 36 節 ＝ 30.5%，未達 33.3%（門檻 12 節）');
  assert.match(thirdText(2, 3, true), /＝ 66\.6%/);
  // 33.33…% 以下一律不得寫成已達：判斷用整數比，不看四捨五入
  assert.equal(thirdText(333, 1000, 333 * 3 >= 1000), '缺 333 節 ÷ 應出席 1000 節 ＝ 33.3%，未達 33.3%（門檻 334 節）');
  assert.equal(thirdText(5, 20, null), '缺 5 節 ÷ 應出席 20 節 ＝ 25.0%');
});

test('單科明細兩張卡都寫百分比，沒有「× 3」算式', () => {
  const page = sub();
  assert.equal(page.match(/缺 \d+ 節 ÷ 應出席 \d+ 節 ＝ [\d.]+%/g)?.length, 2);
  assert.doesNotMatch(page, /× 3/);
});
