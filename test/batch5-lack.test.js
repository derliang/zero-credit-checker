// 2026-12-29 第五批第 1～4 項（DESIGN §26）：資料不足不算待處理、課表不完整照算標暫定、
// 調課單問題逐條列在本頁、「看原因清單」貼著狀態。資料全部虛構。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, computeAll, classView, movesSignature, trackedClasses } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { issuesFor, finalStatus, openByStep } from '../app/issues.js';
import { flowStatus } from '../app/flow.js';
import { classLacks } from '../app/lack.js';
import { overviewView } from '../app/views/overview.js';
import { movesView } from '../app/views/moves.js';
import { studentView } from '../app/views/student.js';
import { subjectView } from '../app/views/subject.js';
import { leaveView } from '../app/views/leave.js';
import { moveIssues, PAGE_SIZE } from '../app/views/movelist.js';
import { reportItems, subjectReport, summaryReport } from '../app/report.js';
import { buildWarningSlip } from '../src/report/warning.js';
import { dialogRoster, planDownload, planSummary, DEFAULT_PREFS } from '../app/download.js';

const appOf = (data) => ({ data, rev: 1, ui: freshUi() });
const overview = (data, cls, result) => String(overviewView(appOf(data), classView(data, cls), result));
const verdict = (s) => s.slice(s.indexOf('class="card ov-verdict"'), s.indexOf('class="ov-cards"'));
// 能不能出報告的標籤和「下一步」在最上面那一列（#498），結論在下面的卡
const area = (s) => s.slice(s.indexOf('class="card hm-bar'), s.indexOf('class="ov-cards"'));
const count = (s, re) => (s.match(re) ?? []).length;

/** 把課表的起用日往後挪，前面幾週沒有課表 */
function partialDemo() {
  const d = demoData();
  for (const sc of Object.values(d.school.classes)) if (sc.timetableVersions?.length) sc.timetableVersions[0].startDate = '2026-09-28';
  return d;
}

test('課表沒涵蓋整學期：照算、不暫停判定、不列待處理，第二套算法一致', () => {
  const d = partialDemo();
  const c = d.classes[0];
  const r = compute(d, c, 'p1');
  assert.ok(r.anomalies.some((a) => a.code === 'no_timetable_version'));
  assert.equal(r.gate.held, 0);
  assert.equal(r.crosscheck.ok, true, JSON.stringify(r.crosscheck.mismatches.slice(0, 2)));
  assert.match(r.blocked, /^課表缺 8\/31～9\/25$/);
  assert.ok(r.students.every((st) => st.blocked === r.blocked && st.subjects.length));
  const issues = issuesFor(appOf(d), classView(d, c), r);
  assert.ok(!r.anomalies.some((a) => a.code === 'total_basis_mismatch' && /沒有課表/.test(a.message)));
  const doubted = (x) => x.subjects.filter((s) => s.totalDoubt).map((s) => s.subject);
  assert.ok(doubted(r).every((s) => doubted(compute(demoData(), demoData().classes[0], 'full')).includes(s)), '缺課表不會多出「應出席節數待確認」');
  assert.ok(!issues.items.some((x) => /課表版本涵蓋|課表還沒涵蓋|課表當天沒有課/.test(`${x.title}${x.detail}`)), issues.items.map((x) => x.title).join('／'));
  const final = finalStatus(r, issues);
  assert.equal(final.ok, false);
  if (!issues.open.length) assert.equal(final.label, '暫定：課表缺 8/31～9/25');
});

test('課表不完整：缺課明細表、預警單、總表、自訂下載都不出', () => {
  const d = partialDemo();
  const c = d.classes[0];
  const r = compute(d, c, 'p2');
  const st = r.students[0];
  assert.deepEqual(reportItems(r, { mode: 'broad' }), []);
  assert.throws(() => subjectReport(d, c, r, st.student.id, st.subjects[0].subject), /暫定/);
  assert.throws(() => summaryReport(d, c, r), /暫定/);
  assert.throws(() => buildWarningSlip(r, { studentId: st.student.id }), /暫定/);
  const roster = dialogRoster([{ cls: c, result: r }], 'broad', 'noExclusion');
  const prefs = { ...DEFAULT_PREFS, reports: ['slip', 'evidence', 'summary'] };
  const plan = planDownload(roster, roster[0].students.map((s) => s.key), prefs, { mode: 'broad' });
  assert.equal(plan.files.length, 0);
  assert.match(planSummary(plan, prefs).note, /高一甲班（課表缺 8\/31～9\/25）的結果是暫定的/);
});

