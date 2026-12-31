// 只補匯部分班級、有結束日的課表（#320）：到期接回原課表、馬上重核待確認調課、別班不受影響。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, timetableTable } from './helpers/docx-builder.js';
import { parseTimetableDocx, assembleVersions } from '../src/import/index.js';
import { buildActualSchedule } from '../src/schedule.js';
import { emptyData, normalizeData, compute, DATA_VERSION } from '../app/model.js';
import { applyTimetableImport, fillVersionDates, refreshResumes, deleteClassVersion } from '../app/school.js';
import { schoolVersions, startError, setVersionStart, removeSchoolVersion } from '../app/tt-versions.js';
import { timetableAftermath, diffTimetableImport } from '../app/ttdiff.js';
import { versionsCard } from '../app/views/tt-versions.js';
import { importDialog } from '../app/views/importview.js';
import { freshUi } from '../app/ui.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const ALL = ['高三甲', '高三乙', '高三丙'];
const TWO = ['高三甲', '高三乙'];
const TEMP = '※自10月5日起至10月16日調課。';

async function file(name, classes, subject, note = '') {
  const grid = { 1: { 1: `${subject}|林一中`, 2: '國語文|陳二華' }, 2: { 1: '英語文|張三明' } };
  const body = classes.map((c) => p(`一一五學年度第一學期領域課程表　${c}班　導師：王小明`) + timetableTable(grid) + (note ? p(note) : '')).join('');
  const tt = await parseTimetableDocx(docx(body), { semester: SEM });
  tt.fileName = name;
  return tt;
}
const base = () => file('開學.docx', ALL, '數學');
const supp = () => file('補充.docx', TWO, '物理', TEMP);
const full = () => file('新版.docx', ALL, '化學', '※自11/23開始調課至期末。');
const supp2 = () => file('補充二.docx', TWO, '生物', '※自12月7日起至12月18日調課。');

const fresh = () => ({ ...emptyData(), semester: { ...SEM, label: '' } });
const put = (d, ...tts) => { for (const tt of tts) applyTimetableImport(d, tt, ALL, { semester: SEM }); return d; };
const rows = (d, key) => d.school.classes[key].timetableVersions.map((v) => [v.startDate, v.endDate, v.cells[1][1].subject]);
const sessions = (d, key) => [...buildActualSchedule({ semester: SEM, timetableVersions: d.school.classes[key].timetableVersions, moves: [], dayMarks: [] }).days]
  .map(([date, day]) => [date, [...day].map(([period, x]) => `${period}:${x.subject}`)]);
const classOf = (d, key) => d.classes.find((c) => c.classKey === key);
const BACK = [['2026-08-31', '2026-10-04', '數學'], ['2026-10-05', '2026-10-16', '物理'], ['2026-10-17', '2027-01-20', '數學']];

test('補兩班、有結束日：到期接回原課表，和到期前後分別匯入相同', async () => {
  const d = put(fresh(), await base(), await supp());
  for (const k of TWO) assert.deepEqual(rows(d, k), BACK);
  assert.equal(d.school.classes.高三甲.timetableVersions[2].label, '接回 8/31 版');
  const byHand = put(fresh(), await base(), await file('補充.docx', TWO, '物理', '※自10/5起調課至期末。'), await file('還原.docx', TWO, '數學', '※自10/17起調課至期末。'));
  assert.ok(sessions(d, '高三甲').some(([date, list]) => date === '2026-10-19' && list.includes('1:數學')));
  assert.deepEqual(sessions(d, '高三甲'), sessions(byHand, '高三甲'));
});

test('別班的版本與計算結果完全不變', async () => {
  const d = put(fresh(), await base());
  const before = structuredClone(d.school.classes.高三丙.timetableVersions);
  const result = JSON.stringify(compute(d, classOf(d, '高三丙')).subjects);
  put(d, await supp());
  assert.deepEqual(d.school.classes.高三丙.timetableVersions, before);
  assert.equal(JSON.stringify(compute(d, classOf(d, '高三丙')).subjects), result);
});

test('重匯同一批檔不重複新增接回段', async () => {
  const d = put(fresh(), await base(), await supp());
  const out = applyTimetableImport(d, await supp(), ALL, { semester: SEM });
  assert.equal(out.versions, 0);
  put(d, await base());
  assert.deepEqual(rows(d, '高三甲'), BACK);
});

