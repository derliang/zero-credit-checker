// 單一學生（DESIGN.md §5「學生」、mockups/學生.html）：三個分頁——各科判定、缺曠檢核、請假紀錄
import { listNeighbours } from '../listorder.js';
import { pickAll } from '../pickall.js';
import { totalDoubts } from '../credits.js';
import { doubtMark } from './doubt.js';
import { leaveCounts, countsText } from '../leavecounts.js';
import { dayGrid, groupByDay, shortType, DAY_GRID_HINT } from './daygrid.js';
import { weekIndex } from '../../src/date.js';
import { compareSubjects } from '../../src/subject-order.js';
import { daySlots, ELECTIVE_NOTE, electiveTag, LEAVE_TYPES } from '../../src/index.js';
import { enrollmentError, enrollmentText, hasEnrollment } from '../../src/enrollment.js';
import { missingNote } from '../../src/pending-leave.js';
import { uncertainNote } from '../../src/uncertainty.js';
import { html, raw, fmtDate, periodLabel, verdictView, todayIso, icon, officialOf, officialResult, modeLabel, reportModeOf, reportGate, blockedNote, splitText, countTypes, gapCell, GAP_HEAD } from '../ui.js';
import { attendanceOf, movesConfirmed, countedPeriodsOf } from '../model.js';
import { periodsText, ratioText, MOVED_IN_TALLY } from '../../src/wording.js';
import { ABSENT_TALLY_TYPES } from '../../src/engine.js';
import { remindFor } from '../../src/index.js';
import { hasAbsenceData } from '../flow.js';
import { variantSeg, seatName } from './overview.js';
import { attendanceTab } from './attendance.js';
import { coverageNote, moveAlerts, dataAsOf } from './movenote.js';
import { effectiveAttendance, cellKey } from '../roll.js';
import { rowEffect } from '../leavepaste.js';
import { halfStudentNote } from '../half.js';
import { modeTag } from './shell.js';
import { actualCourseField } from './actualcourse.js';
import { allRecords, countNote } from '../records.js';
import { homeroomTag } from '../homeroom.js';
import { staleReason } from '../originals.js';
import { staleNote } from './originals.js';
import { majorReviewCard, factCard } from './decisions.js';
import { latestAppeal } from '../decisionlist.js';
import { warningCard, appealCard } from './notices.js';

export const STATUS = { counted: '', planned: '預排請假（日期未到）', not_counted_type: '不計入（假別）', activity_skipped: '活動上的曠課，已設為不計', no_class: '該節沒課', non_counted_period: '不計入的節次', moved_non_counted: '不計節次調入，不算授課也不算缺課', non_credit: '無學分科目', duplicate: '重複登記', outside_semester: '學期外', after_term: '學期已結束', not_enrolled: '轉入前／休學期間', superseded: '缺曠檔沒有這筆，未計入', unknown_type: '假別無法辨識', invalid: '資料有誤' };

/** 缺課達預警門檻（預設 1/4）的科目（依選定的節數算法） */
export function warnedSubjects(st, mode, variant) {
  return st.subjects.filter((s) => ['reached', 'near'].includes(s.modes[mode][variant].level));
}

