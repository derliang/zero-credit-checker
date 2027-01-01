// #317：app/main.js 的按鈕、勾選、匯入流程實際執行一遍（假 DOM，按的是畫面上畫出來的元素）。全部虛構資料。
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './helpers/load-main.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const { dom, app } = await loadMain();
// main.js 把處理中的例外接住、只印在主控台：每一步做完都要是乾淨的
afterEach(() => assert.deepEqual(dom.logged, []));

const cls = () => app.data.classes.find((c) => c.id === app.data.currentClassId);
const fileInput = (kind) => dom.$(`input[data-action="import-file"][data-kind="${kind}"]`);
const textFile = (name, text) => new File([text], name, { lastModified: Date.UTC(2026, 8, 1) });
/** 開始頁的入口：有未下載的修改時要按兩次 */
async function start(entry) {
  await dom.goto('#/setup');
  await dom.click(dom.$(`#app [data-action="${entry}"]`));
  if (app.ui.confirmSource === entry) await dom.click(dom.$(`#app [data-action="${entry}"]`));
}
const demo = async () => {
  await start('demo');
  assert.equal(app.mode, 'demo');
  await dom.goto('#/overview');
};

// ---------- 手動模式：班級、學生、名冊匯入 ----------

test('手動建立 → 新增班級與學生、改欄位、刪除', async () => {
  await start('manual-new');
  assert.equal(app.mode, 'manual');
  dom.$('#new-class').value = '虛構甲班';
  await dom.click('class-add');
  assert.equal(cls().name, '虛構甲班');
  await dom.click(dom.$('[data-action="student-add"]'));
  const [s] = cls().students;
  await dom.change(dom.byAction('student-field', { id: s.id, key: 'name' }), ' 虛構一號 ');
  await dom.change(dom.byAction('student-field', { id: s.id, key: 'seat' }), '7');
  assert.deepEqual([cls().students[0].name, cls().students[0].seat], ['虛構一號', 7]);
  assert.ok(app.manualDirty > 0, '手動模式要記「有未下載的修改」');
});

test('匯入名冊 CSV：預覽 → 套用 → 整批復原', async () => {
  await dom.goto('#/classes');
  const before = app.data.classes.length;
  await dom.change(fileInput('roster'), [textFile('名單.csv', '﻿班級,座號,學號,姓名\r\n高二丁班,1,900001,虛構二號\r\n高二丁班,2,900002,虛構三號\r\n')]);
  assert.ok(app.ui.imp.roster, '開了預覽');
  assert.equal(app.data.classes.length, before, '按套用前不改資料');
  await dom.click('roster-apply');
  const added = app.data.classes.find((c) => c.name === '高二丁班');
  assert.deepEqual(added.students.map((x) => x.name), ['虛構二號', '虛構三號']);
  await dom.click('apply-undo');
  assert.equal(app.data.classes.find((c) => c.name === '高二丁班'), undefined);
});

test('匯入選錯的檔：預覽裡說明原因，不改資料', async () => {
  await dom.goto('#/classes');
  const before = JSON.stringify(app.data);
  await dom.change(fileInput('roster'), [textFile('空白.csv', '')]);
  assert.ok(app.ui.imp.error);
  await dom.click('import-clear');
  assert.deepEqual(app.ui.imp, {});
  assert.equal(JSON.stringify(app.data), before);
});

// ---------- 範例資料：勾選 ----------

test('設定頁的勾選真的改到資料，再勾回來就還原', async () => {
  await demo();
  await dom.goto('#/settings');
  for (const action of ['cal-rule', 'counted-period']) {
    const tab = dom.all('[data-action="ui"][data-key="setTab"]').map((x) => x.dataset.value);
    for (const value of [null, ...tab]) {
      if (value !== null) await dom.click('ui', { key: 'setTab', value });
      if (dom.exists(`input[data-action="${action}"]`)) break;
    }
    const first = () => dom.$(`input[data-action="${action}"]:not([disabled])`);
    const was = first().checked;
    const before = JSON.stringify(app.data.settings);
    await dom.change(first(), !was);
    assert.notEqual(JSON.stringify(app.data.settings), before, `${action} 勾了沒有作用`);
    assert.equal(first().checked, !was, `${action} 重畫後勾選跳回去`);
    await dom.change(first(), was);
    assert.equal(first().checked, was);
  }
});

