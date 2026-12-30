// Issue #255：匯入新版課表前，列出和前一版不同的格子與受影響的調課（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyData } from '../app/model.js';
import { applyTimetableImport } from '../app/school.js';
import { diffCells, diffTimetableImport, diffTimetableFiles } from '../app/ttdiff.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const KEY = '高一甲';
const c = (subject, teacher = '陳虛構') => ({ subject, teacher });
const base = () => ({ 1: { 1: c('國語文'), 2: c('數學') }, 2: { 3: c('英語文'), 4: { odd: c('地科'), even: c('生物') } } });

/** 一份只有一班的課表；date＝備註寫的生效日 */
const tt = (cells, { date = null, file = '虛構課表.docx', readIssues = null } = {}) => ({
  fileName: file, academicYear: 115, term: 1,
  classes: [{
    classKey: KEY, className: '高一甲班', grade: 1, homeroomTeacher: '王小明',
    version: {
      id: 'x', label: '高一甲班', cells, startDate: date ?? SEM.startDate, endDate: SEM.endDate,
      startsFromRemark: !!date, endsAtSemesterEnd: true, ...(readIssues ? { readIssues } : {}),
    },
  }],
});

function setup(moves = []) {
  const data = emptyData();
  data.semester = { ...data.semester, ...SEM };
  applyTimetableImport(data, tt(base()), [KEY], { semester: SEM });
  data.school.classes[KEY].moves = moves;
  return data;
}
const move = (id, from, to, subject = '數學') => ({
  id, subject, from: { date: from[0], period: from[1] }, to: { date: to[0], period: to[1] },
});
const next = (mutate, options = {}) => { const cells = base(); mutate(cells); return tt(cells, { date: '2026-10-05', file: '虛構課表(1005).docx', ...options }); };

test('#255 只改一格：列出那一格，不多不少', () => {
  const [d] = diffTimetableImport(setup(), next((x) => { x[1][2] = c('歷史', '林虛構'); }), SEM);
  assert.equal(d.at, '2026-10-05');
  assert.equal(d.until, null);
  assert.deepEqual(d.changes, [{ weekday: 1, period: '2', before: c('數學'), after: c('歷史', '林虛構'), teacherOnly: false, unread: false }]);
});

test('#255 內容相同的檔重匯＝已經匯入過，不列；新發布日內容沒改＝列出該班但沒有改動', () => {
  const data = setup();
  assert.deepEqual(diffTimetableImport(data, tt(base()), SEM), []);
  const [d] = diffTimetableImport(data, next(() => {}), SEM);
  assert.deepEqual([d.changes, d.moves], [[], []]);
});

test('#255 只換老師、多一格、少一格', () => {
  const [d] = diffTimetableImport(setup(), next((x) => { x[1][1] = c('國語文', '新虛構'); delete x[2][3]; x[3] = { 5: c('美術') }; }), SEM);
  assert.deepEqual(d.changes.map((i) => [i.weekday, i.period, i.teacherOnly, i.before?.subject ?? null, i.after?.subject ?? null]), [
    [1, '1', true, '國語文', '國語文'],
    [2, '3', false, '英語文', null],
    [3, '5', false, null, '美術'],
  ]);
});

test('#255 新檔沒讀到的格子標成 unread，不當成改成沒課', () => {
  const issues = [{ code: 'timetable_row_width', period: '2', message: 'x' }];
  const [d] = diffTimetableImport(setup(), next((x) => { delete x[1][2]; }, { readIssues: issues }), SEM);
  assert.deepEqual(d.changes.map((i) => [i.period, i.unread]), [['2', true]]);
});

test('#255 只列生效日之後、落在改動格子上的調課；原訂與改訂都算', () => {
  const data = setup([
    move('before', ['2026-09-28', '2'], ['2026-09-29', '6']),   // 生效日前
    move('from', ['2026-10-12', '2'], ['2026-10-13', '6']),     // 原訂落在週一第2節
    move('to', ['2026-10-14', '1'], ['2026-10-19', '2']),       // 改訂落在週一第2節
    move('other', ['2026-10-12', '1'], ['2026-10-13', '7']),    // 沒改到的格子
    { ...move('off', ['2026-10-26', '2'], ['2026-10-27', '6']), cancelled: true },
    { ...move('wait', ['2026-11-02', '2'], ['2026-11-03', '6']), pending: true },
  ]);
  const [d] = diffTimetableImport(data, next((x) => { x[1][2] = c('歷史'); }), SEM);
  assert.deepEqual(d.moves.map((m) => [m.move.id, m.sides]), [['from', ['from']], ['to', ['to']], ['wait', ['from']]]);
});

test('#255 單雙週只有一邊改：只列落在那一種週的調課', () => {
  // 開學週是第 1 週（單週）；週二第4節只改雙週
  const data = setup([
    move('odd', ['2026-10-13', '4'], ['2026-10-14', '6'], '地科'),    // 第 7 週
    move('even', ['2026-10-06', '4'], ['2026-10-07', '6'], '生物'),   // 第 6 週
  ]);
  const [d] = diffTimetableImport(data, next((x) => { x[2][4] = { odd: c('地科'), even: c('化學') }; }), SEM);
  assert.equal(d.changes.length, 1);
  assert.deepEqual(d.moves.map((m) => m.move.id), ['even']);
});

test('#255 補課日照它要上的星期比', () => {
  const data = setup([move('makeup', ['2026-10-17', '2'], ['2026-10-20', '6'])]);
  data.school.calendar = { ...data.school.calendar, dayMarks: [{ type: 'makeup', date: '2026-10-17', followWeekday: 1 }] };
  const [d] = diffTimetableImport(data, next((x) => { x[1][2] = c('歷史'); }), SEM);
  assert.deepEqual(d.moves.map((m) => m.move.id), ['makeup']);
});

test('#255 後面還有更新的版本時，只算到它生效前一天', () => {
  const data = setup([move('in', ['2026-10-12', '2'], ['2026-10-13', '6']), move('after', ['2026-11-09', '2'], ['2026-11-10', '6'])]);
  applyTimetableImport(data, tt(base(), { date: '2026-11-02', file: '虛構課表(1102).docx' }), [KEY], { semester: SEM });
  const [d] = diffTimetableImport(data, next((x) => { x[1][2] = c('歷史'); }), SEM);
  assert.equal(d.until, '2026-11-02');
  assert.deepEqual(d.moves.map((m) => m.move.id), ['in']);
});

test('#255 多份課表：後面那份和前面套完的比；不改原資料', () => {
  const data = setup();
  const snapshot = JSON.stringify(data);
  const second = next((x) => { x[1][2] = c('歷史'); });
  const third = next((x) => { x[1][2] = c('歷史'); x[1][1] = c('公民'); }, { date: '2026-11-02', file: '虛構課表(1102).docx' });
  const out = diffTimetableFiles(data, [{ tt: third, from: '' }, { tt: second, from: '' }], [KEY], { semester: SEM });
  assert.deepEqual(out.map((f) => f[0].changes.map((i) => i.period)), [['1'], ['2']]);
  assert.equal(JSON.stringify(data), snapshot);
});

test('#255 diffCells：空課表格與沒有這格視為相同', () => {
  assert.deepEqual(diffCells({ 1: { 1: null, 2: { odd: null, even: null } } }, {}), []);
});
