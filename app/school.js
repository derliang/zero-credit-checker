// 全校資料的匯入與維護（Issue #9）：課表、調課單、行事曆一律存全校一份（data.school），
// 只有「0 學分檢核對象」才建立班級資料。這裡全是純函式（直接修改傳入的 data），網頁介面與測試共用。
import { swapGroups, canSplitSheet } from './move-groups.js';
import { aliasesOf, removeRule, saveRule } from './rules.js';
import { applyCalendarRules, calRulesOf, stripCalendarRules } from '../src/calendar-rules.js';
import { mergeImport, markKey, isImported } from './calendar-list.js';
import { importers } from '../src/index.js';
import { DEFAULT_PERIOD_TIMES } from '../src/import/calendar.js';
import { classKey, termYearFor, nearestYearDate, ymd, toHalfWidth, addDaysIso, isTemporaryVersion, withResumes } from '../src/import/common.js';
import { leftoverMoves, buildActualSchedule, issuedDateOf, resolveMoves } from '../src/schedule.js';
import { isCancelSlip, classCopyWins } from '../src/slips.js';
import { newClass, ensureSchoolClass, trackedStudents, marksOf, normalizeData, uid as makeId, autoSupersededOf } from './model.js';
import { semesterSrcAfterImport, syncFixed } from './fixed.js';

/** 課表匯入預覽的「檢核」欄預設：已在檢核的班級勾；尚無任何班級時全不勾（2026-12-11 調度員決定） */
export function defaultTimetableChoice(data, tt) {
  return tt.classes.map((c) => c.classKey);   // 課表裡的班全部建立班級資料
}

const sameCells = (a, b) => JSON.stringify(a.cells ?? {}) === JSON.stringify(b.cells ?? {});
/** 內容相同、寫明的結束日也相同（沒寫＝到學期末或下一版）。只有結束日不同也是不同的課表，不能當成匯入過 */
const endNoted = (v) => (v.endsAtSemesterEnd === false ? v.endDate ?? '' : '');
const sameVersion = (a, b) => sameCells(a, b) && endNoted(a) === endNoted(b);

/** 這次匯入的檔裡，同一班、格子相同的表沒讀對的地方（併在一起，不重複） */
function readIssuesOf(tt, tc) {
  const all = tt.classes.filter((c) => c.classKey === tc.classKey && sameVersion(c.version, tc.version)).flatMap((c) => c.version.readIssues ?? []);
  return [...new Map(all.map((i) => [JSON.stringify(i), i])).values()];
}

/** 重新匯入：版本的讀取問題換成這次讀到的；和原本不同時，之前按過的「確認無誤」不算數 */
function setReadIssues(v, issues) {
  if (JSON.stringify(v.readIssues ?? []) === JSON.stringify(issues)) return;
  delete v.readIssuesOk;
  if (issues.length) v.readIssues = issues; else delete v.readIssues;
}

/**
 * 只排起訖日期，不合併、不刪掉任何版本：使用者另外指定生效日的版本，內容可能和前一版完全相同。
 * assembleVersions 會併掉內容相同的相鄰版本，所以暫時在 cells 裡放各版的序號，讓每一版都不一樣。
 */
export function scheduleVersions(list, semester) {
  const marked = list.map((v, i) => ({ ...v, cells: { ...v.cells, '#': i }, seq: i }));
  return importers.assembleVersions(marked, semester).versions.map(({ seq, cells, ...v }) => ({ ...v, cells: list[seq].cells }));
}

/**
 * 在課表頁改過一班的版本清單後重排接回段。改到的那一版如果是接回段，從此當一般版本（改的內容不會被重推蓋掉）。
 */
export function refreshResumes(list, semester, editedId = null) {
  return withResumes(list.map((v) => {
    if (v.id !== editedId || !v.resumes) return v;
    const { resumes, ...own } = v;
    return own;
  }), semester);
}

/** 在課表頁刪掉一班的某一版。刪的是補充課表時，原版接回原本的期間 */
export function deleteClassVersion(list, id, semester) {
  const v = list.find((x) => x.id === id);
  const rest = list.filter((x) => x.id !== id).map((x) => ({ ...x }));
  if (!v || v.resumes) return rest;
  if (isTemporaryVersion(v, semester)) {
    const real = rest.filter((x) => !x.resumes).sort((a, b) => a.startDate.localeCompare(b.startDate));
    const prev = real.filter((x) => x.startDate < v.startDate).at(-1);
    const next = real.find((x) => x.startDate > v.startDate);
    if (prev && !isTemporaryVersion(prev, semester) && addDaysIso(prev.endDate, 1) >= v.startDate) prev.endDate = next ? addDaysIso(next.startDate, -1) : semester.endDate;
  }
  return withResumes(rest.filter((x) => !x.resumes), semester);
}

/**
 * 「新增版本（複製目前這版）」：把原版的期間切成兩段，原版到切點前一天、新版從切點起到原版的結束日。
 * 內容是複製的，切開當下判定結果不變，兩版也不重疊。切點＝今天（落在原版期間內時），否則是原版最後一天。
 * 原版只有一天或日期不全時切不開，新版沿用原版最後一天，要使用者自己改日期。
 * @returns {{ versions: object[], split: boolean, from: string, baseEnd: string }}
 */
export function copyVersion(list, base, { id, today, addDays, semester = null }) {
  const split = !!(base.startDate && base.endDate && base.startDate < base.endDate);
  const from = !split ? base.endDate || semester?.startDate || ''
    : today > base.startDate && today <= base.endDate ? today : base.endDate;
  const baseEnd = split ? addDays(from, -1) : base.endDate;
  const copy = { ...structuredClone(base), id, label: `${base.label}（新版本）`, startDate: from, endDate: base.endDate || semester?.endDate || '' };
  delete copy.published;   // 手動複製的不是學校發布的課表
  delete copy.source;
  delete copy.archive;
  delete copy.resumes;
  const versions = list.map((v) => {
    if (v.id !== base.id || !split) return v;
    const { resumes, ...own } = v;   // 手動切過的接回段從此是一般版本
    return { ...own, endDate: baseEnd };
  });
  return { versions: [...versions, copy], split, from, baseEnd };
}

/**
 * 檔名括號裡的日期：(1005) 是月日，年份依這份課表的學年度＋學期推（推不出用學期起日）；(1151005) 含民國年。
 * @returns {string|null}
 */
function fileNameDate(fileName, tt, semester) {
  let out = null;
  for (const [, digits] of toHalfWidth(fileName ?? '').matchAll(/\(\s*(\d{7}|\d{4})\s*\)/g)) {
    const m = Number(digits.slice(-4, -2));
    const d = Number(digits.slice(-2));
    const iso = digits.length === 7 ? ymd(Number(digits.slice(0, 3)) + 1911, m, d)
      : tt.academicYear ? ymd(termYearFor(tt.academicYear, tt.term, m), m, d)
        : semester?.startDate ? nearestYearDate(m, d, semester.startDate) : null;
    if (iso && (!out || iso > out)) out = iso;
  }
  return out;
}

/**
 * 這份課表的發布日（使用者 2026-12-26）：檔內備註與檔名上最新的日期，預覽預填、可改。
 * 有學期時，晚於休業式的日期不採用，早於開學日的算開學日。
 * @returns {string|null} 備註和檔名都沒有日期＝null
 */
export function timetablePublishDate(tt, semester = null) {
  const dates = tt.classes.filter((c) => c.version.startsFromRemark).map((c) => c.version.startDate);
  dates.push(fileNameDate(tt.fileName, tt, semester));
  const latest = dates.filter((d) => d && !(semester?.endDate && d > semester.endDate)).sort().at(-1) ?? null;
  return latest && semester?.startDate && latest < semester.startDate ? semester.startDate : latest;
}

/**
 * 這次匯入的每一班會怎麼處理（預覽與套用共用，不改 data）。匯入一律是「新增版本」，已存的版本不合併、不刪除。
 * 學校發布新版課表時多數班沒改，仍然要記成新的一版（使用者 2026-12-26）。
 * 每班的生效日：
 * - 這班第一份課表：照檔案（備註的日期；沒寫＝開學日，學期還沒設定時沒標日期的彼此算同一天）。
 * - 之後的課表：備註寫了新日期照備註；備註的日期（沒寫＝開學日）已被較早發布的課表用掉，就用這份的發布日。
 * - 較晚發布的課表先匯入、占到這次的日期時，把它改到它自己的發布日，任意順序匯入結果相同。
 * from：使用者在預覽改過的發布日；改過之後「同一個檔匯入過」不算重複，只有同一天、同內容才算。
 * status：first 這班第一份課表／new 新增一版／same 已經匯入過，不重複新增／
 *         conflict 同一生效日已有內容不同的版本（要使用者決定取代或保留）／
 *         needdate 這份課表推不出日期、這班已有版本，要使用者填生效日。
 * @returns {Array<{ tc, startDate: string|null, at: string, usedFrom: boolean, status: string, old: object[], like: object|null, duplicate: boolean, moved: Array<{ id, to: string }> }>}
 */
