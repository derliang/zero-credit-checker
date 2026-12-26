// 匯入預覽對話框（DESIGN.md §4，Issue #10）：行事曆 ICS、Word 課表、Word 調課單、缺曠 .xls、備份檔。
// 選好檔案就開對話框；按「套用」前不改動任何資料，Esc 或取消＝放棄。
import { html, fmtDate, periodLabel, readableDates, modeLabel, officialOf } from '../ui.js';
import { LEAVE_TYPES as LEAVE } from '../../src/index.js';
import { SCOPES, normalizeData } from '../model.js';
import { attendanceCoverage } from '../dashboard.js';
import { defaultTimetableChoice, planTimetableImport, timetablePublishDate, calendarImportChanges } from '../school.js';
import { versionNo } from '../credits.js';
import { attPreview, failedFiles } from './attendance.js';
import { carryBlock } from './deductions.js';
import { KIND_NAME, rosterFileCandidates, defaultRosterChoice } from '../importbatch.js';

const SEV = { error: 'danger', warning: 'warn', info: 'info' };
const DEC = { holiday: '放假', typhoon: '天災停課', exam: '考試', mock: '模擬考', activity: '活動停課', makeup: '補課', ignore: '略過', semesterStart: '開學日', semesterEnd: '休業式', opening: '始業式' };

/** 目前開著的匯入對話框（同時只有一個）；沒有就回傳空字串 */
export function importDialog(app) {
  const p = app.ui.imp ?? {};
  let d = null;
  if (p.tt) d = ttPreview(app, p.tt);
  else if (p.mv) d = mvPreview(app, p.mv);
  else if (p.ics) d = icsPreview(app, p.ics);
  else if (p.att) d = attPreview(app, p.att);
  else if (p.roster) d = rosterFilePreview(app, p.roster);
  else if (p.folder) d = folderPreview(app, p.folder);
  else if (p.busy) d = { title: '讀取中', sub: '', pills: '', body: html`<div class="note info" role="status">● ${p.busy}</div>`, note: '沒有改動任何資料。', apply: '' };
  else if (p.backup) d = backupPreview(app, p.backup);
  else if (p.changes) d = changesView(p.changes, modeLabel(officialOf(app.data)));
  else if (p.error) d = { kind: 'error', title: '無法匯入', sub: '', pills: '', body: p.failed?.length > 1 ? failedFiles(p.failed) : html`<div class="note danger">✕ ${p.error}</div>`, note: '沒有改動任何資料。', apply: '' };
  if (!d) return '';
  return html`<div class="dialog-back" data-action="import-backdrop">
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="imp-title">
      <header>
        <div class="row"><h2 id="imp-title" tabindex="-1">${d.title}</h2><button class="btn ghost sm" data-action="import-clear" aria-label="關閉">✕</button></div>
        ${d.sub ? html`<span class="small muted">${d.sub}</span>` : ''}
        ${d.pills ? html`<div class="actions">${d.pills}</div>` : ''}
      </header>
      <div class="body">${p.error && d.kind !== 'error' ? html`<div class="note danger">✕ ${p.error}</div>` : ''}${p.next ? html`<div class="note info import-next">● 套用後接著預覽${KIND_NAME[p.next.kind]}（${p.next.files.length} 個檔案）。${p.next.next ? `之後還有：${laterKinds(p.next.next)}。按「取消」後面的都不匯入。` : '按「取消」兩種都不匯入。'}</div>` : ''}${d.body}</div>
      <footer><span class="small muted">${d.note}</span><button class="btn" data-action="import-clear">${d.close ?? (d.apply ? '取消' : '關閉')}</button>${p.next ? html`<button class="btn" data-action="import-next">略過${KIND_NAME[p.kind] ?? '調課單'}，看${KIND_NAME[p.next.kind]}</button>` : ''}${d.apply}</footer>
    </section>
  </div>`;
}

const WHY = { same_no: '學號已在名單上', same_name: '同班已有同名', same_seat: '同班同座號、又沒有學號可比對', no_class: '檔案沒寫班名，先在「班級與學生」新增班級再匯入' };

