// ICS（iCalendar）解析：Google 日曆匯出檔。
// 全日事件 DTEND 為「不含」；UTC 時間（結尾 Z）依 tzOffsetMinutes（預設 +8）轉成本地時間；
// TZID 時間視為本地時間。支援 RRULE（DAILY/WEEKLY/MONTHLY/YEARLY，COUNT/UNTIL/INTERVAL/BYDAY（含 MONTHLY 序數 1WE、-1FR）/BYMONTHDAY/BYMONTH/WKST）、
// EXDATE、RECURRENCE-ID。重複規則依 DTSTART 自己的時區展開；沒有結束日的規則展開到學期結束或基準日後 400 天。
import { toDayNumber, fromDayNumber, weekdayOf } from '../date.js';

function unfold(text) {
  return String(text).replace(/^﻿/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
}

function unescapeText(s) {
  return s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
}

function parseLine(line) {
  const i = line.indexOf(':');
  if (i < 0) return null;
  const head = line.slice(0, i);
  const value = line.slice(i + 1);
  const [name, ...ps] = head.split(';');
  const params = {};
  for (const p of ps) {
    const [k, v] = p.split('=');
    if (k) params[k.toUpperCase()] = (v ?? '').replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value };
}

/**
 * ICS 日期時間 → { date, time|null, allDay }（本地時間）
 */
export function parseIcsDateTime(value, params = {}, tzOffsetMinutes = 480) {
  const v = value.trim();
  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
  if (m || params.VALUE === 'DATE') {
    m = m ?? /^(\d{4})(\d{2})(\d{2})/.exec(v);
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: null, allDay: true };
  }
  m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/.exec(v);
  if (!m) return null;
  let day = toDayNumber(`${m[1]}-${m[2]}-${m[3]}`);
  let minutes = Number(m[4]) * 60 + Number(m[5]);
  if (m[7] === 'Z') {
    minutes += tzOffsetMinutes;
    day += Math.floor(minutes / 1440);
    minutes = ((minutes % 1440) + 1440) % 1440;
  }
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
  const mm = String(minutes % 60).padStart(2, '0');
  return { date: fromDayNumber(day), time: `${hh}:${mm}`, allDay: false };
}

function parseRrule(v) {
  const r = {};
  for (const part of v.split(';')) {
    const [k, val] = part.split('=');
    if (k) r[k.toUpperCase()] = val;
  }
  return r;
}

const BYDAY = { MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6, SU: 7 };
/** 會照規則展開的部分；其餘（BYSETPOS、BYWEEKNO、BYYEARDAY、BYHOUR…）略過並列警告 */
const SUPPORTED_PARTS = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTHDAY', 'BYMONTH', 'WKST']);
/** 單一事件最多展開幾次（防呆；每天一次的事件約 27 年） */
const MAX_OCCURRENCES = 10000;

const pad2 = (n) => String(n).padStart(2, '0');
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const dayOf = (y, m, d) => toDayNumber(`${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`);

/** 'MO' '1WE' '-1FR' → { n, wd }；看不懂回傳 null */
function parseByDay(v) {
  return v.split(',').map((x) => {
    const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(x.trim().toUpperCase());
    return m ? { n: m[1] ? Number(m[1]) : null, wd: BYDAY[m[2]] } : null;
  });
}

/** 某年某月符合 BYDAY（可含序數）／BYMONTHDAY 的日子（日期號碼，遞增） */
function monthDays(y, mo, byDay, byMonthDay, d0) {
  const dim = daysInMonth(y, mo);
  const first = dayOf(y, mo, 1);
  const wdFirst = weekdayOf(fromDayNumber(first));
  let out = null;
  if (byDay) {
    out = new Set();
    for (const { n, wd } of byDay) {
      const all = [];
      for (let d = 1 + ((wd - wdFirst + 7) % 7); d <= dim; d += 7) all.push(d);
      if (n == null) all.forEach((d) => out.add(d));
      else { const d = n > 0 ? all[n - 1] : all[all.length + n]; if (d) out.add(d); }
    }
  }
  if (byMonthDay) {
    const md = new Set(byMonthDay.map((d) => (d < 0 ? dim + d + 1 : d)).filter((d) => d >= 1 && d <= dim));
    out = out ? new Set([...out].filter((d) => md.has(d))) : md;
  }
  if (!out) out = new Set(d0 <= dim ? [d0] : []);
  return [...out].sort((a, b) => a - b).map((d) => first + d - 1);
}

