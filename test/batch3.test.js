// 第三批回饋（docs/歷史/交接-2026-12-27-第三批回饋清單.md）的測試案例。資料全部虛構。
import { studentView } from '../app/views/student.js';
import { errorHelp, hasHelp } from '../app/errorhelp.js';
import { todoButton, nextTask, stepHead } from '../app/views/shell.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statTotal, statRecords, isStatPeriod } from '../src/attendance/index.js';
import { parseLeavePaste, toAbsences, rowEffect } from '../app/leavepaste.js';
import { applyLeaveRecords } from '../app/model.js';
import { leavePreviewView } from '../app/views/importview.js';
import { movesFacts, movesAskDialog, movesStatus } from '../app/views/movesconfirm.js';
import { movesSignature } from '../app/model.js';
import { demoData } from './helpers/demo-fixture.js';
import { demoData as sample, DEMO_NOTE } from '../app/demo.js';
import { compute, classView, emptyData } from '../app/model.js';
import { creditStats, creditCheck, creditDoubt, totalDoubts } from '../app/credits.js';
import { flowStatus } from '../app/flow.js';
import { issuesFor } from '../app/issues.js';
import { judge } from '../src/engine.js';
import { remindFor } from '../src/constants.js';
import { freshUi } from '../app/ui.js';
import { overviewView, openItems } from '../app/views/overview.js';
import { crossPanel } from '../app/views/crosspanel.js';
import { trackedClasses } from '../app/model.js';
import { splitByMonth } from '../app/views/subject.js';
import { calendarView } from '../app/views/calendar.js';
import { wholeDayExams, examsToPeriods } from '../app/calendar-list.js';
import { todoView } from '../app/views/todo.js';
import { sheetRows } from '../app/views/sheetview.js';
import { readableDates } from '../app/model.js';
import { manualCheck, goBlock } from '../app/views/movecheck.js';
import { readFileSync } from 'node:fs';

test('缺曠統計不含第 8、9 節（使用者 2026-12-27）', () => {
  const att = { records: [0, 1, 7, 8, 9].map((period) => ({ period })) };
  assert.equal(statTotal(att), 3);
  assert.deepEqual(statRecords(att).map((r) => r.period), [0, 1, 7]);
  assert.equal(isStatPeriod('8'), false);
  assert.equal(statTotal(undefined), 0);
});

// ───────── 貼上請假（第 16～19 項、規則 14／28） ─────────
const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const PUPILS = [1, 2, 3, 4].map((n) => ({ id: `p${n}`, seat: n, studentNo: `99000${n}`, name: `虛構生${n}` }));
const SLOTS = (date) => (/-(05|06)$/.test(date) && date.startsWith('2026-12') ? [] : [1, 2, 3, 4, 5, 6, 7].map((period) => ({ period, subject: '數學' })));
const paste = (lines, extra = {}) => parseLeavePaste(lines.join('\n'), { students: PUPILS, absences: [], semester: SEM, slotsOf: SLOTS, ...extra });

test('貼上 8 列（含座號 99、查無姓名、11/31）：套用後留 3 列與原因，摘要節數正確，復原後消失', () => {
  const lines = [
    '1\t12/1\t2-4\t事假', '2\t12/2\t全天\t曠課', '3\t12/7\t8\t公假', '4\t12/8\t1-3\t喪假', '1\t12/5\t2\t曠課',
    '99\t12/1\t1\t事假', '虛構不存在\t12/1\t1\t事假', '2\t11/31\t1\t事假',
  ];
  const pv = paste(lines);
  assert.equal(pv.keep.length, 3);
  assert.deepEqual(pv.keep, lines.slice(5));
  assert.equal(pv.rows.filter((r) => r.level === 'error').length, 3);
  assert.match(pv.rows.find((r) => r.src === lines[7]).message, /「11\/31」這一天不存在/);
  assert.match(pv.rows.find((r) => r.src === lines[5]).message, /找不到學生「99」.*請改成/);
  const list = toAbsences(pv);
  assert.equal(list.length, 3 + 7 + 1 + 3 + 1);   // 15 節
  const data = { classes: [{ id: 'c', students: PUPILS, absences: [] }] };
  const before = structuredClone(data);
  assert.equal(applyLeaveRecords(data, list, 'c').added, 15);
  assert.equal(data.classes[0].absences.length, 15);
  assert.equal(before.classes[0].absences.length, 0);   // 復原用的是套用前的副本
});