/** 名單檔預覽：逐班勾選要加入的學生；讀不準的列與重複的人都列出來 */
function rosterFilePreview(app, roster) {
  const { groups, skipped } = rosterFileCandidates(app.data, roster);
  const chosen = new Set(app.ui.impRoster ?? defaultRosterChoice(app.data, groups));
  const picked = groups.filter((g) => chosen.has(g.key));
  const n = picked.reduce((a, g) => a + g.students.length, 0);
  return {
    title: '匯入學生名單：先確認再套用',
    sub: roster.fileName ?? '',
    pills: html`<span class="pill ok">✓ 可加入 ${groups.length} 班</span>${skipped.length ? html`<span class="pill info">● 重複略過 ${skipped.length}</span>` : ''}${roster.problems.length ? html`<span class="pill warn">! 讀不準 ${roster.problems.length} 列</span>` : ''}`,
    body: html`
      <p class="small muted">勾選要加入名單的班級；只讀學號、座號、姓名。班級還沒建立的會新增為「整班」檢核。</p>
      ${roster.notes.map((t) => html`<div class="note warn">! ${t}</div>`)}
      ${roster.problems.length ? html`<h3>讀不準、沒有匯入的列</h3><div class="scroll"><table class="t"><thead><tr><th>位置</th><th>原因</th></tr></thead>
        <tbody>${roster.problems.map((p) => html`<tr class="row-warn"><td class="nw">${p.where}</td><td>${p.reason}</td></tr>`)}</tbody></table></div>` : ''}
      ${groups.length ? html`<div class="toolbar"><button class="btn sm" data-action="roster-all" data-value="1" ${picked.length === groups.length ? 'disabled' : ''}>全選</button><button class="btn sm" data-action="roster-all" data-value="" ${picked.length ? '' : 'disabled'}>全部不選</button><span class="small muted">已勾 ${picked.length}／${groups.length} 班</span></div>` : html`<div class="note info">● 沒有可以加入的學生。</div>`}
      ${groups.map((g) => html`<div>
        <label class="check"><input type="checkbox" data-action="roster-choose" data-key="${g.key}" ${chosen.has(g.key) ? 'checked' : ''}> <span class="strong">${g.name}</span> <span class="small muted">加入 ${g.students.length} 人${g.classId ? '' : '（新增班級）'}${g.unnamed ? '（檔案沒寫班名，加到目前的班級）' : ''}</span></label>
        <details><summary class="small" style="min-height:40px;cursor:pointer">看 ${g.name} 的 ${g.students.length} 位</summary>
          <div class="scroll"><table class="t"><thead><tr><th class="num">座號</th><th>學號</th><th>姓名</th></tr></thead>
          <tbody>${g.students.map((s) => html`<tr><td class="num">${s.seat ?? ''}</td><td>${s.studentNo}</td><td>${s.name}</td></tr>`)}</tbody></table></div></details></div>`)}
      ${skipped.length ? html`<details><summary class="strong" style="min-height:40px;cursor:pointer">重複或無法加入、略過的學生（${skipped.length}）</summary>
        <div class="scroll"><table class="t"><thead><tr><th>班級</th><th class="num">座號</th><th>姓名</th><th>原因</th></tr></thead>
        <tbody>${skipped.map((s) => html`<tr><td>${s.className}</td><td class="num">${s.seat ?? ''}</td><td>${s.name}</td><td class="small">${WHY[s.reason] ?? s.reason}</td></tr>`)}</tbody></table></div></details>` : ''}`,
    note: '按套用前不會改動任何資料。已在名單上的學生不會重複加入，也不會被改掉或刪除。',
    apply: html`<button class="btn primary" data-action="roster-apply" ${n ? '' : 'disabled'}>加入 ${n} 位學生</button>`,
  };
}

const laterKinds = (next) => { const names = []; for (let n = next; n; n = n.next) names.push(KIND_NAME[n.kind]); return names.join('、'); };

/** 整個資料夾：列出每個檔案判定的種類，勾選的才依序開預覽 */
function folderPreview(app, folder) {
  const usable = folder.items.filter((i) => i.kind);
  const unknown = folder.items.filter((i) => !i.kind);
  const chosen = new Set(app.ui.impFolder ?? []);
  return {
    title: '匯入整個資料夾：先確認要匯入哪些檔',
    sub: folder.name,
    pills: html`<span class="pill ok">✓ 認得 ${usable.length} 個</span>${unknown.length ? html`<span class="pill warn">! 不匯入 ${unknown.length} 個</span>` : ''}`,
    body: html`
      <p class="small muted">勾選的檔案會依「課表 → 行事曆 → 名單 → 調課單 → 缺曠檔」的順序，一個一個開預覽；每一步按套用才寫入。檔案只在這台電腦讀取，不會傳到任何地方。</p>
      ${usable.length ? html`<div class="toolbar"><button class="btn sm" data-action="folder-all" data-value="1" ${chosen.size === usable.length ? 'disabled' : ''}>全選</button><button class="btn sm" data-action="folder-all" data-value="" ${chosen.size ? '' : 'disabled'}>全部不選</button><span class="small muted">已勾 ${chosen.size}／${usable.length} 個</span></div>
        <div class="scroll"><table class="t"><thead><tr><th>匯入</th><th>檔案</th><th>種類</th><th>內容</th></tr></thead>
        <tbody>${usable.map((i) => html`<tr><td><input type="checkbox" data-action="folder-choose" data-key="${i.id}" ${chosen.has(i.id) ? 'checked' : ''} aria-label="匯入 ${i.path}"></td><td>${i.path}</td><td class="nw">${KIND_NAME[i.kind]}</td><td class="small">${i.detail ?? ''}</td></tr>`)}</tbody></table></div>`
    : html`<div class="note warn">! 這個資料夾裡沒有認得出的檔案。</div>`}
      ${unknown.length ? html`<h3>不匯入的檔案</h3><div class="scroll"><table class="t"><thead><tr><th>檔案</th><th>原因</th></tr></thead>
        <tbody>${unknown.map((i) => html`<tr class="row-warn"><td>${i.path}</td><td class="small">${i.reason}</td></tr>`)}</tbody></table></div>` : ''}`,
    note: '按下面的按鈕只會開預覽，不會改動資料。',
    apply: html`<button class="btn primary" data-action="folder-start" ${chosen.size ? '' : 'disabled'}>依序預覽 ${chosen.size} 個檔</button>`,
  };
}

