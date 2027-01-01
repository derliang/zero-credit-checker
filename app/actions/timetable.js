// 第 2 步 課表的動作（#324）：格子標示、版本、單雙週、全校版本
import { uid, addDays, allMarkTypes, marksOf } from '../model.js';
import { copyVersion, refreshResumes, deleteClassVersion } from '../school.js';
import { versionsByDate, creditsInput } from '../credits.js';
import { fmtDate, todayIso } from '../ui.js';
import { schoolVersions, versionAt, startError, setVersionStart, removeSchoolVersion } from '../tt-versions.js';
import { ttSnapshot, ttEntry, ttRevert } from '../tt-undo.js';
import { cls, sch, change, render, armed, val } from '../core.js';
import { problem, toast } from '../feedback.js';
import { parseRoute, narrowTo } from '../route.js';
import { app } from '../state.js';

/** 課表頁的修改走這裡，記下前後值才能逐步還原（其他頁呼叫到同一個控制項時照一般寫入） */
function ttChange(label, fn, { rerender = true } = {}) {
  const c = cls();
  const before = parseRoute().name === 'timetable' && c ? ttSnapshot(c, sch(c)) : null;
  change(fn, { rerender: false, manual: true });
  const entry = before && ttEntry(label, before, ttSnapshot(c, sch(c)));
  if (entry) app.ttUndo = [...(app.ttUndo ?? []), { ...entry, data: app.data, classId: c.id }].slice(-100);
  if (rerender) render();
}

export function ttUndo() {
  const c = cls();
  const entry = c && app.ttUndo?.findLast((x) => x.data === app.data && x.classId === c.id);
  if (!entry) { problem('沒有可以還原的課表修改'); return; }
  const s = sch(c);
  if (!ttRevert(entry, structuredClone(c), structuredClone(s))) {   // 先試一次：真的還原要在 change 裡做，才記得到
    app.ttUndo = app.ttUndo.filter((x) => x.classId !== c.id);
    problem('這一步之後資料已在別處改過，無法還原'); render(); return;
  }
  app.ttUndo = app.ttUndo.filter((x) => x !== entry);
  change(() => ttRevert(entry, c, s), { manual: true });
  toast(`已還原：${entry.label}`);
}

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

/**
 * 這班要手動調整行事曆來源的標記時：這筆行事曆標記在本班改成手動標記（其他班不受影響），
 * 並記在 calendarExcluded，之後重新匯入行事曆也不會再套回本班。
 */
function detachCalendar(data, c, pred, kind) {
  const cal = marksOf(data, { ...c, dayMarks: [], periodMarks: [] });
  const list = (kind === 'day' ? cal.dayMarks : cal.periodMarks).filter(pred);
  if (!list.length) return;
  const sources = new Set(list.map((m) => m.source));
  const copy = (m) => ({ ...m, source: '行事曆（本班已調整）', detachedFrom: m.source });
  c.calendarExcluded = [...new Set([...(c.calendarExcluded ?? []), ...sources])];
  c.dayMarks = [...c.dayMarks, ...cal.dayMarks.filter((m) => sources.has(m.source)).map(copy)];
  c.periodMarks = [...c.periodMarks, ...cal.periodMarks.filter((m) => sources.has(m.source)).map(copy)];
}

const verCellSaveClick = ({ d, c, a }) => {
  if (a === 'ver-cell-clear' && !armed(`cell-clear:${app.ui.ttVCell}`)) return;
  const s = sch(c);
  const v = s.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(s.timetableVersions)[0];
  const [wd, p] = app.ui.ttVCell.split('#');
  let cell = null;
  if (a === 'ver-cell-save') {
    if (d.parity === 'true') {
      const odd = val('vc-odd-s').trim() ? { subject: val('vc-odd-s').trim(), teacher: val('vc-odd-t').trim() } : undefined;
      const even = val('vc-even-s').trim() ? { subject: val('vc-even-s').trim(), teacher: val('vc-even-t').trim() } : undefined;
      cell = odd || even ? { ...(odd ? { odd } : {}), ...(even ? { even } : {}) } : null;
    } else if (val('vc-s').trim()) cell = { subject: val('vc-s').trim(), teacher: val('vc-t').trim() };
  }
  ttChange('修改課表格子', () => {
    const cells = structuredClone(v.cells ?? {});
    cells[wd] = cells[wd] ?? {};
    if (cell) cells[wd][p] = cell; else delete cells[wd][p];
    s.timetableVersions = refreshResumes(s.timetableVersions.map((x) => (x.id === v.id ? { ...x, cells } : x)), app.data.semester, v.id);
  });
  toast('已更新');
};

