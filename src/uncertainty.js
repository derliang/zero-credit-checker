// 影響區間判定（使用者 2026-12-27）：待確認事項不再讓整科暫停。
// 每一筆待確認事項各重算一次「另一種可能」，取得它讓分子、分母往上或往下的最大幅度；
// 多筆時各自往同一方向累加（不窮舉組合）：
//   最壞（分子最大、分母最小）也未達 → 未達，加註不影響結果
//   最好（分子最小、分母最大）也已達 → 已達
//   兩者之間                         → 暫停判定，列出確認哪幾筆即可定案
// 畫面與下載檔的分子、分母仍是目前算法；預警（level）與「還差幾節」改用最壞的情況。
import { computeClass, judge } from './engine.js';
import { autoSupersede } from './schedule.js';
import { MODES } from './constants.js';
import { moveNotices, noticeKey } from './move-notices.js';
import { weekdayOf } from './date.js';

const VARIANTS = ['noExclusion', 'majorExcluded'];
const WD = '日一二三四五六';
const dayText = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}（${WD[weekdayOf(d) % 7]}）`;
const sheetKey = (m) => (m.held ? `${m.source ?? ''}|${m.sheetId}` : m.sheetId ?? m.id);
const movesHref = (ids) => `#/moves?move=${ids.map(encodeURIComponent).join(',')}`;

/**
 * 調課類的待確認事項：同節多課、待確認（還沒套用）的調課、簡稱不符或重複移出而還沒確認的調課。
 * 使用者按過「確認，解除提示」的不再算待確認。
 * @returns {{ key, title, detail, alts: object[] }[]} alts＝另一種可能的引擎輸入
 */
export function moveItems(input, result, { classId = '', pending = [], dismissed = new Set() } = {}) {
  const items = [];
  const moves = input.moves ?? [];
  const sheets = new Map();   // 待確認的調課：同一張單（含互換）一起套用
  const notices = moveNotices(result, { classId, pending }).filter((n) => !dismissed.has(n.key));
  for (const n of notices) {
    if (n.code === 'move_pending') {
      const m = pending.find((x) => x.id === n.moveIds[0]);
      if (!sheets.has(sheetKey(m))) sheets.set(sheetKey(m), { n, list: [] });
      sheets.get(sheetKey(m)).list.push(m);
    } else if (n.code === 'move_subject_mismatch' || n.code === 'move_duplicate_from') {
      const target = moves.find((x) => x.id === n.moveIds[0]);
      if (!target) continue;
      const hit = n.code === 'move_duplicate_from' ? (x) => x === target : (x) => sheetKey(x) === sheetKey(target);
      items.push({ key: n.key, title: n.title.replace(/^請再確認 /, ''), detail: n.detail, href: movesHref(n.moveIds), alts: [{ ...input, moves: moves.map((x) => (hit(x) ? { ...x, cancelled: true } : x)) }] });
    }
  }
  // 傳進來的調課已經做過「後發的取代先發的」；套上待確認的之後要重新判一次誰取代誰
  const raw = moves.filter((m) => !m.held).map(({ autoReplacedBy, autoReplaces, ...m }) => {
    if (!autoReplacedBy) return m;
    const { cancelled, ...rest } = m;
    return rest;
  });
  // 只失效一部分的舊單（held）沒有存成待確認，是每次算出來的：重算時要連其他扣下的列一起給，才和按下去的結果相同
  const partial = pending.filter((m) => m.held);
  const free = ({ held, heldBecause, pendingReason, ...m }) => ({ ...m, pending: false });
  const judgedAs = (rows) => ({ ...input, moves: autoSupersede({ ...input, moves: [...raw, ...rows] }).moves.filter((m) => !m.pending || m.held) });
  // 「整張不套用」：和按鈕寫進資料的一樣（扣下的列記 voided）
  const drop = (m) => ({ ...free(m), cancelled: true, ...(m.held ? { voided: true } : {}) });
  const confirm = (m) => ({ ...free(m), confirmed: true, ...(m.held ? { partialOk: true } : {}) });
  for (const { n, list } of sheets.values()) {
    // 另一種可能＝使用者按了確認（held 的單另外算「整張不套用」和「扣下的全部確認」）
    const others = partial.filter((m) => !list.includes(m));
    const alts = [judgedAs([...others.map(free), ...list.map(confirm)])];
    if (list.some((m) => m.held)) alts.push(judgedAs([...others.map(free), ...list.map(drop)]), judgedAs(partial.map(confirm)));
    items.push({ key: n.key, title: n.title.replace(/^請再確認 /, ''), detail: n.detail, href: movesHref(list.map((m) => m.id)), alts });
  }
  for (const [date, day] of result.schedule?.days ?? []) {
    for (const [period, slot] of day) {
      if (!slot.displaced) continue;
      const names = [...new Set([slot.subject, ...slot.displaced.map((d) => d.subject)])];
      if (names.length < 2) continue;
      const key = noticeKey({ classId, code: 'move_target_conflict', moveId: slot.move?.id ?? null, date, period });
      if (dismissed.has(key)) continue;
      items.push({
        key, title: `${dayText(date)} 第 ${period} 節 同節多課（${names.join('／')}）`, detail: `這一節可能是${names.join('或')}`,
        href: movesHref([slot.move?.id, ...slot.displaced.map((d) => d.move?.id)].filter(Boolean)),
        alts: names.slice(1).map((s) => ({ ...input, slotPrefer: { ...input.slotPrefer, [`${date}#${period}`]: s } })),
      });
    }
  }
  return items;
}

