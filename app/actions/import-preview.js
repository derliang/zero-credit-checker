// 匯入預覽裡的勾選與指定（#324）：按套用之前都只改畫面，不改資料
import { importError } from '../../src/import/common.js';
import { timetablePublishDate } from '../school.js';
import { classRulesOf, ruleStamp } from '../rules.js';
import { askable, sheetKeys, suggestedKeys, cancelKeys, canCancel, pickMoves, sheetCauses, groupOf } from '../views/mvreview.js';
import { columnsPicked } from '../readcols.js';
import { noChoices, toggleRule, pickClass, pickSame, pickCode, keepPick, skipCount } from '../rulepicks.js';
import { startText } from '../../src/import/clean.js';
import { previewMoves, rosterFileCandidates, defaultRosterChoice } from '../importbatch.js';
import { later, render, semesterOrNull } from '../core.js';
import { problem } from '../feedback.js';
import { app, root } from '../state.js';
import { reprepareAttendance, chooseRosterClass, rereadImport, changeReading, syncIcsSemester, rosterNow, validFrom, syncTtFrom } from './import.js';

/** 這幾列選「照單調課」「照單取消」「之後再決定」；空字串＝回到預設（#487） */
function chooseMoves(keys, choice) {
  const next = pickMoves(app.ui.imp.mv, { confirmed: app.ui.impMvConfirm ?? [], cancelled: app.ui.impMvCancel ?? cancelKeys(app.ui.imp.mv) }, keys, choice);
  app.ui.impMvConfirm = next.confirmed;
  app.ui.impMvCancel = next.cancelled;
  render();
}

export const importPreviewClick = {
  // 必填的發布日、要選的取代／保留：直接跳過去（#482）
  'tt-goto': ({ d }) => {
    const el = document.querySelector(d.i == null ? 'input[name="tt-replace"]' : `[data-action="tt-file-from"][data-i="${d.i}"]`);
    el?.scrollIntoView({ block: 'center' });
    el?.focus({ preventScroll: true });
  },
  // 姓名不同的學生：一次全部當同一人／全部取消（全選按鈕，data-value＝'1' 全選）
  'att-same-pick': ({ d }) => { app.ui.impAttRules = pickSame(app.ui.impAttRules, d.key, d.value ? JSON.parse(d.value) : null); later(reprepareAttendance); render(); },
  'roster-rule-off': ({ d }) => {
    app.ui.impRosterRules = toggleRule(app.ui.impRosterRules ?? noChoices(), d.key, '2', !!d.value); if (d.value) chooseRosterClass(classRulesOf(app.data).find((r) => ruleStamp(r) === d.key)?.to); render();
  },
  'att-rule-off': ({ d }) => { app.ui.impAttRules = toggleRule(app.ui.impAttRules, d.key, '2', !!d.value); later(reprepareAttendance); render(); },
  // 欄名與略過列（#319）
  'col-apply': () => {
    const { columns, readPicks } = app.ui.imp;
    app.ui.imp.readPicks = columnsPicked(columns, readPicks);
    rereadImport().catch((err) => { console.error(err); problem(`發生錯誤：${importError(err).message}`); });
  },
  'read-off': ({ d }) => { changeReading((p) => ({ ...p, off: d.value ? p.off.filter((x) => x !== d.key) : [...p.off, d.key] })); },
  'read-drop': ({ d }) => { changeReading((p) => { const { [d.key]: _, ...rest } = p[d.group]; return { ...p, [d.group]: rest }; }); },
  'foot-open': ({ d }) => { app.ui.imp.foot = { id: d.key, text: d.value, keep: true }; app.ui.imp.openFile = d.file; render(); },
  'foot-cancel': () => { app.ui.imp.foot = null; render(); },
  'foot-apply': () => {
    const { text, keep } = app.ui.imp.foot;
    app.ui.imp.foot = null;
    changeReading((p) => ({ ...p, skip: { ...p.skip, [startText(text)]: { keep } } }));
  },
  'att-name-keep': ({ d }) => {
    const s = new Set(app.ui.impAttSame ?? []);
    for (const k of (d.keys ?? '').split(' ').filter(Boolean)) if (d.value) s.add(k); else s.delete(k);
    app.ui.impAttSame = [...s]; render();
  },
  'ics-all': ({ d }) => {
    syncIcsSemester();   // 先照對話框裡的學期起訖重新判讀，全選的才是畫面上這一批
    app.ui.impIcsAccept = d.value ? [...new Set((app.ui.imp.ics?.reviewItems ?? []).map((i) => i.source))] : [];
    render();
  },
  // 一類全部選同一種（data-pick＝'apply' 照單調課、'cancel' 照單取消）；再按一次回到預設
  'mv-group': ({ d }) => {
    const { mv } = app.ui.imp;
    const causes = sheetCauses(mv.rows);
    const keys = mv.rows.filter((x) => askable(x) && groupOf(causes, x) === d.cause && (d.pick !== 'cancel' || canCancel(x))).map((x) => x.key);
    chooseMoves(keys, d.value ? d.pick : '');
  },
  'mv-prev': ({ d }) => {
    const imp = app.ui.imp;
    const set = new Set(app.ui.impMvPrev ?? []);
    if (set.has(d.sheet)) set.delete(d.sheet); else set.add(d.sheet);
    app.ui.impMvPrev = [...set];
    imp.mv = previewMoves(app.data, imp.reads, imp.failedReads, semesterOrNull(), { previousVersion: app.ui.impMvPrev });
    app.ui.impMvConfirm = suggestedKeys(imp.mv);
    app.ui.impMvCancel = cancelKeys(imp.mv);
    render();
  },
  'roster-all': ({ d }) => { app.ui.impRoster = d.value ? rosterFileCandidates(app.data, rosterNow()).groups.map((g) => g.key) : []; render(); },
  'folder-all': ({ d }) => { app.ui.impFolder = d.value ? app.ui.imp.folder.items.filter((i) => i.kind).map((i) => i.id) : []; render(); },
};

