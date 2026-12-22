// 班級總覽：矩陣（預設）／風險清單
import { html, modeLabel, verdictView, fmtDate } from '../ui.js';
import { subjectOrder, duplicateMessages, trackedClasses } from '../model.js';
import { moveNote, coverageNote } from './movenote.js';
import { stepHead } from './shell.js';
import { fixLink } from './fixlink.js';

const MODES = ['narrow', 'broad', 'loose'];
/** 空間不足處的算法縮寫（DESIGN.md §5〈三種算法〉） */
const MODE_SHORT = { narrow: '實際', broad: '應上', loose: '表定' };

/** 標題與清單裡的學生寫法：「1 號 林一帆」（DESIGN.md §6） */
export const seatName = (s) => `${s.seat ? `${s.seat} 號 ` : ''}${s.name}`;

/** 學生頁、單科頁連結；跨班總覽時帶 ?class= 讓頁面切到該生所在班級 */
export const stuHref = (st) => `#/student/${encodeURIComponent(st.student.id)}${st.classId ? `?class=${encodeURIComponent(st.classId)}` : ''}`;
export const subjHref = (st, subject) => `#/subject/${encodeURIComponent(st.student.id)}/${encodeURIComponent(subject)}${st.classId ? `?class=${encodeURIComponent(st.classId)}` : ''}`;

/**
 * 班級總覽。cross＝true 時是跨班總覽（Issue #9 最小版）：所有被統計的學生一張表，多一欄「班級」；
 * result 由 computeAll 合併而來，學生各帶 classId、className。
 */
/** 主動警示：有科目缺課達 1/4 的學生（以實際上課節數計，最早提醒） */
function quarterNote(result, variant) {
  const hit = (result.students ?? []).filter((st) => !st.pendingVerify && st.subjects.some((s) => !s.hold?.length && ['reached', 'near'].includes(s.modes.narrow[variant].level)));
  if (!hit.length) return '';
  return html`<div class="note warn">! ${hit.length} 位學生有科目缺課達 1/4 以上，可到學生頁下載預警單：${hit.map((st, i) => html`${i ? '、' : ''}<a href="#/student/${encodeURIComponent(st.student.id)}">${st.student.name}</a>`)}</div>`;
}

