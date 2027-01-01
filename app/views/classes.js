// 第 1 步 班級與學生：全校名冊檢查（有名單的班全部檢核）、目前班級的名單編輯、整批貼上、座號自動編號
import { batchBar, pickRowBox } from '../batch.js';
import { html, icon } from '../ui.js';
import { stepHead, choiceCards, fileButton } from './shell.js';
import { trackedStudents, duplicateMessages } from '../model.js';
import { scopeTag, scopeLabel, onlyNote, isSchoolView, viewFilter } from './scope.js';
import { rangeName } from './rangecard.js';
import { compareClassName } from '../dashboard.js';
import { rosterWipeScope } from './wipe.js';
import { homeroomTag } from '../homeroom.js';

const ID_RE = /^[A-Za-z]?\d{3,}$/;
export const ROSTER_FILES = '.xlsx,.xls,.csv,.tsv,.txt,.docx,.pdf';
/**
 * 解析貼上的名單：每行一位；欄位可為 學號、座號、姓名 任意順序，缺的留空。
 * 一行有兩個以上像學號的數字時（多了班級代號欄，例如 101），取最長的當學號，一樣長取後面的；「高一甲班」這種班名欄略過。
 */
export function parseRoster(text) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cells = line.split(/\t|,|，/).map((s) => s.trim());
    const tokens = cells.length > 1 ? cells : line.trim().split(/\s+/);
    const r = { studentNo: '', seat: null, name: '' };
    const no = tokens.filter((t) => ID_RE.test(t)).reduce((a, t) => (t.length >= a.length ? t : a), '');
    for (const t of tokens) {
      if (!t || (ID_RE.test(t) && t !== no) || /^[高國初][一二三].{0,4}班$/.test(t)) continue;
      if (/^\d{1,2}$/.test(t) && r.seat == null) r.seat = Number(t);
      else if (t === no && !r.studentNo) r.studentNo = t;
      else if (!r.name) r.name = t;
    }
    if (/^(班級|班級代[碼號]|班級名稱|座號|學號|姓名)$/.test(r.name)) continue; // 標題列
    if (r.name || r.studentNo) rows.push(r);
  }
  return rows;
}

/** 貼上的名單扣掉已經在名單上的學號（含貼上內容自己重複的）。沒有學號的不比對。回傳 { rows, skipped } */
export function skipExisting(existing, rows) {
  const key = (s) => String(s.studentNo ?? '').trim();
  const seen = new Set(existing.map(key).filter(Boolean));
  const out = rows.filter((r) => { const k = key(r); if (!k) return true; if (seen.has(k)) return false; seen.add(k); return true; });
  return { rows: out, skipped: rows.length - out.length };
}

/** 補座號：缺的依序接在最大座號後面 */
export function fillSeats(existing, rows) {
  let max = Math.max(0, ...existing.map((s) => Number(s.seat) || 0), ...rows.map((r) => Number(r.seat) || 0));
  return rows.map((r) => (r.seat == null ? { ...r, seat: ++max, autoSeat: true } : r));
}

/** 檢核對象摘要：「3 班（112 人）」 */
export function scopeSummary(data) {
  const list = data.classes.filter((c) => trackedStudents(c).length);
  if (!list.length) return '還沒有名單';
  const total = list.reduce((n, c) => n + trackedStudents(c).length, 0);
  return `${list.length === 1 ? list[0].name : `${list.length} 班`}（${total} 人）`;
}

/** 摘要的詳細說明（title、aria-label 用）：逐班人數 */
export function scopeDetail(data) {
  const parts = data.classes.filter((c) => trackedStudents(c).length).map((c) => `${c.name} ${trackedStudents(c).length} 人`);
  return parts.length ? `檢核對象：${parts.join('；')}` : '還沒有名單';
}

