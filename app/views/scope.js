// 第 1、8 項：頁首「目前查看」是全站唯一的範圍控制。頁內不再有第二個範圍切換，
// 只在範圍內再縮小，並在標題旁標「範圍：全校／某班」。
import { html } from '../ui.js';
import { trackedStudents } from '../model.js';
import { homeroomTag } from '../homeroom.js';

/** 標題旁的範圍標籤 */
export const scopeTag = (label) => (label ? html`<span class="scope-tag">範圍：${label}<span class="scope-how">（頁首可改）</span></span>` : '');

/** 目前範圍的名稱：全校、某年級、某班 */
export function scopeLabel(app, cls, scoped = {}) {
  if (scoped.cross) return scoped.pseudo?.name || '全校';
  return cls ? `${cls.name}${homeroomTag(app.data, cls)}` : '';
}

/**
 * 全校共用的資料，頁首選了一班時自動只列該班相關的；一鍵回全校（第 8 項）
 * @param {string} name 班名  n 本班筆數  total 全校筆數  unit 單位
 */
export const onlyNote = (name, n, total, unit = '筆') => html`<div class="note info scope-only no-print" role="status">● 只顯示${name}相關，共 ${n} ${unit}／全校 ${total} ${unit}。<button type="button" class="btn sm" data-action="view-school">改看全校</button></div>`;

/**
 * 只能一班一班看的頁（課表、週課表補登、班級設定）在全校範圍時：列出各班，點一班就把頁首切到那一班
 * @param {object[]} classes 班級（data.classes 的元素）
 */
export function classPicker(classes, { title, hint = '', note = (c) => `${trackedStudents(c).length} 人`, action = 'pick-class' } = {}) {
  if (!classes.length) return '';
  return html`<section class="card class-pick-card">
    <div class="card-head"><h2>${title}</h2><span class="small muted">共 ${classes.length} 班</span></div>
    ${hint ? html`<p class="small muted">${hint}</p>` : ''}
    <div class="class-grid">${classes.map((c) => html`<button type="button" class="btn class-cell" data-action="${action}" data-id="${c.id}"><b>${c.name}</b><small>${note(c)}</small></button>`)}</div>
  </section>`;
}
