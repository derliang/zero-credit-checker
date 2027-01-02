// 原始檔核對（#310）：舊版規則讀的資料不會自己更新，拿原始檔用目前規則重讀一次，和存檔逐項比。
// 比對只讀不寫；使用者按「照選擇更新資料」或「確認沿用」才改資料。
import { isStaleParser, PARSER_REV } from '../src/import/rev.js';
import { findHeader, parseAttendanceRows } from '../src/attendance/import.js';
import { applyTimetableFiles, scheduleVersions } from './school.js';
import { previewMoves, applyMovesBatch, levelSnapshot } from './importbatch.js';
import { uid } from './model.js';

/** 從檔案讀來的版本、調課（手動建立、複製、接回原課表的不算） */
const fileVersions = (sc) => (sc?.timetableVersions ?? []).filter((v) => v.source && !v.resumes);
const fileMoves = (sc) => (sc?.moves ?? []).filter((m) => m.sheetId !== '人工' && m.source && m.from && m.to);

/** 存檔裡每一筆從檔案讀來的資料 */
function items(data) {
  const out = [];
  for (const [classKey, sc] of Object.entries(data.school?.classes ?? {})) {
    for (const v of fileVersions(sc)) out.push({ kind: 'timetable', classKey, item: v, fileName: v.source });
    for (const m of fileMoves(sc)) out.push({ kind: 'moves', classKey, item: m, fileName: m.source });
  }
  for (const imp of data.attendance?.imports ?? []) out.push({ kind: 'attendance', item: imp, fileName: imp.fileName });
  return out;
}

/** 存檔用到的原始檔名 */
export const sourceNames = (data) => new Set(items(data).map((x) => x.fileName));

const accepted = (kind, item) => (item.parserOk?.rev ?? 0) >= PARSER_REV[kind];
const staleItems = (data) => items(data).filter((x) => isStaleParser(x.kind, x.item) && !accepted(x.kind, x.item));

/** 存檔裡舊版規則讀的、還沒核對也沒確認沿用的資料。回傳 [{ kind, classKey?, id, fileName }] */
export const staleImports = (data) => staleItems(data).map(({ kind, classKey, item, fileName }) => ({ kind, ...(classKey ? { classKey } : {}), id: item.id, fileName }));

/** 各類舊規則資料的份數：{ timetable, moves, attendance, text }；沒有回傳 null */
export function staleSummary(data) {
  const list = data ? staleItems(data) : [];
  if (!list.length) return null;
  const count = (kind, key) => new Set(list.filter((x) => x.kind === kind).map(key)).size;
  const n = {
    timetable: count('timetable', (x) => x.fileName),
    moves: count('moves', (x) => `${x.fileName}|${x.item.sheetId ?? ''}`),
    attendance: count('attendance', (x) => x.item.id ?? x.fileName),
  };
  return { ...n, text: [n.timetable && `課表 ${n.timetable} 份`, n.moves && `調課 ${n.moves} 張`, n.attendance && `缺曠 ${n.attendance} 份`].filter(Boolean).join('、') };
}

/** 擋正式文件的原因；沒有舊規則資料回傳空字串 */
export const staleReason = (data) => (staleSummary(data) ? '有資料是舊版規則讀的，請先做原始檔核對' : '');

/** 目前靠「確認沿用」放行的資料：最後一次確認的時間（ISO）；沒有回傳空字串 */
export const acceptedAt = (data) => items(data).filter((x) => isStaleParser(x.kind, x.item) && accepted(x.kind, x.item))
  .reduce((at, x) => (x.item.parserOk.at > at ? x.item.parserOk.at : at), '');

/** 確認沿用舊資料：記下時間。names 有給就只解除這幾個原始檔的 */
export function acceptStale(data, at = new Date().toISOString(), names = null) {
  let n = 0;
  for (const x of staleItems(data)) {
    if (names && !names.includes(x.fileName)) continue;
    x.item.parserOk = { at, rev: PARSER_REV[x.kind] };
    n++;
  }
  return n;
}

const stable = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

/** 兩個課表版本不一樣的格子 */
function cellDiffs(stored, original) {
  const out = [];
  const keys = (x) => Object.keys(x ?? {});
  for (const day of new Set([...keys(stored), ...keys(original)])) {
    for (const period of new Set([...keys(stored?.[day]), ...keys(original?.[day])])) {
      const a = stored?.[day]?.[period] ?? null;
      const b = original?.[day]?.[period] ?? null;
      if (stable(a) !== stable(b)) out.push({ day: Number(day), period, stored: a, original: b });
    }
  }
  return out;
}

