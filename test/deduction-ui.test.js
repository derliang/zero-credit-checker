// 扣除日期清單的畫面與報告（虛構範例資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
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

// 本檔驗的是不上課清單（「不上課／照常上課」只影響「到校都算」），所以正式判定要是它
const setup = () => {
  const data = demoData();
  data.settings.officialMode = 'broad';
  const cls = data.classes[0];
  const app = { data, rev: 1, ui: { variant: 'noExclusion', selAbs: null, calView: 'list' } };
  const result = compute(data, cls, app.rev);
  const st = result.students[0];
  return { data, cls, app, result, st };
};
const find = (data, label) => listEntries(data).find((e) => e.label === label);
const recompute = (s) => { s.app.rev += 1; s.result = compute(s.data, s.cls, s.app.rev); return s.result; };
const broadOf = (result, st, subject) => result.students.find((x) => x.student.id === st.student.id).subjects.find((x) => x.subject === subject).modes.broad.noExclusion;
const subjectPage = (s, subject = '數學') => String(subjectView(s.app, s.cls, s.result, s.st.student.id, subject));

test('單科明細：算式、清單只顯示；應出席節數和引擎一致', () => {
  const s = setup();
  const out = subjectPage(s);
  const r = broadOf(s.result, s.st, '數學');
  assert.match(out, /「到校都算」的應出席節數怎麼算/);
  assert.match(out, new RegExp(`＝ <b>${r.total}</b> <span class="muted">到校都算應出席節數`));
  assert.match(out, new RegExp(`缺 ${r.numerator} 節 ÷ 應出席 ${r.total} 節 ＝ [\\d.]+%`));
  assert.match(out, /<h2>不上課的節次<\/h2>/);
  assert.doesNotMatch(out, /data-action="(ded-set|rule|cal-new|cal-edit|cal-del)"/, '這頁改不到全校設定');
  assert.match(out, /href="#\/calendar">到行事曆修改/);
  assert.match(out, /本科不上課（到校都算）/);
  // 逐筆清單的狀態只顯示文字，上不上課在「修改」裡改（使用者 2027-01-01）
  assert.match(String(calendarView(s.app, s.cls)), /data-label="狀態">不上課/);
  assert.doesNotMatch(out, /單筆指定<\/span>/);
});

test('單筆改成不扣：標「單筆指定」、算式多一段前後對照、清單列出沒扣', () => {
  const s = setup();
  const before = broadOf(s.result, s.st, '數學').total;
  const exam = find(s.data, '第一次期中考');
  assert.equal(setActual(s.data, exam.ref, false), true);
  recompute(s);
  const after = broadOf(s.result, s.st, '數學').total;
  assert.ok(after > before, '考試那天有數學課，不扣之後應出席節數變多');
  const out = subjectPage(s);
  assert.match(out, /單筆指定<\/span>/);
  // 模擬考、休業式上午預設就照常上課，所以這裡是 3 筆
  assert.match(out, new RegExp(`有 3 筆行事照常上課。現在：應出席節數 ${after}、[\\s\\S]*會是應出席節數 ${before - 2}、`));
  // 1.21.2：單筆指定照常上課的考試移到「照常上課的行事」收合區塊，可改回跟類別或改成不上課
  const cal = String(calendarView(s.app, s.cls));
  const normal = cal.slice(cal.indexOf('class="cal-normal'));
  assert.match(normal, /第一次期中考[\s\S]*?你單筆指定照常上課[\s\S]*?data-action="ded-follow"/);
  assert.match(out, /照常上課/);
  assert.equal(pinnedCount(s.data), 1);
});

test('正式判定是到校都算時：開關、算式卡、整類勾選都看到校都算，切了正式節數跟著變', () => {
  const s = setup();
  s.data.settings.officialMode = 'broad';
  recompute(s);
  const broad = () => s.result.students[0].subjects.find((x) => x.subject === '數學').modes.broad.noExclusion.total;
  const before = broad();
  const out = subjectPage(s);
  assert.match(out, /「到校都算」的應出席節數怎麼算/);
  assert.match(out, /本科不上課（到校都算）/);
  const exam = find(s.data, '第一次期中考');
  assert.equal(setActual(s.data, exam.ref, false), true);
  recompute(s);
  assert.ok(broad() > before, '考試改成列為上課，到校都算的應出席節數跟著變多');
  assert.match(subjectPage(s), /單筆指定<\/span>/);
  assert.doesNotMatch(String(calendarView(s.app, s.cls)), /ded-restore-all/);
});

test('第 3 步全校清單：含自動的休業式（開學典禮依判讀規則不扣、不列），列出該班各筆扣幾節', () => {
  const s = setup();
  let out = String(calendarView(s.app, s.cls));
  assert.match(out, /不上課的節次（不算進應出席節數）・全校/);
  assert.doesNotMatch(out, /自動：開學日/);
  // 休業式上午照常上課：列在「照常上課的行事」，可改列不上課
  assert.match(out.slice(out.indexOf('class="cal-normal')), /休業式[\s\S]*?data-store="ceremony" data-i="" data-which="closing"/);
  // 關掉「活動一律不扣」才回到自動扣始業式
  s.data.settings.calRules = { activity: false };
  s.data.settings.modeRules.broad.push('opening');   // 開學典禮要勾了才算不上課
  out = String(calendarView(s.app, s.cls));
  assert.match(out, /自動：開學日/);
  assert.match(out, /data-store="ceremony" data-i="" data-which="opening"/);
  assert.match(out, /高一甲班扣掉節數/);
  assert.match(out, /<span class="ded-by">(整天＝)?\d+ 節<\/span>/);
});

