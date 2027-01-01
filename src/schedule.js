// 實際課表還原：課表版本 → 單雙週 → 補課日 → 調課（逐筆）
import { weekdayOf, eachDay, weekIndex, mondayOf, isValidDate } from './date.js';
import { toHalfWidth } from './import/common.js';
import { pairSheets, groupSheets, orderDateOf, issuedDateOf, rowCancelled } from './slips.js';

export { issuedDateOf };

/** 節次鍵：全形轉半形並去空白（'１'、' 1 ' 都是 '1'），避免手動編輯的存檔或貼上值靜默對不到課表 */
export function periodKey(p) {
  return toHalfWidth(String(p)).trim();
}

/** 節次排序值：數字節次依數字，其餘（課後輔導等）排在後面 */
export function periodOrder(p) {
  const k = periodKey(p);
  return /^\d+$/.test(k) ? Number(k) : 1000;
}

export function compareSlotPos(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const d = periodOrder(a.period) - periodOrder(b.period);
  if (d !== 0) return d;
  const ka = periodKey(a.period);
  const kb = periodKey(b.period);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/**
 * 科目簡稱比對：簡稱的每個字依序出現在全名中即視為相符（數→數學、公→公民與社會）。
 */
export function abbreviationMatches(hint, fullName) {
  if (!hint) return true;
  const h = String(hint).replace(/\s/g, '');
  const f = String(fullName ?? '');
  if (h === f) return true;
  let i = 0;
  for (const ch of f) if (ch === h[i]) i++;
  return i === h.length;
}

/** 單據上常見、縮寫比對認不出的寫法 */
export const BUILTIN_ALIASES = Object.freeze([{ hint: '靈', subject: '靈智教育' }, { hint: '數彈', subject: '數學' }, { hint: '英作', subject: '英文作文' }]);
/** 同音、近形的錯字先改成同一個字（曆／歷） */
const sameGlyph = (s) => String(s ?? '').replace(/\s/g, '').replace(/曆/g, '歷');

/** 單據科目和課表科目算不算同一科：縮寫比對（含曆／歷）→ 內建別名 */
export function subjectMatches(hint, fullName) {
  if (!hint) return true;
  const h = sameGlyph(hint);
  const f = sameGlyph(fullName);
  if (abbreviationMatches(h, f)) return true;
  return BUILTIN_ALIASES.some((a) => sameGlyph(a.hint) === h && sameGlyph(a.subject) === f);
}

function isEmptyEntry(e) {
  return !e || !e.subject || String(e.subject).trim() === '';
}

/** 解析單一課表格，回傳 {subject, teacher, parity} 或 null */
function resolveCell(cell, parity) {
  if (!cell) return null;
  if (cell.odd !== undefined || cell.even !== undefined) {
    const e = parity === 'odd' ? cell.odd : cell.even;
    return isEmptyEntry(e) ? null : { subject: String(e.subject).trim(), teacher: e.teacher ?? '', parity };
  }
  return isEmptyEntry(cell) ? null : { subject: String(cell.subject).trim(), teacher: cell.teacher ?? '', parity: null };
}

/**
 * 建立整學期實際課表。
 * @returns {{ days: Map<string, Map<string, Slot>>, info: Map<string, DayInfo>, moveLog: object[], anomalies: object[] }}
 *   Slot = { date, period, subject, teacher, origin:'timetable'|'move', versionId, parity, move?, displaced? }
 */
export function buildActualSchedule(input) {
  const { semester } = input;
  const versions = input.timetableVersions ?? [];
  const anomalies = [];
  const weekOneMonday = semester.weekOneMonday ?? mondayOf(semester.startDate);

  // 版本重疊檢查
  for (let i = 0; i < versions.length; i++) {
    for (let j = i + 1; j < versions.length; j++) {
      const a = versions[i];
      const b = versions[j];
      if (a.startDate <= b.endDate && b.startDate <= a.endDate) {
        anomalies.push({
          code: 'timetable_version_overlap', severity: 'error',
          message: `課表版本「${a.label ?? a.id}」與「${b.label ?? b.id}」日期重疊`,
          versionIds: [a.id, b.id],
        });
      }
    }
  }

  // 補課日（週六上某天的課）
  const makeup = new Map();
  for (const m of input.dayMarks ?? []) {
    if (m.type !== 'makeup') continue;
    if (!isValidDate(m.date ?? '')) {
      anomalies.push({ code: 'mark_invalid_date', severity: 'error', message: `補課日日期錯誤：${m.date}` });
      continue;
    }
    const f = Number(m.followWeekday);
    if (makeup.has(m.date) && Number(makeup.get(m.date).followWeekday) !== f) {
      anomalies.push({ code: 'makeup_conflict', severity: 'error', date: m.date, message: `補課日 ${m.date} 有兩筆標記，指定上不同星期幾的課，請到「學期與行事曆」刪掉錯的那筆` });
    }
    makeup.set(m.date, m);
    if (!Number.isInteger(f) || f < 1 || f > 5) {
      anomalies.push({ code: 'makeup_invalid_follow', severity: 'error', date: m.date, message: `補課日 ${m.date} 沒有指定要上星期幾（週一～週五）的課，該日不會有課，請到「學期與行事曆」補上` });
    }
  }

  const versionFor = (date) => {
    let best = null;
    for (const v of versions) {
      if (v.startDate <= date && date <= v.endDate) {
        if (!best || v.startDate > best.startDate) best = v; // 重疊時取較晚開始者（已另報異常）
      }
    }
    return best;
  };

  const info = new Map();
  const baseCache = new Map();

  /** 某日依課表（未調課）的各節 */
  function baseDay(date) {
    if (baseCache.has(date)) return baseCache.get(date);
    const result = new Map();
    let dayInfo = { date, schoolDay: false, weekday: weekdayOf(date), followWeekday: null, versionId: null, week: null, parity: null };
    const inSemester = semester.startDate <= date && date <= semester.endDate;
    if (inSemester) {
      let wd = dayInfo.weekday;
      if (makeup.has(date)) wd = Number(makeup.get(date).followWeekday);
      if (wd >= 1 && wd <= 5) {
        const week = weekIndex(date, weekOneMonday);
        const parity = week % 2 === 0 ? 'even' : 'odd';
        const v = versionFor(date);
        dayInfo = { ...dayInfo, schoolDay: true, followWeekday: wd, versionId: v?.id ?? null, week, parity };
        if (v) {
          const row = v.cells?.[wd] ?? v.cells?.[String(wd)] ?? {};
          for (const [p, cell] of Object.entries(row)) {
            const r = resolveCell(cell, parity);
            if (r) {
              const pk = periodKey(p);
              result.set(pk, { date, period: pk, subject: r.subject, teacher: r.teacher, parity: r.parity, origin: 'timetable', versionId: v.id });
            }
          }
        }
      }
    }
    info.set(date, dayInfo);
    baseCache.set(date, result);
    return result;
  }

  // 1) 逐日建立基礎課表
  const days = new Map();
  let gapRun = null;   // 連續缺課表的第一個上課日（中間有課表涵蓋的上課日就重新起算），畫面上併成日期區間
  for (const date of eachDay(semester.startDate, semester.endDate)) {
    const base = baseDay(date);
    days.set(date, new Map(base));
    const di = info.get(date);
    if (di.schoolDay && !di.versionId) {
      gapRun ??= date;
      anomalies.push({ code: 'no_timetable_version', severity: 'error', date, run: gapRun, message: `${date} 是上課日，但沒有任何課表版本涵蓋` });
    } else if (di.schoolDay) gapRun = null;
  }

  // 2) 調課：依「發單日 → 張次」一張一張套用（2026-12-27 通案規則 1）。
  //    同一張單是一條換課鏈：先全部「移出」，再全部「移入」，互換不受列順序影響。
  //    後面的單用「已經調整過」的課表找科目。同節多課只在全部套用完之後檢查（規則 4）。
  //    更改／取消單先找到原單、停掉被取代的列（規則 3，見 slips.js）。沒有日期的（手動登記）排最後。
  const moveLog = [];
  const candidates = [];
  const replaced = resolveMoves(input.moves);
  // 標示更改／取消、卻找不到原單：照常套用，列出來請使用者確認
  for (const s of pairSheets(input.moves).orphans) {
    const m = s.rows[0];
    if (s.rows.some((x) => x.confirmed)) continue;
    anomalies.push({ code: 'move_correction_no_original', severity: 'warning', moveId: m.id, date: m.from?.date, message: `${moveName(m)}：標示${s.kind === 'cancel' ? '取消' : '更改'}但找不到原單，已照常套用` });
  }
  (input.moves ?? []).forEach((mv, index) => {
    // 待確認的不套用也不列紀錄；只有「扣下待確認」的會傳進來（上面 resolveMoves 要靠它們擋住舊單）
    if (mv.pending) return;
    const entry = { ...mv, status: 'applied', resolvedSubject: null, resolvedTeacher: null };
    moveLog.push(entry);
    const r = replaced.get(mv);
    if (r) {
      entry.status = r.status;
      entry.replacedBy = { id: r.by.id, sheetId: r.by.sheetId, to: r.by.to, issuedDate: issuedDateOf(r.by), cancelled: !!r.by.cancelled, ...(r.byImport ? { byImport: true } : {}) };
      return;
    }
    // 後發的單自動取代先前不一致的調課（2026-12-28 第 9 項，見 autoSupersede）：不計算，紀錄保留、可恢復
    if (mv.autoReplacedBy) { entry.status = 'superseded'; entry.auto = true; entry.replacedBy = mv.autoReplacedBy; return; }
    if (mv.cancelled) { entry.status = 'cancelled'; return; }
    const bad = [mv.from?.date, mv.to?.date].filter((d) => !isValidDate(d ?? ''));
    if (bad.length || mv.from?.period == null || mv.to?.period == null) {
      entry.status = 'invalid';
      anomalies.push({ code: 'move_invalid', severity: 'error', moveId: mv.id, message: `${moveName(mv)}：日期或節次不完整` });
      return;
    }
    const inSem = (d) => semester.startDate <= d && d <= semester.endDate;
    if (!inSem(mv.from.date) || !inSem(mv.to.date)) {
      entry.status = 'outside_semester';
      anomalies.push({ code: 'move_outside_semester', severity: 'error', moveId: mv.id, message: `${moveName(mv)}：日期不在學期內，未套用` });
      return;
    }
    candidates.push({ mv, entry, index, fromP: periodKey(mv.from.period), toP: periodKey(mv.to.period), day: orderDateOf(mv) ?? '\uffff' });
  });
  const byMove = new Map(candidates.map((c) => [c.mv, c]));
  const sheets = groupSheets(candidates.map((c) => c.mv));

  // 每一節目前的「佔用者」清單：一般只有一個；兩科同時在一節時有多個，最後才報同節多課
  const occ = new Map();
  // 早於最早課表版本的日期（學期內）：調課的科目用最早那一版推定（規則 18），節數統計不因此改變
  const earliest = versions.reduce((a, v) => (!a || v.startDate < a.startDate ? v : a), null);
  const assumedAt = (date, p) => {
    const di = info.get(date);
    if (!di?.schoolDay || di.versionId || !earliest || date >= earliest.startDate) return null;
    const wd = di.followWeekday;
    const r = resolveCell((earliest.cells?.[wd] ?? earliest.cells?.[String(wd)])?.[p], di.parity);
    return r ? { date, period: p, subject: r.subject, teacher: r.teacher, parity: r.parity, origin: 'timetable', versionId: earliest.id } : null;
  };
  const occAt = (date, p) => {
    const k = `${date}#${p}`;
    if (!occ.has(k)) {
      let cur = days.get(date)?.get(p);
      if (!cur) {
        cur = assumedAt(date, p);
        if (cur && !anomalies.some((a) => a.code === 'timetable_version_assumed')) anomalies.push({ code: 'timetable_version_assumed', severity: 'warning', date, message: `${date} 早於最早的課表版本，調課的科目用最早版本推定` });
      }
      occ.set(k, cur ? [cur] : []);
    }
    return occ.get(k);
  };
  /** 從某節取出要調走的那一科：只有一科就是它；多科時取單據科目相符者，否則取最後調入者 */
  const takeFrom = (list, hint) => {
    if (!list.length) return null;
    let i = list.length - 1;
    if (list.length > 1 && hint) {
      let j = list.findIndex((x) => x.subject === hint);
      if (j < 0) j = list.findIndex((x) => subjectMatches(hint, x.subject));
      if (j >= 0) i = j;
    }
    return list.splice(i, 1)[0];
  };
  /** 課表上名稱符合這個簡稱的科目 */
  const subjectsLike = (hint) => {
    const all = new Set();
    for (const v of versions) for (const row of Object.values(v.cells ?? {})) for (const cell of Object.values(row ?? {})) {
      for (const e of [cell, cell?.odd, cell?.even]) if (!isEmptyEntry(e)) all.add(String(e.subject).trim());
    }
    return [...all].filter((s) => subjectMatches(hint, s));
  };
  // 同一天發的單把同一節移出兩次（中間沒有課調進來）＝單據互相矛盾
  let fromSeen = new Map();
  let seenDay = null;
  for (const sheet of sheets) {
    const group = sheet.rows.map((m) => byMove.get(m)).sort((a, b) => a.index - b.index);
    if (group[0].day !== seenDay) { fromSeen = new Map(); seenDay = group[0].day; }
    const active = [];
    // 移出（依目前課表找科目）
    const take = (a) => {
      const { mv, entry, fromP } = a;
      const k = `${mv.from.date}#${fromP}`;
      if (fromSeen.has(k)) {
        anomalies.push({
          code: 'move_duplicate_from', severity: 'error', moveIds: [fromSeen.get(k), mv.id], date: mv.from.date, period: fromP,
          message: `${mv.from.date} 第${fromP}節 被兩筆調課移出`,
        });
      } else fromSeen.set(k, mv.id);
      const src = takeFrom(occAt(mv.from.date, fromP), mv.subject);
      if (!src) {
        entry.status = 'from_empty';
        anomalies.push({
          code: 'move_from_empty', severity: 'error', moveId: mv.id, date: mv.from.date, period: fromP,
          message: `${moveName(mv)}：原訂 ${mv.from.date} 第${fromP}節 課表上沒有課（或已被別的調課移走），未套用`,
        });
        return;
      }
      entry.resolvedSubject = src.subject;
      entry.resolvedTeacher = src.teacher;
      if (src.origin === 'move' && src.move) entry.chainedFrom = src.move.id;
      if (mv.subject && !subjectMatches(mv.subject, src.subject)) {
        // 匯入的單沒經使用者確認就搬到別的科目：可能算錯，相關科目先暫停判定；使用者確認過或手動登記的只提醒
        const trusted = mv.confirmed || !issuedDateOf(mv);
        entry.mismatch = !trusted;
        const named = subjectsLike(mv.subject);
        anomalies.push({
          code: 'move_subject_mismatch', severity: trusted ? 'warning' : 'error', moveId: mv.id, date: mv.from.date, period: fromP,
          ...(!trusted && named.length ? { subjects: [...new Set([src.subject, ...named])] } : {}),
          ...(mv.confirmed ? { acked: true } : {}),   // 使用者按過確認：留在證據紀錄，不再列入待人工確認
          message: `${moveName(mv)}：單據科目「${mv.subject}」與課表「${src.subject}」不符（${mv.confirmed ? '你已確認，依日期節次套用' : `已依日期節次套用，${trusted ? '請確認' : '請到「調課單」的調課紀錄按「確認套用」或取消這筆'}`}）`,
        });
      }
      if (!info.get(mv.to.date)?.schoolDay) {
        anomalies.push({
          code: 'move_to_non_school_day', severity: 'warning', moveId: mv.id, date: mv.to.date,
          message: `${moveName(mv)}：改訂日期 ${mv.to.date} 不是上課日`,
        });
      }
      active.push({ ...a, src });
    };
    // 同一張單裡「調進來又調走」的列，等移入之後再取
    const later = [];
    for (const a of group) {
      if (occAt(a.mv.from.date, a.fromP).length || !group.some((b) => b !== a && b.mv.to.date === a.mv.from.date && b.toP === a.fromP)) take(a);
      else later.push(a);
    }
    // 移入
    const put = ({ mv, src, fromP, toP }) => {
      fromSeen.delete(`${mv.to.date}#${toP}`);
      occAt(mv.to.date, toP).push({
        date: mv.to.date, period: toP, subject: src.subject, teacher: src.teacher, parity: src.parity,
        origin: 'move', versionId: src.versionId,
        move: { id: mv.id, fromDate: mv.from.date, fromPeriod: fromP, ...(src.origin === 'move' && src.move ? { prev: src.move } : {}) },
      });
    };
    active.splice(0).forEach(put);
    for (const a of later) { take(a); active.splice(0).forEach(put); }
  }
  // 寫回課表；一節有兩科以上＝同節多課（暫以最後調入的計算）
  for (const [k, list] of occ) {
    // 影響區間判定要試「這一節算另一科」（src/uncertainty.js）
    const want = input.slotPrefer?.[k];
    if (want && list.length > 1) { const i = list.findIndex((x) => x.subject === want); if (i >= 0) list.push(...list.splice(i, 1)); }
    const [date, p] = [k.slice(0, k.indexOf('#')), k.slice(k.indexOf('#') + 1)];
    const day = days.get(date);
    if (!list.length) { day.delete(p); continue; }
    const top = list.at(-1);
    const slot = { ...top, date, period: p };
    delete slot.displaced;
    if (list.length > 1) {
      const others = list.slice(0, -1);
      const why = others.some((o) => o.origin === 'move') ? '兩筆調課移入同一節' : '改訂節次原本有課且未被調走';
      anomalies.push({
        code: 'move_target_conflict', severity: 'error', moveId: top.move?.id ?? null, date, period: p,
        subjects: [...others.map((o) => o.subject), top.subject],
        relatedIds: [...others.map((o) => o.move?.id), top.move?.id].filter(Boolean),   // 撞在一起的每一筆調課
        message: `同節多課：${date} 第${p}節 同時有${[...others, top].map((o) => `「${o.subject}」`).join('與')}（${why}）。暫以調入的「${top.subject}」計算，請確認`,
      });
      slot.displaced = others.map((o) => ({ subject: o.subject, teacher: o.teacher, origin: o.origin, move: o.move }));
    }
    day.set(p, slot);
  }

  return { days, info, moveLog, anomalies, weekOneMonday, baseDay };
}

/** 畫面上的單號：「10/8 發第1張」，不露出內部代號（高一甲#1@2026-10-08）；說法同缺課明細表 */
export function sheetLabel(m) {
  const id = String(m.sheetId ?? '').replace(/@.*$/, '');
  if (id === '人工') return '手動登記';
  const hit = /#(師?)(\d+)$/.exec(id);
  const no = hit ? hit[2] : id;
  const d = issuedDateOf(m);
  const day = d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} 發` : '';
  return `${day}${no ? `第${no}張` : ''}${hit?.[1] ? '（教師聯）' : ''}`;
}

/** 訊息裡指稱一筆調課 */
export function moveName(m) {
  const label = sheetLabel(m);
  return label === '手動登記' ? '手動登記的調課' : label ? `${label}調課單` : '調課';
}

/**
 * 「誰是後匯入的」（使用者 2026-12-30）：importSeq（舊存檔沒有，當 0）→ 清單位置。
 * 原訂、改訂、發單日、單上印的張次（slipNo）都相同的算同一次陳述，先後看第一次匯入的，所以重新匯入舊的那批不會蓋掉之後的變動；
 * 使用者確認「改回」的那批（restated，見 app/school.js）是新的陳述，自己算先後。
 * @returns {(a: object, b: object) => boolean} a 是否比 b 後匯入
 */
function importOrder(moves) {
  const stamp = new Map((moves ?? []).map((m, i) => [m, [m.importSeq ?? 0, i]]));
  const stampDiff = (a, b) => a[0] - b[0] || a[1] - b[1];
  const arrangement = (m) => `${m.from?.date}#${periodKey(m.from?.period)}>${rowCancelled(m) ? 'cancel' : `${m.to?.date}#${periodKey(m.to?.period)}`}|${issuedDateOf(m) ?? ''}|${m.restated ?? ''}|${m.slipNo ?? ''}`;
  const first = new Map();
  for (const m of moves ?? []) {
    const k = arrangement(m);
    if (!first.has(k) || stampDiff(stamp.get(m), first.get(k)) < 0) first.set(k, stamp.get(m));
  }
  return (a, b) => stampDiff(first.get(arrangement(a)), first.get(arrangement(b))) > 0;
}

