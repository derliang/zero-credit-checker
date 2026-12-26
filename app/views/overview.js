// 班級總覽：矩陣（預設）／風險清單
import { overviewRange } from './rangecard.js';
import { html, raw, modeLabel, verdictView, fmtDate, periodLabel, icon, officialOf, officialResult, reportModeOf, reportModeSelect } from '../ui.js';
import { ELECTIVE_NOTE, MODES, MODE_SHORT } from '../../src/index.js';
import { reportItems } from '../report.js';
import { subjectOrder, duplicateMessages, trackedClasses } from '../model.js';
import { moveNoteOf, coverageThrough } from './movenote.js';
import { stepHead } from './shell.js';
import { fixLink, fixTarget } from './fixlink.js';
import { pendKey, pendSource, isAcked } from '../pending.js';
import { moveName } from '../../src/schedule.js';
import { countedEntries, pinnedCount } from './deductions.js';
import { hasAbsenceData } from '../flow.js';
import { calendarBasis } from '../dashboard.js';

/** 標題與清單裡的學生寫法：「1 號 林一帆」（DESIGN.md §6） */
export const seatName = (s) => `${s.seat ? `${s.seat} 號 ` : ''}${s.name}`;

/** 學生頁、單科頁連結；跨班總覽時帶 ?class= 讓頁面切到該生所在班級 */
export const stuHref = (st) => `#/student/${encodeURIComponent(st.student.id)}${st.classId ? `?class=${encodeURIComponent(st.classId)}` : ''}`;
export const subjHref = (st, subject) => `#/subject/${encodeURIComponent(st.student.id)}/${encodeURIComponent(subject)}${st.classId ? `?class=${encodeURIComponent(st.classId)}` : ''}`;
/** 單科明細並捲到扣除清單（矩陣的科目標頭用） */
export const dedHref = (st, subject) => `${subjHref(st, subject)}${st.classId ? '&' : '?'}at=ded`;

/**
 * 班級總覽。cross＝true 時是跨班總覽（Issue #9 最小版）：所有被檢核的學生一張表，多一欄「班級」；
 * result 由 computeAll 合併而來，學生各帶 classId、className。
 */
/** 有科目缺課達 1/4 的學生（以正式判定的算法計）→ 可下載預警單 */
function slipLinks(result, variant) {
  const hit = (result.students ?? []).filter((st) => !st.pendingVerify && st.subjects.some((s) => !s.hold?.length && ['reached', 'near'].includes(officialResult(s, variant).level)));
  if (!hit.length) return '';
  const max = 8;
  return html`<span class="st-slip">缺課達 1/4，可下載預警單：${hit.slice(0, max).map((st, i) => html`${i ? '、' : ''}<a href="#/student/${encodeURIComponent(st.student.id)}">${st.student.name}</a>`)}${hit.length > max ? html`<a href="#/dashboard">…等 ${hit.length} 人</a>` : ''}</span>`;
}

const checksOf = (result, cross) => (cross ? (result.classes ?? []).flatMap(({ cls, result: r }) => (r.readiness ?? []).map((c) => ({ ...c, who: cls.name, classId: cls.id }))) : result.readiness ?? []);

/** 判定前檢查的這一項讓整班暫停（不是只有某幾科） */
export const isClassHold = (c) => !c.ok && !!c.blocking && !c.subjects?.length;

/** 暫停判定：數的是科目，不是「學生 × 科目」 */
const heldText = (held) => {
  const names = [...new Set(held.map((x) => x.sr.subject))];
  return `✕ ${names.length} 科${names.length <= 4 ? `（${names.join('、')}）` : ''}暫停判定`;
};

/** 頁首下方一條「資料狀態」：檢查結果、調課與缺曠算到哪一天、待確認筆數、預警單 */
/** 跨班時目前範圍裡的班級 */
const membersOf = (app, cls) => cls.members ?? trackedClasses(app.data);