test('補充、全校新版、再補充：任意順序匯入結果相同', async () => {
  const makers = [supp, full, supp2];
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  let expect;
  for (const order of orders) {
    const d = put(fresh(), await base());
    for (const i of order) put(d, await makers[i]());
    const got = ALL.map((k) => rows(d, k));
    expect ??= got;
    assert.deepEqual(got, expect, order.join(''));
  }
  assert.deepEqual(expect[0], [['2026-08-31', '2026-10-04', '數學'], ['2026-10-05', '2026-10-16', '物理'], ['2026-10-17', '2026-11-22', '數學'],
    ['2026-11-23', '2026-12-06', '化學'], ['2026-12-07', '2026-12-18', '生物'], ['2026-12-19', '2027-01-20', '化學']]);
  assert.deepEqual(expect[2], [['2026-08-31', '2026-11-22', '數學'], ['2026-11-23', '2027-01-20', '化學']]);
});

test('學期未設定時先匯入，設定後補上接回段', async () => {
  const d = { ...emptyData() };
  for (const tt of [await base(), await supp()]) applyTimetableImport(d, tt, ALL, {});
  d.semester = { ...SEM, label: '' };
  assert.ok(fillVersionDates(d) >= 1);
  assert.deepEqual(rows(d, '高三甲'), BACK);
  assert.equal(fillVersionDates(d), 0);
});

test('內容和原版相同的短期版，不讓原版跟著提早結束', () => {
  const cells = { 1: { 1: { subject: '數學' } } };
  const { versions } = assembleVersions([{ id: 'a', startDate: '2026-08-31', cells }, { id: 'b', startDate: '2026-10-05', endDate: '2026-10-16', endsAtSemesterEnd: false, cells }], SEM);
  assert.deepEqual(versions.map((v) => [v.id, v.endDate]), [['a', '2027-01-20']]);
});

test('補匯課表後立刻重核待確認調課，預覽也列出', async () => {
  const d = put(fresh(), await base());
  d.school.classes.高三甲.moves = [{ id: 'm1', subject: '物理', from: { date: '2026-10-05', period: 1 }, to: { date: '2026-10-07', period: 1 }, source: '單.docx', sheetId: 's1', pending: true, pendingReason: '課表對不上' }];
  const tt = await supp();
  const after = timetableAftermath(d, [{ tt, from: '' }], ALL, { semester: SEM });
  assert.deepEqual(after.released.map((m) => [m.className, m.subject]), [['高三甲班', '物理']]);
  assert.deepEqual(after.resumes, [{ from: '2026-10-05', to: '2026-10-16', back: '2026-10-17', base: '2026-08-31', classNames: ['高三甲班', '高三乙班'] }]);
  assert.equal(d.school.classes.高三甲.moves[0].pending, true, '預覽不改資料');
  const out = applyTimetableImport(d, tt, ALL, { semester: SEM });
  assert.equal(out.freed, 1);
  assert.equal(d.school.classes.高三甲.moves[0].pending, undefined);
});

test('預覽的差異只算到補充課表結束', async () => {
  const d = put(fresh(), await base());
  const [x] = diffTimetableImport(d, await supp(), SEM);
  assert.equal(x.until, '2026-10-17');
});

test('改生效日期只看同一班；部分班標成補充', async () => {
  const d = put(fresh(), await base(), await supp(), await full());
  let list = schoolVersions(d);
  assert.deepEqual(list.map((g) => [g.startDate, g.classKeys.length, g.partial, g.resumes]), [['2026-08-31', 3, false, false], ['2026-10-05', 2, true, true], ['2026-11-23', 3, false, false]]);
  assert.match(String(versionsCard({ data: d, ui: {} })), /補充（2 班）[\s\S]*3 班/);
  assert.equal(startError(d, '2026-11-23', '2026-10-01'), '要晚於第 2 版的生效日期（高三甲班、高三乙班）');
  // 高三丙自己的一版夾在前面：不再被別班的補充課表擋住
  put(d, await file('丙.docx', ['高三丙'], '地理', '※自9/14起調課至期末。'));
  assert.equal(startError(d, '2026-09-14', '2026-10-12'), null);
  setVersionStart(d, '2026-09-14', '2026-10-12');
  assert.deepEqual(rows(d, '高三丙').map((r) => r[0]), ['2026-08-31', '2026-10-12', '2026-11-23']);
  assert.deepEqual(rows(d, '高三甲').slice(0, 3), [BACK[0], BACK[1], ['2026-10-17', '2026-11-22', '數學']]);
});

