// 檢核結果（首頁）、待處理、學生頁的動作（#324）：確認收起、重大變故、定案、通知與申復
import { compute, computeAll, classView, trackedClasses, toggleImportedMajor, setActualCourse } from '../model.js';
import { setMajorReview, isReviewed, addWarning, addAppeal, removeRecord } from '../decisions.js';
import { decisionRows, decisionCsv } from '../decisionlist.js';
import { finalChecks, finalFacts, finalize, unfinalize, canFinalize } from '../final.js';
import { finalSnapshot } from '../finalsnap.js';
import { saveFinalSnapshot } from './evidence.js';
import { ENGINE_VERSION } from '../../src/index.js';
import { todayIso } from '../ui.js';
import { issuesFor } from '../issues.js';
import { pendKey, pendSource, ackPending, deletePending, restorePending, dismissMoveNotice, confirmReadIssues } from '../pending.js';
import { deleteEntry } from '../calendar-list.js';
import { rangeClasses } from '../views/rangecard.js';
import { currentVerdicts, sourceSignature, acknowledgeVerdicts } from '../verdicts.js';
import { downloadFile } from '../../src/report/index.js';
import { change, armed, changeUndoable, render, debounce } from '../core.js';
import { problem, toast, markJump } from '../feedback.js';
import { parseRoute } from '../route.js';
import { app } from '../state.js';
import { calValues } from './calendar.js';

const pendAt = (key) => app.pendingList?.find((a) => pendKey(a) === key);

const warnAddClick = ({ t, d, c, a }) => {
  const form = Object.fromEntries([...t.closest('[data-rec-form]').querySelectorAll('[data-rec]')].map((x) => [x.dataset.rec, x.value]));
  if (!form.date) { problem('請填日期。'); return; }
  if (a === 'appeal-add' && !form.basis.trim()) { problem('依據要填。'); return; }
  app.ui.recForm = '';
  change((data) => { (a === 'warn-add' ? addWarning : addAppeal)(data, { ...form, classId: c.id, studentId: d.student }); });
  toast(a === 'warn-add' ? '已記下這次通知' : '已記下申復結果');
};

const warnDelClick = ({ d, a }) => {
  if (!armed(`${a}:${d.id}`)) return;
  change((data) => { removeRecord(data, a === 'warn-del' ? 'warnings' : 'appeals', d.id); });
  toast('已刪除');
};

const pendBatchAckClick = ({ d, a }) => {
  const items = d.keys.split(',').map(pendAt).filter(Boolean);
  app.ui.sel = { ...app.ui.sel, pend: [] };
  changeUndoable((data) => {
    for (const item of items) {
      const src = a === 'pend-batch-del' ? pendSource(data, item) : null;
      if (src?.kind === 'mark') deleteEntry(data, pendSource(data, item).entry.ref);
      else for (const x of a === 'pend-batch-ack' || src?.kind === 'absence' ? item.members ?? [item] : [item]) (a === 'pend-batch-ack' ? ackPending : deletePending)(data, x);
    }
  }, `${a === 'pend-batch-ack' ? '已確認' : '已刪除'} ${items.length} 筆`);
};

