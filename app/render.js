// 整頁重畫（#324）：依網址組出畫面。main.js 把 paint 接給各動作模組用的 render()。
import { ENGINE_VERSION } from '../src/index.js';
import { appFoot } from './foot.js';
import { copyrightView } from './copyright.js';
import { consentDialog, hasConsent } from './consent.js';
import { supportsFolderAccess } from './storage.js';
import { readOnlySafe } from './terms.js';
import { termSheetRows, termWizard } from './views/termview.js';
import { folderDialog } from './views/folderview.js';
import { setupView } from './views/setup.js';
import { useSchoolClassOrder } from './dashboard.js';
import { homeModel } from './home.js';
import { homeView } from './views/home.js';
import { studentNames, applyProjection } from './projection.js';
import { compute, computeAll, canCompute, classView, trackedClasses, isWaiting } from './model.js';
import { html, raw, verdictView, joinArrows } from './ui.js';
import { overviewView, isClassHold, seatName } from './views/overview.js';
import { todoView } from './views/todo.js';
import { issuesFor, finalStatus, issueStep, issueHref } from './issues.js';
import { wipeDialog, rosterWipeDialog, attendanceWipeDialog } from './views/wipe.js';
import { subjectView } from './views/subject.js';
import { studentView } from './views/student.js';
import { timetableView } from './views/timetable.js';
import { versionDialog } from './views/tt-versions.js';
import { settingsView } from './views/settings.js';
import { classesView } from './views/classes.js';
import { importDialog } from './views/importview.js';
import { calendarView } from './views/calendar.js';
import { movesView } from './views/moves.js';
import { leaveView } from './views/leave.js';
import { rollView } from './views/roll.js';
import { locBar, fitCrumbs } from './trail.js';
import { crumbsFor } from './crumbs.js';
import { enhanceWideTables, watchWideTables } from './widetable.js';
import { measureSticky, watchSticky } from './stickylist.js';
import { stepMenu, todoSide, openAskDialog, stepHead, scopeText, helpSide } from './views/shell.js';
import { rangeClasses, rangeName } from './views/rangecard.js';
import { flowStatus, STEPS } from './flow.js';
import { undoBar } from './views/undo.js';
import { movesAskDialog } from './views/movesconfirm.js';
import { originalsDialog } from './views/originals.js';
import { proofDialog } from './views/proofs.js';
import { verdictLogDialog } from './views/verdictcard.js';
import { reportPickView } from './views/reportpick.js';
import { pickChoices, dlView } from './actions/download.js';
import { loadProofList } from './actions/evidence.js';
import { termWizCtx } from './actions/workspace.js';
import { curTerm, termKeys, readOnlyNow, oldTermNow, cls, syncVerdicts } from './core.js';
import { paintProblem } from './feedback.js';
import { captureFocus, restoreFocus } from './focus.js';
import { nav, menuExtra, scopeNote } from './nav.js';
import { syncPickAll } from './pickboxes.js';
import { openingView, parseRoute, narrowTo, scopeKey, noteNarrowed, crossRoute, stepMarks } from './route.js';
import { root, painting, app, host } from './state.js';

/**
 * 第 21 項：舊學期唯讀時，頁面上會改資料的按鈕、欄位一律停用（灰掉）；換頁、篩選、展開、下載照常。
 * 用「可以按的」清單判斷：沒列在清單上的動作都當成會改資料，寧可多停用（readOnlySafe）。
 */
function lockForReadOnly() {
  const scope = root.querySelectorAll('.page, .dialog-back:not([data-action="dl-backdrop"]):not([data-action="tw-backdrop"])');
  for (const box of scope) {
    for (const el of box.querySelectorAll('button, input, select, textarea')) {
      const a = el.dataset.action ?? '';
      const ok = a ? readOnlySafe(a) : (el.type === 'search' || el.tagName === 'SELECT' && el.closest('.filters, .toolbar'));
      if (ok) continue;
      el.disabled = true;
      el.classList.add('ro-off');
      el.closest('label.btn')?.classList.add('ro-off');
      // 設計稿 D：表格每列的動作按鈕（改日期、編輯、刪除…）不出現，只灰掉其他地方的按鈕
      if (el.closest('td') && el.closest('.btn')) (el.closest('label.btn') ?? el).classList.add('ro-hide');
    }
    for (const table of box.querySelectorAll('table')) hideEmptyColumns(table);
  }
}