test('改日期、刪版本後接回段跟著重排', async () => {
  const make = async () => put(fresh(), await base(), await supp(), await full());
  let d = await make();
  setVersionStart(d, '2026-11-23', '2026-11-30');
  assert.deepEqual(rows(d, '高三甲').slice(1), [BACK[1], ['2026-10-17', '2026-11-29', '數學'], ['2026-11-30', '2027-01-20', '化學']]);
  d = await make();
  removeSchoolVersion(d, '2026-11-23');
  assert.deepEqual(rows(d, '高三甲'), BACK);
  d = await make();
  removeSchoolVersion(d, '2026-10-05');
  assert.deepEqual(rows(d, '高三甲'), [['2026-08-31', '2026-11-22', '數學'], ['2026-11-23', '2027-01-20', '化學']]);
});

test('課表頁改單一班：刪補充課表原版接回；改接回段後不再被重推', async () => {
  const d = put(fresh(), await base(), await supp());
  const list = d.school.classes.高三甲.timetableVersions;
  assert.deepEqual(deleteClassVersion(list, list[1].id, SEM).map((v) => [v.startDate, v.endDate]), [['2026-08-31', '2027-01-20']]);
  const edited = list.map((v) => (v.resumes ? { ...v, label: '自己改的' } : v));
  const kept = refreshResumes(edited, SEM, edited[2].id);
  assert.equal(kept[2].label, '自己改的');
  assert.equal(kept[2].resumes, undefined);
  assert.equal(refreshResumes(kept, SEM).length, 3);
});

test('舊資料（第 12 版）到期後沒有課表：開啟時接回', async () => {
  const d = put(fresh(), await base(), await supp());
  for (const sc of Object.values(d.school.classes)) sc.timetableVersions = sc.timetableVersions.filter((v) => !v.resumes);
  const old = JSON.parse(JSON.stringify({ ...d, dataVersion: 12 }));
  const out = normalizeData(old);
  assert.equal(out.dataVersion, DATA_VERSION);
  assert.deepEqual(rows(out, '高三甲'), BACK);
  assert.equal(rows(out, '高三丙').length, 1);
  assert.equal(old.school.classes.高三甲.timetableVersions.length, 2, '不改到傳入的物件');
});

// ---- 學分：只有短期補充版每週節數不同時照開學版（#320 追加）
const creditsOf = (d, subject) => {
  const r = compute(d, classOf(d, '高三甲'));
  assert.ok(!r.error, r.error?.message);
  assert.ok(r.crosscheck.ok, JSON.stringify(r.crosscheck.mismatches.slice(0, 3)));
  const s = r.subjects.find((x) => x.subject === subject);
  return { credits: s.credits, source: s.creditsSource, basis: s.basis, mismatch: r.anomalies.some((a) => a.code === 'total_basis_mismatch' && a.subject === subject), unknown: r.anomalies.some((a) => a.code === 'credits_unknown' && a.subject === subject) };
};
const withStudent = (d) => { classOf(d, '高三甲').students = [{ id: 's1', seat: 1, name: '虛構生' }]; return d; };

test('只有短期補充版節數不同：學分照開學版，不暫停判定', async () => {
  const d = withStudent(put(fresh(), await base(), await supp()));
  assert.deepEqual(creditsOf(d, '數學'), { credits: 1, source: 'opening', basis: 'credits', mismatch: false, unknown: false });
  assert.deepEqual(creditsOf(d, '國語文'), { credits: 1, source: 'timetable', basis: 'credits', mismatch: false, unknown: false });
});

test('永久改版讓節數不同：照舊要人設定，之後再有短期補充版也一樣', async () => {
  const d = withStudent(put(fresh(), await base(), await full()));
  assert.equal(creditsOf(d, '數學').unknown, true);
  put(d, await supp());
  assert.equal(creditsOf(d, '數學').unknown, true);
  assert.equal(creditsOf(d, '數學').credits, null);
});

test('只出現在補充版的科目：開學版推不出學分，照舊要人設定', async () => {
  const d = withStudent(put(fresh(), await base(), await supp()));
  assert.equal(creditsOf(d, '物理').unknown, true);
});

test('匯入預覽：原課表已匯入時，不再說需要另一份（調整前的）課表（#320）', async () => {
  const html = async (d) => String(importDialog({ data: d, ui: { ...freshUi(), imp: { tt: await supp() } } }));
  assert.match(await html(fresh()), /需要另一份（調整前的）課表/);
  const withBase = await html(put(fresh(), await base()));
  assert.doesNotMatch(withBase, /需要另一份（調整前的）課表/);
  assert.match(withBase, /起生效至 2026-10-16/);
});
