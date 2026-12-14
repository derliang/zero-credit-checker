// 班級與學生：自訂班級、學生名單增刪改、整批貼上、座號自動編號
import { html, esc } from '../ui.js';
import { SCOPES, trackedStudents, duplicateMessages } from '../model.js';

const GRADE_COLOR = { 10: 'var(--grade-10)', 11: 'var(--grade-11)', 12: 'var(--grade-12)' };

/** 解析貼上的名單：每行一位；欄位可為 學號、座號、姓名 任意順序，缺的留空 */
export function parseRoster(text) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = line.split(/\t|,|，/).map((s) => s.trim());
    const tokens = cells.length > 1 ? cells : line.trim().split(/\s+/);
    const r = { studentNo: '', seat: null, name: '' };
    for (const t of tokens) {
      if (!t) continue;
      if (/^\d{1,2}$/.test(t) && r.seat == null) r.seat = Number(t);
      else if (/^[A-Za-z]?\d{3,}$/.test(t) && !r.studentNo) r.studentNo = t;
      else if (!r.name) r.name = t;
    }
    if (/^(座號|學號|姓名)$/.test(r.name)) continue; // 標題列
    if (r.name || r.studentNo) rows.push(r);
  }
  return rows;
}

/** 補座號：缺的依序接在最大座號後面 */
export function fillSeats(existing, rows) {
  let max = Math.max(0, ...existing.map((s) => Number(s.seat) || 0), ...rows.map((r) => Number(r.seat) || 0));
  return rows.map((r) => (r.seat == null ? { ...r, seat: ++max, autoSeat: true } : r));
}

/** 統計對象摘要：一班時「高一甲班＋3 位學生（15 人）」，多班時「3 班＋5 位學生（112 人）」 */
export function scopeSummary(data) {
  const whole = data.classes.filter((c) => c.scope === 'class');
  const picked = data.classes.filter((c) => c.scope === 'students');
  const pickedN = picked.reduce((n, c) => n + trackedStudents(c).length, 0);
  const total = data.classes.reduce((n, c) => n + trackedStudents(c).length, 0);
  if (!whole.length && !pickedN) return '尚未設定統計對象';
  // 寫法依設計規範 §5〈統計對象〉頂部摘要：短寫法；整班／個別的區別放在 scopeDetail（浮層與 aria-label）
  const head = whole.length === 1 ? whole[0].name : whole.length ? `${whole.length} 班` : '';
  return `${head}${head && pickedN ? '＋' : ''}${pickedN ? `${pickedN} 位學生` : ''}（${total} 人）`;
}

/** 摘要的詳細說明（title、aria-label 用）：逐班寫整班或挑學生與人數 */
export function scopeDetail(data) {
  const parts = data.classes.filter((c) => c.scope !== 'none' && trackedStudents(c).length)
    .map((c) => `${c.name}${c.scope === 'class' ? '整班' : '挑學生'} ${trackedStudents(c).length} 人`);
  return parts.length ? `統計對象：${parts.join('；')}` : '尚未設定統計對象';
}

