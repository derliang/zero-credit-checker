// #324：匯入、資料來源、名單、缺曠、週課表補登、重現報表的動作模組，直接呼叫（全部虛構資料）
import { app, dom, cls, reset, run } from './helpers/action-ctx.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { rosterClick, rosterChange } from '../app/actions/roster.js';
import { attendanceClick } from '../app/actions/attendance.js';
import { rollClick } from '../app/actions/roll.js';
import { importClick, importChange } from '../app/actions/import.js';
import { importPreviewClick, importPreviewChange } from '../app/actions/import-preview.js';
import { workspaceClick, workspaceChange } from '../app/actions/workspace.js';
import { evidenceClick } from '../app/actions/evidence.js';

beforeEach(() => reset());

test('名單：新增班級、新增與刪除學生（連缺曠一起）', () => {
  dom.document.querySelector('#app').innerHTML = '<input id="new-class" value="虛構丁班">';
  run(rosterClick, 'class-add');
  assert.equal(cls().name, '虛構丁班');
  run(rosterClick, 'student-add');
  assert.equal(cls().students.length, 1);
  const { id } = cls().students[0];
  run(rosterChange, 'student-field', { d: { id, key: 'name' }, t: { value: ' 虛構一號 ', dataset: { id, key: 'name' } } });
  assert.equal(cls().students[0].name, '虛構一號');
  run(rosterClick, 'student-del', { d: { id } });
  assert.equal(cls().students.length, 0);
});

test('缺曠：人工紀錄按兩下才刪', () => {
  const { id } = cls().absences[0];
  const has = () => cls().absences.some((x) => x.id === id);
  run(attendanceClick, 'del-absence', { d: { id } });
  assert.ok(has(), '第一下只換成確認');
  run(attendanceClick, 'del-absence', { d: { id } });
  assert.ok(!has());
});

test('缺曠：整批刪除後可以復原', () => {
  const count = () => app.data.classes.reduce((n, c) => n + c.absences.length, 0);
  const before = count();
  run(attendanceClick, 'att-wipe-open');
  run(attendanceClick, 'att-wipe-confirm');
  assert.equal(count(), 0);
  run(attendanceClick, 'att-wipe-undo');
  assert.equal(count(), before);
});

test('週課表補登：刷一格記成補登，可以復原', () => {
  app.ui.rollTool = 'brush';
  app.ui.rollDate = '2026-11-02';
  run(rollClick, 'roll-cell', { d: { sid: 's1', date: '2026-11-02', period: '1' } });
  assert.equal(cls().rollEdits.length, 1);
  run(rollClick, 'roll-undo');
  assert.equal(cls().rollEdits.length, 0);
});

test('匯入：名冊 CSV 讀檔只開預覽，按套用才改資料；取消清掉預覽', async () => {
  const file = new File(['﻿班級,座號,學號,姓名\r\n高一戊班,1,900001,虛構二號\r\n'], '名單.csv', { lastModified: Date.UTC(2026, 8, 1) });
  const names = () => app.data.classes.map((c) => c.name);
  await run(importChange, 'import-file', { d: { kind: 'roster' }, t: { files: [file], value: '' } });
  assert.ok(app.ui.imp.roster, '開了預覽');
  assert.ok(!names().includes('高一戊班'));
  run(importPreviewClick, 'roster-all', { d: { value: '' } });
  assert.deepEqual(app.ui.impRoster, []);
  run(importPreviewChange, 'roster-choose', { d: { key: '高一戊' }, t: { checked: true } });
  run(importClick, 'roster-apply');
  assert.ok(names().includes('高一戊班'));
  app.ui.imp = { error: 'x' };
  run(importClick, 'import-clear');
  assert.deepEqual(app.ui.imp, {});
});

test('資料來源：稍後再提示、新學期精靈取消、手動新增空白資料', async () => {
  run(workspaceClick, 'term-later');
  assert.ok(app.data.settings.termSnooze.until);
  app.ui.termWiz = { step: 1 };
  run(workspaceChange, 'tw-term', { t: { value: '2' } });
  assert.equal(app.ui.termWiz.term, '2');
  run(workspaceClick, 'tw-cancel');
  assert.equal(app.ui.termWiz, null);
  app.manualDirty = 0;
  await run(workspaceClick, 'manual-new');
  assert.equal(app.data.classes.length, 0);
  assert.equal(app.mode, 'manual');
});

test('原始檔核對：確認沿用舊資料寫進資料', () => {
  app.ui.origAccept = { names: null };
  const before = JSON.stringify(app.data);
  run(evidenceClick, 'orig-accept-yes');
  assert.notEqual(JSON.stringify(app.data), before);
  assert.equal(app.ui.origAccept, null);
});