export function planTimetableImport(data, tt, semester = null, from = '', twin = null) {
  const opening = semester?.startDate || '';
  const start = (d) => d || opening;
  const published = timetablePublishDate(tt, semester);
  const override = !!from && from !== published;
  const issued = from || published;   // 這份課表的發布日
  // 已存的版本：記下的發布日；舊版網站匯入的沒記，退而看檔名
  const recorded = (v) => v.published || (v.source ? fileNameDate(v.source, tt, semester) : null);
  // 再退一步：匯入來的版本至少是它生效那天以前發布的
  const gen = (v) => recorded(v) || (v.source && start(v.startDate) > opening ? v.startDate : null);
  // 學校不同版次的課表常用同一個檔名。這份推得出發布日、已存的版本卻沒記時，要找得到「從發布日開始」的同檔名版本，
  // 才是舊版網站匯入過的同一個檔；找不到＝先前那份根本沒寫日期，是另一版課表
  const hadDated = () => tt.classes.some((tc) => (data.school?.classes?.[tc.classKey]?.timetableVersions ?? []).some((v) => v.source === tt.fileName && start(v.startDate) === published));
  const sameFile = (v) => !!tt.fileName && v.source === tt.fileName && (!published || (recorded(v) ? recorded(v) >= published : hadDated()));

  const place = (list, tc) => {
    const own = tc.version.startsFromRemark ? tc.version.startDate : null;
    const result = (startDate, status, extra = {}) => ({ startDate, at: start(startDate), status, old: [], like: null, duplicate: status === 'same', usedFrom: false, moved: [], ...extra });
    if (!list.length) return result(own, 'first');
    if (!override) {
      const mine = list.filter(sameFile);
      const like = mine.find((v) => sameCells(v, tc.version));
      if (like) {
        // 之前選了「兩份都保留」的同一天舊版本：重匯時照樣可以選取代收掉
        const old = list.filter((v) => start(v.startDate) === start(like.startDate) && !sameCells(v, tc.version));
        return result(like.startDate, old.length ? 'conflict' : 'same', { like, old, duplicate: true });
      }
      // 同一個檔、同一天，內容卻不同（在網站上改過格子）：問取代或保留
      const edited = published ? mine.find((v) => start(v.startDate) === start(own)) : null;
      if (edited) return result(edited.startDate, 'conflict', { old: [edited] });
      // 同一批裡沒日期和有日期的同內容課表（#483，見 orderTimetableFiles）：沒日期的那份建第一版，有日期的把發布日記上去
      if (twin?.(tc)) {
        if (!issued) { const like = list.find((v) => sameVersion(v, tc.version)); return result(like?.startDate ?? own, 'same', { like: like ?? null }); }
        const bare = list.find((v) => !v.published && !gen(v) && sameVersion(v, tc.version));
        if (bare) { bare.published = issued; return result(bare.startDate, 'same', { like: bare, stamp: issued }); }
      }
    }
    if (!issued) {
      // 內容完全相同（檔名不同也一樣）＝已經匯入過，不必問發布日（#483）
      const like = list.find((v) => sameVersion(v, tc.version));
      return like ? result(like.startDate, 'same', { like }) : result(own, 'needdate');
    }
    const older = (v) => !gen(v) || gen(v) < issued;
    // 備註日期是新的，手動建的版本不影響；沒寫日期的，任何較早的版本都表示開學日已經有課表
    const taken = list.some((v) => (own == null || v.source) && older(v) && start(v.startDate) >= start(own));
    const startDate = taken ? issued : own;
    const at = start(startDate);
    const moved = [];
    for (const v of list) {
      const g = gen(v);
      if (!v.source || !g || g <= issued || g <= start(v.startDate) || start(v.startDate) > at) continue;
      moved.push({ id: v.id, to: g });
      v.startDate = g;
    }
    const here = list.filter((v) => start(v.startDate) === at);
    const like = here.find((v) => sameVersion(v, tc.version)) ?? null;
    const old = here.filter((v) => !sameVersion(v, tc.version));
    return result(startDate, old.length ? 'conflict' : like ? 'same' : 'new', { old, like, duplicate: !!like, usedFrom: taken, moved });
  };

  const lists = new Map();   // classKey → 已存的版本＋同一個檔案裡排在前面的版本
  return tt.classes.map((tc) => {
    // 接回段不是匯入過的課表，比對重複時不看
    const list = lists.get(tc.classKey) ?? (data.school?.classes?.[tc.classKey]?.timetableVersions ?? []).filter((v) => !v.resumes).map((v) => ({ ...v }));
    const r = place(list, tc);
    if (!r.duplicate && r.status !== 'needdate') list.push({ ...tc.version, id: undefined, startDate: r.startDate, source: tt.fileName, archive: tt.archive, published: issued ?? undefined });
    lists.set(tc.classKey, list);
    return { tc, ...r };
  });
}

/**
 * 這次匯入的課表裡，和已存版本「生效日相同、內容不同」的班：兩份都留會日期重疊、判定暫停，要問使用者是否取代。
 * @returns {Array<{ classKey, className, startDate: string, old: object[] }>}
 */
export function sameDateVersions(data, tt, semester = null, from = '') {
  return planTimetableImport(data, tt, semester, from).filter((p) => p.status === 'conflict')
    .map((p) => ({ classKey: p.tc.classKey, className: p.tc.className, startDate: p.at, old: p.old }));
}

/** 各節時間照節次遞增：每一節結束晚於開始，且不早於前一節結束。下午寫成 01:00（12 小時制）會在這裡擋下 */
function risingTimes(times) {
  let last = '';
  return Object.keys(times).sort((a, b) => Number(a) - Number(b)).every((p) => {
    const { start, end } = times[p];
    const ok = start < end && start >= last;
    last = end;
    return ok;
  });
}

/**
 * 匯入行事曆用的各節時間（只取數字節次），由全校各班課表讀到的時間算出，沒讀到的用預設值。
 * 某班的時間（沒讀到的節次補預設後）不是逐節遞增：那一班整班不採用，unread 列班名。
 * 各班不一致：那一節用最多班的時間，一樣多就用預設，differ 列節次。合起來仍不遞增就全部用預設。
 * 課表版本刪光的班不算。
 * @returns {{ times: object, unread: string[], differ: string[] }}
 */
export function periodTimeReport(data) {
  const votes = new Map(); // 節次 → Map(時間 → 班數)
  const unread = [];
  for (const c of Object.values(data.school?.classes ?? {})) {
    if (!(c.timetableVersions ?? []).length) continue;
    const read = Object.entries(c.periodTimes ?? {}).filter(([p, t]) => /^\d+$/.test(p) && t?.start && t?.end);
    if (!read.length) continue;
    if (!risingTimes({ ...DEFAULT_PERIOD_TIMES, ...Object.fromEntries(read) })) { unread.push(c.className); continue; }
    for (const [p, t] of read) {
      const at = votes.get(p) ?? new Map();
      const key = `${t.start}-${t.end}`;
      votes.set(p, at.set(key, (at.get(key) ?? 0) + 1));
    }
  }
  const chosen = {};
  const differ = [];
  for (const [p, at] of votes) {
    const [first, second] = [...at].sort((a, b) => b[1] - a[1]);
    if (second) differ.push(p);
    if (second && second[1] === first[1]) continue;
    const [start, end] = first[0].split('-');
    chosen[p] = { start, end };
  }
  const times = { ...DEFAULT_PERIOD_TIMES, ...chosen };
  return { times: risingTimes(times) ? times : { ...DEFAULT_PERIOD_TIMES }, unread, differ: differ.sort((a, b) => Number(a) - Number(b)) };
}

export const periodTimesOf = (data) => periodTimeReport(data).times;

/** 課表的各節時間有沒採用的地方時，接在匯入訊息後面的話；都採用了回傳空字串 */
export function periodTimeNote(data) {
  const { unread, differ } = periodTimeReport(data);
  return [
    unread.length ? `${unread.join('、')}課表上的各節時間不是逐節往後（下午要寫 13:00 這種 24 小時制），沒有採用` : '',
    differ.length ? `各班課表第 ${differ.join('、')} 節的時間不一樣，用最多班的時間（一樣多就用預設時間）` : '',
  ].filter(Boolean).join('；');
}

/**
 * 套用課表匯入：檔案裡每一班的課表都存進全校資料（不論有沒有勾「檢核」）；
 * 已有課表的班是「新增一個版本」，檔案裡沒有的班不動。
 * 勾選的班級若還沒有班級資料就建立（整班檢核），原本「不檢核」的改成整班，已是「挑學生」的不動。
 * from：使用者改過的發布日（見 planTimetableImport）。
 * replaceSameDate：使用者選了「取代」時，同一生效日的舊版本由這次的取代（只刪匯入前就在的版本）。
 * @returns {{ added: number, stored: number, versions: number, unchanged: number, replaced?: number, moved?: number, needDate?: number }}
 *          added＝新增的檢核班級、versions＝新增的課表版本、unchanged＝已經匯入過沒重複新增的班、
 *          replaced＝有舊版本被取代的班、moved＝有舊版本改了日期的班、needDate＝沒有日期而沒新增的班（預覽會擋下）
 */