/** 唯讀時動作按鈕藏起來後，整欄都空的欄（例如「操作」）連標題一起藏 */
function hideEmptyColumns(table) {
  const head = table.tHead?.rows[0];
  if (!head) return;
  const n = head.cells.length;
  const rows = [...table.tBodies].flatMap((b) => [...b.rows]).filter((r) => r.cells.length === n);
  if (!rows.length) return;
  const shown = (cell) => {
    if (!cell.querySelector('.ro-hide')) return cell.textContent.trim() !== '';
    const c = cell.cloneNode(true);
    for (const x of c.querySelectorAll('.ro-hide')) x.remove();
    return c.textContent.trim() !== '' || !!c.querySelector('input, select, img, svg');
  };
  for (let i = 0; i < n; i++) {
    if (!rows.some((r) => r.cells[i].querySelector('.ro-hide'))) continue;
    if (rows.some((r) => shown(r.cells[i]))) continue;
    head.cells[i].classList.add('ro-hide');
    for (const r of rows) r.cells[i].classList.add('ro-hide');
  }
}

export function paint() {
  if (painting.batch) { painting.batch.render = true; return; }
  renderPage();
  syncPickAll();
}

function renderPage() {
  useSchoolClassOrder(app.data);   // 班序照全校課表（學校自己的順序）
  if (app.data && app.ui.cross === undefined) openingView();
  const r = parseRoute();
  // 版權聲明不需要資料：還沒載入也能從網址直接開
  if (!app.data && r.name === 'copyright') {
    root.innerHTML = String(copyrightView({ home: true })) + String(appFoot());
    document.title = '版權聲明・0 學分檢核小幫手'; return;
  }
  if (!app.data || r.name === 'setup') {
    const f = captureFocus();
    root.innerHTML = String(setupView(app, { folderAccess: supportsFolderAccess() })) + String(appFoot()) + String(hasConsent() ? '' : consentDialog());
    // 還沒同意時背景整個不能操作：只蓋住畫面擋不了鍵盤 Tab
    if (!hasConsent()) for (const el of root.children) if (!el.classList.contains('dialog-back')) el.inert = true;
    restoreFocus(f);
    paintProblem();
    document.title = '0 學分檢核小幫手'; return;
  }
  app.termInfo = { cur: curTerm(), newest: termKeys()[0], readOnly: readOnlyNow(), oldTerm: oldTermNow(), unlocked: app.unlocked.has(curTerm()) && termKeys()[0] !== curTerm() };
  if (r.name === 'import') { location.replace('#/classes'); return; }   // 舊「匯入資料」頁已取消：入口分散到各步驟
  // 常見的舊名稱轉到現在對應的頁（設計稿第二份第 24 項）
  if (ROUTE_ALIAS[r.name]) { location.replace(`#/${ROUTE_ALIAS[r.name]}`); return; }
  if (r.name !== 'classes') delete app.ui.clsFirst;   // 下次進第 1 步重新排：要檢核的班在前
  if (['student', 'subject'].includes(r.name) && r.query.get('class')) {
    // 跨班總覽點進來：切到該生所在班級（返回總覽時仍是跨班）
    const id = r.query.get('class');
    if (app.data.classes.some((x) => x.id === id)) app.data.currentClassId = id;
  }
  // 「前往處理」連結帶 ?class= 到其他頁：切一次班就把參數拿掉，之後換班級選單才不會被網址蓋回去
  if (['classes', 'moves', 'leave', 'settings', 'timetable', 'roll', 'calendar'].includes(r.name) && r.query.get('class')) {
    const id = r.query.get('class');
    if (app.data.classes.some((x) => x.id === id)) narrowTo(id);
    r.query.delete('class');
    const qs = String(r.query);
    history.replaceState(null, '', `#/${r.name}${qs ? `?${qs}` : ''}`);
  }
  // 學生頁「新增請假」：直接開週課表補登，選好該生、跳到最近一週（第 12 項）
  if (r.name === 'roll' && r.query.get('student')) {
    app.ui.rollSid = r.query.get('student'); app.ui.rollMode = 'student'; app.ui.rollDate = ''; app.ui.rollMenu = null; app.ui.rollAnchor = null;
    history.replaceState(null, '', '#/roll');
  }
  // 設定：?tab= 指定分區（「前往處理」連結用）；#錨點 捲到那張卡（例如 ?tab=rules#scope 檢核範圍）
  if (r.name === 'settings' && r.query.get('tab')) {
    const [tab, anchor] = r.query.get('tab').split('#');
    app.ui.setTab = tab;
    history.replaceState(null, '', '#/settings');
    if (anchor) setTimeout(() => { const el = document.getElementById(anchor); el?.scrollIntoView?.({ block: 'start' }); el?.focus?.({ preventScroll: true }); }, 0);
  }
  // ?move=單號,單號 或 pending：標出那幾筆；目前班級沒有就切到全校
  if (r.name === 'moves' && r.query.get('move')) {
    const want = r.query.get('move');
    app.ui.moveAt = want === 'pending' ? 'pending' : want.split(',');
    app.ui.mvIssue = ''; app.ui.mvCls = ''; app.ui.mvKind = '';   // 清單改展開指到的那一件
    // 頁首選的那一班沒有這幾筆：頁首改看全校（第 8 項：範圍只看頁首）
    const own = classView(app.data, cls())?.moves ?? [];
    if (!app.ui.cross && !own.some((m) => (want === 'pending' ? isWaiting(m) : app.ui.moveAt.includes(m.id)))) { app.ui.cross = true; app.ui.range = null; }
    app.ui.mvView = app.ui.mvView === 'date' ? 'sheet' : app.ui.mvView;
    history.replaceState(null, '', '#/moves');
  }
  // 舊的缺曠儀表板網址（已併入檢核結果，設計稿第 11 項）：轉到對應的範圍
  if (r.name === 'dashboard') {
    const [level, a, b] = r.args;
    if (level === 'student' && b) { location.replace(`#/home/${encodeURIComponent(b)}?class=${encodeURIComponent(a)}`); return; }
    if (level === 'class' && app.data.classes.some((x) => x.id === a)) { app.data.currentClassId = a; app.ui.cross = false; } else { app.ui.cross = true; app.ui.range = level === 'grade' ? { grade: Number(a) } : null; }
    location.replace('#/home'); return;
  }
  // 檢核結果 ?range=grade:1（分布列點年級）、?class=（點班級）
  if (['overview', 'home'].includes(r.name) && (r.query.get('range') || r.query.get('class'))) {
    const g = /^grade:(\d)$/.exec(r.query.get('range') ?? '');
    const id = r.query.get('class');
    const before = scopeKey();
    if (id && app.data.classes.some((x) => x.id === id)) narrowTo(id);
    else if (g) { app.ui.cross = true; app.ui.range = { grade: Number(g[1]) }; noteNarrowed(before); }
    else if (r.query.get('range') === 'school') { app.ui.cross = true; app.ui.range = null; }   // 回全校（#263）
    r.query.delete('range'); r.query.delete('class');
    const qs = String(r.query);
    history.replaceState(null, '', `#/${[r.name, ...r.args.map(encodeURIComponent)].join('/')}${qs ? `?${qs}` : ''}`);
  }
  if (r.name === 'home' && r.args[0]) {
    const owner = app.data.classes.find((x) => x.students.some((s) => s.id === r.args[0]));
    if (owner) { app.data.currentClassId = owner.id; app.ui.cross = false; }
  }
  const c = cls();
  // 名單貼上預覽依目前班級編座號：換了班就清掉，不能套到另一班
  if ((app.ui.pastePreview || app.ui.pasteText) && app.ui.pasteFor !== c?.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; }
  const result = c ? compute(app.data, c, app.rev) : null;
  const view = classView(app.data, c);
  if (r.name === 'timetable' && r.query.get('date')) { app.ui.ttDate = r.query.get('date'); app.ui.ttTab = 'actual'; history.replaceState(null, '', '#/timetable'); }
  if (r.name === 'timetable' && r.query.get('tab')) { app.ui.ttTab = r.query.get('tab'); history.replaceState(null, '', '#/timetable'); }
  if (r.name === 'overview' && r.query.get('anomalies')) { app.ui.showAnomalies = true; }
  if (r.name !== 'moves') app.ui.mvOpen = false;
  if (r.name === 'student') {
    // 換了學生回到「各科判定」；?tab=att 等直接開指定分頁（學生缺曠清單的「看檢核」）
    if (app.ui.stuFor !== r.args[0]) { app.ui.stuFor = r.args[0]; app.ui.stuTab = 'subjects'; app.ui.confirmDelAbs = ''; app.ui.absMonth = ''; }
    // ?month=2026-10：請假紀錄直接篩到那個月
    if (r.query.get('month')) app.ui.absMonth = r.query.get('month');
    // ?at=2026-10-05_3：標出那一筆（篩選條件會藏住它，一併清掉）
    if (r.query.get('at')) { app.ui.stuAt = r.query.get('at'); app.ui.absSubject = ''; app.ui.absKind = ''; app.ui.absMonth = ''; }
    if (r.query.get('tab')) {
      app.ui.stuTab = r.query.get('tab');
      const q = new URLSearchParams(r.query); q.delete('tab'); q.delete('month'); q.delete('at');
      const qs = String(q);
      history.replaceState(null, '', `#/student/${r.args.map(encodeURIComponent).join('/')}${qs ? `?${qs}` : ''}`);
    }
  }
  // 第 1、8 項：全校（或某年級）時每一頁都算整個範圍的待處理與步驟狀態
  const crossOn = !!app.ui.cross && crossRoute(r.name);
  const members = crossOn ? rangeClasses(app.data, app.ui.range) : [];
  const all = crossOn && members.length && canCompute(app.data, members[0]) ? computeAll(app.data, app.rev, members) : null;
  const pseudo = crossOn ? { id: '__all__', name: rangeName(app.data, app.ui, c), members, timetableVersions: members.flatMap((x) => classView(app.data, x).timetableVersions) } : null;
  let body;
  const needs = (what, head = '') => html`<div class="page">${head}<div class="card empty-state"><h2>${what}</h2>
    <div class="actions">${!trackedClasses(app.data).length ? html`<a class="btn primary" href="#/classes">到第 1 步匯入學生名冊</a>` : ''}
    ${!canCompute(app.data, c) ? html`<a class="btn" href="#/calendar">到第 3 步設定學期</a>` : ''}</div></div></div>`;
  const ready = c && result && !result.error;
  let verdicts = null;
  const scoped = { cross: crossOn, members, all, pseudo };
  switch (r.name) {
    case 'home': break;   // 首頁要用流程狀態與待處理，下面算完再畫
    case 'todo': {
      app.ui.showAnomalies = true;
      app.ui.issueAt = r.query.get('item') ?? '';
      if (crossOn) body = all ? todoView(app, pseudo, all, { cross: true }) : needs('還沒有可處理的資料');
      else body = ready ? todoView(app, view, result) : needs(result?.error ? `計算發生錯誤：${result.error.message}` : '還沒有可處理的資料');
      break;
    }
    case 'overview': {
      app.verdictModel = syncVerdicts();
      if (crossOn) {
        body = all ? overviewView(app, pseudo, all, { cross: true }) : needs('還不能檢核：需要 0 學分檢核對象與學期日期', stepHead('overview', '檢核結果'));
      } else body = ready ? overviewView(app, view, result) : needs(result?.error ? `計算發生錯誤：${result.error.message}` : '還不能檢核：需要 0 學分檢核對象與學期日期', stepHead('overview', '檢核結果'));
      break;
    }
    case 'student': body = ready ? studentView(app, view, result, r.args[0]) : needs('還不能計算'); break;
    case 'subject': body = ready ? subjectView(app, view, result, r.args[0], r.args[1]) : needs('還不能計算'); break;
    case 'timetable': body = timetableView(app, view, ready ? result : null, scoped); break;
    case 'calendar': body = calendarView(app, view, scoped); break;
    case 'moves': body = movesView(app, view, ready ? result : null, scoped); break;
    case 'leave': body = leaveView(app, view, result, scoped); break;
    case 'roll': body = rollView(app, view, ready ? result : null, scoped); break;
    case 'settings': loadProofList(); body = settingsView(app, view, ready ? result : null, scoped); break;
    case 'classes': body = classesView(app, scoped); break;
    case 'copyright': body = copyrightView(); break;
    default: body = notFound((app.ui.trail ?? []).at(-1) ?? null);
  }
  if (crossOn ? all : ready) verdicts = countVerdicts(crossOn ? all : result);
  const issues = crossOn ? (all ? issuesFor(app, pseudo, all) : null) : ready ? issuesFor(app, view, result) : null;
  const final = issues ? finalStatus(crossOn ? all : result, issues) : null;
  const flow = flowStatus(app.data, verdicts, issues, final);
  if (r.name === 'home') {
    app.ui.narrow = !!window.matchMedia?.('(max-width: 719px)').matches;
    const scopeMembers = crossOn ? members : c ? [c] : [];
    body = homeView(app, {
      flow, issues, members: scopeMembers, model: homeModel(app.data, app.rev, { classIds: scopeMembers.map((x) => x.id) }),
      scope: { cross: crossOn, range: app.ui.range, cls: c }, studentId: r.args[0] ? decodeURIComponent(r.args[0]) : '',
    });
  }
  const { cur, under } = stepMarks(r.name);
  // 範圍縮到年級或班級時，「待處理」另寫全校件數（#300）
  let schoolOpen = null;
  if (!(crossOn && !app.ui.range)) {
    const whole = rangeClasses(app.data, null);
    if (whole.length && canCompute(app.data, whole[0])) {
      const school = { id: '__all__', name: '全校', members: whole, timetableVersions: whole.flatMap((x) => classView(app.data, x).timetableVersions) };
      schoolOpen = issuesFor(app, school, computeAll(app.data, app.rev, whole)).open.length;
    }
  }
  const y = window.scrollY;
  const focus = captureFocus();
  const dlgScroll = document.querySelector('.dialog > .body')?.scrollTop ?? 0;
  const rollScroll = document.querySelector('.roll-list')?.scrollTop ?? null;
  root.innerHTML = slotSpacing(String(nav(r.name, flow, issues, schoolOpen)) + String(body) + String(wipeDialog(app)) + String(rosterWipeDialog(app)) + String(attendanceWipeDialog(app)) + String(versionDialog(app)) + String(appFoot())
    + String(reportPickView(app, pickChoices())) + String(dlView()) + String(movesAskDialog(app)) + String(openAskDialog(app)) + String(originalsDialog(app)) + String(proofDialog(app, ENGINE_VERSION)) + String(verdictLogDialog(app.data.verdictLog, app.ui.verdictLog))
    + (app.ui.todoSide ? String(todoSide(issues, { stepOf: issueStep, hrefOf: issueHref, school: schoolOpen })) : '')
    + (app.ui.helpSide ? String(helpSide(app.ui.helpSide, app.data)) : '') + String(importDialog(app)) + String(folderDialog(app.ui.folderAsk))
    + (app.ui.stepMenu ? String(stepMenu(flow, cur, scopeText(app.data), app.theme, raw(String(termSheetRows({ cur: curTerm(), keys: termKeys() })) + String(menuExtra(r.name) ?? '')), under)) : '')
    + String(termWizard(app.ui.termWiz, app.ui.termWiz ? termWizCtx() : null)));
  root.classList.toggle('read-only', app.termInfo.readOnly);
  if (app.termInfo.readOnly) lockForReadOnly();
  // 位置列每頁一條、在最上面，統一在這裡畫（學生頁和上一位／下一位同一列）；待辦改由頁首「待處理 N」按鈕（第 10 項）
  // 套用後的提醒放在位置列右邊、只畫一次（Issue 478 方案 C）
  const pageEl = root.querySelector('.page');
  const undo = String(undoBar(app));
  if (pageEl) {
    const stuNav = pageEl.querySelector('.stu-nav');
    const loc = String(pageLoc(r));
    // 學生頁的位置列本來就和上一位／下一位同一列（.stu-nav），提醒接在後面即可
    if (stuNav) stuNav.insertAdjacentHTML('afterbegin', loc + (undo ? joinArrows(undo) : ''));
    else pageEl.insertAdjacentHTML('afterbegin', undo ? `<div class="loc-row">${loc}${joinArrows(undo)}</div>` : loc);
    (stuNav ?? pageEl.querySelector(undo ? '.loc-row' : '.crumbs.loc'))?.insertAdjacentHTML('afterend', scopeNote(r.name));
  } else if (undo) root.querySelector('.nav')?.insertAdjacentHTML('afterend', `<div class="loc-row">${joinArrows(undo)}</div>`);
  app.ui.here = { hash: location.hash, label: hereLabel(r) };
  app.lastIssues = issues;
  window.scrollTo(0, y);
  const dlg = document.querySelector('.dialog > .body');
  if (dlg && dlgScroll) dlg.scrollTop = dlgScroll;
  keepRollList(rollScroll);
  for (const box of root.querySelectorAll('input.dl-mixed')) box.indeterminate = true;
  enhanceWideTables(root);
  watchWideTables(() => root);
  measureSticky(root);
  watchSticky(() => root);
  fitCrumbs(root);
  applyProjection(root, () => studentNames(app.data));
  restoreFocus(focus);
  paintProblem();
  const page = !KNOWN_ROUTES.includes(r.name) ? '找不到這個頁面' : ({ home: '首頁', todo: '待處理', overview: '檢核結果', student: '學生', subject: '單科明細', timetable: '課表', calendar: '學期與行事曆', moves: '調課單', leave: '請假與缺曠', roll: '週課表補登', settings: '設定', classes: '班級與學生', copyright: '版權聲明' })[r.name] ?? '';
  document.title = `${page}・0 學分檢核小幫手`;
}

