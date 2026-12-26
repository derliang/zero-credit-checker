// 扣除日期清單（使用者 2026-12-23；稿 docs/design/drafts/扣除日期清單-草稿.html）：
// 單科明細的算式與清單、第 3 步的全校版清單、新增／修改／刪除對話框、匯入預覽的「日期改了要不要帶過去」。
// 清單只有一份資料（app/calendar-list.js）；這裡只負責畫面。
import { computeClass, entryImpact, halfDayPeriods, judge } from '../../src/index.js';
import { isEnrolled } from '../../src/enrollment.js';
import { html, raw, esc, fmtDate, periodLabel, readableDates, icon, modeLabel, officialOf, officialResult } from '../ui.js';
import { allMarkTypes, canCompute, compute, engineInput } from '../model.js';
import {
  listEntries, ceremonyEntries, entriesForClass, listTrash, appliesToGrade, byDate, checkValues, saveEntry,
  deductsActual, isPinned, categoryDeducts, planActualCarry, CEREMONY_NAMES, pickKey,
} from '../calendar-list.js';

const WD = ['一', '二', '三', '四', '五'];
const GRADE = { 1: '高一', 2: '高二', 3: '高三' };
const typeName = (types, t) => (t === 'makeup' ? '補課' : types[t] ?? t);
export const refKey = (r) => `${r.store}:${r.i ?? r.which}:${r.classId ?? ''}`;
const refAttrs = (r) => raw(`data-store="${esc(r.store)}" data-i="${esc(r.i ?? '')}" data-which="${esc(r.which ?? '')}" data-class="${esc(r.classId ?? '')}"`);
const scopeText = (e) => (e.classes ? e.classes.join('、') : e.grades ? e.grades.map((g) => GRADE[g]).join('、') : '全校');
const dateText = (e) => `${fmtDate(e.date)}${e.endDate && e.endDate !== e.date ? `～${fmtDate(e.endDate)}` : ''}`;
function periodText(periods) {
  if (!periods) return '整天';
  const run = periods.length > 2 && periods.at(-1) - periods[0] === periods.length - 1;
  return run ? `第 ${periods[0]}～${periods.at(-1)} 節` : `第 ${periods.join('、')} 節`;
}
function sourceText(e) {
  if (e.auto) return e.type === 'opening' ? '自動：開學日' : '自動：休業式日期';
  if (e.source.startsWith('manual:')) return '手動';
  if (e.source.startsWith('ics:')) return e.edited ? '行事曆（已修改／採用）' : '行事曆';
  return e.source;
}
const switchable = (e) => !e.pending && e.type !== 'makeup';
const realClass = (app, cls) => app.data.classes.find((c) => c.id === cls?.id) ?? null;

/** 這天在「實際有上課」算不算上課：兩邊都寫白話（DESIGN.md §4〈元件標準〉） */
function switchButton(data, e) {
  if (!switchable(e)) return html`<span class="muted">—</span>`;
  const off = deductsActual(data, e);
  const btn = (v, label, on) => html`<button type="button" data-action="ded-set" data-v="${v}" aria-pressed="${on}" ${refAttrs(e.ref)}>${label}</button>`;
  return html`<span class="seg sm deduct-seg" role="group" aria-label="${dateText(e)} ${e.label}：這天算上課嗎">${btn('off', '不列上課', off)}${btn('on', '列為上課', !off)}</span>`;
}
const pinnedNote = (data, e) => (switchable(e) && isPinned(data, e)
  ? html`<div><span class="tag own">單筆指定</span> <button type="button" class="link no-print" data-action="ded-follow" ${refAttrs(e.ref)}>改回跟類別</button></div>` : '');

function actions(e) {
  return html`<div class="actions">
    ${e.pending ? html`<button class="btn sm" data-action="cal-adopt" ${refAttrs(e.ref)}>採用</button>` : ''}
    <button class="btn sm" data-action="cal-edit" ${refAttrs(e.ref)}>${icon('edit', 16)}修改</button>
    <button class="btn sm row-del" data-action="cal-del" ${refAttrs(e.ref)}>${icon('trash', 16)}${e.auto ? '停用' : '刪除'}</button>
  </div>`;
}

/** 整天的考試：考完當天照常上課的話，那些節次要算（使用者 2026-12-26） */
const examHint = (e) => (e.type === 'exam' && !e.periods ? html`<div class="small muted">整天扣除；考完照常上課的話，按「修改」只勾考試的節次。</div>` : '');

