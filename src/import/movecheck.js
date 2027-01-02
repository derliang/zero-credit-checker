// 調課單匯入核對（2026-12-27 通案規則）：依發單日與張次逐張套用，每張用「原始課表＋前面已套用的調課」核對；
// 一張單任一列待確認就整張暫緩；更改／取消單先停掉原單的列；同節多課只看全部套用後的結果。
import { weekdayOf, mondayOf, weekIndex } from '../date.js';
import { buildActualSchedule, resolveMoves, subjectMatches, periodKey } from '../schedule.js';
import { pairSheets, groupSheets, classCopyWins, isCancelSlip } from '../slips.js';

const at = (x) => `${x.date}#${periodKey(x.period)}`;
const content = (m) => `${at(m.from)}>${at(m.to)}`;
const counted = (p) => /^[1-7]$/.test(periodKey(p));
/** 多檔一起核對時單號加了「第幾檔:」前綴 */
const bare = (id) => String(id).replace(/^\d+:/, '');

/** 某個課表版本在某日某節（依單雙週）的格子；沒有回傳 null */
function cellAt(version, date, period, weekOneMonday, makeup) {
  const wd = makeup.get(date) ?? weekdayOf(date);
  const cell = version?.cells?.[wd]?.[periodKey(period)] ?? version?.cells?.[String(wd)]?.[periodKey(period)];
  if (!cell) return null;
  if (cell.odd !== undefined || cell.even !== undefined) {
    const e = weekIndex(date, weekOneMonday) % 2 === 0 ? cell.even : cell.odd;
    return e?.subject ? e : null;
  }
  return cell.subject || cell.group ? cell : null;
}

const covering = (versions, date) => versions.filter((v) => v.startDate && v.endDate && v.startDate <= date && date <= v.endDate).sort((a, b) => (a.startDate < b.startDate ? 1 : -1))[0] ?? null;
const earliestOf = (versions) => versions.reduce((a, v) => (!a || v.startDate < a.startDate ? v : a), null);
const previousOf = (versions, current) => versions.filter((v) => v.startDate < current.startDate).sort((a, b) => (a.startDate < b.startDate ? 1 : -1))[0] ?? null;

/**
 * @param {object} movesPreview parseMovesDocx 的結果
 * @param {Record<string, object[]>} versionsByClass classKey → 課表版本（需有 startDate/endDate）
 * @param {{startDate:string,endDate:string,weekOneMonday?:string}} semester
 * @param {Record<string, { moves?: object[], dayMarks?: object[] }>} [context] classKey → 已存的調課與補課日
 * @param {{ previousVersion?: string[], learned?: Array<{classKey,hint,subject}> }} [options]
 *   previousVersion：改用前一版課表比對的單號；learned：使用者確認過的對應（只帶入建議，不自動套用）
 * @returns {{ results: object[], pairs: object[], stats: object }}
 */
