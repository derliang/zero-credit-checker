// 扣除日期清單（使用者 2026-12-23；稿 docs/design/drafts/扣除日期清單-草稿.html）：
// 單科明細的算式與清單、第 3 步的全校版清單、新增／修改／刪除對話框、匯入預覽的「日期改了要不要帶過去」。
// 清單只有一份資料（app/calendar-list.js）；這裡只負責畫面。
import { computeClass, entryImpact, halfDayPeriods, judge, daySlots, dates, periodKey, creditRulesOf } from '../../src/index.js';
import { pickAll, pickToggle } from '../pickall.js';
import { isEnrolled } from '../../src/enrollment.js';
import { scopeOf } from '../../src/import/calendar.js';
import { CAL_RULES, calRulesOf } from '../../src/calendar-rules.js';
import { sortState, sortRows, sortHead, sortPick, mergesWeeks, weekBodies } from '../weektable.js';
import { monthFilter, pickedMonth } from './daygrid.js';
import { html, raw, esc, fmtDate, periodLabel, readableDates, icon, editBadge, modeLabel, officialOf, officialResult, remainingText } from '../ui.js';
import { allMarkTypes, canCompute, compute, engineInput, modeRulesOf, trackedClasses, countedPeriodsOf } from '../model.js';
import { gradeOfClass } from '../dashboard.js';
import { ALL_PERIODS, formEntry, quickPressed,
  listEntries, ceremonyEntries, entriesForClass, listTrash, appliesToGrade, byDate, checkValues, saveEntry,
  deductsActual, isPinned, categoryDeducts, ruleModeOf, planActualCarry, CEREMONY_NAMES, pickKey, takeKey, takenKeys,
} from '../calendar-list.js';
import { fixedMatchedKeys } from '../fixed.js';
import { MOVED_OUT_LABEL, movedNotes, periodsText, thirdText } from '../../src/wording.js';
import { typeCounts } from '../../src/constants.js';

const WD = ['一', '二', '三', '四', '五'];
const GRADE = { 1: '高一', 2: '高二', 3: '高三' };
const typeName = (types, t) => (t === 'makeup' ? '補課' : types[t] ?? t);
/** 對上固定行事表的項目標「固定行事」（設計稿說明 5） */
let fxKeys = new Set();
const fixedTag = (e) => (e.ref?.store === 'fixed' || fxKeys.has(`${e.source}|${e.date}`) ? html` <span class="tag fx">固定行事</span>` : '');
export const refKey = (r) => `${r.store}:${r.i ?? r.which}:${r.classId ?? ''}`;
const refAttrs = (r) => raw(`data-store="${esc(r.store)}" data-i="${esc(r.i ?? '')}" data-which="${esc(r.which ?? '')}" data-class="${esc(r.classId ?? '')}"`);
const scopeText = (e) => (e.classes ? e.classes.join('、') : e.grades ? e.grades.map((g) => GRADE[g]).join('、') : '全校');
/** 第 2 項：匯入的項目看不出年級（標題提到年級、部分學生，卻抓不到是哪幾年級）→ 標「年級待確認」 */
const PARTIAL_WORDS = /年級|部分|部份|特定|代表|選手|幹部|社員|參加(?:學生|同學)|指定(?:學生|班級)/;
export function gradeUnsure(e) {
  if (e.auto || e.grades || e.classes || !String(e.source ?? '').startsWith('ics:') || e.edited) return false;
  const label = String(e.label ?? '');
  return PARTIAL_WORDS.test(label) && !scopeOf(label).high;
}

const dateText = (e) => `${fmtDate(e.date)}${e.endDate && e.endDate !== e.date ? `～${fmtDate(e.endDate)}` : ''}`;
function entryPeriods(data, e) {
  return periodText(e.periods);
}
function periodText(periods) {
  if (!periods) return '整天';
  const run = periods.length > 2 && periods.at(-1) - periods[0] === periods.length - 1;
  return run ? `第 ${periods[0]}～${periods.at(-1)} 節` : `第 ${periods.join('、')} 節`;
}
function sourceText(e) {
  if (e.ref?.store === 'fixed') return '固定行事表（手動填）';
  if (e.auto) return e.type === 'opening' ? '自動：開學日' : '自動：休業式日期';
  if (e.took) return '手動改';
  if (e.source.startsWith('manual:')) return '手動';
  if (e.source.startsWith('ics:')) return e.edited ? '行事曆（已修改／採用）' : '行事曆';
  return e.source;
}
// 固定行事表產生的項目（store fixed）到固定行事表改，不在這裡切上不上課
const switchable = (e) => !e.pending && e.type !== 'makeup' && e.ref?.store !== 'fixed';
/** 會扣節數、要顯示扣了幾節的項目：可以切換的，加上固定行事表的（扣節數照顯示，只是到固定行事表改；Issue #209） */
const counts = (e) => !e.pending && e.type !== 'makeup';
/** 類別色帶（Issue #205）：放假與停課、考試、學校活動與典禮、補課各一種；狀態色（待確認）優先 */
export function categoryOf(type) {
  if (type === 'holiday' || type === 'typhoon') return 'holiday';
  if (type === 'exam' || type === 'mock') return 'exam';
  if (type === 'makeup') return 'makeup';
  return 'event';
}
const realClass = (app, cls) => app.data.classes.find((c) => c.id === cls?.id) ?? null;

/** 這天算不算上課：兩邊都寫白話（DESIGN.md §4〈元件標準〉） */
function switchButton(data, e) {
  if (e.ref?.store === 'fixed' && counts(e)) return html`<span class="small">不上課・依固定行事表</span>`;
  if (!switchable(e)) return html`<span class="muted">—</span>`;
  const off = deductsActual(data, e);
  const btn = (v, label, on) => html`<button type="button" data-action="ded-set" data-v="${v}" aria-pressed="${on}" ${refAttrs(e.ref)}>${label}</button>`;
  return html`<span class="seg sm deduct-seg" role="group" aria-label="${dateText(e)} ${e.label}：這天上不上課">${btn('off', '不上課', off)}${btn('on', '照常上課', !off)}</span>`;
}

/** 逐筆清單的「狀態」只顯示、不切換：要改就按「修改」 */
function statusText(data, e) {
  if (e.ref?.store === 'fixed' || !switchable(e)) return switchButton(data, e);
  return html`${deductsActual(data, e) ? '不上課' : '照常上課'}${isPinned(data, e) ? html` <span class="tag own">單筆指定</span>` : ''}`;
}
/** 逐筆清單每列只有一顆「修改」（使用者 2027-01-01）；採用、改回、刪除、上不上課都在打開的畫面裡 */
function editOnly(e) {
  const fixed = e.ref?.store === 'fixed';
  return html`<div class="actions">${fixed
    ? html`<button class="btn sm" data-action="fx-date" data-id="${e.fixedItem}" title="到固定行事表改">${icon('edit', 16)}修改</button>`
    : html`<button class="btn sm" data-action="cal-edit" ${refAttrs(e.ref)}>${icon('edit', 16)}修改</button>`}</div>`;
}

/** 「每天一列」等其他清單的操作 */
function actions(e) {
  if (e.ref?.store === 'fixed') return html`<div class="actions"><button class="btn sm" data-action="fx-date" data-id="${e.fixedItem}">${icon('edit', 16)}到固定行事表改</button></div>`;
  return html`<div class="actions">
    ${e.pending ? html`<button class="btn sm" data-action="cal-adopt" ${refAttrs(e.ref)}>採用</button>` : ''}
    ${e.took ? html`<button class="btn sm" data-action="cal-untake" ${refAttrs(e.ref)}>改回照常上課</button>` : ''}
    <button class="btn sm" data-action="cal-edit" ${refAttrs(e.ref)}>${icon('edit', 16)}修改</button>
    <button class="btn sm row-del" data-action="cal-del" ${refAttrs(e.ref)}>${icon('trash', 16)}${e.auto ? '停用' : '刪除'}</button>
  </div>`;
}

