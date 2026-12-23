// 第 3 步 學期與行事曆：開學日、休業式、學期週數；匯入行事曆（預覽對話框）；行事曆標記清單
import { html, raw, esc, fmtDate } from '../ui.js';
import { allMarkTypes, mondayOf, addDays } from '../model.js';
import { listEntries, appliesToGrade } from '../calendar-list.js';
import { stepHead, choiceCards, fileButton } from './shell.js';

const ICS = '.ics,text/calendar';

/** 學期涵蓋幾週（零星週算整週） */
export function semesterWeeks(startDate, endDate) {
  if (!startDate || !endDate || startDate > endDate) return 0;
  let n = 0;
  for (let d = mondayOf(startDate); d <= endDate; d = addDays(d, 7)) n++;
  return n;
}

export function calendarView(app, cls) {
  const sem = app.data.semester;
  const ok = !!(sem.startDate && sem.endDate && sem.startDate <= sem.endDate);
  const desc = '系統要知道開學日到休業式，以及哪些天放假、考試，才能算出各科的總節數。標記用在三種算法的扣除（可在計算設定調整）。';
  if (!ok && !listEntries(app.data).length && !app.ui.calForm) {
    return html`<div class="page">${stepHead('calendar', '設定學期與行事曆', desc)}
      ${choiceCards(
        { title: '匯入學校行事曆', desc: 'Google 日曆匯出的 .ics 檔。開學日、休業式、假日、考試會自動判讀，不確定的標黃讓你確認。', action: fileButton('ics', '匯入行事曆檔…', ICS, true) },
        { title: '手動填寫', desc: '假日與考試之後在「課表」上點格子標示。',
          body: html`<div class="actions"><label class="field">開學日<input type="date" id="sem-start" value="${sem.startDate}"></label><label class="field">休業式<input type="date" id="sem-end" value="${sem.endDate}"></label></div>`,
          action: html`<button class="btn" data-action="sem-save">儲存學期日期</button>` },
      )}
      <p><button class="btn ghost" data-action="cal-new">＋ 手動新增行事曆項目</button></p>
    </div>`;
  }
  const weeks = semesterWeeks(sem.startDate, sem.endDate);
  return html`<div class="page">
    ${stepHead('calendar', '學期與行事曆', desc, fileButton('ics', app.data.school?.calendar?.dayMarks?.length ? '重新匯入行事曆檔…' : '匯入行事曆檔…', ICS, true))}
    <section class="card">
      <div class="toolbar">
        <label class="field">學期名稱<input type="text" value="${sem.label}" data-action="sem" data-key="label" placeholder="例如：115 學年度第一學期"></label>
        <label class="field">開學日<input type="date" value="${sem.startDate}" data-action="sem" data-key="startDate"></label>
        <label class="field">休業式<input type="date" value="${sem.endDate}" data-action="sem" data-key="endDate"></label>
      </div>
      ${ok ? html`<p class="small muted">學期涵蓋 ${weeks} 週（零星週算整週）。</p>` : html`<div class="note danger">✕ 開學日與休業式還沒填好，或開學日晚於休業式。</div>`}
    </section>
    ${listCard(app)}
    ${formDialog(app)}
  </div>`;
}

const WD = ['一', '二', '三', '四', '五'];
const GRADE = { 1: '高一', 2: '高二', 3: '高三' };
const typeName = (types, t) => (t === 'makeup' ? '補課' : types[t] ?? t);
const refAttrs = (r) => raw(`data-store="${r.store}" data-i="${r.i}" data-class="${esc(r.classId ?? '')}"`);
const scopeText = (e) => (e.classes ? e.classes.join('、') : e.grades ? e.grades.map((g) => GRADE[g]).join('、') : '全校');
const sourceText = (e) => (e.source.startsWith('manual:') ? '手動' : e.source.startsWith('ics:') ? (e.edited ? '行事曆（已修改／採用）' : '行事曆') : e.source);
export const refKey = (r) => `${r.store}:${r.i}:${r.classId ?? ''}`;