export function applyTimetableImport(data, tt, chosenKeys, { semester = null, labelOf = (v) => v.label || '課表', uid = makeId, replaceSameDate = false, from = '', twin = null } = {}) {
  const chosen = new Set(chosenKeys);
  let added = 0;
  let versionsAdded = 0;
  let unchanged = 0;
  let replaced = 0;
  let movedClasses = 0;
  let needDate = 0;
  const issued = from || timetablePublishDate(tt, semester);
  // 已存版本的發布日；舊版網站匯入的沒記，退而看檔名、生效日
  const issuedOf = (v) => v.published || (v.source ? fileNameDate(v.source, tt, semester) ?? (v.startDate > (semester?.startDate ?? '') ? v.startDate : '') : '');
  const datedLabel = (name, date) => `${name}（${date.slice(5).replace('-', '/')}起）`;
  for (const p of planTimetableImport(data, tt, semester, from, twin)) {
    const { tc } = p;
    const sc = ensureSchoolClass(data, tc.classKey, tc.className);
    sc.className = tc.className;
    if (tc.grade != null) sc.grade = tc.grade;
    // 補匯發布日較早的課表：導師照較新那一份，不換回舊的（沒寫日期的檔看它從哪天起用）
    const when = issued || p.at;
    const stale = !!sc.homeroomTeacher && !!when && sc.timetableVersions.some((v) => issuedOf(v) > when);
    if (tc.homeroomTeacher && !stale) {
      // 班級紀錄上的導師還是上一份課表帶的（沒自己改過）就跟著換
      for (const c of data.classes) if (c.classKey === tc.classKey && (!c.homeroomTeacher || c.homeroomTeacher === sc.homeroomTeacher)) c.homeroomTeacher = tc.homeroomTeacher;
      sc.homeroomTeacher = tc.homeroomTeacher;
    }
    // 課表讀到的各節上下課時間跟著這一班存；匯入行事曆時由 periodTimesOf 彙整
    if (Object.keys(tc.periodTimes ?? {}).length) sc.periodTimes = tc.periodTimes;
    const drop = new Set(replaceSameDate && p.status === 'conflict' ? p.old.map((v) => v.id) : []);
    if (drop.size) replaced++;
    const list = sc.timetableVersions.filter((x) => !drop.has(x.id)).map((x) => ({ ...x }));
    if (p.moved.length) movedClasses++;
    for (const m of p.moved) {
      const v = list.find((x) => x.id === m.id);
      if (!v) continue;
      v.startDate = m.to;
      if (!(v.endsAtSemesterEnd === false && v.endDate >= m.to)) { v.endDate = ''; delete v.endsAtSemesterEnd; }
      if (v.label === tc.className || /（\d\d\/\d\d起）$/.test(v.label ?? '')) v.label = datedLabel(tc.className, m.to);
    }
    const issues = readIssuesOf(tt, tc);
    if (p.status === 'needdate') needDate++;
    else if (p.duplicate) {
      unchanged++;
      const like = p.like && list.find((x) => x.id === p.like.id);
      if (like && p.stamp) like.published = p.stamp;
      // 目前規則重讀出一樣的內容：這一版等於核對過了（#310）
      if (like) { setReadIssues(like, issues); if (tt.parser) like.parser = tt.parser; }
    } else {
      versionsAdded++;
      // 改用發布日的版本，檔案備註的起訖不沿用
      const v = p.usedFrom
        ? { id: uid('v'), label: datedLabel(tc.className, p.startDate), cells: tc.version.cells, source: tt.fileName }
        : { ...tc.version, id: uid('v'), label: labelOf(tc.version), source: tt.fileName };
      if (tt.archive) v.archive = tt.archive;   // 同檔名的版本靠壓縮檔名分辨（#485）
      delete v.readIssues;
      list.push({ ...v, ...(tt.parser ? { parser: tt.parser } : {}), ...(issues.length ? { readIssues: issues } : {}), startDate: p.startDate, ...(issued ? { published: issued } : {}) });
    }
    // 學期未知時給空日期：版本沒有起訖就留空，等學期設定後由 fillVersionDates 補（Issue #70：
    // 以前拿「這份課表自己的生效日」當學期起日，開學版被誤補成 11/23 起）
    const sem = semester ?? { startDate: '', endDate: '' };
    sc.timetableVersions = scheduleVersions(list, sem).map(({ id, label, startDate, endDate, cells, source, archive, published, endsAtSemesterEnd, readIssues, readIssuesOk, resumes, parser, parserOk }) => ({ id, label, startDate, endDate, cells, ...(parser ? { parser } : {}), ...(parserOk ? { parserOk } : {}), ...(resumes ? { resumes } : {}), ...(source ? { source } : {}), ...(archive ? { archive } : {}), ...(published ? { published } : {}), ...(endsAtSemesterEnd === false ? { endsAtSemesterEnd } : {}), ...(readIssues ? { readIssues } : {}), ...(readIssuesOk ? { readIssuesOk } : {}) }));
    if (!chosen.has(tc.classKey)) continue;
    const c = data.classes.find((x) => x.classKey === tc.classKey);
    if (!c) {
      const nc = newClass(tc.className, 'class');
      nc.grade = tc.grade != null ? tc.grade + 9 : null;   // 班級頁年級用 10～12
      nc.homeroomTeacher = sc.homeroomTeacher ?? '';
      data.classes = [...data.classes, nc];
      added++;
    } else if (c.scope === 'none') c.scope = 'class';
  }
  data.school.sources = [...(data.school.sources ?? []), { kind: 'timetable', fileName: tt.fileName ?? '', importedAt: new Date().toISOString() }];
  if (!data.currentClassId) data.currentClassId = data.classes[0]?.id ?? null;
  // 課表換了：這次有動到的班，待確認的調課立刻重新核對，不必重新開檔（#320）
  const freed = recheckPendingMoves(data, new Set(tt.classes.map((c) => c.classKey)));
  return { ...(freed ? { freed } : {}), added, stored: tt.classes.length, versions: versionsAdded, unchanged, ...(replaced ? { replaced } : {}), ...(movedClasses ? { moved: movedClasses } : {}), ...(needDate ? { needDate } : {}) };
}

/**
 * 一次匯入多份課表：依生效日由早到晚一份一份套（和分開匯入的結果相同）。
 * @param {Array<{ tt: object, from: string }>} files from＝使用者改過的生效日，沒改給空字串
 */
export function orderTimetableFiles(files, semester = null) {
  const at = (f) => f.from || timetablePublishDate(f.tt, semester) || '';
  const list = files.map((f, i) => ({ ...f, i })).sort((a, b) => at(a).localeCompare(at(b)) || a.i - b.i);
  if (semester?.startDate) return list;
  // 還沒有開學日時比不出有日期的那份是不是開學那一版（#483）：同一批裡沒日期和有日期、同一班內容相同的，只算一版
  const sig = (tc) => JSON.stringify([tc.classKey, tc.version.cells ?? {}, endNoted(tc.version)]);
  const sigs = (dated) => new Set(list.filter((f) => !!at(f) === dated).flatMap((f) => f.tt.classes.map(sig)));
  const undated = sigs(false);
  const dated = sigs(true);
  return list.map((f) => ({ ...f, twin: (tc) => undated.has(sig(tc)) && dated.has(sig(tc)) }));
}

export function applyTimetableFiles(data, files, chosenKeys, options = {}) {
  const sum = {};
  for (const f of orderTimetableFiles(files, options.semester ?? null)) {
    const out = applyTimetableImport(data, f.tt, chosenKeys, { ...options, from: f.from, twin: f.twin });
    for (const [k, v] of Object.entries(out)) sum[k] = k === 'stored' ? Math.max(sum[k] ?? 0, v) : (sum[k] ?? 0) + v;
  }
  return sum;
}

/** 多份課表的預覽：在資料副本上依序試套，回傳每份（照原順序）各班會怎麼處理 */
/**
 * 一份課表匯入後，各班從哪天起用（設計稿第二份第 25 項：發布日和各班起用日分開寫，和實際套用一致）。
 * 已匯入過、要填日期、同日內容不同的班不算。
 * @returns {Array<{ at: string, n: number, opening: boolean, remark: boolean, first: boolean }>} 依日期排
 */
export function startDaySummary(plan, semester = null) {
  const opening = semester?.startDate || '';
  const groups = new Map();
  for (const p of plan) {
    if (p.duplicate || p.status === 'needdate' || p.status === 'conflict') continue;
    const at = p.at || opening;
    const remark = !!p.tc?.version?.startsFromRemark && p.startDate === p.tc.version.startDate && at !== opening;
    const key = `${at}|${remark}`;
    const g = groups.get(key) ?? groups.set(key, { at, n: 0, opening: !!opening && at === opening, remark, first: true }).get(key);
    g.n++;
    if (p.status !== 'first') g.first = false;
  }
  return [...groups.values()].sort((a, b) => a.at.localeCompare(b.at));
}

export function planTimetableFiles(data, files, chosenKeys, options = {}) {
  const semester = options.semester ?? null;
  const copy = structuredClone(data);
  const plans = [];
  for (const f of orderTimetableFiles(files, semester)) {
    plans[f.i] = planTimetableImport(copy, f.tt, semester, f.from, f.twin);
    applyTimetableImport(copy, f.tt, chosenKeys, { ...options, from: f.from, twin: f.twin });
  }
  return plans;
}

/**
 * 先匯入課表、後設定學期時，課表版本還沒有起訖（第 2 步在第 3 步之前）。
 * 學期日期設定後補上：沒有日期的版本照 assembleVersions 的規則排好，已有的日期不動。
 * @returns {number} 補了幾班
 */
export function fillVersionDates(data) {
  const sem = data.semester;
  if (!sem?.startDate || !sem?.endDate) return 0;
  let n = 0;
  for (const sc of Object.values(data.school?.classes ?? {})) {
    const list = sc.timetableVersions ?? [];
    if (!list.some((v) => !v.startDate || !v.endDate || isTemporaryVersion(v, sem))) continue;
    const orig = new Map(list.map((v) => [v.id, v]));
    const versions = scheduleVersions(list.map((v) => ({ ...v, startDate: v.startDate || null })), sem);
    const next = versions.map((v) => (v.resumes || !orig.has(v.id) ? v : { ...orig.get(v.id), startDate: orig.get(v.id).startDate || v.startDate, endDate: orig.get(v.id).endDate || v.endDate }));
    if (JSON.stringify(next) === JSON.stringify(list)) continue;
    sc.timetableVersions = next;
    n++;
  }
  return n;
}