test('自動判讀要看得到原文：喪假 → 喜喪假、全天展開成哪幾節', () => {
  const pv = paste(['4\t12/8\t1\t喪假', '2\t12/2\t全天\t曠課']);
  assert.equal(pv.rows[0].typeRaw, '喪假');
  assert.equal(pv.rows[0].type, 'bereavement');
  assert.deepEqual(pv.rows.filter((r) => r.full).map((r) => r.period), [1, 2, 3, 4, 5, 6, 7]);
  const out = String(leavePreviewView(pv));
  assert.match(out, /喪假 → <\/span>喜喪假/);
  assert.match(out, /全天 → 第 1、2、3、4、5、6、7 節/);
});

test('同一節已有別的假別：顯示「原為事假」，預設保留、勾了才取代', () => {
  const old = { id: 'old1', studentId: 'p3', date: '2026-12-01', period: 2, type: 'personal' };
  const kept = paste(['3\t12/1\t2\t病假'], { absences: [old] });
  assert.equal(kept.rows[0].level, 'conflict');
  assert.equal(kept.rows[0].before, '事假');
  assert.deepEqual(toAbsences(kept), []);
  assert.match(String(leavePreviewView(kept)), /原為事假/);
  const rep = paste(['3\t12/1\t2\t病假'], { absences: [old], replace: [kept.rows[0].key] });
  const data = { classes: [{ id: 'c', students: PUPILS, absences: [old] }] };
  assert.deepEqual(applyLeaveRecords(data, toAbsences(rep), 'c'), { added: 1, skipped: 0, replaced: 1 });
  assert.deepEqual(data.classes[0].absences.map((a) => a.type), ['sick']);
  // 同一種假別＝略過，寫出原本是什麼
  assert.match(paste(['3\t12/1\t2\t事假'], { absences: [old] }).rows[0].message, /已經登記過（事假）/);
});

test('影響欄：沒有課要確認日期；正式判定扣掉的節次寫出原因', () => {
  const result = { subjects: [{ subject: '數學', sessions: [{ date: '2026-12-02', period: '1', inMode: { broad: false }, deductions: [{ label: '期中考' }] }] }] };
  const at = (date, subject, type = 'absent') => rowEffect({ date, period: 1, subject, type }, { result, mode: 'broad' });
  assert.equal(at('2026-12-02', '數學').text, '正式判定不計（期中考）');
  assert.equal(at('2026-12-05', null).text, '沒有課，請確認日期');
  assert.equal(at('2026-12-02', '班會').text, '不計學分的課，不計入 1/3');
  assert.equal(at('2026-12-02', '數學', 'sick').text, '病假不計入缺課');
});

// ───────── 調課單確認（第 28 項、規則 15） ─────────
test('確認框列出依據；沒確認前不再有「再按一次」；下載鈕不停用', () => {
  const d = demoData();
  d.settings.movesConfirmed = null;
  const f = movesFacts(d);
  assert.ok(f.sheets > 0 && f.moves > 0 && /^\d{4}-/.test(f.latest));
  const box = String(movesAskDialog({ data: d, ui: { movesAsk: { action: 'report', data: {}, at: 0 } } }));
  assert.match(box, /role="alertdialog"/);
  assert.match(box, new RegExp(`${f.sheets} 張調課單`));
  assert.match(box, /data-action="moves-ask-yes">確認都匯入了，並下載/);
  assert.match(String(movesStatus(d)), /下載報告時會再問一次[\s\S]*data-action="moves-confirm"/);
  d.settings.movesConfirmed = { sig: movesSignature(d), at: '2026-12-27 09:05' };
  assert.match(String(movesStatus(d)), /12\/27（日） 09:05 確認[\s\S]*data-action="moves-revoke"/);
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /再按一次下載/);
  assert.match(main, /e\.detail > 1 \|\| Date\.now\(\) - ask\.at < 600/);   // 連按兩下不會完成確認
});

