// 第 3 步 學期與行事曆的動作（#324）：扣除清單、單筆指定、固定行事表、線上行事曆
import { halfDayPeriods } from '../../src/index.js';
import { uid, allMarkTypes, emptySchool, syncCalendar } from '../model.js';
import { CAL_RULES } from '../../src/calendar-rules.js';
import { fillVersionDates } from '../school.js';
import { raw } from '../ui.js';
import { calendarLinks } from '../gcal.js';
import { fixedRows, setFixedDates, semesterDateEdited, removeFixedItem, restoreFixedItems, addFixedItem, isRange, termOf } from '../fixed.js';
import { termRange } from '../../src/fixed-events.js';
import { refKey, schoolEntries, formPreview } from '../views/deductions.js';
import { ALL_PERIODS, formEntry, quickPressed, pickScope, saveEntry, deleteEntry, adoptEntry, checkValues, setActual, restoreEntry, batchPending, batchSetActual, batchSetGrades, takeKey, untakeEntry } from '../calendar-list.js';
import { change, render, val, cls, changeUndoable } from '../core.js';
import { toast, problem } from '../feedback.js';
import { parseRoute } from '../route.js';
import { app } from '../state.js';

/** 畫面上（篩選後）的待確認行事曆項目；給類型就只取那一類 */
const shownPendingKeys = (type = '') => [...document.querySelectorAll('[data-action="cal-pick"]')].map((x) => x.dataset.key).filter((k) => !type || k.endsWith(`|${type}`));

function batchCalendar(action) {
  const keys = shownPendingKeys().filter((k) => (app.ui.calPicked ?? []).includes(k));
  let out;
  change((data) => { out = batchPending(data, keys, action); }, { rerender: false });
  app.ui.calPicked = [];
  toast(`${action === 'adopt' ? '已採用' : '已移到「已刪除」'} ${out.done} 筆${out.failed ? `；${out.failed} 筆要先個別修改（補課日沒指定星期）` : ''}`);
  render();
}

const calRef = (d) => (d.store === 'ceremony' ? { store: 'ceremony', which: d.which } : { store: d.store, i: Number(d.i), ...(d.class ? { classId: d.class } : {}) });

/** 表單預設值（e 為清單項目；沒有就是新增） */
export const calValues = (e) => ({ date: e?.date ?? '', endDate: e?.endDate ?? '', type: e?.type ?? 'holiday', followWeekday: e?.followWeekday ?? null, label: e?.label ?? '', periods: e?.periods ?? [...ALL_PERIODS], grades: e?.grades ?? [], classes: e?.classes ?? [], allSchool: !e?.grades?.length && !e?.classes?.length, actual: e?.actual ?? null, dismiss: !!e?.dismiss });

/** 新增行事曆對話框目前勾選與填寫的內容（存檔前用 formEntry 換成存檔值） */
function readCalForm() {
  const checked = (name) => [...document.querySelectorAll(`input[name=${name}]:checked`)].map((x) => x.value);
  const has = (name) => !!document.querySelector(`input[name=${name}]`);
  const pick = checked('cal-actual')[0];
  const out = { date: val('cal-date'), endDate: val('cal-end'), type: val('cal-type'), followWeekday: Number(val('cal-follow')) || null, label: val('cal-label'), periods: has('cal-period') ? checked('cal-period').map(Number) : [...ALL_PERIODS], grades: checked('cal-grade').map(Number), classes: checked('cal-class'), allSchool: has('cal-grade-all') ? !!checked('cal-grade-all').length : true, actual: pick === 'yes' ? true : pick === 'no' ? false : null, dismiss: !!checked('cal-dismiss').length };
  if (!checked('cal-bygrade').length || out.type === 'makeup') return out;
  const prev = app.ui.calForm?.values ?? {};
  // 剛勾上「分年級」：畫面上還沒有各年級的列，用原本的年級與節次當起點
  if (!prev.byGrade) return { ...out, byGrade: Object.fromEntries((out.grades.length ? out.grades : [1, 2, 3]).map((g) => [g, out.periods])) };
  return { ...out, byGrade: Object.fromEntries(checked('cal-grade-on').map((g) => [g, checked(`cal-period-g${g}`).map(Number)])) };
}

const previewStudent = () => (parseRoute().name === 'subject' ? cls()?.students.find((x) => x.id === parseRoute().args[0]) ?? null : null);