/** 一班的版本配對：先找生效日相同的，再找內容相同（使用者改過生效日）的 */
function timetableDiffs(classKey, stored, original) {
  const out = [];
  const left = [...original];
  const rest = [];
  const take = (v, match) => { const i = left.findIndex(match); return i < 0 ? null : left.splice(i, 1)[0]; };
  for (const v of stored) {
    const hit = take(v, (x) => x.startDate === v.startDate && !cellDiffs(v.cells, x.cells).length) ?? take(v, (x) => x.startDate === v.startDate);
    if (!hit) { rest.push(v); continue; }
    const cells = cellDiffs(v.cells, hit.cells);
    if (cells.length) out.push({ kind: 'timetable', type: 'cells', classKey, id: v.id, startDate: v.startDate, fileName: v.source, cells });
  }
  for (const v of rest) {
    const hit = take(v, (x) => !cellDiffs(v.cells, x.cells).length);
    if (hit) out.push({ kind: 'timetable', type: 'date', classKey, id: v.id, startDate: v.startDate, originalStart: hit.startDate, fileName: v.source });
    else out.push({ kind: 'timetable', type: 'only-stored', classKey, id: v.id, startDate: v.startDate, fileName: v.source });
  }
  for (const v of left) out.push({ kind: 'timetable', type: 'only-original', classKey, startDate: v.startDate, fileName: v.source, version: v });
  return out;
}

const moveKey = (m) => `${m.subject ?? ''}|${m.from.date}#${m.from.period}|${m.to.date}#${m.to.period}`;
const statusOf = (rows) => (rows.some((m) => !m.pending && !m.cancelled) ? 'applied' : rows.some((m) => m.pending && !m.cancelled) ? 'pending' : 'cancelled');
const byKey = (moves) => moves.reduce((map, m) => map.set(moveKey(m), [...(map.get(moveKey(m)) ?? []), m]), new Map());

/** 同一筆調課（科目、原訂、改訂）在兩邊的狀態 */
function moveDiffs(classKey, stored, original) {
  const a = byKey(stored);
  const b = byKey(original);
  const out = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const mine = a.get(key);
    const theirs = b.get(key);
    const m = (mine ?? theirs)[0];
    const row = { kind: 'moves', classKey, subject: m.subject ?? '', from: m.from, to: m.to, fileName: m.source, issuedDate: m.issuedDate ?? '', stored: mine ? statusOf(mine) : null, original: theirs ? statusOf(theirs) : null };
    // 使用者自己按過確認、取消的：列出來讓人知道差異是決定造成的
    const log = mine?.flatMap((x) => x.log ?? []) ?? [];
    if (row.stored !== row.original) out.push({ ...row, ids: (mine ?? []).map((x) => x.id), rows: theirs ?? [], ...(log.length ? { log } : {}) });
  }
  return out;
}

const sheetKey = (imp) => `${imp.fileName}\u0000${imp.sheetName ?? ''}`;
/** 一份缺曠匯入照目前規則解析出的紀錄：學生|日期|節次 → { code, student } */
function attendanceCells(imp, fillDown) {
  const parsed = parseAttendanceRows(imp.rows, { date1904: imp.date1904, fillDown, headers: imp.headers, skips: imp.skips });
  const students = new Map(parsed.students.map((s) => [s.key, s]));
  const cells = new Map();
  for (const r of parsed.records) if (!r.duplicate) cells.set(`${r.studentKey}|${r.date}|${r.period}`, { code: r.code, studentKey: r.studentKey, date: r.date, period: r.period, student: students.get(r.studentKey) });
  return { cells, days: parsed.rowDates.map((x) => `${x.studentKey}|${x.date}`).sort() };
}