export function checkMovesAgainstTimetable(movesPreview, versionsByClass, semester, context = {}, options = {}) {
  const weekOneMonday = semester.weekOneMonday ?? mondayOf(semester.startDate);
  const results = new Map();
  const pairs = [];
  const usePrevious = new Set(options.previousVersion ?? []);
  const classes = new Map();
  for (const s of movesPreview.sheets) (classes.get(s.classKey) ?? classes.set(s.classKey, []).get(s.classKey)).push(s);

  for (const sheet of movesPreview.sheets) {
    for (const mv of sheet.moves) {
      const r = { moveId: mv.id, sheetId: sheet.id, className: sheet.className, subject: mv.subject, status: 'ok', severity: null, message: '', timetableSubject: null, timetableTeacher: null, accepted: false };
      if (mv.warnings.some((w) => w.code === 'move_weekday_mismatch')) r.weekdayWarning = '星期與日期不符，以日期為準';
      const byWd = mv.warnings.find((w) => w.code === 'move_read_by_weekday');
      if (byWd) r.weekdayWarning = byWd.message.replace(/^.*?列：/, '');
      if (mv.copiesDiffer) r.copiesWarning = mv.copiesDiffer;
      results.set(mv.id, r);
    }
  }

  // 班級通知單優先（使用者 2026-12-30、2026-12-31 裁示）：教師聯和它寫的不一樣時，教師聯那列只留提醒、不套用
  // （也不擋套用），訊息寫明兩邊各寫什麼。三種來源：同一批由跨檔去重標好的（noticeWins）、同一批這裡自己比出的、
  // 先前已匯入的班級通知單（分批匯入時，後匯的教師聯不可蓋掉它）
  const notices = new Map();
  for (const sh of movesPreview.sheets) {
    if (sh.teacherCopy) continue;
    for (const m of sh.moves) if (m.from && m.to && !m.unclosed && !m.cancelled) notices.set(`${sh.classKey}|${sh.issuedDate ?? ''}|${at(m.from)}`, { m, sheet: sh });
  }
  const md = (x) => `${Number(x.date.slice(5, 7))}/${Number(x.date.slice(8, 10))} 第${periodKey(x.period)}節`;
  const superseded = new Set();
  for (const sh of movesPreview.sheets) {
    if (!sh.teacherCopy) continue;
    // 已存的班級通知單列：同班、同一天發（單號帶「師」的是教師聯、「人工」是手動登記，都不算）
    const saved = sh.issuedDate ? (context[sh.classKey]?.moves ?? []).filter((x) => x.from && x.to && x.issuedDate === sh.issuedDate && x.sheetId !== '人工' && !String(x.sheetId ?? '').includes('#師')) : [];
    for (const m of sh.moves) {
      const drop = (message) => {
        superseded.add(m.id);
        Object.assign(results.get(m.id), { status: 'ok', accepted: true, superseded: true, severity: 'warning', message });
      };
      if (m.noticeWins) { drop(m.noticeWins); continue; }
      if (!m.from || !m.to) continue;
      const before = saved.filter((x) => at(x.from) === at(m.from));
      if (before.length) {
        drop(before.some((x) => at(x.to) === at(m.to))
          ? '先前匯入的班級通知單已有同一筆，以班級通知單為準，這列不另外套用'
          : `教師聯寫 ${md(m.from)}→${md(m.to)}，先前匯入的班級通知單寫 →${[...new Set(before.map((x) => md(x.to)))].join('、')}；以班級通知單為準，這列不套用`);
        continue;
      }
      if (m.cancelled) continue;
      const hit = notices.get(`${sh.classKey}|${sh.issuedDate ?? ''}|${at(m.from)}`);
      if (!hit || at(hit.m.to) === at(m.to)) continue;
      if (m.subject && hit.m.subject && !subjectMatches(m.subject, hit.m.subject) && !subjectMatches(hit.m.subject, m.subject)) continue;
      drop(`教師聯寫 ${md(m.from)}→${md(m.to)}，班級通知單寫 →${md(hit.m.to)}；以班級通知單為準（換課接得回起點），這列不另外套用`);
    }
  }

  // 和班級通知單牽在同一條換課鏈上的教師聯列也不套用（Issue #289 第二輪）：只比原訂節次的話，
  // 教師聯的對向列會照常匯入，再以「後匯入的」蓋掉班級通知單。內容完全相同的列不算。
  const linked = new Map();   // 班級|發單日 → { slots: 班級通知單碰到的節次, same: 原訂>改訂, rows: 教師聯列 }
  const group = (sh) => {
    const k = `${sh.classKey}|${sh.issuedDate ?? ''}`;
    return linked.get(k) ?? linked.set(k, { slots: new Set(), same: new Set(), rows: [] }).get(k);
  };
  const notice = (g, x) => { g.slots.add(at(x.from)).add(at(x.to)); g.same.add(`${at(x.from)}>${at(x.to)}`); };
  for (const sh of movesPreview.sheets) {
    for (const m of sh.moves) {
      if (!m.from || !m.to || m.unclosed || m.cancelled) continue;
      if (sh.teacherCopy) group(sh).rows.push(m);
      else notice(group(sh), m);
    }
    if (!sh.teacherCopy || !sh.issuedDate) continue;
    for (const x of context[sh.classKey]?.moves ?? []) {
      if (x.from && x.to && x.issuedDate === sh.issuedDate && x.sheetId !== '人工' && !String(x.sheetId ?? '').includes('#師')) notice(group(sh), x);
    }
  }
  for (const g of linked.values()) {
    const taken = new Set(g.slots);
    for (const m of g.rows) if (superseded.has(m.id)) taken.add(at(m.from)).add(at(m.to));
    for (let more = g.same.size > 0; more;) {
      more = false;
      for (const m of g.rows) {
        if (superseded.has(m.id) || g.same.has(`${at(m.from)}>${at(m.to)}`) || !(taken.has(at(m.from)) || taken.has(at(m.to)))) continue;
        superseded.add(m.id);
        taken.add(at(m.from)).add(at(m.to));
        Object.assign(results.get(m.id), { status: 'ok', accepted: true, superseded: true, severity: 'warning', message: `教師聯寫 ${md(m.from)}→${md(m.to)}，和班級通知單的換課牽在一起；以班級通知單為準，這列不套用` });
        more = true;
      }
    }
  }

  for (const [ck, sheets] of classes) {
    const versions = versionsByClass[ck] ?? null;
    const ctx = context[ck] ?? {};
    const dayMarks = ctx.dayMarks ?? [];
    const makeup = new Map(dayMarks.filter((m) => m.type === 'makeup').map((m) => [m.date, Number(m.followWeekday)]));
    const earliest = versions ? earliestOf(versions) : null;

    // 匯入先後和實際寫入一致（app/school.js applyMovesImport）：這次的列排在已存的後面
    const newest = (ctx.moves ?? []).reduce((a, m) => Math.max(a, m.importSeq ?? 0), 0);
    // 先處理不需要看課表狀態的列
    const rows = [];   // 這個檔裡要核對的列（引擎格式）
    for (const sheet of sheets) {
      for (const mv of sheet.moves) {
        const r = results.get(mv.id);
        if (superseded.has(mv.id)) continue;
        if (mv.cancelled) Object.assign(r, { status: 'cancelled', severity: 'warning', message: `待確認：可能已取消（備註「${mv.note}」），勾選才套用` });
        else if (!mv.from || !mv.to || mv.warnings.some((w) => w.severity === 'error')) {
          const why = mv.warnings.filter((w) => w.severity === 'error').map((w) => w.message).join('；');
          Object.assign(r, { status: 'invalid', severity: 'error', message: why ? `單據資料有誤，無法套用：${why}` : '單據資料有誤，無法套用' });
        } else if (!versions) Object.assign(r, { status: 'no_timetable', severity: 'error', message: `沒有 ${sheet.className} 的課表` });
        else if (!covering(versions, mv.from.date) && !(earliest && mv.from.date < earliest.startDate && mv.from.date >= semester.startDate)) {
          Object.assign(r, { status: 'no_version', severity: 'error', message: `${mv.from.date} 沒有課表版本涵蓋` });
        } else {
          rows.push({ id: mv.id, sheetId: sheet.id, className: sheet.className, subject: mv.subject, from: mv.from, to: mv.to,
            ...(sheet.issuedDate ? { issuedDate: sheet.issuedDate } : {}), ...(mv.orderDate ? { orderDate: mv.orderDate } : {}), ...(mv.order ? { order: mv.order } : {}),
            ...(mv.slip ? { slip: mv.slip } : {}), ...(mv.note ? { note: mv.note } : {}), ...(sheet.sheetNo != null ? { slipNo: sheet.sheetNo } : {}), importSeq: newest + 1 + (sheet.file ?? 0) });
        }
      }
    }
    if (!versions || !rows.length) continue;

    // 已存的調課：重新匯入的同一筆（同單號或同內容）不重複算
    // 「同內容」要連發單日一起比：換回原時段的新單，原訂→改訂和原本那張互換完全一樣，只比節次會把原本那張整個拿掉
    const kind = (m) => (isCancelSlip(m) ? '取消單' : '');   // 取消單和原單可能同一天發、內容相同，不是同一筆
    const record = (m) => `${content(m)}|${m.issuedDate ?? ''}|${kind(m)}`;
    const legacy = new Set();
    const inFile = new Set(rows.map(record));
    // 舊存檔的取消單沒有記種類：同單號、同內容、同發單日就是重新匯入的那一筆
    for (const m of rows) if (isCancelSlip(m)) for (const x of ctx.moves ?? []) if (!x.slip && x.id === bare(m.id) && x.from && x.to && content(x) === content(m) && (x.issuedDate ?? '') === (m.issuedDate ?? '')) legacy.add(x);
    const reissued = new Set(rows.map((m) => `${bare(m.id)}|${at(m.from)}|${kind(m)}`));
    const stored = (ctx.moves ?? []).filter((m) => m.from && m.to && !m.pending && !m.cancelled && !legacy.has(m) && !inFile.has(record(m)) && !reissued.has(`${m.id}|${at(m.from)}|${kind(m)}`));
    const confirmedBefore = new Set((ctx.moves ?? []).filter((m) => m.confirmed && m.from && m.to).map((m) => `${m.subject ?? ''}|${content(m)}`));

    // 依匯入先後排：內容和發單日都沒變的（重新匯入舊的那批）沿用已存那筆的位置與號碼
    const same = (a, b) => (kind(a) === kind(b) || legacy.has(b)) && content(a) === content(b) && (a.issuedDate ?? '') === (b.issuedDate ?? '') && (a.slipNo ?? b.slipNo) === (b.slipNo ?? a.slipNo);
    const taken = new Set();
    const all = (ctx.moves ?? []).flatMap((m) => {
      if (stored.includes(m)) return [m];
      const again = m.from && m.to && rows.find((x) => !taken.has(x) && same(x, m));
      if (!again) return [];
      taken.add(again);
      if (m.slipOff) again.slipOff = true;
      if (m.importSeq) again.importSeq = m.importSeq;
      else delete again.importSeq;
      return [again];
    });
    all.push(...rows.filter((x) => !taken.has(x)));
    // 先前匯入的教師聯，和這次的班級通知單是同一張單的兩聯：以班級通知單為準，核對時當作沒有（不看匯入先後）
    const yielded = classCopyWins([...(ctx.moves ?? []).filter((m) => m.pending && !all.includes(m)), ...all]);
    for (let i = all.length - 1; i >= 0; i--) if (yielded.has(all[i]) && !rows.includes(all[i])) all.splice(i, 1);
    const position = new Map(all.map((m, i) => [m, i]));
    /** resolveMoves 在沒有 importSeq 時看清單位置：傳進去前先照匯入先後排（groupSheets 是照發單日） */
    const inImportOrder = (list) => [...list].sort((a, b) => position.get(a) - position.get(b));
    const paired = pairSheets(all);
    const byId = new Map(rows.map((m) => [m.id, m]));
    const info = new Map(sheets.flatMap((s) => s.moves.map((m) => [m.id, { sheet: s, mv: m }])));
    for (const p of paired.pairs) {
      const mine = p.sheet.rows.filter((m) => byId.get(m.id) === m);
      if (!mine.length) continue;
      const slim = (m) => ({ id: m.id, sheetId: m.sheetId, subject: m.subject, from: m.from, to: m.to, issuedDate: m.issuedDate ?? null });
      pairs.push({ classKey: ck, className: mine[0].className, sheetId: mine[0].sheetId, kind: p.sheet.kind,
        ambiguous: !!info.get(mine[0].id)?.sheet.ambiguous, oldRows: p.original.rows.map(slim), newRows: mine.map(slim),
        stopped: p.stopped.map((m) => m.id), applied: p.applied.map((m) => m.id) });
    }

    const accepted = [];
    const possible = [];   // 加上暫緩的列：確認之後會是什麼樣子（同節多課的提醒用）
    for (const group of groupSheets(all)) {
      const mine = group.rows.filter((m) => byId.get(m.id) === m);
      if (!mine.length) { accepted.push(...group.rows); possible.push(...group.rows); continue; }
      const active = [...accepted, ...mine];
      const replaced = resolveMoves(inImportOrder(active));
      const effective = accepted.filter((m) => !replaced.has(m));
      const state = buildActualSchedule({ semester, timetableVersions: versions, moves: effective, dayMarks });
      const forced = usePrevious.has(mine[0].sheetId);

      /** 這一節目前有哪些科目（含同節兩課）；forced＝改看前一版課表的原始格子 */
      const occupants = (slot) => {
        const own = covering(versions, slot.date);
        if (forced && own) {
          const prev = previousOf(versions, own);
          const c = prev && cellAt(prev, slot.date, slot.period, weekOneMonday, makeup);
          if (c) return { list: [c], assumed: false };
        }
        const cur = state.days.get(slot.date)?.get(periodKey(slot.period));
        if (cur) return { list: [cur, ...(cur.displaced ?? [])], assumed: false };
        if (!own && earliest) {
          const c = cellAt(earliest, slot.date, slot.period, weekOneMonday, makeup);
          return { list: c ? [c] : [], assumed: !!c };
        }
        return { list: [], assumed: false };
      };

      const problems = [];
      const found = new Map();   // 列 → 課表上對到（或對不到）的科目
      const pendingRows = [];
      for (const m of mine) {
        const r = results.get(m.id);
        // 取消單照全部的單來配（原單可能和它同一天發、排在後面）
        const how = isCancelSlip(m) ? paired.replaced.get(m) : replaced.get(m);
        // 有沒有原單都直接記成取消，不詢問（使用者 2027-01-02）
        if (how?.status === 'notice' || how?.status === 'waiting') { Object.assign(r, { status: 'ok', accepted: true, notice: true, message: '取消單：這幾筆不調課，照原課表' }); continue; }
        if (isCancelSlip(m) && m.slipOff) { Object.assign(r, { status: 'ok', accepted: true, message: '取消單：你先前按過「恢復」，照樣調課' }); continue; }
        if (how?.status === 'duplicate') { Object.assign(r, { status: 'ok', accepted: true, message: '和另一張單相同，只算一次' }); }
        if (how?.status === 'superseded') { Object.assign(r, { status: 'ok', accepted: true, message: '同一原訂節次有發單日較晚或後匯入的單，以那一張為準' }); continue; }
        pendingRows.push(m);
      }
      // 同一張裡「調進來又調走」的列，原訂節次要看同張單調進來的那一科
      const list = [];
      const left = new Map();   // 節次 → 這張單還沒被取走的科目（一節只能取走有幾科就幾次）
      const remaining = (slot) => {
        const k = at(slot);
        if (!left.has(k)) {
          const { list: here, assumed } = occupants(slot);
          left.set(k, { names: here.flatMap((e) => (e.group ? e.group : [e])), assumed });
        }
        return left.get(k);
      };
      const waiting = [...pendingRows];
      for (let tries = 0; waiting.length;) {
        const m = waiting.shift();
        const slot = remaining(m.from);
        let names = slot.names;
        if (!names.length) {
          const feeder = mine.find((o) => o !== m && at(o.to) === at(m.from));
          if (feeder && found.has(feeder.id)) names = [found.get(feeder.id)];
          else if (feeder && waiting.includes(feeder) && tries++ < mine.length * mine.length) { waiting.push(m); continue; }
        }
        const hit = names.find((e) => subjectMatches(m.subject, e.subject));
        const taken = hit ?? names[0];
        if (taken) {
          found.set(m.id, taken);
          const i = slot.names.indexOf(taken);
          if (i >= 0 && replaced.get(m)?.status !== 'duplicate') slot.names = slot.names.filter((_, j) => j !== i);
        }
        list.push({ m, names, hit, assumed: slot.assumed });
      }
      const day = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') ? `${d}（週${'一二三四五六日'[weekdayOf(d) - 1]}）` : d);
      const slotOf = (x) => `${day(x.date)} 第${periodKey(x.period)}節`;
      for (const { m, names, hit, assumed } of list) {
        const r = results.get(m.id);
        if (replaced.get(m)?.status === 'duplicate') continue;
        if (!names.length) {
          Object.assign(r, { status: 'from_empty', severity: 'error', message: `原訂 ${slotOf(m.from)} 課表上沒有課` });
          problems.push({ id: m.id, row: info.get(m.id)?.mv.row, at: slotOf(m.from), why: '原訂節次沒有課', cause: 'empty' });
          continue;
        }
        const shown = (hit ?? names[0]);
        r.timetableSubject = shown.subject;
        r.timetableTeacher = shown.teacher ?? '';
        if (assumed) r.versionAssumed = true;
        if (forced) r.previousVersion = true;
        const already = confirmedBefore.has(`${m.subject ?? ''}|${content(m)}`);
        if (hit || already) {
          Object.assign(r, { status: 'ok', accepted: true, message: `「${m.subject ?? ''}」＝課表「${shown.subject}」${assumed ? '（用最早課表版本推定）' : ''}${forced ? '（用前一版課表比對）' : ''}` });
        } else if (assumed && earliest) {
          // 早於最早版本的日期用最早版本推定；推定的科目對不上，多半是開學時的課表和那一版不同（課表版本問題，不是單據寫錯）
          const since = `${Number(earliest.startDate.slice(5, 7))}/${Number(earliest.startDate.slice(8, 10))}`;
          Object.assign(r, { status: 'mismatch', severity: 'error', cause: 'version', message: `${slotOf(m.from)} 早於最早的課表版本（${since} 起），用那一版推定是「${shown.subject}」、單據寫「${m.subject}」：這張單和那一天的課表可能不是同一版，請確認` });
          problems.push({ id: m.id, row: info.get(m.id)?.mv.row, at: slotOf(m.from), why: `早於最早課表版本（${since} 起），推定的「${shown.subject}」和單據的「${m.subject}」不同`, cause: 'version' });
        } else {
          Object.assign(r, { status: 'mismatch', severity: 'error', cause: 'subject', message: `${slotOf(m.from)} 課表是「${shown.subject}」，單據寫「${m.subject}」；按確認後整張一起套用，把「${shown.subject}」移到 ${slotOf(m.to)}` });
          if ((options.learned ?? []).some((a) => a.classKey === ck && a.hint === m.subject && a.subject === shown.subject)) r.suggested = true;
          problems.push({ id: m.id, row: info.get(m.id)?.mv.row, at: slotOf(m.from), why: `課表是「${shown.subject}」、單據寫「${m.subject}」`, cause: 'subject' });
        }
        if (counted(m.from.period) !== counted(m.to.period)) {
          r.crossWarning = `原訂第${periodKey(m.from.period)}節 → 改訂第${periodKey(m.to.period)}節：${counted(m.from.period) ? '計入的節次移到不計入的時段（如課後輔導）' : '不計入的時段（如課後輔導）移進第1～7節'}，請確認`;
          r.severity ??= 'warning';
        }
      }
      // 兩科剛好對調：多半是課表版本不同（規則 16）
      const bad = list.filter(({ m, hit }) => results.get(m.id).status === 'mismatch' && !hit);
      if (bad.length === 2 && subjectMatches(bad[0].m.subject, results.get(bad[1].m.id).timetableSubject) && subjectMatches(bad[1].m.subject, results.get(bad[0].m.id).timetableSubject)) {
        // 只有那一天之前還有別版課表，才提示「改用前一版比對」；沒有前一版時照科目不符處理（多半是單據寫錯）
        const hasPrevious = forced || bad.every(({ m }) => { const own = covering(versions, m.from.date); return own && previousOf(versions, own); });
        if (hasPrevious) for (const { m } of bad) Object.assign(results.get(m.id), { versionHint: true, cause: 'version', message: `${slotOf(m.from)} → ${slotOf(m.to)}：這張單和那一天的課表可能不是同一版，請確認套用的課表版本` });
      }
      // 整張層級的暫緩原因
      for (const m of mine) {
        const src = info.get(m.id)?.mv;
        const r = results.get(m.id);
        if (src?.struck) problems.push({ row: src.row, why: '原始檔這一列有刪除線（可能已作廢）', cause: 'other', id: m.id, file: true });
        if (src?.classGuess) problems.push({ row: src.row, why: `班級欄寫「${src.classGuess}」，認不出是哪一班，先依表尾署名當成 ${src.className}`, cause: 'other', id: m.id, file: true });
        // 取消單不調課，換課湊不成對也沒關係
        if (src?.unclosed && !r.notice) problems.push({ row: src.row, why: '和同一張單其他列的換課對不上', cause: 'other', id: m.id, file: true });
        if (src?.maybeCancelled) problems.push({ row: src.row, why: `可能已取消（${src.maybeCancelled}）`, cause: 'pair', id: m.id, file: true });
        // 單上寫了取消：預覽可以直接選「照單取消」（#487）
        if (src?.maybeCancelled) for (const x of mine) results.get(x.id).saysCancel = 'maybe';
        // 可能作廢的列（已取消、刪除線）本來就要確認時（科目不符等），也要寫出這個原因，而且不能預設勾選（#311）
        const own = (src?.maybeCancelled || src?.struck) && problems.find((p) => p.id === m.id && (p.why.startsWith('可能已取消') || p.why.includes('刪除線')));
        if (own && r.status === 'mismatch' && !r.hold) {
          delete r.suggested;
          Object.assign(r, { hold: true, cause: own.cause, ...(src?.struck ? { struck: true } : {}), message: `〔${slotOf(m.from)} → ${slotOf(m.to)}〕待確認：${own.why}，勾選才套用；另外：${r.message}` });
        }
        if (problems.some((p) => p.id === m.id) && r.status === 'ok') {
          const p = problems.find((x) => x.id === m.id);
          Object.assign(r, { status: 'mismatch', severity: 'error', accepted: false, hold: true, cause: p.cause, ...(src?.struck ? { struck: true } : {}), message: `〔${slotOf(m.from)} → ${slotOf(m.to)}〕待確認：${p.why}，勾選才套用` });
        }
      }
      // 已被取消單取消的列本來就不調課：對不上也不必問，也不擋同一張的其他列
      const gone = new Set(mine.filter((m) => paired.replaced.get(m)?.status === 'withdrawn').map((m) => m.id));
      for (const id of gone) {
        const r = results.get(id);
        if (r.status === 'ok') continue;
        delete r.cause; delete r.suggested; delete r.hold;
        Object.assign(r, { status: 'ok', accepted: true, severity: null, message: '' });
      }
      for (let i = problems.length - 1; i >= 0; i--) if (gone.has(problems[i].id)) problems.splice(i, 1);
      // 這些原因只有讀原始檔才知道：整張記下來，之後開檔重新核對不可自動放行
      if (problems.some((p) => p.file)) for (const m of mine) results.get(m.id).fileHold = true;
      // 規則 2：任一列待確認，整張一起暫緩
      if (problems.length) {
        const first = problems[0];
        for (const m of mine) {
          const r = results.get(m.id);
          r.sheetHeld = true;
          r.cause ??= first.cause;
          if (r.status === 'ok' && !r.notice && !m.slipOff) Object.assign(r, { status: 'mismatch', severity: 'error', accepted: false, hold: true, message: `整張待確認（${slotOf(m.from)} → ${slotOf(m.to)}）：第 ${first.row ?? '?'} 列${first.at ? ` ${first.at}` : ''}${first.why}` });
        }
      } else accepted.push(...mine);
      possible.push(...mine.filter((m) => results.get(m.id).status !== 'from_empty'));
    }

    // 被取消單取消的原單（不論哪一張先匯入）：存進去，但不調課
    for (const m of rows) {
      const r = results.get(m.id);
      if (r.status === 'ok' && paired.replaced.get(m)?.status === 'withdrawn') Object.assign(r, { withdrawn: true, message: '已有取消單：這幾筆不調課' });
    }

    // 規則 4：同節多課只看全部套用後的結果
    const replaced = resolveMoves(inImportOrder(possible));
    const final = buildActualSchedule({ semester, timetableVersions: versions, moves: possible.filter((m) => !replaced.has(m)), dayMarks });
    for (const a of final.anomalies.filter((x) => x.code === 'move_target_conflict')) {
      for (const id of a.relatedIds ?? []) {
        const r = byId.has(id) && results.get(id);
        if (r) { r.targetWarning = a.message; r.severity ??= 'warning'; }
      }
    }
  }

  const list = [...results.values()];
  const by = (s) => list.filter((r) => r.status === s).length;
  return {
    results: list,
    pairs,
    stats: {
      total: list.length, ok: by('ok'), mismatch: by('mismatch'), fromEmpty: by('from_empty'), cancelled: by('cancelled'),
      other: list.filter((r) => !['ok', 'mismatch', 'from_empty', 'cancelled'].includes(r.status)).length,
      targetWarnings: list.filter((r) => r.targetWarning).length,
      crossWarnings: list.filter((r) => r.crossWarning).length,
    },
  };
}

