// 1.21.2 對照設計稿的三處（使用者 2026-12-28「三點都照稿改」）：
// 檢核結果頁全校下載區（P02）、判讀結果卡預設攤開（P05）、全站「資料截至」同一個算法。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { normalizeData, compute, computeAll, classView, trackedClasses } from '../app/model.js';
import { freshUi } from '../app/ui.js';
import { overviewView } from '../app/views/overview.js';
import { studentView } from '../app/views/student.js';
import { dataAsOf } from '../app/views/movenote.js';
import { ruleHighlights, schoolDeductions, deductionDialogs } from '../app/views/deductions.js';
import { calValues } from '../app/actions/calendar.js';
import { renderTodoXlsx } from '../src/report/todo-list.js';
import { readZip } from '../src/report/zip.js';

const demo = () => normalizeData(demoData());
const crossView = (d) => {
  const members = trackedClasses(d);
  const pseudo = { id: '__all__', name: '全校', members, timetableVersions: members.flatMap((x) => classView(d, x).timetableVersions) };
  return { pseudo, all: computeAll(d, 1, members) };
};

test('資料截至：每班先看缺曠匯入區間，沒匯入時取全班最晚一筆缺曠，不是單一學生自己的最後一筆', () => {
  const d = demo();
  const [a, b] = d.classes;
  const last = (c) => c.absences.map((x) => x.date).sort().at(-1);
  assert.deepEqual(dataAsOf(d, [a]), { date: last(a), mixed: false });
  assert.equal(dataAsOf(d, d.classes).date, [last(a), last(b)].sort().at(-1));
  assert.equal(dataAsOf(d, d.classes).mixed, last(a) !== last(b));
  // 有匯入缺曠檔時，以匯入涵蓋的最後一天為準，不看個別紀錄
  const imp = structuredClone(d);
  imp.classes[0].attendanceImports = [{ at: '2026-12-01T08:00:00Z', range: { from: '2026-09-01', to: '2026-11-20' } }];
  const covered = dataAsOf(imp, [imp.classes[0]]).date;
  assert.ok(covered === '2026-11-20' || covered === last(a), covered);
});

test('檢核結果與學生頁寫的「資料截至」是同一天', () => {
  const d = demo();
  const c = d.classes[0];
  const r = compute(d, c, 11);
  const ov = String(overviewView({ data: d, rev: 11, ui: freshUi() }, classView(d, c), r));
  const want = dataAsOf(d, [c]).date;
  const [, mm, dd] = want.split('-').map(Number);
  assert.match(ov, new RegExp(`資料截至 ${mm}/${dd}`));
  // 學生自己最後一筆缺曠比全班早的那位，學生頁也寫全班的日期
  const st = r.students.map((s) => ({ s, l: s.absences.map((x) => x.date).sort().at(-1) })).find((x) => x.l && x.l < want);
  assert.ok(st, '範例要有一位學生最後一筆缺曠比全班早');
  const sv = String(studentView({ data: d, rev: 11, ui: freshUi() }, classView(d, c), r, st.s.student.id));
  assert.match(sv, new RegExp(`資料截至 ${mm}/${dd}`));
});

