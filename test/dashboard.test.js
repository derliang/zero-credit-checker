import { monthLines } from '../src/report/warning.js';
// 缺曠儀表板的計算：彙總、缺口、匯入區間、多存的兩項資料。只用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute, normalizeData } from '../app/model.js';
import { applyAttendanceImport, readAttendanceFile } from '../app/attendance.js';
import { applyMovesImport, applyCalendarImport } from '../app/school.js';
import { wrap, unwrap } from '../app/storage.js';
import { importCalendar } from '../src/import/index.js';
import { buildWarningSlip } from '../src/report/index.js';
import {
  dashboardData, tally, attentionList, searchStudents, uncoveredRuns, mergeIntervals, attendanceCoverage,
  findGaps, gapsInScope, calendarBasis, movesBasis,
} from '../app/dashboard.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';

const A = { cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆' };
function importAtt(d, dates, id) {
  const rows = dates.map((date) => attendanceRow({ ...A, date, cells: { 1: '曠' } }));
  const { imp, analysis } = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), `${id}.xls`);
  applyAttendanceImport(d, imp, analysis, { id, now: '2026-12-12T03:00:00Z' });
}

test('學生的缺課數字和預警單一致，兩種算法、是否排除重大變故都是', () => {
  const d = demoData();
  const r = compute(d, d.classes[0], 1);
  for (const mode of ['broad', 'loose']) {
    for (const variant of ['noExclusion', 'majorExcluded']) {
      const c = dashboardData(d, 1, { mode, variant }).classes.find((x) => x.id === d.classes[0].id);
      for (const row of c.students) {
        const slip = buildWarningSlip(r, { studentId: row.student.id, mode, variant });
        assert.deepEqual(row.model.subjects, slip.subjects, `${mode} ${variant} ${row.student.name}`);
        assert.equal(row.counted, slip.subjects.reduce((n, s) => n + s.counted, 0));
        // 科目照共用順序排，row.level 仍是最嚴重的那一科
        const worst = ['reached', 'near', 'remind', 'safe', 'no_sessions'].find((lv) => slip.subjects.some((s) => s.level === lv));
        assert.equal(row.level, worst ?? 'none');
      }
    }
  }
});

test('明細列出全部日期', () => {
  const rows = dashboardData(demoData(), 1).classes.flatMap((c) => c.students);
  for (const s of rows.filter((x) => x.model)) {
    assert.ok(s.model.detail.every((x) => x.dates === monthLines(x.items).map(([m, t]) => `${m} ${t}`).join('\n')));
    // 暫停判定的科目不列明細，但節數仍算進計入節數
    assert.equal(s.model.detail.reduce((n, x) => n + x.count, 0) + s.held.reduce((n, h) => n + h.counted, 0), s.counted);
  }
});

test('摘要格與需要注意的學生：只含 0 學分檢核對象，已達排在接近前面', () => {
  const data = dashboardData(demoData(), 1);
  const x = tally(data.classes);
  assert.equal(x.n, 14);
  assert.equal(x.noData, 0);
  const list = attentionList(data.classes);
  assert.equal(list.length, x.reached + x.near);
  assert.deepEqual(data.classes.map((c) => c.name), ['高一甲班', '高一乙班']);
  assert.ok(x.reached > 0);
  const firstNear = list.findIndex((s) => s.level === 'near');
  if (firstNear >= 0) assert.ok(list.slice(firstNear).every((s) => s.level === 'near'));
  assert.ok(!searchStudents(data.classes, '施明遠').length, '沒被檢核的學生不列');
  assert.equal(searchStudents(data.classes, '林一')[0].student.id, 's1');
});

test('沒有缺曠資料的班：不算進已達人數，列為缺口；學期沒設定時沒有資料', () => {
  const d = demoData();
  d.classes[1].absences = [];
  const data = dashboardData(d, 2);
  const b = data.classes.find((c) => c.id === d.classes[1].id);
  assert.equal(b.hasData, false);
  assert.equal(tally(data.classes).noData, 2);
  assert.ok(attentionList(data.classes).every((s) => s.classId !== b.id));
  assert.ok(findGaps(d, data.classes).some((g) => g.kind === 'danger' && g.text === '高一乙班：沒有任何缺曠資料'));
  d.semester.startDate = '';
  assert.equal(dashboardData(d, 3).ready, false);
});

test('上課日連續段與區間合併', () => {
  const days = ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-07'];
  assert.deepEqual(uncoveredRuns(days, (d) => d === '2026-09-02'), [{ from: '2026-09-01', to: '2026-09-01', days: 1 }, { from: '2026-09-03', to: '2026-09-07', days: 3 }]);
  assert.deepEqual(mergeIntervals([{ from: '2026-09-10', to: '2026-09-20' }, { from: '2026-09-01', to: '2026-09-09' }, { from: '2026-10-01', to: '2026-10-02' }]),
    [{ from: '2026-09-01', to: '2026-09-20' }, { from: '2026-10-01', to: '2026-10-02' }]);
});

