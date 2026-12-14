// 第 5 步 請假紀錄：從 Excel 貼上（貼上即預覽）、各生已登記的請假
// 缺曠 .xls 匯入與學生缺曠清單屬於包 C（DESIGN.md §5〈缺曠統計〉）。
import { html } from '../ui.js';
import { trackedStudents } from '../model.js';
import { stepHead, classBar } from './shell.js';
import { leavePreviewView } from './importview.js';
import { stuHref } from './overview.js';

export function leaveView(app, cls, result) {
  const head = stepHead('leave', '請假紀錄', '從學校系統或 Excel 複製請假資料貼上，系統依當天實際課表對到科目。也可以在學生頁逐筆登記。');
  if (!cls) return html`<div class="page">${head}<div class="card empty-state">請先到第 1 步建立班級。</div></div>`;
  if (!result || result.error) return html`<div class="page">${head}<div class="card empty-state">還不能對到科目：需要學期日期與課表。<div class="actions"><a class="btn" href="#/calendar">設定學期與行事曆</a><a class="btn" href="#/timetable">匯入課表</a></div></div></div>`;
  const pv = app.ui.leavePreview;
  const n = pv ? pv.ok + pv.warn : 0;
  const tracked = trackedStudents(cls);
  const ids = new Set(tracked.map((s) => s.id));
  const count = new Map();
  for (const a of cls.absences) if (ids.has(a.studentId)) count.set(a.studentId, (count.get(a.studentId) ?? 0) + 1);
  const byStudent = new Map(result.students.map((s) => [s.student.id, s]));
  return html`<div class="page">${head}${classBar(app)}
    <section class="card">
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
        <button class="btn" data-action="leave-clear" ${app.ui.leaveText ? '' : 'disabled'}>取消</button>
        <button class="btn primary" data-action="leave-apply" ${n ? '' : 'disabled'}>套用 ${n} 節</button>
      </div>
    </section>
    <section class="card">
      <div class="card-head"><h2>已登記的請假</h2><span class="small muted">點學生到學生頁查看、刪除或逐筆登記</span></div>
      ${tracked.length ? html`<div class="scroll"><table class="t">
        <thead><tr><th>座號</th><th>姓名</th><th class="num">已登記節數</th><th></th></tr></thead>
        <tbody>${[...tracked].sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999)).map((s) => { const st = byStudent.get(s.id); return html`<tr>
          <td>${s.seat ?? ''}</td><td class="strong">${s.name}</td><td class="num">${count.get(s.id) ?? 0}</td>
          <td>${st ? html`<a class="btn sm" href="${stuHref(st)}">查看與登記</a>` : ''}</td></tr>`; })}</tbody></table></div>`
        : html`<div class="empty-state">這班目前沒有統計對象。</div>`}
    </section>
  </div>`;
}
