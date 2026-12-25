// 行事曆事件 → 學期起訖、不上課日（假日／考試／模擬考／活動停課）的待確認預覽。
// 每一筆判讀都附來源事件、理由與信心度；信心度不是 high 的，預設不採用（標黃待確認）。
import { parseIcs } from './ics.js';
import { toHalfWidth, classKey, classKeyBoundaryOk, warn, addDaysIso } from './common.js';
import { toDayNumber, weekdayOf, eachDay } from '../date.js';

/** 預設各節時間（可由課表匯入的 periodTimes 取代） */
export const DEFAULT_PERIOD_TIMES = Object.freeze({
  0: { start: '07:25', end: '07:55' },
  1: { start: '08:00', end: '08:50' },
  2: { start: '09:00', end: '09:50' },
  3: { start: '10:00', end: '10:50' },
  4: { start: '11:00', end: '11:50' },
  5: { start: '12:55', end: '13:45' },
  6: { start: '13:50', end: '14:40' },
  7: { start: '14:45', end: '15:35' },
  8: { start: '15:50', end: '16:40' },
  9: { start: '16:45', end: '17:30' },
});

const NATIONAL_HOLIDAYS = /元旦|和平紀念日|二二八|兒童節|民族掃墓節|清明節|勞動節|端午節|中秋節|教師節|國慶日|光復節|行憲紀念日|春節|除夕|農曆(新年|春節)|小年夜|開國紀念日/;
const TYPHOON_WORDS = /颱風假|颱風停課|天災|停止上班上課|停班停課|豪雨停課|地震停課/;
const HOLIDAY_WORDS = /補假|放假|國定假日|連假|全天停課|彈性放假/;
const EXAM_WORDS = /期中考|期末考|段考|定期評量|第[一二三1-3]次(段考|評量)/;
const MOCK_WORDS = /模擬考|模考/;
const STOP_WORDS = /停課/;
const MAKEUP_WORDS = /補課|補班|補行上課/;
const START_WORDS = /開學日/;
const END_WORDS = /休業(典禮|式)/;
const OPENING_WORDS = /始業(典禮|式)/;
/** 教師／行政事務：學生照常上課 */
const STAFF_WORDS = /會議|教研會|會報|研習|委員會|[招輔特實性課推考]委會|性平會|課發會|校務|行政|家長|座談|親職|遊學團|籌備|大掃除|清洗|高壓電|註冊|住宿登記|拍照|合照|抽查|教職員|老師|教師|導師會|工作會|說明會\(線上|線上講座/;
/** 原本就在非計分時段（班會、社團、自主學習、早自習、掃地時間） */
const NONCREDIT_WORDS = /班會|社團\d|社團\s*\d|自主學習|晨讀|品學堂|導師時間|禮堂集合|靈性時間|掃地時間|第0節|早自習|課後精進|留校自習|寒假輔導|暑期輔導|暑假輔導/;
/** 和考試、放假有關的行政作業（命題截止、成績公布、放假提醒），當天學生多半照常上課：不自動採用，請使用者確認 */
const ADMIN_WORDS = /命題|審題|試題|成績|送印|印製|截止|公布|公告|提醒|繳交|登錄|報名|調查|會議|會報|研習/;
const NOT_EXAM_WORDS = /重補修|自學|補考|考生服務|嘉勉|誓師|祈福|茶會|說明/;

/** 從標題抓年級範圍：回傳 { grades:Set<1|2|3>|null(全部), junior:boolean, high:boolean } */
export function scopeOf(summary) {
  const s = toHalfWidth(summary);
  const grades = new Set();
  let high = false;
  let allHigh = false;
  for (const m of s.matchAll(/高(?:、|,|，)?初?([一二三]+)/g)) {
    high = true;
    for (const ch of m[1]) grades.add('一二三'.indexOf(ch) + 1);
  }
  if (/高(?:、|,|，)?初?中|高中部|全校|全體學生|高初中/.test(s)) { high = true; allHigh = true; }
  const junior = /初[一二三中]|國中|[七八九]年級|國[一二三](?![文語])/.test(s);
  if (high) return { grades: allHigh || grades.size === 0 ? null : grades, high: true, junior };
  return { grades: null, high: false, junior };
}

/** 從標題抓班級（例：「戶外教學-高一甲」）。有 classNames 時以名單比對。 */
export function classesOf(summary, classNames = null) {
  const s = toHalfWidth(summary).replace(/\s/g, '');
  if (classNames?.length) {
    // 班名出現的位置（後面緊接數字不算，和調課單班級欄同一條規則）
    const hits = classNames.map((n) => {
      const k = classKey(n);
      const at = [];
      for (let i = k ? s.indexOf(k) : -1; i >= 0; i = s.indexOf(k, i + 1)) if (classKeyBoundaryOk(k, s.slice(i + k.length))) at.push(i);
      return { n, k, at };
    }).filter((h) => h.at.length);
    // 同一位置有更長的班名也符合（「高一甲乙」與「高一甲」）→ 只算長的
    return hits.filter((h) => h.at.some((i) => !hits.some((o) => o.k.length > h.k.length && o.at.includes(i)))).map((h) => h.n);
  }
  const out = [];
  for (const m of s.matchAll(/高([一二三])([^\x00-\x7f一二三初中高、，（）\s])班?(?=$|[、，,()（）\-－—\s]|班)/g)) out.push(`高${m[1]}${m[2]}班`);
  return out;
}

/** 從標題抓節次：「(第6、7節)」「第6~9節」「5到9節停課」「第6.7節」 */
const CN_PERIOD = { 〇: '0', 零: '0', 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9' };
const cnDigits = (t) => t.replace(/[〇零一二三四五六七八九]/g, (c) => CN_PERIOD[c]);

export function periodsFromTitle(summary) {
  // 國字節次先換成數字：「第七節」「第六、七節」「第六到九節」「五到九節」（不動「高一」這類年級）
  const s = toHalfWidth(summary).replace(/\s/g, '')
    .replace(/第[〇零一二三四五六七八九、,.~\-到至第]+節/g, cnDigits)
    .replace(/(?<![高初國〇零一二三四五六七八九])[〇零一二三四五六七八九](?:到|至|~|-)第?[〇零一二三四五六七八九]節/g, cnDigits);
  const out = new Set();
  const range = (a, b) => { for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i); };
  for (const m of s.matchAll(/第?(\d)(?:節)?(?:到|至|~|～|-|－)第?(\d)節/g)) range(Number(m[1]), Number(m[2]));
  for (const m of s.matchAll(/第((?:\d[、,，.．]?)+)節/g)) {
    if (/下課起|後起/.test(s.slice(m.index + m[0].length, m.index + m[0].length + 4))) continue;
    for (const d of m[1].match(/\d/g)) out.add(Number(d));
  }
  return [...out].sort((a, b) => a - b);
}

function toMin(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

/** 依時間算重疊的節次（重疊至少 minOverlap 分鐘） */
export function periodsFromTime(startTime, endTime, periodTimes = DEFAULT_PERIOD_TIMES, minOverlap = 10) {
  if (!startTime || !endTime) return [];
  const a = toMin(startTime);
  const b = endTime === '24:00' ? 1440 : toMin(endTime);
  const out = [];
  for (const [p, t] of Object.entries(periodTimes)) {
    const ov = Math.min(b, toMin(t.end)) - Math.max(a, toMin(t.start));
    if (ov >= minOverlap) out.push(Number(p));
  }
  return out.sort((x, y) => x - y);
}

function isWeekend(iso) {
  return weekdayOf(iso) >= 6;
}

function weekdaysIn(startDate, endDate) {
  return eachDay(startDate, endDate).filter((d) => !isWeekend(d));
}

/** 單一事件判讀。考試、放假、天災停課的標題若含行政作業字樣，改列待確認 */
export function classifyEvent(ev, options = {}) {
  const it = judgeEvent(ev, options);
  const word = ['exam', 'mock', 'holiday', 'typhoon'].includes(it.decision) && ADMIN_WORDS.exec(toHalfWidth(ev.summary))?.[0];
  if (!word) return it;
  const kind = it.decision === 'exam' || it.decision === 'mock' ? '考試' : '不上課';
  return { ...it, confidence: 'medium', reason: `標題含「${word}」，可能只是行政作業，請確認當天是否真的${kind}` };
}

function judgeEvent(ev, { periodTimes = DEFAULT_PERIOD_TIMES, classNames = null } = {}) {
  const s = toHalfWidth(ev.summary);
  const scope = scopeOf(s);
  const classes = classesOf(s, classNames);
  const base = {
    event: { uid: ev.uid, summary: ev.summary, startDate: ev.startDate, endDate: ev.endDate, startTime: ev.startTime, endTime: ev.endTime, allDay: ev.allDay },
    startDate: ev.startDate, endDate: ev.endDate,
    grades: scope.grades ? [...scope.grades] : null,
    classes: classes.length ? classes : null,
    periods: null,
  };
  const r = (decision, confidence, reason, extra = {}) => ({ ...base, decision, confidence, reason, ...extra });

  if (START_WORDS.test(s) && ev.allDay) return r('semesterStart', 'high', '標題為「開學日」');
  if (END_WORDS.test(s)) return r('semesterEnd', 'high', '標題含「休業典禮／休業式」', { startDate: ev.startDate, endDate: ev.startDate });
  if (scope.junior && !scope.high && classes.length === 0) return r('ignore', 'high', '國中部專屬事件');
  if (OPENING_WORDS.test(s)) {
    // 使用者 2026-12-11 定案：始業式扣第 1～3 節；標題寫明節次時依標題
    const tp = periodsFromTitle(s).filter((p) => p >= 1 && p <= 7);
    return r('opening', 'high', tp.length ? `始業式，標題寫明第${tp.join('、')}節` : '始業式，依規定扣第1～3節', { periods: tp.length ? tp : [1, 2, 3] });
  }

  const days = weekdaysIn(ev.startDate, ev.endDate);
  if (MAKEUP_WORDS.test(s)) {
    const m = /補(?:週|星期)([一二三四五])/.exec(s) ?? /[(（](?:週|星期)([一二三四五])[)）]/.exec(s);
    return r('makeup', m ? 'medium' : 'low', m ? `補課日，標題指出上星期${m[1]}的課` : '補課日，請指定要上星期幾的課', { followWeekday: m ? '一二三四五'.indexOf(m[1]) + 1 : null });
  }
  if (!days.length) return r('ignore', 'high', '落在週末');

  // 標題節次或時間
  let periods = periodsFromTitle(s);
  // 跨日、有時間的事件：逐日算（第一天從開始時間到當天結束、中間各天全日、最後一天從 0 點到結束時間）
  let dayPeriods = null;
  if (!periods.length && !ev.allDay && ev.endDate > ev.startDate) {
    dayPeriods = days.map((date) => {
      const ps = periodsFromTime(date === ev.startDate ? ev.startTime : '00:00', date === ev.endDate ? ev.endTime : '24:00', periodTimes).filter((p) => p >= 1 && p <= 7);
      return { date, periods: ps, full: [1, 2, 3, 4, 5, 6, 7].every((p) => ps.includes(p)) };
    });
    periods = [...new Set(dayPeriods.flatMap((d) => d.periods))].sort((a, b) => a - b);
  } else if (!periods.length && !ev.allDay) periods = periodsFromTime(ev.startTime, ev.endTime, periodTimes);
  const countedPeriods = periods.filter((p) => p >= 1 && p <= 7);
  if (dayPeriods) base.dayPeriods = dayPeriods;

  if (EXAM_WORDS.test(s) && !NOT_EXAM_WORDS.test(s)) {
    if (ev.allDay) return r('exam', 'high', '標題含考試字樣（期中考／期末考）');
    return r('exam', 'medium', '考試事件但不是全天，請確認節次', { periods: countedPeriods.length ? countedPeriods : null });
  }
  if (MOCK_WORDS.test(s) && !NOT_EXAM_WORDS.test(s)) {
    if (ev.allDay) return r('mock', 'high', '標題含「模擬考」');
    return r('mock', 'medium', '模擬考但不是全天，請確認節次', { periods: countedPeriods.length ? countedPeriods : null });
  }
  if (TYPHOON_WORDS.test(s)) {
    if (ev.allDay) return r('typhoon', 'high', '天災停課（颱風、豪雨等）');
    return r('typhoon', 'medium', '天災停課但不是全天，請確認節次', { periods: countedPeriods.length ? countedPeriods : null });
  }
  if (HOLIDAY_WORDS.test(s) || (NATIONAL_HOLIDAYS.test(s) && !/慶祝|彩排|活動|晚會|禮拜|感恩/.test(s))) {
    if (ev.allDay) return r('holiday', 'high', NATIONAL_HOLIDAYS.test(s) ? '國定假日' : '標題含放假／補假');
    return r('holiday', 'medium', '假日事件但不是全天，請確認');
  }
  if (STOP_WORDS.test(s)) {
    if (periods.length && !countedPeriods.length) return r('ignore', 'high', `停課節次 ${periods.join('、')} 不在第1～7節`, { periods });
    if (countedPeriods.length) return r('activity', /隨班|照常|另行/.test(s) ? 'medium' : 'high', `標題寫明第${countedPeriods.join('、')}節停課${/隨班|照常|另行/.test(s) ? '（標題另有隨班／照常說明，請確認哪幾節真的停課）' : ''}`, { periods: countedPeriods });
    return r('activity', ev.allDay ? 'medium' : 'low', '標題含「停課」但沒有節次', { periods: null });
  }
  if (STAFF_WORDS.test(s)) return r('ignore', 'high', '教師／行政事務，學生照常上課');
  if (NONCREDIT_WORDS.test(s)) return r('ignore', 'high', '原本就在非計分時段（班會、社團、自主學習、早自習、課後等）');
  if (/正式上課/.test(s)) return r('ignore', 'high', '上課標記');
  if (!ev.allDay && !countedPeriods.length) return r('ignore', 'high', periods.length ? `只占第${periods.join('、')}節，不在第1～7節` : '不在上課時間');

  // 其他：可能占用上課節次的學生活動 → 待確認
  if (ev.allDay) {
    return r('activity', 'low', classes.length ? '班級全天活動（如校外教學），請確認是否停課' : '全天活動，請確認是否停課', { periods: null });
  }
  if (dayPeriods) {
    const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8))}`;
    const list = dayPeriods.filter((d) => d.periods.length).map((d) => `${md(d.date)} ${d.full ? '全天' : `第${d.periods.join('、')}節`}`).join('；');
    return r('activity', 'low', `跨日活動（${list}），請確認這些時段是否停課`, { periods: countedPeriods });
  }
  return r('activity', 'low', `活動占用第${countedPeriods.join('、')}節，請確認這些節次是否停課`, { periods: countedPeriods });
}

/** 32 位元 FNV-1a 雜湊（十六進位），只用來產生穩定的來源代碼 */
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/**
 * 行事曆標記的來源代碼：`ics:UID:開始日`。沒有 UID 時以「標題＋起訖時間」的雜湊代替，
 * 避免同一天兩個沒有 UID 的事件代碼相同（採用一個、另一個也被採用）。
 */
export function sourceIdOf(ev) {
  const id = ev.uid || `h${hash32([ev.summary, ev.startDate, ev.startTime ?? '', ev.endDate, ev.endTime ?? '', ev.allDay ? 1 : 0].join('|'))}`;
  return `ics:${id}:${ev.startDate}`;
}

function semesterLabel(startDate) {
  const y = Number(startDate.slice(0, 4));
  const m = Number(startDate.slice(5, 7));
  return m >= 7 ? `${y - 1911}上` : `${y - 1912}下`;
}

/**
 * 解析＋判讀 ICS。
 * @param {string} text ICS 文字
 * @param {object} [options]
 * @param {{startDate:string,endDate:string}} [options.semester] 指定學期；未指定則自動找開學日→休業式
 * @param {{startDate:string,endDate:string}} [options.fallbackSemester] 已設定的學期：檔案裡有重疊的學期就用它的起訖判讀（不依今天的日期另挑一個）；
 *   檔案裡找不到開學日→休業式時也沿用它（semesterSource＝'existing'）
 * @param {string} [options.referenceDate] 自動選學期的基準日（預設今天）
 * @param {object} [options.periodTimes] 各節時間（課表匯入的 periodTimes）
 * @param {string[]} [options.classNames] 班級名單（辨識班級專屬活動）
 */
export function importCalendar(text, options = {}) {
  const parsed = parseIcs(text, options);
  return classifyCalendar(parsed.events, { ...options, parseWarnings: parsed.warnings, calendarName: parsed.calendarName });
}

/** 學期起訖改了：用同一份事件重新判讀（範圍外的標記、待確認都跟著變） */
export function reclassifyCalendar(cal, semester) {
  const next = classifyCalendar(cal.raw.events, { ...cal.raw.options, semester });
  return { ...next, semesterSource: cal.semesterSource, ...(cal.fileName ? { fileName: cal.fileName } : {}) };
}

export function classifyCalendar(events, options = {}) {
  const warnings = [...(options.parseWarnings ?? [])];
  const items = events.map((ev) => classifyEvent(ev, options));

  // 學期候選：開學日 → 之後第一個休業式
  const starts = items.filter((i) => i.decision === 'semesterStart').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const ends = items.filter((i) => i.decision === 'semesterEnd').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const candidates = [];
  for (const s of starts) {
    const e = ends.find((x) => x.startDate > s.startDate && toDayNumber(x.startDate) - toDayNumber(s.startDate) < 220);
    if (!e) continue;
    const next = starts.find((x) => x.startDate > s.startDate);
    if (next && next.startDate < e.startDate) continue;
    // 同一天多個休業式事件（例如分年級）→ 取最晚的
    const sameTerm = ends.filter((x) => x.startDate >= e.startDate && toDayNumber(x.startDate) - toDayNumber(e.startDate) < 10);
    const last = sameTerm[sameTerm.length - 1];
    candidates.push({
      startDate: s.startDate, endDate: last.startDate, label: semesterLabel(s.startDate),
      startEvent: s.event.summary, endEvent: last.event.summary,
      endEvents: sameTerm.map((x) => ({ date: x.startDate, summary: x.event.summary, time: x.event.startTime, grades: x.grades })),
    });
  }
  let semester = options.semester ?? null;
  let semesterSource = 'options';
  const set = options.fallbackSemester;
  const own = !semester && set ? candidates.find((c) => c.startDate <= set.endDate && set.startDate <= c.endDate) : null;
  if (own) {
    semester = { ...own, startDate: set.startDate, endDate: set.endDate };
    semesterSource = 'calendar';
    if (own.startDate !== set.startDate || own.endDate !== set.endDate) {
      warn(warnings, 'warning', 'calendar_semester_differs', `沿用已設定的學期 ${set.startDate}～${set.endDate}；行事曆寫的是 ${own.startDate}（${own.startEvent}）～${own.endDate}（${own.endEvent}）。要改用行事曆的日期，請直接改學期日期`);
    }
  } else if (!semester) {
    const ref = options.referenceDate ?? new Date().toISOString().slice(0, 10);
    semester = candidates.find((c) => c.startDate <= ref && ref <= c.endDate)
      ?? [...candidates].reverse().find((c) => c.startDate <= ref)
      ?? candidates[candidates.length - 1] ?? null;
    semesterSource = 'calendar';
    if (!semester && options.fallbackSemester) {
      semester = options.fallbackSemester;
      semesterSource = 'existing';
    } else if (!semester) warn(warnings, 'error', 'calendar_no_semester', '行事曆中找不到「開學日」與「休業典禮／休業式」，請手動設定學期起訖');
    else {
      warn(warnings, 'warning', 'calendar_semester_detected', `自動判讀學期 ${semester.label}：${semester.startDate}（${semester.startEvent}）～${semester.endDate}（${semester.endEvent}），請確認`);
      if (semester.endEvents?.length > 1) warn(warnings, 'warning', 'calendar_multiple_end', `休業式有 ${semester.endEvents.length} 筆：${semester.endEvents.map((e) => `${e.date} ${e.summary}`).join('；')}`);
    }
  }

  // 檔案本身涵蓋的日期（所有事件最早～最晚），儀表板用來看行事曆有沒有蓋到整個學期
  const coverage = events.length ? {
    from: events.reduce((m, e) => (e.startDate < m ? e.startDate : m), events[0].startDate),
    to: events.reduce((m, e) => (e.endDate > m ? e.endDate : m), events[0].endDate),
  } : null;

  const inTerm = semester ? items.filter((i) => i.endDate >= semester.startDate && i.startDate <= semester.endDate) : [];
  const dayMarks = [];
  const periodMarks = [];
  const reviewItems = [];
  for (const it of inTerm) {
    it.source = sourceIdOf(it.event);
    it.accepted = it.confidence === 'high' && !['ignore', 'semesterStart', 'semesterEnd'].includes(it.decision);
    it.needsReview = it.confidence !== 'high' && it.decision !== 'ignore';
    if (it.needsReview) reviewItems.push(it);
    if (!['holiday', 'typhoon', 'exam', 'mock', 'activity', 'makeup', 'opening'].includes(it.decision)) continue;
    const meta = {
      label: it.event.summary, source: it.source,
      confidence: it.confidence, reason: it.reason, grades: it.grades, classes: it.classes,
      needsReview: it.needsReview, accepted: it.accepted,
    };
    const s = it.startDate < semester.startDate ? semester.startDate : it.startDate;
    const e = it.endDate > semester.endDate ? semester.endDate : it.endDate;
    if (it.decision === 'makeup') {
      dayMarks.push({ date: s, type: 'makeup', followWeekday: it.followWeekday ?? null, ...meta });
    } else if (it.dayPeriods && it.periods?.length) {
      // 跨日、有時間的事件：逐日標記，整天都占到的日子標全日
      for (const d of it.dayPeriods) {
        if (d.date < s || d.date > e) continue;
        if (d.full) dayMarks.push({ date: d.date, type: it.decision, ...meta });
        else if (d.periods.length) periodMarks.push({ date: d.date, periods: d.periods, kind: it.decision, ...meta });
      }
    } else if (it.periods?.length) {
      for (const d of weekdaysIn(s, e)) periodMarks.push({ date: d, periods: it.periods, kind: it.decision, ...meta });
    } else {
      dayMarks.push({ date: s, ...(e !== s ? { endDate: e } : {}), type: it.decision, ...meta });
    }
  }

  const count = (pred) => inTerm.filter(pred).length;
  return {
    kind: 'calendar',
    calendarName: options.calendarName ?? null,
    semester, semesterSource, semesterCandidates: candidates,
    coverage,
    items: inTerm,
    dayMarks, periodMarks,
    reviewItems,
    warnings,
    raw: { events, options },   // 改學期起訖時重新判讀用（reclassifyCalendar）
    stats: {
      events: events.length,
      inSemester: inTerm.length,
      holiday: count((i) => i.decision === 'holiday'),
      typhoon: count((i) => i.decision === 'typhoon'),
      exam: count((i) => i.decision === 'exam'),
      mock: count((i) => i.decision === 'mock'),
      activity: count((i) => i.decision === 'activity'),
      makeup: count((i) => i.decision === 'makeup'),
      opening: count((i) => i.decision === 'opening'),
      ignored: count((i) => i.decision === 'ignore'),
      accepted: inTerm.filter((i) => i.accepted).length,
      needsReview: reviewItems.length,
    },
  };
}

/**
 * 取某班適用的標記（engine 的 dayMarks／periodMarks）。
 * 只帶入已採用（accepted）的；acceptedSources 可加入使用者確認過的待確認項。
 */
export function marksForClass(cal, { className, grade, acceptedSources = [] } = {}) {
  const ok = new Set(acceptedSources);
  const ck = className ? classKey(className) : null;
  const applies = (m) => {
    if (!(m.accepted || ok.has(m.source))) return false;
    if (m.classes?.length) return ck != null && m.classes.some((c) => classKey(c) === ck);
    if (m.grades?.length) return grade != null && m.grades.includes(grade);
    return true;
  };
  const strip = ({ grades, classes, needsReview, accepted, reason, ...rest }) => rest;
  return {
    dayMarks: cal.dayMarks.filter(applies).map(strip),
    periodMarks: cal.periodMarks.filter(applies).map(strip),
  };
}

export { addDaysIso };
