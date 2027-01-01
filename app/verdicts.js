// 判定改變（#321，DESIGN.md §40）：和上次按「知道了」時的判定比，列出誰、哪一科變了、為什麼。
// 快照與紀錄只存學生代號、科目、等級、缺課／應出席，不存姓名；跟著資料檔走（data.verdicts、data.verdictLog）。
import { compareSubjects } from '../src/subject-order.js';
import { levelSnapshot } from './importbatch.js';
import { hasAbsenceData } from './flow.js';
import { ENGINE_VERSION } from '../src/engine.js';
import { modeLabel, officialOf } from './ui.js';

const RANK = { safe: 0, remind: 1, near: 2, all: 3 };
const LOG_KEEP = 200;
const UNKNOWN_SOURCE = '預排假日期已到';

const same = (a, b) => a?.[0] === b?.[0] && a?.[1] === b?.[1] && a?.[2] === b?.[2];

/**
 * 目前的判定（正式算法）。沒有任何缺曠資料的班、暫停判定與沒有節次的科目不列：那些不是判定。
 * @returns {{ items: Object<string, [string, number, number]>, info: Map<string, object> }} 鍵＝班級|學生|科目
 */
export function currentVerdicts(data, rev) {
  const items = {};
  const info = new Map();
  const counted = new Map(data.classes.map((c) => [c.id, hasAbsenceData(data, [c])]));
  for (const [key, x] of levelSnapshot(data, rev, 'noExclusion')) {
    const classId = key.split('|')[0];
    if (!(x.level in RANK) || !counted.get(classId)) continue;
    items[key] = [x.level, x.missed, x.total];
    info.set(key, { classId, studentId: x.studentId, subject: x.subject, className: x.className, seat: x.seat, name: x.name });
  }
  return { items, info };
}

/** 短雜湊（只用來看有沒有變，不求防碰撞） */
function hash(value) {
  const s = JSON.stringify(value ?? null);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(36);
}

/** 會影響判定的資料各算一個指紋，用來說明「這段期間改了什麼」 */
export function sourceSignature(data, day, version = ENGINE_VERSION) {
  // 只有報告會用、或和計算無關的設定不算
  const { schoolName, signers, schoolSummarySign, reportSections, warningNote, backupKeep, backupDays, defaultScope, autoSeat, movesConfirmed, noMoves, officialMode, finalWait, ...settings } = data.settings ?? {};
  const classes = data.classes ?? [];
  const school = Object.entries(data.school?.classes ?? {});
  return {
    day,
    version,
    mode: officialOf(data),
    attN: data.attendance?.imports?.length ?? 0,
    att: hash((data.attendance?.imports ?? []).map(({ rows, clears, date1904 }) => [rows, clears, date1904])),
    leave: hash(classes.map((c) => [c.id, c.absences, c.rollEdits])),
    roster: hash(classes.map((c) => [c.id, c.grade, c.scope, c.trackedStudentIds, c.students])),
    subjects: hash(classes.map((c) => [c.id, c.subjectSettings])),
    timetable: hash(school.map(([k, c]) => [k, (c.timetableVersions ?? []).map(({ parser, parserOk, ...v }) => v)])),
    moves: hash(school.map(([k, c]) => [k, (c.moves ?? []).map(({ parser, parserOk, log, ...m }) => m)])),
    // fixedMarks 是程式照固定行事表產生的（改設定、改行事曆才會跟著變），不算另一個來源
    calendar: hash([data.school?.calendar, classes.map((c) => [c.dayMarks, c.periodMarks, c.calendarExcluded])]),
    settings: hash([data.semester, settings]),
  };
}

/** 兩個指紋之間改了什麼（不含日期） */
export function sourcesBetween(a, b) {
  if (!a) return [];
  const out = [];
  if (b.attN > a.attN) out.push('匯入缺曠檔');
  else if (a.att !== b.att) out.push('缺曠紀錄有變動');
  if (a.leave !== b.leave) out.push('請假紀錄有變動');
  if (a.roster !== b.roster) out.push('名單有變動');
  if (a.timetable !== b.timetable) out.push('課表有變動');
  if (a.moves !== b.moves) out.push('調課有變動');
  if (a.calendar !== b.calendar) out.push('行事曆有變動');
  if (a.mode !== b.mode) out.push(`設定改成「${modeLabel(b.mode)}」`);
  if (a.settings !== b.settings || a.subjects !== b.subjects) out.push('設定有變動');
  if (a.version !== b.version) out.push(`程式更新到 ${b.version}`);
  return out;
}

