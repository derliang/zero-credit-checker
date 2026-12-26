// 待人工確認清單（第二輪第 12 條）：每一筆對到哪一份來源資料、確認、刪除與復原。
// 「確認」只把提醒從清單移走，不改任何計算；「刪除」拿掉來源資料，都記在 data.pendingDone，可以取回。
import { movesOf, uid } from './model.js';
import { listEntries } from './calendar-list.js';

export const pendKey = (a) => [a.code, a.classId, a.studentId, a.date, a.period, a.moveId ?? a.moveIds?.join(','), a.absenceId, a.message].map((x) => x ?? '').join('|');
export const isAcked = (data, a) => (data.pendingDone ?? []).some((x) => x.action === 'ack' && x.key === pendKey(a));

const classOf = (data, a) => data.classes.find((c) => c.id === (a.classId ?? data.currentClassId)) ?? null;

/** 這一筆的來源資料：調課、手動請假、行事曆項目；找不到可以直接刪的回傳 null */
export function pendSource(data, a) {
  const code = a.code ?? '';
  const cls = classOf(data, a);
  if (code.startsWith('move') && cls) {
    const ids = new Set(a.moveIds ?? [a.moveId]);
    const moves = movesOf(data, cls, { withPending: true }).filter((m) => ids.has(m.id) && !m.cancelled);
    return moves.length ? { kind: 'move', cls, moves } : null;
  }
  const record = a.absenceId ? cls?.absences?.find((x) => x.id === a.absenceId) : null;
  if (record) return { kind: 'absence', cls, record };
  if (/^(mark|makeup|calendar)/.test(code) && a.date) {
    const hits = listEntries(data).filter((e) => e.date === a.date);
    return hits.length === 1 ? { kind: 'mark', entry: hits[0] } : null;
  }
  return null;
}

const log = (data, row) => { data.pendingDone = [...(data.pendingDone ?? []), { id: uid('pd'), at: new Date().toISOString(), ...row }]; };
const labelOf = (a) => `${a.who ? `${a.who}：` : ''}${a.message}`;

export function ackPending(data, a) { log(data, { action: 'ack', key: pendKey(a), label: labelOf(a) }); }

const setCancelled = (data, classKey, ids, cancelled) => {
  const s = data.school.classes[classKey];
  s.moves = s.moves.map((m) => (ids.includes(m.id) ? { ...m, cancelled } : m));
};

/** 回傳 false＝沒有可刪的來源。行事曆項目由呼叫端走行事曆自己的刪除（那裡有「已刪除」可復原） */
export function deletePending(data, a) {
  const src = pendSource(data, a);
  if (src?.kind === 'move') {
    const ids = src.moves.map((m) => m.id);
    setCancelled(data, src.cls.classKey, ids, true);
    log(data, { action: 'del', kind: 'move', classKey: src.cls.classKey, ids, label: labelOf(a) });
    return true;
  }
  if (src?.kind === 'absence') {
    src.cls.absences = src.cls.absences.filter((x) => x.id !== src.record.id);
    log(data, { action: 'del', kind: 'absence', classId: src.cls.id, record: src.record, label: labelOf(a) });
    return true;
  }
  return false;
}

/** 取回「已確認」、復原「已刪除」 */
export function restorePending(data, id) {
  const row = data.pendingDone?.find((x) => x.id === id);
  if (!row) return false;
  if (row.kind === 'move' && data.school?.classes?.[row.classKey]) setCancelled(data, row.classKey, row.ids, false);
  if (row.kind === 'absence') {
    const cls = data.classes.find((c) => c.id === row.classId);
    if (!cls) return false;
    if (!cls.absences.some((x) => x.id === row.record.id)) cls.absences = [...cls.absences, row.record];
  }
  data.pendingDone = data.pendingDone.filter((x) => x.id !== id);
  return true;
}