test('全校檢核結果：下載區照設計稿 P02 攤開預警單、班級總表、待處理清單，不再要求先選一班', () => {
  const d = demo();
  const { pseudo, all } = crossView(d);
  const out = String(overviewView({ data: d, rev: 1, ui: { ...freshUi(), cross: true } }, pseudo, all, { cross: true }));
  const dl = out.slice(out.indexOf('class="ov-dl'), out.indexOf('</section>', out.indexOf('class="ov-dl')));
  assert.match(dl, /缺課明細表（每班一個資料夾）/);
  // 2026-12-30 重新設計：一種報表一列（名稱＋說明｜按鈕）
  assert.match(dl, /<b>預警單<\/b><span class="small muted">依班分開・Word（ZIP）<\/span>[\s\S]*data-action="slip-school"[^>]*><svg[\s\S]*?<\/svg>下載ZIP檔<\/button>/);
  assert.match(dl, /<b>班級總表<\/b><span class="small muted">依班分開<\/span>[\s\S]*data-action="summary-school"[^>]*><svg[\s\S]*?<\/svg>下載ZIP檔<\/button>/);
  assert.match(dl, /<b>待處理清單<\/b>[\s\S]*data-action="todo-export"[^>]*><svg[\s\S]*?<\/svg>下載Excel檔<\/button>/);
  assert.match(dl, /<b>全校總表<\/b>[\s\S]*data-kind="docx"[^>]*><svg[\s\S]*?下載Word檔<[\s\S]*data-kind="pdf"[^>]*><svg[\s\S]*?下載PDF檔</);
  assert.doesNotMatch(dl, /選一班再下載/);
  // 預警單帶「班:學生」，依班分資料夾時才知道放哪一班
  const keys = dl.match(/data-action="slip-school"[^>]*data-students="([^"]*)"/)[1].split(',').filter(Boolean);
  for (const k of keys) assert.ok(d.classes.some((c) => c.id === k.split(':')[0]), k);
});

test('待處理清單 Excel：班級、分類、事項、說明、狀態一列一件', () => {
  const bytes = renderTodoXlsx({ title: '零學分檢核待處理清單', scopeName: '全校', termLabel: '虛構學期', generatedAtText: '2026-12-28',
    rows: [{ className: '高一甲班', group: '調課單', title: '一張調課單日期和星期對不上', detail: '說明', lines: ['甲', '乙'], state: '待核對' }] });
  const raw = readZip(bytes).get('xl/worksheets/sheet1.xml');
  const sheet = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
  for (const s of ['班級', '分類', '事項', '說明', '狀態', '高一甲班', '一張調課單日期和星期對不上', '待核對', '共 1 件']) assert.ok(sheet.includes(s), s);
});

test('判讀結果卡（設計稿 P05）：預設攤開，直接寫期末考最後一天各年級怎麼扣與休業式', () => {
  const d = demo();
  const tops = ruleHighlights(d);
  const fin = tops.find((x) => /最後一天$/.test(x.title));
  assert.ok(fin, '要列出期末考最後一天');
  assert.match(fin.lines, /整天（第 1～7 節）/);
  assert.match(fin.lines, /第 5～7 節/);
  assert.equal(tops.at(-1).title, '休業式');
  assert.equal(tops.at(-1).lines, '上午照常上課，下午第 5～7 節不列入');
  const html = String(schoolDeductions({ data: d, rev: 1, ui: freshUi() }, d.classes[0]));
  const card = html.slice(html.indexOf('rule-info'), html.indexOf('id="ded-school"'));
  assert.match(html, /<details class="card exam-info rule-info no-print" open>/);
  assert.match(card, /開學典禮、校慶等活動、模擬考照常上課。/);
  // 收起後記住
  const closed = String(schoolDeductions({ data: d, rev: 1, ui: { ...freshUi(), ruleInfoClosed: true } }, d.classes[0]));
  assert.doesNotMatch(closed.slice(closed.indexOf('rule-info') - 60, closed.indexOf('rule-info') + 40), / open>/);
});

test('不計入表只列真的扣節數的行事；照常上課的移到下方收合區塊（兩種檢視都一樣）', () => {
  const d = demo();
  for (const calView of ['grade', 'list']) {
    const out = String(schoolDeductions({ data: d, rev: 1, ui: { ...freshUi(), calView } }, null, { cross: true }));
    const sec = out.slice(out.indexOf('id="ded-school"'));
    const main = sec.slice(0, sec.indexOf('class="cal-normal'));
    const extra = sec.slice(sec.indexOf('class="cal-normal'));
    assert.doesNotMatch(main, /aria-pressed="true"[^>]*>列為上課|・列為上課/, calView);
    assert.doesNotMatch(main, /學測模擬考/, calView);
    assert.doesNotMatch(main, /<option value="mock"/, '類別篩選不再有模擬考');
    assert.match(extra, /照常上課的行事（\d+ 筆）/);
    assert.match(extra, /學測模擬考/);
    assert.doesNotMatch(extra.slice(0, extra.indexOf('>')), / open/, '預設收合');
    const [, shown, total] = main.match(/顯示 (\d+)／(\d+) 筆/);
    assert.equal(shown, total);
  }
});