/** 整天的考試：可以一次改成只扣考試節次（預設不改，按了才改） */
/** 考試的三種扣法（使用者 2026-12-28）：說明與按鈕共用 */
export const EXAM_CASES = Object.freeze([
  ['whole', '整天考', '整天不上課'],
  ['stay', '半天考，考完照常上課', '只有考試節次不上課'],
  ['leave', '半天考，考完就放學', '考試節次和之後的節次都不上課'],
]);
/** 判讀規則「活動照常上課」收掉的行事（at＝在 cal.ruled 的位置）。已經自己列為不上課的、固定行事表已經管的不再列 */
function activityRuled(data) {
  const taken = takenKeys(data);
  const off = new Set(data.school?.fixedMarks?.off ?? []);
  return (data.school?.calendar?.ruled ?? []).map((r, at) => ({ ...r, at }))
    .filter((r) => r.rule === 'activity' && r.mark && !taken.has(takeKey(r.mark)) && !off.has(`${r.mark.source}|${r.mark.date}`));
}

/**
 * 行事曆判讀規則套用的結果（清單第 17 項，使用者 2026-12-28）：每條規則整理了哪些項目、扣哪些年級哪些節，
 * 可展開逐筆核對。規則在「設定」逐條開關；關掉的規則不列，那些項目回到清單或待確認。
 */
export function ruleSummary(data) {
  const cal = data.school.calendar ?? {};
  const rules = calRulesOf(data.settings);
  const marks = [...(cal.dayMarks ?? []), ...(cal.periodMarks ?? [])];
  const imported = (m) => String(m.source ?? '').startsWith('ics:') || String(m.source ?? '').startsWith('rule:');
  const grade = (m) => (m.classes?.length ? m.classes.join('、') : m.grades?.length ? m.grades.map((g) => GRADE[g]).join('、') : '全校');
  const whole = `整天（${periodsText(countedPeriodsOf(data.settings))}）`;
  const what = (m) => (m.periods?.length ? periodText(m.periods) : whole);
  const end = data.semester?.endDate;
  const out = [];
  if (rules.activity) {
    const list = activityRuled(data).map((r) => ({ label: r.mark.label, when: dateText(r.mark), who: grade(r.mark), what: '照常上課', at: r.at }));
    out.push({ key: 'activity', list });
  }
  if (rules.examWholeDay) {
    const list = marks.filter((m) => (m.type ?? m.kind) === 'exam' && imported(m) && !m.periods?.length).map((m) => ({ label: m.label, when: dateText(m), who: grade(m), what: what(m) }));
    out.push({ key: 'examWholeDay', list });
  }
  if (rules.finalDismiss) {
    const list = marks.filter((m) => m.ruleOf === 'finalDismiss').map((m) => ({ label: m.label, when: dateText(m), who: grade(m), what: what(m) }));
    out.push({ key: 'finalDismiss', list });
  }
  const label = Object.fromEntries(CAL_RULES.map((r) => [r.key, r.label]));
  return out.map((g) => ({ ...g, label: label[g.key] }));
}

/**
 * 判讀結果卡預設攤開的重點（設計稿 P05）：最容易扣錯的兩天直接寫出各年級怎麼扣——
 * 學期最後一場期末考的最後一天（有考的年級整天、沒考的只扣下午）與休業式（全校下午不列入）。
 * 年級與節次從行事曆標記算出來，不寫死哪一天、哪個年級。
 */
export function ruleHighlights(data) {
  const cal = data.school.calendar ?? {};
  const rules = calRulesOf(data.settings);
  const days = [...(cal.dayMarks ?? [])];
  const out = [];
  const covers = (m, d) => m.date <= d && d <= (m.endDate ?? m.date);
  const inGrade = (m, g) => !m.classes?.length && (!m.grades?.length || m.grades.map(Number).includes(g));
  for (const fm of (cal.periodMarks ?? []).filter((m) => m.ruleOf === 'finalDismiss' || String(m.source ?? '').startsWith('rule:finalDismiss:'))) {
    const d = fm.date;
    const per = [1, 2, 3].map((g) => {
      const whole = days.some((m) => (m.type ?? m.kind) === 'exam' && covers(m, d) && inGrade(m, g));
      const part = !whole && inGrade(fm, g) ? periodText(fm.periods) : '';
      return { g, text: whole ? `整天（${periodsText(countedPeriodsOf(data.settings))}）` : part };
    }).filter((x) => x.text);
    const groups = [];
    for (const x of per) { const hit = groups.find((y) => y.text === x.text); if (hit) hit.grades.push(x.g); else groups.push({ text: x.text, grades: [x.g] }); }
    const name = String(fm.label ?? '').replace(/最後一天.*$/, '');
    out.push({ title: `${name || '期末考'}最後一天`, when: fmtDate(d), lines: groups.map((y) => `${y.grades.map((g) => GRADE[g]).join('、')} ${y.text}`).join('・') });
  }
  const end = data.semester?.endDate;
  const half = halfDayPeriods(data.settings.amLast);
  if (end && half.pm.length) out.push({ title: '休業式', when: fmtDate(end), lines: `上午照常上課，下午${periodText(half.pm)}不列入` });
  return out;
}

function ruleBanner(app) {
  const groups = ruleSummary(app.data);
  const n = groups.reduce((t, g) => t + g.list.length, 0);
  if (!n) return '';
  const tops = ruleHighlights(app.data);
  const rules = calRulesOf(app.data.settings);
  // 設計稿 P05：預設攤開；使用者收起後記住（ruleInfoClosed）
  return html`<details class="card exam-info rule-info no-print" ${app.ui.ruleInfoClosed ? '' : raw('open')}>
    <summary data-action="ui-toggle" data-key="ruleInfoClosed"><span class="pill ok">✓ 已自動判讀</span> <b>依行事曆判讀規則整理 ${n} 筆</b><span class="small muted">　活動照常上課、考試只有有考的年級不上課</span></summary>
    <div class="rule-tops">${tops.map((x) => html`<div><b>${x.title}</b>　${x.when}</div><div>${x.lines}</div>`)}
      ${rules.activity ? html`<div class="muted">開學典禮、校慶等活動、模擬考照常上課。</div>` : ''}</div>
    <details class="rule-all"><summary class="small">看全部 ${n} 筆依哪條規則、哪些年級哪些節不上課</summary>
      <p class="small muted">規則可以在「設定」的「行事曆判讀規則」逐條關掉，關掉的那條回到逐筆確認。<a href="#/settings?tab=rules">改規則</a></p>
      ${groups.filter((g) => g.list.length).map((g) => html`<h3 class="rule-h">${g.label}<span class="small muted">　${g.list.length} 筆</span></h3>
        <ul class="exam-list">${g.list.map((x) => html`<li><span class="exam-what"><b>${x.label || '（沒有標題）'}</b><span class="small muted">${x.when}・${x.who}</span></span><span class="small">${x.what}</span>${g.key === 'activity' ? html`<button type="button" class="btn sm" data-action="cal-take" data-ruled="${x.at}">列為不上課節次</button>` : ''}</li>`)}</ul>`)}
    </details>
  </details>`;
}

/** 整天的考試：考完當天照常上課的話，那些節次要算（使用者 2026-12-26） */
const examHint = (e) => (e.type === 'exam' && !e.periods ? html`<div class="small muted">${e.ruleOf ? '依判讀規則「期中考、期末考整天不上課」：' : ''}有考的年級整天不上課。</div>` : e.ruleOf === 'finalDismiss' ? html`<div class="small muted">依判讀規則：那天全校中午放學，沒考的年級下午不上課。</div>` : '');

function trashBlock(app) {
  const list = listTrash(app.data);
  if (!list.length) return '';
  const types = allMarkTypes(app.data);
  return html`<details class="ded-trash no-print" ${app.ui.dedTrash ? raw('open') : ''}>
    <summary data-action="ded-trash">已刪除 ${list.length} 筆，可以復原 ▸</summary>
    <ul>${list.map((t) => html`<li><span>${dateText(t)}・${t.label || typeName(types, t.type)}（${typeName(types, t.type)}・${periodText(t.periods)}・${scopeText(t)}）<span class="small muted">　${fmtDate(t.deletedAt, false)} 刪除</span></span>
      <button type="button" class="btn sm" data-action="ded-restore" data-index="${t.index}">復原</button></li>`)}</ul>
  </details>`;
}

/** 學期週曆點一天後列出的項目：上不上課、修改、刪除和逐筆清單是同一套按鈕 */
export function dayEntryList(data, items) {
  const types = allMarkTypes(data);
  return html`<ul class="plain-list wk-items">${items.map((e) => html`<li>
    <span class="wk-what"><b>${e.label || typeName(types, e.type)}</b> <span class="small muted">${typeName(types, e.type)}・${periodText(e.periods)}・${scopeText(e)}</span>${e.pending ? html` <span class="small t-warn">! 待確認：${e.reason}</span>` : ''}</span>
    ${switchButton(data, e)} ${actions(e)}</li>`)}</ul>`;
}

