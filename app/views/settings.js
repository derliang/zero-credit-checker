// 設定（第 15 項，五區）：計算規則、提醒與顯示、學校與報表、匯入與對應、資料與備份
import { fileLabel } from '../filebtn.js';
import { aliasesOf, codesOf } from '../rules.js';
import { unlockCard } from './termview.js';
import { myRulesCard, rulesDialog } from './myrules.js';
import { remindFor, absentAlertOf } from '../../src/constants.js';
import { MARK_TYPES, ENGINE_VERSION, MODES, deductionText } from '../../src/index.js';
import { deductedLabels, LOCKED_UNCOUNTED_PERIODS } from '../../src/constants.js';
import { denominatorFormula, MOVED_IN_NOTE, pmText, MISSING_RULE } from '../../src/wording.js';
import { html, modeLabel, fmtDate, officialOf } from '../ui.js';
import { allMarkTypes, countedPeriodsOf, modeRulesOf, compute } from '../model.js';
import { CAL_RULES, FIXED_CAL_PRINCIPLES, calRulesOf } from '../../src/calendar-rules.js';
import { ATTENDANCE_CODES, ATTENDANCE_TYPE_LABELS } from '../../src/attendance/engine.js';
import { classPicker } from './scope.js';
import { ROSTER_FILES } from './classes.js';
import { stepHead, fileButton, themeSwitch } from './shell.js';
import { proofCard } from './proofs.js';
import { wipeCards } from './wipe.js';
import { decisionLogCard } from './decisions.js';
import { finalWaitCard } from './finalcard.js';
import { rulebookCard } from './rulebook.js';
import { homeroomOf } from '../homeroom.js';
import { dataPlaceCard } from './folderview.js';
import { attFileButton } from './attendance.js';
import { REPORT_SECTIONS } from '../../src/report/model.js';
import { pinnedCount } from './deductions.js';
import { fixedSettingsCard, fixedNewDialog } from './fixedtable.js';
import { creditStats, creditCheck, weeklyText, versionNo, semesterCreditsOf, creditDoubt, totalDoubts, whyText } from '../credits.js';
import { SECTION_KEYS, isChanged, countedText, resetPlan } from '../settings-reset.js';
import { retentionOf, BACKUP_KEEP_CHOICES, BACKUP_DAY_CHOICES } from '../storage.js';
import { DELIVERY_MARKERS } from '../../src/constants.js';
import { SCHOOL_NOTE_MAX } from '../../src/report/warning.js';
import { creditRulesOf } from '../../src/index.js';
import { creditBadge, creditInput, creditedBox, sortedRows, alsoAs } from './creditstats.js';
import { pickAll, pickToggle } from '../pickall.js';

const DESC = { holiday: '國定假日、補假、放假', typhoon: '颱風、地震等停課（可只停上午或下午）', exam: '期中考、期末考（可逐節標：考完照常上課的節次不勾）', mock: '學測模擬考等', activity: '校慶、運動會等學生活動（可逐節標）', opening: '開學日第1～3節（行事曆有「始業式」時依行事曆）', closing: '休業式當天上午（預設照常上課；下午固定不列入，不受勾選影響）' };
export const SETTINGS_TABS = [['rules', '計算規則'], ['remind', '提醒與顯示'], ['school', '學校與報表'], ['import', '匯入與對應'], ['data', '資料與備份']];
/** 設計稿 P09：左側分頁各附一句用途 */
export const TAB_DESC = { rules: '算法、不上課的類別、節次', remind: '預警門檻、預設畫面', school: '校名、簽核欄、報表內容', import: '座號、缺曠代碼、科目名稱', data: '備份、整批刪除' };
/** 舊連結的分頁籤名稱 → 新的五區 */
export const TAB_ALIAS = { credits: 'rules', report: 'school', backup: 'data' };
export { SECTION_KEYS, isChanged };

/** 扣除節次上方的說明：照實際勾選寫，改了勾選跟著變 */
export function ruleSummary(modeRules, types) {
  return MODES.map((m) => ({ key: m, mode: modeLabel(m), text: deductionText(modeRules, types, m) }));
}