/** 匯出這位學生的資料（第四批第 11 項）：三種文件各一列，寫明內容與不能下載的原因 */
function exportCard(app, st, subs, variant, pend, gate) {
  const mode = reportModeOf(app);   // 一律正式算法（設計稿第 9 項）
  const id = st.student.id;
  const held = st.subjects.filter((s) => s.hold?.length);
  const flagged = subs.some((sr) => !sr.hold?.length && sr.modes[reportModeOf(app)].noExclusion.reached);
  const stale = staleReason(app.data);
  const slipOff = stale || st.blocked || (pend ? '缺曠驗算不一致' : held.length ? `${held.map((s) => s.subject).join('、')}暫停判定` : '');
  const sumOff = stale || st.blocked || (pend ? '缺曠驗算不一致' : flagged ? '' : '依所選算法沒有達 1/3 的科目');
  const repOff = stale || st.blocked || (pend ? '缺曠驗算不一致' : gate.reason);
  const row = (title, text, off, buttons) => html`<div class="export-row"><div><b>${title}</b><p class="small muted">${text}</p>${off ? html`<p class="small st-warn">! 現在不能下載：${off}</p>` : ''}</div><div class="actions">${buttons}</div></div>`;
  const two = (action, off, extra) => ['docx', 'xlsx'].map((k) => html`<button class="btn sm" data-action="${action}" ${extra} data-kind="${k}" data-student="${id}" ${off ? 'disabled' : ''}>${icon('download', 16)} ${k === 'docx' ? 'Word' : 'Excel'}</button>`);
  return html`<section class="card no-print export-card" aria-label="匯出資料">
    <h2>匯出這位學生的資料</h2>
    ${staleNote(app)}
    <p class="small muted">依「${modeLabel(mode)}」${mode === officialOf(app.data) ? '（正式）' : '（參考）'}計算；算法在「各科判定」上方的「改算法」設定。</p>
    ${row('預警單', '通知用：列出達預警與已達 1/3 的科目。', slipOff, two('slip-dl', slipOff, ''))}
    ${row('各科總表', '一張表列出所有達 1/3 的科目。', sumOff, two('report-summary', sumOff, raw('data-scope="student"')))}
    ${row('缺課明細表', '每科一份逐節明細，含簽核欄。', repOff, html`<button class="btn sm primary" data-action="report-bundle" data-scope="student" data-student="${id}" ${repOff ? 'disabled' : ''}>${icon('download', 16)} 下載各科（zip）</button><button class="btn sm" data-action="pick-open" data-scope="student" data-student="${id}" ${repOff ? 'disabled' : ''}>挑選科目…</button>`)}
    ${held.length && !pend ? html`<a class="fix-link small" href="#/todo">到「待處理」看暫停原因與處理 ›</a>` : ''}
  </section>`;
}

/** 設計稿 P08：缺課長條＋1/3 虛線刻度；長條以 1/2 應出席節數為滿格，虛線落在 2/3 處 */
function gapBar(m, level) {
  const full = Math.max(1, m.total / 2);
  const w = Math.min(100, Math.round((m.numerator / full) * 100));
  const tone = level === 'reached' ? 'danger' : level === 'near' ? 'warn' : level === 'watch' ? 'info' : '';
  return html`<div class="gap-bar ${tone}" aria-hidden="true"><i style="width:${w}%"></i><b class="gap-third"></b></div>`;
}

/**
 * 設計稿 P08：結論放大在姓名下。缺資料、暫停判定、只是提醒都不能寫成「沒事」（#245）：
 * 綠色只用在「有缺曠資料、每一科都判得出來、也沒有任何一科達提醒門檻」。
 */
export function verdictBar(st, { mode, variant, pend, noData, near: nearAt, waived = new Set() }) {
  if (pend) return '';
  const live = st.subjects.filter((s) => !s.hold?.length);
  const held = st.subjects.length - live.length;
  const at = (lv) => live.filter((s) => s.modes[mode][variant].level === lv);
  const reached = at('reached').filter((s) => !waived.has(s.subject));
  const changed = at('reached').filter((s) => waived.has(s.subject));   // 申復改判：已達但不以零分計，不算在要 0 分的科目裡
  const near = at('near');
  const remind = at('remind');
  const nums = (list) => list.map((s) => `${s.subject} ${s.modes[mode][variant].numerator}／${s.modes[mode][variant].total}`).join('、');
  const bar = (tone, title, text, tail = '') => html`<div class="status-bar ${tone}" role="status"><b>${title}</b><span>${text}</span>${tail ? html`<span class="small status-tail">${tail}</span>` : ''}</div>`;
  const heldText = held ? `另 ${held} 科暫停判定` : '';
  const others = [near.length ? `另有 ${near.length} 科預警` : '沒有其他科預警', heldText];
  if (reached.length) return bar('danger', `✕ ${reached.length} 科已達 1/3（要 0 分）`, nums(reached), [changed.length ? `另 ${changed.length} 科改判：不以零分計（${nums(changed)}）` : '', ...others].filter(Boolean).join('；'));
  if (changed.length) return bar('info', `● ${changed.length} 科已達 1/3，改判：不以零分計`, nums(changed), others.filter(Boolean).join('；'));
  if (near.length) return bar('warn', `! ${near.length} 科要預警（缺課達 ${ratioText(nearAt)}）`, nums(near), heldText);
  if (held && !live.length) return bar('warn', '! 暫停判定', `${held} 科都還不能判定，請先到「待處理」處理資料問題。`);
  if (noData) return bar('info', '● 還沒有缺曠資料', '不能確認有沒有缺課；匯入缺曠檔後才知道。', heldText);
  if (!live.length) return bar('info', '● 沒有可判定的科目', '請先確認課表與學分。');
  if (remind.length) return bar('warn', `△ ${remind.length} 科達提醒門檻（缺課達 ${ratioText(remindFor(nearAt))}）`, nums(remind), ['尚未達預警', heldText].filter(Boolean).join('；'));
  if (held) return bar('warn', `! 另 ${held} 科暫停判定`, '判得出來的科目目前都沒達提醒門檻。');
  return bar('ok', '✓ 各科都沒達提醒門檻', '依目前已匯入的資料計算。');
}