export function classesView(app, scoped = {}) {
  if (!app.data.classes.length && !Object.keys(app.data.school?.classes ?? {}).length) {
    return html`<div class="page">${stepHead('classes', '先匯入名冊', '匯入學生名冊後，有名單的班全部檢核；課表在第 2 步匯入。')}
      ${choiceCards(
        { title: '匯入學生名冊', desc: '學校的名冊檔（.xlsx、.xls、.csv 都可以）。全校的班級會自動建立、全部檢核；只有座號沒有姓名的列會保留成空號。', action: fileButton('roster', '匯入名冊檔…', ROSTER_FILES, true) },
        { title: '從課表帶入班級', desc: '手上還沒有名冊：先到第 2 步匯入課表，全校班級會列回這一頁，名單之後再補。', action: html`<a class="btn" href="#/timetable">到第 2 步匯入課表</a>` },
      )}
      <details class="no-print small mt8"><summary>只要補一個班或測試用：手動新增班級</summary>
        <div class="toolbar"><label class="field">班級名稱<input type="text" id="new-class" placeholder="例如：高一甲班"></label><button class="self-end btn" data-action="class-add">＋ 新增班級</button></div>
      </details>
    </div>`;
  }
  const cls = scoped.cross ? null : app.data.classes.find((c) => c.id === app.data.currentClassId);
  return html`<div class="page">
    ${stepHead('classes', html`班級與學生 ${scopeTag(scopeLabel(app, cls, scoped))}`, '匯入學生名冊，確認每班都有人。',
      html`${fileButton('roster', '匯入名冊檔…', ROSTER_FILES, true)}${cls ? html`<button class="btn" data-action="roster-open" data-id="${cls.id}">貼上${cls.name}名單…</button>` : ''}`, [],
      cls || canWipeRoster(app) ? html`${cls ? classDeleteItem(app, cls) : ''}${canWipeRoster(app) ? html`<button class="btn row-del" data-action="roster-wipe-open">${icon('trash', 16)}刪除目前名單</button>` : ''}` : '',
      !!cls && app.ui.confirmDelClass === cls.id)}
    ${app.ui.rosterUndo && app.ui.rosterUndo.rev === app.rev ? html`<div class="note info no-print" role="status">● 已刪除${app.ui.rosterUndo.name}的名單。<button type="button" class="btn sm" data-action="roster-wipe-undo">復原</button></div>` : ''}
    ${(app.data.school?.notes ?? []).map((n) => html`<div class="note warn">! ${n}</div>`)}
    ${viewNote(app, cls)}
    ${cls ? rosterDups(app.data, [cls]) : rosterCheck(app)}
    ${cls ? rosterCard(app, cls) : ''}
    ${rosterRows(app).length ? '' : html`<section class="card cls-add">${addClassRow()}</section>`}
  </div>`;
}

/** 「刪除班級」收在頁首「更多」（使用者 2027-01-01）：按一次變確認字樣、選單保持打開，再按一次才刪 */
const classDeleteItem = (app, cls) => html`<button class="btn row-del" data-action="class-del">${icon('trash', 16)}${app.ui.confirmDelClass === cls.id ? '再按一次確定刪除（含名單與缺曠紀錄）' : `刪除班級「${cls.name}」`}</button>
  <span class="small muted">刪掉這一班的名單與缺曠紀錄；刪除前會先備份到資料夾。</span>`;

const canWipeRoster = (app) => {
  const ids = new Set(rosterWipeScope(app).ids);
  return app.data.classes.some((c) => ids.has(c.id) && c.students.length);
};

/** 全校名冊檢查的每一列：課表與班級資料合併 */
function rosterRows(app) { return rosterRowsOf(app.data); }
const rowIssue = (r) => (!r.rec?.students?.length ? '名單是空的' : !r.sc?.timetableVersions?.length ? '沒有課表' : '');
/** 第 1 步還要補的班：給頁首狀態列用 */
export function rosterIssues(data, inView = null) {
  return rosterRowsOf(data).filter((r) => rowIssue(r) && (!inView || inView(r.rec ?? { name: r.name, classKey: r.k }))).map((r) => ({ ...r, issue: rowIssue(r) }));
}
function rosterRowsOf(d) {
  const keys = [...new Set([...Object.keys(d.school?.classes ?? {}), ...d.classes.map((c) => c.classKey)])];
  return keys.map((k) => ({ k, rec: d.classes.find((c) => c.classKey === k), sc: d.school?.classes?.[k] }))
    .map((r) => ({ ...r, name: r.rec?.name ?? r.sc?.className ?? r.k }));
}

const addClassRow = () => html`<div class="toolbar cls-add-row no-print"><label class="field">新增課表裡沒有的班級<input type="text" id="new-class" placeholder="例如：高一甲班"></label><button class="self-end btn" data-action="class-add">＋ 新增班級</button></div>`;

/** 這個視角要列的班（三視角清單 A）：全校＝全部；年級、班級＝只有範圍內的 */
function viewRows(app) {
  const inView = viewFilter(app);
  const rows = rosterRows(app);
  return inView ? rows.filter((r) => inView(r.rec ?? { name: r.name, classKey: r.k })) : rows;
}

/** 重複學號的提醒：全校全列；其他視角只列提到這幾班的 */
function rosterDups(data, only = null) {
  const all = duplicateMessages(data);
  const list = only ? all.filter((m) => only.some((c) => m.includes(c.name))) : all;
  return list.map((m) => html`<div class="note warn">! ${m}</div>`);
}