function rulesTab(app) {
  const s = app.data.settings;
  const types = allMarkTypes(app.data);
  const custom = Object.keys(types).some((k) => !(k in MARK_TYPES));   // 沒有自訂類別就不顯示「操作」欄
  const cols = ['broad'];   // 只有「到校都算」要勾；「照學分算」固定不扣（使用者 2026-12-29）
  const cal = calRulesOf(s);
  const effective = modeRulesOf(app.data);   // 勾選狀態照實際算法（判讀規則決定的也算進去）
  return html`<section class="card">
    <div class="card-head"><h2>不上課的類別 ${isChanged(s, 'modeRules') ? html`<span class="pill info">● 已改過</span>` : ''}</h2><button type="button" class="btn sm" data-action="rules-default">還原預設值</button></div>
    <p class="small">「${modeLabel('broad')}」應出席節數 ＝ ${denominatorFormula(deductedLabels(effective, types, 'broad'))}。</p>
    <p class="small muted">${WEEK_NOTE}休業式上午照常上課，只有下午${pmText(s.amLast)}固定不列入。調到第 8 節等不計節次的課扣掉；${MOVED_IN_NOTE}。</p>
    <div class="toolbar no-print"><button type="button" class="btn sm" data-action="rule-all" data-value="1">全部算節數</button><button type="button" class="btn sm" data-action="rule-all" data-value="">全部不算節數</button></div>
    <div class="scroll"><table class="t stack"><thead><tr><th>不上課的類別</th>${cols.map((m) => html`<th>${modeLabel(m)}</th>`)}${custom ? html`<th>操作</th>` : ''}</tr></thead>
      <tbody>${Object.entries(types).map(([k, l]) => html`<tr><td class="td-head td-full l"><div class="strong">${l}</div><div class="small muted">${DESC[k] ?? '自訂類別'}</div>${ruleNote(cal, k)}</td>
        ${cols.map((m) => html`<td data-label="${modeLabel(m)}">${countSeg(m, k, l, effective[m].includes(k))}</td>`)}
        ${custom ? html`<td class="td-end">${k in MARK_TYPES ? html`<span class="small muted">內建</span>` : html`<button class="btn sm row-del ${app.ui.armed === `marktype-del:${k}` ? 'confirm' : ''}" data-action="marktype-del" data-type="${k}">${app.ui.armed === `marktype-del:${k}` ? '確定刪除？' : '刪除'}</button>`}</td>` : ''}</tr>`)}</tbody></table></div>
    ${pinnedCount(app.data) ? html`<p class="small"><a href="#/calendar">另有 ${pinnedCount(app.data)} 筆單筆指定 ›</a> <span class="muted">單筆指定的項目不跟著上面的選擇（「${modeLabel('broad')}」照指定）。</span></p>` : ''}
    <div class="actions"><input class="w220" type="text" id="new-marktype" placeholder="新類別名稱，例如：校外教學"><button class="btn" data-action="marktype-add">＋ 新增自訂類別</button></div>
    <p class="small muted">「${modeLabel('loose')}」固定不扣任何日子，不用選。新增的類別會出現在課表的標示工具裡，預設算節數；不要算的話在上面選「不算節數」。</p>
  </section>`;
}

/** 每一類二選一（使用者 2026-12-30）。off＝不算節數＝在 modeRules 裡（舊存檔的意思不變） */
const countSeg = (mode, type, label, off) => {
  const btn = (value, text, on) => html`<button type="button" data-action="rule" data-mode="${mode}" data-type="${type}" data-value="${value}" aria-pressed="${on}">${text}</button>`;
  return html`<span class="seg sm" role="group" aria-label="${label}：在${modeLabel(mode)}算不算節數">${btn('1', '算節數', !off)}${btn('', '不算節數', off)}</span>`;
};

/** 開學典禮、學生活動目前由判讀規則決定「照常上課」：仍可改，選了就以選擇為準（使用者 2026-12-29） */
const ruleNote = (cal, k) => ((k === 'opening' || k === 'activity') && cal.activity
  ? html`<div class="small rule-note">目前依行事曆判讀規則照常上課（算節數）；選「不算節數」後「學校活動一律照常上課」會關閉，以你的選擇為準。</div>` : '');

const WEEK_NOTE = '週數：開學週、休業式週按實際上課日算；週末補課另外加上。';
/** 行事曆判讀規則（清單第 17 項，使用者 2026-12-28）：逐條開關，預設全開；關掉的回到逐筆待確認 */
function calRulesCard(app) {
  const s = app.data.settings;
  const on = calRulesOf(s);
  return html`<section class="card" id="cal-rules" tabindex="-1">
    <div class="card-head"><h2>行事曆判讀規則 ${changed(s, 'calRules')}</h2></div>
    <p class="small">匯入行事曆時照這些規則自動判讀，不用逐筆確認。關掉某一條，那一類項目回到逐筆待確認。</p>
    <div class="toolbar">${pickAll('cal-rules', { what: '行事曆判讀規則', unit: '條' })}</div>
    <ul class="cal-rule-list" data-pick="cal-rules">${CAL_RULES.map((r) => html`<li><label class="cal-rule"><input type="checkbox" data-action="cal-rule" data-key="${r.key}" ${on[r.key] ? 'checked' : ''}><span><b>${r.label}</b><span class="small muted">${r.desc}</span></span></label></li>`)}</ul>
    <details class="cal-fixed"><summary class="small">固定原則（一律照做，不能關）</summary><ul class="small">${FIXED_CAL_PRINCIPLES.map((t) => html`<li>${t}</li>`)}</ul></details>
  </section>`;
}

/** 預設值就是學校規定；改過的寫「已改過」並可單獨還原（免學習方案第 5 點） */
const changed = (s, key) => (!isChanged(s, key) ? ''
  : html`<span class="changed"><span class="pill info">● 已改過</span> <button type="button" class="btn sm" data-action="default-restore" data-key="${key}">還原預設值</button></span>`);

