// 自訂下載視窗（清單第 22 項，設計稿「下載報表」2026-12-28 核准）。
// 四區：報表（可複選，含格式）、學生、科目、檔案怎麼分；底下先說清楚會產生幾份再下載。
// 每個勾選清單都有一顆「全選」（全部勾了變「全不選」，全站原則 2026-12-28）；學生另有「只選已超標」。
// 只畫畫面：名單與規劃由 main.js 用 app/download.js 算好傳進來。
import { html, raw } from '../ui.js';
import { pickAll, pickToggle } from '../pickall.js';
import { REPORT_KINDS, FORMATS, SPLITS } from '../download.js';

const PILL = { reached: ['danger', '✕ 已達'], near: ['warn', '! 預警'], remind: ['info', '提醒'], pending: ['warn', '! 待驗算'] };

/** 搜尋：姓名、學號或座號（座號可寫「3」或「3 號」） */
export function matchStudent(st, q) {
  const s = String(q ?? '').trim();
  if (!s) return true;
  const seat = s.replace(/\s*號$/, '');
  return (st.student.name ?? '').includes(s) || String(st.student.studentNo ?? '').includes(s)
    || (/^\d+$/.test(seat) && String(st.student.seat ?? '') === String(Number(seat)));
}

/** 這一班要列出的學生（其餘收在「顯示其他」）。回傳 { shown, hidden } */
// 照設計稿：超標的學生排前面，依嚴重程度（已達 → 預警 → 提醒 → 待驗算），同級依座號；其他學生依座號
const LEVEL_ORDER = { reached: 0, near: 1, remind: 2, pending: 3 };
const rowRank = (s) => (s.over.length || s.level === 'pending' ? LEVEL_ORDER[s.level] ?? 4 : 5);
const bySeverity = (list) => list.map((s, i) => [s, i]).sort((a, b) => rowRank(a[0]) - rowRank(b[0]) || a[1] - b[1]).map(([s]) => s);

export function shownStudents(g, dl, sel) {
  const r = pickStudents(g, dl, sel);
  return { ...r, shown: bySeverity(r.shown) };
}

function pickStudents(g, dl, sel) {
  if (dl.q?.trim()) return { shown: g.students.filter((s) => matchStudent(s.st, dl.q)), hidden: 0, search: true };
  // 從學生頁打開：只列勾選的人，其他學生收合，要加人再展開
  if (dl.scope === 'student' && !dl.others) {
    const shown = g.students.filter((s) => sel.has(s.key));
    return { shown, hidden: g.students.length - shown.length, collapsedAll: true };
  }
  if ((dl.open ?? []).includes(g.cls.id)) return { shown: g.students, hidden: 0, opened: g.students.some((s) => !s.over.length && !sel.has(s.key)) };
  const shown = g.students.filter((s) => s.over.length || sel.has(s.key));
  return { shown, hidden: g.students.length - shown.length };
}

/** 科目要列哪些：學生頁先列這位學生超標的科目，其餘收在「＋ 其他 N 科」 */
export function shownSubjects(stats, dl, roster, sel) {
  if (dl.scope !== 'student' || dl.moreSubj) return { shown: stats, hidden: 0 };
  const mine = new Set(roster.flatMap((g) => g.students.filter((s) => sel.has(s.key)).flatMap((s) => s.over)));
  const picked = new Set(dl.prefs.subjects);
  const first = [...stats.filter((x) => mine.has(x.subject)), ...stats.filter((x) => !mine.has(x.subject) && picked.has(x.subject))];
  return { shown: first, hidden: stats.length - first.length };
}

const groupText = (g, sel) => {
  const picked = g.students.filter((s) => sel.has(s.key)).length;
  const over = g.students.filter((s) => s.over.length);
  const isDefault = picked === over.length && over.every((s) => sel.has(s.key));
  return isDefault ? `（${over.length} 位達提醒・${g.students.length} 人）` : `（已選 ${picked}／${g.students.length}）`;
};

/**
 * @param {object} dl app.ui.dl
 * @param {{ roster, stats, plan, summary, title, trial }} m
 */