export const importPreviewChange = {
  'ics-carry': ({ t, d }) => {
    const drop = new Set(app.ui.impIcsDrop ?? []); if (t.checked) drop.delete(d.key); else drop.add(d.key); app.ui.impIcsDrop = [...drop];
    later(syncIcsSemester);
    render();
  },
  // 日期還在輸入中就重畫會打斷：離開欄位後才更新預覽（稍等一下，讓同時按下的按鈕先生效）
  'ics-sem': ({ t }) => { t.addEventListener('blur', () => setTimeout(() => { if (syncIcsSemester()) render(); }, 250), { once: true }); },
  'ics-accept': ({ t, d }) => {
    const s = new Set(app.ui.impIcsAccept ?? []); if (t.checked) s.add(d.src); else s.delete(d.src); app.ui.impIcsAccept = [...s];
    // 重畫會更新移除筆數；先記住對話框裡改過的學期起訖
    syncIcsSemester();
    render();
  },
  'tt-replace': ({ d }) => { app.ui.impTtReplace = d.value; render(); },
  'tt-miss-ok': ({ t }) => { syncTtFrom(); app.ui.impTtMissOk = t.checked; render(); },   // 重畫前先記住剛填的發布日
  'folder-choose': ({ t, d }) => { const s = new Set(app.ui.impFolder ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impFolder = [...s]; render(); },
  'roster-choose': ({ t, d }) => {
    const s = new Set(app.ui.impRoster ?? defaultRosterChoice(app.data, rosterFileCandidates(app.data, rosterNow()).groups));
    if (t.checked) s.add(d.key); else s.delete(d.key);
    app.ui.impRoster = [...s]; render();
  },
  // 日期還在輸入中就重畫會打斷（同 ics-sem）：離開欄位後才更新預覽
  // 沒有日期的檔：套用鈕原本停用，填了日期就要按得下去（按了先更新預覽，不會直接套用）
  'tt-from': ({ t }) => {
    const btn = root.querySelector('[data-action="tt-apply"]');
    if (btn?.disabled && validFrom(t.value)) { btn.disabled = false; btn.textContent = '更新預覽'; }
    t.addEventListener('blur', () => setTimeout(() => { if (syncTtFrom()) render(); }, 250), { once: true });
  },
  'tt-file-from': ({ t, d }) => {
    const i = Number(d.i);
    t.addEventListener('blur', () => setTimeout(() => {
      if (!app.ui.imp?.tts || t.value === (app.ui.impTtFroms?.[i] ?? timetablePublishDate(app.ui.imp.tts[i], semesterOrNull()) ?? '')) return;
      app.ui.impTtFroms = { ...app.ui.impTtFroms, [i]: t.value };
      app.ui.impTtReplace = '';
      render();
    }, 250), { once: true });
  },
  'att-rule': ({ t, d }) => { app.ui.impAttRules = toggleRule(app.ui.impAttRules, d.stamp, d.level, t.checked); later(reprepareAttendance); render(); },
  'att-class-as': ({ t, d }) => { app.ui.impAttRules = pickClass(app.ui.impAttRules, d.key, t.value); later(reprepareAttendance); render(); },
  'roster-class-as': ({ t, d }) => { app.ui.impRosterRules = pickClass(app.ui.impRosterRules ?? noChoices(), d.key, t.value); chooseRosterClass(t.value); render(); },
  'roster-class-keep': ({ t, d }) => { app.ui.impRosterRules = keepPick(app.ui.impRosterRules, 'cls', d.key, t.checked); render(); },
  'att-code-as': ({ t, d }) => { app.ui.impAttRules = pickCode(app.ui.impAttRules, d.key, t.value); later(reprepareAttendance); render(); },
  'att-code-keep': ({ t, d }) => { app.ui.impAttRules = keepPick(app.ui.impAttRules, 'code', d.key, t.checked); render(); },
  'att-class-keep': ({ t, d }) => { app.ui.impAttRules = keepPick(app.ui.impAttRules, 'cls', d.key, t.checked); render(); },
  'att-same-keep': ({ t, d }) => { app.ui.impAttRules = keepPick(app.ui.impAttRules, 'same', d.key, t.checked); render(); },
  'att-clear': ({ t }) => { app.ui.impAttClear = t.checked; later(reprepareAttendance); render(); },
  'col-pick': ({ t, d }) => { app.ui.imp.columns.chosen[d.key] = t.value; render(); },
  'col-keep': ({ t, d }) => { app.ui.imp.columns.keep[d.key] = t.checked; render(); },
  'read-keep': ({ t, d }) => { app.ui.imp.readPicks[d.group][d.key].keep = t.checked; render(); },
  'att-no-keep': ({ t }) => { app.ui.imp.noKeep = t.checked; render(); },
  'att-no-col': ({ t }) => { if (t.value) changeReading((p) => ({ ...p, cols: { ...p.cols, [t.value]: { to: 'studentNo', keep: app.ui.imp.noKeep !== false } } })); },
  'foot-keep': ({ t }) => { app.ui.imp.foot.keep = t.checked; render(); },
  'att-clean': ({ t, d }) => { app.ui[d.key] = t.checked; later(reprepareAttendance); render(); },
  'att-name': ({ t, d }) => { app.ui.impAttNames = { ...app.ui.impAttNames, [d.key]: t.value }; },
  'att-same': ({ t, d }) => { const s = new Set(app.ui.impAttSame ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impAttSame = [...s]; render(); },
  'att-diff-name': ({ t, d }) => { app.ui.impAttDiffNames = { ...app.ui.impAttDiffNames, [d.key]: t.value }; },
  'att-roster': ({ t, d }) => {
    const s = new Set(app.ui.impAttRoster ?? []); if (t.checked) s.add(d.key); else s.delete(d.key); app.ui.impAttRoster = [...s]; reprepareAttendance(); render();
  },
  'mv-confirm': ({ t, d }) => { chooseMoves(sheetKeys(app.ui.imp.mv, d.id), t.checked ? 'apply' : ''); },
  'mv-choice': ({ t, d }) => { chooseMoves(d.ids.split(','), t.value); },
  'mv-restore': ({ t, d }) => { const s = new Set(app.ui.impMvRestore ?? []); if (t.checked) s.add(d.id); else s.delete(d.id); app.ui.impMvRestore = [...s]; render(); },
};

export const importPreviewInput = {
  // 只改符合列數與按鈕，不整頁重畫（打字中）
  'foot-text': ({ t }) => {
    const foot = app.ui.imp?.foot;
    if (!foot) return;
    foot.text = t.value;
    const item = app.ui.imp.att.items.find((x) => foot.id.startsWith(`${x.imp.fileName}|`));
    const n = item ? skipCount(item.imp, t.value) : 0;
    const form = t.closest('.foot-form');
    form.querySelector('#foot-count').textContent = `這份檔案有 ${n} 列符合。開頭文字可以改短（例如只留固定的部分，不含日期）。`;
    form.querySelector('[data-action="foot-apply"]').disabled = !n;
  },
};
