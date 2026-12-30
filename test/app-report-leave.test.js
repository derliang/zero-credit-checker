// 介面：缺課明細表下載與請假紀錄批次貼上（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { subjectReport, bundleReports } from '../app/report.js';
import { parseLeavePaste, toAbsences, parseDate, parsePeriods, findStudent, splitRows } from '../app/leavepaste.js';
import { readZip } from '../src/report/index.js';
import { daySlots } from '../src/index.js';

const setup = () => {
  const d = demoData();
  const cls = d.classes[0];
  const r = compute(d, cls, 1);
  return { d, cls, r };
};

test('單科缺課明細表：範例資料可產生 Word 與 Excel，且自我核對一致', () => {
  const { d, cls, r } = setup();
  const st = r.students[0];
  const sr = st.subjects.find((x) => x.verdict.noExclusion.status === 'all') ?? st.subjects[0];
  d.settings.schoolName = '虛構高中';
  d.settings.signers = '製表人、導師';
  const out = subjectReport(d, cls, r, st.student.id, sr.subject);
  assert.ok(out.model.checksOk);
  assert.equal(out.model.header.schoolName, '虛構高中');
  assert.deepEqual(out.model.signers, ['製表人', '導師']);
  assert.match(out.docx.fileName, /\.docx$/);
  assert.match(out.xlsx.fileName, /\.xlsx$/);
  assert.ok(readZip(out.docx.bytes).has('word/document.xml'));
});

test('打包下載：全班已達 1/3 的科目都能輸出', () => {
  const { d, cls } = setup();
  d.settings.modeRules.broad = ['holiday', 'typhoon', 'opening', 'exam', 'activity'];   // 多勾兩類，示範資料才有兩科已達，測得到打包多份
  const r = compute(d, cls, 'bundle');
  const items = [];
  for (const st of r.students) for (const sr of st.subjects) {
    if (sr.verdict.noExclusion.status === 'reached') items.push({ studentId: st.student.id, subject: sr.subject });
  }
  assert.ok(items.length >= 2);
  const out = bundleReports(d, cls, r, items);
  assert.equal(out.failed.length, 0);
  assert.equal(out.count, items.length);
  assert.equal(readZip(out.file.bytes).size, items.length * 2);
});

test('請假貼上：日期、節次、學生的各種寫法', () => {
  const sem = { startDate: '2026-08-31', endDate: '2027-01-20' };
  assert.equal(parseDate('11/3', sem), '2026-11-03');
  assert.equal(parseDate('1/5', sem), '2027-01-05');
  assert.equal(parseDate('115/11/3', sem), '2026-11-03');
  assert.equal(parseDate('2026-11-03', sem), '2026-11-03');
  assert.equal(parseDate('2026/2/30', sem), null);
  assert.deepEqual(parsePeriods('3-5'), [3, 4, 5]);
  assert.deepEqual(parsePeriods('第2節、第4節'), [2, 4]);
  assert.deepEqual(parsePeriods('3~4'), [3, 4]);
  assert.equal(parsePeriods('全天'), 'full');
  assert.equal(parsePeriods('a'), null);
  const ss = [{ id: 'a', seat: 1, studentNo: '9001', name: '甲' }, { id: 'b', seat: 2, studentNo: '9002', name: '乙' }];
  assert.equal(findStudent(ss, '2').student.id, 'b');
  assert.equal(findStudent(ss, '9001').student.id, 'a');
  assert.equal(findStudent(ss, '乙').student.id, 'b');
  assert.ok(findStudent(ss, '丙').error);
});

test('請假貼上（#48）：逗號＋空白、全形逗號、空白、Tab 分隔都切得對', () => {
  const want = [['1', '2026/9/1', '3', '曠']];
  for (const line of ['1, 2026/9/1, 3, 曠', '1,2026/9/1,3,曠', '1 ，2026/9/1 ， 3，曠', '1  2026/9/1   3 曠', '1\t2026/9/1\t3\t曠']) {
    assert.deepEqual(splitRows(line), want, line);
  }
  const pv = parseLeavePaste('1, 2026/9/1, 3, 曠', { students: [{ id: 's1', seat: 1, name: '虛構甲' }], semester: { startDate: '2026-08-31', endDate: '2027-01-20' } });
  assert.equal(pv.rows.length, 1);
  assert.ok(pv.rows.every((x) => x.level !== 'error' && !/找不到學生|看不懂/.test(x.message ?? '')), JSON.stringify(pv.rows));
});

test('請假貼上：逐節展開、標出錯誤與重複、全天依課表展開', () => {
  const { d, cls, r } = setup();
  const st = cls.students[2];
  const date = '2026-11-03';
  const slots = daySlots(r.schedule, date);
  const first = slots.find((s) => s.period >= 1 && s.period <= 7);
  cls.absences = [...cls.absences, { id: 'x', studentId: st.id, date, period: first.period, type: 'personal' }];
  const text = [
    '座號\t日期\t節次\t假別\t備註',
    `${st.seat}\t11/3\t1-7\t事假\t重大變故`,
    `${st.name}\t11/4\t全天\t曠課`,
    '不存在的人\t11/3\t2\t事假',
    `${st.seat}\t11/3\t2\t不明假`, // 遲到 2026-12-11 起為合法假別（記錄不計入），改用無法辨識的字
    `${st.seat}\t2026-07-01\t2\t事假`,
  ].join('\n');
  const pv = parseLeavePaste(text, { students: cls.students, absences: cls.absences, semester: d.semester, slotsOf: (x) => daySlots(r.schedule, x) });
  assert.equal(pv.error, 3);
  assert.equal(pv.skip, 1); // 已登記的那一節
  const day1 = pv.rows.filter((x) => x.date === date && x.level !== 'error');
  assert.equal(day1.length, 7);
  // 備註寫重大變故只提醒，不自動標成可不計入（#238，使用者 2026-12-30）
  assert.ok(day1.every((x) => x.majorNote && !x.majorEvent && x.type === 'personal'));
  const full = pv.rows.filter((x) => x.date === '2026-11-04');
  const withClass = daySlots(r.schedule, '2026-11-04').filter((s) => s.period >= 1 && s.period <= 7).length;
  assert.equal(full.length, withClass);
  assert.ok(full.every((x) => x.subject && x.type === 'absent'));
  const abs = toAbsences(pv);
  assert.equal(abs.length, pv.ok + pv.warn);
  assert.ok(abs.every((a) => a.source === '批次貼上' && a.studentId === st.id));
});

test('打包下載：選擇版只含勾選項目，檔名標示選擇版', () => {
  const { d, cls, r } = setup();
  const items = [];
  for (const st of r.students) for (const sr of st.subjects) if (sr.verdict.noExclusion.status !== 'none') items.push({ studentId: st.student.id, subject: sr.subject });
  const out = bundleReports(d, cls, r, items.slice(0, 2), ['docx'], '缺課明細表_選擇版', ['conclusion', 'weekly']);
  assert.equal(out.failed.length, 0);
  const files = readZip(out.file.bytes);
  assert.equal(files.size, Math.min(2, items.length));
  for (const name of files.keys()) assert.match(name, /^缺課明細表\(選擇版\)_.*\.docx$/);
});