test('課表不完整：檢核結果寫「暫定」與補匯入口，下載鈕停用', () => {
  const d = partialDemo();
  const c = d.classes[0];
  const s = overview(d, c, compute(d, c, 'p3'));
  const top = verdict(s);
  assert.match(s.slice(s.indexOf('class="card hm-bar'), s.indexOf('class="card ov-verdict"')), /暫定/);
  assert.match(area(s), /href="#\/timetable"/);
  assert.doesNotMatch(top, /<b>[1-9]\d* 人<\/b>/, '有人數的數字都標暫定');
  assert.match(s, /data-scope="flagged" disabled/);
});

test('沒有課表：寫「無法計算」、人數寫「—」，不列待處理', () => {
  const d = demoData();
  const c = d.classes[0];
  d.school.classes[c.classKey].timetableVersions = [];
  const r = compute(d, c, 'n1');
  const issues = issuesFor(appOf(d), classView(d, c), r);
  assert.ok(!issues.items.some((x) => /課表/.test(x.title)), issues.items.map((x) => x.title).join('／'));
  assert.throws(() => summaryReport(d, c, r), /還沒匯入課表/);
  const top = verdict(overview(d, c, r));
  if (!issues.open.length) assert.match(overview(d, c, r), /無法計算：還沒匯入課表/);
  assert.match(top, /<b>—<\/b>/);
  assert.doesNotMatch(top, /<b>0 人<\/b>/);
  assert.deepEqual(classLacks(d, c, r).map((x) => x.short).slice(0, 1), ['缺課表']);
});

test('沒有缺曠紀錄：人數寫「—」不寫「0 人」，寫缺什麼，不算待處理', () => {
  const d = demoData();
  for (const c of d.classes) { c.absences = []; c.attendanceImports = []; }
  d.attendance = { imports: [] };
  const c = d.classes[0];
  const r = compute(d, c, 'a1');
  const issues = issuesFor(appOf(d), classView(d, c), r);
  assert.ok(!issues.items.some((x) => /缺曠資料/.test(x.title)));
  const top = verdict(overview(d, c, r));
  assert.equal(count(top, /<b>—<\/b>/g), 5);   // 三張名單數字＋適性輔導、本週缺課（#505）
  assert.doesNotMatch(top, /\d 人<\/b>/);
  const head = area(overview(d, c, r));
  assert.match(head, /還沒有請假或缺曠紀錄/);
  assert.match(top, /缺課要匯入後才知道/);
  assert.doesNotMatch(top, /可出報告|可定案|可以下載報告了/);
  const cards = overview(d, c, r);
  assert.doesNotMatch(cards.slice(cards.indexOf('class="ov-cards"'), cards.indexOf('aria-label="計算依據"')), /class="small muted">0 人/);
  assert.match(head, /href="#\/leave"/);
  assert.equal(flowStatus(d, undefined, issues).result.state, 'info');
});

test('沒有任何調課紀錄：單班寫一行提醒；確認過調課單或標了沒有調課就不寫', () => {
  const d = demoData();
  const c = d.classes[0];
  d.school.classes[c.classKey].moves = [];
  d.settings.movesConfirmed = null;
  const codes = () => classLacks(d, c, compute(d, c, `m${Math.random()}`)).map((x) => x.code);
  assert.ok(codes().includes('moves'));
  d.settings.noMoves = true;
  assert.ok(!codes().includes('moves'));
  d.settings.noMoves = false;
  d.settings.movesConfirmed = { sig: movesSignature(d), at: '2026-12-01' };
  assert.ok(!codes().includes('moves'));
});

test('全校：「各班資料還缺什麼」逐班列出，不算待處理', () => {
  const d = partialDemo();
  d.settings.movesConfirmed = null;
  const members = trackedClasses(d);
  const all = computeAll(d, 'x1', members);
  const s = String(overviewView(appOf(d), { id: '__all__', name: '全校', members, timetableVersions: members.flatMap((x) => classView(d, x).timetableVersions) }, all, { cross: true }));
  const card = s.slice(s.indexOf('aria-label="各班資料還缺什麼"'), s.indexOf('id="pg-todo"'));
  assert.match(card, /不算待處理/);
  for (const c of members) assert.match(card, new RegExp(`>${c.name}・`));
});