/** 正式判定算法：影響全部頁面，放在分頁上面最顯眼的地方（第三批回饋第 26 項） */
function officialCard(app) {
  const rules = modeRulesOf(app.data);   // 含判讀規則決定的（學校活動不扣）
  const official = officialOf(app.data);
  const types = allMarkTypes(app.data);
  // 一類都沒勾時兩種算法沒有寬嚴之分可講
  const SPAN = deductedLabels(rules, types, 'broad').length ? ['應出席節數較少、較嚴格', '應出席節數較多、較寬鬆'] : ['目前每一類都算節數', '固定不扣行事曆類別'];
  // 設計稿 P09：兩種算法並排卡片，扣除項目用 ✓／— 對照（照目前勾選，改勾選跟著變）
  return html`<section class="card">
      <h2>正式判定用哪一種算法 ${changed(app.data.settings, 'officialMode')}</h2>
      <div class="mode-pick" role="radiogroup" aria-label="正式判定依哪一種算法">${MODES.map((key, i) => html`<label class="mode-opt${key === official ? ' on' : ''}">
        <span class="mode-opt-head"><input type="radio" name="officialMode" data-action="set" data-key="officialMode" value="${key}" ${key === official ? 'checked' : ''}><b>${modeLabel(key)}</b>${key === official ? html`<span class="pill ok">目前採用</span>` : ''}</span>
        <span class="small muted">${SPAN[i]}</span>
        <span class="mode-formula small">應出席節數 ＝ ${denominatorFormula(deductedLabels(rules, types, key))}</span>
      </label>`)}</div>
      <p class="small muted">${WEEK_NOTE}總覽、各頁、預警單與缺課明細表都依這一項。各類別在下面「不上課的類別」逐項選「算節數／不算節數」。</p>
    </section>`;
}

/** 科目與學分：合計驗算、每週節數、可直接修改的學分 */
function subjectCard(app, cls, result) {
  const stats = cls ? creditStats(app.data, cls) : null;
  if (!stats?.rows.length) return html`<section class="card"><h2>科目與學分</h2><div class="empty-state">匯入課表後會列出科目。</div></section>`;
  const teachers = new Map((result?.subjects ?? []).map((x) => [x.subject, x.teachers ?? []]));
  const anomalies = result?.anomalies ?? [];
  const unknown = new Set(anomalies.filter((a) => a.code === 'credits_unknown').map((a) => a.subject));
  const mismatch = new Map(anomalies.filter((a) => a.code === 'total_basis_mismatch').map((a) => [a.subject, a.message]));
  const doubts = totalDoubts(app.data, cls, result);
  const line = (tone, text, why) => html`<span class="pill ${tone}">${text}</span>${why ? html`<div class="small ${tone === 'info' ? 'muted' : 'st-warn'}">${why}</div>` : ''}`;
  // 原因直接寫在格子裡，手機也看得到（第三批回饋第 07 項）
  const status = (r) => (!r.credited ? line('info', '● 無學分', whyText(r.why, r.subject, app.data.settings.creditRules))
    : creditDoubt(r) || unknown.has(r.subject) ? line('warn', '! 需確認學分', creditDoubt(r))
      : doubts.has(r.subject) ? line('warn', '! 應出席節數待確認', doubts.get(r.subject))
        : mismatch.has(r.subject) ? line('warn', '! 照學分算與課表節數不同', mismatch.get(r.subject))
          : line('ok', r.source === 'settings' ? '✓ 手動設定' : r.source === 'opening' ? '✓ 依開學版課表' : '✓ 由課表推算'));
  const v = stats.version;
  return html`<section class="card" id="credit-stats">
    <div class="card-head"><h2>科目與學分（${cls.name}${homeroomOf(app.data, cls) ? `・導師${homeroomOf(app.data, cls)}` : ''}）</h2>${creditBadge(stats)}</div>
    <div class="toolbar">${pickAll('credited', { what: '納入檢核的科目', unit: '科', lead: '納入檢核' })}</div>
    <p class="small muted">${v ? `每週節數看的是課表版本 ${versionNo(stats.versions, v.id)}（${fmtDate(v.startDate, false)} 起）。` : ''}學分由課表每週節數推算，可直接改；不計學分的科目是 0（灰底），填大於 0 就會納入檢核。${stats.expected == null ? html`<a href="#/classes">到第 1 步設定年級</a>後才能核對應有學分。` : ''}</p>
    <div class="scroll" data-pick="credited"><table class="t stack stats-credit">
      <thead><tr><th>科目</th><th>任課</th><th>每週節數</th><th>學分</th><th>納入檢核</th><th>狀態</th></tr></thead>
      <tbody>${sortedRows(cls, stats.rows).map((r) => html`<tr class="${r.credited && r.credits == null ? 'row-warn' : r.credited ? '' : 'row-zero'}">
        <td class="td-head nw">${r.subject}${alsoAs(r)}</td><td data-label="任課">${(teachers.get(r.subject) ?? []).join('、')}</td><td class="nw" data-label="每週節數">${weeklyText(r.weekly)}</td>
        <td data-label="學分">${creditInput(r, cls)}</td><td class="nw" data-label="納入檢核">${creditedBox(r, { compact: true })}</td><td>${status(r)}</td></tr>`)}
        <tr class="tot"><td class="td-head">合計學分</td><td></td><td></td><td data-label="學分">${stats.total}</td><td></td><td></td></tr>
      </tbody></table></div>
  </section>`;
}