// ───────── 範例資料要乾淨（第 27 項、規則 29） ─────────
test('範例：學分合計相符、沒有單雙週；只留刻意放的問題並寫明', () => {
  const d = sample();
  assert.equal(d.demo, true);
  assert.doesNotMatch(JSON.stringify(d.school.classes), /"odd":|"even":/);
  for (const c of d.classes) {
    assert.equal(creditCheck(creditStats(d, c)).state, 'ok', c.name);
    const issues = issuesFor({ data: d, rev: 1, ui: {} }, classView(d, c), compute(d, c, 7000 + d.classes.indexOf(c)));
    // 第一班的刻意問題原本是「考試日的曠課」：1.19 起照節次規則自動處理，不再列待處理
    // 高一丙班設為不檢核（示範排除某班），不算待處理
    assert.equal(issues.open.length, c.name === '高一乙班' ? 1 : 0, `${c.name}：${issues.open.map((x) => x.title).join('／')}`);
  }
  assert.ok(d.school.classes.高一乙.moves.some((m) => m.pendingReason?.includes(DEMO_NOTE)));
});

// ───────── 提醒一定低於預警（第 25 項、規則 18） ─────────
test('預警改 1/5 時提醒跟著變 1/6；畫面文字照設定', () => {
  const near = { numerator: 1, denominator: 5 };
  assert.equal(judge(9, 60, near).level, 'safe');
  assert.equal(judge(10, 60, near).level, 'remind');   // 1/6＝提醒
  assert.equal(judge(12, 60, near).level, 'near');     // 1/5＝預警
  assert.deepEqual(remindFor({ numerator: 1, denominator: 5 }), { numerator: 1, denominator: 6 });
  const d = sample();
  d.settings.near = { numerator: 1, denominator: 5 };
  const c = d.classes[0];
  const view = String(overviewView({ data: d, rev: 1, ui: freshUi() }, classView(d, c), compute(d, c, 7100)));
  assert.match(view, /! 預警 1\/5<\/h2>/);
  assert.doesNotMatch(view, /達 1\/5 提醒|提醒（1\/5）|△ 提醒 1\/5|達 1\/4/);
});

// ───────── 學分不四捨五入、合計不符擋步驟（第 07 項、規則 19） ─────────
test('每週節數不固定或和學分對不起來：需確認學分，不四捨五入', () => {
  const row = (odd, even, credits, reason = null) => ({ credited: true, credits, weekly: { odd, even }, reason });
  assert.match(creditDoubt(row(0, 1, null, '單週 0 節、雙週 1 節不同')), /不同/);   // 0/1 不推成 1
  assert.match(creditDoubt(row(0, 1, 1)), /平均 0\.5 節/);
  assert.match(creditDoubt(row(2, 1, 2)), /平均 1\.5 節/);
  assert.equal(creditDoubt(row(2, 2, 2)), '');
});

test('班級合計不符：相關科目應出席節數待確認，差超過一成的科目在報告與畫面加註', () => {
  const d = sample();
  const c = d.classes[0];
  c.subjectSettings = { ...c.subjectSettings, 數學: { credits: 6 } };
  assert.equal(creditCheck(creditStats(d, c)).state, 'over');
  const r = compute(d, c, 7200);
  assert.match(r.subjects.find((x) => x.subject === '數學').totalDoubt, /差超過一成/);
  assert.ok(totalDoubts(d, c, r).has('數學'));
  const view = String(overviewView({ data: d, rev: 1, ui: freshUi() }, classView(d, c), r));
  assert.match(view, /應出席節數待確認/);
});

