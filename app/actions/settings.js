// 設定頁與整批刪除的動作（#324）：判定規則、類別、修正規則、還原預設、提示條「知道了」
import { DEFAULT_COUNTED_PERIODS, DELIVERY_MARKERS } from '../../src/constants.js';
import { DEFAULT_MODE_RULES } from '../../src/index.js';
import { emptyData, countedPeriodsOf, syncCalendar, modeRulesOf, numberSetting, allMarkTypes } from '../model.js';
import { calRulesOf } from '../../src/calendar-rules.js';
import { exportRules, importRules, removeRule, ruleConflict, rulesOf, saveRule } from '../rules.js';
import { waitOf } from '../final.js';
import { applyRuleChange, ruleImpact } from '../views/myrules.js';
import { setCreditKeywords, setSemesterCredits, parseKeywords } from '../credits.js';
import { todayIso } from '../ui.js';
import { wipe } from '../wipe.js';
import { SETTINGS_TABS } from '../views/settings.js';
import { resetPlan, applyReset } from '../settings-reset.js';
import { cleanSchoolNote } from '../../src/report/warning.js';
import { change, render, applyUndoable, armed, val } from '../core.js';
import { toast, problem } from '../feedback.js';
import { app } from '../state.js';
import { setTheme } from '../theme.js';
import { wipeArchive } from './evidence.js';