/** 學期中轉入、休學、復學（使用者 2026-12-26）：分母與分子都只算在校期間；都沒填＝全學期 */
function enrollmentCard(app, st) {
  const s = st.student;
  const error = enrollmentError(s);
  const input = (key, label) => html`<label class="field">${label}<input type="date" value="${s[key] ?? ''}" data-action="enroll-field" data-key="${key}" data-student="${s.id}" min="${app.data.semester.startDate}" max="${app.data.semester.endDate}"></label>`;
  // 第 13 項：設定在校期間是功能，用看得到的按鈕打開，不收在摺疊裡
  const open = hasEnrollment(s) || app.ui.enrollEdit === s.id;
  return html`<section class="card enroll no-print">
    <div class="card-head"><h2>在校期間：${enrollmentText(s) || '全學期'}</h2>${open ? '' : html`<button type="button" class="btn sm" data-action="ui" data-key="enrollEdit" data-value="${s.id}">填轉入／休學日期</button>`}</div>
    ${open ? html`<div class="toolbar">${input('enrolledFrom', '轉入日')}${input('suspendFrom', '休學起日')}${input('suspendTo', '休學迄日（復學前一天）')}</div>
    ${error ? html`<div class="note danger">✕ ${error}</div>` : html`<p class="small muted">有填日期的學生，應出席節數與缺課只算在校期間；沒填照全學期。</p>`}` : ''}
  </section>`;
}

/** 手動登記的節次選項：送出前就寫出會不會計入；同一節已有紀錄就顯示原紀錄，勾選＝取代（規則 28、免學習方案 6） */
function slotChoice(app, cls, result, att, studentId, date, slot) {
  const old = (cls.absences ?? []).find((a) => a.studentId === studentId && a.date === date && String(a.period) === String(slot.period));
  const covered = () => Boolean(att.covered?.has(cellKey(studentId, date, slot.period)));
  const effect = rowEffect({ date, period: slot.period, subject: slot.subject, type: 'absent' }, { result, mode: officialOf(app.data), covered });
  return html`<label class="check slot-choice"><input type="checkbox" name="absPeriod" value="${slot.period}"> ${periodLabel(slot.period)}・${slot.subject}${slot.origin === 'move' ? '（調課）' : ''}
    <span class="small ${effect.warn ? 'st-warn' : 'muted'}">${effect.warn ? '! ' : ''}${effect.text}</span>${old ? html`<span class="small st-warn">原為${LEAVE_TYPES[old.type] ?? old.type}，勾選＝取代</span>` : ''}</label>`;
}

