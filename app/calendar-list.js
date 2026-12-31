// 行事曆清單（全校總表）：列出、手動新增、編輯、刪除、採用待確認項目。
// 全校項目存在 data.school.calendar（dayMarks／periodMarks／pending／removed）；
// 課表頁點格子標的單班項目存在班級裡，一併列出；在清單改過就搬到全校，適用範圍仍是那一班。
// 扣除清單（使用者 2026-12-23）：每一筆可單獨指定「實際有上課」扣不扣（actual）、刪掉的可復原（trash）、
// 始業式與休業式是清單上的「自動」兩列（設定存在 data.settings.ceremonies）。
import { classKeyOf, marksOf, modeRulesOf, normGrade, syncCalendar, uid } from './model.js';
import { calRulesOf } from '../src/calendar-rules.js';
import { eachDay, isValidDate, toDayNumber, weekdayOf } from '../src/date.js';
import { DEFAULT_OPENING_PERIODS, halfDayPeriods, officialModeOf } from '../src/constants.js';
import { morningOnly } from '../src/engine.js';
import { taiwanDate } from '../src/report/model.js';

export const markKey = (m) => `${m.source}|${m.date}`;
// 行事曆匯入的，和依判讀規則推出來的（rule:）：改了記成已修改、刪了重整也不會回來
export const isImported = (m) => /^(ics|rule):/.test(String(m.source ?? ''));

const calOf = (data) => {
  const cal = data.school.calendar;
  cal.pending ??= [];
  cal.removed ??= [];
  cal.trash ??= [];
  return cal;
};

// ---------- 單筆指定：這天算不算上課 ----------
const typeOf = (m) => m.type ?? m.kind;
const hasPin = (m) => typeof m?.actual === 'boolean';
const pinOf = (m) => (hasPin(m) ? { actual: m.actual, ...(m.actualAt ? { actualAt: m.actualAt } : {}) } : {});
/** 清單與開關看哪一種算法的勾選：正式判定算法；「照學分算」不扣任何日子，看「到校都算」 */
export const ruleModeOf = (data) => { const m = officialModeOf(data.settings.officialMode); return m === 'loose' ? 'broad' : m; };
/** 這個類別在「計算設定」那一欄有沒有勾 */
export const categoryDeducts = (data, type) => modeRulesOf(data)[ruleModeOf(data)].includes(type);
/** 清單上的這一筆扣不扣 */
export const deductsActual = (data, e) => (hasPin(e) ? e.actual : categoryDeducts(data, e.type));
/** 會讓「到校都算」和類別勾選不同的才標「單筆指定」 */
export const isPinned = (data, e) => hasPin(e) && e.actual !== modeRulesOf(data).broad.includes(e.type);
/** 切開關的結果：和類別一樣就回到跟類別（null、undefined 也是） */
const switchTo = (data, type, value, now) => (typeof value !== 'boolean' || value === categoryDeducts(data, type) ? {} : { actual: value, actualAt: taiwanDate(now) });
const withPin = (m, pin) => {
  const { actual, actualAt, ...rest } = m;
  return { ...rest, ...pin };
};

// ---------- 始業式、休業式（清單上的「自動」列） ----------
export const CEREMONY_NAMES = Object.freeze({ opening: '始業式', closing: '休業式' });
const ceremonyDate = (data, which) => (which === 'opening' ? data.semester.startDate : data.semester.endDate);
const ceremonyPeriods = (data, which) => (which === 'opening' ? [...DEFAULT_OPENING_PERIODS] : halfDayPeriods(data.settings.amLast).am);

function ceremonyEntry(data, which, cfg) {
  const raw = cfg?.periods === undefined ? ceremonyPeriods(data, which) : cfg.periods;
  return {
    ref: { store: 'ceremony', which }, date: cfg?.date ?? ceremonyDate(data, which), endDate: null,
    periods: raw?.length ? raw.map(Number) : null, type: which, label: CEREMONY_NAMES[which], followWeekday: null,
    grades: null, classes: null, source: 'auto', auto: true, manual: false, edited: false, reason: '', pending: false,
    actual: hasPin(cfg) ? cfg.actual : null, actualAt: cfg?.actualAt ?? null,
  };
}

function setCeremony(data, which, cfg) {
  const next = { ...(data.settings.ceremonies ?? {}) };
  if (cfg === false || (cfg && Object.keys(cfg).length)) next[which] = cfg;
  else delete next[which];
  data.settings.ceremonies = next;
}

