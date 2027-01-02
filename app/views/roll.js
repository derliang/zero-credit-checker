// 週課表出缺補登（DESIGN.md §5〈週課表補登〉、mockups/週課表補登.html）
// 一張週課表（欄＝週一至週五、列＝節次，吃實際課表：課表版本、調課、行事曆），兩種進入方式：
//   A 以學生為主：選一位學生，選筆刷，點或拖曳刷格；點日期標題刷整天、點節次標題刷整排。
//   B 以節為主：點某一節，彈出全班座號大按鈕，點座號切換，或輸入「3 12 25」Enter。
import { fileLabel } from '../filebtn.js';
import { daySlots } from '../../src/index.js';
import { html, fmtDate, wdName, icon, todayIso, officialResult } from '../ui.js';
import { trackedStudents, attendanceOf, compute, addDays, mondayOf, weekdayOf } from '../model.js';
import { dayMarksOn, periodMarksOn } from './timetable.js';
import { stepHead } from './shell.js';
import { seatName } from './overview.js';
import { scopeTag, scopeLabel, classPicker } from './scope.js';
import { diffCard, diffClassesCard } from './diffcard.js';
import { weekNo } from '../../src/weeks.js';
import { sortState, sortRows, sortHead, sortPick } from '../weektable.js';
import { BRUSHES, PRESENT, overlayOf, baseCodes, effectiveCode, cellKey, diffRows, codeLabel, codeClass, sameCode } from '../roll.js';

const PERIODS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const counted = (p) => p >= 1 && p <= 7;
const bySeat = (a, b) => (a.seat ?? 999) - (b.seat ?? 999) || String(a.name).localeCompare(String(b.name));

/** 週課表的資料（兩種模式共用；main.js 的拖曳、整天整排也用它找格子） */
export function weekModel(app, cls, result) {
  const sch = result.schedule;
  const sem = app.data.semester;
  let date = app.ui.rollDate || todayIso();
  if (!app.ui.rollDate) { if (sem.endDate && date > sem.endDate) date = sem.endDate; if (sem.startDate && date < sem.startDate) date = sem.startDate; }
  const monday = mondayOf(date);
  const slotAt = (d, p) => { try { return daySlots(sch, d).find((s) => String(s.period) === String(p)) ?? null; } catch { return null; } };
  // 週末補課日（或調到週末的課）有課才多出週六、週日欄
  const days = [1, 2, 3, 4, 5, 6, 7].map((wd) => addDays(monday, wd - 1)).filter((d, i) => i < 5 || PERIODS.some((p) => slotAt(d, p)));
  /** 這格能不能補登：有課，而且不是放假、考試、學校活動 */
  const markOf = (d, p) => {
    const pm = periodMarksOn(cls, d, p)[0];
    if (pm) return { type: pm.kind, label: pm.label };
    const dm = dayMarksOn(cls, d)[0];
    return dm && counted(p) ? { type: dm.type, label: dm.label } : null;
  };
  const usable = (d, p) => !!slotAt(d, p) && !markOf(d, p);
  const rows = PERIODS.filter((p) => counted(p) || days.some((d) => slotAt(d, p)));
  // 不計節次調入的課：格子照「不計入」的樣子畫
  const uncounted = (d, p) => !!result.movedFromUncounted?.has(`${d}#${p}`);
  return { days, monday, date, rows, slotAt, markOf, usable, uncounted, info: (d) => sch.info.get(d) };
}

/** 與底稿的差異清單（含科目、學生資料）；畫面與匯出共用 */
export function fullDiff(app, cls, result) {
  const att = attendanceOf(app.data, cls, result);
  const base = baseCodes(att, cls);
  const roster = new Map((cls.students ?? []).map((s) => [s.id, s]));
  const sch = result?.schedule;
  const subjectAt = (d, p) => { try { return daySlots(sch, d).find((s) => String(s.period) === String(p))?.subject ?? ''; } catch { return ''; } };
  return diffRows(cls, base).filter((r) => roster.has(r.studentId)).map((r) => {
    const s = roster.get(r.studentId);
    return { ...r, className: cls.name, seat: s.seat ?? '', studentNo: s.studentNo ?? '', name: s.name ?? '', weekday: wdName(weekdayOf(r.date)), subject: subjectAt(r.date, r.period) };
  });
}