function statusCard(app, cls, result, { cross, held, anomalies, variant }) {
  const classHeld = checksOf(result, cross).filter(isClassHold);
  const calPending = calendarBasis(app.data).pending;
  const bad = checksOf(result, cross).filter((c) => !c.ok);
  const cc = cross ? null : result.crosscheck;
  const classes = cross ? membersOf(app, cls) : [cls];
  const cov = coverageThrough(app.data, classes);
  const covDate = (x) => (x.through ? fmtDate(x.through, false) : '（沒有匯入）');
  const sameCov = cov.every((x) => x.through === cov[0]?.through);
  const move = moveNoteOf(app, cls);
  return html`<section class="card status-card" aria-label="資料狀態">
    <b class="m-long">資料狀態</b>
    ${classHeld.length ? html`<span class="st-danger">✕ ${cross ? `${[...new Set(classHeld.map((c) => c.who))].join('、')}` : ''}整班暫停判定</span>`
      : held.length ? html`<span class="st-danger">${heldText(held)}</span>`
      : bad.length ? html`<span class="st-warn">! 判定前檢查有 ${bad.length} 項提醒</span>`
        : html`<span class="st-ok">✓ 判定前檢查全部通過${cc && !cc.skipped ? html`<span class="m-long">（第二套算法 ${cc.checked} 個數字一致）</span>` : ''}</span>`}
    <span>● ${move}</span>
    ${!cov.length ? '' : cov.every((x) => !x.through) ? html`<span>● 尚未匯入缺曠檔<span class="m-long">（只算手動登記、貼上與補登）</span></span>`
      : html`<span class="${cov.some((x) => x.stale) ? 'st-warn strong' : ''}">${cov.some((x) => x.stale) ? '!' : '●'} 缺曠紀錄到 ${sameCov ? covDate(cov[0]) : cov.map((x) => `${x.name} ${covDate(x)}`).join('、')}${cov.some((x) => x.stale) ? '，超過一週沒有匯入' : html`<span class="m-long">（之後尚未匯入，不是定案）</span>`}</span>`}
    ${anomalies ? html`<button class="st-link st-warn" data-action="show-anomalies">! 待人工確認 ${anomalies} 筆</button>` : ''}
    ${calPending ? html`<a class="st-warn" href="#/calendar">! 行事曆 ${calPending} 筆待確認</a>` : ''}
    ${slipLinks(result, variant)}
    <a href="#/calendar">● 扣除清單 ${countedEntries(app.data).length} 筆${pinnedCount(app.data) ? `（${pinnedCount(app.data)} 筆單筆指定）` : ''} ›</a>
  </section>`;
}

