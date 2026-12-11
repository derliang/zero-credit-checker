// 0 學分檢核：網頁介面入口（純前端，資料只存在使用者電腦）
import { importers, ENGINE_VERSION, DEFAULT_MODE_RULES, normalizeLeaveType } from '../src/index.js';
import { FolderStore, AutoSaver, supportsFolderAccess, pickFolder, recallFolder, forgetFolder, downloadData, readDataFile, unwrap } from './storage.js';
import { emptyData, normalizeData, newClass, compute, canCompute, uid, addDays, allMarkTypes } from './model.js';
import { demoData } from './demo.js';
import { html, esc, icon, fmtDate, todayIso, verdictView } from './ui.js';
import { overviewView } from './views/overview.js';
import { subjectView } from './views/subject.js';
import { studentView } from './views/student.js';
import { timetableView } from './views/timetable.js';
import { settingsView } from './views/settings.js';
import { classesView, parseRoster, fillSeats } from './views/classes.js';
import { importView } from './views/importview.js';
import { parseLeavePaste, toAbsences } from './leavepaste.js';
import { subjectReport, bundleReports } from './report.js';
import { reportPickView, customSections, pickedSections } from './views/reportpick.js';
import { REPORT_SECTIONS } from '../src/report/index.js';
import { downloadFile } from '../src/report/index.js';
import { daySlots } from '../src/index.js';

const root = document.getElementById('app');
const app = {
  data: null, rev: 0,
  mode: null,              // 'folder' | 'manual' | 'demo'
  store: null, saver: null,
  save: { state: 'idle' }, manualDirty: 0,
  recalled: null,          // 上次的資料夾（待重新允許）
  ui: {
    mode: 'combined', variant: 'noExclusion', overviewView: 'matrix', onlyAlerts: false, showAnomalies: false,
    ttTab: 'actual', ttDate: '', ttTool: '', ttLabel: '', ttSel: '', ttVersion: '', ttVCell: '',
    absDate: '', selAbs: '', imp: {},
    pick: null, pickMode: 'full', pickWord: true, pickExcel: true,
  },
};

// ---------- 資料變更與儲存 ----------
function cls() { return app.data?.classes.find((c) => c.id === app.data.currentClassId) ?? null; }
function change(fn, { rerender = true } = {}) {
  fn(app.data);
  app.rev++;
  if (app.mode === 'folder' && app.saver) app.saver.schedule(app.data);
  else if (app.mode === 'manual') app.manualDirty++;
  if (rerender) render();
}
function setStatus(s) { app.save = s; const el = document.getElementById('save-status'); if (el) el.outerHTML = String(saveStatus()); }

async function useFolder(dir, { fresh = false } = {}) {
  const store = new FolderStore(dir, { appVersion: ENGINE_VERSION });
  if (!(await store.ensurePermission(true))) { toast('沒有取得資料夾的存取權限'); return; }
  let data = null;
  try { data = await store.load(); } catch (e) { toast(`讀取失敗：${e.message}`); return; }
  app.store = store;
  app.saver = new AutoSaver(store, { onStatus: setStatus });
  app.mode = 'folder';
  app.recalled = null;
  if (data) { app.data = normalizeData(data); app.save = { state: 'saved', savedAt: null, loaded: true }; }
  else {
    app.data = app.data && !fresh ? app.data : emptyData();
    app.saver.schedule(app.data);
  }
  app.rev++;
  if (!location.hash || location.hash === '#/setup') location.hash = app.data.classes.length ? '#/overview' : '#/classes';
  render();
}

window.addEventListener('beforeunload', (e) => {
  if (app.mode === 'folder' && app.saver?.dirty) { app.saver.flush(); e.preventDefault(); e.returnValue = ''; }
  if (app.mode === 'manual' && app.manualDirty) { e.preventDefault(); e.returnValue = ''; }
});

// ---------- 版面 ----------
function saveStatus() {
  if (app.mode === 'demo') return html`<span id="save-status" class="pill warn">! 範例資料，不會存檔</span>`;
  if (app.mode === 'manual') return html`<span id="save-status" class="actions"><span class="pill ${app.manualDirty ? 'warn' : 'ok'}">${app.manualDirty ? `! 手動存檔：${app.manualDirty} 項修改尚未下載` : '✓ 已下載最新存檔'}</span><button class="btn sm" data-action="manual-download">${icon('download', 16)} 下載存檔</button></span>`;
  const s = app.save;
  const name = app.store?.name ?? '';
  if (s.state === 'saving' || s.state === 'pending') return html`<span id="save-status" class="pill info">● 儲存中…</span>`;
  if (s.state === 'needs-permission') return html`<button id="save-status" class="pill warn" data-action="regrant">! 需要重新允許存取資料夾（按這裡）</button>`;
  if (s.state === 'error') return html`<button id="save-status" class="pill danger" data-action="manual-download" title="${esc(s.error?.message ?? '')}">✕ 未儲存：資料夾無法寫入，按這裡下載存檔</button>`;
  const t = s.savedAt ? new Date(s.savedAt).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  return html`<span id="save-status" class="pill ok">${icon('check', 14)} ${t ? `已自動儲存 ${t}` : '已開啟'}・資料夾「${name}」</span>`;
}

