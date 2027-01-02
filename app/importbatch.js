// 一次匯入多個檔案（調課單、缺曠檔）與拖放匯入的判斷。純函式，畫面與測試共用。
// 結果必須和「一個一個依序匯入」完全相同：這裡只負責排順序、合併預覽，實際寫入仍用單檔的函式。
import { compareSubjects } from '../src/subject-order.js';
import { aliasesOf } from './rules.js';
import { logRuleUse } from './ruleuse.js';
import { withClassCodes } from './classcodes.js';
import { importers } from '../src/index.js';
import { importError } from '../src/import/common.js';
import { hasAttendanceSheet, looksLikeAttendance, readAttendanceWorkbook } from '../src/attendance/import.js';
import { loadAttendanceFile, previewWorkbook, importSummary, applyAttendanceImport, matchStudents, fileRanges, staleOutside, classFinder, noOf, nameKey, fixedName, rememberName } from './attendance.js';
import { applyMovesImport, versionsByClass, trackedKeys, previouslyDeleted, fixedBefore, keepStoredRows, movesContext, missingMoves, markReverts, contentDigest, recheckPendingMoves } from './school.js';
import { newClass, classKeyOf, uid, trackedClasses, canCompute, compute } from './model.js';
import { verdictView, officialResult } from './ui.js';
import { compareClassName } from './dashboard.js';

/** 可以一次選多個檔的種類；課表、行事曆、備份檔一次只能一個 */
export const MULTI_KINDS = new Set(['mv', 'att', 'tt']);
const NOT_SLIP = '非調課單格式，已略過';
export const KIND_NAME = { tt: '課表', mv: '調課單', att: '缺曠檔', ics: '行事曆', backup: '備份檔', roster: '名單' };

// ---------------------------------------------------------------- 缺曠

/**
 * 缺曠檔的匯入順序：最後日期早的先匯入，後匯入的取代同一段日期（和一週一週匯入相同）。
 * 最後日期相同時，檔案修改時間早的先；再相同依檔名，結果不受選檔順序影響。
 * 同一班的日期範圍重疊的兩個檔，修改時間晚的一定排在後面：更正檔若把最後一天銷掉，最後日期反而比舊檔早，
 * 只看最後日期會讓舊檔蓋回更正。因此改了順序的檔標 byModified（預覽會說明）。
 * 取代是逐班算的（src/attendance/merge.js），班級不同的檔誰先誰後結果都一樣，不算重疊（#494）。
 * @param {(read) => Map<string, { from: string, to: string, name: string }>} spansOf 這個檔每一班的日期範圍
 */
export function orderAttendance(reads, spansOf = classSpans) {
  const to = (r) => r.analysis.preview.dateRange?.to ?? '';
  const base = [...reads].sort((a, b) => to(a).localeCompare(to(b)) || (a.modified ?? 0) - (b.modified ?? 0) || String(a.imp.fileName).localeCompare(String(b.imp.fileName)));
  const spans = new Map(base.map((r) => [r, spansOf(r)]));
  const before = (a, b) => !!a.modified && !!b.modified && a.modified < b.modified && sharedSpans(spans.get(a), spans.get(b)).length > 0;
  const out = [];
  const left = [...base];
  while (left.length) out.push(...left.splice(left.findIndex((r) => !left.some((x) => before(x, r))), 1));
  return out.map((r, i) => {
    const { byModified, ...rest } = r;
    return base.slice(base.indexOf(r) + 1).some((x) => out.indexOf(x) < i) ? { ...rest, byModified: true } : rest;
  });
}

/**
 * 這個缺曠檔每一班的日期範圍。名單上對得到的學生用名單的班（和實際取代的算法相同）；
 * 對不到的照檔案寫的班名（之後才加名單的班，先後仍然要排對）。
 * @param {{ data?: object, analysis }} 有 data 才對名單
 */
function classSpans({ analysis }, data = null) {
  const who = data ? matchStudents(data, analysis) : new Map();
  const labels = new Map(analysis.attendance.students.map(({ student: s }) => [s.key, s.className || s.classCode || '']));
  const out = new Map();
  for (const { studentKey, date } of analysis.preview.rowDates) {
    const cls = who.get(studentKey)?.cls;
    const key = cls ? cls.id : `檔:${plain(labels.get(studentKey))}`;
    const r = out.get(key);
    if (!r) out.set(key, { from: date, to: date, name: cls?.name ?? labels.get(studentKey) ?? '' });
    else {
      if (date < r.from) r.from = date;
      if (date > r.to) r.to = date;
    }
  }
  return out;
}

const sharedSpans = (a, b) => [...a].flatMap(([key, x]) => {
  const y = b.get(key);
  return y && x.from <= y.to && y.from <= x.to ? [{ name: x.name, from: x.from > y.from ? x.from : y.from, to: x.to < y.to ? x.to : y.to }] : [];
});

/**
 * 排好順序的預覽項目裡，同一班日期重疊的地方：哪一班、哪一段、哪兩個檔（after 在後面，以它為準）。
 * @returns {Array<{ className: string, from: string, to: string, before: string, after: string, byModified: boolean }>}
 */
