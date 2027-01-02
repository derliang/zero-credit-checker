// 調課單的「互換組」（#308）：同一張單裡原訂、改訂節次互相牽動的幾筆是同一組，套用或不套用都以組為單位，
// 才不會只換了一半。只有「同張單其他筆有問題」開放逐組；改回舊安排、可能已取消維持整張決定
// （使用者 2026-12-31 裁示）。

export const pendingKind = (m) => (/改回原安排/.test(m.pendingReason ?? '') ? 'revert' : /可能已取消/.test(m.pendingReason ?? '') ? 'maybe' : /^原訂 .*課表上沒有課$/.test(m.pendingReason ?? '') ? 'empty' : /^整張待確認.*原訂節次沒有課/.test(m.pendingReason ?? '') ? 'linked' : /版本/.test(m.pendingReason ?? '') ? 'version' : /刪除線|同一張|同張|連帶/.test(m.pendingReason ?? '') ? 'linked' : 'subject');

const WHOLE = new Set(['revert', 'maybe']);

const slotKey = (x) => (x?.date ? `${x.date}#${String(x.period ?? '').trim()}` : '');

/** 把一張單的調課分組：共用任何一個節次的就在同一組（互換、三方輪調都不會被拆開）。順序照原清單。 */
export function swapGroups(moves) {
  const groups = [];
  for (const m of moves) {
    const slots = [slotKey(m.from), slotKey(m.to)].filter(Boolean);
    const hit = groups.filter((g) => slots.some((s) => g.slots.has(s)));
    const into = hit[0] ?? { slots: new Set(), moves: [] };
    if (!hit.length) groups.push(into);
    for (const other of hit.slice(1)) {
      other.slots.forEach((s) => into.slots.add(s));
      into.moves.push(...other.moves);
      groups.splice(groups.indexOf(other), 1);
    }
    slots.forEach((s) => into.slots.add(s));
    into.moves.push(m);
  }
  const order = new Map(moves.map((m, i) => [m, i]));
  return groups.map((g) => g.moves.sort((a, b) => order.get(a) - order.get(b)));
}

/** 這張單能不能逐組決定 */
export function canSplitSheet(moves) {
  return !moves.some((m) => (m.pending && WHOLE.has(pendingKind(m))));
}

/** 兩節互換（兩筆、原訂改訂互為對方） */
export const isSwapPair = (g) => g.length === 2 && slotKey(g[0].from) === slotKey(g[1].to) && slotKey(g[0].to) === slotKey(g[1].from);

const paperOf = (m) => `${m.source ?? ''}|${m.sheetId ?? ''}`;

/**
 * 取消幾筆已套用的調課時，要一起取消的（#492）：同一張單裡互相輪換的幾筆只取消一筆，同一節會出現兩門課。
 * @param {object[]} moves 這一班的調課（含 autoReplacedBy 標記）
 * @returns {string[]} ids 加上同一個互換組裡還在套用的那幾筆，照 moves 的順序
 */
export function withMates(moves, ids) {
  const want = new Set(ids);
  const live = moves.filter((m) => want.has(m.id) || !(m.pending || m.cancelled || m.autoReplacedBy));
  const out = new Set();
  for (const paper of new Set(live.filter((m) => want.has(m.id)).map(paperOf))) {
    for (const g of swapGroups(live.filter((m) => paperOf(m) === paper))) if (g.some((m) => want.has(m.id))) for (const m of g) out.add(m.id);
  }
  return moves.filter((m) => out.has(m.id)).map((m) => m.id);
}

/**
 * 待確認的單「整張」的兩顆按鈕（#491）：全站只用這一份，順序一律「調課 → 不調課」，按鈕寫出結果。
 * 「不調課」不當亮色主按鈕；改回原安排、單上寫了取消的，兩邊都可能是對的，兩顆都不亮。
 * @param {object[]} pending 待確認的幾筆（牽到兩張單時一起決定）
 */
export function sheetActions(ck, pending) {
  if (!pending.length) return [];
  const n = pending.length;
  const papers = new Set(pending.map(paperOf)).size;
  const whole = papers > 1 ? `${papers} 張單都` : '整張';
  const kinds = new Set(pending.map(pendingKind));
  const [yes, no] = kinds.has('revert') ? [`${whole}改回原安排（${n} 筆）`, `${whole}不改，維持目前安排（${n} 筆）`]
    : kinds.has('maybe') ? [`${whole}照單調課（${n} 筆）`, `${whole}照單取消（${n} 筆不調課）`]
      : [`${whole}照單調課（${n} 筆）`, `${whole}不調課（${n} 筆維持目前課表）`];
  const data = { ck, ids: pending.map((m) => m.id).join(',') };
  const off = { label: no, action: 'sheet-reject', data, whole: true };
  // 每一筆都是原訂節次沒課：按了調課課表也不會動，只給「不調課」
  if (pending.every((m) => pendingKind(m) === 'empty')) return [off];
  return [{ label: yes, action: 'sheet-apply', data, whole: true, ...(needsWhole(pending) ? {} : { primary: true }) }, off];
}

/** 這幾筆只能整張一起決定（改回舊安排、單上寫了取消）：不給逐筆、逐組的按鈕 */
export const needsWhole = (moves) => !canSplitSheet(moves);
