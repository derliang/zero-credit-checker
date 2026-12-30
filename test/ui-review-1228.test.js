// 2026-12-28 介面審稿分支：#200 空白狀態、#201 空號。全部虛構資料。
import test from 'node:test';
import assert from 'node:assert/strict';
import { rosterFromSheets } from '../src/import/roster.js';
import { emptyData, compute } from '../app/model.js';
import { addRoster, applyVacantSeats, rosterFileCandidates } from '../app/importbatch.js';
import { classesView, withVacant } from '../app/views/classes.js';
import { freshUi } from '../app/ui.js';

const sheet = (rows) => ({ name: '名冊', rows });
const roster = () => rosterFromSheets([sheet([
  ['班級', '座號', '學號', '姓名'],
  ['高一甲班', '1', '9150101', '王小明'],
  ['高一甲班', '2', '', ''],
  ['高一甲班', '3', '9150103', '李小華'],
  ['高一甲班', '4', '', ''],
])]);

test('#200 空白狀態：建議做法是匯入名冊，手動新增班級收成小連結', () => {
  const page = String(classesView({ data: emptyData(), ui: freshUi() }));
  const rec = page.slice(page.indexOf('choice rec'), page.indexOf('</section>', page.indexOf('choice rec')));
  assert.match(rec, /匯入學生名冊/);
  assert.match(rec, /data-kind="roster"/);
  assert.doesNotMatch(rec, /data-action="class-add"/);
  assert.match(page, /<details[^>]*>[\s\S]*手動新增班級[\s\S]*data-action="class-add"/);
});

test('#201 名冊空號：讀成空號座號，套用後記在班上、不算人數', () => {
  const r = roster();
  assert.deepEqual(r.classes[0].vacant, [2, 4]);
  const d = emptyData();
  const { groups } = rosterFileCandidates(d, r);
  addRoster(d, groups, groups.map((g) => g.key));
  applyVacantSeats(d, r);
  const cls = d.classes[0];
  assert.equal(cls.students.length, 2);
  assert.deepEqual(cls.vacantSeats, [2, 4]);
  assert.deepEqual(withVacant(cls).map((s) => (s.vacant ? `空${s.seat}` : s.seat)), [1, '空2', 3, '空4']);
  const page = String(classesView({ data: d, ui: freshUi() }));
  assert.match(page, /空號 2 個/);
  assert.match(page, /row-vacant[\s\S]*2 號：名冊上沒有這位學生/);
});

test('#201 以新名冊為準：座號有了學生、或新名冊沒有的空號都拿掉；取消勾選的班不動', () => {
  const d = emptyData();
  const r = roster();
  const { groups } = rosterFileCandidates(d, r);
  addRoster(d, groups, groups.map((g) => g.key));
  applyVacantSeats(d, r);
  const r2 = rosterFromSheets([sheet([
    ['班級', '座號', '學號', '姓名'],
    ['高一甲班', '1', '9150101', '王小明'],
    ['高一甲班', '2', '9150102', '陳小美'],
    ['高一甲班', '3', '9150103', '李小華'],
  ])]);
  applyVacantSeats(d, r2, ['高一甲']);       // 取消勾選：不動
  assert.deepEqual(d.classes[0].vacantSeats, [2, 4]);
  const g2 = rosterFileCandidates(d, r2).groups;
  addRoster(d, g2, g2.map((g) => g.key));
  applyVacantSeats(d, r2);
  assert.equal(d.classes[0].vacantSeats, undefined);
});

import { normalizeData } from '../app/model.js';
import { syncFixed, fixedRows, setFixedDates, NOTE_MAX } from '../app/fixed.js';
import { datesText, fixedDateDialog } from '../app/views/fixedtable.js';

function fixedSchool() {
  const d = emptyData();
  d.semester = { startDate: '2026-08-31', endDate: '2027-01-20', label: '虛構學期' };
  d.school.calendar = { dayMarks: [], periodMarks: [], pending: [], ruled: [] };
  return normalizeData(d);
}