/** 缺曠逐筆比 */
function attendanceDiffs(data, reads) {
  const out = [];
  const originals = new Map(reads.map((r) => [sheetKey(r.imp), r.imp]));
  const names = new Set(reads.map((r) => r.imp.fileName));
  for (const imp of data.attendance?.imports ?? []) {
    if (!names.has(imp.fileName)) continue;
    const hit = originals.get(sheetKey(imp));
    if (!hit) { out.push({ kind: 'attendance', type: 'only-stored', id: imp.id, fileName: imp.fileName }); continue; }
    const a = attendanceCells(imp, !!imp.fillDown);
    const b = attendanceCells(hit, !!imp.fillDown);   // 匯入時的勾選照舊
    const source = { rows: hit.rows, date1904: !!hit.date1904, fillDown: !!imp.fillDown, headers: hit.headers, skips: hit.skips };
    let n = 0;
    for (const key of new Set([...a.cells.keys(), ...b.cells.keys()])) {
      const mine = a.cells.get(key);
      const theirs = b.cells.get(key);
      if ((mine?.code ?? null) === (theirs?.code ?? null)) continue;
      const x = mine ?? theirs;
      n++;
      out.push({ kind: 'attendance', type: 'cell', id: imp.id, fileName: imp.fileName, studentKey: x.studentKey, date: x.date, period: x.period, student: x.student, stored: mine?.code ?? null, original: theirs?.code ?? null, source });
    }
    // 假別都相同、但有紀錄的日子不同：影響「缺曠資料涵蓋到哪天」
    if (!n && stable(a.days) !== stable(b.days)) out.push({ kind: 'attendance', type: 'days', id: imp.id, fileName: imp.fileName, source });
  }
  // 原始資料夾裡有、存檔沒有的缺曠檔不列：舊檔被較新的匯出蓋過是正常的
  return out;
}

/** 重讀原始缺曠檔用的讀法：目前的規則，加上同名的已匯入那幾份用過的欄名與略過字樣（#319） */
export function storedReading(data, base, fileName = null) {
  const mine = (data.attendance?.imports ?? []).filter((i) => !fileName || i.fileName === fileName);
  return {
    headers: Object.assign({}, base.headers, ...mine.map((i) => i.headers)),
    skips: [...new Set([...base.skips, ...mine.flatMap((i) => i.skips ?? [])])],
  };
}

/** 這次讀到的原始檔名 */
export const readNames = ({ tt = [], mv = [], att = [] }) => new Set([...tt.map((f) => f.tt.fileName), ...mv.map((f) => f.fileName), ...att.map((f) => f.imp.fileName)]);

/** 存檔用到、資料夾裡沒有、而且還擋著正式文件的原始檔名 */
export const missingFiles = (data, reads) => {
  const have = readNames(reads);
  return [...new Set(staleItems(data).map((x) => x.fileName).filter((n) => !have.has(n)))].sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
};

/**
 * @param {object} data 存檔資料（不會改動）
 * @param {{ tt?: Array<{ tt, from? }>, mv?: Array<object>, att?: Array<{ imp }> }} reads 原始檔用目前規則解析的結果
 * @returns {{ diffs: object[], same: boolean }} same＝找到的原始檔全部和存檔一致
 */
export function compareOriginals(data, { tt = [], mv = [], att = [] }) {
  const diffs = [];
  const semester = data.semester;
  const have = readNames({ tt, mv, att });
  const classes = data.school?.classes ?? {};
  // 副本上拿掉課表與調課，只用原始檔重匯；使用者刪過的調課、學到的簡稱照舊
  const shadow = structuredClone(data);
  if (tt.length) {
    for (const sc of Object.values(shadow.school?.classes ?? {})) sc.timetableVersions = [];
    // 當時指定的發布日存在版本上，重讀要照用，不然起用日會不同
    const published = new Map(Object.values(classes).flatMap(fileVersions).filter((v) => v.published).map((v) => [v.source, v.published]));
    const files = tt.map((f) => ({ ...f, from: f.from ?? published.get(f.tt.fileName) }));
    applyTimetableFiles(shadow, files, tt.flatMap((f) => f.tt.classes.map((c) => c.classKey)), { semester });
  }
  let moved = null;
  if (mv.length) {
    moved = structuredClone(shadow);
    // 課表原始檔有缺：調課照存檔裡的課表核對，不然會整批變成待確認
    const allFound = Object.values(classes).flatMap(fileVersions).every((v) => have.has(v.source));
    for (const [k, sc] of Object.entries(moved.school?.classes ?? {})) {
      sc.moves = [];
      if (tt.length && !allFound && classes[k]) sc.timetableVersions = structuredClone(classes[k].timetableVersions);
    }
    applyMovesBatch(moved, previewMoves(moved, mv, [], semester));
  }
  const keys = new Set([...Object.keys(classes), ...Object.keys(shadow.school?.classes ?? {}), ...Object.keys(moved?.school?.classes ?? {})]);
  for (const k of keys) {
    if (tt.length) diffs.push(...timetableDiffs(k, fileVersions(classes[k]).filter((v) => have.has(v.source)), fileVersions(shadow.school?.classes?.[k])));
    if (mv.length) diffs.push(...moveDiffs(k, fileMoves(classes[k]).filter((m) => have.has(m.source)), fileMoves(moved.school?.classes?.[k])));
  }
  if (att.length) diffs.push(...attendanceDiffs(data, att));
  return { diffs, same: !diffs.length };
}