/** 匯入（調課單、缺曠檔）套用後：新變成「預警」或「已達」的學生 */
function changesView({ list, held }, official) {
  const people = new Set(list.map((x) => x.studentId)).size;
  const n = (rank) => list.filter((x) => x.rank === rank).length;
  return {
    title: '這次匯入後新變成「預警」或「已達」',
    sub: `${people} 人・${list.length} 科次`,
    pills: html`${n(2) ? html`<span class="pill danger">✕ 新增已達 ${n(2)}</span>` : ''}${n(1) ? html`<span class="pill warn">! 新增預警 ${n(1)}</span>` : ''}`,
    body: html`<div class="scroll"><table class="t stack"><thead><tr><th>班級</th><th>學生</th><th>科目</th><th class="num">缺課／總節數</th><th>狀態</th></tr></thead>
      <tbody>${list.map((x) => html`<tr><td data-label="班級">${x.className}</td><td class="td-head strong">${x.seat ?? ''} ${x.name}</td><td data-label="科目">${x.subject}</td><td class="num" data-label="缺課／總節數">${x.missed}／${x.total}</td><td>${x.rank === 2 ? html`<span class="pill danger">✕ 已達</span>` : html`<span class="pill warn">! 預警</span>`}</td></tr>`)}</tbody></table></div>
      ${held ? html`<div class="note warn">! 另有 ${held} 人次暫停判定，沒辦法比較，不在清單裡。</div>` : ''}`,
    note: `匯入已經完成。缺課／總節數是正式判定的「${official}」。`,
    close: '關閉',
    apply: html`<button class="btn primary" data-action="changes-dashboard">看缺曠儀表板</button>`,
  };
}

function warnList(ws) {
  if (!ws?.length) return '';
  return html`<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:4px">${ws.map((w) => html`<li class="note ${SEV[w.severity] ?? 'info'}">${w.severity === 'error' ? '✕' : w.severity === 'warning' ? '!' : '●'} ${w.message}</li>`)}</ul>`;
}