test('#203 停課日每筆可帶說明：存下來、出現在日期欄與不上課標記，扣節不變', () => {
  const d = fixedSchool();
  setFixedDates(d, 'typhoon', [
    { date: '2026-09-15', note: '  虛構颱風甲  ' },
    { date: '2026-10-06', endDate: '2026-10-07', note: '' },
    { date: '2026-11-03', note: 'x'.repeat(60) },
  ]);
  const saved = d.fixed.manual.typhoon;
  assert.equal(saved[0].note, '虛構颱風甲');
  assert.equal('note' in saved[1], false);
  assert.equal(saved[2].note.length, NOTE_MAX);
  syncFixed(d);
  const marks = d.school.fixedMarks.dayMarks.filter((m) => m.fixed === 'typhoon');
  assert.deepEqual(marks.map((m) => m.date), ['2026-09-15', '2026-10-06', '2026-10-07', '2026-11-03']);
  assert.match(marks[0].label, /：虛構颱風甲$/);
  assert.doesNotMatch(marks[1].label, /：/);
  const row = fixedRows(d).find((r) => r.item.id === 'typhoon');
  assert.match(String(datesText(row)), /9\/15.*：虛構颱風甲/);
  const dlg = String(fixedDateDialog({ data: d, ui: { ...freshUi(), fxDate: { id: 'typhoon', entries: saved } } }));
  assert.match(dlg, /說明（選填）/);
  assert.match(dlg, /value="虛構颱風甲"/);
});

// ---------- 第 3 步行事曆清單（#204、#205、#207、#208、#209），虛構範例資料 ----------
import { demoData } from '../app/demo.js';
import { classView, trackedClasses } from '../app/model.js';
import { calendarView } from '../app/views/calendar.js';
import { categoryOf } from '../app/views/deductions.js';
import { readFileSync } from 'node:fs';

const calPage = (d, ui, cross = true) => {
  const cur = d.classes.find((c) => c.id === d.currentClassId);
  return String(calendarView({ data: d, rev: Math.random(), ui: { variant: 'noExclusion', ...ui } }, classView(d, cur), cross ? { cross: true, members: trackedClasses(d) } : { cross: false }));
};
const gridHead = (page) => page.match(/<table class="t cal-grid"[\s\S]*?<\/thead>/)?.[0] ?? '';

test('#204 年級篩選：只選高三時，年級並排只畫高三一欄，標題與筆數寫高三', () => {
  const d = demoData();
  const all = calPage(d, { calView: 'grade' });
  assert.match(gridHead(all), /高一[\s\S]*高二[\s\S]*高三/);
  assert.match(all, /・全校<\/h2>/);
  const g3 = calPage(d, { calView: 'grade', calGrade: '3' });
  const head = gridHead(g3);
  assert.match(head, /高三/);
  assert.doesNotMatch(head, /高一|高二/);
  assert.match(g3, /・高三<\/h2>/);
  assert.match(g3, /高三適用 \d+ 筆（全校共 \d+ 筆）/);
});

