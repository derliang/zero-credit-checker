// 設定頁各分頁的「還原預設值」（使用者 2026-12-30）。純函式，不碰畫面。
// 兩類分開：設定（開關、數字、字樣）一律還原；使用者自己填的內容預設保留，確認視窗裡勾了才清。
// 匯入的名冊、課表、缺曠、調課單、行事曆與手動登記一律不動。
import { aliasesOf, codesOf, removeRule, rulesOf } from './rules.js';
const removeKind = (data, kind) => { for (const r of rulesOf(data).filter((x) => x.kind === kind)) removeRule(data, r.id); };
import { emptyData, allMarkTypes, countedPeriodsOf, syncCalendar } from './model.js';
import { removeFixedItem, restoreFixedItems } from './fixed.js';
import { semesterCreditsOf } from './credits.js';
import { waitOf, WAIT_UNITS } from './final.js';
import { retentionOf, DEFAULT_KEEP_BACKUPS, DAILY_BACKUP_DAYS } from './storage.js';
import { modeLabel } from './ui.js';
import { periodsText } from '../src/wording.js';
import { creditRulesOf, officialModeOf } from '../src/index.js';
import { CAL_RULES, calRulesOf } from '../src/calendar-rules.js';
import { absentAlertOf, DELIVERY_MARKERS } from '../src/constants.js';

/** 每一頁裡「按了本頁還原預設值就改回」的設定 */
export const SECTION_KEYS = {
  rules: ['officialMode', 'calRules', 'modeRules', 'weekRule', 'weekCount', 'amLast', 'countedPeriods', 'creditRules', 'semesterCredits'],
  remind: ['near', 'absentAlert', 'defaultScope', 'defaultPage', 'homeroomClass', 'defaultSort', 'listSize'],
  school: ['schoolSummarySign', 'reportSections', 'finalWait'],
  import: ['autoSeat', 'deliveryMarkers'],
  data: ['backupKeep', 'backupDays'],
};

const DEFAULTS = emptyData().settings;

/** 有沒有改過；勾選類的清單只看內容、不看順序 */
export function isChanged(s, key) {
  const norm = (settings) => {
    // 計入的節次看實際生效的（舊存檔勾了固定不計的第 8 節不算改過）
    const v = key === 'countedPeriods' ? countedPeriodsOf(settings) : settings[key] ?? DEFAULTS[key];
    return JSON.stringify(key === 'modeRules' ? Object.fromEntries(Object.entries(v).map(([m, list]) => [m, [...list].sort()])) : v);
  };
  return norm(s) !== norm(DEFAULTS);
}

export const countedText = (s) => periodsText(countedPeriodsOf(s));