const PAGE_NAMES = { todo: '待處理', overview: '檢核結果', roll: '週課表補登', settings: '設定', copyright: '版權聲明' };

const KNOWN_ROUTES = ['home', 'todo', 'overview', 'student', 'subject', 'timetable', 'calendar', 'moves', 'leave', 'roll', 'settings', 'classes', 'copyright'];

const ROUTE_ALIAS = { semester: 'calendar', term: 'calendar', absences: 'leave', attendance: 'leave', results: 'overview', check: 'overview' };

/** 不存在的網址：有名字的頁面、回得去的按鈕（設計稿第二份第 24 項） */
function notFound(back) {
  return html`<div class="page">
    <div class="card empty-state"><h2>找不到這個頁面</h2><p>網址可能打錯，或是舊版的連結。</p>
    <div class="actions"><a class="btn primary" href="#/overview" data-nav="root">回檢核結果</a>${back && back.hash !== '#/overview' ? html` <a class="btn" href="${back.hash}" data-nav="back">回上一頁</a>` : ''}</div></div></div>`;
}

/** 位置列：麵包屑只看路由與範圍，返回鈕看足跡 */
function pageLoc(r) {
  return locBar((app.ui.trail ?? []).at(-1) ?? null, crumbsFor(app.data, { route: r.name, args: r.args, ui: app.ui }), app.ui.crumbOpen);
}

