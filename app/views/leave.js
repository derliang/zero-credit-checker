// 第 5 步 請假與缺曠（DESIGN.md §5「學生缺曠清單」、mockups/學生缺曠.html）
// 主畫面＝學生缺曠清單（缺曠檔匯入）；從 Excel 貼上（貼上即預覽）與手動登記的請假放在下面。
import { WAIVED_TEXT, waivedNote } from '../decisionlist.js';
import { setListOrder } from '../listorder.js';
import { html, raw, officialResult, officialOf, fmtDate, icon } from '../ui.js';
import { seatName } from './overview.js';
import { trackedStudents, attendanceOf, compute, countedPeriodsOf } from '../model.js';
import { periodsText } from '../../src/wording.js';
import { stepHead } from './shell.js';
import { classLacks } from '../lack.js';
import { hasAttendanceToWipe } from '../wipe.js';
import { wipeUndoNote } from './wipe.js';
import { isSchoolView } from './scope.js';
import { leavePreviewView } from './importview.js';
import { attendanceEmpty, attFileButton } from './attendance.js';
import { scopeTag, scopeLabel } from './scope.js';
import { mixCard } from './mixcard.js';
import { leaveCounts, sortTypes, typeLabel, FIXED_TYPES, noStatPeriodsText } from '../leavecounts.js';
import { compareClassName, dashboardData } from '../dashboard.js';
import { coverageCard } from './coverage.js';

export function leaveView(app, cls, result, scoped = {}) {
  const pasteOpen = !!app.ui.leavePaste || !!app.ui.leaveText;
  // 第 1、8 項：範圍只看頁首；全校時一張表列全部檢核對象（含班級欄）
  const classes = scoped.cross ? scoped.members ?? [] : cls ? [cls] : [];
  const imports = app.data.attendance?.imports ?? [];
  const hasManual = classes.some((c) => { const ids = new Set(trackedStudents(c).map((s) => s.id)); return (c.absences ?? []).some((a) => ids.has(a.studentId)); });
  const emptyShown = !imports.length && !pasteOpen && !hasManual;
  // 第 12、13 項：匯入缺曠、週課表補登、從 Excel 貼上都是看得到的按鈕，不收在下拉裡
  const rollHref = scoped.cross ? '#/roll' : `#/roll?class=${encodeURIComponent(cls?.id ?? '')}`;
  const acts = html`${attFileButton(!emptyShown)}<a class="btn" href="${rollHref}">週課表補登</a><button type="button" class="btn ghost" data-action="ui-toggle" data-key="leavePaste" aria-expanded="${pasteOpen}">從 Excel 貼上…</button>`;
  const wipeAll = isSchoolView(app) && hasAttendanceToWipe(app.data) ? html`<button type="button" class="btn row-del" data-action="att-wipe-open">${icon('trash', 16)}刪除全校缺曠紀錄…</button>` : '';
  const undo = app.ui.attUndo;
  const head = stepHead('leave', html`請假與缺曠 ${scopeTag(scopeLabel(app, cls, scoped))}`, '匯入學校系統的缺曠檔，看每位學生的缺曠節數。', classes.length ? acts : '', [], classes.length ? wipeAll : '');
  if (!classes.length) return html`<div class="page">${head}<div class="card empty-state">請先到第 1 步匯入名冊。<div class="actions"><a class="btn" href="#/classes">到第 1 步</a></div></div></div>`;
  return html`<div class="page">${head}
    ${undo && undo.rev === app.rev ? html`<div class="note info no-print" role="status">● 已刪除全校缺曠紀錄。<button type="button" class="btn sm" data-action="att-wipe-undo">復原</button></div>` : ''}${wipeUndoNote(app, 'attendance')}
    ${scoped.cross ? '' : classLacks(app.data, cls, result).map((x) => html`<div class="note warn no-print">! ${x.banner}${x.href === '#/leave' ? '' : html` <a class="fix-link" href="${x.href}">${x.go} ›</a>`}</div>`)}
    ${emptyShown ? attendanceEmpty() : ''}
    ${pasteOpen ? pasteCard(app, cls, result, scoped) : ''}
    ${emptyShown ? '' : coverageCard(app, classes)}
    ${mixCard(app, classes, scoped.cross, scopeLabel(app, cls, scoped))}
    ${leaveTable(app, classes, scoped.cross)}
  </div>`;
}