/**
 * 幾次陳述裡哪一次說了算：有發單日的比日期（同一天比匯入先後），再和沒寫發單日的比匯入先後。
 * 兩段分開比是因為「有沒有寫日期」混在一起時比較不具傳遞性。
 */
function latestStatement(rows, later) {
  let dated = null;
  for (const m of rows) {
    const d = issuedDateOf(m);
    if (d && (!dated || d > issuedDateOf(dated) || (d === issuedDateOf(dated) && later(m, dated)))) dated = m;
  }
  let top = dated;
  for (const m of rows) if (!issuedDateOf(m) && (!top || later(m, top))) top = m;
  return { dated, top };
}

/** 哪一張單的哪一次匯入（paper＝最近一次出現在匯入裡的序號）；同一張單自己的兩列分不出先後 */
const paperKey = (m) => (m.sheetId ? `${m.source ?? ''}|${m.sheetId}|${m.className ?? ''}|${m.paper ?? m.importSeq ?? ''}` : m);

/** 本身不套用、但仍占住它取代過的舊列：扣下待確認、整張不套用 */
const unapplied = (m) => !!(m.held || m.voided);

/**
 * 同一原訂節次出現多筆調課時決定哪一筆有效（使用者 2026-12-14、2026-12-30 裁示）：
 * - 改訂時段（與是否取消）完全相同 → 只算一次（留發單日最晚的那筆）。
 * - 內容不同 → 發單日較晚者覆蓋較早者。
 * - 發單日同一天、或有一邊沒寫 → 以後匯入者為準（byImport）。匯入先後看 importSeq（匯入時記下），再看清單位置；
 *   內容與發單日都相同的算同一筆，先後看第一次匯入的，所以重新匯入舊的那批不會蓋掉之後的變動。
 *   仍不處理、照舊報「被兩筆調課移出」的：同一張單自己衝突、手動登記、同一天另一張單先把別科調進這一節而科目分不出來。
 * 中間若有別的單把課調進這一節，之後的單可能是兩種意思，用單據科目分辨（2026-12-22，真實調課單複查）：
 * - 科目和「之前從這一節調走的那一科」相同 → 學校重發（單據註記「更改」），從原課表重新寫起，算覆蓋。
 * - 其他（含單據沒寫科目）→ 在調「調進來的那一科」，不算覆蓋（分開比較）。
 * 使用者手動取消的不參與比較。
 * 扣下待確認（held）、「整張不套用」（voided）的列本身不套用，但仍參與比較：它取代過的舊列不能因此復活（Issue #289）。
 * 撞節被取代（autoReplacedBy）的列不參與；因此復活的舊列由 halfReplaced 列待確認。
 * 更改／取消單（2026-12-27 規則 3）先依 slips.js 找原單停掉，剩下的列才照上面的規則比。
 * @returns {Map<object, {status:'superseded'|'duplicate'|'corrected'|'withdrawn'|'notice', by:object}>} 不再生效的調課
 */