test('照常上課的行事每一筆都能改成不上課：存成手動項目、重新匯入不被蓋掉、可以改回照常上課（通案，含判讀規則收掉的活動）', async () => {
  const { schoolEntries } = await import('../app/views/deductions.js');
  const { saveEntry, untakeEntry, takeKey, takenKeys, deductsActual, mergeImport, formEntry } = await import('../app/calendar-list.js');
  const d = demo();
  const ui = { ...freshUi(), calView: 'list', calNormal: true };
  const sec = () => { const o = String(schoolDeductions({ data: d, rev: 1, ui }, null, { cross: true })); return o.slice(o.indexOf('id="ded-school"')); };
  const normalPart = () => sec().slice(sec().indexOf('class="cal-normal'));
  const mainPart = () => sec().slice(0, sec().indexOf('class="cal-normal'));
  // 收合區塊每一筆都有「改成不上課」：一般行事帶 ref，判讀規則收掉的活動帶 data-ruled
  const before = normalPart();
  const rows = (before.match(/<tr>[\s\S]*?<\/tr>/g) ?? []).filter((x) => !x.includes('<th>'));
  assert.ok(rows.length >= 2, '至少兩筆（模擬考、校慶預演）');
  for (const r of rows) assert.match(r, /data-action="cal-take"[^>]*>列為不上課節次</);
  assert.match(before, /data-ruled="\d+"/);
  // 一般行事（模擬考）：存成手動項目，預設整天、原本的年級
  const mock = schoolEntries(d).find((e) => /模擬考/.test(e.label) && !deductsActual(d, e));
  const v = formEntry({ date: mock.date, endDate: '', type: mock.type, followWeekday: null, label: mock.label, periods: [1, 2, 3, 4, 5, 6, 7], grades: mock.grades ?? [], classes: [], allSchool: !mock.grades?.length, actual: true, dismiss: false, took: takeKey(mock) });
  assert.equal(saveEntry(d, null, v), null);
  const made = schoolEntries(d).find((e) => e.took === takeKey(mock));
  assert.ok(made && made.manual && deductsActual(d, made), '手動項目會不上課');
  assert.ok(takenKeys(d).has(takeKey(mock)));
  assert.doesNotMatch(normalPart(), new RegExp(mock.label), '原本那筆不再列在照常上課');
  assert.match(mainPart(), /手動改/);
  // 清單只有「修改」，「改回照常上課」在打開的視窗裡（使用者 2027-01-01）
  assert.doesNotMatch(mainPart(), /data-action="cal-untake"/);
  assert.match(String(deductionDialogs({ data: d, rev: 2, ui: { ...freshUi(), calForm: { ref: made.ref, error: '', values: calValues(made) } } }, null)), /data-action="cal-untake"[^>]*>改回照常上課</);
  // 重新匯入行事曆（同一份）：手動項目保留，原本那筆照樣是照常上課
  const prev = d.school.calendar;
  const imported = (list) => (list ?? []).filter((m) => String(m.source).startsWith('ics:') && !m.edited);
  const next = mergeImport(prev, { dayMarks: imported(prev.dayMarks), periodMarks: imported(prev.periodMarks) }, {});
  assert.ok([...next.dayMarks, ...next.periodMarks].some((m) => m.took === takeKey(mock)), '重新匯入保留手動改');
  // 改回照常上課：拿掉手動項目，原本那筆回到收合區塊，不進「已刪除」
  const trashN = (d.school.calendar.trash ?? []).length;
  assert.equal(untakeEntry(d, made.ref), true);
  assert.ok(!takenKeys(d).has(takeKey(mock)));
  assert.match(normalPart(), new RegExp(mock.label));
  assert.equal((d.school.calendar.trash ?? []).length, trashN);
  // 判讀規則收掉的活動也一樣
  const r = d.school.calendar.ruled.find((x) => x.rule === 'activity' && x.mark);
  const m = r.mark;
  assert.equal(saveEntry(d, null, formEntry({ date: m.date, endDate: '', type: m.type ?? m.kind, followWeekday: null, label: m.label, periods: [5, 6, 7], grades: [1], classes: [], allSchool: false, actual: true, dismiss: false, took: takeKey(m) })), null);
  assert.doesNotMatch(normalPart(), new RegExp(m.label));
  const act = schoolEntries(d).find((e) => e.took === takeKey(m));
  assert.deepEqual(act.periods, [5, 6, 7]);
  assert.deepEqual(act.grades, [1]);
  assert.ok(deductsActual(d, act));
});

