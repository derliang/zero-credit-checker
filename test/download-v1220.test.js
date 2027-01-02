// 第 22 項：自訂下載（設計稿「下載報表」）。規劃、檔名、份數、合併與視窗畫面（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { officialOf } from '../app/ui.js';
import { readZip } from '../src/report/index.js';
import {
  downloadPrefs, savePrefs, DEFAULT_PREFS, dialogRoster, overKeys, onlyStudent, subjectStats, planDownload, planSummary, buildDownload, zipNameOf, buildDownloadSteps, quickKeys,
} from '../app/download.js';
import { downloadDialog, matchStudent, shownStudents, shownSubjects } from '../app/views/downloaddlg.js';

const setup = () => {
  const d = demoData();
  const mode = officialOf(d);
  const parts = d.classes.map((cls) => ({ cls, result: compute(d, cls, 'dl') })).filter((p) => !p.result.error);
  const roster = dialogRoster(parts, mode, 'noExclusion');
  return { d, mode, roster };
};
const keyOf = (roster, name) => roster.flatMap((g) => g.students).find((s) => s.st.student.name === name).key;
const prefs = (over = {}) => ({ ...DEFAULT_PREFS, reports: ['slip'], formats: ['docx'], subjects: [], ...over });
const text = (bytes, part = 'word/document.xml') => new TextDecoder().decode(readZip(bytes).get(part));

test('有超標科目的學生；科目有人超標的排前面', () => {
  const { roster } = setup();
  const keys = overKeys(roster);
  assert.equal(keys.length, 4);
  const names = roster.flatMap((g) => g.students).filter((s) => keys.includes(s.key)).map((s) => s.st.student.name);
  assert.deepEqual(names, ['林一帆', '李四方', '吳六安', '何小青']);
  const lin = roster[0].students.find((s) => s.st.student.name === '林一帆');
  assert.deepEqual(lin.over, ['數學', '歷史']);
  assert.equal(lin.level, 'reached');
  const stats = subjectStats(roster, (x) => ['國文', '英文', '數學'].indexOf(x) + 1 || 99);
  const firstNone = stats.findIndex((x) => !x.over);
  assert.ok(stats.slice(firstNone).every((x) => !x.over), '沒人超標的科目都在後面');
  assert.deepEqual(stats.slice(0, 2).map((x) => x.subject), ['國文', '數學'], '有人超標的依課表順序');
  assert.ok(stats.some((x) => x.subject === '英文' && x.over === 0));
});

test('上次的選擇：同一學期沿用報表、格式、科目、分法；換學期回到預設', () => {
  const { d } = setup();
  assert.deepEqual(downloadPrefs(d).reports, ['slip']);
  savePrefs(d, { reports: ['slip', 'summary'], formats: ['docx', 'xlsx'], subjectMode: 'pick', subjects: ['數學'], split: 'one' });
  const p = downloadPrefs(d);
  assert.deepEqual([p.reports, p.formats, p.subjectMode, p.subjects, p.split], [['slip', 'summary'], ['docx', 'xlsx'], 'pick', ['數學'], 'one']);
  d.semester.label = '115 學年度第二學期';
  assert.deepEqual(downloadPrefs(d).reports, ['slip']);
  assert.equal(downloadPrefs(d).split, 'student');
});

test('每位學生一份：檔名「預警單_班_座號_姓名_科目等N科」，多份打包成 zip、每班一個資料夾', () => {
  const { d, mode, roster } = setup();
  const plan = planDownload(roster, overKeys(roster), prefs(), { mode, scopeName: '全校', day: '20261228' });
  assert.equal(plan.files.length, 4);
  assert.ok(plan.files.some((f) => f.name === '預警單_高一甲班_01_林一帆_數學等2科.docx'));
  assert.equal(planSummary(plan, prefs()).line, '4 位學生・達提醒門檻的科目・預警單 4 份（Word）');
  const out = buildDownload(d, plan, { mode, variant: 'noExclusion', today: '2026-12-28', zipName: zipNameOf(d.semester.label, '全校', '20261228') });
  assert.equal(out.made, 4);
  assert.equal(out.file.mime, 'application/zip');
  assert.match(out.file.fileName, /^報表_115學年度第一學期（範例）_全校_20261228\.zip$/);
  const names = [...readZip(out.file.bytes).keys()];
  assert.ok(names.includes('高一甲班/預警單_高一甲班_01_林一帆_數學等2科.docx'));
  assert.ok(names.includes('高一乙班/預警單_高一乙班_05_何小青_化學.docx'));
});