test('刪除的項目列在「已刪除」可復原；刪除前的對話框提供「只改成照常上課」', () => {
  const s = setup();
  s.app.ui.dedDel = refKey(find(s.data, '第一次期中考').ref);
  const asking = String(calendarView(s.app, s.cls));
  assert.match(asking, /刪除「第一次期中考」？/);
  assert.match(asking, /只改成照常上課/);
  assert.match(asking, /重新匯入行事曆也不會回來/);
  s.app.ui.dedDel = '';
  deleteEntry(s.data, find(s.data, '學測模擬考').ref);
  recompute(s);
  const out = String(calendarView(s.app, s.cls));
  assert.match(out, /已刪除 1 筆/);
  assert.match(out, /data-action="ded-restore" data-index="0"/);
});

test('對話框試算：新增一天會寫出各科應出席節數的變化；不動原資料', () => {
  const s = setup();
  const values = { date: '2026-10-20', endDate: '', type: 'typhoon', followWeekday: null, label: '虛構颱風停課', periods: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], grades: [], classes: [], allSchool: true, actual: null };
  const snapshot = JSON.stringify(engineInput(s.data, s.cls));
  const out = String(formPreview(s.app, s.cls, values, null, s.st.student));
  assert.match(out, /存檔後 高一甲班 各科「到校都算」應出席節數：.*\d+→\d+/);
  assert.match(out, /「依類別設定」目前是不上課/);
  assert.equal(JSON.stringify(engineInput(s.data, s.cls)), snapshot);
  assert.match(String(formPreview(s.app, s.cls, { ...values, actual: false }, null)), /應出席節數不變/);
  assert.equal(formPreview(s.app, s.cls, { ...values, date: '' }, null), '');
  // 「學校活動一律不扣」開著：活動跟類別就是列為上課，兩種算法都不扣
  const act = String(formPreview(s.app, s.cls, { ...values, type: 'activity', label: '虛構校外教學' }, null));
  assert.match(act, /「依類別設定」目前是照常上課/);
  assert.match(act, /應出席節數不變/);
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
  assert.match(same, /保留「照常上課」/);
  assert.doesNotMatch(same, /data-action="ics-carry"/);
  assert.equal(carryBlock({ data: demoData(), ui: {} }, after), '');
});

test('報告與預警單：逐筆寫出實際上課扣不扣，使用者指定的要看得出來', () => {
  const s = setup();
  const report = () => buildSubjectReport(s.result, { studentId: s.st.student.id, subject: '數學', input: engineInput(s.data, s.cls), className: s.cls.name });
  const slip = () => buildWarningSlip(s.result, { studentId: s.st.student.id, className: s.cls.name, skipHeld: true });
  const plain = report();
  assert.ok(plain.calendar.length > 0);
  assert.ok(plain.calendar.filter((c) => c.effect !== '不列入節數').every((c) => !c.pinned && (/模擬考|休業式/.test(c.label) && c.label !== '休業式中午以後（學期結束）' ? c.effect.startsWith('照常上課') : c.effect.startsWith('不上課'))), '沒有單筆指定時全部照類別：模擬考列為上課，其他扣除');
  assert.doesNotMatch(slip().notes[0], /使用者指定/);

  setActual(s.data, find(s.data, '第一次期中考').ref, false, { now: new Date('2026-12-23T03:00:00Z') });
  recompute(s);
  const model = report();
  const exam = model.calendar.find((c) => c.label === '第一次期中考');
  assert.ok(exam, '不扣的考試仍列在行事曆依據');
  assert.match(exam.effect, /^照常上課（使用者指定/);
  assert.equal(exam.pinned, true);
  assert.match(slip().notes[0], /扣除事項有 1 筆由使用者指定扣除與否/);
  assert.ok(renderDocx(model).length > 0);
  assert.ok(renderXlsx(model).length > 0);
});

test('檢核結果矩陣：科目標頭連到單科的扣除清單', () => {
  const s = setup();
  Object.assign(s.app.ui, { ovMatrix: true, ovAll: true });
  const out = String(overviewView(s.app, s.cls, s.result));
  const mx = out.slice(out.indexOf('class="mx compact"'));   // 上方圖表卡也有表格
  const head = mx.slice(mx.indexOf('<thead>'), mx.indexOf('</thead>'));
  const links = [...head.matchAll(/<a class="mx-head" href="#\/subject\/([^\/]+)\/([^"?]+)\?at=ded"/g)];
  assert.equal(links.length, s.result.subjects.length);
  for (const [, id, subject] of links) {
    const st = s.result.students.find((x) => x.student.id === decodeURIComponent(id));
    assert.ok(st.subjects.some((x) => x.subject === decodeURIComponent(subject)));
  }
  // 跨班：帶班級參數，單科頁才會切到該班
  const cross = { ...s.result, students: s.result.students.map((x) => ({ ...x, classId: s.cls.id, className: s.cls.name })), classes: [{ cls: s.cls, result: s.result }] };
  const pseudo = { id: '__all__', name: '全校', members: [s.app.data.classes.find((c) => c.id === s.cls.id)], timetableVersions: s.cls.timetableVersions };
  assert.match(String(overviewView(s.app, pseudo, cross, { cross: true })), new RegExp(`class="mx-head" href="#/subject/[^"]+\\?class=${encodeURIComponent(s.cls.id)}&amp;at=ded"`));
  assert.match(subjectPage(s), /<section class="card ded-formula" id="ded">/);
});
