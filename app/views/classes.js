// 第 1 步 班級與學生：0 學分檢核對象設定（全校每班三態、挑學生）、目前班級的名單編輯、整批貼上、座號自動編號
import { html } from '../ui.js';
import { stepHead, choiceCards, fileButton } from './shell.js';
import { SCOPES, trackedStudents, duplicateMessages } from '../model.js';

const ID_RE = /^[A-Za-z]?\d{3,}$/;
const ROSTER_FILES = '.xlsx,.xls,.csv,.tsv,.txt,.docx,.pdf';
/**
 * 解析貼上的名單：每行一位；欄位可為 學號、座號、姓名 任意順序，缺的留空。
 * 一行有兩個以上像學號的數字時（多了班級代號欄，例如 101），取最長的當學號，一樣長取後面的；「高一甲班」這種班名欄略過。
 */
export function parseRoster(text) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = line.split(/\t|,|，/).map((s) => s.trim());
    const tokens = cells.length > 1 ? cells : line.trim().split(/\s+/);
    const r = { studentNo: '', seat: null, name: '' };
    const no = tokens.filter((t) => ID_RE.test(t)).reduce((a, t) => (t.length >= a.length ? t : a), '');
    for (const t of tokens) {
      if (!t || (ID_RE.test(t) && t !== no) || /^[高國初][一二三].{0,4}班$/.test(t)) continue;
      if (/^\d{1,2}$/.test(t) && r.seat == null) r.seat = Number(t);
      else if (t === no && !r.studentNo) r.studentNo = t;
      else if (!r.name) r.name = t;
    }
    if (/^(班級|班級代[碼號]|班級名稱|座號|學號|姓名)$/.test(r.name)) continue; // 標題列
    if (r.name || r.studentNo) rows.push(r);
  }
  return rows;
}

/** 貼上的名單扣掉已經在名單上的學號（含貼上內容自己重複的）。沒有學號的不比對。回傳 { rows, skipped } */
export function skipExisting(existing, rows) {
  const key = (s) => String(s.studentNo ?? '').trim();
  const seen = new Set(existing.map(key).filter(Boolean));
  const out = rows.filter((r) => { const k = key(r); if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; });
  return { rows: out, skipped: rows.length - out.length };
}

/** 補座號：缺的依序接在最大座號後面 */
export function fillSeats(existing, rows) {
  let max = Math.max(0, ...existing.map((s) => Number(s.seat) || 0), ...rows.map((r) => Number(r.seat) || 0));
  return rows.map((r) => (r.seat == null ? { ...r, seat: ++max, autoSeat: true } : r));
}

/** 0 學分檢核對象摘要：一班時「高一甲班＋3 位學生（15 人）」，多班時「3 班＋5 位學生（112 人）」 */
export function scopeSummary(data) {
  const whole = data.classes.filter((c) => c.scope === 'class');
  const picked = data.classes.filter((c) => c.scope === 'students');
  const pickedN = picked.reduce((n, c) => n + trackedStudents(c).length, 0);
  const total = data.classes.reduce((n, c) => n + trackedStudents(c).length, 0);
  if (!whole.length && !pickedN) return '尚未設定 0 學分檢核對象';
  // 寫法依設計規範 §5〈0 學分檢核對象〉頂部摘要：短寫法；整班／個別的區別放在 scopeDetail（浮層與 aria-label）
  const head = whole.length === 1 ? whole[0].name : whole.length ? `${whole.length} 班` : '';
  return `${head}${head && pickedN ? '＋' : ''}${pickedN ? `${pickedN} 位學生` : ''}（${total} 人）`;
}

/** 摘要的詳細說明（title、aria-label 用）：逐班寫整班或挑學生與人數 */
export function scopeDetail(data) {
  const parts = data.classes.filter((c) => c.scope !== 'none' && trackedStudents(c).length)
    .map((c) => `${c.name}${c.scope === 'class' ? '整班' : '挑學生'} ${trackedStudents(c).length} 人`);
  return parts.length ? `0 學分檢核對象：${parts.join('；')}` : '尚未設定 0 學分檢核對象';
}