/** 調課核對用：全校每班的課表版本 */
export function versionsByClass(data) {
  return Object.fromEntries(Object.entries(data.school?.classes ?? {}).map(([k, c]) => [k, c.timetableVersions]));
}

// ---------------------------------------------------------------- 重匯舊檔，還是學校改回原安排

/** 檔案指紋：認得出「同一份檔再匯一次」。畫面上用檔案的原始位元組 */
export function fileDigest(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (const x of bytes) { a = Math.imul(a ^ x, 0x01000193) >>> 0; b = Math.imul(b ^ x, 0x85ebca6b) >>> 0; }
  return `${bytes.length}-${a.toString(36)}-${b.toString(36)}`;
}
/** 拿不到原始位元組（程式直接呼叫）時，用檔名加解析出的內容當指紋 */
export const contentDigest = (preview, fileName) => fileDigest(JSON.stringify([fileName, preview.sheets.map((s) => [s.id, s.issuedDate ?? null, s.moves.map((m) => [m.subject ?? '', m.from ?? null, m.to ?? null, m.note ?? ''])])]));

/** 單上印的張次不同＝另一張單（沒印的比不出來） */
const sameSlipNo = (a, b) => a == null || b == null || a === b;

/** 內容（原訂、改訂、發單日）和這一列相同、而且可能是同一張的已存調課 */
const repeatsOf = (moves, mv, issuedDate, sheetNo) => moves.filter((x) => x.from && x.to && !x.slipCancel && isCancelSlip(x) === isCancelSlip(mv) && sameSlipNo(x.slipNo, sheetNo)
  && `${x.from.date}#${x.from.period}>${x.to.date}#${x.to.period}` === `${mv.from.date}#${mv.from.period}>${mv.to.date}#${mv.to.period}`
  && (issuedDateOf(x) ?? '') === (issuedDate ?? ''));

/** 這一班目前的調課算出來的實際課表（比較兩種解讀用） */
function arrangedDays(data, ck) {
  const sc = data.school.classes[ck];
  const { startDate, endDate } = data.semester;
  const moves = autoSupersededOf(data, sc).moves.filter((m) => !m.pending);
  const dayMarks = (data.school.calendar?.dayMarks ?? []).filter((m) => m.type === 'makeup');
  const { days } = buildActualSchedule({ semester: { startDate, endDate }, timetableVersions: sc.timetableVersions ?? [], moves, dayMarks });
  return JSON.stringify([...days].map(([date, day]) => [date, [...day].map(([p, x]) => [p, x.subject, (x.displaced ?? []).map((o) => o.subject).sort()]).sort()]));
}

/**
 * 這一批調課單裡有沒有分不出是「重匯舊檔」還是「學校改回原安排」的單（使用者 2026-12-30：不可無聲決定）。
 * 條件：內容和已存的某一列相同、這份檔的指紋沒見過，而且兩種解讀算出的實際課表不同。
 * 符合的整張單改列待確認（直接改寫 check.results）；applyMovesImport 看到 restated 會存成新的一次陳述，原本那筆照留。
 * @param {Array<{ preview, check, fileName, digest }>} files 同一批，依匯入順序
 */
export function markReverts(data, files) {
  const { startDate, endDate } = data.semester ?? {};
  if (!startDate || !endDate || startDate > endDate) return;
  const suspects = [];   // { file, sheet }
  for (const file of files) {
    const status = new Map(file.check.results.map((r) => [r.moveId, r]));
    for (const sheet of file.preview.sheets) {
      const stored = data.school?.classes?.[sheet.classKey]?.moves;
      if (!stored?.length) continue;
      const seenAgain = sheet.moves.some((mv) => {
        if (!mv.from || !mv.to || mv.cancelled || status.get(mv.id)?.superseded) return false;
        const same = repeatsOf(stored, mv, sheet.issuedDate, sheet.sheetNo);
        return same.some((x) => !x.pending && !x.cancelled) && !same.some((x) => file.digest && x.fp?.includes(file.digest));
      });
      if (seenAgain) suspects.push({ file, sheet });
    }
  }
  if (!suspects.length) return;

  /** 整批套進資料副本；restated 裡的單當成新的一次陳述，其餘照「重匯舊檔」 */
  const simulate = (restated) => {
    const school = data.school;
    const sim = { ...data, school: { ...school, classes: Object.fromEntries(Object.entries(school.classes).map(([k, c]) => [k, { ...c }])), sources: [...(school.sources ?? [])] } };
    for (const file of files) {
      const ids = new Set(restated.filter((s) => s.file === file).flatMap((s) => s.sheet.moves.map((m) => m.id)));
      const results = file.check.results.map((r) => (ids.has(r.moveId) ? { ...r, restated: true, status: 'mismatch', accepted: false } : r));
      const confirmedIds = results.filter((r) => r.status === 'mismatch').map((r) => r.moveId);
      applyMovesImport(sim, file.preview, { ...file.check, results }, { confirmedIds, fileName: file.fileName, digest: file.digest });
    }
    return sim;
  };
  const asOld = simulate([]);
  const asNew = simulate(suspects);
  const flagged = new Set();
  for (const ck of new Set(suspects.map((s) => s.sheet.classKey))) {
    const before = arrangedDays(asOld, ck);
    if (arrangedDays(asNew, ck) === before) continue;
    const mine = suspects.filter((s) => s.sheet.classKey === ck);
    const each = mine.filter((s) => arrangedDays(simulate([s]), ck) !== before);
    for (const s of each.length ? each : mine) flagged.add(s);
  }
  for (const { file, sheet } of flagged) {
    const ids = new Set(sheet.moves.map((m) => m.id));
    for (const r of file.check.results) {
      if (!ids.has(r.moveId)) continue;
      r.restated = true;
      delete r.suggested;
      if (r.status !== 'ok' && r.status !== 'mismatch') continue;
      Object.assign(r, { status: 'mismatch', severity: 'error', accepted: false, hold: true, sheetHeld: true, cause: 'revert',
        message: '和先前匯入、後來已被別張單改掉的內容相同：只是重新匯入舊檔就不要勾（維持目前安排）；學校改回原安排才勾選（以這張單為準）' });
    }
  }
}

/** 有 0 學分檢核對象的班級 classKey */
export function trackedKeys(data) {
  return new Set(data.classes.filter((c) => trackedStudents(c).length || c.scope === 'class').map((c) => c.classKey));
}

// 手動刪掉的調課列怎麼認：科目、原訂、改訂、發單日（沒有發單日用檔名）。
// 不用單號：解析修正後同一筆的單號可能不同（Issue #79）
const deletedKey = (m) => `${m.subject ?? ''}|${m.from.date}#${m.from.period}>${m.to.date}#${m.to.period}|${m.issuedDate || m.source || ''}${isCancelSlip(m) ? '|取消單' : ''}`;

/** 刪除一筆調課。匯入來的要記住：同一張單重新匯入時不自動加回（Issue #91 第 4 項） */
export function deleteMove(data, ck, moveId) {
  const sc = data.school?.classes?.[ck];
  const m = sc?.moves.find((x) => x.id === moveId);
  if (!m) return false;
  sc.moves = sc.moves.filter((x) => x.id !== moveId);
  if (m.sheetId !== '人工' && m.from && m.to) {
    const key = deletedKey(m);
    sc.deletedMoves = [...(sc.deletedMoves ?? []).filter((d) => d.key !== key), { key, deletedAt: new Date().toISOString() }];
  }
  return true;
}

/**
 * 預覽與匯入共用：調課單上的這一列是不是使用者先前刪掉的。
 * 刪的是重複列時，同內容、留著的那一筆（單號相同）照常更新，只有刪掉的那一列不加回。
 */
export function previouslyDeleted(data, ck, mv, issuedDate, fileName) {
  const sc = data.school?.classes?.[ck];
  if (!sc?.deletedMoves?.length || !mv.from || !mv.to) return false;
  const key = deletedKey({ ...mv, issuedDate, source: fileName });
  if (!sc.deletedMoves.some((d) => d.key === key)) return false;
  return !sc.moves.some((x) => x.id.replace(/~\d+$/, '') === mv.id && x.from && x.to && deletedKey(x) === key);
}

/**
 * 這一列先前是不是按過「修正後套用」：回傳改過的那一筆。重新匯入原本的單要維持改過的內容，不能變回待確認。
 * orig＝修正前的單據內容；舊存檔沒有 orig，用同一份檔（指紋）的同一個單號認。
 */
export function fixedBefore(data, ck, mv, issuedDate, print) {
  if (!mv.from || !mv.to) return null;
  const row = (x) => `${x.from.date}#${x.from.period}>${x.to.date}#${x.to.period}`;
  return data.school?.classes?.[ck]?.moves.find((x) => x.fixed && !x.restated && !isCancelSlip(mv) && (x.issuedDate ?? '') === (issuedDate ?? '')
    && (x.orig ? x.orig.subject === mv.subject && row(x.orig) === row(mv) : x.id === mv.id && !!x.fp?.includes(print))) ?? null;
}

