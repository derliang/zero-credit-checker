// 週課表補登（#324；規則在 app/roll.js，畫面在 app/views/roll.js）
import { attendanceOf, compute, uid, addDays, classView, trackedStudents } from '../model.js';
import { fmtDate, todayIso } from '../ui.js';
import { weekModel, fullDiff } from '../views/roll.js';
import { RESET, overlayOf, baseCodes, cellKey, effectiveCode, sameCode, planBrush, strokeMode, toEvents, undoLast, diffCsv, parseSeats, planCopyWeek, planCopyUntil, rectCells } from '../roll.js';
import { downloadFile, fileNamePart } from '../../src/report/index.js';
import { cls, change, render, val } from '../core.js';
import { toast, problem } from '../feedback.js';
import { app, input } from '../state.js';

export const rollBrushCode = () => app.ui.rollBrush ?? '曠';

/** 補登用的目前班級資料：計算結果、這一週的課表、底稿與補登 */
export function rollCtx() {
  const c = cls();
  const result = c ? compute(app.data, c, app.rev) : null;
  if (!c || !result || result.error || !result.schedule) return null;
  const view = classView(app.data, c);
  return { c, view, result, wk: weekModel(app, view, result), base: baseCodes(attendanceOf(app.data, c, result), c), overlay: overlayOf(c) };
}

const rollStudents = (c) => [...trackedStudents(c)].sort((a, b) => (a.seat ?? 999) - (b.seat ?? 999));

export function rollCommit(plan, msg = '') {
  const c = cls();
  if (!plan.length) { toast('這些格子本來就是這樣，沒有要改的'); return 0; }
  const reason = document.getElementById('roll-reason')?.value.trim() ?? app.ui.rollReason ?? '';
  const evs = toEvents(plan, { newId: () => uid('re'), batch: uid('rb'), reason });
  change(() => { c.rollEdits = [...(c.rollEdits ?? []), ...evs]; });
  toast(msg || `已補登 ${plan.length} 格（Ctrl+Z 可復原）`);
  return plan.length;
}

export function rollUndo() {
  const c = cls();
  const { events, undone } = undoLast(c?.rollEdits);
  if (!undone) { problem('沒有可以復原的補登'); return; }
  change(() => { c.rollEdits = events; });
  toast(`已復原 ${undone} 格`);
}

export function rollStepStudent(step) {
  app.ui.rollMenu = null; app.ui.rollAnchor = null;
  const c = cls();
  const list = rollStudents(c);
  if (!list.length) return;
  const i = Math.max(0, list.findIndex((s) => s.id === app.ui.rollSid));
  app.ui.rollSid = list[(i + step + list.length) % list.length].id;
  render();
}

export function rollStepWeek(step) {
  app.ui.rollMenu = null; app.ui.rollAnchor = null;
  const ctx = rollCtx();
  if (!ctx) return;
  app.ui.rollDate = addDays(ctx.wk.monday, step);
  render();
}

/** 多選模式（觸控用）：第一下記起點，第二下框出矩形；之後和拖曳框選一樣（選類別或套用目前筆刷） */
function rollMultiTap(cell, el) {
  const ctx = rollCtx();
  if (!ctx) return;
  const a = app.ui.rollAnchor;
  if (!a || a.studentId !== cell.studentId || !ctx.wk.days.includes(a.date)) { app.ui.rollAnchor = cell; app.ui.rollMenu = null; render(); return; }
  const cells = rectCells(a, cell, ctx.wk.days, ctx.wk.rows, ctx.wk.usable);
  app.ui.rollAnchor = null;
  if (!cells.length) { problem('這個範圍沒有可以補登的課'); render(); return; }
  if (rollMenuTool()) rollOpenMenu(cells, el);
  else rollApplyCells(cells, app.ui.rollBrush ?? '曠');
}

/** 點日期標題＝這天第 1～7 節；點節次標題＝這一週的這一節（只刷有課、沒放假的格子） */
function rollBulk(kind, v, el) {
  const ctx = rollCtx();
  if (!ctx) return;
  const sid = app.ui.rollSid ?? rollStudents(ctx.c)[0]?.id;
  const cells = (kind === 'day' ? [1, 2, 3, 4, 5, 6, 7].map((p) => [v, p]) : ctx.wk.days.map((d) => [d, Number(v)]))
    .filter(([d, p]) => ctx.wk.usable(d, p)).map(([date, period]) => ({ studentId: sid, date, period }));
  if (!cells.length) { problem('這裡沒有可以補登的課'); return; }
  if (rollMenuTool() && el) { rollOpenMenu(cells, el); return; }
  rollApplyCells(cells, app.ui.rollBrush ?? '曠');
}

