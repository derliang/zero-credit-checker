// 匯入預覽對話框（DESIGN.md §4，Issue #10）：行事曆 ICS、Word 課表、Word 調課單、缺曠檔、備份檔。
// 選好檔案就開對話框；按「套用」前不改動任何資料，Esc 或取消＝放棄。
import { fileIcon } from '../filebtn.js';
import { pickAll, pickToggle } from '../pickall.js';
import { html, raw, fmtDate, periodLabel, wdName, readableDates, modeLabel, officialOf, splitText } from '../ui.js';
import { LEAVE_TYPES as LEAVE } from '../../src/index.js';
import { normalizeData, normGrade, countedReadIssues } from '../model.js';
import { attendanceCoverage } from '../dashboard.js';
import { defaultTimetableChoice, planTimetableImport, planTimetableFiles, timetablePublishDate, calendarImportChanges, startDaySummary } from '../school.js';
import { versionNo, creditedWeekly, creditedWeeklyText } from '../credits.js';
import { diffTimetableImport, diffTimetableFiles, timetableAftermath } from '../ttdiff.js';
const GRADE = { 1: '高一', 2: '高二', 3: '高三' };
import { attPreview, failedFiles, errorDetail } from './attendance.js';
import { cleanBlock } from './cleanblock.js';
import { progressBlock } from './progress.js';
import { appliedList, readPickList, unknownList } from './rulereview.js';
import { columnsView } from './readcols.js';
import { noChoices, noReadPicks, readReview, rosterAliases, rosterClassOptions } from '../rulepicks.js';
import { askable, reviewBlock, cancelKeys, choiceOf, CHOICE_WORD, reviewMessage } from './mvreview.js';
import { seatName } from './overview.js';
import { carryBlock } from './deductions.js';
import { calRulesOf, ruleDecidingItem } from '../../src/calendar-rules.js';
import { KIND_NAME, rosterFileCandidates, defaultRosterChoice, rosterProblemsFor, heldText } from '../importbatch.js';

const SEV = { error: 'danger', warning: 'warn', info: 'info' };
const DEC = { holiday: '放假', typhoon: '天災停課', exam: '考試', mock: '模擬考', activity: '學校活動', makeup: '補課', ignore: '略過', semesterStart: '開學日', semesterEnd: '休業式', opening: '始業式' };

/** 目前開著的匯入對話框（同時只有一個）；沒有就回傳空字串 */
/** 直接選 .zip 時：解開了幾個壓縮檔、略過與重複的檔（列出檔名，摺起來） */
export function zipNote(z) {
  if (!z?.archives) return '';
  const n = z.skipped.length + z.duplicates.length;
  const head = `● 已解開 ${z.archives} 個壓縮檔，取出裡面的 Word 和 PDF${n ? `；另有 ${n} 個檔沒有讀` : ''}。`;
  if (!n) return html`<div class="note info zip-note">${head}</div>`;
  return html`<details class="note info zip-note"><summary>${head}看清單</summary><ul>${z.skipped.map((s) => html`<li>${s.path}：${s.reason}</li>`)}${z.duplicates.map((x) => html`<li>${x.path}：和「${x.sameAs}」內容相同，只算一次</li>`)}</ul></details>`;
}

export function importDialog(app) {
  const p = app.ui.imp ?? {};
  let d = null;
  if (p.tt) d = ttPreview(app, p.tt);
  else if (p.tts) d = ttListPreview(app, p.tts);
  else if (p.mv) d = mvPreview(app, p.mv);
  else if (p.ics) d = icsPreview(app, p.ics);
  else if (p.att) d = attPreview(app, p.att);
  else if (p.columns) d = columnsView(p.columns);
  else if (p.roster) d = rosterFilePreview(app, p.roster);
  else if (p.folder) d = folderPreview(app, p.folder);
  else if (p.busy) d = { title: '讀取中', sub: '', pills: '', body: progressBlock(p.busy), note: '沒有改動任何資料。', apply: '' };
  else if (p.backup) d = backupPreview(app, p.backup);
  else if (p.changes) d = changesView(p.changes, modeLabel(officialOf(app.data)));
  else if (p.error) d = { kind: 'error', title: '無法匯入', sub: '', pills: '', body: p.failed?.length > 1 ? failedFiles(p.failed) : html`<div class="note danger">✕ ${p.error}${errorDetail(p.detail)}</div>`, note: '沒有改動任何資料。', apply: '' };
  if (!d) return '';
  return html`<div class="dialog-back" data-action="import-backdrop">
    <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="imp-title">
      <header>
        <div class="row"><h2 id="imp-title" tabindex="-1">${d.title}</h2><button class="btn ghost sm" data-action="import-clear" aria-label="關閉">✕</button></div>
        ${d.sub ? html`<span class="small muted">${d.sub}</span>` : ''}
        ${d.pills ? html`<div class="actions">${d.pills}</div>` : ''}
      </header>
      <div class="body">${app.ui.impNote ? html`<div class="note info imp-said">● ${app.ui.impNote}</div>` : ''}${zipNote(p.zip)}${p.error && d.kind !== 'error' ? html`<div class="note danger">✕ ${p.error}</div>` : ''}${p.next ? html`<div class="note info import-next">● 套用後接著預覽${KIND_NAME[p.next.kind]}（${p.next.files.length} 個檔案）。${p.next.next ? `之後還有：${laterKinds(p.next.next)}。按「取消」後面的都不匯入。` : '按「取消」兩種都不匯入。'}</div>` : ''}${d.body}</div>
      <footer><span class="small muted">${d.note}</span><button class="btn" data-action="import-clear">${d.close ?? (d.apply ? '取消' : '關閉')}</button>${p.next ? html`<button class="btn" data-action="import-next">略過${KIND_NAME[p.kind] ?? '調課單'}，看${KIND_NAME[p.next.kind]}</button>` : ''}${d.apply}</footer>
    </section>
  </div>`;
}

/** 前一天（YYYY-MM-DD） */
const prevDay = (iso) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

const WHY = { same_no: '學號已在名單上', same_name: '同班已有同名', same_seat: '同班同座號、又沒有學號可比對', no_class: '檔案沒寫班名，先在「班級與學生」新增班級再匯入' };

