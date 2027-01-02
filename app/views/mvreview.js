// 調課匯入預覽的「要你看的」區塊（清單 14、16、17、19）：依原因分組、整張一起勾、新舊單並排、改用前一版課表。
import { pickToggle } from '../pickall.js';
import { readableDates } from '../ui.js';
import { html, fmtDate, periodLabel } from '../ui.js';
import { sheetLabel } from '../../src/schedule.js';

/** 這一列可以選「照單調課」 */
export const askable = (r) => r.status === 'mismatch' || (r.status === 'cancelled' && !!r.from && !!r.to);

const fileOf = (key) => String(key).split('|')[0];
const sheetKeyOf = (r) => `${fileOf(r.key)}|${r.sheetId}`;
/** 一起決定的單位：同一張單；備註寫取消的列自成一份（它預設就是取消，不跟著同張其他列調課） */
const unitKeyOf = (r) => `${sheetKeyOf(r)}${r.status === 'cancelled' ? '|取消' : ''}`;

/** 選一列時要一起選的列：整張暫緩的單，同一張的待確認列一起調課或一起不調課 */
export function sheetKeys(mv, key) {
  const row = mv.rows.find((r) => r.key === key);
  if (!row?.sheetHeld) return [key];
  return mv.rows.filter((r) => unitKeyOf(r) === unitKeyOf(row) && askable(r)).map((r) => r.key);
}

// ---------- 每張單的三種選擇（#487）：照單調課／照單取消／之後再決定 ----------

/** 單上寫了取消的列，才有「照單取消」可選 */
export const canCancel = (r) => r.status === 'cancelled' || (r.status === 'mismatch' && !!r.saysCancel && r.cause !== 'revert');
/**
 * 沒有動過時的選擇。單上寫明取消（標題、檔名、備註）＝照單取消。
 * 標題只寫取消的取消單不在這裡問：有沒有原單都直接記成取消（使用者 2027-01-02）。
 */
const cancelByDefault = (r) => r.status === 'mismatch' && r.saysCancel === 'maybe' && r.cause !== 'revert';
/** 預設選「照單取消」的列（備註寫取消的列本來就記成取消，不必列） */
export const cancelKeys = (mv) => mv.rows.filter((r) => askable(r) && cancelByDefault(r)).map((r) => r.key);
/** 這一列目前選哪一種 */
export const choiceOf = (r, confirmed, cancelled) => (confirmed.has(r.key) ? 'apply' : r.status === 'cancelled' || cancelled.has(r.key) ? 'cancel' : 'later');

/** 把幾列改成某一種選擇；'' ＝回到預設。回傳新的兩份清單 */
export function pickMoves(mv, { confirmed, cancelled }, keys, choice) {
  const byKey = new Map(mv.rows.map((r) => [r.key, r]));
  const on = new Set(confirmed), off = new Set(cancelled);
  for (const k of keys) {
    const r = byKey.get(k);
    if (!r) continue;
    on.delete(k); off.delete(k);
    const want = choice || (cancelByDefault(r) ? 'cancel' : '');
    if (want === 'apply') on.add(k);
    else if (want === 'cancel' && canCancel(r) && r.status !== 'cancelled') off.add(k);
  }
  return { confirmed: [...on], cancelled: [...off] };
}

/** 選項的字：選什麼＋結果 */
const APPLY = (r, n) => (r.cause === 'revert' ? `改回原安排（${n} 筆以這張單為準）` : `照單調課（${n} 筆都調，照新節次算）`);
const CANCEL = (r, n) => (r.status === 'cancelled' ? `照單取消（${n} 筆不調課，記成已取消）` : `照單取消（${n} 筆不調課，先前的調課單照舊）`);
const LATER = (r) => (r.cause === 'revert' ? '之後再決定（先存成待確認，維持目前安排）' : '之後再決定（先存成待確認，還沒調課）');
export const CHOICE_WORD = { apply: '照單調課', cancel: '照單取消', later: '之後再決定' };

/** 核對訊息開頭的日期節次（列上已經有）與「勾選才套用」這類舊說法：選項已經寫清楚，不重複也不互相矛盾 */
export const reviewMessage = (r) => (r.status === 'from_empty'
  ? `${r.message}；先存成待確認，前一張調課單匯入後自動解除`
  : r.cause === 'revert'
  ? '內容和先前匯入、後來已被別張單改掉的相同：可能只是重新匯入舊檔，也可能是學校改回原安排。'
  : String(r.message ?? '').replace(/^〔[^〕]*〕/, '').replace(/，勾選才套用/g, '').replace(/按確認後整張一起套用，把/g, '選「照單調課」會整張一起調，把').replace(/，預設不套用/g, ''));

