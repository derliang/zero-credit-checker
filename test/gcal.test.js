// 第二輪第 8 條：公開 Google 日曆網址 → .ics 下載連結。用虛構的日曆 ID。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarLinks } from '../app/gcal.js';
import { calendarView } from '../app/views/calendar.js';
import { demoData } from './helpers/demo-fixture.js';
import { classView } from '../app/model.js';
import { freshUi } from '../app/ui.js';

const ID = 'example123@group.calendar.google.com';
const OUT = `https://calendar.google.com/calendar/ical/${encodeURIComponent(ID)}/public/basic.ics`;

test('分享、嵌入、iCal、日曆 ID 都轉得出下載連結', () => {
  for (const url of [
    ID,
    OUT,
    OUT.replace('https:', 'webcal:'),
    `https://calendar.google.com/calendar/embed?src=${encodeURIComponent(ID)}&ctz=Asia%2FTaipei`,
    `https://calendar.google.com/calendar/u/0?cid=${Buffer.from(ID).toString('base64').replace(/=+$/, '')}`,
    `<iframe src="https://calendar.google.com/calendar/embed?src=${encodeURIComponent(ID)}&amp;ctz=Asia%2FTaipei" style="border:0"></iframe>`,
  ]) assert.deepEqual(calendarLinks(url), { links: [OUT], secret: false }, url);
  const two = calendarLinks(`https://calendar.google.com/calendar/embed?src=${encodeURIComponent(ID)}&src=b%40group.calendar.google.com`);
  assert.equal(two.links.length, 2);
});

test('秘密網址可下載但標記出來；認不出的說明原因', () => {
  assert.equal(calendarLinks('https://calendar.google.com/calendar/ical/x%40group.calendar.google.com/private-abc/basic.ics').secret, true);
  for (const bad of ['', '行事曆', 'http://calendar.google.com/calendar/ical/x/public/basic.ics', 'https://example.com/page', 'https://calendar.app.google/abc']) {
    assert.ok(calendarLinks(bad).error, bad);
  }
});

test('行事曆頁有「新增線上行事曆」按鈕；轉換後出現下載與匯入兩步', () => {
  const data = demoData();
  const app = { data, ui: freshUi(), rev: 1 };
  const page = () => String(calendarView(app, classView(data, data.classes[0])));
  assert.match(page(), /data-action="gcal-open"/);
  app.ui.gcal = { url: ID, ...calendarLinks(ID) };
  const open = page();
  assert.match(open, /匯入學校行事曆（兩步驟）/);
  assert.match(open, /下載 \.ics/);
  assert.match(open, /data-kind="ics"/);
});