function viewNote(app, cls) {
  if (isSchoolView(app)) return '';
  return onlyNote(cls ? cls.name : rangeName(app.data, app.ui), viewRows(app).length, rosterRows(app).length, '班');
}

/** 名冊檢查（全校與年級視角）：各班人數、缺名單或缺課表的班標出來；點班名把頁首切到那一班 */
function rosterCheck(app) {
  const d = app.data;
  const school = isSchoolView(app);
  const rows = viewRows(app);
  if (!rows.length) return '';
  const issue = rowIssue;
  rows.sort((a, b) => !!issue(b) - !!issue(a) || compareClassName(a.name, b.name));
  const total = rows.reduce((n, r) => n + (r.rec ? trackedStudents(r.rec).length : 0), 0);
  const status = (r) => (issue(r) ? html`<span class="pill warn">! ${issue(r)}</span>` : html`<span class="pill ok">✓ 完成</span>`);
  // 設計稿 P03：要補的事只在頁首狀態列講一次（附按鈕）；這張表一列一班，問題列整列標黃
  return html`
    ${rosterDups(d, school ? null : rows.map((r) => r.rec).filter(Boolean))}
    <section class="card cls-check flush" aria-labelledby="cls-check-h">
      <div class="card-head"><h2 id="cls-check-h">${school ? '全校' : rangeName(d, app.ui)}名冊</h2><span class="small muted">${rows.length} 班・${total} 人</span></div>
      <div class="scroll"><table class="t stack">
        <thead><tr><th>班級</th><th class="num">名冊人數</th><th>狀態</th><th class="no-print"><span class="sr-only">動作</span></th></tr></thead>
        <tbody>${rows.map((r) => html`<tr class="${issue(r) ? 'row-warn' : ''}">
          <td class="td-head">${r.rec ? html`<button type="button" class="link strong" data-action="pick-class" data-id="${r.rec.id}">${r.name}</button>` : html`<span class="strong">${r.name}</span>`}</td>
          <td class="num" data-label="名冊人數">${r.rec?.students?.length ?? 0}</td>
          <td data-label="狀態">${status(r)}</td>
          <td class="td-end no-print"><div class="actions">${!r.rec?.students?.length ? html`<button class="btn sm" data-action="roster-open" data-id="${r.rec?.id ?? ''}" data-key="${r.k}">貼上名單…</button>` : html`<button class="btn sm" data-action="pick-class" data-id="${r.rec.id}">看名單</button>`}${r.rec?.students?.length && !r.sc?.timetableVersions?.length ? html`<a class="btn sm" href="#/timetable">匯入課表</a>` : ''}</div></td></tr>`)}</tbody>
      </table></div>
      ${school ? addClassRow() : ''}
    </section>`;
}

