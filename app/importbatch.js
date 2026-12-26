// 一次匯入多個檔案（調課單、缺曠 .xls）與拖放匯入的判斷。純函式，畫面與測試共用。
// 結果必須和「一個一個依序匯入」完全相同：這裡只負責排順序、合併預覽，實際寫入仍用單檔的函式。
import { importers } from '../src/index.js';
import { readXls } from '../src/attendance/xls.js';
import { findHeader } from '../src/attendance/import.js';
import { importSummary, applyAttendanceImport, matchStudents, fileRanges, staleOutside, classesOfFile, noOf, nameKey, fixedName, rememberName } from './attendance.js';
import { applyMovesImport, versionsByClass, trackedKeys, previouslyDeleted, movesContext, missingMoves, setTracked } from './school.js';
import { newClass, classKeyOf, uid, trackedClasses, canCompute, compute } from './model.js';
import { verdictView, officialResult } from './ui.js';

/** 可以一次選多個檔的種類；課表、行事曆、備份檔一次只能一個 */
export const MULTI_KINDS = new Set(['mv', 'att']);
export const KIND_NAME = { tt: '課表', mv: '調課單', att: '缺曠檔', ics: '行事曆', backup: '備份檔', roster: '名單' };

// ---------------------------------------------------------------- 缺曠

/**
 * 缺曠檔的匯入順序：最後日期早的先匯入，後匯入的取代同一段日期（和一週一週匯入相同）。
 * 最後日期相同時，檔案修改時間早的先；再相同依檔名，結果不受選檔順序影響。
 * 日期範圍重疊的兩個檔，修改時間晚的一定排在後面：更正檔若把最後一天銷掉，最後日期反而比舊檔早，
 * 只看最後日期會讓舊檔蓋回更正。因此改了順序的檔標 byModified（預覽會說明）。
 */
export function orderAttendance(reads) {
  const to = (r) => r.analysis.preview.dateRange?.to ?? '';
  const base = [...reads].sort((a, b) => to(a).localeCompare(to(b)) || (a.modified ?? 0) - (b.modified ?? 0) || String(a.imp.fileName).localeCompare(String(b.imp.fileName)));
  const span = new Map(base.map((r) => { const d = r.analysis.preview.rowDates.map((x) => x.date).sort(); return [r, [d[0] ?? '', d.at(-1) ?? '']]; }));
  const before = (a, b) => !!a.modified && !!b.modified && a.modified < b.modified && span.get(a)[0] <= span.get(b)[1] && span.get(b)[0] <= span.get(a)[1];
  const out = [];
  const left = [...base];
  while (left.length) out.push(...left.splice(left.findIndex((r) => !left.some((x) => before(x, r))), 1));
  return out.map((r, i) => {
    const { byModified, ...rest } = r;
    return base.slice(base.indexOf(r) + 1).some((x) => out.indexOf(x) < i) ? { ...rest, byModified: true } : rest;
  });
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
      const hits = classesOfFile(data.classes, st);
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
    if (cls.scope === 'students') for (const s of rows) setTracked(cls, s.id, true);
    added += rows.length;
  }
  return added;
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

/** 名單預覽預設勾哪些班：已經在檢核的班；都沒有而且只有一班，就勾那一班 */
export function defaultRosterChoice(data, groups) {
  const tracked = groups.filter((g) => data.classes.some((c) => (c.id === g.classId || c.classKey === g.key) && c.scope !== 'none')).map((g) => g.key);
  return tracked.length ? tracked : groups.length === 1 ? [groups[0].key] : [];
}