function nav(route) {
  const links = [['overview', '班級總覽'], ['timetable', '課表與調課'], ['classes', '班級與學生'], ['settings', '計算設定'], ['import', '匯入資料']];
  const cur = ['student', 'subject'].includes(route) ? 'overview' : route;
  return html`<header class="nav no-print">
    <div class="brand"><span style="color:var(--accent)">${icon('cal', 24)}</span> 0 學分檢核</div>
    <nav class="nav-links" aria-label="主選單">${links.map(([k, l]) => html`<a href="#/${k}" ${k === cur ? 'aria-current="page"' : ''}>${l}</a>`)}</nav>
    <div class="nav-right">
      ${app.data.classes.length ? html`<label><span class="hidden">目前班級</span><select class="class-pick" data-action="class-switch" aria-label="目前班級">${app.data.classes.map((c) => html`<option value="${esc(c.id)}" ${c.id === app.data.currentClassId ? 'selected' : ''}>${c.name}</option>`)}</select></label>` : ''}
      ${saveStatus()}
      ${app.mode === 'folder' ? html`<button class="btn sm" data-action="export-backup" title="另存一份備份檔">${icon('download', 16)} 匯出備份</button>` : ''}
    </div>
  </header>
  ${app.mode === 'demo' ? html`<div class="note warn no-print" style="border-radius:0;text-align:center">! 這是虛構的範例資料，修改不會存檔。<button class="btn sm" data-action="goto-setup" style="margin-left:8px">開始正式使用</button></div>` : ''}`;
}

function setupView() {
  const fs = supportsFolderAccess();
  return html`<div class="page" style="max-width:1000px">
    <div><h1>0 學分檢核</h1><p class="sub muted">檢核學生各科曠課＋事假是否達全學期總節數 1/3。資料只存在你選的本機資料夾，不會上傳，也不放在瀏覽器裡（避免清除瀏覽資料或瀏覽器更新時遺失）。</p></div>
    <div class="cols">
      ${fs ? html`<section class="card main">
        <h2>選擇存放資料的資料夾</h2>
        ${app.recalled ? html`<button class="btn primary" data-action="use-recalled">繼續使用資料夾「${app.recalled.name}」</button>` : ''}
        <button class="btn ${app.recalled ? '' : 'primary'}" data-action="pick-folder" style="align-self:flex-start">${icon('folder')} 選擇資料夾…</button>
        <p class="small">建議在「文件」裡新建一個「0學分資料」資料夾。之後每次修改都會在約 1 秒內自動存成 <code>0學分資料.json</code>，並在「備份」子資料夾保留最近 10 份。下次開啟時，瀏覽器會詢問是否允許存取這個資料夾，按「允許」即可。</p>
      </section>` : html`<section class="card main" style="background:var(--warn-soft);border-color:var(--warn)">
        <h2 style="color:var(--warn-text)">! 這個瀏覽器不能直接存到資料夾</h2>
        <p style="color:var(--warn-text)">自動存到資料夾需要電腦版 Chrome 或 Edge。目前的瀏覽器只能用「手動存檔」：開啟之前下載的 <code>0學分資料.json</code>，修改後按右上角「下載存檔」。關閉分頁前若有未下載的修改，會提醒你。</p>
        <div class="actions"><label class="btn">${icon('upload')} 開啟存檔檔案<input type="file" accept=".json,application/json" data-action="manual-open" class="hidden"></label><button class="btn" data-action="manual-new">從空白開始</button></div>
      </section>`}
      <section class="card side">
        <h2>先看看</h2>
        <p class="small">用一個虛構班級的範例資料試用所有功能。範例模式不會存檔。</p>
        <button class="btn" data-action="demo">試用範例資料</button>
      </section>
    </div>
  </div>`;
}

// ---------- 路由 ----------
function parseRoute() {
  const [path, query] = (location.hash.slice(1) || '/overview').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || 'overview', args: parts.slice(1), query: new URLSearchParams(query ?? '') };
}