test('缺曠匯入區間：兩份檔中間缺三個上課日以上列「中斷」', () => {
  const d = demoData();
  importAtt(d, ['2026-08-31', '2026-10-08'], 'att1');
  importAtt(d, ['2026-10-19', '2026-12-04'], 'att2');
  const cov = attendanceCoverage(d).get(d.classes[0].id);
  assert.deepEqual(cov.ranges, [{ from: '2026-08-31', to: '2026-10-08' }, { from: '2026-10-19', to: '2026-12-04' }]);
  const gaps = findGaps(d, dashboardData(d, 4).classes);
  // 10/9 是放假日，不算在缺的上課日裡
  assert.ok(gaps.some((g) => g.text === '高一甲班：缺曠 10/12～10/16 中斷（5 個上課日）'), gaps.map((g) => g.text).join('\n'));
  const jia = d.classes[0].id;
  assert.ok(gapsInScope(gaps, { classId: jia }).every((g) => !g.classId || g.classId === jia));
  assert.ok(gapsInScope(gaps, { grade: 2 }).every((g) => !g.classId));
});

test('課表版本沒涵蓋的上課日列缺口', () => {
  const d = demoData();
  d.school.classes['高一甲'].timetableVersions[0].startDate = '2026-09-14';
  const gaps = findGaps(d, dashboardData(d, 5).classes);
  assert.ok(gaps.some((g) => g.text === '高一甲班：8/31～9/11 沒有課表版本（10 個上課日）'), gaps.map((g) => g.text).join('\n'));
});

test('調課單未能套用的筆會存下來；舊存檔沒有這一項時是未知，不是 0', () => {
  const d = demoData();
  const slot = (date, period) => ({ date, period });
  const preview = {
    sheets: [
      { id: 's1', classKey: '高一甲', className: '高一甲班', moves: [
        { id: 'ok', subject: '國', from: slot('2026-12-07', 1), to: slot('2026-12-08', 1) },
        { id: 'empty', subject: '數', from: slot('2026-12-07', 9), to: slot('2026-12-08', 9) },
      ] },
      { id: 's2', classKey: '高三丁', className: '高三丁班', moves: [{ id: 'nocls', subject: '英', from: slot('2026-12-07', 1), to: slot('2026-12-08', 2) }] },
    ],
    skipped: [{ tableIndex: 3, reason: '國中部班級' }, { tableIndex: 4, reason: '不是調課單表格' }],
  };
  const check = { results: [{ moveId: 'ok', accepted: true }, { moveId: 'empty', status: 'from_empty', message: '原訂節次課表上沒有課', accepted: false }] };
  applyMovesImport(d, preview, check, { fileName: '調課單-12月.docx' });
  const b = movesBasis(d);
  const f = b.files.find((x) => x.fileName === '調課單-12月.docx');
  assert.equal(f.unapplied, 2);
  assert.equal(f.unreadable, 1);
  assert.deepEqual(f.items.map((i) => [i.className, i.reason]), [['高一甲班', '原訂節次課表上沒有課'], ['高三丁班', '沒有這班的課表']]);
  assert.equal(b.unapplied, 2);
  assert.ok(findGaps(d, dashboardData(d, 6).classes).some((g) => g.text === '調課單：2 筆未能套用'));

  // 舊存檔：匯入紀錄沒有 unapplied
  d.school.sources = [{ kind: 'moves', fileName: '舊.docx', importedAt: '2026-10-01T00:00:00Z' }];
  const old = normalizeData(unwrap(JSON.stringify(wrap(d))).data);
  const ob = movesBasis(old);
  assert.equal(ob.files.find((x) => x.fileName === '舊.docx').unapplied, null);
  assert.equal(ob.unknownFiles, 1);
  assert.ok(!findGaps(old, dashboardData(old, 7).classes).some((g) => g.text.includes('未能套用')));
  assert.ok(dashboardData(old, 7).ready);
});

test('行事曆檔涵蓋日期會存下來；舊存檔沒有時是 null', () => {
  const d = demoData();
  assert.equal(calendarBasis(d).covers, null);
  const ev = (a, b, name, uid) => ['BEGIN:VEVENT', `DTSTART;VALUE=DATE:${a}`, `DTEND;VALUE=DATE:${b}`, `SUMMARY:${name}`, `UID:${uid}`, 'END:VEVENT'];
  const ics = ['BEGIN:VCALENDAR', ...ev('20260831', '20260901', '開學日', 'e1'), ...ev('20261224', '20261225', '休業式', 'e2'), 'END:VCALENDAR'].join('\r\n');
  const cal = importCalendar(ics, { semester: { startDate: '2026-08-31', endDate: '2027-01-20' } });
  assert.deepEqual(cal.coverage, { from: '2026-08-31', to: '2026-12-24' });
  applyCalendarImport(d, cal, { startDate: '2026-08-31', endDate: '2027-01-20', fileName: '行事曆.ics' });
  const b = calendarBasis(d);
  assert.deepEqual(b.covers, cal.coverage);
  assert.equal(b.fileName, '行事曆.ics');
  assert.ok(findGaps(d, dashboardData(d, 8).classes).some((g) => g.text.startsWith('行事曆：檔案只涵蓋 8/31～12/24')));
});

