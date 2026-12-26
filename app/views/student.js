// 單一學生（DESIGN.md §5「學生」、mockups/學生.html）：三個分頁——各科判定、缺曠檢核、請假紀錄
import { daySlots, ELECTIVE_NAMES, ELECTIVE_NOTE, LEAVE_TYPES, MODES, MODE_LABELS, MODE_SHORT } from '../../src/index.js';
import { enrollmentError, enrollmentText, hasEnrollment } from '../../src/enrollment.js';
import { missingNote } from '../../src/pending-leave.js';
import { html, raw, fmtDate, periodLabel, verdictView, todayIso, icon, officialOf, officialResult, modeLabel, reportModeOf, reportModeSelect } from '../ui.js';
import { subjectOrder, attendanceState } from '../model.js';
import { variantSeg, seatName } from './overview.js';
import { attendanceTab } from './attendance.js';
import { coverageNote } from './movenote.js';
import { effectiveAttendance } from '../roll.js';
import { halfStudentNote } from '../half.js';

const STATUS = { counted: '', not_counted_type: '不計入（假別）', no_class: '該節沒課', non_counted_period: '不計入的節次', non_credit: '無學分科目', duplicate: '重複登記', outside_semester: '學期外', not_enrolled: '轉入前／休學期間', superseded: '缺曠檔沒有這筆，未計入', unknown_type: '假別無法辨識', invalid: '資料有誤' };

/** 缺課達預警門檻（預設 1/4）的科目（依選定的節數算法） */
export function warnedSubjects(st, mode, variant) {
  return st.subjects.filter((s) => ['reached', 'near'].includes(s.modes[mode][variant].level));
}

function warningCard(app, st, subs, variant, pend) {
  const mode = app.ui.slipMode ?? officialOf(app.data);
  const hit = pend ? [] : warnedSubjects(st, mode, variant).filter((s) => !s.hold?.length);
  const held = st.subjects.filter((s) => s.hold?.length);
  const off = pend || held.length > 0;
  return html`<section class="card no-print">
    ${hit.length ? html`<div class="note warn">! ${st.student.name}：${hit.length} 科缺課達預警門檻（${hit.map((s) => `${s.subject}${s.modes[mode][variant].level === 'reached' ? '已達 1/3' : '預警'}`).join('、')}）。</div>` : ''}
    ${!pend && held.length ? html`<div class="note danger">✕ ${held.map((s) => s.subject).join('、')}暫停判定，處理好之前不能下載預警單。</div>` : ''}
    <div class="toolbar">
      <label class="field">預警單節數算法<select data-action="slip-mode">${Object.entries(MODE_LABELS).map(([k, l]) => html`<option value="${k}" ${k === mode ? raw('selected') : ''}>${l}${k === officialOf(app.data) ? '（正式）' : ''}</option>`)}</select></label>
      <div class="actions">
        <button class="btn" data-action="slip-dl" data-kind="docx" data-student="${st.student.id}" ${off ? 'disabled' : ''}>${icon('download', 18)}下載預警單 Word</button>
        <button class="btn" data-action="slip-dl" data-kind="xlsx" data-student="${st.student.id}" ${off ? 'disabled' : ''}>${icon('download', 18)}下載預警單 Excel</button>
      </div>
    </div>
  </section>`;
}