function render() {
  const r = parseRoute();
  if (!app.data || r.name === 'setup') { root.innerHTML = String(setupView()); document.title = '0 學分檢核'; return; }
  const c = cls();
  const result = c ? compute(app.data, c, app.rev) : null;
  if (r.name === 'timetable' && r.query.get('date')) { app.ui.ttDate = r.query.get('date'); app.ui.ttTab = 'actual'; history.replaceState(null, '', '#/timetable'); }
  if (r.name === 'timetable' && r.query.get('tab')) { app.ui.ttTab = r.query.get('tab'); history.replaceState(null, '', '#/timetable'); }
  if (r.name === 'overview' && r.query.get('anomalies')) { app.ui.showAnomalies = true; }
  let body;
  const needs = (what) => html`<div class="page"><div class="card empty-state"><h2>${what}</h2>
    ${!app.data.classes.length ? html`<a class="btn primary" href="#/classes">新增班級</a><a class="btn" href="#/import">匯入課表（自動建立班級）</a>` : ''}
    ${!canCompute(app.data, c) ? html`<a class="btn" href="#/settings">設定學期起訖</a><a class="btn" href="#/import">匯入行事曆</a>` : ''}</div></div>`;
  const ready = c && result && !result.error;
  switch (r.name) {
    case 'overview': body = ready ? overviewView(app, c, result) : needs(result?.error ? `計算發生錯誤：${result.error.message}` : '還不能計算：需要班級與學期日期'); break;
    case 'student': body = ready ? studentView(app, c, result, r.args[0]) : needs('還不能計算'); break;
    case 'subject': body = ready ? subjectView(app, c, result, r.args[0], r.args[1]) : needs('還不能計算'); break;
    case 'timetable': body = c ? timetableView(app, c, ready ? result : null) : needs('請先新增班級'); break;
    case 'settings': body = settingsView(app, c, ready ? result : null); break;
    case 'classes': body = classesView(app); break;
    case 'import': body = importView(app, c, ready ? result : null); break;
    default: body = needs('找不到這個頁面');
  }
  const y = window.scrollY;
  const focusId = document.activeElement?.id;
  root.innerHTML = String(nav(r.name)) + String(body) + String(reportPickView(app));
  window.scrollTo(0, y);
  if (focusId) document.getElementById(focusId)?.focus();
  document.title = `${({ overview: '班級總覽', student: '學生', subject: '單科明細', timetable: '課表與調課', settings: '計算設定', classes: '班級與學生', import: '匯入資料' })[r.name] ?? ''}・0 學分檢核`;
}

let lastRoute = '';
window.addEventListener('hashchange', () => {
  const r = parseRoute();
  const key = `${r.name}/${r.args.join('/')}`;
  if (key !== lastRoute) { app.ui.selAbs = ''; window.scrollTo(0, 0); }
  lastRoute = key;
  render();
});