export function resolveMoves(moves) {
  const out = new Map(pairSheets(moves).replaced);
  const bySlot = new Map();
  for (const m of moves ?? []) {
    if (out.has(m) || (m.pending && !m.held) || (m.cancelled && !rowCancelled(m) && !m.voided)) continue;
    if (!isValidDate(m.from?.date ?? '') || !isValidDate(m.to?.date ?? '') || m.from.period == null || m.to.period == null) continue;
    const k = `${m.from.date}#${periodKey(m.from.period)}`;
    if (!bySlot.has(k)) bySlot.set(k, []);
    bySlot.get(k).push(m);
  }
  const later = importOrder(moves);
  // 調入某節的單（依發單日）：之後再從這一節調出的單，可能是調「調進來的那一科」（報告問題 4），也可能是重發
  const incoming = new Map();
  for (const m of moves ?? []) {
    if (out.has(m) || m.pending || m.cancelled) continue;
    if (!isValidDate(m.to?.date ?? '') || m.to.period == null) continue;
    const k = `${m.to.date}#${periodKey(m.to.period)}`;
    if (!incoming.has(k)) incoming.set(k, []);
    incoming.get(k).push(m);
  }
  const alike = (a, b) => abbreviationMatches(a, b) || abbreviationMatches(b, a);
  /** 同一原訂節次的單 → 各自屬於第幾輪；同一輪的才互相比較（覆蓋或重複） */
  const epochsOf = (k, all) => {
    const epoch = new Map();
    const byDate = [...all].sort((a, b) => (issuedDateOf(a) ?? '').localeCompare(issuedDateOf(b) ?? ''));
    for (const m of byDate) {
      const d = issuedDateOf(m);
      const before = d ? (incoming.get(k) ?? []).filter((x) => issuedDateOf(x) < d) : [];
      epoch.set(m, before.length);
      if (!before.length || !m.subject) continue;
      const gone = byDate.filter((x) => x.subject && issuedDateOf(x) && issuedDateOf(x) < d);
      const same = gone.findLast((x) => x.subject === m.subject)
        // 簡稱寫法不同（靈／靈智）：調進來的有完全相同的科目時，優先當成在調那一科
        ?? (before.some((x) => x.subject === m.subject) ? undefined : gone.findLast((x) => alike(x.subject, m.subject)));
      // 那一科在那張單或之後又有課調回這一節（換回原時段、同科兩班輪調），之後再調走的是調回來的課，不是重發最早那張
      if (same && !before.some((x) => x.subject === same.subject && issuedDateOf(x) >= issuedDateOf(same))) epoch.set(m, epoch.get(same));
    }
    return epoch;
  };
  const newer = (a, b) => (issuedDateOf(a) ?? '') > (issuedDateOf(b) ?? '');
  const lists = [];
  for (const [k, all] of bySlot) {
    const byEpoch = new Map();
    const epochs = epochsOf(k, all);
    for (const m of all) {
      const e = epochs.get(m);
      if (!byEpoch.has(e)) byEpoch.set(e, []);
      byEpoch.get(e).push(m);
    }
    for (const list of byEpoch.values()) lists.push([k, list]);
  }
  /** 同一天（或都沒寫發單日）的另一張單也把課調進這一節：後匯入的那筆可能是在調「調進來的那一科」，科目相同才算覆蓋 */
  const overrides = (k, win, lose) => {
    const came = (incoming.get(k) ?? []).filter((x) => issuedDateOf(x) === issuedDateOf(win) && paperKey(x) !== paperKey(win));
    if (!came.length) return true;
    if (!win.subject || !lose.subject) return false;
    return win.subject === lose.subject || (!came.some((x) => x.subject === win.subject) && alike(win.subject, lose.subject));
  };
  const targetOf = (m) => (rowCancelled(m) ? 'cancel' : `${m.to.date}#${periodKey(m.to.period)}`);
  for (const [k, list] of lists) {
    if (list.length < 2) continue;
    // 改訂時段相同的只算一次：代表列留發單日最晚的（同一天：使用者確認改回的那筆，其次清單裡先出現的）
    const byTarget = new Map();
    for (const m of list) (byTarget.get(targetOf(m)) ?? byTarget.set(targetOf(m), []).get(targetOf(m))).push(m);
    const rep = new Map();
    for (const [sig, rows] of byTarget) {
      // 代表列要能套用：不套用的列（扣下、作廢、被取代）只有在沒有別列時才當代表
      const usable = rows.filter((m) => !unapplied(m));
      const win = (usable.length ? usable : rows).reduce((a, b) => (newer(b, a) || (!newer(a, b) && (b.restated ?? 0) > (a.restated ?? 0)) ? b : a));
      rep.set(sig, win);
      for (const m of rows) if (m !== win) out.set(m, { status: 'duplicate', by: win });
    }
    // 哪個改訂時段說了算：看那個時段每一次陳述（含重複的列，之後又寫一次也算），不只看代表列
    const sigs = [...rep.keys()].filter((sig) => rep.get(sig).sheetId !== '人工');
    if (sigs.length < 2) continue;
    const said = (sig) => byTarget.get(sig).filter((m) => m.sheetId !== '人工');
    const { dated, top } = latestStatement(sigs.flatMap(said), later);
    const winner = rep.get(targetOf(top));
    for (const sig of sigs) {
      const m = rep.get(sig);
      if (m === winner) continue;
      const rows = said(sig);
      if (dated && rows.every((x) => issuedDateOf(x) && newer(dated, x))) { out.set(m, { status: 'superseded', by: rep.get(targetOf(dated)) }); continue; }
      const strongest = latestStatement(rows.filter((x) => !issuedDateOf(x) || !dated || !newer(dated, x)), later).top;
      if (later(top, strongest) && paperKey(top) !== paperKey(strongest) && overrides(k, top, strongest)) out.set(m, { status: 'superseded', by: winner, byImport: true });
    }
  }
  return out;
}