/** 這位學生最需要注意的科目：缺課占門檻最高的一科 */
function worstSubject(st, variant) {
  let best = null;
  for (const sr of st?.subjects ?? []) {
    const m = sr.modes && officialResult(sr, variant);
    if (!m || !(m.total > 0) || !(m.numerator > 0)) continue;
    const th = Math.ceil(m.total / 3);
    const ratio = m.numerator / th;
    if (!best || ratio > best.ratio) best = { subject: sr.subject, n: m.numerator, th, level: m.level, ratio };
  }
  return best;
}

function badge(w) {
  if (!w) return html`<span class="small muted">沒有缺課紀錄</span>`;
  const cls = w.level === 'reached' ? 'danger' : w.level === 'near' || w.level === 'remind' ? 'warn' : 'info';
  const mark = w.level === 'reached' ? '✕ ' : w.level === 'near' ? '! ' : w.level === 'remind' ? '△ ' : '';
  return html`<span class="pill ${cls}" title="${w.subject}：已缺 ${w.n} 節，1/3 門檻 ${w.th} 節">${mark}${w.subject} ${w.n} 節（門檻 ${w.th}）</span>`;
}

export function rollView(app, cls, result, scoped = {}) {
  const head = (acts = '') => stepHead('roll', html`週課表補登 ${scopeTag(scopeLabel(app, cls, scoped))}`, '點名不確實時，在課表上直接補登學生出缺。', acts);
  // 第 1 項：全校時先選班（補登是在一班的週課表上點）
  if (scoped.cross) {
    const list = (scoped.members ?? []).filter((c) => trackedStudents(c).length);
    const groups = list.filter((c) => c.rollEdits?.length).map((c) => { const r = compute(app.data, c, app.rev); return { cls: c, diff: fullDiff(app, c, r && !r.error ? r : null) }; });
    return html`<div class="page">${head()}${diffClassesCard(app, scopeLabel(app, cls, scoped), groups)}${classPicker(list, { title: '要補登哪一班？', hint: '週課表補登一次看一班的課表；也可以從「請假與缺曠」名單上每位學生的「補登」直接進來。' }) || html`<div class="card empty-state">還沒有 0 學分檢核對象。<div class="actions"><a class="btn" href="#/classes">到第 1 步匯入名冊</a></div></div>`}</div>`;
  }
  if (!cls) return html`<div class="page">${head()}<div class="card empty-state">請先到第 1 步匯入學生名冊。<div class="actions"><a class="btn" href="#/classes">到第 1 步匯入名冊</a></div></div></div>`;
  if (!result || result.error || !result.schedule) {
    return html`<div class="page">${head()}<div class="card empty-state">還不能排出實際課表：需要學期日期與課表。<div class="actions"><a class="btn" href="#/calendar">設定學期與行事曆</a><a class="btn" href="#/timetable">匯入課表</a></div></div></div>`;
  }
  const students = [...trackedStudents(cls)].sort(bySeat);
  if (!students.length) return html`<div class="page">${head()}<div class="card empty-state">這班目前沒有 0 學分檢核對象，沒有學生可以補登。<div class="actions"><a class="btn" href="#/classes">到第 1 步匯入名冊</a></div></div></div>`;

  const mode = app.ui.rollMode === 'period' ? 'period' : 'student';
  const brush = app.ui.rollBrush ?? '曠';
  const sid = students.some((s) => s.id === app.ui.rollSid) ? app.ui.rollSid : students[0].id;
  const student = students.find((s) => s.id === sid);
  const wk = weekModel(app, cls, result);
  const att = attendanceOf(app.data, cls, result);
  const base = baseCodes(att, cls);
  const overlay = overlayOf(cls);
  const byStudent = new Map(result.students.map((s) => [s.student.id, s]));
  const diff = fullDiff(app, cls, result);
  const events = cls.rollEdits ?? [];
  const week = result.schedule.info.get(wk.days.find((d) => result.schedule.info.get(d)?.week) ?? '')?.week;
  const slot = app.ui.rollSlot && wk.days.includes(app.ui.rollSlot.split('#')[0]) ? app.ui.rollSlot : '';

  const acts = html`<button class="btn" data-action="roll-undo" ${events.length ? '' : 'disabled'} title="復原最後一次補登（Ctrl+Z）">復原</button>
    <button class="btn" data-action="roll-export" ${diff.length ? '' : 'disabled'}>${fileLabel('csv', '差異清單', 18)}</button>`;

  // 工具：menu＝點格子（或拖曳框選）後，就地跳出類別選單，滑鼠不用移到工具列；brush＝先選筆刷再連續刷
  const tool = app.ui.rollTool === 'brush' ? 'brush' : 'menu';
  const menu = tool === 'menu' && mode === 'student' ? app.ui.rollMenu : null;
  const multi = mode === 'student' && !!app.ui.rollMulti;
  const anchor = multi && app.ui.rollAnchor?.studentId === sid && wk.days.includes(app.ui.rollAnchor.date) ? app.ui.rollAnchor : null;
  const multiBar = mode === 'student' ? html`<div class="roll-multi">
      <button class="btn sm ${multi ? 'on' : ''}" data-action="roll-multi" aria-pressed="${multi}">多選模式：${multi ? '開' : '關'}</button>
      ${multi ? html`<span class="small" role="status">${anchor ? `起點 ${fmtDate(anchor.date, false)} 第 ${anchor.period} 節，再點另一格框出範圍（點同一格＝只選這格）` : '點兩格選一個範圍'}</span>` : ''}
    </div>` : '';
  const reasonField = html`<label class="check small roll-reason">原因（選填）<input id="roll-reason" type="text" value="${app.ui.rollReason ?? ''}" placeholder="例：家長電話請假" data-action="ui-input" data-key="rollReason" maxlength="60"></label>`;
  const menuBar = html`<div class="roll-brush roll-hint"><span class="small m-long"><b>點格子</b>（或拖曳框選多格、點日期／節次標題）→ 在格子旁選類別。滑鼠停在格子上直接按 <kbd>1</kbd>～<kbd>8</kbd> 更快；同一假別再按一次就取消。</span>${reasonField}</div>`;
  const brushBar = html`<div class="roll-brush" role="toolbar" aria-label="筆刷">
    <span class="small strong">筆刷</span>
    ${BRUSHES.map((b, i) => html`<button class="bb c-${codeClass(b.code)}" data-action="roll-brush" data-code="${b.code}" aria-pressed="${brush === b.code}" title="${b.label}${b.counted ? '（計入 1/3）' : '（不計入 1/3）'}${b.code === '曠' ? '；缺也標曠' : ''}"><b>${b.code}</b><span>${b.label}</span><kbd aria-hidden="true">${i + 1}</kbd></button>`)}
    ${reasonField}
  </div>`;

  const nav = html`<div class="toolbar roll-nav">
    <div class="roll-modes"><div class="seg" role="radiogroup" aria-label="補登方式">
      <button role="radio" aria-checked="${mode === 'student'}" aria-pressed="${mode === 'student'}" data-action="ui" data-key="rollMode" data-value="student">以學生為主</button>
      <button role="radio" aria-checked="${mode === 'period'}" aria-pressed="${mode === 'period'}" data-action="ui" data-key="rollMode" data-value="period">以節為主</button>
    </div>
    ${mode === 'student' ? html`<div class="seg" role="radiogroup" aria-label="操作方式">
      <button role="radio" aria-checked="${tool === 'menu'}" aria-pressed="${tool === 'menu'}" data-action="ui" data-key="rollTool" data-value="menu" title="點格子後在旁邊選類別">點格選類別</button>
      <button role="radio" aria-checked="${tool === 'brush'}" aria-pressed="${tool === 'brush'}" data-action="ui" data-key="rollTool" data-value="brush" title="先選筆刷，再連續刷多格">筆刷連刷</button>
    </div>` : ''}</div>
    <div class="roll-weeks"><button class="btn" aria-label="上一週" data-action="roll-week" data-step="-7">${icon('left')}</button>
    <h2>${week ? `第 ${week} 週　` : ''}<span class="m-long">${fmtDate(wk.days[0])}～${fmtDate(wk.days.at(-1))}</span><span class="m-short">${fmtDate(wk.days[0], false)}～${fmtDate(wk.days.at(-1), false)}</span></h2>
    <button class="btn" aria-label="下一週" data-action="roll-week" data-step="7">${icon('right')}</button>
    <label class="check no-print"><span class="m-long">跳到日期</span><input type="date" aria-label="跳到日期" value="${wk.date}" data-action="ui-input" data-key="rollDate"></label></div>
  </div>`;

  const grid = mode === 'student' ? studentGrid(wk, student, overlay, base, new Set([...(menu?.cells ?? []), ...(anchor ? [anchor] : [])].map((c) => `${c.date}#${c.period}`))) : periodGrid(wk, students, overlay, base, slot);
  const side = mode === 'student'
    ? studentList(students, sid, byStudent, app.ui.variant, overlay)
    : periodPanel(app, wk, students, overlay, base, brush, slot);

  const mobilePick = mode === 'student' ? html`<div class="roll-pick">
      <button class="btn" aria-label="上一位學生" data-action="roll-stu-step" data-step="-1">${icon('left')}</button>
      <select id="roll-stu-sel" data-action="roll-pick" aria-label="學生">${students.map((s) => html`<option value="${s.id}" ${s.id === sid ? 'selected' : ''}>${s.seat ?? ''} ${s.name}</option>`)}</select>
      <button class="btn" aria-label="下一位學生" data-action="roll-stu-step" data-step="1">${icon('right')}</button>
    </div>` : '';

  const copyBar = mode === 'student' ? html`<div class="roll-copy">
      <span class="small muted">長期請假：把${seatName(student)}這週的補登複製到</span>
      <button class="btn sm" data-action="roll-copy" data-weeks="1">下一週</button>
      <button class="btn sm" data-action="roll-copy" data-weeks="2">之後 2 週</button>
      <button class="btn sm" data-action="roll-copy" data-weeks="4">之後 4 週</button>
      <label class="check small">或到<input type="date" id="roll-until" value="${app.ui.rollUntil ?? ''}" min="${addDays(wk.monday, 7)}" max="${app.data.semester.endDate}" data-action="roll-until" aria-label="複製到哪一天為止">為止</label>
      <button class="btn sm" data-action="roll-copy-until">複製到這天</button>
    </div>` : '';

  return html`<div class="page roll">
    ${head(acts)}
    <section class="card roll-card">
      ${nav}
      ${tool === 'menu' && mode === 'student' ? menuBar : brushBar}
      <div class="roll-body ${mode}">
        ${mode === 'student' ? html`<div class="roll-side">${mobilePick}${side}</div>` : ''}
        <div class="roll-main">
          ${mode === 'student' ? html`<div class="roll-who"><h3>${student.seat ?? ''} 號 ${student.name}</h3>${badge(worstSubject(byStudent.get(sid), app.ui.variant))}</div>` : html`<p class="small muted">點一節課，在旁邊（手機在課表下面）用座號按鈕補登整班。格子上的數字是這節的缺席人數。</p>`}
          ${multiBar}
          <div class="scroll">${grid}</div>
          ${menu ? rollMenu(menu, wk, overlay, base) : ''}
          <div class="roll-legend small muted">
            <span class="lg"><i class="sw c-absent"></i>曠</span><span class="lg"><i class="sw c-personal"></i>事</span><span class="lg"><i class="sw c-sick"></i>病</span><span class="lg"><i class="sw c-official"></i>公</span><span class="lg"><i class="sw c-late"></i>遲／早</span><span class="lg"><i class="sw c-menstrual"></i>理</span><span class="lg"><i class="sw c-bereavement"></i>喪</span><span class="lg"><i class="sw c-wellbeing"></i>調</span>
            <span class="lg">缺和曠一樣先算缺課（本校規定；按「曠」即取消）</span><span class="lg"><i class="sw ed"></i>粗框＋「補登」＝和學務處底稿不同</span><span class="lg">灰字＝學務處底稿</span>
          </div>
          ${copyBar}
          ${mode === 'student' ? html`<details class="roll-help-m small"><summary>操作說明</summary><p class="muted">${tool === 'menu' ? '點格子，再選類別。點日期標題＝整天（第 1～7 節）；點節次標題＝這一週的這一節。要一次選多格，先開「多選模式」。選到格子原有的同一類別＝取消。' : '先選筆刷（類別），再點格子。點日期標題＝整天；點節次標題＝這一週的這一節。同一支筆刷再點一次＝取消。'}</p></details>
          <p class="small muted m-long">${tool === 'menu' ? '操作：點格子或拖曳框選多格，再選類別。點日期標題＝整天（第 1～7 節）；點節次標題＝這一週的這一節。選到格子原有的同一類別＝取消。停在格子上按 1～8 直接套用。' : '操作：先選筆刷（類別），再點格子；拖曳可連續套用。點日期標題＝整天；點節次標題＝這一週的這一節。同一支筆刷再點一次＝取消。'}鍵盤：↑↓ 換學生、←→ 換週、Ctrl+Z 復原。</p>` : ''}
        </div>
        ${mode === 'period' ? html`<div class="roll-side">${side}</div>` : ''}
      </div>
    </section>
    ${diffCard(app, cls, diff)}
    ${diffList(app, diff, events.length)}
  </div>`;
}