function pasteCard(app, cls, result, scoped = {}) {
  if (!result || result.error) {
    return html`<section class="card"><div class="card-head"><h2>從 Excel 貼上</h2></div>
      <div class="note warn">! 還不能對到科目：需要學期日期與課表。缺曠檔可以先匯入。</div>
      <div class="actions"><a class="btn" href="#/calendar">設定學期與行事曆</a><a class="btn" href="#/timetable">匯入課表</a></div></section>`;
  }
  const pv = app.ui.leavePreview;
  const n = pv ? pv.ok + pv.warn : 0;
  return html`<section class="card">
      <div class="card-head"><h2>從 Excel 貼上</h2><span class="small muted">每列一筆：學生（座號、學號或姓名）・日期・節次・假別・備註</span></div>
      <p class="small muted">${scoped.cross ? '目前看全校：每列請寫學號、姓名，或在座號前加班級（例如「高一乙班 7」）；認不出班級的列會列出來請你補上。' : `只寫座號時是指「${cls.name}」；其他班的學生寫學號、姓名，或在前面加班級，例如「高一乙班 7」。`}</p>
      <div class="paste-pair">
        <div>
          <label for="leave-paste" class="small">貼在這裡，右邊立刻預覽</label>
          <textarea class="w-full" id="leave-paste" data-action="leave-paste" rows="10" placeholder="3	11/3	2-4	事假	家中有事&#10;林一帆	2026-11-05	全天	曠課">${app.ui.leaveText ?? ''}</textarea>
          <p class="small muted">節次可寫 3、3-5、3,5 或「全天」；日期可寫 11/3、115/11/3、2026-11-03。備註寫「重大變故」的事假仍會計入，會議通過後再到學生頁標記。</p>
        </div>
        <div aria-live="polite">${leavePreviewView(pv)}</div>
      </div>
      <div class="justify-end actions">
        <span class="mr-auto small muted">按「登記」前不會改動任何資料。</span>
        <button class="btn" data-action="leave-clear">取消</button>
        <button class="btn primary" data-action="leave-apply" ${n ? '' : 'disabled'}>登記 ${n} 節請假</button>
      </div>
    </section>`;
}

/** 核對欄（設計稿第 12 項）：第 5 步只核對資料，不顯示距門檻（那是檢核結果的事） */
export function checkCell(st) {
  if (!st) return html`<span class="small muted">—</span>`;
  if (st.pendingVerify) return html`<span class="small st-warn">! 驗算不一致</span>`;
  const pending = new Set((st.absences ?? []).filter((a) => a.status === 'counted' && a.pendingLeave).map((a) => `${a.date}#${a.period}`)).size;
  return pending ? html`<span class="small st-warn">! ${pending} 節「缺」待確認</span>` : html`<span class="small">✓ 一致</span>`;
}

const COUNTED_TYPES = new Set(['absent', 'personal', 'missing']);
const SORTS = { seat: '座號', counted: '計入缺課節數', near: '接近 1/3' };
// 設計稿 P07：排序用一個下拉選單，預設最需要注意的在前
const SORT_PICKS = [['near', '最需要注意的在前'], ['seat', '依座號'], ['counted', '計入缺課節數多的在前']];

/**
 * 第 11 項：請假與缺曠只留一張名單（原本上方缺曠清單＋下方「全部檢核對象」兩張表合併）。
 * 每位：班級（全校時）、座號、姓名、各假別節數、計入 1/3、核對（驗算與「缺」待確認）、缺曠檢核／請假紀錄／補登。
 */
export function leaveRows(app, classes) {
  return classes.flatMap((c) => {
    const r = compute(app.data, c, app.rev);
    const ok = r && !r.error;
    const att = attendanceOf(app.data, c, ok ? r : null);
    const byId = new Map((ok ? r.students : []).map((s) => [s.student.id, s]));
    const rowOf = new Map((att?.students ?? []).map((x) => [x.student.id, x]));
    return trackedStudents(c).map((s) => {
      const st = byId.get(s.id);
      const row = rowOf.get(s.id);
      const manual = st?.absences ?? (c.absences ?? []).filter((a) => a.studentId === s.id);
      const counts = leaveCounts({ row, student: s, cls: c, manual });
      const pend = !!(st?.pendingVerify || att?.pending?.has(s.id));
      // 計入 1/3：和各科判定同一把尺（引擎算過的缺席，跟著計入節次與行事曆）
      const counted = st ? new Set((st.absences ?? []).filter((a) => a.status === 'counted' && a.counted?.[officialOf(app.data)]).map((a) => `${a.date}#${a.period}`)).size
        : [...counts].filter(([k]) => COUNTED_TYPES.has(k)).reduce((n, [, v]) => n + v, 0);
      return { c, s, st, counts, pend, counted, near: nearRatio(st, app.ui.variant) };
    });
  });
}