/**
 * 學校重發調課單只改其中一部分時，舊單剩下的列仍在套用，會和新單撞成「同節多課」。
 * 找出「取消它（們）就能解掉這一節的同節多課、又不會生出新錯誤」的舊單列，只供畫面提示，不自動取消。
 * 條件：這一列所屬的舊單，有別的列已被較晚發的單取代或重送（resolveMoves 的結果）。
 * 一次取消一列會讓別節又撞課時（舊的循環調課剩兩列），把相關的舊列一起列出。
 * @returns {Array<{ date: string, period: string, subjects: string[], moves: object[] }>}
 */
export function leftoverMoves(input) {
  const moves = input.moves ?? [];
  const replaced = resolveMoves(moves);
  const reissued = new Map();   // 舊單 sheetId → 取代它某一列的新單最晚發單日
  for (const [m, r] of replaced) {
    const d = issuedDateOf(r.by);
    if (m.sheetId && issuedDateOf(m) && d > issuedDateOf(m) && !(reissued.get(m.sheetId) > d)) reissued.set(m.sheetId, d);
  }
  if (!reissued.size) return [];
  const candidates = moves.filter((m) => !m.cancelled && !m.pending && !replaced.has(m)
    && reissued.get(m.sheetId) > issuedDateOf(m) && isValidDate(m.to?.date ?? '') && m.to.period != null);
  if (!candidates.length) return [];
  const errorsOf = (s) => s.anomalies.filter((a) => a.severity === 'error');
  const keyOf = (a) => `${a.code}|${a.date ?? ''}|${a.period ?? ''}|${a.code === 'move_target_conflict' ? '' : a.moveId ?? ''}`;
  const before = errorsOf(buildActualSchedule(input));
  const had = new Set(before.map(keyOf));
  const into = (m, a) => m.to.date === a.date && periodKey(m.to.period) === a.period;
  const out = [];
  const seen = new Set();
  for (const c of before.filter((a) => a.code === 'move_target_conflict')) {
    for (const start of candidates.filter((m) => into(m, c))) {
      const set = new Set([start]);
      for (;;) {
        const after = errorsOf(buildActualSchedule({ ...input, moves: moves.map((m) => (set.has(m) ? { ...m, cancelled: true } : m)) }));
        const fresh = after.filter((a) => !had.has(keyOf(a)));
        if (!fresh.length) {
          const sig = [...set].map((m) => m.id).sort().join();
          if (!seen.has(sig) && !after.some((a) => keyOf(a) === keyOf(c))) {
            seen.add(sig);
            out.push({ date: c.date, period: c.period, subjects: c.subjects, moves: moves.filter((m) => set.has(m)) });
          }
          break;
        }
        const next = candidates.find((m) => !set.has(m) && fresh.some((a) => a.code === 'move_target_conflict' && into(m, a)));
        if (!next) break;
        set.add(next);
      }
    }
  }
  return out;
}

