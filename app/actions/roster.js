// 第 1 步 班級與學生的動作（#324）
import { newClass, uid, classKeyOf } from '../model.js';
import { ensureClassRecord } from '../school.js';
import { dropStudentRecords } from '../decisions.js';
import { rosterWipeScope } from '../views/wipe.js';
import { wipeRoster } from '../wipe.js';
import { parseRoster, fillSeats, skipExisting } from '../views/classes.js';
import { rememberNameEdit } from '../attendance.js';
import { render, change, changeUndoable, cls, val, armed, debounce } from '../core.js';
import { toast, problem } from '../feedback.js';
import { narrowTo } from '../route.js';
import { app } from '../state.js';
import { wipeArchive } from './evidence.js';
import { backupBeforeReplace } from './workspace.js';

/** 從班上拿掉學生和他們的缺曠紀錄 */
function removeStudents(c, ids) {
  dropStudentRecords(app.data, { studentIds: ids });
  c.students = c.students.filter((s) => !ids.has(s.id));
  c.absences = c.absences.filter((x) => !ids.has(x.studentId));
  c.trackedStudentIds = (c.trackedStudentIds ?? []).filter((x) => !ids.has(x));
}

export const rosterClick = {
  'roster-wipe-open': ({ d }) => { app.ui.wipeFiles = false; app.ui.rosterWipe = d.all ? 'all' : true; render(); },
  'roster-wipe-cancel': () => { app.ui.rosterWipe = false; render(); },
  'roster-wipe-confirm': () => {
    if (!app.ui.rosterWipe) return;
    const { ids, name } = rosterWipeScope(app);
    const before = JSON.stringify(app.data);
    app.ui.rosterWipe = false;
    app.ui.pastePreview = null; app.ui.pasteText = '';
    change((data) => wipeRoster(data, ids), { rerender: false, manual: true });
    app.ui.rosterUndo = { name, before, rev: app.rev };   // 只有下一步之前可以復原
    render();
    wipeArchive();
  },
  'roster-wipe-undo': () => {
    const u = app.ui.rosterUndo;
    if (!u || u.rev !== app.rev) return;
    app.ui.rosterUndo = null;
    change(() => { app.data = JSON.parse(u.before); }, { manual: true });
    toast('已復原');
  },
  'stu-batch-del': ({ d }) => {
    const ids = new Set(d.keys.split(','));
    app.ui.sel = { ...app.ui.sel, stu: [] };
    changeUndoable(() => removeStudents(cls(), ids), `已刪除 ${ids.size} 位學生（含缺曠紀錄）`, { manual: true });
  },
  // 班級與學生
  'class-add': () => {
    const name = val('new-class').trim() || `新班級 ${app.data.classes.length + 1}`;
    const exist = app.data.classes.find((x) => x.classKey === classKeyOf(name));
    if (exist) { app.data.currentClassId = exist.id; app.ui.cross = false; render(); toast(`已有「${exist.name}」，已切換過去`); return; }
    // 同名班級自動帶入全校課表、調課、行事曆標記（依 classKey 對應）
    change((data) => { const nc = newClass(name); const sc = data.school.classes[nc.classKey]; if (sc?.grade) nc.grade = sc.grade + 9; data.classes = [...data.classes, nc]; data.currentClassId = nc.id; }, { rerender: false, manual: true });
    app.ui.cross = false; render();
  },
  'roster-open': ({ d }) => {
    // 課表裡有、還沒有名冊的班：先建班級資料（預設整班）再貼名單
    if (!d.id && d.key) { let id = ''; change((data) => { id = ensureClassRecord(data, d.key).id; }, { manual: true }); d.id = id; }
    if (!d.id) return;
    if (app.data.currentClassId !== d.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; }
    app.data.currentClassId = d.id; app.ui.cross = false; app.ui.rosterOpen = true; render();
    document.getElementById('roster')?.scrollIntoView?.({ block: 'start' }); document.getElementById('paste-roster')?.focus();
  },
  'class-pick': ({ d, e }) => { e.preventDefault(); narrowTo(d.id); render(); },
  'class-del': async ({ c }) => {
    if (app.ui.confirmDelClass !== c.id) { app.ui.confirmDelClass = c.id; render(); return; }
    if (!(await backupBeforeReplace())) return;
    app.ui.confirmDelClass = ''; change((data) => { dropStudentRecords(data, { classId: c.id }); data.classes = data.classes.filter((x) => x.id !== c.id); data.currentClassId = data.classes[0]?.id ?? null; }, { manual: true });
  },
  'student-add': ({ d, c }) => {
    const k = (d.cls && app.data.classes.find((x) => x.id === d.cls)) || c;
    if (k !== c) { app.data.currentClassId = k.id; app.ui.cross = false; }   // 在全校清單裡新增：切到該班，下方名單接著填姓名
    change(() => {
      const seat = app.data.settings.autoSeat ? Math.max(0, ...k.students.map((s) => Number(s.seat) || 0)) + 1 : null;
      const id = uid('s');
      k.students = [...k.students, { id, seat, studentNo: '', name: '' }];
    }, { manual: true });
  },
  'student-del': ({ d }) => { changeUndoable(() => removeStudents(cls(), new Set([d.id])), '已刪除這位學生（含缺曠紀錄）', { manual: true }); },
  'seat-renumber': ({ c }) => {
    if (!armed(`renumber:${c.id}`)) return; change(() => { c.students = [...c.students].sort((x, y) => (x.seat ?? 999) - (y.seat ?? 999)).map((s, i) => ({ ...s, seat: i + 1 })); delete c.vacantSeats; }, { manual: true });
  },
  'paste-clear': () => { app.ui.pastePreview = null; app.ui.pasteText = ''; app.ui.rosterOpen = false; render(); },
  'paste-apply': ({ c }) => {
    if (app.ui.pasteFor !== c?.id) { app.ui.pastePreview = null; app.ui.pasteText = ''; render(); problem('名單預覽是別班的，請重新貼上'); return; }
    const { rows, skipped } = skipExisting(c.students, app.ui.pastePreview ?? []);
    change(() => {
      const added = rows.map((r) => ({ id: uid('s'), seat: r.seat, studentNo: r.studentNo, name: r.name }));
      c.students = [...c.students, ...added];
    }, { rerender: false, manual: true });
    app.ui.pastePreview = null; app.ui.pasteText = ''; render(); toast(`已加入 ${rows.length} 位${skipped ? `，${skipped} 位學號已在名單上，略過` : ''}`);
  },
};

