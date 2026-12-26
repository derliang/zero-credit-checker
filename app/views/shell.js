// 外框（DESIGN.md §3、§4）：頂部第一列、流程導覽列、手機步驟選單、步驟頁首、空白狀態選擇卡、上一步／下一步列
import { html, icon } from '../ui.js';
import { STEPS, canGoNext } from '../flow.js';
import { trackedStudents, trackedClasses } from '../model.js';
import { scopeSummary, scopeDetail } from './classes.js';
import { scopeShort } from '../scope.js';
import { MULTI_KINDS } from '../importbatch.js';

const numOf = (s, current) => {
  const cls = s.key === current ? ' now' : s.state === 'done' ? ' done' : s.state === 'attn' ? ' attn' : s.state === 'blocked' ? ' blocked' : '';
  return html`<span class="num${cls}" aria-hidden="true">${s.num}</span>`;   // 一律寫 1～6，看得出共幾步
};
const STATE_WORD = { done: '已完成', attn: '待確認', todo: '未開始', blocked: '資料不足' };
/** 目前步驟沒完成時摘要寫「進行中」（模擬頁 第一次準備.html）；完成加 ✓、待確認加 ! */
const summaryOf = (s, current) => (s.key === current && s.state === 'todo' ? '進行中' : s.state === 'done' ? `✓ ${s.summary}` : s.state === 'attn' ? `! ${s.summary}` : s.summary);

function stepLink(s, current) {
  const cur = s.key === current;
  return html`<a href="${s.route}" class="st${cur ? ' on' : ''}" aria-current="${cur ? 'page' : 'false'}" aria-label="第 ${s.num} 步 ${s.label}：${STATE_WORD[s.state]}，${s.summary}" title="${s.label}：${s.summary}">${numOf(s, current)}<span><b>${s.label}</b><small>${summaryOf(s, current)}</small></span></a>`;
}

/** 桌機流程導覽列（DESIGN.md §4）：六步永遠全部顯示，分「一次準備」「每週例行」兩組 */
export function flowNav(flow, current) {
  const arrow = html`<span class="flow-arrow" aria-hidden="true">${icon('right', 16)}</span>`;
  const group = (phase, label) => {
    const steps = flow.steps.filter((s) => s.phase === phase);
    return html`<div class="flow-group" role="group" aria-label="${label}">
      <span class="lbl">${label}（第 ${steps[0].num}～${steps.at(-1).num} 步）</span>
      <div class="flow-steps">${steps.map((s, i) => html`${i ? arrow : ''}${stepLink(s, current)}`)}</div></div>`;
  };
  return html`<nav class="flow" aria-label="工作流程">${group('prep', '一次準備')}${group('weekly', '每週例行')}</nav>`;
}

/** 手機（< 720px）：第二列改成一顆按鈕，點開為底部步驟選單 */
export function flowMobileButton(flow, current, open, here = false) {
  const s = flow.steps.find((x) => x.key === current);
  const right = flow.attention ? `! ${flow.attention} 項待處理` : !flow.prepDone ? `準備 ${flow.prepCount}／3` : '';
  return html`<button class="btn sm flow-m" data-action="ui-toggle" data-key="stepMenu" aria-expanded="${!!open}" aria-haspopup="dialog">${here ? '工作流程' : s ? `第 ${s.num} 步・${s.label}` : '計算設定與備份'}<span class="small">${right} ${open ? '▴' : '▾'}</span></button>`;
}

/** 配色：淺色／深色／跟隨系統（DESIGN.md §2） */
export function themeSwitch(theme = 'system') {
  const opt = (v, label, ic) => html`<button type="button" data-action="theme" data-value="${v}" aria-pressed="${theme === v}" aria-label="配色：${label}" title="配色：${label}">${icon(ic, 18)}</button>`;
  return html`<span class="seg theme-seg" role="group" aria-label="配色">${opt('light', '淺色', 'sun')}${opt('dark', '深色', 'moon')}${opt('system', '跟隨系統', 'monitor')}</span>`;
}

