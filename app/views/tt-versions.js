// 第 2 步首頁的「課表版本」表與它的視窗（看課表、比較兩版、改生效日期、刪除）。DESIGN.md §25。
import { html, raw, icon, fmtDate, wdName, periodLabel } from '../ui.js';
import { addDays } from '../model.js';
import { schoolVersions, versionAt, gridRows, startError } from '../tt-versions.js';

const md = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '未定');
const period = (g) => {
  if (!g.startDate) return '學期日期還沒設定';
  const ends = g.endDates;
  if (!ends.length) return `${md(g.startDate)} 起`;
  return ends.length === 1 ? `${md(g.startDate)}～${md(ends[0])}` : `${md(g.startDate)} 起（各班到 ${md(ends[0])}～${md(ends.at(-1))}）`;
};
const sourceName = (g) => (g.sources.length ? g.sources.join('、') : '手動建立');

export function versionsCard(app) {
  const list = schoolVersions(app.data);
  if (!list.length) return '';
  const picked = list.filter((g) => (app.ui.verPick ?? []).includes(g.startDate));
  const undo = app.ui.verUndo && app.ui.verUndo.rev === app.rev ? app.ui.verUndo : null;
  return html`<section class="card tt-school" aria-labelledby="ttv-h">
    <div class="card-head"><h2 id="ttv-h">課表版本・共 ${list.length} 版</h2><button type="button" class="btn sm no-print" data-action="ver-school-diff" ${picked.length === 2 ? '' : raw('disabled')}>${picked.length === 2 ? '比較勾選的 2 版' : `勾 2 版來比較（已勾 ${picked.length}）`}</button></div>
    ${undo ? html`<div class="note info no-print" role="status">● ${undo.text}<button type="button" class="btn sm" data-action="ver-school-undo">復原</button></div>` : ''}
    <div class="scroll"><table class="t stack tt-vers">
      <thead><tr><th class="no-print">比較</th><th>版本</th><th>生效期間</th><th>涵蓋</th><th>來源檔</th><th class="no-print">操作</th></tr></thead>
      <tbody>${list.map((g) => html`<tr>
        <td class="no-print" data-label="比較"><label class="check"><input type="checkbox" data-action="ver-school-pick" data-start="${g.startDate}" ${picked.includes(g) ? raw('checked') : ''} aria-label="比較第 ${g.no} 版"></label></td>
        <td class="td-head nw">第 ${g.no} 版</td>
        <td data-label="生效期間">${period(g)}${g.resumes ? html`<div class="small muted">到期後接回原課表</div>` : ''}</td>
        <td class="nw" data-label="涵蓋">${g.partial ? `補充（${g.classKeys.length} 班）` : `${g.classKeys.length} 班`}</td>
        <td class="l ver-src" data-label="來源檔">${sourceName(g)}${g.importedAt ? html`<div class="small muted">${fmtDate(g.importedAt.slice(0, 10), false)} 匯入</div>` : ''}</td>
        <td class="td-full no-print"><div class="actions">
          <button type="button" class="btn sm" data-action="ver-school-open" data-kind="view" data-start="${g.startDate}">看課表</button>
          <button type="button" class="btn sm ro-hide" data-action="ver-school-open" data-kind="date" data-start="${g.startDate}" ${g.startDate ? '' : raw('disabled')}>改生效日期</button>
          <button type="button" class="btn sm row-del" data-action="ver-school-open" data-kind="del" data-start="${g.startDate}">${icon('trash', 16)}刪除</button>
        </div></td></tr>`)}</tbody>
    </table></div>
    ${list.some((g) => !g.importedAt) ? html`<p class="small muted">舊資料沒記匯入日的版本，只列生效期間與來源檔。</p>` : ''}
  </section>`;
}

const nameOf = (data, key) => data.school.classes[key]?.className ?? key;
const cellsAt = (data, key, start) => versionAt(data, key, start)?.cells ?? null;

/** 視窗裡可以挑的班：比較時兩版任一有改到的班排前面；看課表只列這一版涵蓋的班 */
export function dialogClasses(data, dlg) {
  const list = schoolVersions(data);
  const g = list.find((x) => x.startDate === dlg.start);
  if (dlg.kind !== 'diff') return g?.classKeys ?? [];
  const h = list.find((x) => x.startDate === dlg.other);
  const keys = [...new Set([...(g?.classKeys ?? []), ...(h?.classKeys ?? [])])];
  const changed = (k) => gridRows(cellsAt(data, k, dlg.start), cellsAt(data, k, dlg.other)).count > 0;
  return [...keys.filter(changed), ...keys.filter((k) => !changed(k))];
}

