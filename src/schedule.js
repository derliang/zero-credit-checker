// 實際課表還原：課表版本 → 單雙週 → 補課日 → 調課（逐筆）
import { weekdayOf, eachDay, weekIndex, mondayOf, isValidDate } from './date.js';
import { toHalfWidth } from './import/common.js';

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

  // 2) 調課：依發單日先後一批一批疊上去（2026-12-15，報告問題 4）。
  //    同一天發的單（含兩節互換）是同一批：先全部「移出」，再全部「移入」，因此互換不受順序影響。
  //    較晚發的單用「已經調整過」的課表找科目，所以「調過的節再調一次」會對到調進來的那一科；
  //    學校重發的單（科目是這一節原本那一科）會先由 resolveMoves 取代掉舊單，仍對到原本那一科。
  //    沒有發單日的（手動登記）排在最後一批。
  const moveLog = [];
  const candidates = [];
  const replaced = resolveMoves(input.moves);
  (input.moves ?? []).forEach((mv, order) => {
    const entry = { ...mv, status: 'applied', resolvedSubject: null, resolvedTeacher: null };
    moveLog.push(entry);
    const r = replaced.get(mv);
    if (r) {
      entry.status = r.status;
      entry.replacedBy = { id: r.by.id, sheetId: r.by.sheetId, to: r.by.to, issuedDate: issuedDateOf(r.by), cancelled: !!r.by.cancelled };
      return;
    }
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
    candidates.push({ mv, entry, order, fromP: periodKey(mv.from.period), toP: periodKey(mv.to.period), batch: issuedDateOf(mv) ?? '\uffff' });
  });

  // 每一節目前的「佔用者」清單：一般只有一個；兩科同時在一節時有多個，最後才報同節多課
  const occ = new Map();
  const occAt = (date, p) => {
    const k = `${date}#${p}`;
    if (!occ.has(k)) {
      const cur = days.get(date)?.get(p);
      occ.set(k, cur ? [cur] : []);
    }
    return occ.get(k);
  };
  /** 從某節取出要調走的那一科：只有一科就是它；多科時取單據科目相符者，否則取最後調入者 */
  const takeFrom = (list, hint) => {
    if (!list.length) return null;
    let i = list.length - 1;
    if (list.length > 1 && hint) {
      const j = list.findIndex((x) => abbreviationMatches(hint, x.subject));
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
    return [...all].filter((s) => abbreviationMatches(hint, s));
  };
  const batches = [...new Set(candidates.map((c) => c.batch))].sort();
  for (const batch of batches) {
    const group = candidates.filter((c) => c.batch === batch).sort((a, b) => a.order - b.order);
    // 同一批內同一原訂節次被移出兩次
    const fromSeen = new Map();
    const active = [];
    for (const a of group) {
      const k = `${a.mv.from.date}#${a.fromP}`;
      if (fromSeen.has(k)) {
        anomalies.push({
          code: 'move_duplicate_from', severity: 'error', moveIds: [fromSeen.get(k), a.mv.id], date: a.mv.from.date, period: a.fromP,
          message: `${a.mv.from.date} 第${a.fromP}節 被兩筆調課移出`,
        });
      } else fromSeen.set(k, a.mv.id);
    }
    // 移出（依目前課表找科目）
    for (const a of group) {
      const { mv, entry, fromP } = a;
      const src = takeFrom(occAt(mv.from.date, fromP), mv.subject);
      if (!src) {
        entry.status = 'from_empty';
        anomalies.push({
          code: 'move_from_empty', severity: 'error', moveId: mv.id, date: mv.from.date, period: fromP,
          message: `${moveName(mv)}：原訂 ${mv.from.date} 第${fromP}節 課表上沒有課（或已被別的調課移走），未套用`,
        });
        continue;
      }
      entry.resolvedSubject = src.subject;
      entry.resolvedTeacher = src.teacher;
      if (src.origin === 'move' && src.move) entry.chainedFrom = src.move.id;
      if (mv.subject && !abbreviationMatches(mv.subject, src.subject)) {
        // 匯入的單沒經使用者確認就搬到別的科目：可能算錯，相關科目先暫停判定；使用者確認過或手動登記的只提醒
        const trusted = mv.confirmed || !issuedDateOf(mv);
        entry.mismatch = !trusted;
        const named = subjectsLike(mv.subject);
        anomalies.push({
          code: 'move_subject_mismatch', severity: trusted ? 'warning' : 'error', moveId: mv.id, date: mv.from.date, period: fromP,
          ...(!trusted && named.length ? { subjects: [...new Set([src.subject, ...named])] } : {}),
          ...(mv.confirmed ? { acked: true } : {}),   // 使用者按過確認：留在證據紀錄，不再列入待人工確認
          message: `${moveName(mv)}：單據科目「${mv.subject}」與課表「${src.subject}」不符（${mv.confirmed ? '你已確認，依日期節次套用' : `已依日期節次套用，${trusted ? '請確認' : '請到「調課單」按「確認套用」或取消這筆'}`}）`,
        });
      }
      if (!info.get(mv.to.date)?.schoolDay) {
        anomalies.push({
          code: 'move_to_non_school_day', severity: 'warning', moveId: mv.id, date: mv.to.date,
          message: `${moveName(mv)}：改訂日期 ${mv.to.date} 不是上課日`,
        });
      }
      active.push({ ...a, src });
    }
    // 移入
    for (const a of active) {
      const { mv, src, toP } = a;
      occAt(mv.to.date, toP).push({
        date: mv.to.date, period: toP, subject: src.subject, teacher: src.teacher, parity: src.parity,
        origin: 'move', versionId: src.versionId,
        move: { id: mv.id, fromDate: mv.from.date, fromPeriod: a.fromP, ...(src.origin === 'move' && src.move ? { prev: src.move } : {}) },
      });
    }
  }
  // 寫回課表；一節有兩科以上＝同節多課（暫以最後調入的計算）
  for (const [k, list] of occ) {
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
        message: `同節多課：${date} 第${p}節 同時有${[...others, top].map((o) => `「${o.subject}」`).join('與')}（${why}）。暫以調入的「${top.subject}」計算，請確認`,
      });
      slot.displaced = others.map((o) => ({ subject: o.subject, teacher: o.teacher, origin: o.origin, move: o.move }));
    }
    day.set(p, slot);
  }

  return { days, info, moveLog, anomalies, weekOneMonday, baseDay };
}

