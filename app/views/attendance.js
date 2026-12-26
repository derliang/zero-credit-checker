// 介面包 C：學生缺曠（DESIGN.md §5〈缺曠檢核〉、mockups/學生缺曠.html、學生.html「缺曠檢核」分頁、匯入預覽.html）
// - 匯入預覽對話框：摘要格、假別分布、異常清單、對名單結果；有衝突的格要勾選處理方式才能匯入。
// - 學生缺曠清單（#/leave 主畫面）：全部缺曠、計入 1/3、驗算；欄頭可排序；不一致的學生列 danger、計入欄「✕ 不一致」。
// - 學生頁「缺曠檢核」分頁：假別 × 節次檢核表、點格看明細、驗算結果、計入的缺席交給各科。
import { html, fmtDate, verdictView, readableDates, officialResult } from '../ui.js';
import { ATTENDANCE_TYPE_LABELS, attendanceDetails } from '../../src/attendance/index.js';
import { subjectOrder } from '../model.js';
import { fileButton } from './shell.js';
import { effectiveAttendance } from '../roll.js';
import { localDate } from '../dashboard.js';
import { fixedName } from '../attendance.js';

const SEV = { error: 'danger', warning: 'warn', info: 'info' };
const SEV_MARK = { error: '✕', warning: '!', info: '●' };
const PERIODS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const dot = (n) => (n ? n : '·');
const md = (iso) => (iso ? fmtDate(iso, false) : '');
const WEEKDAY = '日一二三四五六';
const weekdayOf = (iso) => WEEKDAY[new Date(`${iso}T00:00:00Z`).getUTCDay()];

export const ATT_ACCEPT = '.xls,application/vnd.ms-excel';
export const attFileButton = (primary = true, label = '匯入缺曠 .xls…') => fileButton('att', label, ATT_ACCEPT, primary);

/** 假別名稱：「曠・曠課」；未知代碼「Ｑ・未知代碼「Ｑ」」 */
function typeName(t) {
  if (!t.type) return `${t.code}・未知代碼「${t.code}」`;
  const label = ATTENDANCE_TYPE_LABELS[t.type] ?? t.label;
  return t.code && t.code !== label ? `${t.code}・${label}` : label;
}
/** 不計入的假別標籤：病、公＝不計入；自＝只記錄；未知＝未知，未計入 */
function typeTag(t) {
  if (!t.type) return '未知，未計入';
  if (t.type === 'self') return '只記錄';
  return t.countedType ? '' : '不計入';
}

// ---------------------------------------------------------------- 匯入預覽

const names = (list) => `${list.slice(0, 12).map((x) => `${x.student?.seat ?? ''} ${x.student?.name ?? ''}（${x.count} 筆）`.trim()).join('、')}${list.length > 12 ? '⋯' : ''}`;

/** 依日期範圍合併的說明：每班取代哪一段、移除與保留幾筆、新檔沒有的學生 */
function mergePlan(plan) {
  const touched = plan.filter((p) => p.replaced || p.kept);
  if (!touched.length) return '';
  return html`<div><h3>和之前匯入的合併</h3>
    <p class="small muted">每班只取代新檔最早日到最晚日（含當天）的舊紀錄，範圍外保留。範圍內新檔沒有的紀錄會移除。</p>
    <ul class="att-list">${touched.map((p) => html`<li class="note ${p.removed ? 'warn' : 'info'}">${p.removed ? '!' : '●'} ${p.name}：取代 ${md(p.from)}～${md(p.to)}。範圍內舊紀錄 ${p.replaced - p.cleared} 筆改用新檔（其中 ${p.removed - p.cleared} 筆新檔沒有、會移除${p.changed ? `，${p.changed} 筆假別改變` : ''}），新增 ${p.added} 筆；${p.cleared ? html`<span class="strong">另有範圍外 ${p.cleared} 筆依你的勾選一併清掉。</span>` : ''}範圍外保留 ${p.kept} 筆。${p.absent.length ? html`<br><span class="strong">新檔裡沒有出現的學生 ${p.absent.length} 人，他們範圍內的紀錄也會移除：${names(p.absent)}</span>` : ''}</li>`)}</ul></div>`;
}