export function overviewView(app, cls, result, { cross = false } = {}) {
  const ui = app.ui;
  const variant = ui.variant;
  const order = subjectOrder(cls);
  const subjects = [...result.subjects].sort((a, b) => order(a.subject) - order(b.subject));
  // 跨班：依班級順序分組（照統計對象的班級順序），組內依座號
  const classRank = new Map((result.classes ?? []).map((x, i) => [x.cls.id, i]));
  const students = [...result.students].sort((a, b) => (cross ? (classRank.get(a.classId) ?? 0) - (classRank.get(b.classId) ?? 0) : 0) || (a.student.seat ?? 999) - (b.student.seat ?? 999));
  const alertOf = (st) => st.subjects.some((sr) => { const v = verdictView(sr, variant); return v.cls !== 'safe' && v.cls !== 'none'; }) || st.absentAlert;
  const rows = ui.onlyAlerts ? students.filter(alertOf) : students;

  // 摘要
  const all = [], near = [], held = [];
  const pending = students.filter((st) => st.pendingVerify);
  for (const st of students) for (const sr of st.subjects) {
    if (st.pendingVerify) continue;   // 缺曠待驗算：不列入摘要（數字不可靠）
    const v = verdictView(sr, variant);
    if (v.cls === 'held') { held.push({ st, sr }); continue; }   // 暫停判定：不列入摘要
    const item = { st, sr };
    if (v.cls === 'all') all.push(item); else if (v.cls === 'near') near.push(item);
  }
  const ppl = (list) => new Set(list.map((x) => x.st.student.id)).size;
  const brief = (list) => list.slice(0, 4).map((x) => `${x.st.student.name} ${x.sr.subject}`).join('；') + (list.length > 4 ? ' …' : '');
  const alerts = students.filter((s) => s.absentAlert);
  const anomalies = result.anomalies.length + students.reduce((n, s) => n + s.anomalies.length, 0);

  const modeBtns = [['combined', '正式判定'], ['narrow', '實際', '上課節數'], ['broad', '應上', '課節數'], ['loose', '表定', '上課節數'], ['all', '三種並列']];
  const sem = app.data.semester;

  return html`
  <div class="page">
    ${stepHead('overview', '檢核結果', html`${cls.name}${!cross && cls.scope === 'students' ? '（只統計挑選的學生）' : ''}・${sem.label || ''}・${fmtDate(sem.startDate, false)}～${fmtDate(sem.endDate, false)}・${students.length} 位學生`, html`
        <a class="btn" href="#/leave">登記請假</a>
        <details class="more"><summary class="btn">更多 ▾</summary><div class="pop more-menu">
          <button class="btn sm ghost" data-action="print">列印</button>
          ${cross ? '' : html`<button class="btn sm ghost" data-action="pick-open" data-scope="flagged" ${all.length ? '' : 'disabled'}>證據報告：選擇項目…</button>`}
        </div></details>
        ${cross ? html`<span class="small muted">證據報告請切到各班下載</span>` : html`<button class="btn primary" data-action="report-bundle" data-scope="flagged" ${all.length ? '' : 'disabled'} title="已達 1/3 的科目，每科一份 Word＋Excel，打包成 zip">下載證據報告（${all.length} 科）</button>`}`)}

    ${quarterNote(result, variant)}
    ${cross ? duplicateMessages(app.data).map((m) => html`<div class="note warn">! ${m}</div>`) : ''}
    ${coverageNote(app, cross ? trackedClasses(app.data) : [cls])}
    ${moveNote(app, cls)}
    ${readinessCard(app, result, held, cross)}
    ${pending.length ? html`<div class="note danger">✕ ${pending.length} 位學生的缺曠驗算不一致（${pending.slice(0, 5).map((st) => st.student.name).join('、')}${pending.length > 5 ? '⋯' : ''}），各科標「待驗算」，不列入摘要、也不出報告。<a href="#/leave">到「請假與缺曠」查看</a></div>` : ''}

    <section class="sum-4" aria-label="摘要">
      <div class="tile all"><span class="t">✕ 已達 1/3（依實際上課節數）</span><span class="n">${ppl(all)} 人・${all.length} 科</span><span class="d">${brief(all) || '無'}</span></div>
      <div class="tile near"><span class="t">! 接近（≥ ${app.data.settings.near.numerator}/${app.data.settings.near.denominator}）</span><span class="n">${ppl(near)} 人・${near.length} 科</span><span class="d">${brief(near) || '無'}</span></div>
      <div class="tile plain"><span class="t">曠課累計達 ${app.data.settings.absentAlert} 節</span><span class="n">${alerts.length} 人</span><span class="d">${alerts.map((s) => `${s.student.name} ${s.absentTotal} 節`).join('；') || '無'}</span></div>
      <a class="tile plain" href="#/overview?anomalies=1"><span class="t" style="color: var(--warn-text)">! 待人工確認</span><span class="n">${anomalies} 筆</span><span class="d">課表、調課、缺席資料的異常 →</span></a>
    </section>

    <section class="card">
      <div class="toolbar no-print">
        <div class="seg" role="group" aria-label="版型">
          <button aria-pressed="${ui.overviewView === 'matrix'}" data-action="ui" data-key="overviewView" data-value="matrix">全班矩陣</button>
          <button aria-pressed="${ui.overviewView === 'list'}" data-action="ui" data-key="overviewView" data-value="list">風險清單</button>
        </div>
        ${ui.overviewView === 'matrix' ? html`<div class="seg" role="group" aria-label="計算模式">
          ${modeBtns.map(([k, l, more]) => html`<button aria-pressed="${ui.mode === k}" data-action="ui" data-key="mode" data-value="${k}">${l}${more ? html`<span class="m-long">${more}</span>` : ''}</button>`)}
        </div>` : ''}
        ${variantSeg(ui)}
        <label class="check"><input type="checkbox" data-action="ui-check" data-key="onlyAlerts" ${ui.onlyAlerts ? 'checked' : ''}> 只看有警示的學生</label>
      </div>
      ${ui.overviewView === 'matrix' ? matrix(app, subjects, rows, variant, cross, cls) : riskList(app, students, subjects, variant, cross)}
      <p class="small muted">點格子看該生該科的逐週明細與每一次缺席；點姓名看該生全部科目與請假紀錄。${result.nonCreditSubjects?.length ? `不列入檢核：${result.nonCreditSubjects.map((s) => s.subject ?? s).join('、')}（可在「計算設定」修改）。` : ''}</p>
    </section>

    ${anomalyCard(app, result, students)}
  </div>`;
}

