// 2026-12-28：舊存檔自動轉成全校檢核；頁首選單第一項固定「全校」、依年級列出每一班（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyData, normalizeData, newClass, newSchoolClass, migrationNoteOf, DATA_VERSION } from '../app/model.js';
import { classSelect } from '../app/views/shell.js';
import { appSource } from './helpers/app-source.js';

const student = (id, seat) => ({ id, seat, name: `學生${seat}`, active: true });
function oldSave(version = 8) {
  const d = emptyData();
  d.dataVersion = version;
  const a = { ...newClass('高三甲', 'class'), id: 'ca', grade: 12, students: [student('s1', 1), student('s2', 2)] };
  const b = { ...newClass('高一乙', 'none'), id: 'cb', grade: 10, students: [student('s3', 1)] };
  const c = { ...newClass('高一丙', 'students'), id: 'cc', grade: 10, students: [student('s4', 1), student('s5', 2)], trackedStudentIds: ['s4'] };
  d.classes = [a, b, c];
  d.school.classes = {
    高三甲: newSchoolClass('高三甲', { grade: 3 }), 高一乙: newSchoolClass('高一乙', { grade: 1 }),
    高一丙: newSchoolClass('高一丙', { grade: 1 }), 高二丁: newSchoolClass('高二丁', { grade: 2, homeroomTeacher: '王老師' }),
  };
  d.currentClassId = 'ca';
  return JSON.parse(JSON.stringify(d));
}

test('舊存檔：不檢核、只挑幾位改整班，只看課表的班建立班級紀錄並整班檢核', () => {
  const d = normalizeData(oldSave());
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.deepEqual(d.classes.map((c) => [c.name, c.scope]), [['高三甲', 'class'], ['高一乙', 'class'], ['高一丙', 'class'], ['高二丁', 'class']]);
  const dz = d.classes.find((c) => c.name === '高二丁');
  assert.equal(dz.classKey, '高二丁');
  assert.equal(dz.grade, 11);
  assert.equal(dz.homeroomTeacher, '王老師');
  assert.deepEqual(dz.students, []);
  assert.deepEqual(migrationNoteOf(d), { schoolWide: 3 });
  // 名單、請假不動
  assert.equal(d.classes.find((c) => c.name === '高一丙').students.length, 2);
  // 移轉資訊不寫進存檔
  assert.ok(!JSON.stringify(d).includes('schoolWide'));
});

test('已經是全校整班的舊存檔：不顯示移轉訊息', () => {
  const s = oldSave();
  s.classes.forEach((c) => { c.scope = 'class'; });
  delete s.school.classes.高二丁;
  assert.equal(migrationNoteOf(normalizeData(s)), null);
});

test('新資料與範例不移轉', () => {
  assert.equal(migrationNoteOf(normalizeData(emptyData())), null);
});

test('打開時先備份移轉前的存檔、再存新版，並說一次「已轉成全校檢核」', () => {
  const main = appSource();
  const at = main.indexOf('async function useFolder(');
  const body = main.slice(at, main.indexOf('\n}\n', at));
  assert.ok(body.indexOf('store.backupCurrent()') > 0 && body.indexOf('store.backupCurrent()') < body.indexOf('app.saver.schedule(app.data); }'), '先備份再存');
  assert.match(body, /showMigration\(data\)/);
  assert.match(main, /已轉成全校檢核：有名單的班全部檢核/);
});

test('頁首選單：第一項固定全校，依年級列出每一班，不再分檢核中／不檢核／只看課表', () => {
  const d = normalizeData(oldSave(DATA_VERSION));   // 不移轉，保留各種設定
  const html = String(classSelect(d, { label: '目前查看', allowCross: true }));
  const first = html.match(/<option[^>]*>[^<]*<\/option>/g)[0];
  assert.match(first, /value="__all__"[^>]*>全校（/);
  for (const g of ['檢核中', '不檢核"', '其他班（只看課表）', '整批']) assert.ok(!html.includes(`label="${g.replace('"', '')}"`), g);
  assert.deepEqual([...html.matchAll(/<optgroup label="([^"]+)"/g)].map((m) => m[1]), ['高一', '高二', '高三']);
  assert.doesNotMatch(html, /不檢核|只挑/);
  assert.match(html, /value="school:高二丁"\s*>高二丁</);
  assert.match(html, /整個高一（/);
  // 只有一班也有「全校」
  const one = emptyData();
  one.classes = [{ ...newClass('高三甲'), id: 'x', students: [student('s1', 1)] }];
  assert.match(String(classSelect(one, { allowCross: true })), /value="__all__"/);
});

test('#501 頁首班級下拉寫「班名（姓名師）」，查不到導師只寫班名', () => {
  const d = emptyData();
  d.classes = [{ ...newClass('高三甲'), id: 'x', homeroomTeacher: '王大明', students: [student('s1', 1)] }, { ...newClass('高三乙'), id: 'y', students: [student('s2', 1)] }];
  const html = String(classSelect(d, { teachers: true }));
  assert.match(html, />高三甲（王大明師）</);
  assert.match(html, />高三乙</);
});