/** 學過的對應（規則 17）：整張待確認的列都是使用者確認過的同一種寫法，先幫忙勾好 */
export function suggestedKeys(mv) {
  const bySheet = new Map();
  for (const r of mv.rows.filter((x) => askable(x) && x.status === 'mismatch')) bySheet.set(sheetKeyOf(r), [...(bySheet.get(sheetKeyOf(r)) ?? []), r]);
  return [...bySheet.values()].filter((rows) => rows.some((r) => r.suggested) && rows.every((r) => r.suggested || (r.sheetHeld && r.hold && r.cause === 'subject'))).flatMap((rows) => rows.map((r) => r.key));
}

export const CAUSES = [['revert', '和已被改掉的舊內容相同：重匯舊檔，還是改回？'], ['pair', '取消／更改配對'], ['subject', '科目與課表不符'], ['version', '課表版本'], ['empty', '原訂節次沒課（先存成待確認）'], ['other', '其他']];
export const causeOf = (r) => (r.status === 'cancelled' ? 'pair' : CAUSES.some(([k]) => k === r.cause) ? r.cause : 'other');
const rank = (c) => CAUSES.findIndex(([k]) => k === c);

/**
 * 每張單歸在哪一組：同一張單的各列原因不同時，整張歸到最前面那一組（清單順序），
 * 不會同一張單在兩組各出現一次；整張一起決定，看一處就好。
 * @returns {Map<string, string>} sheetKey → cause
 */
export function sheetCauses(rows) {
  const out = new Map();
  for (const r of rows) {
    const k = unitKeyOf(r);
    const c = causeOf(r);
    if (!out.has(k) || rank(c) < rank(out.get(k))) out.set(k, c);
  }
  return out;
}
/** 這一列所在的單歸在哪一組（「這一類全部照單調課」用） */
export const groupOf = (causes, r) => causes.get(unitKeyOf(r)) ?? causeOf(r);

/** 同一張單併成一行 */
function bySheet(rows) {
  const out = new Map();
  for (const r of rows) out.set(unitKeyOf(r), [...(out.get(unitKeyOf(r)) ?? []), r]);
  return [...out.values()];
}

const slot = (x) => (x ? `${fmtDate(x.date)} ${periodLabel(x.period)}` : '—');
const nameOf = (r) => `${r.className}${r.sheetId ? `・${sheetLabel(r) || r.sheetId}` : ''}`;

/** 一張單要看的內容：會受影響的每一列都列出來，選之前看得到全部（#487） */
function unitRows(list) {
  const line = (r) => html`<b>${r.subject ?? '（沒寫科目）'}</b> ${slot(r.from)} → ${slot(r.to)}`;
  const text = (r) => (r.message ? readableDates(reviewMessage(r)) : '');
  const one = new Set(list.map(text)).size === 1 && text(list[0]);   // 每一列的原因都相同：只寫一次
  return html`${one ? html`<div class="small">${one}</div>` : ''}<ul class="mv-unit-rows small">${list.map((r) => html`<li>${line(r)}${askable(r) ? '' : html` <span class="pill danger">✕ ${r.status === 'from_empty' ? '原訂節次沒課' : '無法套用'}</span>`}${!one && text(r) ? html`<div>${text(r)}</div>` : ''}</li>`)}</ul>`;
}

/**
 * @param {object[]} need 需要人看的列
 * @param {Set<string>} confirmed 選「照單調課」的 key
 * @param {string[]} previous 改用前一版課表比對的單號
 * @param {Set<string>} cancelled 選「照單取消」的 key
 */