// ---------------------------------------------------------------- 格子

/** 課表格的表頭與列頭（兩種模式共用） */
function frame(wk, bodyOf, clickableHead) {
  const today = todayIso();
  const heads = wk.days.map((d) => {
    const info = wk.info(d);
    const inner = html`<span class="dn">${fmtDate(d, false)}</span><span class="small">${wdName(info?.weekday ?? weekdayOf(d))}</span><span class="small">${d === today ? '今天' : !info?.schoolDay ? '非上課日' : ''}</span>`;
    return clickableHead
      ? html`<button class="dh ${d === today ? 'today' : ''}" data-action="roll-day" data-date="${d}" title="用目前筆刷刷整天（第 1～7 節）" ${info?.schoolDay === false ? 'disabled' : ''}>${inner}</button>`
      : html`<div class="dh static ${d === today ? 'today' : ''}">${inner}</div>`;
  });
  return html`<div class="rg" style="--days:${wk.days.length}">
    <div class="ph corner"></div>${heads}
    ${wk.rows.map((p) => html`${clickableHead
      ? html`<button class="ph ${counted(p) ? '' : 'nc'}" data-action="roll-row" data-period="${p}" title="用目前筆刷刷這一週的這一節"><b>${p === 8 ? '8' : p === 9 ? '9' : p}</b><span class="small">${counted(p) ? '節' : '不計入'}</span></button>`
      : html`<div class="ph ${counted(p) ? '' : 'nc'}"><b>${p}</b><span class="small">${counted(p) ? '節' : '不計入'}</span></div>`}${bodyOf(p)}`)}
  </div>`;
}

