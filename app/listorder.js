// 第 14 項：明細頁（學生頁、單科明細）記得是從哪張名單點進來的。
// 名單頁畫的時候登記「這頁的順序」，學生頁的上一位／下一位照那張名單走；不是從名單來的，才用班級座號順序。

const hereHash = () => (typeof location === 'undefined' ? '' : location.hash);

/** 名單頁登記目前畫面上的學生順序：items＝[{ id, cls, name }]（同一人只留第一次出現） */
export function setListOrder(app, items, hash = hereHash()) {
  const seen = new Set();
  const list = items.filter((x) => x?.id && !seen.has(`${x.cls ?? ''}|${x.id}`) && seen.add(`${x.cls ?? ''}|${x.id}`));
  app.ui.listOrder = { hash, items: list };
}

/** 換頁時記下「明細頁是從哪一頁點進來的」。明細頁之間（上一位／下一位、單科）和週課表補登來回不改 */
export function noteListFrom(app, oldHash, newHash) {
  const name = (h) => h.split('?')[0].split('/')[1] ?? '';
  if (['student', 'subject'].includes(name(newHash)) && !['student', 'subject', 'roll'].includes(name(oldHash))) app.ui.from = { hash: oldHash };
}

/** 學生頁的上一位／下一位：從名單進來的照名單；回傳 null＝沒有名單可用 */
export function listNeighbours(app, studentId, classId) {
  const o = app.ui?.listOrder;
  if (!o || !app.ui.from || o.hash !== app.ui.from.hash) return null;
  const i = o.items.findIndex((x) => x.id === studentId && (!x.cls || !classId || x.cls === classId));
  if (i < 0) return null;
  return { prev: o.items[i - 1] ?? null, next: o.items[i + 1] ?? null, index: i, total: o.items.length };
}
