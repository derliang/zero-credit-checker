// 行事曆匯入：全選、略過的項目列得出來、記住網址後兩步完成、選檔視窗停在下載資料夾。全部使用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCalendar } from '../src/import/index.js';
import { importDialog } from '../app/views/importview.js';
import { calendarView } from '../app/views/calendar.js';
import { pickFromDownloads, canStartInDownloads } from '../app/pickfile.js';
import { classView } from '../app/model.js';
import { demoData } from './helpers/demo-fixture.js';
import { freshUi } from '../app/ui.js';
import { calendarLinks } from '../app/gcal.js';

const event = (uid, day, summary) => `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${summary}\r\nDTSTART;VALUE=DATE:${day}\r\nEND:VEVENT\r\n`;
const cal = () => importCalendar(`BEGIN:VCALENDAR\r\n${event('a', '20260831', '開學日')}${event('b', '20270120', '休業典禮')}${event('c', '20261001', '校慶補假？')}${event('d', '20261015', '家長座談')}${event('e', '20261020', '戶外教育')}BEGIN:VEVENT\r\nUID:f\r\nSUMMARY:去年的事\r\nDTSTART;VALUE=DATE:20250101\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`, {});

test('匯入預覽：待確認項目有全選／全部不選與已勾筆數；略過的項目列得出來', () => {
  const c = cal();
  assert.ok(c.reviewItems.length >= 1);
  assert.ok(c.stats.ignored >= 1);
  const data = demoData();
  // 判讀規則開著（預設）：活動照常上課，不列待確認，歸到略過（清單第 17 項）
  const ruled = String(importDialog({ data, ui: { ...freshUi(), imp: { ics: c }, impIcsAccept: [] } }));
  assert.doesNotMatch(ruled, /data-action="ics-all"/);
  assert.match(ruled, /學校活動照常上課（行事曆判讀規則/);
  // 使用者在設定關掉「活動照常上課」：才逐筆待確認
  data.settings.calRules = { ...(data.settings.calRules ?? {}), activity: false };
  const app = { data, ui: { ...freshUi(), imp: { ics: c }, impIcsAccept: [] } };
  const html = String(importDialog(app));
  const n = c.reviewItems.length;
  // 全站原則：兩項以上才有「全選」按鈕；只有一項時只寫已勾幾筆
  if (n >= 2) { assert.match(html, /data-action="ics-all" data-value="1"/); assert.match(html, new RegExp(`共 ${n} 筆`)); }
  else assert.match(html, new RegExp(`已勾 0／${n} 筆`));
  assert.match(html, /略過的項目（\d+）：不列為不上課/);
  assert.match(html, /另有 1 個事件不在學期起訖內/);
  app.ui.impIcsAccept = c.reviewItems.map((i) => i.source);
  // 全部勾了：兩項以上時按鈕變「全不選」（data-value 空字串＝全部取消）
  const all = String(importDialog(app));
  if (n >= 2) { assert.match(all, /data-action="ics-all" data-value="" aria-pressed="true"/); assert.match(all, />全不選<\/button>/); }
  else assert.match(all, new RegExp(`已勾 ${n}／${n} 筆`));
});

test('記住網址後：直接有下載連結和選檔按鈕，不必先展開', () => {
  const data = demoData();
  data.school.calendarUrl = 'school@group.calendar.google.com';
  const app = { data, ui: freshUi(), rev: 1 };
  const view = () => String(calendarView(app, classView(data, data.classes[0])));
  assert.match(view(), /data-action="gcal-open">[\s\S]*?更新線上行事曆/);
  app.ui.gcal = { url: data.school.calendarUrl, ...calendarLinks(data.school.calendarUrl) };
  const html = view();
  assert.match(html, /href="https:\/\/calendar\.google\.com\/calendar\/ical\/[^"]+basic\.ics"/);
  assert.match(html, /選剛下載的行事曆檔…<input type="file"[^>]*data-kind="ics"/);
  assert.match(html, /不能自己去下載資料夾找檔案/);
  assert.match(html, /第 1 步　下載行事曆檔/);
  assert.match(html, /第 2 步　選剛下載的檔/);
  assert.match(html, /class="ics-step wait"/);   // 下載前第 2 步不亮
  assert.match(html, /data-action="gcal-edit"/);
  app.ui.gcal.step = 2;
  assert.match(view(), /class="ics-step done"[\s\S]*已按下載/);
});

test('選檔視窗停在下載資料夾：不支援回 undefined、取消回 null', async () => {
  assert.equal(canStartInDownloads({}), false);
  assert.equal(await pickFromDownloads({}, {}), undefined);
  let asked;
  const win = { showOpenFilePicker: async (o) => { asked = o; return [{ getFile: async () => 'FILE' }]; } };
  assert.equal(await pickFromDownloads(win, { description: 'x', accept: { 'text/calendar': ['.ics'] } }), 'FILE');
  assert.equal(asked.startIn, 'downloads');
  assert.equal('id' in asked, false, '給 id 會停在上次的資料夾');
  const fail = (name) => ({ showOpenFilePicker: async () => { throw Object.assign(new Error(), { name }); } });
  assert.equal(await pickFromDownloads(fail('AbortError'), {}), null);
  assert.equal(await pickFromDownloads(fail('SecurityError'), {}), undefined);
});