export function variantSeg(ui) {
  return html`<div class="check" role="group" aria-label="重大變故事假">
    <span class="muted">重大變故事假</span>
    <div class="seg">
      <button aria-pressed="${ui.variant === 'noExclusion'}" data-action="ui" data-key="variant" data-value="noExclusion">不排除</button>
      <button aria-pressed="${ui.variant === 'majorExcluded'}" data-action="ui" data-key="variant" data-value="majorExcluded">排除</button>
    </div>
  </div>`;
}

function cellFor(sr, mode, variant) {
  if (mode === 'combined') {
    const v = verdictView(sr, variant);
    const n = sr.modes.narrow[variant];
    if (v.cls === 'all') return { cls: 'all', main: `✕ ${n.numerator}／${n.total}`, sub: '已達 1/3' };
    if (v.cls === 'none') return { cls: 'none', main: '—', sub: '無課' };
    if (v.cls === 'safe' && !n.numerator) return { cls: 'none', main: '0', sub: '' };
    return { cls: v.cls, main: `${v.cls === 'near' ? '! ' : ''}${n.numerator} 節`, sub: `實際剩 ${n.remaining}` };
  }
  if (mode === 'all') {
    const v = verdictView(sr, variant);
    const r = MODES.map((m) => sr.modes[m][variant]);
    // 三種算法都沒缺課：只顯示灰色 0（DESIGN.md §4〈判定徽章〉）
    if (v.cls === 'safe' && r.every((x) => !x.numerator)) return { cls: 'none', main: '0', sub: '' };
    return { cls: v.cls, main: `${r[0].numerator}／${r[1].numerator}／${r[2].numerator}`, sub: r.map((x) => x.reached ? '達' : `剩${x.remaining}`).join('・') };
  }
  const r = sr.modes[mode][variant];
  if (r.level === 'no_sessions') return { cls: 'none', main: '—', sub: '無課' };
  const cls = r.reached ? 'all' : r.level === 'near' ? 'near' : 'safe';
  if (cls === 'safe' && !r.numerator) return { cls: 'none', main: `0／${r.total}`, sub: '' };
  return { cls, main: `${r.reached ? '✕ ' : r.level === 'near' ? '! ' : ''}${r.numerator}／${r.total}`, sub: r.reached ? '已達 1/3' : `剩 ${r.remaining}` };
}

