// 第 4 步 調課單的動作（#324）：確認、取消、刪除、批次、手動新增
import { uid, classView, movesConfirmed, movesSignature, isWaiting } from '../model.js';
import { confirmPendingMove, confirmPendingGroup, confirmMoveWithGroup, setMovesCancelled, cancelMoves, cancelPendingSheet, fixPendingMove, toggleKeepMove, deleteMove, forgetAlias, rejectPendingMoves, logMove } from '../school.js';
import { fmtDate, periodLabel, todayIso } from '../ui.js';
import { manualValue, weekdayNote } from '../views/moves.js';
import { manualCheck, sideNote, goBlock } from '../views/movecheck.js';
import { checkedValue, val, cls, render, change, changeUndoable, applyUndoable, sch, debounce } from '../core.js';
import { toast } from '../feedback.js';
import { app, root } from '../state.js';

/**
 * 正在看「整張調課單與前後課表」時取消或恢復一筆（#256）：表格保持展開、停在原來的捲動位置；
 * 那張單因此沒有要處理的事時，原位置留著這張表（app.ui.sheetPin，views/movelist.js）。
 */
function keepSheetPlace(btn, apply) {
  const item = btn.closest('.mv-issue, .issue');
  const fold = btn.closest('.sheet-fold') ?? item?.querySelector('.sheet-fold[open]');
  if (!fold) { apply(); return; }
  const { sheet, class: classId, ids } = fold.dataset;
  const inFold = fold.contains(btn);
  const top = (inFold ? btn : fold).getBoundingClientRect().top;
  app.ui.sheetOpen = { ...app.ui.sheetOpen, [sheet]: true };
  if (item?.classList.contains('mv-issue')) app.ui.sheetPin = { classId, ids: ids.split(','), at: [...item.parentElement.children].indexOf(item) };
  apply();
  const now = [...root.querySelectorAll('.sheet-fold[open]')].find((x) => x.dataset.sheet === sheet) ?? root.querySelector('.mv-issue.open .sheet-fold');
  const same = inFold ? [...(now?.querySelectorAll('button[data-action]') ?? [])].find((x) => x.dataset.action === btn.dataset.action && x.dataset.id === btn.dataset.id) : null;
  const anchor = same ?? now;
  if (!anchor) return;
  window.scrollBy(0, anchor.getBoundingClientRect().top - top);
  same?.focus({ preventScroll: true });
}

/** 手動新增的欄位：記下選擇，只更新欄位旁的說明與送出鈕（不整頁重畫、不捲動） */
function keepMoveField(t) {
  app.ui.mv = { ...app.ui.mv, [t.dataset.key]: t.value, ask: false };
  const side = t.dataset.key.split('-')[0];
  const note = document.getElementById(`mv-${side}-wd`);
  if (note) note.textContent = weekdayNote(checkedValue(`mv-${side}-m`), val(`mv-${side}-day`));
  refreshMoveCheck();
}

function refreshMoveCheck() {
  const view = classView(app.data, cls());
  const check = manualCheck(app, view, manualValue(app));
  for (const [id, part] of [['mv-from-note', sideNote('原訂', check.from)], ['mv-to-note', sideNote('改訂', check.to)], ['mv-go', goBlock(check, app.ui.mv?.ask)]]) {
    const el = document.getElementById(id);
    if (el) el.outerHTML = String(part);
  }
}

const saveMovesConfirmed = (data) => {
  const now = new Date();
  data.settings.movesConfirmed = { sig: movesSignature(data), at: `${todayIso()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` };
};

/** 開確認框；action／data＝確認後要接著做的動作（下載） */
function askMoves(action = '', data = {}) {
  app.ui.movesAsk = { action, data, at: Date.now() };
  render();
  document.getElementById('moves-ask-title')?.focus();
}

/** 正式文件（缺課明細表、總表）下載前要確認調課單都匯入了（使用者 2026-12-26）。沒確認就開確認框，不是「再按一次」 */
export function confirmMoves(el) {
  if (movesConfirmed(app.data)) return true;
  askMoves(el.dataset.action, { ...el.dataset });
  return false;
}

