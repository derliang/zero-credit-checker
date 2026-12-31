// 待處理頁（2026-12-27 開修裁示）：唯一的處理畫面。項目來自 app/issues.js，和檢核結果頁的摘要是同一份、同一套分組與標題。
import { sheetEvidence } from './sheetview.js';
import { html } from '../ui.js';
import { batchBar } from '../batch.js';
import { pendKey, pendSource } from '../pending.js';
import { isMoveProblem } from '../../src/move-notices.js';
import { issuesFor, issueState } from '../issues.js';
import { openItems, pendRow, seatName } from './overview.js';
import { fixLink, fixTarget } from './fixlink.js';
import { homeroomTag } from '../homeroom.js';

const act = (a) => html`<button type="button" class="btn sm ${a.primary ? 'primary' : ''}" data-action="${a.action}" ${Object.entries(a.data).map(([k, v]) => html`data-${k}="${v}" `)}>${a.label}</button>`;

function pendBatch(app, list) {
  const keys = list.map(pendKey);
  return batchBar(app, 'pend', keys, [
    { action: 'pend-batch-ack', primary: true, label: (n) => `確認 ${n} 筆`, keys: list.filter((a) => a.severity !== 'error' || isMoveProblem(a)).map(pendKey) },
    { action: 'pend-batch-del', del: true, label: (n) => `刪除 ${n} 筆`, keys: list.filter((a) => pendSource(app.data, a)).map(pendKey) },
  ]);
}

function row(app, item, focus, names, { inDrawer = false } = {}) {
  const open = focus === item.id;
  // 紅色只代表已達 1/3（DESIGN.md §14 第 4 項）：待處理一律黃色 !
  const tone = item.status === 'done' ? 'info' : 'warn';
  // 同一件事只放一顆按鈕（設計稿第二份第 21 項）：連結要做的動作已經有按鈕時不再加
  const target = !item.href && item.check ? fixTarget(item.check, { classId: item.classId }) : null;
  const dup = target?.action && item.actions.some((a) => a.action === target.action);
  const link = item.href ? html`<a class="btn sm" href="${item.href}">${item.group === 'slip' ? '看調課單（修改、刪除）' : '前往處理'}</a>` : item.check && !dup ? fixLink(item.check, { classId: item.classId }) : '';
  return html`<li class="note ${tone} issue ${item.status === 'done' ? 'issue-done' : ''} ${open ? 'row-focus' : ''}" ${inDrawer ? '' : html`id="iss-${item.id}" tabindex="-1"`}>
    <div class="issue-head"><b>${item.status === 'done' ? '✓ ' : '! '}${item.title}</b>${app.data.demo ? html` <span class="pill info">範例示範</span>` : ''}<span class="small">${issueState(item)}</span></div>
    ${item.detail ? html`<div class="small">${item.detail}</div>` : ''}
    ${item.anomalies && item.status === 'open' ? html`<details class="small" ${open || item.anomalies.length <= 3 ? 'open' : ''}><summary>逐筆修改、確認、刪除（${item.anomalies.length}）</summary>${pendBatch(app, item.anomalies)}<ul class="issue-sub">${item.anomalies.map((a) => pendRow(app, a, { pick: item.anomalies.length > 1 }))}</ul></details>` : ''}
    ${item.lines.length > 1 || item.linesTitle ? html`<details class="small" ${open || (item.linesTitle && item.lines.length <= 3) ? 'open' : ''}><summary>${item.linesTitle ?? '連帶影響'} ${item.lines.length} ${item.linesTitle ? '處' : '筆'}</summary><ul class="issue-sub">${item.lines.map((l) => html`<li>${l}</li>`)}</ul></details>` : ''}
    ${item.group === 'slip' && item.status === 'open' ? sheetEvidence(app, item, open) : ''}
    ${item.links?.length ? html`<div class="small">${item.links.slice(0, 12).map((l) => html`<a class="fix-link" href="#/subject/${encodeURIComponent(l.studentId)}/${encodeURIComponent(l.subject)}">${names.get(l.studentId) ?? l.studentId}・${l.subject} 逐週明細 ›</a> `)}</div>` : ''}
    ${item.affected?.size && !item.students.size ? html`<details class="small"><summary>影響到的學生（結論不變）</summary><div>${[...item.affected].join('、')}</div></details>` : ''}
    ${item.actions.length || link ? html`<div class="actions no-print">${item.actions.map(act)}${link}</div>` : ''}
  </li>`;
}