/**
 * 學分怎麼算（Issue #210；2026-12-28 審稿「這裡排版很亂」）：原本三張卡（規則清單在上、課名規則在中、
 * 說明寫「看下面」卻排在上面）併成一張：先兩行事實（每學期學分、計入的節次），再一個課名規則輸入框與一行說明。
 * 只看課表上的課名（各年級時段不同，時段表拿掉）。
 */
function creditRulesCard(app) {
  const s = app.data.settings;
  const r = creditRulesOf(s.creditRules);
  const per = semesterCreditsOf(s);
  return html`<section class="card credit-rules" id="credit-rules">
      <h2>學分怎麼算</h2>
      <h3>每學期應有學分 ${changed(s, 'semesterCredits')}</h3>
      <div class="sem-credits"><span></span><span class="small muted">上學期</span><span class="small muted">下學期</span>${[['1', '高一'], ['2', '高二'], ['3', '高三']].map(([g, l]) => html`<span>${l}</span>${[['1', '上'], ['2', '下']].map(([t, half]) => html`<input class="w80" type="number" min="1" max="60" value="${per[`${g}-${t}`]}" data-action="sem-credit" data-key="${g}-${t}" aria-label="${l}${half}學期應有學分">`)}`)}</div>
      <p class="small">三年合計 ${Object.values(per).reduce((a, b) => a + b, 0)}</p>
      <p class="small muted">只用來提醒某班學分對不上（依目前是上學期或下學期取用），不影響 1/3 判定。</p>
      <dl class="fact-rows">
        <div><dt>計入的節次</dt><dd>${countedText(s)}（在下面「計入的節次」改）</dd></div>
      </dl>
      <h3 class="sub-head">哪些課沒有學分 ${s.creditRules ? html`<span class="changed"><span class="pill info">● 已改過</span> <button type="button" class="btn sm" data-action="credit-rules-reset">還原預設值</button></span>` : ''}</h3>
      <label class="field grow">課名含這些字就不算學分（用頓號分開）<input type="text" class="grow" value="${r.keywords.join('、')}" data-action="credit-kw" placeholder="例如：彈性、充實、自主學習、社團、自治"></label>
      <p class="small muted">只看課表上的課名，不看排在星期幾、第幾節。沒有學分的課不會有 0 學分問題，不算進 1/3。某班有學分節數對不上年級標準時，在下面科目表把那一門課的「納入檢核」改掉就好，不用改規則。</p>
    </section>`;
}

function creditsTab(app, cls, result, scoped = {}) {
  const s = app.data.settings;
  return html`    ${creditRulesCard(app)}
    ${creditsPart(app, cls, result, scoped)}
    <section class="card">
      <h2>零星週與週數 ${changed(s, 'weekRule')}</h2>
      ${[['partialActual', '零星週按實際上課日算（預設）', '開學週、休業式週不滿一週時，只算實際有上課那幾天的節數；週中換課表的那一週也照實際節數；休業式下午不算'], ['count', '使用正式週數', '學分 × 指定週數']].map(([k, l, d]) => html`<label class="items-start check"><input class="mt4" type="radio" name="weekRule" data-action="set" data-key="weekRule" value="${k}" ${(s.weekRule === 'count' ? 'count' : 'partialActual') === k ? 'checked' : ''}><span>${l}${d ? html`<br><span class="small muted">${d}</span>` : ''}</span></label>`)}
      ${s.weekRule === 'count' ? html`<label class="check">週數<input class="w80" type="number" min="1" max="30" value="${s.weekCount ?? ''}" data-action="set-num" data-key="weekCount"></label>` : ''}
    </section>`;
}

/** 計入節次範圍（第 15 項）：預設第 1～7 節 */
function periodsCard(app) {
  const s = app.data.settings;
  const on = new Set(countedPeriodsOf(s));
  // 選項直接列出，不用按「修改」（使用者 2026-12-29）
  return html`<section class="card">
      <h2>計入的節次 ${changed(s, 'countedPeriods')}</h2>
      <p class="small muted">勾選的節次才算進應出席節數與缺課節數（缺課和應出席節數用同一把尺）。預設第 1～7 節；第 8 節固定不計入，第 0 節、第 9 節通常不計。</p>
      <div class="toolbar">${pickAll('counted', { what: '計入的節次', unit: '節' })}</div>
      <div class="period-pick" role="group" aria-label="計入的節次" data-pick="counted">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((p) => (LOCKED_UNCOUNTED_PERIODS.includes(p)
        ? html`<label class="check muted"><input type="checkbox" data-pick-skip disabled> 第 ${p} 節（固定不計）</label>`
        : html`<label class="check"><input type="checkbox" data-action="counted-period" data-p="${p}" ${on.has(p) ? 'checked' : ''}> 第 ${p} 節</label>`))}</div>
      <label class="field">停課半天與休業式的「上午」到第幾節<select class="short" data-action="am-last">${[1, 2, 3, 4, 5, 6].map((n) => html`<option value="${n}" ${s.amLast === n ? 'selected' : ''}>${n === 1 ? '只有第 1 節' : `第 1～${n} 節`}（下午＝第 ${n + 1}～7 節）</option>`)}</select></label>
      ${changed(s, 'amLast')}
      <p class="small muted">計入缺課的假別固定是曠課、事假（評量辦法第25條）與缺（本校規定），不能改。${MISSING_RULE}。</p>
    </section>`;
}

