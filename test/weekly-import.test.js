// 每週匯入簡化：缺曠檔建名單、調課單與缺曠檔一起拖、匯入後新增「預警／已達」（2026-12-25）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rosterCandidates, addRoster, prepareAttendance, applyAttendanceBatch, levelSnapshot, newlyFlagged, noChangeText, heldSummary, heldText, planDrop } from '../app/importbatch.js';
import { readAttendanceFile, matchStudents } from '../app/attendance.js';
import { emptyData, newClass , trackedStudents } from '../app/model.js';
import { importDialog } from '../app/views/importview.js';
import { freshUi } from '../app/ui.js';
import { demoData } from './helpers/demo-fixture.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const row = (clsName, seat, no, name, date) => attendanceRow({ cls: '101', clsName, seat, no, name, date, cells: { 1: '曠' } });
const read = (rows, fileName = 'a.xls') => readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), fileName);

test('缺曠檔建名單：依班級分組，加進名單的學生都檢核', () => {
  const d = emptyData();
  const a = newClass('高一甲班', 'students');
  a.students = [{ id: 's1', seat: 1, studentNo: '910001', name: '王小明' }];
  a.trackedStudentIds = ['s1'];
  d.classes = [a];
  const item = read([
    row('高一甲班', '1', '910001', '王小明', '2026-10-01'),
    row('高一甲班', '2', '910002', '林小華', '2026-10-01'),
    row('高一乙班', '3', '910103', '陳小美', '2026-10-01'),
  ]);
  const { groups, skipped } = rosterCandidates(d, [item]);
  assert.deepEqual(groups.map((g) => [g.name, g.classId ? '現有' : '新增', g.students.length]), [['高一甲班', '現有', 1], ['高一乙班', '新增', 1]]);
  assert.equal(skipped.length, 0);

  assert.equal(addRoster(d, groups, []), 0, '沒勾就不加');
  assert.equal(addRoster(d, groups, groups.map((g) => g.key)), 2);
  assert.deepEqual(d.classes.map((c) => c.students.length), [2, 1]);
  assert.equal(trackedStudents(d.classes[0]).length, 2);
  assert.equal(d.classes[1].scope, 'class');
  assert.equal(matchStudents(d, item.analysis).size, 3);
});

test('缺曠檔建名單：同名、學號已在名單上的不自動加，避免同一人建兩次', () => {
  const d = emptyData();
  const a = newClass('高一甲班');
  a.students = [{ id: 's1', seat: null, studentNo: '', name: '王小明' }];
  d.classes = [a];
  const { groups, skipped } = rosterCandidates(d, [read([row('高一甲班', '5', '910001', '王小明', '2026-10-01')])]);
  assert.equal(groups.length, 0);
  assert.deepEqual(skipped.map((s) => s.reason), ['same_name']);
});

test('缺曠檔建名單：預覽先假設名單已加好，不動到原本資料；套用後人數一致', () => {
  const d = emptyData();
  const item = read([row('高一甲班', '1', '910001', '王小明', '2026-10-01'), row('高一甲班', '2', '910002', '林小華', '2026-10-02')]);
  const first = prepareAttendance(d, [item]);
  assert.ok(first[0].skip, '名單是空的，沒勾之前不能匯入');
  const roster = rosterCandidates(d, first);
  const keys = roster.groups.map((g) => g.key);
  const items = prepareAttendance(d, first, { roster: { groups: roster.groups, keys } });
  assert.equal(items[0].summary.matched, 2);
  assert.equal(d.classes.length, 0);
  const app = { data: d, ui: { ...freshUi(), impAttRoster: keys, imp: { att: { items, failed: [], roster } } } };
  const html = String(importDialog(app));
  assert.match(html, /高一甲班：新增班級並加入 2 人/);
  assert.match(html, /全勤的學生不在檔案裡/);
  addRoster(d, roster.groups, keys);
  assert.equal(applyAttendanceBatch(d, items).files, 1);
  assert.equal(d.classes[0].students.length, 2);
  assert.equal(d.attendance.imports.length, 1);
});

test('調課單與缺曠檔可以一起拖：先看調課單，再看缺曠檔', () => {
  assert.deepEqual(planDrop([{ name: 'a.xls', kind: 'att' }, { name: 'm.docx', kind: 'mv' }]), { kind: 'mv', next: 'att' });
  assert.match(planDrop([{ name: 'a.xls', kind: 'att' }, { name: 't.docx', kind: 'tt' }]).error, /一次只能放同一種/);
  const app = { data: emptyData(), ui: { ...freshUi(), imp: { error: '這個檔案讀不了', next: { kind: 'att', files: [{}] } } } };
  const html = String(importDialog(app));
  assert.match(html, /套用後接著預覽缺曠檔（1 個檔案）/);
  assert.match(html, /data-action="import-next">略過調課單，看缺曠檔/);
});