/**
 * 0 學分檢核對象設定（DESIGN.md §5 頁面清單「班級與學生」、mockups/班級名單.html）：
 * 全校課表的每一班一列（班級、人數、檢核人數、三態），「挑學生」的班展開學生勾選清單；
 * 上方摘要＋找班級或學生＋顯示篩選；名單空白的班標黃。
 */
function scopeRows(app) {
  const d = app.data;
  const keys = [...new Set([...Object.keys(d.school?.classes ?? {}), ...d.classes.map((c) => c.classKey)])];
  // 依全校課表的匯入順序（課表檔的班級順序），沒有課表的班接在後面
  return keys.map((k) => ({ k, rec: d.classes.find((c) => c.classKey === k), sc: d.school?.classes?.[k] }))
    .map((r) => ({ ...r, name: r.rec?.name ?? r.sc?.className ?? r.k, scope: r.rec?.scope ?? 'none' }));
}

const hit = (q, ...xs) => xs.some((x) => String(x ?? '').toLowerCase().includes(q));

function scopeSection(app) {
  const d = app.data;
  const all = scopeRows(app);
  if (!all.length) return '';
  const q = String(app.ui.clsQuery ?? '').trim().toLowerCase();
  const only = app.ui.clsShow === 'tracked';
  const open = new Set(app.ui.clsOpen ?? d.classes.filter((c) => c.scope === 'students' && c.id === d.currentClassId).map((c) => c.classKey));
  const total = d.classes.reduce((n, c) => n + trackedStudents(c).length, 0);
  const whole = d.classes.filter((c) => c.scope === 'class' && trackedStudents(c).length);
  const picked = d.classes.filter((c) => c.scope === 'students' && trackedStudents(c).length);
  const emptyPicks = d.classes.filter((c) => c.scope === 'students' && !trackedStudents(c).length);
  const detail = [
    whole.map((c) => `${c.name}整班 ${trackedStudents(c).length} 人`).join('、'),
    picked.length ? `${picked.reduce((n, c) => n + trackedStudents(c).length, 0)} 位個別學生（${picked.map((c) => `${c.name} ${trackedStudents(c).length}`).join('、')}）` : '',
  ].filter(Boolean).join('＋');

  // 篩選：搜尋比對班名與學生；搜到學生的班自動展開
  let rows = all.map((r) => {
    const stuHits = q && r.rec ? r.rec.students.filter((st) => hit(q, st.name, st.studentNo, st.seat)) : [];
    return { ...r, stuHits, show: !q || hit(q, r.name, r.k) || stuHits.length > 0 };
  }).filter((r) => r.show && (!only || r.scope !== 'none'));
  // 不檢核的班太多時收起來（搜尋或「全部顯示」時展開）
  const active = rows.filter((r) => r.scope !== 'none');
  const idle = rows.filter((r) => r.scope === 'none');
  const fold = !q && !app.ui.clsAll && idle.length > 8;
  rows = fold ? [...rows.filter((r) => r.scope !== 'none' || idle.indexOf(r) < 3)] : rows;
  const folded = fold ? idle.length - 3 : 0;

  const emptyRoster = d.classes.filter((c) => (c.scope ?? 'class') === 'class' && !c.students.length);

  const statusOf = (r) => {
    if (!r.rec || r.scope === 'none') return html`<span class="small muted">—</span>`;
    const n = trackedStudents(r.rec).length;
    if (r.scope === 'class') return html`<span class="small">${r.rec.students.length ? `整班 ${n} 人` : html`<span class="warn-text">! 名單是空的</span>`}</span>`;
    return n ? html`<span class="small">挑 ${n} 人</span>` : html`<span class="small warn-text">! ${r.rec.students.length ? '還沒勾學生' : '名單是空的'}</span>`;
  };

  return html`
    <section class="card cls-sum">
      <div class="cls-sum-text"><span class="strong">目前檢核 ${total} 人</span><span class="small muted">${detail || (emptyRoster.length ? '選了「整班」，還缺名單。' : '還沒有設定 0 學分檢核對象：每班選「整班」或「挑學生」。')}</span></div>
      <div class="cls-sum-tools">
        <input type="search" id="cls-q" data-action="cls-search" value="${app.ui.clsQuery ?? ''}" placeholder="找班級或學生" aria-label="找班級或學生">
        <select data-action="ui-input" data-key="clsShow" aria-label="顯示"><option value="all" ${only ? '' : 'selected'}>全部 ${all.length} 班</option><option value="tracked" ${only ? 'selected' : ''}>只看有檢核的班</option></select>
        <button class="btn" data-action="scope-open" aria-haspopup="dialog">挑選 0 學分檢核對象…</button>
      </div>
    </section>
    ${duplicateMessages(d).map((m) => html`<div class="note warn">! ${m}</div>`)}
    ${emptyRoster.length ? html`<div class="note warn">! ${emptyRoster.map((c) => c.name).join('、')}名單是空的：貼上名單後才能檢核。</div>` : ''}
    ${emptyPicks.length ? html`<div class="note warn">! ${emptyPicks.map((c) => c.name).join('、')}選了「挑學生」但${emptyPicks.every((c) => !c.students.length) ? '名單是空的' : '沒有勾任何人'}，這班目前不會檢核任何人。</div>` : ''}
    <section class="card cls-list" aria-label="全校班級">
      <div class="cls-row cls-head small muted" aria-hidden="true"><span>班級</span><span>人數</span><span>檢核</span><span></span></div>
      ${rows.length ? rows.map((r) => {
        const isOpen = r.scope === 'students' && r.rec && (open.has(r.k) || r.stuHits.length > 0);
        const warn = r.rec && r.scope !== 'none' && !trackedStudents(r.rec).length;
        return html`<div class="cls-item ${warn ? 'row-warn' : ''} ${r.rec?.id === d.currentClassId ? 'cur' : ''}">
          <div class="cls-row">
            <span class="cls-name">${r.rec ? html`<a href="#/classes" data-action="class-pick" data-id="${r.rec.id}" class="strong">${r.name}</a>` : html`<span class="strong">${r.name}</span>`}
              ${r.sc?.timetableVersions?.length ? '' : html` <span class="tag">沒有課表</span>`}</span>
            <span class="small muted">${r.rec ? `${r.rec.students.length} 人` : '—'}</span>
            <span class="cls-status">${statusOf(r)}${r.scope === 'students' && r.rec ? html` <button class="btn ghost sm" data-action="cls-open" data-key="${r.k}" aria-expanded="${isOpen}" aria-label="${isOpen ? '收起' : '展開'}${r.name}的學生">${isOpen ? '▾' : '▸'}</button>` : ''}
              ${warn && !r.rec.students.length ? html` <button class="btn sm" data-action="roster-open" data-id="${r.rec.id}">貼上名單…</button>` : ''}</span>
            <div class="seg" role="radiogroup" aria-label="${r.name}檢核方式">${['none', 'class', 'students'].map((v) => html`<button role="radio" aria-checked="${r.scope === v}" aria-pressed="${r.scope === v}" data-action="scope-set" data-key="${r.k}" data-value="${v}">${SCOPES[v]}</button>`)}</div>
          </div>
          ${isOpen ? pickList(app, r.rec, q) : ''}
        </div>`;
      }) : html`<div class="empty-state small">沒有符合「${app.ui.clsQuery}」的班級或學生。</div>`}
      ${folded ? html`<div class="small muted cls-fold">⋯ 另外 ${folded} 班：不檢核　<button class="btn ghost sm" data-action="ui-toggle" data-key="clsAll">全部顯示</button></div>` : ''}
    </section>`;
}

