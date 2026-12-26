// 請假紀錄批次貼上：從 Excel 或文字貼上，每列「學生、日期、節次、假別、備註」。
// 學生可填座號、學號或姓名；日期可用 2026-11-03、2026/11/3、115/11/3、11/3；
// 節次可用 3、3-5、3~5、3,5、3、5、第3節、全天（＝當天第 1～7 節中有課的節次）。
// 解析結果逐節列出，紅色（error）不套用，黃色（warn）照常套用但提醒。
import { normalizeLeaveType, LEAVE_TYPES } from '../src/index.js';

const FULL_DAY = /^(全天|整天|全日|1-7|1~7)$/;

/** 把貼上的文字切成列與欄（Tab 優先，否則以逗號（前後可有空白）或連續空白分隔） */
export function splitRows(text) {
  return String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const cells = l.includes('\t') ? l.split('\t') : l.split(/\s*[,，]\s*|\s+/);   // 逗號前後可有空白（「1, 2026/9/1, 3, 曠」）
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
 * 跨班找學生（DESIGN.md §5〈0 學分檢核對象〉第 5 個入口）。
 * - 學生欄可加班級在前面：「高一乙班 7」「高一丙 王小明」。
 * - 只寫座號時指目前的班；姓名、學號在所有有名單的班裡找，對到多位時優先取被檢核的那位。
 * - 找到但不在 0 學分檢核對象 → tracked: false（預覽標黃，可一鍵加入）。
 * @param {Array<{id, name, classKey, students, trackedIds: Set}>} classes
 */
export function makeResolver(classes, currentId) {
  const names = classes.flatMap((c) => [c.name, c.classKey].filter(Boolean).map((n) => ({ n, c }))).sort((a, b) => b.n.length - a.n.length);
  const current = classes.find((c) => c.id === currentId) ?? null;
  const resolve = (who) => {
    let k = String(who ?? '').trim();
    if (!k) return { error: '沒有填學生' };
    const pre = names.find(({ n }) => k.startsWith(n));
    let pool = classes;
    if (pre) {
      k = k.slice(pre.n.length).trim();
      if (!k) return { error: `只寫了班級「${pre.c.name}」，沒有學生` };
      pool = [pre.c];
    } else if (/^\d{1,3}$/.test(k)) pool = current ? [current] : [];
    const match = (s) => String(s.name ?? '') === k || String(s.studentNo ?? '') === k || (/^\d{1,3}$/.test(k) && Number(s.seat) === Number(k));
    let hits = pool.flatMap((c) => (c.students ?? []).filter(match).map((student) => ({ student, cls: c })));
    if (hits.length > 1) {
      const t = hits.filter((h) => h.cls.trackedIds.has(h.student.id));
      if (t.length === 1) hits = t;
    }
    if (hits.length > 1) return { error: `「${k}」對到 ${hits.length} 位學生，請在前面加班級或改填學號` };
    if (!hits.length) return { error: `找不到學生「${k}」${pre ? `（${pre.c.name}）` : ''}` };
    const [{ student, cls }] = hits;
    return { student, cls, tracked: cls.trackedIds.has(student.id) };
  };
  resolve.isClassName = (t) => names.some(({ n }) => n === String(t ?? '').trim());
  return resolve;
}

/**
 * 解析貼上的請假紀錄。
 * @param {string} text
 * @param {{students?, resolve?, absences, semester, slotsOf: (date, cls)=>[{period, subject}]}} ctx
 *   只給 students＝單班（舊用法）；給 resolve（makeResolver）＝跨班。
 * @returns {{ rows: Array, ok: number, warn: number, skip: number, error: number, untracked: number, classes: number }}
 */
export function parseLeavePaste(text, ctx) {
  const rows = [];
  const existing = new Set((ctx.absences ?? []).map((a) => `${a.studentId}|${a.date}|${a.period}`));
  const seen = new Set();
  const resolve = ctx.resolve ?? ((who) => { const r = findStudent(ctx.students ?? [], who); return r.error ? r : { ...r, cls: null, tracked: true }; });
  for (let cells of splitRows(text)) {
    // 沒用 Tab 分隔時「高一乙班 7」會被切成兩欄：班級名稱單獨一欄就跟下一欄合併
    if (resolve.isClassName?.(cells[0]) && cells.length >= 5) cells = [`${cells[0]} ${cells[1]}`, ...cells.slice(2)];
    const raw = cells.join(' ');
    // 跳過標題列
    if (/日期/.test(cells[1] ?? '') || /^(座號|學號|姓名|學生)$/.test(cells[0] ?? '')) continue;
    const [who, dateS, perS, typeS, ...rest] = cells;
    const note = rest.join(' ').trim();
    const base = { raw, note };
    const st = resolve(who);
    const date = parseDate(dateS, ctx.semester);
    const type = normalizeLeaveType(typeS);
    let periods = parsePeriods(perS);
    const errs = [];
    if (st.error) errs.push(st.error);
    if (!date) errs.push(`日期「${dateS ?? ''}」看不懂`);
    else if (ctx.semester?.startDate && (date < ctx.semester.startDate || date > ctx.semester.endDate)) errs.push('日期不在學期內');
    if (!type) errs.push(`假別「${typeS ?? ''}」看不懂（可用：${Object.values(LEAVE_TYPES).join('、')}）`);
    if (!periods) errs.push(`節次「${perS ?? ''}」看不懂`);
    const who2 = { student: st.student ?? null, cls: st.cls ?? null };
    if (errs.length) { rows.push({ ...base, ...who2, level: 'error', message: errs.join('；'), date, type, period: null }); continue; }
    const slots = ctx.slotsOf ? ctx.slotsOf(date, st.cls) : [];
    const subj = new Map(slots.map((s) => [Number(s.period), s.subject]));
    if (periods === 'full') {
      periods = [1, 2, 3, 4, 5, 6, 7].filter((p) => subj.has(p));
      if (!periods.length) { rows.push({ ...base, ...who2, level: 'error', message: st.tracked ? '這天沒有課（全天無法展開）' : '不在 0 學分檢核對象，無法展開「全天」；加入後再看', date, type, period: null, untracked: !st.tracked }); continue; }
    }
    const majorEvent = type === 'personal' && /重大變故/.test(note);
    for (const p of periods) {
      const key = `${st.student.id}|${date}|${p}`;
      const row = { ...base, ...who2, date, period: p, type, majorEvent, subject: subj.get(p) ?? null, level: 'ok', message: '' };
      if (existing.has(key)) Object.assign(row, { level: 'skip', message: '已經登記過，略過' });
      else if (seen.has(key)) Object.assign(row, { level: 'skip', message: '貼上內容重複，略過' });
      else if (!st.tracked) Object.assign(row, { level: 'untracked', message: '不在 0 學分檢核對象' });
      else if (!row.subject) Object.assign(row, { level: 'warn', message: '該節沒有課，會記錄但不計入' });
      seen.add(key);
      rows.push(row);
    }
  }
  const count = (l) => rows.filter((r) => r.level === l).length;
  const untrackedPeople = new Set(rows.filter((r) => r.untracked || r.level === 'untracked').map((r) => r.student?.id));
  const classIds = new Set(rows.map((r) => r.cls?.id).filter(Boolean));
  return { rows, ok: count('ok'), warn: count('warn'), skip: count('skip'), error: count('error'), untracked: untrackedPeople.size, classes: classIds.size };
}

/** 可套用的列 → 請假紀錄（不含 id） */
export function toAbsences(parsed) {
  return parsed.rows.filter((r) => r.level === 'ok' || r.level === 'warn').map((r) => ({
    studentId: r.student.id, ...(r.cls ? { classId: r.cls.id } : {}), date: r.date, period: r.period, type: r.type,
    ...(r.majorEvent ? { majorEvent: true } : {}), ...(r.note ? { note: r.note } : {}), source: '批次貼上',
  }));
}