/**
 * 一次核對多個檔：所有的單合在一起照發單日排序（跨檔的連鎖調課、更改單才接得起來），結果再依檔案拆開。
 * @returns {Array<ReturnType<typeof checkMovesAgainstTimetable>>} 和 previews 同順序
 */
export function checkMoveFiles(previews, versionsByClass, semester, context = {}, options = {}) {
  const sheets = previews.flatMap((p, i) => p.sheets.map((s) => ({ ...s, file: i, id: `${i}:${s.id}`, moves: s.moves.map((m) => ({ ...m, id: `${i}:${m.id}` })) })));
  const usePrevious = (options.previousVersion ?? []).flatMap((id) => previews.map((_, i) => `${i}:${id}`));
  const all = checkMovesAgainstTimetable({ sheets }, versionsByClass, semester, context, { ...options, previousVersion: usePrevious });
  const fileOf = (id) => Number(/^(\d+):/.exec(id)?.[1] ?? 0);
  return previews.map((_, i) => ({
    results: all.results.filter((r) => fileOf(r.moveId) === i).map((r) => ({ ...r, moveId: bare(r.moveId), sheetId: bare(r.sheetId) })),
    pairs: all.pairs.filter((p) => fileOf(p.sheetId) === i && /^\d+:/.test(p.sheetId)).map((p) => ({
      ...p, sheetId: bare(p.sheetId),
      newRows: p.newRows.map((m) => ({ ...m, id: bare(m.id), sheetId: bare(m.sheetId) })),
      oldRows: p.oldRows.map((m) => ({ ...m, id: bare(m.id), sheetId: bare(m.sheetId) })),
      stopped: p.stopped.map(bare), applied: p.applied.map(bare),
    })),
  }));
}

