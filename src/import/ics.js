// ICS（iCalendar）解析：Google 日曆匯出檔。
// 全日事件 DTEND 為「不含」；UTC 時間（結尾 Z）依 tzOffsetMinutes（預設 +8）轉成本地時間；
// TZID 時間視為本地時間。支援 RRULE（DAILY/WEEKLY/MONTHLY，COUNT/UNTIL/INTERVAL/BYDAY/BYMONTHDAY）、EXDATE、RECURRENCE-ID。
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

/** 展開重複事件：回傳每次發生的開始日期（含第一次） */
function expandDates(startDate, rule, tzOffsetMinutes, limitDays = 800) {
  const freq = rule.FREQ;
  const interval = Number(rule.INTERVAL ?? 1) || 1;
  const count = rule.COUNT ? Number(rule.COUNT) : null;
  const until = rule.UNTIL ? parseIcsDateTime(rule.UNTIL, {}, tzOffsetMinutes)?.date : null;
  const start = toDayNumber(startDate);
  const out = [];
  const push = (d) => {
    const iso = fromDayNumber(d);
    if (until && iso > until) return false;
    if (count != null && out.length >= count) return false;
    out.push(iso);
    return true;
  };
  if (freq === 'DAILY') {
    for (let d = start; d <= start + limitDays; d += interval) if (!push(d)) break;
  } else if (freq === 'WEEKLY') {
    const days = rule.BYDAY ? rule.BYDAY.split(',').map((x) => BYDAY[x.slice(-2)]).filter(Boolean).sort() : [weekdayOf(startDate)];
    const monday = start - (weekdayOf(startDate) - 1);
    outer: for (let w = 0; w * 7 <= limitDays; w += interval) {
      for (const wd of days) {
        const d = monday + w * 7 + (wd - 1);
        if (d < start) continue;
        if (!push(d)) break outer;
      }
    }
  } else if (freq === 'MONTHLY') {
    const [y0, m0, d0] = startDate.split('-').map(Number);
    const days = rule.BYMONTHDAY ? rule.BYMONTHDAY.split(',').map(Number) : [d0];
    outer: for (let k = 0; k < 40; k += interval) {
      const y = y0 + Math.floor((m0 - 1 + k) / 12);
      const mo = ((m0 - 1 + k) % 12) + 1;
      for (const dd of days) {
        const iso = `${y}-${String(mo).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        let n;
        try { n = toDayNumber(iso); } catch { continue; }
        if (n < start) continue;
        if (!push(n)) break outer;
      }
    }
  } else {
    return null; // 不支援
  }
  return out;
}

/**
 * 解析 ICS 文字。
 * @returns {{ calendarName, events: IcsEvent[], warnings }}
 * IcsEvent = { uid, summary, description, location, allDay, startDate, endDate(含), startTime, endTime, recurring, status }
 */
export function parseIcs(text, { tzOffsetMinutes = 480 } = {}) {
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
    base.push({ ev, rrule: P.RRULE ? parseRrule(P.RRULE.value) : null, exdates: r.multi.EXDATE ?? [] });
  }

  const events = [];
  for (const { ev, rrule, exdates } of base) {
    if (ev.status === 'CANCELLED') continue;
    if (!rrule) { events.push(ev); continue; }
    const dates = expandDates(ev.startDate, rrule, tzOffsetMinutes);
    if (!dates) {
      warnings.push({ severity: 'warning', code: 'ics_rrule_unsupported', message: `重複事件「${ev.summary}」的規則 ${rrule.FREQ} 不支援，只取第一次` });
      events.push(ev);
      continue;
    }
    const span = toDayNumber(ev.endDate) - toDayNumber(ev.startDate);
    const skip = new Set([...exdates, ...(overrides.get(ev.uid) ?? [])]);
    for (const d of dates) {
      if (skip.has(d)) continue;
      events.push({ ...ev, startDate: d, endDate: fromDayNumber(toDayNumber(d) + span), recurring: true });
    }
  }
  events.sort((a, b) => (a.startDate + (a.startTime ?? '')).localeCompare(b.startDate + (b.startTime ?? '')));
  return { calendarName, events, warnings };
}