/**
 * 自動扣除的始業式、休業式。行事曆裡已經有這一類的項目、或使用者停用時不列。
 * cls 有給：以這一班套得到的標記判斷；沒給（全校清單）：只看全校都適用的標記。
 */
export function ceremonyEntries(data, cls = null) {
  if (!data.semester?.startDate || !data.semester?.endDate) return [];
  let marks;
  if (cls) marks = marksOf(data, cls);
  else {
    const all = (m) => !m.grades?.length && !m.classes?.length;
    const cal = data.school?.calendar ?? {};
    marks = { dayMarks: (cal.dayMarks ?? []).filter(all), periodMarks: (cal.periodMarks ?? []).filter(all) };
  }
  const present = new Set([...marks.dayMarks, ...marks.periodMarks].map(typeOf));
  return Object.keys(CEREMONY_NAMES)
    .filter((w) => !present.has(w) && data.settings.ceremonies?.[w] !== false && !(w === 'opening' && calRulesOf(data.settings).activity))
    .map((w) => ceremonyEntry(data, w, data.settings.ceremonies?.[w]));
}

/** 修改自動列的日期、節次。和預設一樣的不存。回傳錯誤訊息；null＝已存 */
function saveCeremony(data, which, v, pin) {
  if (!isValidDate(v.date ?? '')) return '請填日期';
  if (v.date < data.semester.startDate || v.date > data.semester.endDate) return `${CEREMONY_NAMES[which]}日期要在學期內`;
  const periods = (v.periods ?? []).map(Number).sort((a, b) => a - b);
  const same = periods.join() === ceremonyPeriods(data, which).join();
  setCeremony(data, which, { ...(v.date !== ceremonyDate(data, which) ? { date: v.date } : {}), ...(same ? {} : { periods }), ...pin });
  return null;
}

/** 切開關：value＝true 扣、false 不扣、null 跟類別。只切開關不算修改（不標 edited） */
export function setActual(data, ref, value, { now = new Date() } = {}) {
  if (ref.store === 'ceremony') {
    const cfg = data.settings.ceremonies?.[ref.which];
    if (cfg === false) return false;
    setCeremony(data, ref.which, withPin(cfg ?? {}, switchTo(data, ref.which, value, now)));
    return true;
  }
  const { list } = storeOf(data, ref);
  const m = list?.[ref.i];
  if (!m) return false;
  list[ref.i] = withPin(m, switchTo(data, typeOf(m), value, now));
  return true;
}


function storeOf(data, ref) {
  if (ref.store === 'clsDay' || ref.store === 'clsPeriod') {
    const c = data.classes.find((x) => x.id === ref.classId);
    return { list: ref.store === 'clsDay' ? c?.dayMarks : c?.periodMarks, cls: c };
  }
  const cal = calOf(data);
  return { list: { day: cal.dayMarks, period: cal.periodMarks, pending: cal.pending }[ref.store], cls: null };
}

export const byDate = (a, b) => a.date.localeCompare(b.date) || (a.periods?.[0] ?? -1) - (b.periods?.[0] ?? -1) || a.label.localeCompare(b.label);

/** 考完就放學嗎：有寫照寫；沒寫時考試全在上午就是（使用者 2026-12-28 通案，和引擎同一規則） */
const dismissNow = (data, m) => (m.kind ?? m.type) === 'exam' && !!m.periods?.length && (m.dismiss ?? morningOnly(m.periods, data.settings?.amLast));