// ---------- 單科明細 ----------

/** 算式＋扣除清單兩張卡 */
export function subjectDeductions(app, cls, result, studentId, subject) {
  const data = app.data;
  const s = result.subjects.find((x) => x.subject === subject);
  const st = result.students.find((x) => x.student.id === studentId);
  const sr = st.subjects.find((x) => x.subject === subject);
  const variant = app.ui.variant;
  const mode = ruleModeOf(data);
  const r = sr.modes[mode][variant];
  const rules = modeRulesOf(data);
  const types = allMarkTypes(data);
  const held = !!sr.hold?.length;
  const real = realClass(app, cls);
  const entries = real ? entriesForClass(data, real) : [];
  const impacts = new Map(entries.map((e) => [e, entryImpact(s, e, rules, mode)]));

  // 這一科被扣掉的節次裡，學生缺課的；以及「清單全部都扣」時會是多少
  const byId = new Map(st.absences.map((a) => [a.id, a]));
  const used = new Set(r.absenceIds.map((id) => `${byId.get(id)?.date}#${byId.get(id)?.period}`));
  const freed = s.sessions.filter((x) => x.inMode[mode] && x.deductions.length && isEnrolled(st.student, x.date));
  const fullTotal = r.total - freed.length;
  const fullNum = r.numerator - freed.filter((x) => used.has(`${x.date}#${x.period}`)).length;
  const kept = entries.filter((e) => !deductsActual(data, e) && impacts.get(e).sessions.length).length;
  const fullReached = judge(fullNum, fullTotal).reached;

  const makeup = s.basis === 'credits' ? (s.added?.[mode] ?? 0) : 0;
  const removed = sr.removed?.[mode] ?? 0;   // 轉入前、休學期間
  const out = s.movedOut?.length ?? 0;   // 調到第 8 節等不計節次
  const base = r.total + s.deducted[mode] - makeup + removed + out;
  const baseText = s.basis === 'credits' ? (!s.creditFormula || s.creditFormula.includes('完整週') ? `${base} 節` : s.creditFormula.replace(/＝\d+$/, '').replace('學分×', ' 學分 × ').replace(/週.*$/, ' 週')) : `課表逐節 ${base} 節`;
  // 勾選的類別都列出（0 節也列）
  const byType = typeCounts(rules[mode], s.deductedByType?.[mode]).map(([k, n]) => `${types[k] ?? k} ${n}`).join('＋') || '沒有不上課的節次';
  const verdict = held ? html`<span class="pill danger">✕ 暫停判定</span>`
    : r.level === 'no_sessions' ? html`<span class="badge v-none">無法判定</span>`
      : html`<span class="badge ${r.reached ? 'v-all' : r.level === 'near' ? 'v-near' : r.level === 'remind' ? 'v-remind' : 'v-safe'}">${r.reached ? '✕ 已達 1/3' : r.level === 'near' ? '! 預警' : r.level === 'remind' ? '△ 提醒' : '未達'}</span>`;

  const formula = html`<section class="card ded-formula" id="ded">
    <div class="card-head"><h2>「${modeLabel(mode)}」的應出席節數怎麼算</h2>${officialOf(data) === mode || held ? verdict : html`<span class="pill info">參考試算，非正式判定</span>`}</div>
    ${officialOf(data) === mode ? '' : html`<div class="note info">● 本校正式判定依「${modeLabel(officialOf(data))}」，不依下列行事曆類別扣節；下面清單的「不上課／照常上課」不影響正式判定。</div>`}
    <p class="ded-eq"><b>${baseText}</b>${out ? html` − <b>${out}</b> <span class="muted">${MOVED_OUT_LABEL}</span>` : ''} − <b>${s.deducted[mode]}</b> <span class="muted">不上課節數</span>${makeup ? html` ＋ <b>${makeup}</b> <span class="muted">週末補課</span>` : ''}${removed ? html` − <b>${removed}</b> <span class="muted">轉入前／休學期間</span>` : ''} ＝ <b>${r.total}</b> <span class="muted">${modeLabel(mode)}應出席節數</span><span class="small">（不上課 ${s.deducted[mode]} 節 ＝ ${byType}）</span></p>
    ${out || s.movedIn?.length ? html`<p class="small">${movedNotes(s, () => true, (d) => fmtDate(d, false)).join('；')}</p>` : ''}
    ${r.level === 'no_sessions' ? '' : html`<p class="ded-eq">${thirdText(r.numerator, r.total, held ? null : r.reached)}</p>`}
    ${held ? html`<p class="small">這一科暫停判定，上面的數字只供核對。</p>`
      : r.level === 'no_sessions' || r.reached ? '' : html`<p class="small">${remainingText(r.remaining)}。</p>`}
    ${kept ? html`<div class="note info">● 有 ${kept} 筆行事照常上課。現在：應出席節數 ${r.total}、缺課 ${r.numerator}。假如這 ${kept} 筆也不列入教學節數，會是應出席節數 ${fullTotal}、缺課 ${fullNum}${held ? '' : fullReached !== r.reached ? `，判定也會從「${r.reached ? '已達 1/3' : '未達'}」變成「${fullReached ? '已達 1/3' : '未達'}」` : '，判定相同'}。</div>` : ''}
  </section>`;

  const shown = entries.filter((e) => app.ui.dedZero || impacts.get(e).sessions.length || e.actual != null);
  const zero = entries.length - entries.filter((e) => impacts.get(e).sessions.length || e.actual != null).length;
  const list = html`<section class="card sticky-list">
    <div class="card-head"><h2>不上課的節次</h2><a class="btn no-print" href="#/calendar">到行事曆修改 ›</a></div>
    <p class="small muted">這裡只顯示，改不到任何設定。清單是全校共用的一份，要改到第 3 步「學期與行事曆」（單筆）或「設定」（整類）。「本科不上課」是依「${modeLabel(mode)}」算的。</p>
    ${shown.length ? html`<div class="scroll"><table class="t stack ded-list">
      <thead><tr><th class="num">週次</th><th>日期</th><th>節次</th><th>事由</th><th>類別</th><th>本科不上課（${modeLabel(mode)}）</th><th>狀態</th></tr></thead>
      ${weekBodies(data, shown, { date: (e) => e.date, row: (e) => {
        const p = impacts.get(e);
        const on = deductsActual(data, e);
        const which = p.sessions.slice(0, 6).map((x) => `${fmtDate(x.date, false)} ${periodLabel(x.period)}`).join('、');
        const absent = p.free.filter((x) => st.absences.some((a) => a.status === 'counted' && a.date === x.date && a.period === x.period)).length;
        return { cells: html`
          <td class="td-head nw">${dateText(e)}</td>
          <td data-label="節次">${entryPeriods(data, e)}${e.dismiss ? '，考完放學' : ''}</td>
          <td class="td-full l">${e.label}${scopeText(e) !== '全校' ? html` <span class="tag">${scopeText(e)}</span>` : ''} <span class="small muted">${sourceText(e)}</span>${switchable(e) && isPinned(data, e) ? html` <span class="tag own">單筆指定</span>` : ''}</td>
          <td class="nw" data-label="類別">${typeName(types, e.type)}</td>
          <td class="td-full l" data-label="本科不上課"><b>${p.deducted.length} 節</b> <span class="small muted">${p.sessions.length ? `${which}${p.sessions.length > 6 ? ` 等 ${p.sessions.length} 節` : ''}` : '本科沒課'}</span>
            ${on && p.covered.length ? html`<div class="small">${p.covered.length} 節另一筆已算不上課</div>` : ''}
            ${!on && p.covered.length ? html`<div class="small">另一筆仍有 ${p.covered.length} 節不上課</div>` : ''}
            ${absent ? html`<div class="small ded-absent">! 這幾節有 ${absent} 節缺課，現在計入</div>` : ''}</td>
          <td data-label="狀態">${switchable(e) ? (on ? '不上課' : '照常上課') : '—'}</td>` };
      } })}</table></div>` : html`<div class="empty-state">本科沒有不上課的節次。</div>`}
    <p class="strong">不上課合計 ${s.deducted[mode]} 節</p>
    ${zero ? html`<p class="no-print"><button type="button" class="link" data-action="ded-zero">${app.ui.dedZero ? '收起' : '顯示'}本科沒課的 ${zero} 筆</button></p>` : ''}
  </section>`;
  return html`${formula}${list}`;
}