/** 範圍外還有舊紀錄時明確問要不要清（預設保留） */
function staleAsk(app, items) {
  const list = items.flatMap((x) => (x.skip ? [] : x.stale ?? []));
  if (!list.length) return '';
  const total = list.reduce((n, s) => n + s.records, 0);
  const days = (s) => `${s.recordDates.slice(0, 8).map(md).join('、')}${s.recordDates.length > 8 ? ` 等 ${s.recordDates.length} 天` : ''}`;
  return html`<div class="note warn att-stale"><span class="strong">! 之前匯入的紀錄有 ${total} 筆落在這次檔案的日期範圍外，要一併清掉嗎？</span>
    <ul>${list.map((s) => html`<li>${s.name}：${days(s)}，共 ${s.records} 筆（來自 ${s.files.join('、')}）；這次的檔只有 ${md(s.from)}～${md(s.to)}</li>`)}</ul>
    <label class="check"><input type="checkbox" data-action="att-clear" ${app.ui.impAttClear ? 'checked' : ''}> 一併清掉這 ${total} 筆舊紀錄（不勾就保留）</label>
    <span class="small">只有這次是舊檔的更正版、那幾天的紀錄已在學校系統銷掉時才勾。如果這次只是其中一段期間的檔，請不要勾。</span></div>`;
}

/** 讀不了的檔案：一定列出來，不能默默少匯入 */
export const failedFiles = (list) => (list?.length ? html`<div class="note danger">✕ ${list.length} 個檔案讀不了，不會匯入：<ul>${list.map((f) => html`<li>${f.message}</li>`)}</ul></div>` : '');

const SKIP_REASON = { same_no: '學號已在名單上', same_name: '同班有同名的人', same_seat: '同班有人用這個座號', many_class: '班名對到不只一班', no_class: '檔案沒寫班名' };

/** 建名單前逐字改正姓名（#131）：要核對的（造字、擴充字）排前面並展開 */
function nameEditor(app, g) {
  const list = g.students.filter((s) => s.nameKey && s.name);
  if (!list.length) return '';
  const odd = list.filter((s) => s.odd).length;
  const rows = [...list].sort((a, b) => Number(b.odd) - Number(a.odd));
  return html`<details class="att-names" ${odd ? 'open' : ''}><summary class="small">核對、改正姓名${odd ? `（${odd} 人可能有錯字）` : ''}；改一次就記住</summary>
    <ul class="att-list">${rows.map((s) => html`<li class="small"><label>${s.seat ?? s.studentNo} <input type="text" data-action="att-name" data-key="${s.nameKey}" value="${app.ui.impAttNames?.[s.nameKey] ?? s.name}" aria-label="姓名（${s.seat ?? s.studentNo} 號）">${s.odd ? ' ! 請核對' : ''}</label></li>`)}</ul></details>`;
}

/** 名單上沒有的學生：可以直接用缺曠檔建名單（勾哪一班就加哪一班） */
function rosterAsk(app, roster) {
  if (!roster?.groups.length && !roster?.skipped.length) return '';
  const on = new Set(app.ui.impAttRoster ?? []);
  const who = (g) => `${g.students.slice(0, 8).map((s) => `${s.seat ?? ''} ${s.name || s.studentNo}`.trim()).join('、')}${g.students.length > 8 ? '⋯' : ''}`;
  const label = (g) => {
    const n = g.students.length;
    if (!g.classId) return `${g.name}：新增班級（整班檢核）並加入 ${n} 人`;
    return g.scope === 'students' ? `${g.name}：加入 ${n} 人並列入檢核` : g.scope === 'none' ? `${g.name}：加入 ${n} 人（這班目前不檢核）` : `${g.name}：加入 ${n} 人`;
  };
  return html`<div class="note info att-roster"><span class="strong">名單上沒有的學生，可以直接用缺曠檔建名單</span>
    ${roster.groups.length ? html`<ul class="att-list">${roster.groups.map((g) => html`<li><label class="check"><input type="checkbox" data-action="att-roster" data-key="${g.key}" ${on.has(g.key) ? 'checked' : ''}> ${label(g)}</label><div class="small muted">${who(g)}</div>${on.has(g.key) ? nameEditor(app, g) : ''}</li>`)}</ul>
      <p class="small"><span class="strong">缺曠檔只列有缺曠紀錄的學生，全勤的學生不在檔案裡。</span>加完請到「班級與學生」把名單補齊。</p>` : ''}
    ${roster.skipped.length ? html`<p class="small">另有 ${roster.skipped.length} 人不自動加入（怕同一人建兩次），請到「班級與學生」處理：${roster.skipped.slice(0, 8).map((s) => `${`${s.className} ${s.seat ?? ''} ${s.name}`.replace(/\s+/g, ' ').trim()}（${SKIP_REASON[s.reason]}）`).join('、')}${roster.skipped.length > 8 ? '⋯' : ''}</p>` : ''}</div>`;
}