export function stepMenu(flow, current, scope = '', theme = 'system', folder = false) {
  const row = (s) => html`<a href="${s.route}" class="sr" aria-current="${s.key === current ? 'page' : 'false'}" data-action="close-menu">${numOf(s, current)}<span><span class="${s.key === current ? 'strong' : ''}">${s.label}</span><span class="small muted" style="display:block">${summaryOf(s, current)}</span></span></a>`;
  const weekly = flow.steps.filter((s) => s.phase === 'weekly');
  const prep = flow.steps.filter((s) => s.phase === 'prep');
  return html`<div class="sheet-back" data-action="close-menu"></div>
  <section class="sheet" role="dialog" aria-modal="true" aria-label="工作流程">
    <div class="grip" aria-hidden="true"></div>
    ${scope ? html`<button class="btn sheet-scope" data-action="scope-open"><span class="muted">0 學分檢核對象</span>&nbsp;${scope}<span class="small">挑選 ›</span></button>` : ''}
    <div class="lbl">一次準備${flow.prepDone ? '（已完成）' : ''}</div>${prep.map(row)}
    <div class="lbl">每週例行</div>${weekly.map(row)}
    <div class="sheet-theme"><span class="small muted">配色</span>${themeSwitch(theme)}</div>
    <div class="actions"><a class="btn" href="#/settings" data-action="close-menu">計算設定</a><a class="btn" href="#/settings?backup=1" data-action="close-menu">備份與還原</a>${folder ? html`<button class="btn" data-action="folder-change">${icon('folder', 18)} 更換資料夾…</button>` : ''}</div>
  </section>`;
}

/** 步驟頁首：「第 N 步，共 6 步」→ h1 → 一句說明；右邊放頁首按鈕 */
/** 有檔案可匯入的步驟都能一次選整個資料夾 */
const FOLDER_STEPS = new Set(['timetable', 'moves', 'calendar', 'leave']);
const folderButton = () => html`<label class="btn ghost" title="瀏覽器可能問「要上傳檔案嗎」：檔案只在這台電腦讀取，不會傳出去。也可以把資料夾拖進視窗。">${icon('upload', 18)} 匯入整個資料夾…<input type="file" class="hidden" data-action="import-folder" webkitdirectory multiple></label>`;

export function stepHead(key, title, desc, actions = '') {
  const s = STEPS.find((x) => x.key === key);
  return html`<div class="page-head">
    <div><span class="lbl">${s ? `第 ${s.num} 步，共 6 步` : '設定'}</span><h1>${title}</h1>${desc ? html`<p class="sub">${desc}</p>` : ''}</div>
    ${actions || FOLDER_STEPS.has(key) ? html`<div class="actions no-print">${actions}${FOLDER_STEPS.has(key) ? folderButton() : ''}</div>` : ''}
  </div>`;
}

/** 空白狀態兩張選擇卡：建議做法（accent 框＋建議標籤）與替代做法 */
export function choiceCards(recommended, alternative) {
  return html`<div class="choices">
    <section class="card choice rec"><div class="card-head"><h3>${recommended.title}</h3><span class="pill ok">建議</span></div>
      <p class="small muted">${recommended.desc}</p>${recommended.body ?? ''}<div class="actions">${recommended.action}</div></section>
    <section class="card choice"><h3>${alternative.title}</h3>
      <p class="small muted">${alternative.desc}</p>${alternative.body ?? ''}<div class="actions">${alternative.action}</div></section>
  </div>`;
}

/** 選檔按鈕：選好檔案就開預覽對話框（DESIGN.md §1 第 5 條）；調課單、缺曠檔可以一次選多個 */
/** 課表、調課單一律收 Word 和 PDF */
const ACCEPT = { tt: '.docx,.pdf', mv: '.docx,.pdf' };
export function fileButton(kind, label, accept, primary = false) {
  return html`<label class="btn ${primary ? 'primary' : ''}">${icon('upload', 18)} ${label}<input type="file" class="hidden" accept="${ACCEPT[kind] ?? accept}" data-action="import-file" data-kind="${kind}" ${MULTI_KINDS.has(kind) ? 'multiple' : ''}></label>`;
}

/** 上一步／下一步列：第一次準備起，保留到第一次有缺曠資料為止 */
export function prevNextBar(flow, current) {
  if (!flow.guide) return '';
  const i = flow.steps.findIndex((s) => s.key === current);
  if (i < 0) return '';
  const prev = flow.steps[i - 1];
  const next = flow.steps[i + 1];
  const cur = flow.steps[i];
  const ok = canGoNext(cur);
  return html`<footer class="stepbar no-print">
    ${prev ? html`<a href="${prev.route}" class="btn ghost">${icon('left', 18)} 上一步：${prev.label}</a>` : html`<span></span>`}
    <span class="small muted">${ok || !next ? '' : cur.summary?.endsWith('名單是空的') ? `${cur.summary}，貼上名單後可以繼續` : `完成「${cur.label}」後可以繼續`}</span>
    ${next ? (ok ? html`<a href="${next.route}" class="btn primary">下一步：${next.label} ${icon('right', 18)}</a>` : html`<button class="btn" disabled>下一步：${next.label} ${icon('right', 18)}</button>`) : html`<span></span>`}
  </footer>`;
}