export const rosterChange = {
  'enroll-field': ({ t, d, c }) => {
    change(() => {
      c.students = c.students.map((s) => {
        if (s.id !== d.student) return s;
        const { [d.key]: _, ...rest } = s;
        return t.value ? { ...rest, [d.key]: t.value } : rest;   // 清空＝拿掉欄位
      });
    }, { manual: true });
  },
  'class-field': ({ t, d, c }) => {
    change((data) => {
      c[d.key] = d.key === 'grade' ? (t.value ? Number(t.value) : null) : t.value;
      if (d.key === 'name') {
        // 還沒對到全校課表的班級，改名後重新對應（例如「新班級 1」改成「高一甲班」就帶入該班課表）
        const k = classKeyOf(t.value);
        if (k && k !== c.classKey && !data.school.classes[c.classKey] && !data.classes.some((x) => x !== c && x.classKey === k)) c.classKey = k;
      }
    }, { manual: true });
  },
  'student-field': ({ t, d, c }) => {
    change(() => {
      if (d.key === 'name') rememberNameEdit(app.data, c.students.find((s) => s.id === d.id) ?? {}, t.value.trim());
      c.students = c.students.map((s) => (s.id === d.id ? { ...s, [d.key]: d.key === 'seat' ? (t.value ? Number(t.value) : null) : t.value.trim() } : s));
    }, { manual: true });
  },
};

export const rosterInput = {
  'cls-search': ({ t }) => {
    app.ui.clsQuery = t.value;
    debounce(render, 200);
  },
  // 貼上即預覽（DESIGN.md §4）：內容一變就重算預覽，不需要「預覽」按鈕
  'paste-roster': ({ t }) => {
    app.ui.pasteText = t.value; app.ui.pasteFor = app.data.currentClassId;
    debounce(() => {
      const c = cls();
      if (!c) return;
      if (!app.ui.pasteText.trim()) app.ui.pastePreview = null;
      else { let rows = parseRoster(app.ui.pasteText); if (app.data.settings.autoSeat) rows = fillSeats(c.students, rows); app.ui.pastePreview = rows; }
      render();
    }, 250);
  },
};
