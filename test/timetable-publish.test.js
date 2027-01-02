// 學校每發布一版課表，每一班都記一版（內容沒改的也一樣），任意順序匯入結果相同。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTimetableImport, planTimetableImport, timetablePublishDate } from '../app/school.js';
import { emptyData, compute } from '../app/model.js';
import { demoData } from './helpers/demo-fixture.js';
import { importDialog } from '../app/views/importview.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const cells = (subject) => ({ 1: { 1: { subject, teacher: '王虛構' } } });
/** rows：[班名代號, 科目, 備註生效日或 null] */
const file = (fileName, ...rows) => ({
  fileName, academicYear: 115, term: 1, warnings: [], skipped: [],
  classes: rows.map(([key, subject, date = null]) => ({
    classKey: key, className: `${key}班`, grade: 1, warnings: [],
    version: { label: `${key}班${date ? `（${date.slice(5).replace('-', '/')}起）` : ''}`, startDate: date ?? SEM.startDate, endDate: SEM.endDate, startsFromRemark: !!date, endsAtSemesterEnd: true, cells: cells(subject) },
  })),
});
// 甲＝都沒改；乙＝開學就有調課備註、之後都沒改；丙＝第二版改、第三版沿用；丁＝第三版才改；戊＝第二版改但沒寫備註
const V1 = () => file('虛構課表.docx', ['甲', '數學'], ['乙', '音樂', '2026-09-14'], ['丙', '美術'], ['丁', '家政'], ['戊', '地理']);
const V2 = () => file('虛構課表(1012).docx', ['甲', '數學'], ['乙', '音樂', '2026-09-14'], ['丙', '體育', '2026-10-12'], ['丁', '家政'], ['戊', '歷史']);
const V3 = () => file('虛構課表（1109）.docx', ['甲', '數學'], ['乙', '音樂', '2026-09-14'], ['丙', '體育', '2026-10-12'], ['丁', '生科', '2026-11-09'], ['戊', '歷史']);

const [S, B, C, E] = ['2026-08-31', '2026-10-12', '2026-11-09', '2027-01-20'];
const three = (first, a, b, c) => [[a, first, '2026-10-11'], [b, B, '2026-11-08'], [c, C, E]];
const EXPECT = {
  甲: three(S, '數學', '數學', '數學'),
  乙: three('2026-09-14', '音樂', '音樂', '音樂'),
  丙: three(S, '美術', '體育', '體育'),
  丁: three(S, '家政', '家政', '生科'),
  戊: three(S, '地理', '歷史', '歷史'),
};
const shape = (d) => Object.fromEntries(Object.entries(d.school.classes).map(([k, c]) => [k, c.timetableVersions.map((v) => [v.cells[1][1].subject, v.startDate, v.endDate])]));
const data = () => { const d = emptyData(); d.semester = { ...SEM, label: '' }; return d; };
const imp = (d, t, opts) => applyTimetableImport(d, t, [], { semester: SEM, ...opts });
const view = (d, t, ui = {}) => String(importDialog({ data: d, ui: { ...freshUi(), imp: { tt: t }, ...ui } }));
const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const files = () => [V1(), V2(), V3()];

test('發布日＝備註與檔名上最新的日期；都沒有就是 null', () => {
  assert.equal(timetablePublishDate(V1(), SEM), '2026-09-14');
  assert.equal(timetablePublishDate(V2(), SEM), '2026-10-12');
  assert.equal(timetablePublishDate(V3(), SEM), '2026-11-09');
  assert.equal(timetablePublishDate(V3(), null), '2026-11-09', '學期還沒設定也推得出年份');
  assert.equal(timetablePublishDate(file('課表(1151204).docx', ['甲', '數學']), SEM), '2026-12-04');
  assert.equal(timetablePublishDate(file('課表(0105).docx', ['甲', '數學']), SEM), '2027-01-05', '跨年');
  assert.equal(timetablePublishDate(file('課表(0825).docx', ['甲', '數學']), SEM), SEM.startDate, '開學前發布的算開學日');
  assert.equal(timetablePublishDate(file('1151課表(2).docx', ['甲', '數學']), SEM), null);
});

for (const order of ORDERS) {
  const name = order.map((i) => i + 1).join('→');
  test(`匯入順序 ${name}：每班三個版本、日期照順序不重疊`, () => {
    const d = data();
    const all = files();
    for (const i of order) assert.equal(imp(d, all[i]).needDate, undefined);
    assert.deepEqual(shape(d), EXPECT);
    // 同一批檔再匯一次：一個都不多
    for (const t of files()) assert.deepEqual([imp(d, t).versions, imp(d, t).unchanged], [0, 5]);
    assert.deepEqual(shape(d), EXPECT);
  });

  test(`學期還沒設定就匯入（${name}），之後設定學期：結果相同`, () => {
    const d = emptyData();
    const all = files();
    for (const i of order) applyTimetableImport(d, all[i], []);
    d.semester = { ...SEM, label: '' };
    imp(d, file('虛構課表.docx'));   // 沒有班級的檔不影響
    for (const t of files()) imp(d, t);
    assert.deepEqual(shape(d), EXPECT);
  });
}

test('重複匯入同一個檔：畫面說已經匯入過', () => {
  const d = data();
  for (const t of files()) imp(d, t);
  const html = view(d, V2());
  assert.match(html, /5 班已經匯入過，不會重複新增/);
  assert.match(html, /已經匯入過（版本 2），不重複新增/);
  assert.match(html, /套用：沒有新版本/);
});