test('匯入後只列新變成預警／已達的；原本就預警的不重列，升成已達要列', () => {
  const e = (rank, extra = {}) => ({ rank, held: false, className: '高一甲班', seat: 1, name: '王小明', studentId: 's1', subject: '國文', missed: rank, total: 6, ...extra });
  const before = new Map([['a', e(1)], ['b', e(1, { subject: '英文' })], ['c', e(2, { subject: '數學' })]]);
  const after = new Map([['a', e(2)], ['b', e(1, { subject: '英文' })], ['c', e(2, { subject: '數學' })], ['d', e(1, { subject: '物理' })], ['e', e(0, { held: true, subject: '化學' })]]);
  const r = newlyFlagged(before, after);
  assert.deepEqual(r.list.map((x) => [x.subject, x.rank]), [['國文', 2], ['物理', 1]]);
  assert.equal(r.held, 1);
  const html = String(importDialog({ data: emptyData(), ui: { ...freshUi(), imp: { changes: r } } }));
  assert.match(html, /新變成「預警」或「已達」/);
  assert.match(html, /1 人・2 科次/);
});

test('levelSnapshot：同一份資料前後比較沒有新增；某科升級才列出', () => {
  const d = demoData();
  const before = levelSnapshot(d, 1, 'noExclusion');
  assert.ok(before.size > 0);
  assert.equal(newlyFlagged(before, levelSnapshot(d, 2, 'noExclusion')).list.length, 0);
  const k = [...before].find(([, x]) => x.rank === 0 && x.total > 0)[0];
  const [classId, studentId, subject] = k.split('|');
  const after = new Map(before).set(k, { ...before.get(k), rank: 2 });
  assert.deepEqual(newlyFlagged(before, after).list.map((x) => [x.studentId, x.subject]), [[studentId, subject]]);
  assert.ok(classId);
});

test('手機：匯入後清單的長標題不把關閉鈕擠到下一行，完成訊息不蓋住對話框底部按鈕', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.dialog > header h2 \{ flex: 1 1 0; min-width: 0; \}/);
  assert.match(css, /body:has\(\.dialog-back\) \.toast \{ top: 12px; bottom: auto; \}/);
});

test('長訊息停留久一點：兩個分頁互相覆蓋的提示 3 秒讀不完', () => {
  const src = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.match(src, /Math\.max\(action \? 10000 : 3000, msg\.length \* 100\)/);
});

test('整班暫停判定時，匯入完成訊息不能說「沒有學生新變成接近或已達」', () => {
  assert.match(noChangeText({ held: 7 }), /7 個學生科目暫停判定，沒辦法確認/);
  assert.doesNotMatch(noChangeText({ held: 7 }), /沒有學生|人次/);
  assert.equal(noChangeText({ held: 0 }), '沒有學生新變成「預警」或「已達」');
  // 設計稿第二份第 29 項：寫原因、用「幾位學生、幾科」
  const info = heldSummary([
    { className: '甲', studentId: 's1', subject: '國文', holdReason: '還沒匯入行事曆：沒有行事曆就算不出應出席節數' },
    { className: '甲', studentId: 's1', subject: '數學', holdReason: '還沒匯入行事曆：沒有行事曆就算不出應出席節數' },
    { className: '甲', studentId: 's2', subject: '國文', holdReason: '還沒匯入行事曆：沒有行事曆就算不出應出席節數' },
  ]);
  assert.deepEqual([info.students, info.subjects], [2, 2]);
  assert.equal(noChangeText({ held: 3, heldInfo: info }), '還沒匯入行事曆，2 位學生、2 科先暫停判定');
  const two = heldSummary([
    { className: '甲', studentId: 's1', subject: '國文', holdReason: '還沒匯入行事曆：x' },
    { className: '甲', studentId: 's2', subject: '國文', holdReason: '還沒匯入行事曆：x' },
    { className: '乙', studentId: 's1', subject: '英文', holdReason: '缺曠匯入驗算不一致：y' },
  ]);
  assert.equal(two.students, 3, '不同班的同一個學號是不同學生');
  assert.equal(heldText(two), '還沒匯入行事曆，3 位學生、2 科先暫停判定（另有 1 個原因，看待處理）');
});

test('手機：列內刪除鈕的確認字樣不折成直排', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.btn\.row-del \{[^}]*white-space: nowrap;/);
  const view = readFileSync(new URL('../app/views/settings.js', import.meta.url), 'utf8');
  assert.match(view, /<div class="scroll"(?: data-pick="mode-rules")?><table class="t stack"><thead><tr><th>不上課的類別/);
});

test('手機版面：建名單的姓名縮排、訊息不蓋住關閉鈕、扣除類別改卡片式', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../app/styles.css'), /\.att-roster \.att-list li > div \{ padding-left: 33px; \}/);
  assert.match(read('../app/main.js'), /dialog > header'\) \?\? document\.querySelector\('\.nav'\);\s*if \(head\)/);
  assert.match(read('../app/views/settings.js'), /<td class="td-head td-full l">[\s\S]*<td data-label=[\s\S]*<td class="td-end">/);
});
