// 檢核結果與介面 Issue（#257～#263、#204、#207）的回歸測試，全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { compute, computeAll, classView, trackedClasses } from '../app/model.js';
import { stepHead } from '../app/views/shell.js';
import { overviewView } from '../app/views/overview.js';
import { freshUi, html } from '../app/ui.js';
import { emptyData, normalizeData } from '../app/model.js';
import { applyTimetableImport, periodTimesOf } from '../app/school.js';
import { periodsFromTime, DEFAULT_PERIOD_TIMES } from '../src/import/calendar.js';
import { parseTimetableDocx } from '../src/import/index.js';
import { docx, p, timetableTable } from './helpers/docx-builder.js';
import { fixedRows } from '../app/fixed.js';
import { fixedTable } from '../app/views/fixedtable.js';
import { wipeSummary } from '../app/wipe.js';
import { schoolDeductions, entryBreakdown, refKey } from '../app/views/deductions.js';
import { entriesForClass } from '../app/calendar-list.js';
import { wipeCards } from '../app/views/wipe.js';

const setup = () => {
  const data = demoData();
  const app = { data, rev: 1, ui: freshUi() };
  const cls = data.classes.find((c) => c.id === data.currentClassId);
  return { data, app, cls, view: () => String(overviewView(app, classView(data, cls), compute(data, cls, 1))) };
};

test('#257「這頁怎麼用」排在刪除按鈕之後（整排最右）', () => {
  const out = String(stepHead('moves', '調課單', '', html`<button>匯入</button>`, [], html`<button class="row-del">刪除</button>`));
  assert.ok(out.indexOf('class="btn sm help-btn"') > out.indexOf('class="row-del"'));
});