/**
 * 展開重複事件：回傳每次發生的開始日期（含第一次，DTSTART 所在時區的日期）。
 * 不支援的頻率回傳 null；不支援的規則部分略過，列在 partial。
 * @param {string} startDate DTSTART 的日期（DTSTART 自己的時區）
 * @param {string|null} startTime DTSTART 的時間（同上）
 * @param {object} rule
 * @param {{ untilKey?: string|null, horizonEnd: string }} opts untilKey＝'YYYY-MM-DDTHH:MM'（DTSTART 時區）；horizonEnd 之後不展開
 */
function expandDates(startDate, startTime, rule, { untilKey = null, horizonEnd }) {
  const freq = rule.FREQ;
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null;
  const partial = Object.keys(rule).filter((k) => !SUPPORTED_PARTS.has(k));
  const interval = Math.max(1, Number(rule.INTERVAL ?? 1) || 1);
  const count = rule.COUNT ? Number(rule.COUNT) : null;
  let byDay = rule.BYDAY ? parseByDay(rule.BYDAY) : null;
  if (byDay?.some((x) => !x)) { partial.push(`BYDAY=${rule.BYDAY}`); byDay = byDay.filter(Boolean); }
  if (byDay && !byDay.length) byDay = null;
  const byMonthDay = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').map(Number).filter((n) => Number.isInteger(n) && n !== 0) : null;
  const byMonth = rule.BYMONTH ? rule.BYMONTH.split(',').map(Number).filter((n) => n >= 1 && n <= 12) : null;
  const start = toDayNumber(startDate);
  const [y0, m0, d0] = startDate.split('-').map(Number);
  const end = toDayNumber(horizonEnd);
  const time = startTime ?? '00:00';
  const out = [];
  let truncated = false;
  // 回傳 false＝停止展開
  const push = (d) => {
    const iso = fromDayNumber(d);
    if (untilKey && `${iso}T${time}` > untilKey) return false;
    if (count != null && out.length >= count) return false;
    if (d > end) return false;
    if (out.length >= MAX_OCCURRENCES) { truncated = true; return false; }
    out.push(iso);
    return true;
  };
  const monthOk = (d) => !byMonth || byMonth.includes(Number(fromDayNumber(d).slice(5, 7)));
  // DTSTART 一律算第一次（RFC 5545）
  if (!push(start)) return { dates: out, partial, truncated };

  if (freq === 'DAILY') {
    const wds = byDay ? new Set(byDay.map((x) => x.wd)) : null;
    if (byDay?.some((x) => x.n != null)) partial.push('BYDAY 序數（DAILY）');
    for (let d = start + interval; ; d += interval) {
      if (d > end) break;
      const iso = fromDayNumber(d);
      if (wds && !wds.has(weekdayOf(iso))) continue;
      if (!monthOk(d)) continue;
      if (byMonthDay && !byMonthDay.includes(Number(iso.slice(8)))) continue;
      if (!push(d)) break;
    }
  } else if (freq === 'WEEKLY') {
    if (byDay?.some((x) => x.n != null)) partial.push('BYDAY 序數（WEEKLY）');
    if (byMonthDay) partial.push('BYMONTHDAY（WEEKLY）');
    const wds = new Set(byDay ? byDay.map((x) => x.wd) : [weekdayOf(startDate)]);
    const wkst = BYDAY[String(rule.WKST ?? 'MO').toUpperCase()] ?? 1;
    const weekStart = start - ((weekdayOf(startDate) - wkst + 7) % 7);
    outer: for (let ws = weekStart; ws <= end; ws += 7 * interval) {
      for (let k = 0; k < 7; k++) {
        const d = ws + k;
        if (d <= start || !wds.has(weekdayOf(fromDayNumber(d))) || !monthOk(d)) continue;
        if (!push(d)) break outer;
      }
    }
  } else if (freq === 'MONTHLY') {
    outer: for (let k = 0; ; k += interval) {
      const y = y0 + Math.floor((m0 - 1 + k) / 12);
      const mo = ((m0 - 1 + k) % 12) + 1;
      if (dayOf(y, mo, 1) > end) break;
      if (byMonth && !byMonth.includes(mo)) continue;
      for (const d of monthDays(y, mo, byDay, byMonthDay, d0)) {
        if (d <= start) continue;
        if (!push(d)) break outer;
      }
    }
  } else {
    // YEARLY：BYMONTH（預設 DTSTART 的月份）內，依 BYDAY／BYMONTHDAY（預設 DTSTART 的日）
    if (byDay && !byMonth) return null; // 「一年中第 N 個星期幾」不支援
    const months = byMonth ? [...byMonth].sort((a, b) => a - b) : [m0];
    outer: for (let k = 0; ; k += interval) {
      const y = y0 + k;
      if (dayOf(y, 1, 1) > end) break;
      for (const mo of months) {
        for (const d of monthDays(y, mo, byDay, byMonthDay, d0)) {
          if (d <= start) continue;
          if (!push(d)) break outer;
        }
      }
    }
  }
  return { dates: out, partial, truncated };
}