/** 學期中轉入、休學、復學（使用者 2026-12-26）：分母與分子都只算在校期間；都沒填＝全學期 */
function enrollmentCard(app, st) {
  const s = st.student;
  const error = enrollmentError(s);
  const input = (key, label) => html`<label class="field">${label}<input type="date" value="${s[key] ?? ''}" data-action="enroll-field" data-key="${key}" data-student="${s.id}" min="${app.data.semester.startDate}" max="${app.data.semester.endDate}"></label>`;
  return html`<details class="card no-print" ${hasEnrollment(s) ? raw('open') : ''}>
    <summary class="strong" style="min-height:44px;cursor:pointer;display:flex;align-items:center">在校期間（學期中轉入、休學、復學）${enrollmentText(s) ? `：${enrollmentText(s)}` : '：全學期'}</summary>
    <div class="toolbar">${input('enrolledFrom', '轉入日')}${input('suspendFrom', '休學起日')}${input('suspendTo', '休學迄日（復學前一天）')}</div>
    ${error ? html`<div class="note danger">✕ ${error}</div>` : html`<p class="small muted">有填日期的學生，總節數與缺課只算在校期間；沒填照全學期。</p>`}
  </details>`;
}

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
  const att = attendanceState(app.data, cls);
  const row = att.students.find((r) => r.student.id === studentId);
  const arow = effectiveAttendance(row, st.student, cls)?.att ?? row?.att;   // 含週課表補登
  const pend = st.pendingVerify;
  // 頁首說明差額（#143）：缺曠紀錄裡的曠事缺，有多少節真的列入各科（其餘是無學分科目、停課或該節沒課）
  const official = officialOf(app.data);
  const inSubjects = new Set(st.absences.filter((a) => a.status === 'counted' && a.counted?.[official]).map((a) => `${a.date}#${Number(a.period)}`));
  const listed = (arow?.records ?? []).filter((x) => inSubjects.has(`${x.date}#${Number(x.period)}`)).length;
  const tab = app.ui.stuTab ?? 'subjects';
  const TABS = [['subjects', '各科判定'], ['att', '缺曠檢核'], ['leave', `請假紀錄（${st.absences.length}）`]];
  const absences = [...st.absences].sort((a, b) => (b.date + String(b.period).padStart(2, '0')).localeCompare(a.date + String(a.period).padStart(2, '0')));

  return html`<div class="page">
    <nav class="crumbs no-print"><a href="#/overview">檢核結果</a><span>›</span><span>${seatName(st.student)}</span></nav>
    <div class="page-head">
      <div><h1><span class="muted">${cls.name}</span> ${seatName(st.student)}</h1>
        <p class="sub">學號 ${st.student.studentNo || '—'}・${cls.name}・曠課累計 ${st.absentTotal} 節${st.absentAlert ? `（已達 ${app.data.settings.absentAlert} 節）` : ''}${arow ? html`・全部缺曠 ${arow.total} 節・第 1～7 節曠事缺 ${pend ? html`<b style="color:var(--danger-text)">✕ 無法確定</b>` : `${arow.counted} 節，其中 ${listed} 節列入各科${listed < arow.counted ? '（其餘是無學分科目、停課或該節沒課）' : ''}${row ? ' ✓ 驗算通過' : ''}`}` : ''}</p></div>
      <div class="actions no-print">
        ${prev ? html`<a class="btn" href="#/student/${encodeURIComponent(prev.student.id)}" aria-label="上一位：${seatName(prev.student)}">${icon('left', 18)}${seatName(prev.student)}</a>` : ''}
        ${next ? html`<a class="btn" href="#/student/${encodeURIComponent(next.student.id)}" aria-label="下一位：${seatName(next.student)}">${seatName(next.student)}${icon('right', 18)}</a>` : ''}
      </div>
    </div>
    ${warningCard(app, st, subs, variant, pend)}
    ${halfStudentNote(app.data, cls, result, studentId)}
    ${enrollmentCard(app, st)}
    ${coverageNote(app, [cls])}
    <div class="tabs no-print" role="tablist" aria-label="學生資料">${TABS.map(([k, l]) => html`<button role="tab" aria-selected="${tab === k}" data-action="ui" data-key="stuTab" data-value="${k}">${l}</button>`)}</div>
    ${tab === 'att' ? attendanceTab(app, cls, st, att) : ''}
    ${tab === 'subjects' ? html`
    ${pend ? html`<div class="note danger">✕ 這位學生的缺曠驗算不一致（${pend}），各科判定先標「待驗算」，不出報告。<button class="btn ghost sm" data-action="ui" data-key="stuTab" data-value="att">看缺曠檢核</button></div>` : ''}
    <section class="card">
      <div class="card-head"><h2>各科判定</h2><span class="no-print actions">${variantSeg(app.ui)}${reportModeSelect(app)}<button class="btn sm" data-action="pick-open" data-scope="student" data-student="${studentId}" ${pend ? 'disabled' : ''}>選擇項目…</button>${['docx', 'xlsx'].map((k) => html`<button class="btn sm" data-action="report-summary" data-scope="student" data-student="${studentId}" data-kind="${k}" ${pend || !subs.some((sr) => !sr.hold?.length && sr.modes[reportModeOf(app)].noExclusion.reached) ? 'disabled title="依所選算法沒有達 1/3 的科目"' : ''}>總表 ${k === 'docx' ? 'Word' : 'Excel'}</button>`)}<button class="btn sm" data-action="report-bundle" data-scope="student" data-student="${studentId}" ${pend ? 'disabled' : ''}>下載本生各科證據報告</button></span></div>
      <div class="scroll"><table class="t stack stu-subj">
        <thead><tr><th>科目</th><th>正式判定</th>${MODES.map((k) => html`<th class="num">${modeLabel(k)}${k === officialOf(app.data) ? '（正式）' : ''}</th>`)}<th class="num">還能再缺（正式）</th><th></th></tr></thead>
        <tbody>${subs.map((sr) => { const v = verdictView(sr, variant); const m = (k) => sr.modes[k][variant];
          if (pend) return html`<tr><td class="td-head">${sr.subject}</td><td class="td-verdict"><span class="pill danger">✕ 待驗算</span></td>${MODES.map((k) => html`<td class="num muted td-num" data-label="${MODE_SHORT[k]}">—</td>`)}<td class="num muted td-rest" data-label="還能再缺（正式）">—</td><td></td></tr>`;
          if (v.cls === 'held') return html`<tr><td class="td-head">${sr.subject}</td><td class="td-verdict"><span class="pill danger">✕ 暫停判定</span> <span class="small">${v.text}</span></td>${MODES.map((k) => html`<td class="num muted td-num" data-label="${MODE_SHORT[k]}">—</td>`)}<td class="num muted td-rest" data-label="還能再缺（正式）">—</td>
            <td class="td-end"><a class="btn sm" href="#/subject/${encodeURIComponent(studentId)}/${encodeURIComponent(sr.subject)}">明細</a></td></tr>`;
          const elective = result.subjects.find((x) => x.subject === sr.subject)?.elective;
          return html`<tr><td class="td-head">${sr.subject}${elective ? html` <span class="tag">${ELECTIVE_NAMES[elective]}</span><div class="small muted">${ELECTIVE_NOTE}</div>` : ''}</td><td class="td-verdict"><span class="badge v-${v.cls}">${v.badge}</span> <span class="small">${v.text}</span></td>
            ${MODES.map((k) => html`<td class="num td-num" data-label="${MODE_SHORT[k]}" style="${m(k).reached ? 'color:var(--danger-text);font-weight:700' : ''}">${m(k).numerator}／${m(k).total}</td>`)}
            <td class="num td-rest" data-label="還能再缺（正式）">${officialResult(sr, variant).reached ? '已達' : officialResult(sr, variant).remaining}</td>
            <td class="td-end"><a class="btn sm" href="#/subject/${encodeURIComponent(studentId)}/${encodeURIComponent(sr.subject)}">明細</a></td></tr>`; })}</tbody>
      </table></div>
    </section>` : ''}

    ${tab === 'leave' ? html`<section class="cols">
      <div class="card side no-print">
        <h2>登記請假</h2>
        <label class="field">日期<input type="date" value="${date}" data-action="ui-input" data-key="absDate" min="${app.data.semester.startDate}" max="${app.data.semester.endDate}"></label>
        <div class="field">節次（勾選；科目依當天實際課表自動對應）
          <div style="display:flex;flex-direction:column;gap:2px">
            ${slots.length ? slots.map((s) => html`<label class="check"><input type="checkbox" name="absPeriod" value="${s.period}"> ${periodLabel(s.period)}・${s.subject}${s.origin === 'move' ? '（調課）' : ''}</label>`) : html`<span class="muted">這天沒有課（非上課日或沒有課表）。</span>`}
          </div>
        </div>
        <label class="field">假別<select name="absType">${Object.entries(LEAVE_TYPES).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></label>
        <label class="check"><input type="checkbox" name="absMajor"> 重大變故事假（經會議通過）</label>
        <label class="field">備註<input type="text" name="absNote" placeholder="例如：假單編號"></label>
        <button class="btn primary" data-action="add-absence" data-student="${studentId}" ${slots.length ? '' : 'disabled'}>加入請假紀錄</button>
      </div>
      <div class="card main">
        <div class="card-head"><h2>請假紀錄（${absences.length}）</h2><span class="small muted">曠課、事假、缺計入 1/3<span class="no-print">・<a href="#/leave">從 Excel 批次貼上 →</a></span></span></div>
        ${absences.length ? leaveList(app, studentId, absences) : html`<div class="empty-state">還沒有請假紀錄。</div>`}
      </div>
    </section>` : ''}
  </div>`;
}