/** 全部項目，依日期、節次排序 */
export function listEntries(data) {
  const out = [];
  const add = (m, ref, extra = {}) => out.push({
    ref, date: m.date, endDate: m.endDate ?? null, periods: m.periods?.length ? m.periods.map(Number) : null,
    type: m.type ?? m.kind, label: m.label ?? '', followWeekday: m.followWeekday ?? null,
    grades: m.grades?.length ? m.grades.map(Number) : null, classes: m.classes?.length ? m.classes : null,
    source: m.source ?? '', edited: !!m.edited, reason: m.reason ?? '', pending: ref.store === 'pending',
    manual: !!m.manual, took: m.took ?? null, actual: hasPin(m) ? m.actual : null, actualAt: m.actualAt ?? null, ...(dismissNow(data, m) ? { dismiss: true } : {}), ...(m.dismiss == null && dismissNow(data, m) ? { dismissAuto: true } : {}), ...extra,
  });
  const cal = data.school?.calendar ?? {};
  // 固定行事表（第 20 項）：手動填的日期蓋過的行事曆項目不列（也不扣）；固定表產生的扣除項目列出來，到固定行事表改
  const fx = data.school?.fixedMarks ?? {};
  const off = new Set(fx.off ?? []);
  const live = (m) => !off.has(`${m.source}|${m.date}`);
  (cal.dayMarks ?? []).forEach((m, i) => live(m) && add(m, { store: 'day', i }));
  (cal.periodMarks ?? []).forEach((m, i) => live(m) && add(m, { store: 'period', i }));
  (cal.pending ?? []).forEach((m, i) => live(m) && add(m, { store: 'pending', i }));
  [...(fx.dayMarks ?? []), ...(fx.periodMarks ?? [])].forEach((m, i) => add(m, { store: 'fixed', i, which: m.fixed }, { fixedItem: m.fixed }));
  for (const c of data.classes ?? []) {
    (c.dayMarks ?? []).forEach((m, i) => add(m, { store: 'clsDay', i, classId: c.id }, { classes: [c.name] }));
    (c.periodMarks ?? []).forEach((m, i) => add(m, { store: 'clsPeriod', i, classId: c.id }, { classes: [c.name] }));
  }
  return out.sort(byDate);
}

/** 這一班套得到的項目（扣除清單用）：班級手動標記、適用的全校項目、始業式休業式。不含待確認與補課日 */
export function entriesForClass(data, cls) {
  const real = data.classes.find((c) => c.id === cls.id) ?? cls;
  const excluded = new Set(real.calendarExcluded ?? []);
  const grade = normGrade(real.grade ?? data.school?.classes?.[real.classKey]?.grade);
  const mine = (e) => {
    if (e.pending || e.type === 'makeup') return false;
    if (e.ref.store === 'clsDay' || e.ref.store === 'clsPeriod') return e.ref.classId === real.id;
    if (excluded.has(e.source)) return false;
    if (e.classes) return e.classes.some((n) => classKeyOf(n) === real.classKey);
    if (e.grades) return grade != null && e.grades.includes(grade);
    return true;
  };
  return [...listEntries(data).filter(mine), ...ceremonyEntries(data, real)].sort(byDate);
}

/** 班名 → 年級 1～3（先看全校課表，沒有就看班名） */
export function gradeOfName(data, name) {
  const g = normGrade(data.school?.classes?.[classKeyOf(name)]?.grade);
  if (g != null) return g;
  const i = '一二三'.indexOf(/^高([一二三])/.exec(name)?.[1] ?? '?');
  return i < 0 ? null : i + 1;
}

/** 這筆項目會不會套到某年級（全校項目算每個年級） */
export function appliesToGrade(data, e, grade) {
  if (e.classes) return e.classes.some((n) => gradeOfName(data, n) === grade);
  return !e.grades || e.grades.includes(grade);
}

/** 已被使用者改過、刪掉的行事曆原始項目；重新匯入時不要蓋回來。回傳這次新擋下的代碼（原本就擋著的回傳 null） */
function block(data, m) {
  const cal = calOf(data);
  const key = m.origin ?? (isImported(m) ? markKey(m) : null);
  if (!key || cal.removed.includes(key)) return null;
  cal.removed.push(key);
  return key;
}

/** 刪除＝當作沒有這件事（實際上課、應上課都不再扣）。留一份在 trash，可復原 */
function deleteEntryRaw(data, ref, { now = new Date() } = {}) {
  const cal = calOf(data);
  const deletedAt = taiwanDate(now);
  if (ref.store === 'ceremony') {
    const cfg = data.settings.ceremonies?.[ref.which];
    if (cfg === false) return false;
    cal.trash.push({ store: 'ceremony', which: ref.which, mark: cfg ?? null, deletedAt });
    setCeremony(data, ref.which, false);
    return true;
  }
  const { list } = storeOf(data, ref);
  const m = list?.[ref.i];
  if (!m) return false;
  cal.trash.push({ store: ref.store, ...(ref.classId ? { classId: ref.classId } : {}), mark: m, blocked: block(data, m), deletedAt });
  list.splice(ref.i, 1);
  return true;
}