// ---------- 第 3 步：全校清單 ----------

/** 清單上的全部項目（含自動的始業式、休業式） */
export const schoolEntries = (data) => [...listEntries(data), ...ceremonyEntries(data)].sort(byDate);

/** 清單上可以切扣不扣的項目（檢核結果、計算設定的筆數用） */
export const countedEntries = (data) => schoolEntries(data).filter(switchable);
export const pinnedCount = (data) => countedEntries(data).filter((e) => isPinned(data, e)).length;

/** 全校／年級範圍：每一筆行事曆在各年級的班級共扣幾節（各科合計）。回傳 refKey → html */
function crossImpact(app, classes) {
  const data = app.data;
  const rules = modeRulesOf(data);
  const mode = ruleModeOf(data);
  const per = new Map();   // refKey → Map(grade → number[])
  for (const c of classes) {
    if (!canCompute(data, c)) continue;
    const result = compute(data, c, app.rev);
    if (!result || result.error) continue;
    const g = gradeOfClass(data, c) || 0;
    for (const e of entriesForClass(data, c)) {
      const n = result.subjects.reduce((a, s) => a + entryImpact(s, e, rules, mode).deducted.length, 0);
      const k = refKey(e.ref);
      if (!per.has(k)) per.set(k, new Map());
      const m = per.get(k);
      if (!m.has(g)) m.set(g, []);
      m.get(g).push(n);
    }
  }
  const out = new Map();
  for (const [k, m] of per) {
    const parts = [...m].sort((a, b) => a[0] - b[0]).map(([g, ns]) => {
      const lo = Math.min(...ns); const hi = Math.max(...ns);
      return `${GRADE[g] ?? '其他'} ${lo === hi ? lo : `${lo}～${hi}`} 節`;
    });
    out.set(k, html`<span class="small">${parts.join('・')}</span>`);
  }
  return out;
}

/** 一個班在一筆行事曆項目上：哪些節扣掉、哪些節不計與原因（#207，只在展開時算） */
export function entryBreakdown(data, cls, result, e) {
  const hit = new Map();   // 日期#節次 → 扣在哪一筆
  for (const s of result.subjects) {
    const p = entryImpact(s, e, modeRulesOf(data), ruleModeOf(data));
    for (const kind of ['deducted', 'covered', 'free']) for (const x of p[kind]) hit.set(`${x.date}#${x.period}`, kind);
  }
  const counted = new Set(countedPeriodsOf(data.settings).map(periodKey));
  const { keywords } = creditRulesOf(data.settings.creditRules);
  const why = (slot) => {
    if (!counted.has(slot.period)) return `第 ${slot.period} 節不列入計算`;
    if (cls.subjectSettings?.[slot.subject]?.credited === false) return '手動設為不算學分';
    const word = keywords.find((k) => slot.subject.includes(k));
    return word ? `課名含「${word}」` : '這節不在應出席節數裡';
  };
  const periods = e.periods?.length ? new Set(e.periods.map(periodKey)) : null;
  const deducted = [];
  const skipped = [];
  for (const date of dates.eachDay(e.date, e.endDate ?? e.date)) {
    for (const slot of daySlots(result.schedule, date)) {
      if (periods && !periods.has(slot.period)) continue;
      const kind = hit.get(`${date}#${slot.period}`);
      const row = { date, period: slot.period, subject: slot.subject };
      if (kind === 'deducted') deducted.push(row);
      else skipped.push({ ...row, why: kind === 'covered' ? '另一筆已扣' : kind === 'free' ? '照常上課' : why(slot) });
    }
  }
  return { deducted, skipped };
}

function breakdownRow(app, classes, e) {
  const data = app.data;
  const list = classes.flatMap((c) => {
    if (!canCompute(data, c) || !entriesForClass(data, c).some((x) => refKey(x.ref) === refKey(e.ref))) return [];
    const result = compute(data, c, app.rev);
    return !result || result.error ? [] : [{ c, ...entryBreakdown(data, c, result, e) }];
  });
  // 一天一行；跨多天才寫日期
  const lines = (rows, text) => {
    if (!rows.length) return html`<span class="muted">—</span>`;
    const days = new Map();
    for (const r of rows) { if (!days.has(r.date)) days.set(r.date, []); days.get(r.date).push(r); }
    return [...days].map(([d, xs]) => html`<div>${e.endDate && e.endDate !== e.date ? `${fmtDate(d, false)} ` : ''}${xs.map(text).join('、')}</div>`);
  };
  return html`<tr class="ded-detail"><td class="td-full l" colspan="8"><div class="ded-detail-in">
    <p class="small">不算學分的課（彈性、自治活動、社團等）和不列入計算的節次，本來就不在應出席節數裡，所以不扣。<a class="link no-print" href="#/settings?tab=rules#credit-rules">改不計學分關鍵字 ›</a></p>
    ${list.length ? list.map((x) => html`<details class="ded-class" ${list.length === 1 ? raw('open') : ''}><summary><b>${x.c.name}</b>　扣 ${x.deducted.length} 節・不計 ${x.skipped.length} 節</summary>
      <dl class="ded-class-body"><dt>扣掉的節次</dt><dd>${lines(x.deducted, (r) => `第${r.period}節 ${r.subject}`)}</dd>
      <dt>不計的節次（原因）</dt><dd>${lines(x.skipped, (r) => `第${r.period}節 ${r.subject}（${r.why}）`)}</dd></dl></details>`)
      : html`<p class="small muted">沒有班級適用這一筆。</p>`}
  </div></td></tr>`;
}

