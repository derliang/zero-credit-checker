// 只改畫面的共用動作（#324）：分頁籤、收合、說明側欄、換班級、批次勾選
import { toggleSel } from '../batch.js';
import { projectionOn, setProjection } from '../projection.js';
import { ensureClassRecord } from '../school.js';
import { render, undoApply, change } from '../core.js';
import { narrowTo, leaveHomeStudent, parseRoute } from '../route.js';
import { app, root, input } from '../state.js';
import { refreshLeavePreview } from './attendance.js';

export const viewClick = {
  'ui': ({ d }) => {
    app.ui[d.key] = d.value; if (['mvIssue', 'mvCls', 'mvKind', 'mvView'].includes(d.key)) app.ui.sheetPin = null; if (d.key === 'ttTool') app.ui.ttSel = ''; if (d.key.startsWith('roll')) { app.ui.rollMenu = null; app.ui.rollAnchor = null; } render();
  },
  'ui-toggle': ({ d }) => { app.ui[d.key] = !app.ui[d.key]; render(); },
  'help-open': ({ d }) => { app.ui.helpSide = d.v; app.ui.todoSide = false; render(); document.getElementById('help-side-title')?.focus(); },
  'help-close': () => { app.ui.helpSide = ''; render(); },
  'mv-day': ({ d }) => { app.ui.mvDay = app.ui.mvDay === d.value ? '' : d.value; render(); },
  'mv-ver': ({ d }) => { app.ui.mvVer = app.ui.mvVer === d.value ? '' : d.value; render(); },
  'print': () => { window.print(); },
  'todo-side-go': ({ t }) => { app.ui.todoSide = false; if (t.getAttribute('href') === location.hash) render(); },
  'sel-abs': ({ d }) => { app.ui.selAbs = app.ui.selAbs === d.id ? '' : d.id; render(); },
  'sel-clear': ({ d }) => { app.ui.sel = { ...app.ui.sel, [d.list]: [] }; render(); },
  'sel-all': ({ d }) => {
    app.ui.sel = { ...app.ui.sel, [d.list]: d.value ? [...new Set([...(app.ui.sel?.[d.list] ?? []), ...d.keys.split(',')])] : (app.ui.sel?.[d.list] ?? []).filter((k) => !d.keys.split(',').includes(k)) }; render();
  },
  'apply-undo': () => { undoApply(); },
  'apply-undo-close': () => { app.ui.undo = null; render(); },
  // 頂部 0 學分檢核對象：先開摘要浮層
  'page-top': () => { window.scrollTo({ top: 0, behavior: 'smooth' }); },
  // 第 1、8 項：頁內的班級清單點一班＝把頁首「目前查看」切到那一班；「改看全校」切回全校
  'pick-class': ({ d }) => { if (app.data.classes.some((x) => x.id === d.id)) { narrowTo(d.id); app.ui.ttVersion = ''; app.ui.ttSel = ''; } render(); },
  'projection': () => { setProjection(!projectionOn()); render(); },
  'view-school': () => { leaveHomeStudent(); app.ui.cross = true; app.ui.range = null; app.ui.scopeNote = ''; render(); },
  'todo-school': () => {
    app.ui.cross = true; app.ui.range = null; app.ui.scopeNote = '';
    if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/todo'; else render();
  },
  'crumb-settings': ({ e }) => { e.preventDefault(); app.ui.setTab = 'rules'; render(); },
  'close-menu': ({ t }) => { app.ui.stepMenu = false; if (t.tagName !== 'A' || t.getAttribute('href') === location.hash) render(); },
};

export const viewChange = {
  'ui-check': ({ t, d }) => { app.ui[d.key] = t.checked; render(); },
  'sel-box': ({ t, d }) => {
    const order = [...root.querySelectorAll(`[data-action="sel-box"][data-list="${d.list}"]`)].map((x) => x.dataset.key);
    app.ui.sel = toggleSel(app.ui.sel, d.list, d.key, t.checked, { last: input.shiftDown && app.ui.selLast?.list === d.list ? app.ui.selLast.key : '', order });
    app.ui.selLast = { list: d.list, key: d.key }; render();
  },
  'ui-input': ({ t, d }) => { app.ui[d.key] = t.value; if (d.key === 'ttDate') app.ui.ttSel = ''; render(); },
  'class-switch': ({ t }) => {
    app.ui.sheetPin = null; app.ui.sheetOpen = {};
    leaveHomeStudent();
    app.ui.scopeNote = '';   // 自己從頁首換的，不用再提示
    app.ui.range = null;
    app.ui.creditFrom = null;
    app.ui.ttVersion = ''; app.ui.ttSel = ''; app.ui.selAbs = '';
    if (t.value === '__all__' || t.value.startsWith('__grade:')) {
      app.ui.cross = true;
      app.ui.range = t.value === '__all__' ? null : { grade: Number(t.value.slice(8)) };
      if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/overview'; else render();
      return;
    }
    app.ui.cross = false;
    if (t.value.startsWith('school:')) {
      // 全校課表裡還沒有班級資料的班：建立班級資料（預設整班檢核），名冊之後照第 1 步匯入
      change((data) => { data.currentClassId = ensureClassRecord(data, t.value.slice(7)).id; }, { rerender: false });
      if (!['timetable', 'calendar', 'moves'].includes(parseRoute().name)) location.hash = '#/timetable';
      render(); return;
    }
    app.data.currentClassId = t.value;
    if (app.ui.leaveText?.trim()) refreshLeavePreview();
    if (['student', 'subject'].includes(parseRoute().name)) location.hash = '#/overview'; else render();
  },
};