/**
 * 後來的調課跟先前的不一致，就是調課有變動（使用者 2026-12-28 第 9 項通案規則）：
 * 兩張不同的單把課調進同一節（同節多課）時，用較晚的單取代較早的那一筆，不論單據有沒有註明原因。
 * - 先後（使用者 2026-12-30，Issue #273，和同一原訂節次相同的規則）：發單日晚者；同一天或沒寫發單日，後匯入的。不看張次。
 * - 被取代的舊調課不計算（回傳的複本標 cancelled、autoReplacedBy），新的那筆標 autoReplaces；原資料不動，畫面可「恢復」（keep）。
 * - 同一張單內部自己衝突（沒有先後）、牽涉手動登記，或取代後會生出新的錯誤（換課鏈斷掉）：都不自動處理，照舊列待確認。
 *   取消一筆會讓同一張舊單的其他列出錯時，把那些列一起取代（整條換課鏈一起作廢）。
 * - 一張單有的列已被較新的單取代、有的列還在套用（Issue #289）：剩下的列整張改列待確認（回傳的複本標 pending、held），
 *   不套用，也不自動決定。使用者「整張確認套用」後記 partialOk（當時已知被取代的列 id），之後又有別的列被取代才重問。
 * @returns {{ moves: object[], replaced: Array<{ loser: object, winner: object }>, held: object[] }}
 */