/** 學分是每班的設定：全校時先選班（第 1 項） */
function creditsPart(app, cls, result, scoped) {
  if (!scoped.cross) {
    const back = app.ui.creditFrom ? html`<div class="actions no-print"><button type="button" class="btn" data-action="credit-back">‹ 回各班清單</button></div>` : '';
    return html`${back}${subjectCard(app, cls, result)}`;
  }
  return classPicker((scoped.members ?? []), { title: '科目與學分（每班各自設定）', hint: '學分照各班課表推算，可逐班修改；✓ 沒問題，! 要看一下。點一班看那班的科目與學分。', note: (c) => creditState(app, c), action: 'credit-open' });
}

/** 一班的學分有沒有要看的地方：沒有＝✓，有＝! 加原因 */
export function creditState(app, c) {
  const warn = (why) => html`<span class="pill warn">! ${why}</span>`;
  const stats = creditStats(app.data, c);
  if (!stats.rows.length) return warn('還沒有課表');
  const chk = creditCheck(stats);
  if (['over', 'under', 'unfilled'].includes(chk.state)) return warn(chk.text);
  if (stats.rows.some((r) => r.credited && creditDoubt(r))) return warn('有科目需確認學分');
  const r = compute(app.data, c, app.rev);
  const codes = new Set((r?.anomalies ?? []).map((a) => a.code));
  if (codes.has('credits_unknown')) return warn('有科目需確認學分');
  if (r && !r.error && totalDoubts(app.data, c, r).size) return warn('應出席節數待確認');
  if (codes.has('total_basis_mismatch')) return warn('學分與課表節數不同');
  return html`<span class="pill ok">✓ 沒問題</span>`;
}

function remindTab(app) {
  const s = app.data.settings;
  const sorts = [['seat', '座號'], ['counted', '計入缺課節數多的在前'], ['near', '最接近 1/3 的在前']];
  return html`<section class="card">
      <h2>提醒</h2>
      <label class="field">「預警」門檻<select class="short" data-action="near">${[[1, 4], [1, 5], [1, 6]].map(([n, d]) => html`<option value="${n}/${d}" ${s.near.numerator === n && s.near.denominator === d ? 'selected' : ''}>≥ ${n}/${d}</option>`)}</select></label>
      ${changed(s, 'near')}
      <p class="small muted">缺課（曠課＋事假＋缺）達應出席節數 ${remindFor(s.near).numerator}/${remindFor(s.near).denominator} 為「提醒」、達 ${s.near.numerator}/${s.near.denominator} 為「預警」、達 1/3 為零分。「提醒」固定比「預警」低一級。</p>
      <label class="field">曠課（含缺）達幾節提示<input class="w100" type="number" min="1" value="${absentAlertOf(s.absentAlert)}" data-action="set-num" data-key="absentAlert"></label>
      ${changed(s, 'absentAlert')}
      <p class="small muted">預設 42 節，是評量辦法第26條「曠課累積達 42 節」應進行適性輔導的節數（進修部是 36 節）。本工具的累計含本校暫記的「缺」，是否達法定條件以轉曠後的紀錄為準。改這裡只改名單、紅底與報告的提示，不影響 1/3 判定。</p>
    </section>
    <section class="card">
      <h2>打開時先看什麼</h2>
      <div class="rule-summary" role="radiogroup" aria-label="打開時的範圍">${[['school', '全校', '每次打開都從全校看起'], ['last', '上次看的班', '回到上次在頁首選的那一班']].map(([k, l, dsc]) => html`<label class="items-start check"><input class="mt4" type="radio" name="defaultScope" data-action="set" data-key="defaultScope" value="${k}" ${(s.defaultScope ?? 'school') === k ? 'checked' : ''}><span><b>${l}</b><br><span class="small muted">${dsc}</span></span></label>`)}</div>
      ${changed(s, 'defaultScope')}
      <div class="rule-summary" role="radiogroup" aria-label="打開時的頁面">${[['home', '首頁'], ['results', '檢核結果'], ['todo', '待處理']].map(([k, l]) => html`<label class="check"><input type="radio" name="defaultPage" data-action="set" data-key="defaultPage" value="${k}" ${(s.defaultPage ?? 'home') === k ? 'checked' : ''}> 先看${l}</label>`)}</div>
      ${changed(s, 'defaultPage')}
      <label class="field">我是哪一班的導師（可不填）<select data-action="set" data-key="homeroomClass"><option value="">不指定（看全校）</option>${app.data.classes.map((c) => html`<option value="${c.name}" ${s.homeroomClass === c.name ? 'selected' : ''}>${c.name}</option>`)}</select></label>
      ${changed(s, 'homeroomClass')}
    </section>
    <section class="card">
      <h2>外觀</h2>
      <div class="actions">${themeSwitch(app.theme)}<span class="small muted">淺色、深色或跟著電腦設定；只記在這台電腦。</span></div>
    </section>
    <section class="card">
      <h2>名單顯示</h2>
      <label class="field">學生名單預設排序<select class="short" data-action="set" data-key="defaultSort">${sorts.map(([k, l]) => html`<option value="${k}" ${(s.defaultSort ?? 'seat') === k ? 'selected' : ''}>${l}</option>`)}</select></label>
      ${changed(s, 'defaultSort')}
      <label class="field">名單一次顯示<select class="short" data-action="set-num" data-key="listSize">${[30, 50, 100, 9999].map((n) => html`<option value="${n}" ${(s.listSize ?? 50) === n ? 'selected' : ''}>${n === 9999 ? '全部' : `${n} 人`}</option>`)}</select></label>
      ${changed(s, 'listSize')}
    </section>`;
}