/** 統計對象設定：全校課表裡的每一班＋已有班級資料的班，三種狀態「不統計／整班／挑學生」 */
function scopeCard(app) {
  const d = app.data;
  const keys = [...new Set([...Object.keys(d.school?.classes ?? {}), ...d.classes.map((c) => c.classKey)])];
  if (!keys.length) return '';
  // 依全校課表的匯入順序（課表檔的班級順序），沒有課表的班接在後面
  const rows = keys.map((k) => ({ k, rec: d.classes.find((c) => c.classKey === k), sc: d.school?.classes?.[k] }));
  return html`<section class="card">
    <div class="card-head"><h2>統計對象</h2><span class="pill info" title="${scopeDetail(d)}" aria-label="${scopeDetail(d)}">${scopeSummary(d)}</span></div>
    ${duplicateMessages(d).map((m) => html`<div class="note warn">! ${m}</div>`)}
    <p class="small">全校課表裡的每一班都列在這裡。可以整班統計，也可以只挑個別學生（跨班挑：在不同班各挑幾位）。不統計的班仍保留課表、調課，可在「課表與調課」查看；名單與請假紀錄也會保留，只是不計算。</p>
    <div class="scroll"><table class="t">
      <thead><tr><th>班級</th><th>統計對象</th><th>被統計</th><th>課表</th></tr></thead>
      <tbody>${rows.map(({ k, rec, sc }) => { const scope = rec?.scope ?? 'none'; return html`<tr>
        <td>${rec ? html`<a href="#/classes" data-action="class-pick" data-id="${esc(rec.id)}">${rec.name}</a>` : sc?.className ?? k}</td>
        <td><div class="seg" role="group" aria-label="${esc(sc?.className ?? rec?.name ?? k)} 統計對象">${['none', 'class', 'students'].map((v) => [v, SCOPES[v]]).map(([v, l]) => html`<button aria-pressed="${scope === v}" data-action="scope-set" data-key="${esc(k)}" data-value="${v}">${l}</button>`)}</div></td>
        <td class="small">${rec ? `${trackedStudents(rec).length} 人${rec.scope === 'students' ? `／名單 ${rec.students.length} 人` : ''}` : '—'}</td>
        <td class="small">${sc?.timetableVersions?.length ? `${sc.timetableVersions.length} 個版本・調課 ${sc.moves.length} 筆${sc.moves.some((m) => m.pending) ? `（${sc.moves.filter((m) => m.pending).length} 待確認）` : ''}` : html`<span class="muted">沒有課表</span>`}</td>
      </tr>`; })}</tbody></table></div>
  </section>`;
}