function toast(msg) {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ---------- 事件 ----------
const val = (id) => document.getElementById(id)?.value ?? '';

/** 打包下載（學生頁：本生全部科目；總覽：已達與有爭議）。回傳是否有產生 */
function downloadBundle(c, result, scope, studentId, kinds, sections) {
  const variant = app.ui.variant;
  const items = [];
  for (const st of result.students) {
    if (scope === 'student' && st.student.id !== studentId) continue;
    for (const sr of st.subjects) {
      const v = verdictView(sr, variant);
      if (scope === 'student' || v.cls === 'all' || v.cls === 'partial') items.push({ studentId: st.student.id, subject: sr.subject });
    }
  }
  if (!items.length) { toast('沒有需要產生報告的科目'); return false; }
  const name = scope === 'student' ? `證據報告_${result.students.find((s) => s.student.id === studentId)?.student.name ?? ''}` : '證據報告_已達與有爭議';
  const out = bundleReports(app.data, c, result, items, kinds, sections ? `${name}_選擇版` : name, sections);
  if (out.count) downloadFile(out.file);
  const what = kinds.map((k) => (k === 'docx' ? 'Word' : 'Excel')).join('＋');
  toast(out.failed.length ? `已打包 ${out.count} 科；${out.failed.length} 科自我核對不一致未輸出：${out.failed.map((f) => f.subject).join('、')}` : `已打包 ${out.count} 科（${what}${sections ? '，選擇版' : ''}）`);
  return out.count > 0;
}

root.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-action]');
  if (!t || t.tagName === 'INPUT' || t.tagName === 'SELECT') return;
  const a = t.dataset.action;
  const d = t.dataset;
  const c = cls();
  try {
    switch (a) {
      case 'ui': app.ui[d.key] = d.value; if (d.key === 'ttTool') app.ui.ttSel = ''; render(); break;
      case 'ui-toggle': app.ui[d.key] = !app.ui[d.key]; render(); break;
      case 'print': window.print(); break;
      case 'sel-abs': app.ui.selAbs = app.ui.selAbs === d.id ? '' : d.id; render(); break;
      case 'demo': app.data = demoData(); app.mode = 'demo'; app.rev++; app.ui.ttDate = '2026-11-23'; app.ui.absDate = '2026-11-26'; location.hash = '#/overview'; render(); break;
      case 'goto-setup': app.recalled = await recallFolder().catch(() => null); location.hash = '#/setup'; render(); break;
      case 'pick-folder': { let dir; try { dir = await pickFolder(); } catch (err) { if (err.name !== 'AbortError') toast(`無法開啟資料夾：${err.message}`); return; }
        await useFolder(dir, { fresh: app.mode === 'demo' }); break; }
      case 'use-recalled': await useFolder(app.recalled, { fresh: app.mode === 'demo' }); break;
      case 'regrant': if (await app.store.ensurePermission(true)) { await app.saver.flush(); } break;
      case 'manual-new': app.data = emptyData(); app.mode = 'manual'; app.manualDirty = 1; app.rev++; location.hash = '#/classes'; render(); break;
      case 'manual-download': downloadData(app.data, { appVersion: ENGINE_VERSION }); app.manualDirty = 0; render(); break;
      case 'export-backup': downloadData(app.data, { filename: `0學分資料-備份-${todayIso()}.json`, appVersion: ENGINE_VERSION }); break;

      // 學生頁
      case 'add-absence': {
        const periods = [...document.querySelectorAll('input[name=absPeriod]:checked')].map((x) => x.value);
        if (!periods.length) { toast('請勾選節次'); return; }
        const date = app.ui.absDate || todayIso();
        const type = document.querySelector('select[name=absType]').value;
        const majorEvent = document.querySelector('input[name=absMajor]').checked && type === 'personal';
        const note = document.querySelector('input[name=absNote]').value.trim();
        change(() => { c.absences = [...c.absences, ...periods.map((p) => ({ id: uid('a'), studentId: d.student, date, period: /^\d+$/.test(p) ? Number(p) : p, type, ...(majorEvent ? { majorEvent } : {}), ...(note ? { note } : {}), source: '人工登記' }))]; });
        toast(`已加入 ${periods.length} 節`); break;
      }
      case 'del-absence': change(() => { c.absences = c.absences.filter((x) => x.id !== d.id); }); break;
      case 'toggle-major': change(() => { c.absences = c.absences.map((x) => (x.id === d.id ? { ...x, majorEvent: !x.majorEvent } : x)); }); break;

      // 課表
      case 'tt-week': app.ui.ttDate = addDays(app.ui.ttDate || todayIso(), Number(d.step)); app.ui.ttSel = ''; render(); break;
      case 'tt-day': {
        const tool = app.ui.ttTool;
        if (!tool) { app.ui.ttDate = d.date; render(); break; }
        change(() => {
          c.dayMarks = removeDate(c.dayMarks, d.date);
          if (tool !== 'clear') c.dayMarks = [...c.dayMarks, { date: d.date, type: tool, label: app.ui.ttLabel || allMarkTypes(app.data)[tool], source: '人工標示' }];
        }); break;
      }
      case 'tt-cell': {
        const tool = app.ui.ttTool;
        const p = Number(d.period);
        if (!tool) { app.ui.ttSel = app.ui.ttSel === `${d.date}#${p}` ? '' : `${d.date}#${p}`; render(); break; }
        change(() => {
          const had = c.periodMarks.some((m) => m.date === d.date && m.periods.map(Number).includes(p) && m.kind === tool);
          c.periodMarks = removePeriod(c.periodMarks, d.date, p);
          if (tool !== 'clear' && !had) c.periodMarks = [...c.periodMarks, { date: d.date, periods: [p], kind: tool, label: app.ui.ttLabel || allMarkTypes(app.data)[tool], source: '人工標示' }];
        }); break;
      }
      case 'tt-unmark': change(() => { c.periodMarks = removePeriod(c.periodMarks, d.date, Number(d.period)); }); break;
      case 'tt-edit-base': {
        const v = c.timetableVersions.find((x) => x.startDate <= d.date && d.date <= x.endDate);
        app.ui.ttTab = 'versions'; app.ui.ttVersion = v?.id ?? ''; app.ui.ttVCell = `${d.wd}#${d.period}`; render(); break;
      }
      case 'ver-add': {
        const cur = c.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? c.timetableVersions.at(-1);
        const id = uid('v');
        change(() => { c.timetableVersions = [...c.timetableVersions, { id, label: cur ? `${cur.label}（新版本）` : '課表', startDate: cur ? cur.endDate : app.data.semester.startDate, endDate: app.data.semester.endDate, cells: cur ? structuredClone(cur.cells) : {} }]; });
        app.ui.ttVersion = id; render();
        if (cur) toast('已複製成新版本，請調整開始與結束日期，避免與舊版重疊'); break;
      }
      case 'ver-del': change(() => { c.timetableVersions = c.timetableVersions.filter((x) => x.id !== d.id); }); app.ui.ttVersion = ''; render(); break;
      case 'ver-cell-save': case 'ver-cell-clear': {
        const v = c.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? c.timetableVersions[0];
        const [wd, p] = app.ui.ttVCell.split('#');
        let cell = null;
        if (a === 'ver-cell-save') {
          if (d.parity === 'true') {
            const odd = val('vc-odd-s').trim() ? { subject: val('vc-odd-s').trim(), teacher: val('vc-odd-t').trim() } : undefined;
            const even = val('vc-even-s').trim() ? { subject: val('vc-even-s').trim(), teacher: val('vc-even-t').trim() } : undefined;
            cell = odd || even ? { ...(odd ? { odd } : {}), ...(even ? { even } : {}) } : null;
          } else if (val('vc-s').trim()) cell = { subject: val('vc-s').trim(), teacher: val('vc-t').trim() };
        }
        change(() => {
          const cells = structuredClone(v.cells ?? {});
          cells[wd] = cells[wd] ?? {};
          if (cell) cells[wd][p] = cell; else delete cells[wd][p];
          c.timetableVersions = c.timetableVersions.map((x) => (x.id === v.id ? { ...x, cells } : x));
        });
        toast('已更新'); break;
      }
      case 'move-add': {
        const from = { date: val('mv-from-d'), period: Number(val('mv-from-p')) };
        const to = { date: val('mv-to-d'), period: Number(val('mv-to-p')) };
        if (!from.date || !to.date) { toast('請填原訂與改訂日期'); return; }
        change(() => { c.moves = [...c.moves, { id: uid('m'), sheetId: '人工', subject: val('mv-subj').trim() || undefined, from, to, source: '人工登記' }]; });
        toast('已新增調課'); break;
      }
      case 'move-cancel': change(() => { c.moves = c.moves.map((m) => (m.id === d.id ? { ...m, cancelled: !m.cancelled } : m)); }); break;
      case 'move-del': change(() => { c.moves = c.moves.filter((m) => m.id !== d.id); }); break;
      case 'mark-del': change(() => {
        if (d.kind === 'day') c.dayMarks = c.dayMarks.filter((m) => !(m.date === d.date && m.label === d.label));
        else c.periodMarks = c.periodMarks.filter((m) => !(m.date === d.date && m.label === d.label));
      }); break;

      // 設定
      case 'settings-reset': change((data) => { data.settings.modeRules = { narrow: [...DEFAULT_MODE_RULES.narrow], broad: [...DEFAULT_MODE_RULES.broad], loose: [] }; }); break;
      case 'marktype-add': {
        const name = val('new-marktype').trim();
        if (!name) return;
        const key = `custom_${Date.now().toString(36)}`;
        change((data) => { data.settings.markTypes = { ...data.settings.markTypes, [key]: name }; data.settings.modeRules = { ...data.settings.modeRules, narrow: [...data.settings.modeRules.narrow, key] }; });
        toast(`已新增「${name}」，預設只在實際上課節數扣除`); break;
      }
      case 'marktype-del': change((data) => {
        const { [d.type]: _, ...rest } = data.settings.markTypes; data.settings.markTypes = rest;
        for (const m of ['narrow', 'broad', 'loose']) data.settings.modeRules[m] = data.settings.modeRules[m].filter((k) => k !== d.type);
      }); break;

      // 班級與學生
      case 'class-add': {
        const name = val('new-class').trim() || `新班級 ${app.data.classes.length + 1}`;
        change((data) => { const nc = newClass(name); data.classes = [...data.classes, nc]; data.currentClassId = nc.id; }); break;
      }
      case 'class-pick': e.preventDefault(); app.data.currentClassId = d.id; app.rev++; render(); break;
      case 'class-del':
        if (app.ui.confirmDelClass !== c.id) { app.ui.confirmDelClass = c.id; render(); break; }
        change((data) => { data.classes = data.classes.filter((x) => x.id !== c.id); data.currentClassId = data.classes[0]?.id ?? null; }); app.ui.confirmDelClass = ''; render(); break;
      case 'student-add': change(() => {
        const seat = app.data.settings.autoSeat ? Math.max(0, ...c.students.map((s) => Number(s.seat) || 0)) + 1 : null;
        c.students = [...c.students, { id: uid('s'), seat, studentNo: '', name: '' }];
      }); break;
      case 'student-del':
        if (app.ui.confirmDelStudent !== d.id) { app.ui.confirmDelStudent = d.id; render(); break; }
        change(() => { c.students = c.students.filter((s) => s.id !== d.id); c.absences = c.absences.filter((x) => x.studentId !== d.id); }); app.ui.confirmDelStudent = ''; render(); break;
      case 'seat-renumber': change(() => { c.students = [...c.students].sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999)).map((s, i) => ({ ...s, seat: i + 1 })); }); break;
      case 'paste-preview': {
        app.ui.pasteText = val('paste-roster');
        let rows = parseRoster(app.ui.pasteText);
        if (app.data.settings.autoSeat) rows = fillSeats(c.students, rows);
        app.ui.pastePreview = rows; render(); break;
      }
      case 'paste-apply': {
        const rows = app.ui.pastePreview ?? [];
        change(() => { c.students = [...c.students, ...rows.map((r) => ({ id: uid('s'), seat: r.seat, studentNo: r.studentNo, name: r.name }))]; });
        app.ui.pastePreview = null; app.ui.pasteText = ''; render(); toast(`已加入 ${rows.length} 位`); break;
      }

      // 證據報告
      case 'report': {
        const result = compute(app.data, c, app.rev);
        try {
          const out = subjectReport(app.data, c, result, d.student, d.subject);
          downloadFile(out[d.kind]);
          toast(`已產生 ${out[d.kind].fileName}（自我核對 ${out.model.checks.length} 項皆一致）`);
        } catch (err) { toast(err.message); }
        break;
      }
      case 'report-bundle': {
        const result = compute(app.data, c, app.rev);
        downloadBundle(c, result, d.scope, d.student, ['docx', 'xlsx'], undefined);
        break;
      }

      // 證據報告：選擇項目面板
      case 'pick-open': app.ui.pick = { scope: d.scope, student: d.student ?? '', subject: d.subject ?? '' };
        if (!app.ui.pickModeSet) { app.ui.pickMode = Array.isArray(app.data.settings.reportSections) ? 'custom' : 'full'; }
        render(); document.getElementById('pick-title')?.focus(); break;
      case 'pick-close': app.ui.pick = null; render(); break;
      case 'pick-mode': app.ui.pickMode = d.value; app.ui.pickModeSet = true; render(); break;
      case 'pick-all': change((data) => { data.settings.reportSections = d.value === '1' ? REPORT_SECTIONS.map((x) => x.key) : []; }); break;
      case 'pick-download': {
        const p = app.ui.pick;
        const kinds = [app.ui.pickWord !== false ? 'docx' : null, app.ui.pickExcel !== false ? 'xlsx' : null].filter(Boolean);
        const sections = pickedSections(app);
        const result = compute(app.data, c, app.rev);
        if (p.scope === 'subject') {
          try {
            const out = subjectReport(app.data, c, result, p.student, p.subject, sections);
            kinds.forEach((k, i) => setTimeout(() => downloadFile(out[k]), i * 400));
            toast(`已產生${out.model.edition.label}：${kinds.map((k) => out[k].fileName).join('、')}（自我核對 ${out.model.checks.length} 項皆一致）`);
          } catch (err) { toast(err.message); break; }
        } else if (!downloadBundle(c, result, p.scope, p.student, kinds, sections)) break;
        app.ui.pick = null; render(); break;
      }

      // 請假紀錄批次貼上
      case 'leave-preview': {
        const result = compute(app.data, c, app.rev);
        app.ui.leaveText = val('leave-paste');
        app.ui.leavePreview = parseLeavePaste(app.ui.leaveText, {
          students: c.students, absences: c.absences, semester: app.data.semester,
          slotsOf: (date) => (result?.schedule ? daySlots(result.schedule, date) : []),
        });
        render(); break;
      }
      case 'leave-apply': {
        const list = toAbsences(app.ui.leavePreview ?? { rows: [] });
        change(() => { c.absences = [...c.absences, ...list.map((a) => ({ id: uid('a'), ...a }))]; });
        app.ui.leavePreview = null; app.ui.leaveText = ''; render(); toast(`已加入 ${list.length} 節請假紀錄`); break;
      }
      case 'leave-clear': app.ui.leavePreview = null; render(); break;

      // 匯入
      case 'import-clear': app.ui.imp = { ...app.ui.imp, [d.kind]: null }; render(); break;
      case 'ics-apply': applyIcs(); break;
      case 'tt-apply': applyTimetable(); break;
      case 'mv-apply': applyMoves(); break;
      case 'backup-apply': {
        const b = app.ui.imp.backup;
        change(() => { app.data = normalizeData(b.data); });
        app.ui.imp = {}; location.hash = '#/overview'; toast('已還原備份'); break;
      }
      default: break;
    }
  } catch (err) {
    console.error(err);
    toast(`發生錯誤：${err.message}`);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && app.ui.pick) { app.ui.pick = null; render(); }
});

