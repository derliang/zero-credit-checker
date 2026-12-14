// 匯入：行事曆 ICS、Word 課表、Word 調課單、備份檔。全部先預覽，按「確認套用」才寫入。
import { html, esc, fmtDate, periodLabel } from '../ui.js';
import { LEAVE_TYPES as LEAVE } from '../../src/index.js';
import { SCOPES } from '../model.js';
import { defaultTimetableChoice } from '../school.js';

const SEV = { error: 'danger', warning: 'warn', info: 'info' };
const DEC = { holiday: '放假', typhoon: '天災停課', exam: '考試', mock: '模擬考', activity: '活動停課', makeup: '補課', ignore: '略過', semesterStart: '開學日', semesterEnd: '休業式', opening: '始業式' };

export function importView(app, cls, result) {
  const p = app.ui.imp ?? {};
  return html`<div class="page">
    <div class="page-head"><div><h1>匯入資料</h1><p class="sub">檔案只在這台電腦上讀取，不會上傳。匯入結果在按「確認套用」前都不會用在計算裡。</p></div></div>
    ${p.error ? html`<div class="note danger">✕ ${p.error}</div>` : ''}
    <div class="grid-auto">
      ${pick('ics', '行事曆', '.ics 檔（Google 日曆匯出）', '.ics,text/calendar')}
      ${pick('tt', '課表', 'Word 課表（.docx），一班一張表', '.docx')}
      ${pick('mv', '調課單', 'Word 調課單（.docx）', '.docx')}
      ${pick('backup', '備份檔', '0學分資料.json 或備份資料夾裡的檔案', '.json,application/json')}
    </div>
    ${leaveCard(app, cls, result)}
    ${p.ics ? icsPreview(app, p.ics) : ''}
    ${p.tt ? ttPreview(app, p.tt) : ''}
    ${p.mv ? mvPreview(app, p.mv) : ''}
    ${p.backup ? backupPreview(app, p.backup) : ''}
  </div>`;
}

function pick(kind, title, desc, accept) {
  return html`<label class="card" style="cursor:pointer;gap:6px"><h3>${title}</h3><span class="small muted">${desc}</span>
    <input type="file" accept="${accept}" data-action="import-file" data-kind="${kind}" style="font-size:13px"></label>`;
}

function warnList(ws) {
  if (!ws?.length) return '';
  return html`<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:4px">${ws.map((w) => html`<li class="note ${SEV[w.severity] ?? 'info'}">${w.severity === 'error' ? '✕' : w.severity === 'warning' ? '!' : '●'} ${w.message}</li>`)}</ul>`;
}