test('指定科目：只輸出勾了又超標的組合，不產生空白檔；只有一份時直接下載不壓縮', () => {
  const { d, mode, roster } = setup();
  const sel = [keyOf(roster, '林一帆'), keyOf(roster, '李四方')];
  const p = prefs({ subjectMode: 'pick', subjects: ['國文', '數學'] });
  const plan = planDownload(roster, sel, p, { mode });
  assert.deepEqual(plan.files.map((f) => f.name), ['預警單_高一甲班_01_林一帆_數學.docx', '預警單_高一甲班_04_李四方_國文.docx']);
  const s = planSummary(plan, p);
  assert.equal(s.line, '2 位學生・國文、數學・預警單 2 份（Word）');
  assert.match(s.note, /林一帆：數學　李四方：國文。/);
  assert.match(s.note, /勾了但沒達提醒門檻的組合不會產生空白檔，例如林一帆的國文。/, '照設計稿 B 舉一個沒產生的組合');
  const one = planDownload(roster, [sel[0]], p, { mode });
  const out = buildDownload(d, one, { mode, variant: 'noExclusion', today: '2026-12-28', zipName: 'x.zip' });
  assert.equal(out.file.fileName, '預警單_高一甲班_01_林一帆_數學.docx');
  const xml = text(out.file.bytes);
  assert.match(xml, /數學/);
  assert.doesNotMatch(xml, /歷史/, '沒勾的科目不放進預警單');
});

test('各科總表：勾了沒超標但有缺課的科目也照實列出，摘要會說明', () => {
  const { mode, roster } = setup();
  const lin = roster[0].students.find((s) => s.st.student.name === '林一帆');
  const quiet = lin.st.subjects.find((sr) => !lin.over.includes(sr.subject) && !sr.hold?.length && sr.modes[mode].noExclusion.numerator > 0);
  assert.ok(quiet, '範例資料要有一科有缺課但沒超標');
  const p = prefs({ reports: ['summary'], subjectMode: 'pick', subjects: ['數學', quiet.subject] });
  const plan = planDownload(roster, [lin.key], p, { mode });
  assert.deepEqual(plan.units[0].entries[0].subjects.sort(), ['數學', quiet.subject].sort());
  assert.match(planSummary(plan, p).note, new RegExp(`${quiet.subject}沒達提醒門檻也可以勾`));
});

test('檔案怎麼分：每位學生每科一份、全部合成一份（Word 分段、Excel 每人一張工作表）', () => {
  const { d, mode, roster } = setup();
  const sel = overKeys(roster);
  const perSubject = planDownload(roster, sel, prefs({ split: 'student-subject' }), { mode });
  assert.equal(perSubject.files.length, 5, '林一帆兩科各一份＋其他三人各一份');
  const p = prefs({ split: 'one', formats: ['docx', 'xlsx'] });
  const one = planDownload(roster, sel, p, { mode, scopeName: '全校', day: '20261228' });
  assert.deepEqual(one.files.map((f) => f.name), ['預警單_全校_4位學生_20261228.docx', '預警單_全校_4位學生_20261228.xlsx']);
  const out = buildDownload(d, one, { mode, variant: 'noExclusion', today: '2026-12-28', zipName: 'x.zip' });
  assert.equal(out.made, 2);
  const zip = readZip(out.file.bytes);
  const docx = zip.get('預警單_全校_4位學生_20261228.docx');
  const xml = text(docx);
  for (const n of ['林一帆', '李四方', '吳六安', '何小青']) assert.match(xml, new RegExp(n));
  const wb = new TextDecoder().decode(readZip(zip.get('預警單_全校_4位學生_20261228.xlsx')).get('xl/workbook.xml'));
  assert.equal((wb.match(/<sheet /g) ?? []).length >= 4, true);
});

test('缺課明細表每科一份；報表與格式可複選，份數分開算', () => {
  const { mode, roster } = setup();
  const p = prefs({ reports: ['slip', 'evidence'], formats: ['docx', 'xlsx'] });
  const plan = planDownload(roster, overKeys(roster), p, { mode });
  assert.deepEqual(plan.byKind, { slip: 4, evidence: 4 });
  assert.equal(plan.files.length, 16);
  assert.equal(planSummary(plan, p).line, '4 位學生・達提醒門檻的科目・預警單 4 份＋缺課明細表 4 份（Word＋Excel）');
});

