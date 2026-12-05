// 班級與學生：自訂班級、學生名單增刪改、整批貼上、座號自動編號
import { html, esc } from '../ui.js';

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

export function classesView(app) {
  const cls = app.data.classes.find((c) => c.id === app.data.currentClassId);
  const pasteRows = app.ui.pastePreview;
  return html`<div class="page">
    <div class="page-head"><div><h1>班級與學生</h1><p class="sub">每個班級有自己的課表、調課、行事曆標記、學生與請假紀錄。學期與計算設定全部班級共用。</p></div>
      <div class="actions"><input type="text" id="new-class" placeholder="班級名稱，例如：高一甲班" style="width:200px"><button class="btn primary" data-action="class-add">＋ 新增班級</button></div></div>
    <div class="cols">
      <nav class="card side list-nav" aria-label="班級" style="gap:4px;padding:12px;flex:1 1 240px">
        ${app.data.classes.length ? app.data.classes.map((c) => html`<a href="#/classes" data-action="class-pick" data-id="${esc(c.id)}" aria-current="${c.id === cls?.id}">
          <span class="avatar" style="background:${GRADE_COLOR[c.grade] ?? 'var(--info)'}">${c.name.replace(/^高[一二三]/, '').slice(0, 1) || '班'}</span><span style="flex:1">${c.name}</span><span class="small muted">${c.students.length} 人</span></a>`) : html`<p class="muted" style="padding:8px">還沒有班級。</p>`}
      </nav>
      ${cls ? html`<section class="card main">
        <div class="toolbar">
          <label class="field">班級名稱<input type="text" value="${esc(cls.name)}" data-action="class-field" data-key="name"></label>
          <label class="field">年級<select data-action="class-field" data-key="grade">${[['', '—'], [10, '高一'], [11, '高二'], [12, '高三']].map(([v, l]) => html`<option value="${v}" ${String(cls.grade ?? '') === String(v) ? 'selected' : ''}>${l}</option>`)}</select></label>
          <label class="field">導師<input type="text" value="${esc(cls.homeroomTeacher ?? '')}" data-action="class-field" data-key="homeroomTeacher"></label>
          <button class="btn sm danger" data-action="class-del" style="align-self:flex-end">${app.ui.confirmDelClass === cls.id ? '再按一次確定刪除（含課表與請假紀錄）' : '刪除班級'}</button>
        </div>
        <div class="card-head"><h2>學生名單・${cls.students.length} 人</h2>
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
          <thead><tr><th style="width:100px">座號</th><th>學號</th><th>姓名</th><th></th></tr></thead>
          <tbody>${[...cls.students].sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999)).map((s) => html`<tr>
            <td><input type="number" min="1" value="${s.seat ?? ''}" aria-label="座號" data-action="student-field" data-id="${esc(s.id)}" data-key="seat" style="width:80px"></td>
            <td><input type="text" value="${esc(s.studentNo ?? '')}" aria-label="學號" data-action="student-field" data-id="${esc(s.id)}" data-key="studentNo"></td>
            <td><input type="text" value="${esc(s.name ?? '')}" aria-label="姓名" data-action="student-field" data-id="${esc(s.id)}" data-key="name"></td>
            <td><button class="btn sm danger" data-action="student-del" data-id="${esc(s.id)}">${app.ui.confirmDelStudent === s.id ? '確定刪除？' : '刪除'}</button></td></tr>`)}</tbody>
        </table></div>` : html`<div class="empty-state">還沒有學生，可以整批貼上或逐一新增。</div>`}
      </section>` : html`<section class="card main empty-state">先在右上角新增班級，或到「匯入資料」匯入課表時自動建立班級。</section>`}
    </div>
  </div>`;
}
