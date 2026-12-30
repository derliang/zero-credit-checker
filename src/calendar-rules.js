// 行事曆判讀規則（使用者 2026-12-28 定稿，清單第 17 項）：設定頁逐條開關，預設全開。
// 規則作用在「行事曆匯入的項目」（source 以 ics: 開頭），手動新增的項目照使用者自己設的扣。
// 每條規則改了什麼都記在 cal.ruled，關掉那條規則就原樣復原（回到逐筆待確認）。
import { normalizeTitle } from './import/calendar.js';

// 固定原則（不需開關）：只看開學日～休業式；預設每天都是上課日；沒有學分課的時段不影響判定；原始資料有誤要能容錯。

export const CAL_RULES = Object.freeze([
  { key: 'activity', label: '學校活動一律照常上課', desc: '整天或幾節、全校或單班（戶外教學、教育旅行）、報名制、暫定、標題寫「停課」、開學典禮，都照常上課，請假照算。' },
  { key: 'examWholeDay', label: '期中考、期末考整天不上課', desc: '有考的年級當天整天不上課；沒考的年級照常上課。' },
  { key: 'finalDismiss', label: '學期最後一場期末考的最後一天：沒考的年級下午不上課', desc: '那天全校中午放學，沒考的年級上午照常上課，下午不上課。' },
]);
export const DEFAULT_CAL_RULES = Object.freeze(Object.fromEntries(CAL_RULES.map((r) => [r.key, true])));
export const FIXED_CAL_PRINCIPLES = Object.freeze([
  '只看開學日～休業式，學期外的事件一律忽略。',
  '行事曆上每一天預設都是正式上課日，請假照常統計。',
  '休業式上午照常上課，只有下午的節次不列入。',
  '彈性、自主學習、社團、自治活動等沒有學分的課，請假照常統計，但不影響有學分科目的 1/3 判定。',
  '標題截斷、缺結束時間、同一活動拆成多筆、年度寫錯，都照常上課，不會出錯。',
]);

/** 使用者設定 → 每條規則開或關（沒設定＝開） */
export const calRulesOf = (settings) => ({ ...DEFAULT_CAL_RULES, ...(settings?.calRules ?? {}) });

const typeOf = (m) => m.type ?? m.kind;
const imported = (m) => String(m.source ?? '').startsWith('ics:');
const LISTS = ['dayMarks', 'periodMarks', 'pending'];
const ADMIN_REASON = /行政作業/;
const ALL_GRADES = [1, 2, 3];

/** 同一場考試的標題：去掉 (Day1/3)、第幾天等字樣，才能把同一場的每一天放在一起 */
export const examSeriesName = (label) => normalizeTitle(label)
  .replace(/\(\s*(?:day\s*\d+(?:\s*\/\s*\d+)?|第?\s*[\d一二三四五]+\s*天|\d+\s*\/\s*\d+)\s*(?:\)|$)/gi, '')   // (Day1/3) (第2天) (1/2)，含沒收尾的括號
  .replace(/(?:day\s*\d+(?:\s*\/\s*\d+)?|第[\d一二三四五]+天)\s*$/i, '')
  .replace(/\s+/g, '');
const lastDateOf = (m) => m.endDate ?? m.date;

function clone(cal) {
  return { ...cal, dayMarks: [...(cal.dayMarks ?? [])], periodMarks: [...(cal.periodMarks ?? [])], pending: [...(cal.pending ?? [])], ruled: [...(cal.ruled ?? [])] };
}

/** 一條規則：挑出要拿走的項目（take，可換成別的項目 swap）、要加上的項目（add）；記下原本在哪一個清單，關掉時放回去 */
function run(cal, key, { take = null, swap = null, add = null }) {
  if (cal.ruled.some((r) => r.rule === key)) return;   // 已套用過（冪等）
  const swapped = [];
  for (const list of LISTS) {
    cal[list] = cal[list].filter((m) => {
      // 使用者採用或改過的（edited）照使用者的，不套規則
      if (!take || !imported(m) || m.ruleOf || m.edited || !take(m, list)) return true;
      cal.ruled.push({ rule: key, list, mark: m });
      const next = swap?.(m, list);
      if (next) swapped.push(next);
      return false;
    });
  }
  for (const n of swapped) cal[n.list].push({ ...n.mark, ruleOf: key });
  for (const m of add?.(cal) ?? []) {
    cal.ruled.push({ rule: key, added: true });
    (m.periods ? cal.periodMarks : cal.dayMarks).push({ ...m, ruleOf: key });
  }
}

/**
 * 套用開著的判讀規則（關著的照原樣，等於逐筆待確認）。不改原物件。
 * @param {object} cal data.school.calendar
 * @param {object} rules calRulesOf(settings)
 * @param {{ amLast?: number }} opt 上下午分界
 */