/** 「已刪除」清單：index 給 restoreEntry 用 */
export function listTrash(data) {
  return (data.school?.calendar?.trash ?? []).map((t, index) => {
    const base = { index, deletedAt: t.deletedAt };
    if (t.store === 'ceremony') return { ...ceremonyEntry(data, t.which, t.mark), ...base };
    const m = t.mark;
    const cls = t.classId ? data.classes.find((c) => c.id === t.classId) : null;
    return {
      ...base, date: m.date, endDate: m.endDate ?? null, periods: m.periods?.length ? m.periods.map(Number) : null,
      type: typeOf(m), label: m.label ?? '', source: m.source ?? '', manual: !!m.manual, edited: !!m.edited,
      grades: m.grades?.length ? m.grades.map(Number) : null, classes: cls ? [cls.name] : m.classes?.length ? m.classes : null,
      actual: hasPin(m) ? m.actual : null, actualAt: m.actualAt ?? null,
    };
  });
}

/** 復原一筆已刪除的項目。回傳錯誤訊息；null＝已復原 */
function restoreEntryRaw(data, index) {
  const cal = calOf(data);
  const t = cal.trash[index];
  if (!t) return '找不到這筆項目，請重新整理清單';
  if (t.store === 'ceremony') setCeremony(data, t.which, t.mark ?? {});
  else {
    const { list } = storeOf(data, { store: t.store, classId: t.classId });
    if (!list) return '原本的班級已經刪除，無法復原';
    list.push(t.mark);
    if (t.blocked) cal.removed = cal.removed.filter((k) => k !== t.blocked);
  }
  cal.trash.splice(index, 1);
  return null;
}

// ---------- 對話框的勾選（畫面上的勾選 ↔ 存檔值） ----------
export const ALL_PERIODS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * 對話框勾選狀態 → 存檔用的值。畫面上節次全勾＝整天（存空陣列）；一節都沒勾記成 periodsNone，不能存。
 * 適用範圍：全校、年級、班級都沒勾記成 scopeNone，不能存。
 */
export function formEntry(v) {
  const whole = (list) => (list.length === ALL_PERIODS.length ? [] : list);
  const makeup = v.type === 'makeup';
  if (v.byGrade && !makeup) {
    return { ...v, periods: [], grades: [], classes: [], periodsNone: Object.values(v.byGrade).some((x) => !x.length), scopeNone: false,
      byGrade: Object.fromEntries(Object.entries(v.byGrade).map(([g, list]) => [g, whole(list)])) };
  }
  return { ...v, periods: whole(v.periods), periodsNone: !makeup && !v.periods.length, scopeNone: !v.allSchool && !v.grades.length && !v.classes.length };
}

/** 勾選的節次剛好是哪一顆快捷鈕：'all'｜'am'｜'pm'｜''（half＝{ am, pm }） */
export function quickPressed(picked, half) {
  const same = (list) => list.length === picked.length && list.every((p) => picked.includes(p));
  return same(ALL_PERIODS) ? 'all' : same(half.am) ? 'am' : same(half.pm) ? 'pm' : '';
}

/**
 * 「全校」與年級、班級的連動。clicked：剛剛點的是 'all'｜'grade'｜'class'。
 * 改選年級或班級就取消全校；三個年級都勾＝全校。
 */
export function pickScope({ allSchool, grades, classes }, clicked) {
  if (clicked === 'all') return allSchool ? { allSchool: true, grades: [], classes: [] } : { allSchool, grades, classes };
  if (grades.length === 3) return { allSchool: true, grades: [], classes };
  if (clicked === 'class' && !classes.length && !grades.length) return { allSchool: true, grades, classes };
  return { allSchool: false, grades, classes };
}

/** 表單值 → 錯誤訊息（null＝可以存）；semester 有起訖時，整段都在學期外的也擋（多半是年份打錯） */
export function checkValues(v, semester = null) {
  if (!isValidDate(v.date ?? '')) return '請填日期';
  if (v.endDate && !isValidDate(v.endDate)) return '結束日期不正確';
  if (v.endDate && v.endDate < v.date) return '結束日期不能早於開始日期';
  if (toDayNumber(v.endDate || v.date) - toDayNumber(v.date) > 366) return '日期範圍超過一年，請檢查結束日期的年份';
  if (semester?.startDate && semester?.endDate && (v.date > semester.endDate || (v.endDate || v.date) < semester.startDate)) return `日期不在學期內（${semester.startDate}～${semester.endDate}），請檢查年份`;
  if (!v.type) return '請選類別';
  if (v.periodsNone) return '請選節次（整天請按「整天」）';
  if (v.scopeNone) return '請選適用年級（全校，或高一、高二、高三）';
  if (v.type === 'makeup' && !v.followWeekday) return '補課日要指定上星期幾的課';
  if (v.byGrade && v.type !== 'makeup') {
    const lists = Object.values(v.byGrade);
    if (!lists.length) return '分年級設定節次時，至少要勾一個年級';
    if (lists.some((x) => x.length) && !periodDates(v).length) return '指定節次時，日期範圍裡至少要有一個週一到週五';
    return null;
  }
  if (v.type !== 'makeup' && v.periods?.length && !periodDates(v).length) return '指定節次時，日期範圍裡至少要有一個週一到週五';
  return null;
}

