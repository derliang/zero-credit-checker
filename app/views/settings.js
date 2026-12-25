// 計算設定與備份：各模式扣除項目、零星週、警示門檻、科目學分、備份與還原（學期日期在第 3 步）
import { MARK_TYPES, ENGINE_VERSION } from '../../src/index.js';
import { html, modeLabel } from '../ui.js';
import { allMarkTypes, subjectOrder } from '../model.js';
import { stepHead, fileButton } from './shell.js';
import { pinnedCount } from './deductions.js';

const DESC = { holiday: '國定假日、補假、放假', typhoon: '颱風、地震等停課', exam: '期中考、期末考', mock: '學測模擬考等', activity: '校慶、運動會等學生活動（可逐節標）', opening: '開學日第1～3節（行事曆有「始業式」時依行事曆）', closing: '休業式當天全日' };

export function settingsView(app, cls, result) {
  const s = app.data.settings;
  const types = allMarkTypes(app.data);
  const subs = result ? [...result.subjects.map((x) => ({ name: x.subject, credits: x.credits, src: x.creditsSource, teachers: x.teachers, credited: true })), ...(result.nonCreditSubjects ?? []).map((n) => ({ name: n, credited: false }))] : [];
  const order = cls ? subjectOrder(cls) : () => 0;
  subs.sort((a, b) => order(a.name) - order(b.name));
  const credAnom = new Set((result?.anomalies ?? []).filter((a) => a.code === 'credits_unknown').map((a) => a.subject));
  const mism = new Map((result?.anomalies ?? []).filter((a) => a.code === 'total_basis_mismatch').map((a) => [a.subject, a.message]));
  return html`<div class="page">
    ${stepHead(null, '計算設定與備份', '決定三種算法的總節數各扣除哪些節次。修改後所有判定立即重算，報表會記下使用的規則。', html`<button class="btn" data-action="settings-reset">${app.ui.armed === 'settings-reset' ? '再按一次還原預設' : '扣除規則還原預設'}</button>`)}
    <div class="cols">
      <section class="card main">
        <h2>總節數要扣除的節次</h2>
        <p class="small">總節數 ＝ 學分 × 學期涵蓋週數（開學週、休業式週不滿一週也算整週）− 勾選的扣除節數。預設：表定上課節數不扣；應上課節數扣假期、颱風假、始業式第1～3節、休業式全日；實際上課節數再扣考試、模擬考、學校活動。</p>
        <div class="scroll"><table class="t stack"><thead><tr><th>扣除類別</th>${['narrow', 'broad', 'loose'].map((m) => html`<th style="text-align:center">${modeLabel(m)}</th>`)}<th></th></tr></thead>
          <tbody>${Object.entries(types).map(([k, l]) => html`<tr><td class="td-head td-full"><div class="strong">${l}</div><div class="small muted">${DESC[k] ?? '自訂類別'}</div></td>
            ${['narrow', 'broad', 'loose'].map((m) => html`<td data-label="${modeLabel(m)}" style="text-align:center"><label class="check" style="justify-content:center;min-width:44px;min-height:44px"><input type="checkbox" aria-label="${l} 在${modeLabel(m)}扣除" data-action="rule" data-mode="${m}" data-type="${k}" ${s.modeRules[m].includes(k) ? 'checked' : ''}></label></td>`)}
            <td class="td-end">${k in MARK_TYPES ? '' : html`<button class="btn sm row-del ${app.ui.armed === `marktype-del:${k}` ? 'confirm' : ''}" data-action="marktype-del" data-type="${k}">${app.ui.armed === `marktype-del:${k}` ? '確定刪除？' : '刪除'}</button>`}</td></tr>`)}</tbody></table></div>
        ${pinnedCount(app.data) ? html`<p class="small"><a href="#/calendar">另有 ${pinnedCount(app.data)} 筆單筆指定 ›</a> <span class="muted">單筆指定的項目不跟著上面的「實際上課」欄。</span></p>` : ''}
        <div class="actions"><input type="text" id="new-marktype" placeholder="新類別名稱，例如：校外教學" style="width:220px"><button class="btn" data-action="marktype-add">＋ 新增自訂類別</button></div>
        <p class="small muted">新增的類別會出現在課表的標示工具裡。表定上課節數依學期週數計，預設不扣任何節次。三種算法的扣除應逐層包含，才能保證 實際 ≤ 應上 ≤ 表定。</p>
      </section>
      <div class="side" style="display:flex;flex-direction:column;gap:24px">
        <section class="card" id="backup" tabindex="-1">
          <h2>備份與還原</h2>
          <p class="small muted">${app.mode === 'folder' ? `資料自動存在資料夾「${app.store?.name ?? ''}」，並在「備份」子資料夾保留最近 10 份。` : app.mode === 'demo' ? '範例資料不會存檔。' : '手動存檔模式：修改後請下載存檔。'}</p>
          <div class="actions"><button class="btn" data-action="export-backup" ${app.mode === 'demo' ? 'disabled' : ''}>匯出備份</button>${fileButton('backup', '從備份還原…', '.json,application/json')}</div>
          <p class="small muted">學期日期在「第 3 步 學期與行事曆」設定。還原時先出預覽，確認後才取代目前資料。</p>
        </section>
        <section class="card">
          <h2>證據報告</h2>
          <label class="field">學校名稱（印在報表標題）<input type="text" value="${s.schoolName ?? ''}" data-action="set" data-key="schoolName" placeholder="例如：○○高級中學"></label>
          <label class="field">簽核欄（以頓號分隔）<input type="text" value="${s.signers ?? ''}" data-action="set" data-key="signers" placeholder="製表人、導師、教務處、學務處"></label>
          <p class="small muted">計算引擎 ${ENGINE_VERSION}（報表上也會寫）。</p>
        </section>
        <section class="card">
          <h2>零星週與週數</h2>
          ${[['whole', '零星週算整週（預設）', '開學週、休業式週不滿一週也以整週計，例：3 學分、學期跨 21 週＝63 節'], ['count', '使用正式週數', '學分 × 指定週數']].map(([k, l, d]) => html`<label class="check" style="align-items:flex-start"><input type="radio" name="weekRule" data-action="set" data-key="weekRule" value="${k}" ${(s.weekRule === 'count' ? 'count' : 'whole') === k ? 'checked' : ''} style="margin-top:3px"><span>${l}${d ? html`<br><span class="small muted">${d}</span>` : ''}</span></label>`)}
          ${s.weekRule === 'count' ? html`<label class="check">週數<input type="number" min="1" max="30" value="${s.weekCount ?? ''}" data-action="set-num" data-key="weekCount" style="width:80px"></label>` : ''}
        </section>
        <section class="card">
          <h2>警示</h2>
          <label class="field">「接近」門檻<select data-action="near">${[[1, 4], [1, 5], [1, 6]].map(([n, d]) => html`<option value="${n}/${d}" ${s.near.numerator === n && s.near.denominator === d ? 'selected' : ''}>≥ ${n}/${d}</option>`)}</select></label>
          <label class="field">曠課累計提示（節）<input type="number" min="1" value="${s.absentAlert}" data-action="set-num" data-key="absentAlert" style="width:100px"></label>
          <p class="small muted">計入的節次：第 1～7 節（第 0 節、輔導課、課後營隊不計）。</p>
        </section>
      </div>
    </div>
    <section class="card">
      <div class="card-head"><h2>科目與學分（${cls?.name ?? ''}）</h2><span class="small muted">學分由課表每週節數推算；單雙週科目無法推算時請手動填</span></div>
      ${subs.length ? html`<div class="scroll"><table class="t">
        <thead><tr><th>科目</th><th>任課</th><th>學分</th><th>納入檢核</th><th>狀態</th></tr></thead>
        <tbody>${subs.map((x) => { const set = cls.subjectSettings[x.name] ?? {};
          return html`<tr><td class="strong">${x.name}</td><td>${(x.teachers ?? []).join('、')}</td>
            <td><input type="number" min="0" max="20" value="${set.credits ?? x.credits ?? ''}" placeholder="?" aria-label="${x.name} 學分" data-action="subj-credits" data-subject="${x.name}" style="width:80px" ${x.credited ? '' : 'disabled'}></td>
            <td><label class="check"><input type="checkbox" data-action="subj-credited" data-subject="${x.name}" ${x.credited ? 'checked' : ''}> ${x.credited ? '納入' : '不計（無學分）'}</label></td>
            <td>${!x.credited ? html`<span class="pill info">● 無學分</span>` : credAnom.has(x.name) ? html`<span class="pill danger">✕ 無法推算學分，請填寫</span>` : mism.has(x.name) ? html`<span class="pill warn" title="${mism.get(x.name)}">! 學分×週數與課表節數不同</span>` : x.src === 'settings' ? html`<span class="pill ok">✓ 手動設定</span>` : html`<span class="pill ok">✓ 由課表推算</span>`}</td></tr>`; })}</tbody>
      </table></div>` : html`<div class="empty-state">匯入課表後會列出科目。</div>`}
    </section>
  </div>`;
}
