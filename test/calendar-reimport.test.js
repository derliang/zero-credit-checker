// 匯入沒有開學日／休業式的行事曆：沿用已設定的學期判讀，套用前講清楚會移除幾筆（Issue #100）。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { importCalendar } from '../src/import/calendar.js';
import { demoData } from '../app/demo.js';
import { applyCalendarImport, calendarImportChanges } from '../app/school.js';
import { listEntries } from '../app/calendar-list.js';
import { importDialog } from '../app/views/importview.js';
import { freshUi } from '../app/ui.js';

const event = (uid, start, end, summary) => ['BEGIN:VEVENT', `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, `SUMMARY:${summary}`, `UID:${uid}`, 'END:VEVENT'];
const ics = (...events) => ['BEGIN:VCALENDAR', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const NO_TERM = ics(event('w1', '20260913', '20260914', '虛構週日放假'), event('w2', '20261115', '20261117', '虛構運動會'));
const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const dialog = (data, cal) => String(importDialog({ data, ui: { ...freshUi(), imp: { ics: cal }, impIcsAccept: [] } }));

test('沒有開學日與休業式：沿用已設定的學期判讀事件', () => {
  const cal = importCalendar(NO_TERM, { fallbackSemester: SEM });
  assert.equal(cal.semesterSource, 'existing');
  assert.equal(cal.items.length, 2);
  assert.ok(!cal.warnings.some((w) => w.code === 'calendar_no_semester'));
});

test('檔案自己有開學日與休業式時，照檔案的學期', () => {
  const text = ics(event('s', '20270210', '20270211', '開學日'), event('e', '20270630', '20270701', '休業式'));
  const cal = importCalendar(text, { fallbackSemester: SEM, referenceDate: '2027-03-01' });
  assert.equal(cal.semesterSource, 'calendar');
  assert.equal(cal.semester.startDate, '2027-02-10');
});

test('套用前列出會移除幾筆，和實際套用的結果一致', () => {
  const data = demoData();
  const before = listEntries(data).length;
  const cal = importCalendar(NO_TERM, { fallbackSemester: SEM });
  const { removed } = calendarImportChanges(data, cal);
  assert.equal(removed.length, before, '範例的匯入標記都不在新檔裡');
  assert.equal(listEntries(data).length, before, '預覽不改資料');
  const body = dialog(data, cal);
  assert.ok(body.includes(`會移除原有的 ${before} 筆行事曆標記`));
  assert.ok(body.includes('教師節'));
  assert.ok(body.includes('沿用已設定的學期'));
  assert.ok(body.includes(`、移除 ${before} 筆</button>`));
  applyCalendarImport(data, cal, { ...SEM });
  assert.equal(listEntries(data).filter((e) => !e.pending && e.source.startsWith('ics:範例')).length, 0);
});

test('手動新增的不算移除；重匯同樣內容不移除任何一筆', () => {
  const data = demoData();
  data.school.calendar = { dayMarks: [{ date: '2026-10-01', type: 'holiday', label: '手動放假', source: 'manual:x', manual: true }], periodMarks: [] };
  const cal = importCalendar(NO_TERM, { fallbackSemester: SEM });
  assert.equal(calendarImportChanges(data, cal).removed.length, 0);
  applyCalendarImport(data, cal, { ...SEM });
  assert.equal(calendarImportChanges(data, cal).removed.length, 0);
  assert.ok(dialog(data, cal).includes('不會移除任何原有的行事曆標記'));
});

test('沒有學期可沿用：不能套用，原有標記不動', () => {
  const data = demoData();
  data.semester = { startDate: '', endDate: '', label: '' };
  const cal = importCalendar(NO_TERM, {});
  const body = dialog(data, cal);
  assert.ok(body.includes('目前不能套用'));
  assert.match(body, /data-action="ics-apply" disabled/);
});