/** 一批格子套用一個假別。全部都已經是這個假別才當成「擦掉」 */
export function rollApplyCells(cells, code) {
  const ctx = rollCtx();
  if (!ctx || !cells.length) return;
  const brush = code;
  const keyOf = (x) => cellKey(x.studentId, x.date, x.period);
  const allSame = cells.every((x) => sameCode(effectiveCode(ctx.overlay, ctx.base, keyOf(x)), brush));
  rollCommit(planBrush(cells, brush, ctx.overlay, ctx.base, allSame ? 'erase' : 'paint'));
}

export const rollMenuTool = () => app.ui.rollTool !== 'brush' && app.ui.rollMode !== 'period';

/** 在格子（或標題）旁開類別選單；座標相對 .roll-main */
export function rollOpenMenu(cells, el) {
  const main = document.querySelector('.roll-main');
  if (!main || !cells.length) return;
  const m = main.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const W = 336, H = 270;
  const x = Math.max(0, Math.min(r.left - m.left, m.width - W));
  const below = r.bottom + H < innerHeight;
  app.ui.rollMenu = { cells, x, y: below ? r.bottom - m.top + 4 : Math.max(0, r.top - m.top - H - 4) };
  render();
}

export function rollApplySeats() {
  const ctx = rollCtx();
  const slot = app.ui.rollSlot;
  if (!ctx || !slot) return;
  const input = document.getElementById('roll-seats');
  const parsed = parseSeats(input?.value);
  if (parsed.error) { problem(parsed.error); return; }
  if (!parsed.seats.length) { problem('請輸入座號，例如 3 12 25'); return; }
  const [date, p] = slot.split('#');
  const list = rollStudents(ctx.c);
  const missing = parsed.seats.filter((n) => !list.some((s) => Number(s.seat) === n));
  const cells = parsed.seats.map((n) => list.find((s) => Number(s.seat) === n)).filter(Boolean).map((s) => ({ studentId: s.id, date, period: Number(p) }));
  if (!cells.length) { problem(`找不到座號 ${missing.join('、')}`); return; }
  const n = rollCommit(planBrush(cells, rollBrushCode(), ctx.overlay, ctx.base, 'paint'), missing.length ? `已套用，座號 ${missing.join('、')} 不在檢核名單裡，略過` : '');
  if (n || !missing.length) { const el = document.getElementById('roll-seats'); if (el) { el.value = ''; el.focus(); } }
}

function rollCopy(weeks) {
  const ctx = rollCtx();
  if (!ctx) return;
  const sid = app.ui.rollSid ?? rollStudents(ctx.c)[0]?.id;
  const plan = [];
  let skipped = 0;
  for (let w = 1; w <= weeks; w++) {
    const r = planCopyWeek(ctx.overlay, sid, ctx.wk.days, 7 * w, addDays, (date, p) => rollUsable(ctx, date, p), ctx.base);
    plan.push(...r.plan); skipped += r.skipped;
  }
  if (!plan.length) { problem(skipped ? '下週沒有對得上的課（放假或課表不同），沒有複製' : '這週沒有補登可以複製（先在這週標出缺）'); return; }
  rollCommit(plan, `已複製 ${plan.length} 格到之後 ${weeks} 週${skipped ? `，${skipped} 格沒有課略過` : ''}`);
}

/** 長期請假：複製到指定日期為止（超過休業式以休業式為準） */
function rollCopyUntil() {
  const ctx = rollCtx();
  if (!ctx) return;
  const sid = app.ui.rollSid ?? rollStudents(ctx.c)[0]?.id;
  let until = val('roll-until');
  if (!until) { problem('請先選要複製到哪一天'); return; }
  if (app.data.semester.endDate && until > app.data.semester.endDate) until = app.data.semester.endDate;
  if (until < addDays(ctx.wk.monday, 7)) { problem('請選下一週以後的日期'); return; }
  const r = planCopyUntil(ctx.overlay, sid, ctx.wk.days, until, addDays, (date, p) => rollUsable(ctx, date, p), ctx.base);
  if (!r.plan.length) { problem(r.skipped ? '到那天為止沒有對得上的課（放假或課表不同），沒有複製' : '沒有可以複製的：這週沒有補登，或之後已經是一樣的內容'); return; }
  rollCommit(r.plan, `已複製 ${r.plan.length} 格到 ${fmtDate(until, false)} 為止${r.skipped ? `，${r.skipped} 格沒有課略過` : ''}`);
}