export function classesView(app) {
  const cls = app.data.classes.find((c) => c.id === app.data.currentClassId);
  const pasteRows = app.ui.pastePreview;
  const picking = cls?.scope === 'students';
  const tracked = new Set(cls ? trackedStudents(cls).map((s) => s.id) : []);
  return html`<div class="page">
    <div class="page-head"><div><h1>班級與學生</h1><p class="sub">課表、調課、行事曆全校共用一份；每班有自己的統計對象、學生名單、請假紀錄與學分設定。學期與計算設定全部班級共用。</p></div>
      <div class="actions"><input type="text" id="new-class" placeholder="班級名稱，例如：高一甲班" style="width:200px"><button class="btn primary" data-action="class-add">＋ 新增班級</button></div></div>
    ${(app.data.school?.notes ?? []).map((n) => html`<div class="note warn">! ${n}</div>`)}
    ${scopeCard(app)}
    <div class="cols">
      <nav class="card side list-nav" aria-label="班級" style="gap:4px;padding:12px;flex:1 1 240px">
        ${app.data.classes.length ? app.data.classes.map((c) => html`<a href="#/classes" data-action="class-pick" data-id="${esc(c.id)}" aria-current="${c.id === cls?.id}">
          <span class="avatar" style="background:${GRADE_COLOR[c.grade] ?? 'var(--info)'}">${c.name.replace(/^高[一二三]/, '').slice(0, 1) || '班'}</span><span style="flex:1">${c.name}</span><span class="small muted">${c.scope === 'none' ? '不統計' : c.scope === 'students' ? `挑 ${trackedStudents(c).length} 位` : `${c.students.length} 人`}</span></a>`) : html`<p class="muted" style="padding:8px">還沒有班級。</p>`}
      </nav>
      ${cls ? html`<section class="card main">
        <div class="toolbar">
          <label class="field">班級名稱<input type="text" value="${esc(cls.name)}" data-action="class-field" data-key="name"></label>
          <label class="field">年級<select data-action="class-field" data-key="grade">${[['', '—'], [10, '高一'], [11, '高二'], [12, '高三']].map(([v, l]) => html`<option value="${v}" ${String(cls.grade ?? '') === String(v) ? 'selected' : ''}>${l}</option>`)}</select></label>
          <label class="field">導師<input type="text" value="${esc(cls.homeroomTeacher ?? '')}" data-action="class-field" data-key="homeroomTeacher"></label>
          <button class="btn sm danger" data-action="class-del" style="align-self:flex-end">${app.ui.confirmDelClass === cls.id ? '再按一次確定刪除（含課表與請假紀錄）' : '刪除班級'}</button>
        </div>
        ${picking ? html`<div class="note info">● 這班「挑學生」：只統計下表勾選的學生。名單可以只放要統計的幾位，不必輸入全班；新增或貼上的學生預設勾選。</div>`
          : cls.scope === 'none' ? html`<div class="note warn">! 這班不統計。名單與請假紀錄保留，但不計算。到上方「統計對象」改成整班或挑學生。</div>` : ''}
        <div class="card-head"><h2>學生名單・${cls.students.length} 人${picking ? `（統計 ${tracked.size} 位）` : ''}</h2>
          <div class="actions">
            <label class="check"><input type="checkbox" data-action="set-check" data-key="autoSeat" ${app.data.settings.autoSeat ? 'checked' : ''}> 座號自動編號</label>
            <button class="btn" data-action="student-add">＋ 新增一位</button>
            <button class="btn" data-action="seat-renumber">依目前順序重編座號</button>
          </div></div>
        <div style="border:2px dashed var(--line-strong);border-radius:var(--radius-md);padding:12px;background:var(--surface-sunk);display:flex;flex-direction:column;gap:8px">
          <h3>整批貼上</h3>
          <p class="small">從 Excel 或校務系統複製「學號、座號、姓名」貼在下面，一行一位，欄位順序不拘；缺的欄位留空。</p>
          <textarea id="paste-roster" aria-label="貼上學生名單" placeholder="9150101	1	王小明">${app.ui.pasteText ?? ''}</textarea>
          ${pasteRows ? html`<div class="note ${pasteRows.some((r) => !r.name || r.autoSeat || r.seat == null || !r.studentNo) ? 'warn' : 'ok'}">預覽 ${pasteRows.length} 位：${pasteRows.slice(0, 8).map((r) => `${r.seat ?? '（無座號）'}${r.autoSeat ? '＊' : ''} ${r.studentNo || '（無學號）'} ${r.name || '（無姓名）'}`).join('；')}${pasteRows.length > 8 ? ' …' : ''}${pasteRows.some((r) => r.autoSeat) ? '。＊為自動編的座號' : ''}</div>` : ''}
          <div class="actions"><button class="btn" data-action="paste-preview">預覽</button><button class="btn primary" data-action="paste-apply" ${pasteRows?.length ? '' : 'disabled'}>加入名單${pasteRows?.length ? `（${pasteRows.length} 位）` : ''}</button></div>
        </div>
        ${cls.students.length ? html`<div class="scroll"><table class="t" style="min-width:560px">
          <thead><tr>${picking ? html`<th style="width:64px">統計</th>` : ''}<th style="width:100px">座號</th><th>學號</th><th>姓名</th><th></th></tr></thead>
          <tbody>${[...cls.students].sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999)).map((s) => html`<tr>
            ${picking ? html`<td><input type="checkbox" data-action="track-student" data-id="${esc(s.id)}" ${tracked.has(s.id) ? 'checked' : ''} aria-label="統計 ${esc(s.name)}"></td>` : ''}
            <td><input type="number" min="1" value="${s.seat ?? ''}" aria-label="座號" data-action="student-field" data-id="${esc(s.id)}" data-key="seat" style="width:80px"></td>
            <td><input type="text" value="${esc(s.studentNo ?? '')}" aria-label="學號" data-action="student-field" data-id="${esc(s.id)}" data-key="studentNo"></td>
            <td><input type="text" value="${esc(s.name ?? '')}" aria-label="姓名" data-action="student-field" data-id="${esc(s.id)}" data-key="name"></td>
            <td><button class="btn sm danger" data-action="student-del" data-id="${esc(s.id)}">${app.ui.confirmDelStudent === s.id ? '確定刪除？' : '刪除'}</button></td></tr>`)}</tbody>
        </table></div>` : html`<div class="empty-state">還沒有學生，可以整批貼上或逐一新增。</div>`}
      </section>` : html`<section class="card main empty-state">先在右上角新增班級，或到「匯入資料」匯入課表時自動建立班級。</section>`}
    </div>
  </div>`;
}
