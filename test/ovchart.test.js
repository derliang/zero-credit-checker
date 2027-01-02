// 檢核結果的圖表卡（DESIGN.md §53.3）：風險熱度、每週人數趨勢、節次熱度。虛構範例資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from '../app/demo.js';
import { normalizeData, computeAll, compute, classView, trackedClasses } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { overviewView } from '../app/views/overview.js';
import { riskRows, riskGrid, weeklyLevels, slotDetail } from '../app/ovchart.js';
import { homeModel } from '../app/home.js';
import { homeView } from '../app/views/home.js';
import { printHead, printTime } from '../app/printhead.js';

const data = normalizeData(demoData());
const members = trackedClasses(data);
const pseudo = { id: '__all__', name: '全校', members, timetableVersions: members.flatMap((x) => classView(data, x).timetableVersions) };
const all = computeAll(data, 1, members);
const app = (ui = {}) => ({ data, rev: 1, ui: { ...freshUi(), ...ui } });
const school = (ui = {}) => String(overviewView(app({ cross: true, ...ui }), pseudo, all, { cross: true }));
const one = (ui = {}) => String(overviewView(app(ui), classView(data, members[0]), compute(data, members[0], 1)));
const card = (html) => html.slice(html.indexOf('chart-card'), html.indexOf('</section>', html.indexOf('chart-card')));

test('熱度圖的列：全校兩個年級以上列年級；單一年級或看某年級列班級；單一班只有那一班', () => {
  const c = (id, name) => ({ id, name, students: [] });
  const two = [c('a', '高一甲班'), c('b', '高二甲班')];
  const d = { classes: two, school: { classes: {} } };
  assert.deepEqual(riskRows(d, { cross: true, cls: {}, members: two }).map((r) => r.label), ['高一', '高二']);
  assert.deepEqual(riskRows(d, { cross: true, cls: {}, members: [two[0]], range: { grade: 1 } }).map((r) => r.label), ['高一甲班']);
  assert.deepEqual(riskRows(d, { cross: true, cls: {}, members: two, range: { ids: ['a', 'b'] } }).map((r) => r.label), ['高一甲班', '高二甲班']);
  assert.deepEqual(riskRows(d, { cross: false, cls: two[1] }).map((r) => r.label), ['高二甲班']);
});

test('熱度格的人和名單同一套判定；待驗算的學生與暫停判定的科目不算', () => {
  const sr = (subject, level, hold = []) => ({ subject, hold, verdict: { noExclusion: { status: level === 'reached' ? 'reached' : 'none', mode: 'broad' } }, modes: { broad: { noExclusion: { level } } } });
  const students = [
    { classId: 'a', subjects: [sr('數學', 'reached'), sr('國文', 'near'), sr('英文', 'safe'), sr('物理', 'reached', [{ message: '暫停' }])] },
    { classId: 'a', pendingVerify: true, subjects: [sr('化學', 'reached')] },
  ];
  const grid = riskGrid([{ key: 'a', label: '甲', ids: ['a'] }], students, { variant: 'noExclusion', mode: 'broad' });
  assert.deepEqual(grid.subjects, ['國文', '數學']);
  assert.equal(grid.rows[0].cells.get('數學').reached.length, 1);
  assert.equal(grid.rows[0].cells.get('國文').near.length, 1);
});

test('每週人數：依缺課日期累計，跨過門檻的那一週才算；最後一週和目前判定一致', () => {
  const d = { semester: { startDate: '2026-08-31', endDate: '2027-01-20' } };
  const absences = [{ id: '1', date: '2026-09-01' }, { id: '2', date: '2026-09-08' }, { id: '3', date: '2026-09-15' }];
  const r = { total: 9, level: 'reached', reached: true, absenceIds: ['1', '2', '3'] };
  const st = { absences, subjects: [{ subject: '數學', verdict: { noExclusion: { status: 'reached', mode: 'broad' } }, modes: { broad: { noExclusion: r } } }] };
  const weeks = weeklyLevels(d, [st], { variant: 'noExclusion', mode: 'broad', near: { numerator: 1, denominator: 4 }, lastWeek: 4 });
  assert.deepEqual(weeks.map((w) => [w.remind, w.near, w.reached]), [[0, 0, 0], [1, 0, 0], [0, 0, 1], [0, 0, 1]]);
});