function matrix(app, subjects, rows, variant, cross = false, cls = null) {
  const mode = app.ui.mode;
  const head = (s) => {
    const t = s.totals;
    const tot = mode === 'combined' || mode === 'all' ? `${t.narrow}/${t.broad}/${t.loose}` : t[mode];
    return html`<th scope="col"><div class="s">${s.subject}</div><div>${s.credits ?? '?'} 學分・${tot} 節</div></th>`;
  };
  const empty = cls?.scope === 'none' ? html`這個班「不統計」。到「班級與學生」設定統計對象（整班或挑學生）。<a class="btn" href="#/classes">設定統計對象</a>`
    : cls?.scope === 'students' ? '這個班還沒有挑選要統計的學生。到「班級與學生」勾選。' : '這個班還沒有學生。';
  if (!rows.length) return html`<div class="empty-state">${app.ui.onlyAlerts ? '目前沒有需要警示的學生。' : empty}</div>`;
  return html`<div class="scroll"><table class="mx">
    <thead><tr>${cross ? html`<th scope="col">班級</th>` : ''}<th scope="col">座號</th><th scope="col" style="text-align:left">姓名</th><th scope="col" style="white-space:nowrap">曠課累計</th>${subjects.map(head)}</tr></thead>
    <tbody>${rows.map((st) => html`<tr>
      ${cross ? html`<td style="white-space:nowrap">${st.className}</td>` : ''}
      <td class="seat">${st.student.seat ?? ''}</td>
      <td class="name"><a href="${stuHref(st)}">${st.student.name}</a></td>
      <td class="${st.absentAlert ? 'absent-alert' : ''}" style="white-space:nowrap">${st.absentTotal} 節</td>
      ${subjects.map((s) => {
        const sr = st.subjects.find((x) => x.subject === s.subject);
        if (!sr) return html`<td></td>`;
        if (st.pendingVerify) return html`<td><a class="c pend" href="${stuHref(st)}" aria-label="${st.student.name} ${s.subject} 缺曠待驗算"><b>待驗算</b><span></span></a></td>`;
        if (sr.hold?.length) return html`<td><a class="c pend" href="${subjHref(st, s.subject)}" aria-label="${st.student.name} ${s.subject} 暫停判定" title="${sr.hold[0].message}"><b>暫停判定</b><span></span></a></td>`;
        const c = cellFor(sr, mode, variant);
        return html`<td><a class="c ${c.cls}" href="${subjHref(st, s.subject)}" aria-label="${st.student.name} ${s.subject} ${c.main} ${c.sub}"><b>${c.main}</b><span>${c.sub}</span></a></td>`;
      })}
    </tr>`)}</tbody></table></div>
    <div class="small" style="display:flex;gap:16px;flex-wrap:wrap;color:var(--ink-2)">
      <span><b style="color:var(--danger)">✕</b> 已達 1/3${mode === 'combined' ? '（正式判定：依實際上課節數）' : ''}</span><span><b style="color:var(--warn)">!</b> 接近</span>
      <span>「剩」＝還能再缺幾節；表頭節數：${mode === 'combined' || mode === 'all' ? '實際上課節數／應上課節數／表定上課節數' : modeLabel(mode)}${mode === 'all' ? '；格內：三種算法的缺課節數' : ''}</span>
    </div>`;
}

function riskList(app, students, subjects, variant, cross = false) {
  const rank = { all: 0, near: 1 };
  const items = [];
  let heldCount = 0;
  for (const st of students) for (const sr of st.subjects) {
    if (st.pendingVerify) continue;
    const v = verdictView(sr, variant);
    if (v.cls === 'held') { heldCount++; continue; }
    if (v.cls in rank) items.push({ st, sr, v });
  }
  items.sort((a, b) => rank[a.v.cls] - rank[b.v.cls] || (a.sr.modes.narrow[variant].remaining ?? 0) - (b.sr.modes.narrow[variant].remaining ?? 0));
  if (app.ui.onlyAlerts === false) {
    // 清單本來就只列有風險者
  }
  const credits = new Map(subjects.map((s) => [s.subject, s.credits]));
  const rest = students.filter((st) => !st.pendingVerify && !items.some((i) => i.st === st)).length;
  return html`<div>
    <div class="risk-row small muted" style="border-bottom:1px solid var(--line)"><span>學生・科目</span><span>正式判定</span><span>三種算法（缺課／總節數，刻度＝1/3）</span><span>還能缺（實際上課節數）</span></div>
    ${items.length ? items.map(({ st, sr, v }) => html`<a class="risk-row" href="${subjHref(st, sr.subject)}">
      <div><div class="strong">${cross ? `${st.className} ` : ''}${seatName(st.student)}</div><div class="small muted">${sr.subject}（${credits.get(sr.subject) ?? '?'} 學分）</div></div>
      <span><span class="badge v-${v.cls}">${v.badge}</span></span>
      <div class="bars">${MODES.map((m) => { const r = sr.modes[m][variant]; const pct = r.total ? Math.min(100, r.numerator / r.total * 100) : 0;
        return html`<div class="bar"><span title="${modeLabel(m)}">${MODE_SHORT[m]}</span><div class="track"><div class="fill ${r.reached ? 'reached' : r.level === 'near' ? 'near' : ''}" style="width:${pct.toFixed(1)}%"></div><div class="tick"></div></div><span class="${r.reached ? 'strong' : ''}" style="${r.reached ? 'color:var(--danger-text)' : ''}">${r.numerator}／${r.total}${r.reached ? ' ✕' : ''}</span></div>`; })}</div>
      <span class="strong">${sr.modes.narrow[variant].reached ? '已達' : `${sr.modes.narrow[variant].remaining} 節`}</span>
    </a>`) : html`<div class="empty-state">沒有接近或達到 1/3 的科目。</div>`}
    ${heldCount ? html`<p class="small" style="padding:12px;color:var(--danger-text)">✕ 另有 ${heldCount} 科暫停判定，不列在這張清單，處理方式見上方「判定前檢查」。</p>` : ''}
    ${rest ? html`<p class="small muted" style="padding:12px">其餘 ${rest} 位學生，所有科目都在警示門檻以下。</p>` : ''}
  </div>`;
}