/** 放假類（應上課有扣）被單筆指定「不扣」的項目 */
export const conflictsOf = (data, entries) => entries.filter((e) => e.actual === false && data.settings.modeRules.broad.includes(e.type));

function conflictNote(data, entries, scope, extra = '') {
  const list = conflictsOf(data, entries);
  if (!list.length) return '';
  return html`<div class="note warn" role="status">! ${list.map((e) => `${fmtDate(e.date, false)}「${e.label}」`).join('、')}在「${modeLabel('broad')}」仍扣除，「${modeLabel('narrow')}」卻列為上課${extra}。如果這天沒上課，請改回「不列上課」；如果行事曆寫錯、三種算法都該算有上課，請改用「刪除」或「修改」。
    <div class="actions no-print" style="margin-top:8px"><button type="button" class="btn sm" data-action="ded-restore-all" data-scope="${scope}">改回不列上課</button></div></div>`;
}

function trashBlock(app) {
  const list = listTrash(app.data);
  if (!list.length) return '';
  const types = allMarkTypes(app.data);
  return html`<details class="ded-trash no-print" ${app.ui.dedTrash ? raw('open') : ''}>
    <summary data-action="ded-trash">已刪除 ${list.length} 筆</summary>
    <ul>${list.map((t) => html`<li><span>${dateText(t)}・${t.label || typeName(types, t.type)}（${typeName(types, t.type)}・${periodText(t.periods)}・${scopeText(t)}）<span class="small muted">　${fmtDate(t.deletedAt, false)} 刪除</span></span>
      <button type="button" class="btn sm" data-action="ded-restore" data-index="${t.index}">復原</button></li>`)}</ul>
  </details>`;
}

// ---------- 單科明細 ----------

