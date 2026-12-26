// 扣除日期清單的畫面與報告（虛構範例資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, engineInput } from '../app/model.js';
import { subjectView } from '../app/views/subject.js';
import { overviewView } from '../app/views/overview.js';
import { calendarView } from '../app/views/calendar.js';
import { carryBlock, formPreview, pinnedCount, refKey } from '../app/views/deductions.js';
import { listEntries, setActual, deleteEntry } from '../app/calendar-list.js';
import { buildSubjectReport } from '../src/report/model.js';
import { buildWarningSlip } from '../src/report/warning.js';
import { renderDocx } from '../src/report/docx.js';
import { renderXlsx } from '../src/report/xlsx.js';

// 本檔驗的是扣除清單（「不列上課／列為上課」只影響「只算授課」），所以把它當正式判定算法
const setup = () => {
  const data = demoData();
  data.settings.officialMode = 'narrow';
  const cls = data.classes[0];
  const app = { data, rev: 1, ui: { variant: 'noExclusion', selAbs: null } };
  const result = compute(data, cls, app.rev);
  const st = result.students[0];
  return { data, cls, app, result, st };
};
const find = (data, label) => listEntries(data).find((e) => e.label === label);
const recompute = (s) => { s.app.rev += 1; s.result = compute(s.data, s.cls, s.app.rev); return s.result; };
const narrowOf = (result, st, subject) => result.students.find((x) => x.student.id === st.student.id).subjects.find((x) => x.subject === subject).modes.narrow.noExclusion;
const subjectPage = (s, subject = '數學') => String(subjectView(s.app, s.cls, s.result, s.st.student.id, subject));

test('單科明細：算式、清單、開關；總節數和引擎一致', () => {
  const s = setup();
  const out = subjectPage(s);
  const r = narrowOf(s.result, s.st, '數學');
  assert.match(out, /「只算授課」的總節數怎麼算/);
  assert.match(out, new RegExp(`＝ <b>${r.total}</b> <span class="muted">只算授課總節數`));
  assert.match(out, new RegExp(`${r.numerator} × 3 ＝ ${r.numerator * 3}`));
  assert.match(out, /扣除的日期與事項/);
  assert.match(out, /data-action="ded-set" data-v="off" aria-pressed="true"/);
  assert.match(out, /不列上課<\/button>/);
  assert.match(out, /列為上課<\/button>/);
  assert.match(out, /＋ 新增扣除日期/);
  assert.doesNotMatch(out, /單筆指定<\/span>/);
});

test('單筆改成不扣：標「單筆指定」、算式多一段前後對照、清單列出沒扣', () => {
  const s = setup();
  const before = narrowOf(s.result, s.st, '數學').total;
  const exam = find(s.data, '第一次期中考');
  assert.equal(setActual(s.data, exam.ref, false), true);
  recompute(s);
  const after = narrowOf(s.result, s.st, '數學').total;
  assert.ok(after > before, '考試那天有數學課，不扣之後總節數變多');
  const out = subjectPage(s);
  assert.match(out, /單筆指定<\/span>/);
  // 模擬考預設就列為上課，所以這裡是 2 筆
  assert.match(out, new RegExp(`清單上的 2 筆列為上課：總節數 ${before - 1} → ${after}`));
  assert.match(out, /data-action="ded-set" data-v="on" aria-pressed="true"/);
  assert.match(out, /（列為上課）/);
  assert.equal(pinnedCount(s.data), 1);
});

test('正式判定是到校都算時：開關、算式卡、整類勾選都看到校都算，切了正式節數跟著變', () => {
  const s = setup();
  s.data.settings.officialMode = 'broad';
  recompute(s);
  const broad = () => s.result.students[0].subjects.find((x) => x.subject === '數學').modes.broad.noExclusion.total;
  const before = broad();
  const out = subjectPage(s);
  assert.match(out, /「到校都算」的總節數怎麼算/);
  assert.match(out, /data-action="rule" data-mode="broad"/);
  const exam = find(s.data, '第一次期中考');
  assert.equal(setActual(s.data, exam.ref, false), true);
  recompute(s);
  assert.ok(broad() > before, '考試改成列為上課，到校都算的總節數跟著變多');
  assert.match(subjectPage(s), /單筆指定<\/span>/);
  assert.doesNotMatch(String(calendarView(s.app, s.cls)), /ded-restore-all/);
});

test('第 3 步全校清單：含自動的始業式、休業式，列出該班各筆扣幾節', () => {
  const s = setup();
  const out = String(calendarView(s.app, s.cls));
  assert.match(out, /扣除清單（行事曆）・全校/);
  assert.match(out, /自動：開學日/);
  assert.match(out, /自動：休業式日期/);
  assert.match(out, /data-store="ceremony" data-i="" data-which="opening"/);
  assert.match(out, /高一甲班共扣/);
  assert.match(out, /<details class="ded-by"><summary>\d+ 節<\/summary>/);
});

test('刪除的項目列在「已刪除」可復原；刪除前的對話框提供「只改成列為上課」', () => {
  const s = setup();
  s.app.ui.dedDel = refKey(find(s.data, '第一次期中考').ref);
  const asking = String(calendarView(s.app, s.cls));
  assert.match(asking, /刪除「第一次期中考」？/);
  assert.match(asking, /只改成列為上課/);
  assert.match(asking, /重新匯入行事曆也不會回來/);
  s.app.ui.dedDel = '';
  deleteEntry(s.data, find(s.data, '學測模擬考').ref);
  recompute(s);
  const out = String(calendarView(s.app, s.cls));
  assert.match(out, /已刪除 1 筆/);
  assert.match(out, /data-action="ded-restore" data-index="0"/);
  assert.match(subjectPage(s), /已刪除 1 筆/);
});