export function overviewView(app, cls, result, { cross = false } = {}) {
  const ui = app.ui;
  const variant = ui.variant;
  const order = subjectOrder(cls);
  const subjects = [...result.subjects].sort((a, b) => order(a.subject) - order(b.subject));
  // 跨班：依班級順序分組（照 0 學分檢核對象的班級順序），組內依座號
  const classRank = new Map((result.classes ?? []).map((x, i) => [x.cls.id, i]));
  const students = [...result.students].sort((a, b) => (cross ? (classRank.get(a.classId) ?? 0) - (classRank.get(b.classId) ?? 0) : 0) || (a.student.seat ?? 999) - (b.student.seat ?? 999));
  const alertOf = (st) => st.subjects.some((sr) => { const v = verdictView(sr, variant); return v.cls !== 'safe' && v.cls !== 'none'; }) || st.absentAlert;
  const rows = ui.onlyAlerts ? students.filter(alertOf) : students;

  // 摘要
  const all = [], near = [], remind = [], held = [];
  const pending = students.filter((st) => st.pendingVerify);
  for (const st of students) for (const sr of st.subjects) {
    if (st.pendingVerify) continue;   // 缺曠待驗算：不列入摘要（數字不可靠）
    const v = verdictView(sr, variant);
    if (v.cls === 'held') { held.push({ st, sr }); continue; }   // 暫停判定：不列入摘要
    const item = { st, sr };
    if (v.cls === 'all') all.push(item); else if (v.cls === 'near') near.push(item); else if (v.cls === 'remind') remind.push(item);
  }
  const ppl = (list) => new Set(list.map((x) => x.st.student.id)).size;
  const brief = (list) => list.slice(0, 4).map((x) => `${x.st.student.name} ${x.sr.subject}`).join('；') + (list.length > 4 ? ' …' : '');
  const alerts = students.filter((s) => s.absentAlert);
  const anomalies = openItems(app, cls, result, students).length;

  const sem = app.data.semester;

  const near2 = app.data.settings.near;
  const absentAlert = app.data.settings.absentAlert;
  // 整班暫停或沒有缺曠資料時，摘要不寫 0（看起來像「沒事」）
  const scope = cross ? membersOf(app, cls) : [cls];
  const noData = !hasAbsenceData(app.data, scope);
  const classHolds = checksOf(result, cross).filter(isClassHold);
  const allHeld = new Set(classHolds.map((c) => c.classId ?? '')).size >= scope.length && classHolds.length > 0;
  const unknown = allHeld ? '整班暫停判定' : noData ? '還沒有缺曠資料' : '';
  const reportCount = reportItems(result, { mode: reportModeOf(app), variant }).length;
  const bundle = (extra) => (cross ? html`<span class="small muted">證據報告請切到各班下載</span>` : html`<button class="btn primary ${extra}" data-action="report-bundle" data-scope="flagged" ${reportCount ? '' : 'disabled'} title="已達 1/3 的科目，每科一份 Word＋Excel，加上每位學生的總表，打包成 zip">下載證據報告（${reportCount} 份）</button>`);
  const pickItem = cross ? '' : html`<button class="btn sm ghost" data-action="pick-open" data-scope="flagged" ${reportCount ? '' : 'disabled'}>證據報告：選擇項目…</button>
          <button class="btn sm ghost" data-action="report-summary" data-scope="class" data-kind="docx">全班總表 Word</button>
          <button class="btn sm ghost" data-action="report-summary" data-scope="class" data-kind="xlsx">全班總表 Excel</button>`;
  const stat = (kind, num, more, label, detail) => html`<div class="stat ${kind}"><b>${num}${more ? html`<span class="m-long">${more}</span>` : ''}</b><span><strong>${label}</strong><span class="m-long stat-d">${detail}</span></span></div>`;

  return html`
  <div class="page ov">
    ${stepHead('overview', '檢核結果', html`${cls.name}${!cross && cls.scope === 'students' ? '（只檢核挑選的學生）' : ''}・${sem.label || ''}・${fmtDate(sem.startDate, false)}～${fmtDate(sem.endDate, false)}・${students.length} 位學生`, html`
        <a class="btn" href="#/leave">登記請假</a>
        <details class="more"><summary class="btn">更多 ▾</summary><div class="pop more-menu">
          <button class="btn sm ghost" data-action="print">列印</button>
          ${pickItem}
        </div></details>
        ${cross ? '' : reportModeSelect(app)}
        ${bundle('')}`)}

    ${overviewRange(app, cls)}
    ${statusCard(app, cls, result, { cross, held, anomalies, variant })}
    ${cross ? duplicateMessages(app.data).map((m) => html`<div class="note warn">! ${m}</div>`) : ''}
    ${ruleNotes(result, students, variant)}
    ${readinessCard(app, result, held, cross)}
    ${pending.length ? html`<div class="note danger">✕ ${pending.length} 位學生的缺曠驗算不一致（${pending.slice(0, 5).map((st) => st.student.name).join('、')}${pending.length > 5 ? '⋯' : ''}），各科標「待驗算」，不列入摘要、也不出報告。<a href="#/leave">到「請假與缺曠」查看</a></div>` : ''}

    <section class="stats" aria-label="摘要">
      ${stat('all', unknown ? '—' : `${ppl(all)} 人`, unknown ? '' : `・${all.length} 人次`, '✕ 已達 1/3', unknown || brief(all) || '無')}
      ${stat('near', unknown ? '—' : `${ppl(near)} 人`, unknown ? '' : `・${near.length} 人次`, `! 預警（≥ ${near2.numerator}/${near2.denominator}，含另有科目已達者）`, unknown || [brief(near) || '無', remind.length ? `另有 ${ppl(remind)} 人達提醒（1/5）` : ''].filter(Boolean).join('；'))}
      ${stat('plain', unknown ? '—' : `${alerts.length} 人`, '', `曠課累計達 ${absentAlert} 節`, unknown || alerts.map((s) => `${s.student.name} ${s.absentTotal} 節`).join('；') || '無')}
    </section>

    <section class="card desk-only">
      <div class="toolbar no-print">
        <div class="seg" role="group" aria-label="版型">
          <button aria-pressed="${ui.overviewView === 'matrix'}" data-action="ui" data-key="overviewView" data-value="matrix">全班矩陣</button>
          <button aria-pressed="${ui.overviewView === 'list'}" data-action="ui" data-key="overviewView" data-value="list">風險清單</button>
        </div>
        ${ui.overviewView === 'matrix' ? modeSeg(ui) : ''}
        ${variantSeg(ui)}
        <label class="check"><input type="checkbox" data-action="ui-check" data-key="onlyAlerts" ${ui.onlyAlerts ? 'checked' : ''}> 只看有警示的學生</label>
      </div>
      ${ui.overviewView === 'matrix' ? matrix(app, subjects, rows, variant, cross, cls) : riskList(app, students, subjects, variant, cross)}
      <p class="small muted">點科目標頭看該科的扣除清單；點格子看該生該科的逐週明細與每一次缺席；點姓名看該生全部科目與請假紀錄。${result.nonCreditSubjects?.length ? `不列入檢核：${result.nonCreditSubjects.map((s) => s.subject ?? s).join('、')}（可在「計算設定」修改）。` : ''}</p>
    </section>

    <div class="mob-only ov-mobile">
      <div class="ov-mtools no-print">
        <div class="seg" role="group" aria-label="版型">
          <button aria-pressed="${ui.mobileView !== 'matrix'}" data-m="1" data-action="ui" data-key="mobileView" data-value="list">學生清單</button>
          <button aria-pressed="${ui.mobileView === 'matrix'}" data-m="1" data-action="ui" data-key="mobileView" data-value="matrix">矩陣</button>
        </div>
        <button class="btn sm" data-action="ui-toggle" data-key="ovFilters" aria-expanded="${Boolean(ui.ovFilters)}">判定與篩選 ${ui.ovFilters ? '▴' : '▾'}</button>
      </div>
      ${ui.ovFilters ? html`<div class="card ov-filters no-print">
        ${modeSeg(ui, true)}
        ${variantSeg(ui)}
        <label class="check"><input type="checkbox" data-m="1" data-action="ui-check" data-key="onlyAlerts" ${ui.onlyAlerts ? 'checked' : ''}> 只看有警示的學生</label>
      </div>` : ''}
      ${ui.mobileView === 'matrix' ? html`<section class="card">${matrix(app, subjects, rows, variant, cross, cls)}</section>` : studentCards(app, students, subjects, variant, cross, cls)}
    </div>

    ${anomalyCard(app, cls, result, students)}

    <div class="m-actions no-print">
      <details class="more"><summary class="btn">更多 ▾</summary><div class="pop more-menu">
        ${cross ? '' : reportModeSelect(app)}
        <a class="btn sm ghost" href="#/leave">登記請假</a>
        <button class="btn sm ghost" data-action="print">列印</button>
        ${pickItem}
      </div></details>
      ${bundle('grow')}
    </div>
  </div>`;
}