/** 算式＋扣除清單兩張卡 */
export function subjectDeductions(app, cls, result, studentId, subject) {
  const data = app.data;
  const s = result.subjects.find((x) => x.subject === subject);
  const st = result.students.find((x) => x.student.id === studentId);
  const sr = st.subjects.find((x) => x.subject === subject);
  const variant = app.ui.variant;
  const r = sr.modes.narrow[variant];
  const rules = data.settings.modeRules;
  const types = allMarkTypes(data);
  const held = !!sr.hold?.length;
  const real = realClass(app, cls);
  const entries = real ? entriesForClass(data, real) : [];
  const impacts = new Map(entries.map((e) => [e, entryImpact(s, e, rules)]));

  // 這一科被扣掉的節次裡，學生缺課的；以及「清單全部都扣」時會是多少
  const byId = new Map(st.absences.map((a) => [a.id, a]));
  const used = new Set(r.absenceIds.map((id) => `${byId.get(id)?.date}#${byId.get(id)?.period}`));
  const freed = s.sessions.filter((x) => x.inMode.narrow && x.deductions.length && isEnrolled(st.student, x.date));
  const fullTotal = r.total - freed.length;
  const fullNum = r.numerator - freed.filter((x) => used.has(`${x.date}#${x.period}`)).length;
  const kept = entries.filter((e) => !deductsActual(data, e) && impacts.get(e).sessions.length).length;
  const fullReached = judge(fullNum, fullTotal).reached;

  const makeup = s.basis === 'credits' ? (s.added?.narrow ?? 0) : 0;
  const removed = sr.removed?.narrow ?? 0;   // 轉入前、休學期間
  const base = r.total + s.deducted.narrow - makeup + removed;
  const baseText = s.basis === 'credits' ? (!s.creditFormula || s.creditFormula.includes('完整週') ? `${base} 節` : s.creditFormula.replace(/＝\d+$/, '').replace('學分×', ' 學分 × ').replace(/週.*$/, ' 週')) : `課表逐節 ${base} 節`;
  const byType = Object.entries(s.deductedByType?.narrow ?? {}).map(([k, n]) => `${types[k] ?? k} ${n}`).join('＋') || '沒有扣除';
  const pct = r.total ? (Math.floor((r.numerator * 1000) / r.total) / 10).toFixed(1) : '0.0';
  const verdict = held ? html`<span class="pill danger">✕ 暫停判定</span>`
    : r.level === 'no_sessions' ? html`<span class="badge v-none">無法判定</span>`
      : html`<span class="badge ${r.reached ? 'v-all' : r.level === 'near' ? 'v-near' : r.level === 'remind' ? 'v-remind' : 'v-safe'}">${r.reached ? '✕ 已達 1/3' : r.level === 'near' ? '! 預警' : r.level === 'remind' ? '△ 提醒' : '未達'}</span>`;

  const formula = html`<section class="card ded-formula" id="ded">
    <div class="card-head"><h2>「${modeLabel('narrow')}」的總節數怎麼算</h2>${officialOf(data) === 'narrow' || held ? verdict : html`<span class="pill info">參考試算，非正式判定</span>`}</div>
    ${officialOf(data) === 'narrow' ? '' : html`<div class="note info">● 本校正式判定依「${modeLabel(officialOf(data))}」。這張卡只說明「${modeLabel('narrow')}」，下面清單的「不列上課／列為上課」不影響正式判定。</div>`}
    <p class="ded-eq"><b>${baseText}</b> − <b>${s.deducted.narrow}</b> <span class="muted">扣除節數</span>${makeup ? html` ＋ <b>${makeup}</b> <span class="muted">週末補課</span>` : ''}${removed ? html` − <b>${removed}</b> <span class="muted">轉入前／休學期間</span>` : ''} ＝ <b>${r.total}</b> <span class="muted">${modeLabel('narrow')}總節數</span></p>
    <p class="small">${base} − ${s.deducted.narrow}${makeup ? ` ＋ ${makeup}` : ''}${removed ? ` − ${removed}` : ''} ＝ ${r.total}；扣除 ${s.deducted.narrow} 節 ＝ ${byType}</p>
    <p class="ded-eq"><b>${r.numerator}</b> <span class="muted">缺課節數</span> ÷ <b>${r.total}</b> <span class="muted">總節數</span> ＝ ${pct}%（${r.numerator} × 3 ＝ ${r.numerator * 3} ${r.reached ? '≥' : '<'} ${r.total}）</p>
    ${held ? html`<p class="small">這一科暫停判定，上面的數字只供核對。</p>`
      : r.level === 'no_sessions' ? '' : html`<p class="small">${r.reached ? `已達門檻。門檻是 ${Math.ceil(r.total / 3)} 節，已缺 ${r.numerator} 節。` : `還能再缺 ${r.remaining} 節。`}</p>`}
    ${kept ? html`<div class="note info">● 清單上的 ${kept} 筆列為上課：總節數 ${fullTotal} → ${r.total}，缺課 ${fullNum} → ${r.numerator}${held ? '' : fullReached !== r.reached ? `，判定由「${fullReached ? '已達 1/3' : '未達'}」變成「${r.reached ? '已達 1/3' : '未達'}」` : '，判定不變'}（箭頭左邊是清單全部都不列上課的結果）。</div>` : ''}
    ${conflictNote(data, entries, 'class', s.totals.narrow > s.totals.broad ? `（本科「${modeLabel('narrow')}」${s.totals.narrow} 節 ＞「${modeLabel('broad')}」${s.totals.broad} 節）` : '')}
  </section>`;

  const shown = entries.filter((e) => app.ui.dedZero || impacts.get(e).sessions.length || e.actual != null);
  const zero = entries.length - entries.filter((e) => impacts.get(e).sessions.length || e.actual != null).length;
  const cats = Object.keys(types).filter((k) => entries.some((e) => e.type === k));
  const list = html`<section class="card">
    <div class="card-head"><h2>扣除的日期與事項</h2><button type="button" class="btn no-print" data-action="cal-new" data-scope="class">＋ 新增扣除日期</button></div>
    <p class="small muted">「不列上課／列為上課」只影響「${modeLabel('narrow')}」。清單和第 3 步是同一份，改了會套到所有適用的班級和科目。</p>
    ${cats.length ? html`<div class="ded-cats no-print"><span class="small">整類一起設定：勾選的類別不列上課（和「計算設定」的「${modeLabel('narrow')}」欄是同一個設定）</span>
      <div class="actions">${cats.map((k) => html`<label class="check"><input type="checkbox" data-action="rule" data-mode="narrow" data-type="${k}" ${categoryDeducts(data, k) ? raw('checked') : ''}>${types[k]}不列上課</label>`)}</div></div>` : ''}
    ${shown.length ? html`<div class="scroll"><table class="t stack ded-list">
      <thead><tr><th>日期</th><th>事由</th><th>類別</th><th>節次</th><th>本科扣</th><th>這天算上課嗎</th><th class="no-print">操作</th></tr></thead>
      <tbody>${shown.map((e) => {
        const p = impacts.get(e);
        const on = deductsActual(data, e);
        const which = p.sessions.slice(0, 6).map((x) => `${fmtDate(x.date, false)} ${periodLabel(x.period)}`).join('、');
        const absent = p.free.filter((x) => st.absences.some((a) => a.status === 'counted' && a.date === x.date && a.period === x.period)).length;
        return html`<tr>
          <td class="td-head nw">${dateText(e)}</td>
          <td class="td-full l">${e.label}${scopeText(e) !== '全校' ? html` <span class="tag">${scopeText(e)}</span>` : ''} <span class="small muted">${sourceText(e)}</span>${pinnedNote(data, e)}${examHint(e)}</td>
          <td class="nw" data-label="類別">${typeName(types, e.type)}</td>
          <td class="nw" data-label="節次">${periodText(e.periods)}</td>
          <td class="td-full l" data-label="本科扣"><b>${p.deducted.length} 節</b> <span class="small muted">${p.sessions.length ? `${which}${p.sessions.length > 6 ? ` 等 ${p.sessions.length} 節` : ''}` : '本科沒課'}</span>
            ${on && p.covered.length ? html`<div class="small">${p.covered.length} 節已由另一筆扣除</div>` : ''}
            ${!on && p.covered.length ? html`<div class="small">另一筆仍扣 ${p.covered.length} 節</div>` : ''}
            ${absent ? html`<div class="small ded-absent">! 這幾節有 ${absent} 節缺課，現在計入</div>` : ''}</td>
          <td data-label="這天算上課嗎">${switchButton(data, e)}</td>
          <td class="td-full no-print">${actions(e)}</td></tr>`;
      })}</tbody></table></div>` : html`<div class="empty-state">沒有扣到本科的項目。</div>`}
    <p class="strong">扣除合計 ${s.deducted.narrow} 節</p>
    ${zero ? html`<p class="no-print"><button type="button" class="link" data-action="ded-zero">${app.ui.dedZero ? '收起' : '顯示'}沒有扣到本科的 ${zero} 筆</button></p>` : ''}
    ${trashBlock(app)}
  </section>`;
  return html`${formula}${list}`;
}