export function autoSupersede(input) {
  const moves = input.moves ?? [];
  // 誰取代誰、哪些單只失效一部分，都用「整張不套用」之前的原樣判斷：按了不套用不能讓別的舊單復活
  const base = moves.map((m) => { if (!m.voided) return m; const { cancelled, voided, ...rest } = m; return rest; });
  const { losers, contested } = conflictLosers({ ...input, moves: base });
  const held = halfReplaced(base, losers, contested);   // 列位置 → 造成它待確認的那些已失效列 id
  for (const i of held.keys()) if (moves[i].voided) held.delete(i);
  if (!losers.size && !held.size) return { moves, replaced: [], held: [] };
  const tag = (m) => ({ id: m.id, sheetId: m.sheetId ?? null, issuedDate: orderDateOf(m), label: sheetLabel(m) });
  const original = new Map(base.map((m, i) => [m, moves[i]]));
  const replacesOf = new Map();
  for (const [loser, winner] of losers) {
    if (!replacesOf.has(winner)) replacesOf.set(winner, []);
    replacesOf.get(winner).push(tag(loser));
  }
  const out = moves.map((m, i) => {
    const b = base[i];
    if (m.voided) return m;
    if (held.has(i)) return { ...m, pending: true, held: true, heldBecause: held.get(i), pendingReason: HELD_REASON };
    if (losers.has(b)) return { ...m, cancelled: true, autoReplacedBy: tag(losers.get(b)) };
    return replacesOf.has(b) ? { ...m, autoReplaces: replacesOf.get(b) } : m;
  });
  return { moves: out, replaced: [...losers].map(([loser, winner]) => ({ loser: original.get(loser), winner: original.get(winner) })), held: out.filter((m) => m.held) };
}