/** 「挑學生」的班展開：學生勾選清單＋新增學生、貼上名單 */
function pickList(app, rec, q) {
  const tracked = new Set(trackedStudents(rec).map((s) => s.id));
  const list = [...rec.students].sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999));
  return html`<div class="cls-pick">
    ${list.length ? list.map((st) => html`<label class="cls-stu ${q && hit(q, st.name, st.studentNo, st.seat) ? 'hit' : ''}">
      <input type="checkbox" data-action="track-student" data-cls="${rec.id}" data-id="${st.id}" ${tracked.has(st.id) ? 'checked' : ''} aria-label="檢核 ${st.name}">
      <span class="small">${st.seat ?? ''}</span><span class="strong">${st.name || '（未填姓名）'}</span><span class="small muted">${st.studentNo ?? ''}</span>
      ${tracked.has(st.id) ? html`<a class="small" href="#/student/${encodeURIComponent(st.id)}?class=${encodeURIComponent(rec.id)}">看各科判定</a>` : ''}</label>`) : ''}
    <div class="actions"><button class="btn sm" data-action="student-add" data-cls="${rec.id}">＋ 新增學生</button><button class="btn sm" data-action="roster-open" data-id="${rec.id}">貼上名單…</button>
      <span class="small muted">${list.length && tracked.size < list.length ? `名單 ${list.length} 人，檢核勾選的 ${tracked.size} 位。` : ''}名單可以只放被挑的幾位，全班的資料不需要輸入。</span></div>
  </div>`;
}