/** 任一天（不限這一週）這一節有課、沒放假嗎 */
function rollUsable(ctx, date, p) {
  const m = weekModel({ ...app, ui: { ...app.ui, rollDate: date } }, ctx.view, ctx.result);
  return m.usable(date, p);
}

function rollExport() {
  const ctx = rollCtx();
  if (!ctx) return;
  const rows = fullDiff(app, ctx.view, ctx.result);
  if (!rows.length) { problem('目前沒有和底稿不同的格子'); return; }
  const bytes = new TextEncoder().encode(diffCsv(rows));
  downloadFile({ bytes, mime: 'text/csv;charset=utf-8', fileName: `補登差異清單_${fileNamePart(ctx.c.name)}_${todayIso().replace(/-/g, '')}.csv` });
}

export const rollCellOf = (el) => ({ studentId: el.dataset.sid, date: el.dataset.date, period: Number(el.dataset.period) });

export const rollClick = {
  // 週課表補登（DESIGN.md §5〈週課表補登〉）
  'roll-brush': ({ d }) => { app.ui.rollBrush = d.code; render(); },
  'roll-stu': ({ d }) => { app.ui.rollSid = d.id; app.ui.rollMenu = null; app.ui.rollAnchor = null; render(); },
  'roll-stu-step': ({ d }) => { rollStepStudent(Number(d.step)); },
  'roll-week': ({ d }) => { rollStepWeek(Number(d.step)); },
  'roll-undo': () => { rollUndo(); },
  'roll-day': ({ t, d }) => { rollBulk('day', d.date, t); },
  'roll-row': ({ t, d }) => { rollBulk('row', d.period, t); },
  'roll-menu-pick': ({ d }) => { const m = app.ui.rollMenu; app.ui.rollMenu = null; if (m) rollApplyCells(m.cells, d.code); else render(); },
  'roll-menu-close': () => { app.ui.rollMenu = null; render(); },
  'roll-cell': ({ t, d }) => {
    if (app.ui.rollMulti && app.ui.rollMode !== 'period') { rollMultiTap(rollCellOf(t), t); return; } if (rollMenuTool()) { rollOpenMenu([rollCellOf(t)], t); return; } const ctx = rollCtx(); if (ctx) rollCommit(planBrush([{ studentId: d.sid, date: d.date, period: Number(d.period) }], rollBrushCode(), ctx.overlay, ctx.base, strokeMode(cellKey(d.sid, d.date, Number(d.period)), rollBrushCode(), ctx.overlay, ctx.base)));
  },
  'roll-slot': ({ d }) => {
    app.ui.rollSlot = app.ui.rollSlot === d.key ? '' : d.key; render(); if (app.ui.rollSlot) document.getElementById('roll-seats')?.focus({ preventScroll: true });
  },
  'roll-seat': ({ d }) => {
    const ctx = rollCtx(); if (ctx) rollCommit(planBrush([{ studentId: d.sid, date: d.date, period: Number(d.period) }], rollBrushCode(), ctx.overlay, ctx.base, strokeMode(cellKey(d.sid, d.date, Number(d.period)), rollBrushCode(), ctx.overlay, ctx.base)));
  },
  'roll-seats-apply': () => { rollApplySeats(); },
  'roll-revert': ({ d }) => {
    const ctx = rollCtx(); if (ctx) rollCommit(planBrush([{ studentId: d.sid, date: d.date, period: Number(d.period) }], RESET, ctx.overlay, ctx.base), '已還原成學務處底稿');
  },
  'roll-copy': ({ d }) => { rollCopy(Number(d.weeks)); },
  'roll-copy-until': () => { rollCopyUntil(); },
  'roll-multi': () => { app.ui.rollMulti = !app.ui.rollMulti; app.ui.rollAnchor = null; app.ui.rollMenu = null; render(); },
  'roll-export': () => { rollExport(); },
};

export const rollChange = {
  'roll-pick': ({ t }) => { app.ui.rollSid = t.value; app.ui.rollAnchor = null; render(); },
};

export const rollInput = {
  'roll-until': ({ t }) => { app.ui.rollUntil = t.value; },
};