test('判讀結果卡的活動清單每列有「列為不上課節次」；列了以後「到校都算」要扣（學校活動照常上課規則蓋不掉）', async () => {
  const { schoolEntries, ruleSummary } = await import('../app/views/deductions.js');
  const { saveEntry, takeKey, formEntry } = await import('../app/calendar-list.js');
  const d = demo();
  const card = () => String(schoolDeductions({ data: d, rev: 1, ui: freshUi() }, null, { cross: true })).split('id="ded-school"')[0];
  const listed = () => ruleSummary(d).find((g) => g.key === 'activity').list;
  const n = listed().length;
  assert.equal((card().match(/data-action="cal-take" data-ruled="\d+">列為不上課節次</g) ?? []).length, n);
  const r = d.school.calendar.ruled[listed()[0].at];
  const m = r.mark;
  const cls = d.classes.find((c) => !m.classes?.length || m.classes.includes(c.name));
  const totals = (mode, rev) => compute(d, d.classes.find((c) => c.id === cls.id), rev).subjects.reduce((a, s) => a + s.totals[mode], 0);
  const before = { broad: totals('broad', 21) };
  assert.equal(saveEntry(d, null, formEntry({ date: m.date, endDate: '', type: m.type ?? m.kind, followWeekday: null, label: m.label, periods: [1, 2, 3, 4, 5, 6, 7], grades: [], classes: [], allSchool: true, actual: true, dismiss: false, took: takeKey(m) })), null);
  assert.ok(schoolEntries(d).some((e) => e.took === takeKey(m)));
  assert.equal(listed().length, n - 1, '列過的不再出現在照常上課清單');
  assert.ok(totals('broad', 22) < before.broad, '到校都算要扣');
});

test('點了會打開編輯的格子：整格是 button、右上角固定顯示鉛筆＋「編輯」、有提示；CSS 有移入與聚焦樣式', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  const d = demo();
  for (const calView of ['grade']) {   // 逐筆清單改成每列只有「修改」（使用者 2027-01-01）
    const out = String(schoolDeductions({ data: d, rev: 1, ui: { ...freshUi(), calView } }, null, { cross: true }));
    const cells = out.match(/<button type="button" class="(?:cal-chip|edit-cell) editable[^"]*" data-action="cal-edit"[^>]*>[\s\S]*?<\/button>/g) ?? [];
    assert.ok(cells.length > 3, calView);
    for (const c of cells) {
      assert.match(c, /title="[^"]*點一下修改[^"]*"/);
      assert.match(c, /class="edit-badge"><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>編輯<\/span>/);
    }
  }
  assert.match(css, /\.editable:hover, \.editable:focus-visible \{[^}]*background:[^}]*border-color:[^}]*box-shadow:/);
  assert.match(css, /\.editable \{[^}]*cursor: pointer/);
  assert.match(css, /\.edit-badge \{/);
});