test('換班級、配色', async () => {
  await demo();
  const other = app.data.classes[1];
  await dom.change(dom.$('select[data-action="class-switch"]'), other.id);
  assert.equal(app.data.currentClassId, other.id);
  await dom.click('theme', { value: 'dark' });
  assert.equal(dom.document.documentElement.dataset.theme, 'dark');
});

// ---------- 調課 ----------

test('調課單：取消一筆再恢復', async () => {
  await demo();
  await dom.goto('#/moves');
  const btn = dom.$('[data-action="move-cancel"]');
  const { ck, id } = btn.dataset;
  const move = () => app.data.school.classes[ck].moves.find((m) => m.id === id);
  const was = !!move().cancelled;
  await dom.click(btn);
  assert.equal(!!move().cancelled, !was);
  await dom.goto(`#/moves?move=${id}`);   // 取消掉的待確認列離開待處理清單，從調課紀錄恢復
  await dom.click(dom.$(`[data-action="move-cancel"][data-id="${id}"]`));
  assert.equal(!!move().cancelled, was);
});

// ---------- 學生頁、缺曠 ----------

test('學生頁：刪除缺曠紀錄要按兩次', async () => {
  await demo();
  const c = app.data.classes[0];
  app.data.currentClassId = c.id;
  const sid = c.absences[0].studentId;
  await dom.goto(`#/student/${sid}`);
  const tabs = dom.all('[data-action="ui"][data-key="stuTab"]').map((x) => x.dataset.value);
  for (const value of tabs) {
    if (dom.exists('[data-action="del-absence"]')) break;
    await dom.click('ui', { key: 'stuTab', value });
  }
  const id = dom.$('[data-action="del-absence"]').dataset.id;
  const n = cls().absences.length;
  await dom.click('del-absence', { id });
  assert.equal(cls().absences.length, n, '第一下只是確認');
  await dom.click('del-absence', { id });
  assert.equal(cls().absences.length, n - 1);
});

test('匯入缺曠 .xls → 套用 → 清除全校缺曠 → 復原', async () => {
  await demo();
  await dom.goto('#/leave');
  const c = app.data.classes[0];
  const s = c.students[2];
  const bytes = buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, attendanceRow({ cls: '101', clsName: c.name, seat: s.seat, no: s.studentNo, name: s.name, date: '2026-09-07', cells: { 1: '曠', 2: '事' } })] }]);
  await dom.change(fileInput('att'), [new File([bytes], '缺曠.xls')]);
  assert.ok(app.ui.imp.att?.items.length, app.ui.imp.error ?? '');
  await dom.click('att-apply');
  assert.ok(app.data.classes[0].absences || app.data.attendance);
  assert.match(app.ui.undo.label, /已匯入缺曠/);
  const imported = JSON.stringify(app.data);
  await dom.click('att-wipe-open');
  await dom.click('att-wipe-confirm');
  assert.notEqual(JSON.stringify(app.data), imported);
  await dom.click('att-wipe-undo');
  assert.equal(JSON.stringify(app.data.classes), JSON.stringify(JSON.parse(imported).classes));
});

// ---------- 行事曆 ----------

test('匯入行事曆 .ics → 預覽 → 套用', async () => {
  await demo();
  await dom.goto('#/calendar');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:fake-1', 'DTSTART;VALUE=DATE:20261008', 'SUMMARY:虛構校外教學停課', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  await dom.change(fileInput('ics'), [textFile('虛構行事曆.ics', ics)]);
  assert.ok(app.ui.imp.ics, app.ui.imp.error ?? '');
  const before = JSON.stringify(app.data.school.calendar);
  await dom.click('ics-apply');
  assert.notEqual(JSON.stringify(app.data.school.calendar), before);
});

// ---------- 備份、手動存檔 ----------

test('匯出備份 → 改資料 → 匯入備份還原', async () => {
  await start('manual-new');
  dom.$('#new-class').value = '虛構丙班';
  await dom.click('class-add');
  await dom.goto('#/settings?backup=1');
  await dom.click(dom.$('[data-action="export-backup"]'));
  const file = dom.downloads.at(-1);
  assert.match(file.name, /備份.*\.json$/);
  const text = await file.blob.text();
  await dom.goto('#/classes');
  const n = app.data.classes.length;
  await dom.click('view-school');   // 新增班級在全校視角（三視角清單 A）
  dom.$('#new-class').value = '虛構丁班';
  await dom.click('class-add');
  assert.equal(app.data.classes.length, n + 1);
  // 有未下載的修改時不能還原：先下載存檔
  await dom.goto('#/settings?backup=1');
  await dom.click(dom.$('[data-action="manual-download"]'));
  await dom.change(fileInput('backup'), [textFile(file.name, text)]);
  assert.ok(app.ui.imp.backup, app.ui.imp.error ?? '');
  await dom.click('backup-apply');
  assert.equal(app.data.classes.length, n);
});