const countChanges = (pairs) => ({
  up: pairs.filter(([a, b]) => RANK[b[0]] > RANK[a[0]]).length,
  down: pairs.filter(([a, b]) => RANK[b[0]] < RANK[a[0]]).length,
});

/**
 * 記下目前的判定：第一次靜默建立基準；之後有變動就寫一筆變動紀錄。基準只有按「知道了」才換。
 * @param {object} data 只改 data.verdicts、data.verdictLog
 * @returns {boolean} 有沒有寫入東西
 */
export function updateVerdicts(data, current, sig, at = new Date().toISOString()) {
  const v = data.verdicts;
  if (!v) {
    if (!Object.keys(current.items).length) return false;
    data.verdicts = { at, items: { ...current.items }, last: {}, why: {}, sig };
    return true;
  }
  const prev = { ...v.items, ...v.last };
  const changed = Object.keys(current.items).filter((k) => k in prev && !same(prev[k], current.items[k]));
  const added = Object.keys(current.items).filter((k) => !(k in v.items));
  const sources = sourcesBetween(v.sig, sig);
  if (!changed.length && !added.length && !sources.length) return false;
  const items = { ...v.items };
  for (const k of added) items[k] = current.items[k];
  const last = { ...v.last };
  for (const [k, now] of Object.entries(current.items)) {
    if (same(items[k], now)) delete last[k]; else last[k] = now;
  }
  const labels = sources.length ? sources : [UNKNOWN_SOURCE];
  const why = { ...v.why };
  for (const k of changed) why[k] = [...new Set([...(why[k] ?? []), ...labels])];
  data.verdicts = { at: v.at, items, last, why, sig };
  const counts = countChanges(changed.map((k) => [prev[k], current.items[k]]));
  if (sources.length || counts.up || counts.down) {
    data.verdictLog = [...(data.verdictLog ?? []), { at, sources: labels, ...counts }].slice(-LOG_KEEP);
  }
  return true;
}

/** 按「知道了」：目前判定成為新基準（暫時算不出來的沿用舊基準） */
export function acknowledgeVerdicts(data, current, sig, at = new Date().toISOString()) {
  data.verdicts = { at, items: { ...data.verdicts?.items, ...current.items }, last: {}, why: {}, sig };
}

/**
 * 判定改變卡只看目前範圍（三視角清單 E）：只過濾顯示，基準仍是全校一份。範圍內沒有改變回傳 null。
 * @param {ReturnType<typeof verdictChanges>} m @param {string[]|null} classIds null＝全校
 */
export function scopeChanges(m, classIds) {
  if (!m || !classIds) return m;
  const ids = new Set(classIds);
  const up = m.up.filter((r) => ids.has(r.classId));
  const down = m.down.filter((r) => ids.has(r.classId));
  if (!up.length && !down.length) return null;
  return { ...m, up, down, lost: down.filter((r) => r.was[0] === 'all').length, schoolTotal: m.up.length + m.down.length };
}

/**
 * 檢核結果最上面那張卡；沒有判定改變回傳 null。
 * @returns {{ since, sources: string[], up: object[], down: object[], lost: number } | null}
 */
export function verdictChanges(data, current) {
  const v = data.verdicts;
  if (!v) return null;
  const rows = [];
  for (const [key, now] of Object.entries(current.items)) {
    const was = v.items[key];
    if (!was || was[0] === now[0]) continue;
    const why = v.why?.[key] ?? [];
    rows.push({ key, ...current.info.get(key), was, now, reason: why.length === 1 ? why[0] : '原因不只一項，請看變動紀錄' });
  }
  if (!rows.length) return null;
  const order = (level) => (a, b) => RANK[level(b)] - RANK[level(a)] || a.className.localeCompare(b.className, 'zh-Hant', { numeric: true }) || (a.seat ?? 999) - (b.seat ?? 999) || compareSubjects(a.subject, b.subject);
  const up = rows.filter((r) => RANK[r.now[0]] > RANK[r.was[0]]).sort(order((r) => r.now[0]));
  const down = rows.filter((r) => RANK[r.now[0]] < RANK[r.was[0]]).sort(order((r) => r.was[0]));
  return {
    since: v.at,
    sources: [...new Set((data.verdictLog ?? []).filter((x) => x.at > v.at).flatMap((x) => x.sources))],
    up, down,
    lost: down.filter((r) => r.was[0] === 'all').length,
  };
}