/**
 * 臨時課表逐格對照當天課表：相同的格子不動；不同的列為待確認並說明（臨時課表沒寫原本那節的課改到哪裡，不能自動套用）。
 * @param {Array<{ lessons: object[], title, parityNote }>} temps parseMovesBlocks 的 temps
 * @param {(className: string) => string|null} keyOf 班名 → classKey
 * @returns {Array<{ className, classKey, date, period, subject, timetableSubject, same: boolean, message }>}
 */
export function compareTempLessons(temps, versionsByClass, semester, keyOf) {
  const weekOneMonday = semester.weekOneMonday ?? mondayOf(semester.startDate);
  const out = [];
  const day = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}（週${'一二三四五六日'[weekdayOf(d) - 1]}）`;
  for (const t of temps ?? []) {
    for (const l of t.lessons) {
      const ck = keyOf(l.className);
      const versions = ck ? versionsByClass[ck] : null;
      const v = versions && (covering(versions, l.date) ?? earliestOf(versions));
      const cell = v ? cellAt(v, l.date, l.period, weekOneMonday, new Map()) : null;
      const names = cell ? (cell.group ? cell.group.map((g) => g.subject) : [cell.subject]) : [];
      const same = !!l.subject && names.some((n) => subjectMatches(l.subject, n) || subjectMatches(n, l.subject));
      const where = `${l.className} ${day(l.date)} 第${l.period}節`;
      const message = !versions ? `${where}：沒有這班的課表，臨時課表這格無法對照`
        : same ? `${where}：和課表相同（${names.join('、')}）`
        : `${where}：臨時課表該節改上「${l.subject ?? '?'}」，課表原本是「${names.join('、') || '沒有課'}」，原本的課沒寫去向，待確認${t.parityNote ? '（單據有單雙週註記，請對照原檔）' : ''}`;
      out.push({ className: l.className, classKey: ck, date: l.date, period: l.period, subject: l.subject, timetableSubject: names.join('、') || null, same, message, title: t.title });
    }
  }
  return out;
}