test('#205 三個年級套到的項目完全一樣的日子合併成一格「全校」；類別各有色帶', () => {
  const d = demoData();
  const page = calPage(d, { calView: 'grade' });
  // 審稿意見（12/28）：一律靠左對齊。「全校」改寫在每項的說明裡，不再放一顆標籤把第一項擠歪
  assert.match(page, /<td colspan="3" class="cal-all"><(?:span|button)[^>]*class="cal-chip/);
  assert.match(page, /不上課・全校/);
  assert.match(page, /cal-chip editable cat-(holiday|exam|event)/);
  assert.deepEqual(['holiday', 'typhoon', 'exam', 'mock', 'activity', 'closing', 'makeup', 'custom'].map(categoryOf),
    ['holiday', 'holiday', 'exam', 'exam', 'event', 'event', 'makeup', 'event']);
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  for (const c of ['holiday', 'exam', 'event', 'makeup']) assert.match(css, new RegExp(`\\.cal-chip\\.cat-${c} \\{ border-left-color: var\\(--`));
  // 待確認與照常上課的狀態色寫在類別色之後，才會蓋過去
  assert.ok(css.lastIndexOf('.cal-chip.pending {') > css.indexOf('.cal-chip.cat-makeup'));
});

test('#207 清單欄名寫「扣掉幾節」；整天的項目標「整天＝」', () => {
  const d = demoData();
  const page = calPage(d, { calView: 'list' });
  assert.match(page, /<th>各班扣掉幾節（有學分的課）<\/th>/);
  assert.doesNotMatch(page, /各年級不上課/);
  assert.match(page, /整天＝當天全部：/);
  const one = calPage(d, { calView: 'list' }, false);
  assert.match(one, /扣掉幾節<\/th>/);
});

test('#209 固定行事表的停課日：清單照樣顯示扣幾節，操作欄寫「依固定行事表」', () => {
  const d = demoData();
  setFixedDates(d, 'typhoon', [{ date: '2026-10-08', note: '虛構颱風' }]);
  syncFixed(d);
  const page = calPage(d, { calView: 'list' });
  const row = page.match(/<tr[^>]*>(?:(?!<\/tr>)[\s\S])*固定行事表（手動填）(?:(?!<\/tr>)[\s\S])*<\/tr>/)?.[0] ?? '';
  assert.ok(row, '清單要有固定行事表的那一列');
  assert.match(row, /高[一二三] \d+(～\d+)? 節/);
  assert.match(row, /不上課・依固定行事表/);
});

test('#208 操作欄固定在右邊；表格右邊還有欄時標出還有幾欄', () => {
  const d = demoData();
  assert.match(calPage(d, { calView: 'list' }), /<table class="t cal-list stack" data-freeze-right="1">/);
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.more-cols > span \{ position: absolute; right: 0; bottom:/);
  assert.match(css, /table\[data-freeze-right\][^{]*:last-child \{[^}]*translateX\(var\(--sxr/);
  const js = readFileSync(new URL('../app/widetable.js', import.meta.url), 'utf8');
  assert.match(js, /box\.dataset\.more = String\(more\)/);
  assert.match(js, /`→ 還有 \$\{box\.dataset\.more\} 欄`/);
  assert.match(js, /box\.before\(hint\)/);
});

// ---------- #210 有學分的課：規則可在設定頁改、無學分寫原因、課表預覽對年級標準 ----------
import { parseKeywords, setCreditKeywords, whyText, creditedWeekly, creditedWeeklyText } from '../app/credits.js';
import { creditRulesOf } from '../src/index.js';

test('#210 規則：關鍵字頓號逗號空白都能分隔；和預設相同時存 null；設定頁沒有時段表', () => {
  assert.deepEqual(parseKeywords('彈性、充實,自主學習　社團 彈性'), ['彈性', '充實', '自主學習', '社團']);
  const s = { creditRules: null };
  setCreditKeywords(s, '彈性、班會');
  assert.deepEqual(creditRulesOf(s.creditRules).keywords, ['彈性', '班會']);
  const d = { creditRules: null };
  setCreditKeywords(d, '彈性、充實、自主學習、社團、自治、(輔)、（輔）、課後');
  assert.equal(d.creditRules, null, '改回和預設一樣不算改過');
  const view = readFileSync(new URL('../app/views/settings.js', import.meta.url), 'utf8');
  assert.doesNotMatch(view, /credit-slot/, '使用者 2026-12-28：時段表拿掉，回歸看課名');
  assert.doesNotMatch(view, /第 8、9 節不算/, '節次說明跟著設定走，不寫死');
});

test('#210 無學分的原因寫成老師看得懂的話', () => {
  assert.equal(whyText('keyword', '彈性學習', null), '課名含「彈性」');
  assert.equal(whyText('setting', '國文', null), '手動設為不算學分');
  assert.equal(whyText(null, '國文', null), '');
});

test('#210 每週有學分節數對年級標準：多排一節有學分的課就提醒', () => {
  const d = demoData();
  const v = { cells: {} };
  // 虛構：週一～週五第 1～6 節共 30 節國文、週三第 6、7 節社團活動（課名含社團）、週五第 7 節彈性
  for (let wd = 1; wd <= 5; wd++) { v.cells[wd] = {}; for (let p = 1; p <= 6; p++) v.cells[wd][p] = { subject: '國文' }; }
  v.cells[3][6] = { subject: '社團活動' }; v.cells[3][7] = { subject: '社團活動' }; v.cells[5][7] = { subject: '彈性學習' };
  v.cells[1][7] = { subject: '數學' };
  const w = creditedWeekly(d, v, 11);
  assert.deepEqual(w, { odd: 30, even: 30, expected: 30, ok: true });
  assert.equal(creditedWeeklyText(w, '高二'), '✓ 有學分 30 節');
  v.cells[2][7] = { subject: '英文' };
  const over = creditedWeekly(d, v, 11);
  assert.equal(over.ok, false);
  assert.equal(creditedWeeklyText(over, '高二'), '! 有學分 31 節，高二應 30 節');
  // 老師把英文那一門標成不算 → 對了
  assert.equal(creditedWeekly(d, v, 11, { subjectSettings: { 英文: { credited: false } } }).ok, true);
});

import { settingsView } from '../app/views/settings.js';
test('#210 設定頁「哪些課沒有學分」：只有關鍵字輸入框；改過才出現還原預設', () => {
  const d = demoData();
  const cls = d.classes.find((c) => c.id === d.currentClassId);
  const page = () => String(settingsView({ data: d, rev: Math.random(), ui: {} }, cls, compute(d, cls, 1)));
  let out = page();
  assert.match(out, /<h2>學分怎麼算<\/h2>/);
  assert.match(out, /<h3 class="sub-head">哪些課沒有學分 <\/h3>/);
  // 審稿「這裡排版很亂」：三張卡併成一張，不再有「看下面的課名規則」這種前後顛倒的說明
  assert.doesNotMatch(out, /每週學分規則（檢核用）|看下面的課名規則/);
  assert.match(out, /<h3>每學期應有學分 <\/h3>/);
  assert.match(out, /data-action="sem-credit" data-key="3-2"/);
  // 科目表：表頭寫「納入檢核」，每列只放方塊；有全選按鈕
  assert.match(out, /data-action="pick-group" data-group="credited"/);
  assert.match(out, /data-pick="credited"/);
  assert.doesNotMatch(out, /data-action="subj-credited"[^>]*> 納入檢核<\/label>/);
  // 規則卡在科目表前面
  assert.ok(out.indexOf('id="credit-rules"') < out.indexOf('id="credit-stats"'));
  assert.match(out, /data-action="credit-kw"/);
  assert.doesNotMatch(out, /credit-slot|credit-slots/);
  assert.match(out, /只看課表上的課名，不看排在星期幾、第幾節/);
  assert.doesNotMatch(out, /data-action="credit-rules-reset"/);
  setCreditKeywords(d.settings, '彈性、班會');
  out = page();
  assert.match(out, /data-action="credit-rules-reset"/);
});

// ---------- 調課單預覽：合併筆數、整份檔說明收成一行、同一張單只在一組、兩聯不一致自成一組 ----------
import { mergeFileWarnings, combineMoves } from '../app/importbatch.js';
import { reviewBlock, sheetCauses, groupOf, CAUSES } from '../app/views/mvreview.js';

test('調課單預覽：多個檔都有「由 PDF 讀出」只寫一行，檔名收起來；有班名的說明照舊逐檔', () => {
  const f = (fileName, warnings) => ({ fileName, preview: { warnings } });
  const pdf = { severity: 'info', code: 'pdf_source', message: '這份調課單由 PDF 讀出' };
  const out = mergeFileWarnings([f('a.pdf', [pdf]), f('b.pdf', [pdf, { severity: 'warning', code: 'x', className: '高一甲', message: '高一甲：虛構提醒' }]), f('c.docx', [])]);
  assert.deepEqual(out.map((w) => w.message), ['2 個檔由 PDF 讀出', 'b.pdf：高一甲：虛構提醒']);
  assert.deepEqual(out[0].files, ['a.pdf', 'b.pdf']);
  // 只有一個檔有：照舊在前面加檔名
  assert.deepEqual(mergeFileWarnings([f('a.pdf', [pdf]), f('c.docx', [])]).map((w) => w.message), ['a.pdf：這份調課單由 PDF 讀出']);
});

test('調課單預覽：同一張單各列原因不同時整張歸在最前面那一組，不會出現兩次；兩聯不一致自成一組', () => {
  const r = (n, sheetId, cause) => ({ key: `0|m${n}`, sheetId, className: '高一甲', status: 'mismatch', cause, sheetHeld: true, message: `虛構 ${n}`, from: { date: '2026-10-05', period: n }, to: { date: '2026-10-06', period: n } });
  const rows = [r(1, 'S1', 'subject'), r(2, 'S1', 'copies'), r(3, 'S2', 'version')];
  const causes = sheetCauses(rows);
  assert.equal(groupOf(causes, rows[0]), 'copies');
  assert.equal(groupOf(causes, rows[2]), 'version');
  assert.ok(CAUSES.findIndex(([k]) => k === 'copies') < CAUSES.findIndex(([k]) => k === 'subject'));
  const out = String(reviewBlock({ rows, pairs: [], many: false }, rows, 5, new Set()));
  assert.match(out, /教師聯與班級通知單內容不一致（2 筆）/);
  assert.doesNotMatch(out, /科目與課表不符/);
  assert.equal(out.match(/data-id="0\|m1,0\|m2"/g)?.length, 1, 'S1 整張只出現一次');
});

test('調課單預覽：拿掉的教師聯重複寫在副標題', () => {
  const src = readFileSync(new URL('../app/views/importview.js', import.meta.url), 'utf8');
  assert.match(src, /同一筆的教師聯另有 \$\{mv\.duplicates\} 份，已合併，不重複算/);
  const file = (fileName, n) => ({ fileName, preview: { warnings: [], stats: { teacherDuplicates: n } }, rows: [], unmatched: [], check: {}, ignored: [], temp: [] });
  assert.equal(combineMoves([file('a.docx', 3), file('b.pdf', 2), file('c.pdf')]).duplicates, 5);
});

test('#204 頁首「目前查看」選高三：第 3 步行事曆只列高三，不再有第二個年級選單', () => {
  const d = demoData();
  const page = calPage(d, { calView: 'grade', cross: true, range: { grade: 3 } });
  assert.match(page, /・高三<\/h2>/);
  assert.match(page, /年級：高三（跟著頁首「目前查看」）/);
  assert.doesNotMatch(page, /data-key="calGrade"/);
  assert.doesNotMatch(gridHead(page), /高一|高二/);
  // 頁首是全校：照舊可以在頁面裡選年級
  assert.match(calPage(d, { calView: 'grade', cross: true, range: null }), /data-key="calGrade"/);
});

test('審稿回饋：只看一個年級時呈現方式不寫「年級並排」，改寫「每天一列」；全校才寫年級並排', () => {
  const d = demoData();
  const g3 = calPage(d, { calView: 'grade', calGrade: '3' });
  assert.match(g3, /data-value="grade" aria-pressed="true">每天一列<\/button>/);
  assert.doesNotMatch(g3, />年級並排</);
  const all = calPage(d, { calView: 'grade' });
  assert.match(all, /data-value="grade" aria-pressed="true">年級並排<\/button>/);
});

test('審稿回饋：行事曆項目卡精簡成一行（flex 換行、不是一項一行的 grid），兩種算法結果相同時不重複列出', () => {
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  // 一項仍只佔一行；類別標籤固定寬、說明一律靠左（審稿意見 12/28「應該要一律向左對齊」）
  assert.match(css, /\.cal-chip \{ display: grid; grid-template-columns: 4\.5em minmax\(0, ?1fr\) auto;/);
  assert.match(css, /\.cal-chip > \.chip-main \{ display: flex; flex-wrap: wrap;/);
  assert.match(css, /\.cal-grid :is\(th, td\) \{ text-align: left; \}/);
  const d = demoData();
  const list = calPage(d, { calView: 'list' });
  for (const m of list.matchAll(/<div class="small muted mode-effect">([\s\S]*?)<\/div>/g)) {
    const parts = [...m[1].matchAll(/：([^<]*)<\/span>/g)].map((x) => x[1]);
    assert.notEqual(parts[0], parts[1], '兩種算法一樣時不該列出');
  }
});