const typeOf = (a) => a.typeLabel ?? a.type;

/** 請假紀錄：按月分段可收合，可依科目、假別篩選。收合的月份只在畫面上藏起來，列印時全部印出 */
function leaveList(app, studentId, absences) {
  const uniq = (f) => [...new Set(absences.map(f))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const subjects = uniq((a) => a.subject ?? '—');
  const types = uniq(typeOf);
  const subject = subjects.includes(app.ui.absSubject) ? app.ui.absSubject : '';
  const type = types.includes(app.ui.absKind) ? app.ui.absKind : '';
  const rows = absences.filter((a) => (!subject || (a.subject ?? '—') === subject) && (!type || typeOf(a) === type));
  const months = [...new Set(rows.map((a) => a.date.slice(0, 7)))];
  const isOpen = (m, i) => app.ui.absMonths?.[`${studentId}|${m}`] ?? i === 0;
  const select = (key, label, list, cur) => html`<label class="field">${label}<select data-action="ui-input" data-key="${key}"><option value="">全部</option>${list.map((x) => html`<option value="${x}" ${x === cur ? raw('selected') : ''}>${x}</option>`)}</select></label>`;
  return html`<div class="toolbar no-print">
      ${select('absSubject', '科目', subjects, subject)}${select('absKind', '假別', types, type)}
      <span class="small muted">顯示 ${rows.length}／${absences.length} 筆</span>
    </div>
    ${rows.length ? html`<div class="scroll"><table class="t stack abs-list">
          <thead><tr><th>日期</th><th>節次</th><th>科目</th><th>假別</th><th>狀態</th><th class="no-print"></th></tr></thead>
          ${months.map((m, i) => { const list = rows.filter((a) => a.date.startsWith(m)); const open = isOpen(m, i); return html`<tbody class="abs-month"><tr><td colspan="6" class="td-full"><button class="month-toggle" data-action="abs-month" data-key="${studentId}|${m}" data-value="${open ? '' : '1'}" aria-expanded="${open}"><span class="no-print">${open ? '▾' : '▸'} </span>${Number(m.slice(5))} 月・${list.length} 筆</button></td></tr></tbody>
          <tbody class="${open ? '' : 'collapsed'}">${list.map((a) => leaveRow(app, studentId, a))}</tbody>`; })}
        </table></div>` : html`<div class="empty-state">沒有符合篩選的紀錄。</div>`}`;
}

function leaveRow(app, studentId, a) {
  // 「前往這一筆」指到的紀錄：日期（＋節次）相同
  const [date, period] = String(app.ui.stuAt ?? '').split('_');
  const at = a.date === date && (period === undefined || String(a.period) === period);
  return html`<tr ${at ? raw('class="row-focus" tabindex="-1"') : ''}>
            <td class="td-head">${fmtDate(a.date)}${at ? html` <span class="pill info no-print">● 前往的這一筆</span>` : ''}</td><td>${periodLabel(a.period)}</td><td>${a.subject ?? '—'}</td>
            <td>${a.typeLabel ?? a.type}${a.majorEvent ? html` <span class="badge v-safe">重大變故</span>` : ''}${a.status === 'counted' && missingNote(a) ? html`<div class="small muted">${missingNote(a)}</div>` : ''}</td>
            <td class="small td-end ${a.status === 'counted' ? '' : 'muted'}">${a.status === 'counted' ? (a.counted?.[officialOf(app.data)] ? '計入' : a.counted && Object.values(a.counted).some(Boolean) ? '計入（僅參考算法）' : '不計入（停課）') : STATUS[a.status] ?? a.status}</td>
            <td class="no-print td-full">${a.source === '缺曠匯入' || a.source === '週課表補登' ? html`<div class="actions">${a.source === '週課表補登' ? html`<a class="small" href="#/roll">週課表補登 ›</a>` : html`<span class="small muted">來自缺曠檔</span>`}
              ${a.type === 'personal' ? html`<button class="btn sm" data-action="toggle-major-att" data-student="${studentId}" data-date="${a.date}" data-period="${a.period}">${a.majorEvent ? '取消重大變故' : '標為重大變故'}</button>` : ''}</div>` : html`<div class="actions">
              ${a.type === 'personal' ? html`<button class="btn sm" data-action="toggle-major" data-id="${a.id}">${a.majorEvent ? '取消重大變故' : '標為重大變故'}</button>` : ''}
              <button class="btn sm row-del ${app.ui.confirmDelAbs === a.id ? 'confirm' : ''}" data-action="del-absence" data-id="${a.id}">${app.ui.confirmDelAbs === a.id ? '確定刪除？' : '刪除'}</button></div>`}</td>
          </tr>`;
}
