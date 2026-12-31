// 調課匯入預覽的「要你看的」區塊（清單 14、16、17、19）：依原因分組、整張一起勾、新舊單並排、改用前一版課表。
import { pickToggle } from '../pickall.js';
import { readableDates } from '../ui.js';
import { html, fmtDate, periodLabel } from '../ui.js';
import { sheetLabel } from '../../src/schedule.js';

/** 這一列可以勾「仍要套用」 */
export const askable = (r) => r.status === 'mismatch' || (r.status === 'cancelled' && !!r.from && !!r.to);

const fileOf = (key) => String(key).split('|')[0];
const sheetKeyOf = (r) => `${fileOf(r.key)}|${r.sheetId}`;

/** 勾一列時要一起勾的列：整張暫緩的單，同一張的待確認列一起套用或一起不套用 */
export function sheetKeys(mv, key) {
  const row = mv.rows.find((r) => r.key === key);
  if (!row?.sheetHeld) return [key];
  return mv.rows.filter((r) => sheetKeyOf(r) === sheetKeyOf(row) && askable(r)).map((r) => r.key);
}

/** 學過的對應（規則 17）：整張待確認的列都是使用者確認過的同一種寫法，先幫忙勾好 */
export function suggestedKeys(mv) {
  const bySheet = new Map();
  for (const r of mv.rows.filter(askable)) bySheet.set(sheetKeyOf(r), [...(bySheet.get(sheetKeyOf(r)) ?? []), r]);
  return [...bySheet.values()].filter((rows) => rows.some((r) => r.suggested) && rows.every((r) => r.suggested || (r.sheetHeld && r.hold && r.cause === 'subject'))).flatMap((rows) => rows.map((r) => r.key));
}

export const CAUSES = [['revert', '和已被改掉的舊內容相同：重匯舊檔，還是改回？'], ['pair', '取消／更改配對'], ['subject', '科目與課表不符'], ['version', '課表版本'], ['other', '其他']];
export const causeOf = (r) => (CAUSES.some(([k]) => k === r.cause) ? r.cause : 'other');
const rank = (c) => CAUSES.findIndex(([k]) => k === c);

/**
 * 每張單歸在哪一組：同一張單的各列原因不同時，整張歸到最前面那一組（清單順序），
 * 不會同一張單在兩組各出現一次；整張一起勾、一起套用，看一處就好。
 * @returns {Map<string, string>} sheetKey → cause
 */
export function sheetCauses(rows) {
  const out = new Map();
  for (const r of rows) {
    const k = sheetKeyOf(r);
    const c = causeOf(r);
    if (!out.has(k) || rank(c) < rank(out.get(k))) out.set(k, c);
  }
  return out;
}
/** 這一列所在的單歸在哪一組（「這組全部套用」用） */
export const groupOf = (causes, r) => causes.get(sheetKeyOf(r)) ?? causeOf(r);

/** 同一張單併成一行 */
function bySheet(rows) {
  const out = new Map();
  for (const r of rows) out.set(sheetKeyOf(r), [...(out.get(sheetKeyOf(r)) ?? []), r]);
  return [...out.values()];
}

const slot = (x) => (x ? `${fmtDate(x.date)} ${periodLabel(x.period)}` : '—');
const nameOf = (r) => `${r.className}${r.sheetId ? `・${sheetLabel(r) || r.sheetId}` : ''}`;

/**
 * @param {object[]} need 需要人看的列
 * @param {Set<string>} confirmed 已勾的 key
 * @param {string[]} previous 改用前一版課表比對的單號
 */