test('行事曆檔涵蓋日期只取學期內的部分（檔內有多年舊事件時）', () => {
  const d = demoData();
  const ev = (a, name, uid) => ['BEGIN:VEVENT', `DTSTART;VALUE=DATE:${a}`, `SUMMARY:${name}`, `UID:${uid}`, 'END:VEVENT'];
  const ics = ['BEGIN:VCALENDAR', ...ev('20140728', '舊事件', 'o1'), ...ev('20261224', '休業式', 'e2'), ...ev('20270516', '明年事件', 'n1'), 'END:VCALENDAR'].join('\r\n');
  const cal = importCalendar(ics, { semester: { startDate: '2026-08-31', endDate: '2027-01-20' } });
  applyCalendarImport(d, cal, { startDate: '2026-08-31', endDate: '2027-01-20', fileName: 'x.ics' });
  assert.deepEqual(calendarBasis(d).covers, { from: '2026-08-31', to: '2027-01-20' });
});

// ---------- #81：有科目暫停判定時，不可說成缺曠驗算不一致，也不可顯示 0 節 ----------
import { crossPanel } from '../app/views/crosspanel.js';
import { trackedClasses as tracked } from '../app/model.js';
import { freshUi } from '../app/ui.js';

/** 甲班有一科學分無法確定（只擋那一科） */
function withHeldSubject() {
  const d = demoData();
  const subject = compute(d, d.classes[0], 'h0').students[0].subjects[0].subject;
  d.classes[0].subjectSettings = { ...d.classes[0].subjectSettings, [subject]: { credits: 1.5 } };
  return { d, subject };
}

test('一科暫停判定：其他科照常顯示，缺曠節數不變，缺口寫科目與原因、導到課表', () => {
  const clean = dashboardData(demoData(), 'h1').classes.find((c) => c.name === '高一甲班');
  const { d } = withHeldSubject();
  const r = compute(d, d.classes[0], 'h2');
  const data = dashboardData(d, 'h2');
  const c = data.classes.find((x) => x.name === '高一甲班');
  const heldNames = [...new Set(r.students.flatMap((s) => s.subjects.filter((x) => x.hold?.length).map((x) => x.subject)))];
  assert.ok(heldNames.length > 0);
  assert.ok(c.students.every((s) => !s.pending), '不是驗算不一致');
  assert.equal(tally([c]).pending, 0);
  assert.equal(tally([c]).held, c.students.length);
  assert.equal(tally([c]).sum, tally([clean]).sum, '缺曠節數照常顯示');
  for (const s of c.students) {
    assert.ok(s.model.subjects.every((x) => !heldNames.includes(x.subject)), '暫停的科目不列判定');
    assert.deepEqual(s.held.map((h) => h.subject).sort(), [...heldNames].sort());
  }
  const gaps = findGaps(d, data.classes).filter((g) => g.classId === c.id);
  assert.ok(!gaps.some((g) => g.text.includes('驗算不一致')));
  const g = gaps.find((x) => x.text.includes('暫停判定'));
  assert.equal(g.action, 'timetable');
  assert.match(g.text, new RegExp(`影響 ${c.students.length} 位學生`));
});

test('暫停判定時，檢核結果的分布列不說成驗算不一致', () => {
  const { d } = withHeldSubject();
  const app = { data: d, rev: 'h3', ui: freshUi() };
  const all = String(crossPanel(app, tracked(d)));
  assert.match(all, /各年級|各班/);
  assert.ok(!all.includes('驗算不一致'));
  app.ui.dashQuery = d.classes[0].students[0].name;
  assert.match(String(crossPanel(app, tracked(d))), /href="#\/student\/[^"]+\?class=/);
});

test('整班暫停判定（沒有行事曆）：狀態不寫「沒有計入缺課」，提醒句不說「未達」', () => {
  const d = demoData();
  d.school.calendar = { dayMarks: [], periodMarks: [] };
  const c = dashboardData(d, 'h4').classes.find((x) => x.name === '高一甲班');
  assert.ok(c.students.every((s) => s.level === 'held'));
  assert.ok(tally([c]).sum > 0);
  assert.match(c.students[0].model.headline, /暫停判定/);
  assert.ok(!c.students[0].model.headline.includes('未達'));
  assert.ok(findGaps(d, [c]).some((g) => g.action === 'calendar' && g.text.includes('暫停判定')));
});