/** 畫面上的單號：「10/8 發第1張」，不露出內部代號（高一甲#1@2026-10-08）；說法同證據報告 */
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

/** 調課單發單日：匯入時存在 issuedDate；舊存檔從單號尾端的「@YYYY-MM-DD」取；手動登記的沒有 */
export const issuedDateOf = (m) => m.issuedDate ?? /@(\d{4}-\d{2}-\d{2})(~\d+)?$/.exec(m.sheetId ?? '')?.[1] ?? null;

/** 備註寫取消的調課單列（舊存檔沒有 slipCancel，用備註判斷）；使用者在畫面上按「取消調課」的不算 */
const isSlipCancel = (m) => !!m.slipCancel || (/取消|作廢|撤銷|不調/.test(m.note ?? '') && !!issuedDateOf(m));

/**
 * 同一原訂節次出現多筆調課時決定哪一筆有效（使用者 2026-12-14 裁示）：
 * - 改訂時段（與是否取消）完全相同 → 只算一次（留發單日最晚的那筆）。
 * - 內容不同 → 發單日較晚者覆蓋較早者。
 * 沒有發單日、或發單日同一天而內容不同：不猜，維持原樣（會報「被兩筆調課移出」）。
 * 中間若有別的單把課調進這一節，之後的單可能是兩種意思，用單據科目分辨（2026-12-22，真實調課單複查）：
 * - 科目和「之前從這一節調走的那一科」相同 → 學校重發（單據註記「更改」），從原課表重新寫起，算覆蓋。
 * - 其他（含單據沒寫科目）→ 在調「調進來的那一科」，不算覆蓋（分開比較）。
 * 使用者手動取消的不參與比較。
 * @returns {Map<object, {status:'superseded'|'duplicate', by:object}>} 不再生效的調課
 */
export function resolveMoves(moves) {
  const out = new Map();
  const bySlot = new Map();
  for (const m of moves ?? []) {
    if (m.pending || (m.cancelled && !isSlipCancel(m))) continue;
    if (!isValidDate(m.from?.date ?? '') || !isValidDate(m.to?.date ?? '') || m.from.period == null || m.to.period == null) continue;
    const k = `${m.from.date}#${periodKey(m.from.period)}`;
    if (!bySlot.has(k)) bySlot.set(k, []);
    bySlot.get(k).push(m);
  }
  // 調入某節的單（依發單日）：之後再從這一節調出的單，可能是調「調進來的那一科」（報告問題 4），也可能是重發
  const incoming = new Map();
  for (const m of moves ?? []) {
    if (m.pending || m.cancelled || !issuedDateOf(m)) continue;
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
      if (same) epoch.set(m, epoch.get(same));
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
    lists.push(...byEpoch.values());
  }
  for (const list of lists) {
    if (list.length < 2) continue;
    const distinct = new Map();
    for (const m of list) {
      const sig = m.cancelled ? 'cancel' : `${m.to.date}#${periodKey(m.to.period)}`;
      const kept = distinct.get(sig);
      if (!kept) distinct.set(sig, m);
      else {
        const [win, lose] = newer(m, kept) ? [m, kept] : [kept, m];
        distinct.set(sig, win);
        out.set(lose, { status: 'duplicate', by: win });
      }
    }
    const rest = [...distinct.values()];
    if (rest.length < 2 || !rest.every(issuedDateOf)) continue;
    const top = rest.reduce((a, b) => (newer(b, a) ? b : a));
    for (const m of rest) if (newer(top, m)) out.set(m, { status: 'superseded', by: top });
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

/** 取出某一天的實際課表（依節次排序） */
export function daySlots(schedule, date) {
  const m = schedule.days.get(date);
  if (!m) return [];
  return [...m.values()].sort(compareSlotPos);
}