/**
 * 重新匯入匯過的單：先前存下、不是待確認的列維持原本的狀態（套用或取消），不因這次核對不上改列待確認（直接改寫 check.results）。
 * 匯入核對是「原始課表＋發單日較早的單」逐張比的，沒有算自動取代與扣下的列；之後才匯入、發單日較早的單也會讓結果和第一次不同。
 * 只認同一份檔（指紋），或整張單每一列都匯過（舊存檔沒有指紋、換了檔名）：改過內容的單仍整張照目前的課表核對。
 * 原始檔才看得出的原因（刪除線、可能已取消等，fileHold）照樣列待確認。要排在 markReverts 之前。
 */
export function keepStoredRows(data, preview, check, print) {
  const byId = new Map(check.results.map((r) => [r.moveId, r]));
  for (const sheet of preview.sheets) {
    const stored = data.school?.classes?.[sheet.classKey]?.moves ?? [];
    if (!stored.length) continue;
    const rows = sheet.moves.filter((m) => m.from && m.to && !m.cancelled && !byId.get(m.id)?.superseded).map((m) => ({
      r: byId.get(m.id),
      old: repeatsOf(stored, m, sheet.issuedDate, sheet.sheetNo).filter((x) => x.subject === m.subject && !x.pending && !x.restated),
      changed: !!fixedBefore(data, sheet.classKey, m, sheet.issuedDate, print) || previouslyDeleted(data, sheet.classKey, m, sheet.issuedDate, ''),
    }));
    const whole = rows.every((x) => x.old.length || x.changed);
    for (const { r, old } of rows) {
      if (!r || r.fileHold || (r.status !== 'mismatch' && r.status !== 'from_empty')) continue;
      if (!old.length || !(whole || old.some((x) => x.fp?.includes(print)))) continue;
      delete r.cause;
      delete r.suggested;
      delete r.hold;
      delete r.sheetHeld;
      Object.assign(r, { status: 'ok', accepted: true, severity: null, message: '先前匯入過，維持原本的狀態' });
    }
  }
}

/**
 * 套用調課單：每班（含沒在檢核的班）都存進全校資料。
 * - 核對相符或使用者確認過的 → 套用；取消的 → 以 cancelled 留紀錄。
 * - 簡稱不符且未確認的 → 存成「待確認」（pending: true），引擎不套用；到「課表與調課」確認後才套用。
 * - 原訂節次沒課 → 也存成待確認：那一節的課多半是另一張還沒匯入的單調進來的，匯入後自動解除，和匯入先後無關。
 * - 其他問題（沒有課表、資料有誤）→ 不存。
 * - 取消單（整張）→ 存 slip: 'cancel'，不詢問：每次計算時自己找原單，原單先到、後到結果相同（使用者 2027-01-02）。
 * - 單上寫了取消、使用者在預覽選「照單取消」（cancelledIds）→ 直接記成取消，不列待確認（#487）。
 * - 使用者先前刪除過的列 → 不加回，除非單號列在 restoreIds（筆數在 skippedDeleted）。
 * 沒存下來的筆記在匯入來源的 unapplied（班級、科目、原訂、改訂、原因），讀不出來的表格數記在 unreadable。
 * @returns {{ applied: number, pending: number, cancelled: number, cleaned: number }}
 */
export function applyMovesImport(data, preview, check, { confirmedIds = [], cancelledIds = [], restoreIds = [], fileName = '', digest = null, parser = null } = {}) {
  const print = digest ?? contentDigest(preview, fileName);
  const byId = new Map(check.results.map((r) => [r.moveId, r]));
  const ok = new Set([...check.results.filter((r) => r.accepted).map((r) => r.moveId), ...confirmedIds]);
  const n = { applied: 0, pending: 0, cancelled: 0 };
  const restore = new Set(restoreIds);
  const declined = new Set(cancelledIds.filter((id) => !ok.has(id)));   // 預覽選了「照單取消」
  const unapplied = [];
  const skip = (sheet, mv, reason) => {
    if (!mv.cancelled) unapplied.push({ className: sheet.className ?? '', subject: mv.subject ?? '', from: mv.from ? { date: mv.from.date, period: mv.from.period } : null, to: mv.to ? { date: mv.to.date, period: mv.to.period } : null, reason });
  };
  for (const sheet of preview.sheets) {
    const sc = data.school?.classes?.[sheet.classKey];
    if (!sc) { for (const mv of sheet.moves) skip(sheet, mv, sheet.classKey === null ? '讀不出班級' : '沒有這班的課表'); continue; }
    const add = [];
    // 匯入先後（同一原訂節次、發單日相同或沒寫時，後匯入的為準）：每張單給一個比已存的大的號碼
    const importSeq = 1 + sc.moves.reduce((a, m) => Math.max(a, m.importSeq ?? 0, m.paper ?? 0), 0);
    // 不同檔案的單可能算出同一個單號：內容不同就另給單號，不可蓋掉先前的調課
    const slot = (x) => `${x.date}#${x.period}`;
    const content = (m) => `${slot(m.from)}>${slot(m.to)}`;
    // 沒有發單日又同檔名（例如每週都叫「調課單.docx」）時單號一定相同：原訂節次不同就是另一筆，不是更正
    const otherSlip = (x, m) => x.source !== m.source || (!x.issuedDate && !m.issuedDate && slot(x.from) !== slot(m.from));
    // 舊存檔的取消單沒有記種類：同一份檔（指紋或檔名相同）的同一個單號就是它，重匯時補上
    const sameFile = (x, m) => !x.slip && isCancelSlip(m) && x.id === m.id && (!!x.fp?.includes(print) || (x.source === m.source && (x.issuedDate ?? '') === (m.issuedDate ?? '')));
    const unique = (m) => {
      // 改回舊安排的那一列是新的一次陳述：舊的那筆要留著，另給單號
      const taken = (id) => add.some((x) => x.id === id) || sc.moves.some((x) => x.id === id && (m.restated || (isCancelSlip(x) !== isCancelSlip(m) && !sameFile(x, m)) || (otherSlip(x, m) && content(x) !== content(m))));
      if (!taken(m.id)) return m;
      let k = 2;
      while (taken(`${m.id}~${k}`)) k++;
      return { ...m, id: `${m.id}~${k}` };
    };
    const restored = new Set();
    const overruled = new Set();   // 單上寫了取消、使用者這次明確選「照單調課」：蓋過先前的取消
    // 整張「照單取消」時，原訂節次沒課的列跟著記成取消，不留一筆要再問
    const declinedSheet = sheet.moves.some((mv) => declined.has(mv.id) && byId.get(mv.id)?.saysCancel);
    for (const mv of sheet.moves) {
      if (!mv.from || !mv.to) { skip(sheet, mv, '單據資料有誤'); continue; }
      if (byId.get(mv.id)?.superseded) { n.superseded = (n.superseded ?? 0) + 1; continue; }   // 教師聯和班級通知單不同：以班級通知單為準
      if (previouslyDeleted(data, sheet.classKey, mv, sheet.issuedDate, fileName)) {
        if (!restore.has(mv.id)) { n.skippedDeleted = (n.skippedDeleted ?? 0) + 1; continue; }
        restored.add(deletedKey({ ...mv, issuedDate: sheet.issuedDate, source: fileName }));
      }
      const edited = fixedBefore(data, sheet.classKey, mv, sheet.issuedDate, print);
      if (edited) { sc.moves = sc.moves.map((x) => (x === edited ? { ...x, fp: [...new Set([...(x.fp ?? []), print])].slice(-20) } : x)); continue; }
      const base = { id: mv.id, sheetId: sheet.id, subject: mv.subject, from: { date: mv.from.date, period: mv.from.period }, to: { date: mv.to.date, period: mv.to.period }, ...(mv.note ? { note: mv.note } : {}), ...(sheet.issuedDate ? { issuedDate: sheet.issuedDate } : {}), source: fileName,
        fp: [print], ...(isCancelSlip(mv) ? { slip: 'cancel' } : {}), ...(parser ? { parser } : {}), ...(sheet.sheetNo != null ? { slipNo: sheet.sheetNo } : {}), ...(byId.get(mv.id)?.restated ? { restated: importSeq } : {}) };
      // 備註寫取消的列預設只記成取消；使用者選「照單調課」才當一般調課
      if (mv.cancelled && !ok.has(mv.id)) { add.push(unique({ ...base, cancelled: true, slipCancel: true })); n.cancelled++; }
      else if (ok.has(mv.id)) {
        // 簡稱不符、使用者在預覽勾了「依日期節次套用」：記下確認，重新匯入不必再勾，計算也不再當成錯誤
        const r = byId.get(mv.id);
        const confirmed = r?.status === 'mismatch' || mv.cancelled || !!r?.previousVersion;
        if (isAliasCase(r)) learnAlias(data, sheet.classKey, mv.subject, r.timetableSubject);
        const row = unique({ ...base, ...(confirmed ? { confirmed: true } : {}) });
        if (r?.saysCancel && r.status === 'mismatch') overruled.add(row);
        add.push(row);
        if (r?.notice || r?.withdrawn) n.cancelled++; else n.applied++;
      }
      else if (['mismatch', 'from_empty'].includes(byId.get(mv.id)?.status)) {
        const r = byId.get(mv.id);
        // 照單取消：和存成待確認之後按「不調課」同一種紀錄，可在調課紀錄按「恢復這筆」
        if (declined.has(mv.id) || (r.status === 'from_empty' && r.saysCancel && declinedSheet)) { add.push(unique({ ...base, cancelled: true, log: logMove({ pendingReason: r.message }, 'reject') })); n.cancelled++; continue; }
        add.push(unique({ ...base, pending: true, pendingReason: r.message, ...(r.fileHold ? { fileHold: true } : {}), ...(isAliasCase(r) ? { seen: r.timetableSubject } : {}) })); n.pending++;
      } else skip(sheet, mv, byId.get(mv.id)?.message || '無法和課表核對');
    }
    if (!add.length) continue;
    // 學期中會反覆匯入同一張單：使用者在網站上做過的「確認」「取消」要留著，不被新匯入的同一筆蓋回原狀
    const same = (a, b) => (isCancelSlip(a) === isCancelSlip(b) || sameFile(a, b)) && content(a) === content(b) && a.subject === b.subject;
    // 同一個檔、同一天發的單：單號可能因解析修正而不同（Issue #79），仍是同一筆
    const sameSlip = (a, b) => a.source === b.source && !!a.issuedDate && a.issuedDate === b.issuedDate;
    const keepChoice = (m) => {
      // 取消單按過「恢復」（舊存檔：選過「照單調課」），重新匯入不變回取消
      if (isCancelSlip(m)) return sc.moves.some((x) => (x.slipOff && sameAsStored(x, m)) || (x.confirmed && !x.cancelled && sameFile(x, m))) ? { ...m, slipOff: true } : m;
      if (m.restated) return m;   // 改回舊安排是新的一次決定，不沿用舊那筆的確認或取消
      if (m.cancelled) {
        // 之前選過「照單調課」的同一筆，重新匯入不蓋回取消
        if (!sc.moves.some((x) => x.confirmed && !x.cancelled && (x.id === m.id || sameSlip(x, m)) && same(x, m))) return m;
        const { cancelled, slipCancel, ...rest } = m;
        n.cancelled--; n.applied++;
        return { ...rest, confirmed: true };
      }
      // 「不套用改回」的那一筆（restated）不能牽連原本那一筆跟著取消
      const off = !overruled.has(m) && sc.moves.find((x) => x.cancelled && !x.slipCancel && !x.restated && (x.id === m.id || sameSlip(x, m)) && same(x, m));
      if (off) return { ...m, cancelled: true, ...(off.voided ? { voided: true } : {}) };
      // 別天發的單上確認過同樣的一列，不代表這張也確認了：這張還有列待確認時，不可只放行這一列（結果會隨匯入先後不同）
      if (!sc.moves.some((x) => x.confirmed && same(x, m) && (!m.pending || (x.issuedDate ?? '') === (m.issuedDate ?? '')))) return m;
      const { pending, pendingReason, seen, ...rest } = m;
      if (pending) { n.pending--; n.applied++; }
      return { ...rest, confirmed: true };
    };
    // 內容和發單日都沒變的（重新匯入舊的那批）：保留原本的匯入先後與位置，不會蓋掉之後匯入的變動
    const sameAsStored = (a, b) => (isCancelSlip(a) === isCancelSlip(b) || sameFile(a, b)) && content(a) === content(b) && (a.issuedDate ?? '') === (b.issuedDate ?? '') && !!a.slipCancel === !!b.slipCancel && sameSlipNo(a.slipNo, b.slipNo);
    const kept = new Map();   // id → 原位更新的那一筆
    const fresh = [];
    const ids = new Set();   // 這次取代掉的舊列
    // 檔案指紋累積下來：同一份檔再匯一次認得出來
    const prints = (old, m) => (m.fp ? { fp: [...new Set([...(old.fp ?? []), ...m.fp])].slice(-20) } : {});
    for (const m of add.map(keepChoice)) {
      if (m.restated) { fresh.push({ ...m, importSeq }); ids.add(m.id); continue; }
      // 同一份檔之前判斷過「改回」（確認或不套用）：照那次的決定，不動
      const decided = m.fp && sc.moves.find((x) => x.restated && x.from && x.to && sameAsStored(x, m) && x.fp?.includes(m.fp[0]));
      if (decided) { kept.set(decided.id, { ...decided, paper: importSeq, ...(parser ? { parser } : {}) }); continue; }
      const old = sc.moves.find((x) => !x.restated && x.id === m.id && sameAsStored(x, m)) ?? sc.moves.find((x) => !x.restated && x.from && x.to && sameAsStored(x, m));
      const next = !old ? { ...m, importSeq } : { ...m, ...(old.importSeq ? { importSeq: old.importSeq } : {}), paper: importSeq, ...prints(old, m), ...(old.log ? { log: old.log } : {}) };
      if (old?.id === m.id) kept.set(m.id, next);
      else fresh.push(next);
      ids.add(m.id);
    }
    sc.moves = [...sc.moves.flatMap((m) => (kept.has(m.id) ? [kept.get(m.id)] : ids.has(m.id) ? [] : [m])), ...fresh];
    // 勾了加回、而且真的存進去的，才把刪除紀錄拿掉
    const back = new Set(add.map(deletedKey).filter((k) => restored.has(k)));
    if (back.size) sc.deletedMoves = sc.deletedMoves.filter((d) => !back.has(d.key));
  }
  n.cleaned = cleanMisread(data, preview, fileName);
  const unreadable = (preview.skipped ?? []).filter((s) => s.reason !== '國中部班級' && s.reason !== '非調課單格式，已略過').length;
  data.school.sources = [...(data.school.sources ?? []), { kind: 'moves', fileName, importedAt: new Date().toISOString(), unapplied, unreadable }];
  return n;
}