function modeSeg(ui, mobile = false) {
  const btns = [['combined', '正式判定'], ...MODES.map((m) => [m, modeLabel(m)]), ['all', '三種並列']];
  return html`<div class="seg" role="group" aria-label="計算模式">
    ${btns.map(([k, l]) => html`<button aria-pressed="${ui.mode === k}" ${mobile ? raw('data-m="1"') : ''} data-action="ui" data-key="mode" data-value="${k}">${l}</button>`)}
  </div>`;
}

/**
 * 手機的學生清單：有警示的學生一人一張卡（條上的直線＝1/3），其餘收合。
 * 選了某一種算法時依它，其他情況依正式判定的算法。
 */
function studentCards(app, students, subjects, variant, cross, cls) {
  if (!students.length) return html`<div class="card"><div class="empty-state">${emptyText(app, cls)}</div></div>`;
  const mode = MODES.includes(app.ui.mode) ? app.ui.mode : officialOf(app.data);
  const order = new Map(subjects.map((s, i) => [s.subject, i]));
  const items = students.map((st) => {
    if (st.pendingVerify) return { st, rank: 2, risk: [], held: [] };
    const risk = [], held = [];
    for (const sr of st.subjects) {
      if (sr.hold?.length) { held.push(sr); continue; }
      const r = sr.modes[mode][variant];
      if (r.reached || r.level === 'near' || r.level === 'remind') risk.push({ sr, r });
    }
    risk.sort((a, b) => Number(b.r.reached) - Number(a.r.reached) || order.get(a.sr.subject) - order.get(b.sr.subject));
    const rank = risk.some((x) => x.r.reached) ? 0 : risk.some((x) => x.r.level === 'near') ? 1 : risk.length ? 1.5 : held.length ? 2 : st.absentAlert ? 3 : 9;
    return { st, rank, risk, held };
  });
  const flagged = items.filter((x) => x.rank < 9).sort((a, b) => a.rank - b.rank);
  const others = items.filter((x) => x.rank === 9);
  const name = (st) => `${cross ? `${st.className} ` : ''}${seatName(st.student)}`;
  const line = (st, { sr, r }) => {
    const pct = r.total ? Math.min(100, r.numerator / r.total * 200) : 0;
    return html`<a class="sline" href="${subjHref(st, sr.subject)}" aria-label="${st.student.name} ${sr.subject} ${r.numerator}／${r.total}">
      <span class="s">${sr.subject}</span><span class="meter ${r.reached ? 'reached' : r.level === 'near' ? 'near' : 'remind'}"><i style="width:${pct.toFixed(1)}%"></i><u></u></span><span class="v">${r.numerator}／${r.total}</span><span class="n">${r.reached ? '✕ 已達' : `還能再缺 ${r.remaining} 節`}</span></a>`;
  };
  return html`${flagged.map(({ st, risk, held }) => {
    const reached = risk.filter((x) => x.r.reached).length;
    return html`<section class="card scard">
      <div class="scard-head"><a class="scard-name" href="${stuHref(st)}">${name(st)}</a>${st.pendingVerify ? html`<span class="pill danger">✕ 待驗算</span>`
        : reached ? html`<span class="badge v-all">✕ 已達 ${reached} 科</span>` : risk.length ? (risk.some((x) => x.r.level === 'near') ? html`<span class="badge v-near">! 預警</span>` : html`<span class="badge v-remind">△ 提醒</span>`) : held.length ? html`<span class="pill danger">✕ 暫停判定</span>` : html`<span class="pill warn">! 曠課 ${st.absentTotal} 節</span>`}</div>
      ${st.pendingVerify ? html`<p class="small muted">缺曠驗算不一致，各科先不判定。</p>` : ''}
      ${risk.map((x) => line(st, x))}
      ${held.map((sr) => html`<a class="sline held" href="${subjHref(st, sr.subject)}"><span class="s">${sr.subject}</span><span>✕ 暫停判定 ›</span></a>`)}
    </section>`;
  })}
  ${flagged.length ? '' : html`<div class="card"><div class="empty-state">${hasAbsenceData(app.data, cross ? membersOf(app, cls) : [cls]) ? '沒有需要警示的學生。' : '還沒有缺曠資料，不代表沒有缺課。'}</div></div>`}
  ${others.length && !app.ui.onlyAlerts ? html`<section class="card scard">
    <div class="scard-head"><span class="muted">${flagged.length ? '其他 ' : ''}${others.length} 位沒有警示</span><button class="btn sm" data-action="ui-toggle" data-key="ovOthers" aria-expanded="${Boolean(app.ui.ovOthers)}">${app.ui.ovOthers ? '收起 ▴' : '展開 ▾'}</button></div>
    ${app.ui.ovOthers ? others.map(({ st }) => html`<a class="sline plain" href="${stuHref(st)}"><span class="s">${name(st)}</span><span class="muted">曠課 ${st.absentTotal} 節 ›</span></a>`) : ''}
  </section>` : ''}`;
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
    const n = officialResult(sr, variant);
    if (v.cls === 'all') return { cls: 'all', main: `✕ ${n.numerator}／${n.total}`, sub: '已達 1/3' };
    if (v.cls === 'none') return { cls: 'none', main: '—', sub: '無課' };
    if (v.cls === 'safe' && !n.numerator) return { cls: 'none', main: '0', sub: '' };
    return { cls: v.cls, main: `${v.cls === 'near' ? '! ' : v.cls === 'remind' ? '△ ' : ''}${n.numerator} 節`, sub: `剩 ${n.remaining}` };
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
  const cls = r.reached ? 'all' : r.level === 'near' || r.level === 'remind' ? r.level : 'safe';
  if (cls === 'safe' && !r.numerator) return { cls: 'none', main: `0／${r.total}`, sub: '' };
  return { cls, main: `${r.reached ? '✕ ' : r.level === 'near' ? '! ' : r.level === 'remind' ? '△ ' : ''}${r.numerator}／${r.total}`, sub: r.reached ? '已達 1/3' : `剩 ${r.remaining}` };
}