export function classesView(app) {
  if (!app.data.classes.length && !Object.keys(app.data.school?.classes ?? {}).length) {
    return html`<div class="page">${stepHead('classes', '先決定要檢核誰', '新增要檢核的班級並放入名單；課表在第 2 步匯入。')}
      ${choiceCards(
        { title: '新增班級', desc: '輸入班名，再貼上學生名單。班名和課表檔一致時，第 2 步匯入後會自動對上。', body: html`<label class="field">班級名稱<input type="text" id="new-class" placeholder="例如：高一甲班"></label>`, action: html`<button class="btn primary" data-action="class-add">新增</button>` },
        { title: '從課表挑班級', desc: '先到第 2 步匯入課表：匯入時可直接勾選要檢核的班，全校班級也會列回這一頁。', action: html`<a class="btn" href="#/timetable">到第 2 步匯入課表</a>` },
      )}
      <p class="no-print">${fileButton('roster', '匯入名單檔…', ROSTER_FILES)} <span class="small muted">手上只有學生名冊時，從名冊建立班級與名單。</span></p>
    </div>`;
  }
  const cls = app.data.classes.find((c) => c.id === app.data.currentClassId);
  const hasSchool = Object.keys(app.data.school?.classes ?? {}).length > 0;
  return html`<div class="page">
    ${stepHead('classes', '0 學分檢核對象設定', `${hasSchool ? '全校課表的每一班都列在這裡。' : '全校班級要到第 2 步匯入課表後才會列出。'}每班選「不檢核」「整班」或「挑學生」；挑學生時名單可以只放被挑的幾位。課表、調課、行事曆全校共用一份；每班有自己的名單、請假紀錄與學分設定。`,
      html`<button class="btn" data-action="roster-open" data-id="${cls?.id ?? ''}" ${cls ? '' : 'disabled'}>貼上學生名單…</button>${fileButton('roster', '匯入名單檔…', ROSTER_FILES, true)}`)}
    ${(app.data.school?.notes ?? []).map((n) => html`<div class="note warn">! ${n}</div>`)}
    ${scopeSection(app)}
    ${cls ? rosterCard(app, cls) : ''}
    <details class="card cls-add"><summary class="strong">新增課表裡沒有的班級</summary>
      <div class="toolbar"><label class="field">班級名稱<input type="text" id="new-class" placeholder="例如：高一甲班"></label><button class="btn" data-action="class-add" style="align-self:flex-end">＋ 新增班級</button></div>
    </details>
  </div>`;
}

