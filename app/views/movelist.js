// 調課單頁的「待處理的調課單問題」清單（2026-12-29 第五批第 1、2 項，定案 2A）：
// 項目＝步驟列「④ 調課單」算的每一件（app/issues.js 同一份），所以步驟列、提示、清單三處件數相同。
// 班級膠囊＋類型膠囊，一次列 5 件，點「展開處理」就地展開。
import { html, raw } from '../ui.js';
import { issueStep } from '../issues.js';
import { sheetEvidence, sheetsOfMoves } from './sheetview.js';
import { movesOf } from '../model.js';
import { withMates, needsWhole } from '../move-groups.js';
import { pickToggle } from '../pickall.js';
import { fmtDate, periodLabel } from '../ui.js';
import { subjectWord } from '../../src/move-notices.js';

export const PAGE_SIZE = 5;
const KINDS = [['pending', '待確認', 'danger'], ['conflict', '同節多課', 'danger'], ['check', '要核對', 'warn']];

/** 步驟列算在調課單這一步的每一件 */
export const moveIssues = (issues) => (issues?.open ?? []).filter((x) => issueStep(x) === 'moves');

/** 一件問題對到調課紀錄的哪幾列、屬於哪一類、哪一班 */
export function describe(app, item, rows) {
  const cls = app.data.classes.find((c) => c.id === item.classId);
  const ids = new Set(item.moveIds ?? []);
  const mine = rows.filter((r) => r.k === cls?.classKey && ids.has(r.m.id));
  const kind = mine.some((r) => r.m.pending) ? 'pending' : mine.some((r) => r.state === 'conflict') ? 'conflict' : 'check';
  const name = cls?.name ?? '';
  const title = name && item.title.startsWith(`${name}：`) ? item.title.slice(name.length + 1) : item.title;
  return { item, rows: mine, kind, name, classKey: cls?.classKey ?? '', title };
}

/** 清單沒收到的待確認（不檢核的班、或還算不出結果的班）：照樣要能處理，但不列入件數 */
export function uncountedRows(app, list, rows, pendingOf) {
  const seen = new Set(list.flatMap((d) => d.rows.map((r) => `${r.k}|${r.m.id}`)));
  return pendingOf(rows).filter((r) => !seen.has(`${r.k}|${r.m.id}`) && (r.m.pending || !r.t));
}

/**
 * 正在看整張調課單時取消或恢復了一筆（app.ui.sheetPin，#256）：那張單還有要處理的事就停在那一件；
 * 沒有了就在原位置留一格，表格照樣展開。
 */
function pinned(app, list) {
  const pin = app.ui.sheetPin;
  const cls = pin && app.data.classes.find((c) => c.id === pin.classId);
  if (!cls) return null;
  const sheets = new Set(sheetsOfMoves(app, cls, pin.ids));
  if (!sheets.size) return null;
  const hit = list.find((d) => d.item.classId === cls.id && sheetsOfMoves(app, cls, d.item.moveIds ?? []).some((k) => sheets.has(k)));
  return { pin, cls, hit };
}

/** 目前展開哪一件：剛取消那一筆的那張單 → 使用者點的 → 從別處指過來的那幾筆 → 第一件 */
function openId(app, shown, keep) {
  if (keep?.hit) return keep.hit.item.id;
  const at = app.ui.moveAt;
  const pointed = at && shown.find((d) => d.rows.some((r) => (at === 'pending' ? r.m.pending : at.includes(r.m.id))));
  if (app.ui.mvIssue && shown.some((d) => d.item.id === app.ui.mvIssue)) return app.ui.mvIssue;
  return keep ? '' : (pointed ?? shown[0])?.item.id ?? '';
}

const action = (a) => html`<button type="button" class="btn sm ${a.primary ? 'primary' : ''}" data-action="${a.action}" ${Object.entries(a.data).map(([k, v]) => html`data-${k}="${v}" `)}>${a.label}</button>`;