test('沒勾學生、報表、格式或科目時，摘要直接說缺什麼，不產生檔案', () => {
  const { mode, roster } = setup();
  const empty = planDownload(roster, [], prefs(), { mode });
  assert.equal(planSummary(empty, prefs()).line, '還沒有勾學生');
  const noFmt = prefs({ formats: [] });
  assert.equal(planSummary(planDownload(roster, overKeys(roster), noFmt, { mode }), noFmt).line, '還沒有勾格式');
  const noSubj = prefs({ subjectMode: 'pick', subjects: [] });
  const plan = planDownload(roster, overKeys(roster), noSubj, { mode });
  assert.equal(plan.files.length, 0);
  assert.equal(planSummary(plan, noSubj).line, '還沒有勾科目');
});

test('視窗：六區、每個清單都有全選（全部勾了變全不選），學生依班分組、沒超標的收起來', () => {
  const { mode, roster } = setup();
  const dl = { scope: 'school', selected: overKeys(roster), prefs: prefs(), q: '', open: [] };
  const plan = planDownload(roster, dl.selected, dl.prefs, { mode });
  const out = String(downloadDialog(dl, { roster, stats: subjectStats(roster), plan, summary: planSummary(plan, dl.prefs), title: '下載報表・全校', trial: false }));
  for (const s of ['1 報表', '2 版本', '3 學生', '4 科目', '5 條項', '6 檔案怎麼分', '可複選', '已選 4 位', '找學生：姓名、學號或座號', '全部清除', '達 0 分', '預警', '提醒', '勾班名＝本班全選',
    '（已選 3／12）', '＋ 顯示其他 9 位未達提醒的學生', '達提醒門檻的所有科目', '一人一檔（多科合併）', '取消', '下載ZIP檔']) assert.ok(out.includes(s), s);
  // #502：學生區用快速鈕和「全部清除」，不再有「只選達提醒門檻的」
  assert.ok(!out.includes('data-action="dl-over"') && !out.includes('data-action="dl-all"'));
  assert.ok(out.includes('✕ 已達') && out.includes('! 預警'));
  // 指定科目：科目清單也有全選
  dl.prefs = prefs({ subjectMode: 'pick', subjects: ['數學'] });
  const out2 = String(downloadDialog(dl, { roster, stats: subjectStats(roster), plan, summary: { line: 'x', note: '' }, title: 't', trial: false }));
  assert.ok(out2.includes('data-action="dl-sall"') && !out2.includes('data-action="dl-snone"'));
  assert.ok(out2.includes('無人達提醒') && out2.includes('1 位達提醒'));
});

test('從學生頁打開：只列這位學生，其他人收合；科目先列他超標的，其餘收在「其他 N 科」', () => {
  const { roster } = setup();
  const k = keyOf(roster, '林一帆');
  const dl = { scope: 'student', student: k, selected: [k], prefs: prefs({ subjectMode: 'pick', subjects: ['數學', '歷史'] }), q: '', open: [] };
  const sel = new Set(dl.selected);
  const v = shownStudents(roster[0], dl, sel);
  assert.deepEqual(v.shown.map((s) => s.st.student.name), ['林一帆']);
  assert.ok(v.collapsedAll);
  const stats = subjectStats(roster);
  const subj = shownSubjects(stats, dl, roster, sel);
  assert.deepEqual(subj.shown.map((x) => x.subject), ['數學', '歷史']);
  assert.equal(subj.hidden, stats.length - 2);
  const out = String(downloadDialog(dl, { roster: [roster[0]], stats, plan: { files: [] }, summary: { line: 'x', note: '' }, title: '下載報表・高一甲班 1 號 林一帆', trial: false }));
  assert.ok(out.includes('其他學生收合，要加人再展開'));
  assert.ok(out.includes(`＋ 其他 ${stats.length - 2} 科`));
  assert.ok(out.includes('（已選 1／12）'));
  assert.ok(!out.includes('勾班名＝本班全選'));
});

