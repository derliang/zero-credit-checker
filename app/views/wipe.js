// 「全部刪除」的入口（各步驟頁最下方，和匯入鈕分開）與確認視窗
import { fileLabel } from '../filebtn.js';
import { html, raw, icon } from '../ui.js';
import { WIPE_KINDS, wipeCounts, wipeSummary, rosterWipeCounts, attendanceWipeCounts } from '../wipe.js';
import { rangeClasses, rangeName } from './rangecard.js';
import { studentRecordCount } from '../decisions.js';
import { isSchoolView } from './scope.js';

/** 課表、調課單、行事曆頁首的「刪除全部○○」（使用者 2026-12-29）：和設定裡的整批刪除同一個確認窗，清全校。只在全校視角出現 */
export function wipeButton(app, kind) {
  const n = wipeCounts(app.data, kind);
  if (!isSchoolView(app) || (!n.imported && !n.manual)) return '';
  return html`<button type="button" class="btn row-del" data-action="wipe-open" data-kind="${kind}">${icon('trash', 16)}刪除全校${WIPE_KINDS[kind].name}…</button>`;
}

/** 刪完後在該頁頁首下方提示，下一步之前可以復原 */
export function wipeUndoNote(app, kind) {
  const u = app.ui.wipeUndo;
  if (u?.kind !== kind || u.rev !== app.rev) return '';
  return html`<div class="note info no-print" role="status">● 已刪除全校${WIPE_KINDS[kind].name}。<button type="button" class="btn sm" data-action="wipe-undo">復原</button></div>`;
}

/** 第 15 項：設定 → 資料與備份：各類資料的整批刪除與重新匯入。匯入、刪除各一欄，按鈕同高同寬、刪除在最右 */
export function wipeCards(app, importButtons = {}) {
  const undo = app.ui.wipeUndo;
  const undoBtn = (action) => html` <button type="button" class="btn sm" data-action="${action}">復原刪除</button>`;
  const row = (name, now, importBtn, delBtn) => html`<tr><td class="td-head">${name}</td><td data-label="目前">${now}</td><td class="bulk-imp">${importBtn}</td><td class="bulk-del">${delBtn}</td></tr>`;
  const none = html`<span class="muted">沒有資料</span>`;
  const del = (label, attrs, off) => html`<button type="button" class="btn row-del" ${attrs} ${off ? raw('disabled') : ''}>${icon('trash', 16)}${label}</button>`;
  const students = rosterWipeCounts(app.data, app.data.classes.map((c) => c.id)).students;
  const rosterUndo = app.ui.rosterUndo && app.ui.rosterUndo.rev === app.rev;
  return html`<section class="card" id="bulk" tabindex="-1">
    <h2>整批刪除與重新匯入</h2>
    <p class="small muted">匯入的資料有錯、要整批重來時使用。範圍是全校所有班級；刪除前會先出現確認視窗。刪除後可以馬上按「復原刪除」，做了其他修改就不能復原。</p>
    <div class="scroll"><table class="t stack bulk-t"><thead><tr><th>資料</th><th>目前</th><th>匯入</th><th>刪除</th></tr></thead><tbody>
      ${row('學生名冊', html`${students ? `${students} 人` : none}${rosterUndo ? undoBtn('roster-wipe-undo') : ''}`, importButtons.roster ?? '', del('刪除全校學生名冊…', raw('data-action="roster-wipe-open" data-all="1"'), !students))}
      ${Object.entries(WIPE_KINDS).map(([kind, { name }]) => {
        const n = wipeSummary(app.data, kind);
        const canUndo = undo?.kind === kind && undo.rev === app.rev;
        const imp = n.imported ? `匯入${n.files ? ` ${n.files} 個檔案` : '（檔案數沒有記錄）'}・${n.records} ${n.unit}` : '';
        const now = [imp, n.manual ? `手動 ${n.manual} 筆` : ''].filter(Boolean).join('、');
        return row(name, html`${now || none}${canUndo ? undoBtn('wipe-undo') : ''}`, importButtons[kind] ?? '',
          del(`刪除全校${name}…`, html`data-action="wipe-open" data-kind="${kind}"`, !n.imported && !n.manual));
      })}
    </tbody></table></div>
  </section>`;
}

/** 資料夾模式的確認窗多一個勾選（預設不勾）：連「報表存證」與「原始檔」一起刪 */
function filesCheck(app) {
  if (app.mode !== 'folder') return '';
  return html`<label class="check"><input type="checkbox" data-action="wipe-files" ${app.ui.wipeFiles ? raw('checked') : ''}>連資料夾裡的「報表存證」與「原始檔」一起刪（不勾就保留）</label>
      ${app.ui.wipeFiles ? html`<div class="note danger">✕ 兩個資料夾裡所有學期、所有種類的存檔都會刪掉，<b>不能復原</b>（「復原刪除」只救得回資料，救不回這些檔案）。刪掉後，以前下載的報表無法再重現。</div>` : ''}`;
}