// ---------- 第 3 步：全校清單 ----------

/** 清單上的全部項目（含自動的始業式、休業式） */
export const schoolEntries = (data) => [...listEntries(data), ...ceremonyEntries(data)].sort(byDate);

/** 清單上可以切扣不扣的項目（檢核結果、計算設定的筆數用） */
export const countedEntries = (data) => schoolEntries(data).filter(switchable);
export const pinnedCount = (data) => countedEntries(data).filter((e) => isPinned(data, e)).length;

export function schoolDeductions(app, cls) {
  const data = app.data;
  const types = allMarkTypes(data);
  const all = schoolEntries(data);
  const g = Number(app.ui.calGrade) || 0;
  const t = app.ui.calType || '';
  const rows = all.filter((e) => (!g || appliesToGrade(data, e, g)) && (!t || (t === 'pending' ? e.pending : e.type === t)));
  const waiting = all.filter((e) => e.pending).length;
  const usedTypes = [...new Set(all.map((e) => e.type))];
  const opt = (v, label, cur) => html`<option value="${v}" ${String(cur) === String(v) ? raw('selected') : ''}>${label}</option>`;
  // 所選班級每一筆扣幾節（依科目）
  const real = realClass(app, cls);
  const result = real ? compute(data, real, app.rev) : null;
  const ok = result && !result.error;
  const mine = new Set(real ? entriesForClass(data, real).map((e) => refKey(e.ref)) : []);
  const perSubject = (e) => result.subjects.map((s) => [s.subject, entryImpact(s, e, data.settings.modeRules).deducted.length]).filter(([, n]) => n);
  const classCell = (e) => {
    if (!switchable(e) || !ok) return html`<span class="muted">—</span>`;
    if (!mine.has(refKey(e.ref))) return html`<span class="muted">不適用</span>`;
    const by = perSubject(e);
    if (!by.length) return '0 節';
    return html`<details class="ded-by"><summary>${by.reduce((a, x) => a + x[1], 0)} 節</summary><span class="small">${by.map(([s, n]) => `${s} ${n}`).join('、')}</span></details>`;
  };
  const picked = new Set(app.ui.calPicked ?? []);
  const shownPending = rows.filter((e) => e.pending);
  const pickedN = shownPending.filter((e) => picked.has(pickKey(e))).length;
  const armedDel = app.ui.armed === 'cal-batch-del';
  const batchBar = shownPending.length ? html`<div class="toolbar no-print cal-batch" role="group" aria-label="待確認批次處理">
      <span class="strong">待確認已勾 ${pickedN} 筆</span>
      <button class="btn sm" data-action="cal-pick-all">全選（${shownPending.length}）</button>
      <label class="field">依類型勾選<select data-action="cal-pick-type">${opt('', '選一類…', '')}${[...new Set(shownPending.map((e) => e.type))].map((k) => opt(k, typeName(types, k), ''))}</select></label>
      ${pickedN ? html`<button class="btn sm primary" data-action="cal-batch-adopt">採用勾選的 ${pickedN} 筆</button>
        <button class="btn sm row-del ${armedDel ? 'confirm' : ''}" data-action="cal-batch-del">${icon('trash', 16)}${armedDel ? `再按一次刪除 ${pickedN} 筆` : `刪除勾選的 ${pickedN} 筆`}</button>
        <button class="btn sm ghost" data-action="cal-pick-none">取消勾選</button>` : ''}
    </div>` : '';
  const pickBox = (e) => (e.pending ? html`<label class="check no-print"><input type="checkbox" data-action="cal-pick" data-key="${pickKey(e)}" aria-label="勾選 ${e.label}" ${picked.has(pickKey(e)) ? 'checked' : ''}></label> ` : '');
  return html`<section class="card">
    <div class="card-head"><h2>扣除清單（行事曆）・全校</h2><button class="btn" data-action="cal-new">＋ 新增扣除日期</button></div>
    <p class="small muted">全校共用一份，依「適用」欄套到各班；改一筆會影響所有適用的班級（在課表頁對單一班級調整過的除外）。${ok ? `共扣節數看的是：${real.name}。` : ''}</p>
    ${waiting ? html`<div class="note warn">! ${waiting} 筆待確認，按「採用」前不會計入。</div>` : ''}
    ${conflictNote(data, all, 'school')}
    <div class="toolbar">
      <label class="field">年級<select data-action="cal-filter" data-key="calGrade">${opt('', '全部', g || '')}${[1, 2, 3].map((n) => opt(n, GRADE[n], g))}</select></label>
      <label class="field">類別<select data-action="cal-filter" data-key="calType">${opt('', '全部', t)}${opt('pending', '只看待確認', t)}${usedTypes.map((k) => opt(k, typeName(types, k), t))}</select></label>
      <span class="small muted">顯示 ${rows.length}／${all.length} 筆</span>
    </div>
    ${batchBar}
    <div class="scroll"><table class="t cal-list stack">
      <thead><tr><th>日期</th><th>事由</th><th>類別</th><th>節次</th><th class="col-scope">適用</th><th>${ok ? real.name : '所選班級'}共扣</th><th>這天算上課嗎</th><th class="no-print">操作</th></tr></thead>
      <tbody>${rows.map((e) => html`<tr class="${e.pending ? 'row-warn' : ''}">
          <td class="td-head nw">${pickBox(e)}${dateText(e)}</td>
          <td class="td-full l">${e.label} <span class="small muted">${sourceText(e)}</span>${e.pending ? html`<div class="small" style="color:var(--warn-text)">! 待確認：${e.reason}</div>` : ''}${pinnedNote(data, e)}${examHint(e)}</td>
          <td class="nw" data-label="類別">${typeName(types, e.type)}${e.type === 'makeup' && e.followWeekday ? `（上週${WD[e.followWeekday - 1]}的課）` : ''}</td>
          <td class="nw" data-label="節次">${periodText(e.periods)}</td>
          <td class="col-scope" data-label="適用">${scopeText(e)}</td>
          <td class="nw" data-label="共扣">${classCell(e)}</td>
          <td data-label="這天算上課嗎">${switchButton(data, e)}</td>
          <td class="td-full no-print">${actions(e)}</td></tr>`)}</tbody></table></div>
    ${rows.length ? '' : html`<div class="empty-state">${all.length ? '沒有符合篩選的項目。' : '還沒有任何項目。匯入行事曆檔，或按「新增扣除日期」。'}</div>`}
    ${trashBlock(app)}
  </section>`;
}