function icsPreview(app, cal) {
  const sem = cal.semester;
  const review = cal.reviewItems ?? [];
  const accepted = new Set(app.ui.impIcsAccept ?? []);
  const auto = cal.items.filter((i) => i.accepted);
  const n = auto.length + accepted.size;
  const fromFile = sem && cal.semesterSource !== 'existing';
  const ignored = (cal.items ?? []).filter((i) => i.decision === 'ignore');
  const outside = (cal.stats.events ?? 0) - (cal.stats.inSemester ?? 0);
  const picked = review.filter((i) => accepted.has(srcOf(i))).length;
  const { removed, held } = sem ? calendarImportChanges(app.data, cal, { acceptedSources: [...accepted] }) : { removed: [], held: [] };   // 沒有學期不能套用
  // 超過 8 筆先列前 8 筆，可展開看全部（展開狀態記在 ui，勾選重繪後不會收回）
  const names = (list, key) => {
    const all = !!app.ui[key];
    const text = (all ? list : list.slice(0, 8)).map((m) => `${fmtDate(m.date, false)} ${m.label ?? ''}`.trim()).join('、');
    if (list.length <= 8) return text;
    return html`${text}${all ? '' : ` 等 ${list.length} 筆`} <button class="dash-link" data-action="ui-toggle" data-key="${key}" aria-expanded="${all}">${all ? '收合' : `看全部 ${list.length} 筆`}</button>`;
  };
  return {
    title: '匯入行事曆：先確認再套用',
    sub: `${cal.fileName ?? ''}${cal.calendarName ? `・${cal.calendarName}` : ''}`,
    pills: html`<span class="pill ok">✓ 自動採用 ${auto.length}</span><span class="pill warn">! 待確認 ${review.length}</span><span class="pill info">● 略過 ${cal.stats.ignored}</span>`,
    body: html`
      <p class="small muted">開學日、休業式、假日、考試會自動判讀；不確定的標黃，勾選要採用的項目。標記存成全校一份，依年級、班級套到各班。</p>
      ${fromFile ? html`<div class="toolbar"><span class="strong">學期</span>
        <label class="check">開學日<input type="date" id="ics-start" data-action="ics-sem" value="${sem.startDate}"></label>
        <label class="check">休業式<input type="date" id="ics-end" data-action="ics-sem" value="${sem.endDate}"></label>
        <span class="small muted">由「${sem.startEvent ?? ''}」與「${sem.endEvent ?? ''}」判讀，請確認</span></div>` : (sem
        ? html`<div class="note info">● 檔案裡沒有開學日與休業式，沿用已設定的學期 ${fmtDate(sem.startDate, false)}～${fmtDate(sem.endDate, false)} 判讀。</div>`
        : html`<div class="note warn">! 檔案裡沒有開學日與休業式，也還沒設定學期，讀不出任何項目。請先在「學期與行事曆」填寫開學日與休業式，再匯入一次。</div>`)}
      ${!sem ? html`<div class="note info ics-removed">● 目前不能套用，原有的行事曆標記維持不變。</div>` : removed.length ? html`<div class="note warn ics-removed">! 套用後會移除原有的 ${removed.length} 筆行事曆標記（這個檔案裡沒有）：${names(removed, 'impIcsAllRemoved')}。手動新增、改過、在清單按「採用」的會保留。</div>`
        : html`<div class="note info ics-removed">● 套用後不會移除任何原有的行事曆標記。</div>`}
      ${held.length ? html`<div class="note warn">! 原本採用中的 ${held.length} 筆沒有勾選，套用後會改成待確認、不再扣除：${names(held, 'impIcsAllHeld')}。要保留請在下面勾選。</div>` : ''}
      ${sem ? carryBlock(app, cal) : ''}
      ${warnList(sem ? cal.warnings : cal.warnings.filter((w) => w.code !== 'calendar_no_semester'))}
      ${review.length ? html`<h3>待確認（勾選要採用的項目）</h3>
        <p class="small muted">目前採用中的項目已先勾好；取消勾選就不再扣除。</p>
        <div class="toolbar"><button class="btn sm" data-action="ics-all" data-value="1" ${picked === review.length ? 'disabled' : ''}>全選</button><button class="btn sm" data-action="ics-all" data-value="" ${picked ? '' : 'disabled'}>全部不選</button><span class="small muted">已勾 ${picked}／${review.length} 筆</span></div>
        <div class="scroll"><table class="t"><thead><tr><th>採用</th><th>日期</th><th>判讀</th><th>名稱</th><th>理由</th><th>適用</th><th>節次</th></tr></thead>
        <tbody>${review.map((i) => { const src = srcOf(i); return html`<tr class="row-warn"><td><input type="checkbox" data-action="ics-accept" data-src="${src}" ${accepted.has(src) ? 'checked' : ''} aria-label="採用 ${i.event.summary}"></td>
          <td class="nw">${fmtDate(i.startDate)}</td><td class="nw">${DEC[i.decision] ?? i.decision}</td><td>${i.event.summary}</td><td class="small">${i.reason ?? ''}</td><td class="small">${scope(i)}</td><td class="small">${i.periods?.length ? i.periods.join('、') : '整天'}</td></tr>`; })}</tbody></table></div>` : ''}
      <details ${review.length ? '' : 'open'}><summary class="strong" style="min-height:40px;cursor:pointer">自動採用的項目（${auto.length}）</summary>
        <div class="scroll"><table class="t"><thead><tr><th>日期</th><th>判讀</th><th>名稱</th><th>適用</th><th>節次</th></tr></thead>
        <tbody>${auto.map((i) => html`<tr><td class="nw">${fmtDate(i.startDate)}${i.endDate !== i.startDate ? `～${fmtDate(i.endDate)}` : ''}</td><td>${DEC[i.decision] ?? i.decision}</td><td>${i.event.summary}</td><td class="small">${scope(i)}</td><td class="small">${i.periods?.length ? i.periods.join('、') : '整天'}</td></tr>`)}</tbody></table></div></details>
      ${ignored.length ? html`<details><summary class="strong" style="min-height:40px;cursor:pointer">略過的項目（${ignored.length}）：不扣任何節數</summary>
        <div class="scroll"><table class="t"><thead><tr><th>日期</th><th>名稱</th><th>略過理由</th></tr></thead>
        <tbody>${ignored.map((i) => html`<tr><td class="nw">${fmtDate(i.startDate)}${i.endDate !== i.startDate ? `～${fmtDate(i.endDate)}` : ''}</td><td>${i.event.summary}</td><td class="small">${i.reason ?? ''}</td></tr>`)}</tbody></table></div></details>` : ''}
      ${outside > 0 ? html`<p class="small muted">另有 ${outside} 個事件不在學期起訖內，沒有列出。</p>` : ''}`,
    note: '按套用前不會改動任何資料。沒勾選的待確認項目之後可在清單按「採用」。重新匯入時，手動新增、改過、在清單按「採用」、刪掉的都維持原樣；這裡勾選過的會先幫你勾好。',
    apply: html`<button class="btn primary" data-action="ics-apply" ${sem ? '' : 'disabled'}>套用 ${n} 個標記${removed.length ? `、移除 ${removed.length} 筆` : ''}</button>`,
  };
}
const srcOf = (i) => i.source;   // 與標記的來源代碼相同（classifyCalendar 產生；沒有 UID 的事件用雜湊）
const scope = (i) => (i.classes?.length ? i.classes.join('、') : i.grades?.length ? i.grades.map((g) => ({ 10: '高一', 11: '高二', 12: '高三' })[g] ?? g).join('、') : '全部班級');