function listCard(app) {
  const types = allMarkTypes(app.data);
  const all = listEntries(app.data);
  const g = Number(app.ui.calGrade) || 0;
  const t = app.ui.calType || '';
  const rows = all.filter((e) => (!g || appliesToGrade(app.data, e, g)) && (!t || (t === 'pending' ? e.pending : e.type === t)));
  const waiting = all.filter((e) => e.pending).length;
  const used = [...new Set(all.map((e) => e.type))];
  const opt = (v, label, cur) => html`<option value="${v}" ${String(cur) === String(v) ? raw('selected') : ''}>${label}</option>`;
  return html`<section class="card">
    <div class="card-head"><h2>行事曆清單・全校</h2><button class="btn" data-action="cal-new">＋ 新增項目</button></div>
    <p class="small muted">全校共用一份，依「適用」欄套到各班；改一筆會影響所有適用的班級（在課表頁對單一班級調整過的除外）。</p>
    ${waiting ? html`<div class="note warn">! ${waiting} 筆待確認，按「採用」前不會計入。</div>` : ''}
    <div class="toolbar">
      <label class="field">年級<select data-action="cal-filter" data-key="calGrade">${opt('', '全部', g || '')}${[1, 2, 3].map((n) => opt(n, GRADE[n], g))}</select></label>
      <label class="field">類別<select data-action="cal-filter" data-key="calType">${opt('', '全部', t)}${opt('pending', '只看待確認', t)}${used.map((k) => opt(k, typeName(types, k), t))}</select></label>
      <span class="small muted">顯示 ${rows.length}／${all.length} 筆</span>
    </div>
    <div class="scroll"><table class="t cal-list stack">
      <thead><tr><th>日期</th><th>節次</th><th>類別</th><th>名稱</th><th>適用</th><th>來源</th><th>操作</th></tr></thead>
      <tbody>${rows.map((e) => {
        const del = app.ui.calDel === refKey(e.ref);
        return html`<tr class="${e.pending ? 'row-warn' : ''}">
          <td class="td-head">${fmtDate(e.date)}${e.endDate && e.endDate !== e.date ? `～${fmtDate(e.endDate)}` : ''}</td>
          <td>${e.periods ? `第 ${e.periods.join('、')} 節` : '整天'}</td>
          <td>${typeName(types, e.type)}${e.type === 'makeup' && e.followWeekday ? `（上週${WD[e.followWeekday - 1]}的課）` : ''}</td>
          <td class="td-full">${e.label}${e.pending ? html`<div class="small" style="color:var(--warn-text)">! 待確認：${e.reason}</div>` : ''}</td>
          <td data-label="適用">${scopeText(e)}</td><td class="small muted" data-label="來源">${sourceText(e)}</td>
          <td class="td-full"><div class="actions">
            ${e.pending ? html`<button class="btn sm" data-action="cal-adopt" ${refAttrs(e.ref)}>採用</button>` : ''}
            <button class="btn sm" data-action="cal-edit" ${refAttrs(e.ref)}>編輯</button>
            <button class="btn sm row-del ${del ? 'confirm' : ''}" data-action="cal-del" ${refAttrs(e.ref)}>${del ? '確定刪除' : '刪除'}</button>
          </div></td></tr>`;
      })}</tbody></table></div>
    ${rows.length ? '' : html`<div class="empty-state">${all.length ? '沒有符合篩選的項目。' : '還沒有任何項目。匯入行事曆檔，或按「新增項目」。'}</div>`}
  </section>`;
}

/** 新增／編輯對話框 */
function formDialog(app) {
  const f = app.ui.calForm;
  if (!f) return '';
  const v = f.values;
  const types = { ...allMarkTypes(app.data), makeup: '補課' };
  const classes = Object.values(app.data.school?.classes ?? {}).map((c) => c.className);
  for (const n of [...app.data.classes.map((c) => c.name), ...v.classes]) if (!classes.includes(n)) classes.push(n);
  const box = (name, value, label, on) => html`<label class="check"><input type="checkbox" name="${name}" value="${value}" ${on ? raw('checked') : ''}>${label}</label>`;
  return html`<div class="dialog-back" data-action="cal-backdrop">
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="cal-title">
      <header><h2 id="cal-title">${f.ref ? '編輯行事曆項目' : '新增行事曆項目'}</h2></header>
      <div class="body">
        ${f.error ? html`<div class="note danger">✕ ${f.error}</div>` : ''}
        <div class="toolbar">
          <label class="field">日期<input type="date" id="cal-date" value="${v.date}"></label>
          <label class="field">結束日期（單日免填）<input type="date" id="cal-end" value="${v.endDate}"></label>
          <label class="field">類別<select id="cal-type">${Object.entries(types).map(([k, n]) => html`<option value="${k}" ${k === v.type ? raw('selected') : ''}>${n}</option>`)}</select></label>
          <label class="field">補課日上星期幾的課<select id="cal-follow"><option value="">（補課才要填）</option>${WD.map((w, i) => html`<option value="${i + 1}" ${Number(v.followWeekday) === i + 1 ? raw('selected') : ''}>週${w}</option>`)}</select></label>
        </div>
        <label class="field">名稱<input type="text" id="cal-label" value="${v.label}" placeholder="留空＝用類別名稱"></label>
        <fieldset><legend>節次（都不勾＝整天）</legend><div class="actions">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((p) => box('cal-period', p, `第 ${p} 節`, v.periods.includes(p)))}</div></fieldset>
        <fieldset><legend>適用年級（年級、班級都不勾＝全校）</legend><div class="actions">${[1, 2, 3].map((n) => box('cal-grade', n, GRADE[n], v.grades.includes(n)))}</div></fieldset>
        <details ${v.classes.length ? raw('open') : ''}><summary class="strong" style="min-height:40px;cursor:pointer">只適用特定班級（勾了就以班級為準）</summary>
          <div class="actions">${classes.map((n) => box('cal-class', n, n, v.classes.includes(n)))}</div></details>
      </div>
      <footer><button class="btn" data-action="cal-cancel">取消</button><button class="btn primary" data-action="cal-save">儲存</button></footer>
    </section></div>`;
}