// ---------- 對話框 ----------

/** 存檔前試算：這一班各科正式判定的總節數（單科明細再加這位學生的缺課與判定）會怎麼變 */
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
  const error = saveEntry(draft, ref, values, { typeName: typeName(allMarkTypes(src), values.type) });
  if (error) return html`<div class="note danger">✕ ${error}</div>`;
  let before;
  let after;
  try {
    before = computeClass(engineInput(src, real));
    after = computeClass(engineInput(draft, draft.classes.find((c) => c.id === real.id)));
  } catch { return ''; }
  const mode = officialOf(src);
  // 開關只管「只算授課」；正式判定用別的算法時，另外寫清楚它扣不扣這個類別
  const officialRule = mode === 'narrow' ? '' : `「${modeLabel(mode)}」${(src.settings.modeRules[mode] ?? []).includes(values.type) ? '會' : '不'}扣這個類別。`;
  const follow = values.type === 'makeup' ? '' : `「跟類別」目前是${categoryDeducts(src, values.type) ? '不列上課' : '列為上課'}（${modeLabel('narrow')}）。${officialRule}`;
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
  return html`<div class="note info">● ${follow}${changed.length ? `存檔後 ${real.name} 各科「${modeLabel(mode)}」總節數：${changed.join('、')}` : `存檔後 ${real.name} 各科「${modeLabel(mode)}」總節數不變`}${flips.length ? `；${student.name}：${flips.join('、')}` : ''}</div>`;
}