/** 匯入預覽對話框的內容（importDialog 用）；p＝{ items, failed, roster }，見 app/importbatch.js */
export function attPreview(app, p) {
  return p.items.length > 1 || p.failed.length ? attBatch(app, p) : attOne(app, p.items[0], false, p.roster);
}

const conflictsOf = (analysis) => analysis.preview.anomalies.filter((a) => a.code === 'conflicting_cell');
const rowsOf = (analysis) => analysis.preview.stats.dataRows - analysis.preview.stats.invalidRows;
const conflictCheck = (accept) => html`<label class="check"><input type="checkbox" data-action="ui-check" data-key="impAttConflict" ${accept ? 'checked' : ''}> 以先出現的列為準匯入（後面那列的那一格不計）</label>`;

/** 多個檔案：先一張總表，再逐檔展開明細 */
function attBatch(app, { items, failed, roster }) {
  const accept = !!app.ui.impAttConflict;
  const live = items.filter((x) => !x.skip);
  const conflicts = live.reduce((n, x) => n + conflictsOf(x.analysis).length, 0);
  const rows = live.reduce((n, x) => n + rowsOf(x.analysis), 0);
  const sum = (x, k) => x.summary.plan.reduce((n, p) => n + p[k], 0);
  const views = items.map((it) => ({ it, v: attOne(app, it, true) }));
  const range = (x) => { const r = x.analysis.preview.dateRange; return r ? `${md(r.from)}～${md(r.to)}` : '—'; };
  return {
    title: '匯入缺曠：先確認再匯入',
    sub: `${items.length + failed.length} 個檔案`,
    pills: html`<span class="pill ok">✓ 可匯入 ${live.length} 個檔</span>${failed.length + items.length - live.length ? html`<span class="pill danger">✕ 不會匯入 ${failed.length + items.length - live.length} 個檔</span>` : ''}${conflicts ? html`<span class="pill danger">✕ 衝突 ${conflicts} 格</span>` : ''}`,
    body: html`
      <p class="small muted">依檔案的最後日期由舊到新匯入。日期重疊的部分，以後面的檔為準；下面的筆數已照這個順序計算。</p>
      ${items.some((x) => x.byModified) ? html`<div class="note info">● 日期重疊的檔案中，${items.filter((x) => x.byModified).map((x) => `「${x.imp.fileName}」`).join('、')}的檔案修改時間比較晚，當成更正版排在後面。如果不是，請取消，改成一個一個依序匯入。</div>` : ''}
      ${failedFiles(failed)}
      ${rosterAsk(app, roster)}
      ${staleAsk(app, items)}
      <div class="scroll"><table class="t att-batch"><thead><tr><th>順序</th><th>檔案</th><th>日期範圍</th><th class="num">資料列</th><th>和之前的紀錄合併</th><th>檢查</th></tr></thead>
        <tbody>${views.map(({ it, v }, i) => html`<tr class="${it.skip ? 'row-danger' : ''}"><td>${i + 1}</td><td class="strong">${it.imp.fileName}</td><td>${range(it)}</td><td class="num">${rowsOf(it.analysis)}</td>
          <td class="small">${it.skip ? '—' : sum(it, 'replaced') ? `取代 ${sum(it, 'replaced')} 筆（移除 ${sum(it, 'removed')} 筆），新增 ${sum(it, 'added')} 筆` : `新增 ${sum(it, 'added')} 筆`}</td>
          <td class="small">${it.skip ? `✕ ${it.skip}，不會匯入` : html`<div class="actions">${v.pills}</div>`}</td></tr>`)}</tbody></table></div>
      ${conflicts ? html`<div class="note danger">✕ 同一學生同一天同一節有兩筆不同假別，共 ${conflicts} 格（見下方各檔明細）。先在學校系統修正後重新匯出較好；要現在匯入，請勾選下面的處理方式，套用到全部檔案。</div>${conflictCheck(accept)}` : ''}
      ${views.map(({ it, v }) => html`<details><summary class="strong" style="min-height:40px;cursor:pointer">${it.imp.fileName} 的明細</summary>${v.body}</details>`)}`,
    note: '按確定前不會改動任何資料。同一節手動登記的請假，以匯入檔為準。',
    apply: html`<button class="btn primary" data-action="att-apply" ${!live.length || (conflicts && !accept) ? 'disabled' : ''}>確定匯入 ${live.length} 個檔（${rows} 列）</button>`,
  };
}