/** 使用者確認「依日期節次套用」且原因是科目寫法不同：這種對應可以記下來 */
const isAliasCase = (r) => r?.status === 'mismatch' && r.cause === 'subject' && !r.hold && !r.previousVersion && !!r.subject && !!r.timetableSubject;

/** 記住（班、單據寫法、課表科目）；之後匯入遇到同一組只帶入建議，仍要使用者確認 */
export function learnAlias(data, classKey, hint, subject) {
  saveRule(data, { kind: 'subject', scope: { file: 'moves', classKey }, match: hint, to: subject });
}

export function forgetAlias(data, index) {
  removeRule(data, aliasesOf(data)[index]?.id);
}

/**
 * 重新匯入同一個檔時，清掉舊版解析留下的錯誤紀錄（Issue #79：教師聯的他班列記到別班、同一筆記兩次）。
 * 只清「同檔名、同發單日」且這次在檔案裡找得到出處的：記在別班的那一筆，或同班同內容而單號不同的那一筆。
 * 其他一律不動（例如不同週用了同一個檔名），寧可多留也不誤刪。
 */
function cleanMisread(data, preview, fileName) {
  const sig = (m) => `${m.subject ?? ''}|${m.from.date}#${m.from.period}>${m.to.date}#${m.to.period}`;
  const where = new Map();   // 內容 → 這次檔案裡它屬於哪些班
  const issued = new Set();
  const note = (k, m) => { if (!m.from || !m.to) return; if (!where.has(sig(m))) where.set(sig(m), new Set()); where.get(sig(m)).add(k); };
  for (const s of preview.sheets) { if (s.issuedDate) issued.add(s.issuedDate); for (const m of s.moves) note(s.classKey, m); }
  for (const s of preview.skipped ?? []) for (const m of s.moves ?? []) note(classKey(s.className), m);
  let cleaned = 0;
  for (const [k, sc] of Object.entries(data.school?.classes ?? {})) {
    const fresh = new Set(preview.sheets.filter((s) => s.classKey === k).flatMap((s) => s.moves.map((m) => m.id)));
    const seen = new Set();   // 這一班已有一筆用新單號的內容
    for (const m of sc.moves) if (m.source === fileName && fresh.has(m.id.replace(/~\d+$/, ''))) seen.add(sig(m));
    sc.moves = sc.moves.filter((m) => {
      if (m.source !== fileName || !issued.has(m.issuedDate) || fresh.has(m.id.replace(/~\d+$/, ''))) return true;
      const owners = where.get(sig(m));
      const wrong = owners && (owners.has(k) ? seen.has(sig(m)) : true);
      if (wrong) cleaned++;
      return !wrong;
    });
  }
  return cleaned;
}

/**
 * 更正後的調課單（同檔名、同發單日）少了幾列：舊的那幾筆仍在，不會自動刪（寧可多留也不誤刪），列出來讓使用者決定。
 * 在「這次的檔都套用之後」的資料上找，已被新內容取代的就不會列出。沒有發單日的認不出是不是同一張單，不列。
 * @param {Array<{ preview, fileName }>} files
 */
export function missingMoves(data, files) {
  const sig = (m) => `${m.subject ?? ''}|${m.from.date}#${m.from.period}>${m.to.date}#${m.to.period}`;
  const slips = new Set(files.flatMap((f) => f.preview.sheets.filter((s) => s.issuedDate).map((s) => `${f.fileName}|${s.issuedDate}`)));
  const inFile = new Set(files.flatMap((f) => [...f.preview.sheets, ...(f.preview.skipped ?? [])].flatMap((s) => (s.moves ?? []).filter((m) => m.from && m.to).map(sig))));
  return Object.entries(data.school?.classes ?? {}).flatMap(([ck, sc]) => (sc.moves ?? [])
    .filter((m) => m.issuedDate && !m.cancelled && m.from && m.to && slips.has(`${m.source}|${m.issuedDate}`) && !inFile.has(sig(m.orig ? { ...m, ...m.orig } : m)) && !(m.fixed && !m.orig))
    .map((m) => ({ classKey: ck, className: sc.className, id: m.id, subject: m.subject, from: m.from, to: m.to, fileName: m.source })));
}

