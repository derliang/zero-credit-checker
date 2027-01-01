// 同一週的週次直向合併、月份篩選、下載檔週界線（使用者 2027-01-01 定案 1b＋甲，DESIGN.md §53.4）。全部虛構資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { reportOptions } from '../app/report.js';
import { html } from '../app/ui.js';
import { studentView } from '../app/views/student.js';
import { classView } from '../app/model.js';
import { freshUi } from '../app/ui-state.js';
import { dayGrid, monthFilter, pickedMonth, semesterWeek } from '../app/views/daygrid.js';
import { frozenCells } from '../app/widetable.js';
import { readZip, buildSubjectReport, renderXlsx } from '../src/report/index.js';

const week = semesterWeek({ semester: { startDate: '2026-08-31' } });
const day = (date) => ({ date, list: [{ date, period: 2 }] });
const days = ['2026-10-08', '2026-10-07', '2026-10-02', '2026-10-01', '2026-09-30', '2026-09-23'].map(day);
const grid = (opt = {}) => String(dayGrid({ days, week, cell: () => ({ text: '曠', counted: true }), ...opt }));
const weekCells = (out) => [...out.matchAll(/<td class="num week-cell" rowspan="(\d+)"><b>(\d*)<\/b>(?:<small>([^<]*)<\/small>)?<\/td>/g)].map((m) => [Number(m[1]), m[2], m[3] ?? '']);

test('同一週只寫一次週次，合併列數＝那一週的天數', () => {
  const out = grid();
  assert.deepEqual(weekCells(out), [[2, '6', ''], [3, '5', ''], [1, '4', '']]);
  assert.equal(out.match(/<tbody class="week-group">/g).length, 3);
  assert.equal(out.match(/<td class="day-date">/g).length, 6, '一天仍是一列');
});

test('展開的明細列算進合併列數；欄數不含週次欄', () => {
  const out = grid({ after: (d, cols) => (d.date === '2026-10-07' ? html`<tr class="day-detail"><td colspan="${cols}">明細</td></tr>` : '') });
  assert.deepEqual(weekCells(out).map((c) => c[0]), [3, 3, 1]);
  assert.match(out, /<td colspan="12">明細<\/td>/);
});

test('沒有週次（沒設開學日）不合併', () => {
  assert.deepEqual(weekCells(grid({ week: () => '' })).map((c) => c[0]), [1, 1, 1, 1, 1, 1]);
});

test('月份篩選：只列那個月；同一週跨月時週次格寫另外幾天在哪個月', () => {
  const out = grid({ month: '2026-10' });
  assert.deepEqual(weekCells(out), [[2, '6', ''], [2, '5', '另 1 天在 9 月']]);
  assert.doesNotMatch(out, /9\/30|9\/23/);
  assert.deepEqual(weekCells(grid({ month: '2026-09' })), [[1, '5', '另 2 天在 10 月'], [1, '4', '']]);
});

test('月份選項：超過一個月才出現；清單裡沒有的月份當全部', () => {
  const out = String(monthFilter(days, 'absMonth', '2026-10'));
  assert.deepEqual([...out.matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]), ['全部', '10 月', '9 月']);
  assert.match(out, /value="2026-10" data-action="ui-input" data-key="absMonth" checked/);
  assert.equal(String(monthFilter([day('2026-09-23')], 'absMonth', '')), '');
  assert.equal(pickedMonth(days, '2026-10'), '2026-10');
  assert.equal(pickedMonth(days, '2026-11'), '');
});

test('凍結欄照欄位位置算：合併格蓋住的列，第一格是日期（第 2 欄），不能多凍一欄', () => {
  const c = (name, rowSpan = 1, colSpan = 1) => ({ name, rowSpan, colSpan });
  const rows = [
    { cells: [c('週次欄名'), c('日期欄名'), c('0')] },
    { cells: [c('週次', 3), c('日期1'), c('節1')] },
    { cells: [c('日期2'), c('節2')] },
    { cells: [c('明細', 1, 12)] },
    { cells: [c('週次B'), c('日期3'), c('節3')] },
  ];
  assert.deepEqual(frozenCells(rows, 2).map(([x, last]) => `${x.name}${last ? '*' : ''}`),
    ['週次欄名', '日期欄名*', '週次', '日期1*', '日期2*', '明細', '週次B', '日期3*']);
});

test('Excel：缺席明細、每節明細每格保留週次，換週那一列上框畫粗線，不合併週次儲存格', () => {
  const data = demoData();
  const cls = data.classes[0];
  const result = compute(data, cls, 'week-merge');
  const studentId = result.students.find((s) => s.student.name === '林一帆').student.id;
  const model = buildSubjectReport(result, { ...reportOptions(data, cls, studentId, '數學'), generatedAt: '2026-12-28T00:00:00.000Z' });
  const parts = readZip(renderXlsx(model));
  const text = (name) => new TextDecoder().decode(parts.get(name));
  assert.match(text('xl/styles.xml'), /<top style="medium">/);
  const total = Number(text('xl/styles.xml').match(/<cellXfs count="(\d+)">/)[1]);
  for (const [list, col, n] of [[model.sessions, 'B', 'sessions'], [model.absences, 'B', 'absences']]) {
    const changes = list.filter((x, i) => i && x.week !== list[i - 1].week).length;
    const sheets = [...parts.keys()].filter((k) => /worksheets\/sheet\d+\.xml$/.test(k)).map(text);
    const marked = sheets.map((xml) => [...xml.matchAll(new RegExp(`<c r="${col}\\d+" s="(\\d+)"`, 'g'))].filter((m) => Number(m[1]) >= total / 2).length);
    assert.ok(changes > 0, `${n} 的虛構資料要跨週`);
    assert.ok(marked.includes(changes), `${n}：粗線列數 ${marked.join('、')} 應含 ${changes}`);
    for (const xml of sheets) assert.doesNotMatch(xml, /<mergeCell ref="B([6-9]|\d\d+):B\d+"/);
  }
});

test('學生頁與缺曠檢核明細選了月份照樣畫得出來，列印時寫明只列哪個月', () => {
  const data = demoData();
  const cls = data.classes[0];
  const result = compute(data, cls, 'week-merge-page');
  const st = result.students.find((s) => s.student.name === '林一帆');
  const page = (ui) => String(studentView({ data, rev: 1, ui: { ...freshUi(), ...ui } }, classView(data, cls), result, st.student.id));
  const all = page({ stuTab: 'leave' });
  const months = [...all.matchAll(/name="absMonth" value="(\d{4}-\d\d)"/g)].map((m) => m[1]);
  assert.ok(months.length > 1, '虛構資料要跨月');
  const one = page({ stuTab: 'leave', absMonth: months[0] });
  assert.match(one, new RegExp(`只列 ${Number(months[0].slice(5))} 月的紀錄，共 \\d+ 筆（全部 \\d+ 筆）`));
  assert.match(one, /<div class="print-only">/);
});