const stateOf = (best, worst) => (!worst.reached ? 'safe' : best.reached ? 'reached' : 'open');

/**
 * 把每筆待確認事項的影響掛到學生×科目上。會直接修改 result：
 * sr.range[算法][重大變故]＝{ numMin, numMax, totalMin, totalMax, state }（只有受影響的才有）
 * sr.uncertain＝影響正式判定分子或分母的事項；sr.openRange＝最好與最壞結論不同時的暫停原因（src/gate.js 採用）
 */
export function applyRanges(result, input, items = []) {
  const base = new Map(result.students.map((st) => [st.student.id, new Map(st.subjects.map((sr) => [sr.subject, sr]))]));
  const acc = new Map();   // 學生 → 科目 → { delta: Map('算法|重大變故' → {nu,nd,tu,td}), items: [] }
  const official = result.meta.officialMode;
  for (const item of items) {
    const effect = new Map();   // `${學生}\u0000${科目}` → Map('算法|重大變故' → 這一筆的最大上下幅度)
    for (const alt of item.alts) {
      let other;
      try { other = computeClass(alt); } catch { continue; }
      for (const st of other.students) {
        for (const sr of st.subjects) {
          const mine = base.get(st.student.id)?.get(sr.subject);
          if (!mine) continue;
          for (const mode of MODES) {
            for (const v of VARIANTS) {
              const dn = sr.modes[mode][v].numerator - mine.modes[mode][v].numerator;
              const dt = sr.modes[mode][v].total - mine.modes[mode][v].total;
              if (!dn && !dt) continue;
              const k = `${st.student.id}\u0000${sr.subject}`;
              if (!effect.has(k)) effect.set(k, new Map());
              const mk = `${mode}|${v}`;
              const e = effect.get(k).get(mk) ?? { nu: 0, nd: 0, tu: 0, td: 0 };
              effect.get(k).set(mk, { nu: Math.max(e.nu, dn), nd: Math.min(e.nd, dn), tu: Math.max(e.tu, dt), td: Math.min(e.td, dt) });
            }
          }
        }
      }
    }
    for (const [k, byMode] of effect) {
      if (!acc.has(k)) acc.set(k, { delta: new Map(), items: [] });
      const a = acc.get(k);
      for (const [mk, e] of byMode) {
        const s = a.delta.get(mk) ?? { nu: 0, nd: 0, tu: 0, td: 0 };
        a.delta.set(mk, { nu: s.nu + e.nu, nd: s.nd + e.nd, tu: s.tu + e.tu, td: s.td + e.td });
      }
      if (VARIANTS.some((v) => byMode.has(`${official}|${v}`))) a.items.push({ key: item.key, title: item.title, detail: item.detail, href: item.href });
    }
  }
  const { near, remind } = result.meta;
  for (const st of result.students) {
    for (const sr of st.subjects) {
      const a = acc.get(`${st.student.id}\u0000${sr.subject}`);
      if (!a) continue;
      sr.range = {};
      for (const [mk, d] of a.delta) {
        const [mode, v] = mk.split('|');
        const m = sr.modes[mode][v];
        const r = { numMin: Math.max(0, m.numerator + d.nd), numMax: m.numerator + d.nu, totalMin: Math.max(0, m.total + d.td), totalMax: m.total + d.tu };
        const worst = judge(r.numMax, r.totalMin, near, remind);
        r.state = stateOf(judge(r.numMin, r.totalMax, near, remind), worst);
        (sr.range[mode] ??= {})[v] = r;
        // 預警與「還差幾節」寧可多提醒：用最壞的情況
        if (r.state === 'safe') { m.level = worst.level; m.remaining = worst.remaining; }
      }
      if (!a.items.length) continue;
      sr.uncertain = a.items;
      if (VARIANTS.some((v) => sr.range[official]?.[v]?.state === 'open')) {
        sr.openRange = {
          kind: 'range', code: 'range_open', items: a.items,
          message: `有 ${a.items.length} 筆待確認會影響是否達 1/3，確認後即可定案：${a.items.map((i) => i.title).join('、')}`,
        };
      }
    }
  }
  return result;
}

/** 有待確認、但不影響結論時的加註；沒有或已暫停回傳空字串 */
export function uncertainNote(sr, official, variant = 'noExclusion') {
  if (!sr?.uncertain?.length || sr.openRange) return '';
  const reached = sr.range?.[official]?.[variant]?.state === 'reached';
  return `有 ${sr.uncertain.length} 筆待確認，不影響結果${reached ? '（最好的情況也已達 1/3）' : ''}`;
}

/** 兩種算法的數字（分子＝缺課節數／分母＝應出席節數） */
export function rangeText(range) {
  if (!range) return '';
  const one = (n, t) => `${n}／${t} 節（${t > 0 && n * 3 >= t ? '已達' : '未達'}）`;
  return `最好 ${one(range.numMin, range.totalMax)}、最壞 ${one(range.numMax, range.totalMin)}`;
}