export function schoolDeductions(app, cls, scoped = {}, { hidden = false } = {}) {
  if (scoped.cross) cls = null;   // 第 8 項：全校／年級時顯示全部項目，不篩班
  const data = app.data;
  const types = allMarkTypes(data);
  // 標題寫「不上課的節次（不算進應出席節數）」：表裡只放至少有一個年級真的扣節數的項目（使用者 2026-12-28 核准）。
  // 每個年級都照常上課的行事（模擬考、活動、開學典禮…）移到表下方預設收合的區塊，要核對再點開。
  fxKeys = fixedMatchedKeys(data);
  const everything = schoolEntries(data);
  const regular = (e) => switchable(e) && !e.noClass && !deductsActual(data, e);
  const all = everything.filter((e) => !regular(e));
  const normalAll = everything.filter(regular);
  // 頁首「目前查看」選了某年級：年級就跟著頁首（範圍只在頁首選；Issue #204），頁面裡的年級選單不出現
  const headGrade = app.ui.cross && app.ui.range?.grade != null && [1, 2, 3].includes(Number(app.ui.range.grade)) ? Number(app.ui.range.grade) : 0;
  const g = headGrade || Number(app.ui.calGrade) || 0;
  const t = app.ui.calType || '';
  // 第 2 項：頁首選一班時只列適用這班的項目（可以展開看其他）
  const real0 = realClass(app, cls);
  const mineAll = new Set(real0 ? entriesForClass(data, real0).map((e) => refKey(e.ref)) : []);
  const applies = (e) => !real0 || !switchable(e) || e.type === 'makeup' ? true : mineAll.has(refKey(e.ref));
  const hiddenOther = real0 && !app.ui.calShowAll ? all.filter((e) => !applies(e)).length : 0;
  const rows = all.filter((e) => (!g || appliesToGrade(data, e, g)) && (!t || (t === 'pending' ? e.pending : e.type === t)) && (!hiddenOther || applies(e)));
  const waiting = all.filter((e) => e.pending).length;
  const taken = takenKeys(data);
  const normal = normalAll.filter((e) => !taken.has(takeKey(e)) && (!g || appliesToGrade(data, e, g)) && (!real0 || app.ui.calShowAll || applies(e)));
  // 判讀規則「活動照常上課」收掉的行事也列進來核對（它們不在扣除清單裡，沒有修改按鈕）
  const ruledActs = calRulesOf(data.settings).activity ? activityRuled(data).filter((r) => !g || !r.mark.grades?.length || r.mark.grades.map(Number).includes(g)) : [];
  const normalN = normal.length + ruledActs.length;
  const usedTypes = [...new Set(all.map((e) => e.type))];
  // 每一筆影響幾班
  const classCount = new Map();
  // 只看某一年級時，班數、扣節數、節次明細都只算那個年級（Issue #204）
  const inGrade = (c) => !g || gradeOfClass(data, c) === g;
  for (const c of data.classes.filter(inGrade)) for (const e of entriesForClass(data, c)) classCount.set(refKey(e.ref), (classCount.get(refKey(e.ref)) ?? 0) + 1);
  const affects = (e) => (switchable(e) ? html` <span class="small muted nw">影響 ${classCount.get(refKey(e.ref)) ?? 0} 班</span>` : '');
  const view = app.ui.calView ?? 'list';
  // 只看一個年級時沒有「並排」可言：同一種呈現改叫「每天一列」（使用者 2026-12-28 審稿：按鈕語意要跟範圍一致）
  const opt = (v, label, cur) => html`<option value="${v}" ${String(cur) === String(v) ? raw('selected') : ''}>${label}</option>`;
  // 所選班級每一筆扣幾節（依科目）
  const real = realClass(app, cls);
  const result = real ? compute(data, real, app.rev) : null;
  const ok = result && !result.error;
  const mine = new Set(real ? entriesForClass(data, real).map((e) => refKey(e.ref)) : []);
  const perSubject = (e) => result.subjects.map((s) => [s.subject, entryImpact(s, e, modeRulesOf(data), ruleModeOf(data)).deducted.length]).filter(([, n]) => n);
  // 全校／年級：每一筆依年級寫出各班共扣幾節（同年級節數不同時寫範圍，單班調整過的也看得出來），不拿一班代表全校
  const crossMembers = (scoped.members?.length ? scoped.members : trackedClasses(data)).filter(inGrade);
  const crossCells = !real ? crossImpact(app, crossMembers) : null;
  // 只看某一年級、而那個年級沒有任何檢核班級時：扣節欄沒有東西可算，要講明白
  const noGradeClass = !real && g > 0 && !crossMembers.length;
  const opened = (e) => app.ui.dedOpen === refKey(e.ref);
  const openButton = (e) => html` <button type="button" class="link no-print" data-action="ded-open" data-key="${refKey(e.ref)}" aria-expanded="${opened(e)}">${opened(e) ? '收起節次 ▴' : '看哪些節 ▾'}</button>`;
  const classCell = (e) => {
    const whole = entryPeriods(data, e) === '整天';
    if (crossCells) {
      if (!counts(e) || noGradeClass) return html`<span class="muted">—</span>`;
      const cell = crossCells.get(refKey(e.ref));
      return cell ? html`${whole ? html`<span class="small">整天＝當天全部：</span>` : ''}${cell}${openButton(e)}` : html`<span class="muted">不適用</span>`;
    }
    if (!counts(e) || !ok) return html`<span class="muted">—</span>`;
    if (!mine.has(refKey(e.ref))) return html`<span class="muted">不適用</span>`;
    const by = perSubject(e);
    if (!by.length) return html`0 節${openButton(e)}`;
    return html`<span class="ded-by">${whole ? '整天＝' : ''}${by.reduce((a, x) => a + x[1], 0)} 節</span><div class="small muted">${by.map(([s, n]) => `${s} ${n}`).join('、')}</div>${openButton(e)}`;
  };
  const picked = new Set(app.ui.calPicked ?? []);
  const pickable = rows.filter((e) => e.ref?.store !== 'fixed');
  const chosen = pickable.filter((e) => picked.has(pickKey(e)));
  const pickedN = chosen.length;
  const waitingN = chosen.filter((e) => e.pending).length;
  const switchN = chosen.filter(switchable).length;
  const batchBar = pickable.length ? html`<div class="toolbar no-print cal-batch ${pickedN ? 'batch-bar' : ''}" role="group" aria-label="批次處理">
      ${pickable.length > 1 ? pickToggle('cal-pick-all', pickedN, pickable.length, { unit: '筆', what: '清單裡的行事曆', lead: '勾選' }) : html`<span class="strong">已勾 ${pickedN} 筆</span>`}
      <label class="field">依類型勾選<select data-action="cal-pick-type">${opt('', '選一類…', '')}${[...new Set(pickable.map((e) => e.type))].map((k) => opt(k, typeName(types, k), ''))}</select></label>
      ${waitingN ? html`<button class="btn sm primary" data-action="cal-batch-adopt">採用勾選的 ${waitingN} 筆</button>` : ''}
      ${switchN ? html`<button class="btn sm" data-action="cal-batch-set" data-value="1">${switchN} 筆設為不上課</button><button class="btn sm" data-action="cal-batch-set" data-value="">${switchN} 筆照常上課</button>` : ''}
      ${pickedN ? (app.ui.calGradeBulk ? html`<span class="cal-grade-bulk" role="group" aria-label="改適用年級"><label class="check"><input type="checkbox" name="bulk-grade" value="all">全校</label>${[1, 2, 3].map((n) => html`<label class="check"><input type="checkbox" name="bulk-grade" value="${n}">${GRADE[n]}</label>`)}<button class="btn sm primary" data-action="cal-batch-grade">改 ${pickedN} 筆的適用年級</button><button class="btn sm ghost" data-action="ui" data-key="calGradeBulk" data-value="">取消</button></span>` : html`<button class="btn sm" data-action="ui" data-key="calGradeBulk" data-value="1">${pickedN} 筆改適用年級…</button>`) : ''}
      ${pickedN ? html`<button class="btn sm row-del" data-action="cal-batch-del">${icon('trash', 16)}刪除勾選的 ${pickedN} 筆</button>` : ''}
    </div>` : '';
  const pickBox = (e) => (e.ref?.store !== 'fixed' ? html`<label class="check no-print"><input type="checkbox" data-action="cal-pick" data-key="${pickKey(e)}" aria-label="勾選 ${e.label}" ${picked.has(pickKey(e)) ? 'checked' : ''}></label> ` : '');
  return html`${ruleBanner(app)}<section class="card sticky-list${hidden ? ' screen-hidden' : ''}" id="ded-school">
    <div class="card-head"><h2>不上課的節次（不算進應出席節數）・${g ? GRADE[g] : '全校'}</h2><button class="btn" data-action="cal-new">＋ 新增行事曆項目</button></div>
    <p class="small muted">全校共用一份，依「適用」欄套到各班；改一筆會影響所有適用的班級（在課表頁對單一班級調整過的除外）。${ok ? `「扣掉幾節」欄是${real.name}那天扣掉的有學分課節數；要看別班，在頁首「目前查看」換班。` : crossCells ? '「各班扣掉幾節」依年級列出各班那天扣掉幾節有學分的課（第 8、9 節與沒有學分的課不算）；同年級各班不同時寫出範圍。整天的項目＝那班當天全部有學分的課。' : ''}</p>
    ${noGradeClass ? html`<div class="note info">這個年級沒有檢核班級，所以「各班扣掉幾節」欄沒有數字。</div>` : ''}
    ${waiting ? html`<div class="note warn">! ${waiting} 筆待確認，採用前不會計入：按「修改」→「儲存並採用」，或勾選後整批採用。</div>` : ''}
    <div class="toolbar">
      ${headGrade ? html`<span class="small">年級：${GRADE[headGrade]}（跟著頁首「目前查看」）</span>` : html`<label class="field">年級<select data-action="cal-filter" data-key="calGrade">${opt('', '全部', g || '')}${[1, 2, 3].map((n) => opt(n, GRADE[n], g))}</select></label>`}
      <label class="field">類別<select data-action="cal-filter" data-key="calType">${opt('', '全部', t)}${opt('pending', '只看待確認', t)}${usedTypes.map((k) => opt(k, typeName(types, k), t))}</select></label>
      <span class="seg" role="group" aria-label="呈現方式"><button type="button" class="btn sm" data-action="cal-view" data-value="grade" aria-pressed="${view === 'grade'}">${g ? '每天一列' : '年級並排'}</button><button type="button" class="btn sm" data-action="cal-view" data-value="list" aria-pressed="${view === 'list'}">逐筆清單</button></span>
      <span class="small muted">${g ? `${GRADE[g]}適用 ${rows.length} 筆（全校共 ${all.length} 筆）` : `顯示 ${rows.length}／${all.length} 筆`}</span>
    </div>
    ${hiddenOther ? html`<p class="small muted">只列適用 ${real0.name} 的項目；另有 ${hiddenOther} 筆不適用這班。<button type="button" class="link" data-action="ui-toggle" data-key="calShowAll">也顯示</button></p>`
      : real0 && app.ui.calShowAll ? html`<p class="small muted"><button type="button" class="link" data-action="ui-toggle" data-key="calShowAll">只列適用 ${real0.name} 的項目</button></p>` : ''}
    ${batchBar}
    ${view === 'grade' ? html`${monthFilter(rows, 'dedMonth', pickedMonth(rows, app.ui.dedMonth))}${gradeGrid(data, rows.filter((e) => e.date.startsWith(pickedMonth(rows, app.ui.dedMonth))), types, g)}` : listTable(rows)}
    ${rows.length ? '' : html`<div class="empty-state">${all.length ? '沒有符合篩選的項目。' : '還沒有任何項目。匯入行事曆檔，或按「新增行事曆」。'}</div>`}
    ${normalN ? html`<details class="cal-normal no-print" ${app.ui.calNormal ? raw('open') : ''}>
      <summary data-action="ui-toggle" data-key="calNormal">照常上課的行事（${normalN} 筆）</summary>
      <p class="small muted">這些行事當天每個年級都照常上課，所以不列在上面的表裡。其實有哪些年級、哪些節不上課的話，按「列為不上課節次」選年級與節次，存成手動設定（重新匯入行事曆不會蓋掉）。</p>
      ${normalTable()}
    </details>` : ''}
    ${trashBlock(app)}
  </section>`;
  /** 照常上課的行事：每一筆都能「列為不上課節次」（使用者 2026-12-28 通案：所有被判成照常上課的行事都適用） */
  function normalTable() {
    const why = (e) => (switchable(e) && isPinned(data, e) ? html`你單筆指定照常上課 <button type="button" class="link no-print" data-action="ded-follow" ${refAttrs(e.ref)}>改回依類別設定</button>` : `「${typeName(types, e.type)}」照常上課`);
    const grades = (m) => (m.grades?.length ? m.grades.map((n) => GRADE[n]).join('、') : m.classes?.length ? m.classes.join('、') : '全校');
    const row = (date, label, type, scope, reason, btn) => html`
      <td class="td-head nw">${date}</td><td class="td-full l">${label || '（沒有標題）'}</td><td class="nw" data-label="類別">${type}</td>
      <td data-label="適用">${scope}</td><td class="small muted" data-label="為什麼照常上課">${reason}</td><td class="td-full no-print">${btn}</td>`;
    const items = [
      ...normal.map((e) => ({ date: e.date, html: () => row(dateText(e), e.label, typeName(types, e.type), scopeText(e), why(e),
        html`<button class="btn sm" data-action="cal-take" ${refAttrs(e.ref)}>列為不上課節次</button>`) })),
      ...ruledActs.map((r) => ({ date: r.mark.date, html: () => row(dateText(r.mark), r.mark.label, typeName(types, r.mark.type ?? r.mark.kind), grades(r.mark), html`判讀規則「學校活動一律照常上課」 <a href="#/settings?tab=rules">改規則</a>`,
        html`<button class="btn sm" data-action="cal-take" data-ruled="${r.at}">列為不上課節次</button>`) })),
    ].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    return html`<div class="scroll"><table class="t cal-normal-list stack">
      <thead><tr><th class="num">週次</th><th>日期</th><th>事由</th><th>類別</th><th>適用</th><th>為什麼照常上課</th><th class="no-print">操作</th></tr></thead>
      ${weekBodies(data, items, { date: (x) => x.date, row: (x) => ({ cells: x.html() }) })}</table></div>`;
  }
  function listTable(all) {
    const month = pickedMonth(all, app.ui.dedMonth);
    const state = sortState(app.ui, 'dedSort');
    const list = sortRows(month ? all.filter((e) => e.date.startsWith(month)) : all, state, { week: (e) => e.date, date: (e) => e.date, label: (e) => e.label || typeName(types, e.type), type: (e) => typeName(types, e.type) });
    const head = (col, label, cls) => sortHead(app.ui, 'dedSort', col, label, cls);
    return html`${monthFilter(all, 'dedMonth', month)}${sortPick(app.ui, 'dedSort', [['date', '日期'], ['label', '事由'], ['type', '類別']])}<div class="scroll"><table class="t cal-list stack" data-freeze="2" data-freeze-right="1">
      <thead><tr>${head('week', '週次', 'num')}${head('date', '日期')}<th>節次</th>${head('label', '事由')}${head('type', '類別')}<th class="col-scope">適用</th><th>${ok ? `${real.name}扣掉節數` : crossCells ? '各班扣掉節數（有學分的課）' : '扣掉節數'}</th><th>狀態</th><th class="no-print">操作</th></tr></thead>
      ${weekBodies(data, list, { date: (e) => e.date, merge: mergesWeeks(state), row: (e) => ({
        attrs: html`class="${e.pending ? 'row-warn' : ''}"`,
        cells: html`
          <td class="td-head nw">${pickBox(e)}${dateText(e)}</td>
          <td data-label="節次">${entryPeriods(data, e)}${e.dismiss ? '，考完放學' : ''}</td>
          <td class="td-full l"><b>${e.label || typeName(types, e.type)}</b>${fixedTag(e)} <span class="small muted">${sourceText(e)}</span>${e.took ? html` <span class="pill info">● 你改的</span>` : ''}${e.pending ? html`<div class="t-warn small">! 待確認：${e.reason}</div>` : ''}${examHint(e)}</td>
          <td class="nw" data-label="類別">${typeName(types, e.type)}${e.type === 'makeup' && e.followWeekday ? `（上週${WD[e.followWeekday - 1]}的課）` : ''}</td>
          <td class="col-scope" data-label="適用">${gradeUnsure(e) ? html`<span class="t-warn">! 年級待確認</span>` : scopeText(e)}${affects(e)}</td>
          <td class="nw" data-label="扣掉節數">${classCell(e)}</td>
          <td data-label="狀態">${statusText(data, e)}</td>
          <td class="td-full no-print">${editOnly(e)}</td>`,
        after: [opened(e) && counts(e) ? breakdownRow(app, real ? [real] : crossMembers, e) : ''],
      }) })}</table></div>`;
  }
}