// ───────── 手動調課先驗證（第 11 項、規則 16） ─────────
test('原訂週六沒有課：送出停用；改訂空白標紅；有疑慮先列出來', () => {
  const d = sample();
  const c = classView(d, d.classes[0]);
  const app = { data: d, rev: 7300, ui: {} };
  const sat = manualCheck(app, c, { from: { date: '2026-11-28', period: 1 }, to: { date: '', period: 1 }, subject: '' });
  assert.equal(sat.from.error, '週六沒有課');
  assert.equal(sat.to.error, '請填改訂日期');
  assert.match(String(goBlock(sat, false)), /data-action="move-add" disabled/);
  const good = manualCheck(app, c, { from: { date: '2026-12-01', period: 1 }, to: { date: '2026-12-02', period: 1 }, subject: '' });
  assert.match(good.from.text, /^12\/1（二） 第 1 節 \S+/);
  assert.equal(good.ok, true);
  assert.ok(good.warnings.some((w) => w.includes('第二次期中考')));
  assert.match(String(goBlock(good, true)), /data-confirmed="1">仍要新增/);
});

// ───────── 提示能追到根因（第 01、31 項、規則 10～13） ─────────
test('內部代號不出現；調課問題卡帶整張單與原始／現在課表；抽屜分頁標 ✕', () => {
  assert.equal(readableDates('數學 broad/noExclusion'), '數學 到校都算/不排除重大事假');
  const d = sample();
  const b = d.classes[1];
  const rows = sheetRows({ data: d, rev: 7400 }, b, ['m8']);
  assert.ok(rows.some((r) => r.m.id === 'm9' && r.tag === '同一張單'));
  assert.ok(rows.find((r) => r.m.id === 'm8').from.base);
  const todo = String(todoView({ data: d, rev: 7401, ui: { issueAt: 'nope' } }, classView(d, b), compute(d, b, 7401)));
  assert.match(todo, /找不到剛才那一項[\s\S]*整張調課單與前後課表/);
  const c = d.classes[0];
  const drawer = String(overviewView({ data: d, rev: 7402, ui: { ...freshUi(), drawer: { student: 's1', subject: '數學' } } }, classView(d, c), compute(d, c, 7402)));
  assert.match(drawer, /id="dr-cur" class="cap d" aria-pressed="true"[^>]*>✕ 數學（\d+ 學分） \d+／\d+</);
  assert.match(drawer, /pill danger">✕ 已達 1\/3<\/span>/);
});

// ───────── 考試只扣節次：按了才改（第 10 項） ─────────
test('行事曆判讀規則自動套用（不列要決定）：判讀結果卡逐筆寫依哪條規則、扣哪些年級哪些節；examsToPeriods 仍可一次改節次', () => {
  const d = sample();
  const n = wholeDayExams(d).length;
  assert.ok(n > 0, '範例要有整天考試');
  const c = d.classes[0];
  const page = String(calendarView({ data: d, rev: 7500, ui: { ...freshUi(), calView: 'list' } }, c));
  // 使用者 2026-12-28：考試、活動依規則自動判讀，不再逐筆問
  assert.doesNotMatch(page, /要確認怎麼扣|要決定|考完照常上課…/);
  assert.match(page, /依行事曆判讀規則整理 \d+ 筆/);
  assert.match(page, /<h3 class="rule-h">期中考、期末考整天不上課/);
  assert.match(page, /<h3 class="rule-h">學校活動一律照常上課[\s\S]*校慶預演[\s\S]*照常上課/);
  assert.doesNotMatch(page, /休業式整天不上課/);
  assert.match(page, /<b>休業式<\/b>[\s\S]*?上午照常上課，下午第 5～7 節不列入/);
  // 沒考的年級扣下午那筆只寫一次「第」
  assert.doesNotMatch(page, /第第/);
  assert.match(page, /href="#\/settings\?tab=rules">改規則/);
  const before = compute(d, c, 7501).subjects.map((s) => s.totals.broad);
  assert.equal(examsToPeriods(d, [1, 2, 3, 4]), n);
  assert.equal(wholeDayExams(d).length, 0);
  const after = compute(d, c, 7502).subjects.map((s) => s.totals.broad);
  assert.ok(after.some((x, i) => x > before[i]));
});

// ───────── 月小計依上課日期歸月（第 21 項） ─────────
test('跨月的週拆成兩列，月小計只含當月的上課日，合計不變', () => {
  const semester = { startDate: '2026-08-31', endDate: '2027-01-20' };
  const day = (date, on = true) => ({ week: 14, date, period: '1', inMode: { broad: on, loose: true }, deductions: [] });
  const s = { sessions: [day('2026-11-30'), day('2026-12-02'), day('2026-12-03')] };
  const week = { week: 14, monday: '2026-11-30', allotted: null, broad: 3, loose: 3, ded: '', absences: [{ date: '2026-12-02', type: 'absent', countsTowardThird: true }] };
  const [a, b] = splitByMonth([week], s, {}, semester, { mode: 'broad', rules: {} });
  assert.deepEqual([a.month, a.broad, a.counted, b.month, b.broad, b.counted], ['2026-11', 1, 0, '2026-12', 2, 1]);
  assert.equal(a.last, '2026-11-30');
  assert.equal(b.first, '2026-12-01');
});

// ───────── 儀表板：差額有原因、時間軸從開學日（第 23 項） ─────────
test('檢核結果看全校時：登記與計入的節數差額列原因（缺曠儀表板已併入）', () => {
  const d = sample();
  const page = String(crossPanel({ data: d, rev: 7600, ui: freshUi() }, trackedClasses(d)));
  assert.match(page, /<small>缺曠紀錄<\/small><b>\d+<\/b> 節[\s\S]*<small>計入<\/small><b>\d+<\/b> 節[\s\S]*<small>不計入<\/small><b>\d+<\/b> 節/);
});

// ───────── 考試日的缺曠照節次規則算，不列待處理（2026-12-28 第 5 項） ─────────
test('考試日的事假不列待處理；明細註記當天的考試，該節不計入就不算', () => {
  const d = sample();
  const c = d.classes[0];
  const exam = d.school.calendar.dayMarks.find((m) => m.type === 'exam');
  for (const period of ['1', '2', '3']) c.absences.push({ id: `ex${period}`, studentId: 's3', date: exam.date, period, type: 'personal' });
  const result = compute(d, c, 7700);
  const rows = openItems({ data: d, rev: 7700 }, classView(d, c), result, result.students).filter((a) => a.studentId === 's3' && a.date === exam.date);
  assert.equal(rows.length, 0);
  const recs = result.students.find((s) => s.student.id === 's3').absences.filter((a) => a.date === exam.date);
  assert.ok(recs.length >= 3);
  for (const r of recs) {
    assert.ok(r.deductions.some((x) => x.type === 'exam'), '明細拿得到當天的考試');
  }
});

// ───────── 訊息位置（第 30 項、規則 24） ─────────
test('提示不蓋住底部按鈕；錯誤訊息持續顯示在操作位置', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.match(css, /\.toast \{ position: fixed; top: 72px;/);
  assert.match(main, /function problem\(msg\)/);
  assert.match(main, /problem\(`發生錯誤：\$\{err\.message\}`\)/);
  assert.doesNotMatch(main, /[^.\w]toast\(`發生錯誤/);
});

// ───────── 免學習：現在該做什麼、完成條件 ─────────
test('待辦縮成頂端一行、只在有事時出現；步驟頁標題下寫完成條件（設計稿第 13 項）', () => {
  const d = sample();
  const flow = flowStatus(d);
  assert.equal(nextTask(flowStatus(emptyData())).href, '#/classes');
  assert.match(nextTask({ steps: flow.steps.map((s) => ({ ...s, state: 'done' })) }, 3).text, /有 3 件待處理/);
  assert.match(nextTask({ steps: flow.steps.map((s) => ({ ...s, state: 'done' })) }, 0, { ok: true }).text, /可以定案/);
  assert.match(String(stepHead('timetable', '課表', '說明')), /data-step="timetable"[\s\S]*這頁怎麼用/);
  // 第 10 項（v1.19）：每頁那一行改成頁首固定的「待處理 N」按鈕
  assert.match(String(todoButton({ open: [] })), /class="btn sm todo-btn"[^>]*>待處理 <b>0<\/b>/);
  assert.match(String(todoButton({ open: [1, 2, 3] })), /todo-btn has[\s\S]*待處理 <b>3<\/b>/);
});

// ───────── 畫面組合：下一步列、對話框、步驟選單都要在同一次 innerHTML 裡 ─────────
test('render 把頁面、下一步列與所有對話框組在同一個式子', () => {
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8').replace(/\r/g, '');
  const at = main.indexOf('root.innerHTML = slotSpacing(');
  const stmt = main.slice(at, main.indexOf('window.scrollTo', at)).split(/;\n/)[0];
  for (const part of ['nav(', 'reportPickView(', 'movesAskDialog(', 'importDialog(', 'folderDialog(', 'stepMenu(']) {
    assert.ok(stmt.includes(part), `${part} 沒有放進畫面`);
  }
});

// ───────── 錯誤訊息三段（免學習方案第 4 點） ─────────
test('畫面上的每一則錯誤訊息都寫得出為什麼與怎麼修', () => {
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  const literals = [...main.matchAll(/problem\)?\(\s*(?:[^'`()]*\? )?(['`])((?:(?!\1)[^\n])+)\1/g)].map((m) => m[2].replace(/\$\{[^}]*\}/g, 'x'));
  assert.ok(literals.length > 25, `只找到 ${literals.length} 則`);
  const missing = literals.filter((msg) => !hasHelp(msg));
  assert.deepEqual(missing, []);
  const help = errorHelp('請勾選節次');
  assert.ok(help.why && help.how);
  assert.equal(help.fix.focus, 'input[name="absPeriod"]');
});

test('匯入的注意訊息不會被當成座號錯誤', () => {
  assert.match(errorHelp('注意：1 個檔案沒有匯入。已匯入缺曠，同日期範圍的舊紀錄改用新檔').why, /沒有放進資料/);
});

// ───────── 手動登記前顯示影響、已有紀錄可取代（規則 28、免學習方案 6） ─────────
test('學生頁登記請假：每一節寫出影響，已有紀錄的寫原假別', () => {
  const d = sample();
  const c = d.classes[0];
  const exam = d.school.calendar.dayMarks.find((m) => m.type === 'exam');
  c.absences.push({ id: 'old1', studentId: 's3', date: exam.date, period: 1, type: 'personal' });
  const result = compute(d, c, 7800);
  const page = String(studentView({ data: d, rev: 7800, ui: { ...freshUi(), stuTab: 'leave', absDate: exam.date } }, classView(d, c), result, 's3'));
  assert.match(page, /正式判定不計（/);
  assert.match(page, /原為事假，勾選＝取代/);
});

// ───────── 手動新增調課打日期時出錯、按鈕按不下去（1.14.0 起） ─────────
test('手動新增調課的即時檢查用目前班級 cls()，不呼叫不存在的函式', () => {
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  const fn = main.slice(main.indexOf('function refreshMoveCheck()'), main.indexOf('const calRef ='));
  assert.match(fn, /classView\(app\.data, cls\(\)\)/);
  assert.doesNotMatch(main, /\bcur\(\)/);
});