function ttPreview(app, tt) {
  const chosen = new Set(app.ui.impTtClasses ?? defaultTimetableChoice(app.data, tt));
  const warnN = tt.classes.filter((c) => c.warnings?.some((w) => w.severity !== 'info')).length;
  const bad = (tt.skipped ?? []).filter((s) => s.reason !== '非高中部班級');
  const { startDate, endDate } = app.data.semester;
  const sem = startDate && endDate ? { startDate, endDate } : null;
  const versionsOf = (ck) => app.data.school?.classes?.[ck]?.timetableVersions ?? [];
  // 已經有課表的班：這次是「新增版本」，可以另外指定生效日
  const adding = tt.classes.some((c) => versionsOf(c.classKey).length);
  const published = timetablePublishDate(tt, sem);
  const typed = app.ui.impTtFrom ?? '';
  const badFrom = !!typed && (sem ? typed < sem.startDate || typed > sem.endDate : typed < '2000-01-01');
  const from = badFrom ? '' : typed;
  const plan = planTimetableImport(app.data, tt, sem, from);
  const same = plan.filter((p) => p.status === 'conflict');
  const unchanged = plan.filter((p) => p.status === 'same').length;
  const needDate = plan.filter((p) => p.status === 'needdate').length;
  const movedN = plan.filter((p) => p.moved.length).length;
  const newVersions = plan.filter((p) => !p.duplicate && p.status !== 'needdate').length;
  const choice = app.ui.impTtReplace;
  const option = (value, text) => html`<label class="check"><input type="radio" name="tt-replace" data-action="tt-replace" data-value="${value}" ${choice === value ? 'checked' : ''}> ${text}</label>`;
  const ask = same.length ? html`<div class="note warn tt-same" role="radiogroup" aria-label="同一生效日的舊版本"><span class="strong">! ${same.length} 班已經有同一生效日、內容不同的課表，要取代舊版本嗎？</span>
      <div>${same.slice(0, 10).map((p) => `${p.tc.className}${p.at ? `（${fmtDate(p.at, false)} 起）` : ''}`).join('、')}${same.length > 10 ? ` 等 ${same.length} 班` : ''}</div>
      ${from ? '' : html`<div class="small">要保留舊版本、另外新增一版：在上面改這次課表的生效日。</div>`}
      ${option('replace', '取代舊版本（舊版本刪除，在網站上手動改過的格子也一起換掉）')}
      ${option('keep', '兩份都保留（日期重疊，相關班級會暫停判定，要到課表頁刪掉一份）')}</div>` : '';
  const fromField = adding ? html`<div class="toolbar"><label class="check">這次課表的生效日<input type="date" id="tt-from" value="${typed || published || ''}" data-action="tt-from" ${sem ? html`min="${sem.startDate}" max="${sem.endDate}"` : ''}></label></div>
      <p class="small muted">預填這份課表的發布日（檔內備註與檔名上最新的日期），可以改。班級備註寫了新日期的照備註；其他班（內容沒改的也一樣）從這天起各新增一版。</p>
      ${badFrom ? html`<div class="note warn">! 生效日 ${typed} 不在學期內，沒有採用。</div>` : ''}
      ${needDate ? html`<div class="note warn">! 這份課表的備註和檔名都沒有日期：${needDate} 班已經有課表，填了生效日才能套用。</div>` : ''}
      ${unchanged ? html`<div class="note info">● ${unchanged} 班已經匯入過，不會重複新增。要另外記成新的一版，請改上面的生效日。</div>` : ''}
      ${movedN ? html`<div class="note info">● ${movedN} 班原有的版本來自較晚發布的課表，會改成從那份的發布日起。</div>` : ''}` : '';
  const effective = (p) => {
    if (p.status === 'needdate') return '—';
    const date = p.status === 'same' ? p.like?.startDate : p.startDate;
    return date ? `${fmtDate(date)} 起` : '整學期';
  };
  const versionLine = (p) => {
    const stored = versionsOf(p.tc.classKey);
    const moved = p.moved.map((m) => html`<div class="muted">● 版本 ${versionNo(stored, m.id)} 改成 ${fmtDate(m.to, false)} 起</div>`);
    if (p.status === 'conflict') return html`<div>! 同一生效日已有舊版本</div>${moved}`;
    if (!stored.length) return '';
    if (p.status === 'needdate') return html`<div>! 請在上面填生效日</div>`;
    if (p.status === 'same') {
      const no = p.like?.id ? versionNo(stored, p.like.id) : 0;
      return html`<div class="muted">● ${no ? `已經匯入過（版本 ${no}）` : '和前一份相同'}，不重複新增</div>${moved}`;
    }
    return html`<div class="muted">新增一個版本${p.at ? `（${fmtDate(p.at, false)} 起）` : ''}</div>${moved}`;
  };
  return {
    title: adding ? '新增班級課表：先確認再套用' : '匯入課表：先確認再套用',
    sub: `${tt.fileName ?? ''}${tt.academicYear ? `・${tt.academicYear} 學年度第 ${tt.term ?? ''} 學期` : ''}`,
    pills: html`<span class="pill ok">✓ 讀到 ${tt.classes.length} 班</span>${warnN ? html`<span class="pill warn">! ${warnN} 班有提醒</span>` : ''}${bad.length ? html`<span class="pill danger">✕ ${bad.length} 張表無法讀取</span>` : ''}`,
    body: html`
      <p class="small muted">整份讀入，建立全校每天的正式課表（調課單也會套用在全校課表上）。已經有課表的班是新增一個版本，舊版本和檔案裡沒有的班不動。勾「整班檢核」＝這班全部學生都檢核；只挑幾位學生請到「班級與學生」。</p>
      ${warnList(tt.warnings.filter((w) => !w.className))}
      ${fromField}
      ${ask}
      <div class="scroll"><table class="t"><thead><tr><th>班級</th><th>導師</th><th>生效</th><th>整班檢核</th><th>檢查</th></tr></thead>
        <tbody>${plan.map((p) => { const c = p.tc; const exist = app.data.classes.find((x) => x.classKey === c.classKey);
          const ws = (c.warnings ?? []).filter((w) => w.severity !== 'info');
          const cls = ws.some((w) => w.severity === 'error') ? 'row-danger' : ws.length ? 'row-warn' : '';
          return html`<tr class="${cls}">
          <td class="strong nw">${c.className}</td><td class="nw">${c.homeroomTeacher ?? ''}</td>
          <td class="nw">${effective(p)}</td>
          <td><label class="check"><input type="checkbox" data-action="tt-choose" data-key="${c.classKey}" ${chosen.has(c.classKey) ? 'checked' : ''} aria-label="${c.className} 整班檢核"> <span class="small muted">${exist?.scope === 'students' ? `已挑 ${exist.trackedStudentIds?.length ?? 0} 人` : exist ? `目前${SCOPES[exist.scope] ?? ''}` : ''}</span></label></td>
          <td class="small">${versionLine(p)}${ws.length ? ws.map((w) => html`<div>${w.severity === 'error' ? '✕' : '!'} ${w.message}</div>`) : html`<span class="pill ok">✓ 無問題</span>`}</td></tr>`; })}
          ${bad.map((s) => html`<tr class="row-danger"><td class="strong">${s.className ?? `第 ${s.tableIndex} 張表`}</td><td>—</td><td>—</td><td class="muted">—</td><td class="small">✕ ${s.reason}，這班不會建立；請檢查原始檔</td></tr>`)}</tbody></table></div>`,
    note: needDate ? '請先填這次課表的生效日。按套用前不會改動任何資料。'
      : same.length && !choice ? '請先選擇要不要取代舊版本。按套用前不會改動任何資料。'
      : !chosen.size && !app.data.classes.some((c) => (c.scope ?? 'class') !== 'none') ? '還沒選要檢核的班，套用後要到「班級與學生」設定。按套用前不會改動任何資料。'
      : '按套用前不會改動任何資料。',
    apply: html`<button class="btn primary" data-action="tt-apply" ${tt.classes.length && !needDate && (!same.length || choice) ? '' : 'disabled'}>${needDate ? '套用：請先填生效日' : adding ? (newVersions ? `套用：${newVersions} 班新增課表版本` : '套用：沒有新版本') : `套用：建立 ${tt.classes.length} 班課表`}${chosen.size ? `（檢核 ${chosen.size} 班）` : ''}</button>`,
  };
}