const toggled = (list = [], id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

export const resultsClick = {
  'ov-all': ({ d }) => { app.ui.ovAll = { ...app.ui.ovAll, [d.v]: !app.ui.ovAll?.[d.v] }; render(); },
  // #528：名單按班收合、「待辦與定案」的收合區塊
  'ov-group': ({ d }) => { app.ui.ovGroups = toggled(app.ui.ovGroups, d.id); render(); },
  'ov-fold': ({ d }) => { app.ui.ovFolds = toggled(app.ui.ovFolds, d.id); render(); },
  'ov-class': ({ d, e }) => {
    e.preventDefault(); app.ui.ovClosed = (app.ui.ovClosed ?? []).includes(d.id) ? app.ui.ovClosed.filter((x) => x !== d.id) : [...(app.ui.ovClosed ?? []), d.id]; render();
  },
  'verdict-ack': () => {
    const current = currentVerdicts(app.data, app.rev);
    change((data) => acknowledgeVerdicts(data, current, sourceSignature(data, todayIso())));
  },
  'verdict-log': () => { app.ui.verdictLog = true; render(); document.getElementById('vd-log-title')?.focus(); },
  'verdict-log-close': () => { app.ui.verdictLog = false; render(); },
  'verdict-more': () => { app.ui.vdAll = true; render(); },
  'pend-open': ({ d }) => { app.ui.pendOpen = app.ui.pendOpen === d.key ? '' : d.key; render(); },
  'pend-ack': ({ d }) => { const a = pendAt(d.key); if (!a) return; change((data) => { for (const x of a.members ?? [a]) ackPending(data, x); }); toast('已確認，可在清單下方取回'); },
  'pend-del': ({ d }) => {
    const item = pendAt(d.key);
    if (!item) return;
    const kind = pendSource(app.data, item)?.kind;
    changeUndoable((data) => {
      const src = pendSource(data, item);
      if (kind === 'mark') deleteEntry(data, src.entry.ref);
      else for (const x of kind === 'absence' ? item.members ?? [item] : [item]) deletePending(data, x);
    }, '已刪除');
  },
  'movenote-ok': ({ d, c }) => {
    const result = app.ui.cross ? computeAll(app.data, app.rev) : compute(app.data, c, app.rev);
    const all = [...(result?.moveNotices ?? []), ...trackedClasses(app.data).flatMap((k) => compute(app.data, k, app.rev)?.moveNotices ?? [])];
    const notice = all.find((n) => n.key === d.key) ?? { key: d.key, title: '調課提示' };
    change((data) => dismissMoveNotice(data, notice)); toast('已確認無誤、收起提示；可在檢核結果下方取回');
  },
  'pend-restore': ({ d }) => { change((data) => { restorePending(data, d.id); }); toast('已取回'); },
  'tt-issues-ok': ({ d }) => {
    let n = 0;
    change((data) => { n = confirmReadIssues(data, d.ck, d.id ?? ''); });
    if (n) toast('已確認無誤，不改任何課表格子；可在待處理頁下方取回');
  },
  'pend-edit': ({ d }) => {
    const a = pendAt(d.key);
    const src = a && pendSource(app.data, a);
    if (src?.kind !== 'mark') return;
    app.ui.calNext = { ref: src.entry.ref, error: '', imported: src.entry.source.startsWith('ics:'), values: calValues(src.entry) };
    location.hash = '#/calendar';
  },
  'show-anomalies': () => {
    app.ui.showAnomalies = true;
    if (parseRoute().name === 'todo') { render(); document.getElementById('anomalies')?.scrollIntoView({ block: 'start' }); } else location.hash = '#/todo';
  },
  'toggle-major': ({ d, c }) => { change(() => { c.absences = c.absences.map((x) => (x.id === d.id ? { ...x, majorEvent: !x.majorEvent } : x)); }); },
  'final-do': async () => {
    if (app.ui.finalizing) return;
    const checks = finalChecks(finalFacts(app.data, app.rev));
    if (!canFinalize(checks)) { problem('還不能最終定案：看卡片上還差哪幾項。'); render(); return; }
    if (app.ui.armed !== 'final') { app.ui.armed = 'final'; render(); document.querySelector('[data-action="final-do"]')?.focus(); return; }
    app.ui.armed = '';
    // 先存全校快照，存成了才定案（使用者 2027-01-01）
    const rev = app.rev;
    const shot = finalSnapshot(app.data, { version: ENGINE_VERSION, rev });
    app.ui.finalizing = true;
    try { await saveFinalSnapshot(shot); } catch (err) { console.error(err); problem(`定案快照沒有存成功，還沒有定案：${err.message}`); render(); return; } finally { app.ui.finalizing = false; }
    if (app.rev !== rev) { problem('存快照的時候資料有改動，還沒有定案。請再按一次「最終定案」。'); render(); return; }
    const { at, check, dataHash } = shot.record;
    change((data) => { finalize(data, checks, at, { check, dataHash }); });
    toast(app.mode === 'demo' ? '已最終定案，資料已鎖定（範例資料不存快照）' : '已最終定案，資料已鎖定，全校快照已存');
  },
  'final-unlock': () => {
    const reason = (app.ui.finalReason ?? '').trim();
    const by = (app.ui.finalBy ?? app.data.operator ?? '').trim();
    if (!reason) { problem('解除定案要寫原因。'); render(); return; }
    if (!by) { problem('解除定案要填解除人姓名。'); render(); return; }
    app.ui.finalReason = ''; app.ui.finalBy = undefined;
    change((data) => { data.operator = by; unfinalize(data, reason, undefined, by); }, { unlocking: true }); toast('已解除定案');
  },
  'major-review': ({ t, d, c }) => {
    const box = t.closest('[data-review-box]');
    const review = Object.fromEntries([...box.querySelectorAll('[data-review]')].map((x) => [x.dataset.review, x.value]));
    if (!isReviewed(review)) { problem('會議名稱、會議日期、決議都要填。'); return; }
    app.ui.majorEdit = '';
    change(() => { for (const p of d.periods.split(',')) setMajorReview(c, d.student, d.date, p, review); });
    toast('已儲存審議資料');
  },
  'major-cancel': ({ d, c }) => { app.ui.majorEdit = ''; change(() => { for (const p of d.periods.split(',')) toggleImportedMajor(c, d.student, d.date, p); }); toast('已取消重大變故'); },
  'decision-csv': () => {
    downloadFile({ bytes: new TextEncoder().encode(decisionCsv(decisionRows(app.data))), mime: 'text/csv;charset=utf-8', fileName: `人工決定清單_${todayIso().replace(/-/g, '')}.csv` });
  },
  // 預警通知、申復・申訴（#330）
  'rec-open': ({ d }) => { app.ui.recForm = d.value; app.ui.armed = ''; render(); document.querySelector('[data-rec-form] [data-rec]')?.focus(); },
  'rec-cancel': () => { app.ui.recForm = ''; render(); },
  'warn-add': warnAddClick,
  'appeal-add': warnAddClick,
  'warn-del': warnDelClick,
  'appeal-del': warnDelClick,
  'toggle-major-att': ({ d, c }) => { change(() => toggleImportedMajor(c, d.student, d.date, d.period)); },
  'pend-batch-ack': pendBatchAckClick,
  'pend-batch-del': pendBatchAckClick,
  'issue-ack': ({ d, c }) => {
    const item = issuesFor(app, app.ui.cross ? { id: '__all__', name: '', members: rangeClasses(app.data, app.ui.range) } : classView(app.data, c), app.ui.cross ? computeAll(app.data, app.rev, rangeClasses(app.data, app.ui.range)) : compute(app.data, c, app.rev)).items.find((x) => x.id === d.id);
    if (!item?.acks?.length) return;
    // 有指定調課（逐筆、多筆）就只解除牽到那幾筆的
    const only = d.moves ? new Set(d.moves.split(',')) : null;
    const acks = only ? (item.ackFacts ?? []).filter((f) => f.moveIds.some((id) => only.has(id))).map((f) => f.anomaly) : item.acks;
    if (!acks.length) return;
    app.ui.ackPick = [];
    change((data) => { for (const a of acks) for (const x of a.members ?? [a]) ackPending(data, x); });
    toast(only ? `${only.size} 筆調課已確認無誤、收起提示；可在待處理頁取回` : '已確認無誤、收起這一項提示；可在頁面下方取回');
  },
  // 第 5 項升級說明看過了：舊的活動決定留在存檔（相容），不再套用也不再提示
  'activity-legacy-ok': ({ d }) => {
    change((data) => { const cls2 = data.classes.find((x) => x.id === d.class); if (cls2) cls2.activityDecisionsReviewed = true; });
    toast('知道了；活動上的曠課照節次規則計算');
  },
  'todo-step-go': ({ d }) => {
    if (d.start) app.ui.todoSeq = [...document.querySelectorAll('.issue-list > li.issue:not(.issue-done)')].map((x) => x.id.replace(/^iss-/, '')); app.ui.todoAt = d.id; render(); document.getElementById('todo-step-title')?.focus();
  },
  'todo-step-close': () => { app.ui.todoAt = ''; render(); },
  // 設定頁看某班學分：記住原本的範圍，「回各班清單」或離開設定時還原
  'credit-open': ({ d }) => {
    if (app.data.classes.some((x) => x.id === d.id)) { app.ui.creditFrom = { range: app.ui.range }; app.data.currentClassId = d.id; app.ui.cross = false; app.ui.range = null; render(); document.getElementById('credit-stats')?.scrollIntoView({ block: 'start' }); }
  },
  'credit-back': () => { app.ui.cross = true; app.ui.range = app.ui.creditFrom?.range ?? null; app.ui.creditFrom = null; render(); },
  'ack-pick-all': ({ d }) => {
    const keys = (d.keys ?? '').split('\n'); const s = new Set(app.ui.ackPick ?? []); for (const k of keys) if (d.value) s.add(k); else s.delete(k); app.ui.ackPick = [...s]; render();
  },
  'status-go': () => {
    const list = document.getElementById('mv-issues') ?? document.getElementById('mv-uncounted');
    if (list) { list.open = true; list.scrollIntoView({ block: 'start' }); return; }
    app.ui.todoSide = true; render();
  },
  'drawer': ({ d }) => { app.ui.drawer = { student: d.student, subject: d.subject }; render(); document.getElementById(d.focus || 'dr-title')?.focus(); },
  'abs-day': ({ d }) => { app.ui.absDayOpen = app.ui.absDayOpen === d.key ? '' : d.key; render(); },
  'drawer-close': () => { app.ui.drawer = null; render(); },
  'peek': ({ d }) => {
    app.ui.peek = d.what; app.ui.drawer = null; app.ui.excReason = d.v ?? ''; app.ui.excClass = ''; render(); document.getElementById('pk-title')?.focus();
  },
  'exc-reason': ({ d }) => { app.ui.excReason = d.v; render(); document.querySelector('.exc-drawer .exc-chip[aria-pressed="true"]')?.focus(); },
  'peek-close': () => { app.ui.peek = null; render(); },
  // 結論卡的數字格也用這個跳到名單
  'goto-reasons': ({ t, d }) => {
    // #307：手機一次只看一欄，按數字卡要先切到那一欄；#528：名單與原因清單各在自己的分頁
    if (t.classList.contains('ov-tile')) { app.ui.ovPage = 'list'; app.ui.ovTab = d.v; render(); }
    else if (!d.v) { app.ui.ovPage = 'todo'; if (!(app.ui.ovFolds ?? []).includes('reasons')) app.ui.ovFolds = [...(app.ui.ovFolds ?? []), 'reasons']; render(); }
    const target = document.getElementById(d.v || 'reasons');
    target?.scrollIntoView({ block: 'start' });
    if (target && d.v) markJump(target);
  },
};

export const resultsChange = {
  'actual-course': ({ t, d }) => { change((data) => setActualCourse(data.classes.find((x) => x.id === d.class), d.student, d.subject, t.value)); },
  'exc-class': ({ t }) => { app.ui.excClass = t.value; render(); document.querySelector('.exc-drawer select')?.focus(); },
  'ack-pick': ({ t, d }) => { const s = new Set(app.ui.ackPick ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.ackPick = [...s]; render(); },
};

export const resultsInput = {
  'dash-search': ({ t }) => {
    app.ui.dashQuery = t.value;
    debounce(render, 200);
  },
};