test('對話框試算：新增一天會寫出各科總節數的變化；不動原資料', () => {
  const s = setup();
  const values = { date: '2026-10-20', endDate: '', type: 'activity', followWeekday: null, label: '虛構校外教學', periods: [], grades: [], classes: [], actual: null };
  const snapshot = JSON.stringify(engineInput(s.data, s.cls));
  const out = String(formPreview(s.app, s.cls, values, null, s.st.student));
  assert.match(out, /存檔後 高一甲班 各科「只算授課」總節數：.*\d+→\d+/);
  assert.match(out, /「跟類別」目前是不列上課/);
  assert.equal(JSON.stringify(engineInput(s.data, s.cls)), snapshot);
  assert.match(String(formPreview(s.app, s.cls, { ...values, actual: false }, null)), /總節數不變/);
  assert.equal(formPreview(s.app, s.cls, { ...values, date: '' }, null), '');
});

test('重新匯入預覽：日期改了才問要不要帶過去', () => {
  const s = setup();
  // 實際匯入的來源代碼帶開始日（ics:代碼:日期）；範例資料沒帶，這裡補上
  const cal = s.data.school.calendar;
  cal.dayMarks = cal.dayMarks.map((m) => (m.label === '第一次期中考' ? { ...m, source: 'ics:範例-3:2026-10-14' } : m));
  setActual(s.data, find(s.data, '第一次期中考').ref, false);
  const after = s.data.school.calendar;
  const move = (m) => (m.label === '第一次期中考' ? { ...m, date: '2026-10-15', source: m.source.replace('2026-10-14', '2026-10-15') } : m);
  const moved = String(carryBlock(s.app, { dayMarks: after.dayMarks.map(move), periodMarks: after.periodMarks }));
  assert.match(moved, /你單筆指定過算不算上課的 1 筆/);
  assert.match(moved, /data-action="ics-carry"/);
  const same = String(carryBlock(s.app, { dayMarks: after.dayMarks, periodMarks: after.periodMarks }));
  assert.match(same, /保留「列為上課」/);
  assert.doesNotMatch(same, /data-action="ics-carry"/);
  assert.equal(carryBlock({ data: demoData(), ui: {} }, after), '');
});

test('報告與預警單：逐筆寫出實際上課扣不扣，使用者指定的要看得出來', () => {
  const s = setup();
  const report = () => buildSubjectReport(s.result, { studentId: s.st.student.id, subject: '數學', input: engineInput(s.data, s.cls), className: s.cls.name });
  const slip = () => buildWarningSlip(s.result, { studentId: s.st.student.id, className: s.cls.name, skipHeld: true });
  const plain = report();
  assert.ok(plain.calendar.length > 0);
  assert.ok(plain.calendar.every((c) => !c.pinned && (c.label.includes('模擬考') ? c.effect.startsWith('不扣除') : c.effect.startsWith('扣除'))), '沒有單筆指定時全部照類別：模擬考列為上課，其他扣除');
  assert.doesNotMatch(slip().notes[0], /使用者指定/);

  setActual(s.data, find(s.data, '第一次期中考').ref, false, { now: new Date('2026-12-23T03:00:00Z') });
  recompute(s);
  const model = report();
  const exam = model.calendar.find((c) => c.label === '第一次期中考');
  assert.ok(exam, '不扣的考試仍列在行事曆依據');
  assert.match(exam.effect, /^不扣除（使用者指定/);
  assert.equal(exam.pinned, true);
  assert.match(slip().notes[0], /扣除事項有 1 筆由使用者指定扣除與否/);
  assert.ok(renderDocx(model).length > 0);
  assert.ok(renderXlsx(model).length > 0);
});

test('檢核結果矩陣：科目標頭連到單科的扣除清單', () => {
  const s = setup();
  Object.assign(s.app.ui, { mode: 'combined', overviewView: 'matrix', mobileView: 'list', onlyAlerts: false });
  const out = String(overviewView(s.app, s.cls, s.result));
  const head = out.slice(out.indexOf('<thead>'), out.indexOf('</thead>'));
  const links = [...head.matchAll(/<a class="mx-head" href="#\/subject\/([^\/]+)\/([^"?]+)\?at=ded"/g)];
  assert.equal(links.length, s.result.subjects.length);
  for (const [, id, subject] of links) {
    const st = s.result.students.find((x) => x.student.id === decodeURIComponent(id));
    assert.ok(st.subjects.some((x) => x.subject === decodeURIComponent(subject)));
  }
  // 跨班：帶班級參數，單科頁才會切到該班
  const cross = { ...s.result, students: s.result.students.map((x) => ({ ...x, classId: s.cls.id, className: s.cls.name })), classes: [{ cls: s.cls, result: s.result }] };
  assert.match(String(overviewView(s.app, s.cls, cross, { cross: true })), new RegExp(`class="mx-head" href="#/subject/[^"]+\\?class=${encodeURIComponent(s.cls.id)}&amp;at=ded"`));
  assert.match(subjectPage(s), /<section class="card ded-formula" id="ded">/);
});