function mvPreview(app, mv) {
  const confirmed = new Set(app.ui.impMvConfirm ?? []);
  const restored = new Set(app.ui.impMvRestore ?? []);
  const off = (r) => r.deleted && !restored.has(r.key);   // 先前刪除過、這次沒勾加回
  // 同一張單之前匯入過的那一筆（原訂、改訂、科目都相同）
  const same = (m) => `${m.from?.date}#${m.from?.period}>${m.to?.date}#${m.to?.period}|${m.subject ?? ''}`;
  const saved = (r) => (r.from && r.to && !r.deleted ? (app.data.school?.classes?.[r.classKey]?.moves ?? []).find((m) => same(m) === same(r)) : null);
  const acked = (r) => r.status === 'mismatch' && !!saved(r)?.confirmed;
  const live = mv.rows.filter((r) => !off(r));
  const deletedN = mv.rows.filter((r) => r.deleted).length;
  // 預設列有 0 學分檢核對象的班級，加上摘要算到的異常列（不管哪一班，#138）；其他班可切換顯示（全部都會存進全校調課）
  const shown = (r) => r.tracked || r.unmatched || r.deleted || (!['ok', 'cancelled'].includes(r.status) && !acked(r));
  const otherN = mv.rows.filter((r) => !shown(r)).length;
  const rows = app.ui.mvShowOthers ? mv.rows : mv.rows.filter(shown);
  const st = (r) => off(r) ? ['info', '● 先前刪除過，不會加回'] : acked(r) ? ['ok', '✓ 已匯入，你已確認'] : saved(r) && !saved(r).pending && r.status !== 'mismatch' ? ['info', '● 已匯入過'] : r.status === 'ok' ? (r.targetWarning ? ['warn', '! 相符，但改訂節次原本有課'] : ['ok', '✓ 可套用']) : r.status === 'cancelled' ? ['info', '● 取消調課'] : r.status === 'mismatch' ? ['warn', `! ${r.message}`] : ['danger', `✕ ${r.message}`];
  const okN = live.filter((r) => r.status === 'ok').length;
  const badN = live.filter((r) => !['ok', 'cancelled', 'mismatch'].includes(r.status)).length;
  const misN = live.filter((r) => r.status === 'mismatch' && !acked(r)).length;
  const haveN = live.filter(saved).length;
  return {
    title: '匯入調課單：先確認再套用',
    sub: `${mv.fileName ?? ''}・${mv.rows.length} 筆${rows.length !== mv.rows.length ? `（列出 0 學分檢核對象的班 ${rows.length} 筆）` : ''}`,
    pills: html`<span class="pill ok">✓ 可套用 ${okN}</span>${misN ? html`<span class="pill warn">! ${live.some((r) => r.struck) ? '要確認' : '簡稱不符'} ${misN}</span>` : ''}${badN ? html`<span class="pill danger">✕ 無法套用 ${badN}</span>` : ''}${deletedN ? html`<span class="pill info">● 先前刪除過 ${deletedN}</span>` : ''}${haveN ? html`<span class="pill info">● 已匯入過 ${haveN}</span>` : ''}`,
    body: html`
      <p class="small muted">依日期＋節次對照全校課表。簡稱不符（或原始檔有刪除線）的可勾「依日期節次套用」；沒勾的存成「待確認」，之後在「調課單」確認。</p>
      ${deletedN ? html`<p class="small muted">標「先前刪除過」的列是你之前按「刪除」的，預設不加回；要加回請勾「仍要加回」。</p>` : ''}
      ${failedFiles(mv.failed)}
      ${mv.unmatched.length ? html`<div class="note warn">✕ ${mv.unmatched.length} 張調課單對不到課表，裡面的調課不會套用：<ul>${mv.unmatched.map((u) => html`<li>${mv.many ? `${u.fileName}：` : ''}第 ${u.tableIndex} 張表：${u.reason ?? `班級欄「${u.text ?? '讀不到'}」・${u.count} 筆`}</li>`)}</ul>請確認課表已匯入、班名開頭和課表一致。</div>` : ''}
      ${mv.missing?.length ? html`<div class="note warn"><span class="strong">! 之前從同一張單匯入的 ${mv.missing.length} 筆調課，這次的檔案裡沒有：</span>
        <ul>${mv.missing.slice(0, 12).map((m) => html`<li>${m.className} ${m.subject ?? ''}：${fmtDate(m.from.date)} ${periodLabel(m.from.period)} → ${fmtDate(m.to.date)} ${periodLabel(m.to.period)}</li>`)}${mv.missing.length > 12 ? html`<li>⋯ 另外 ${mv.missing.length - 12} 筆</li>` : ''}</ul>
        <label class="check"><input type="checkbox" data-action="ui-check" data-key="impMvDropMissing" ${app.ui.impMvDropMissing ? 'checked' : ''}> 這次是更正版，一併刪除這 ${mv.missing.length} 筆（不勾就保留）</label></div>` : ''}
      ${warnList(mv.warnings)}
      ${otherN ? html`<label class="check small"><input type="checkbox" data-action="ui-check" data-key="mvShowOthers" ${app.ui.mvShowOthers ? 'checked' : ''}> 顯示其他班（${otherN} 筆，沒有 0 學分檢核對象；一樣會存進全校調課）</label>` : ''}
      <div class="scroll"><table class="t" style="min-width:760px"><thead><tr>${mv.many ? html`<th>檔案</th>` : ''}<th>班級</th><th>單據科目</th><th>原訂</th><th>改訂</th><th>課表上這節</th><th>檢核</th><th>確認</th></tr></thead>
        <tbody>${rows.map((r) => { const [c, t] = st(r); return html`<tr class="${c === 'danger' ? 'row-danger' : c === 'warn' ? 'row-warn' : ''}">
          ${mv.many ? html`<td class="small">${r.fileName}</td>` : ''}<td class="nw">${r.className}</td><td class="strong">${r.subject ?? ''}</td><td class="nw">${r.from ? `${fmtDate(r.from.date)} ${periodLabel(r.from.period)}` : '—'}</td><td class="nw">${r.to ? `${fmtDate(r.to.date)} ${periodLabel(r.to.period)}` : '—'}</td>
          <td>${r.timetableSubject ?? '—'}</td><td class="small">${t}${r.targetWarning ? html`<div>${r.targetWarning}</div>` : ''}</td>
          <td>${r.deleted ? html`<label class="check small"><input type="checkbox" data-action="mv-restore" data-id="${r.key}" ${restored.has(r.key) ? 'checked' : ''}> 仍要加回</label>` : ''}${r.status === 'mismatch' && !off(r) && !acked(r) ? html`<label class="check small"><input type="checkbox" data-action="mv-confirm" data-id="${r.key}" ${confirmed.has(r.key) ? 'checked' : ''}> 依日期節次套用</label>` : ''}</td></tr>`; })}</tbody></table></div>`,
    note: '按套用前不會改動任何資料。無法套用的不會套用，請檢查課表版本。',
    apply: html`<button class="btn primary" data-action="mv-apply">套用 ${okN + live.filter((r) => confirmed.has(r.key) || acked(r)).length} 筆調課</button>`,
  };
}