root.addEventListener('change', async (e) => {
  const t = e.target;
  const a = t.dataset?.action;
  if (!a) return;
  const d = t.dataset;
  const c = cls();
  try {
    switch (a) {
      case 'ui-check': app.ui[d.key] = t.checked; render(); break;
      case 'pick-format': app.ui[d.key] = t.checked; render(); break;
      case 'pick-sec': change((data) => {
        const on = new Set(customSections(data));
        if (t.checked) on.add(d.key); else on.delete(d.key);
        data.settings.reportSections = REPORT_SECTIONS.map((x) => x.key).filter((k) => on.has(k));
      }); break;
      case 'ui-input': app.ui[d.key] = t.value; if (d.key === 'ttDate') app.ui.ttSel = ''; render(); break;
      case 'class-switch': app.data.currentClassId = t.value; app.rev++; app.ui.ttVersion = ''; app.ui.ttSel = ''; app.ui.selAbs = '';
        if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/overview'; else render(); break;
      case 'ver-field': change(() => { c.timetableVersions = c.timetableVersions.map((v) => (v.id === d.id ? { ...v, [d.key]: t.value } : v)); }); break;
      case 'ver-parity': {
        const v = c.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? c.timetableVersions[0];
        const [wd, p] = app.ui.ttVCell.split('#');
        change(() => {
          const cells = structuredClone(v.cells ?? {}); cells[wd] = cells[wd] ?? {};
          const cur = cells[wd][p];
          if (t.checked) cells[wd][p] = { odd: cur?.subject ? { subject: cur.subject, teacher: cur.teacher } : cur?.odd, even: cur?.even ?? (cur?.subject ? { subject: cur.subject, teacher: cur.teacher } : undefined) };
          else { const x = cur?.odd ?? cur?.even; if (x) cells[wd][p] = x; else delete cells[wd][p]; }
          c.timetableVersions = c.timetableVersions.map((x) => (x.id === v.id ? { ...x, cells } : x));
        }); break;
      }
      case 'rule': change((data) => {
        const list = new Set(data.settings.modeRules[d.mode]);
        if (t.checked) list.add(d.type); else list.delete(d.type);
        data.settings.modeRules = { ...data.settings.modeRules, [d.mode]: [...list] };
      }); break;
      case 'sem': change((data) => { data.semester = { ...data.semester, [d.key]: t.value }; }); break;
      case 'set': change((data) => { data.settings[d.key] = t.value; }); break;
      case 'set-check': change((data) => { data.settings[d.key] = t.checked; }); break;
      case 'set-num': change((data) => { const n = parseInt(t.value, 10); data.settings[d.key] = Number.isFinite(n) && n > 0 ? n : null; }); break;
      case 'near': { const [n, den] = t.value.split('/').map(Number); change((data) => { data.settings.near = { numerator: n, denominator: den }; }); break; }
      case 'subj-credits': change(() => {
        const n = parseInt(t.value, 10);
        const cur = { ...(c.subjectSettings[d.subject] ?? {}) };
        if (Number.isFinite(n) && n >= 0) cur.credits = n; else delete cur.credits;
        c.subjectSettings = { ...c.subjectSettings, [d.subject]: cur };
      }); break;
      case 'subj-credited': change(() => { c.subjectSettings = { ...c.subjectSettings, [d.subject]: { ...(c.subjectSettings[d.subject] ?? {}), credited: t.checked } }; }); break;
      case 'class-field': change(() => { c[d.key] = d.key === 'grade' ? (t.value ? Number(t.value) : null) : t.value; }); break;
      case 'student-field': change(() => {
        c.students = c.students.map((s) => (s.id === d.id ? { ...s, [d.key]: d.key === 'seat' ? (t.value ? Number(t.value) : null) : t.value.trim() } : s));
      }); break;
      case 'manual-open': {
        const f = t.files?.[0]; if (!f) return;
        try { app.data = normalizeData(await readDataFile(f)); app.mode = 'manual'; app.manualDirty = 0; app.rev++; location.hash = '#/overview'; render(); }
        catch (err) { toast(err.message); } break;
      }
      case 'import-file': await readImport(d.kind, t.files?.[0]); break;
      case 'ics-accept': { const s = new Set(app.ui.impIcsAccept ?? []); if (t.checked) s.add(d.src); else s.delete(d.src); app.ui.impIcsAccept = [...s]; break; }
      case 'tt-choose': { const tt = app.ui.imp.tt; const s = new Set(app.ui.impTtClasses ?? tt.classes.map((x) => x.classKey)); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impTtClasses = [...s]; render(); break; }
      case 'mv-confirm': { const s = new Set(app.ui.impMvConfirm ?? []); if (t.checked) s.add(d.id); else s.delete(d.id); app.ui.impMvConfirm = [...s]; render(); break; }
      default: break;
    }
  } catch (err) {
    console.error(err);
    toast(`發生錯誤：${err.message}`);
  }
});

