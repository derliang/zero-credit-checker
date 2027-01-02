// 調課單問題卡的證據（第三批回饋第 01 項、規則 10）：整張單每一列的原始課表與目前課表，加上造成改變的較早單據。
import { html, raw, fmtDate, periodLabel } from '../ui.js';
import { compute, movesOf, isWaiting } from '../model.js';
import { pendingKind, swapGroups, canSplitSheet, isSwapPair } from '../move-groups.js';
import { pickToggle } from '../pickall.js';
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
  const own = rows.filter((r) => r.tag !== '較早的單');
  // 逐組（#308）：每張單各自分組；任何一張屬於整張決定的種類，就維持原本的表
  const sheets = [...new Set(own.map((r) => sheetKey(r.m)))].map((k) => own.filter((r) => sheetKey(r.m) === k));
  const split = own.length > 1 && sheets.every((list) => canSplitSheet(list.map((r) => r.m)));
  const table = (list) => html`<div class="scroll"><table class="t stack"><thead><tr><th>單號</th><th>單上科目</th><th>原訂</th><th>改訂</th><th>操作</th></tr></thead>
    <tbody>${list.map(({ m, tag, from, to }) => html`<tr class="${marked && tag === '有問題' ? 'row-warn' : ''}">
      <td data-label="單號">${sheetLabel(m)}<div class="small muted">${marked || tag !== '有問題' ? tag : '同一張單'}${m.cancelled ? '・已取消' : m.pending ? '・待確認' : ''}</div></td><td data-label="單上科目">${m.subject ?? '—'}</td>
      <td class="td-full" data-label="原訂">${slot(from)}</td><td class="td-full" data-label="改訂">${slot(to)}</td>
      <td class="td-end no-print"><button type="button" class="btn sm" data-action="move-cancel" data-ck="${cls.classKey}" data-id="${m.id}">${m.cancelled ? '恢復這筆' : '取消這筆'}</button></td></tr>`)}</tbody></table></div>`;
  const earlier = rows.filter((r) => r.tag === '較早的單');
  const body = split ? html`${earlier.length ? table(earlier) : ''}${sheets.map((list) => groupCards(app, cls, list, sheets.flat().filter((r) => isWaiting(r.m)).length))}` : table(rows);
  return html`<details class="small sheet-fold" data-sheet="${key}" data-class="${cls.id}" data-ids="${(item.moveIds ?? []).join(',')}" ${app.ui.sheetOpen?.[key] ?? open ? 'open' : ''}><summary class="pick-row strong">點開看整張調課單與前後課表（${rows.length} 筆）</summary>
    ${body}</details>`;
}

