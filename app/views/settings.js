// 計算設定與備份（四個分頁籤，DESIGN.md §5 第 25 輪頁面規則）：扣除節次、週數與學分、警示與報告、備份與還原
import { MARK_TYPES, ENGINE_VERSION, MODES, deductionText } from '../../src/index.js';
import { html, modeLabel, fmtDate, officialOf } from '../ui.js';
import { allMarkTypes } from '../model.js';
import { stepHead, fileButton } from './shell.js';
import { pinnedCount } from './deductions.js';
import { creditStats, weeklyText, versionNo, SEMESTER_CREDITS } from '../credits.js';
import { creditBadge, creditInput, creditedBox, sortedRows } from './creditstats.js';

const DESC = { holiday: '國定假日、補假、放假', typhoon: '颱風、地震等停課（可只停上午或下午）', exam: '期中考、期末考（可逐節標：考完照常上課的節次不勾）', mock: '學測模擬考等', activity: '校慶、運動會等學生活動（可逐節標）', opening: '開學日第1～3節（行事曆有「始業式」時依行事曆）', closing: '休業式當天上午（下午放學沒有課，固定不計，不受勾選影響）' };
export const SETTINGS_TABS = [['rules', '扣除節次'], ['credits', '週數與學分'], ['report', '警示與報告'], ['backup', '備份與還原']];

/** 扣除節次上方的說明：照實際勾選寫，改了勾選跟著變 */
export function ruleSummary(modeRules, types) {
  return MODES.map((m) => ({ key: m, mode: modeLabel(m), text: deductionText(modeRules, types, m) }));
}

