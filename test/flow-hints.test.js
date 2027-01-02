// 畫面提示與操作流程：沒資料／暫停判定不能看起來像「沒事」（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { emptyData, newClass, compute, classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { flowStatus } from '../app/flow.js';
import { flowNav, flowMobile, stepStatus } from '../app/views/shell.js';
import { rollView } from '../app/views/roll.js';
import { overviewView, isClassHold, pendingItems } from '../app/views/overview.js';
import { moveName } from '../src/schedule.js';
import { importDialog } from '../app/views/importview.js';
import { buildWarningSlip, canMiss } from '../src/report/warning.js';
import { leaveView } from '../app/views/leave.js';
import { subjectView } from '../app/views/subject.js';

const by = (f) => ({ ...Object.fromEntries(f.steps.map((s) => [s.key, s])), overview: f.result });

/** 範例資料拿掉所有缺曠 */
function noAbsences() {
  const d = demoData();
  for (const c of d.classes) { c.absences = []; c.attendanceImports = []; }
  return d;
}

test('F1：還沒有缺曠資料時，步驟 6 不是完成，摘要格顯示「—」', () => {
  const d = noAbsences();
  const s = flowStatus(d, { students: 0 }).result;
  assert.equal(s.state, 'info');   // 缺缺曠不算待處理（2026-12-29 第五批第 3 項）
  assert.equal(s.summary, '尚未匯入缺曠');
  const cls = d.classes[0];
  const html = String(overviewView({ data: d, rev: 1, ui: freshUi() }, classView(d, cls), compute(d, cls, 1)));
  assert.match(html, /還沒有缺曠資料/);
  assert.ok(html.includes('—'));
});

test('F3、F4：整班暫停與科目暫停分開寫', () => {
  const d = demoData();
  assert.equal(flowStatus(d, { students: 0, classHeld: ['甲班'] }).result.summary, '整班暫停判定');
  assert.equal(flowStatus(d, { students: 1, heldSubjects: 2 }).result.summary, '2 科暫停判定');
  assert.equal(isClassHold({ ok: false, blocking: true }), true);
  assert.equal(isClassHold({ ok: false, blocking: true, subjects: ['化學'] }), false);
  assert.equal(isClassHold({ ok: true, blocking: true }), false);
});

test('F6：整班但名單是空的 → 步驟 1 寫出缺名單', () => {
  const d = emptyData();
  d.classes = [newClass('高一甲班')];
  const s = by(flowStatus(d)).classes;
  assert.match(s.summary, /名單是空的/);
  assert.notEqual(s.state, 'done');
});

test('F12：有手動請假、沒有缺曠檔 → 一行提示，不放空白大卡', () => {
  const d = demoData();
  const cls = d.classes[0];
  cls.attendanceImports = [];
  cls.absences = [{ id: 'm1', studentId: cls.students[0].id, date: d.semester.startDate, period: 1, type: '事假', source: '手動' }];
  const html = String(leaveView({ data: d, rev: 1, ui: freshUi() }, classView(d, cls), compute(d, cls, 1)));
  assert.ok(!html.includes('還沒有缺曠紀錄'));
  // 狀態列寫「● 還沒匯入缺曠檔」與資料來源，不能寫「已完成、驗算一致」（線上 1.21.0 曾矛盾）
  const bar = stepStatus(flowStatus(d), 'leave').text;
  assert.match(bar, /● 還沒匯入缺曠檔/);
  assert.match(bar, /手動登記與補登的資料，登記到/);
  assert.ok(!bar.includes('已完成'));
  assert.ok(!bar.includes('驗算一致'));
});

test('F12b：有資料（info）的步驟，狀態列一律不寫「已完成」', () => {
  const d = demoData();
  for (const c of d.classes) { c.attendanceImports = []; c.absences = []; }
  if (d.attendance) d.attendance.imports = [];
  const cls = d.classes[0];
  cls.absences = [{ id: 'm1', studentId: cls.students[0].id, date: d.semester.startDate, period: 1, type: '事假', source: '手動' }];
  const f = flowStatus(d);
  for (const s of f.steps.filter((x) => x.state === 'info' && x.key !== 'overview')) {
    const st = stepStatus(f, s.key);
    assert.ok(!st.text.includes('已完成'), s.key);
    assert.equal(st.kind, 'info');
  }
});

test('F11：科目頁分開寫缺曠匯入與手動登記；沒調課寫「本科」', () => {
  const d = demoData();
  d.classes[0].moves = [];
  d.school.classes[d.classes[0].classKey].moves = [];
  const cls = d.classes[0];
  const result = compute(d, cls, 1);
  const st = result.students[0];
  const subject = st.subjects[0].subject;
  const html = String(subjectView({ data: d, rev: 1, ui: freshUi() }, classView(d, cls), result, st.student.id, subject));
  assert.match(html, /缺曠匯入 \d+ 節・手動登記 \d+ 節/);
  assert.match(html, /本科沒有調課。/);
});