/** 一張單的各互換組：每組自己的調課／不調課，整張的按鈕只在卡片最下方，只剩一組待確認時和整張是同一件事，這裡不重複放（#491）；勾選後下方批次列一次處理（#308、DESIGN.md §36.7） */
function groupCards(app, cls, list, inCard) {
  const ck = cls.classKey;
  const byMove = new Map(list.map((r) => [r.m, r]));
  const groups = swapGroups(list.map((r) => r.m));
  const picked = new Set(app.ui.mvPick ?? []);
  const pendingGroups = groups.filter((g) => g.some(isWaiting));
  const pendingIds = pendingGroups.flat().filter(isWaiting).map((m) => m.id);
  const chosen = pendingGroups.filter((g) => g.some((m) => picked.has(`${ck}:${m.id}`)));
  const chosenIds = chosen.flat().filter(isWaiting).map((m) => m.id);
  const total = list.length;
  const waiting = list.filter((r) => isWaiting(r.m)).length;
  const off = list.filter((r) => r.m.cancelled).length;
  const act = (action, ids, label, primary = false) => html`<button type="button" class="btn sm ${primary ? 'primary' : ''}" data-action="${action}" data-ck="${ck}" data-id="${ids[0]}" data-ids="${ids.join(',')}">${label}</button>`;
  const card = (g, i) => {
    const ids = g.map((m) => m.id);
    const wait = g.filter(isWaiting).map((m) => m.id);
    const sole = wait.length === inCard;
    const unit = g.length > 1 ? '組' : '筆';
    const name = isSwapPair(g) ? `⇄ 第 ${i + 1} 組互換` : g.length > 1 ? `⇄ 第 ${i + 1} 組（${g.length} 筆相關）` : `第 ${i + 1} 組：單向調課`;
    const why = g.find((m) => isWaiting(m) && pendingKind(m) !== 'linked') ?? g.find(isWaiting);
    const kind = why && (pendingKind(why) === 'subject' ? '單上科目和課表不同' : pendingKind(why) === 'version' ? '課表版本不同' : '同張單其他筆有問題');
    const [tone, state, buttons] = wait.length ? ['warn', `! 待確認：${kind}`, sole ? '' : html`${act('mvg-apply', wait, `這${unit}照單調課`, true)}${act('mvg-reject', wait, `這${unit}不調課`)}`]
      : g.every((m) => m.slip === 'cancel') ? (g.some((m) => m.slipOff) ? ['ok', '✓ 取消單，已恢復調課', act('move-slip', ids, '取消調課')] : ['info', '● 取消單，不調課', html`<button type="button" class="btn sm" data-action="move-slip" data-off="1" data-ck="${ck}" data-id="${ids[0]}">恢復這張調課</button>`])
      : g.every((m) => m.cancelled) ? ['info', '● 不調課', act('mvg-restore', ids, `恢復這${unit}調課`)]
        : ['ok', g.some((m) => m.cancelled) ? '✓ 部分套用' : '✓ 已套用', act('mvg-cancel', ids, `取消這${unit}調課`)];
    const on = wait.length && wait.some((id) => picked.has(`${ck}:${id}`));
    return html`<div class="swap-group ${tone}" role="group" aria-label="${name.replace('⇄ ', '')}">
      <div class="swap-head"><b>${name}</b><span class="pill ${tone}">${state}</span><span class="spacer"></span><span class="actions no-print">${buttons}</span></div>
      <table class="t stack"><thead><tr><th class="swap-check no-print"><span class="sr-only">選取</span></th><th>單上科目</th><th>原訂</th><th>改訂</th></tr></thead><tbody>
      ${g.map((m) => { const r = byMove.get(m); return html`<tr>
        <td class="swap-check no-print">${wait.length && !sole && m.pending ? html`<input type="checkbox" data-action="mvg-pick" data-ck="${ck}" data-ids="${wait.join(',')}" data-id="${m.id}" ${on ? raw('checked') : ''} aria-label="選取 ${m.subject ?? '這筆'}（整${unit}一起選）">` : ''}</td>
        <td data-label="單上科目">${m.subject ?? '—'}</td><td class="td-full" data-label="原訂">${slot(r.from)}</td><td class="td-full" data-label="改訂">${slot(r.to)}</td></tr>`; })}
      </tbody></table></div>`;
  };
  return html`<div class="swap-sheet">
    <div class="swap-summary"><b>${sheetLabel(list[0].m) || '這張單'}</b><span class="pill info">${total} 筆中 ${total - waiting - off} 筆已套用${waiting ? `、${waiting} 筆待確認` : ''}${off ? `、${off} 筆不調課` : ''}</span></div>
    ${groups.map(card)}
    ${chosen.length ? html`<div class="batch-bar no-print" role="toolbar" aria-label="批次處理"><b>已選 ${chosenIds.length} 筆（${chosen.length} 組）</b>
      ${pickToggle('mvg-all', chosenIds.length, pendingIds.length, { unit: '筆', what: '待確認的調課', data: { ck, ids: pendingIds.join(',') } })}
      ${act('mvg-apply', chosenIds, `勾選的照單調課（${chosenIds.length} 筆）`, true)}${act('mvg-reject', chosenIds, `勾選的不調課（${chosenIds.length} 筆）`)}${act('mvg-clear', chosenIds, '清除選取')}</div>` : ''}
    </div>`;
}