export const settingsClick = {
  'credit-rules-reset': () => { change((data) => { data.settings.creditRules = null; }); toast('「哪些課沒有學分」已還原預設'); },
  'theme': ({ d }) => { setTheme(d.value); render(); },
  'narrow-notice-ok': () => { change((data) => { delete data.settings.narrowNotice; }); },
  'denom-notice-ok': () => { change((data) => { delete data.settings.denomNotice; }); },
  'week-notice-ok': () => { change((data) => { delete data.settings.weekNotice; }); },
  'closing-notice-ok': () => { change((data) => { delete data.settings.closingNotice; }); },
  'morning-notice-ok': () => { change((data) => { delete data.settings.morningNotice; }); },
  'wipe-open': ({ d }) => { app.ui.wipeFiles = false; app.ui.wipe = { kind: d.kind, manual: false }; render(); },
  'wipe-cancel': () => { app.ui.wipe = null; render(); },
  'wipe-confirm': () => {
    const { kind, manual } = app.ui.wipe ?? {};
    if (!kind) return;
    const before = JSON.stringify(app.data);
    app.ui.wipe = null;
    change((data) => wipe(data, kind, { includeManual: manual }), { rerender: false, manual: true });
    app.ui.wipeUndo = { kind, before, rev: app.rev };   // 只有下一步之前可以復原
    render();
    wipeArchive();
  },
  'wipe-undo': () => {
    const u = app.ui.wipeUndo;
    if (!u || u.rev !== app.rev) return;
    app.ui.wipeUndo = null;
    change(() => { app.data = JSON.parse(u.before); }, { manual: true });
    toast('已復原');
  },
  // 設定
  'default-restore': ({ d }) => {
    change((data) => { data.settings[d.key] = structuredClone(emptyData().settings[d.key]); if (['calRules', 'amLast'].includes(d.key)) syncCalendar(data); }); toast('已還原預設');
  },
  // 本頁還原預設值（使用者 2026-12-30）：確認視窗 → 改 → 復原列
  'reset-open': ({ d }) => { app.ui.resetDlg = d.value; app.ui.resetPick = []; render(); document.querySelector('[data-action="reset-cancel"]')?.focus(); },
  'reset-cancel': () => { app.ui.resetDlg = ''; render(); },
  'reset-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.resetDlg = ''; render(); } },
  'reset-confirm': ({ d }) => {
    const theme = app.theme;
    const picked = [...(app.ui.resetPick ?? [])];
    const count = resetPlan(app.data, d.value, theme).changes.length + picked.length;
    app.ui.resetDlg = '';
    if (!count) { render(); toast('沒有勾選要清掉的內容'); return; }
    const undo = applyUndoable((data) => applyReset(data, d.value, picked), () => setTheme(theme));
    undo.label = `已還原「${SETTINGS_TABS.find(([k]) => k === d.value)[1]}」頁 ${count} 項`;
    undo.undoText = '復原';
    if (d.value === 'remind') setTheme('system');
    render();
  },
  'attcode-add': () => {
    const code = document.getElementById('new-attcode')?.value.trim();
    const type = document.getElementById('new-atttype')?.value;
    if (!code) { toast('請先填代碼'); return; }
    const clash = ruleConflict(app.data, { kind: 'code', scope: { file: 'attendance' }, match: code, to: type });
    if (clash) { toast(clash); return; }
    change((data) => { saveRule(data, { kind: 'code', scope: { file: 'attendance' }, match: code, to: type }); });
    toast(`已加入：${code}`);
  },
  'rule-log': () => { app.ui.rulesDlg = { kind: 'log' }; render(); },
  'rule-dlg-close': () => { app.ui.rulesDlg = null; render(); },
  'rule-ask': ({ d }) => {
    if (d.act === 'edit') { app.ui.rulesDlg = { kind: 'edit', id: d.id }; render(); return; }
    const act = d.act === 'edit-preview' ? 'edit' : d.act;
    const to = act === 'edit' ? document.getElementById('rule-to').value.trim() : undefined;
    try { app.ui.rulesDlg = { kind: 'confirm', id: d.id, act, to, impact: ruleImpact(app.data, d.id, act, to) }; render(); }
    catch (err) { problem(err.message); }
  },
  'rule-apply': () => { const dlg = app.ui.rulesDlg; app.ui.rulesDlg = null; change((data) => { applyRuleChange(data, dlg); }); },
  'rules-export': () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportRules(app.data), null, 2)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `0學分-修正規則-${todayIso()}.json` });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  'attcode-del': ({ d }) => { change((data) => { removeRule(data, rulesOf(data).find((r) => r.kind === 'code' && !r.scope.classKey && r.match === d.code)?.id); }); },
  'settings-reset': () => { if (!armed('settings-reset')) return; change((data) => { data.settings.modeRules = { broad: [...DEFAULT_MODE_RULES.broad], loose: [] }; }); },
  'marktype-add': () => {
    const name = val('new-marktype').trim();
    if (!name) return;
    const key = `custom_${Date.now().toString(36)}`;
    change((data) => { data.settings.markTypes = { ...data.settings.markTypes, [key]: name }; });
    toast(`已新增「${name}」，預設算節數；不要算的話在上面的表選「不算節數」`);
  },
  'marktype-del': ({ d }) => {
    if (!armed(`marktype-del:${d.type}`)) return; change((data) => {
      const { [d.type]: _, ...rest } = data.settings.markTypes; data.settings.markTypes = rest;
      for (const m of ['broad', 'loose']) data.settings.modeRules[m] = data.settings.modeRules[m].filter((k) => k !== d.type);
    });
  },
  // 一類二選一：data-value '1'＝算節數、''＝不算節數（列在 modeRules 裡）
  'rule': ({ d }) => { setRules(d.mode, [d.type], !d.value); },
  'rule-all': ({ d }) => { setRules('broad', Object.keys(allMarkTypes(app.data)), !d.value); },
  'rules-default': () => {
    change((data) => {
      data.settings.modeRules = structuredClone(emptyData().settings.modeRules);
      if (data.settings.calRules) delete data.settings.calRules.activity;
      syncCalendar(data);
    }); toast('「不上課的類別」已還原預設值');
  },
};