/** 「全校」和年級、班級的勾選連動 */
function syncScope(clicked) {
  if (!document.querySelector('input[name=cal-grade-all]')) return;
  const boxes = (name) => [...document.querySelectorAll(`input[name=${name}]`)];
  const next = pickScope({ allSchool: boxes('cal-grade-all')[0].checked, grades: boxes('cal-grade').filter((x) => x.checked).map((x) => Number(x.value)), classes: boxes('cal-class').filter((x) => x.checked).map((x) => x.value) }, clicked);
  boxes('cal-grade-all')[0].checked = next.allSchool;
  for (const x of boxes('cal-grade')) x.checked = next.grades.includes(Number(x.value));
  for (const x of boxes('cal-class')) x.checked = next.classes.includes(x.value);
}

/** 行事曆對話框：讀表單、只換存檔前試算那一塊 */
function refreshCalPreview(c) {
  app.ui.calForm.values = readCalForm();
  // 整天／上午／下午：勾選剛好符合的那一顆變色
  const half = halfDayPeriods(app.data.settings.amLast);
  for (const row of document.querySelectorAll('.period-quick')) {
    const name = row.dataset.grade ? `cal-period-g${row.dataset.grade}` : 'cal-period';
    const on = quickPressed([...document.querySelectorAll(`input[name=${name}]:checked`)].map((x) => Number(x.value)), half);
    for (const b of row.querySelectorAll('button[aria-pressed]')) b.setAttribute('aria-pressed', String(b.dataset.v === on));
  }
  const box = document.getElementById('cal-preview');
  if (box) box.innerHTML = String(formPreview(app, c, app.ui.calForm.values, app.ui.calForm.ref, previewStudent()));
}

function openFxDate(id) {
  const row = fixedRows(app.data).find((r) => r.item.id === id);
  if (!row) return;
  const it = row.item;
  let entries;
  if (row.source === 'manual' && row.entries?.length) entries = row.entries.map((x) => ({ ...x }));
  else if (!row.dates.length) entries = [{}];
  else if (isRange(it)) entries = [{ date: row.dates[0], endDate: row.dates.length > 1 ? row.dates.at(-1) : '' }];
  else if (it.user || it.holiday || it.custom) entries = row.dates.map((date) => ({ date }));
  else entries = [{ date: row.dates[0] }];
  app.ui.fxDate = { id, entries, error: '' };
  render();
  document.getElementById('fx-date-title')?.focus();
}

function readFxDate() {
  const s = app.ui.fxDate;
  const all = (n) => [...document.querySelectorAll(`[name=${n}]`)].map((x) => x.value);
  const d = all('fx-d'); const e = all('fx-e'); const w = all('fx-w'); const n = all('fx-note');
  return { ...s, entries: d.map((date, i) => ({ date, endDate: e[i] || '', followWeekday: w[i] ? Number(w[i]) : null, note: n[i] ?? '' })) };
}

function saveFxDate() {
  const s = readFxDate();
  const list = s.entries.filter((x) => x.date);
  const { from, to } = termRange(termOf(app.data));
  const bad = list.find((x) => x.date < from || x.date > to || (x.endDate && (x.endDate < x.date || x.endDate > to)));
  let error = bad ? `日期要在這學期（${from}～${to}）之內，最後一天不能早於第一天` : '';
  if (!error && (s.id === 'start' || s.id === 'end')) {
    const other = s.id === 'start' ? app.data.semester.endDate : app.data.semester.startDate;
    const d0 = list[0]?.date;
    if (!d0) error = `請填${s.id === 'start' ? '開學日' : '休業式'}`;
    else if (other && (s.id === 'start' ? d0 > other : d0 < other)) error = '開學日要早於休業式';
  }
  if (error) { app.ui.fxDate = { ...s, error }; render(); return; }
  app.ui.fxDate = null;
  change((data) => { setFixedDates(data, s.id, list); if (s.id === 'start' || s.id === 'end') fillVersionDates(data); });
  toast(list.length ? '已儲存日期（手動填，重新匯入行事曆不會蓋掉）' : '已清掉日期');
}

function readFxNew() {
  const on = (n) => [...document.querySelectorAll(`[name=${n}]:checked`)].map((x) => Number(x.value));
  const deduct = document.querySelector('[name=fx-n-deduct]:checked')?.value ?? 'day';
  return { name: val('fx-n-name'), grades: on('fx-n-grade'), deduct, periods: on('fx-n-period'), term: on('fx-n-term'), keywords: val('fx-n-words') };
}