function studentGrid(wk, student, overlay, base, picked = new Set()) {
  return frame(wk, (p) => wk.days.map((d) => {
    const slot = wk.slotAt(d, p);
    const mark = wk.markOf(d, p);
    const key = cellKey(student.id, d, p);
    const ov = overlay.get(key);
    const was = base.get(key)?.code ?? '';
    const code = ov ? ov.code : was;
    const edited = !!ov && (was || PRESENT) !== ov.code;
    const ok = !!slot && !mark;
    if (!slot && !code) return html`<div class="rc void" aria-hidden="true"></div>`;
    const label = `${fmtDate(d)} 第 ${p} 節 ${slot?.subject ?? '沒有課'}：${code ? codeLabel(code) : '出席'}${edited ? `（補登，底稿${was ? codeLabel(was) : '無記錄'}）` : was ? '（底稿）' : ''}`;
    return html`<button class="rc ${code ? `c-${codeClass(code)}` : ''} ${edited ? 'ed' : ''} ${ok ? '' : 'off'} ${counted(p) && !wk.uncounted(d, p) ? '' : 'nc'} ${picked.has(`${d}#${p}`) ? 'picked' : ''}" ${ok ? '' : 'disabled'} data-action="roll-cell" data-sid="${student.id}" data-date="${d}" data-period="${p}" aria-label="${label}">
      <span class="s">${slot?.subject ?? '—'}</span>
      ${wk.uncounted(d, p) ? html`<span class="small muted">不計節次調入，不計</span>` : ''}
      ${slot?.teacher ? html`<span class="tch">${slot.teacher}</span>` : ''}
      ${mark ? html`<span class="tag ${mark.type === 'holiday' || mark.type === 'typhoon' ? 'holiday' : mark.type === 'exam' || mark.type === 'mock' ? 'exam' : 'activity'}">${mark.label}</span>` : ''}
      ${code ? html`<span class="mk ${ov ? '' : 'base'}">${code}</span>` : ''}
      ${edited ? html`<span class="tag ed-tag">補登${was ? `・原${was}` : ''}</span>` : ''}
    </button>`;
  }), true);
}

function periodGrid(wk, students, overlay, base, slotSel) {
  return frame(wk, (p) => wk.days.map((d) => {
    const slot = wk.slotAt(d, p);
    const mark = wk.markOf(d, p);
    if (!slot) return html`<div class="rc void" aria-hidden="true"></div>`;
    const ok = !mark;
    const absent = students.filter((s) => { const c = effectiveCode(overlay, base, cellKey(s.id, d, p)); return c && c !== PRESENT; });
    const edits = students.filter((s) => { const o = overlay.get(cellKey(s.id, d, p)); return o && (base.get(cellKey(s.id, d, p))?.code ?? PRESENT) !== o.code; }).length;
    const k = `${d}#${p}`;
    const names = absent.map((s) => `${s.seat ?? ''}${s.name}`).join('、');
    return html`<button class="rc ${absent.length ? 'c-absent' : ''} ${edits ? 'ed' : ''} ${ok ? '' : 'off'} ${counted(p) && !wk.uncounted(d, p) ? '' : 'nc'} ${slotSel === k ? 'picked' : ''}" ${ok ? '' : 'disabled'} data-action="roll-slot" data-key="${k}" aria-pressed="${slotSel === k}" aria-label="${fmtDate(d)} 第 ${p} 節 ${slot.subject}，缺席 ${absent.length} 人${names ? `：${names}` : ''}">
      <span class="s">${slot.subject}</span>
      ${wk.uncounted(d, p) ? html`<span class="small muted">不計節次調入，不計</span>` : ''}
      ${slot.teacher ? html`<span class="tch">${slot.teacher}</span>` : ''}
      ${mark ? html`<span class="tag holiday">${mark.label}</span>` : ''}
      ${absent.length ? html`<span class="mk cnt">缺 ${absent.length}</span>` : ok ? html`<span class="small muted">全到</span>` : ''}
      ${edits ? html`<span class="tag ed-tag">補登 ${edits}</span>` : ''}
    </button>`;
  }), false);
}

