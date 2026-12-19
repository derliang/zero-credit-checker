// Issue #70：匯入順序不可影響結果（課表、行事曆任一順序皆可）。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, timetableTable } from './helpers/docx-builder.js';
import { parseTimetableDocx } from '../src/import/index.js';
import { emptyData, timetableOf, compute } from '../app/model.js';
import { applyTimetableImport, applyCalendarImport, versionsByClass } from '../app/school.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const TITLE = (cls) => p(`一一五學年度第一學期領域課程表　${cls}　導師：王小明`);
const grid = (s) => ({ 1: { 1: s, 2: '國語文|陳二華' }, 2: { 1: '英語文|張三明' } });

/** 三份課表：開學版（無備註）、11/23 起、11/30 起；各含高三甲、高三乙兩班 */
async function files() {
  const mk = async (subj, note, name) => {
    const body = ['高三甲班', '高三乙班'].map((c) => TITLE(c) + timetableTable(grid(subj)) + (note ? p(note) : '')).join('');
    const tt = await parseTimetableDocx(docx(body));   // 匯入時學期未知
    tt.fileName = name;
    return tt;
  };
  return [await mk('數學|林一中', '', 'a.docx'), await mk('物理|黃五德', '※自11/23開始調課至期末。', 'b.docx'), await mk('化學|何十全', '※自11/30開始調課至期末。', 'c.docx')];
}
const cal = { dayMarks: [], periodMarks: [] };
const shape = (d, key) => d.school.classes[key].timetableVersions.map((v) => [v.startDate, v.endDate, v.cells[1][1].subject]);
const EXPECT = [['2026-08-31', '2026-11-22', '數學'], ['2026-11-23', '2026-11-29', '物理'], ['2026-11-30', '2027-01-20', '化學']];

for (const [name, order] of [
  ['課表→行事曆', 'tt-first'], ['行事曆→課表', 'cal-first'], ['課表先匯一半、行事曆、再匯其餘', 'mixed'],
]) {
  test(`匯入順序（${name}）：課表版本起訖一致`, async () => {
    const [a, b, c] = await files();
    const d = emptyData();
    const imp = (tt, opts = {}) => applyTimetableImport(d, tt, ['高三甲'], { semester: d.semester.startDate ? { startDate: d.semester.startDate, endDate: d.semester.endDate } : null, ...opts });
    const ics = () => applyCalendarImport(d, cal, { startDate: SEM.startDate, endDate: SEM.endDate });
    if (order === 'tt-first') { imp(a); imp(b); imp(c); ics(); }
    else if (order === 'cal-first') { ics(); imp(a); imp(b); imp(c); }
    else { imp(a); imp(b); ics(); imp(c); }
    assert.deepEqual(shape(d, '高三甲'), EXPECT);
    assert.deepEqual(shape(d, '高三乙'), EXPECT, '沒統計的班也一樣');
    const cls = d.classes[0];
    assert.equal(timetableOf(d, cls).length, 3);
    assert.ok(!compute(d, cls).error);
    // 調課單核對用的就是這份全校課表：任一上課日都要找得到涵蓋的版本（Issue #70：33 筆「沒有課表版本涵蓋」）
    for (const day of ['2026-09-07', '2026-11-25', '2026-12-14']) {
      assert.ok(versionsByClass(d)['高三乙'].some((v) => v.startDate <= day && day <= v.endDate), `${day} 有版本涵蓋`);
    }
  });
}