/** 「開學典禮」「學生活動」設為不算節數和判讀規則衝突：以選擇為準，關掉「學校活動一律照常上課」 */
function setRules(mode, keys, off) {
  const now = modeRulesOf(app.data)[mode];
  if (keys.every((k) => now.includes(k) === off)) return;   // 本來就是這樣：不留紀錄
  const overrides = off && keys.some((k) => ['opening', 'activity'].includes(k)) && calRulesOf(app.data.settings).activity;
  change((data) => {
    const list = new Set(overrides ? modeRulesOf(data)[mode] : data.settings.modeRules[mode]);
    for (const k of keys) if (off) list.add(k); else list.delete(k);
    data.settings.modeRules = { ...data.settings.modeRules, [mode]: [...list] };
    if (overrides) { data.settings.calRules = { ...(data.settings.calRules ?? {}), activity: false }; syncCalendar(data); }
  });
  if (overrides) toast('以你的選擇為準：已關閉判讀規則「學校活動一律照常上課」');
}

export const settingsChange = {
  'set': ({ t, d }) => { change((data) => { data.settings[d.key] = t.value; }); },
  'set-check': ({ t, d }) => { change((data) => { data.settings[d.key] = t.checked; }); },
  'counted-period': ({ t, d, a }) => {
    change((data) => {
      // 第 15 項：計入節次；和預設（第 1～7 節）相同時存 null
      const on = new Set(countedPeriodsOf(data.settings));
      if (t.checked) on.add(Number(d.p)); else on.delete(Number(d.p));
      const list = [...on].sort((a, b) => a - b);
      data.settings.countedPeriods = list.length && JSON.stringify(list) !== JSON.stringify([...DEFAULT_COUNTED_PERIODS]) ? list : null;
    });
  },
  'credit-kw': ({ t }) => { change((data) => { setCreditKeywords(data.settings, t.value); }); },
  'sem-credit': ({ t, d }) => { change((data) => { setSemesterCredits(data.settings, d.key, t.value); }); },
  'delivery-markers': ({ t }) => {
    change((data) => {
      const list = parseKeywords(t.value);
      data.settings.deliveryMarkers = list.join() === DELIVERY_MARKERS.join() ? null : list;
    });
  },
  'warning-note': ({ t }) => { change((data) => { data.settings.warningNote = cleanSchoolNote(t.value); }); },
  'reset-pick': ({ t, d }) => { const rest = (app.ui.resetPick ?? []).filter((x) => x !== d.id); app.ui.resetPick = t.checked ? [...rest, d.id] : rest; },
  'set-num': ({ t, d }) => { change((data) => { data.settings[d.key] = numberSetting(d.key, t.value); }); },
  'am-last': ({ t }) => { change((data) => { data.settings.amLast = Number(t.value); }); },
  'near': ({ t }) => {
    const [n, den] = t.value.split('/').map(Number); change((data) => { data.settings.near = { numerator: n, denominator: den }; }); toast(`「預警」改成 ${n}/${den}，「提醒」跟著調成 ${n}/${den + 1}`);
  },
  'final-wait': ({ t, d }) => {
    change((data) => { const w = { ...waitOf(data.settings) }; if (d.key === 'n') w.n = Math.min(366, Math.max(0, Math.round(Number(t.value) || 0))); else w.unit = t.value; data.settings.finalWait = w; });
  },
  'operator': ({ t }) => { change((data) => { data.operator = t.value.trim(); }); },
  'rules-file': async ({ t }) => {
    const f = t.files?.[0];
    t.value = '';
    if (!f) return;
    try {
      let file;
      try { file = JSON.parse(await f.text()); } catch { file = null; }
      const draft = structuredClone(app.data);
      const result = importRules(draft, file);
      app.ui.rulesDlg = { kind: 'imported', result };
      change((data) => { data.rules = draft.rules; data.rulesLog = draft.rulesLog; });
    } catch (err) { problem(err.message); }
  },
  'wipe-files': ({ t }) => { app.ui.wipeFiles = t.checked; render(); },
  'wipe-manual': ({ t }) => { if (app.ui.wipe) app.ui.wipe.manual = t.checked; render(); },
};
