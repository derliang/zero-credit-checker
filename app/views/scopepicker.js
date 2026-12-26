// 挑選 0 學分檢核對象對話框（DESIGN.md §5〈0 學分檢核對象〉、模擬頁 檢核對象挑選.html）。
// 桌機：置中對話框，左欄依班級（每班三態、可展開勾學生）或搜尋結果，右欄已選；手機：底部面板，三個分頁。
import { html } from '../ui.js';
import { scopeClassKeys, draftClassCount, draftTotal, draftSelected, searchStudents } from '../scope.js';

const SCOPES = [['none', '不檢核'], ['class', '整班'], ['students', '挑學生']];

export function scopePicker(app) {
  const ui = app.ui; const d = app.data; const draft = ui.scopeDraft;
  if (!draft) return '';
  const q = ui.scopeQuery ?? '';
  const tab = ui.scopeTab ?? 'classes';
  const total = draftTotal(d, draft);
  const grade = ui.scopeGrade ?? '';
  const onlySel = ui.scopeOnlySel ?? false;
  const keys = scopeClassKeys(d).filter((k) => {
    const sc = d.school?.classes?.[k]; const rec = d.classes.find((c) => c.classKey === k);
    const g = rec?.grade ?? (sc?.grade != null ? sc.grade + 9 : null);
    if (grade && String(g) !== grade) return false;
    if (onlySel && (draft[k]?.scope ?? 'none') === 'none') return false;
    return true;
  });
  const grades = [...new Set(scopeClassKeys(d).map((k) => d.classes.find((c) => c.classKey === k)?.grade ?? (d.school?.classes?.[k]?.grade != null ? d.school.classes[k].grade + 9 : null)).filter((g) => g != null))].sort();
  const rosterTotal = d.classes.reduce((n, c) => n + (c.students?.length ?? 0), 0);
  const sel = draftSelected(d, draft);

  const classRow = (k) => {
    const rec = d.classes.find((c) => c.classKey === k);
    const name = rec?.name ?? d.school?.classes?.[k]?.className ?? k;
    const dk = draft[k] ?? { scope: 'none', ids: [] };
    const n = rec?.students?.length ?? 0;
    const open = (ui.scopeOpenKeys ?? []).includes(k);
    const count = dk.scope === 'class' ? `整班 ${n} 人` : dk.scope === 'students' ? `已選 ${draftClassCount(d, draft, k)}／${n} 人` : n ? `${n} 人` : '沒有名單';
    const ids = new Set(dk.ids);
    return html`<div class="sp-class ${dk.scope === 'students' && !draftClassCount(d, draft, k) ? 'row-warn' : ''}">
      <div class="sp-row">
        <span class="${dk.scope === 'none' ? '' : 'b'} sp-name">${name}</span><span class="small muted">${count}</span>
        <div class="seg sm" role="radiogroup" aria-label="${name} 檢核方式">${SCOPES.map(([v, l]) => html`<button role="radio" aria-checked="${dk.scope === v}" aria-pressed="${dk.scope === v}" data-action="scope-seg" data-key="${k}" data-value="${v}">${l}</button>`)}</div>
        <button class="btn ghost sm" data-action="scope-expand" data-key="${k}" aria-expanded="${open}" aria-label="${open ? '收起' : '展開'}${name}學生">${open ? '▾' : '▸'}</button>
      </div>
      ${open ? html`<div class="sp-students">
        ${n ? (rec.students ?? []).map((s) => html`<label class="check"><input type="checkbox" data-action="scope-stu" data-key="${k}" data-id="${s.id}" ${dk.scope === 'class' || ids.has(s.id) ? 'checked' : ''} ${dk.scope === 'class' ? 'disabled' : ''}> <span class="small muted">${s.seat ?? ''}</span><span class="${ids.has(s.id) ? 'b' : ''}">${s.name}</span><span class="small muted">${s.studentNo ?? ''}</span></label>`)
          : html`<p class="small muted">這班還沒有名單。</p>`}
        <div class="actions"><a class="btn sm" href="#/classes" data-action="scope-goto-class" data-key="${k}">${n ? '新增學生、貼上名單…' : '到「班級與學生」貼上名單…'}</a><span class="small muted">名單可以只放被挑的幾位</span></div>
        ${dk.scope === 'class' ? html`<p class="small muted">整班檢核：之後轉入的學生也會自動算進來。要只算幾位，請改成「挑學生」。</p>` : ''}
      </div>` : ''}
    </div>`;
  };

  const hits = q ? searchStudents(d, q) : [];
  const searchList = html`<div class="lbl">全校符合「${q}」：${hits.length} 人</div>
    ${hits.slice(0, 60).map(({ key, className, student: s }) => {
      const dk = draft[key] ?? { scope: 'none', ids: [] };
      const on = dk.scope === 'class' || dk.ids.includes(s.id);
      return html`<label class="check sp-hit"><input type="checkbox" data-action="scope-stu" data-key="${key}" data-id="${s.id}" ${on ? 'checked' : ''} ${dk.scope === 'class' ? 'disabled' : ''}><span><span class="${on ? 'b' : ''}">${s.name}</span> <span class="small muted">${className}・${s.seat ?? '—'} 號${s.studentNo ? `・${s.studentNo}` : ''}</span></span>${dk.scope === 'class' ? html`<span class="tag">整班</span>` : on ? html`<span class="tag">已選</span>` : ''}</label>`;
    })}
    ${hits.length > 60 ? html`<div class="small muted">⋯ 另外 ${hits.length - 60} 人，請再打幾個字</div>` : ''}
    ${!hits.length ? html`<p class="small muted">找不到。只能搜尋已有名單的班級。</p>` : ''}`;

  const selPanel = html`<div class="card-head"><h3>已選 ${total} 人</h3><button class="btn ghost sm" data-action="scope-clear" ${sel.length ? '' : 'disabled'}>全部清除</button></div>
    ${sel.length ? sel.map((x) => x.kind === 'class'
      ? html`<div class="sp-sel"><span class="tag">整班</span><span class="b">${x.name}</span><span class="small muted">${x.count} 人</span><button class="btn ghost sm" data-action="scope-remove" data-key="${x.key}" aria-label="移除${x.name}">✕</button></div>`
      : html`<div class="sp-sel col"><div><span class="tag">個別</span> <span class="b">${x.name}</span> <span class="small muted">${x.count} 人</span>${!x.count ? html` <span class="small">! 這班目前不會檢核任何人</span>` : ''}</div>
          <div class="chips">${x.students.map((s) => html`<span class="chip">${s.seat ?? ''} ${s.name} <button class="btn ghost sm" data-action="scope-remove" data-key="${x.key}" data-id="${s.id}" aria-label="移除${s.name}">✕</button></span>`)}${!x.count ? html`<button class="btn ghost sm" data-action="scope-remove" data-key="${x.key}">移除這班</button>` : ''}</div></div>`)
      : html`<p class="small muted">還沒有選任何人。</p>`}
    <p class="small muted">判定、報表、缺曠驗算都只算這 ${total} 人；全校課表與調課照樣全部讀入。</p>`;

  return html`<div class="dialog-back" data-action="scope-backdrop">
    <section class="dialog sp" role="dialog" aria-modal="true" aria-labelledby="sp-title" data-tab="${tab}">
      <header>
        <div class="card-head"><h2 id="sp-title" tabindex="-1">挑選 0 學分檢核對象</h2><span class="small muted sp-desk">每班選「不檢核」「整班」或「挑學生」</span><span class="small muted sp-mob">已選 ${total} 人</span><button class="btn ghost sm" data-action="scope-close" aria-label="關閉">✕</button></div>
        <div class="seg sp-tabs" role="tablist" aria-label="檢視">${[['classes', '依班級'], ['search', '搜尋學生'], ['selected', `已選 ${total}`]].map(([v, l]) => html`<button role="tab" aria-selected="${tab === v}" aria-pressed="${tab === v}" data-action="scope-tab" data-value="${v}">${l}</button>`)}</div>
        <div class="toolbar">
          <input type="search" id="scope-q" data-action="scope-search" value="${q}" placeholder="搜尋姓名、學號或座號" aria-label="搜尋全校學生" style="flex:1 1 200px">
          <select data-action="scope-filter" data-key="grade" aria-label="年級"><option value="">全部年級</option>${grades.map((g) => html`<option value="${g}" ${String(g) === grade ? 'selected' : ''}>${['', '', '', '', '', '', '', '初一', '初二', '初三', '高一', '高二', '高三'][g] ?? g}</option>`)}</select>
          <select data-action="scope-filter" data-key="only" aria-label="顯示"><option value="" ${onlySel ? '' : 'selected'}>全部班級</option><option value="1" ${onlySel ? 'selected' : ''}>只看已選</option></select>
        </div>
      </header>
      <div class="body sp-body">
        <div class="sp-left">
          ${q ? searchList : html`<div class="sp-classes"><div class="lbl">全校 ${scopeClassKeys(d).length} 班・名單 ${rosterTotal} 人</div>${keys.length ? keys.map(classRow) : html`<p class="small muted">${scopeClassKeys(d).length ? '沒有符合的班級。' : '還沒有班級。先在「班級與學生」新增班級或匯入全校課表。'}</p>`}</div><p class="small muted sp-hint">輸入姓名、學號或座號，搜尋全校已有名單的學生。</p>`}
        </div>
        <div class="sp-right">${selPanel}</div>
      </div>
      <footer><span class="small muted">套用後所有判定立刻重算。</span><button class="btn" data-action="scope-close">取消</button><button class="btn primary" data-action="scope-apply">套用（${total} 人）</button></footer>
    </section>
  </div>`;
}