/** 確認框按「確認」：記下確認，再接著做原本要做的下載 */
function answerMoves(e) {
  const ask = app.ui.movesAsk;
  // 連按兩下的第二下不算確認（確認框剛出現時，滑鼠可能還停在按鈕的位置）
  if (!ask || e.detail > 1 || Date.now() - ask.at < 600) return;
  app.ui.movesAsk = null;
  change(saveMovesConfirmed);
  if (!ask.action) { toast('已確認調課單都已匯入；之後有新的調課單或缺曠檔會再問一次'); return; }
  const next = document.createElement('button');
  Object.assign(next.dataset, ask.data);
  root.appendChild(next);
  next.click();
  next.remove();
}

const mvBatchConfirmClick = ({ d, a }) => {
  const items = d.keys.split(',').map((k) => { const i = k.lastIndexOf('|'); return [k.slice(0, i), k.slice(i + 1)]; });
  const word = { 'mv-batch-confirm': '已確認套用', 'mv-batch-cancel': '已取消', 'mv-batch-restore': '已恢復', 'mv-batch-del': '已刪除' }[a];
  app.ui.sel = { ...app.ui.sel, mv: [] };
  changeUndoable((data) => {
    for (const [ck, id] of items) {
      if (a === 'mv-batch-confirm') confirmMoveWithGroup(data, ck, id);
      else if (a === 'mv-batch-del') deleteMove(data, ck, id);
      else setMovesCancelled(data, ck, [id], a === 'mv-batch-cancel');
    }
  }, `${word} ${items.length} 筆調課${a === 'mv-batch-confirm' ? '（互換的另一筆一併套用）' : ''}`);
};

// #308 逐組：data-ids 是整個互換組（或勾選的幾組）
const mvgApplyClick = ({ t, d, a }) => {
  const ids = d.ids.split(',');
  let n = 0;
  keepSheetPlace(t, () => change((data) => {
    n = a === 'mvg-apply' ? confirmPendingGroup(data, d.ck, ids) : a === 'mvg-reject' ? rejectPendingMoves(data, d.ck, ids) : setMovesCancelled(data, d.ck, ids, a === 'mvg-cancel');
  }));
  app.ui.mvPick = (app.ui.mvPick ?? []).filter((x) => !ids.some((id) => x === `${d.ck}:${id}`));
  render();
  toast(a === 'mvg-apply' ? `已套用 ${n} 筆` : a === 'mvg-restore' ? `已恢復 ${n} 筆` : `已記成不套用 ${n} 筆；要改回來按「恢復」`);
};

const mvgAllClick = ({ d, a }) => {
  const keys = d.ids.split(',').map((id) => `${d.ck}:${id}`);
  const next = new Set(app.ui.mvPick ?? []);
  for (const k of keys) if (a === 'mvg-all' && d.value) next.add(k); else next.delete(k);
  app.ui.mvPick = [...next]; render();
};