export function studentView(app, cls, result, studentId) {
  const st = result.students.find((s) => s.student.id === studentId);
  if (!st) return html`<div class="page"><div class="card empty-state">找不到這位學生。<a class="btn" href="#/overview">回檢核結果</a></div></div>`;
  const variant = app.ui.variant;
  const doubts = totalDoubts(app.data, cls, result);
  const subs = st.subjects;
  const date = app.ui.absDate || todayIso();
  const slots = result.schedule ? daySlots(result.schedule, date) : [];
  const idx = result.students.findIndex((s) => s.student.id === studentId);
  // 第 14 項：從名單點進來的，上一位／下一位照那張名單（可以跨班）；否則照班級座號
  const fromList = listNeighbours(app, studentId, cls.id);
  const step = (x) => (x ? { id: x.student.id, cls: cls.id, name: seatName(x.student) } : null);
  const prev = fromList ? fromList.prev : step(result.students[idx - 1]);
  const next = fromList ? fromList.next : step(result.students[idx + 1]);
  const stuLink = (x) => `#/student/${encodeURIComponent(x.id)}${x.cls && x.cls !== cls.id ? `?class=${encodeURIComponent(x.cls)}` : ''}`;
  const att = attendanceOf(app.data, cls, result);
  const row = att.students.find((r) => r.student.id === studentId);
  const arow = effectiveAttendance(row, st.student, cls)?.att ?? row?.att;   // 含週課表補登
  const pend = st.pendingVerify;
  // 頁首說明差額（#143）：缺曠紀錄裡的曠事缺，有多少節真的計入缺課（其餘是無學分科目、停課或該節沒課）
  const official = officialOf(app.data);
  const inSubjects = new Set(st.absences.filter((a) => a.status === 'counted' && a.counted?.[official]).map((a) => `${a.date}#${Number(a.period)}`));
  const listed = (arow?.records ?? []).filter((x) => inSubjects.has(`${x.date}#${Number(x.period)}`)).length;
  // 缺曠檔裡日期未到的請假（#312）：算在「符合缺課條件」裡，但還沒缺課、不計入缺課
  const planned = (arow?.records ?? []).filter((x) => x.counted && x.date > todayIso()).length;
  const tab = app.ui.stuTab ?? 'subjects';
  const absences = allRecords(st).reverse();   // 全部假別，新的在上面
  const countedN = absences.filter((a) => isCounted(app, a)).length;
  const mode = reportModeOf(app);
  const trial = mode !== official;
  const gate = reportGate(app, movesConfirmed(app.data));
  const TABS = [['subjects', '各科判定'], ['att', '缺曠檢核'], ['leave', `缺曠紀錄（${absences.length}）`]];
  const tabName = { att: '缺曠檢核', leave: '缺曠紀錄' }[tab] ?? '各科判定';
  const asOf = dataAsOf(app.data, [cls]).date;
  const heldList = st.subjects.filter((s) => s.hold?.length);
  const stale = staleReason(app.data);
  const waived = new Set(subs.filter((sr) => latestAppeal(app.data, cls.id, studentId, sr.subject)?.result === 'changed').map((sr) => sr.subject));
  const slipOff = stale ? stale : st.blocked ? st.blocked : pend ? '缺曠驗算不一致' : heldList.length ? `${heldList.map((s) => s.subject).join('、')}暫停判定` : '';
  const sumOff = stale ? stale : st.blocked ? st.blocked : pend ? '缺曠驗算不一致' : subs.some((sr) => !sr.hold?.length && sr.modes[mode].noExclusion.reached) ? '' : '依所選算法沒有達 1/3 的科目';

  return html`<div class="page">
    <div class="stu-nav no-print"><span class="spacer"></span>
      ${prev ? html`<a class="btn sm" href="${stuLink(prev)}" data-nav="same" aria-label="上一位：${prev.name}">${icon('left', 16)}上一位：${prev.name}</a>` : ''}
      ${fromList ? html`<span class="small muted list-pos">第 ${fromList.index + 1}／${fromList.total} 位</span>` : ''}
      ${next ? html`<a class="btn sm" href="${stuLink(next)}" data-nav="same" aria-label="下一位：${next.name}">下一位：${next.name}${icon('right', 16)}</a>` : ''}
    </div>
    <div class="page-head">
      <div class="ph-main"><h1><span class="muted">${cls.name}${homeroomTag(app.data, cls)}</span> <span class="nw">${seatName(st.student)}</span>・${tabName}</h1><p class="sub">依「${modeLabel(mode)}」${trial ? '（參考試算）' : '（正式）'}${asOf ? `・資料截至 ${fmtDate(asOf, false)}` : ''}</p></div>
      <div class="actions no-print">
        ${tab === 'subjects' ? html`<button type="button" class="btn" data-action="slip-dl" data-kind="docx" data-student="${studentId}" ${slipOff ? 'disabled' : ''} title="${slipOff ? `現在不能下載：${slipOff}` : 'Word 檔；Excel 與缺課明細表在頁面下方'}">${icon('download', 18)}下載預警單（Word）</button>
        <button type="button" class="btn" data-action="report-summary" data-scope="student" data-kind="docx" data-student="${studentId}" ${sumOff ? 'disabled' : ''} title="${sumOff ? `現在不能下載：${sumOff}` : 'Word 檔；Excel 與缺課明細表在頁面下方'}">${icon('download', 18)}下載各科總表（Word）</button>
        <button type="button" class="btn" data-action="dl-open-dialog" data-scope="student" data-cls="${cls.id}" data-student="${studentId}" title="挑科目、報表與格式，或加同班其他學生">自訂下載…</button>
        <button type="button" class="btn ghost export-jump" data-action="export-jump">更多下載</button>` : ''}
      </div>
    </div>
    <div class="tabs no-print" role="tablist" aria-label="學生資料">${TABS.map(([k, l]) => html`<button role="tab" aria-selected="${tab === k}" data-action="ui" data-key="stuTab" data-value="${k}">${l}</button>`)}</div>
    ${tab === 'att' ? attendanceTab(app, cls, st, att) : ''}
    ${tab === 'subjects' ? html`
    ${verdictBar(st, { mode, variant, pend, noData: !st.absences.length && !hasAbsenceData(app.data, [cls]), near: result.meta.near, waived })}
    ${blockedNote(st.blocked)}
    ${gate.note}
    ${pend ? html`<div class="note danger">✕ 這位學生的缺曠驗算不一致（${pend}），各科判定先標「待驗算」，不出報告。<button class="btn ghost sm" data-action="ui" data-key="stuTab" data-value="att">看缺曠檢核</button></div>` : ''}
    ${moveAlerts([...new Map(subs.flatMap((sr) => sr.notices ?? []).map((n) => [n.key, n])).values()])}
    <section class="card stu-judge sticky-list">
      <div class="card-head"><h2>各科判定</h2>${modeTag(app)}</div>
      <div class="scroll"><table class="t stack stu-subj" data-freeze="1">
        <thead><tr><th>科目</th><th>${trial ? html`判定（參考試算：${modeLabel(mode)}）` : '正式判定'}</th><th class="gap-col">缺課／應出席節數<span class="small muted">（虛線＝1/3）</span></th><th class="num">${GAP_HEAD}（${trial ? '參考' : '正式'}）</th><th></th></tr></thead>
        <tbody>${subs.map((sr) => { const v = verdictView(sr, variant, mode); const m = (k) => sr.modes[k][variant];
          if (pend) return html`<tr><td class="td-head">${sr.subject}</td><td class="td-verdict"><span class="pill danger">✕ 待驗算</span></td><td class="muted" data-label="缺課">—</td><td class="num muted td-rest" data-label="${GAP_HEAD}">—</td><td></td></tr>`;
          if (v.cls === 'held') return html`<tr><td class="td-head">${sr.subject}</td><td class="td-verdict"><span class="pill danger">✕ 暫停判定</span> <span class="small">${v.text}</span></td><td class="muted" data-label="缺課">—</td><td class="num muted td-rest" data-label="${GAP_HEAD}">—</td>
            <td class="td-end"><a class="btn sm" href="#/subject/${encodeURIComponent(studentId)}/${encodeURIComponent(sr.subject)}">明細</a></td></tr>`;
          const elective = result.subjects.find((x) => x.subject === sr.subject)?.elective;
          return html`<tr><td class="td-head">${sr.subject}${elective ? html` <span class="tag">${electiveTag(elective, officialResult(sr, variant, mode).reached)}</span><div class="small muted">${ELECTIVE_NOTE}</div>${actualCourseField(cls, studentId, sr.subject)}` : ''}</td><td class="td-verdict"><span class="badge v-${v.cls}">${v.badge}</span> <span class="small">${v.text}</span>${uncertainNote(sr, officialOf(app.data), variant) ? html`<div class="small move-mark">▲ ${uncertainNote(sr, officialOf(app.data), variant)}</div>` : sr.notices?.length ? html`<div class="small move-mark">! 調課待處理</div>` : ''}${doubtMark(doubts.get(sr.subject))}</td>
            <td class="gap-col" data-label="缺課">${gapBar(m(mode), m(mode).level)}<span class="small muted">${m(mode).numerator}／${m(mode).total}${m(mode).numerator ? `・${splitText(m(mode))}` : ''}</span></td>
            <td class="num td-rest" data-label="${GAP_HEAD}">${officialResult(sr, variant, mode).reached ? '已達' : gapCell(officialResult(sr, variant, mode).remaining)}</td>
            <td class="td-end"><a class="btn sm" href="#/subject/${encodeURIComponent(studentId)}/${encodeURIComponent(sr.subject)}">明細</a></td></tr>`; })}</tbody>
      </table></div>
      ${st.absences.some((a) => a.majorEvent) || variant === 'majorExcluded' ? html`<div class="actions no-print">${variantSeg(app.ui)}</div>` : ''}
    </section>
    ${factCard(app, cls, result, studentId, pend)}
    ${warningCard(app, cls, studentId, subs.map((sr) => sr.subject))}
    ${appealCard(app, cls, studentId, subs.map((sr) => sr.subject))}
    <section class="card stu-summary" aria-label="摘要">
      <dl>
        <div><dt>學號</dt><dd>${st.student.studentNo || '—'}</dd></div>
        <div><dt>事假・曠課</dt><dd>事假 ${st.leaveAbsentTotal - st.absentTotal} 節・曠課 ${st.absentTotal} 節・合計 ${st.leaveAbsentTotal} 節${st.absentAlert ? html` <span class="pill danger">曠課已達 ${result.meta.absentAlert} 節</span>` : ''}</dd></div>
        ${arow ? html`<div class="wide"><dt>各假別節數</dt><dd>${countsText(leaveCounts({ row: att.students.find((r) => r.student.id === studentId), student: st.student, cls }))}</dd></div>
        <div class="wide"><dt>符合缺課條件<span class="small muted">（${periodsText(countedPeriodsOf(app.data.settings))}的曠課、事假、缺）</span></dt><dd>${pend ? html`<b class="st-danger">✕ 無法確定</b>` : html`${arow.counted} 節${arow.counted ? html`<span class="small">（${splitText(countTypes((arow.records ?? []).filter((x) => x.counted)), true)}）</span>` : ''}${row ? html` <span class="pill ok">✓ 驗算通過</span>` : ''}`}</dd></div>
        ${pend ? '' : html`<div class="sub-row"><dt>計入缺課節數</dt><dd>${listed} 節</dd></div>
        <div class="sub-row"><dt>未計入</dt><dd>${Math.max(0, arow.counted - listed)} 節${listed < arow.counted ? html`<span class="small muted">（無學分科目、停課或該節沒課${planned ? `；含日期未到的預排請假 ${planned} 節` : ''}）</span>` : ''}</dd></div>`}` : ''}
      </dl>
    </section>
    ${halfStudentNote(app.data, cls, result, studentId)}
    ${enrollmentCard(app, st)}
    ${exportCard(app, st, subs, variant, pend, gate)}
    ${coverageNote(app, [cls])}` : ''}

    ${tab === 'leave' ? html`${majorReviewCard(app, cls, studentId)}<section class="cols">
      <div class="card side no-print">
        <h2>逐筆登記</h2>
        <p class="small muted">知道日期與節次時用這裡；要一次補登多天，按右邊「週課表補登」在週課表上點。</p>
        <label class="field">日期<input type="date" value="${date}" data-action="ui-input" data-key="absDate" min="${app.data.semester.startDate}" max="${app.data.semester.endDate}"></label>
        <div class="field">節次（勾選；科目依當天實際課表自動對應）
          ${slots.length > 1 ? html`<div class="toolbar">${pickAll('abs-period', { what: '要登記的節次', unit: '節' })}</div>` : ''}
          <div class="stack-2" data-pick="abs-period">
            ${slots.length ? slots.map((s) => slotChoice(app, cls, result, att, studentId, date, s)) : html`<span class="muted">這天沒有課（非上課日或沒有課表）。</span>`}
          </div>
          <span class="small muted">右邊是登記曠課、事假、缺時的影響；其他假別只記錄，不計入缺課。</span>
        </div>
        <label class="field">假別<select name="absType">${Object.entries(LEAVE_TYPES).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></label>
        <label class="check"><input type="checkbox" name="absMajor"> 重大變故事假（經會議通過）</label>
        <label class="field">備註<input type="text" name="absNote" placeholder="例如：假單編號"></label>
        <button class="btn primary" data-action="add-absence" data-student="${studentId}" ${slots.length ? '' : 'disabled'}>加入缺曠紀錄</button>
      </div>
      <div class="card main sticky-list">
        <div class="card-head"><h2>缺曠紀錄</h2><a class="btn primary no-print" href="#/roll?class=${encodeURIComponent(cls.id)}&student=${encodeURIComponent(studentId)}">週課表補登</a></div>
        <p class="small muted"><b>${countNote(absences.length, countedN)}。</b>所有假別都列出。計入缺課的假別：曠課、事假、缺（深色）；其他假別只記錄、不計入（淡色）。「週課表補登」會打開週課表，已選好${seatName(st.student)}、停在最近一週。</p>
        ${absences.length ? leaveList(app, studentId, absences, result) : html`<div class="empty-state">還沒有缺曠紀錄。</div>`}
      </div>
    </section>` : ''}
  </div>`;
}

const typeOf = (a) => a.typeLabel ?? a.type;

/** 這一筆有沒有算進缺課（本校正式算法） */
const isCounted = (app, a) => a.status === 'counted' && !!a.counted?.[officialOf(app.data)];

/** 請假紀錄：一天一行、按月分段可收合，可依科目、假別篩選。收合的部分只在畫面上藏起來，列印時全部印出 */
function leaveList(app, studentId, absences, result) {
  const uniq = (f) => [...new Set(absences.map(f))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  const credits = new Map(result?.subjects.map((s) => [s.subject, s.credits]));
  const subjects = uniq((a) => a.subject ?? '—').sort((a, b) => compareSubjects(a, b, (n) => credits.get(n)));
  const types = uniq(typeOf);
  const subject = subjects.includes(app.ui.absSubject) ? app.ui.absSubject : '';
  const type = types.includes(app.ui.absKind) ? app.ui.absKind : '';
  const rows = absences.filter((a) => (!subject || (a.subject ?? '—') === subject) && (!type || typeOf(a) === type));
  const months = [...new Set(rows.map((a) => a.date.slice(0, 7)))];
  const isOpen = (m, i) => app.ui.absMonths?.[`${studentId}|${m}`] ?? i === 0;
  const select = (key, label, list, cur) => html`<label class="field">${label}<select data-action="ui-input" data-key="${key}"><option value="">全部</option>${list.map((x) => html`<option value="${x}" ${x === cur ? raw('selected') : ''}>${x}</option>`)}</select></label>`;
  return html`<div class="toolbar no-print">
      ${select('absSubject', '科目', subjects, subject)}${select('absKind', '假別', types, type)}
      <span class="small muted">顯示 ${rows.length}／${absences.length} 筆，其中計入 ${rows.filter((a) => isCounted(app, a)).length} 筆</span>
    </div>
    ${rows.length ? leaveGrid(app, studentId, rows, { months, isOpen, result }) : html`<div class="empty-state">沒有符合篩選的紀錄。</div>`}`;
}

/** 「前往這一筆」指到的紀錄：日期（＋節次）相同 */
const isFocus = (app, date, list) => {
  const [d, period] = String(app.ui.stuAt ?? '').split('_');
  return date === d && (period === undefined || list.some((a) => String(a.period) === period));
};

function leaveGrid(app, studentId, rows, { months, isOpen, result }) {
  const sch = result?.schedule;
  const open = new Set(months.filter((m, i) => isOpen(m, i) || String(app.ui.stuAt ?? '').startsWith(m)));   // 指到的那一筆所在月份一定打開
  const dayKey = (day) => `${studentId}|${day.date}`;
  const expanded = (day) => app.ui.absDayOpen === dayKey(day);
  const counted = (a) => isCounted(app, a);
  const days = groupByDay(rows);
  return html`<p class="small muted">${DAY_GRID_HINT} 按「明細」看科目、改重大變故或刪除。</p>${dayGrid({
    days,
    cell: (a) => ({ text: shortType(a.type, typeOf(a)), counted: counted(a), title: `第 ${a.period} 節 ${a.subject ?? ''} ${typeOf(a)}`.trim() }),
    week: (day) => (sch ? sch.info.get(day.date)?.week ?? weekIndex(day.date, sch.weekOneMonday) : ''),
    // 不計入的節次併成一句：整天病假不必一節寫一行
    notes: (day) => {
      const off = (moved) => day.list.filter((a) => !counted(a) && !a.planned && (a.status === 'moved_non_counted') === moved).map((a) => Number(a.period)).sort((x, y) => x - y);
      const line = (list, text) => (list.length ? `第 ${list.join('、')} 節${text}` : '');
      return [...new Set([...day.list.flatMap((a) => [a.majorEvent ? '重大變故' : '', a.status === 'counted' && missingNote(a) ? missingNote(a) : '', eventNote(a)]),
        ...day.list.filter((a) => a.planned).map((a) => `第 ${a.period} 節預排${typeOf(a)}（日期未到，不計入）`),
        line(off(false), '不計入'),
        // 收合時也看得出曠課還算在曠課累計（#313）
        line(off(true), `${STATUS.moved_non_counted}${day.list.some((a) => a.status === 'moved_non_counted' && ABSENT_TALLY_TYPES.includes(a.type)) ? `；${MOVED_IN_TALLY}` : ''}`)])];
    },
    head: (day) => html` <button type="button" class="btn ghost sm no-print" data-action="abs-day" data-key="${dayKey(day)}" aria-expanded="${expanded(day)}">明細 ${expanded(day) ? '▾' : '▸'}</button>${isFocus(app, day.date, day.list) ? html` <span class="pill info no-print">● 你剛才點選要看的紀錄</span>` : ''}`,
    rowAttrs: (day) => {
      const cls = [isFocus(app, day.date, day.list) ? 'row-focus' : '', open.has(day.date.slice(0, 7)) ? '' : 'collapsed-row'].filter(Boolean).join(' ');
      return raw(`class="${cls}"${isFocus(app, day.date, day.list) ? ' tabindex="-1"' : ''}`);
    },
    monthRow: (m, cols) => { const mine = rows.filter((a) => a.date.startsWith(m)); const on = open.has(m); return html`<tr class="month-row"><td colspan="${cols}" class="l"><button class="month-toggle" data-action="abs-month" data-key="${studentId}|${m}" data-value="${on ? '' : '1'}" aria-expanded="${on}"><span class="no-print">${on ? '▾' : '▸'} </span>${Number(m.slice(5))} 月・${mine.length} 筆（計入 ${mine.filter(counted).length}）</button></td></tr>`; },
    after: (day, cols) => html`<tr class="day-detail ${expanded(day) && open.has(day.date.slice(0, 7)) ? '' : 'day-closed'}"><td colspan="${cols}" class="l"><table class="t stack day-sub"><thead><tr><th>節次</th><th>科目</th><th>假別</th><th>計入 1/3</th><th class="no-print"></th></tr></thead><tbody>${day.list.map((a) => leaveRow(app, studentId, a))}</tbody></table></td></tr>`,
  })}`;
}

/** 第 5 項：這一節在行事曆上是活動、考試或假日，只註記，算不算照節次規則（狀態欄已寫） */
const eventNote = (a) => { const names = [...new Set((a.deductions ?? []).map((d) => d.label).filter(Boolean))]; return names.length ? `當天是「${names.join('、')}」` : ''; };

/** 第 12 項：每筆標「計入 1/3」或「不計入」，不計入時寫原因 */
function countedCell(app, a) {
  if (a.status === 'counted') {
    if (a.counted?.[officialOf(app.data)]) return html`<span class="pill warn">計入 1/3</span>`;
    return a.counted && Object.values(a.counted).some(Boolean) ? html`<span class="pill info">不計入</span><div class="muted">只在參考算法計入</div>` : html`<span class="pill info">不計入</span><div class="muted">當節停課</div>`;
  }
  // 不計節次調入的課寫出原訂哪一節，看得出為什麼不計
  const tally = a.status === 'moved_non_counted' && ABSENT_TALLY_TYPES.includes(a.type) ? `；${MOVED_IN_TALLY}` : '';
  const why = a.planned ? `預排${a.typeLabel ?? a.type}（日期未到）` : a.movedFrom ? `${STATUS[a.status]}（原訂 ${fmtDate(a.movedFrom.date, false)} 第${a.movedFrom.period}節）${tally}` : STATUS[a.status] ?? a.status;
  return html`<span class="pill info">不計入</span>${why ? html`<div class="muted">${String(why).replace(/^不計入（(.+)）$/, '$1')}</div>` : ''}`;
}

function leaveRow(app, studentId, a) {
  return html`<tr>
            <td class="td-head">${periodLabel(a.period)}</td><td>${a.subject ?? '—'}</td>
            <td>${a.typeLabel ?? a.type}${a.majorEvent ? html` <span class="badge v-safe">重大變故</span>` : ''}${a.status === 'counted' && missingNote(a) ? html`<div class="small muted">${missingNote(a)}</div>` : ''}${eventNote(a) ? html`<div class="small muted">${eventNote(a)}</div>` : ''}</td>
            <td class="small td-end" data-label="計入">${countedCell(app, a)}</td>
            <td class="no-print td-full">${a.source === '缺曠匯入' || a.source === '週課表補登' ? html`<div class="actions">${a.source === '週課表補登' ? html`<a class="small" href="#/roll?class=${encodeURIComponent(app.data.currentClassId ?? '')}&student=${encodeURIComponent(studentId)}">在週課表修改 ›</a>` : html`<span class="small muted">來自缺曠檔</span>`}
              ${a.type === 'personal' && !a.listOnly ? html`<button class="btn sm" data-action="toggle-major-att" data-student="${studentId}" data-date="${a.date}" data-period="${a.period}">${a.majorEvent ? '取消重大變故' : '標為重大變故'}</button>` : ''}</div>` : html`<div class="actions">
              ${a.type === 'personal' ? html`<button class="btn sm" data-action="toggle-major" data-id="${a.id}">${a.majorEvent ? '取消重大變故' : '標為重大變故'}</button>` : ''}
              <button class="btn sm row-del ${app.ui.confirmDelAbs === a.id ? 'confirm' : ''}" data-action="del-absence" data-id="${a.id}">${app.ui.confirmDelAbs === a.id ? '確定刪除？' : '刪除'}</button></div>`}</td>
          </tr>`;
}