function rulesTab(app) {
  const s = app.data.settings;
  const types = allMarkTypes(app.data);
  const official = officialOf(app.data);
  const mark = (m) => (m === official ? '（正式）' : '');
  const weeksText = s.weekRule === 'count' ? '指定的週數' : '學期涵蓋週數（開學週、休業式週不滿一週也算整週）';
  const custom = Object.keys(types).some((k) => !(k in MARK_TYPES));   // 沒有自訂類別就不顯示「操作」欄
  return html`<section class="card">
      <h2>正式判定依哪一種算法</h2>
      <p class="small">總覽、各頁、預警單、證據報告與缺課二分之一提示都依這一項。下面寫的扣除內容是目前的勾選，改勾選會跟著變。</p>
      <div class="rule-summary" role="radiogroup" aria-label="正式判定依哪一種算法">${ruleSummary(s.modeRules, types).map((x) => html`<label class="check" style="align-items:flex-start"><input type="radio" name="officialMode" data-action="set" data-key="officialMode" value="${x.key}" ${x.key === official ? 'checked' : ''} style="margin-top:3px"><span><b>${x.mode}</b><br><span class="small muted">${x.text}</span></span></label>`)}</div>
    </section>
    <section class="card">
    <div class="card-head"><h2>總節數要扣除的節次</h2><button class="btn sm" data-action="settings-reset">${app.ui.armed === 'settings-reset' ? '再按一次還原預設' : '扣除規則還原預設'}</button></div>
    <p class="small">總節數 ＝ 學分 × ${weeksText} − 勾選的扣除節數。休業式當天下午放學、沒有課，「${modeLabel('broad')}」「${modeLabel('narrow')}」固定扣除。</p>
    <div class="scroll"><table class="t stack"><thead><tr><th>扣除類別</th>${MODES.map((m) => html`<th>${modeLabel(m)}${mark(m)}</th>`)}${custom ? html`<th>操作</th>` : ''}</tr></thead>
      <tbody>${Object.entries(types).map(([k, l]) => html`<tr><td class="td-head td-full l"><div class="strong">${l}</div><div class="small muted">${DESC[k] ?? '自訂類別'}</div></td>
        ${MODES.map((m) => html`<td data-label="${modeLabel(m)}"><label class="check" style="justify-content:center;min-width:44px;min-height:44px"><input type="checkbox" aria-label="${l} 在${modeLabel(m)}扣除" data-action="rule" data-mode="${m}" data-type="${k}" ${s.modeRules[m].includes(k) ? 'checked' : ''}></label></td>`)}
        ${custom ? html`<td class="td-end">${k in MARK_TYPES ? html`<span class="small muted">內建</span>` : html`<button class="btn sm row-del ${app.ui.armed === `marktype-del:${k}` ? 'confirm' : ''}" data-action="marktype-del" data-type="${k}">${app.ui.armed === `marktype-del:${k}` ? '確定刪除？' : '刪除'}</button>`}</td>` : ''}</tr>`)}</tbody></table></div>
    ${pinnedCount(app.data) ? html`<p class="small"><a href="#/calendar">另有 ${pinnedCount(app.data)} 筆單筆指定 ›</a> <span class="muted">單筆指定的項目不跟著上面的勾選（「${modeLabel('broad')}」「${modeLabel('narrow')}」都照指定）。</span></p>` : ''}
    <div class="actions"><input type="text" id="new-marktype" placeholder="新類別名稱，例如：校外教學" style="width:220px"><button class="btn" data-action="marktype-add">＋ 新增自訂類別</button></div>
    <p class="small muted">新增的類別會出現在課表的標示工具裡。三種算法的扣除應逐層包含，才能保證 ${MODES.map(modeLabel).join(' ≤ ')}。</p>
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
  const status = (r) => (!r.credited ? html`<span class="pill info">● 無學分</span>`
    : r.credits == null || unknown.has(r.subject) ? html`<span class="pill danger">✕ 無法推算學分，請填寫</span>`
      : mismatch.has(r.subject) ? html`<span class="pill warn" title="${mismatch.get(r.subject)}">! 照學分算與課表節數不同</span>`
        : r.source === 'settings' ? html`<span class="pill ok">✓ 手動設定</span>` : html`<span class="pill ok">✓ 由課表推算</span>`);
  const v = stats.version;
  return html`<section class="card" id="credit-stats">
    <div class="card-head"><h2>科目與學分（${cls.name}）</h2>${creditBadge(stats)}</div>
    <p class="small muted">${v ? `每週節數看的是課表版本 ${versionNo(stats.versions, v.id)}（${fmtDate(v.startDate, false)} 起）。` : ''}學分由課表每週節數推算，可直接改；不計學分的科目是 0，填大於 0 就會納入檢核。${stats.expected == null ? html`<a href="#/classes">到第 1 步設定年級</a>後才能核對應有學分。` : ''}</p>
    <div class="scroll"><table class="t stack stats-credit">
      <thead><tr><th>科目</th><th>任課</th><th>每週節數</th><th>學分</th><th>納入檢核</th><th>狀態</th></tr></thead>
      <tbody>${sortedRows(cls, stats.rows).map((r) => html`<tr class="${r.credited && r.credits == null ? 'row-warn' : ''}">
        <td class="td-head nw">${r.subject}</td><td data-label="任課">${(teachers.get(r.subject) ?? []).join('、')}</td><td class="nw" data-label="每週節數">${weeklyText(r.weekly)}</td>
        <td data-label="學分">${creditInput(r, cls)}</td><td class="nw">${creditedBox(r)}</td><td>${status(r)}</td></tr>`)}
        <tr class="tot"><td class="td-head">合計學分</td><td></td><td></td><td data-label="學分">${stats.total}</td><td></td><td></td></tr>
      </tbody></table></div>
  </section>`;
}

function creditsTab(app, cls, result) {
  const s = app.data.settings;
  return html`<section class="card">
      <h2>每週學分規則（檢核用）</h2>
      <ul class="rule-summary small">
        <li><b>高一</b>每學期 ${SEMESTER_CREDITS[1]} 學分；<b>高二、高三</b>每學期 ${SEMESTER_CREDITS[2]} 學分；三年合計 182 學分。</li>
        <li>每天第 8、9 節不算學分。</li>
        <li>彈性學習、自治活動、社團、自主學習等課程不計學分。</li>
      </ul>
    </section>
    ${subjectCard(app, cls, result)}
    <section class="card">
      <h2>零星週與週數</h2>
      ${[['whole', '零星週算整週（預設）', '開學週、休業式週不滿一週也以整週計，例：3 學分、學期跨 21 週＝63 節'], ['count', '使用正式週數', '學分 × 指定週數']].map(([k, l, d]) => html`<label class="check" style="align-items:flex-start"><input type="radio" name="weekRule" data-action="set" data-key="weekRule" value="${k}" ${(s.weekRule === 'count' ? 'count' : 'whole') === k ? 'checked' : ''} style="margin-top:3px"><span>${l}${d ? html`<br><span class="small muted">${d}</span>` : ''}</span></label>`)}
      ${s.weekRule === 'count' ? html`<label class="check">週數<input type="number" min="1" max="30" value="${s.weekCount ?? ''}" data-action="set-num" data-key="weekCount" style="width:80px"></label>` : ''}
    </section>`;
}

function reportTab(app) {
  const s = app.data.settings;
  return html`<section class="card">
      <h2>警示</h2>
      <label class="field">「預警」門檻<select data-action="near">${[[1, 4], [1, 5], [1, 6]].map(([n, d]) => html`<option value="${n}/${d}" ${s.near.numerator === n && s.near.denominator === d ? 'selected' : ''}>≥ ${n}/${d}</option>`)}</select></label>
      <p class="small muted">缺課（曠課＋事假＋缺）達總節數 1/5 為「提醒」、達上面的門檻（預設 1/4）為「預警」、達 1/3 為零分。</p>
      <label class="field">停課半天與休業式的「上午」到第幾節<select data-action="am-last">${[1, 2, 3, 4, 5, 6].map((n) => html`<option value="${n}" ${s.amLast === n ? 'selected' : ''}>第 1～${n} 節（下午＝第 ${n + 1}～7 節）</option>`)}</select></label>
      <label class="field">曠課累計提示（節）<input type="number" min="1" value="${s.absentAlert}" data-action="set-num" data-key="absentAlert" style="width:100px"></label>
      <p class="small muted">計入的節次：第 1～7 節（第 0 節、輔導課、課後營隊不計）。</p>
    </section>
    <section class="card">
      <h2>證據報告</h2>
      <label class="field">學校名稱（印在報表標題）<input type="text" value="${s.schoolName ?? ''}" data-action="set" data-key="schoolName" placeholder="例如：○○高級中學"></label>
      <label class="field">簽核欄（以頓號分隔）<input type="text" value="${s.signers ?? ''}" data-action="set" data-key="signers" placeholder="製表人、導師、教務處、學務處"></label>
      <p class="small muted">計算引擎 ${ENGINE_VERSION}（報表上也會寫）。</p>
    </section>`;
}

function backupTab(app) {
  return html`<section class="card" id="backup" tabindex="-1">
    <h2>備份與還原</h2>
    <p class="small muted">${app.mode === 'folder' ? `資料自動存在資料夾「${app.store?.name ?? ''}」，並在「備份」子資料夾保留最近 10 份。` : app.mode === 'demo' ? '範例資料不會存檔。' : '手動存檔模式：修改後請下載存檔。'}</p>
    <div class="actions"><button class="btn" data-action="export-backup" ${app.mode === 'demo' ? 'disabled' : ''}>匯出備份</button>${fileButton('backup', '從備份還原…', '.json,application/json')}</div>
    <p class="small muted">學期日期在「第 3 步 學期與行事曆」設定。還原時先出預覽，確認後才取代目前資料。</p>
  </section>`;
}

export function settingsView(app, cls, result) {
  const tab = SETTINGS_TABS.some(([k]) => k === app.ui.setTab) ? app.ui.setTab : 'rules';
  return html`<div class="page">
    ${stepHead(null, '計算設定與備份', '這一頁是計算的依據：修改後所有判定立即重算，報表會記下使用的規則。')}
    <div class="tabs big no-print" role="tablist" aria-label="計算設定">${SETTINGS_TABS.map(([k, l]) => html`<button role="tab" aria-selected="${tab === k}" data-action="ui" data-key="setTab" data-value="${k}">${l}</button>`)}</div>
    ${tab === 'rules' ? rulesTab(app) : tab === 'credits' ? creditsTab(app, cls, result) : tab === 'report' ? reportTab(app) : backupTab(app)}
  </div>`;
}
