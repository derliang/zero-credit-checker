// 單一學生：各科判定 ＋ 請假紀錄登記
import { daySlots, LEAVE_TYPES } from '../../src/index.js';
import { html, esc, fmtDate, periodLabel, verdictView, todayIso } from '../ui.js';
import { subjectOrder } from '../model.js';
import { variantSeg } from './overview.js';

const STATUS = { counted: '', not_counted_type: '不計入（假別）', no_class: '該節沒課', non_counted_period: '不計入的節次', non_credit: '無學分科目', duplicate: '重複登記', outside_semester: '學期外', unknown_type: '假別無法辨識', invalid: '資料有誤' };

export function studentView(app, cls, result, studentId) {
  const st = result.students.find((s) => s.student.id === studentId);
  if (!st) return html`<div class="page"><div class="card empty-state">找不到這位學生。<a class="btn" href="#/overview">回檢核結果</a></div></div>`;
  const variant = app.ui.variant;
  const order = subjectOrder(cls);
  const subs = [...st.subjects].sort((a, b) => order(a.subject) - order(b.subject));
  const date = app.ui.absDate || todayIso();
  const slots = result.schedule ? daySlots(result.schedule, date) : [];
  const idx = result.students.findIndex((s) => s.student.id === studentId);
  const prev = result.students[idx - 1], next = result.students[idx + 1];
  const absences = [...st.absences].sort((a, b) => (b.date + String(b.period).padStart(2, '0')).localeCompare(a.date + String(a.period).padStart(2, '0')));

  return html`<div class="page">
    <nav class="crumbs no-print"><a href="#/overview">檢核結果</a><span>›</span><span>${st.student.name}</span></nav>
    <div class="page-head">
      <div><h1><span class="muted">${cls.name}</span> ${st.student.seat ?? ''} ${st.student.name}</h1>
        <p class="sub">學號 ${st.student.studentNo || '—'}・${cls.name}・曠課累計 ${st.absentTotal} 節${st.absentAlert ? `（已達 ${app.data.settings.absentAlert} 節）` : ''}</p></div>
      <div class="actions no-print">
        ${prev ? html`<a class="btn" href="#/student/${esc(prev.student.id)}">‹ ${prev.student.name}</a>` : ''}
        ${next ? html`<a class="btn" href="#/student/${esc(next.student.id)}">${next.student.name} ›</a>` : ''}
      </div>
    </div>
    <section class="card">
      <div class="card-head"><h2>各科判定</h2><span class="no-print actions">${variantSeg(app.ui)}<button class="btn sm" data-action="pick-open" data-scope="student" data-student="${esc(studentId)}">選擇項目…</button><button class="btn sm" data-action="report-bundle" data-scope="student" data-student="${esc(studentId)}">下載本生各科證據報告</button></span></div>
      <div class="scroll"><table class="t">
        <thead><tr><th>科目</th><th>綜合判定</th><th class="num">實際上課節數</th><th class="num">應上課節數</th><th class="num">表定上課節數</th><th class="num">還能缺（實際）</th><th></th></tr></thead>
        <tbody>${subs.map((sr) => { const v = verdictView(sr, variant); const m = (k) => sr.modes[k][variant];
          return html`<tr><td class="strong">${sr.subject}</td><td><span class="badge v-${v.cls}">${v.badge}</span> <span class="small">${v.text}</span></td>
            ${['narrow', 'broad', 'loose'].map((k) => html`<td class="num" style="${m(k).reached ? 'color:var(--danger-text);font-weight:700' : ''}">${m(k).numerator}／${m(k).total}</td>`)}
            <td class="num">${m('narrow').reached ? '已達' : m('narrow').remaining}</td>
            <td><a class="btn sm" href="#/subject/${esc(studentId)}/${encodeURIComponent(sr.subject)}">明細</a></td></tr>`; })}</tbody>
      </table></div>
    </section>

    <section class="cols">
      <div class="card side no-print">
        <h2>登記請假</h2>
        <label class="field">日期<input type="date" value="${esc(date)}" data-action="ui-input" data-key="absDate" min="${esc(app.data.semester.startDate)}" max="${esc(app.data.semester.endDate)}"></label>
        <div class="field">節次（勾選；科目依當天實際課表自動對應）
          <div style="display:flex;flex-direction:column;gap:2px">
            ${slots.length ? slots.map((s) => html`<label class="check"><input type="checkbox" name="absPeriod" value="${esc(s.period)}"> ${periodLabel(s.period)}・${s.subject}${s.origin === 'move' ? '（調課）' : ''}</label>`) : html`<span class="muted">這天沒有課（非上課日或沒有課表）。</span>`}
          </div>
        </div>
        <label class="field">假別<select name="absType">${Object.entries(LEAVE_TYPES).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></label>
        <label class="check"><input type="checkbox" name="absMajor"> 重大變故事假（經會議通過）</label>
        <label class="field">備註<input type="text" name="absNote" placeholder="例如：假單編號"></label>
        <button class="btn primary" data-action="add-absence" data-student="${esc(studentId)}" ${slots.length ? '' : 'disabled'}>加入請假紀錄</button>
      </div>
      <div class="card main">
        <div class="card-head"><h2>請假紀錄（${absences.length}）</h2><span class="small muted">只有曠課與事假計入 1/3・<a class="no-print" href="#/leave">從 Excel 批次貼上 →</a></span></div>
        ${absences.length ? html`<div class="scroll"><table class="t">
          <thead><tr><th>日期</th><th>節次</th><th>科目</th><th>假別</th><th>狀態</th><th class="no-print"></th></tr></thead>
          <tbody>${absences.map((a) => html`<tr>
            <td>${fmtDate(a.date)}</td><td>${a.period}</td><td>${a.subject ?? '—'}</td>
            <td>${a.typeLabel ?? a.type}${a.majorEvent ? html` <span class="badge v-safe">重大變故</span>` : ''}</td>
            <td class="small ${a.status === 'counted' ? '' : 'muted'}">${a.status === 'counted' ? (a.counted?.narrow ? '計入' : '計入（部分模式）') : STATUS[a.status] ?? a.status}</td>
            <td class="no-print"><div class="actions">
              ${a.type === 'personal' ? html`<button class="btn sm" data-action="toggle-major" data-id="${esc(a.id)}">${a.majorEvent ? '取消重大變故' : '標為重大變故'}</button>` : ''}
              <button class="btn sm danger" data-action="del-absence" data-id="${esc(a.id)}">刪除</button></div></td>
          </tr>`)}</tbody></table></div>` : html`<div class="empty-state">還沒有請假紀錄。</div>`}
      </div>
    </section>
  </div>`;
}