export const movesClick = {
  'moves-confirm': () => { askMoves(); },
  'moves-ask-yes': ({ e }) => { answerMoves(e); },
  'moves-ask-no': ({ t }) => { app.ui.movesAsk = null; if (t.getAttribute('href') === location.hash || !t.getAttribute('href')) render(); },
  'moves-revoke': () => { change((data) => { data.settings.movesConfirmed = null; }); toast('已撤銷確認'); },
  'move-add': ({ d, c }) => {
    const value = manualValue(app);
    const check = manualCheck(app, classView(app.data, c), value);
    if (!check.ok) { refreshMoveCheck(); return; }
    // 可疑但允許：先列出來，按「仍要新增」才送出
    if (check.warnings.length && d.confirmed !== '1') { app.ui.mv = { ...app.ui.mv, ask: true }; refreshMoveCheck(); return; }
    for (const key of ['from-day', 'to-day', 'from-d', 'to-d', 'subj', 'ask']) if (app.ui.mv) delete app.ui.mv[key];   // 月份、節次留著，下一筆填日期就好
    const subject = value.subject || check.from.subject;   // 單據科目留白：提示寫原訂那節課表上的科目（存的資料不補）
    applyUndoable(() => { const s = sch(c); s.moves = [...s.moves, { id: uid('m'), sheetId: '人工', subject: value.subject || undefined, from: { date: value.from.date, period: value.from.period }, to: { date: value.to.date, period: value.to.period }, source: '人工登記' }]; })
      .label = `已新增調課：${fmtDate(value.from.date)} ${periodLabel(value.from.period)}${subject ? ` ${subject}` : ''} → ${fmtDate(value.to.date)} ${periodLabel(value.to.period)}`;
    render();
  },
  'mv-open': () => { app.ui.mvOpen = true; render(); },
  'mv-close': () => { app.ui.mvOpen = false; render(); },
  'mv-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.mvOpen = false; render(); } },
  'move-add-no': () => { app.ui.mv = { ...app.ui.mv, ask: false }; refreshMoveCheck(); },
  'move-cancel': ({ t, d, c }) => {
    const toggle = () => { const s = d.ck ? app.data.school.classes[d.ck] : sch(c); s.moves = s.moves.map((m) => { if (m.id !== d.id) return m; const { voided, ...rest } = m; return { ...rest, cancelled: !m.cancelled, log: logMove(m, m.cancelled ? 'restore' : 'cancel') }; }); };
    // 取消待確認的那一筆會從待處理清單消失：提示裡給「復原」
    const m = (d.ck ? app.data.school.classes[d.ck] : sch(c)).moves.find((x) => x.id === d.id);
    keepSheetPlace(t, () => (m && isWaiting(m) ? changeUndoable(toggle, '已取消這筆調課；之後要改回來，在調課紀錄按「恢復這筆」') : change(toggle)));
  },
  'sheet-pin-close': () => { app.ui.sheetPin = null; app.ui.sheetOpen = {}; render(); },
  'move-cancel-leftover': ({ d }) => { let n = 0; change((data) => { n = cancelMoves(data, d.ck, JSON.parse(d.ids)); }); toast(`已取消 ${n} 筆舊調課；要改回來在調課紀錄按「恢復這筆」`); },
  'move-del': ({ d, c }) => { changeUndoable((data) => { deleteMove(data, d.ck ?? c.classKey, d.id); }, '已刪除這筆調課'); },
  'mv-batch-confirm': mvBatchConfirmClick,
  'mv-batch-cancel': mvBatchConfirmClick,
  'mv-batch-restore': mvBatchConfirmClick,
  'mv-batch-del': mvBatchConfirmClick,
  'mv-filter-clear': () => { app.ui.mvf = {}; render(); },
  'issue-move-cancel': ({ d }) => { let n = 0; change((data) => { n = rejectPendingMoves(data, d.ck, d.ids.split(',')); }); toast(`已記成不套用 ${n} 筆；要改回來在調課紀錄按「恢復這筆」`); },
  'alias-delete': ({ d }) => { change((data) => { forgetAlias(data, Number(d.i)); }); toast('已刪除這筆對應'); },
  'move-confirm': ({ d, c }) => { change((data) => { confirmPendingMove(data, d.ck ?? c.classKey, d.id); }); toast('已確認，這筆調課開始套用'); },
  // 第 7 項：待確認的四種處理
  'move-confirm-one': ({ d, c }) => { change((data) => { confirmPendingMove(data, d.ck ?? c.classKey, d.id, { only: true }); }); toast('只套用這一筆；同一張單其他待確認的不變'); },
  'move-sheet': ({ d }) => {
    let n = 0;
    if (d.do === 'confirm') change((data) => { confirmPendingMove(data, d.ck, d.id); });
    else change((data) => { n = cancelPendingSheet(data, d.ck, d.id); });
    toast(d.do === 'confirm' ? '整張調課單已套用' : `整張取消 ${n} 筆；要改回來在調課紀錄按「恢復這筆」`);
  },
  'mvg-apply': mvgApplyClick,
  'mvg-reject': mvgApplyClick,
  'mvg-cancel': mvgApplyClick,
  'mvg-restore': mvgApplyClick,
  'mvg-all': mvgAllClick,
  'mvg-clear': mvgAllClick,
  'move-fix': ({ d }) => {
    const m = app.data.school.classes[d.ck]?.moves.find((x) => x.id === d.id);
    if (!m) return;
    app.ui.mvFix = { ck: d.ck, id: d.id, subject: m.subject ?? '', fromDate: m.from?.date ?? '', fromPeriod: m.from?.period ?? 1, toDate: m.to?.date ?? '', toPeriod: m.to?.period ?? 1 };
    render();
  },
  'move-fix-close': () => { app.ui.mvFix = null; render(); },
  'move-fix-apply': () => {
    const f = app.ui.mvFix;
    if (!f?.fromDate || !f?.toDate) { toast('請填原訂與改訂日期'); return; }
    change((data) => { fixPendingMove(data, f.ck, f.id, { subject: f.subject.trim(), from: { date: f.fromDate, period: f.fromPeriod }, to: { date: f.toDate, period: f.toPeriod } }); });
    app.ui.mvFix = null; toast('已改正並套用這筆調課');
  },
  'move-keep': ({ d }) => { let now = null; change((data) => { now = toggleKeepMove(data, d.ck, d.id); }); toast(now ? '已恢復：這筆不再由較新的單自動取代（同一節若有兩筆會列為同節多課）' : '已改回由較新的單自動取代'); },
  'mv-sheet-toggle': ({ d }) => { const s0 = new Set(app.ui.mvSheets ?? []); if (s0.has(d.key)) s0.delete(d.key); else s0.add(d.key); app.ui.mvSheets = [...s0]; render(); },
  // 調課週曆點一天：清單只列那天；再點一次取消
  'mv-cal-day': ({ d }) => {
    const on = app.ui.mvf?.from === d.date && app.ui.mvf?.to === d.date;
    app.ui.mvf = { ...app.ui.mvf, from: on ? '' : d.date, to: on ? '' : d.date };
    app.ui.moveAt = null;
    if (!on) app.ui.mvView = 'list';
    render();
  },
  'move-unmark': () => { app.ui.moveAt = null; render(); },
  'no-moves': ({ d }) => { change((data) => { data.settings.noMoves = d.value === '1'; }); toast(d.value === '1' ? '已標記本學期沒有調課' : '已取消標記'); },
};