/** 展開的內容：有待確認或同節多課的逐筆處理；其他寫原因、按「確認無誤」 */
function body(app, d, renderRow, keepOpen) {
  const { item, kind } = d;
  const fix = d.rows.filter((r) => r.m.pending || r.state === 'conflict');
  const lines = [...new Set(item.lines ?? [])];
  const perMove = kind === 'check' ? ackRows(app, d) : '';
  const why = kind === 'check' && !perMove ? (lines.length ? lines : [item.detail].filter(Boolean)) : [];
  // 整張的按鈕只放卡片最下方一組（#491）；整張只有一筆、那一筆自己就有同樣的按鈕時不重複放
  const pending = d.rows.filter((r) => r.m.pending).map((r) => r.m);
  const actions = item.actions.filter((a) => !a.whole || pending.length > 1 || needsWhole(pending));
  return html`${why.map((l) => html`<p class="small">${l}</p>`)}${perMove}
    ${fix.length ? html`<ul class="pend-items">${fix.map((r) => renderRow(r, pending.length))}</ul>` : ''}
    ${item.moveIds?.length ? sheetEvidence(app, item, keepOpen) : ''}
    <div class="actions no-print">${actions.map(action)}
      ${item.moveIds?.length ? html`<a class="btn sm" data-action="mv-see" data-id="${item.id}" href="#/moves?move=${item.moveIds.map(encodeURIComponent).join(',')}">在調課紀錄看這${item.moveIds.length > 1 ? '幾' : '一'}筆</a>` : item.href && !item.href.startsWith('#/moves') ? html`<a class="btn sm" href="${item.href}">前往處理</a>` : ''}</div>`;
}

/** 要核對的逐筆列（#492）：單筆、勾選的都能「確認無誤」或「取消調課」；全部的按鈕在卡片最下方 */
function ackRows(app, d) {
  const { item } = d;
  const facts = item.ackFacts ?? [];
  const rows = d.rows.filter((r) => facts.some((f) => f.moveIds.includes(r.m.id)));
  if (!rows.length) return '';
  const picked = new Set(app.ui.ackPick ?? []);
  const keyOf = (r) => `${item.id}|${r.m.id}`;
  const on = rows.filter((r) => picked.has(keyOf(r))).map((r) => r.m.id);
  const n = on.length;
  const cls = app.data.classes.find((c) => c.id === item.classId);
  const moves = movesOf(app.data, cls, { withPending: true });
  // 互相輪換的要一起取消，按鈕寫實際會取消幾筆
  const drop = (ids) => withMates(moves, ids);
  const cancel = (ids, label) => html`<button type="button" class="btn sm" data-action="issue-moves-cancel" data-ck="${d.classKey}" data-ids="${ids.join(',')}" ${ids.length ? '' : raw('disabled')}>${label}</button>`;
  return html`<div class="toolbar no-print">${pickToggle('ack-pick-all', n, rows.length, { unit: '筆', what: '要核對的調課', data: { keys: rows.map(keyOf).join('\n') } })}</div>
    <ul class="ack-rows">${rows.map((r) => {
      const subject = subjectWord(r.log?.resolvedSubject || r.m.subject);
      return html`<li>
        <label class="check"><input type="checkbox" data-action="ack-pick" data-key="${keyOf(r)}" ${picked.has(keyOf(r)) ? 'checked' : ''}><b>${fmtDate(r.m.from?.date)} ${periodLabel(r.m.from?.period)}${subject ? ` ${subject}` : ''} → ${fmtDate(r.m.to?.date)} ${periodLabel(r.m.to?.period)}</b></label>
        <div class="small">${facts.filter((f) => f.moveIds.includes(r.m.id)).map((f) => html`<div>${f.text}</div>`)}</div>
        <span class="actions no-print"><button type="button" class="btn sm" data-action="issue-ack" data-id="${item.id}" data-moves="${r.m.id}">確認無誤，維持調課</button>${r.m.cancelled ? '' : cancel(drop([r.m.id]), drop([r.m.id]).length > 1 ? `取消這組調課（互相輪換的 ${drop([r.m.id]).length} 筆）` : '取消這筆調課')}</span></li>`;
    })}</ul>
    <div class="actions no-print"><button type="button" class="btn sm" data-action="issue-ack" data-id="${item.id}" data-moves="${on.join(',')}" ${n ? '' : raw('disabled')}>勾選的 ${n} 筆確認無誤，維持調課</button>${cancel(drop(on), `取消勾選的調課（${drop(on).length} 筆${drop(on).length > n ? '，含互相輪換的' : ''}）`)}</div>`;
}

/** 剛取消或恢復完、已經沒有要處理的那張單：表格留著讓人接著做 */
function restingCard(app, { pin, cls }) {
  const item = { classId: cls.id, moveIds: pin.ids };
  return html`<li class="mv-issue open mv-resting">
    <div class="row"><span class="mv-tag">${cls.name}</span><span class="pill ok">✓ 這張單目前沒有要處理的事</span></div>
    <p class="small muted">下表可以接著取消或恢復；處理完按「收起這張單」。</p>
    ${sheetEvidence(app, item, true, { marked: false })}
    <div class="actions no-print"><button type="button" class="btn sm" data-action="sheet-pin-close">收起這張單</button></div></li>`;
}

/**
 * 在調課紀錄看某幾筆時，固定在畫面下緣的「回到問題清單」（#493）：不論捲到哪裡都看得到，回去停在原本那一件。
 * 原本那一件已經處理好就停在清單開頭；整份清單都處理完時照實寫。
 */