const calBatchDelClick = ({ d, a }) => {
  const keys = shownPendingKeys().filter((k) => (app.ui.calPicked ?? []).includes(k));
  app.ui.calPicked = [];
  let n = 0;
  changeUndoable((data) => { n = a === 'cal-batch-del' ? batchPending(data, keys, 'delete').done : batchSetActual(data, keys, !!d.value); },
    () => (a === 'cal-batch-del' ? `已移到「已刪除」 ${n} 筆` : `已把 ${n} 筆設為${d.value ? '不上課' : '照常上課'}`));
};

export const calendarClick = {
  'cal-view': ({ d }) => { app.ui.calView = d.value; render(); },
  'fx-batch-del': ({ d }) => {
    const ids = d.keys.split(',');
    app.ui.sel = { ...app.ui.sel, fx: [] };
    changeUndoable((data) => { for (const id of ids) removeFixedItem(data, id); }, `已刪除 ${ids.length} 個固定項目`);
  },
  // 扣除清單（行事曆）：單科明細與第 3 步共用
  'gcal-open': () => { const url = app.data.school?.calendarUrl ?? ''; app.ui.gcal = { url, ...(url ? calendarLinks(url) : {}) }; render(); },
  'gcal-close': () => { app.ui.gcal = null; render(); },
  'gcal-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.gcal = null; render(); } },
  'gcal-edit': () => { app.ui.gcal = { url: app.ui.gcal?.url ?? '' }; render(); },
  // 下載連結照常開（不擋預設動作），之後才換成第 2 步亮起
  'gcal-dl': () => { setTimeout(() => { if (app.ui.gcal) { app.ui.gcal.step = 2; render(); } }); },
  'gcal-go': () => {
    const url = document.getElementById('gcal-url')?.value.trim() ?? '';
    const out = calendarLinks(url);
    app.ui.gcal = { url, ...out };
    if (out.links && !out.secret) change((data) => { data.school ??= emptySchool(); data.school.calendarUrl = url; }); else render();
  },
  'cal-pick-all': ({ d }) => { app.ui.calPicked = d.value ? shownPendingKeys() : []; render(); },
  'cal-batch-adopt': () => { batchCalendar('adopt'); },
  'cal-batch-del': calBatchDelClick,
  'cal-batch-set': calBatchDelClick,
  'cal-batch-grade': () => {
    const chosen = [...document.querySelectorAll('input[name="bulk-grade"]:checked')].map((x) => x.value);
    if (!chosen.length) { problem('先勾要適用的年級（或全校）'); return; }
    const grades = chosen.includes('all') || chosen.length === 3 ? [] : chosen.map(Number);
    const keys = shownPendingKeys().filter((k) => (app.ui.calPicked ?? []).includes(k));
    app.ui.calPicked = []; app.ui.calGradeBulk = '';
    let out;
    changeUndoable((data) => { out = batchSetGrades(data, keys, grades); },
      () => `已把 ${out.done} 筆改成${grades.length ? grades.map((n) => ['高一', '高二', '高三'][n - 1]).join('、') : '全校'}${out.failed ? `；${out.failed} 筆要先個別修改` : ''}${out.done + out.failed < keys.length ? '；待確認、固定行事表與自動列沒有改' : ''}`);
  },
  'cal-new': ({ d, c }) => { app.ui.dedDel = ''; app.ui.calForm = { ref: null, error: '', values: calValues({ ...(d.date ? { date: d.date } : {}), ...(d.scope === 'class' ? { classes: [c.name] } : {}) }) }; render(); },
  'cal-edit': ({ d }) => {
    if (d.store === 'fixed') { openFxDate(d.which); return; }
    const ref = calRef(d);
    const found = schoolEntries(app.data).find((x) => refKey(x.ref) === refKey(ref));
    if (!found) return;
    app.ui.calForm = { ref, error: '', imported: found.source.startsWith('ics:'), values: calValues(found) }; render();
  },
  // 照常上課的行事 → 改成不上課：開對話框選年級與節次，存成手動項目（記住原本那筆）
  'cal-take': ({ d }) => {
    const ruled = d.ruled !== undefined && d.ruled !== '' ? app.data.school.calendar?.ruled?.[Number(d.ruled)]?.mark : null;
    const src = ruled ? { ...ruled, type: ruled.type ?? ruled.kind, grades: ruled.grades?.length ? ruled.grades.map(Number) : null, classes: ruled.classes?.length ? ruled.classes : null }
      : schoolEntries(app.data).find((x) => refKey(x.ref) === refKey(calRef(d)));
    if (!src) return;
    app.ui.dedDel = '';
    app.ui.calForm = { ref: null, take: takeKey(src), classes: src.classes ?? [], error: '', values: { ...calValues({ ...src, periods: src.periods?.length ? src.periods : null, grades: src.grades ?? [], classes: src.classes ?? [] }), actual: true, dismiss: false } };
    render();
  },
  'cal-untake': ({ d }) => {
    let ok = false;
    app.ui.calForm = null;
    change((data) => { ok = untakeEntry(data, calRef(d)); });
    if (ok) toast('已改回照常上課');
  },
  // 整天／上午／下午：改勾節次後只重算試算
  'cal-half': ({ d, c }) => {
    const half = halfDayPeriods(app.data.settings.amLast);
    const want = d.v === 'am' ? half.am : d.v === 'pm' ? half.pm : d.v === 'all' ? ALL_PERIODS : [];
    for (const x of document.querySelectorAll(`input[name=${d.grade ? `cal-period-g${d.grade}` : 'cal-period'}]`)) x.checked = want.includes(Number(x.value));
    refreshCalPreview(c);
  },
  'cal-cancel': () => { app.ui.calForm = null; render(); },
  'cal-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.calForm = null; render(); } },
  'cal-save': () => {
    const f = app.ui.calForm;
    const raw = readCalForm();
    const v = formEntry(f.take ? { ...raw, took: f.take } : raw);
    let error = checkValues(v, app.data.semester);
    if (!error) change((data) => { error = saveEntry(data, f.ref, v, { typeName: v.type === 'makeup' ? '補課' : allMarkTypes(data)[v.type] }); }, { rerender: false });
    if (error) { f.values = raw; f.error = error; render(); return; }
    app.ui.calForm = null; render(); toast('已儲存');
  },
  'cal-del': ({ d }) => { if (d.store === 'fixed') { openFxDate(d.which); return; } app.ui.calForm = null; app.ui.dedDel = refKey(calRef(d)); render(); },
  'fx-filter': ({ d }) => { app.ui.fxFilter = d.v ?? ''; render(); },
  'fx-del': ({ d }) => {
    const name = fixedRows(app.data).find((r) => r.item.id === d.id)?.item.name ?? '';
    changeUndoable((data) => { removeFixedItem(data, d.id); }, `已刪除「${name}」；之後也可按「還原預設項目」加回內建項目`);
  },
  'fx-restore': () => { let n = 0; change((data) => { n = restoreFixedItems(data); }); toast(n ? `已還原 ${n} 項內建項目` : '沒有刪掉的內建項目'); },
  'fx-date': ({ d }) => { openFxDate(d.id); },
  'fx-date-add': () => { app.ui.fxDate = { ...readFxDate(), error: '' }; app.ui.fxDate.entries.push({}); render(); },
  'fx-date-rm': ({ d }) => { const s0 = readFxDate(); s0.entries.splice(Number(d.i), 1); app.ui.fxDate = { ...s0, error: '' }; render(); },
  'fx-date-cancel': () => { app.ui.fxDate = null; render(); },
  'fx-date-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.fxDate = null; render(); } },
  'fx-date-clear': () => { const id = app.ui.fxDate?.id; app.ui.fxDate = null; change((data) => { setFixedDates(data, id, []); }); toast('已改回行事曆或規定的日期'); },
  'fx-date-save': () => { saveFxDate(); },
  'fx-new': () => { app.ui.fxNew = { deduct: 'day', grades: [1, 2, 3], term: [1, 2] }; render(); document.getElementById('fx-n-name')?.focus(); },
  'fx-new-cancel': () => { app.ui.fxNew = null; render(); },
  'fx-new-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.fxNew = null; render(); } },
  'fx-new-save': () => {
    const v = readFxNew();
    let error = null;
    change((data) => { error = addFixedItem(data, v, uid); }, { rerender: false });
    if (error) { app.ui.fxNew = { ...v, error }; render(); return; }
    app.ui.fxNew = null; render(); toast(`已新增固定項目「${v.name.trim()}」`);
  },
  'ded-del-cancel': () => { app.ui.dedDel = ''; render(); },
  'ded-del-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.dedDel = ''; render(); } },
  'ded-del-keep': ({ d }) => { app.ui.dedDel = ''; change((data) => { setActual(data, calRef(d), false); }); toast('已改成照常上課'); },
  'ded-del-ok': ({ d }) => { app.ui.dedDel = ''; change((data) => { deleteEntry(data, calRef(d)); }); toast('已移到「已刪除」'); },
  'ded-restore': ({ d }) => {
    let error = null;
    change((data) => { error = restoreEntry(data, Number(d.index)); });
    (error ? problem : toast)(error ?? '已復原');
  },
  // 按目前已選的那一邊不動作（不必因此變成「單筆指定」）
  'ded-set': ({ t, d }) => { if (t.getAttribute('aria-pressed') !== 'true') change((data) => { setActual(data, calRef(d), d.v === 'off'); }); },
  'ded-check': () => { document.getElementById('ded-school')?.scrollIntoView({ behavior: 'smooth' }); },
  'ded-follow': ({ d }) => { change((data) => { setActual(data, calRef(d), null); }); },
  'ded-zero': () => { app.ui.dedZero = !app.ui.dedZero; render(); },
  'ded-open': ({ d }) => { app.ui.dedOpen = app.ui.dedOpen === d.key ? '' : d.key; render(); },
  'ded-trash': () => { app.ui.dedTrash = !app.ui.dedTrash; },
  'cal-adopt': ({ d }) => {
    let error = null;
    change((data) => { error = adoptEntry(data, calRef(d)); });
    (error ? problem : toast)(error ?? '已採用，計入節數');
  },
  'sem-save': () => {
    const startDate = val('sem-start'); const endDate = val('sem-end');
    if (!startDate || !endDate || startDate > endDate) { problem('請填開學日與休業式，開學日要早於休業式'); return; }
    change((data) => { data.semester = { ...data.semester, startDate, endDate }; semesterDateEdited(data, 'startDate'); semesterDateEdited(data, 'endDate'); fillVersionDates(data); }); toast('已儲存學期日期');
  },
};

