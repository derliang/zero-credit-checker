// Issue #255：匯入預覽的「和前一版不同的地方」（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyData } from '../app/model.js';
import { applyTimetableImport } from '../app/school.js';
import { importDialog } from '../app/views/importview.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const c = (subject, teacher = '陳虛構') => ({ subject, teacher });
const CLASSES = ['高一甲', '高一乙', '高一丙'];
const base = () => ({ 1: { 1: c('國語文'), 2: c('數學') }, 2: { 4: { odd: c('地科'), even: c('生物') } } });

/** 三班的課表；edit[班] 改那一班的格子，issues[班] 是那一班的讀取問題 */
const tt = (edit = {}, { date = null, file = '虛構課表.docx', issues = {} } = {}) => ({
  fileName: file, academicYear: 115, term: 1, warnings: [], skipped: [],
  classes: CLASSES.map((key) => {
    const cells = base();
    edit[key]?.(cells);
    return {
      classKey: key, className: `${key}班`, grade: 1, homeroomTeacher: '王小明', warnings: [],
      version: {
        id: 'x', label: `${key}班`, cells, startDate: date ?? SEM.startDate, endDate: SEM.endDate,
        startsFromRemark: !!date, endsAtSemesterEnd: true, ...(issues[key] ? { readIssues: issues[key] } : {}),
      },
    };
  }),
});

function setup() {
  const data = emptyData();
  data.semester = { ...data.semester, ...SEM };
  applyTimetableImport(data, tt(), CLASSES, { semester: SEM });
  return data;
}
const render = (data, imp, ui = {}) => String(importDialog({ data, ui: { ...freshUi(), imp, ...ui } }));
const next = (edit, options = {}) => tt(edit, { date: '2026-10-05', file: '虛構課表(1005).docx', ...options });
const HEADING = '和前一版不同的地方';

test('#255 第一次匯入、內容相同的重匯：沒有這一段', () => {
  const empty = emptyData();
  empty.semester = { ...empty.semester, ...SEM };
  assert.ok(!render(empty, { tt: tt() }).includes(HEADING));
  const again = render(setup(), { tt: tt() });
  assert.ok(!again.includes(HEADING));
  assert.match(again, /已經匯入過/);
});

test('#255 逐班清單：只列改過的班，第一班展開；沒有改的班列一行', () => {
  const out = render(setup(), { tt: next({
    高一甲: (x) => { x[1][2] = c('歷史', '林虛構'); },
    高一乙: (x) => { x[1][1] = c('國語文', '張虛構'); delete x[1][2]; },
  }) });
  assert.match(out, /和前一版不同的地方/);
  assert.match(out, /data-diff="0\|高一甲" open>/);
  assert.match(out, /data-diff="0\|高一乙" >/);
  assert.ok(!out.includes('data-diff="0|高一丙"'));
  assert.match(out, /原本（版本 1）/);
  assert.match(out, /週一第 2 節<\/td><td class="l muted" data-label="原本">數學／陳虛構<\/td><td class="l" data-label="改成"><span class="strong">歷史／林虛構<\/span><\/td>/);
  assert.match(out, /國語文／張虛構<\/span> <span class="muted small">只換老師<\/span>/);
  assert.match(out, /<span class="strong">沒課<\/span>/);
  assert.match(out, /另 1 班內容和前一版相同：高一丙班。/);
  assert.ok(!out.includes('筆調課'), '沒有受影響的調課就不顯示');
});

test('#255 使用者開合過的班照舊', () => {
  const change = (x) => { x[1][2] = c('歷史'); };
  const out = render(setup(), { tt: next({ 高一甲: change, 高一乙: change }) }, { impDiffOpen: { '0|高一甲': false, '0|高一乙': true } });
  assert.match(out, /data-diff="0\|高一甲" >/);
  assert.match(out, /data-diff="0\|高一乙" open>/);
});

test('#255 受影響的調課列在同一班底下，待確認的標明', () => {
  const data = setup();
  const move = (id, from, to, extra = {}) => ({ id, subject: '數學', from: { date: from, period: '2' }, to: { date: to, period: '6' }, ...extra });
  data.school.classes.高一甲.moves = [move('a', '2026-10-12', '2026-10-13'), move('b', '2026-11-02', '2026-11-03', { pending: true })];
  const out = render(data, { tt: next({ 高一甲: (x) => { x[1][2] = c('歷史'); } }) });
  assert.match(out, /改了 1 格・2 筆調課受影響/);
  assert.match(out, /起用日之後有 2 筆調課落在改過的格子上/);
  assert.match(out, /10\/12（一） 第 2 節 → 10\/13（二） 第 6 節　數學・原訂的格子改了</);
  assert.match(out, /原訂的格子改了 <span class="pill warn">! 待確認<\/span>/);
  assert.match(out, /這裡不會改調課/);
});

test('#255 沒讀到的格子寫「這次沒讀到」；有讀到內容但沒讀對的照列內容', () => {
  const lost = render(setup(), { tt: next({ 高一甲: (x) => { delete x[1][2]; } }, { issues: { 高一甲: [{ code: 'timetable_row_width', period: '2', message: 'x' }] } }) });
  assert.match(lost, /data-label="改成"><span class="st-warn">! 這次沒讀到<\/span>/);
  const doubt = render(setup(), { tt: next({ 高一甲: (x) => { x[1][2] = c('歷史'); } }, { issues: { 高一甲: [{ code: 'cell_parity', period: '2', weekday: 1, message: 'x' }] } }) });
  assert.match(doubt, /<span class="strong">歷史／陳虛構<\/span> <span class="st-warn">! 這格沒讀對<\/span>/);
});

test('#255 整列看不出節次：那一節整列不見時寫「這次沒讀到」，不寫沒課', () => {
  const issues = { 高一甲: [{ code: 'timetable_row_unread', message: 'x' }] };
  const out = render(setup(), { tt: next({ 高一甲: (x) => { delete x[1][2]; x[1][1] = c('公民'); } }, { issues }) });
  assert.match(out, /週一第 2 節<\/td>.*?這次沒讀到/);
  assert.match(out, /<span class="strong">公民／陳虛構<\/span>/);
});

test('#255 單雙週的格子分兩行', () => {
  const out = render(setup(), { tt: next({ 高一甲: (x) => { x[2][4] = { odd: c('地科'), even: c('化學') }; } }) });
  assert.match(out, /單週 地科／陳虛構<br>雙週 化學／陳虛構/);
});

test('#255 多份課表：照檔案分段，後面那份的原本是前一份', () => {
  const second = next({ 高一甲: (x) => { x[1][2] = c('歷史'); } });
  const third = tt({ 高一甲: (x) => { x[1][2] = c('歷史'); x[1][1] = c('公民'); } }, { date: '2026-11-02', file: '虛構課表(1102).docx' });
  const out = render(setup(), { tts: [second, third] });
  assert.match(out, /<p class="strong">虛構課表\(1005\)\.docx<\/p>/);
  assert.match(out, /<p class="strong">虛構課表\(1102\)\.docx<\/p>/);
  assert.match(out, /原本（版本 1）[\s\S]*原本（前一份）/);
  assert.match(out, /data-diff="0\|高一甲" open>[\s\S]*data-diff="1\|高一甲" >/);
});