export function attendanceOverlaps(data, items) {
  const live = items.filter((x) => !x.skip);
  const spans = live.map((x) => classSpans(x, data));
  return live.flatMap((x, i) => live.slice(i + 1).flatMap((y, j) => sharedSpans(spans[i], spans[i + 1 + j])
    .map((s) => ({ className: s.name, from: s.from, to: s.to, before: x.imp.fileName, after: y.imp.fileName, byModified: !!y.byModified }))))
    .sort((a, b) => compareClassName(a.className, b.className) || a.from.localeCompare(b.from));
}

// ---------------------------------------------------------------- 缺曠檔建名單

const plain = (v) => String(v ?? '').replace(/\s+/g, '');

/**
 * 缺曠檔裡有、名單上沒有的學生，依班級分組，可以直接用缺曠檔建名單。
 * 缺曠檔只列有缺曠紀錄的學生，全勤的人不會在裡面，名單仍要自己補齊。
 * 不自動加（列在 skipped，附原因），避免同一人建兩次：
 * - same_no：學號已在某班名單上
 * - same_name、same_seat：同班有同名（或沒有學號時同座號）的人，對不起來
 * - many_class：班名對到名單上不只一班；no_class：檔案沒寫班名
 * @param {Array<{ analysis }>} reads
 * 學生的 name 是記住的正確姓名（沒改過＝檔案解出的），fileName＝檔案解出的，odd＝含造字／擴充字要核對（#131）。
 * @returns {{ groups: Array<{ key, name, classId: string|null, scope, students: Array<{ studentNo, seat, name, fileName, nameKey, odd }> }>, skipped: Array<{ className, seat, name, reason }> }}
 */