test('手動模式：下載存檔 → 重新開啟', async () => {
  await start('manual-new');
  dom.$('#new-class').value = '虛構戊班';
  await dom.click('class-add');
  await dom.goto('#/settings?backup=1');
  await dom.click(dom.$('[data-action="manual-download"]'));
  assert.equal(app.manualDirty, 0);
  const file = dom.downloads.at(-1);
  const text = await file.blob.text();
  await start('manual-new');
  assert.equal(app.data.classes.length, 0);
  await dom.goto('#/setup');
  await dom.change(dom.$('input[data-action="manual-open"]'), [textFile(file.name, text)]);
  assert.deepEqual(app.data.classes.map((c) => c.name), ['虛構戊班']);
});

// ---------- Issue 點名會改到判定的動作 ----------

test('調課單：待確認的一筆按套用', async () => {
  await demo();
  await dom.goto('#/moves');
  const btn = dom.$('[data-action="move-confirm-one"], [data-action="mvg-apply"]');
  const pending = () => Object.values(app.data.school.classes).flatMap((c) => c.moves).filter((m) => m.pending).length;
  const n = pending();
  await dom.click(btn);
  assert.ok(pending() < n);
});

test('學生頁：手動登記事假 → 標為重大變故、再取消', async () => {
  await demo();
  const c = app.data.classes[0];
  const sid = c.students[2].id;
  app.data.currentClassId = c.id;
  await dom.goto(`#/student/${sid}`);
  const show = async (selector) => {
    for (const value of dom.all('[data-action="ui"][data-key="stuTab"]').map((x) => x.dataset.value)) {
      if (dom.exists(selector)) return;
      await dom.click('ui', { key: 'stuTab', value });
    }
  };
  await show('[data-action="add-absence"]');
  dom.$('select[name="absType"]').value = 'personal';
  dom.$('input[name="absPeriod"]').checked = true;
  await dom.click(dom.$('[data-action="add-absence"]'));
  const added = () => cls().absences.filter((x) => x.studentId === sid && x.type === 'personal').at(-1);
  assert.ok(added(), '登記成功');
  const { id } = added();
  await show(`[data-action="toggle-major"][data-id="${id}"]`);
  await dom.click('toggle-major', { id });
  assert.equal(!!added().majorEvent, true);
  await dom.click('toggle-major', { id });
  assert.equal(!!added().majorEvent, false);
});

test('行事曆：單筆修改名稱後儲存', async () => {
  await demo();
  await dom.goto('#/calendar');
  await dom.click(dom.$('[data-action="cal-edit"]'));
  const label = dom.$('#cal-label');
  label.value = '虛構改名的項目';
  const before = JSON.stringify(app.data);
  await dom.click(dom.$('[data-action="cal-save"]'));
  assert.notEqual(JSON.stringify(app.data), before);
  assert.ok(dom.text.includes('虛構改名的項目'));
});

test('刪除全校匯入的調課單：確認後清掉，可以復原', async () => {
  await demo();
  await dom.goto('#/moves');
  const count = () => Object.values(app.data.school.classes).flatMap((c) => c.moves).length;
  const n = count();
  await dom.click('wipe-open', { kind: 'moves' });
  await dom.click('wipe-confirm');
  assert.ok(count() < n);
  await dom.click('wipe-undo');
  assert.equal(count(), n);
});

test('第一次使用：同意框勾了才能按，按了才消失', async () => {
  localStorage.removeItem('zcc-consent');
  app.data = null;
  await dom.goto('#/setup/again');
  await dom.goto('#/setup');
  const ok = dom.$('#consent-ok');
  assert.equal(ok.disabled, true);
  await dom.change(dom.$('#consent-check'), true);
  assert.equal(ok.disabled, false);
  await dom.click(dom.$('[data-action="consent-accept"]'));
  assert.equal(dom.exists('#consent-ok'), false);
});