function schoolTab(app) {
  const s = app.data.settings;
  return html`<section class="card">
      <h2>缺課明細表</h2>
      <label class="field">學校名稱（印在報表標題）<input type="text" value="${s.schoolName ?? ''}" data-action="set" data-key="schoolName" placeholder="例如：○○高級中學"></label>
      <label class="field">簽核欄（以頓號分隔）<input type="text" value="${s.signers ?? ''}" data-action="set" data-key="signers" placeholder="製表人、導師、教務處、學務處"></label>
      <label class="check"><input type="checkbox" data-action="set-check" data-key="schoolSummarySign" ${s.schoolSummarySign ? 'checked' : ''}>全校總表印簽核欄</label>
      <p class="small muted">全校總表預設不印。勾了才在最後一頁印一排：簽核欄有填就照填的名稱，空白時印製表人、生輔組長、學務主任、教務主任、校長。</p>
      <p class="small muted">計算引擎 ${ENGINE_VERSION}（報表上也會寫）。</p>
    </section>
    <section class="card">
      <h2>缺課明細表預設內容</h2>
      <p class="small muted">按「挑選缺課明細表項目…」時預先勾好的項目；沒有設定就是完整版。</p>
      <div class="pick-grid">${REPORT_SECTIONS.map((x) => html`<label class="check"><input type="checkbox" data-action="pick-sec" data-key="${x.key}" ${!Array.isArray(s.reportSections) || s.reportSections.includes(x.key) ? 'checked' : ''}>${x.label}</label>`)}</div>
      <div class="toolbar">${pickToggle('pick-all', Array.isArray(s.reportSections) ? REPORT_SECTIONS.filter((x) => s.reportSections.includes(x.key)).length : REPORT_SECTIONS.length, REPORT_SECTIONS.length, { what: '缺課明細表預設內容' })}</div>
      ${changed(s, 'reportSections')}
    </section>
    <section class="card">
      <h2>預警單本校附註</h2>
      <label class="field">印在預警單「三、說明」最後，前面加「本校附註：」。空白就不印，最多 ${SCHOOL_NOTE_MAX} 字。<textarea class="w-full" maxlength="${SCHOOL_NOTE_MAX}" data-action="warning-note" placeholder="例如：如有疑問，請於上班時間洽註冊組。">${s.warningNote ?? ''}</textarea></label>
    </section>`;
}

/** 匯入名單時的座號處理（第 15 項：原本在第 1 步的貼上框裡） */
function seatCard(app) {
  return html`<section class="card">
    <h2>匯入名單</h2>
    <label class="check"><input type="checkbox" data-action="set-check" data-key="autoSeat" ${app.data.settings.autoSeat ? 'checked' : ''}> 名單沒有座號時自動編號</label>
    ${changed(app.data.settings, 'autoSeat')}
  </section>`;
}

/** 授課標記：課名括號裡的這些字不算另一門課（src/subject-names.js） */
function markerCard(app) {
  const s = app.data.settings;
  return html`<section class="card">
    <h2>授課標記字樣 ${changed(s, 'deliveryMarkers')}</h2>
    <label class="field">課名括號裡的這些字不算另一門課（用頓號分開）。例如「體育(雙語)」和「體育」算同一科、學分相加。<input type="text" class="w-full" value="${(s.deliveryMarkers ?? DELIVERY_MARKERS).join('、')}" data-action="delivery-markers"></label>
  </section>`;
}