export function rosterCandidates(data, reads) {
  const groups = new Map();
  const skipped = [];
  const seen = new Set();
  const nos = new Set(data.classes.flatMap((c) => (c.students ?? []).map((s) => noOf(s.studentNo)).filter(Boolean)));
  for (const { analysis } of reads) {
    const matched = matchStudents(data, analysis);
    const odd = new Set((analysis.preview.anomalies.find((a) => a.code === 'name_extended_chars')?.students ?? []).map(nameKey));
    for (const { student: st } of analysis.attendance.students) {
      if (matched.has(st.key)) continue;
      const hits = classFinder(data, analysis)(st);
      const fileClass = plain(st.className);
      const cls = hits.length === 1 ? hits[0] : hits.length ? null : data.classes.find((c) => fileClass && c.classKey === classKeyOf(fileClass)) ?? null;
      const name = cls?.name ?? fileClass;
      const no = noOf(st.studentNo);
      const seat = Number(st.seat) > 0 ? Number(st.seat) : null;
      const id = no ? `no:${no}` : `seat:${name}#${seat ?? plain(st.name)}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const mates = cls?.students ?? [];
      const shown = fixedName(data, st) ?? '';
      const reason = hits.length > 1 ? 'many_class'
        : !name ? 'no_class'
          : no && nos.has(no) ? 'same_no'
            : shown && mates.some((s) => plain(s.name) === plain(shown)) ? 'same_name'
              : !no && seat && mates.some((s) => Number(s.seat) === seat) ? 'same_seat' : null;
      if (reason) { skipped.push({ className: name || plain(st.classCode), seat, name: shown || st.studentNo || '', reason }); continue; }
      const key = cls?.classKey ?? classKeyOf(name);
      if (!groups.has(key)) groups.set(key, { key, name, classId: cls?.id ?? null, scope: cls?.scope ?? 'class', students: [] });
      const fk = nameKey(st);
      groups.get(key).students.push({ studentNo: st.studentNo ?? '', seat, name: shown, fileName: st.name ?? '', nameKey: fk, odd: !!fk && odd.has(fk) && shown === st.name });
    }
  }
  for (const g of groups.values()) g.students.sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999) || String(x.studentNo).localeCompare(String(y.studentNo)));
  return { groups: [...groups.values()], skipped };
}

/**
 * 把勾選班級的缺曠檔學生加進名單（會改 data）。名單上還沒有的班就新增（整班檢核）；
 * 挑學生的班，新加的人列入檢核；不檢核的班只加名單。回傳加入人數。
 * @param {Record<string,string>} [names] 使用者在預覽裡改過的姓名（鍵＝學生的 nameKey），改了就記住
 */
export function addRoster(data, groups, keys, names = {}) {
  const want = new Set(keys);
  let added = 0;
  for (const g of groups ?? []) {
    if (!want.has(g.key)) continue;
    let cls = data.classes.find((c) => c.id === g.classId) ?? data.classes.find((c) => c.classKey === g.key);
    if (!cls) {
      cls = newClass(g.name);
      const grade = data.school?.classes?.[cls.classKey]?.grade;
      if (grade) cls.grade = grade + 9;
      data.classes = [...data.classes, cls];
      data.currentClassId ??= cls.id;
    }
    const rows = g.students.map((s) => {
      const typed = String(names[s.nameKey] ?? '').trim();
      const name = typed || s.name;
      if (typed) rememberName(data, s.nameKey, s.fileName, name);
      return { id: uid('s'), seat: s.seat, studentNo: s.studentNo, name };
    });
    cls.students = [...(cls.students ?? []), ...rows];
    added += rows.length;
  }
  return added;
}

/**
 * 名冊上的空號（只有座號、沒有姓名與學號）記到各班的 vacantSeats（Issue #201）。
 * 以這次的名冊為準：名冊有的空號才保留，該座號已經有學生就不算空號。
 * 套到名冊上認得出班名、已經有這班的班；使用者在預覽取消勾選的班（skipKeys）不動。
 * @returns {number} 記下的空號數
 */
export function applyVacantSeats(data, roster, skipKeys = []) {
  const skip = new Set(skipKeys);
  let n = 0;
  for (const g of roster.classes ?? []) {
    if (!g.classKey || skip.has(g.classKey)) continue;
    const cls = data.classes.find((c) => c.classKey === g.classKey);
    if (!cls) continue;
    const taken = new Set((cls.students ?? []).map((s) => Number(s.seat)).filter(Boolean));
    const seats = [...new Set(g.vacant ?? [])].filter((x) => x > 0 && !taken.has(x)).sort((a, b) => a - b);
    if (seats.length) cls.vacantSeats = seats; else delete cls.vacantSeats;
    n += seats.length;
  }
  return n;
}

/**
 * 名單檔裡還不在名單上的學生，依班級分組（格式和 rosterCandidates 相同，用 addRoster 加入）。不改動 data。
 * 檔案沒寫班名的學生加到目前的班級；沒有目前班級就列在 skipped。
 * skipped 的原因：same_no 學號已在名單上、same_name 同班有同名、same_seat 沒有學號且同座號、no_class 沒寫班名
 * @param {{ classes: Array<{ name, classKey, students }> }} roster parseRosterFile 的結果
 */
export function rosterFileCandidates(data, roster, currentId = data.currentClassId) {
  const groups = new Map();
  const skipped = [];
  const nos = new Set(data.classes.flatMap((c) => (c.students ?? []).map((s) => noOf(s.studentNo)).filter(Boolean)));
  const official = data.school?.classes ?? {};
  for (const g of roster.classes) {
    const cls = g.classKey ? data.classes.find((c) => c.classKey === g.classKey) : data.classes.find((c) => c.id === currentId);
    const key = cls?.classKey ?? g.classKey;
    const name = cls?.name ?? official[g.classKey]?.className ?? g.name;
    const mates = cls?.students ?? [];
    for (const s of g.students) {
      const no = noOf(s.studentNo);
      const reason = !key ? 'no_class'
        : no && nos.has(no) ? 'same_no'
          : mates.some((m) => plain(m.name) === plain(s.name)) ? 'same_name'
            : !no && s.seat && mates.some((m) => Number(m.seat) === s.seat) ? 'same_seat' : null;
      if (reason) { skipped.push({ className: name ?? '', seat: s.seat, name: s.name, reason }); continue; }
      if (no) nos.add(no);
      if (!groups.has(key)) groups.set(key, { key, name, classId: cls?.id ?? null, scope: cls?.scope ?? 'class', unnamed: !g.classKey, students: [] });
      groups.get(key).students.push({ studentNo: s.studentNo, seat: s.seat, name: s.name, fileName: s.name, nameKey: '' });
    }
  }
  for (const g of groups.values()) g.students.sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999) || String(x.studentNo).localeCompare(String(y.studentNo)));
  return { groups: [...groups.values()], skipped };
}

/**
 * 套用名單時要提醒的「讀不準」列：只算勾選的班（以及認不出班名、無法歸班的列）；只有座號的空號另計，不算問題。
 * @param {{ problems: Array<{ where, reason, classKey?: string|null, vacant?: boolean }> }} roster
 * @param {string[]} keys 勾選的班（classKey）
 * @returns {{ problems: object[], vacant: object[] }}
 */
export function rosterProblemsFor(roster, keys) {
  const chosen = new Set(keys);
  const mine = (roster.problems ?? []).filter((p) => !p.classKey || chosen.has(p.classKey));
  return { problems: mine.filter((p) => !p.vacant), vacant: mine.filter((p) => p.vacant) };
}

/** 名單預覽預設勾哪些班：全部（有多少資料就檢核多少） */
export function defaultRosterChoice(data, groups) {
  return groups.map((g) => g.key);
}

/**
 * 多個缺曠檔的預覽。每一份都以「前面幾份已經匯入」的狀態計算，數字才會和實際匯入一致；不改動 data。
 * 名單上找不到任何人、或檔案本身不完整（缺節次欄、同一節有兩欄內容不同）的檔標 skip，不會匯入。
 * 每份另附 stale：可能是更正檔漏掉的範圍外舊紀錄（staleOutside）；clearStale＝使用者勾了「一併清掉」。
 * roster：使用者勾了「用缺曠檔建名單」的班（rosterCandidates 的 groups 與勾選的 key），先假設名單已加好再計算。
 * @param {Array<{ imp, analysis, modified?: number }>} reads readAttendanceFile 的結果（或上一次的預覽項目）
 */
export function prepareAttendance(input, reads, { clearStale = false, roster = null } = {}) {
  let data = input;
  if (roster?.keys?.length) {
    data = { ...input, classes: input.classes.map((c) => ({ ...c })) };   // addRoster 只換掉陣列，淺拷貝就不會動到原本的資料
    addRoster(data, roster.groups, roster.keys);
  }
  const sim = { ...data };   // applyAttendanceImport 只會換掉 sim.attendance，不影響原本的資料
  const ordered = orderAttendance(reads, (r) => classSpans(r, data)).map((r) => { const { clears, ...imp } = r.imp; return { ...r, imp }; });
  const usable = ordered.map((r) => matchStudents(data, r.analysis).size > 0);
  const ranges = ordered.map((r, i) => (usable[i] ? fileRanges(data, r.analysis, r.imp) : new Map()));
  const claimed = new Set();   // 班|日期：兩個檔都和同一份舊匯入重疊時，只算一次
  return ordered.map((r, i) => {
    const stale = !usable[i] ? [] : staleOutside(data, r.analysis, r.imp, ranges.filter((_, j) => j !== i))
      .filter((s) => s.recordDates.some((d) => !claimed.has(`${s.classId}|${d}`)));
    for (const s of stale) for (const d of s.recordDates) claimed.add(`${s.classId}|${d}`);
    const imp = clearStale && stale.length ? { ...r.imp, clears: Object.fromEntries(stale.map((s) => [s.classId, s.dates])) } : r.imp;
    const analysis = withClassCodes(data, imp, r.analysis);
    const summary = importSummary(sim, analysis, imp);
    const skip = summary.matched ? analysis.verification.source[0] ?? null : '名單上找不到這個檔案裡的任何人';
    if (!skip) applyAttendanceImport(sim, imp, analysis);
    return { ...r, analysis, imp, summary, skip, stale };
  });
}

/** 依預覽的順序存入；回傳實際匯入的檔數與取代、移除的筆數（範圍外保留的筆數逐份相加會重複算，不提供） */
export function applyAttendanceBatch(data, items) {
  const n = { files: 0, replaced: 0, removed: 0 };
  const used = [];
  for (const it of items) {
    if (it.skip) continue;
    const { records } = applyAttendanceImport(data, it.imp, it.analysis);
    used.push(it.analysis);
    n.files++; n.replaced += records.replaced; n.removed += records.removed;
  }
  logRuleUse(data, used);
  return n;
}

// ---------------------------------------------------------------- 匯入前後：新變成「預警／已達」

/** 目前每位 0 學分檢核對象各科的判定（匯入前後比對用）。算不出來的班（沒有學期、課表）不在裡面 */
export function levelSnapshot(data, rev, variant) {
  const out = new Map();
  for (const c of trackedClasses(data)) {
    if (!canCompute(data, c)) continue;
    const r = compute(data, c, rev);
    if (!r || r.error) continue;
    for (const st of r.students) for (const sr of st.subjects) {
      const v = verdictView(sr, variant).cls;
      const m = sr.modes && officialResult(sr, variant);
      out.set(`${c.id}|${st.student.id}|${sr.subject}`, {
        level: v, rank: v === 'all' ? 2 : v === 'near' ? 1 : 0, held: v === 'held', holdReason: v === 'held' ? (sr.hold?.[0]?.message ?? '') : '',
        className: c.name, seat: st.student.seat ?? null, name: st.student.name ?? '', studentId: st.student.id,
        subject: sr.subject, missed: m?.numerator ?? 0, total: m?.total ?? 0, absent: m?.absent, personal: m?.personal, missing: m?.missing,
      });
    }
  }
  return out;
}

/**
 * 這次匯入後新變成「預警」或「已達」的學生與科目（預警升成已達也算）。已達在前，再依班級、座號。
 * @returns {{ list: Array, held: number, heldInfo: object }} held＝匯入後暫停判定、沒辦法比較的學生科目數；heldInfo 見 heldSummary
 */
export function newlyFlagged(before, after) {
  const list = [...after].filter(([k, x]) => x.rank > (before.get(k)?.rank ?? 0)).map(([, x]) => x);
  list.sort((a, b) => b.rank - a.rank || compareClassName(a.className, b.className) || (a.seat ?? 999) - (b.seat ?? 999) || compareSubjects(a.subject, b.subject));
  const heldList = [...after.values()].filter((x) => x.held);
  return { list, held: heldList.length, heldInfo: heldSummary(heldList) };
}

/**
 * 暫停判定的摘要（設計稿第二份第 29 項）：寫原因、用「幾位學生、幾科」，不用「人次」。
 * 原因取「：」前面的短句（判定前檢查的標題，例如「還沒匯入行事曆」）。
 */
export function heldSummary(list) {
  const short = (m) => { const head = String(m || '暫停判定').split('：')[0].split(/[；。]/)[0]; return head.length > 24 ? `${head.slice(0, 23)}…` : head; };
  const reasons = new Map();
  for (const x of list) reasons.set(short(x.holdReason), (reasons.get(short(x.holdReason)) ?? 0) + 1);
  return {
    students: new Set(list.map((x) => `${x.className}|${x.studentId}`)).size,
    subjects: new Set(list.map((x) => x.subject)).size,
    reasons: [...reasons].sort((a, b) => b[1] - a[1]).map(([text, n]) => ({ text, n })),
  };
}

/** 「還沒匯入行事曆，35 位學生、9 科先暫停判定」；原因不只一種時列最主要的一種 */
export function heldText(info) {
  if (!info?.students) return '';
  const [main, ...more] = info.reasons;
  return `${main.text}，${info.students} 位學生、${info.subjects} 科先暫停判定${more.length ? `（另有 ${more.length} 個原因，看待處理）` : ''}`;
}

/** 沒有新增可列時的完成訊息：有暫停判定就不能說「沒有」 */
export function noChangeText({ held, heldInfo }) {
  if (!held) return '沒有學生新變成「預警」或「已達」';
  return heldText(heldInfo) || `${held} 個學生科目暫停判定，沒辦法確認是否新變成「預警」或「已達」`;
}

// ---------------------------------------------------------------- 調課單

/** 一個調課單檔的預覽：每一列對全校課表核對（每一班都核對，不只檢核中的班） */
function movePreview(data, preview, fileName, check, sem, print) {
  // 先前按過「修正後套用」的列：預覽照實寫維持修正內容，不再要求確認
  for (const sh of preview.sheets) for (const m of sh.moves) {
    const r = check.results.find((x) => x.moveId === m.id);
    if (r && fixedBefore(data, sh.classKey, m, sh.issuedDate, print)) Object.assign(r, { status: 'ok', accepted: true, severity: null, message: '先前已按「修正後套用」，維持你改過的內容' });
  }
  const byId = new Map(check.results.map((r) => [r.moveId, r]));
  const tracked = trackedKeys(data);
  const rows = preview.sheets.flatMap((sh) => sh.moves.map((m) => ({ ...(byId.get(m.id) ?? { status: sem ? 'invalid' : 'no_timetable', message: sem ? '' : '請先設定學期' }), moveId: m.id, className: sh.className, classKey: sh.classKey, tracked: tracked.has(sh.classKey), deleted: previouslyDeleted(data, sh.classKey, m, sh.issuedDate, fileName), subject: m.subject, from: m.from, to: m.to })));
  // 代課（改訂空白）：不影響課表與節數，只列出來讓使用者知道讀到了
  const substitutes = preview.sheets.flatMap((sh) => (sh.substitutes ?? []).map((m) => ({ status: 'substitute', message: '代課，不影響課表', moveId: m.id, className: sh.className, classKey: sh.classKey, tracked: tracked.has(sh.classKey), deleted: false, subject: m.subject, from: m.from, to: null })));
  // 對不到正式課表的單不會套用，一定要列出來
  const hasTimetable = (k) => !!data.school?.classes?.[k]?.timetableVersions?.length;
  const unmatched = [
    ...preview.sheets.filter((s) => s.moves.length && !hasTimetable(s.classKey)).map((s) => ({ tableIndex: s.source.tableIndex, text: s.classText, count: s.moves.length })),
    ...preview.skipped.filter((s) => s.reason !== '國中部班級' && s.reason !== NOT_SLIP && !s.temp).map((s) => ({ tableIndex: s.tableIndex, text: null, count: null, reason: s.reason })),
  ];
  // 不是調課單的表格、整個檔讀不到表格：不算錯誤，列出來讓使用者自己看
  const ignored = preview.skipped.filter((s) => s.reason === NOT_SLIP).map((s) => ({ tableIndex: s.tableIndex, reason: s.reason }));
  // 臨時課表：逐格對照課表，不同的格子列為待確認（只提醒，不能自動套用）
  const keyOf = (name) => { const k = classKeyOf(name); return data.school?.classes?.[k] ? k : null; };
  const temp = sem && preview.temps?.length ? importers.compareTempLessons(preview.temps, versionsByClass(data), sem, keyOf).map((t) => ({ ...t, tracked: tracked.has(t.classKey) })) : [];
  if (!preview.sheets.length && !preview.skipped.length) ignored.push({ tableIndex: null, reason: '讀不到調課單表格，請人工處理' });
  return { fileName, preview, check, rows: [...rows.map((r) => ({ ...r, unmatched: !hasTimetable(r.classKey) })), ...substitutes.map((r) => ({ ...r, unmatched: false }))], unmatched, ignored, temp };
}

/**
 * 一批調課單的匯入順序（同一原訂節次、發單日相同或沒寫時，後匯入的為準）：檔案修改時間早的先，再依檔名，
 * 結果不受選檔順序影響。彙整檔裡後面的單算後匯入。
 */
export const orderMoveReads = (reads) => [...reads].sort((a, b) => (a.modified ?? 0) - (b.modified ?? 0) || String(a.fileName).localeCompare(String(b.fileName), 'zh-Hant', { numeric: true }));

/**
 * 調課單的預覽：所有檔的單合在一起照發單日核對（跨檔的連鎖調課、更改單才接得起來）；不改動 data。
 * @param {Array<{ preview, fileName, modified?: number }>} reads parseMovesDocx 的結果
 * @param {{ startDate, endDate }} [semester] 學期未設定時不核對
 */
export function previewMoves(data, input, failed = [], semester = undefined, options = {}) {
  const reads = orderMoveReads(input);
  const school = { ...data.school, classes: Object.fromEntries(Object.entries(data.school?.classes ?? {}).map(([k, c]) => [k, { ...c }])) };
  const sim = { ...data, school };
  // 教師聯和班級通知單分在不同檔：整批合起來去重（只在一個檔裡比會把每一筆報成「只出現在任課教師聯」）
  const previews = importers.dropTeacherDuplicatesAcrossFiles(reads.map((r) => r.preview)).previews;
  const checks = semester ? importers.checkMoveFiles(previews, versionsByClass(data), semester, movesContext(data), { previousVersion: options.previousVersion ?? [], learned: aliasesOf(data) }) : reads.map(() => ({ results: [] }));
  // 重匯匯過的單不把原本的列改成待確認
  if (semester) reads.forEach((r, i) => keepStoredRows(data, previews[i], checks[i], r.digest ?? contentDigest(previews[i], r.fileName)));
  // 分不出「重匯舊檔」還是「改回原安排」的單，列待確認讓使用者選
  if (semester) markReverts(data, reads.map((r, i) => ({ fileName: r.fileName, preview: previews[i], check: checks[i], digest: r.digest ?? contentDigest(previews[i], r.fileName) })));
  const files = reads.map(({ fileName }, i) => {
    const f = { ...movePreview(sim, previews[i], fileName, checks[i], semester, reads[i].digest ?? contentDigest(previews[i], fileName)), digest: reads[i].digest ?? null, parser: reads[i].parser ?? null };
    applyMovesImport(sim, f.preview, f.check, { fileName, digest: f.digest });
    return f;
  });
  return { ...combineMoves(files, failed), missing: missingMoves(sim, files) };
}

/** 多個調課單檔的預覽合併成一份。key＝第幾個檔＋單號：不同檔案的單號可能相同 */
export function combineMoves(files, failed = []) {
  const many = files.length > 1;
  // 「改訂節次原本有課」是逐檔判斷的；同一批的另一個檔把那節調走了，就不必提醒
  const slot = (r, x) => `${r.classKey}|${x?.date}#${x?.period}`;
  const movedOut = new Set(files.flatMap((f) => f.rows.filter((r) => r.status === 'ok').map((r) => slot(r, r.from))));
  const settle = (r) => (r.targetWarning && movedOut.has(slot(r, r.to)) ? { ...r, targetWarning: null } : r);
  return {
    fileName: many ? `${files.length} 個檔案` : files[0].fileName,
    files, failed, many,
    rows: files.flatMap((f, i) => f.rows.map(settle).map((r) => ({ ...r, key: `${i}|${r.moveId}`, fileName: f.fileName }))),
    unmatched: files.flatMap((f) => f.unmatched.map((u) => ({ ...u, fileName: f.fileName }))),
    pairs: files.flatMap((f, i) => (f.check.pairs ?? []).map((p) => ({ ...p, key: `${i}|${p.sheetId}`, fileName: f.fileName }))),
    ignored: files.flatMap((f) => (f.ignored ?? []).map((u) => ({ ...u, fileName: f.fileName }))),
    temp: files.flatMap((f) => (f.temp ?? []).map((t) => ({ ...t, fileName: f.fileName }))),
    warnings: many ? mergeFileWarnings(files) : files[0].preview.warnings,
    // 教師聯和班級通知單是同一筆：已合併，不重複算（畫面寫出拿掉幾筆，筆數才對得上原始檔）
    duplicates: files.reduce((n, f) => n + (f.preview.stats?.teacherDuplicates ?? 0), 0),
  };
}

/**
 * 多個檔的匯入說明：整份檔的同一則說明（沒有班名、多個檔都出現，例如「這份調課單由 PDF 讀出」）
 * 合成一行「N 個檔…」，檔名收在 files；其餘照舊在前面加檔名。
 */
export function mergeFileWarnings(files) {
  const groups = new Map();
  for (const f of files) for (const w of f.preview.warnings ?? []) {
    const k = w.className ? null : `${w.severity}|${w.code ?? ''}|${w.message}`;
    if (k && groups.has(k)) groups.get(k).files.push(f.fileName);
    else groups.set(k ?? Symbol('one'), { w, files: [f.fileName] });
  }
  return [...groups.values()].map(({ w, files: names }) => {
    if (names.length === 1) return { ...w, message: `${names[0]}：${w.message}` };
    const rest = w.message.replace(/^這份(調課單|課表|檔案)?/, '');
    return { ...w, message: rest !== w.message ? `${names.length} 個檔${rest}` : `${names.length} 個檔都有這則說明：${w.message}`, files: names };
  });
}

/**
 * 匯入後重新核對這幾班的待確認：這批帶進了較早的單，先前（或同一批）接在它後面的單可能就對得上了。
 * 這批的列改計入 n.applied，先前就待確認的另計 n.freed。
 */
function settlePending(data, files, n) {
  const keys = new Set(files.flatMap((f) => f.preview.sheets.map((s) => s.classKey)).filter((k) => data.school?.classes?.[k]));
  const held = () => [...keys].flatMap((k) => data.school.classes[k].moves.filter((m) => m.pending).map((m) => ({ key: `${k}|${m.id}`, m })));
  const before = held();
  if (!before.length || !recheckPendingMoves(data, keys)) return;
  const still = new Set(held().map((x) => x.key));
  const prints = new Set(files.map((f) => f.digest ?? contentDigest(f.preview, f.fileName)));
  for (const { key, m } of before) {
    if (still.has(key)) continue;
    if (m.fp?.some((x) => prints.has(x))) { n.pending--; n.applied++; } else n.freed = (n.freed ?? 0) + 1;
  }
}

/** 依序套用每個檔；confirmedKeys、restoreKeys 是預覽裡選的 key；cancelledKeys＝選了「照單取消」的；dropMissing＝更正單上已經沒有的舊調課一併刪除 */
export function applyMovesBatch(data, mv, confirmedKeys = [], restoreKeys = [], { dropMissing = false, cancelledKeys = [] } = {}) {
  const n = { applied: 0, pending: 0, cancelled: 0, cleaned: 0 };
  mv.files.forEach((f, i) => {
    const mine = `${i}|`;
    const idsOf = (keys) => keys.filter((k) => k.startsWith(mine)).map((k) => k.slice(mine.length));
    const one = applyMovesImport(data, f.preview, f.check, { confirmedIds: idsOf(confirmedKeys), cancelledIds: idsOf(cancelledKeys), restoreIds: idsOf(restoreKeys), fileName: f.fileName, digest: f.digest, parser: f.parser });
    for (const [k, v] of Object.entries(one)) n[k] = (n[k] ?? 0) + v;
  });
  if (dropMissing) {
    for (const m of missingMoves(data, mv.files)) {
      const sc = data.school.classes[m.classKey];
      sc.moves = sc.moves.filter((x) => x.id !== m.id);
      n.dropped = (n.dropped ?? 0) + 1;
    }
  }
  settlePending(data, mv.files, n);
  return n;
}

// ---------------------------------------------------------------- 拖放

const extOf = (name) => (/\.([^.\\/]+)$/.exec(String(name ?? ''))?.[1] ?? '').toLowerCase();
/** 副檔名 → 種類。選錯的格式（.doc）也對到種類，讓檔案檢查給出「該怎麼改」的訊息 */
const BY_EXT = { ics: 'ics', json: 'backup', doc: 'mv' };

/** 名單檔讀得出學生嗎；讀得出來就留下結果給預覽用 */
async function isRoster(file, bytes, reading) {
  try {
    const roster = await importers.parseRosterFile(bytes, reading);
    // 欄名認不出來、但內建至少認得兩欄的也算名單：預覽時讓使用者指定欄位（#319）
    if (!roster.classes.length && !roster.unread.some((u) => u.known >= 2)) return false;
    parsedRosters.set(file, roster);
    return true;
  } catch { return false; }
}
/** 同上，Word、PDF 已經讀出內容 */
function isRosterBlocks(blocks, reading) {
  try { const r = importers.parseRosterBlocks(blocks, reading); return r.classes.length > 0 || r.unread.some((u) => u.known >= 2); } catch { return false; }
}
/** Excel 檔是不是缺曠檔（有日期、節次欄的標題列）。讀不了時回傳原因文字；是的話留下讀好的活頁簿給預覽用 */
async function isAttendance(file, bytes, reading) {
  try {
    const wb = await readAttendanceWorkbook(bytes);
    const yes = hasAttendanceSheet(wb, reading.headers) || looksLikeAttendance(wb);
    if (yes) parsedBooks.set(file, wb);
    return yes;
  } catch (err) { return importError(err).message; }
}

/**
 * 這個檔案是哪一種。Excel 看內容分辨缺曠檔與名單；Word、PDF 看內容分辨課表、調課單、名單。
 * @returns {Promise<{ kind: string|null, reason?: string }>} 看不出來時 kind＝null，reason 是原因
 */
export async function classifyFile(file, reading = {}) {
  const ext = extOf(file.name);
  if (BY_EXT[ext]) return { kind: BY_EXT[ext] };
  if (!['xls', 'xlsx', 'xlsm', 'docx', 'docm', 'pdf', 'csv', 'tsv', 'txt'].includes(ext)) return { kind: null, reason: '不支援的檔案類型' };
  let bytes;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return { kind: null, reason: '讀不到檔案' }; }
  // 缺曠檔也有班級、座號、姓名欄，要先看是不是缺曠檔再看名單。
  // 讀不出來的 .xls 當缺曠檔（讓預覽說明原因）；.xlsx 什麼檔都有，認不出來就不猜
  if (ext === 'xls') return { kind: await isAttendance(file, bytes, reading) === true ? 'att' : await isRoster(file, bytes, reading) ? 'roster' : 'att' };
  if (ext === 'xlsx' || ext === 'xlsm') {
    const att = await isAttendance(file, bytes, reading);
    if (att === true) return { kind: 'att' };
    return await isRoster(file, bytes, reading) ? { kind: 'roster' } : { kind: null, reason: att || '看不出是缺曠檔還是名單' };
  }
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') return await isRoster(file, bytes, reading) ? { kind: 'roster' } : { kind: null, reason: '裡面沒有認得出的名單欄位' };
  let blocks;
  try { blocks = await importers.readDocx(bytes); } catch (err) { return { kind: null, reason: importError(err).message }; }
  const kind = importers.docxKindOf(blocks) ?? (isRosterBlocks(blocks, reading) ? 'roster' : null);
  if (!kind) return { kind: null, reason: '看不出是課表、調課單還是名單' };
  parsedBlocks.set(file, blocks);   // 接著預覽時沿用，大檔不解析第二次（#180）
  return { kind, blocks };
}

/**
 * 分辨種類時解析好的 Word／PDF 內容：以檔案物件對應（同名不同檔不會拿錯），取用一次就放掉。
 * 沒有分辨過的檔（按鈕選檔）照常解析。
 */
const parsedBlocks = new WeakMap();
/** 同上：缺曠 Excel 讀好的活頁簿（#240）。只是原始格子，改了代碼對照等設定也不會用到舊的解析結果 */
const parsedBooks = new WeakMap();
/** 同上：Excel、CSV 名單的解析結果（和設定無關） */
const parsedRosters = new WeakMap();
function takeFrom(map, file) {
  const parsed = map.get(file);
  map.delete(file);
  return parsed;
}
/** 讀缺曠檔並驗算；分辨種類時讀過的不再解壓第二次。reading＝欄名與略過列的讀法（#319） */
export async function readAttendance(file, reading = {}) {
  const wb = takeFrom(parsedBooks, file);
  return wb ? previewWorkbook(wb, file.name, reading) : loadAttendanceFile(await file.arrayBuffer(), file.name, reading);
}
const blocksOf = async (file) => takeFrom(parsedBlocks, file) ?? importers.readDocx(await file.arrayBuffer());
export const readTimetable = async (file, options) => importers.parseTimetableBlocks(await blocksOf(file), options);
export const readMoves = async (file, options) => importers.parseMovesBlocks(await blocksOf(file), options);
/** 名單預覽：分辨時讀過就沿用；沒分辨過的檔（按鈕選檔）照常讀 */
export async function readRoster(file, reading) {
  const done = takeFrom(parsedRosters, file);
  if (done) return done;
  const blocks = takeFrom(parsedBlocks, file);
  return blocks ? importers.parseRosterBlocks(blocks, reading) : importers.parseRosterFile(await file.arrayBuffer(), reading);
}

/** 拖進來的檔案是哪一種。看不出來回傳 null */
export const kindOfFile = async (file, reading) => (await classifyFile(file, reading)).kind;

/** Word／PDF 內容裡有班級課表嗎（連堂安排表之類的長得像課表，但讀不出任何班） */
function hasClasses(blocks) {
  try { return importers.parseTimetableBlocks(blocks).classes.length > 0; } catch { return false; }
}

/**
 * 一次拖進來的每個檔案是哪一種。和調課單一起拖的 Word／PDF 如果看不出種類（或只是連堂安排表、時刻表），
 * 併進調課單那一批：預覽會寫「非調課單格式，已略過」或列出讀不了的檔名，不讓整批匯入中斷。
 * @returns {Promise<Array<{ name: string, kind: string|null }>>}
 */
export async function kindsForDrop(files, reading) {
  const found = await Promise.all(files.map((f) => classifyFile(f, reading)));
  const withSlips = found.some((f) => f.kind === 'mv');
  return files.map((file, i) => {
    const { kind, blocks } = found[i];
    const other = withSlips && ['docx', 'docm', 'pdf'].includes(extOf(file.name)) && (!kind || (kind === 'tt' && !hasClasses(blocks)));
    return { name: file.name, kind: other ? 'mv' : kind };
  });
}

/**
 * 一次拖進來的檔案能不能匯入。
 * @param {Array<{ name: string, kind: string|null }>} list
 * @returns {{ kind: string }|{ error: string }}
 */
export function planDrop(list) {
  const unknown = list.filter((f) => !f.kind);
  if (unknown.length) return { error: `看不出${unknown.map((f) => `「${f.name}」`).join('、')}是哪一種檔案，沒有匯入。請到對應的步驟按「匯入」按鈕選檔。` };
  const kinds = [...new Set(list.map((f) => f.kind))];
  if (!kinds.length) return { error: '沒有讀到檔案。' };
  // 調課單＋缺曠檔可以一起放：先看調課單，套用後接著看缺曠檔
  if (kinds.length === 2 && kinds.includes('mv') && kinds.includes('att')) return { kind: 'mv', next: 'att' };
  if (kinds.length > 1) return { error: `一次只能放同一種檔案（調課單與缺曠檔可以一起放），這次有${kinds.map((k) => `${KIND_NAME[k]} ${list.filter((f) => f.kind === k).length} 個`).join('、')}，沒有匯入。請分開放。` };
  if (list.length > 1 && !MULTI_KINDS.has(kinds[0])) return { error: `${KIND_NAME[kinds[0]]}一次只能匯入一個檔案，這次有 ${list.length} 個，沒有匯入。` };
  return { kind: kinds[0] };
}
