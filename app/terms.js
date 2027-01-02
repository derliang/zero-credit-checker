// 第 21 項：學期切換（一學期一份檔）。只放規則，不碰畫面與檔案。
// - 開新學期帶過去／清空什麼（carryOver）
// - 什麼時候提示開新學期（termPrompt）：下學期開學日之後、新學年上學期開學滿一個月之後；「之後再說」兩週後再提示
// - 舊學期唯讀：資料夾裡有比它新的學期檔才唯讀（開了新學期才鎖）
import { rulesOf } from './rules.js';
import { emptyData, emptySchool, newSchoolClass } from './model.js';
import { termOf, emptyFixedSettings } from './fixed.js';
import { termKey, termName, parseTermKey, nextTerm, ruleTermDates } from '../src/fixed-events.js';
import { addDays } from '../src/date.js';
import { sortTermKeys } from './storage.js';

export { termKey, termName, parseTermKey, nextTerm };

/** 這份資料是哪個學期（115-1） */
export const dataTermKey = (data) => termKey(termOf(data));
/** 頁首短名：115-1 */
export const shortName = (key) => key;
/** 名單：115 學年度第一學期 */
export const longName = (key) => { const t = parseTermKey(key); return t ? termName(t) : key; };

/** 開新學期時不帶過去的設定：這學期才有意義的確認、提示、下載記憶 */
const TERM_SETTINGS = ['noMoves', 'movesConfirmed', 'ceremonies', 'downloadPrefs', 'termSnooze', 'closingNotice', 'denomNotice', 'mockNotice', 'weekNotice', 'morningNotice'];

/** 同一學年換下學期（115-1 → 115-2）；換新學年時名冊預設不帶 */
export const sameSchoolYear = (from, to) => from.year === to.year;

/**
 * 精靈第 2 步的表格：每一列「帶過去／換組／依規定推算／清空」與說明。
 * 只有名冊可以選（roster），其他依規則固定。
 */
export function carryPlan(prev, to, { roster } = {}) {
  const from = termOf(prev);
  const same = sameSchoolYear(from, to);
  const r = ruleTermDates(to);
  const fx = prev.settings?.fixedItems ?? emptyFixedSettings();
  const edited = (fx.removed?.length ?? 0) + (fx.custom?.length ?? 0);
  return {
    same,
    roster: roster ?? same,
    startDate: r.startDate, endDate: r.endDate,
    fixedEdited: edited,
    file: `0學分資料-${termKey(to)}.json`,
  };
}

/**
 * 開新學期：以上學期的資料為底，產生新學期的資料。
 * 帶過去：計算設定、校名、簽核人、缺曠代碼對照、固定行事表的增刪（換成新學期那組，由 syncFixed 依學期重算）。
 * 依規定推算：開學日、休業式（syncFixed 補上）。
 * 名冊：roster＝true 才帶（班級、學生、檢核範圍；同學年預設帶、新學年預設不帶）。
 * 清空：課表、調課單、行事曆、缺曠、週課表補登、各科學分設定、待確認紀錄。
 */
export function carryOver(prev, to, { roster = sameSchoolYear(termOf(prev), to) } = {}) {
  const base = emptyData();
  const settings = { ...base.settings, ...structuredClone(prev.settings ?? {}) };
  for (const k of TERM_SETTINGS) delete settings[k];
  for (const k of ['noMoves', 'movesConfirmed', 'ceremonies']) settings[k] = base.settings[k];
  settings.fixedItems = structuredClone(prev.settings?.fixedItems ?? emptyFixedSettings());
  const out = { ...base, settings, semester: { year: to.year, term: to.term, startDate: '', endDate: '', label: termName(to) } };
  out.rules = structuredClone(rulesOf(prev).filter((r) => r.kind === 'code' && !r.scope.classKey));   // 代碼對照是全校的，帶到下學期；限班的不帶（班級換了）
  if (prev.demo) out.demo = prev.demo;
  if (roster) {
    out.school = emptySchool();
    out.classes = (prev.classes ?? []).map((c) => ({
      ...structuredClone(c),
      dayMarks: [], periodMarks: [], calendarExcluded: [], subjectSettings: {}, absences: [], rollEdits: [],
    }));
    for (const c of out.classes) {
      const sc = prev.school?.classes?.[c.classKey];
      out.school.classes[c.classKey] = newSchoolClass(sc?.className ?? c.name, { grade: sc?.grade ?? null, homeroomTeacher: sc?.homeroomTeacher ?? c.homeroomTeacher ?? '' });
    }
    out.currentClassId = out.classes.some((c) => c.id === prev.currentClassId) ? prev.currentClassId : out.classes[0]?.id ?? null;
  }
  return out;
}

