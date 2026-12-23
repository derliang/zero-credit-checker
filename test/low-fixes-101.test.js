// v1.0.1 五項低嚴重度修正（Issue #91）。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { importCalendar } from '../src/import/calendar.js';
import { demoData } from '../app/demo.js';
import { applyCalendarImport, calendarImportChanges, rememberedAccepts } from '../app/school.js';
import { listEntries } from '../app/calendar-list.js';
import { importDialog } from '../app/views/importview.js';
import { fixTarget } from '../app/views/fixlink.js';
import { movesView } from '../app/views/moves.js';
import { classView, compute } from '../app/model.js';
import { studentView } from '../app/views/student.js';
import { confidenceText } from '../src/report/model.js';
import { freshUi } from '../app/ui.js';
import { computeClass } from '../src/index.js';
import { buildSubjectReport, renderXlsx, readZip } from '../src/report/index.js';
import { demoInput, demoOptions } from '../examples/demo-input.js';

const event = (uid, start, end, summary) => ['BEGIN:VEVENT', `DTSTART;VALUE=DATE:${start}`, `DTEND;VALUE=DATE:${end}`, `SUMMARY:${summary}`, `UID:${uid}`, 'END:VEVENT'];
const ics = (...events) => ['BEGIN:VCALENDAR', ...events.flat(), 'END:VCALENDAR'].join('\r\n');
const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const emptyCalendar = () => { const d = demoData(); d.school.calendar = { dayMarks: [], periodMarks: [] }; return d; };
const dialog = (data, cal, ui = {}) => String(importDialog({ data, ui: { ...freshUi(), imp: { ics: cal }, impIcsAccept: [], ...ui } }));
const OUTING = ics(event('o1', '20261102', '20261103', '虛構戶外教學'));

test('移除筆數不含從未採用的待確認項目', () => {
  const data = emptyCalendar();
  applyCalendarImport(data, importCalendar(OUTING, { fallbackSemester: SEM }), { ...SEM });
  assert.ok(data.school.calendar.pending.length, '前提：有一筆待確認');
  const next = importCalendar(ics(event('x', '20261201', '20261202', '虛構週會')), { fallbackSemester: SEM });
  assert.deepEqual(calendarImportChanges(data, next).removed, []);
  assert.ok(dialog(data, next).includes('不會移除任何原有的行事曆標記'));
});

test('移除清單超過 8 筆可以展開看全部', () => {
  const data = emptyCalendar();
  const many = Array.from({ length: 14 }, (_, i) => event(`h${i}`, `202611${String(i + 2).padStart(2, '0')}`, `202611${String(i + 3).padStart(2, '0')}`, `虛構放假${i}`));
  applyCalendarImport(data, importCalendar(ics(...many), { fallbackSemester: SEM }), { ...SEM });
  const next = importCalendar(ics(event('x', '20261201', '20261202', '虛構週會')), { fallbackSemester: SEM });
  const n = calendarImportChanges(data, next).removed.length;
  assert.ok(n > 8);
  const short = dialog(data, next);
  assert.ok(short.includes(`看全部 ${n} 筆`) && !short.includes('虛構放假11'));
  assert.ok(dialog(data, next, { impIcsAllRemoved: true }).includes('虛構放假11'));
});

test('匯入框勾選採用的項目，下次重匯預先勾選，套用後仍採用', () => {
  const data = emptyCalendar();
  const first = importCalendar(OUTING, { fallbackSemester: SEM });
  assert.deepEqual(rememberedAccepts(data, first), [], '第一次沒有可記的');
  const src = first.reviewItems[0].source;
  applyCalendarImport(data, first, { ...SEM, acceptedSources: [src] });
  const again = importCalendar(OUTING, { fallbackSemester: SEM });
  const remembered = rememberedAccepts(data, again);
  assert.deepEqual(remembered, [src]);
  const body = dialog(data, again, { impIcsAccept: remembered });
  assert.match(body, /data-action="ics-accept"[^>]*checked/);
  assert.ok(!body.includes('會改成待確認'));
  applyCalendarImport(data, again, { ...SEM, acceptedSources: remembered });
  assert.ok(listEntries(data).some((e) => e.source === src && !e.pending));
});

test('前往處理連結帶上是哪一筆', () => {
  const a = fixTarget({ code: 'absence_on_conflict', date: '2026-10-05', period: 3 }, { studentId: 's1' });
  assert.ok(a.href.includes('at=2026-10-05_3'));
  assert.ok(fixTarget({ code: 'move_from_empty', moveId: 'm8' }).href.includes('move=m8'));
  assert.ok(fixTarget({ code: 'move_duplicate_from', moveIds: ['m1', 'm2'] }).href.includes('move=m1%2Cm2'));
  assert.ok(fixTarget({ code: 'moves' }).href.includes('move=pending'));
});

test('調課單與請假紀錄標出指到的那一筆', () => {
  const data = demoData();
  const cls = classView(data, data.classes[0]);
  const app = { data, ui: { ...freshUi(), moveAt: ['m1'] } };
  const moves = String(movesView(app, cls, null));
  assert.equal(moves.split('class="row-focus"').length - 1, 1);
  assert.ok(moves.includes('前往的這一筆'));
  const result = compute(data, data.classes[0], 0);
  const st = result.students.find((s) => s.absences.length);
  const a = st.absences[0];
  const ui = { ...freshUi(), stuTab: 'leave', stuAt: `${a.date}_${a.period}` };
  const html = String(studentView({ data, ui }, cls, result, st.student.id));
  assert.equal(html.split('class="row-focus"').length - 1, 1);
});

test('信心度寫中文', () => {
  assert.deepEqual(['high', 'low', ''].map(confidenceText), ['高', '低', '']);
});

test('單科 Excel：信心度寫中文、調課單縮寫、編號是流水號', () => {
  const input = { ...demoInput };
  const result = computeClass(input);
  const model = buildSubjectReport(result, { studentId: 'st01', subject: '數學', input, generatedAt: '2026-12-22T02:30:00Z', ...demoOptions });
  model.moves = [{ id: '高一甲#3@2026-10-08-1', sheetId: '高一甲#3@2026-10-08', sheetShort: '10/08 發第3張', subjectOnSheet: '數', role: '本科', from: 'a', to: 'b', status: 'applied', statusLabel: '已套用', note: '' }];
  model.calendar = [{ dateText: 'd', type: '放假', label: '虛構', scope: '整天', source: '虛構', confidence: 'low', narrow: '扣除' }];
  const files = readZip(renderXlsx(model));
  const xml = [...files].filter(([n]) => n.startsWith('xl/')).map(([, d]) => new TextDecoder().decode(d)).join('');
  assert.ok(xml.includes('10/08 發第3張') && !xml.includes('高一甲#3@'));
  assert.ok(xml.includes('>低<') && !xml.includes('>low<'));
});