test('「看原因清單」緊跟在狀態標籤旁，不在進度列下面', () => {
  const d = demoData();
  const c = d.classes[1];
  const s = overview(d, c, compute(d, c, 'b1'));
  assert.match(s, /<div class="hm-line"><span class="pill[^"]*">[^<]*<\/span><button type="button" class="btn sm primary no-print" data-action="goto-reasons">(看原因清單|看要核對的事) ↓<\/button>/);
  assert.equal(count(s, /看原因清單|看要核對的事/g), 1);
});

/** 兩班、超過一頁的調課單問題 */
function manyMoveProblems() {
  const d = demoData();
  d.settings.movesConfirmed = null;
  for (const [i, c] of d.classes.slice(0, 2).entries()) {
    const slot = (date, period) => ({ date, period });
    d.school.classes[c.classKey].moves = Array.from({ length: 4 }, (_, n) => ({
      id: `b${i}-${n}`, sheetId: `S${i}${n}`, source: '虛構調課單.docx', subject: '數',
      from: slot(`2026-11-0${2 + n}`, 1), to: slot(`2026-11-0${2 + n}`, 2), pending: true, pendingReason: '單據「數」，課表「國」',
    }));
  }
  return d;
}

test('調課單頁：步驟列、提示、清單三處件數相同；一次列 5 件，只展開一件', () => {
  const d = manyMoveProblems();
  const members = trackedClasses(d);
  const all = computeAll(d, 'v1', members);
  const pseudo = { id: '__all__', name: '全校', members, timetableVersions: members.flatMap((x) => classView(d, x).timetableVersions) };
  const app = appOf(d);
  const issues = issuesFor(app, pseudo, all);
  const n = moveIssues(issues).length;
  assert.ok(n > PAGE_SIZE);
  assert.equal(openByStep(issues).get('moves').length, n);
  assert.equal(flowStatus(d, undefined, issues).steps.find((x) => x.key === 'moves').summary, `${n} 件待處理`);
  const page = String(movesView(app, classView(d, d.classes[0]), null, { cross: true, members, all, pseudo }));
  assert.match(page, new RegExp(`! ${n} 件調課單問題要處理[^]*?data-action="goto-reasons" data-v="mv-issues">前往處理 ↓`));
  assert.match(page, new RegExp(`待處理的調課單問題 <span class="small muted">（${n} 件）`));
  assert.equal(count(page, /<li class="mv-issue[ "]/g), PAGE_SIZE);
  assert.equal(count(page, /<li class="mv-issue open"/g), 1);
  assert.equal(count(page, />展開處理<\/button>/g), PAGE_SIZE - 1);
  assert.match(page, new RegExp(`再看 ${Math.min(PAGE_SIZE, n - PAGE_SIZE)} 件`));
  assert.match(page, /全部班級 \d+/);
  assert.match(page, /data-action="move-fix"/);   // 展開的那一件可以就地處理
  assert.doesNotMatch(page, /pend-sheet/);        // 原「待確認」卡併進清單
});

test('調課單頁：班級膠囊篩選；從別處指過來的那一筆自動展開', () => {
  const d = manyMoveProblems();
  const c = d.classes[1];
  const app = appOf(d);
  const r = compute(d, c, 'v2');
  app.ui.moveAt = ['b1-3'];
  const page = String(movesView(app, classView(d, c), r, {}));
  const open = page.slice(page.indexOf('<li class="mv-issue open"'));
  assert.match(open.slice(0, open.indexOf('展開處理') > 0 ? open.indexOf('展開處理') : undefined), /data-id="b1-3"/);
});

test('課表不完整：學生頁、科目頁寫暫定並停用下載；請假與缺曠頁一行提醒', () => {
  const d = partialDemo();
  const c = d.classes[0];
  const r = compute(d, c, 'p4');
  const st = r.students[0];
  for (const page of [
    String(studentView(appOf(d), classView(d, c), r, st.student.id)),
    String(subjectView(appOf(d), classView(d, c), r, st.student.id, st.subjects[0].subject)),
  ]) {
    assert.match(page, /課表缺 8\/31～9\/25，結果是暫定的：不能下載缺課明細表、預警單與總表/);
    for (const b of page.match(/<button[^>]*data-action="(report|report-bundle|report-summary|slip-dl)"[^>]*>/g) ?? []) assert.match(b, /disabled/, b);
  }
  const leave = String(leaveView(appOf(d), classView(d, c), r, {}));
  assert.equal(count(leave, /這一班的課表缺 8\/31～9\/25/g), 1);
});