/** 目前班級的名單與設定（名稱、年級、導師、整批貼上、逐一編輯、刪除班級） */
function rosterCard(app, cls) {
  const pasteRows = app.ui.pastePreview;
  const picking = cls.scope === 'students';
  const tracked = new Set(trackedStudents(cls).map((s) => s.id));
  const pasteOpen = !!app.ui.rosterOpen || !!app.ui.pasteText || !cls.students.length;
  return html`<section class="card" id="roster">
    <div class="card-head"><h2>${cls.name}的名單與設定・${cls.students.length} 人${picking ? `（檢核 ${tracked.size} 位）` : ''}</h2>
      <div class="actions">
        <label class="check"><input type="checkbox" data-action="set-check" data-key="autoSeat" ${app.data.settings.autoSeat ? 'checked' : ''}> 座號自動編號</label>
        <button class="btn" data-action="student-add">＋ 新增一位</button>
        <button class="btn" data-action="seat-renumber">依目前順序重編座號</button>
      </div></div>
    <div class="toolbar">
      <label class="field">班級名稱<input type="text" value="${cls.name}" data-action="class-field" data-key="name"></label>
      <label class="field">年級<select data-action="class-field" data-key="grade">${[['', '—'], [10, '高一'], [11, '高二'], [12, '高三']].map(([v, l]) => html`<option value="${v}" ${String(cls.grade ?? '') === String(v) ? 'selected' : ''}>${l}</option>`)}</select></label>
      <label class="field">導師<input type="text" value="${cls.homeroomTeacher ?? ''}" data-action="class-field" data-key="homeroomTeacher"></label>
      <button class="btn sm danger" data-action="class-del" style="align-self:flex-end">${app.ui.confirmDelClass === cls.id ? '再按一次確定刪除（含名單與請假紀錄）' : '刪除班級'}</button>
    </div>
    ${picking ? html`<div class="note info">● 這班「挑學生」：只檢核勾選的學生。新增或貼上的學生預設勾選。</div>`
      : cls.scope === 'none' ? html`<div class="note warn">! 這班不檢核。名單與請假紀錄保留，但不計算。到上方改成整班或挑學生。</div>` : ''}
    ${pasteOpen ? html`<div class="paste-box">
      <h3>整批貼上</h3>
      <div class="paste-pair">
        <div>
          <label for="paste-roster" class="small">從 Excel 或校務系統複製「學號、座號、姓名」貼在這裡，一行一位，欄位順序不拘；缺的欄位留空。</label>
          <textarea id="paste-roster" data-action="paste-roster" placeholder="9150101	1	王小明">${app.ui.pasteText ?? ''}</textarea>
        </div>
        <div aria-live="polite">${rosterPreview(pasteRows)}</div>
      </div>
      <div class="actions" style="justify-content:flex-end"><span class="small muted" style="margin-right:auto">按加入前不會改動名單。</span><button class="btn" data-action="paste-clear">取消</button><button class="btn primary" data-action="paste-apply" ${pasteRows?.length ? '' : 'disabled'}>加入名單${pasteRows?.length ? `（${pasteRows.length} 位）` : ''}</button></div>
    </div>` : ''}
    ${cls.students.length ? html`<div class="scroll"><table class="t roster stack">
      <thead><tr>${picking ? html`<th style="width:64px">檢核</th>` : ''}<th style="width:100px">座號</th><th>學號</th><th>姓名</th><th></th></tr></thead>
      <tbody>${[...cls.students].sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999)).map((s) => html`<tr>
        ${picking ? html`<td><input type="checkbox" data-action="track-student" data-id="${s.id}" ${tracked.has(s.id) ? 'checked' : ''} aria-label="檢核 ${s.name}"></td>` : ''}
        <td data-label="座號"><input type="number" min="1" value="${s.seat ?? ''}" aria-label="座號" data-action="student-field" data-id="${s.id}" data-key="seat" style="width:80px"></td>
        <td class="td-no" data-label="學號"><input type="text" value="${s.studentNo ?? ''}" aria-label="學號" data-action="student-field" data-id="${s.id}" data-key="studentNo"></td>
        <td class="td-name" data-label="姓名"><input type="text" value="${s.name ?? ''}" aria-label="姓名" data-action="student-field" data-id="${s.id}" data-key="name"></td>
        <td class="td-end"><button class="btn sm row-del ${app.ui.confirmDelStudent === s.id ? 'confirm' : ''}" data-action="student-del" data-id="${s.id}">${app.ui.confirmDelStudent === s.id ? '確定刪除？' : '刪除'}</button></td></tr>`)}</tbody>
    </table></div>` : html`<div class="empty-state">還沒有學生，可以整批貼上或逐一新增。</div>`}
  </section>`;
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