// ---------- 標記工具 ----------
function removeDate(marks, date) {
  const out = [];
  for (const m of marks) {
    const end = m.endDate ?? m.date;
    if (m.type === 'makeup' || date < m.date || date > end) { out.push(m); continue; }
    if (m.date < date) out.push({ ...m, endDate: addDays(date, -1) === m.date ? undefined : addDays(date, -1) });
    if (date < end) out.push({ ...m, date: addDays(date, 1), endDate: addDays(date, 1) === end ? undefined : end });
  }
  return out.map(({ endDate, ...m }) => (endDate ? { ...m, endDate } : m));
}
function removePeriod(marks, date, p) {
  return marks.flatMap((m) => {
    if (m.date !== date || !m.periods.map(Number).includes(p)) return [m];
    const rest = m.periods.filter((x) => Number(x) !== p);
    return rest.length ? [{ ...m, periods: rest }] : [];
  });
}

// ---------- 匯入 ----------
async function readImport(kind, file) {
  if (!file) return;
  app.ui.imp = { ...app.ui.imp, error: null };
  try {
    if (kind === 'ics') {
      const cal = importers.importCalendar(await file.text(), { classNames: app.data.classes.map((c) => c.name) });
      cal.fileName = file.name;
      app.ui.imp.ics = cal; app.ui.impIcsAccept = [];
    } else if (kind === 'tt') {
      const tt = await importers.parseTimetableDocx(await file.arrayBuffer(), { semester: semesterOrNull(), fileName: file.name });
      tt.fileName = file.name;
      app.ui.imp.tt = tt; app.ui.impTtClasses = null;
      if (!tt.classes.length) app.ui.imp.error = '這個檔案裡找不到高中部的課表。';
    } else if (kind === 'mv') {
      const preview = await importers.parseMovesDocx(await file.arrayBuffer(), { semester: semesterOrNull() });
      app.ui.imp.mv = buildMovePreview(preview, file.name); app.ui.impMvConfirm = [];
    } else if (kind === 'backup') {
      const obj = unwrap(await file.text());
      app.ui.imp.backup = { fileName: file.name, savedAt: obj.savedAt, data: obj.data };
    }
  } catch (err) {
    console.error(err);
    app.ui.imp.error = `無法讀取「${file.name}」：${err.message}`;
  }
  render();
}
const semesterOrNull = () => (app.data.semester.startDate && app.data.semester.endDate ? { startDate: app.data.semester.startDate, endDate: app.data.semester.endDate } : undefined);