const verSchoolSaveClick = ({ a }) => {
  const dlg = app.ui.verDlg;
  if (!dlg) return;
  const removing = a === 'ver-school-delete';
  if (!removing && startError(app.data, dlg.start, dlg.date)) return;
  const no = schoolVersions(app.data).find((x) => x.startDate === dlg.start)?.no;
  const before = JSON.stringify(app.data);
  app.ui.verDlg = null; app.ui.verPick = []; app.ui.ttVersion = '';
  change((data) => { if (removing) removeSchoolVersion(data, dlg.start); else setVersionStart(data, dlg.start, dlg.date); }, { rerender: false, manual: true });
  app.ui.verUndo = { before, rev: app.rev, text: removing ? `已刪除第 ${no} 版。` : `第 ${no} 版的生效日期已改。` };   // 只有下一步之前可以復原
  render();
};

export const timetableClick = {
  'tt-undo': () => { ttUndo(); },
  // 課表
  'tt-week': ({ d }) => { app.ui.ttDate = addDays(app.ui.ttDate || todayIso(), Number(d.step)); app.ui.ttSel = ''; render(); },
  'tt-day': ({ d, c }) => {
    const tool = app.ui.ttTool;
    if (!tool) { app.ui.ttDate = d.date; render(); return; }
    ttChange('整天標示', (data) => {
      detachCalendar(data, c, (m) => m.date <= d.date && d.date <= (m.endDate ?? m.date) && m.type !== 'makeup', 'day');
      c.dayMarks = removeDate(c.dayMarks, d.date);
      if (tool !== 'clear') c.dayMarks = [...c.dayMarks, { date: d.date, type: tool, label: app.ui.ttLabel || allMarkTypes(app.data)[tool], source: '人工標示' }];
    });
  },
  'tt-cell': ({ d, c }) => {
    const tool = app.ui.ttTool;
    const p = Number(d.period);
    if (!tool) { app.ui.ttSel = app.ui.ttSel === `${d.date}#${p}` ? '' : `${d.date}#${p}`; render(); return; }
    ttChange('節次標示', (data) => {
      detachCalendar(data, c, (m) => m.date === d.date && m.periods.map(Number).includes(p), 'period');
      const had = c.periodMarks.some((m) => m.date === d.date && m.periods.map(Number).includes(p) && m.kind === tool);
      c.periodMarks = removePeriod(c.periodMarks, d.date, p);
      if (tool !== 'clear' && !had) c.periodMarks = [...c.periodMarks, { date: d.date, periods: [p], kind: tool, label: app.ui.ttLabel || allMarkTypes(app.data)[tool], source: '人工標示' }];
    });
  },
  'tt-unmark': ({ d, c }) => {
    ttChange('移除節次標記', (data) => {
      detachCalendar(data, c, (m) => m.date === d.date && m.periods.map(Number).includes(Number(d.period)), 'period');
      c.periodMarks = removePeriod(c.periodMarks, d.date, Number(d.period));
    });
  },
  'tt-edit-base': ({ d, c }) => {
    const v = sch(c).timetableVersions.find((x) => x.startDate <= d.date && d.date <= x.endDate);
    app.ui.ttTab = 'versions'; app.ui.ttVersion = v?.id ?? ''; app.ui.ttVCell = `${d.wd}#${d.period}`; render();
  },
  'ver-add': ({ c }) => {
    const s = sch(c);
    // 沒點選版本時，畫面「查看中」的是日期最早那一版
    const cur = s.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(s.timetableVersions)[0];
    const id = uid('v');
    const next = cur ? copyVersion(s.timetableVersions, cur, { id, today: todayIso(), addDays, semester: app.data.semester }) : null;
    ttChange('新增版本', () => { s.timetableVersions = next?.versions ?? [{ id, label: '課表', startDate: app.data.semester.startDate, endDate: app.data.semester.endDate, cells: {} }]; }, { rerender: false });
    app.ui.ttVersion = id; app.ui.ttTab = 'versions'; render();
    if (next) problem(next.split ? `已複製成新版本（${fmtDate(next.from, false)} 起），原版改到 ${fmtDate(next.baseEnd, false)}；要改日期時兩版一起改，或按還原` : '已複製成新版本，請調整開始與結束日期，避免與舊版重疊');
  },
  'ver-del': ({ d, c }) => {
    if (!armed(`ver-del:${d.id}`)) return; app.ui.ttVersion = ''; ttChange('刪除版本', () => { const s = sch(c); s.timetableVersions = deleteClassVersion(s.timetableVersions, d.id, app.data.semester); });
  },
  'ver-cell-save': verCellSaveClick,
  'ver-cell-clear': verCellSaveClick,
  'tt-home': ({ e }) => {
    e.preventDefault(); app.ui.cross = true; app.ui.range = null; if (location.hash === '#/timetable') { render(); window.scrollTo(0, 0); } else location.hash = '#/timetable';
  },
  'ver-school-open': ({ d }) => { app.ui.verDlg = { kind: d.kind, start: d.start, date: d.start, cls: '' }; render(); },
  'ver-school-diff': () => {
    const picks = [...(app.ui.verPick ?? [])].sort();
    if (picks.length !== 2) return;
    app.ui.verDlg = { kind: 'diff', start: picks[0], other: picks[1], cls: '' }; render();
  },
  'ver-school-close': () => { app.ui.verDlg = null; render(); },
  'ver-school-edit': ({ d }) => {
    const dlg = app.ui.verDlg;
    const rec = app.data.classes.find((x) => x.classKey === d.key);
    if (!dlg) return;
    if (!rec) { problem('這一班不在第 1 步的班級名單裡，先到第 1 步新增班級'); render(); return; }
    narrowTo(rec.id);
    app.ui.ttTab = 'versions'; app.ui.ttVersion = versionAt(app.data, d.key, dlg.start)?.id ?? ''; app.ui.verDlg = null; render(); window.scrollTo(0, 0);
  },
  'ver-school-save': verSchoolSaveClick,
  'ver-school-delete': verSchoolSaveClick,
  'ver-school-undo': () => {
    const u = app.ui.verUndo;
    if (!u || u.rev !== app.rev) return;
    app.ui.verUndo = null;
    change(() => { app.data = JSON.parse(u.before); }, { manual: true });
    toast('已復原');
  },
};