/** 這一頁在別頁位置列上的名字 */
function hereLabel(r) {
  const step = STEPS.find((s) => s.key === r.name);
  if (r.name === 'home') return '首頁';
  if (r.name === 'overview') return '檢核結果';
  if (step) return `第 ${step.num} 步 ${step.label}`;
  if (r.name === 'student' || r.name === 'subject') {
    const s = app.data.classes.flatMap((c) => c.students).find((x) => x.id === r.args[0]);
    const who = s ? seatName(s) : '學生';
    return r.name === 'subject' ? `${who}・${r.args[1] ?? ''}` : who;
  }
  return PAGE_NAMES[r.name] ?? '上一頁';
}

/** 週課表補登的學生清單：重畫後停在原捲動位置；換到清單外的學生（↑↓）時捲到看得到 */
function keepRollList(top) {
  const list = document.querySelector('.roll-list');
  if (!list) return;
  if (top != null) list.scrollTop = top;
  const on = list.querySelector('.rs.on');
  if (!on) return;
  const box = list.getBoundingClientRect();
  const row = on.getBoundingClientRect();
  if (row.top < box.top) list.scrollTop -= box.top - row.top;
  else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom;
}

/** 檢核結果的已達科數（導覽列摘要用） */
function countVerdicts(result) {
  const students = new Set();
  const held = new Set();
  for (const st of result.students ?? []) for (const sr of st.subjects) {
    const v = verdictView(sr, app.ui.variant).cls;
    if (v === 'all') students.add(st.student.id);
    else if (v === 'held') held.add(sr.subject);
  }
  const checks = result.classes ? result.classes.flatMap((x) => x.result.readiness ?? []) : result.readiness ?? [];
  return { students: students.size, heldSubjects: held.size, classHeld: checks.some(isClassHold) };
}

/** 「11/28（六） 第 1 節」併成「11/28（六）第 1 節」（第三批回饋規則 21） */
const slotSpacing = (markup) => joinArrows(markup.replace(/） 第 /g, '）第 '));