/** 還原前後要對照的幾個數字 */
function dataDigest(data) {
  const classes = data.classes ?? [];
  let last = '';
  try { for (const v of attendanceCoverage(data).values()) { const to = v.ranges.at(-1)?.to ?? ''; if (to > last) last = to; } } catch { last = ''; }
  return {
    classes: classes.length,
    students: classes.reduce((n, c) => n + (c.students?.length ?? 0), 0),
    last: last ? fmtDate(last, false) : '沒有匯入',
    moves: Object.values(data.school?.classes ?? {}).reduce((n, sc) => n + (sc.moves?.length ?? 0), 0),
    roll: classes.reduce((n, c) => n + (c.absences ?? []).filter((a) => a.source === '週課表補登').length, 0),
  };
}

function backupPreview(app, b) {
  const now = dataDigest(app.data);
  const then = dataDigest(normalizeData(structuredClone(b.data)));
  const row = (label, k) => html`<tr class="${now[k] === then[k] ? '' : 'row-warn'}"><td>${label}</td><td class="num">${now[k]}</td><td class="num">${then[k]}</td></tr>`;
  const unsaved = app.mode === 'manual' ? app.manualDirty : 0;
  return {
    title: '從備份還原：先確認再套用',
    sub: b.fileName,
    pills: html`<span class="pill info">存檔時間 ${b.savedAt ? new Date(b.savedAt).toLocaleString('zh-TW', { hour12: false }) : '—'}</span>`,
    body: html`<div class="note warn">! 還原會取代目前所有資料。${app.mode === 'folder' ? '還原前會先在資料夾的「備份」子資料夾留一份目前的資料。' : ''}</div>
      <div class="scroll"><table class="t"><thead><tr><th>項目</th><th>目前</th><th>備份</th></tr></thead>
        <tbody>${row('班級', 'classes')}${row('學生', 'students')}${row('缺曠最後日期', 'last')}${row('調課筆數', 'moves')}${row('補登筆數', 'roll')}</tbody></table></div>
      ${unsaved ? html`<div class="note danger">✕ 目前有 ${unsaved} 項修改還沒下載。請先下載存檔，才能還原。<div class="actions"><button class="btn" data-action="manual-download">下載目前的存檔</button></div></div>` : ''}`,
    note: '按套用前不會改動任何資料。',
    apply: html`<button class="btn primary" data-action="backup-apply" ${unsaved ? 'disabled' : ''}>以這份備份取代目前資料</button>`,
  };
}

