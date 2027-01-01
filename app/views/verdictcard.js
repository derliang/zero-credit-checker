// 判定改變卡與變動紀錄（#321，DESIGN.md §40，模擬頁「判定改變.html」）
import { html } from '../ui.js';
import { subjHref } from './overview.js';

const PILL = { all: ['pill danger', '✕ 已達 1/3'], near: ['pill warn', '! 預警'], remind: ['pill', '△ 提醒'], safe: ['pill', '未達'] };
/** 手機先列幾筆，其餘收在「看全部」 */
const PHONE_ROWS = 3;

const atText = (at) => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const pill = (level) => html`<span class="${PILL[level][0]}">${PILL[level][1]}</span>`;

/** @param {ReturnType<typeof import('../verdicts.js').verdictChanges>} m @param {{ all?: boolean, readOnly?: boolean }} view */
export function verdictCard(m, { all = false, readOnly = false, school = true } = {}) {
  if (!m) return '';
  const total = m.up.length + m.down.length;
  let shown = 0;
  const row = (r) => html`<div class="vd-row${shown++ < PHONE_ROWS ? '' : ' vd-extra'}">
      <a class="link vd-who" href="${subjHref({ student: { id: r.studentId }, classId: r.classId }, r.subject)}">${r.className} ${r.seat ?? ''} 號 ${r.name}・${r.subject}</a>
      <span>${pill(r.was[0])} → ${pill(r.now[0])}</span>
      <span>${r.was[1]}／${r.was[2]} → ${r.now[1]}／${r.now[2]}</span>
      <span class="small muted">${r.reason}</span>
    </div>`;
  const group = (title, rows, note = '') => (rows.length ? html`<div><h3>${title} ${rows.length} 筆</h3>${note}${rows.map(row)}</div>` : '');
  return html`<section class="card vd-card no-print${all ? ' vd-all' : ''}" aria-labelledby="vd-h">
    <div class="card-head vd-head">
      <h2 id="vd-h">判定改變 ${total} 筆</h2>
      <span class="small muted">和上次按「知道了」（${atText(m.since)}）比</span>
      <span class="actions"><button type="button" class="btn sm" data-action="verdict-log">變動紀錄</button>${school ? html`<button type="button" class="btn primary" data-action="verdict-ack" ${readOnly ? 'disabled' : ''}>知道了</button>` : ''}</span>
    </div>
    ${school ? '' : html`<p class="small muted">只列目前範圍的改變（全校共 ${m.schoolTotal ?? total} 筆）。「知道了」是全校一起確認，要<button type="button" class="link" data-action="view-school">改看全校</button>再按。</p>`}
    ${m.sources.length ? html`<p class="small">這次的變動：${m.sources.join('・')}</p>` : ''}
    ${group('升高', m.up)}
    ${group('降低', m.down, m.lost ? html`<p class="note warn small">! 其中 ${m.lost} 筆本來已達 1/3、現在沒有達。請確認是不是資料改錯。</p>` : '')}
    ${total > PHONE_ROWS && !all ? html`<button type="button" class="btn vd-more" data-action="verdict-more">看全部 ${total} 筆</button>` : ''}
  </section>`;
}

/** 變動紀錄：新的在前 */
export function verdictLogDialog(log, open) {
  if (!open) return '';
  const rows = [...(log ?? [])].reverse();
  return html`<div class="dialog-back no-print"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="vd-log-title">
    <header><div class="row"><h2 id="vd-log-title" tabindex="-1">變動紀錄</h2><button type="button" class="btn ghost sm" data-action="verdict-log-close">關閉</button></div></header>
    <div class="body">${rows.length ? rows.map((x) => html`<div class="vd-log"><b>${atText(x.at)}・${x.sources.join('、')}</b><span class="small muted">${x.up || x.down ? `升高 ${x.up}・降低 ${x.down}` : '沒有判定改變'}</span></div>`)
      : html`<p class="muted">還沒有紀錄。</p>`}</div>
  </section></div>`;
}