export const HELD_REASON = '這張單有些列已被較新的單取代，剩下的列是否仍照辦需確認';

/** 一列的「原訂→改訂」內容 */
const contentKey = (m) => `${m.from?.date}#${periodKey(m.from?.period)}>${m.to?.date}#${periodKey(m.to?.period)}`;

/**
 * 只失效一部分的舊單（Issue #289）：同一張單有列已失效（被較新的單覆蓋或取代，或撞節卻無法自動取代），回傳其餘的列。
 * 取代它的那一列後來也撞節失效時，舊列會復活：同樣算這張單失效、列待確認，不可無聲套回去。
 * 較新的單原樣又寫一次、而且那張單本身沒有失效列的不算在內（那是較新的單自己要這樣排）。更正單、取消單停掉的鏈是刻意的，不算失效。
 * @param {Set<object>} contested 撞節、取代不了的舊列
 * @returns {Map<number, string[]>} 列位置 → 同一張單已失效的列 id
 */
function halfReplaced(moves, losers, contested) {
  const after = moves.map((m) => (losers.has(m) ? { ...m, cancelled: true } : m));
  const status = resolveMoves(after);
  // 撞節失效的列也照樣占位時，哪些舊列本來是被取代的：現在卻活著的就是復活
  const before = resolveMoves(after.map((m, i) => (losers.has(moves[i]) ? { ...m, voided: true } : m)));
  const revived = new Set(after.flatMap((m, i) => (!m.cancelled && !status.has(m) && ['superseded', 'duplicate'].includes(before.get(m)?.status) ? [i] : [])));
  const at = new Map(after.map((m, i) => [m, i]));
  const dead = (i, seen = new Set()) => {
    if (losers.has(moves[i]) || contested.has(moves[i]) || revived.has(i)) return true;
    const r = status.get(after[i]);
    if (!r || seen.has(i)) return false;
    seen.add(i);
    if (r.status === 'superseded') return paperKey(r.by) !== paperKey(after[i]);
    // 和別的單重複的列：那一筆失效了，這列也跟著失效
    return r.status === 'duplicate' && at.has(r.by) && dead(at.get(r.by), seen);
  };
  const later = importOrder(moves);
  const said = new Map();
  for (const m of after) if (!m.pending && !m.cancelled) (said.get(contentKey(m)) ?? said.set(contentKey(m), []).get(contentKey(m))).push(m);
  const sheets = new Map();
  moves.forEach((m, i) => {
    if (!m.sheetId || m.sheetId === '人工' || m.pending) return;
    const k = paperKey(m);
    (sheets.get(k) ?? sheets.set(k, []).get(k)).push(i);
  });
  const broken = new Map();   // 單 → 已失效的列 id
  for (const [k, rows] of sheets) {
    const gone = rows.filter((i) => dead(i));
    if (gone.length) broken.set(k, gone.map((i) => moves[i].id));
  }
  const out = new Map();
  for (const [k, why] of broken) {
    for (const i of sheets.get(k)) {
      const m = after[i];
      // 重複列也要扣：另一筆扣下後，它會接手套用
      if ((status.has(m) && status.get(m).status !== 'duplicate') || m.cancelled || m.keep || rowCancelled(m) || !m.from?.date || !m.to?.date) continue;
      if (m.partialOk === true || (m.partialOk && why.every((id) => m.partialOk.includes(id)))) continue;
      const { top } = latestStatement(said.get(contentKey(m)) ?? [m], later);
      if (paperKey(top) !== k && !broken.has(paperKey(top))) continue;
      out.set(i, why);
    }
  }
  return out;
}