export function reviewBlock(mv, need, total, confirmed, previous = [], cancelled = new Set()) {
  const prevSheets = [...new Set(mv.rows.filter((r) => previous.includes(r.sheetId)).map(sheetKeyOf))];
  const causes = sheetCauses(mv.rows);
  const count = (rows, want) => rows.filter((r) => choiceOf(r, confirmed, cancelled) === want).length;
  const group = ([cause, title]) => {
    const rows = need.filter((r) => groupOf(causes, r) === cause).sort((a, b) => Number(!!b.tracked) - Number(!!a.tracked));   // 檢核班級排前面（設計稿第二份第 27 項）
    if (!rows.length) return '';
    const can = rows.filter(askable);
    const stop = can.filter(canCancel);
    const units = bySheet(rows);
    const all = (pick, list, lead) => pickToggle('mv-group', count(list, pick), list.length, { unit: '筆', what: `${title}：${lead}`, lead, data: { cause, pick } });
    return html`<section class="mv-group" aria-label="${title}">
      <div class="mv-group-head"><h3>${title}（${rows.length} 筆）</h3>${units.length > 1 && can.length ? html`<span class="actions">${all('apply', can, cause === 'revert' ? '這一類都改回原安排' : '這一類都照單調課')}${stop.length ? all('cancel', stop, '這一類都照單取消') : ''}</span>` : ''}</div>
      <ul>${units.map((list) => {
        const mine = list.filter(askable);
        const keys = mine.map((r) => r.key);
        const first = mine.find((r) => r.saysCancel) ?? mine[0];
        const now = keys.length ? [...new Set(mine.map((r) => choiceOf(r, confirmed, cancelled)))] : [];
        const option = (value, text) => html`<label class="check"><input type="radio" name="mvc-${keys[0]}" value="${value}" data-action="mv-choice" data-ids="${keys.join(',')}" ${now.length === 1 && now[0] === value ? 'checked' : ''}> ${text}</label>`;
        const name = nameOf(list[0]);
        return html`<li class="note ${keys.length ? 'warn' : 'danger'}">
        <b>${mv.many ? `${list[0].fileName}：` : ''}${name}</b>（${list.length} 筆${keys.length ? '' : list.every((r) => r.status === 'from_empty') ? '，先存成待確認' : '，無法套用'}）
        ${unitRows(list)}
        ${keys.length ? html`<div class="mv-choice" role="radiogroup" aria-label="${name} 要怎麼處理">${option('apply', APPLY(first, keys.length))}${mine.every(canCancel) ? option('cancel', CANCEL(first, keys.length)) : ''}${mine.every((r) => r.status === 'cancelled') ? '' : option('later', LATER(first))}</div>` : ''}
        ${list.some((r) => r.versionHint) ? html`<button type="button" class="btn sm" data-action="mv-prev" data-sheet="${list[0].sheetId}">改用前一版課表比對</button>` : ''}
      </li>`; })}</ul></section>`;
  };
  const mineN = need.filter((r) => r.tracked).length;
  return html`<p class="note info">● 程式已自動判斷 ${total - need.length} 筆，真正需要你看的 ${need.length} 筆${need.length ? `（檢核的班 ${mineN} 筆${mineN ? '，排在最前面' : ''}）` : ''}。</p>
    ${CAUSES.map(group)}
    ${prevSheets.length ? html`<p class="note info">● 有 ${prevSheets.length} 張單改用前一版課表比對。${previous.map((id) => html`<button type="button" class="btn sm" data-action="mv-prev" data-sheet="${id}">改回原版本（${sheetLabel({ sheetId: id }) || id}）</button> `)}</p>` : ''}
    ${pairBlock(mv, confirmed, cancelled)}`;
}

/** 新單取代舊單：左舊右新，標出停用與改過的列 */
function pairBlock(mv, confirmed, cancelled) {
  if (!mv.pairs?.length) return '';
  const same = (a, b) => a.from?.date === b.from?.date && String(a.from?.period) === String(b.from?.period) && a.to?.date === b.to?.date && String(a.to?.period) === String(b.to?.period);
  const line = (m, tag, off) => html`<li class="${off ? 'mv-off' : ''}">${m.subject ?? ''}　${slot(m.from)} → ${slot(m.to)}${tag ? html` <span class="pill ${off ? 'info' : 'warn'}">${tag}</span>` : ''}</li>`;
  const card = (p) => {
    const stopped = new Set(p.stopped);
    const file = fileOf(p.key);
    // 怎麼處理在上面那張單選（同一件事只放一組選項），這裡寫目前選的結果
    const mine = mv.rows.filter((r) => fileOf(r.key) === file && r.sheetId === p.sheetId && askable(r) && r.status === 'mismatch');
    const now = [...new Set(mine.map((r) => choiceOf(r, confirmed, cancelled)))];
    const result = now.length !== 1 ? '' : now[0] === 'apply' ? '舊單停用的列不再算，改照新單。' : now[0] === 'cancel' ? '舊單照舊，新單不調課。' : '確認前舊單照舊。';
    return html`<section class="note ${p.ambiguous ? 'warn' : 'info'} mv-pair">
      <b>${mv.many ? `${p.fileName}：` : ''}${p.className}：${p.kind === 'cancel' ? '取消單取消舊單' : '新單取代舊單'}</b>
      ${p.ambiguous ? html`<div class="small">! 標題同時寫「更改」和「取消」，可能整張已作廢，預設「照單取消」：新單不調課，舊單照舊。學校仍照新單上課才改選「照單調課」。</div>` : ''}
      <div class="mv-pair-cols">
        <div><h4>舊單 ${sheetLabel(p.oldRows[0] ?? {})}</h4><ul>${p.oldRows.map((m) => line(m, stopped.has(m.id) ? '停用' : '照舊', stopped.has(m.id)))}</ul></div>
        <div><h4>新單 ${sheetLabel(p.newRows[0] ?? {})}</h4><ul>${p.newRows.map((m) => (p.kind === 'cancel' ? line(m, '指認要取消的列', false) : line(m, p.oldRows.some((o) => same(o, m)) ? '' : '和舊單不同', false)))}</ul></div>
      </div>
      ${mine.length ? html`<div class="small">● 這張新單目前選「${now.map((x) => CHOICE_WORD[x]).join('、')}」：${result}要改在上面那張單選。</div>` : html`<div class="small">${p.ambiguous ? '! 這張單沒有可確認的列，不會取代舊單。' : '✓ 匯入後就照新單取代舊單。'}</div>`}
    </section>`;
  };
  return html`<section class="mv-group" aria-label="新單取代舊單"><div class="mv-group-head"><h3>新單取代舊單（${mv.pairs.length} 組）</h3></div>${mv.pairs.map(card)}</section>`;
}
