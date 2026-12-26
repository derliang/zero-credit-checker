// 第 5 步 請假與缺曠（DESIGN.md §5「學生缺曠清單」、mockups/學生缺曠.html）
// 主畫面＝學生缺曠清單（缺曠 .xls 匯入）；從 Excel 貼上（貼上即預覽）與手動登記的請假放在下面。
import { html } from '../ui.js';
import { trackedStudents, attendanceState } from '../model.js';
import { stepHead } from './shell.js';
import { leavePreviewView } from './importview.js';
import { attendanceList, attendanceEmpty, attFileButton } from './attendance.js';

export function leaveView(app, cls, result) {
  const pasteOpen = !!app.ui.leavePaste || !!app.ui.leaveText;
  const att = cls ? attendanceState(app.data, cls) : null;
  // 空白卡自己有主要按鈕時，頁首那顆改次要（一個畫面只有一顆主要按鈕）
  const tracked = cls ? trackedStudents(cls) : [];
  // 已有手動登記或貼上的請假：不放整張空白卡，請假清單直接看得到
  const ids = new Set(tracked.map((s) => s.id));
  const hasManual = (cls?.absences ?? []).some((a) => ids.has(a.studentId));
  const emptyShown = !!att && !att.imports.length && !pasteOpen && !hasManual;
  const acts = html`<a class="btn" href="#/roll">週課表補登</a><button class="btn" data-action="ui-toggle" data-key="leavePaste" aria-expanded="${pasteOpen}">從 Excel 貼上…</button>${attFileButton(!emptyShown)}`;
  const head = stepHead('leave', '請假與缺曠', '從學校系統匯出的缺曠 .xls 匯入，點學生看假別與節次檢核。點名不確實時，用「週課表補登」直接在課表上標出缺。也可以從 Excel 貼上請假，或在學生頁逐筆登記。在電腦上也可以把缺曠檔直接拖進視窗。', cls ? acts : '');
  if (!cls) return html`<div class="page">${head}<div class="card empty-state">請先到第 1 步建立班級、設定 0 學分檢核對象。<div class="actions"><a class="btn" href="#/classes">到第 1 步</a></div></div></div>`;
  const main = att.imports.length ? attendanceList(app, cls, att, tracked) : pasteOpen ? ''
    : hasManual ? html`<p class="note info">● 還沒匯入缺曠檔；下面是手動登記與貼上的請假。</p>` : attendanceEmpty();
  return html`<div class="page">${head}
    ${main}
    ${pasteOpen ? pasteCard(app, cls, result) : ''}
    ${manualCard(cls, result, tracked)}
  </div>`;
}

function pasteCard(app, cls, result) {
  if (!result || result.error) {
    return html`<section class="card"><div class="card-head"><h2>從 Excel 貼上</h2></div>
      <div class="note warn">! 還不能對到科目：需要學期日期與課表。缺曠 .xls 可以先匯入。</div>
      <div class="actions"><a class="btn" href="#/calendar">設定學期與行事曆</a><a class="btn" href="#/timetable">匯入課表</a></div></section>`;
  }
  const pv = app.ui.leavePreview;
  const n = pv ? pv.ok + pv.warn : 0;
  return html`<section class="card">
      <div class="card-head"><h2>從 Excel 貼上</h2><span class="small muted">每列一筆：學生（座號、學號或姓名）・日期・節次・假別・備註</span></div>
      <p class="small muted">只寫座號時是指「${cls.name}」；其他班的學生寫學號、姓名，或在前面加班級，例如「高一乙班 7」。</p>
      <div class="paste-pair">
        <div>
          <label for="leave-paste" class="small">貼在這裡，右邊立刻預覽</label>
          <textarea id="leave-paste" data-action="leave-paste" rows="10" placeholder="3	11/3	2-4	事假	家中有事&#10;林一帆	2026-11-05	全天	曠課" style="width:100%;font-family:inherit">${app.ui.leaveText ?? ''}</textarea>
          <p class="small muted">節次可寫 3、3-5、3,5 或「全天」；日期可寫 11/3、115/11/3、2026-11-03。備註寫「重大變故」的事假會標為重大變故事假。</p>
        </div>
        <div aria-live="polite">${leavePreviewView(pv)}</div>
      </div>
      <div class="actions" style="justify-content:flex-end">
        <span class="small muted" style="margin-right:auto">按套用前不會改動任何資料。</span>
        <button class="btn" data-action="leave-clear">取消</button>
        <button class="btn primary" data-action="leave-apply" ${n ? '' : 'disabled'}>套用 ${n} 節</button>
      </div>
    </section>`;
}

function manualCard(cls, result, tracked) {
  const ids = new Set(tracked.map((s) => s.id));
  const count = new Map();
  for (const a of cls.absences ?? []) if (ids.has(a.studentId)) count.set(a.studentId, (count.get(a.studentId) ?? 0) + 1);
  if (!count.size) return '';
  const byStudent = new Map((result?.students ?? []).map((s) => [s.student.id, s]));
  return html`<section class="card">
      <div class="card-head"><h2>手動登記與貼上的請假</h2><span class="small muted">點學生到學生頁查看、刪除或逐筆登記</span></div>
      <div class="scroll"><table class="t stack">
        <thead><tr><th>座號</th><th>姓名</th><th class="num">已登記節數</th><th></th></tr></thead>
        <tbody>${[...tracked].filter((s) => count.has(s.id)).sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999)).map((s) => { const st = byStudent.get(s.id); return html`<tr>
          <td>${s.seat ?? ''}</td><td class="td-head">${s.name}</td><td class="num" data-label="已登記節數">${count.get(s.id)}</td>
          <td class="td-end">${st ? html`<a class="btn sm" href="#/student/${encodeURIComponent(st.student.id)}?tab=leave">查看與登記</a>` : ''}</td></tr>`; })}</tbody></table></div>
    </section>`;
}
