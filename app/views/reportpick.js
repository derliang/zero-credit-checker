// 缺課明細表「選擇項目」面板（設計稿 1a，使用者 2026-12-06 選定）：
// 原本的下載按鈕維持完整版；按「選擇項目…」開這個面板，基本資料一定包含，其餘項目可勾選。
import { fileLabel, fmtClass } from '../filebtn.js';
import { REPORT_SECTIONS } from '../../src/report/index.js';
import { pickAll, pickToggle } from '../pickall.js';
import { html, modeLabel, officialOf } from '../ui.js';
import { staleReason } from '../originals.js';
import { staleNote } from './originals.js';

export const DEFAULT_CUSTOM_SECTIONS = ['conclusion', 'crossing', 'weekly', 'signoff'];

/** 目前勾選的區塊（自選時）；記在計算設定裡，下次沿用 */
export function customSections(data) {
  const s = data.settings.reportSections;
  return Array.isArray(s) ? s.filter((k) => REPORT_SECTIONS.some((x) => x.key === k)) : [...DEFAULT_CUSTOM_SECTIONS];
}

/** 下載時傳給報表的 sections（undefined＝完整版） */
export function pickedSections(app) {
  if (app.ui.pickMode !== 'custom') return undefined;
  const on = customSections(app.data);
  return on.length === REPORT_SECTIONS.length ? undefined : on;
}

const SCOPE_TITLE = { subject: '本科缺課明細表', student: '本生各科缺課明細表', flagged: '已達 1/3 科目的缺課明細表' };

/** 目前勾選的科目（p.off＝取消勾選的科目） */
export const pickedSubjects = (pick, subjects) => subjects.filter((s) => !(pick?.off ?? []).includes(s));

/** @param subjects 這次可以挑的科目（單一科目的匯出不用挑，給空陣列） */
export function reportPickView(app, subjects = []) {
  const p = app.ui.pick;
  if (!p) return '';
  const chosen = pickedSubjects(p, subjects);
  const custom = app.ui.pickMode === 'custom';
  const on = new Set(customSections(app.data));
  const full = !custom || on.size === REPORT_SECTIONS.length;
  const word = app.ui.pickWord !== false;
  const excel = app.ui.pickExcel !== false;
  return html`<div class="pick-layer no-print" role="dialog" aria-modal="false" aria-labelledby="pick-title">
    <div class="pick-dim" data-action="pick-close"></div>
    <section class="pick">
      <div class="pick-row"><h3 id="pick-title" tabindex="-1">報告內容<span class="small muted">・${SCOPE_TITLE[p.scope] ?? ''}</span></h3>
        <div class="seg" role="group" aria-label="版本">
          <button data-action="pick-mode" data-value="full" aria-pressed="${!custom}">完整版</button>
          <button data-action="pick-mode" data-value="custom" aria-pressed="${custom}">自訂內容</button>
        </div></div>
      ${staleNote(app)}
      <p class="small muted">依「${modeLabel(officialOf(app.data))}」（正式）。要改算法，到「設定」。</p>
      ${subjects.length ? html`<h4 class="pick-h">科目</h4>
        <div class="pick-row">${pickToggle('pick-subj-all', chosen.length, subjects.length, { unit: '科', what: '要匯出的科目' })}</div>
        <div class="pick-subjects">${subjects.map((s) => html`<label class="pick-item"><input type="checkbox" data-action="pick-subj" data-key="${s}" ${chosen.includes(s) ? 'checked' : ''}>${s}</label>`)}</div>
        <h4 class="pick-h">報告項目</h4>` : ''}
      ${custom ? html`<div class="pick-list">
          <label class="pick-item fixed"><input type="checkbox" checked disabled>基本資料<span class="pill info pick-tag">一定包含</span></label>
          ${REPORT_SECTIONS.map((x) => html`<label class="pick-item"><input type="checkbox" data-action="pick-sec" data-key="${x.key}" ${on.has(x.key) ? 'checked' : ''}>${x.label}</label>`)}
        </div>
        <div class="pick-row">${pickToggle('pick-all', on.size, REPORT_SECTIONS.length, { what: '報告項目' })}</div>`
        : html`<p class="note info">● 完整版包含全部 ${REPORT_SECTIONS.length} 個項目，與「下載 Word／Excel」按鈕相同。</p>`}
      ${custom && !full ? html`<p class="note warn">! 檔名與報告首頁會標示「選擇版」；未選的工作表，Excel 公式改存數值。</p>` : ''}
      <div class="pick-row"><span class="actions" data-pick="pick-format">${pickAll('pick-format', { what: '格式', unit: '種' })}
        <label class="check"><input type="checkbox" data-action="pick-format" data-key="pickWord" ${word ? 'checked' : ''}>Word</label>
        <label class="check"><input type="checkbox" data-action="pick-format" data-key="pickExcel" ${excel ? 'checked' : ''}>Excel</label></span></div>
      <div class="pick-row"><button class="btn" data-action="pick-close">取消</button>
        <button class="btn ${word !== excel ? fmtClass(word ? 'word' : 'excel') : 'primary'}" data-action="pick-download" ${!staleReason(app.data) && (word || excel) && (!subjects.length || chosen.length) ? '' : 'disabled'}>${fileLabel(word !== excel ? (word ? 'word' : 'excel') : p.scope === 'subject' ? 'files' : 'zip', full ? '完整版' : '選擇版')}${subjects.length && chosen.length < subjects.length ? `（${chosen.length} 科）` : ''}</button></div>
    </section>
  </div>`;
}