/**
 * 差異攤成一列一個選擇。group：timetable／moves／attendance；def：預選哪一邊
 * （課表格子、缺曠用原始檔；調課狀態用存檔，可能是手動取消或恢復過的。會整版刪掉、改起用日的也用存檔）
 */
export function diffRows(diffs) {
  const rows = [];
  for (const d of diffs) {
    if (d.kind === 'timetable' && d.type === 'cells') for (const c of d.cells) rows.push({ group: 'timetable', type: 'cell', diff: d, cell: c, def: 'original' });
    else if (d.kind === 'timetable') rows.push({ group: 'timetable', type: d.type, diff: d, def: d.type === 'only-original' ? 'original' : 'stored' });
    else if (d.kind === 'moves') rows.push({ group: 'moves', type: 'status', diff: d, def: 'stored' });
    else rows.push({ group: 'attendance', type: d.type, diff: d, def: d.type === 'only-stored' ? 'stored' : 'original' });
  }
  return rows.map((r, i) => ({ ...r, key: `r${i}` }));
}

const chosen = (row, choices) => (choices?.[row.key] ?? row.def) === 'original';

function applyTimetable(data, rows) {
  const touched = new Set();
  for (const r of rows) {
    const { diff } = r;
    const sc = data.school.classes[diff.classKey] ?? (data.school.classes[diff.classKey] = { className: `${diff.classKey}班`, timetableVersions: [], moves: [] });
    const list = sc.timetableVersions ?? [];
    if (r.type === 'only-original') {
      const { id, endDate, ...v } = diff.version;
      sc.timetableVersions = [...list, { ...v, id: uid('v') }];
      touched.add(sc);
    } else if (r.type === 'only-stored') {
      sc.timetableVersions = list.filter((v) => v.id !== diff.id);
      touched.add(sc);
    } else {
      sc.timetableVersions = list.map((v) => {
        if (v.id !== diff.id) return v;
        if (r.type === 'date') return { ...v, startDate: diff.originalStart };
        const { day, period, original } = r.cell;
        const cells = { ...v.cells, [day]: { ...(v.cells[day] ?? {}) } };
        if (original == null) delete cells[day][period]; else cells[day][period] = structuredClone(original);
        return { ...v, cells };
      });
      if (r.type === 'date') touched.add(sc);
    }
  }
  // 版本增減、改起用日：結束日與接回段重排
  for (const sc of touched) sc.timetableVersions = scheduleVersions(sc.timetableVersions.filter((v) => !v.resumes), data.semester);
}

function applyMoves(data, rows, at) {
  for (const r of rows) {
    const d = r.diff;
    const sc = data.school?.classes?.[d.classKey];
    if (!sc) continue;
    const ids = new Set(d.ids);
    if (d.original == null) { sc.moves = sc.moves.filter((m) => !ids.has(m.id)); continue; }
    if (d.stored == null) {
      const used = new Set(sc.moves.map((m) => m.id));
      sc.moves = [...sc.moves, ...d.rows.map((m) => ({ ...structuredClone(m), ...(used.has(m.id) ? { id: uid('m') } : {}) }))];
      continue;
    }
    const why = d.rows.find((m) => m.pendingReason)?.pendingReason;
    sc.moves = sc.moves.map((m) => {
      if (!ids.has(m.id)) return m;
      const { pending, pendingReason, cancelled, voided, ...rest } = m;
      return { ...rest, ...(d.original === 'pending' ? { pending: true, ...(why ? { pendingReason: why } : {}) } : d.original === 'cancelled' ? { cancelled: true } : {}), log: [...(m.log ?? []), { at, action: 'original' }] };
    });
  }
}

const text = (v) => String(v ?? '').trim();
/** 列索引 → 解析器讀出的 { studentKey, date } */
const rowsIn = (rows, { date1904, fillDown, headers, skips }) => new Map(parseAttendanceRows(rows, { date1904, fillDown, headers, skips }).rowDates.map((x) => [x.row - 1, x]));

