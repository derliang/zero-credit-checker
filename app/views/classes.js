// 班級與學生：自訂班級、學生名單增刪改、整批貼上、座號自動編號
import { html, esc } from '../ui.js';
import { stepHead, choiceCards, fileButton } from './shell.js';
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
  const emptyPicks = d.classes.filter((c) => c.scope === 'students' && !trackedStudents(c).length);
  return html`<section class="card">
    <div class="card-head"><h2>統計對象</h2><span class="pill info" title="${scopeDetail(d)}" aria-label="${scopeDetail(d)}">${scopeSummary(d)}</span><button class="btn sm" data-action="scope-open" aria-haspopup="dialog">挑選統計對象…</button></div>
    ${duplicateMessages(d).map((m) => html`<div class="note warn">! ${m}</div>`)}
    ${emptyPicks.length ? html`<div class="note warn">! ${emptyPicks.map((c) => c.name).join('、')}選了「挑學生」但沒有勾任何人，這班目前不會統計任何人。</div>` : ''}
    <p class="small">全校課表裡的每一班都列在這裡。可以整班統計，也可以只挑個別學生（跨班挑：在不同班各挑幾位）。不統計的班仍保留課表、調課，可在「課表與調課」查看；名單與請假紀錄也會保留，只是不計算。</p>
    <div class="scroll"><table class="t">
      <thead><tr><th>班級</th><th>統計對象</th><th>被統計</th><th>課表</th></tr></thead>
      <tbody>${rows.map(({ k, rec, sc }) => { const scope = rec?.scope ?? 'none'; return html`<tr class="${scope === 'students' && !trackedStudents(rec).length ? 'row-warn' : ''}">
        <td>${rec ? html`<a href="#/classes" data-action="class-pick" data-id="${esc(rec.id)}">${rec.name}</a>` : sc?.className ?? k}</td>
        <td><div class="seg" role="group" aria-label="${esc(sc?.className ?? rec?.name ?? k)} 統計對象">${['none', 'class', 'students'].map((v) => [v, SCOPES[v]]).map(([v, l]) => html`<button aria-pressed="${scope === v}" data-action="scope-set" data-key="${esc(k)}" data-value="${v}">${l}</button>`)}</div></td>
        <td class="small">${rec ? `${trackedStudents(rec).length} 人${rec.scope === 'students' ? `／名單 ${rec.students.length} 人` : ''}` : '—'}</td>
        <td class="small">${sc?.timetableVersions?.length ? `${sc.timetableVersions.length} 個版本・調課 ${sc.moves.length} 筆${sc.moves.some((m) => m.pending) ? `（${sc.moves.filter((m) => m.pending).length} 待確認）` : ''}` : html`<span class="muted">沒有課表</span>`}</td>
      </tr>`; })}</tbody></table></div>
  </section>`;
}

export function classesView(app) {
  if (!app.data.classes.length && !Object.keys(app.data.school?.classes ?? {}).length) {
    return html`<div class="page">${stepHead('classes', '先決定要統計誰', '匯入學校的全校課表，再選要統計的班級；也可以先手動新增班級。')}
      ${choiceCards(
        { title: '匯入全校課表', desc: '建立全校每天的正式課表，再勾選要統計的班級。第 2 步課表同時完成。', action: fileButton('tt', '匯入課表檔…', '.docx', true) },
        { title: '手動新增班級', desc: '課表之後再匯入或逐格填寫。', body: html`<label class="field">班級名稱<input type="text" id="new-class" placeholder="例如：高一甲班"></label>`, action: html`<button class="btn" data-action="class-add">新增</button>` },
      )}
    </div>`;
  }
  const cls = app.data.classes.find((c) => c.id === app.data.currentClassId);
  const pasteRows = app.ui.pastePreview;
  const picking = cls?.scope === 'students';
  const tracked = new Set(cls ? trackedStudents(cls).map((s) => s.id) : []);
  return html`<div class="page">
    ${stepHead('classes', '班級與學生', '先決定要統計誰：整班或只挑幾位學生。課表、調課、行事曆全校共用一份；每班有自己的名單、請假紀錄與學分設定。', html`<input type="text" id="new-class" aria-label="新班級名稱" placeholder="班級名稱，例如：高一甲班" style="width:200px"><button class="btn" data-action="class-add">＋ 新增班級</button>${fileButton('tt', '匯入全校課表…', '.docx', true)}`)}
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
          <div class="paste-pair">
            <div>
              <label for="paste-roster" class="small">從 Excel 或校務系統複製「學號、座號、姓名」貼在這裡，一行一位，欄位順序不拘；缺的欄位留空。</label>
              <textarea id="paste-roster" data-action="paste-roster" placeholder="9150101	1	王小明">${app.ui.pasteText ?? ''}</textarea>
            </div>
            <div aria-live="polite">${rosterPreview(pasteRows)}</div>
          </div>
          <div class="actions" style="justify-content:flex-end"><span class="small muted" style="margin-right:auto">按加入前不會改動名單。</span><button class="btn" data-action="paste-clear" ${app.ui.pasteText ? '' : 'disabled'}>取消</button><button class="btn primary" data-action="paste-apply" ${pasteRows?.length ? '' : 'disabled'}>加入名單${pasteRows?.length ? `（${pasteRows.length} 位）` : ''}</button></div>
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
      </section>` : html`<section class="card main empty-state">在上方統計對象選「整班」或「挑學生」，或新增班級。</section>`}
    </div>
  </div>`;
}

/** 名單貼上的預覽表（貼上即預覽） */
function rosterPreview(rows) {
  if (!rows) return html`<div class="empty-state small">貼上後這裡會立刻顯示讀到的學生。</div>`;
  if (!rows.length) return html`<div class="empty-state small">沒有讀到學生。</div>`;
  const warnOf = (r) => (!r.name ? '沒有姓名' : !r.studentNo ? '沒有學號' : r.autoSeat ? '座號自動編' : '');
  const warnN = rows.filter((r) => warnOf(r) && !r.autoSeat).length;
  return html`<div class="actions"><span class="pill ok">✓ 讀到 ${rows.length} 位</span>${warnN ? html`<span class="pill warn">! ${warnN} 位缺資料</span>` : ''}${rows.some((r) => r.autoSeat) ? html`<span class="pill info">● ＊為自動編的座號</span>` : ''}</div>
    <div class="scroll" style="max-height:320px"><table class="t"><thead><tr><th>座號</th><th>學號</th><th>姓名</th><th>說明</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="${warnOf(r) && !r.autoSeat ? 'row-warn' : ''}"><td>${r.seat ?? '—'}${r.autoSeat ? '＊' : ''}</td><td>${r.studentNo || '—'}</td><td>${r.name || '—'}</td><td class="small">${warnOf(r)}</td></tr>`)}</tbody></table></div>`;
}