/** 兩張單調進同一節時，哪些舊列被取代（舊列 → 取代它的新列） */
function conflictLosers(input) {
  const moves = input.moves;
  const later = importOrder(moves);
  const byId = new Map(moves.map((m) => [m.id, m]));
  const sheetOf = (m) => (m.sheetId && m.sheetId !== '人工' ? paperKey(m) : null);
  const eligible = (m) => m && !m.keep && !m.pending && !m.cancelled && !!sheetOf(m);
  // 同一個原訂→改訂的每一次陳述（含重複匯入的列）：之後又寫一次也算那次的先後
  const content = contentKey;
  const said = new Map();
  for (const m of moves) if (!m.pending && !m.cancelled) (said.get(content(m)) ?? said.set(content(m), []).get(content(m))).push(m);
  const statements = (m) => said.get(content(m)) ?? [m];
  /** 這幾筆裡說了算的那一筆 */
  // 兩聯：同一天發的教師聯和班級通知單撞節時，以班級通知單為準（不看匯入先後；舊存檔裡已匯入的也一樣）
  const copy = (m) => String(m.sheetId ?? '').includes('#師');
  const latestOf = (all) => {
    const own = all.filter((m) => !copy(m));
    const list = own.length && all.every((m) => issuedDateOf(m) === issuedDateOf(all[0])) ? own : all;
    const { top } = latestStatement(list.flatMap(statements), later);
    return list.find((m) => statements(m).includes(top)) ?? list[0];
  };
  const losers = new Map();   // 舊調課 → 取代它的新調課
  const apply = (set) => moves.map((m) => (set.has(m) ? { ...m, cancelled: true, autoReplacedBy: {} } : m));
  let contested = new Set();   // 撞節卻取代不了（會弄出新的錯）的舊列：所屬的單改列待確認
  const errorsOf = (s) => s.anomalies.filter((a) => a.severity === 'error');
  const keyOf = (a) => `${a.code}|${a.date ?? ''}|${a.period ?? ''}|${a.code === 'move_target_conflict' ? '' : a.moveId ?? ''}`;
  for (let round = 0; round < 8; round++) {
    const sched = buildActualSchedule({ ...input, moves: apply(losers) });
    const had = new Set(errorsOf(sched).map(keyOf));
    let changed = false;
    contested = new Set();
    for (const c of sched.anomalies.filter((a) => a.code === 'move_target_conflict')) {
      const occ = [...new Set(c.relatedIds ?? [])].map((id) => byId.get(id)).filter((m) => m && !losers.has(m));
      if (occ.length < 2 || !occ.every(eligible)) continue;
      const winner = latestOf(occ);
      const older = occ.filter((m) => m !== winner && sheetOf(m) !== sheetOf(winner));
      // 撞在一起的有同一張單的兩列：沒有先後，留待確認
      if (older.length !== occ.length - 1) continue;
      // 取代後不能生出新的錯誤；會的話把同一張舊單牽連到的列一起取代，還是不行就不動
      // 舊安排在別的檔重複匯入過的列一起取代，不然重複的那列會接手占住同一節
      const set = new Set(older.flatMap((m) => statements(m).filter(eligible)));
      let ok = false;
      for (let k = 0; k < 6; k++) {
        const trial = new Set([...losers.keys(), ...set]);
        const fresh = errorsOf(buildActualSchedule({ ...input, moves: apply(trial) })).filter((a) => !had.has(keyOf(a)));
        if (!fresh.length) { ok = true; break; }
        const oldSheets = new Set([...set].map(sheetOf));
        const touched = (m) => fresh.some((a) => a.moveId === m.id || a.moveIds?.includes(m.id) || a.relatedIds?.includes(m.id)
          || (a.date === m.to?.date && a.period === periodKey(m.to?.period)) || (a.date === m.from?.date && a.period === periodKey(m.from?.period)));
        const more = moves.filter((m) => !set.has(m) && !losers.has(m) && eligible(m) && oldSheets.has(sheetOf(m)) && touched(m)
          && content(m) !== content(winner) && latestOf([m, winner]) === winner);
        if (!more.length) break;
        for (const m of more) set.add(m);
      }
      if (!ok) { for (const m of older) contested.add(m); continue; }
      for (const m of set) losers.set(m, winner);
      changed = true;
      break;   // 課表變了，重新找衝突
    }
    if (!changed) break;
  }
  return { losers, contested };
}

/** 取出某一天的實際課表（依節次排序） */
export function daySlots(schedule, date) {
  const m = schedule.days.get(date);
  if (!m) return [];
  return [...m.values()].sort(compareSlotPos);
}