test('學生×週（#495～#497）：一次 10 週、前後段切換、排序與假別，首頁和檢核結果一樣', () => {
  const table = (out) => out.slice(out.indexOf('stu-week"'), out.indexOf('</table>', out.indexOf('stu-week"')));
  const weeksIn = (out) => [...table(out).matchAll(/class="wk">第(\d+)週/g)].map((m) => Number(m[1]));
  const m = homeModel(data, 1, { classIds: [members[0].id] });
  assert.ok(m.totalWeeks > 10);
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const home = (ui) => String(homeView(app(ui), { flow: { steps: [] }, issues: { open: [] }, model: m, members: [members[0]], scope: { cross: false, cls: members[0] } }));
  for (const draw of [home, (ui) => one({ ovchartTab: 'stuweek', ...ui })]) {
    const first = draw({ stuWeekHalf: '1' });
    assert.deepEqual(weeksIn(first), range(1, 10));
    assert.match(first, /data-key="stuWeekHalf" data-value="2">後十週/);
    const second = draw({ stuWeekHalf: '2' });
    assert.deepEqual(weeksIn(second), range(11, m.totalWeeks));
    assert.match(second, /data-key="stuWeekHalf" data-value="1">‹ 前十週/);
    const full = draw({ stuWeekAll: '1' });
    assert.deepEqual(weeksIn(full), range(1, m.totalWeeks));
    assert.match(full, /data-freeze="1"/);
    // 沒缺曠的格子是空白，不放小點
    assert.doesNotMatch(table(full), />·</);
    assert.match(first, /格內是每週<b>曠課、事假、缺<\/b>節數/);
    assert.match(draw({ stuWeekTypes: 'all' }), /格內是每週<b>全部假別/);
    assert.match(draw({ stuWeekSort: 'seat' }), /aria-sort="ascending"/);
  }
});

test('最後一週的人數＝三張數字卡的人數', () => {
  const out = school({ ovchartTab: 'trend', ovchartTable: 'trend' });
  const tiles = [...out.matchAll(/<button type="button" class="ov-tile[^>]*>.*?<b><span>(\d+) 人/gs)].map((m) => Number(m[1]));
  const last = [...card(out).matchAll(/<tr><td>\d+<\/td><td>[^<]*<\/td><td>(\d+)<\/td><td>(\d+)<\/td><td>(\d+)<\/td><\/tr>/g)].at(-1).slice(1).map(Number);
  assert.equal(tiles.length, 3);
  assert.deepEqual(last, tiles);
});

test('看全校：主圖是風險分布，點格子在圖下列出名單', () => {
  const out = card(school());
  assert.match(out, /aria-selected="true"[^>]*>風險分布/);
  const key = /data-key="ovCell" data-value="([^"]+)"/.exec(out)?.[1];
  assert.ok(key, '至少有一格有人');
  assert.match(card(school({ ovCell: key })), /class="risk-detail"[^]*#\/subject\//);
});

test('看單一班：節次熱度是主圖，點格子列出學生與日期；另有風險分布、每週趨勢、學生×週', () => {
  const out = card(one());
  assert.match(out, /aria-selected="true"[^>]*>節次熱度/);
  for (const label of ['風險分布', '每週趨勢', '學生×週']) assert.match(out, new RegExp(`>${label}</button>`));
  const key = /data-key="ovSlot" data-value="([^"]+)"/.exec(out)[1];
  assert.match(card(one({ ovSlot: key })), /class="risk-detail"[^]*#\/student\//);
});

test('節次明細：同一格的學生依節數多到少，日期由早到晚', () => {
  const leaf = (sid, date, period = 1) => ({ classId: 'a', sid, date, period });
  const out = slotDetail([leaf('s1', '2026-09-07'), leaf('s2', '2026-09-14'), leaf('s2', '2026-09-07'), leaf('s2', '2026-09-08'), leaf('s1', '2026-09-07', 2)], 1, 1);
  assert.deepEqual(out.map((x) => [x.sid, x.dates]), [['s2', ['2026-09-07', '2026-09-14']], ['s1', ['2026-09-07']]]);
});

test('列印頁首：列印時間、資料到哪天；投影模式開著時寫「姓名已隱藏」', () => {
  assert.equal(printTime(new Date(2026, 11, 31, 9, 10)), '12/31（四）09:10');
  const d = { settings: { schoolName: '虛構高中' }, semester: { label: '115 學年度第 1 學期' } };
  const off = String(printHead(d, '2026-12-30'));
  assert.match(off, /class="print-only print-head"/);
  assert.match(off, /虛構高中 115 學年度第 1 學期/);
  assert.match(off, /資料到 12\/30（三）/);
  assert.doesNotMatch(off, /姓名已隱藏/);
  const store = new Map([['zcc-projection', '1']]);
  globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null };
  try { assert.match(String(printHead(d, '')), /沒有缺曠資料）　投影模式：姓名已隱藏/); } finally { delete globalThis.sessionStorage; }
});

test('首頁與檢核結果都有列印頁首；首頁另附只印的已達名單', () => {
  assert.match(school(), /class="print-only print-head"/);
  const model = homeModel(data, 1, { classIds: members.map((c) => c.id), today: '2026-12-31' });
  const html = String(homeView(app({ cross: true }), { flow: { steps: [] }, issues: null, model, members, scope: { cross: true, cls: members[0] } }));
  assert.match(html, /class="print-only print-head"/);
  assert.match(html, /home-print-reached[^]*已達 1\/3 的學生/);
});

test('列印樣式：控制中心不印、圖表卡不跨頁、分頁名稱印在圖上方', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.print-only \{ display: none; \}/);
  assert.match(css, /\.projection-note, \.home-center \{ display: none !important; \}/);
  assert.match(css, /\.chart-card, \.exc \{ break-inside: avoid; \}/);
  assert.match(school(), /<h3 class="print-only">風險分布<\/h3>/);
});