/**
 * 多個缺曠檔的預覽。每一份都以「前面幾份已經匯入」的狀態計算，數字才會和實際匯入一致；不改動 data。
 * 名單上找不到任何人的檔標 skip，不會匯入。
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
  const ordered = orderAttendance(reads).map((r) => { const { clears, ...imp } = r.imp; return { ...r, imp }; });
  const usable = ordered.map((r) => matchStudents(data, r.analysis).size > 0);
  const ranges = ordered.map((r, i) => (usable[i] ? fileRanges(data, r.analysis, r.imp) : new Map()));
  const claimed = new Set();   // 班|日期：兩個檔都和同一份舊匯入重疊時，只算一次
  return ordered.map((r, i) => {
    const stale = !usable[i] ? [] : staleOutside(data, r.analysis, r.imp, ranges.filter((_, j) => j !== i))
      .filter((s) => s.recordDates.some((d) => !claimed.has(`${s.classId}|${d}`)));
    for (const s of stale) for (const d of s.recordDates) claimed.add(`${s.classId}|${d}`);
    const imp = clearStale && stale.length ? { ...r.imp, clears: Object.fromEntries(stale.map((s) => [s.classId, s.dates])) } : r.imp;
    const summary = importSummary(sim, r.analysis, imp);
    const skip = summary.matched ? null : '名單上找不到這個檔案裡的任何人';
    if (!skip) applyAttendanceImport(sim, imp, r.analysis);
    return { ...r, imp, summary, skip, stale };
  });
}

/** 依預覽的順序存入；回傳實際匯入的檔數與取代、移除的筆數（範圍外保留的筆數逐份相加會重複算，不提供） */
export function applyAttendanceBatch(data, items) {
  const n = { files: 0, replaced: 0, removed: 0 };
  for (const it of items) {
    if (it.skip) continue;
    const { records } = applyAttendanceImport(data, it.imp, it.analysis);
    n.files++; n.replaced += records.replaced; n.removed += records.removed;
  }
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
        rank: v === 'all' ? 2 : v === 'near' ? 1 : 0, held: v === 'held',
        className: c.name, seat: st.student.seat ?? null, name: st.student.name ?? '', studentId: st.student.id,
        subject: sr.subject, missed: m?.numerator ?? 0, total: m?.total ?? 0,
      });
    }
  }
  return out;
}

/**
 * 這次匯入後新變成「預警」或「已達」的學生與科目（預警升成已達也算）。已達在前，再依班級、座號。
 * @returns {{ list: Array, held: number }} held＝匯入後暫停判定、沒辦法比較的人次
 */
export function newlyFlagged(before, after) {
  const list = [...after].filter(([k, x]) => x.rank > (before.get(k)?.rank ?? 0)).map(([, x]) => x);
  list.sort((a, b) => b.rank - a.rank || a.className.localeCompare(b.className, 'zh-Hant') || (a.seat ?? 999) - (b.seat ?? 999) || a.subject.localeCompare(b.subject, 'zh-Hant'));
  return { list, held: [...after.values()].filter((x) => x.held).length };
}

/** 沒有新增可列時的完成訊息：有暫停判定就不能說「沒有」 */
export function noChangeText({ held }) {
  return held ? `；有 ${held} 人次暫停判定，沒辦法確認是否新變成「預警」或「已達」，請到「檢核結果」處理` : '；沒有學生新變成「預警」或「已達」';
}

// ---------------------------------------------------------------- 調課單

/** 一個調課單檔的預覽：每一列對全校課表核對（每一班都核對，不只檢核中的班） */
function movePreview(data, preview, fileName, sem) {
  const check = sem ? importers.checkMovesAgainstTimetable(preview, versionsByClass(data), sem, movesContext(data)) : { results: [] };
  const byId = new Map(check.results.map((r) => [r.moveId, r]));
  const tracked = trackedKeys(data);
  const rows = preview.sheets.flatMap((sh) => sh.moves.map((m) => ({ ...(byId.get(m.id) ?? { status: sem ? 'invalid' : 'no_timetable', message: sem ? '' : '請先設定學期' }), moveId: m.id, className: sh.className, classKey: sh.classKey, tracked: tracked.has(sh.classKey), deleted: previouslyDeleted(data, sh.classKey, m, sh.issuedDate, fileName), subject: m.subject, from: m.from, to: m.to })));
  // 對不到正式課表的單不會套用，一定要列出來
  const hasTimetable = (k) => !!data.school?.classes?.[k]?.timetableVersions?.length;
  const unmatched = [
    ...preview.sheets.filter((s) => s.moves.length && !hasTimetable(s.classKey)).map((s) => ({ tableIndex: s.source.tableIndex, text: s.classText, count: s.moves.length })),
    ...preview.skipped.filter((s) => s.reason !== '國中部班級').map((s) => ({ tableIndex: s.tableIndex, text: null, count: null, reason: s.reason })),
  ];
  return { fileName, preview, check, rows: rows.map((r) => ({ ...r, unmatched: !hasTimetable(r.classKey) })), unmatched };
}

/**
 * 調課單的預覽：每一個檔都以「前面幾個檔已經匯入」的狀態核對，跨檔的連鎖調課才會和一個一個匯入相同；不改動 data。
 * @param {Array<{ preview, fileName }>} reads parseMovesDocx 的結果
 * @param {{ startDate, endDate }} [semester] 學期未設定時不核對
 */