test('預覽預填發布日，內容沒改的班也寫明新增版本；較早的課表後匯入時寫明哪一版改日期', () => {
  const d = data();
  imp(d, V1());
  const html = view(d, V2());
  assert.match(html, /id="tt-from" value="2026-10-12"/);
  assert.match(html, /套用：5 班新增課表版本/);
  const later = data();
  imp(later, V3());
  const back = view(later, V1());
  assert.match(back, /3 班原有的版本來自較晚發布的課表/);
  assert.match(back, /版本 1 改成 11\/9/);
});

// 舊版網站（v1.7.1）的行為：內容沒變就不新增，也沒有記發布日
const legacy = (rows) => {
  const d = data();
  for (const [k, list] of Object.entries(rows)) {
    d.school.classes[k] = { className: `${k}班`, grade: 1, homeroomTeacher: '', moves: [], timetableVersions: list.map(([subject, startDate, endDate, source], i) => ({ id: `${k}${i}`, label: `${k}班`, startDate, endDate, cells: cells(subject), source })) };
  }
  return d;
};
const [N1, N2, N3] = [V1().fileName, V2().fileName, V3().fileName];

test('舊版網站照順序匯過的資料：重新匯入同一批檔就補齊', () => {
  const d = legacy({
    甲: [['數學', S, E, N1]],
    乙: [['音樂', '2026-09-14', E, N1]],
    丙: [['美術', S, '2026-10-11', N1], ['體育', B, E, N2]],
    丁: [['家政', S, '2026-11-08', N1], ['生科', C, E, N3]],
    戊: [['地理', S, '2026-10-11', N1], ['歷史', B, E, N2]],
  });
  for (const t of files()) imp(d, t);
  assert.deepEqual(shape(d), EXPECT);
});

test('舊版網站先匯了最後一版的資料：重新匯入後開學版回到開學日', () => {
  const d = legacy({ 甲: [['數學', S, E, N3]] });
  for (const t of [file(N1, ['甲', '數學'], ['乙', '音樂', '2026-09-14']), file(N2, ['甲', '數學']), file(N3, ['甲', '數學'])]) imp(d, t);
  assert.deepEqual(shape(d).甲, EXPECT.甲);
});

test('備註和檔名都沒有日期、班級已有版本：要先填發布日，不默默跳過；填了就新增', () => {
  const d = data();
  imp(d, V1());
  const next = () => file('新課表.docx', ['甲', '英文'], ['己', '公民']);
  assert.deepEqual(planTimetableImport(d, next(), SEM).map((p) => p.status), ['needdate', 'first']);
  const html = view(d, next());
  assert.match(html, /「新課表\.docx」要填上面的發布日才能套用：[^：]*甲[^：]*已經有課表，而這份的備註和檔名都沒有日期/);   // #482：哪個檔、哪一班、為什麼
  assert.match(html, /data-action="tt-apply" disabled/);
  assert.match(html, /套用：請先填發布日/);
  const filled = view(d, next(), { impTtFrom: '2026-10-05' });
  assert.doesNotMatch(filled, /data-action="tt-apply" disabled/);
  assert.equal(imp(d, next(), { from: '2026-10-05' }).versions, 2);
  assert.deepEqual(shape(d).甲.map((v) => v[1]), [S, '2026-10-05']);
  // 同一個沒日期的檔再匯一次：認得是匯過的，不必再填
  assert.deepEqual(planTimetableImport(d, next(), SEM).map((p) => p.status), ['same', 'same']);
});

test('改過預填的日期：照改的日期新增，之後同一個檔重匯不會再多一版', () => {
  const d = data();
  imp(d, V1());
  imp(d, V2(), { from: '2026-10-14' });
  assert.deepEqual(shape(d).甲.map((v) => v[1]), [S, '2026-10-14']);
  assert.equal(imp(d, V2()).versions, 0);
});

test('在網站上改過格子後重匯同一版：問取代或保留', () => {
  const d = data();
  imp(d, V1());
  imp(d, V2());
  d.school.classes.甲.timetableVersions[1].cells = cells('自己改的');
  assert.equal(planTimetableImport(d, V2(), SEM)[0].status, 'conflict');
});

test('第一次匯入：沒寫備註的班是整學期，寫了的照備註', () => {
  const d = data();
  assert.deepEqual(planTimetableImport(d, V3(), SEM).map((p) => [p.status, p.startDate]), [['first', null], ['first', '2026-09-14'], ['first', '2026-10-12'], ['first', '2026-11-09'], ['first', null]]);
  assert.doesNotMatch(view(d, V3()), /id="tt-from"/);
});

test('內容相同的版本切成幾段：各科應出席節數與判定結果不變', () => {
  const whole = demoData();
  const split = structuredClone(whole);
  for (const sc of Object.values(split.school.classes)) {
    const v = sc.timetableVersions.at(-1);
    const end = v.endDate;
    const cut = (id, startDate, endDate) => ({ ...v, id, startDate, endDate });
    sc.timetableVersions = [...sc.timetableVersions.slice(0, -1), cut(v.id, v.startDate, '2026-10-11'), cut(`${v.id}b`, B, '2026-11-08'), cut(`${v.id}c`, C, end)];
  }
  const run = (d) => d.classes.map((c) => {
    const r = compute(d, c);
    assert.ok(!r.error);
    return JSON.stringify([r.students.map((s) => s.subjects), r.anomalies.map((a) => a.code)], (k, val) => (k === 'versionId' || k === 'versionIds' ? undefined : val));
  });
  assert.deepEqual(run(split), run(whole));
});