/**
 * 第 2 項：年級並排：每列一個日期，欄是高一／高二／高三，一眼看出哪個年級哪天少哪幾節。
 * 選了單一年級（only）就只畫那一欄（Issue #204）；各年級套到的項目完全相同的日子合併成一格「全校」（Issue #205）。
 */
function gradeGrid(data, rows, types, only = 0) {
  const grades = only ? [only] : [1, 2, 3];
  const byDay = new Map();
  for (const e of rows) { const k = `${e.date}|${e.endDate ?? ''}`; if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(e); }
  const item = (e, whole = false) => html`<button type="button" class="cal-chip editable cat-${categoryOf(e.type)}${e.pending ? ' pending' : ''}${switchable(e) && !deductsActual(data, e) ? ' off' : ''}" data-action="cal-edit" ${refAttrs(e.ref)} title="${e.label}・${typeName(types, e.type)}：點一下修改哪些年級、哪些節不上課">
    <span class="cat-tag">${typeName(types, e.type)}</span><span class="chip-main"><b>${e.label}</b>${fixedTag(e)}<span>${switchable(e) && !deductsActual(data, e) ? '照常上課' : `${entryPeriods(data, e)}不上課`}${e.dismiss ? '・考完放學' : ''}${e.pending ? '・待確認' : ''}${whole ? '・全校' : ''}</span>${e.classes ? html`<span>只有 ${e.classes.join('、')}</span>` : ''}</span>${editBadge()}</button>`;
  const unsure = rows.filter(gradeUnsure);
  const cellsOf = (list) => grades.map((n) => list.filter((e) => !gradeUnsure(e) && appliesToGrade(data, e, n)));
  const same = (cols) => cols.length > 1 && cols[0].length && cols.every((c) => c.length === cols[0].length && c.every((e, i) => e === cols[0][i]));
  return html`<div class="scroll"><table class="t cal-grid" data-freeze="2">
    <thead><tr><th class="num">週次</th><th>日期</th>${grades.map((n) => html`<th>${GRADE[n]}</th>`)}</tr></thead>
    ${weekBodies(data, [...byDay.values()], { date: (list) => list[0].date, row: (list) => {
      const cols = cellsOf(list);
      return { attrs: html`class="${list.some((e) => e.pending) ? 'row-warn' : ''}"`, cells: html`
      <th scope="row" class="nw">${dateText(list[0])}</th>
      ${same(cols) ? html`<td colspan="${grades.length}" class="cal-all">${cols[0].map((e) => item(e, true))}</td>`
        : cols.map((here) => html`<td>${here.length ? here.map((e) => item(e)) : html`<span class="muted">—</span>`}</td>`)}` };
    } })}</table></div>
    ${unsure.length ? html`<div class="note warn">! ${unsure.length} 筆看不出適用哪些年級，先當全校計算：${unsure.map((e) => html`<button type="button" class="scope-chip editable unsure" data-action="cal-edit" ${refAttrs(e.ref)} title="點一下修改適用哪些年級">${fmtDate(e.date)} ${e.label}${editBadge()}</button> `)}</div>` : ''}`;
}