function icsPreview(app, cal) {
  const sem = cal.semester;
  const review = cal.reviewItems ?? [];
  const accepted = new Set(app.ui.impIcsAccept ?? []);
  const auto = cal.items.filter((i) => i.accepted);
  return html`<section class="card">
    <div class="card-head"><h2>行事曆預覽：${cal.calendarName ?? ''}</h2>
      <div class="actions"><span class="pill ok">✓ 自動採用 ${auto.length}</span><span class="pill warn">! 待確認 ${review.length}</span><span class="pill info">● 略過 ${cal.stats.ignored}</span></div></div>
    ${sem ? html`<div class="toolbar"><span class="strong">學期</span>
      <label class="check">開學日<input type="date" id="ics-start" value="${esc(sem.startDate)}"></label>
      <label class="check">休業式<input type="date" id="ics-end" value="${esc(sem.endDate)}"></label>
      <span class="small muted">由「${sem.startEvent ?? ''}」與「${sem.endEvent ?? ''}」判讀，請確認</span></div>` : ''}
    ${warnList(cal.warnings)}
    <details open><summary class="strong" style="min-height:40px;cursor:pointer">自動採用的項目（${auto.length}）</summary>
      <div class="scroll"><table class="t"><thead><tr><th>日期</th><th>判讀</th><th>名稱</th><th>適用</th><th>節次</th></tr></thead>
      <tbody>${auto.map((i) => html`<tr><td>${fmtDate(i.startDate)}${i.endDate !== i.startDate ? `～${fmtDate(i.endDate)}` : ''}</td><td>${DEC[i.decision] ?? i.decision}</td><td>${i.event.summary}</td><td class="small">${scope(i)}</td><td class="small">${i.periods?.length ? i.periods.join('、') : '整天'}</td></tr>`)}</tbody></table></div></details>
    ${review.length ? html`<h3>待確認（勾選要採用的項目）</h3>
      <div class="scroll"><table class="t"><thead><tr><th>採用</th><th>日期</th><th>判讀</th><th>名稱</th><th>理由</th><th>適用</th><th>節次</th></tr></thead>
      <tbody>${review.map((i, k) => { const src = srcOf(i); return html`<tr style="background:var(--warn-soft)"><td><input type="checkbox" data-action="ics-accept" data-src="${esc(src)}" ${accepted.has(src) ? 'checked' : ''} aria-label="採用"></td>
        <td>${fmtDate(i.startDate)}</td><td>${DEC[i.decision] ?? i.decision}</td><td>${i.event.summary}</td><td class="small">${i.reason ?? ''}</td><td class="small">${scope(i)}</td><td class="small">${i.periods?.length ? i.periods.join('、') : '整天'}</td></tr>`; })}</tbody></table></div>` : ''}
    <div class="actions" style="justify-content:flex-end">
      <span class="small muted" style="margin-right:auto">套用後：設定學期起訖，採用的標記存成全校一份，依年級、班級套到各班；之前從行事曆匯入的標記會被取代，手動標示的保留。</span>
      <button class="btn" data-action="import-clear" data-kind="ics">放棄</button>
      <button class="btn primary" data-action="ics-apply">確認套用</button>
    </div>
  </section>`;
}
const srcOf = (i) => `ics:${i.event.uid ?? ''}:${i.event.startDate}`;
const scope = (i) => (i.classes?.length ? i.classes.join('、') : i.grades?.length ? i.grades.map((g) => ({ 10: '高一', 11: '高二', 12: '高三' })[g] ?? g).join('、') : '全部班級');

function ttPreview(app, tt) {
  const chosen = new Set(app.ui.impTtClasses ?? defaultTimetableChoice(app.data, tt));
  return html`<section class="card">
    <div class="card-head"><h2>課表預覽：${tt.fileName ?? ''}・${tt.classes.length} 班</h2><span class="small muted">${tt.academicYear ?? ''} 學年度第 ${tt.term ?? ''} 學期</span></div>
    ${warnList(tt.warnings)}
    <p class="small">檔案裡每一班的課表都會存進全校課表（調課核對、之後新增班級都會用到）。勾「統計」的班級會整班統計；只要挑個別學生的，到「班級與學生」設定。</p>
    <div class="scroll"><table class="t"><thead><tr><th>統計（整班）</th><th>班級</th><th>導師</th><th>版本生效</th><th>對應</th><th>提醒</th></tr></thead>
      <tbody>${tt.classes.map((c) => { const exist = app.data.classes.find((x) => x.classKey === c.classKey); const had = app.data.school?.classes?.[c.classKey]?.timetableVersions?.length; return html`<tr>
        <td><input type="checkbox" data-action="tt-choose" data-key="${esc(c.classKey)}" ${chosen.has(c.classKey) ? 'checked' : ''} aria-label="統計 ${c.className}"></td>
        <td class="strong">${c.className}</td><td>${c.homeroomTeacher ?? ''}</td>
        <td>${c.version.startsFromRemark ? `${fmtDate(c.version.startDate)} 起` : '整學期'}</td>
        <td class="small">${had ? '加入全校課表既有版本' : '存入全校課表'}${exist ? `・目前${SCOPES[exist.scope] ?? ''}` : chosen.has(c.classKey) ? '・新增統計班級' : ''}</td>
        <td>${c.warnings?.length ? html`${c.warnings.map((w) => html`<div class="note ${SEV[w.severity] ?? 'info'}" style="margin-bottom:4px">${w.message}</div>`)}` : html`<span class="pill ok">✓</span>`}</td></tr>`; })}</tbody></table></div>
    <div class="actions" style="justify-content:flex-end">
      <span class="small muted" style="margin-right:auto">套用後可到「課表與調課」檢查每一格，並調整版本起訖日期。</span>
      <button class="btn" data-action="import-clear" data-kind="tt">放棄</button>
      <button class="btn primary" data-action="tt-apply">存入全校課表 ${tt.classes.length} 班${chosen.size ? `（統計 ${chosen.size} 班）` : ''}</button>
    </div>
  </section>`;
}