/** 缺曠代碼對照（第 15 項）：學校系統用了不同代碼時，對到既有假別；計入 1/3 的假別不變 */
function codesCard(app) {
  const own = Object.entries(codesOf(app.data));
  const builtin = Object.entries(ATTENDANCE_CODES);
  const opt = (sel = '') => Object.entries(ATTENDANCE_TYPE_LABELS).map(([k, l]) => html`<option value="${k}" ${k === sel ? 'selected' : ''}>${l}</option>`);
  return html`<section class="card">
    <h2>缺曠代碼對照</h2>
    <p class="small muted">匯入的缺曠檔格子裡寫的代碼。內建：${builtin.map(([c, t]) => `${c}＝${ATTENDANCE_TYPE_LABELS[t]}`).join('、')}。學校用了別的代碼時在這裡加，已匯入的缺曠檔會重新解析。</p>
    ${own.length ? html`<div class="scroll"><table class="t"><thead><tr><th scope="col">代碼</th><th scope="col">對到假別</th><th scope="col">操作</th></tr></thead>
      <tbody>${own.map(([c, t]) => html`<tr><td class="strong">${c}</td><td>${ATTENDANCE_TYPE_LABELS[t] ?? t}</td><td><button class="btn sm" data-action="attcode-del" data-code="${c}" aria-label="刪除代碼 ${c}">刪除</button></td></tr>`)}</tbody></table></div>` : ''}
    <div class="actions"><input class="w100" type="text" id="new-attcode" maxlength="4" placeholder="代碼" aria-label="新代碼"><select id="new-atttype" aria-label="對到假別">${opt('absent')}</select><button class="btn" data-action="attcode-add">＋ 加入對照</button></div>
  </section>`;
}

/** 使用者確認過的「單據寫法 → 課表科目」：之後匯入調課單只帶入建議，可在這裡刪除 */
function aliasCard(app) {
  const list = aliasesOf(app.data);
  const name = (ck) => app.data.school?.classes?.[ck]?.className ?? ck;
  return html`<section class="card">
    <h2>調課單科目對應</h2>
    <p class="small muted">你在匯入調課單時選「照單調課」確認過的寫法。下次同班遇到同一組，會先幫你選好，匯入前仍可改。</p>
    ${list.length ? html`<div class="scroll"><table class="t"><thead><tr><th scope="col">班級</th><th scope="col">單據寫</th><th scope="col">課表科目</th><th scope="col">操作</th></tr></thead>
      <tbody>${list.map((a, i) => html`<tr><td class="nw">${name(a.classKey)}</td><td>${a.hint}</td><td>${a.subject}</td><td><button class="btn sm" data-action="alias-delete" data-i="${i}" aria-label="刪除 ${a.hint} 對應 ${a.subject}">刪除</button></td></tr>`)}</tbody></table></div>` : html`<div class="empty-state">還沒有記住任何對應。</div>`}
  </section>`;
}

function backupTab(app) {
  return html`<section class="card" id="backup" tabindex="-1">
    <h2>備份與還原</h2>
    <p class="small muted">${app.mode === 'folder' ? `資料自動存在資料夾「${app.store?.name ?? ''}」，並在「備份」子資料夾保留最近 ${retentionOf(app.data).keep} 份。` : app.mode === 'demo' ? '範例資料不會存檔。' : '手動存檔模式：修改後請下載存檔。'}</p>
    <div class="actions"><button class="btn" data-action="export-backup" ${app.mode === 'demo' ? 'disabled' : ''}>${fileLabel('backup')}</button>${fileButton('backup', '從備份還原…', '.json,application/json')}</div>
    <p class="small muted">學期日期在「第 3 步 學期與行事曆」設定。還原時先出預覽，確認後才取代目前資料。</p>
  </section>`;
}

/** 備份保留份數與天數：只能比預設多 */
function retentionCard(app) {
  const s = app.data.settings;
  const r = retentionOf(app.data);
  const select = (key, choices, now, unit) => html`<select class="short" data-action="set-num" data-key="${key}">${choices.map((n, i) => html`<option value="${n}" ${now === n ? 'selected' : ''}>${n} ${unit}${i ? '' : '（預設）'}</option>`)}</select>`;
  return html`<section class="card">
    <h2>備份保留份數</h2>
    <label class="field">最近的備份保留 ${select('backupKeep', BACKUP_KEEP_CHOICES, r.keep, '份')}</label>
    ${changed(s, 'backupKeep')}
    <label class="field">更早的每天留一份，保留 ${select('backupDays', BACKUP_DAY_CHOICES, r.days, '天')}</label>
    ${changed(s, 'backupDays')}
    <p class="small muted">資料夾模式才有自動備份。只能比預設多；調小後，之後存檔時超過的舊備份會刪掉。</p>
  </section>`;
}

/** 每一頁最上方固定的還原列（使用者 2026-12-30） */
function resetBar(app, tab, plan) {
  const n = plan.changes.length;
  return html`<div class="reset-bar no-print">${n ? html`<span class="pill info">● 這頁有 ${n} 項不是預設值</span>` : html`<span class="small muted">✓ 這頁${plan.extras.length ? '的設定' : ''}都是預設值</span>`}
    <button type="button" class="btn" data-action="reset-open" data-value="${tab}" ${n || plan.extras.length ? '' : 'disabled'}>本頁還原預設值</button></div>`;
}