/** 一個檔案的預覽；batch＝放在多檔預覽裡（衝突的處理方式只在總表勾一次） */
function attOne(app, p, batch = false, roster = null) {
  const { analysis, summary } = p;
  const pv = analysis.preview;
  const att = analysis.attendance;
  const conflicts = conflictsOf(analysis);
  const errors = pv.anomalies.filter((a) => a.severity === 'error' && a.code !== 'conflicting_cell');
  // 姓名已改正過的人不再提醒核對（#131）
  const others = pv.anomalies.filter((a) => a.severity !== 'error'
    && !(a.code === 'name_extended_chars' && a.students?.every((s) => fixedName(app.data, s) !== s.name)));
  const ok = analysis.verification.ok;
  const mergedOk = summary.mergedCheck?.ok !== false;
  const accept = !!app.ui.impAttConflict;
  const blocked = (conflicts.length && !accept) || !summary.matched;
  const rows = rowsOf(analysis);
  const tile = (t, n, d = '') => html`<div class="tile plain"><span class="t">${t}</span><span class="n">${n}</span>${d ? html`<span class="d">${d}</span>` : ''}</div>`;
  return {
    title: '匯入缺曠：先確認再匯入',
    sub: `${pv.fileName ?? ''}${pv.sheetName ? `・工作表「${pv.sheetName}」` : ''}`,
    pills: html`${ok ? html`<span class="pill ok">✓ 驗算通過</span>` : html`<span class="pill danger">✕ 驗算不一致</span>`}
      ${mergedOk ? '' : html`<span class="pill danger">✕ 合併後驗算不一致</span>`}
      <span class="pill ok">✓ 對到名單 ${summary.matched} 人</span>
      ${summary.unmatched.length ? html`<span class="pill warn">! 名單沒有 ${summary.unmatched.length} 人</span>` : ''}
      ${conflicts.length ? html`<span class="pill danger">✕ 衝突 ${conflicts.length} 格</span>` : ''}`,
    body: html`
      ${batch ? '' : rosterAsk(app, roster)}
      <section class="grid-4" aria-label="摘要">
        ${tile('班級', pv.classes.length, pv.classes.join('、'))}
        ${tile('人數', att.students.length, `計入 1/3 共 ${att.totals.counted} 節`)}
        ${tile('資料列', rows, pv.stats.blankRows ? `另略過空白列 ${pv.stats.blankRows}` : '')}
        ${tile('日期範圍', pv.dateRange ? `${md(pv.dateRange.from)}～${md(pv.dateRange.to)}` : '—')}
      </section>
      <div><h3>假別分布</h3>
        <div class="chips">${att.totals.byType.map((t) => html`<span class="chip ${t.key === 'absent' || t.key === 'missing' ? 'absent' : t.key === 'personal' ? 'personal' : ''} ${t.countedType || !String(t.key).startsWith('?') ? '' : 'other'}" style="cursor:default">${t.label} ${t.total}${t.countedType ? `（計入 ${t.countedTotal}）` : ''}</span>`)}</div>
        <p class="small muted">計入 1/3＝曠、事、缺的第 1～7 節；其他假別與第 0、8、9 節完整記錄、不計入。</p></div>
      ${!ok ? html`<div class="note danger">✕ 匯入＋彙總與原始格子逐格重算兩條路徑不一致。可以匯入，但不一致的學生不顯示計入數字、不交給各科判定、也不出報告。</div>` : ''}
      ${!mergedOk ? html`<div class="note danger">✕ 和之前匯入的合併後，兩條路徑不一致。可以匯入，但相關學生不顯示計入數字、不交給各科判定、也不出報告。</div>` : ''}
      ${conflicts.length ? html`<div class="note danger">✕ 同一學生同一天同一節有兩筆不同假別，共 ${conflicts.length} 格。${batch ? '' : '先在學校系統修正後重新匯出較好；要現在匯入，請勾選下面的處理方式。'}</div>
        <ul class="att-list">${conflicts.slice(0, 20).map((a) => html`<li class="small">${readableDates(a.message)}</li>`)}${conflicts.length > 20 ? html`<li class="small muted">⋯ 另外 ${conflicts.length - 20} 格</li>` : ''}</ul>
        ${batch ? '' : conflictCheck(accept)}` : ''}
      ${[...errors, ...others].length ? html`<ul class="att-list">${[...errors, ...others].map((a) => { const sev = a.code === 'unknown_code' ? 'warning' : a.severity; return html`<li class="note ${SEV[sev] ?? 'info'}">${SEV_MARK[sev] ?? '●'} ${readableDates(a.message)}</li>`; })}</ul>` : ''}
      <div><h3>對名單</h3>
        <p class="small">對到 ${summary.matched} 人（${summary.classes.map((c) => c.name).join('、') || '沒有'}）。學號優先，其次班級＋座號。</p>
        ${summary.unmatched.length ? html`<div class="note warn">! 名單上找不到 ${summary.unmatched.length} 人，這些人的缺曠不會匯入：${summary.unmatched.slice(0, 12).map((s) => `${s.className || s.classCode || ''} ${s.seat ?? ''} ${s.name ?? ''}`.trim()).join('、')}${summary.unmatched.length > 12 ? '⋯' : ''}。要檢核他們，${roster?.groups.length ? '勾選上面的建名單，或' : ''}到第 1 步加入名單。</div>` : ''}
        ${summary.nameDiffers.length ? html`<div class="note warn">! ${summary.nameDiffers.length} 人學號或座號對到了，但姓名不同：${summary.nameDiffers.slice(0, 8).map((x) => `${x.roster}／${x.file}`).join('、')}。請確認是同一人。
          <label class="check"><input type="checkbox" data-action="att-name-keep" ${app.ui.impAttKeepNames ? 'checked' : ''}> 是同一人，以名單上的姓名為準，以後不再提醒</label></div>` : ''}
      </div>
      ${batch ? '' : staleAsk(app, [p])}
      ${mergePlan(summary.plan)}`,
    note: '按確定前不會改動任何資料。同一節手動登記的請假，以匯入檔為準。',
    apply: html`<button class="btn primary" data-action="att-apply" ${blocked ? 'disabled' : ''}>確定匯入 ${rows} 列</button>`,
  };
}