export function wipeDialog(app) {
  const w = app.ui.wipe;
  if (!w) return '';
  const { name, manual } = WIPE_KINDS[w.kind];
  const n = wipeCounts(app.data, w.kind);
  const total = n.imported + (w.manual ? n.manual : 0);
  return html`<div class="dialog-back no-print"><section class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="wipe-title">
    <header><h2 id="wipe-title">刪除全校${name}？</h2></header>
    <div class="body">
      <p>範圍：<b>全校所有班級</b>，不只目前這一班。</p>
      <p>匯入的資料：<b>${n.imported} ${n.unit}</b>${manual && n.manual ? html`；${manual}：<b>${n.manual} 筆</b>` : ''}。</p>
      <p>刪除後，相關的應出席節數、缺課數與判定會立刻重算；要重新匯入正確的檔案才會恢復。之前手動刪除或停用的紀錄也會一併清掉。</p>
      ${manual && n.manual ? html`<label class="check"><input type="checkbox" data-action="wipe-manual" ${w.manual ? raw('checked') : ''}>連${manual}一起刪（不勾就保留）</label>` : ''}
      ${filesCheck(app)}
      <p class="small">建議先下載備份：<button type="button" class="btn sm" data-action="export-backup">${fileLabel('backup')}</button></p>
    </div>
    <footer><button type="button" class="btn" data-action="wipe-cancel">取消</button>
      <button type="button" class="btn danger" data-action="wipe-confirm" ${total ? '' : raw('disabled')}>確定刪除 ${total} ${n.unit}</button></footer>
  </section></div>`;
}


/** 第 1 步「刪除目前名單」的範圍：跟著頁首「目前查看」（全校含不檢核的班；年級；單一班） */
export function rosterWipeScope(app) {
  const d = app.data;
  // 從「整批刪除」表按的：固定全校
  if (app.ui.rosterWipe === 'all') return { ids: d.classes.map((c) => c.id), name: '全校', all: true };
  const cls = d.classes.find((c) => c.id === d.currentClassId);
  const range = app.ui.cross ? app.ui.range : null;
  const list = !app.ui.cross ? [cls].filter(Boolean)
    : range?.grade != null || range?.ids ? rangeClasses(d, range) : d.classes;
  return { ids: list.map((c) => c.id), name: rangeName(d, app.ui, cls) };
}

export function rosterWipeDialog(app) {
  if (!app.ui.rosterWipe) return '';
  const { ids, name, all } = rosterWipeScope(app);
  const n = rosterWipeCounts(app.data, ids);
  const notices = ids.reduce((sum, classId) => sum + studentRecordCount(app.data, { classId }), 0);
  const one = !all && !app.ui.cross;
  return html`<div class="dialog-back no-print"><section class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="rw-title">
    <header><h2 id="rw-title">刪除${name}的學生名單？</h2></header>
    <div class="body">
      <p>範圍：<b>${one ? name : `${name} ${n.classes} 班`}，共 ${n.students} 人</b>（${all ? '全校所有班級' : '跟著上方「目前查看」'}）。</p>
      <p>一起刪除：這些學生的請假與缺曠紀錄 <b>${n.records} 筆</b>${notices ? html`、預警通知與申復紀錄 <b>${notices} 筆</b>` : ''}。</p>
      <p class="small muted">課表、行事曆、調課單不受影響。刪除後可以馬上復原；做了其他修改就不能復原。</p>
      ${filesCheck(app)}
      <p class="small">建議先下載備份：<button type="button" class="btn sm" data-action="export-backup">${fileLabel('backup')}</button></p>
    </div>
    <footer><button type="button" class="btn" data-action="roster-wipe-cancel">取消</button>
      <button type="button" class="btn row-del confirm" data-action="roster-wipe-confirm" ${n.students ? '' : raw('disabled')}>確定刪除 ${n.students} 人</button></footer>
  </section></div>`;
}

/** 第 5 步「刪除所有缺曠」的確認窗；範圍一律全校（使用者 2026-12-29） */
export function attendanceWipeDialog(app) {
  if (!app.ui.attWipe) return '';
  const n = attendanceWipeCounts(app.data);
  return html`<div class="dialog-back no-print"><section class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="aw-title">
    <header><h2 id="aw-title">刪除全校缺曠紀錄？</h2></header>
    <div class="body">
      <p>範圍：<b>全校所有班級</b>，不只目前這一班。</p>
      <ul>
        <li>缺曠檔匯入 <b>${n.imported} 筆</b></li>
        <li>從 Excel 貼上 <b>${n.pasted} 筆</b></li>
        <li>手動登記 <b>${n.manual} 筆</b></li>
        <li>週課表補登 <b>${n.roll} 筆</b></li>
      </ul>
      <p class="small muted">名單、課表、調課單、行事曆不受影響。刪除後可以馬上復原；做了其他修改就不能復原。</p>
      ${filesCheck(app)}
      <p class="small">建議先下載備份：<button type="button" class="btn sm" data-action="export-backup">${fileLabel('backup')}</button></p>
    </div>
    <footer><button type="button" class="btn" data-action="att-wipe-cancel">取消</button>
      <button type="button" class="btn row-del confirm" data-action="att-wipe-confirm" ${n.total || n.files ? '' : raw('disabled')}>確定刪除全校缺曠紀錄</button></footer>
  </section></div>`;
}