function grid(a, b, diff) {
  const { rows, count } = gridRows(a, b);
  const cell = (d) => {
    if (!diff) return html`<td>${d.from || '—'}${d.fromTeacher ? html`<div class="small muted">${d.fromTeacher}</div>` : ''}</td>`;
    if (!d.changed) return html`<td>${d.from || '—'}</td>`;
    return d.from !== d.to ? html`<td class="chg">${d.from || '—'}→${d.to || '—'}</td>`
      : html`<td class="chg">${d.to}<div class="small">${d.fromTeacher || '—'}→${d.toTeacher || '—'}</div></td>`;
  };
  return { count, table: html`<div class="scroll"><table class="t tt-diff">
    <thead><tr><th>節</th>${[1, 2, 3, 4, 5].map((wd) => html`<th>${wdName(wd)}</th>`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr><th scope="row">${periodLabel(r.period)}</th>${r.days.map(cell)}</tr>`)}</tbody></table></div>` };
}

/** 改日期、刪除之後會怎樣（確認窗裡的警告） */
export function changeEffect(data, dlg) {
  const list = schoolVersions(data);
  const i = list.findIndex((g) => g.startDate === dlg.start);
  const g = list[i];
  if (!g) return '';
  const prev = list[i - 1];
  if (dlg.kind === 'del') {
    if (prev) return `刪除後這段期間改用第 ${prev.no} 版，應出席節數與判定會重算。`;
    if (list[i + 1]) return `刪除後這段期間改用第 ${list[i + 1].no} 版，應出席節數與判定會重算。`;
    return '刪除後這些班沒有課表，應出席節數算不出來。';
  }
  const old = g.startDate;
  const next = dlg.date;
  if (!next || next === old) return '';
  const last = (d) => md(addDays(d, -1));
  if (next > old) return prev ? `第 ${prev.no} 版會延到 ${last(next)}。${md(old)}～${last(next)} 的節數改照第 ${prev.no} 版重算。` : `${md(old)}～${last(next)} 會沒有課表可用。`;
  return `${prev ? `第 ${prev.no} 版改成只到 ${last(next)}。` : ''}${md(next)}～${last(old)} 的節數改照第 ${g.no} 版重算。`;
}

export function versionDialog(app) {
  const dlg = app.ui.verDlg;
  if (!dlg) return '';
  const data = app.data;
  const list = schoolVersions(data);
  const g = list.find((x) => x.startDate === dlg.start);
  if (!g) return '';
  const h = list.find((x) => x.startDate === dlg.other);
  const frame = (title, body, footer) => html`<div class="dialog-back no-print"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="ttv-title">
    <header><h2 id="ttv-title">${title}</h2></header><div class="body">${body}</div><footer>${footer}</footer></section></div>`;
  const close = (label = '關閉') => html`<button type="button" class="btn" data-action="ver-school-close">${label}</button>`;
  if (dlg.kind === 'date') {
    const error = dlg.date && dlg.date !== g.startDate ? startError(data, g.startDate, dlg.date) : null;
    const effect = error ? '' : changeEffect(data, dlg);
    return frame(`改第 ${g.no} 版的生效日期`, html`
      <label class="field">生效日期<input type="date" value="${dlg.date}" data-action="ver-school-date"></label>
      ${error ? html`<div class="note danger">✕ ${error}</div>` : ''}${effect ? html`<div class="note warn">! ${effect}</div>` : ''}`,
    html`${close('取消')}<button type="button" class="btn primary" data-action="ver-school-save" ${!error && dlg.date && dlg.date !== g.startDate ? '' : raw('disabled')}>儲存</button>`);
  }
  if (dlg.kind === 'del') {
    return frame(`刪除第 ${g.no} 版？`, html`<p>這一版用在 ${period(g)}，共 ${g.classKeys.length} 班。</p>
      <div class="note warn">! ${changeEffect(data, dlg)}可以復原。</div>`,
    html`${close('取消')}<button type="button" class="btn row-del confirm" data-action="ver-school-delete">確定刪除</button>`);
  }
  const keys = dialogClasses(data, dlg);
  const key = keys.includes(dlg.cls) ? dlg.cls : keys[0];
  const picker = html`<label class="field">班級<select data-action="ver-school-class">${keys.map((k) => html`<option value="${k}" ${k === key ? raw('selected') : ''}>${nameOf(data, k)}</option>`)}</select></label>`;
  if (dlg.kind === 'diff' && h) {
    const { table, count } = grid(cellsAt(data, key, g.startDate), cellsAt(data, key, h.startDate), true);
    return frame(`比較：第 ${g.no} 版 → 第 ${h.no} 版`, html`${picker}${table}
      <p class="small muted">${count ? `有變的格子標黃，寫「舊→新」。共 ${count} 格不同。` : '這一班這兩版的課表相同。'}</p>`, close());
  }
  return frame(`第 ${g.no} 版的課表`, html`${picker}<p class="small muted">${period(g)}</p>${grid(cellsAt(data, key, g.startDate), undefined, false).table}`,
    html`${close()}<button type="button" class="btn" data-action="ver-school-edit" data-key="${key}">到這班的課表頁修改</button>`);
}