export function reviewBlock(mv, need, total, confirmed, previous = []) {
  const prevSheets = [...new Set(mv.rows.filter((r) => previous.includes(r.sheetId)).map(sheetKeyOf))];
  const causes = sheetCauses(mv.rows);
  const group = ([cause, title]) => {
    const rows = need.filter((r) => groupOf(causes, r) === cause).sort((a, b) => Number(!!b.tracked) - Number(!!a.tracked));   // 檢核班級排前面（設計稿第二份第 27 項）
    if (!rows.length) return '';
    const can = rows.filter(askable);
    return html`<section class="mv-group" aria-label="${title}">
      <div class="mv-group-head"><h3>${title}（${rows.length} 筆）</h3>${can.length ? pickToggle('mv-group', can.filter((r) => confirmed.has(r.key)).length, can.length, { unit: '筆', what: `${title}這組套用`, lead: '這組套用', data: { cause } }) : ''}</div>
      <ul>${bySheet(rows).map((list) => { const keys = list.filter(askable).map((r) => r.key); const on = keys.length && keys.every((k) => confirmed.has(k)); return html`<li class="note ${keys.length ? 'warn' : 'danger'}">
        <b>${mv.many ? `${list[0].fileName}：` : ''}${nameOf(list[0])}</b>（${list.length} 列${keys.length ? on ? '，已勾套用' : '，未勾＝存成待確認，先不算進節數' : '，無法套用'}）
        ${keys.length ? html`<label class="check small"><input type="checkbox" data-action="mv-confirm" data-id="${keys.join(',')}" ${on ? 'checked' : ''}> 這張套用</label>` : ''}
        <div class="small">${[...new Set(list.map((r) => r.message).filter(Boolean))].slice(0, 4).map((m) => html`<div>${readableDates(m)}</div>`)}</div>
        ${list.some((r) => r.versionHint) ? html`<button type="button" class="btn sm" data-action="mv-prev" data-sheet="${list[0].sheetId}">改用前一版課表比對</button>` : ''}
      </li>`; })}</ul></section>`;
  };
  const mineN = need.filter((r) => r.tracked).length;
  return html`<p class="note info">● 程式已自動判斷 ${total - need.length} 筆，真正需要你看的 ${need.length} 筆${need.length ? `（檢核的班 ${mineN} 筆${mineN ? '，排在最前面' : ''}）` : ''}。</p>
    ${CAUSES.map(group)}
    ${prevSheets.length ? html`<p class="note info">● 有 ${prevSheets.length} 張單改用前一版課表比對。${previous.map((id) => html`<button type="button" class="btn sm" data-action="mv-prev" data-sheet="${id}">改回原版本（${sheetLabel({ sheetId: id }) || id}）</button> `)}</p>` : ''}
    ${pairBlock(mv, confirmed)}`;
}

/** 新單取代舊單：左舊右新，標出停用與改過的列 */
function pairBlock(mv, confirmed) {
  if (!mv.pairs?.length) return '';
  const same = (a, b) => a.from?.date === b.from?.date && String(a.from?.period) === String(b.from?.period) && a.to?.date === b.to?.date && String(a.to?.period) === String(b.to?.period);
  const line = (m, tag, off) => html`<li class="${off ? 'mv-off' : ''}">${m.subject ?? ''}　${slot(m.from)} → ${slot(m.to)}${tag ? html` <span class="pill ${off ? 'info' : 'warn'}">${tag}</span>` : ''}</li>`;
  const card = (p) => {
    const stopped = new Set(p.stopped);
    const file = fileOf(p.key);
    const keys = mv.rows.filter((r) => fileOf(r.key) === file && r.sheetId === p.sheetId && askable(r)).map((r) => r.key);
    const done = keys.every((k) => confirmed.has(k));
    return html`<section class="note ${p.ambiguous ? 'warn' : 'info'} mv-pair">
      <b>${mv.many ? `${p.fileName}：` : ''}${p.className}：${p.kind === 'cancel' ? '取消單取消舊單' : '新單取代舊單'}</b>
      ${p.ambiguous ? html`<div class="small">! 標題同時寫「更改」和「取消」，可能整張已作廢：確認前照舊單，不套用新單。請核對原調課單。</div>` : ''}
      <div class="mv-pair-cols">
        <div><h4>舊單 ${sheetLabel(p.oldRows[0] ?? {})}</h4><ul>${p.oldRows.map((m) => line(m, stopped.has(m.id) ? '停用' : '照舊', stopped.has(m.id)))}</ul></div>
        <div><h4>新單 ${sheetLabel(p.newRows[0] ?? {})}</h4><ul>${p.newRows.map((m) => (p.kind === 'cancel' ? line(m, '指認要取消的列', false) : line(m, p.oldRows.some((o) => same(o, m)) ? '' : '和舊單不同', false)))}</ul></div>
      </div>
      ${keys.length ? html`<button type="button" class="btn sm primary" data-action="mv-pair-confirm" data-key="${p.key}" aria-pressed="${done}">${done ? '✓ 已確認取代' : '確認取代'}</button>` : html`<div class="small">${p.ambiguous ? '! 這張單沒有可確認的列，不會取代舊單。' : '✓ 按下方「套用」就照新單取代。'}</div>`}
    </section>`;
  };
  return html`<section class="mv-group" aria-label="新單取代舊單"><div class="mv-group-head"><h3>新單取代舊單（${mv.pairs.length} 組）</h3></div>${mv.pairs.map(card)}</section>`;
}