// ---------------------------------------------------------------- 學生缺曠清單

const SORTS = { seat: '座號', total: '全部缺曠', counted: '計入 1/3' };

/**
 * #/leave 主畫面的學生缺曠清單。
 * @param att attendanceState(data, cls) 的結果（含 students、pending、imports）
 */
export function attendanceList(app, cls, att, tracked) {
  const trackedIds = new Set(tracked.map((s) => s.id));
  const rows = att.students.filter((r) => trackedIds.has(r.student.id));
  // 沒有缺曠記錄的 0 學分檢核對象也列出（全部 0）
  const seen = new Set(rows.map((r) => r.student.id));
  const zero = tracked.filter((s) => !seen.has(s.id)).map((student) => ({ student, att: null, verified: true }));
  // 疊上週課表補登，清單的節數和學生頁、各科判定一致
  const list = [...rows, ...zero].map((r) => { const eff = effectiveAttendance(r, r.student, cls); return eff ? { ...r, att: eff.att } : r; });
  const bad = list.filter((r) => att.pending.has(r.student.id));
  const okN = list.length - bad.length;
  const sort = app.ui.attSort ?? 'seat';
  const dir = app.ui.attDir ?? 1;
  const key = (r) => (sort === 'total' ? r.att?.total ?? 0 : sort === 'counted' ? (att.pending.has(r.student.id) ? -1 : r.att?.counted ?? 0) : r.student.seat ?? 999);
  list.sort((a, b) => (key(a) - key(b)) * dir || (a.student.seat ?? 999) - (b.student.seat ?? 999));
  const showAll = app.ui.attAll || list.length <= 40;
  const last = att.imports.at(-1);
  const head = (k) => html`<th class="${k === 'seat' ? '' : 'num'}"><button class="btn ghost sm" data-action="att-sort" data-value="${k}" aria-sort="${sort === k ? (dir > 0 ? 'ascending' : 'descending') : 'none'}">${SORTS[k]} ${sort === k ? (dir > 0 ? '▲' : '▼') : '⇅'}</button></th>`;
  return html`
    ${bad.length ? html`<div class="note danger">✕ 0 學分檢核對象驗算：${list.length} 人中 ${okN} 人通過、${bad.length} 人不一致（${bad.slice(0, 5).map((r) => r.student.name).join('、')}${bad.length > 5 ? '⋯' : ''}）。不一致的學生不顯示計入數字，也不出報告。</div>` : ''}
    ${att.skippedManual ? html`<div class="note info">● 有 ${att.skippedManual} 節手動登記的請假，缺曠檔同一節也有紀錄，以缺曠檔為準（手動那筆保留但不計算；手動那筆若標了重大變故，會帶到缺曠檔的事假上）。</div>` : ''}
    ${att.supersededManual ? html`<div class="note warn">! 有 ${att.supersededManual} 節手動登記的請假，日期在缺曠檔涵蓋的範圍內，但缺曠檔沒有這一節，以缺曠檔為準、未計入。請到學生的「請假紀錄」確認後刪除，或請學務處更正缺曠檔後重新匯入。</div>` : ''}
    <section class="card">
      <div class="card-head"><span class="small muted">0 學分檢核對象 ${list.length} 人${att.imports.length > 1 ? `・合併 ${att.imports.length} 份匯入` : ''}${last ? `・最後匯入 ${md(localDate(last.imp.importedAt))} ${last.imp.fileName}（${last.analysis.preview.stats.dataRows} 列）` : ''}</span>
        <span class="actions"><span class="pill ok">✓ ${okN}</span>${bad.length ? html`<span class="pill danger">✕ ${bad.length}</span>` : ''}</span></div>
      <div class="scroll"><table class="t att-students stack">
        <thead><tr>${head('seat')}<th class="m-hide">姓名</th>${head('total')}${head('counted')}<th class="m-hide">驗算</th><th class="m-hide"></th></tr></thead>
        <tbody>${list.map((r, i) => {
          const pend = att.pending.has(r.student.id);
          const href = `#/student/${encodeURIComponent(r.student.id)}?tab=att`;
          return html`<tr class="${pend ? 'row-danger' : ''}${!showAll && i >= 30 ? ' att-more' : ''}"><td>${r.student.seat ?? ''}</td><td class="td-name"><a class="strong" href="${href}">${r.student.name}</a></td>
            <td class="num td-total" data-label="全部缺曠">${r.att?.total ?? 0}</td>
            <td class="num td-counted" data-label="計入 1/3">${pend ? html`<span class="strong" style="color:var(--danger-text)">✕ 不一致</span>` : r.att?.counted ?? 0}</td>
            <td class="td-ok">${pend ? html`<span class="pill danger" title="${att.pending.get(r.student.id)}">✕ 不一致</span>` : html`<span class="pill ok">✓ 通過</span>`}</td>
            <td class="td-go"><a class="small" href="${href}">看檢核 ›</a></td></tr>`;
        })}
        ${showAll ? '' : html`<tr class="no-print"><td colspan="6" class="small muted td-all">⋯ 另外 ${list.length - 30} 人　<button class="btn ghost sm" data-action="ui-toggle" data-key="attAll">全部顯示</button></td></tr>`}</tbody>
      </table></div>
    </section>`;
}

/** 還沒有缺曠紀錄：手機與桌機共用的空白狀態 */
export function attendanceEmpty() {
  return html`<section class="card empty-state att-empty">
    <h2>還沒有缺曠紀錄</h2>
    <p class="small muted">選學校系統匯出的缺曠 .xls。匯入前先出預覽，列出假別分布與異常，確認後才匯入。</p>
    <div class="actions">${attFileButton(true)}<button class="btn" data-action="ui" data-key="leavePaste" data-value="1">從 Excel 貼上</button></div>
    <p class="small muted">每位學生匯入後會自動用兩條路徑驗算計入節數，不一致會標紅並暫停顯示。</p>
  </section>`;
}

// ---------------------------------------------------------------- 學生頁「缺曠檢核」分頁

/**
 * @param st  計算結果裡的學生（含 subjects、pendingVerify）
 * @param att attendanceState 的結果
 */
export function attendanceTab(app, cls, st, att) {
  const row = att.students.find((r) => r.student.id === st.student.id);
  const eff = effectiveAttendance(row, st.student, cls);   // 疊上週課表補登後的檢核；沒有補登時為 null
  if (!row?.att && !eff) {
    const manual = (cls.absences ?? []).filter((a) => a.studentId === st.student.id).length;
    return html`<section class="card empty-state"><h2>這位學生沒有匯入的缺曠紀錄</h2>
      <p class="small muted">${att.imports.length ? '缺曠檔裡沒有這位學生的紀錄，或學號、座號對不到名單。' : '到「請假與缺曠」匯入學校系統的缺曠 .xls 後，這裡會列出假別與節次檢核。'}</p>
      ${manual ? html`<p class="small">手動登記的 ${manual} 節在上方「請假紀錄」分頁。</p>` : ''}
      <div class="actions"><a class="btn" href="#/leave">到請假與缺曠</a></div></section>`;
  }
  const a = eff?.att ?? row.att;
  const baseA = row?.att ?? a;
  const pend = st.pendingVerify ?? att.pending.get(st.student.id);
  const mism = row?.mismatches ?? [];
  const sel = app.ui.attSel?.sid === st.student.id ? app.ui.attSel : null;   // { sid, type, period } period＝null 為整列
  const cellOn = (t, p) => sel && sel.type === t && (sel.period === p || (p === 'all' && sel.period == null));
  const countedPeriods = new Set(att.imports[0]?.analysis.rules.countedPeriods ?? [1, 2, 3, 4, 5, 6, 7]);
  const totalByPeriod = Object.fromEntries(PERIODS.map((p) => [p, a.byPeriod[p] ?? 0]));
  const cell = (t, p, n) => html`<td class="num ${countedPeriods.has(p) ? '' : 'nc'} ${cellOn(t.key, p) ? 'on' : ''} ${n ? '' : 'zero'}" data-label="第 ${p} 節">${n ? html`<button class="cellbtn" data-action="att-sel" data-type="${t.key}" data-period="${p}" aria-label="${typeName(t)} 第 ${p} 節 ${n} 筆">${n}</button>` : '·'}</td>`;

  const verifyHead = pend
    ? html`<section class="card att-bad">
        <div class="card-head"><span class="pill danger">✕ 驗算不一致</span><h2>計入節數兩條路徑不同，先不顯示計入數字</h2></div>
        <div class="grid-auto">
          <div class="tile plain"><span class="t">路徑 A：匯入＋彙總</span><span class="n">${baseA.counted} 節</span><span class="d">匯入時逐筆判斷是否計入，依假別與節次彙總</span></div>
          <div class="tile plain"><span class="t">路徑 B：原始格子逐格重算</span><span class="n">${mism.find((m) => m.item === '計入 1/3（逐格重算）')?.expected ?? row?.countedB ?? 0} 節</span><span class="d">回到各份原始 .xls 的每一格，照匯入順序重新合併、判斷、計算</span></div>
        </div>
        <div class="note danger">✕ ${pend}${mism.length ? `：${mism.map((m) => `${m.item}（A ${m.actual}／B ${m.expected}）`).join('；')}` : ''}</div>
        <p class="small muted">修正來源檔後重新匯入。修好前，本生各科判定標「待驗算」，不出報告。</p>
      </section>` : '';

  const details = sel ? attendanceDetails({ students: [a] }, a.student.key, sel.type, { period: sel.period }) : [];
  const selType = sel ? a.types.find((t) => t.key === sel.type) : null;
  const order = subjectOrder(cls);
  const subs = [...(st.subjects ?? [])].sort((x, y) => order(x.subject) - order(y.subject));

  return html`
    ${verifyHead}
    <section class="card">
      <div class="card-head"><h2>假別與節次檢核${pend ? '（計入欄暫停顯示）' : ''}</h2>
        ${pend || !row ? '' : html`<span class="actions"><span class="pill ok" title="匯入＋彙總與原始格子逐格重算兩條路徑一致">✓ 驗算通過</span><span class="small muted">${eff ? `學務處底稿的兩條路徑都是 ${row.countedB} 節；補登後計入 ${a.counted} 節` : `兩條路徑都是 ${row.countedB} 節`}</span></span>`}</div>
      ${eff ? html`<div class="note info">● 這位學生有週課表補登：${eff.rolled} 節補登的缺曠已併入下表${eff.cleared ? `，並取代了學務處底稿的 ${eff.cleared} 節` : ''}；明細裡標「補登」的就是。計入 1/3 的數字已含補登，和各科判定一致。<a href="#/roll">到週課表補登</a></div>` : ''}
      <p class="small muted">計入 1/3＝曠、事、缺的第 1～7 節。第 0、8、9 節與其他假別完整列出，灰底標「不計入」；「自」只記錄。點假別或任一格看明細。</p>
      <div class="scroll"><table class="t att-stat stack">
        <thead><tr><th>假別</th>${PERIODS.map((p) => html`<th class="num ${countedPeriods.has(p) ? '' : 'nc'}">${p}${countedPeriods.has(p) ? '' : html`<br><small>不計入</small>`}</th>`)}<th class="num">全部合計</th><th class="num cnt">計入 1/3</th></tr></thead>
        <tbody>${a.types.map((t) => { const tag = typeTag(t); return html`<tr class="${t.type ? '' : 'row-warn'}">
          <td class="td-full ${cellOn(t.key, 'all') ? 'on' : ''}"><button class="cellbtn ${t.countedType ? 'strong' : 'muted'}" data-action="att-sel" data-type="${t.key}" data-period="">${typeName(t)}</button>${tag ? html` <span class="tag">${tag}</span>` : ''}</td>
          ${PERIODS.map((p) => cell(t, p, t.periods[p] ?? 0))}
          <td class="num" data-label="全部合計">${t.total}</td>
          <td class="num cnt td-end" data-label="計入 1/3">${!t.countedType ? '—' : pend ? '✕' : t.countedTotal}</td></tr>`; })}
          <tr class="sub"><td class="td-full">合計</td>${PERIODS.map((p) => html`<td class="num ${countedPeriods.has(p) ? '' : 'nc'} ${totalByPeriod[p] ? '' : 'zero'}" data-label="第 ${p} 節">${dot(totalByPeriod[p])}</td>`)}<td class="num" data-label="全部合計">${a.total}</td><td class="num cnt td-end" data-label="計入 1/3">${pend ? '✕' : a.counted}</td></tr>
        </tbody></table></div>
    </section>
    ${sel && selType ? html`<section class="card">
      <div class="card-head"><h2>明細：${ATTENDANCE_TYPE_LABELS[selType.type] ?? typeName(selType)}${sel.period != null ? `・第 ${sel.period} 節` : ''}</h2>
        <span class="actions"><span class="small muted">共 ${details.length} 筆・依日期排序</span>
          ${sel.period != null ? html`<button class="btn ghost sm" data-action="att-sel" data-type="${selType.key}" data-period="">看${ATTENDANCE_TYPE_LABELS[selType.type] ?? selType.code}全部 ${selType.total} 筆</button>` : ''}
          <button class="btn ghost sm" data-action="att-sel" data-type="" aria-label="關閉明細">✕</button></span></div>
      <div class="scroll"><table class="t stack">
        <thead><tr><th>日期</th><th>星期</th><th>週別</th><th>節次</th><th>假別</th><th>是否計入</th><th>原因</th></tr></thead>
        <tbody>${details.map((r) => html`<tr><td class="td-head">${md(r.date)}</td><td data-label="星期">${r.weekday ?? weekdayOf(r.date)}</td><td>${r.week ? `第 ${r.week} 週` : ''}</td><td>第 ${r.period} 節</td><td>${r.code}${r.roll ? html` <span class="tag ed-tag">補登</span>` : ''}</td>
          <td class="${r.counted ? 'strong' : 'muted'}">${pend && r.counted ? '待驗算' : r.counted ? '計入' : '不計入'}</td><td class="small muted td-full">${r.reasonText ?? ''}${r.roll && r.rollReason ? `・補登原因：${r.rollReason}` : ''}</td></tr>`)}</tbody>
      </table></div>
    </section>` : ''}
    ${pend ? '' : html`<section class="card">
      <h2>計入的缺席交給各科判定</h2>
      <p class="small muted">${a.counted} 節依當天實際課表分到各科${eff ? '（含週課表補登）' : ''}。</p>
      <div class="chips">${subs.map((sr) => { const v = verdictView(sr, app.ui.variant); const n = officialResult(sr, app.ui.variant).numerator;
        return html`<a class="chip ${v.cls === 'all' ? 'absent' : v.cls === 'near' ? 'personal' : ''}" href="#/subject/${encodeURIComponent(st.student.id)}/${encodeURIComponent(sr.subject)}">${sr.subject} ${n}${v.cls === 'all' ? ` ${v.badge}` : ''}</a>`; })}
        <button class="btn ghost sm" data-action="ui" data-key="stuTab" data-value="subjects">各科判定 ›</button></div>
    </section>`}`;
}