/** 接近 1/3 的程度：各科缺課占門檻比例的最大值 */
function nearRatio(st, variant) {
  let best = 0;
  for (const sr of st?.subjects ?? []) {
    const m = sr.modes && officialResult(sr, variant);
    if (m?.total > 0) best = Math.max(best, (m.numerator ?? 0) / Math.ceil(m.total / 3));
  }
  return best;
}

/** 每位學生的判定（和總覽同一把尺）：level、已達 1/3 的科目數，以及其中申復改判的科目 */
function levelsOf(app) {
  const out = new Map();
  const d = dashboardData(app.data, app.rev, { variant: 'noExclusion' });
  for (const c of d.classes ?? []) for (const s of c.students) {
    const reached = (s.model?.subjects ?? []).filter((x) => x.level === 'reached');
    out.set(s.student.id, { level: s.level, reached: reached.length, waived: reached.filter((x) => waivedNote(app.data, c.id, s.student.id, x.subject)).map((x) => x.subject) });
  }
  return out;
}

/** 計入 1/3（設計稿 P07）：數字上色、一條接近門檻的長條、判定標籤 */
function countedCell(r, v) {
  const level = v?.level ?? 'none';
  const tone = level === 'reached' ? 'danger' : level === 'near' ? 'warn' : level === 'remind' ? 'info' : '';
  const pill = level === 'reached' ? html`<span class="pill danger">✕ ${v.reached} 科</span>` : level === 'near' ? html`<span class="pill warn">! 預警</span>` : level === 'remind' ? html`<span class="pill info">提醒</span>` : '';
  const w = Math.min(100, Math.round((r.near ?? 0) * 100));
  return html`<span class="cnt-cell"><b class="cnt-num ${tone ? `t-${tone}` : ''}">${r.counted}</b>${r.st ? '' : html`<span class="small muted">待對應科目</span>`}<span class="cnt-bar ${tone}" aria-hidden="true"><i style="width:${w}%"></i></span>${pill}</span>${v?.waived?.length ? html`<div class="cnt-waived">${v.waived.map((s) => html`<span class="tag waived">${s} ${WAIVED_TEXT}</span> `)}</div>` : ''}`;
}