export function applyCalendarRules(cal, rules, { amLast = 4 } = {}) {
  // 學期最後一天下午那筆是由考試項目推出來的：每次都重算（考試改了、上午到第幾節改了都跟著變）
  let out = unapplyCalendarRule(clone(cal ?? {}), 'finalDismiss');
  for (const r of CAL_RULES) if (!rules[r.key]) out = unapplyCalendarRule(out, r.key);
  if (rules.activity) run(out, 'activity', { take: (m) => ['activity', 'opening'].includes(typeOf(m)) });
  if (rules.examWholeDay) {
    run(out, 'examWholeDay', {
      // 判讀不出年級、可能只是行政作業的考試留在待確認（資料矛盾才問）
      take: (m, list) => typeOf(m) === 'exam' && !m.gradesUnclear && !ADMIN_REASON.test(m.reason ?? '') && list !== 'dayMarks',
      swap: (m) => {
        const { periods, kind, reason, confidence, dismiss, ...rest } = m;
        return { list: 'dayMarks', mark: { ...rest, type: 'exam' } };
      },
    });
  }
  if (rules.finalDismiss) {
    run(out, 'finalDismiss', {
      add: (c) => {
        const finals = c.dayMarks.filter((m) => typeOf(m) === 'exam' && imported(m) && /期末/.test(m.label ?? '') && m.grades?.length && !m.classes?.length);
        if (!finals.length) return [];
        const last = finals.reduce((a, m) => (lastDateOf(m) > a ? lastDateOf(m) : a), '');
        const series = new Set(finals.filter((m) => lastDateOf(m) === last).map((m) => examSeriesName(m.label)));
        const tested = new Set(finals.filter((m) => series.has(examSeriesName(m.label)) && m.date <= last && last <= lastDateOf(m)).flatMap((m) => m.grades.map(Number)));
        // 那天另有其他年級自己的考試（整天扣）也算有考，不重複加
        for (const m of c.dayMarks) if (typeOf(m) === 'exam' && m.date <= last && last <= lastDateOf(m)) for (const g of m.grades ?? ALL_GRADES) tested.add(Number(g));
        const missing = ALL_GRADES.filter((g) => !tested.has(g));
        const pm = Array.from({ length: 7 - amLast }, (_, i) => amLast + 1 + i);
        if (!missing.length || !pm.length) return [];
        const name = [...series][0];
        const source = `rule:finalDismiss:${last}`;
        // 使用者改過的那筆（已不是規則加的）留著、刪掉的不再加回來
        if (c.periodMarks.some((m) => m.source === source) || (c.removed ?? []).includes(`${source}|${last}`)) return [];
        return [{ date: last, periods: pm, kind: 'exam', label: `${name}最後一天全校中午放學（沒考的年級下午不上課）`, source, grades: missing, classes: null }];
      },
    });
  }
  return out;
}

/**
 * 匯入預覽用：待確認的這一筆，套用後會被哪一條開著的規則決定（決定了就不用再問）。
 * activity＝照常上課；examWholeDay＝有考的年級整天不上課。沒有規則決定的回傳 null（仍要使用者確認）。
 */
export function ruleDecidingItem(item, rules) {
  const t = item.decision;
  if (rules.activity && (t === 'activity' || t === 'opening')) return 'activity';
  if (rules.examWholeDay && t === 'exam' && !item.gradesUnclear && !ADMIN_REASON.test(item.reason ?? '')) return 'examWholeDay';
  return null;
}

/** 關掉一條規則：拿掉它加的、放回它拿走的 */
export function unapplyCalendarRule(cal, key) {
  const out = clone(cal ?? {});
  if (!out.ruled.some((r) => r.rule === key)) return out;
  for (const list of LISTS) out[list] = out[list].filter((m) => m.ruleOf !== key);
  for (const r of out.ruled) if (r.rule === key && !r.added) out[r.list].push(r.mark);
  out.ruled = out.ruled.filter((r) => r.rule !== key);
  return out;
}

/** 重新匯入前：拿掉規則加的項目與紀錄（原本的項目會被新匯入的整份取代） */
export function stripCalendarRules(cal) {
  if (!cal) return cal;
  let out = clone(cal);
  for (const r of CAL_RULES) out = unapplyCalendarRule(out, r.key);
  delete out.ruled;
  return out;
}

/** 給引擎與畫面的算法勾選：學校活動不扣開著時，兩種算法都不扣活動停課與始業式 */
export function effectiveModeRules(modeRules, rules) {
  if (!rules.activity) return modeRules;
  const drop = (list) => list.filter((k) => k !== 'opening' && k !== 'activity');
  return { ...modeRules, broad: drop(modeRules.broad), loose: drop(modeRules.loose ?? []) };
}