const SORT = { seat: '座號', counted: '計入缺課節數多的在前', near: '最接近 1/3 的在前' };
/** 每個設定的名稱與「現在是什麼」的寫法（確認視窗的「目前 → 改回」） */
const FIELDS = {
  officialMode: ['正式判定算法', (s) => modeLabel(officialModeOf(s.officialMode))],
  calRules: ['行事曆判讀規則', (s) => { const on = calRulesOf(s); const off = CAL_RULES.filter((r) => !on[r.key]).map((r) => r.label); return off.length ? `關掉：${off.join('、')}` : '全部開著'; }],
  modeRules: ['不上課的類別', (s, data) => { const types = allMarkTypes(data); return Object.keys(types).filter((k) => s.modeRules.broad.includes(k)).map((k) => types[k]).join('、') || '每一類都算節數'; }],
  weekRule: ['零星週與週數', (s) => (s.weekRule === 'count' ? '使用正式週數' : '按實際上課日算')],
  weekCount: ['指定週數', (s) => (s.weekCount ? `${s.weekCount} 週` : '沒有指定')],
  amLast: ['上午到第幾節', (s) => `第 ${s.amLast ?? DEFAULTS.amLast} 節`],
  countedPeriods: ['計入的節次', (s) => countedText(s)],
  creditRules: ['沒有學分的課名字樣', (s) => creditRulesOf(s.creditRules).keywords.join('、') || '沒有'],
  semesterCredits: ['每學期應有學分', (s) => { const c = semesterCreditsOf(s); return ['1', '2', '3'].flatMap((g) => [`高${'一二三'[g - 1]}上 ${c[`${g}-1`]}`, `高${'一二三'[g - 1]}下 ${c[`${g}-2`]}`]).join('・'); }],
  near: ['「預警」門檻', (s) => `≥ ${s.near.numerator}/${s.near.denominator}`],
  absentAlert: ['曠課提示節數', (s) => `${absentAlertOf(s.absentAlert)} 節`],
  defaultScope: ['打開時的範圍', (s) => (s.defaultScope === 'last' ? '上次看的班' : '全校')],
  defaultPage: ['打開時的頁面', (s) => ({ results: '檢核結果', todo: '待處理' })[s.defaultPage] ?? '首頁'],
  homeroomClass: ['我是哪一班的導師', (s) => s.homeroomClass || '不指定'],
  defaultSort: ['名單預設排序', (s) => SORT[s.defaultSort] ?? SORT.seat],
  listSize: ['名單一次顯示', (s) => ((s.listSize ?? 50) === 9999 ? '全部' : `${s.listSize ?? 50} 人`)],
  schoolSummarySign: ['全校總表印簽核欄', (s) => (s.schoolSummarySign ? '印' : '不印')],
  reportSections: ['缺課明細表預設內容', (s) => (Array.isArray(s.reportSections) ? `自選 ${s.reportSections.length} 項` : '完整版')],
  finalWait: ['缺曠定案等待期', (s) => { const w = waitOf(s); return `${w.n} ${WAIT_UNITS[w.unit]}`; }],
  autoSeat: ['名單沒座號時自動編號', (s) => (s.autoSeat ? '開' : '關')],
  deliveryMarkers: ['授課標記字樣', (s) => (s.deliveryMarkers ?? DELIVERY_MARKERS).join('、') || '沒有'],
  backupKeep: ['最近的備份保留', (s) => `${retentionOf({ settings: s }).keep} 份`],
  backupDays: ['更早的每天一份保留', (s) => `${retentionOf({ settings: s }).days} 天`],
};

/** 沒有「本頁還原預設值」、但改了會記進人工決定紀錄的設定 */
const OTHER_LABELS = {
  movesConfirmed: '確認調課單都已匯入', noMoves: '本學期沒有調課', ceremonies: '始業式與休業式', markTypes: '自訂扣除類別',
  attendanceCodes: '缺曠代號對照', fixedItems: '固定行事項目', warningNote: '預警單本校附註', schoolName: '學校名稱', signers: '簽核欄文字',
};
/** 只是畫面記住的狀態（下載視窗的勾選、提示收起），不是人工決定，清單不列 */
export const NOT_DECISIONS = new Set(['downloadPrefs', 'termSnooze', 'closingNotice', 'denomNotice', 'morningNotice', 'narrowNotice', 'weekNotice']);

/** 設定鍵 → 畫面名稱（人工決定紀錄用）；認不得的鍵寫「其他設定」，不把程式裡的英文代號印出去 */
export const settingLabel = (key) => FIELDS[key]?.[0] ?? OTHER_LABELS[key] ?? '其他設定';

const THEME = { light: '淺色', dark: '深色', system: '跟隨系統' };
const hasSubjectSettings = (c) => Object.keys(c.subjectSettings ?? {}).length > 0;