function formDialog(app, cls, student) {
  const f = app.ui.calForm;
  if (!f) return '';
  const v = f.values;
  const types = { ...allMarkTypes(app.data), makeup: '補課' };
  const classes = Object.values(app.data.school?.classes ?? {}).map((c) => c.className);
  for (const n of [...app.data.classes.map((c) => c.name), ...v.classes]) if (!classes.includes(n)) classes.push(n);
  const box = (name, value, label, on) => html`<label class="check"><input type="checkbox" name="${name}" value="${value}" data-action="cal-field" ${on ? raw('checked') : ''}>${label}</label>`;
  const half = halfDayPeriods(app.data.settings.amLast);
  const span = (list) => (list.length > 1 ? `第 ${list[0]}～${list.at(-1)} 節` : `第 ${list[0]} 節`);
  // 節次勾選＋整天／上午／下午快捷。grade 有值＝分年級設定裡那一個年級的列
  const periodRow = (name, picked, grade = '') => html`<div class="actions">
    ${[['all', '整天'], ['am', `上午（${span(half.am)}）`], ['pm', `下午（${span(half.pm)}）`]].map(([k, l]) => html`<button type="button" class="btn sm" data-action="cal-half" data-v="${k}" data-grade="${grade}">${l}</button>`)}
    </div><div class="actions">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((p) => box(name, p, `第 ${p} 節`, picked.includes(p)))}</div>`;
  const radio = (value, label) => {
    const cur = v.actual === true ? 'yes' : v.actual === false ? 'no' : 'follow';
    return html`<label class="check"><input type="radio" name="cal-actual" value="${value}" data-action="cal-field" ${cur === value ? raw('checked') : ''}>${label}</label>`;
  };
  return html`<div class="dialog-back" data-action="cal-backdrop">
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="cal-title">
      <header><h2 id="cal-title">${f.ref ? '修改扣除日期' : '新增扣除日期'}</h2></header>
      <div class="body">
        ${f.error ? html`<div class="note danger">✕ ${f.error}</div>` : ''}
        ${f.imported ? html`<p class="small muted">這筆來自行事曆檔。改了日期、節次、事由或類別，重新匯入時保留你的版本。只切換「不列上課／列為上課」不算修改。</p>` : ''}
        <div class="toolbar">
          <label class="field">日期<input type="date" id="cal-date" value="${v.date}" data-action="cal-field"></label>
          <label class="field">結束日期（單日免填）<input type="date" id="cal-end" value="${v.endDate}" data-action="cal-field"></label>
          <label class="field">類別<select id="cal-type" data-action="cal-field">${Object.entries(types).map(([k, n]) => html`<option value="${k}" ${k === v.type ? raw('selected') : ''}>${n}</option>`)}</select></label>
          <label class="field">補課日上星期幾的課<select id="cal-follow" data-action="cal-field"><option value="">（補課才要填）</option>${WD.map((w, i) => html`<option value="${i + 1}" ${Number(v.followWeekday) === i + 1 ? raw('selected') : ''}>週${w}</option>`)}</select></label>
        </div>
        <label class="field">事由<input type="text" id="cal-label" value="${v.label}" placeholder="留空＝用類別名稱"></label>
        <div class="note info ${v.type === 'typhoon' ? '' : 'hidden'}" id="cal-typhoon">● 天災停課請人工輸入，只扣停課的節次；只看臺南市：<a href="https://www.dgpa.gov.tw/typh/daily/nds.html" target="_blank" rel="noopener">人事行政總處停班停課公告</a>。只停半天就按「上午」或「下午」。</div>
        ${v.type === 'makeup' ? '' : box('cal-bygrade', '1', '分年級設定節次（同一件事，各年級停的節次不一樣）', !!v.byGrade)}
        ${v.byGrade ? html`${[1, 2, 3].map((n) => html`<fieldset><legend>${box('cal-grade-on', n, `${GRADE[n]}適用`, !!v.byGrade[n])}　節次（都不勾＝整天）</legend>${periodRow(`cal-period-g${n}`, v.byGrade[n] ?? [], n)}</fieldset>`)}` : html`
        <fieldset><legend>節次（都不勾＝整天）</legend>${periodRow('cal-period', v.periods)}</fieldset>
        <fieldset><legend>適用年級（年級、班級都不勾＝全校）</legend><div class="actions">${[1, 2, 3].map((n) => box('cal-grade', n, GRADE[n], v.grades.includes(n)))}</div></fieldset>
        <details ${v.classes.length ? raw('open') : ''}><summary class="strong" style="min-height:40px;cursor:pointer">只適用特定班級（勾了就以班級為準）</summary>
          <div class="actions">${classes.map((n) => box('cal-class', n, n, v.classes.includes(n)))}</div></details>`}
        <fieldset><legend>這天算上課嗎（${modeLabel('narrow')}）</legend><div class="actions">${radio('follow', '跟類別')}${radio('yes', '不列上課')}${radio('no', '列為上課')}</div></fieldset>
        <div id="cal-preview">${formPreview(app, cls, v, f.ref, student)}</div>
      </div>
      <footer><button class="btn" data-action="cal-cancel">取消</button><button class="btn primary" data-action="cal-save">儲存</button></footer>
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
      <header><h2 id="ded-del-title">${e.auto ? `停用「${CEREMONY_NAMES[e.type]}」扣除？` : `刪除「${e.label || e.type}」？`}</h2></header>
      <div class="body">
        <p>${dateText(e)}・${periodText(e.periods)}・適用 ${scopeText(e)}</p>
        <div class="note warn">! ${e.auto ? '停用' : '刪除'}＝當作沒有這件事：原本會扣它的算法都不再扣，適用的班級全部一起變。${e.source.startsWith('ics:') ? '重新匯入行事曆也不會回來。' : ''}之後可在清單下方「已刪除」復原。</div>
        ${off ? html`<p class="small">這天其實有上課的話，請用「只改成列為上課」，清單和紀錄都留著。</p>` : ''}
      </div>
      <footer><button class="btn" data-action="ded-del-cancel">取消</button>
        ${off ? html`<button class="btn" data-action="ded-del-keep" ${refAttrs(e.ref)}>只改成列為上課</button>` : ''}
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
  const word = (c) => (c.actual ? '不列上課' : '列為上課');
  return html`<div class="note info ics-carry"><b>你單筆指定過算不算上課的 ${plan.length} 筆</b>
    <ul>${plan.map((c) => html`<li>${c.moved
      ? html`! ${fmtDate(c.date)} ${readableDates(c.label)}：新檔改成 ${c.targets.map((x) => fmtDate(x.date)).join('、')}。
        <label class="check"><input type="checkbox" data-action="ics-carry" data-key="${c.key}" ${drop.has(c.key) ? '' : raw('checked')}>把「${word(c)}」帶到新日期（不勾＝新日期照類別）</label>`
      : c.targets.length ? `✓ ${fmtDate(c.date)} ${c.label}：保留「${word(c)}」`
        : `● ${fmtDate(c.date)} ${c.label}：新檔沒有對得到的項目，不帶過去`}</li>`)}</ul></div>`;
}