export function downloadDialog(dl, m) {
  if (!dl || !m) return '';
  const { prefs } = dl;
  const sel = new Set(dl.selected);
  const pick = prefs.subjectMode === 'pick';
  const subj = shownSubjects(m.stats, dl, m.roster, sel);
  const on = (list, k) => (list.includes(k) ? 'checked' : '');
  const student = (s) => {
    const p = PILL[s.level];
    return html`<label class="dl-row"><input type="checkbox" data-action="dl-st" data-key="${s.key}" ${sel.has(s.key) ? 'checked' : ''}><span>${s.st.student.seat ?? ''} 號 ${s.st.student.name ?? ''}</span><span class="dl-sp"></span><span class="small muted">${s.over.join('、')}</span>${p ? html`<span class="pill ${p[0]}">${p[1]}</span>` : ''}</label>`;
  };
  const groups = m.roster.map((g, i) => {
    const v = shownStudents(g, dl, sel);
    if (v.search && !v.shown.length) return '';
    const all = g.students.length && g.students.every((s) => sel.has(s.key));
    const some = !all && g.students.some((s) => sel.has(s.key));
    return html`<div class="dl-grp"><label class="dl-grp-lab"><input type="checkbox" data-action="dl-cls" data-cls="${g.cls.id}" ${all ? 'checked' : ''} ${some ? raw('class="dl-mixed"') : ''} aria-label="${g.cls.name}全選">${g.cls.name}</label><span class="small">${groupText(g, sel)}</span>
        ${i === 0 && !v.collapsedAll ? html`<span class="dl-sp"></span><span class="small muted dl-hint">勾班名＝本班全選</span>` : ''}</div>
      ${v.shown.map(student)}
      ${v.collapsedAll && v.hidden ? html`<button type="button" class="link dl-more" data-action="dl-others">其他學生收合，要加人再展開</button>`
        : v.hidden ? html`<button type="button" class="link dl-more" data-action="dl-open" data-cls="${g.cls.id}">＋ 顯示其他 ${v.hidden} 位未達提醒的學生</button>`
          : v.opened ? html`<button type="button" class="link dl-more" data-action="dl-open" data-cls="${g.cls.id}">－ 收起未達提醒的學生</button>` : ''}`;
  });
  const noMatch = dl.q?.trim() && !m.roster.some((g) => g.students.some((s) => matchStudent(s.st, dl.q)));
  return html`<div class="dialog-back no-print" data-action="dl-backdrop">
  <section class="dialog dl-dialog" role="dialog" aria-modal="true" aria-labelledby="dl-title">
    <header><div class="row"><h2 id="dl-title" tabindex="-1">${m.title}</h2><button type="button" class="btn ghost sm" data-action="dl-close">關閉</button></div></header>
    <div class="body">
      <div class="dl-sec"><div class="dl-lab">1 報表<small>可複選</small></div><div class="dl-body">
        <div class="dl-line" role="group" aria-label="報表" data-pick="dl-rep">${pickAll('dl-rep', { what: '報表', unit: '種' })}${REPORT_KINDS.map(([k, l]) => {
          const off = k === 'evidence' && m.trial;
          return html`<label class="dl-chk${off ? ' off' : ''}" ${off ? raw('title="參考試算不能下載缺課明細表"') : ''}><input type="checkbox" data-action="dl-rep" data-key="${k}" ${off ? 'disabled' : on(prefs.reports, k)}> ${l}</label>`;
        })}${m.trial ? html`<span class="small muted">參考試算不能下載缺課明細表</span>` : ''}</div>
        <div class="dl-line" role="group" aria-label="格式" data-pick="dl-fmt"><span class="small muted dl-key">格式</span>${pickAll('dl-fmt', { what: '格式', unit: '種' })}${FORMATS.map(([k, l]) => html`<label class="dl-chk"><input type="checkbox" data-action="dl-fmt" data-key="${k}" ${on(prefs.formats, k)}> ${l}</label>`)}</div>
      </div></div>
      <div class="dl-sec"><div class="dl-lab">2 學生<small>已選 ${sel.size} 位</small></div><div class="dl-body">
        <div class="dl-line"><input type="search" class="dl-q" data-action="dl-q" value="${dl.q ?? ''}" placeholder="找學生：姓名、學號或座號" aria-label="找學生：姓名、學號或座號">
          ${pickToggle('dl-all', sel.size, m.roster.reduce((n, g) => n + g.students.length, 0), { unit: '位', what: '要下載的學生' })}<button type="button" class="btn sm" data-action="dl-over" title="提醒、預警、已達 1/3 都算">只選達提醒門檻的</button></div>
        <div class="dl-list">${noMatch ? html`<p class="small muted dl-empty">找不到「${dl.q.trim()}」</p>` : groups}${m.roster.length ? '' : html`<p class="small muted dl-empty">這個範圍還沒有可以計算的班級</p>`}</div>
      </div></div>
      <div class="dl-sec"><div class="dl-lab">3 科目${pick ? html`<small>已選 ${prefs.subjects.length} 科</small>` : ''}</div><div class="dl-body">
        <div class="dl-line" role="radiogroup" aria-label="科目"><label class="dl-chk"><input type="radio" name="dl-smode" data-action="dl-smode" value="all" ${pick ? '' : 'checked'}> 達提醒門檻的所有科目</label><label class="dl-chk"><input type="radio" name="dl-smode" data-action="dl-smode" value="pick" ${pick ? 'checked' : ''}> 指定科目</label></div>
        <p class="small muted">達提醒門檻包含提醒、預警與已達 1/3。${pick ? '各科總表另外列出指定科目中有缺課、但還沒達提醒門檻的。' : ''}</p>
        ${pick ? html`<div class="dl-line">${pickToggle('dl-sall', prefs.subjects.length, m.stats.length, { unit: '科', what: '要下載的科目' })}</div>
        <div class="dl-list dl-2">${subj.shown.map((x) => html`<label class="dl-row${x.over ? '' : ' quiet'}"><input type="checkbox" data-action="dl-subj" data-subj="${x.subject}" ${on(prefs.subjects, x.subject)}><span>${x.subject}</span><span class="dl-sp"></span><span class="small muted">${x.over ? `${x.over} 位達提醒` : '無人達提醒'}</span></label>`)}
          ${subj.hidden ? html`<button type="button" class="link dl-more" data-action="dl-moresubj">＋ 其他 ${subj.hidden} 科</button>` : ''}</div>` : ''}
      </div></div>
      <div class="dl-sec"><div class="dl-lab">4 檔案怎麼分</div><div class="dl-body">
        <div class="dl-line" role="radiogroup" aria-label="檔案怎麼分">${SPLITS.map(([k, l]) => html`<label class="dl-chk"><input type="radio" name="dl-split" data-action="dl-split" value="${k}" ${prefs.split === k ? 'checked' : ''}> ${l}</label>`)}</div>
      </div></div>
    </div>
    <footer class="dl-foot"><div class="dl-sum" aria-live="polite"><b>${m.summary.line}</b>${m.summary.note ? html`<br><span class="small muted">${m.summary.note}</span>` : ''}</div>
      <div class="dl-btns"><button type="button" class="btn" data-action="dl-close">取消</button><button type="button" class="btn primary" data-action="dl-go" ${m.plan.files.length ? '' : 'disabled'}>下載</button></div></footer>
  </section></div>`;
}