// ---------------------------------------------------------------- 側欄

function studentList(students, sid, byStudent, variant, overlay) {
  const edits = new Map();
  for (const e of overlay.values()) edits.set(e.studentId, (edits.get(e.studentId) ?? 0) + 1);
  return html`<div class="roll-list" role="group" aria-label="學生（↑↓ 切換）">${students.map((s) => html`<button class="rs ${s.id === sid ? 'on' : ''}" data-action="roll-stu" data-id="${s.id}" aria-pressed="${s.id === sid}">
      <span class="no">${s.seat ?? ''}</span><span class="nm">${s.name}</span><span class="bd">${badge(worstSubject(byStudent.get(s.id), variant))}</span>${edits.get(s.id) ? html`<span class="small muted ec" title="這位學生已補登的格數">補 ${edits.get(s.id)}</span>` : ''}
    </button>`)}</div>`;
}

function periodPanel(app, wk, students, overlay, base, brush, slotSel) {
  if (!slotSel) return html`<div class="roll-panel empty"><p class="muted">還沒有選節次。點左邊課表的某一節，這裡會出現全班座號。</p></div>`;
  const [d, ps] = slotSel.split('#');
  const p = Number(ps);
  const slot = wk.slotAt(d, p);
  return html`<div class="roll-panel" aria-label="全班座號">
    <div class="roll-ph"><h3>${fmtDate(d)} 第 ${p} 節 ${subjectTeacher(slot)}</h3><span class="small muted">點座號＝標「${codeLabel(brush)}」；再點一次＝取消</span></div>
    <div class="roll-seats">${students.map((s) => {
      const key = cellKey(s.id, d, p);
      const code = effectiveCode(overlay, base, key);
      const ov = overlay.get(key);
      const edited = !!ov && (base.get(key)?.code ?? PRESENT) !== ov.code;
      return html`<button class="rseat ${code ? `c-${codeClass(code)}` : ''} ${edited ? 'ed' : ''}" data-action="roll-seat" data-sid="${s.id}" data-date="${d}" data-period="${p}" aria-label="${s.seat ?? ''} 號 ${s.name}：${code ? codeLabel(code) : '出席'}${edited ? '（補登）' : ''}">
        <b>${s.seat ?? '?'}</b><span class="nm">${s.name}</span><span class="cur">${code || '到'}</span></button>`;
    })}</div>
    <div class="roll-type">
      <label for="roll-seats" class="small strong">或輸入座號，按 Enter 套用目前筆刷（${brush}）</label>
      <div class="roll-type-row"><input id="roll-seats" type="text" inputmode="numeric" autocomplete="off" placeholder="例：3 12 25　或　3-6" aria-describedby="roll-seats-hint"><button class="btn" data-action="roll-seats-apply">這些座號記成${brush}</button></div>
      <p id="roll-seats-hint" class="small muted">用空白、逗號分開；也可以寫範圍（3-6）。</p>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- 差異清單

function diffList(app, all, nEvents) {
  const state = sortState(app.ui, 'diffSort', 'recent');   // 沒選欄就維持「最近的在前」
  const diff = state.col === 'recent' ? all : sortRows(all, state, { week: (r) => r.date, date: (r) => r.date, period: (r) => r.period, subject: (r) => r.subject, student: (r) => Number(r.seat) || 999 });
  const head = (col, label, cls) => sortHead(app.ui, 'diffSort', col, label, cls);
  const size = Number(app.data.settings.listSize) || 50;
  const showAll = app.ui.diffAll || diff.length <= size;
  return html`<section class="card" id="roll-diff">
    <div class="card-head"><h2>和學務處底稿的差異</h2><span class="small muted">${diff.length ? `共 ${diff.length} 格，最近的在前` : '目前沒有差異：補登的內容都和底稿一致，或還沒有補登'}</span></div>
    ${diff.length ? html`${sortPick(app.ui, 'diffSort', [['date', '日期'], ['subject', '科目'], ['student', '學生']])}<div class="scroll"><table class="t stack" data-freeze="2">
      <thead><tr>${head('week', '週次', 'num')}${head('date', '日期')}${head('period', '節次')}${head('subject', '科目')}${head('student', '學生')}<th>學務處底稿</th><th>補登後</th><th>原因</th><th>補登時間</th><th>操作</th></tr></thead>
      <tbody>${diff.map((r, i) => html`<tr class="${!showAll && i >= size ? 'att-more' : ''}">
        <td class="num" data-label="週次">${weekNo(app.data, r.date)}</td><td class="td-head">${fmtDate(r.date)}</td><td>第 ${r.period} 節</td><td>${r.subject}</td><td class="strong">${r.seat} ${r.name}</td>
        <td data-label="底稿">${r.was ? html`<span class="chip c-${codeClass(r.was)}">${codeLabel(r.was)}</span>` : html`<span class="muted">無記錄</span>`}</td>
        <td data-label="補登後"><span class="chip c-${codeClass(r.now)}">${codeLabel(r.now)}</span></td>
        <td data-label="原因">${r.reason ?? ''}</td><td class="small muted">${stamp(r.at)}</td>
        <td class="td-end"><button class="btn sm" data-action="roll-revert" data-sid="${r.studentId}" data-date="${r.date}" data-period="${r.period}">還原</button></td></tr>`)}</tbody></table></div>
      ${showAll ? '' : html`<p class="small muted no-print">⋯ 另外 ${diff.length - size} 格　<button type="button" class="btn ghost sm" data-action="ui-toggle" data-key="diffAll">全部顯示</button></p>`}` : ''}
    <p class="small muted">補登已計入各科判定與缺曠儀表板；學生頁「缺曠檢核」也已併入補登（明細標「補登」）。資料只存在這台電腦的資料夾或存檔，不會上傳。共 ${nEvents} 筆補登紀錄（含已還原者），可用「復原」一次退一批。</p>
  </section>`;
}

function stamp(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}


/** 「科目・教師」；沒有教師資料只寫科目 */
const subjectTeacher = (slot) => [slot?.subject, slot?.teacher].filter(Boolean).join('・');

/** 就地類別選單：貼在被點的格子旁（座標相對 .roll-main），一次點選就套用、選單關閉 */
function rollMenu(menu, wk, overlay, base) {
  const first = menu.cells[0];
  const cur = first ? effectiveCode(overlay, base, cellKey(first.studentId, first.date, first.period)) : '';
  const n = menu.cells.length;
  return html`<div class="roll-menu" role="dialog" aria-label="選擇類別" style="left:${Math.round(menu.x)}px;top:${Math.round(menu.y)}px">
    <div class="rm-head small">${n > 1 ? `已選 ${n} 格` : `${fmtDate(first.date, false)} 第 ${first.period} 節 ${subjectTeacher(wk.slotAt(first.date, first.period))}`}<button class="rm-x" data-action="roll-menu-close" aria-label="關閉選單">✕</button></div>
    <div class="rm-grid">${BRUSHES.map((b, i) => html`<button class="bb c-${codeClass(b.code)}" data-action="roll-menu-pick" data-code="${b.code}" aria-pressed="${n === 1 && sameCode(cur, b.code)}"><b>${b.code}</b><span>${b.label}</span><kbd aria-hidden="true">${i + 1}</kbd></button>`)}</div>
  </div>`;
}