test('F14：調課訊息寫「幾月幾日發第幾張」，不露出內部代號', () => {
  assert.equal(moveName({ id: '高一甲#1@2026-10-08-1', sheetId: '高一甲#1@2026-10-08' }), '10/8 發第1張調課單');
  assert.equal(moveName({ id: 'm1', sheetId: '2', issuedDate: '2026-11-20' }), '11/20 發第2張調課單');
  assert.equal(moveName({ id: 'mx', sheetId: '人工' }), '手動登記的調課');
});

test('F9、F18：確認過的調課不列入待人工確認；連續缺課表的日子併成一筆', () => {
  const gap = (date, run) => ({ code: 'no_timetable_version', severity: 'error', date, run, message: `${date} 是上課日，但沒有任何課表版本涵蓋` });
  const list = pendingItems({ anomalies: [
    gap('2026-09-01', '2026-09-01'), gap('2026-09-02', '2026-09-01'), gap('2026-09-03', '2026-09-01'), gap('2026-12-01', '2026-12-01'),
    { code: 'move_subject_mismatch', severity: 'warning', acked: true, message: 'x' },
  ] }, []);
  assert.equal(list.length, 2);
  assert.match(list[0].message, /9\/1.*～.*9\/3.*（3 個上課日）沒有任何課表版本涵蓋/);
  assert.match(list[1].message, /^2026-12-01 是上課日/);
});

test('F13：還原預覽並列目前與備份；手動模式有未下載修改時不能按', () => {
  const data = demoData();
  const backup = { fileName: 'b.json', savedAt: '2026-12-01T00:00:00Z', data: emptyData() };
  const ui = { ...freshUi(), imp: { backup } };
  const dirty = String(importDialog({ data, rev: 1, mode: 'manual', manualDirty: 3, ui }));
  assert.match(dirty, /缺曠最後日期[\s\S]*調課筆數[\s\S]*補登筆數/);
  assert.match(dirty, /3 項修改還沒下載/);
  assert.match(dirty, /data-action="backup-apply" disabled/);
  const clean = String(importDialog({ data, rev: 1, mode: 'manual', manualDirty: 0, ui }));
  assert.ok(!clean.includes('還沒下載'));
});

test('法規差距 16、19：預警單寫「還差幾節達 0 學分」，說明列出補考門檻與重修', () => {
  assert.equal(canMiss({ left: 3 }), '3 節');
  assert.equal(canMiss({ left: 1 }), '還差 1 節');
  assert.equal(canMiss({ left: 0 }), '已達');
  assert.equal(canMiss({ left: null }), '—');
  const d = demoData();
  const cls = d.classes[0];
  const result = compute(d, cls, 1);
  const m = buildWarningSlip(result, { studentId: result.students[0].student.id });
  assert.match(m.notes.join(''), /第10條[\s\S]*40 分以上[\s\S]*30 分以上才予補考[\s\S]*第11條，可申請重修/);
  assert.doesNotMatch(m.headline, /不能再缺|就達三分之一|達三分之一門檻/);
});

test('F7：上一步、下一步都在導覽列（取代頁底列）；沒完成時大按鈕改成去處理', () => {
  const after = flowStatus(demoData());
  const nav = String(flowNav(after, 'calendar'));
  assert.match(nav, /class="flow-prev" href="#\/timetable"/);
  assert.match(nav, /class="flow-next go" href="#\/moves"[^>]*><small>下一步・第 4 步<\/small><b>調課單 ›<\/b>/);
  assert.match(nav, /✓ 已完成/);
  assert.match(String(flowNav(after, 'classes')), /class="flow-prev off"/);
  assert.doesNotMatch(String(flowNav(after, 'overview')), /class="flow-next/);
  assert.doesNotMatch(String(flowNav(after, null)), /class="flow-(prev|next)/, '設定頁不屬於任何一步');
  const stuck = { ...after, steps: after.steps.map((s) => (s.key === 'moves' ? { ...s, state: 'attn', summary: '1 件待處理' } : s)) };
  // 問題清單就在本頁：按鈕捲到清單
  assert.match(String(flowNav(stuck, 'moves')), /class="flow-next fix" data-action="status-go"/);
  assert.match(String(flowNav(stuck, 'moves')), /! 還差：1 件待處理/);
  // 這頁自己的缺漏與處理按鈕放在右端
  const warn = String(flowNav(after, 'classes', {}, { count: 1, text: '甲班名單是空的', action: '貼上名單' }));
  assert.match(warn, /! 還差 1 件：甲班名單是空的/);
  assert.match(warn, /class="flow-next own"/);
  const m = String(flowMobile(after, 'calendar', false));
  assert.match(m, /data-action="ui-toggle" data-key="stepMenu"/);
  assert.match(m, /3／5 /);
});

test('F15：手機補登頁有收起的操作說明，工具列分成兩列', () => {
  const d = demoData();
  const cls = d.classes[0];
  const view = classView(d, cls);
  const html = String(rollView({ data: d, rev: 1, ui: { ...freshUi(), rollDate: '2026-11-24' } }, view, compute(d, cls, 1)));
  assert.match(html, /<details class="roll-help-m small"><summary>操作說明<\/summary>/);
  assert.match(html, /class="roll-modes"[\s\S]*class="roll-weeks"/);
});
