// 調課單的「互換組」（#308）：同一張單裡原訂、改訂節次互相牽動的幾筆是同一組，套用或不套用都以組為單位，
// 才不會只換了一半。只有「同張單其他筆有問題」開放逐組；舊單部分失效、改回舊安排、可能已取消維持整張決定
// （使用者 2026-12-31 裁示）。

export const pendingKind = (m) => (/已被較新的單取代/.test(m.pendingReason ?? '') ? 'partial' : /改回原安排/.test(m.pendingReason ?? '') ? 'revert' : /可能已取消/.test(m.pendingReason ?? '') ? 'maybe' : /版本/.test(m.pendingReason ?? '') ? 'version' : /刪除線|同一張|同張|連帶/.test(m.pendingReason ?? '') ? 'linked' : 'subject');

const WHOLE = new Set(['partial', 'revert', 'maybe']);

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

/** 這張單能不能逐組決定。heldIds：因舊單部分失效而扣下的調課 id */
export function canSplitSheet(moves, heldIds = new Set()) {
  return !moves.some((m) => heldIds.has(m.id) || (m.pending && WHOLE.has(pendingKind(m))));
}

/** 兩節互換（兩筆、原訂改訂互為對方） */
export const isSwapPair = (g) => g.length === 2 && slotKey(g[0].from) === slotKey(g[1].to) && slotKey(g[0].to) === slotKey(g[1].from);