/**
 * 解析 ICS 文字。
 * @returns {{ calendarName, events: IcsEvent[], warnings }}
 * IcsEvent = { uid, summary, description, location, allDay, startDate, endDate(含), startTime, endTime, recurring, status }
 */
export function parseIcs(text, { tzOffsetMinutes = 480, semester = null, referenceDate = null } = {}) {
  const lines = unfold(text).split('\n');
  const warnings = [];
  const raw = [];
  let cur = null;
  let depth = 0;
  let calendarName = null;
  for (const line of lines) {
    if (!line) continue;
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'BEGIN') {
      if (p.value === 'VEVENT') { cur = { props: {}, multi: {} }; depth = 0; } else if (cur) depth++;
      continue;
    }
    if (p.name === 'END') {
      if (p.value === 'VEVENT' && cur) { raw.push(cur); cur = null; } else if (cur) depth--;
      continue;
    }
    if (!cur) {
      if (p.name === 'X-WR-CALNAME') calendarName = unescapeText(p.value);
      continue;
    }
    if (depth > 0) continue; // VALARM 等
    if (p.name === 'EXDATE') {
      (cur.multi.EXDATE ??= []).push(...p.value.split(',').map((v) => parseIcsDateTime(v, p.params, tzOffsetMinutes)?.date).filter(Boolean));
    } else if (!cur.props[p.name]) cur.props[p.name] = p;
  }

  const base = [];
  const overrides = new Map(); // uid → Set(date)
  for (const r of raw) {
    const P = r.props;
    if (!P.DTSTART) { warnings.push({ severity: 'warning', code: 'ics_no_start', message: `事件「${P.SUMMARY?.value ?? '?'}」沒有開始時間，已略過` }); continue; }
    const s = parseIcsDateTime(P.DTSTART.value, P.DTSTART.params, tzOffsetMinutes);
    if (!s) { warnings.push({ severity: 'warning', code: 'ics_bad_date', message: `事件「${P.SUMMARY?.value ?? '?'}」日期無法解析：${P.DTSTART.value}` }); continue; }
    let e = P.DTEND ? parseIcsDateTime(P.DTEND.value, P.DTEND.params, tzOffsetMinutes) : null;
    let endDate;
    let endTime = null;
    if (s.allDay) {
      // 全日事件 DTEND 不含當天
      endDate = e ? fromDayNumber(Math.max(toDayNumber(s.date), toDayNumber(e.date) - 1)) : s.date;
    } else if (e) {
      endDate = e.date;
      endTime = e.time;
      // 結束剛好在午夜 → 算前一天
      if (e.time === '00:00' && e.date > s.date) { endDate = fromDayNumber(toDayNumber(e.date) - 1); endTime = '24:00'; }
    } else {
      endDate = s.date;
    }
    const ev = {
      uid: P.UID?.value ?? null,
      summary: unescapeText(P.SUMMARY?.value ?? '').trim(),
      description: unescapeText(P.DESCRIPTION?.value ?? ''),
      location: unescapeText(P.LOCATION?.value ?? ''),
      status: P.STATUS?.value ?? null,
      allDay: s.allDay,
      startDate: s.date, endDate, startTime: s.time, endTime,
      recurring: false,
    };
    if (P['RECURRENCE-ID']) {
      const rid = parseIcsDateTime(P['RECURRENCE-ID'].value, P['RECURRENCE-ID'].params, tzOffsetMinutes);
      if (rid && ev.uid) {
        if (!overrides.has(ev.uid)) overrides.set(ev.uid, new Set());
        overrides.get(ev.uid).add(rid.date);
      }
      ev.recurring = true;
      base.push({ ev, rrule: null, exdates: [] });
      continue;
    }
    // 重複規則依 DTSTART 自己的時區展開（UTC 的 BYDAY=MO 是 UTC 的星期一），之後再平移成本地日期
    const isUtc = /Z$/i.test(P.DTSTART.value.trim());
    const raw = isUtc ? parseIcsDateTime(P.DTSTART.value, P.DTSTART.params, 0) : s;
    base.push({
      ev, rrule: P.RRULE ? parseRrule(P.RRULE.value) : null, exdates: r.multi.EXDATE ?? [],
      raw, isUtc, shift: toDayNumber(s.date) - toDayNumber(raw.date),
    });
  }

  // 沒有結束日的規則展開到哪天：學期結束、基準日（預設今天）後 400 天、檔案中非重複事件的最晚日期，取最晚
  const ref = referenceDate ?? new Date().toISOString().slice(0, 10);
  let horizonEnd = fromDayNumber(toDayNumber(ref) + 400);
  if (semester?.endDate && semester.endDate > horizonEnd) horizonEnd = semester.endDate;
  for (const b of base) if (!b.rrule && b.ev.endDate > horizonEnd) horizonEnd = b.ev.endDate;

  const events = [];
  for (const { ev, rrule, exdates, raw, isUtc, shift } of base) {
    if (ev.status === 'CANCELLED') continue;
    if (!rrule) { events.push(ev); continue; }
    let untilKey = null;
    if (rrule.UNTIL) {
      // UNTIL 與 DTSTART 用同一個時區比較
      const u = parseIcsDateTime(rrule.UNTIL, {}, isUtc ? 0 : tzOffsetMinutes);
      if (u) untilKey = `${u.date}T${u.time ?? '23:59'}`;
    }
    const res = expandDates(raw.date, raw.time, rrule, { untilKey, horizonEnd: fromDayNumber(toDayNumber(horizonEnd) - shift) });
    if (!res) {
      warnings.push({ severity: 'warning', code: 'ics_rrule_unsupported', message: `重複事件「${ev.summary}」的規則 ${rrule.FREQ}${rrule.BYDAY ? `;BYDAY=${rrule.BYDAY}` : ''} 不支援，只取第一次` });
      events.push(ev);
      continue;
    }
    if (res.partial.length) {
      warnings.push({ severity: 'warning', code: 'ics_rrule_partial', message: `重複事件「${ev.summary}」的規則有不支援的部分（${res.partial.join('、')}），已略過這些部分展開，日期可能不對，請核對` });
    }
    if (res.truncated) {
      warnings.push({ severity: 'warning', code: 'ics_rrule_truncated', message: `重複事件「${ev.summary}」超過 ${MAX_OCCURRENCES} 次，只展開前 ${MAX_OCCURRENCES} 次` });
    }
    const span = toDayNumber(ev.endDate) - toDayNumber(ev.startDate);
    const skip = new Set([...exdates, ...(overrides.get(ev.uid) ?? [])]);
    for (const rd of res.dates) {
      const d = fromDayNumber(toDayNumber(rd) + shift);
      if (skip.has(d)) continue;
      events.push({ ...ev, startDate: d, endDate: fromDayNumber(toDayNumber(d) + span), recurring: true });
    }
  }
  events.sort((a, b) => (a.startDate + (a.startTime ?? '')).localeCompare(b.startDate + (b.startTime ?? '')));
  return { calendarName, events, warnings };
}