/** 還原前的確認：列出「目前 → 改回」，自己填的內容另外勾 */
function resetDialog(app, tab, plan) {
  if (app.ui.resetDlg !== tab) return '';
  const title = SETTINGS_TABS.find(([k]) => k === tab)[1];
  const picked = new Set(app.ui.resetPick ?? []);
  return html`<div class="dialog-back no-print" data-action="reset-backdrop"><div class="dialog reset-dialog" role="dialog" aria-modal="true" aria-labelledby="reset-title">
    <header><h2 id="reset-title">把「${title}」頁還原預設值？</h2></header>
    <div class="body">
      ${plan.changes.length ? html`<h3>會改回預設的設定</h3><table class="t stack"><thead><tr><th scope="col">設定</th><th scope="col">目前</th><th scope="col">改回</th></tr></thead>
        <tbody>${plan.changes.map((c) => html`<tr><td class="td-head td-full l">${c.label}</td><td class="l" data-label="目前">${c.from}</td><td class="l strong" data-label="改回">${c.to}</td></tr>`)}</tbody></table>` : html`<p class="small muted">這頁的設定都是預設值。</p>`}
      ${plan.extras.length ? html`<h3>你自己填的內容（預設保留，要清掉才勾）</h3><div>${plan.extras.map((x) => html`<label class="check items-start reset-extra"><input class="mt4" type="checkbox" data-action="reset-pick" data-id="${x.id}" ${picked.has(x.id) ? 'checked' : ''}><span>${x.label}<br><span class="small muted">${x.hint}</span></span></label>`)}</div>` : ''}
      ${plan.warning ? html`<div class="note warn">! ${plan.warning}</div>` : ''}
      <p class="small muted">匯入的名冊、課表、缺曠、調課單和手動登記都不會動到。</p>
    </div>
    <footer><button type="button" class="btn" data-action="reset-cancel">取消</button><button type="button" class="btn primary" data-action="reset-confirm" data-value="${tab}">還原</button></footer>
  </div></div>`;
}

/** 這區改過幾項 */
export const changedCount = (s, tab) => (SECTION_KEYS[tab] ?? []).filter((k) => isChanged(s, k)).length;

export function settingsView(app, cls, result, scoped = {}) {
  const want = TAB_ALIAS[app.ui.setTab] ?? app.ui.setTab;
  const tab = SETTINGS_TABS.some(([k]) => k === want) ? want : 'rules';
  const s = app.data.settings;
  const plan = resetPlan(app.data, tab, app.theme);
  const body = tab === 'rules' ? html`${officialCard(app)}${calRulesCard(app)}${fixedSettingsCard(app)}${fixedNewDialog(app)}${rulesTab(app)}${periodsCard(app)}${creditsTab(app, cls, result, scoped)}${rulebookCard(app)}`
    : tab === 'remind' ? remindTab(app) : tab === 'school' ? html`${schoolTab(app)}${finalWaitCard(app)}` : tab === 'import' ? html`${myRulesCard(app)}${seatCard(app)}${markerCard(app)}${codesCard(app)}${aliasCard(app)}` : html`${unlockCard({ ...(app.termInfo ?? {}), readOnly: !!app.termInfo?.oldTerm, armed: app.ui.armed === 'term-unlock' ? 1 : app.ui.armed === 'term-unlock-2' ? 2 : 0 })}${dataPlaceCard(app)}${backupTab(app)}${decisionLogCard(app)}${proofCard(app, app.data.semester?.label ?? '')}${retentionCard(app)}${wipeCards(app, {
      calendar: fileButton('ics', '重新匯入行事曆…', '.ics,text/calendar'),
      moves: fileButton('mv', '匯入調課單…', '.docx'),
      timetable: fileButton('tt', '匯入課表…', '.docx'),
      attendance: attFileButton(false, '匯入缺曠…'),
      roster: fileButton('roster', '匯入名冊…', ROSTER_FILES),
    })}`;
  return html`<div class="page">
    ${stepHead(null, '設定', '改了會立即重算，報表會記下用的規則；每個設定分頁都可以還原預設值。')}
    <div class="set-layout">
    <div class="set-nav no-print" role="tablist" aria-label="設定" aria-orientation="vertical">${SETTINGS_TABS.map(([k, l]) => { const c = changedCount(s, k); return html`<button role="tab" aria-selected="${tab === k}" data-action="ui" data-key="setTab" data-value="${k}"><b>${l}${c ? html` <span class="pill info" title="這區有 ${c} 項改過">● ${c}</span>` : ''}</b><span class="small">${TAB_DESC[k]}</span></button>`; })}</div>
    <div class="set-body">
    ${resetBar(app, tab, plan)}
    ${body}
    </div></div>
    ${resetDialog(app, tab, plan)}
    ${rulesDialog(app)}
  </div>`;
}