function buildMovePreview(preview, fileName) {
  const sem = semesterOrNull();
  const versionsByClass = {};
  for (const c of app.data.classes) versionsByClass[importers.classKey(c.name)] = c.timetableVersions;
  const check = sem ? importers.checkMovesAgainstTimetable(preview, versionsByClass, sem) : { results: [] };
  const byId = new Map(check.results.map((r) => [r.moveId, r]));
  const rows = preview.sheets.flatMap((sh) => sh.moves.map((m) => ({ ...(byId.get(m.id) ?? { status: sem ? 'invalid' : 'no_timetable', message: sem ? '' : '請先設定學期' }), moveId: m.id, className: sh.className, classKey: sh.classKey, subject: m.subject, from: m.from, to: m.to })));
  return { fileName, preview, check, rows };
}

function applyIcs() {
  const cal = app.ui.imp.ics;
  const start = val('ics-start') || cal.semester?.startDate;
  const end = val('ics-end') || cal.semester?.endDate;
  const accepted = app.ui.impIcsAccept ?? [];
  change((data) => {
    if (start && end) data.semester = { ...data.semester, startDate: start, endDate: end, label: data.semester.label || cal.semester?.label || '' };
    data.classes = data.classes.map((c) => {
      const m = importers.marksForClass(cal, { className: c.name, grade: c.grade, acceptedSources: accepted });
      const keep = (x) => !String(x.source ?? '').startsWith('ics:');
      return { ...c, dayMarks: [...c.dayMarks.filter(keep), ...m.dayMarks], periodMarks: [...c.periodMarks.filter(keep), ...m.periodMarks] };
    });
  });
  app.ui.imp = { ...app.ui.imp, ics: null };
  toast(app.data.classes.length ? '已套用行事曆' : '已設定學期；新增班級後請再匯入一次行事曆以套用標記');
  render();
}