/** 分年級設定 → 節次相同的年級併成一組：[{ grades, periods }] */
export function gradeGroups(byGrade) {
  const groups = new Map();
  for (const [g, list] of Object.entries(byGrade)) {
    const periods = list.map(Number).sort((a, b) => a - b);
    const key = periods.join();
    if (!groups.has(key)) groups.set(key, { grades: [], periods });
    groups.get(key).grades.push(Number(g));
  }
  return [...groups.values()].map((x) => ({ ...x, grades: x.grades.sort((a, b) => a - b) }));
}

const periodDates = (v) => eachDay(v.date, v.endDate || v.date).filter((d) => weekdayOf(d) <= 5);

const listText = (list) => JSON.stringify([...(list ?? [])].map(String).sort());

/** 表單內容和原本這一筆一樣（只切了開關或什麼都沒改） */
function sameContent(data, ref, m, v, label) {
  const cls = ref.classId ? data.classes.find((c) => c.id === ref.classId) : null;
  return m.date === v.date && (m.endDate ?? m.date) === (v.endDate || v.date) && typeOf(m) === v.type && (m.label ?? '') === label
    && listText(m.periods) === listText(v.type === 'makeup' ? [] : v.periods)
    && listText(cls ? [cls.name] : m.classes) === listText(v.classes)
    && listText(m.classes?.length ? [] : m.grades) === listText(v.classes?.length ? [] : v.grades)
    && String(m.followWeekday ?? '') === String(v.type === 'makeup' ? v.followWeekday ?? '' : '')
    && (m.dismiss ?? null) === (isPartialExam(v) ? !!v.dismiss : (m.dismiss ?? null));
}

/**
 * 新增（ref 為 null）或修改一筆。回傳錯誤訊息；null＝已存。
 * v = { date, endDate, periods: number[]（空＝整天）, type, label, followWeekday, grades: number[], classes: string[], actual, byGrade? }
 * v.byGrade：分年級設定節次 { 年級: number[] }（有給就不看 periods、grades、classes）；節次不同的年級各存一筆。
 * v.actual：true 扣、false 不扣、null 跟類別、沒給＝維持原本的指定。
 */
/** 考完就放學只對有指定節次的考試有意義（整天考本來就整天不計入） */
const isPartialExam = (v) => v.type === 'exam' && (v.periods ?? []).length > 0 && (v.periods ?? []).length < ALL_PERIODS.length;