function leaveTable(app, classes, multi) {
  const rows = leaveRows(app, classes);
  if (!rows.length) return html`<section class="card empty-state">${classes.length > 1 ? '這個範圍' : '這班'}還沒有 0 學分檢核對象。<div class="actions"><a class="btn" href="#/classes">到第 1 步匯入名冊</a></div></section>`;
  const types = sortTypes([...FIXED_TYPES, ...rows.flatMap((r) => [...r.counts.keys()])]);
  const sort = SORTS[app.ui.attSort] || String(app.ui.attSort ?? '').startsWith('t:') ? app.ui.attSort : app.data.settings.defaultSort ?? 'near';
  const dir = app.ui.attDir ?? (sort === 'seat' ? 1 : -1);
  const num = (r, t) => r.counts.get(t) ?? 0;
  const key = (r) => (sort.startsWith('t:') ? num(r, sort.slice(2)) : sort === 'counted' ? (r.pend ? -1 : r.counted) : sort === 'near' ? r.near : r.s.seat ?? 999);
  const byClass = (a, b) => (multi && sort === 'seat' ? compareClassName(a.c.name, b.c.name) : 0);
  rows.sort((a, b) => byClass(a, b) || (key(a) - key(b)) * dir || compareClassName(a.c.name, b.c.name) || (a.s.seat ?? 999) - (b.s.seat ?? 999));
  const size = Number(app.data.settings.listSize) || 50;
  const showAll = app.ui.attAll || rows.length <= size;
  const bad = rows.filter((r) => r.pend);
  const last = (app.data.attendance?.imports ?? []).at(-1);
  // 返回時回到這張名單、保留排序與捲動（第 14 項）；上一位／下一位照這個順序
  setListOrder(app, rows.map((r) => ({ id: r.s.id, cls: r.c.id, name: `${multi ? `${r.c.name} ` : ''}${seatName(r.s)}` })));
  const off = (t) => (COUNTED_TYPES.has(t) ? '' : ' nc');   // 不計入的假別欄位淡色
  const head = (k, label = SORTS[k]) => html`<th class="${k === 'seat' ? '' : 'num'}${k.startsWith('t:') ? off(k.slice(2)) : ''}"><button class="btn ghost sm" data-action="att-sort" data-value="${k}" aria-sort="${sort === k ? (dir > 0 ? 'ascending' : 'descending') : 'none'}">${label} ${sort === k ? (dir > 0 ? '▲' : '▼') : '⇅'}</button></th>`;
  const lv = levelsOf(app);
  const go = (r, tab) => `#/student/${encodeURIComponent(r.s.id)}?class=${encodeURIComponent(r.c.id)}&tab=${tab}`;
  return html`
    ${bad.length ? html`<div class="note danger">✕ 驗算：${rows.length} 人中 ${rows.length - bad.length} 人通過、${bad.length} 人不一致（${bad.slice(0, 5).map((r) => r.s.name).join('、')}${bad.length > 5 ? '⋯' : ''}）。不一致的學生不顯示計入數字，也不出報告。</div>` : ''}
    <section class="card flush leave-card sticky-list">
      <div class="card-head"><h2>檢核對象 ${rows.length} 人</h2><span class="small muted">${last ? `缺曠檔最後匯入 ${fmtDate(String(last.importedAt ?? '').slice(0, 10), false)}` : ''}</span><span class="spacer"></span>
        <button type="button" class="btn sm leave-near no-print" aria-pressed="${sort === 'near' && dir < 0}" data-action="att-sort-near">最需要注意的在前</button>
        <label class="field-inline leave-sort no-print"><span class="small muted">排序</span><select data-action="att-sort-pick">${SORT_PICKS.map(([k, label]) => html`<option value="${k}" ${sort === k ? raw('selected') : ''}>${label}</option>`)}${sort.startsWith('t:') ? html`<option value="${sort}" selected>依${typeLabel(sort.slice(2))}</option>` : ''}</select></label></div>
      <div class="scroll"><table class="t stack leave-t" data-freeze="${multi ? 3 : 2}">
        <thead><tr>${multi ? html`<th>班級</th>` : ''}${head('seat')}<th>姓名</th>${types.map((t) => head(`t:${t}`, typeLabel(t)))}${head('counted')}<th>驗算</th><th class="no-print">操作</th></tr></thead>
        <tbody>${rows.map((r, i) => html`<tr class="${r.pend ? 'row-danger' : ''}${!showAll && i >= size ? ' att-more' : ''}">
          ${multi ? html`<td class="nw" data-label="班級">${r.c.name}</td>` : ''}<td data-label="座號">${r.s.seat ?? ''}</td><td class="td-head"><a class="strong" href="${go(r, 'subjects')}">${r.s.name}</a></td>
          ${types.map((t) => html`<td class="num td-type${off(t)} ${num(r, t) ? '' : 'zero'}" data-label="${typeLabel(t)}">${num(r, t)}</td>`)}
          <td class="td-counted" data-label="計入缺課節數">${r.pend ? html`<span class="t-danger strong">✕ 不一致</span>` : countedCell(r, lv.get(r.s.id))}</td>
          <td data-label="驗算">${checkCell(r.st)}</td>
          <td class="td-end no-print"><div class="actions"><a class="btn sm" href="${go(r, 'leave')}" aria-label="${seatName(r.s)} 缺曠紀錄">缺曠紀錄</a><a class="btn sm" href="${go(r, 'att')}" aria-label="${seatName(r.s)} 缺曠檢核">缺曠檢核</a><a class="btn sm" href="#/roll?class=${encodeURIComponent(r.c.id)}&student=${encodeURIComponent(r.s.id)}" aria-label="${seatName(r.s)} 週課表補登">補登</a></div></td></tr>`)}
        ${showAll ? '' : html`<tr class="no-print"><td colspan="${types.length + (multi ? 6 : 5)}" class="small muted td-all">⋯ 另外 ${rows.length - size} 人　<button class="btn ghost sm" data-action="ui-toggle" data-key="attAll">全部顯示</button></td></tr>`}</tbody>
      </table></div>
      <p class="small muted leave-legend"><span class="pill danger">✕ N 科</span> 已有 N 科達 1/3　<span class="pill warn">! 預警</span> 接近 1/3　<span class="pill info">提醒</span> 開始累積　曠課、事假、缺以深色顯示，其他假別淡色（不計入）。計入缺課節數＝曠課、事假、缺之中，落在有學分科目上課節次（${periodsText(countedPeriodsOf(app.data.settings))}）的節數合計；旁邊長條是最接近 1/3 那一科的進度。節數含缺曠檔、貼上、手動登記與週課表補登；各假別節數不含${noStatPeriodsText()}。</p>
    </section>`;
}