test('#258 三張數字卡都寫「N 人・M 人次」，兩數相同也寫', () => {
  const tiles = setup().view().match(/<button type="button" class="ov-tile [\s\S]*?<\/button>/g);
  assert.equal(tiles.length, 3);
  for (const t of tiles) assert.match(t, /<span>\d+ 人<\/span>・<span>\d+ 人次/);
});

test('#259 只達提醒的人列在要預警區下方，提醒卡跳到那一段', () => {
  const out = setup().view();
  assert.match(out, /<div class="ov-remind" id="ov-remind">[\s\S]*?只達提醒（缺課達 1\/5）[\s\S]*?\d+ 人・\d+ 人次[\s\S]*?看明細/);
  assert.match(out, /class="ov-tile info" data-action="goto-reasons" data-v="ov-remind"/);
  assert.doesNotMatch(out, /另有 \d+ 人達/);
});

test('#263 年級與班級畫面有「全校 › 年級 › 班級」，上層可點回；全校畫面不畫', () => {
  const { data, app, cls, view } = setup();
  const one = view();
  assert.match(one, /<nav class="scope-trail no-print" aria-label="檢視範圍"><a href="#\/overview\?range=school" data-nav="root">全校<\/a><span aria-hidden="true">›<\/span><a href="#\/overview\?range=grade:1" data-nav="root">高一<\/a><span aria-hidden="true">›<\/span><b aria-current="page">高一甲班<\/b><\/nav>/);
  const all = () => String(overviewView(app, { id: '__all__', name: '', members: trackedClasses(data) }, computeAll(data, 1), { cross: true }));
  app.ui.cross = true; app.ui.range = null;
  assert.doesNotMatch(all(), /scope-trail/);
  app.ui.range = { grade: 1 };
  assert.match(all(), /<nav class="scope-trail no-print"[^>]*><a href="#\/overview\?range=school"[^>]*>全校<\/a><span aria-hidden="true">›<\/span><b aria-current="page">高一<\/b><\/nav>/);
});

test('#262 整批刪除表寫出檔案數與筆數，單位照資料種類；舊存檔沒記檔名也寫得出來', () => {
  const d = emptyData();
  d.school.classes = { 虛構班: { timetableVersions: [{ id: 'v1' }, { id: 'v2' }], moves: [{ id: 'a', sheetId: 's' }, { id: 'h', sheetId: '人工', source: '人工登記' }] } };
  d.school.sources = [{ kind: 'timetable', fileName: '虛構課表.docx' }, { kind: 'timetable', fileName: '虛構課表.docx' }];
  assert.deepEqual(wipeSummary(d, 'timetable'), { files: 1, records: 2, unit: '個課表版本', imported: 2, manual: 0 });
  const out = String(wipeCards({ data: d, rev: 1, ui: freshUi() }));
  assert.match(out, /匯入 1 個檔案・2 個課表版本/);
  assert.match(out, /匯入（檔案數沒有記錄）・1 筆調課、手動 1 筆/);
  assert.doesNotMatch(out, /匯入 \d+ 筆/);
});

test('#204 逐筆清單：年級篩選也決定扣節欄、影響班數與節次明細只算那個年級', () => {
  const data = demoData();
  data.school.classes.高二甲 = structuredClone(data.school.classes.高一乙);
  data.school.classes.高二甲.name = '高二甲班';
  data.school.classes.高二甲.grade = 2;
  data.classes.push({ ...structuredClone(data.classes[1]), id: 'g2', name: '高二甲班', classKey: '高二甲', grade: 2, students: [{ id: 'z', seat: 1, name: '虛構生' }] });
  const app = { data, rev: 1, ui: { ...freshUi(), cross: true, calView: 'list' } };
  assert.match(String(schoolDeductions(app, null, { cross: true })), /高二 \d+/);
  app.ui.calGrade = '1';
  const out = String(schoolDeductions(app, null, { cross: true }));
  assert.match(out, /高一 \d+(～\d+)? 節/);
  assert.doesNotMatch(out, /高二 \d+(～\d+)? 節/);
});

test('#207 展開看扣掉與不計的節次；彈性課寫明關鍵字', () => {
  const data = demoData();
  const cls = data.classes.find((c) => c.id === data.currentClassId);
  const result = compute(data, cls, 1);
  // 找一筆有扣到、而且那天排了彈性學習（週一）的項目
  const entry = entriesForClass(data, cls).find((e) => entryBreakdown(data, cls, result, e).skipped.some((r) => r.subject === '彈性學習'));
  assert.ok(entry, '範例裡要有一天扣節又碰到彈性課');
  const { deducted, skipped } = entryBreakdown(data, cls, result, entry);
  assert.ok(deducted.length > 0 && deducted.every((r) => r.subject !== '彈性學習'));
  assert.equal(skipped.find((r) => r.subject === '彈性學習').why, '課名含「彈性」');
  const app = { data, rev: 1, ui: { ...freshUi(), cross: true, calView: 'list', dedOpen: refKey(entry.ref) } };
  const out = String(schoolDeductions(app, null, { cross: true }));
  assert.match(out, /aria-expanded="true">收起節次 ▴/);
  assert.match(out, /<details class="ded-class" ><summary><b>高一甲班<\/b>　扣 \d+ 節・不計 \d+ 節<\/summary>[\s\S]*彈性學習（課名含「彈性」）/);
  assert.match(out, /改不計學分關鍵字/);
});

test('課表讀到的各節時間存進全校資料，匯入行事曆照它換節次', async () => {
  const data = emptyData();
  assert.deepEqual(periodTimesOf(data), { ...DEFAULT_PERIOD_TIMES });
  assert.deepEqual(periodsFromTime('09:00', '09:15', periodTimesOf(data)), [2]);
  const tt = await parseTimetableDocx(docx('<w:p/>'.repeat(0) + p('虛構高級中學 115學年度第1學期 高一甲班 課表') + timetableTable([['1', '數學|虛構師', '', '', '', '']])));
  tt.classes[0].periodTimes = { 1: { start: '08:20', end: '09:10' }, 輔: { start: '16:00', end: '17:00' } };
  applyTimetableImport(data, tt, []);
  assert.deepEqual(periodTimesOf(data)[1], { start: '08:20', end: '09:10' });
  assert.equal(periodTimesOf(data)['輔'], undefined);
  assert.deepEqual(periodsFromTime('09:00', '09:15', periodTimesOf(data)), [1, 2]);
  assert.deepEqual(normalizeData(JSON.parse(JSON.stringify(data))).school.periodTimes[1], { start: '08:20', end: '09:10' });
});

test('固定行事：只有會扣節的缺日期才寫「還缺」，不扣節的寫成提醒', () => {
  const data = emptyData();
  data.semester = { startDate: '2026-08-31', endDate: '2027-01-20' };
  const app = { data, rev: 1, ui: freshUi() };
  const rows = fixedRows(data);
  const soft = rows.filter((r) => r.source === 'miss' && r.item.deduct === 'none');
  const hard = rows.filter((r) => r.source === 'miss' && r.item.deduct !== 'none');
  assert.ok(soft.length && hard.length, '空白資料裡兩種缺日期都要有');
  assert.match(String(fixedTable(app)), new RegExp(`! 還缺 ${hard.length} 項日期[\\s\\S]*另有 ${soft.length} 項不扣節的固定行事沒有日期（只是提醒`));
  data.settings.fixedItems = { removed: hard.map((r) => r.item.id) };
  const out = String(fixedTable(app));
  assert.doesNotMatch(out, /還缺 \d+ 項日期/);
  assert.match(out, /✓ 會扣節的固定行事都對到了[\s\S]*只是提醒/);
});

test('沒有缺曠紀錄的單一班：班級總表停用並寫原因', () => {
  const { data, view } = setup();
  for (const c of data.classes) { c.absences = []; c.rollEdits = []; }
  data.attendance = { imports: [] };
  const out = view();
  assert.match(out, /高一甲班・還沒有請假或缺曠紀錄，匯入缺曠檔後才能下載/);
  assert.match(out, /data-action="report-summary" data-scope="class" data-kind="docx" disabled/);
  assert.match(out, /data-action="report-summary" data-scope="class" data-kind="xlsx" disabled/);
});

test('#261 缺曠「不計入」：頁面只放摘要，明細在抽屜裡依原因與班級篩選', async () => {
  const { excludedNote, excludedDrawer } = await import('../app/views/crosspanel.js');
  const stu = (seatNo, name, excluded) => ({ student: { seatNo, name }, pending: false, excluded, subjects: [] });
  const x = (date, period, reason, subject) => ({ date, period, reason, subject });
  const classes = [
    { id: 'a', name: '甲班', students: [stu(1, '林一帆', [x('2026-09-08', '4', 'no_class', '英文'), x('2026-09-08', '3', 'no_class', '國文'), x('2026-09-10', '2', 'duplicate')])] },
    { id: 'b', name: '乙班', students: [stu(2, '陳二明', [x('2026-09-09', '5', 'duplicate'), x('2026-09-09', '6', 'duplicate')]), stu(3, '沒有紀錄', [])] },
  ];
  const note = String(excludedNote(classes));
  assert.match(note, /<small>不計入<\/small><b>5<\/b> 節/);
  assert.match(note, /data-what="excluded" data-v="duplicate"[^>]*>重複登記 3</);
  assert.doesNotMatch(note, /林一帆|<details|<ul/);
  assert.equal(excludedDrawer({ ui: {} }, classes), '');
  const open = String(excludedDrawer({ ui: { peek: 'excluded' } }, classes));
  assert.match(open, /不計入明細・5 節/);
  assert.match(open, /9\/8 第 3 節 國文、第 4 節 英文/);
  assert.match(open, /9\/9 第 5、6 節/);
  assert.doesNotMatch(open, /沒有紀錄/);
  const one = String(excludedDrawer({ ui: { peek: 'excluded', excClass: 'a', excReason: 'duplicate' } }, classes));
  assert.match(one, /不計入明細・1 節/);
  assert.match(one, /aria-pressed="true">重複登記 1</);
  assert.doesNotMatch(one, /陳二明/);
  // 換到沒有這個原因的班：原因自動回「全部」，不會整片空白
  assert.match(String(excludedDrawer({ ui: { peek: 'excluded', excClass: 'b', excReason: 'no_class' } }, classes)), /不計入明細・2 節/);
});