/** 暫緩原因只有原始檔裡看得到（刪除線、可能已取消等）：存檔裡重新核對不出來，不可自動放行。舊存檔沒有 fileHold，看原因文字 */
const needsFile = (m) => m.fileHold || /可能已取消|有刪除線|換課對不上|認不出是哪一班|取消單找不到/.test(m.pendingReason ?? '');

/**
 * 「待確認」不是匯入當下的定論（規則 30）：載入資料、匯入課表或調課單之後，依目前的核對規則把存成待確認的調課重新核對一次。
 * 發單日較早的單後匯入時，接在它後面的單就是靠這一步解除待確認，結果和匯入先後無關。
 * 一張單整張一起核對（同來源、同單號的其他列也帶進去），其他已存的調課當背景。
 * 現在核對相符的就解除待確認；仍不符的維持待確認並換成目前的原因。
 * 使用者做過的決定（確認、取消）不在待確認裡，一律不動。
 * @returns {number} 解除待確認的筆數
 */
export function recheckPendingMoves(data, classKeys = null) {
  const { startDate, endDate } = data.semester ?? {};
  if (!startDate || !endDate || startDate > endDate) return 0;
  const sheets = [];
  for (const [ck, sc] of Object.entries(data.school?.classes ?? {})) {
    if (classKeys && !classKeys.has(ck)) continue;
    // 教師聯待確認，同一天發的班級通知單已經匯入：以班級通知單為準，不必再問（不算「核對相符」的筆數）
    const copies = classCopyWins(sc.moves);
    if ([...copies.keys()].some((m) => m.pending && !m.cancelled)) {
      sc.moves = sc.moves.map((m) => {
        if (!copies.has(m) || !m.pending || m.cancelled) return m;
        const { pending, pendingReason, seen, fileHold, ...rest } = m;
        return rest;
      });
    }
    const moves = sc.moves ?? [];
    // 「改回舊安排」的待確認（restated）不是課表對不上，載入時不可自動放行
    const held = moves.filter((m) => m.pending && !m.restated && !m.confirmed && !m.cancelled && m.from && m.to);
    if (!held.length || !sc.timetableVersions?.length) continue;
    const slipOf = (m) => `${m.source ?? ''}|${m.sheetId ?? m.id}`;
    const locked = new Set(held.filter(needsFile).map(slipOf));
    for (const slip of new Set(held.map(slipOf).filter((x) => !locked.has(x)))) {
      const rows = moves.filter((m) => slipOf(m) === slip && !m.cancelled && m.from && m.to);
      sheets.push({ id: rows[0].sheetId ?? rows[0].id, classKey: ck, className: sc.className, issuedDate: rows[0].issuedDate ?? null, warnings: [],
        moves: rows.map((m) => ({ id: m.id, subject: m.subject, from: m.from, to: m.to, ...(m.note ? { note: m.note } : {}), ...(m.slip ? { slip: m.slip } : {}), warnings: [] })) });
    }
  }
  if (!sheets.length) return 0;
  const { results } = importers.checkMovesAgainstTimetable({ sheets, warnings: [], skipped: [] }, versionsByClass(data), { startDate, endDate }, movesContext(data), { learned: aliasesOf(data) });
  const byKey = new Map(results.map((r) => [`${r.sheetId}|${r.moveId}`, r]));
  let freed = 0;
  for (const s of sheets) {
    const sc = data.school.classes[s.classKey];
    sc.moves = sc.moves.map((m) => {
      if (!m.pending || m.confirmed || m.cancelled || (m.sheetId ?? m.id) !== s.id || !s.moves.some((x) => x.id === m.id)) return m;
      const r = byKey.get(`${s.id}|${m.id}`);
      if (r?.accepted) { const { pending, pendingReason, seen, ...rest } = m; freed++; return rest; }
      // 存檔裡沒有「原始檔第幾列」，重新核對只會寫「第 ? 列」：原因沒變就留著原本的列號
      const same = r?.message === String(m.pendingReason ?? '').replace(/第 \d+ 列/, '第 ? 列');
      return ['mismatch', 'from_empty'].includes(r?.status) && r.message && !same && r.message !== m.pendingReason ? { ...m, pendingReason: r.message } : m;
    });
  }
  return freed;
}

/** 讀進來的資料：補齊欄位、遷移版本，再依目前規則重新核對待確認的調課 */
export function loadData(raw) {
  const data = normalizeData(raw);
  recheckPendingMoves(data);
  return data;
}

/** 調課核對用：每班已存的調課與補課日（checkMovesAgainstTimetable 的 context） */
export function movesContext(data) {
  return Object.fromEntries(Object.entries(data.school?.classes ?? {}).map(([ck, sc]) => {
    const cls = data.classes.find((c) => c.classKey === ck) ?? { classKey: ck, name: sc.className, grade: null };
    return [ck, { moves: sc.moves ?? [], dayMarks: marksOf(data, cls).dayMarks }];
  }));
}

/** 使用者對一筆調課做了決定：記時間與當時待確認的原因，重匯、核對時分得出是人決定的還是舊規則讀的（#310） */
export const logMove = (m, action) => [...(m.log ?? []), { at: new Date().toISOString(), action, ...(m.pendingReason ? { reason: m.pendingReason } : {}) }];

/** 使用者確認調課之後當下重核：等這幾筆的其他待確認不必等下次匯入或重開檔 */
const settle = (data, ck) => recheckPendingMoves(data, new Set([ck]));

function confirmRow(data, ck, moveId, only) {
  const sc = data.school?.classes?.[ck];
  if (!sc) return false;
  let hit = false;
  const target = sc.moves.find((m) => m.id === moveId);
  // 一張單是一個整體：確認其中一筆待確認的，同一張其他待確認的一起套用；only＝只放行這一筆（第 7 項）
  const together = (m) => m.id === moveId || (!only && !!target?.pending && !!m.pending && m.sheetId === target.sheetId && m.source === target.source);
  sc.moves = sc.moves.map((m) => {
    if (!together(m) || m.confirmed) return m;
    hit = true;
    const { pending, pendingReason, seen, ...rest } = m;
    if (seen && m.subject) learnAlias(data, ck, m.subject, seen);
    return { ...rest, confirmed: true };
  });
  return hit;
}

/** 確認一筆「待確認」的調課（之後就會套用），或已套用但科目與課表不符的調課（之後不再擋判定） */
export function confirmPendingMove(data, ck, moveId, { only = false } = {}) {
  const hit = confirmRow(data, ck, moveId, only);
  if (hit) settle(data, ck);
  return hit;
}

/** 逐組套用（#308）：只套用指定的幾筆待確認調課（呼叫端保證是完整的互換組） */
export function confirmPendingGroup(data, ck, ids) {
  let n = 0;
  for (const id of ids) if (confirmRow(data, ck, id, true)) n++;
  if (n) settle(data, ck);
  return n;
}

/** 批次確認（#302）：待確認的照互換組套用（整張決定的種類照舊整張）；已套用但科目不符的照舊確認 */
export function confirmMoveWithGroup(data, ck, moveId) {
  const sc = data.school?.classes?.[ck];
  const m = sc?.moves.find((x) => x.id === moveId);
  if (!m) return false;
  const sheet = sc.moves.filter((x) => x.sheetId === m.sheetId && x.source === m.source);
  if (m.pending && canSplitSheet(sheet)) {
    const group = swapGroups(sheet).find((g) => g.includes(m));
    return confirmPendingGroup(data, ck, group.filter((x) => x.pending).map((x) => x.id)) > 0;
  }
  return confirmPendingMove(data, ck, moveId);
}

/** 逐組「改回不套用／恢復」：把指定的幾筆一起記成取消或恢復 */
export function setMovesCancelled(data, ck, ids, cancelled) {
  const sc = data.school?.classes?.[ck];
  if (!sc) return 0;
  const set = new Set(ids);
  let n = 0;
  sc.moves = sc.moves.map((m) => {
    if (!set.has(m.id) || !!m.cancelled === cancelled) return m;
    n++;
    const { voided, ...rest } = m;
    return { ...rest, cancelled, log: logMove(m, cancelled ? 'cancel' : 'restore') };
  });
  if (n && !cancelled) settle(data, ck);
  return n;
}

/**
 * 某班「舊調課單剩下、疑似該取消」的列（見 src/schedule.js leftoverMoves）。
 * 學期未設定、這班沒有課表時回傳空陣列。
 */
export function leftoverMovesOf(data, ck) {
  const sc = data.school?.classes?.[ck];
  const { startDate, endDate } = data.semester ?? {};
  if (!sc?.moves?.length || !sc.timetableVersions?.length || !startDate || !endDate || startDate > endDate) return [];
  const cls = data.classes.find((c) => c.classKey === ck) ?? { classKey: ck, name: sc.className, grade: null };
  const { dayMarks } = marksOf(data, cls);
  // 已被後發的單自動取代的（第 9 項）不再提示
  return leftoverMoves({ semester: { startDate, endDate }, timetableVersions: sc.timetableVersions, moves: autoSupersededOf(data, sc).moves.filter((m) => !m.pending), dayMarks });
}

/** 「整張不調課」「整張照單取消」：待確認的幾筆記成取消（之後可在調課紀錄按「恢復」） */
export function rejectPendingMoves(data, ck, ids) {
  const sc = data.school?.classes?.[ck];
  if (!sc) return 0;
  const set = new Set(ids);
  let n = 0;
  sc.moves = sc.moves.map((m) => {
    if (!set.has(m.id) || !m.pending) return m;
    n++;
    const { pending, pendingReason, seen, ...rest } = m;
    return { ...rest, cancelled: true, log: logMove(m, 'reject') };
  });
  return n;
}