function saveEntryRaw(data, ref, v, { typeName = '', now = new Date() } = {}) {
  const error = checkValues(v, data.semester);
  if (error) return error;
  const cal = calOf(data);
  const label = String(v.label ?? '').trim() || typeName || v.type;
  const byGrade = v.type === 'makeup' ? null : v.byGrade ?? null;
  /** 表單指定 → 標記上的欄位；和原本相同時保留原本的指定日期 */
  const pinFrom = (m) => (v.actual === undefined || (hasPin(m) && m.actual === v.actual) ? pinOf(m)
    : v.actual === null || v.type === 'makeup' ? {} : { actual: v.actual, actualAt: taiwanDate(now) });
  let old = null;
  let oldPin = null;   // 始業式、休業式自動列改成一般項目時，原本的指定要帶著走
  if (ref?.store === 'ceremony') {
    const cfg = data.settings.ceremonies?.[ref.which];
    if (cfg === false) return '找不到這筆項目，請重新整理清單';
    const plain = v.type === ref.which && !byGrade && !v.grades?.length && !v.classes?.length && (!v.endDate || v.endDate === v.date)
      && (label === CEREMONY_NAMES[ref.which] || !String(v.label ?? '').trim());
    if (plain) return saveCeremony(data, ref.which, v, pinFrom(cfg));
    oldPin = cfg ?? null;
    // 換了類別＝自動列不要了（可從「已刪除」復原）；同類別只是加了範圍或事由，其他班仍照自動列扣
    if (v.type !== ref.which) deleteEntry(data, ref, { now });
  } else if (ref) {
    const { list } = storeOf(data, ref);
    old = list?.[ref.i];
    if (!old) return '找不到這筆項目，請重新整理清單';
    if (ref.store !== 'pending' && !byGrade && sameContent(data, ref, old, v, label)) {
      list[ref.i] = withPin(old, pinFrom(old));
      return null;
    }
    list.splice(ref.i, 1);
  }
  const origin = old ? old.origin ?? (isImported(old) ? markKey(old) : null) : null;
  const imported = old && isImported(old);
  const base = {
    label,
    ...pinFrom(old ?? oldPin),
    source: imported ? old.source : `manual:${uid('m')}`,
    ...(imported ? { edited: true, origin } : { manual: true, ...(origin ? { origin } : {}) }),
    // 「改成扣節數」做出來的手動項目：記住原本那筆照常上課的行事（下方收合區塊就不再列它）
    ...((v.took ?? old?.took) ? { took: v.took ?? old.took } : {}),
  };
  // 原本是行事曆項目但改成手動來源時（例如單班已調整的副本），仍記住原始項目
  if (origin && !imported) block(data, { origin });
  const groups = byGrade ? gradeGroups(byGrade).map((x) => ({ periods: x.periods, scope: { grades: x.grades } }))
    : [{
      periods: v.type === 'makeup' ? [] : (v.periods ?? []).map(Number).sort((a, b) => a - b),
      scope: v.classes?.length ? { classes: [...v.classes] } : v.grades?.length ? { grades: v.grades.map(Number) } : {},
    }];
  for (const { periods, scope } of groups) {
    if (periods.length) {
      // 考試只考部分節次時一律寫明：dismiss true 考完放學、false 考完照常上課（沒寫＝依通案，只考上午就是放學）
      const dismiss = isPartialExam({ ...v, periods }) ? { dismiss: !!v.dismiss } : {};
      for (const date of periodDates(v)) cal.periodMarks.push({ date, periods: [...periods], kind: v.type, ...dismiss, ...base, ...scope });
    } else {
      const range = v.type !== 'makeup' && v.endDate && v.endDate !== v.date ? { endDate: v.endDate } : {};
      cal.dayMarks.push({ date: v.date, ...range, type: v.type, ...(v.type === 'makeup' ? { followWeekday: Number(v.followWeekday) } : {}), ...base, ...scope });
    }
  }
  return null;
}

/** 採用待確認項目。回傳錯誤訊息（例如補課日還沒指定星期）；null＝已採用。 */
function adoptEntryRaw(data, ref) {
  const cal = calOf(data);
  const m = cal.pending[ref.i];
  if (!m) return '找不到這筆項目，請重新整理清單';
  if (m.type === 'makeup' && !m.followWeekday) return '補課日要先指定上星期幾的課';
  cal.pending.splice(ref.i, 1);
  const { reason, ...rest } = m;
  const mark = { ...rest, edited: true, origin: m.origin ?? markKey(m) };
  if (m.periods?.length) cal.periodMarks.push(mark);
  else cal.dayMarks.push(mark);
  return null;
}

// ---------- 待確認批次處理（Issue 137） ----------
/** 勾選用的鍵：用內容認，不用索引（單筆處理後索引會移動） */
export const pickKey = (e) => `${e.source}|${e.date}|${e.label}|${e.type}`;

/** 批次採用（'adopt'）或刪除（'delete'）勾選的待確認項目；由後往前處理，前面的索引才不會跑掉 */
export function batchPending(data, keys, action) {
  const want = new Set(keys);
  const hits = listEntries(data).filter((e) => (action === 'delete' || e.pending) && want.has(pickKey(e))).sort((a, b) => b.ref.i - a.ref.i);
  let done = 0, failed = 0;
  for (const e of hits) {
    if (action !== 'adopt') { deleteEntry(data, e.ref); done++; } else if (adoptEntry(data, e.ref)) failed++; else done++;
  }
  return { done, failed };
}

/** 清單勾選的幾筆一起設為不上課／照常上課（#302） */
export function batchSetActual(data, keys, value) {
  const want = new Set(keys);
  let done = 0;
  for (const e of listEntries(data).filter((x) => want.has(pickKey(x)) && !x.pending && x.type !== 'makeup' && x.ref.store !== 'fixed')) if (setActual(data, e.ref, value)) done++;
  return done;
}