/**
 * 要不要提示開新學期。current＝目前開著的學期，keys＝已有的學期檔。
 * 只有開著的是最新學期才提示；下一學期已經有檔就不提示。
 * 下學期：依規定推算的開學日（含）之後；新學年上學期：開學日加一個月（含）之後。
 * snooze＝{ next, until }：按過「之後再說」，until 之前不提示同一個學期。
 * 回傳 { next, startDate, at }（at＝開始提示的日期）或 null。
 */
export function termPrompt(current, keys, today, snooze = null) {
  const cur = parseTermKey(current);
  if (!cur) return null;
  const all = sortTermKeys([...keys, current]);
  if (all[0] !== current) return null;
  const next = nextTerm(cur);
  const nk = termKey(next);
  if (all.includes(nk)) return null;
  const { startDate } = ruleTermDates(next);
  const at = next.term === 2 ? startDate : addMonth(startDate);
  if (today < at) return null;
  if (snooze?.next === nk && today < snooze.until) return null;
  return { next: nk, startDate, at };
}
/** 「之後再說」：兩週後再提示 */
export const SNOOZE_DAYS = 14;
export const snoozeUntil = (today) => addDays(today, SNOOZE_DAYS);

function addMonth(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m, d));   // m 已是下個月（0 起算）
  if (dt.getUTCDate() !== d) dt.setUTCDate(0);   // 1/31 → 2/28
  return dt.toISOString().slice(0, 10);
}

/**
 * 精靈預先選的學期與說明：預設選下一個學期。
 * 今天已過它的開學日就說「已過…開學日」，否則說「預定…開學」。
 */
export function suggestTerm(current, today) {
  const cur = parseTermKey(current);
  const to = cur ? nextTerm(cur) : termOf({ semester: {} }, new Date(`${today}T00:00:00+08:00`));
  const { startDate } = ruleTermDates(to);
  return { to, passed: today >= startDate, startDate };
}

/** 舊學期唯讀：有比它新的學期檔，而且這次沒解除唯讀 */
export function isReadOnly(current, keys, unlocked = false) {
  if (unlocked || !current) return false;
  return sortTermKeys([...keys, current])[0] !== current;
}

/** 唯讀時仍可以按的動作：換頁、篩選、展開、下載報告與存檔、說明、配色、換資料夾。其他會改資料的一律停用 */
export const READ_ONLY_SAFE = new Set([
  'att-sort', 'att-sort-near', 'att-sort-pick', 'cal-backdrop', 'cal-cancel', 'todo-step-go', 'todo-step-close', 'cal-filter', 'cal-view', 'changes-overview',
  'class-pick', 'class-switch', 'close-menu', 'cls-open', 'cls-search', 'dash-search', 'drawer', 'drawer-close',
  'exc-class', 'exc-reason', 'export-backup', 'export-jump', 'folder-pop', 'folder-backdrop', 'folder-cancel', 'folder-change', 'folder-choose', 'folder-apply', 'folder-all', 'folder-start',
  'fx-filter', 'gcal-close', 'goto-reasons', 'goto-setup', 'help-close', 'help-open', 'home-tab', 'projection', 'mv-cal-day',
  'manual-download', 'mv-backdrop', 'mv-close', 'mv-filter', 'mv-filter-clear', 'mv-group', 'mv-kind', 'mv-day', 'mv-open', 'mv-prev', 'mv-ver', 'mv-see', 'mv-back',
  'open-ask-list', 'page-top', 'peek', 'peek-close', 'print', 'regrant', 'report', 'report-bundle', 'report-summary',
  'pick-all', 'pick-group', 'pick-class', 'pick-close', 'pick-download', 'pick-format', 'pick-mode', 'pick-open', 'pick-sec',
  'roll-export', 'roll-week', 'roll-day', 'roll-stu', 'roll-stu-step', 'roll-pick', 'slip-all', 'slip-dl', 'slip-school', 'summary-school', 'school-summary',
  'proof-run', 'proof-find', 'proof-find-clear', 'proof-close', 'proof-backdrop', 'proof-file', 'proof-originals', 'rules-export', 'rule-log', 'rule-dlg-close',
  'theme', 'todo-export', 'todo-side-go', 'tt-week', 'tt-day', 'ui', 'ui-check', 'ui-input', 'ui-toggle', 'view-school', 'use-recalled', 'sel-abs',
  'term-menu', 'term-open', 'term-new', 'term-back', 'term-unlock', 'term-unlock-cancel', 'term-close', 'tab-takeover',
  'final-unlock',
]);
/** dl-*（自訂下載視窗）都只是選要下載什麼 */
export const readOnlySafe = (action) => READ_ONLY_SAFE.has(action) || action.startsWith('dl-') || action.startsWith('tw-');