/**
 * 恢復被取消單取消的調課（off＝false 時改回取消）。id 可以是取消單上的列，也可以是被它取消的原單；整張取消單一起改，內容相同的另一份取消單也一起。
 * @returns {number} 改了幾筆取消單的列
 */
export function restoreCancelled(data, ck, id, off = true) {
  const sc = data.school?.classes?.[ck];
  const way = (m) => `${m.from?.date}#${m.from?.period}>${m.to?.date}#${m.to?.period}`;
  let n = 0;
  for (let i = 0; sc && i < 20; i++) {
    const m = sc.moves.find((x) => x.id === id);
    const found = m && (isCancelSlip(m) ? (i ? null : m) : resolveMoves(sc.moves).get(m)?.by);
    if (!found || !isCancelSlip(found) || !!found.slipOff === off) break;
    const sheet = new Set(sc.moves.filter((x) => isCancelSlip(x) && x.sheetId === found.sheetId && x.source === found.source).map(way));
    sc.moves = sc.moves.map((x) => {
      if (!isCancelSlip(x) || !!x.slipOff === off || !sheet.has(way(x))) return x;
      n++;
      const { slipOff, cancelled, ...rest } = x;
      return { ...rest, ...(off ? { slipOff: true } : {}), log: logMove(x, off ? 'restore' : 'cancel') };
    });
  }
  if (n && off) settle(data, ck);
  return n;
}

/** 取消指定的幾筆調課（和畫面上按「取消調課」相同，可按「恢復」改回來） */
/** 同一張單的待確認調課整張取消（第 7 項「整張一起處理」） */
export function cancelPendingSheet(data, ck, moveId) {
  const sc = data.school?.classes?.[ck];
  const target = sc?.moves.find((m) => m.id === moveId);
  if (!target) return 0;
  const ids = sc.moves.filter((m) => m.pending && m.sheetId === target.sheetId && m.source === target.source).map((m) => m.id);
  sc.moves = sc.moves.map((m) => { if (!ids.includes(m.id)) return m; const { pending, pendingReason, seen, ...rest } = m; return { ...rest, cancelled: true, log: logMove(m, 'reject') }; });
  return ids.length;
}

/** 修正後套用（第 7 項）：改正科目、日期、節次，再當成已確認的調課 */
export function fixPendingMove(data, ck, moveId, { subject, from, to }) {
  const sc = data.school?.classes?.[ck];
  if (!sc) return false;
  let hit = false;
  sc.moves = sc.moves.map((m) => {
    if (m.id !== moveId) return m;
    hit = true;
    const { pending, pendingReason, seen, ...rest } = m;
    return { ...rest, orig: m.orig ?? { subject: m.subject, from: m.from, to: m.to }, subject: subject || m.subject, from: { date: from.date, period: Number(from.period) }, to: { date: to.date, period: Number(to.period) }, confirmed: true, fixed: true, log: logMove(m, 'fix') };
  });
  if (hit) settle(data, ck);
  return hit;
}

/** 被後發的單自動取代的調課改回自己算（keep），或取消 keep 回到自動取代（第 9 項） */
export function toggleKeepMove(data, ck, moveId) {
  const sc = data.school?.classes?.[ck];
  if (!sc) return null;
  let now = null;
  sc.moves = sc.moves.map((m) => { if (m.id !== moveId) return m; now = !m.keep; const { keep, ...rest } = m; return { ...rest, ...(now ? { keep: true } : {}), log: logMove(m, now ? 'keep' : 'unkeep') }; });
  return now;
}

export function cancelMoves(data, ck, ids) {
  const sc = data.school?.classes?.[ck];
  if (!sc) return 0;
  const set = new Set(ids);
  let n = 0;
  sc.moves = sc.moves.map((m) => {
    if (!set.has(m.id) || m.cancelled) return m;
    n++;
    return { ...m, cancelled: true, log: logMove(m, 'cancel') };
  });
  return n;
}

/** 行事曆檔常含多年舊事件；涵蓋日期只看學期內的部分（完全不在學期內就照原樣，讓缺口提醒照實說） */
export function coverageInSemester(cov, sem) {
  if (!cov) return null;
  const from = sem?.startDate && sem.startDate > cov.from ? sem.startDate : cov.from;
  const to = sem?.endDate && sem.endDate < cov.to ? sem.endDate : cov.to;
  return from <= to ? { from, to } : cov;
}

/** 匯入這份行事曆之後的全校行事曆（不改 data） */
function nextCalendar(data, cal, acceptedSources, dropMovedActual = []) {
  const ok = new Set(acceptedSources);
  const take = (m) => m.accepted || ok.has(m.source);
  const strip = ({ needsReview, accepted, reason, ...rest }) => rest;
  const hold = ({ needsReview, accepted, ...rest }) => rest;   // 待確認：留理由，之後可在清單採用
  const pick = (list, yes, f) => (list ?? []).filter((m) => take(m) === yes).map(f);
  return applyCalendarRules(mergeImport(stripCalendarRules(data.school.calendar),
    { dayMarks: pick(cal.dayMarks, true, strip), periodMarks: pick(cal.periodMarks, true, strip) },
    { dayMarks: pick(cal.dayMarks, false, hold), periodMarks: pick(cal.periodMarks, false, hold) },
    { dropMoved: dropMovedActual }), calRulesOf(data.settings), { amLast: data.settings.amLast });
}

/**
 * 套用前先講清楚會動到原有的哪些標記（預覽與套用訊息共用，不改 data）。
 * removed：套用後清單裡沒有了（從未採用的待確認不算）；held：原本採用中、套用後變成待確認（不再扣除）。
 */
export function calendarImportChanges(data, cal, { acceptedSources = [] } = {}) {
  const next = nextCalendar(data, cal, acceptedSources);
  const marks = (c) => [...(c?.dayMarks ?? []), ...(c?.periodMarks ?? [])];
  const active = new Set(marks(next).map(markKey));
  const pending = new Set((next.pending ?? []).map(markKey));
  const prev = data.school?.calendar ?? {};
  const inClasses = (data.classes ?? []).flatMap((c) => marks(c).filter(isImported));
  const gone = (m) => !active.has(markKey(m)) && !pending.has(markKey(m));
  return {
    removed: [...marks(prev), ...inClasses].filter(gone),
    held: marks(prev).filter((m) => !active.has(markKey(m)) && pending.has(markKey(m))),
  };
}

/**
 * 匯入預覽要先勾好的待確認項目：目前清單上正在採用、這次又判讀為待確認的（上次在匯入框勾選過的）。
 */
export function rememberedAccepts(data, cal) {
  const sources = new Set(calendarImportChanges(data, cal).held.map((m) => m.source));
  return (cal.reviewItems ?? []).map((i) => i.source).filter((s) => sources.has(s));
}

/** 學期起訖和判讀時不同：用新的起訖重新判讀（只換學期日期、標記還是舊學期的，會整學期沒有假日可扣） */
export function calendarForSemester(cal, startDate, endDate) {
  if (!cal?.raw || !startDate || !endDate || startDate > endDate) return cal;
  if (cal.semester?.startDate === startDate && cal.semester?.endDate === endDate) return cal;
  return importers.reclassifyCalendar(cal, { ...cal.semester, startDate, endDate });
}

/**
 * 套用行事曆：學期起訖＋全校一份標記（保留 grades／classes 適用範圍，計算時依各班年級、班級過濾）。
 * 之前從行事曆匯入的標記整份取代；各班的手動標記不動。
 */
export function applyCalendarImport(data, parsed, { acceptedSources = [], startDate, endDate, fileName = '', dropMovedActual = [] } = {}) {
  const cal = calendarForSemester(parsed, startDate, endDate);
  if (startDate && endDate) {
    const src = semesterSrcAfterImport(data.semester, { startDate, endDate }, parsed);
    data.semester = { ...data.semester, startDate, endDate, label: data.semester.label || cal.semester?.label || '', src };
  }
  fillVersionDates(data);
  data.school.calendar = nextCalendar(data, cal, acceptedSources, dropMovedActual);
  // 舊版留在班級裡的行事曆標記（理論上遷移時已搬走）一併清掉，避免重複
  const keep = (x) => !String(x.source ?? '').startsWith('ics:');
  data.classes = data.classes.map((c) => ({ ...c, dayMarks: c.dayMarks.filter(keep), periodMarks: c.periodMarks.filter(keep) }));
  const covers = coverageInSemester(cal.coverage, data.semester);
  data.school.sources = [...(data.school.sources ?? []), { kind: 'calendar', fileName, importedAt: new Date().toISOString(), ...(covers ? { covers } : {}) }];
  syncFixed(data);
}

/** 取得（必要時建立）某個 classKey 的班級資料；新建的預設「不檢核」，只用來看課表或掛手動標記 */
export function ensureClassRecord(data, ck, scope = 'class') {
  let c = data.classes.find((x) => x.classKey === ck);
  if (c) return c;
  const sc = data.school?.classes?.[ck];
  c = newClass(sc?.className ?? ck, scope);   // 第 1 項：預設檢核全校，新班級預設整班
  c.classKey = ck;
  c.grade = sc?.grade != null ? sc.grade + 9 : null;
  c.homeroomTeacher = sc?.homeroomTeacher ?? '';
  data.classes = [...data.classes, c];
  return c;
}