export const calendarChange = {
  // 行事曆判讀規則逐條開關（預設全開，只存關掉的）。方塊只會送 change（click 對 input 直接略過）
  'cal-rule': ({ t, d }) => {
    const on = t.checked;
    change((data) => {
      const next = { ...(data.settings.calRules ?? {}) };
      if (on) delete next[d.key]; else next[d.key] = false;
      data.settings.calRules = next;
      syncCalendar(data);
    });
    const name = CAL_RULES.find((r) => r.key === d.key)?.label ?? '規則';
    toast(on ? `已開啟「${name}」，行事曆照規則重新判讀` : `已關閉「${name}」，那些項目回到逐筆待確認`);
  },
  'cal-filter': ({ t, d }) => { app.ui[d.key] = t.value; render(); },
  // 只換試算那一塊：整頁重畫會打斷日期輸入
  'cal-field': ({ t, c }) => {
    if (!app.ui.calForm) return;
    // 切換類別或「分年級」會改版面，整個重畫
    if (t.id === 'cal-type' || t.name === 'cal-bygrade') { app.ui.calForm.values = readCalForm(); render(); return; }
    const scope = { 'cal-grade-all': 'all', 'cal-grade': 'grade', 'cal-class': 'class' }[t.name];
    if (scope) syncScope(scope);
    refreshCalPreview(c);
  },
  'cal-pick': ({ t, d }) => {
    const set = new Set(app.ui.calPicked ?? []); if (t.checked) set.add(d.key); else set.delete(d.key); app.ui.calPicked = [...set]; app.ui.armed = ''; render();
  },
  'cal-pick-type': ({ t }) => { if (t.value) { app.ui.calPicked = shownPendingKeys(t.value); app.ui.armed = ''; render(); } },
  'sem': ({ t, d }) => { change((data) => { data.semester = { ...data.semester, [d.key]: t.value }; semesterDateEdited(data, d.key); fillVersionDates(data); }); },
  'fx-new-deduct': () => { if (app.ui.fxNew) { app.ui.fxNew = readFxNew(); render(); } },
};
