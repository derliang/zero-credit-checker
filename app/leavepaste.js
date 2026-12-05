// 請假紀錄批次貼上：從 Excel 或文字貼上，每列「學生、日期、節次、假別、備註」。
// 學生可填座號、學號或姓名；日期可用 2026-11-03、2026/11/3、115/11/3、11/3；
// 節次可用 3、3-5、3~5、3,5、3、5、第3節、全天（＝當天第 1～7 節中有課的節次）。
// 解析結果逐節列出，紅色（error）不套用，黃色（warn）照常套用但提醒。
import { normalizeLeaveType, LEAVE_TYPES } from '../src/index.js';

const FULL_DAY = /^(全天|整天|全日|1-7|1~7)$/;

/** 把貼上的文字切成列與欄（Tab 優先，否則以連續空白或逗號分隔） */
export function splitRows(text) {
  return String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const cells = l.includes('\t') ? l.split('\t') : l.split(/\s{1,}|[,，](?=\S)/);
    return cells.map((c) => c.trim());
  });
}

/** 日期 → YYYY-MM-DD；沒寫年份時取落在學期內的那一年 */
export function parseDate(s, semester = {}) {
  const t = String(s ?? '').trim().replace(/[年月.]/g, '/').replace(/日$/, '').replace(/-/g, '/');
  let m = t.match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})$/);
  let y, mo, d;
  if (m) {
    y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]);
    if (y < 1000) y += 1911; // 民國年
  } else {
    m = t.match(/^(\d{1,2})\/(\d{1,2})$/);
    if (!m) return null;
    mo = Number(m[1]); d = Number(m[2]);
    const sy = Number((semester.startDate ?? '').slice(0, 4)) || new Date().getFullYear();
    const cand = [sy, sy + 1].map((yy) => iso(yy, mo, d));
    const hit = cand.find((c) => c && semester.startDate && c >= semester.startDate && c <= (semester.endDate ?? c));
    return hit ?? cand[0];
  }
  return iso(y, mo, d);
}

function iso(y, mo, d) {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 節次 → 數字陣列；'full' 表示全天；無法辨識回傳 null */
export function parsePeriods(s) {
  const t = String(s ?? '').trim().replace(/第|節/g, '').replace(/[－—～]/g, '-').replace(/~/g, '-');
  if (FULL_DAY.test(t)) return 'full';
  const out = [];
  for (const part of t.split(/[,，、;；]/).map((x) => x.trim()).filter(Boolean)) {
    const r = part.match(/^(\d{1,2})-(\d{1,2})$/);
    if (r) {
      const a = Number(r[1]), b = Number(r[2]);
      if (a > b || b > 9) return null;
      for (let i = a; i <= b; i++) out.push(i);
    } else if (/^\d{1,2}$/.test(part) && Number(part) <= 9) out.push(Number(part));
    else return null;
  }
  return out.length ? [...new Set(out)] : null;
}

/** 找學生：座號、學號、姓名皆可；找不到或不唯一回傳 { error } */
export function findStudent(students, key) {
  const k = String(key ?? '').trim();
  if (!k) return { error: '沒有填學生' };
  const hits = students.filter((s) => String(s.name ?? '') === k || String(s.studentNo ?? '') === k || (/^\d{1,3}$/.test(k) && Number(s.seat) === Number(k)));
  if (hits.length === 1) return { student: hits[0] };
  if (hits.length > 1) return { error: `「${k}」對到 ${hits.length} 位學生，請改填學號` };
  return { error: `找不到學生「${k}」` };
}

/**
 * 解析貼上的請假紀錄。
 * @param {string} text
 * @param {{students, absences, semester, slotsOf: (date)=>[{period, subject}]}} ctx
 * @returns {{ rows: Array, ok: number, warn: number, error: number }}
 */
export function parseLeavePaste(text, ctx) {
  const rows = [];
  const existing = new Set((ctx.absences ?? []).map((a) => `${a.studentId}|${a.date}|${a.period}`));
  const seen = new Set();
  for (const cells of splitRows(text)) {
    const raw = cells.join(' ');
    // 跳過標題列
    if (/日期/.test(cells[1] ?? '') || /^(座號|學號|姓名|學生)$/.test(cells[0] ?? '')) continue;
    const [who, dateS, perS, typeS, ...rest] = cells;
    const note = rest.join(' ').trim();
    const base = { raw, note };
    const st = findStudent(ctx.students ?? [], who);
    const date = parseDate(dateS, ctx.semester);
    const type = normalizeLeaveType(typeS);
    let periods = parsePeriods(perS);
    const errs = [];
    if (st.error) errs.push(st.error);
    if (!date) errs.push(`日期「${dateS ?? ''}」看不懂`);
    else if (ctx.semester?.startDate && (date < ctx.semester.startDate || date > ctx.semester.endDate)) errs.push('日期不在學期內');
    if (!type) errs.push(`假別「${typeS ?? ''}」看不懂（可用：${Object.values(LEAVE_TYPES).join('、')}）`);
    if (!periods) errs.push(`節次「${perS ?? ''}」看不懂`);
    if (errs.length) { rows.push({ ...base, level: 'error', message: errs.join('；'), student: st.student ?? null, date, type, period: null }); continue; }
    const slots = ctx.slotsOf ? ctx.slotsOf(date) : [];
    const subj = new Map(slots.map((s) => [Number(s.period), s.subject]));
    if (periods === 'full') {
      periods = [1, 2, 3, 4, 5, 6, 7].filter((p) => subj.has(p));
      if (!periods.length) { rows.push({ ...base, level: 'error', message: '這天沒有課（全天無法展開）', student: st.student, date, type, period: null }); continue; }
    }
    const majorEvent = type === 'personal' && /重大變故/.test(note);
    for (const p of periods) {
      const key = `${st.student.id}|${date}|${p}`;
      const row = { ...base, student: st.student, date, period: p, type, majorEvent, subject: subj.get(p) ?? null, level: 'ok', message: '' };
      if (existing.has(key)) Object.assign(row, { level: 'skip', message: '已經登記過，略過' });
      else if (seen.has(key)) Object.assign(row, { level: 'skip', message: '貼上內容重複，略過' });
      else if (!row.subject) Object.assign(row, { level: 'warn', message: '該節沒有課，會記錄但不計入' });
      seen.add(key);
      rows.push(row);
    }
  }
  const count = (l) => rows.filter((r) => r.level === l).length;
  return { rows, ok: count('ok'), warn: count('warn'), skip: count('skip'), error: count('error') };
}

/** 可套用的列 → 請假紀錄（不含 id） */
export function toAbsences(parsed) {
  return parsed.rows.filter((r) => r.level === 'ok' || r.level === 'warn').map((r) => ({
    studentId: r.student.id, date: r.date, period: r.period, type: r.type,
    ...(r.majorEvent ? { majorEvent: true } : {}), ...(r.note ? { note: r.note } : {}), source: '批次貼上',
  }));
}