function applyTimetable() {
  const tt = app.ui.imp.tt;
  const chosen = new Set(app.ui.impTtClasses ?? tt.classes.map((c) => c.classKey));
  let added = 0;
  change((data) => {
    for (const tc of tt.classes.filter((x) => chosen.has(x.classKey))) {
      let c = data.classes.find((x) => importers.classKey(x.name) === tc.classKey);
      if (!c) { c = newClass(tc.className); c.grade = tc.grade ?? null; c.homeroomTeacher = tc.homeroomTeacher ?? ''; data.classes = [...data.classes, c]; added++; }
      const v = { ...tc.version, id: uid('v'), label: tc.version.label || (tc.version.startsFromRemark ? `${fmtDate(tc.version.startDate, false)} 起課表` : '課表'), source: tt.fileName };
      const sem = semesterOrNull() ?? { startDate: v.startDate || '', endDate: v.endDate || '' };
      const all = [...c.timetableVersions.map((x) => ({ ...x })), { ...v, startDate: tc.version.startsFromRemark ? tc.version.startDate : null }];
      const { versions } = importers.assembleVersions(all, sem);
      const updated = { ...c, timetableVersions: versions.map(({ id, label, startDate, endDate, cells, source }) => ({ id, label, startDate, endDate, cells, ...(source ? { source } : {}) })) };
      data.classes = data.classes.map((x) => (x.id === c.id ? updated : x));
    }
    if (!data.currentClassId) data.currentClassId = data.classes[0]?.id ?? null;
  });
  app.ui.imp = { ...app.ui.imp, tt: null };
  toast(`已套用課表${added ? `，新增 ${added} 個班級` : ''}`);
  render();
}

function applyMoves() {
  const mv = app.ui.imp.mv;
  const confirmed = app.ui.impMvConfirm ?? [];
  let n = 0;
  change((data) => {
    data.classes = data.classes.map((c) => {
      const ck = importers.classKey(c.name);
      const add = importers.toEngineMoves(mv.preview, mv.check, { classKey: ck, confirmedIds: confirmed }).map((m) => ({ ...m, source: mv.fileName }));
      if (!add.length) return c;
      const ids = new Set(add.map((m) => m.id));
      n += add.length;
      return { ...c, moves: [...c.moves.filter((m) => !ids.has(m.id)), ...add] };
    });
  });
  app.ui.imp = { ...app.ui.imp, mv: null };
  toast(`已套用 ${n} 筆調課`);
  render();
}

// ---------- 啟動 ----------
(async function start() {
  if (supportsFolderAccess()) app.recalled = await recallFolder().catch(() => null);
  render();
})();

export { app, normalizeLeaveType, esc };