// ---------- 對話框 ----------

/** 存檔前試算：這一班各科正式判定的應出席節數（單科明細再加這位學生的缺課與判定）會怎麼變 */
export function formPreview(app, cls, values, ref, student = null) {
  if (checkValues(values) || !cls || !canCompute(app.data, cls)) return '';
  const real = realClass(app, cls);
  if (!real) return '';
  const src = app.data;
  const calendar = structuredClone(src.school.calendar);
  const draft = {
    ...src, settings: structuredClone(src.settings), school: { ...src.school, calendar },
    classes: src.classes.map((c) => ({ ...c, dayMarks: [...(c.dayMarks ?? [])], periodMarks: [...(c.periodMarks ?? [])] })),
  };
  const error = saveEntry(draft, ref, formEntry(values), { typeName: typeName(allMarkTypes(src), values.type) });
  if (error) return html`<div class="note danger">✕ ${error}</div>`;
  let before;
  let after;
  try {
    before = computeClass(engineInput(src, real));
    after = computeClass(engineInput(draft, draft.classes.find((c) => c.id === real.id)));
  } catch { return ''; }
  const mode = officialOf(src);
  const follow = values.type === 'makeup' ? '' : `「依類別設定」目前是${categoryDeducts(src, values.type) ? '不上課' : '照常上課'}（依設定裡「${modeLabel(ruleModeOf(src))}」的選擇）。`;
  const changed = after.subjects.map((s) => [s, before.subjects.find((x) => x.subject === s.subject)])
    .filter(([a, b]) => b && a.totals[mode] !== b.totals[mode])
    .map(([a, b]) => `${a.subject} ${b.totals[mode]}→${a.totals[mode]}`);
  const who = student ? after.students.find((x) => x.student.id === student.id) : null;
  const flips = who ? who.subjects.map((sr) => {
    const old = before.students.find((x) => x.student.id === student.id)?.subjects.find((x) => x.subject === sr.subject);
    const a = officialResult(sr, app.ui.variant);
    const b = old && officialResult(old, app.ui.variant);
    return b && a.reached !== b.reached ? `${sr.subject}改為${a.reached ? '已達 1/3' : '未達'}` : null;
  }).filter(Boolean) : [];
  return html`<div class="note info">● ${follow}${changed.length ? `存檔後 ${real.name} 各科「${modeLabel(mode)}」應出席節數：${changed.join('、')}` : `存檔後 ${real.name} 各科「${modeLabel(mode)}」應出席節數不變`}${flips.length ? `；${student.name}：${flips.join('、')}` : ''}</div>`;
}

/** 節次勾選＋整天／上午／下午快捷。grade 有值＝分年級設定裡那一個年級的列 */
function periodPicker(app, name, picked, grade = '') {
  const half = halfDayPeriods(app.data.settings.amLast);
  const span = (list) => (list.length > 1 ? `第 ${list[0]}～${list.at(-1)} 節` : `第 ${list[0]} 節`);
  const on = quickPressed(picked, half);
  return html`<div class="actions period-quick" data-grade="${grade}">
    ${[['all', '整天'], ['am', `上午（${span(half.am)}）`], ['pm', `下午（${span(half.pm)}）`]].map(([k, l]) => html`<button type="button" class="btn sm" data-action="cal-half" data-v="${k}" data-grade="${grade}" aria-pressed="${on === k ? 'true' : 'false'}">${l}</button>`)}
    <button type="button" class="btn sm ghost" data-action="cal-half" data-v="none" data-grade="${grade}">清除</button>
    </div><div class="actions">${ALL_PERIODS.map((p) => html`<label class="check"><input type="checkbox" name="${name}" value="${p}" data-action="cal-field" ${picked.includes(p) ? raw('checked') : ''}>第 ${p} 節</label>`)}</div>`;
}

function formDialog(app, cls, student) {
  const f = app.ui.calForm;
  if (!f) return '';
  if (f.take) return takeDialog(app, cls, student);
  const v = f.values;
  const types = { ...allMarkTypes(app.data), makeup: '補課' };
  const current = f.ref && !f.take ? schoolEntries(app.data).find((x) => refKey(x.ref) === refKey(f.ref)) : null;
  const tookNow = !!current?.took;
  const classes = Object.values(app.data.school?.classes ?? {}).map((c) => c.className);
  for (const n of [...app.data.classes.map((c) => c.name), ...v.classes]) if (!classes.includes(n)) classes.push(n);
  const box = (name, value, label, on) => html`<label class="check"><input type="checkbox" name="${name}" value="${value}" data-action="cal-field" ${on ? raw('checked') : ''}>${label}</label>`;
  const periodRow = (name, picked, grade = '') => periodPicker(app, name, picked, grade);
  const radio = (value, label) => {
    const cur = v.actual === true ? 'yes' : v.actual === false ? 'no' : 'follow';
    return html`<label class="check"><input type="radio" name="cal-actual" value="${value}" data-action="cal-field" ${cur === value ? raw('checked') : ''}>${label}</label>`;
  };
  return html`<div class="dialog-back" data-action="cal-backdrop">
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="cal-title">
      <header><h2 id="cal-title">${f.ref ? '修改行事曆項目' : '新增行事曆項目'}</h2></header>
      <div class="body">
        ${f.error ? html`<div class="note danger">✕ ${f.error}</div>` : ''}
        ${tookNow ? html`<p class="small muted">這筆是你從照常上課的行事列為不上課的（手動改）。按「改回照常上課」就拿掉這筆，原本的行事回到照常上課。</p>` : ''}
        ${f.imported ? html`<p class="small muted">這筆來自行事曆檔。改了日期、節次、事由或類別，重新匯入時保留你的版本。只切換「不上課／照常上課」不算修改。</p>` : ''}
        <div class="toolbar">
          <label class="field">日期<input type="date" id="cal-date" value="${v.date}" data-action="cal-field"></label>
          <label class="field">結束日期（單日免填）<input type="date" id="cal-end" value="${v.endDate}" data-action="cal-field"></label>
          <label class="field">類別<select id="cal-type" data-action="cal-field">${Object.entries(types).map(([k, n]) => html`<option value="${k}" ${k === v.type ? raw('selected') : ''}>${n}</option>`)}</select></label>
          <label class="field">補課日上星期幾的課<select id="cal-follow" data-action="cal-field"><option value="">（補課才要填）</option>${WD.map((w, i) => html`<option value="${i + 1}" ${Number(v.followWeekday) === i + 1 ? raw('selected') : ''}>週${w}</option>`)}</select></label>
        </div>
        <label class="field">事由<input type="text" id="cal-label" value="${v.label}" placeholder="留空＝用類別名稱"></label>
        <div class="note info ${v.type === 'typhoon' ? '' : 'hidden'}" id="cal-typhoon">● 天災停課請人工輸入，只有停課的節次不上課；只看臺南市：<a href="https://www.dgpa.gov.tw/typh/daily/nds.html" target="_blank" rel="noopener">人事行政總處停班停課公告</a>。只停半天就按「上午」或「下午」。</div>
        ${v.type === 'makeup' ? '' : box('cal-bygrade', '1', '分年級設定節次（同一件事，各年級停的節次不一樣）', !!v.byGrade)}
        ${v.byGrade ? html`${[1, 2, 3].map((n) => html`<fieldset><legend>${box('cal-grade-on', n, `${GRADE[n]}適用`, !!v.byGrade[n])}　節次</legend>${periodRow(`cal-period-g${n}`, v.byGrade[n] ?? ALL_PERIODS, n)}</fieldset>`)}` : html`
        <fieldset><legend>節次</legend>${periodRow('cal-period', v.periods)}</fieldset>
        <fieldset><legend>適用年級</legend><div class="actions">${box('cal-grade-all', 'all', '全校', v.allSchool)}${[1, 2, 3].map((n) => box('cal-grade', n, GRADE[n], v.grades.includes(n)))}</div></fieldset>
        <fieldset><legend>只適用特定班級（勾了就以班級為準）</legend>
          <div class="toolbar">${pickAll('cal-class', { what: '適用的班級', unit: '班' })}</div>
          <div class="actions" data-pick="cal-class">${classes.map((n) => box('cal-class', n, n, v.classes.includes(n)))}</div></fieldset>`}
        ${v.type === 'exam' ? html`<fieldset><legend>考完之後</legend><div class="actions">${box('cal-dismiss', '1', '考完就放學：最後一節考試之後的節次當假日，一併不上課', !!v.dismiss)}</div>
          <p class="small muted">半天考、考完照常上課的話不要勾。整天考的年級不受影響。</p></fieldset>` : ''}
        <fieldset><legend>這天上不上課</legend><div class="actions">${radio('follow', '依類別設定')}${radio('yes', '不上課')}${radio('no', '照常上課')}</div></fieldset>
        <div id="cal-preview">${formPreview(app, cls, v, f.ref, student)}</div>
      </div>
      <footer>${current ? html`<button class="btn row-del" data-action="cal-del" ${refAttrs(f.ref)}>${icon('trash', 16)}${current.auto ? '停用' : '刪除'}</button>` : ''}${tookNow ? html`<button class="btn" data-action="cal-untake" ${refAttrs(f.ref)}>改回照常上課</button>` : ''}<button class="btn" data-action="cal-cancel">取消</button><button class="btn primary" data-action="cal-save">${f.ref?.store === 'pending' ? '儲存並採用' : '儲存'}</button></footer>
    </section></div>`;
}