function mvPreview(app, mv) {
  const confirmed = new Set(app.ui.impMvConfirm ?? []);
  // 預設只列有統計對象的班級；可切換顯示其他班（全部都會存進全校調課）
  const otherN = mv.rows.filter((r) => !r.tracked).length;
  const rows = app.ui.mvShowOthers ? mv.rows : mv.rows.filter((r) => r.tracked);
  const st = (r) => r.status === 'ok' ? (r.targetWarning ? ['warn', '! 相符，但改訂節次原本有課'] : ['ok', '✓ 可套用']) : r.status === 'cancelled' ? ['info', '● 取消調課'] : ['danger', `✕ ${r.message}`];
  const pending = rows.filter((r) => ['mismatch'].includes(r.status) && !confirmed.has(r.moveId)).length;
  return html`<section class="card">
    <div class="card-head"><h2>調課單預覽：${mv.fileName ?? ''}・${mv.rows.length} 筆${rows.length !== mv.rows.length ? `（列出 ${rows.length} 筆）` : ''}</h2>
      <div class="actions"><span class="pill ok">✓ 可套用 ${rows.filter((r) => r.status === 'ok').length}</span><span class="pill danger">✕ 須確認 ${rows.filter((r) => !['ok', 'cancelled'].includes(r.status)).length}</span><span class="pill info">● 取消 ${rows.filter((r) => r.status === 'cancelled').length}</span></div></div>
    ${warnList(mv.preview.warnings)}
    ${otherN ? html`<label class="check small"><input type="checkbox" data-action="ui-check" data-key="mvShowOthers" ${app.ui.mvShowOthers ? 'checked' : ''}> 顯示其他班（${otherN} 筆，沒有統計對象；一樣會存進全校調課，簡稱不符的存成「待確認」）</label>` : ''}
    <div class="scroll"><table class="t" style="min-width:900px"><thead><tr><th>班級</th><th>單據科目</th><th>原訂</th><th>改訂</th><th>課表上這節</th><th>檢核</th><th>確認</th></tr></thead>
      <tbody>${rows.map((r) => { const [c, t] = st(r); return html`<tr style="${c === 'danger' ? 'background:var(--danger-soft)' : ''}">
        <td>${r.className}</td><td class="strong">${r.subject ?? ''}</td><td>${r.from ? `${fmtDate(r.from.date)} ${periodLabel(r.from.period)}` : '—'}</td><td>${r.to ? `${fmtDate(r.to.date)} ${periodLabel(r.to.period)}` : '—'}</td>
        <td>${r.timetableSubject ?? '—'}</td><td class="small"><span class="pill ${c}">${t}</span>${r.targetWarning ? html`<div class="small" style="color:var(--warn-text)">${r.targetWarning}</div>` : ''}</td>
        <td>${r.status === 'mismatch' ? html`<label class="check small"><input type="checkbox" data-action="mv-confirm" data-id="${esc(r.moveId)}" ${confirmed.has(r.moveId) ? 'checked' : ''}> 依日期節次套用</label>` : ''}</td></tr>`; })}</tbody></table></div>
    <div class="actions" style="justify-content:flex-end">
      <span class="small muted" style="margin-right:auto">${pending ? `還有 ${pending} 筆簡稱不符未確認：會存成「待確認」不套用，之後可在「課表與調課」確認。` : '紅色的「原訂節次沒課」等問題不會套用，請檢查課表版本。'}</span>
      <button class="btn" data-action="import-clear" data-kind="mv">放棄</button>
      <button class="btn primary" data-action="mv-apply">確認套用</button>
    </div>
  </section>`;
}