/** 只把挑到的幾格換成原始檔的值 */
function patchRows(imp, rows) {
  const out = imp.rows.map((r) => [...(r ?? [])]);
  const { headerRow, cols, periodCols } = findHeader(out, imp.headers);
  const source = rows[0].diff.source;
  const from = findHeader(source.rows, source.headers);
  const mine = rowsIn(out, { ...imp, fillDown: !!imp.fillDown });
  const theirs = rowsIn(source.rows, source);
  const same = (map, i, d) => map.get(i)?.studentKey === d.studentKey && map.get(i).date === d.date;
  for (const { diff } of rows) {
    const hits = out.filter((row, i) => i > headerRow && same(mine, i, diff));
    const col = periodCols[diff.period];
    if (col == null) continue;
    if (hits.length) {
      for (const row of hits) row[col] = '';
      hits[0][col] = diff.original ?? '';
      continue;
    }
    const origin = source.rows.find((row, i) => i > from.headerRow && same(theirs, i, diff));
    if (!origin) continue;
    const row = Array.from({ length: out[headerRow].length }, () => '');
    for (const [name, i] of Object.entries(cols)) if (from.cols[name] != null) row[i] = origin[from.cols[name]] ?? '';
    row[col] = diff.original ?? '';
    out.push(row);
  }
  return out;
}

function applyAttendance(data, rows, all) {
  if (!rows.length) return;
  data.attendance = { ...data.attendance, imports: data.attendance.imports.map((imp) => {
    const mine = rows.filter((r) => r.diff.id === imp.id);
    if (!mine.length) return imp;
    if (mine[0].type === 'only-stored') return null;
    // 整份都用原始檔就整份換掉；只挑幾格時逐格改
    const whole = mine.length === all.filter((r) => r.group === 'attendance' && r.diff.id === imp.id).length;
    const source = mine[0].diff.source;
    if (!whole) return { ...imp, rows: patchRows(imp, mine) };
    const { headers, skips, ...kept } = imp;   // 整份換掉時，欄名與略過列的讀法跟著原始檔
    return { ...kept, rows: source.rows, date1904: source.date1904, ...(source.headers ? { headers: source.headers } : {}), ...(source.skips ? { skips: source.skips } : {}) };
  }).filter(Boolean) };
}

/** 找到原始檔的資料：記上目前的解析版號（核對過了） */
export function markChecked(data, reads) {
  const stamps = new Map([
    ...(reads.tt ?? []).map((f) => [f.tt.fileName, f.tt.parser]),
    ...(reads.mv ?? []).map((f) => [f.fileName, f.parser]),
    ...(reads.att ?? []).map((f) => [f.imp.fileName, f.imp.parser]),
  ]);
  const mark = (kind, item, name) => {
    if (!stamps.has(name)) return item;
    const { parserOk, ...rest } = item;
    return { ...rest, parser: stamps.get(name) ?? { kind, rev: PARSER_REV[kind] } };
  };
  for (const sc of Object.values(data.school?.classes ?? {})) {
    sc.timetableVersions = (sc.timetableVersions ?? []).map((v) => (v.source && !v.resumes ? mark('timetable', v, v.source) : v));
    sc.moves = (sc.moves ?? []).map((m) => (m.sheetId !== '人工' && m.source && m.from && m.to ? mark('moves', m, m.source) : m));
  }
  if (data.attendance?.imports?.some((imp) => stamps.has(imp.fileName))) {
    data.attendance = { ...data.attendance, imports: data.attendance.imports.map((imp) => mark('attendance', imp, imp.fileName)) };
  }
}

/**
 * 照選擇更新資料：選「用原始檔」的改資料，找到原始檔的資料全部記為核對過。回傳改了幾處。
 * @param {object} choices 列的 key → 'stored'｜'original'；沒給的照預選
 */
export function applyChoices(data, diffs, choices, reads, at = new Date().toISOString()) {
  const all = diffRows(diffs);
  const picked = all.filter((r) => chosen(r, choices));
  applyTimetable(data, picked.filter((r) => r.group === 'timetable'));
  applyMoves(data, picked.filter((r) => r.group === 'moves'), at);
  applyAttendance(data, picked.filter((r) => r.group === 'attendance'), all);
  markChecked(data, reads);
  return picked.length;
}

let previewRev = 0;
/** 套用前看影響：分子、分母或判定會變的學生科目（在副本上試套，不改資料） */
export function previewImpact(data, diffs, choices, reads, variant) {
  const after = structuredClone(data);
  applyChoices(after, diffs, choices, reads);
  previewRev++;
  const a = levelSnapshot(data, `originals-${previewRev}-a`, variant);
  const b = levelSnapshot(after, `originals-${previewRev}-b`, variant);
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((key) => ({ key, before: a.get(key) ?? null, after: b.get(key) ?? null }))
    .filter(({ before, after: next }) => before?.level !== next?.level || before?.missed !== next?.missed || before?.total !== next?.total);
}