/**
 * 清單勾選的幾筆一起改適用年級（#302）。grades 空陣列＝全校。
 * 待確認（採用要另外按）、固定行事表與自動列（開學日、休業式）不在這裡改。回傳改了幾筆、幾筆改不了（資料本身檢查不過）。
 */
export function batchSetGrades(data, keys, grades) {
  let done = 0, failed = 0;
  for (const key of keys) {
    // 每改一筆索引會移動，逐筆重新用內容找
    const e = listEntries(data).find((x) => pickKey(x) === key && !x.auto && !x.pending && x.ref.store !== 'fixed');
    if (!e) continue;
    const v = formEntry({ date: e.date, endDate: e.endDate ?? '', type: e.type, followWeekday: e.followWeekday ?? null, label: e.label ?? '', periods: e.periods ?? [...ALL_PERIODS], grades: [...grades], classes: [], allSchool: !grades.length, dismiss: !!e.dismiss, ...(e.took ? { took: e.took } : {}) });
    if (saveEntry(data, e.ref, v)) failed++; else done++;
  }
  return { done, failed };
}

// ---------- 重新匯入時帶過單筆指定 ----------
const startOf = (source) => /:(\d{4}-\d{2}-\d{2})$/.exec(source ?? '')?.[1] ?? null;
const eventOf = (source) => String(source ?? '').replace(/:\d{4}-\d{2}-\d{2}$/, '');

/** 學校改了日期：同一個事件（沒有代碼的事件用名稱認）在新檔裡換到別天的項目 */
function movedTargets(m, old, incoming) {
  const oldSources = new Set(old.map((x) => x.source));
  const hashed = /^ics:h[0-9a-f]{8}$/.test(eventOf(m.source));
  const fresh = incoming.filter((x) => !oldSources.has(x.source) && typeOf(x) === typeOf(m)
    && (hashed ? x.label === m.label : eventOf(x.source) === eventOf(m.source)));
  if (new Set(fresh.map((x) => x.source)).size !== 1) return [];   // 沒有、或不只一個對得到（重複事件）：不猜
  if (old.filter((x) => x.source === m.source).every((x) => x.actual === m.actual)) return fresh;
  // 同一事件只有某幾天有指定：照「事件開始後第幾天」對
  const offset = (x) => toDayNumber(x.date) - toDayNumber(startOf(x.source) ?? x.date);
  return fresh.filter((x) => offset(x) === offset(m));
}

/**
 * 舊的匯入項目上的單筆指定，要帶到新檔的哪幾筆。
 * 手動、改過、採用過的整筆保留，不在這裡。moved＝日期改了（匯入預覽要問，預設帶過去）。
 * @returns {{ key, date, type, label, actual, actualAt, moved, targets: {key,date,label}[] }[]}
 */
export function actualCarry(prev = {}, incoming = []) {
  const old = [...(prev.dayMarks ?? []), ...(prev.periodMarks ?? [])].filter((m) => isImported(m) && !m.manual && !m.edited);
  const sources = new Set(incoming.map((m) => m.source));
  return old.filter(hasPin).map((m) => {
    let targets = incoming.filter((x) => markKey(x) === markKey(m));
    const moved = !targets.length && !sources.has(m.source);
    if (moved) targets = movedTargets(m, old, incoming);
    return {
      key: markKey(m), date: m.date, type: typeOf(m), label: m.label ?? '', actual: m.actual, actualAt: m.actualAt ?? null,
      moved: moved && targets.length > 0, targets: targets.map((x) => ({ key: markKey(x), date: x.date, label: x.label ?? '' })),
    };
  });
}

/** 手動、改過、採用過的留下；刪掉和改過的原始項目擋下 */
function keptAndBlocked(prev) {
  const kept = (list) => (list ?? []).filter((m) => m.manual || m.edited);
  const day = kept(prev.dayMarks);
  const per = kept(prev.periodMarks);
  const blocked = new Set([...(prev.removed ?? []), ...[...day, ...per].map((m) => m.origin).filter(Boolean)]);
  return { day, per, fresh: (list) => (list ?? []).filter((m) => !blocked.has(markKey(m))) };
}

/** 匯入預覽用：這次匯入會帶過哪些單筆指定（不改動資料） */
export function planActualCarry(data, cal) {
  const prev = data.school?.calendar ?? {};
  const { fresh } = keptAndBlocked(prev);
  return actualCarry(prev, fresh([...(cal.dayMarks ?? []), ...(cal.periodMarks ?? [])]));
}