/** 名單檔預覽：逐班勾選要加入的學生；讀不準的列與重複的人都列出來 */
function rosterFilePreview(app, file) {
  const { roster, applied, unknown } = rosterAliases(app.data, file, app.ui.impRosterRules ?? noChoices());
  const { groups, skipped } = rosterFileCandidates(app.data, roster);
  const chosen = new Set(app.ui.impRoster ?? defaultRosterChoice(app.data, groups));
  const picked = groups.filter((g) => chosen.has(g.key));
  const n = picked.reduce((a, g) => a + g.students.length, 0);
  // 只算勾選班級的讀不準列；空號另列、預設收合（設計稿第二份第 26 項）
  const { problems, vacant } = rosterProblemsFor(roster, [...chosen]);
  const read = readReview(app.data, [{ fileName: file.fileName, headers: file.headers }], app.ui.imp.readPicks ?? noReadPicks());
  const used = [...read.applied, ...applied];
  return {
    title: '匯入學生名冊：先確認再套用',
    sub: roster.fileName ?? '',
    pills: html`<span class="pill ok">✓ 可加入 ${groups.length} 班（已勾 ${picked.length} 班）</span>${skipped.length ? html`<span class="pill info">● 重複略過 ${skipped.length}</span>` : ''}${problems.length ? html`<span class="pill warn">! ${problems.length} 列無法辨識</span>` : ''}`,
    body: html`
      <p class="small muted">勾選要加入名單的班級；只讀學號、座號、姓名。班級還沒建立的會一併新增。</p>
      ${cleanBlock({ warnings: (roster.warnings ?? []).filter((w) => !w.classKey || chosen.has(w.classKey)).map((w) => `${w.text}。`), cleaned: [roster.cleaned] })}
      ${used.length || read.picked.length || unknown.length ? html`<div class="rule-review">${appliedList(app.data, used, { unit: '人', act: 'roster-rule-off' })}${readPickList(read.picked)}${unknown.length ? unknownList(rosterClassOptions(app.data, file), unknown, { unit: '人', prefix: 'roster' }) : ''}</div>` : ''}
      ${roster.notes.length ? html`<div class="note ${roster.notes.some((t) => t.includes('請')) ? 'warn' : 'info'}">${roster.notes.some((t) => t.includes('請')) ? '!' : '●'} ${roster.notes.join('；')}。</div>` : ''}
      ${problems.length ? html`<h3>無法辨識、沒有匯入的列</h3><div class="scroll"><table class="t"><thead><tr><th>位置</th><th>原因</th></tr></thead>
        <tbody>${problems.map((p) => html`<tr class="row-warn"><td class="nw">${p.where}</td><td>${p.reason}</td></tr>`)}</tbody></table></div>` : ''}
      ${vacant.length ? html`<details><summary class="pick-row small">${vacant.length} 個空號（只有座號、沒有姓名）：會在名單上保留座號，不算人數、不判定</summary><ul class="plain-list small">${vacant.map((p) => html`<li>${p.where}</li>`)}</ul></details>` : ''}
      ${groups.length ? html`<div class="toolbar">${pickToggle('roster-all', picked.length, groups.length, { unit: '班', what: '要加入名單的班級' })}${groups.length < 2 ? html`<span class="small muted">已勾 ${picked.length}／${groups.length} 班</span>` : ''}</div>` : html`<div class="note info">● 沒有可以加入的學生。</div>`}
      <div class="roster-rows">${groups.map((g) => html`<div class="roster-row">
        <label class="check"><input type="checkbox" data-action="roster-choose" data-key="${g.key}" ${chosen.has(g.key) ? 'checked' : ''}> <span class="strong">${g.name}</span> <span class="small muted">加入 ${g.students.length} 人${g.classId ? '' : '（新增班級）'}${g.unnamed ? '（檔案沒寫班名，加到目前的班級）' : ''}</span></label>
        <details><summary class="pick-row small"><span class="when-closed">看名單</span><span class="when-open">收起名單</span></summary>
          <div class="scroll"><table class="t"><thead><tr><th class="num">座號</th><th>學號</th><th>姓名</th></tr></thead>
          <tbody>${g.students.map((s) => html`<tr><td class="num">${s.seat ?? ''}</td><td>${s.studentNo}</td><td>${s.name}</td></tr>`)}</tbody></table></div></details></div>`)}</div>
      ${skipped.length ? html`<details><summary class="pick-row strong">重複或無法加入、略過的學生（${skipped.length}）</summary>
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
      ${usable.length ? html`<div class="toolbar">${pickToggle('folder-all', chosen.size, usable.length, { unit: '個', what: '要匯入的檔案' })}</div>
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
function changesView({ list, held, heldInfo }, official) {
  const people = new Set(list.map((x) => x.studentId)).size;
  const n = (rank) => list.filter((x) => x.rank === rank).length;
  return {
    title: '這次匯入後新變成「預警」或「已達」',
    sub: `${people} 人・${list.length} 人次`,
    pills: html`${n(2) ? html`<span class="pill danger">✕ 新增已達 ${n(2)}</span>` : ''}${n(1) ? html`<span class="pill warn">! 新增預警 ${n(1)}</span>` : ''}`,
    body: html`<div class="scroll"><table class="t stack"><thead><tr><th>班級</th><th>學生</th><th>科目</th><th class="num">缺課／應出席節數</th><th>狀態</th></tr></thead>
      <tbody>${list.map((x) => html`<tr><td data-label="班級">${x.className}</td><td class="td-head strong">${x.seat ?? ''} ${x.name}</td><td data-label="科目">${x.subject}</td><td class="num" data-label="缺課／應出席節數">${x.missed}／${x.total}<div class="small muted">${splitText(x)}</div></td><td>${x.rank === 2 ? html`<span class="pill danger">✕ 已達</span>` : html`<span class="pill warn">! 預警</span>`}</td></tr>`)}</tbody></table></div>
      ${held ? html`<div class="note warn">! ${heldText(heldInfo) || `另有 ${held} 個學生科目暫停判定`}，沒辦法比較，不在清單裡。</div>` : ''}`,
    note: `匯入已經完成。缺課／應出席節數是正式判定的「${official}」。`,
    close: '關閉',
    apply: html`<button class="btn primary" data-action="changes-overview">看全校檢核結果</button>`,
  };
}

function warnList(ws) {
  if (!ws?.length) return '';
  return html`<ul class="plain-list tight">${ws.map((w) => html`<li class="note ${SEV[w.severity] ?? 'info'}">${w.severity === 'error' ? '✕' : w.severity === 'warning' ? '!' : '●'} ${w.message}${w.files?.length ? html`<details class="small"><summary>看是哪 ${w.files.length} 個檔</summary>${w.files.join('、')}</details>` : ''}</li>`)}</ul>`;
}

function icsPreview(app, cal) {
  const sem = cal.semester;
  // 開著的行事曆判讀規則會決定的項目不用再問（清單第 17 項：照規則自動判讀，不逐筆確認）
  const rules = calRulesOf(app.data.settings);
  const all = cal.reviewItems ?? [];
  const review = all.filter((i) => !ruleDecidingItem(i, rules));
  const ruledActs = all.filter((i) => ruleDecidingItem(i, rules) === 'activity');
  const ruledExams = all.filter((i) => ruleDecidingItem(i, rules) === 'examWholeDay');
  const open = new Set(review.map(srcOf));
  const accepted = new Set((app.ui.impIcsAccept ?? []).filter((s) => open.has(s)));
  const auto = [...cal.items.filter((i) => i.accepted), ...ruledExams.map((i) => ({ ...i, periods: null }))];
  const n = auto.length + accepted.size;
  const fromFile = sem && cal.semesterSource !== 'existing';
  const ignored = [...ruledActs.map((i) => ({ ...i, reason: '學校活動照常上課（行事曆判讀規則，可在「設定」關掉）' })), ...(cal.items ?? []).filter((i) => i.decision === 'ignore')];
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
    pills: html`<span class="pill ok">✓ 自動採用 ${auto.length}</span>${review.length ? html`<span class="pill warn">! 待確認 ${review.length}</span>` : ''}<span class="pill info">● 略過 ${ignored.length}</span>`,
    body: html`
      <p class="small muted">開學日、休業式、假日、考試會自動判讀；不確定的標黃，勾選要採用的項目。標記存成全校一份，依年級、班級套到各班。</p>
      ${fromFile ? html`<div class="toolbar"><span class="strong">學期</span>
        <label class="check">開學日<input type="date" id="ics-start" data-action="ics-sem" value="${sem.startDate}"></label>
        <label class="check">休業式<input type="date" id="ics-end" data-action="ics-sem" value="${sem.endDate}"></label>
        <span class="small muted">由「${sem.startEvent ?? ''}」與「${sem.endEvent ?? ''}」判讀，請確認</span></div>` : (sem
        ? html`<div class="note info">● 檔案裡沒有開學日與休業式，沿用已設定的學期 ${fmtDate(sem.startDate, false)}～${fmtDate(sem.endDate, false)} 判讀。</div>`
        : html`<div class="note warn">! 檔案裡沒有開學日與休業式，也還沒設定學期，讀不出任何項目。請先在「學期與行事曆」填寫開學日與休業式，再匯入一次。</div>`)}
      ${!sem ? html`<div class="note info ics-removed">● 目前不能套用，原有的行事曆標記維持不變。</div>` : removed.length ? html`<div class="note warn ics-removed">! 套用後會移除原有的 ${removed.length} 筆行事曆標記（這個檔案裡沒有）：${names(removed, 'impIcsAllRemoved')}。手動新增、改過、在清單採用的會保留。</div>`
        : html`<div class="note info ics-removed">● 套用後不會移除任何原有的行事曆標記。</div>`}
      ${held.length ? html`<div class="note warn">! 原本採用中的 ${held.length} 筆沒有勾選，套用後會改成待確認、算照常上課：${names(held, 'impIcsAllHeld')}。要保留請在下面勾選。</div>` : ''}
      ${sem ? carryBlock(app, cal) : ''}
      ${warnList(sem ? cal.warnings : cal.warnings.filter((w) => w.code !== 'calendar_no_semester'))}
      ${review.length ? html`<h3>待確認（勾選要採用的項目）</h3>
        <p class="small muted">目前採用中的項目已先勾好；取消勾選就算照常上課。</p>
        <div class="toolbar">${pickToggle('ics-all', picked, review.length, { unit: '筆', what: '要採用的行事曆項目' })}${review.length < 2 ? html`<span class="small muted">已勾 ${picked}／${review.length} 筆</span>` : ''}</div>
        <div class="scroll"><table class="t"><thead><tr><th>採用</th><th>日期</th><th>判讀</th><th>名稱</th><th>理由</th><th>適用</th><th>節次</th></tr></thead>
        <tbody>${review.map((i) => { const src = srcOf(i); return html`<tr class="row-warn"><td><input type="checkbox" data-action="ics-accept" data-src="${src}" ${accepted.has(src) ? 'checked' : ''} aria-label="採用 ${i.event.summary}"></td>
          <td class="nw">${fmtDate(i.startDate)}</td><td class="nw">${DEC[i.decision] ?? i.decision}</td><td>${i.event.summary}</td><td class="small">${i.reason ?? ''}</td><td class="small">${scope(i)}</td><td class="small">${i.periods?.length ? i.periods.join('、') : '整天'}</td></tr>`; })}</tbody></table></div>` : ''}
      <details ${review.length ? '' : 'open'}><summary class="pick-row strong">自動採用的項目（${auto.length}）</summary>
        <div class="scroll"><table class="t"><thead><tr><th>日期</th><th>判讀</th><th>名稱</th><th>適用</th><th>節次</th></tr></thead>
        <tbody>${auto.map((i) => html`<tr><td class="nw">${fmtDate(i.startDate)}${i.endDate !== i.startDate ? `～${fmtDate(i.endDate)}` : ''}</td><td>${DEC[i.decision] ?? i.decision}</td><td>${i.event.summary}</td><td class="small">${scope(i)}</td><td class="small">${i.periods?.length ? i.periods.join('、') : '整天'}</td></tr>`)}</tbody></table></div></details>
      ${ignored.length ? html`<details><summary class="pick-row strong">略過的項目（${ignored.length}）：不列為不上課</summary>
        <div class="scroll"><table class="t"><thead><tr><th>日期</th><th>名稱</th><th>略過理由</th></tr></thead>
        <tbody>${ignored.map((i) => html`<tr><td class="nw">${fmtDate(i.startDate)}${i.endDate !== i.startDate ? `～${fmtDate(i.endDate)}` : ''}</td><td>${i.event.summary}</td><td class="small">${i.reason ?? ''}</td></tr>`)}</tbody></table></div></details>` : ''}
      ${outside > 0 ? html`<p class="small muted">另有 ${outside} 個事件不在學期起訖內，沒有列出。</p>` : ''}`,
    note: '按套用前不會改動任何資料。沒勾選的待確認項目之後可在清單採用。重新匯入時，手動新增、改過、在清單採用、刪掉的都維持原樣；這裡勾選過的會先幫你勾好。',
    apply: html`<button class="btn primary" data-action="ics-apply" ${sem ? '' : 'disabled'}>套用 ${n} 個標記${removed.length ? `、移除 ${removed.length} 筆` : ''}</button>`,
  };
}
/** 套用後會暫停判定的班（#269）：有影響計入節次的讀取錯誤；內容相同、已經按過「確認無誤」的不算 */
function readHoldNote(app, plans) {
  const names = [...new Set(plans.filter((p) => countedReadIssues(app.data, p.tc.version).length && !(p.duplicate && p.like?.readIssuesOk)).map((p) => p.tc.className))];
  if (!names.length) return '';
  return html`<div class="note warn">! ${names.length} 班的課表有地方沒讀對：${names.slice(0, 10).join('、')}${names.length > 10 ? ` 等 ${names.length} 班` : ''}。可以照樣套用，這些班會暫停判定，直到核對後按「確認無誤」，或改好原始檔後重新匯入、取代這一版。</div>`;
}
const srcOf = (i) => i.source;   // 與標記的來源代碼相同（classifyCalendar 產生；沒有 UID 的事件用雜湊）
const scope = (i) => (i.classes?.length ? i.classes.join('、') : i.grades?.length ? i.grades.map((g) => ({ 1: '高一', 2: '高二', 3: '高三', 10: '高一', 11: '高二', 12: '高三' })[g] ?? g).join('、') : '全部班級');

/** 課表一格的內容；單雙週的格子分兩行 */
function cellText(v) {
  const one = (e) => (e ? `${e.subject}${e.teacher ? `／${e.teacher}` : ''}` : '沒課');
  if (!v) return '沒課';
  return v.odd === undefined ? one(v) : html`單週 ${one(v.odd)}<br>雙週 ${one(v.even)}`;
}

/** 一班和前一版不同的格子、以及落在這些格子上的調課 */
function diffClass(app, d, key, first) {
  const no = versionNo(app.data.school?.classes?.[d.classKey]?.timetableVersions ?? [], d.prevId);   // 0＝同一批較早那份帶進來的版本
  const after = (c) => (c.unread && !c.after ? html`<span class="st-warn">! 這次沒讀到</span>`
    : html`<span class="strong">${cellText(c.after)}</span>${c.unread ? html` <span class="st-warn">! 這格沒讀對</span>` : c.teacherOnly ? html` <span class="muted small">只換老師</span>` : ''}`);
  const slot = (s) => (s?.date ? `${fmtDate(s.date)} ${s.period == null ? '' : periodLabel(s.period)}`.trim() : '—');
  const why = (sides) => (sides.length > 1 ? '原訂和改訂的格子都改了' : `${sides[0] === 'from' ? '原訂' : '改訂'}的格子改了`);
  return html`<details class="tt-diff" data-diff="${key}" ${app.ui.impDiffOpen?.[key] ?? first ? 'open' : ''}>
    <summary><span class="strong nw">${d.className}</span><span>改了 ${d.changes.length} 格${d.moves.length ? `・${d.moves.length} 筆調課受影響` : ''}</span></summary>
    <div class="scroll"><table class="t stack"><thead><tr><th>節次</th><th class="l">原本（${no ? `版本 ${no}` : '前一份'}）</th><th class="l">改成（這份）</th></tr></thead>
      <tbody>${d.changes.map((c) => html`<tr><td class="nw" data-label="節次">${wdName(c.weekday)}${periodLabel(c.period)}</td><td class="l muted" data-label="原本">${cellText(c.before)}</td><td class="l" data-label="改成">${after(c)}</td></tr>`)}</tbody></table></div>
    ${d.moves.length ? html`<div class="note warn"><span class="strong">! 起用日之後有 ${d.moves.length} 筆調課落在改過的格子上</span>
      <ul>${d.moves.map(({ move, sides }) => html`<li>${slot(move.from)} → ${slot(move.to)}　${move.subject ?? ''}・${why(sides)}${move.pending ? html` <span class="pill warn">! 待確認</span>` : ''}</li>`)}</ul>
      <div>套用後請到「調課單」核對；這裡不會改調課。</div></div>` : ''}
  </details>`;
}

/**
 * 和前一版不同的地方（Issue #255，DESIGN.md §34：逐班清單）。
 * groups：每份檔一組 { name, diffs }（單檔不寫檔名）；第一個有改動的班預設展開，使用者開合過的照舊。
 */
function ttDiffBlock(app, groups) {
  const shown = groups.map((g, i) => ({ ...g, i })).filter((g) => g.diffs?.length);
  if (!shown.length) return '';
  let first = true;
  return html`<h3>和前一版不同的地方</h3>${shown.map((g) => {
    const changed = g.diffs.filter((d) => d.changes.length);
    const same = g.diffs.filter((d) => !d.changes.length);
    return html`${g.name ? html`<p class="strong">${g.name}</p>` : ''}${changed.map((d) => {
      const open = first;
      first = false;
      return diffClass(app, d, `${g.i}|${d.classKey}`, open);
    })}${same.length ? html`<p class="small muted">● ${changed.length ? '另 ' : ''}${same.length} 班內容和前一版相同：${same.slice(0, 10).map((d) => d.className).join('、')}${same.length > 10 ? ` 等 ${same.length} 班` : ''}。</p>` : ''}`;
  })}`;
}

function ttPreview(app, tt) {
  const chosen = new Set(app.ui.impTtClasses ?? defaultTimetableChoice(app.data, tt));
  const warnN = tt.classes.filter((c) => c.warnings?.some((w) => w.severity !== 'info')).length;
  const bad = (tt.skipped ?? []).filter((s) => !notClassSheet(s));
  const { startDate, endDate } = app.data.semester;
  const sem = startDate && endDate ? { startDate, endDate } : null;
  const versionsOf = (ck) => app.data.school?.classes?.[ck]?.timetableVersions ?? [];
  // 已經有課表的班：這次是「新增版本」，可以另外指定發布日
  const adding = tt.classes.some((c) => versionsOf(c.classKey).length);
  const published = timetablePublishDate(tt, sem);
  const typed = app.ui.impTtFrom ?? '';
  const badFrom = !!typed && (sem ? typed < sem.startDate || typed > sem.endDate : typed < '2000-01-01');
  const from = badFrom ? '' : typed;
  const plan = planTimetableImport(app.data, tt, sem, from);
  const same = plan.filter((p) => p.status === 'conflict');
  const unchanged = plan.filter((p) => p.status === 'same').length;
  const needDated = plan.filter((p) => p.status === 'needdate');
  const needDate = needDated.length;
  const name = ttNames([tt])[0];
  const movedN = plan.filter((p) => p.moved.length).length;
  const newVersions = plan.filter((p) => !p.duplicate && p.status !== 'needdate').length;
  const choice = app.ui.impTtReplace;
  const miss = tt.classes.length ? timetableMissList([tt], app.ui.imp?.ttFailed) : [];
  const missBlocked = !!miss.length && !app.ui.impTtMissOk;
  const option = (value, text) => html`<label class="check"><input type="radio" name="tt-replace" data-action="tt-replace" data-value="${value}" ${choice === value ? 'checked' : ''}> ${text}</label>`;
  const ask = same.length ? html`<div class="note warn tt-same" role="radiogroup" aria-label="同一發布日的舊版本"><span class="strong">! ${same.length} 班已經有同一發布日、內容不同的課表，要取代舊版本嗎？</span>
      <div>${same.slice(0, 10).map((p) => `${p.tc.className}${p.at ? `（${fmtDate(p.at, false)} 起）` : ''}`).join('、')}${same.length > 10 ? ` 等 ${same.length} 班` : ''}</div>
      ${from ? '' : html`<div class="small">要保留舊版本、另外新增一版：在上面改這次課表的發布日。</div>`}
      ${option('replace', '取代舊版本（舊版本刪除，在網站上手動改過的格子也一起換掉）')}
      ${option('keep', '兩份都保留（日期重疊，相關班級會暫停判定，要到課表頁刪掉一份）')}</div>` : '';
  const fromField = adding ? html`<div class="toolbar"><label class="check">這次課表的發布日${needDate ? html` <span class="st-warn">必填</span>` : ''}<input type="date" id="tt-from" value="${typed || published || ''}" data-action="tt-from" ${needDate ? raw('aria-required="true"') : ''} ${sem ? html`min="${sem.startDate}" max="${sem.endDate}"` : ''}></label></div>
      <p class="small muted">預填這份課表的發布日（檔內備註與檔名上最新的日期），可以改。班級備註寫了新日期的照備註；其他班（內容沒改的也一樣）從這天起各新增一版。</p>
      ${badFrom ? html`<div class="note warn">! 發布日 ${typed} 不在學期內，沒有採用。</div>` : ''}
      ${needDate ? html`<div class="note warn tt-need">! 「${name}」要填上面的發布日才能套用：${classList(needDated)}${WHY_DATE}。</div>` : ''}
      ${unchanged ? html`<div class="note info">● ${unchanged} 班已經匯入過，不會重複新增。要另外記成新的一版，請改上面的發布日。</div>` : ''}
      ${movedN ? html`<div class="note info">● ${movedN} 班原有的版本來自較晚發布的課表，會改成從那份的發布日起。</div>` : ''}` : '';
  const effective = (p) => {
    if (p.status === 'needdate') return '—';
    const date = p.status === 'same' ? p.like?.startDate : p.startDate;
    return date ? `${fmtDate(date)} 起` : '整學期';
  };
  // 每班每週有學分的節數對年級標準（Issue #210）：對不上就提醒，套用後到課表頁逐科改算或不算
  const creditLine = (c, exist) => {
    const w = creditedWeekly(app.data, c.version, c.grade, { versions: [...versionsOf(c.classKey), c.version], subjectSettings: exist?.subjectSettings ?? {} });
    return html`<div class="${w.ok === false ? 'st-warn' : 'muted'}">${creditedWeeklyText(w, GRADE[normGrade(c.grade)] ?? '')}${w.ok === false ? '：套用後到第 2 步課表，把多算或少算的那門課改成算或不算' : ''}</div>`;
  };
  // 開學起的課表已經在系統裡，就不提「需要另一份（調整前的）課表」（#320）
  const noteOf = (w, ck) => (w.code === 'timetable_version_from_remark' && sem && versionsOf(ck).some((v) => !v.startDate || v.startDate <= sem.startDate)
    ? w.message.replace(/[^。]*需要另一份（調整前的）課表。/, '') : w.message);
  const versionLine = (p) => {
    const stored = versionsOf(p.tc.classKey);
    const moved = p.moved.map((m) => html`<div class="muted">● 版本 ${versionNo(stored, m.id)} 改成 ${fmtDate(m.to, false)} 起</div>`);
    if (p.status === 'conflict') return html`<div>! 同一發布日已有舊版本</div>${moved}`;
    if (!stored.length) return '';
    if (p.status === 'needdate') return html`<div>! 請在上面填發布日</div>`;
    if (p.status === 'same') {
      const no = p.like?.id ? versionNo(stored, p.like.id) : 0;
      return html`<div class="muted">● ${no ? `已經匯入過（版本 ${no}）` : '和前一份相同'}，不重複新增</div>${moved}`;
    }
    return html`<div class="muted">新增一個版本${p.at ? `（${fmtDate(p.at, false)} 起）` : ''}</div>${moved}`;
  };
  return {
    title: adding ? '新增班級課表：先確認再套用' : '匯入課表：先確認再套用',
    sub: `${name}${tt.academicYear ? `・${tt.academicYear} 學年度第 ${tt.term ?? ''} 學期` : ''}`,
    pills: html`<span class="pill ok">✓ 讀到 ${tt.classes.length} 班</span>${warnN ? html`<span class="pill warn">! ${warnN} 班有提醒</span>` : ''}${bad.length ? html`<span class="pill danger">✕ ${bad.length} 張表無法讀取</span>` : ''}`,
    body: html`
      <p class="small muted">整份讀入，建立全校每天的正式課表（調課單也會套用在全校課表上）。已經有課表的班是新增一個版本，舊版本和檔案裡沒有的班不動。讀到的班全部檢核。</p>
      ${missBlock(app, miss)}
      ${warnList(shownWarnings(tt.warnings).filter((w) => !w.className && !(miss.length && MISS_CODES.has(w.code))))}
      ${readHoldNote(app, plan)}
      ${fromField}
      ${ask}
      <div class="scroll"><table class="t"><thead><tr><th>班級</th><th>導師</th><th>生效</th><th>檢查</th></tr></thead>
        <tbody>${plan.map((p) => { const c = p.tc; const exist = app.data.classes.find((x) => x.classKey === c.classKey);
          const ws = (c.warnings ?? []).filter((w) => w.severity !== 'info');
          const cls = ws.some((w) => w.severity === 'error') ? 'row-danger' : ws.length ? 'row-warn' : '';
          return html`<tr class="${cls}">
          <td class="strong nw">${c.className}</td><td class="nw">${c.homeroomTeacher ?? ''}</td>
          <td class="nw">${effective(p)}</td>
          <td class="small">${creditLine(c, exist)}${versionLine(p)}${ws.length ? ws.map((w) => html`<div>${w.severity === 'error' ? '✕' : '!'} ${noteOf(w, c.classKey)}</div>`) : html`<span class="pill ok">✓ 無問題</span>`}</td></tr>`; })}
          ${bad.map((s) => html`<tr class="row-danger"><td class="strong">${s.className ?? `第 ${s.tableIndex} 張表`}</td><td>—</td><td>—</td><td class="small">✕ ${s.reason}，這班不會建立；請檢查原始檔</td></tr>`)}</tbody></table></div>
      ${ttDiffBlock(app, [{ diffs: diffTimetableImport(app.data, tt, sem, from) }])}
      ${aftermathBlock(app, [{ tt, from }], app.ui.impTtClasses ?? defaultTimetableChoice(app.data, tt), { semester: sem, replaceSameDate: choice === 'replace' })}`,
    note: needDate ? `請先填「${name}」的發布日（${classList(needDated)}要用）。按套用前不會改動任何資料。`
      : same.length && !choice ? '請先選擇要不要取代舊版本。按套用前不會改動任何資料。'
      : missBlocked ? MISS_NOTE
      : '按套用前不會改動任何資料。',
    apply: html`<button class="btn primary" data-action="tt-apply" ${tt.classes.length && !needDate && (!same.length || choice) && !missBlocked ? '' : 'disabled'}>${needDate ? '套用：請先填發布日' : adding ? (newVersions ? `套用：${newVersions} 班新增課表版本` : '套用：沒有新版本') : `套用：建立 ${tt.classes.length} 班課表`}</button>`,
  };
}

/** 補充課表到期接回哪一版、套用後解除哪些待確認的調課（#320） */
function aftermathBlock(app, files, chosen, options) {
  const { resumes, released } = timetableAftermath(app.data, files, chosen, options);
  const names = (list) => `${list.slice(0, 6).join('、')}${list.length > 6 ? ` 等 ${list.length} 班` : ''}`;
  const day = (iso) => fmtDate(iso, false);
  return html`${resumes.map((r) => html`<div class="note info">● ${names(r.classNames)}：${day(r.from)}～${day(r.to)} 用這份補充課表，${day(r.back)} 起回到 ${day(r.base)} 版。</div>`)}
    ${released.length ? html`<div class="note info">● 套用後解除待確認的調課 ${released.length} 筆：${released.slice(0, 6).map((m) => `${m.className} ${m.subject}${m.date ? `（${day(m.date)}）` : ''}`).join('、')}${released.length > 6 ? '…' : ''}</div>` : ''}`;
}

/** 本來就不收的表：教師個人課表、初中部、沒有班級名稱（不是班級課表） */
const notClassSheet = (s) => s.teacher || s.reason === '非高中部班級' || s.reason === '找不到班級標題';

/** 每份課表的寫法：檔名＋壓縮檔名；還是一樣就加「同名第 N 份」（#485） */
export function ttNames(tts) {
  const names = tts.map((tt) => (tt.archive ? `${tt.fileName}（壓縮檔 ${tt.archive}）` : tt.fileName ?? ''));
  return names.map((n, i) => (names.filter((x) => x === n).length > 1 ? `${n}（同名第 ${names.slice(0, i + 1).filter((x) => x === n).length} 份）` : n));
}

/**
 * 整份檔沒有高中部班級課表、而且讀到的都是別種表（教師個人課表、初中部）：這份是略過，不是讀錯。
 * 回傳略過的原因；不是這種檔回傳 null。
 */
export function timetableSkipReason(tt) {
  const rs = tt.classes.length ? [] : tt.skipped ?? [];
  if (!rs.length) return null;
  if (rs.some((r) => r.reason.startsWith('教師個人課表'))) return '教師個人課表，不是班級課表';
  if (rs.every((r) => r.reason === '非高中部班級')) return '沒有高中部班級';
  return null;
}

/**
 * 整張課表沒有匯入的清單（少了整天欄位、整個檔讀不了）：有任何一項就要勾選確認才能套用（使用者 2027-01-01）。
 * 教師個人課表、初中部、沒有班級名稱的表是本來就不收的表，不算（#481）。
 */
export function timetableMissList(tts, failed = []) {
  const many = tts.length + failed.length > 1;
  const names = ttNames(tts);
  const out = [];
  for (const [i, tt] of tts.entries()) {
    if (timetableSkipReason(tt)) continue;   // 整份判定略過：裡面的表也不列（#481）
    const of = many ? `${names[i]}：` : '';
    for (const s of tt.skipped ?? []) {
      if (notClassSheet(s)) continue;
      out.push(`${of}${s.className ?? `第 ${s.tableIndex} 張表`}：${s.reason}`);
    }
    if (many && !tt.classes.length && !tt.skipped?.length) out.push(`${of}沒有讀到任何班級課表`);
  }
  return [...out, ...failed.map((f) => f.message)];
}

function missBlock(app, miss) {
  if (!miss.length) return '';
  return html`<div class="note danger tt-miss" role="group" aria-label="沒有匯入的課表">
    <span class="strong">✕ 有 ${miss.length} 項課表沒有匯入</span>
    <ul>${miss.map((m) => html`<li>${m}</li>`)}</ul>
    <div class="small">這些班這次不會更新：以前匯入過的照舊版本判定，沒匯入過的沒有課表。建議改好原始檔後重新匯入。</div>
    <label class="check"><input type="checkbox" data-action="tt-miss-ok" ${app.ui.impTtMissOk ? 'checked' : ''}> 我知道上面這些沒有匯入，仍要匯入其他班</label>
  </div>`;
}

const MISS_NOTE = '請先勾選確認沒有匯入的課表。按套用前不會改動任何資料。';
/** 這兩種提醒在漏匯清單裡列過，上面的提醒不再重複 */
const MISS_CODES = new Set(['timetable_missing_weekdays']);
/** 沒有班級名稱的表不是班級課表，不提醒（#481） */
const shownWarnings = (ws) => ws.filter((w) => w.code !== 'timetable_no_title');
/** 班名清單太長時只列前 10 班 */
const classList = (ps) => `${ps.slice(0, 10).map((p) => p.tc.className).join('、')}${ps.length > 10 ? ` 等 ${ps.length} 班` : ''}`;
/** 為什麼要填發布日（#482） */
const WHY_DATE = '已經有課表，而這份的備註和檔名都沒有日期，不知道新課表從哪天起用';

/** 多份課表：一張清單確認各檔的發布日，按一次匯入 */
function ttListPreview(app, tts) {
  const { startDate, endDate } = app.data.semester;
  const sem = startDate && endDate ? { startDate, endDate } : null;
  const typed = app.ui.impTtFroms ?? {};
  const inSem = (d) => (sem ? d >= sem.startDate && d <= sem.endDate : d >= '2000-01-01');
  const files = tts.map((tt, i) => ({ tt, from: typed[i] && inSem(typed[i]) ? typed[i] : '' }));
  const classes = [...new Map(tts.flatMap((tt) => tt.classes).map((c) => [c.classKey, c])).values()];
  const chosen = new Set(app.ui.impTtClasses ?? tts.flatMap((tt) => defaultTimetableChoice(app.data, tt)));
  const options = { semester: sem, replaceSameDate: app.ui.impTtReplace === 'replace' };
  const plans = planTimetableFiles(app.data, files, [...chosen], options);
  const diffs = diffTimetableFiles(app.data, files, [...chosen], options);
  const countOf = (i, fn) => plans[i].filter(fn).length;
  const conflicts = plans.reduce((n, _, i) => n + countOf(i, (p) => p.status === 'conflict'), 0);
  const needDate = plans.reduce((n, _, i) => n + countOf(i, (p) => p.status === 'needdate'), 0);
  const names = ttNames(tts);
  // 套用前還缺什麼：哪個檔、哪一班、為什麼，附「去填」（#482）
  const wants = tts.map((tt, i) => ({ i, name: names[i], ps: plans[i].filter((p) => p.status === 'needdate') })).filter((w) => w.ps.length);
  const choice = app.ui.impTtReplace;
  const option = (value, text) => html`<label class="check"><input type="radio" name="tt-replace" data-action="tt-replace" data-value="${value}" ${choice === value ? 'checked' : ''}> ${text}</label>`;
  const result = (i) => {
    const added = countOf(i, (p) => !p.duplicate && p.status !== 'needdate' && p.status !== 'conflict');
    const same = countOf(i, (p) => p.status === 'same');
    const hit = countOf(i, (p) => p.status === 'conflict');
    const need = countOf(i, (p) => p.status === 'needdate');
    const bad = (tts[i].skipped ?? []).filter((x) => !notClassSheet(x)).length;
    const parts = [same ? `${same} 班已匯入過` : '', hit ? `! ${hit} 班同日內容不同` : '', need ? `! ${need} 班要填發布日` : '', bad ? `✕ ${bad} 張表讀不到` : ''].filter(Boolean);
    const starts = startDaySummary(plans[i], sem);
    // 每班從哪天起用（設計稿第二份第 25 項）；這班第一份課表卻晚於開學日＝開學到那天之前沒有課表
    const gap = sem ? starts.filter((g) => g.first && !g.opening && g.at > sem.startDate) : [];
    const startLines = starts.map((g) => html`<div>${g.n} 班${!g.at ? '整學期（學期日期還沒設定）' : `從${g.opening ? `開學日 ${fmtDate(g.at, false)}` : ` ${fmtDate(g.at, false)}`}${g.remark ? '（備註）' : ''}`}</div>`);
    const gapLines = gap.map((g) => html`<div>! ${g.n} 班在 ${fmtDate(sem.startDate, false)}～${fmtDate(prevDay(g.at), false)} 沒有課表</div>`);
    const skip = timetableSkipReason(tts[i]);
    if (skip) return html`<span class="muted">略過：${skip}</span>`;
    if (!added && !parts.length) return tts[i].classes.length ? '沒有變更' : '✕ 找不到高中部課表';
    return html`${startLines}${gapLines}${parts.length ? html`<div>${parts.join('・')}</div>` : ''}`;
  };
  const miss = classes.length ? timetableMissList(tts, app.ui.imp?.ttFailed) : [];
  const missBlocked = !!miss.length && !app.ui.impTtMissOk;
  const ready = !needDate && (!conflicts || choice) && classes.length && !missBlocked;
  const skipped = tts.filter((tt) => timetableSkipReason(tt)).length;
  const useful = tts.length - skipped;
  return {
    title: `匯入 ${useful} 份課表：確認發布日再套用`,
    sub: '依發布日由早到晚套用',
    pills: html`${wants.length ? html`<span class="pill warn">! ${wants.length} 個發布日要填</span> ` : ''}<span class="pill ok">✓ ${useful} 份課表、${classes.length} 班</span>${skipped ? html` <span class="pill">另有 ${skipped} 個檔不是高中部班級課表，略過</span>` : ''}`,
    body: html`
      ${wants.length ? html`<div class="note warn tt-need"><span class="strong">! 套用前要先填發布日</span>
        <ul>${wants.map((w) => html`<li>「${w.name}」的 ${classList(w.ps)}：${WHY_DATE}。<button type="button" class="btn sm" data-action="tt-goto" data-i="${w.i}">去填</button></li>`)}</ul></div>` : ''}
      ${conflicts && !choice ? html`<div class="note warn tt-need">! 套用前要先選：同一發布日的舊版本要取代還是兩份都保留。<button type="button" class="btn sm" data-action="tt-goto">去選</button></div>` : ''}
      ${missBlock(app, miss)}
      ${readHoldNote(app, plans.flat())}
      <p class="small muted">發布日已照各檔的備註與檔名預填，可以改。各班的第一份課表從開學日起用（備註寫了日期的照備註），之後的課表從發布日起用；實際起用日寫在右欄。</p>
      <div class="scroll"><table class="t"><thead><tr><th>檔案</th><th>班級數</th><th>發布日</th><th>各班從哪天起用</th></tr></thead>
        <tbody>${tts.map((tt, i) => timetableSkipReason(tt) ? html`<tr class="muted"><td class="l">${names[i]}</td><td>0</td><td>—</td><td class="small l">${result(i)}</td></tr>` : html`<tr class="${countOf(i, (p) => p.status === 'conflict' || p.status === 'needdate') || !tt.classes.length ? 'row-warn' : ''}">
          <td class="l">${names[i]}</td><td>${tt.classes.length}</td>
          <td><input type="date" value="${typed[i] ?? timetablePublishDate(tt, sem) ?? ''}" data-action="tt-file-from" data-i="${i}" aria-label="${names[i]} 的發布日" ${countOf(i, (p) => p.status === 'needdate') ? raw('aria-required="true"') : ''} ${sem ? html`min="${sem.startDate}" max="${sem.endDate}"` : ''}>${countOf(i, (p) => p.status === 'needdate') ? html`<div class="st-warn small">必填</div>` : !typed[i] && !timetablePublishDate(tt, sem) ? html`<div class="muted small">不必填</div>` : ''}</td>
          <td class="small l">${result(i)}${typed[i] && !inSem(typed[i]) ? html`<div>! ${typed[i]} 不在學期內，沒有採用</div>` : ''}</td></tr>`)}</tbody></table></div>
      ${conflicts ? html`<div class="note warn tt-same" role="radiogroup" aria-label="同一發布日的舊版本"><span class="strong">! ${conflicts} 班次同一發布日已有內容不同的課表，要取代舊版本嗎？</span>
        ${option('replace', '取代舊版本（照發布日順序，後面的蓋掉前面的）')}${option('keep', '兩份都保留（日期重疊，相關班級會暫停判定）')}</div>` : ''}
      ${ttDiffBlock(app, tts.map((tt, i) => ({ name: names[i], diffs: diffs[i] })))}
      ${aftermathBlock(app, files, [...chosen], options)}`,
    note: wants.length ? `請先填發布日：${wants.map((w) => `「${w.name}」（${classList(w.ps)}要用）`).join('、')}。按套用前不會改動任何資料。` : conflicts && !choice ? '請先選擇要不要取代舊版本。按套用前不會改動任何資料。' : missBlocked ? MISS_NOTE : '按套用前不會改動任何資料。',
    apply: html`<button class="btn primary" data-action="tt-apply-many" ${ready ? '' : 'disabled'}>套用 ${useful} 份課表</button>`,
  };
}

/**
 * 調課單的匯入說明：檢核班級與整份檔案的先列，其他班級的收合成一行（設計稿第二份第 27 項）。
 * 檢核班級＝這次檔案裡標了 tracked 的列所屬的班。
 */
export function mvWarnings(mv) {
  const mine = new Set(mv.rows.filter((r) => r.tracked).map((r) => r.className));
  const ws = mv.warnings ?? [];
  const own = ws.filter((w) => !w.className || mine.has(w.className));
  const rest = ws.filter((w) => w.className && !mine.has(w.className));
  return html`${warnList(own)}${rest.length ? html`<details class="small"><summary class="pick-row">其他班級的匯入說明 ${rest.length} 則${rest.some((w) => w.severity !== 'info') ? `（${rest.filter((w) => w.severity !== 'info').length} 則要留意）` : ''}</summary>${warnList(rest)}</details>` : ''}`;
}

/** 臨時課表（帶日期的週課表）：幾班幾節、和課表不同的格子列為待確認 */
export function tempBlock(mv) {
  const t = mv.temp ?? [];
  if (!t.length) return '';
  const groups = [...new Set(t.map((x) => `${x.fileName}｜${x.title}`))];
  const diff = t.filter((x) => !x.same);
  const head = `臨時課表（${new Set(t.map((x) => x.className)).size} 班 ${t.length} 節）`;
  return html`<div class="note ${diff.length ? 'warn' : 'info'} temp-tt"><span class="strong">${diff.length ? '!' : '●'} ${head}：${diff.length ? `${diff.length} 節和課表不同，待確認` : '每一節都和課表相同，不必調整'}</span>
    <div class="small">${groups.join('、')}</div>
    ${diff.length ? html`<ul>${diff.map((x) => html`<li>${x.message}</li>`)}</ul><p class="small muted">臨時課表沒寫原本那節的課改到哪裡，所以不會自動套用；請對照原始檔，需要時在「調課單」手動登記。</p>` : ''}</div>`;
}

function mvPreview(app, mv) {
  const confirmed = new Set(app.ui.impMvConfirm ?? []);
  const cancelled = new Set(app.ui.impMvCancel ?? cancelKeys(mv));   // 選了「照單取消」（#487）
  const restored = new Set(app.ui.impMvRestore ?? []);
  const off = (r) => r.deleted && !restored.has(r.key);   // 先前刪除過、這次沒勾加回
  // 同一張單之前匯入過的那一筆（原訂、改訂、科目都相同）
  const same = (m) => `${m.from?.date}#${m.from?.period}>${m.to?.date}#${m.to?.period}|${m.subject ?? ''}`;
  // 取消單的內容和原單相同，不是同一筆
  const saved = (r) => (r.from && r.to && !r.deleted ? (app.data.school?.classes?.[r.classKey]?.moves ?? []).find((m) => (m.slip === 'cancel') === !!r.notice && same(m) === same(r)) : null);
  const acked = (r) => askable(r) && !!saved(r)?.confirmed && !saved(r).cancelled;
  const live = mv.rows.filter((r) => !off(r));
  const deletedN = mv.rows.filter((r) => r.deleted).length;
  // 膠囊就是篩選：預設「全部調課」，0 學分檢核對象的班排前面
  const filter = app.ui.mvFilter || 'all';
  const isLive = (r) => !off(r);
  const FILTERS = {
    all: (r) => r.status !== 'substitute',
    ok: (r) => isLive(r) && r.status === 'ok' && !r.notice && !r.withdrawn,
    void: (r) => isLive(r) && r.status === 'ok' && (r.notice || r.withdrawn),
    mismatch: (r) => isLive(r) && r.status === 'mismatch' && !acked(r),
    cancel: (r) => isLive(r) && r.status === 'cancelled' && !acked(r),
    sub: (r) => r.status === 'substitute',
    bad: (r) => isLive(r) && !['ok', 'cancelled', 'mismatch', 'substitute'].includes(r.status),
    deleted: (r) => r.deleted,
    have: (r) => isLive(r) && !!saved(r),
  };
  const match = FILTERS[filter] ?? FILTERS.all;
  const rows = [...mv.rows.filter((r) => r.tracked), ...mv.rows.filter((r) => !r.tracked)].filter(match);
  // [畫面短標籤, 長訊息]：長訊息另起一列，不擠在同一格
  const st = (r) => r.status === 'substitute' ? ['info', '● 代課，不影響課表'] : r.superseded ? ['info', '● 以班級通知單為準', r.message] : off(r) ? ['info', '● 先前刪除過，不會加回'] : acked(r) ? ['ok', '✓ 已匯入，你已確認'] : saved(r) && !saved(r).pending && r.status !== 'mismatch' ? ['info', '● 已匯入過'] : r.notice ? ['info', '● 取消單，不調課'] : r.withdrawn ? ['info', '● 已有取消單，不調課'] : r.status === 'ok' ? (r.targetWarning || r.copiesWarning ? ['warn', '! 相符，請留意'] : ['ok', '✓ 可套用'])  : r.status === 'cancelled' ? ['warn', '! 可能已取消', r.message] : r.status === 'mismatch' ? ['warn', '! 要確認', r.message] : r.status === 'from_empty' ? ['danger', '✕ 原訂節次沒課', r.message] : ['danger', '✕ 無法套用', r.message];
  // 取消單指認到的原單和取消單本身：存進去但不調課，不算進「可套用」
  const voidN = live.filter((r) => r.status === 'ok' && (r.notice || r.withdrawn)).length;
  const okN = live.filter((r) => r.status === 'ok' && !r.superseded).length - voidN;
  const badN = live.filter((r) => !['ok', 'cancelled', 'mismatch', 'substitute'].includes(r.status)).length;
  const misN = live.filter((r) => r.status === 'mismatch' && !acked(r)).length;
  const cancelN = live.filter((r) => r.status === 'cancelled' && !acked(r)).length;
  const subN = mv.rows.filter((r) => r.status === 'substitute').length;
  const moveN = mv.rows.length - subN;
  const need = live.filter((r) => (askable(r) && !acked(r)) || !['ok', 'cancelled', 'mismatch', 'substitute'].includes(r.status));
  const haveN = live.filter(saved).length;
  const ask = live.filter((r) => askable(r) && !acked(r));
  const offN = ask.filter((r) => choiceOf(r, confirmed, cancelled) === 'cancel').length;
  // 原訂節次沒課的列也存成待確認；整張選「照單取消」時跟著記成取消
  const sheetOf = (r) => `${String(r.key).split('|')[0]}|${r.sheetId}`;
  const declined = new Set(ask.filter((r) => r.saysCancel && cancelled.has(r.key)).map(sheetOf));
  const empty = live.filter((r) => r.status === 'from_empty');
  const emptyOff = empty.filter((r) => r.saysCancel && declined.has(sheetOf(r))).length;
  const laterN = ask.filter((r) => choiceOf(r, confirmed, cancelled) === 'later').length + empty.length - emptyOff;
  const pill = (key, cls, label, n) => html`<button type="button" class="pill ${cls} filter-pill" aria-pressed="${filter === key ? 'true' : 'false'}" data-action="ui" data-key="mvFilter" data-value="${key}">${label} ${n}</button>`;
  return {
    title: '匯入調課單：先確認再套用',
    sub: `${mv.fileName ?? ''}・下面的筆數是這次匯入的檔案（全校各班），步驟列的待處理只算檢核班級・${moveN} 筆調課${subN ? `、${subN} 筆代課` : ''}${mv.duplicates ? `（同一筆的教師聯另有 ${mv.duplicates} 份，已合併，不重複算）` : ''}${filter !== 'all' ? `（篩選中，列出 ${rows.length} 筆）` : ''}`,
    pills: html`${pill('all', 'info', '全部調課', moveN)}${pill('ok', 'ok', '✓ 可套用', okN)}${voidN ? pill('void', 'info', '● 取消，照原課表', voidN) : ''}${misN ? pill('mismatch', 'warn', `! ${live.some((r) => r.struck || r.hold) ? '要確認' : '簡稱不符'}`, misN) : ''}${cancelN ? pill('cancel', 'warn', '! 可能已取消', cancelN) : ''}${subN ? pill('sub', 'info', '● 代課', subN) : ''}${badN ? pill('bad', 'danger', '✕ 無法套用', badN) : ''}${deletedN ? pill('deleted', 'info', '● 先前刪除過', deletedN) : ''}${haveN ? pill('have', 'info', '● 已匯入過', haveN) : ''}`,
    body: html`
      <p class="small muted">依日期＋節次對照全校課表。簡稱不符、原始檔有刪除線、單據寫取消或換課對不上的，在下面逐張選：「照單調課」、「照單取消」（單上寫了取消才有）或「之後再決定」（先存成待確認，之後在「調課單」處理）。單上寫明取消的預設「照單取消」，其他的預設「之後再決定」。</p>
      ${deletedN ? html`<p class="small muted">標「先前刪除過」的列是你之前按「刪除」的，預設不加回；要加回請勾「仍要加回」。</p>` : ''}
      ${failedFiles(mv.failed)}
      ${mv.unmatched.length ? html`<div class="note warn">✕ ${mv.unmatched.length} 張調課單對不到課表，裡面的調課不會套用：<ul>${mv.unmatched.map((u) => html`<li>${mv.many ? `${u.fileName}：` : ''}第 ${u.tableIndex} 張表：${u.reason ?? `班級欄「${u.text ?? '讀不到'}」・${u.count} 筆`}</li>`)}</ul>請確認課表已匯入、班名開頭和課表一致。</div>` : ''}
      ${mv.missing?.length ? html`<div class="note warn"><span class="strong">! 之前從同一張單匯入的 ${mv.missing.length} 筆調課，這次的檔案裡沒有：</span>
        <ul>${mv.missing.slice(0, 12).map((m) => html`<li>${m.className} ${m.subject ?? ''}：${fmtDate(m.from.date)} ${periodLabel(m.from.period)} → ${fmtDate(m.to.date)} ${periodLabel(m.to.period)}</li>`)}${mv.missing.length > 12 ? html`<li>⋯ 另外 ${mv.missing.length - 12} 筆</li>` : ''}</ul>
        <label class="check"><input type="checkbox" data-action="ui-check" data-key="impMvDropMissing" ${app.ui.impMvDropMissing ? 'checked' : ''}> 這次是更正版，一併刪除這 ${mv.missing.length} 筆（不勾就保留）</label></div>` : ''}
      ${mv.ignored?.length ? html`<div class="note info">● 下列內容沒有當成調課單，不影響其他資料：<ul>${mv.ignored.map((u) => html`<li>${mv.many ? `${u.fileName}：` : ''}${u.tableIndex ? `第 ${u.tableIndex} 張表：` : ''}${u.reason}</li>`)}</ul></div>` : ''}
      ${tempBlock(mv)}
      ${reviewBlock(mv, need, moveN, confirmed, app.ui.impMvPrev ?? [], cancelled)}
      ${mvWarnings(mv)}
      <p class="small muted">點上方的標籤只列那一類。沒有 0 學分檢核對象的班排在後面，一樣會存進全校調課。</p>
      <div class="toolbar">${pickAll('mv-rows', { what: '要照單調課的列', lead: '照單調課', unit: '筆', only: '[data-action="mv-confirm"]' })}${pickAll('mv-rows', { what: '仍要加回的調課', lead: '仍要加回', unit: '筆', only: '[data-action="mv-restore"]' })}</div>
      <div class="scroll" data-pick="mv-rows"><table class="minw760 t"><thead><tr>${mv.many ? html`<th>檔案</th>` : ''}<th>班級</th><th>單據科目</th><th>原訂</th><th>改訂</th><th>課表上這節</th><th>檢核</th><th>確認</th></tr></thead>
        <tbody>${rows.map((r) => { const [c, t, message] = st(r); const more = [message && reviewMessage(r), r.copiesWarning, r.targetWarning, r.weekdayWarning].filter(Boolean); const tone = c === 'danger' ? 'danger' : 'warn'; const bg = c === 'danger' ? 'row-danger' : c === 'warn' ? 'row-warn' : ''; return html`<tr class="${bg} ${more.length ? 'has-msg' : ''}">
          ${mv.many ? html`<td class="small">${r.fileName}</td>` : ''}<td class="nw">${r.className}</td><td class="strong">${r.subject ?? ''}</td><td class="nw">${r.from ? `${fmtDate(r.from.date)} ${periodLabel(r.from.period)}` : '—'}</td><td class="nw">${r.to ? `${fmtDate(r.to.date)} ${periodLabel(r.to.period)}` : '—'}</td>
          <td>${r.timetableSubject ?? '—'}</td><td class="small nw">${t}</td>
          <td class="nw">${r.deleted ? html`<label class="check small"><input type="checkbox" data-action="mv-restore" data-id="${r.key}" ${restored.has(r.key) ? 'checked' : ''}> 仍要加回</label>` : ''}${askable(r) && !off(r) && !acked(r) ? html`<label class="check small"><input type="checkbox" data-action="mv-confirm" data-id="${r.key}" ${confirmed.has(r.key) ? 'checked' : ''}> ${r.cause === 'revert' ? '改回原安排' : '照單調課'}</label>${confirmed.has(r.key) ? '' : html`<div class="small muted">目前：${CHOICE_WORD[choiceOf(r, confirmed, cancelled)]}</div>`}` : ''}</td></tr>${more.length ? html`<tr class="row-msg ${bg}"><td class="l td-full ${tone}" colspan="${mv.many ? 8 : 7}">${more.map((x) => html`<div>${x}</div>`)}</td></tr>` : ''}`; })}</tbody></table></div>${rows.length ? '' : html`<div class="empty-state">這一類沒有調課。</div>`}`,
    note: '按匯入前不會改動任何資料。原訂節次沒課的先存成待確認；其他無法套用的不會存，請檢查課表版本。',
    apply: html`<button class="btn primary" data-action="mv-apply">匯入：${[`調課 ${okN + live.filter((r) => confirmed.has(r.key) || acked(r)).length} 筆`, offN + voidN + emptyOff ? `取消 ${offN + voidN + emptyOff} 筆` : '', laterN ? `待確認 ${laterN} 筆` : ''].filter(Boolean).join('、')}</button>`,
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
      ${unsaved ? html`<div class="note danger">✕ 目前有 ${unsaved} 項修改還沒下載。請先下載存檔，才能還原。<div class="actions"><button class="btn" data-action="manual-download">${fileIcon('save')}下載目前的存檔</button></div></div>` : ''}`,
    note: '按套用前不會改動任何資料。',
    apply: html`<button class="btn primary" data-action="backup-apply" ${unsaved ? 'disabled' : ''}>以這份備份取代目前資料</button>`,
  };
}

/**
 * 請假貼上的預覽（貼上即預覽，DESIGN.md §4〈貼上即預覽〉；第三批回饋第 16～19 項）：
 * 分「可套用」「同一節已有紀錄」「要修正」三區，原因寫在各列。
 */
export function leavePreviewView(pv) {
  if (!pv) return html`<div class="empty-state small">貼上後這裡會立刻顯示每一節對到的科目。</div>`;
  if (!pv.rows.length) return html`<div class="empty-state small">沒有讀到資料列。</div>`;
  const multi = pv.multi;
  const who = (r) => (r.student ? `${r.student.seat ?? ''} ${r.student.name}` : r.raw);
  const typeCell = (r) => html`${r.typeRaw && r.typeRaw !== LEAVE[r.type] ? html`<span class="muted">${r.typeRaw} → </span>` : ''}${LEAVE[r.type]}`;
  const good = pv.rows.filter((r) => r.level === 'ok' || r.level === 'warn' || r.level === 'skip');
  const conflicts = pv.rows.filter((r) => r.level === 'conflict' || r.replaceId);
  const plain = good.filter((r) => !r.replaceId);
  const bad = pv.rows.filter((r) => r.level === 'error' || r.level === 'untracked');
  const badLines = new Set(bad.map((r) => r.line)).size;
  const n = pv.ok + pv.warn;
  // 「全天」展開成哪幾節（規則 28）
  const fulls = [...new Map(pv.rows.filter((r) => r.full && r.student && r.date).map((r) => [`${r.line}`, r])).values()]
    .map((r) => `${who(r)} ${fmtDate(r.date)} 全天 → 第 ${pv.rows.filter((x) => x.line === r.line).map((x) => x.period).join('、')} 節`);
  // 備註提到重大變故：照事假計入，會議通過後由使用者自己標記（#238，使用者 2026-12-30）
  const major = pv.rows.filter((r) => r.majorNote && ['ok', 'warn', 'conflict'].includes(r.level));
  const majorWho = [...new Set(major.map((r) => `${multi && r.cls ? `${r.cls.name} ` : ''}${who(r)}`))];
  const table = (rows, extra) => html`${extra ? html`<div class="toolbar">${pickAll('leave-rep', { what: '要取代原紀錄的請假', unit: '筆', only: '[data-action="leave-replace"]' })}</div>` : ''}<div class="scroll" ${extra ? raw('data-pick="leave-rep"') : ''}><table class="t stack leave-prev">
    <thead><tr>${multi ? html`<th>班級</th>` : ''}<th>學生</th><th>日期</th><th>節次</th><th>科目</th><th>假別</th><th>影響</th><th>${extra ? '原紀錄' : '備註'}</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr class="${r.level === 'warn' || r.effect?.warn ? 'row-warn' : r.level === 'skip' ? 'row-skip' : ''}">
      ${multi ? html`<td>${r.cls?.name ?? '—'}</td>` : ''}<td class="td-head">${who(r)}</td><td class="nw">${fmtDate(r.date)}</td><td class="nw">${periodLabel(r.period)}</td><td data-label="科目">${r.subject ?? '—'}</td>
      <td class="nw" data-label="假別">${typeCell(r)}</td><td class="small" data-label="影響">${r.level === 'skip' ? r.message : r.effect ? html`${r.effect.warn ? '! ' : ''}${r.effect.text}` : r.message}</td>
      <td class="small" data-label="${extra ? '原紀錄' : '備註'}">${extra ? html`原為${r.before}<label class="check"><input type="checkbox" data-action="leave-replace" data-key="${r.key}" ${r.replaceId ? raw('checked') : ''}>取代（不勾就保留原紀錄）</label>` : r.note}</td></tr>`)}</tbody></table></div>`;
  return html`<div class="actions"><span class="pill ok">✓ 可套用 ${n} 節</span>${badLines ? html`<span class="pill danger">✕ 要修正 ${badLines} 列</span>` : ''}${pv.skip ? html`<span class="pill info">● 略過 ${pv.skip} 節</span>` : ''}${pv.conflict ? html`<span class="pill warn">! ${pv.conflict} 節已有別的假別</span>` : ''}</div>
    ${major.length ? html`<div class="note warn">! 備註提到「重大變故」的事假 ${major.length} 節，先照事假計入：${majorWho.slice(0, 8).join('、')}${majorWho.length > 8 ? `等 ${majorWho.length} 人` : ''}。經學生事務相關會議通過後，請到學生頁的「缺曠紀錄」分頁按「標為重大變故」。</div>` : ''}
    ${plain.length ? html`<h3>可套用（${n} 節${pv.skip ? `，另略過 ${pv.skip} 節` : ''}）</h3>${fulls.length ? html`<p class="small">${fulls.map((t) => html`<span class="block">${t}</span>`)}</p>` : ''}${table(plain, false)}` : ''}
    ${conflicts.length ? html`<h3>同一節已有紀錄（${conflicts.length} 節）</h3>${table(conflicts, true)}` : ''}
    ${bad.length ? html`<h3>要修正（${badLines} 列）</h3><p class="small muted">套用後這幾列會留在貼上框裡，改好再套用一次。</p>
      <div class="scroll"><table class="t stack leave-prev"><thead><tr><th>貼上的內容</th><th>原因與改法</th></tr></thead>
      <tbody>${[...new Map(bad.map((r) => [r.line, r])).values()].map((r) => html`<tr class="row-danger"><td class="td-head">✕ ${r.src}</td>
        <td class="small" data-label="原因">${readableDates(r.message)}</td></tr>`)}</tbody></table></div>` : ''}`;
}