test('搜尋學生：姓名、學號或座號；搜尋時沒超標的也列出來', () => {
  const { roster } = setup();
  const st = roster[0].students.find((s) => !s.over.length).st;
  assert.ok(matchStudent(st, st.student.name));
  assert.ok(matchStudent(st, `${st.student.seat} 號`));
  assert.ok(!matchStudent(st, '不存在的名字'));
  const v = shownStudents(roster[0], { scope: 'school', q: st.student.name, open: [] }, new Set());
  assert.deepEqual(v.shown.map((s) => s.st.student.name), [st.student.name]);
});

test('參考試算：缺課明細表不能勾', () => {
  const { mode, roster } = setup();
  const dl = { scope: 'school', selected: [], prefs: prefs(), q: '', open: [] };
  const plan = planDownload(roster, [], dl.prefs, { mode, trial: true });
  const out = String(downloadDialog(dl, { roster, stats: subjectStats(roster), plan, summary: planSummary(plan, dl.prefs), title: 't', trial: true }));
  assert.match(out, /data-key="evidence" disabled/);
  assert.ok(out.includes('參考試算不能下載缺課明細表'));
});

test('各頁原本的下載按鈕保留，旁邊多「自訂下載…」；選擇清單一律用全選／全不選元件', () => {
  const ov = readFileSync(new URL('../app/views/overview.js', import.meta.url), 'utf8');
  const stu = readFileSync(new URL('../app/views/student.js', import.meta.url), 'utf8');
  assert.equal((ov.match(/data-action="dl-open-dialog"/g) ?? []).length, 2, '全校與單班各一個');
  for (const a of ['report-bundle', 'slip-school', 'summary-school', 'slip-all', 'report-summary']) assert.ok(ov.includes(`data-action="${a}"`), a);
  assert.ok(stu.includes('data-action="dl-open-dialog" data-scope="student"'));
  assert.ok(stu.includes("fileLabel('word', '預警單'") && stu.includes("fileLabel('word', '各科總表'"));
  for (const f of ['reportpick.js', 'settings.js', 'downloaddlg.js']) {
    const src = readFileSync(new URL(`../app/views/${f}`, import.meta.url), 'utf8');
    assert.ok(/pick(All|Toggle)\(/.test(src), f);
    assert.ok(!src.includes('取消選取'), f);
  }
});

test('#502：快速複選兩排都符合才勾；只按一排照那一排；都沒按就不勾', () => {
  const { roster } = setup();
  const graded = roster.map((g) => ({ ...g, grade: 1 }));
  const all = graded.flatMap((g) => g.students.map((s) => s.key));
  assert.deepEqual(quickKeys(graded, [], []), []);
  assert.deepEqual(quickKeys(graded, ['all'], []), all);
  assert.deepEqual(quickKeys(graded, ['1'], []), all);
  assert.deepEqual(quickKeys(graded, ['2'], []), []);
  const reached = graded.flatMap((g) => g.students.filter((s) => s.level === 'reached').map((s) => s.key));
  assert.ok(reached.length);
  assert.deepEqual(quickKeys(graded, [], ['reached']), reached);
  assert.deepEqual(quickKeys(graded, ['1'], ['reached']), reached);
  assert.deepEqual(quickKeys(graded, ['2'], ['reached']), []);
  assert.deepEqual(new Set(quickKeys(graded, [], ['reached', 'near', 'remind'])), new Set(overKeys(graded)));
});

test('#506：產生檔案逐份回報進度，跑完和同步版結果相同', () => {
  const { d: data, mode, roster } = setup();
  const variant = 'noExclusion';
  const p = prefs();
  const plan = planDownload(roster, overKeys(roster), p, { mode });
  const ctx = { mode, variant, today: '2026-12-28', zipName: 'x.zip', now: new Date('2026-12-28T00:00:00Z') };
  const gen = buildDownloadSteps(data, plan, ctx);
  const steps = [];
  let r = gen.next();
  while (!r.done) { steps.push(r.value); r = gen.next(); }
  assert.equal(steps.length, plan.files.length);
  assert.ok(steps[0].text.includes(`第 1／${plan.files.length} 份`));
  assert.equal(r.value.made, buildDownload(data, plan, ctx).made);
});

test('第 22 項：學生名單依嚴重程度排（已達 → 預警 → 提醒），同級依座號', async () => {
  const { shownStudents } = await import('../app/views/downloaddlg.js');
  const mk = (seat, level, over) => ({ key: `k${seat}`, level, over, st: { student: { seat, name: `生${seat}` } } });
  const g = { cls: { id: 'c' }, students: [mk(1, 'reached', ['數學']), mk(2, 'safe', []), mk(4, 'near', ['國文']), mk(6, 'reached', ['物理']), mk(8, 'remind', ['英文'])] };
  const sel = new Set(['k1', 'k4', 'k6', 'k8']);
  assert.deepEqual(shownStudents(g, { scope: 'school', open: [] }, sel).shown.map((s) => s.st.student.seat), [1, 6, 4, 8]);
  assert.deepEqual(shownStudents(g, { scope: 'school', open: ['c'] }, sel).shown.map((s) => s.st.student.seat), [1, 6, 4, 8, 2]);
});

test('從學生頁打開（其他學生收合）：「每科幾位超標」只算這位學生；摘要先說份數再說沒超標的科目', () => {
  const { mode, roster } = setup();
  const lin = keyOf(roster, '林一帆');
  const stats = subjectStats(onlyStudent(roster, lin));
  const by = Object.fromEntries(stats.map((x) => [x.subject, x.over]));
  assert.equal(by['數學'], 1);
  assert.equal(by['歷史'], 1);
  assert.equal(by['國文'], 0, '國文是別人超標，學生頁不算進來（設計稿 C：國文 無人超標）');
  assert.deepEqual(stats.slice(0, 2).map((x) => x.subject), ['數學', '歷史']);
  assert.equal(onlyStudent(roster, ''), roster, '沒指定學生就照全部算');
  const p = prefs({ reports: ['summary'], subjectMode: 'pick', subjects: ['數學', '歷史', '國文'] });
  const s = planSummary(planDownload(roster, [lin], p, { mode }), p);
  assert.equal(s.line, '1 位學生・數學、歷史、國文・各科總表 1 份（Word）');
  assert.equal(s.note, '只有一份時直接下載 Word 檔，不壓縮。國文沒達提醒門檻也可以勾，總表會照實列出缺課節數。');
});

// #260 檔案怎麼分：可選要不要依班分開
test('不依班分開：一人一檔不放班級資料夾；合併成一檔時全部一個檔', () => {
  const { d, mode, roster } = setup();
  const each = planDownload(roster, overKeys(roster), prefs({ byClass: false }), { mode });
  assert.equal(each.files.length, 4);
  assert.ok(each.files.every((f) => f.folder === null && /_(高一甲班|高一乙班)_/.test(f.name)));
  const one = planDownload(roster, overKeys(roster), prefs({ split: 'one', byClass: false }), { mode, scopeName: '全校' });
  assert.deepEqual(one.files.map((f) => f.name), ['預警單_全校_4位學生.docx']);
});

test('依班分開＋合併成一檔：每班一個合併檔，放在那一班的資料夾', () => {
  const { d, mode, roster } = setup();
  const p = prefs({ split: 'one', byClass: true });
  const plan = planDownload(roster, overKeys(roster), p, { mode, scopeName: '全校' });
  assert.deepEqual(plan.files.map((f) => [f.folder, f.name]), [['高一甲班', '預警單_高一甲班_3位學生.docx'], ['高一乙班', '預警單_高一乙班_1位學生.docx']]);
  const out = buildDownload(d, plan, { mode, variant: 'noExclusion', today: '2026-12-28', zipName: 'a.zip' });
  assert.equal(out.made, 2);
  assert.deepEqual([...readZip(out.file.bytes).keys()], ['高一甲班/預警單_高一甲班_3位學生.docx', '高一乙班/預警單_高一乙班_1位學生.docx']);
});

test('依班分開與取消的條項記在本學期；舊的「全部合成一份」沒記分班時照原本不分班', () => {
  const { d } = setup();
  assert.equal(downloadPrefs(d).byClass, true);
  savePrefs(d, { reports: ['slip'], formats: ['docx'], subjectMode: 'all', subjects: [], split: 'student', byClass: false, omit: { slip: ['detail.type', '不存在'], x: ['a'] } });
  const p = downloadPrefs(d);
  assert.equal(p.byClass, false);
  assert.deepEqual(p.omit, { slip: ['detail.type'] });
  d.settings.downloadPrefs = { term: d.semester.label, reports: ['slip'], formats: ['docx'], subjects: [], split: 'one' };
  assert.equal(downloadPrefs(d).byClass, false);
});