export const timetableChange = {
  'ver-field': ({ t, d, c }) => {
    ttChange('版本名稱或日期', () => { const s = sch(c); s.timetableVersions = refreshResumes(s.timetableVersions.map((v) => (v.id === d.id ? { ...v, [d.key]: t.value, ...(d.key === 'endDate' ? { endsAtSemesterEnd: t.value >= app.data.semester.endDate } : {}) } : v)), app.data.semester, d.id); });
  },
  'ver-school-pick': ({ t, d }) => {
    const picks = (app.ui.verPick ?? []).filter((x) => x !== d.start);
    app.ui.verPick = t.checked ? [...picks, d.start].slice(-2) : picks;   // 最多勾兩版：勾第三版時最早勾的取消
    render();
  },
  'ver-school-date': ({ t }) => { if (app.ui.verDlg) app.ui.verDlg.date = t.value; render(); },
  'ver-school-class': ({ t }) => { if (app.ui.verDlg) app.ui.verDlg.cls = t.value; render(); },
  'ver-parity': ({ t, c }) => {
    const s = sch(c);
    const v = s.timetableVersions.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(s.timetableVersions)[0];
    const [wd, p] = app.ui.ttVCell.split('#');
    ttChange('單雙週設定', () => {
      const cells = structuredClone(v.cells ?? {}); cells[wd] = cells[wd] ?? {};
      const cur = cells[wd][p];
      if (t.checked) cells[wd][p] = { odd: cur?.subject ? { subject: cur.subject, teacher: cur.teacher } : cur?.odd, even: cur?.even ?? (cur?.subject ? { subject: cur.subject, teacher: cur.teacher } : undefined) };
      else { const x = cur?.odd ?? cur?.even; if (x) cells[wd][p] = x; else delete cells[wd][p]; }
      s.timetableVersions = refreshResumes(s.timetableVersions.map((x) => (x.id === v.id ? { ...x, cells } : x)), app.data.semester, v.id);
    });
  },
  'subj-credits': ({ t, d, c }) => { ttChange('學分', () => { c.subjectSettings = { ...c.subjectSettings, [d.subject]: creditsInput(c.subjectSettings[d.subject], t.value) }; }); },
  'subj-credited': ({ t, d, c }) => {
    ttChange('是否計學分', () => { c.subjectSettings = { ...c.subjectSettings, [d.subject]: { ...(c.subjectSettings[d.subject] ?? {}), credited: t.checked } }; });
  },
};
