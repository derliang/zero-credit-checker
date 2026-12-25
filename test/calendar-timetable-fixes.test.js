// 行事曆與課表的邊界情況：行政事件、改學期日期、已設定學期優先、自訂結束日、打錯年份的結束日（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importCalendar, assembleVersions } from '../src/import/index.js';
import { emptyData, compute } from '../app/model.js';
import { demoData } from '../app/demo.js';
import { applyCalendarImport, applyTimetableImport } from '../app/school.js';
import { checkValues } from '../app/calendar-list.js';

const ev = (uid, from, to, title) => ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART;VALUE=DATE:${from}`, `DTEND;VALUE=DATE:${to}`, `SUMMARY:${title}`, 'END:VEVENT'].join('\r\n');
const ics = (...list) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...list, 'END:VCALENDAR'].join('\r\n');
const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const judge = (title) => { const [i] = importCalendar(ics(ev('a', '20261014', '20261015', title)), { semester: SEM }).items; return [i.decision, i.accepted]; };

test('行政作業的標題不自動當成考試或放假；真正的考試與假日照舊', () => {
  for (const t of ['期中考命題截止', '第一次段考成績公布', '期末考試題送印', '模擬考報名截止', '補假提醒', '期中考監考會議']) {
    assert.equal(judge(t)[1], false, t);
  }
  assert.deepEqual(judge('期中考'), ['exam', true]);
  assert.deepEqual(judge('高三第一次模擬考'), ['mock', true]);
  assert.deepEqual(judge('國慶日補假'), ['holiday', true]);
  assert.deepEqual(judge('教師節放假'), ['holiday', true]);
  assert.deepEqual(judge('颱風停課'), ['typhoon', true]);
});

const TWO_TERMS = ics(ev('s1', '20260831', '20260901', '開學日'), ev('e1', '20270120', '20270121', '休業式'), ev('h1', '20261010', '20261012', '國慶日放假'), ev('h1b', '20261009', '20261010', '國慶日補假'),
  ev('s2', '20270210', '20270211', '開學日'), ev('e2', '20270630', '20270701', '休業式'), ev('h2', '20270405', '20270406', '清明節'));

test('套用時改了學期起訖：標記跟著換成新學期的', () => {
  const cal = importCalendar(TWO_TERMS, { referenceDate: '2026-10-01' });
  assert.equal(cal.semester.startDate, '2026-08-31');
  const d = emptyData();
  applyCalendarImport(d, cal, { startDate: '2027-02-10', endDate: '2027-06-30' });
  assert.equal(d.semester.startDate, '2027-02-10');
  assert.deepEqual(d.school.calendar.dayMarks.filter((m) => m.type === 'holiday').map((m) => m.date), ['2027-04-05']);
});

test('已設定學期：檔案含好幾個學期時用已設定的，不依今天挑；日期不同時提醒', () => {
  const cal = importCalendar(TWO_TERMS, { fallbackSemester: { startDate: '2026-08-31', endDate: '2027-01-19' }, referenceDate: '2027-03-01' });
  assert.deepEqual([cal.semester.startDate, cal.semester.endDate], ['2026-08-31', '2027-01-19']);
  assert.ok(cal.warnings.some((w) => w.code === 'calendar_semester_differs'));
});

const A = { 1: { 1: { subject: '數學' } } };
const B = { 1: { 1: { subject: '物理' } } };
const tt = (startDate, cells) => ({ fileName: 'x.docx', classes: [{ classKey: '高三甲', className: '高三甲班', grade: 3, warnings: [], version: { startDate, endDate: SEM.endDate, startsFromRemark: !!startDate, endsAtSemesterEnd: true, cells } }] });
const ends = (d) => d.school.classes['高三甲'].timetableVersions.map((v) => [v.startDate, v.endDate]);

test('課表結束日：備註寫明的、手動改過的都不會被下次匯入改成學期末', () => {
  const d = emptyData();
  const first = tt(null, A);
  Object.assign(first.classes[0].version, { endDate: '2026-12-31', endsAtSemesterEnd: false });
  applyTimetableImport(d, first, [], { semester: SEM });
  assert.deepEqual(ends(d), [['2026-08-31', '2026-12-31']]);
  applyTimetableImport(d, tt(null, A), [], { semester: SEM });
  assert.deepEqual(ends(d), [['2026-08-31', '2026-12-31']]);
  const d2 = emptyData();
  applyTimetableImport(d2, tt(null, A), [], { semester: SEM });
  assert.deepEqual(ends(d2), [['2026-08-31', '2027-01-20']]);
  d2.school.classes['高三甲'].timetableVersions[0].endDate = '2026-12-31';   // 舊存檔沒有標記，仍認得出來
  applyTimetableImport(d2, tt(null, A), [], { semester: SEM });
  assert.deepEqual(ends(d2), [['2026-08-31', '2026-12-31']]);
  applyTimetableImport(d2, tt('2026-11-23', B), [], { semester: SEM });
  assert.deepEqual(ends(d2), [['2026-08-31', '2026-11-22'], ['2026-11-23', '2027-01-20']]);
});

test('課表版本：後面一版內容改回相同而併掉時，結束日延到後面那一版', () => {
  const { versions } = assembleVersions([{ id: 'a', startDate: '2026-08-31', endDate: '2026-11-22', cells: A }, { id: 'b', startDate: '2026-11-23', cells: A }], SEM);
  assert.deepEqual(versions.map((v) => [v.id, v.endDate]), [['a', '2027-01-20']]);
});

test('結束日打錯成 9999 年：計算很快完成，結果和寫到學期末相同', () => {
  const demo = demoData();   // 同一份：範例的編號每次隨機產生
  const run = (endDate) => {
    const d = structuredClone(demo);
    d.classes[0].dayMarks = [{ date: '2027-01-11', endDate, type: 'holiday', label: '停課', source: 'manual' }];
    const t = performance.now();
    const r = compute(d, d.classes[0], endDate);
    return [JSON.stringify(r.students.map((s) => s.subjects)), performance.now() - t];
  };
  const [normal, base] = run(demo.semester.endDate);
  const [far, ms] = run('9999-12-31');
  assert.equal(far, normal);
  assert.ok(ms < base * 5 + 2000, `${Math.round(ms)} ms`);
});

test('新增項目：範圍超過一年、整段在學期外都擋下；學期沒設定時不擋', () => {
  const v = { date: '2026-10-09', endDate: '9999-10-09', type: 'holiday', periods: [] };
  assert.match(checkValues(v, SEM), /超過一年/);
  assert.match(checkValues({ ...v, date: '2025-10-09', endDate: '' }, SEM), /不在學期內/);
  assert.equal(checkValues({ ...v, date: '2025-10-09', endDate: '' }), null);
  assert.equal(checkValues({ ...v, date: '2027-01-18', endDate: '2027-02-05' }, SEM), null);
});
