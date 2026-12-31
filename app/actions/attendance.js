// 第 5 步 請假與缺曠的動作（#324）：人工登記、批次貼上、整批刪除
import { daySlots } from '../../src/index.js';
import { applyLeaveRecords, compute, uid, trackedStudents, trackedClasses, countedPeriodsOf } from '../model.js';
import { todayIso, officialOf } from '../ui.js';
import { wipe } from '../wipe.js';
import { cellKey } from '../roll.js';
import { parseLeavePaste, toAbsences, makeResolver, rowEffect } from '../leavepaste.js';
import { cls, applyUndoable, render, change, later, debounce } from '../core.js';
import { problem, toast } from '../feedback.js';
import { parseRoute } from '../route.js';
import { app } from '../state.js';
import { wipeArchive } from './evidence.js';

/**
 * 請假貼上預覽：跨班找學生（班級前綴、姓名、學號），只寫座號時指目前的班。
 * 科目依該生所在班當天的實際課表。
 */
export function refreshLeavePreview() {
  const c = cls();
  const result = c ? compute(app.data, c, app.rev) : null;
  if (!app.ui.leaveText?.trim() || !result || result.error) { app.ui.leavePreview = null; return; }
  const withRoster = app.data.classes.filter((x) => x.students?.length);
  const classes = withRoster.map((x) => ({ id: x.id, name: x.name, classKey: x.classKey, students: x.students, trackedIds: new Set(trackedStudents(x).map((s) => s.id)) }));
  const resultOf = (k) => (!k || k.id === c.id ? result : compute(app.data, app.data.classes.find((x) => x.id === k.id), app.rev));
  const slotsOf = (date, k) => {
    const r = resultOf(k);
    return r?.schedule ? daySlots(r.schedule, date) : [];
  };
  const effectOf = (row) => {
    const r = resultOf(row.cls);
    const covered = (x) => !!r?.attendance?.covered?.has(cellKey(x.student.id, x.date, x.period));
    return rowEffect(row, { result: r, mode: officialOf(app.data), covered });
  };
  app.ui.leavePreview = parseLeavePaste(app.ui.leaveText, {
    countedPeriods: countedPeriodsOf(app.data.settings), resolve: makeResolver(classes, app.ui.cross ? null : c.id), absences: withRoster.flatMap((x) => x.absences ?? []), semester: app.data.semester, slotsOf, effectOf, replace: app.ui.leaveReplace,
  });
  app.ui.leavePreview.multi = trackedClasses(app.data).length > 1 || app.ui.leavePreview.classes > 1 || app.ui.leavePreview.untracked > 0;
}

export const attendanceClick = {
  // 學生頁
  'add-absence': ({ d, c, a }) => {
    const periods = [...document.querySelectorAll('input[name=absPeriod]:checked')].map((x) => x.value);
    if (!periods.length) { problem('請勾選節次'); return; }
    const date = app.ui.absDate || todayIso();
    const type = document.querySelector('select[name=absType]').value;
    const majorEvent = document.querySelector('input[name=absMajor]').checked && type === 'personal';
    const note = document.querySelector('input[name=absNote]').value.trim();
    applyUndoable(() => { c.absences = [...c.absences.filter((a) => !(a.studentId === d.student && a.date === date && periods.includes(String(a.period)))), ...periods.map((p) => ({ id: uid('a'), studentId: d.student, date, period: /^\d+$/.test(p) ? Number(p) : p, type, ...(majorEvent ? { majorEvent } : {}), ...(note ? { note } : {}), source: '人工登記' }))]; }).label = `已登記 ${periods.length} 節`;
    render();
  },
  'del-absence': ({ d, c }) => {
    if (app.ui.confirmDelAbs !== d.id) { app.ui.confirmDelAbs = d.id; render(); return; }
    app.ui.confirmDelAbs = '';
    change(() => { c.absences = c.absences.filter((x) => x.id !== d.id); }); toast('已刪除');
  },
  'abs-month': ({ d }) => { app.ui.absMonths = { ...app.ui.absMonths, [d.key]: d.value === '1' }; render(); },
  'att-wipe-open': () => { app.ui.wipeFiles = false; app.ui.attWipe = true; render(); },
  'att-wipe-cancel': () => { app.ui.attWipe = false; render(); },
  'att-wipe-confirm': () => {
    if (!app.ui.attWipe) return;
    const before = JSON.stringify(app.data);
    app.ui.attWipe = false;
    app.ui.leavePreview = null; app.ui.leaveReplace = [];
    change((data) => wipe(data, 'attendance', { includeManual: true }), { rerender: false });
    app.ui.attUndo = { before, rev: app.rev };   // 只有下一步之前可以復原
    refreshLeavePreview(); render();
    wipeArchive();
  },
  'att-wipe-undo': () => {
    const u = app.ui.attUndo;
    if (!u || u.rev !== app.rev) return;
    app.ui.attUndo = null;
    change(() => { app.data = JSON.parse(u.before); });
    toast('已復原');
  },
  // 請假紀錄批次貼上
  'leave-apply': ({ c }) => {
    const pv = app.ui.leavePreview;
    if (!pv) return;
    const list = toAbsences(pv);
    const text = app.ui.leaveText;
    const keep = pv.keep;
    let n = { added: 0, skipped: 0 };
    const undo = applyUndoable((data) => { n = applyLeaveRecords(data, list, c?.id); }, () => { app.ui.leaveText = text; app.ui.leavePaste = true; refreshLeavePreview(); });
    undo.label = `已登記 ${n.added} 節${n.replaced ? `（其中取代 ${n.replaced} 節）` : ''}${keep.length ? `，${keep.length} 列待修正（留在貼上框）` : ''}${pv.skip ? `，略過 ${pv.skip} 節` : ''}${n.skipped ? `；${n.skipped} 節的班級或學生已不在名單裡，沒有加入` : ''}`;
    app.ui.leaveReplace = [];
    app.ui.leaveText = keep.join('\n'); app.ui.leavePaste = keep.length > 0;
    refreshLeavePreview(); render();
  },
  'leave-clear': () => { app.ui.leavePreview = null; app.ui.leaveText = ''; app.ui.leaveReplace = []; app.ui.leavePaste = false; render(); },
  'att-sort': ({ d }) => {
    if (app.ui.attSort === d.value) app.ui.attDir = -(app.ui.attDir ?? 1); else { app.ui.attSort = d.value; app.ui.attDir = d.value === 'seat' ? 1 : -1; } render();
  },
  'att-sort-near': () => { app.ui.attSort = 'near'; app.ui.attDir = -1; render(); },
  'att-sel': ({ d }) => {
    app.ui.attSel = d.type ? { sid: parseRoute().args[0], type: d.type, period: d.period === '' || d.period == null ? null : Number(d.period) } : null; render();
  },
};

export const attendanceChange = {
  'att-sort-pick': ({ t }) => { app.ui.attSort = t.value; app.ui.attDir = t.value === 'seat' ? 1 : -1; render(); },
  'leave-replace': ({ t, d }) => {
    const set = new Set(app.ui.leaveReplace ?? []); if (t.checked) set.add(d.key); else set.delete(d.key); app.ui.leaveReplace = [...set]; later(refreshLeavePreview); render();
  },
};

export const attendanceInput = {
  'leave-paste': ({ t }) => {
    app.ui.leaveText = t.value;
    debounce(() => {
      if (!cls()) return;
      refreshLeavePreview();
      render();
    }, 250);
  },
};