const LV = { ok: ['', '●'], warn: ['warn', '!'], skip: ['info', '–'], error: ['danger', '✕'] };

/** 請假貼上的預覽（貼上即預覽，DESIGN.md §4〈貼上即預覽〉） */
export function leavePreviewView(pv) {
  if (!pv) return html`<div class="empty-state small">貼上後這裡會立刻顯示每一節對到的科目。</div>`;
  if (!pv.rows.length) return html`<div class="empty-state small">沒有讀到資料列。</div>`;
  const errs = pv.rows.filter((r) => r.level === 'error' && !r.untracked);
  const untracked = [];
  const seenU = new Set();
  for (const r of pv.rows) if ((r.level === 'untracked' || r.untracked) && r.student && !seenU.has(r.student.id)) { seenU.add(r.student.id); untracked.push(r); }
  const multi = pv.multi;
  const addBtn = (r) => html`<button class="btn sm" data-action="leave-track" data-class="${r.cls.id}" data-id="${r.student.id}">加入並設為檢核對象</button>`;
  return html`<div class="actions"><span class="pill ok">✓ 可套用 ${pv.ok + pv.warn} 節</span>${pv.warn ? html`<span class="pill warn">! 其中 ${pv.warn} 節該節沒課（會記錄、不計入）</span>` : ''}${pv.untracked ? html`<span class="pill warn">! ${pv.untracked} 人不在 0 學分檢核對象</span>` : ''}${pv.skip ? html`<span class="pill info">● 略過 ${pv.skip} 節</span>` : ''}${errs.length ? html`<span class="pill danger">✕ 無法套用 ${errs.length} 列</span>` : ''}</div>
    ${untracked.length ? html`<div class="note warn">! ${untracked.slice(0, 3).map((r) => `「${r.student.name}」（${r.cls.name}）`).join('、')}${untracked.length > 3 ? ` 等 ${untracked.length} 人` : ''}不在 0 學分檢核對象，這些列先不套用。按「加入並設為檢核對象」會把他們加進該班的挑選名單，這些列就能套用。</div>` : ''}
    ${errs.length ? html`<div class="note danger">✕ ${errs.slice(0, 3).map((r) => `${r.raw}：${readableDates(r.message)}`).join('；')}${errs.length > 3 ? ` 等 ${errs.length} 列` : ''}。這些列不會套用，修正貼上內容後預覽會自動更新。</div>` : ''}
    <div class="scroll"><table class="t stack">
      <thead><tr><th></th>${multi ? html`<th>班級</th>` : ''}<th>學生</th><th>日期</th><th>節次</th><th>科目（依當天實際課表）</th><th>假別</th><th>備註</th><th>說明</th></tr></thead>
      <tbody>${pv.rows.map((r) => { const u = r.level === 'untracked' || r.untracked; return html`<tr class="${r.level === 'error' && !u ? 'row-danger' : r.level === 'warn' || u ? 'row-warn' : ''}">
        <td><span class="${r.level === 'error' ? 'strong' : ''}">${u ? '!' : LV[r.level][1]}</span></td>
        ${multi ? html`<td>${r.cls?.name ?? '—'}</td>` : ''}
        <td class="td-head">${r.student ? `${r.student.seat ?? ''} ${r.student.name}` : html`<span class="muted">${r.raw}</span>`}</td>
        <td>${r.date ? fmtDate(r.date) : '—'}</td><td>${r.period != null ? periodLabel(r.period) : '—'}</td><td>${u ? '—' : r.subject ?? '—'}</td>
        <td>${r.type ? LEAVE[r.type] : '—'}${r.majorEvent ? '（重大變故）' : ''}</td><td class="small" data-label="備註">${r.note}</td>
        <td class="small td-full">${readableDates(r.message)}${u && r.cls && r.student ? html` ${addBtn(r)}` : ''}</td></tr>`; })}</tbody>
    </table></div>`;
}