/** 頂部「0 學分檢核對象」摘要按鈕：桌機短寫法、手機縮寫，按下開摘要浮層；浮層再進挑選對話框（DESIGN.md §5〈0 學分檢核對象〉） */
export function scopeButton(data, open = false) {
  if (!data.classes.length && !Object.keys(data.school?.classes ?? {}).length) return '';
  const total = data.classes.reduce((n, c) => n + trackedStudents(c).length, 0);
  return html`<span class="scope-wrap"><button id="scope-btn" class="btn sm scope-btn" data-action="scope-pop" aria-haspopup="dialog" aria-expanded="${!!open}" aria-label="${scopeDetail(data)}，共 ${total} 人。按下看摘要" title="${scopeDetail(data)}">
    <span class="long"><span class="muted">0 學分檢核對象</span>&nbsp;${scopeSummary(data)} ▾</span><span class="short">${scopeShort(data)} ▾</span></button>${open ? scopePopover(data) : ''}</span>`;
}

/** 摘要浮層：逐班寫「整班／挑學生」與人數，可進挑選對話框或到「班級與學生」（模擬頁 跨班總覽.html） */
export function scopePopover(data) {
  const rows = data.classes.filter((c) => (c.scope ?? 'class') !== 'none');
  return html`<div class="scope-pop" role="dialog" aria-labelledby="scope-pop-title">
    <div class="strong" id="scope-pop-title" tabindex="-1">${scopeSummary(data)}</div>
    ${rows.length ? html`<ul>${rows.map((c) => {
      const n = trackedStudents(c).length;
      const whole = c.scope !== 'students';
      return html`<li class="small"><span class="scope-tag ${whole ? 'whole' : ''}">${whole ? '整班' : '挑學生'}</span><span class="name">${c.name}${!n && !whole ? html` <span class="warn-text">! 目前不會檢核任何人</span>` : ''}</span><span class="muted">${n} 人</span></li>`;
    })}</ul>` : html`<p class="small muted">還沒有任何班級要檢核。</p>`}
    <div class="actions"><button class="btn sm" data-action="scope-open" aria-haspopup="dialog">挑選 0 學分檢核對象…</button><a class="btn sm ghost" href="#/classes" data-action="scope-pop-close">到「班級與學生」設定</a></div>
  </div>`;
}

/**
 * 頂部第一列的目前班級選單（DESIGN.md §3）：跨班（只有檢核結果有）、檢核中的班、不檢核的班、全校課表裡其他班（只看課表）
 * @param {{ label?: string, allowCross?: boolean, cross?: boolean }} opts
 */
export function classSelect(data, { label = '班級', allowCross = false, cross = false } = {}) {
  const others = Object.entries(data.school?.classes ?? {}).filter(([k]) => !data.classes.some((c) => c.classKey === k));
  if (!data.classes.length && !others.length) return '';
  const on = data.classes.filter((c) => c.scope !== 'none');
  const off = data.classes.filter((c) => c.scope === 'none');
  const isCross = allowCross && cross;
  const opt = (c) => html`<option value="${c.id}" ${!isCross && c.id === data.currentClassId ? 'selected' : ''}>${c.name}${c.scope === 'students' ? `（挑 ${trackedStudents(c).length} 位）` : c.scope === 'class' ? '（整班）' : ''}</option>`;
  return html`<select id="class-switch" class="class-pick" data-action="class-switch" aria-label="${label}" title="${label}">
    ${!isCross && !data.classes.some((c) => c.id === data.currentClassId) ? html`<option value="" disabled selected>選一班</option>` : ''}
    ${allowCross && (trackedClasses(data).length > 1 || cross) ? html`<option value="__all__" ${isCross ? 'selected' : ''}>所有 0 學分檢核對象（跨班）</option>` : ''}
    ${on.length ? html`<optgroup label="檢核中">${on.map(opt)}</optgroup>` : ''}
    ${off.length ? html`<optgroup label="不檢核">${off.map(opt)}</optgroup>` : ''}
    ${others.length ? html`<optgroup label="其他班（只看課表）">${others.map(([k, sc]) => html`<option value="school:${k}">${sc.className}</option>`)}</optgroup>` : ''}
  </select>`;
}