function backupPreview(app, b) {
  const n = b.data.classes?.length ?? 0;
  const s = b.data.classes?.reduce((a, c) => a + (c.students?.length ?? 0), 0) ?? 0;
  return html`<section class="card">
    <h2>備份檔：${b.fileName}</h2>
    <p>存檔時間 ${b.savedAt ? new Date(b.savedAt).toLocaleString('zh-TW', { hour12: false }) : '—'}・${n} 個班級・${s} 位學生</p>
    <div class="note warn">! 還原會取代目前所有資料。目前資料夾裡的備份不受影響。</div>
    <div class="actions" style="justify-content:flex-end"><button class="btn" data-action="import-clear" data-kind="backup">放棄</button><button class="btn primary" data-action="backup-apply">以這份備份取代目前資料</button></div>
  </section>`;
}

const LV = { ok: ['', '●'], warn: ['warn', '!'], skip: ['info', '–'], error: ['danger', '✕'] };

function leaveCard(app, cls, result) {
  const pv = app.ui.leavePreview;
  return html`<section class="card">
    <div class="card-head"><h2>請假紀錄：從 Excel 貼上</h2><span class="small muted">${cls ? cls.name : '請先建立班級'}</span></div>
    <p class="small">每列一筆，依序為「學生（座號、學號或姓名）・日期・節次・假別・備註」，可直接從 Excel 複製多列貼上。節次可寫 3、3-5、3,5 或「全天」；日期可寫 11/3、115/11/3、2026-11-03。備註寫「重大變故」的事假會標為重大變故事假。學校請假系統的匯出格式等收到樣本後再加入。</p>
    <textarea id="leave-paste" rows="6" placeholder="3	11/3	2-4	事假	家中有事&#10;林一帆	2026-11-05	全天	曠課" style="width:100%;font-family:inherit" ${cls ? '' : 'disabled'}>${app.ui.leaveText ?? ''}</textarea>
    <div class="actions" style="justify-content:flex-end"><button class="btn" data-action="leave-preview" ${cls && result ? '' : 'disabled'}>預覽</button></div>
    ${pv ? html`
      <p class="small">可套用 ${pv.ok + pv.warn} 節${pv.warn ? `（其中 ${pv.warn} 節該節沒課，會記錄但不計入）` : ''}・略過 ${pv.skip} 節・<span style="color:var(--danger-text)">無法套用 ${pv.error} 列</span></p>
      <div class="scroll"><table class="t">
        <thead><tr><th></th><th>學生</th><th>日期</th><th>節次</th><th>科目（依當天實際課表）</th><th>假別</th><th>備註</th><th>說明</th></tr></thead>
        <tbody>${pv.rows.map((r) => html`<tr class="${LV[r.level][0] ? `row-${LV[r.level][0]}` : ''}">
          <td><span class="${r.level === 'error' ? 'strong' : ''}" style="color:${r.level === 'error' ? 'var(--danger-text)' : r.level === 'warn' ? 'var(--warn-text)' : 'var(--ink-3)'}">${LV[r.level][1]}</span></td>
          <td>${r.student ? `${r.student.seat ?? ''} ${r.student.name}` : html`<span class="muted">${r.raw}</span>`}</td>
          <td>${r.date ? fmtDate(r.date) : '—'}</td><td>${r.period != null ? periodLabel(r.period) : '—'}</td><td>${r.subject ?? '—'}</td>
          <td>${r.type ? LEAVE[r.type] : '—'}${r.majorEvent ? '（重大變故）' : ''}</td><td class="small">${r.note}</td>
          <td class="small" style="color:${r.level === 'error' ? 'var(--danger-text)' : r.level === 'warn' ? 'var(--warn-text)' : 'inherit'}">${r.message}</td></tr>`)}</tbody>
      </table></div>
      <div class="actions" style="justify-content:flex-end">
        <span class="small muted" style="margin-right:auto">紅色列不會套用，請修正後重新預覽。</span>
        <button class="btn" data-action="leave-clear">放棄</button>
        <button class="btn primary" data-action="leave-apply" ${pv.ok + pv.warn ? '' : 'disabled'}>確認套用 ${pv.ok + pv.warn} 節</button>
      </div>` : ''}
  </section>`;
}