const SEV = { error: 'danger', warning: 'warn', info: 'info' };

/**
 * 判定前檢查（驗算機制 D）：全部通過時一行 ok 提示；有沒過的項目時列出清單。
 * 會讓整班暫停判定的項目用 danger，其餘用 warn。
 */
function readinessCard(app, result, held, cross) {
  const checks = cross ? (result.classes ?? []).flatMap(({ cls, result: r }) => (r.readiness ?? []).map((c) => ({ ...c, who: cls.name, classId: cls.id }))) : result.readiness ?? [];
  const bad = checks.filter((c) => !c.ok);
  const cc = cross ? null : result.crosscheck;
  const ccText = cc && !cc.skipped ? `第二套算法逐項驗算 ${cc.checked} 個數字一致` : '';
  if (!bad.length && !held.length) return html`<div class="note ok">✓ 判定前檢查全部通過${ccText ? `；${ccText}` : ''}。</div>`;
  return html`<section class="card" aria-label="判定前檢查">
    <div class="card-head"><h2>判定前檢查</h2>${held.length ? html`<span class="pill danger">✕ ${held.length} 科暫停判定</span>` : ''}</div>
    <ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px">
      ${bad.map((c) => html`<li class="note ${c.blocking ? 'danger' : 'warn'}">${c.blocking ? '✕' : '!'} ${c.who ? html`<b>${c.who}</b>：` : ''}<b>${c.label}</b>：${c.message}${c.blocking ? (c.subjects?.length ? `（${c.subjects.join('、')}暫停判定）` : '（整班暫停判定）') : ''}${fixLink(c, { classId: c.classId })}</li>`)}
    </ul>
    <p class="small muted">暫停判定的科目不顯示是否達 1/3，也不出證據報告與預警單。把上面的問題處理好後會自動重新判定。</p>
  </section>`;
}
function anomalyCard(app, result, students) {
  const list = [...result.anomalies.map((a) => ({ ...a, who: '' })), ...students.flatMap((s) => s.anomalies.map((a) => ({ ...a, who: `${s.className ? `${s.className} ` : ''}${s.student.name}`, studentId: s.student.id, classId: s.classId })))];
  if (!list.length) return '';
  const open = app.ui.showAnomalies;
  return html`<section class="card" id="anomalies">
    <div class="card-head"><h2>待人工確認（${list.length}）</h2>
      <button class="btn sm no-print" data-action="ui-toggle" data-key="showAnomalies">${open ? '收起' : '展開'}</button></div>
    ${open ? html`<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px">
      ${list.map((a) => html`<li class="note ${SEV[a.severity] ?? 'info'}">${a.severity === 'error' ? '✕ ' : '! '}${a.who ? html`<b>${a.who}</b>：` : ''}${a.message}${a.severity === 'error' ? fixLink(a, a) : ''}</li>`)}
    </ul>` : html`<p class="small muted">錯誤 ${list.filter((a) => a.severity === 'error').length} 筆、提醒 ${list.filter((a) => a.severity !== 'error').length} 筆。有錯誤的科目暫停判定，處理後才顯示結果；提醒請逐筆核對。</p>`}
  </section>`;
}