/**
 * 逐件處理的右側抽屜（#302）：一次一件，內容和清單上那一列一樣（同一組按鈕），處理完按「下一件」接著做。
 * app.ui.todoAt＝目前這件的 id；app.ui.todoSeq＝打開時的順序（處理完的那件從清單消失也接得下去）。
 */
function stepDrawer(app, issues, names) {
  const at = app.ui.todoAt;
  if (!at) return '';
  const seq = app.ui.todoSeq ?? [];
  const i = seq.indexOf(at);
  const item = issues.items.find((x) => x.id === at);
  const openIds = new Set(issues.open.map((x) => x.id));
  const after = seq.slice(i + 1).find((id) => openIds.has(id)) ?? seq.slice(0, Math.max(i, 0)).find((id) => openIds.has(id));
  const before = seq.slice(0, Math.max(i, 0)).findLast((id) => openIds.has(id));
  const go = (id, label, primary) => html`<button type="button" class="btn${primary ? ' primary' : ''}" data-action="todo-step-go" data-id="${id}">${label}</button>`;
  return html`<div class="drawer-back no-print" data-action="todo-step-close"></div>
  <aside class="drawer todo-step no-print" role="dialog" aria-modal="true" aria-labelledby="todo-step-title">
    <div class="row"><h2 id="todo-step-title" tabindex="-1">逐件處理${i >= 0 ? `・第 ${i + 1}／${seq.length} 件` : ''}</h2><button type="button" class="btn sm" data-action="todo-step-close">✕ 關閉</button></div>
    ${item?.status === 'open' ? html`<ul class="issue-list">${row(app, item, item.id, names, { inDrawer: true })}</ul>` : html`<p class="note ok" role="status">✓ 這一件處理完了。</p>`}
    <div class="row">${before ? go(before, '‹ 上一件') : html`<span></span>`}${after ? go(after, '下一件 ›', true) : html`<button type="button" class="btn" data-action="todo-step-close">沒有下一件了，關閉</button>`}</div>
  </aside>`;
}

export function todoView(app, cls, result, { cross = false } = {}) {
  const issues = issuesFor(app, cls, result);
  // 逐筆的「修改／確認／刪除」按鈕用 key 找回那一筆
  app.pendingList = cross ? [] : openItems(app, cls, result, result.students ?? []);
  const names = new Map((result.students ?? []).map((s) => [s.student.id, seatName(s.student)]));
  const focus = app.ui.issueAt;
  const n = issues.open.length;
  const done = app.data.pendingDone ?? [];
  return html`<div class="page">
    <div class="page-head"><div><h1>待處理事項</h1><p class="sub">${cls.name}${cross ? '' : homeroomTag(app.data, cls)}・${n ? `還有 ${n} 件` : '沒有待處理的事'}</p></div>
      <div class="actions no-print">${n ? html`<button type="button" class="btn primary" data-action="todo-step-go" data-id="${issues.groups.flatMap((g) => g.items).find((x) => x.status === 'open')?.id ?? ''}" data-start="1">逐件處理（${n} 件）</button>` : ''}<a class="btn${n ? '' : ' primary'}" href="#/overview">回檢核結果</a></div></div>
    ${focus && !issues.items.some((x) => x.id === focus) ? html`<div class="note info" role="status">● 找不到剛才那一項：可能已經處理好，或資料改過了。下面是目前全部待處理事項。</div>` : ''}
    ${issues.groups.map((g) => html`<section class="card" aria-label="${g.title}">
      <div class="card-head"><h2>${g.title}（${g.items.filter((x) => x.status === 'open').length}）</h2></div>
      <ul class="issue-list">${g.items.map((i) => row(app, i, focus, names))}</ul></section>`)}
    ${n ? '' : html`<div class="card empty-state"><h2>✓ 沒有待處理的事。</h2></div>`}
    ${done.length ? html`<details class="card no-print"><summary>已確認／已刪除（${done.length}）</summary><ul>${done.map((x) => html`<li class="small"><span>${x.action === 'ack' ? '已確認' : '已刪除'}：${x.label}</span> <button class="btn sm" data-action="pend-restore" data-id="${x.id}">${x.action === 'ack' ? '取回' : '復原'}</button></li>`)}</ul></details>` : ''}
    ${stepDrawer(app, issues, names)}
  </div>`;
}