export function previewMoves(data, reads, failed = [], semester = undefined) {
  const school = { ...data.school, classes: Object.fromEntries(Object.entries(data.school?.classes ?? {}).map(([k, c]) => [k, { ...c }])) };
  const sim = { ...data, school };
  const files = reads.map(({ preview, fileName }) => {
    const f = movePreview(sim, preview, fileName, semester);
    applyMovesImport(sim, f.preview, f.check, { fileName });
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
    warnings: files.flatMap((f) => f.preview.warnings.map((w) => (many ? { ...w, message: `${f.fileName}：${w.message}` } : w))),
  };
}

/** 依序套用每個檔；confirmedKeys、restoreKeys 是預覽裡勾選的 key；dropMissing＝更正單上已經沒有的舊調課一併刪除 */
export function applyMovesBatch(data, mv, confirmedKeys = [], restoreKeys = [], { dropMissing = false } = {}) {
  const n = { applied: 0, pending: 0, cancelled: 0, cleaned: 0 };
  mv.files.forEach((f, i) => {
    const mine = `${i}|`;
    const idsOf = (keys) => keys.filter((k) => k.startsWith(mine)).map((k) => k.slice(mine.length));
    const one = applyMovesImport(data, f.preview, f.check, { confirmedIds: idsOf(confirmedKeys), restoreIds: idsOf(restoreKeys), fileName: f.fileName });
    for (const [k, v] of Object.entries(one)) n[k] = (n[k] ?? 0) + v;
  });
  if (dropMissing) {
    for (const m of missingMoves(data, mv.files)) {
      const sc = data.school.classes[m.classKey];
      sc.moves = sc.moves.filter((x) => x.id !== m.id);
      n.dropped = (n.dropped ?? 0) + 1;
    }
  }
  return n;
}

// ---------------------------------------------------------------- 拖放

const extOf = (name) => (/\.([^.\\/]+)$/.exec(String(name ?? ''))?.[1] ?? '').toLowerCase();
/** 副檔名 → 種類。選錯的格式（.doc）也對到種類，讓檔案檢查給出「該怎麼改」的訊息 */
const BY_EXT = { ics: 'ics', json: 'backup', doc: 'mv' };

/** 名單檔讀得出學生嗎 */
async function isRoster(bytes) {
  try { return (await importers.parseRosterFile(bytes)).classes.length > 0; } catch { return false; }
}
/** .xls 是不是缺曠檔（有日期、節次欄的標題列） */
function isAttendance(bytes) {
  try { return readXls(bytes).sheets.some((s) => findHeader(s.rows)); } catch { return false; }
}

/**
 * 這個檔案是哪一種。Excel 看內容分辨缺曠檔與名單；Word、PDF 看內容分辨課表、調課單、名單。
 * @returns {Promise<{ kind: string|null, reason?: string }>} 看不出來時 kind＝null，reason 是原因
 */
export async function classifyFile(file) {
  const ext = extOf(file.name);
  if (BY_EXT[ext]) return { kind: BY_EXT[ext] };
  if (!['xls', 'xlsx', 'docx', 'docm', 'pdf', 'csv', 'tsv', 'txt'].includes(ext)) return { kind: null, reason: '不支援的檔案類型' };
  let bytes;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { return { kind: null, reason: '讀不到檔案' }; }
  // 讀不出來的 Excel 檔當缺曠檔：讓檔案檢查說明只支援 .xls
  if (ext === 'xls') return { kind: isAttendance(bytes) ? 'att' : await isRoster(bytes) ? 'roster' : 'att' };
  if (ext === 'xlsx') return { kind: await isRoster(bytes) ? 'roster' : 'att' };
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') return await isRoster(bytes) ? { kind: 'roster' } : { kind: null, reason: '裡面沒有認得出的名單欄位' };
  let blocks;
  try { blocks = await importers.readDocx(bytes); } catch (err) { return { kind: null, reason: err.message }; }
  const kind = importers.docxKindOf(blocks);
  if (kind) return { kind, blocks };   // 整個資料夾匯入接著用 blocks，大檔不讀第二次
  return await isRoster(bytes) ? { kind: 'roster' } : { kind: null, reason: '看不出是課表、調課單還是名單' };
}

/** 拖進來的檔案是哪一種。看不出來回傳 null */
export const kindOfFile = async (file) => (await classifyFile(file)).kind;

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
