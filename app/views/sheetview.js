// 調課單問題卡的證據（第三批回饋第 01 項、規則 10）：整張單每一列的原始課表與目前課表，加上造成改變的較早單據。
import { html, fmtDate, periodLabel } from '../ui.js';
import { compute, movesOf } from '../model.js';
import { issuedDateOf, sheetLabel } from '../../src/schedule.js';

const sheetKey = (m) => (m.sheetId && m.sheetId !== '人工' ? `${m.source ?? ''}|${m.sheetId}` : `id|${m.id}`);
const slotKey = (x) => `${x?.date}#${String(x?.period ?? '').trim()}`;

/** 這幾筆調課屬於哪幾張單 */
export function sheetsOfMoves(app, cls, ids) {
  const mine = new Set(ids);
  return [...new Set(movesOf(app.data, cls, { withPending: true }).filter((m) => mine.has(m.id)).map(sheetKey))].sort();
}

export function sheetRows(app, cls, ids) {
  const result = compute(app.data, cls, app.rev);
  const moves = movesOf(app.data, cls, { withPending: true });
  const mine = new Set(ids);
  const bad = moves.filter((m) => mine.has(m.id));
  const keys = new Set(bad.map(sheetKey));
  const sheet = moves.filter((m) => keys.has(sheetKey(m)));
  const slots = new Set(bad.flatMap((m) => [slotKey(m.from), slotKey(m.to)]));
  const first = sheet.map(issuedDateOf).filter(Boolean).sort()[0] ?? '';
  const earlier = moves.filter((m) => !keys.has(sheetKey(m)) && [m.from, m.to].some((x) => slots.has(slotKey(x))) && (!first || (issuedDateOf(m) ?? '') <= first));
  const at = (map, x) => map?.get(String(x?.period ?? '').trim())?.subject ?? '沒有課';
  const base = (x) => { try { return at(result?.schedule?.baseDay?.(x?.date), x); } catch { return '—'; } };
  const now = (x) => at(result?.schedule?.days?.get(x?.date), x);
  const row = (m, tag) => ({ m, tag, from: { at: m.from, base: base(m.from), now: now(m.from) }, to: { at: m.to, base: base(m.to), now: now(m.to) } });
  return [...earlier.map((m) => row(m, '較早的單')), ...sheet.map((m) => row(m, mine.has(m.id) ? '有問題' : '同一張單'))];
}

const slot = (x) => html`${fmtDate(x.at?.date)} ${periodLabel(x.at?.period)}<div class="small muted">原始課表：${x.base}${x.base === x.now ? '' : `　現在：${x.now}`}</div>`;

/**
 * 整張調課單與前後課表。開合記在 app.ui.sheetOpen（以班級＋單號為鍵），取消或恢復一筆重畫後照舊（#256）。
 * @param {boolean} open 使用者沒開合過時的預設
 * @param {{marked?: boolean}} [opts] marked：item.moveIds 那幾筆標「有問題」
 */
export function sheetEvidence(app, item, open, { marked = true } = {}) {
  const cls = app.data.classes.find((c) => c.id === item.classId);
  if (!cls) return '';
  const rows = sheetRows(app, cls, item.moveIds ?? []);
  if (!rows.length) return '';
  const key = `${cls.id}|${sheetsOfMoves(app, cls, item.moveIds ?? []).join('&')}`;
  return html`<details class="small sheet-fold" data-sheet="${key}" data-class="${cls.id}" data-ids="${(item.moveIds ?? []).join(',')}" ${app.ui.sheetOpen?.[key] ?? open ? 'open' : ''}><summary class="pick-row strong">點開看整張調課單與前後課表（${rows.length} 筆）</summary>
    <div class="scroll"><table class="t stack"><thead><tr><th>單號</th><th>單上科目</th><th>原訂</th><th>改訂</th><th></th></tr></thead>
    <tbody>${rows.map(({ m, tag, from, to }) => html`<tr class="${marked && tag === '有問題' ? 'row-warn' : ''}">
      <td data-label="單號">${sheetLabel(m)}<div class="small muted">${marked || tag !== '有問題' ? tag : '同一張單'}${m.pending ? '・待確認' : m.cancelled ? '・已取消' : ''}</div></td><td data-label="單上科目">${m.subject ?? '—'}</td>
      <td class="td-full" data-label="原訂">${slot(from)}</td><td class="td-full" data-label="改訂">${slot(to)}</td>
      <td class="td-end no-print"><button type="button" class="btn sm" data-action="move-cancel" data-ck="${cls.classKey}" data-id="${m.id}">${m.cancelled ? '恢復這筆' : '取消這筆'}</button></td></tr>`)}</tbody></table></div></details>`;
}