/** 目前班級的名單與設定（名稱、年級、導師、整批貼上、逐一編輯） */
function rosterCard(app, cls) {
  const pasteRows = app.ui.pastePreview;
  const pasteOpen = !!app.ui.rosterOpen || !!app.ui.pasteText || !cls.students.length;
  return html`<section class="card" id="roster">
    <div class="card-head"><h2>${cls.name}${homeroomTag(app.data, cls)}的名單與設定・${cls.students.length} 人${cls.vacantSeats?.length ? `・空號 ${cls.vacantSeats.length} 個` : ''}</h2>
      <div class="actions">
        <label class="check"><input type="checkbox" data-action="set-check" data-key="autoSeat" ${app.data.settings.autoSeat ? 'checked' : ''}> 座號自動編號</label>
        <button class="btn" data-action="student-add">＋ 新增一位</button>
      </div></div>
    <div class="toolbar">
      <label class="field">班級名稱<input type="text" value="${cls.name}" data-action="class-field" data-key="name"></label>
      <label class="field">年級<select data-action="class-field" data-key="grade">${[['', '—'], [10, '高一'], [11, '高二'], [12, '高三']].map(([v, l]) => html`<option value="${v}" ${String(cls.grade ?? '') === String(v) ? 'selected' : ''}>${l}</option>`)}</select></label>
      <label class="field">導師<input type="text" value="${cls.homeroomTeacher ?? ''}" data-action="class-field" data-key="homeroomTeacher"></label>
    </div>
    ${pasteOpen ? html`<div class="paste-box">
      <h3>整批貼上</h3>
      <div class="paste-pair">
        <div>
          <label for="paste-roster" class="small">從 Excel 或校務系統複製「學號、座號、姓名」貼在這裡，一行一位，欄位順序不拘；缺的欄位留空。</label>
          <textarea id="paste-roster" data-action="paste-roster" placeholder="9150101	1	王小明">${app.ui.pasteText ?? ''}</textarea>
        </div>
        <div aria-live="polite">${rosterPreview(pasteRows)}</div>
      </div>
      <div class="justify-end actions"><span class="mr-auto small muted">按加入前不會改動名單。</span><button class="btn" data-action="paste-clear">取消</button><button class="btn primary" data-action="paste-apply" ${pasteRows?.length ? '' : 'disabled'}>加入名單${pasteRows?.length ? `（${pasteRows.length} 位）` : ''}</button></div>
    </div>` : ''}
    ${batchBar(app, 'stu', cls.students.map((s) => s.id), [{ action: 'stu-batch-del', del: true, label: (n) => `刪除 ${n} 位` }])}
    ${cls.students.length ? html`<div class="scroll"><table class="t roster stack">
      <thead><tr><th class="w100">座號</th><th>學號</th><th>姓名</th><th>操作</th></tr></thead>
      <tbody>${withVacant(cls).map((s) => s.vacant ? html`<tr class="row-vacant"><td colspan="4" class="small muted"><span class="tag">空號</span> ${s.seat} 號：名冊上沒有這位學生，不算人數、不判定</td></tr>` : html`<tr>
        <td data-label="座號">${pickRowBox(app, 'stu', s.id, s.name ?? '')}<input class="w80" type="number" min="1" value="${s.seat ?? ''}" aria-label="座號" data-action="student-field" data-id="${s.id}" data-key="seat"></td>
        <td class="td-no" data-label="學號"><input type="text" value="${s.studentNo ?? ''}" aria-label="學號" data-action="student-field" data-id="${s.id}" data-key="studentNo"></td>
        <td class="td-name" data-label="姓名"><input type="text" value="${s.name ?? ''}" aria-label="姓名" data-action="student-field" data-id="${s.id}" data-key="name"></td>
        <td class="td-end"><button class="btn sm row-del" data-action="student-del" data-id="${s.id}">刪除</button></td></tr>`)}</tbody>
    </table></div>` : html`<div class="empty-state">還沒有學生，可以整批貼上或逐一新增。</div>`}
    <div class="manage"><h3 class="small">管理這一班</h3>
      <div class="manage-row"><button class="btn sm" data-action="seat-renumber" ${cls.students.length ? '' : 'disabled'}>${app.ui.armed === `renumber:${cls.id}` ? '再按一次確定重編' : '依目前順序重編座號'}</button><span class="small muted">全班座號照現在的排列順序改成 1、2、3…；姓名、學號、缺曠紀錄不變。</span></div>
    </div>
  </section>`;
}

/** 名單依座號排列，名冊上的空號照座號插進去（Issue #201）；已經有學生的座號不再算空號 */
export function withVacant(cls) {
  const list = [...(cls.students ?? [])];
  const taken = new Set(list.map((s) => Number(s.seat)).filter(Boolean));
  for (const seat of cls.vacantSeats ?? []) if (!taken.has(seat)) list.push({ seat, vacant: true });
  return list.sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999) || (a.vacant ? 1 : 0) - (b.vacant ? 1 : 0));
}

/** 名單貼上的預覽表（貼上即預覽） */
function rosterPreview(rows) {
  if (!rows) return html`<div class="empty-state small">貼上後這裡會立刻顯示讀到的學生。</div>`;
  if (!rows.length) return html`<div class="empty-state small">沒有讀到學生。</div>`;
  const warnOf = (r) => (!r.name ? '沒有姓名' : !r.studentNo ? '沒有學號' : r.autoSeat ? '座號自動編' : '');
  const warnN = rows.filter((r) => warnOf(r) && !r.autoSeat).length;
  return html`<div class="actions"><span class="pill ok">✓ 讀到 ${rows.length} 位</span>${warnN ? html`<span class="pill warn">! ${warnN} 位缺資料</span>` : ''}${rows.some((r) => r.autoSeat) ? html`<span class="pill info">● ＊為自動編的座號</span>` : ''}</div>
    <div class="scroll"><table class="t"><thead><tr><th>座號</th><th>學號</th><th>姓名</th><th>說明</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr class="${warnOf(r) && !r.autoSeat ? 'row-warn' : ''}"><td>${r.seat ?? '—'}${r.autoSeat ? '＊' : ''}</td><td>${r.studentNo || '—'}</td><td>${r.name || '—'}</td><td class="small">${warnOf(r)}</td></tr>`)}</tbody></table></div>`;
}