/** 「列為不上課節次」的小視窗：只問哪些人、哪幾節（照行事曆帶入）；日期、事由、類別不改 */
function takeDialog(app, cls, student) {
  const f = app.ui.calForm;
  const v = f.values;
  const types = allMarkTypes(app.data);
  const box = (name, value, label, on) => html`<label class="check"><input type="checkbox" name="${name}" value="${value}" data-action="cal-field" ${on ? raw('checked') : ''}>${label}</label>`;
  const keep = (id, value) => html`<input type="hidden" id="${id}" value="${value ?? ''}">`;
  return html`<div class="dialog-back" data-action="cal-backdrop">
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="cal-title">
      <header><h2 id="cal-title">把「${v.label || types[v.type] || ''}」列為不上課</h2></header>
      <div class="body">
        ${f.error ? html`<div class="note danger">✕ ${f.error}</div>` : ''}
        ${keep('cal-date', v.date)}${keep('cal-end', v.endDate)}${keep('cal-type', v.type)}${keep('cal-follow', v.followWeekday)}${keep('cal-label', v.label)}
        <input type="radio" name="cal-actual" value="yes" class="hidden" checked>
        <p class="small muted">${dateText(v)}・${types[v.type] || v.type}</p>
        <fieldset><legend>哪些人</legend><div class="actions">${box('cal-grade-all', 'all', '全校', v.allSchool)}${[1, 2, 3].map((n) => box('cal-grade', n, GRADE[n], v.grades.includes(n)))}</div>
          ${f.classes?.length ? html`<div class="actions">${f.classes.map((n) => box('cal-class', n, n, v.classes.includes(n)))}</div><p class="small muted">有勾班級就以班級為準。</p>` : ''}</fieldset>
        <fieldset><legend>哪幾節</legend>${periodPicker(app, 'cal-period', v.periods)}</fieldset>
        <p class="small muted">節次和對象照行事曆帶入，可以改。重新匯入行事曆不會蓋掉。</p>
        <div id="cal-preview">${formPreview(app, cls, v, f.ref, student)}</div>
      </div>
      <footer><button class="btn" data-action="cal-cancel">取消</button><button class="btn primary" data-action="cal-save">列為不上課</button></footer>
    </section></div>`;
}

function deleteDialog(app) {
  const key = app.ui.dedDel;
  if (!key) return '';
  const e = schoolEntries(app.data).find((x) => refKey(x.ref) === key);
  if (!e) return '';
  const off = switchable(e) && deductsActual(app.data, e);
  return html`<div class="dialog-back" data-action="ded-del-backdrop">
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="ded-del-title">
      <header><h2 id="ded-del-title">${e.auto ? `停用「${CEREMONY_NAMES[e.type]}」不上課？` : `刪除「${e.label || e.type}」？`}</h2></header>
      <div class="body">
        <p>${dateText(e)}・${entryPeriods(app.data, e)}・適用 ${scopeText(e)}</p>
        <div class="note warn">! ${e.auto ? '停用' : '刪除'}＝當作沒有這件事：原本會扣它的算法都不再扣，適用的班級全部一起變。${e.source.startsWith('ics:') ? '重新匯入行事曆也不會回來。' : ''}之後可在清單下方「已刪除」復原。</div>
        ${off ? html`<p class="small">這天其實有上課的話，請用「只改成照常上課」，清單和紀錄都留著。</p>` : ''}
      </div>
      <footer><button class="btn" data-action="ded-del-cancel">取消</button>
        ${off ? html`<button class="btn" data-action="ded-del-keep" ${refAttrs(e.ref)}>只改成照常上課</button>` : ''}
        <button class="btn danger" data-action="ded-del-ok" ${refAttrs(e.ref)}>${e.auto ? '停用' : '刪除'}</button></footer>
    </section></div>`;
}

export const deductionDialogs = (app, cls, student = null) => html`${formDialog(app, cls, student)}${deleteDialog(app)}`;

// ---------- 匯入預覽 ----------

/** 重新匯入行事曆時，單筆指定會怎麼帶過去（日期改了的要問，預設帶） */
export function carryBlock(app, cal) {
  const plan = planActualCarry(app.data, cal);
  if (!plan.length) return '';
  const drop = new Set(app.ui.impIcsDrop ?? []);
  const word = (c) => (c.actual ? '不上課' : '照常上課');
  return html`<div class="note info ics-carry" data-pick="ics-carry"><b>你單筆指定過算不算上課的 ${plan.length} 筆</b>
    ${pickAll('ics-carry', { what: '要帶到新日期的單筆指定', unit: '筆' })}
    <ul>${plan.map((c) => html`<li>${c.moved
      ? html`! ${fmtDate(c.date)} ${readableDates(c.label)}：新檔改成 ${c.targets.map((x) => fmtDate(x.date)).join('、')}。
        <label class="check"><input type="checkbox" data-action="ics-carry" data-key="${c.key}" ${drop.has(c.key) ? '' : raw('checked')}>把「${word(c)}」帶到新日期（不勾＝新日期照類別）</label>`
      : c.targets.length ? `✓ ${fmtDate(c.date)} ${c.label}：保留「${word(c)}」`
        : `● ${fmtDate(c.date)} ${c.label}：新檔沒有對得到的項目，不帶過去`}</li>`)}</ul></div>`;
}

// ---------- 側邊查看（設計稿第 10 項）：在原頁看扣除清單，不跳頁 ----------

/** ui.peek＝'ded' 時畫右側面板；唯讀，修改請到第 3 步 */
export function peekView(app) {
  if (app.ui.peek !== 'ded') return '';
  const data = app.data;
  const types = allMarkTypes(data);
  const rows = countedEntries(data);
  return html`<div class="drawer-back no-print" data-action="peek-close"></div>
  <section class="drawer no-print" role="dialog" aria-modal="true" aria-labelledby="pk-title">
    <div class="row"><h2 id="pk-title" tabindex="-1">不上課的節次（${rows.length} 筆）</h2><button type="button" class="btn ghost sm" data-action="peek-close" aria-label="關閉不上課的節次">✕</button></div>
    <p class="small muted">依「${modeLabel(officialOf(data))}」（正式）。這裡只能看，要修改請到第 3 步。</p>
    ${rows.length ? html`<ul class="peek-list">${rows.map((e) => html`<li><span class="nw">${dateText(e)}</span> <b>${e.label || typeName(types, e.type)}</b> <span class="small muted">${typeName(types, e.type)}・${entryPeriods(data, e)}・${scopeText(e)}${isPinned(data, e) ? '・單筆指定' : ''}</span></li>`)}</ul>` : html`<p class="muted">清單上沒有項目。</p>`}
    <div class="actions"><a class="btn sm" href="#/calendar">到第 3 步修改 ›</a></div>
  </section>`;
}