/**
 * 重新匯入行事曆檔：新內容取代舊的匯入項目，但保留手動新增的、改過的、採用過的，刪掉的不再出現。
 * 單筆指定跟著同一筆走；dropMoved＝日期改了、使用者選擇不帶過去的那幾筆（actualCarry 的 key）。
 * accepted：這次要採用的；pending：這次沒採用的待確認項目。
 */
export function mergeImport(prev = {}, accepted, pending, { dropMoved = [] } = {}) {
  const { day, per, fresh } = keptAndBlocked(prev);
  const newDay = fresh(accepted.dayMarks);
  const newPer = fresh(accepted.periodMarks);
  const held = fresh([...(pending.dayMarks ?? []), ...(pending.periodMarks ?? [])]);
  const drop = new Set(dropMoved);
  const pins = new Map();
  for (const c of actualCarry(prev, [...newDay, ...newPer, ...held])) {
    if (c.moved && drop.has(c.key)) continue;
    for (const t of c.targets) pins.set(t.key, pinOf(c));
  }
  const pin = (m) => (pins.has(markKey(m)) ? { ...m, ...pins.get(markKey(m)) } : m);
  return {
    dayMarks: [...day, ...newDay.map(pin)],
    periodMarks: [...per, ...newPer.map(pin)],
    pending: held.map(pin),
    removed: [...(prev.removed ?? [])],
    trash: [...(prev.trash ?? [])],
  };
}

/** 目前整天扣除的考試（第三批回饋第 10 項）：考完當天照常上課的話，應該只扣考試節次 */
export const wholeDayExams = (data) => listEntries(data).filter((e) => e.type === 'exam' && !e.pending && !e.periods?.length && deductsActual(data, e));

/**
 * 把所有整天扣除的考試改成只扣指定節次（使用者 2026-12-27：預設不變，要按了才改）。回傳改了幾筆。
 * 改一筆會重排清單，所以每次重新找；只落在週末、沒辦法指定節次的那幾筆跳過。
 */
export function examsToPeriods(data, periods) {
  const skip = new Set();
  const id = (e) => `${e.date}|${e.endDate ?? ''}|${e.label}|${(e.grades ?? []).join()}|${(e.classes ?? []).join()}`;
  let n = 0;
  for (let e = wholeDayExams(data).find((x) => !skip.has(id(x))); e && n < 200; e = wholeDayExams(data).find((x) => !skip.has(id(x)))) {
    const v = { date: e.date, endDate: e.endDate ?? '', type: 'exam', followWeekday: null, label: e.label ?? '', periods: [...periods], grades: e.grades ?? [], classes: e.classes ?? [], allSchool: !e.grades?.length && !e.classes?.length };
    if (saveEntry(data, e.ref, v, { typeName: '考試' })) skip.add(id(e)); else n++;
  }
  return n;
}

// 改了行事曆項目之後，依判讀規則推出來的項目（學期最後一天沒考年級的下午）跟著重算
/**
 * 照常上課、不扣的行事要拿來比對的鍵（使用者 2026-12-28：收合區塊每筆可「改成扣節數」）。
 * 行事曆項目用來源＋日期，重新匯入後還對得到；自動列（始業式、休業式）用類別＋日期。
 */
export const takeKey = (m) => (m.auto ? `auto:${m.type}|${m.date}` : markKey(m));

/** 已經「改成扣節數」的鍵（手動改出來的項目記著原本那筆） */
export const takenKeys = (data) => new Set(listEntries(data).map((e) => e.took).filter(Boolean));

/** 「改回不扣」：拿掉手動改出來的項目，原本那筆照常上課的行事回到收合區塊。不進「已刪除」。 */
function untakeEntryRaw(data, ref) {
  const { list } = storeOf(data, ref);
  if (!list?.[ref.i]?.took) return false;
  list.splice(ref.i, 1);
  return true;
}

const synced = (fn) => (data, ...rest) => { const r = fn(data, ...rest); syncCalendar(data); return r; };
export const deleteEntry = synced(deleteEntryRaw);
export const restoreEntry = synced(restoreEntryRaw);
export const saveEntry = synced(saveEntryRaw);
export const adoptEntry = synced(adoptEntryRaw);
export const untakeEntry = synced(untakeEntryRaw);