export function backBar(app, list) {
  const at = app.ui.moveAt;
  const back = app.ui.mvBack;
  if (!at && !back) return '';
  const from = list.find((d) => d.item.id === back?.id) ?? (back ? null : list.find((d) => d.rows.some((r) => (at === 'pending' ? r.m.pending : at.includes(r.m.id)))));
  if (!list.length && !back) return '';
  const text = from ? html`正在看「${from.name ? `${from.name} ` : ''}${from.title}」的調課紀錄`
    : list.length ? `${back ? '剛才那一件已經處理好；' : ''}問題清單還有 ${list.length} 件` : '✓ 問題清單都處理完了';
  return html`<div class="mv-back no-print" role="region" aria-label="回到問題清單"><span class="small">${text}</span><button type="button" class="btn sm primary" data-action="mv-back" data-id="${from?.item.id ?? ''}">${list.length ? '↑ 回到問題清單' : '↑ 回到頁首'}</button></div>`;
}

const cap = (key, value, label, n, pressed) => html`<button type="button" class="cap" aria-pressed="${pressed}" data-action="ui" data-key="${key}" data-value="${value}">${label} ${n}</button>`;

/** @param list describe() 的結果；renderRow＝一筆待確認調課的處理列（app/views/moves.js） */
export function moveIssueCard(app, list, renderRow) {
  const keep = pinned(app, list);
  if (!list.length && !keep) return '';
  const classes = [...new Set(list.map((d) => d.name))];
  const cls = classes.includes(app.ui.mvCls) ? app.ui.mvCls : '';
  const inClass = list.filter((d) => !cls || d.name === cls);
  const kinds = KINDS.filter(([k]) => inClass.some((d) => d.kind === k));
  const kind = kinds.some(([k]) => k === app.ui.mvKind) ? app.ui.mvKind : '';
  // 正在處理的那一件就算類型變了（待確認 → 要核對）也不能被篩掉
  const picked = inClass.filter((d) => !kind || d.kind === kind || d === keep?.hit);
  const open = openId(app, picked, keep);
  // 指過來或點開的那一件要看得到
  const limit = Math.max(Number(app.ui.mvMore) || PAGE_SIZE, picked.findIndex((d) => d.item.id === open) + 1);
  const rest = picked.length - Math.min(limit, picked.length);
  const cards = picked.slice(0, limit).map((d) => {
    const on = d.item.id === open;
    const [, label, tone] = KINDS.find(([k]) => k === d.kind);
    return html`<li class="mv-issue${on ? ' open' : ''}" id="mvi-${d.item.id}" tabindex="-1">
        <div class="row">${d.name ? html`<span class="mv-tag">${d.name}</span>` : ''}<span class="pill ${tone}">${label}</span><b>${d.title}</b></div>
        ${on ? body(app, d, renderRow, d === keep?.hit) : html`<div class="row between"><span class="small muted">${d.item.detail}</span><button type="button" class="btn sm no-print" data-action="ui" data-key="mvIssue" data-value="${d.item.id}">展開處理</button></div>`}
      </li>`;
  });
  if (keep && !keep.hit) cards.splice(Math.max(0, keep.pin.at), 0, restingCard(app, keep));
  return html`<section class="card mv-issues" id="mv-issues" aria-label="待處理的調課單問題">
    <div class="card-head"><h2 class="title-bar">待處理的調課單問題 <span class="small muted">（${picked.length === list.length ? `${list.length} 件` : `${picked.length}／${list.length} 件`}）</span></h2></div>
    ${classes.length > 1 ? html`<div class="caps no-print" role="group" aria-label="依班級篩選">${cap('mvCls', '', '全部班級', list.length, !cls)}${classes.map((n) => cap('mvCls', n, n, list.filter((d) => d.name === n).length, cls === n))}</div>` : ''}
    ${kinds.length > 1 ? html`<div class="caps no-print" role="group" aria-label="依問題類型篩選">${cap('mvKind', '', '全部類型', inClass.length, !kind)}${kinds.map(([k, label]) => cap('mvKind', k, label, inClass.filter((d) => d.kind === k).length, kind === k))}</div>` : ''}
    <ul class="mv-issue-list">${cards}</ul>
    ${rest ? html`<div class="row no-print"><button type="button" class="btn sm" data-action="ui" data-key="mvMore" data-value="${limit + PAGE_SIZE}">再看 ${Math.min(PAGE_SIZE, rest)} 件</button><span class="small muted">一次列 ${PAGE_SIZE} 件，還有 ${rest} 件。</span></div>` : ''}
  </section>`;
}