const emptyText = (app, cls) => (cls?.scope === 'none' ? html`這個班「不檢核」。到「班級與學生」設定 0 學分檢核對象（整班或挑學生）。<a class="btn" href="#/classes">設定 0 學分檢核對象</a>`
  : cls?.scope === 'students' ? '這個班還沒有挑選要檢核的學生。到「班級與學生」勾選。' : '這個班還沒有學生。');

function matrix(app, subjects, rows, variant, cross = false, cls = null) {
  const mode = app.ui.mode;
  const head = (s) => {
    const t = s.totals;
    const tot = mode === 'combined' || mode === 'all' ? `${t.narrow}/${t.broad}/${t.loose}` : t[mode];
    // 扣除清單是全班同一份：點標頭用第一位有這一科的學生進單科明細
    const has = (st) => st.subjects.some((x) => x.subject === s.subject);
    const st = rows.find((x) => !x.pendingVerify && has(x)) ?? rows.find(has);
    const body = html`<div class="s">${s.subject}</div><div class="h2">${s.credits ?? '?'} 學分</div><div class="h2">${tot}</div>`;
    return html`<th scope="col">${st ? html`<a class="mx-head" href="${dedHref(st, s.subject)}" title="看${s.subject}的扣除清單">${body}</a>` : body}</th>`;
  };
  if (!rows.length) return html`<div class="empty-state">${app.ui.onlyAlerts ? '目前沒有需要警示的學生。' : emptyText(app, cls)}</div>`;
  return html`<div class="scroll"><table class="mx ${mode === 'combined' ? 'compact' : ''}">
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
        return html`<td><a class="c ${c.cls}" href="${subjHref(st, s.subject)}" aria-label="${st.student.name} ${s.subject} ${c.main} ${c.sub}" title="${c.sub}"><b>${c.main}</b><span>${c.sub}</span></a></td>`;
      })}
    </tr>`)}</tbody></table></div>
    <div class="small" style="display:flex;gap:16px;flex-wrap:wrap;color:var(--ink-2)">
      <span><b style="color:var(--danger)">✕</b> 已達 1/3${mode === 'combined' ? `（正式判定：依「${modeLabel(officialOf(app.data))}」）` : ''}</span><span><b style="color:var(--warn)">!</b> 預警（1/4）</span><span><b style="color:var(--warn)">△</b> 提醒（1/5）</span>
      <span>${mode === 'combined' ? html`格內為缺課節數<span class="m-long">，停在格子上看還能再缺幾節</span>` : '「剩」＝還能再缺幾節'}；表頭節數：${mode === 'combined' || mode === 'all' ? MODES.map(modeLabel).join('／') : modeLabel(mode)}${mode === 'all' ? '；格內：三種算法的缺課節數' : ''}</span>
    </div>`;
}

function riskList(app, students, subjects, variant, cross = false) {
  const rank = { all: 0, near: 1, remind: 2 };
  const items = [];
  let heldCount = 0;
  for (const st of students) for (const sr of st.subjects) {
    if (st.pendingVerify) continue;
    const v = verdictView(sr, variant);
    if (v.cls === 'held') { heldCount++; continue; }
    if (v.cls in rank) items.push({ st, sr, v });
  }
  items.sort((a, b) => rank[a.v.cls] - rank[b.v.cls] || (officialResult(a.sr, variant).remaining ?? 0) - (officialResult(b.sr, variant).remaining ?? 0));
  if (app.ui.onlyAlerts === false) {
    // 清單本來就只列有風險者
  }
  const credits = new Map(subjects.map((s) => [s.subject, s.credits]));
  const rest = students.filter((st) => !st.pendingVerify && !items.some((i) => i.st === st)).length;
  return html`<div>
    <div class="risk-row small muted" style="border-bottom:1px solid var(--line)"><span>學生・科目</span><span>正式判定</span><span>三種算法（缺課／總節數，刻度＝1/3）</span><span>還能再缺（${modeLabel(officialOf(app.data))}）</span></div>
    ${items.length ? items.map(({ st, sr, v }) => html`<a class="risk-row" href="${subjHref(st, sr.subject)}">
      <div><div class="strong">${cross ? `${st.className} ` : ''}${seatName(st.student)}</div><div class="small muted">${sr.subject}（${credits.get(sr.subject) ?? '?'} 學分）</div></div>
      <span><span class="badge v-${v.cls}">${v.badge}</span></span>
      <div class="bars">${MODES.map((m) => { const r = sr.modes[m][variant]; const pct = r.total ? Math.min(100, r.numerator / r.total * 100) : 0;
        return html`<div class="bar"><span title="${modeLabel(m)}">${MODE_SHORT[m]}</span><div class="track"><div class="fill ${r.reached ? 'reached' : r.level === 'near' || r.level === 'remind' ? r.level : ''}" style="width:${pct.toFixed(1)}%"></div><div class="tick"></div></div><span class="${r.reached ? 'strong' : ''}" style="${r.reached ? 'color:var(--danger-text)' : ''}">${r.numerator}／${r.total}${r.reached ? ' ✕' : ''}</span></div>`; })}</div>
      <span class="strong">${officialResult(sr, variant).reached ? '已達' : `${officialResult(sr, variant).remaining} 節`}</span>
    </a>`) : html`<div class="empty-state">沒有提醒、預警或達到 1/3 的科目。</div>`}
    ${heldCount ? html`<p class="small" style="padding:12px;color:var(--danger-text)">✕ 另有 ${heldCount} 人次暫停判定，不列在這張清單，處理方式見上方「判定前檢查」。</p>` : ''}
    ${rest ? html`<p class="small muted" style="padding:12px">其餘 ${rest} 位學生，所有科目都在警示門檻以下。</p>` : ''}
  </div>`;
}

const SEV = { error: 'danger', warning: 'warn', info: 'info' };

/** 結果要附的兩種提醒：跨班選修／分組上課科目請對照名單；含未滿一個月「缺」的判定是暫定的 */
function ruleNotes(result, students, variant) {
  const electives = result.subjects.filter((s) => s.elective).map((s) => s.subject);
  const temp = students.flatMap((st) => (st.pendingVerify ? [] : st.subjects
    .filter((sr) => !sr.hold?.length && officialResult(sr, variant).provisionalMissing)
    .map((sr) => `${st.student.name} ${sr.subject}`)));
  return html`${electives.length ? html`<div class="note warn">! 跨班選修／分組上課（${electives.join('、')}）：${ELECTIVE_NOTE}。</div>` : ''}
    ${temp.length ? html`<div class="note warn">! ${temp.length} 人次含「缺」，判定是暫定的（${temp.slice(0, 4).join('；')}${temp.length > 4 ? ' …' : ''}）。「缺」自返校日起超過一個月仍未請假才轉曠課。</div>` : ''}`;
}

/**
 * 判定前檢查（驗算機制 D）：全部通過時只在「資料狀態」寫一句；有沒過的項目時列出清單。
 * 會讓整班暫停判定的項目用 danger，其餘用 warn。
 */
function readinessCard(app, result, held, cross) {
  const bad = checksOf(result, cross).filter((c) => !c.ok);
  if (!bad.length && !held.length) return '';
  return html`<section class="card" aria-label="判定前檢查">
    <div class="card-head"><h2>判定前檢查</h2>${held.length ? html`<span class="pill danger">${heldText(held)}</span>` : ''}</div>
    <ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px">
      ${bad.map((c) => html`<li class="note ${c.blocking ? 'danger' : 'warn'}">${c.blocking ? '✕' : '!'} ${c.who ? html`<b>${c.who}</b>：` : ''}<b>${c.label}</b>：${c.message}${c.blocking ? (c.subjects?.length ? `（${c.subjects.join('、')}暫停判定）` : '（整班暫停判定）') : ''}${fixLink(c, { classId: c.classId })}</li>`)}
    </ul>
    <p class="small muted">暫停判定的科目不顯示是否達 1/3，也不出證據報告與預警單。把上面的問題處理好後會自動重新判定。</p>
  </section>`;
}
/** 待人工確認的清單：使用者確認過的調課不列；連續缺課表的日子併成一筆日期區間 */
export function pendingItems(result, students) {
  const all = [...result.anomalies.map((a) => ({ ...a, who: '' })), ...students.flatMap((s) => s.anomalies.map((a) => ({ ...a, who: `${s.className ? `${s.className} ` : ''}${s.student.name}`, studentId: s.student.id, classId: s.classId })))];
  const out = [];
  const gaps = new Map();
  for (const a of all) {
    if (a.acked) continue;
    if (a.code !== 'no_timetable_version' || !a.run) { out.push(a); continue; }
    const pre = a.message.slice(0, Math.max(0, a.message.indexOf(a.date)));   // 跨班時前面有班名
    const key = `${a.who}|${pre}|${a.run}`;
    const hit = gaps.get(key);
    if (!hit) { const item = { ...a }; gaps.set(key, { item, n: 1, pre }); out.push(item); continue; }
    hit.n++;
    hit.item.message = `${hit.pre}${fmtDate(hit.item.date)}～${fmtDate(a.date)}（${hit.n} 個上課日）沒有任何課表版本涵蓋`;
  }
  return out;
}
/** 清單上還要處理的項目：補上班級、拿掉已確認的 */
export const openItems = (app, cls, result, students) => pendingItems(result, students).map((a) => ({ ...a, classId: a.classId ?? cls.id })).filter((a) => !isAcked(app.data, a));

/** 每一筆的詳細說明：哪裡有問題、相關日期節次與來源、影響、怎麼處理 */
function pendDetail(a, src) {
  const where = [a.date ? fmtDate(a.date) : '', a.period != null ? periodLabel(a.period) : ''].filter(Boolean).join(' ');
  const source = src?.kind === 'move' ? src.moves.map((m) => `${moveName(m)}：${fmtDate(m.from.date)} 第 ${m.from.period} 節改到 ${fmtDate(m.to.date)} 第 ${m.to.period} 節${m.subject ? `（${m.subject}）` : ''}`).join('；')
    : src?.kind === 'absence' ? `手動登記的請假：${fmtDate(src.record.date)} ${periodLabel(src.record.period)}${src.record.reason ? `（${src.record.reason}）` : ''}`
      : src?.kind === 'mark' ? `行事曆項目「${src.entry.label}」（${src.entry.source.startsWith('ics:') ? '行事曆檔匯入' : '手動新增'}）` : '';
  const fix = fixTarget(a, a);
  const how = src?.kind === 'move' ? '按「修改」到調課單查看或更正；這張調課單不算數就按「刪除」（等於取消調課，可在清單下方復原）。'
    : src?.kind === 'absence' ? '按「修改」到學生頁更正；重複或登錯就按「刪除」（可在清單下方復原）。'
      : src?.kind === 'mark' ? '按「修改」改這一筆行事曆項目；不該存在就按「刪除」（可在「學期與行事曆」的「已刪除」復原）。'
        : fix?.href ? `按「修改」${fix.label}處理。` : '請依上面的說明檢查原始資料。';
  return html`<dl class="pend-detail small">
    <dt>哪裡有問題</dt><dd>${a.message}</dd>
    ${where || source ? html`<dt>日期與來源</dt><dd>${[where, source].filter(Boolean).join('。')}</dd>` : ''}
    <dt>影響</dt><dd>${a.severity === 'error' ? '系統算不出確定的結果，相關科目暫停判定，處理後才顯示。' : '系統照目前的資料計算，這一筆只是請您核對。'}</dd>
    <dt>怎麼處理</dt><dd>${how}${a.severity === 'error' ? '' : '核對後沒問題就按「確認」。'}</dd>
  </dl>`;
}

function pendRow(app, a) {
  const key = pendKey(a);
  const src = pendSource(app.data, a);
  const open = app.ui.pendOpen === key;
  const fix = fixTarget(a, a);
  const armedKey = app.ui.armed === `pend:${key}`;
  return html`<li class="note pend ${SEV[a.severity] ?? 'info'}">
    <button class="pend-title" data-action="pend-open" data-key="${key}" aria-expanded="${open}">${a.severity === 'error' ? '✕ ' : '! '}${a.who ? html`<b>${a.who}</b>：` : ''}${a.message}</button>
    <span class="pend-acts no-print">
      ${src?.kind === 'mark' ? html`<button class="btn sm" data-action="pend-edit" data-key="${key}">修改</button>` : fix?.href ? html`<a class="btn sm" href="${fix.href}">修改</a>` : ''}
      ${a.severity === 'error' ? '' : html`<button class="btn sm" data-action="pend-ack" data-key="${key}">確認</button>`}
      ${src ? html`<button class="btn sm row-del ${armedKey ? 'confirm' : ''}" data-action="pend-del" data-key="${key}">${icon('trash', 16)}${armedKey ? '再按一次刪除' : '刪除'}</button>` : ''}
    </span>
    ${open ? pendDetail(a, src) : ''}
  </li>`;
}

function anomalyCard(app, cls, result, students) {
  const list = openItems(app, cls, result, students);
  app.pendingList = list;   // 按鈕事件用 key 找回這一筆
  const done = app.data.pendingDone ?? [];
  if (!list.length && !done.length) return '';
  const open = app.ui.showAnomalies;
  return html`<section class="card" id="anomalies">
    <div class="card-head"><h2>待人工確認（${list.length}）</h2>
      <button class="btn sm no-print" data-action="ui-toggle" data-key="showAnomalies">${open ? '收起' : '展開'}</button></div>
    ${open ? html`<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px">
      ${list.map((a) => pendRow(app, a))}
    </ul>
    ${done.length ? html`<details class="pend-done no-print"><summary>已確認／已刪除（${done.length}）</summary><ul>${done.map((x) => html`<li class="small"><span>${x.action === 'ack' ? '已確認' : '已刪除'}：${x.label}</span> <button class="btn sm" data-action="pend-restore" data-id="${x.id}">${x.action === 'ack' ? '取回' : '復原'}</button></li>`)}</ul></details>` : ''}` : html`<p class="small muted">錯誤 ${list.filter((a) => a.severity === 'error').length} 筆、提醒 ${list.filter((a) => a.severity !== 'error').length} 筆。有錯誤的科目暫停判定，處理後才顯示結果；提醒請逐筆核對。</p>`}
  </section>`;
}