export const movesChange = {
  // 勾一筆就連同互換的另一筆一起勾（#308）
  'mvg-pick': ({ t, d }) => {
    const next = new Set(app.ui.mvPick ?? []);
    for (const id of d.ids.split(',')) if (t.checked) next.add(`${d.ck}:${id}`); else next.delete(`${d.ck}:${id}`);
    app.ui.mvPick = [...next]; keepSheetPlace(t, render);
  },
  'mv-field': ({ t }) => { keepMoveField(t); },
  'mvfix-field': ({ t, d }) => { if (app.ui.mvFix) app.ui.mvFix[d.key] = t.value; },
  'mv-filter': ({ t, d }) => { if (t.type !== 'search') { app.ui.mvf = { ...app.ui.mvf, [d.key]: t.value }; app.ui.moveAt = null; render(); } },
};

export const movesInput = {
  'mv-field': ({ t }) => { keepMoveField(t); },
  'mvfix-field': ({ t }) => { if (app.ui.mvFix) app.ui.mvFix[t.dataset.key] = t.value; },
  'mv-filter': ({ t }) => {
    if (t.type !== 'search') return;   // 下拉與日期在 change 處理
    app.ui.mvf = { ...app.ui.mvf, subj: t.value };
    debounce(render, 250);
  },
};