/** 使用者自己填的內容：[{ id, label, hint, clear(data) }]；沒有內容的不列 */
function userContent(data, tab) {
  const s = data.settings;
  const out = [];
  const add = (id, label, hint, clear) => out.push({ id, label, hint, clear });
  if (tab === 'rules') {
    const custom = Object.values(s.markTypes ?? {});
    if (custom.length) add('marktypes', `自訂扣除類別：${custom.join('、')}`, '勾了會刪掉這些類別（和逐一按「刪除」一樣）', (d) => { d.settings.markTypes = {}; });
    const fx = s.fixedItems ?? {};
    const added = fx.custom?.length ?? 0;
    const removed = fx.removed?.length ?? 0;
    if (added || removed) {
      add('fixed', `固定行事表：${[added && `自己新增 ${added} 項`, removed && `刪掉的內建 ${removed} 項`].filter(Boolean).join('、')}`,
        '勾了會刪掉自己新增的項目（連同它填的日期），並放回刪掉的內建項目', (d) => {
          for (const item of [...(d.settings.fixedItems?.custom ?? [])]) removeFixedItem(d, item.id);
          restoreFixedItems(d);
        });
    }
    const n = data.classes.filter(hasSubjectSettings).length;
    if (n) add('subjects', `各班手動改的學分與「納入檢核」（${n} 班）`, '勾了改回由課表推算', (d) => { for (const c of d.classes) c.subjectSettings = {}; });
  }
  if (tab === 'school') {
    if (s.schoolName) add('schoolName', `學校名稱：${s.schoolName}`, '勾了會清空', (d) => { d.settings.schoolName = ''; });
    if (s.signers) add('signers', `簽核欄：${s.signers}`, '勾了會清空', (d) => { d.settings.signers = ''; });
    if (s.warningNote) add('warningNote', `預警單本校附註：${s.warningNote}`, '勾了會清空', (d) => { d.settings.warningNote = ''; });
  }
  if (tab === 'import') {
    const codes = Object.keys(codesOf(data));
    if (codes.length) add('codes', `缺曠代碼對照：${codes.join('、')}`, '勾了只留內建代碼，已匯入的缺曠檔會重新解析', (d) => { removeKind(d, 'code'); });
    const aliases = aliasesOf(data).length;
    if (aliases) add('aliases', `調課單科目對應（${aliases} 筆）`, '勾了清掉記住的寫法，下次匯入調課單要重新確認', (d) => { removeKind(d, 'subject'); });
  }
  return out;
}

/**
 * 按下「本頁還原預設值」前先算出會改什麼。
 * @param {string} [theme] 外觀偏好（只記在這台電腦，不在資料裡）
 * @returns {{ changes: {key,label,from,to}[], extras: {id,label,hint}[], warning: string }}
 */
export function resetPlan(data, tab, theme = 'system') {
  const changes = (SECTION_KEYS[tab] ?? []).filter((k) => isChanged(data.settings, k)).map((key) => {
    const [label, text] = FIELDS[key];
    return { key, label, from: text(data.settings, data), to: text(DEFAULTS, data) };
  });
  if (tab === 'remind' && theme !== 'system') changes.push({ key: 'theme', label: '外觀', from: THEME[theme] ?? theme, to: THEME.system });
  const warning = tab === 'data' && changes.length
    ? `改回 ${DEFAULT_KEEP_BACKUPS} 份、${DAILY_BACKUP_DAYS} 天後，之後存檔時超過的舊備份會刪掉，刪掉的救不回來。` : '';
  return { changes, extras: userContent(data, tab).map(({ id, label, hint }) => ({ id, label, hint })), warning };
}

/** 照上面的計畫改資料：本頁設定改回預設，picked 裡的自填內容一併清掉。外觀偏好由呼叫端處理 */
export function applyReset(data, tab, picked = []) {
  const extras = userContent(data, tab).filter((x) => picked.includes(x.id));
  const keys = SECTION_KEYS[tab] ?? [];
  for (const k of keys) data.settings[k] = structuredClone(DEFAULTS[k]);
  for (const x of extras) x.clear(data);
  if (keys.includes('calRules')) syncCalendar(data);
}
