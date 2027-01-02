// 第 2 步 課表：全校每日正式課表（含調課、行事曆標記，可直接標示）、課表版本（可修改）。
// 調課紀錄在第 4 步（moves.js），行事曆標記清單在第 3 步（calendar.js）。
import { daySlots } from '../../src/index.js';
import { sourceLabels } from '../tt-versions.js';
import { html, raw, fmtDate, periodLabel, wdName, icon, todayIso, editBadge, officialOf } from '../ui.js';
import { wipeButton, wipeUndoNote } from './wipe.js';
import { allMarkTypes, addDays, mondayOf, schoolClassOf, unreadVersions } from '../model.js';
import { scopeTag, scopeLabel, classPicker } from './scope.js';
import { allRecords, countNote } from '../records.js';
import { homeroomTag } from '../homeroom.js';
import { moveNote } from './movenote.js';
import { seatName } from './overview.js';
import { noteStack, stepHead, choiceCards, fileButton } from './shell.js';
import { versionsByDate, versionNo, creditStats, creditCheck } from '../credits.js';
import { compareClassName } from '../dashboard.js';
import { creditStatsCard } from './creditstats.js';
import { peerCard } from './reminders.js';
import { versionsCard } from './tt-versions.js';

const PERIODS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const counted = (p) => p >= 1 && p <= 7;
const MARK_CLASS = (t) => (['holiday', 'typhoon', 'exam', 'mock', 'activity'].includes(t) ? t : 'custom');

export function dayMarksOn(cls, date) {
  return cls.dayMarks.filter((m) => m.type !== 'makeup' && m.date <= date && date <= (m.endDate ?? m.date));
}
export function periodMarksOn(cls, date, period) {
  return cls.periodMarks.filter((m) => m.date === date && m.periods.map(Number).includes(Number(period)));
}

export function timetableView(app, cls, result, scoped = {}) {
  const desc = '看任一週套用調課與行事曆後的實際課表。';   // #301：一句一行
  const schoolN = Object.values(app.data.school?.classes ?? {}).filter((x) => x.timetableVersions?.length).length;
  const anySchool = schoolN > 0;
  // 第 1、8 項：頁首選全校時列出各班，點一班就切過去看那一班的課表
  if (scoped.cross && anySchool) {
    const all = app.data.classes.filter((c) => schoolClassOf(app.data, c)).sort((a, b) => compareClassName(a.name, b.name));
    const on = all.filter((c) => c.scope !== 'none');
    return html`<div class="page">${stepHead('timetable', html`課表 ${scopeTag(scopeLabel(app, cls, scoped))}`, `${schoolN} 班有課表${on.length === schoolN ? '' : `，${on.length} 班是檢核對象`}。點一班看實際課表與版本。`, fileButton('tt', '新增班級課表…', '.docx', true), [], wipeButton(app, 'timetable'))}${wipeUndoNote(app, 'timetable')}
      ${versionsCard(app)}
      ${ttCards(app, all)}
    </div>`;
  }
  // 課表已匯入但還沒選任何班：不能再顯示「匯入」空白頁，看起來像沒匯進去
  if (!cls && anySchool) {
    return html`<div class="page">${stepHead('timetable', '課表', `全校課表已匯入 ${schoolN} 班。`, fileButton('tt', '新增班級課表…', '.docx', true), [], wipeButton(app, 'timetable'))}${wipeUndoNote(app, 'timetable')}
      <div class="card empty-state">要看某一班的課表，從上方「目前查看」選單挑；有學生名冊的班都會自動檢核。<div class="actions"><a class="btn primary" href="#/classes">到第 1 步匯入名冊</a></div></div>
    </div>`;
  }
  if (!cls || (!cls.timetableVersions.length && !anySchool)) {
    return html`<div class="page">${stepHead('timetable', '建立課表', '匯入全校課表，系統才知道每科哪天上哪一節。', '', [], wipeButton(app, 'timetable'))}${wipeUndoNote(app, 'timetable')}
      ${choiceCards(
        { title: '匯入全校課表', desc: '課表的 Word 檔（.docx）、文字型 PDF 或壓縮檔（.zip），一班一張表。整份讀入，建立全校每天的正式課表；有學生名冊的班都會自動檢核。', action: fileButton('tt', '匯入課表檔…', '.docx', true) },
        { title: '手動建立空白課表', desc: cls ? `為「${cls.name}」建立一份空白課表，再逐格填科目與教師。` : '先到第 1 步新增班級，再回來手動建立課表。', action: cls ? html`<button class="btn" data-action="ver-add">建立空白課表</button>` : html`<a class="btn" href="#/classes">到第 1 步新增班級</a>` },
      )}
    </div>`;
  }
  const tab = cls.timetableVersions.length ? app.ui.ttTab : 'versions';
  const tabs = [['actual', '實際課表（含調課）'], ['versions', `課表版本（共 ${cls.timetableVersions.length} 版本）`]];
  return html`<div class="page">
    ${stepHead('timetable', html`課表 ${scopeTag(`${cls.name}${homeroomTag(app.data, cls)}`)}`, html`${cls.name}・${desc}`, fileButton('tt', anySchool ? '新增班級課表…' : '匯入課表檔…', '.docx', true), [], wipeButton(app, 'timetable'))}${wipeUndoNote(app, 'timetable')}
    ${noteStack(cls.timetableVersions.length ? '' : html`<div class="note warn">! 全校課表裡沒有「${cls.name}」。檢查班級名稱是否和課表檔一致，或在「課表版本」手動建立。</div>`, moveNote(app, cls))}
    <div class="tabs-row">
      <div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button role="tab" aria-selected="${tab === k}" data-action="ui" data-key="ttTab" data-value="${k}">${l}</button>`)}</div>
      <button class="btn sm no-print" data-action="tt-undo" ${canUndo(app, cls) ? '' : 'disabled'} title="課表頁的修改可以一步一步還原（Ctrl+Z）">${icon('undo', 16)} 還原上一步</button>
    </div>
    ${tab === 'versions' ? versions(app, cls) : actual(app, cls, result)}
    ${cls.timetableVersions.length ? creditStatsCard(app, cls, shownVersion(app, cls, result, tab)) : ''}
    ${cls.timetableVersions.length ? peerCard(app, cls) : ''}
  </div>`;
}

/** 設計稿 P04：每班一張卡，寫學分合計是否相符、有幾個版本 */
function ttCards(app, list) {
  const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
  return html`<div class="tt-cards">${list.map((c) => {
    const vs = versionsByDate(schoolClassOf(app.data, c)?.timetableVersions ?? []);
    const chk = vs.length ? creditCheck(creditStats(app.data, c)) : null;
    const tag = !vs.length ? html`<span class="pill warn">! 沒有課表</span>`
      : chk.state === 'ok' ? html`<span class="pill ok">✓ ${creditStats(app.data, c).total} 學分</span>`
        : chk.state === 'nograde' ? html`<span class="pill info">${creditStats(app.data, c).total} 學分</span>`
          : html`<span class="pill ${chk.state === 'unfilled' ? 'warn' : 'danger'}">${chk.text.split('，')[0]}</span>`;
    const latest = vs.length > 1 ? `・最新 ${md(vs.at(-1).startDate)} 起` : '';
    return html`<button type="button" class="card tt-card" data-action="pick-class" data-id="${c.id}">
      <span class="tt-card-head"><b>${c.name}</b>${tag}</span>
      <span class="small muted">${vs.length ? `${vs.length} 個版本${latest}` : '課表裡找不到這一班'}</span>
      <span class="small link-like">看課表 ›</span></button>`;
  })}</div>`;
}

const canUndo = (app, cls) => !!app.ttUndo?.some((x) => x.data === app.data && x.classId === cls.id);

/** 檢核看哪一版：版本分頁看正在查看的版本，實際課表看畫面那一週用的版本 */
function shownVersion(app, cls, result, tab) {
  const vs = cls.timetableVersions;
  if (tab === 'versions') return vs.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(vs)[0];
  const date = app.ui.ttDate || clampDate(app, todayIso());
  return vs.find((x) => x.startDate <= date && date <= x.endDate) ?? versionsByDate(vs).at(-1);
}

function toolBar(app) {
  const types = allMarkTypes(app.data);
  const t = app.ui.ttTool;
  const doing = t ? (t === 'clear' ? '清除標示' : types[t]) : '';
  return html`${doing ? html`<div class="note warn marking-note" role="status"><span>● 正在標示：<b>${doing}</b>。點格子就改課表，點錯按「還原上一步」。</span><button type="button" class="btn sm primary" data-action="ui" data-key="ttTool" data-value="">完成</button></div>` : ''}<details class="tools-fold no-print" ${t ? raw('open') : ''}><summary class="btn sm">標示工具 ▾</summary><div class="tools" role="toolbar" aria-label="標示工具">
    <span class="small">標示工具：選一種，再點格子（點星期＝整天）</span>
    ${Object.entries(types).map(([k, l]) => html`<button class="btn sm" aria-pressed="${t === k}" data-action="ui" data-key="ttTool" data-value="${t === k ? '' : k}">${t === k ? '✓ ' : ''}${l}</button>`)}
    <button class="btn sm" aria-pressed="${t === 'clear'}" data-action="ui" data-key="ttTool" data-value="${t === 'clear' ? '' : 'clear'}">${t === 'clear' ? '✓ ' : ''}清除標示</button>
    ${t && t !== 'clear' ? html`<label class="check small">名稱<input class="w160 h36" type="text" value="${app.ui.ttLabel}" placeholder="${types[t]}" data-action="ui-input" data-key="ttLabel"></label>` : ''}
  </div></details>`;
}

function actual(app, cls, result) {
  if (!result?.schedule) return html`<div class="card empty-state">還不能排出實際課表：需要學期日期。<a class="btn" href="#/calendar">到第 3 步設定學期</a></div>`;
  const sch = result.schedule;
  const date = app.ui.ttDate || clampDate(app, todayIso());
  const monday = mondayOf(date);
  const days = [1, 2, 3, 4, 5].map((wd) => addDays(monday, wd - 1));
  const today = todayIso();
  const week = sch.info.get(days.find((d) => sch.info.get(d)?.week) ?? '')?.week;
  const versionIds = new Set(days.map((d) => sch.info.get(d)?.versionId).filter(Boolean));
  const vLabels = versionsByDate(cls.timetableVersions).filter((v) => versionIds.has(v.id)).map((v) => `版本 ${versionNo(cls.timetableVersions, v.id)}（${fmtDate(v.startDate, false)}～${fmtDate(v.endDate, false)}）`);
  const sel = app.ui.ttSel; // "date#period"
  const absAt = new Map();
  for (const st of result.students) for (const a of allRecords(st)) {
    const k = `${a.date}#${a.period}`;
    if (!absAt.has(k)) absAt.set(k, []);
    absAt.get(k).push({ name: seatName(st.student), type: a.typeLabel, counted: a.status === 'counted' && !!a.counted?.[officialOf(app.data)] });
  }

  const header = days.map((d) => {
    const info = sch.info.get(d);
    const dm = dayMarksOn(cls, d);
    const cls2 = [d === date && !app.ui.ttTool ? 'sel' : '', dm[0] ? MARK_CLASS(dm[0].type) : '', d === today ? 'today' : ''].join(' ');
    const note = dm.length ? dm.map((m) => m.label).join('、') : !info?.schoolDay ? '非上課日' : d === today ? '今天' : '';
    return html`<button class="dh ${cls2}" data-action="tt-day" data-date="${d}"><span class="dn">${fmtDate(d, false)}</span><span class="small">${wdName(info?.weekday ?? 0)}</span><span class="small">${note}</span></button>`;
  });

  const cells = (p) => days.map((d) => {
    const actualSlot = daySlots(sch, d).find((s) => String(s.period) === String(p));
    const baseSlot = sch.baseDay ? sch.baseDay(d).get(String(p)) : null;
    const dm = dayMarksOn(cls, d);
    const pm = periodMarksOn(cls, d, p);
    const mark = pm[0] ? { type: pm[0].kind, label: pm[0].label } : dm[0] && counted(p) ? { type: dm[0].type, label: dm[0].label } : null;
    const k = `${d}#${p}`;
    const classes = ['cell'];
    let subj = actualSlot?.subject ?? '', teacher = actualSlot?.teacher ?? '';
    const tags = [];
    if (!counted(p)) classes.push('nc');
    if (actualSlot?.origin === 'move') {
      classes.push('in');
      tags.push(html`<span class="tag in">⇄ 調來<span class="m-long">・原本 ${fmtDate(actualSlot.move.fromDate)} ${actualSlot.move.fromPeriod}</span></span>`);
    } else if (!actualSlot && baseSlot) {
      classes.push('out'); subj = baseSlot.subject; teacher = baseSlot.teacher;
      const mv = result.moveLog.find((m) => m.status === 'applied' && m.from.date === d && String(m.from.period) === String(p));
      tags.push(html`<span class="tag nc">已調走${mv ? html`<span class="m-long">・改到 ${fmtDate(mv.to.date)} ${mv.to.period}</span>` : ''}</span>`);
    }
    if (actualSlot?.parity) tags.push(html`<span class="tag alt">${actualSlot.parity === 'odd' ? '單週' : '雙週'}</span>`);
    if (actualSlot?.displaced?.length) tags.push(html`<span class="tag conflict">✕ 同節多課</span>`);
    if (mark) { classes.push(`m-${MARK_CLASS(mark.type)}`); tags.push(html`<span class="tag ${MARK_CLASS(mark.type)}">${mark.label}</span>`); }
    if (actualSlot && result.nonCreditSubjects?.includes(actualSlot.subject) && counted(p)) tags.push(html`<span class="tag nc"><span class="m-long">無學分・</span>不計</span>`);
    const n = absAt.get(k)?.length;
    if (n) tags.push(html`<span class="tag nc">缺席 ${n} 人</span>`);
    if (!subj) classes.push('empty');
    if (sel === k) classes.push('sel');
    return html`<button class="${classes.join(' ')}" data-action="tt-cell" data-date="${d}" data-period="${p}" aria-label="${fmtDate(d)} ${periodLabel(p)} ${subj || '空堂'}"><span class="s">${subj || '—'}</span>${teacher ? html`<span class="tch">${teacher}</span>` : ''}${tags}</button>`;
  });

  const rows = PERIODS.filter((p) => counted(p) || days.some((d) => daySlots(sch, d).some((s) => String(s.period) === String(p))));
  return html`<div class="cols">
    <section class="card main">
      <div class="toolbar">
        <button class="btn" aria-label="上一週" data-action="tt-week" data-step="-7">${icon('left')}</button>
        <h2>${week ? `第 ${week} 週　` : ''}${fmtDate(days[0])}～${fmtDate(days[4])}</h2>
        <button class="btn" aria-label="下一週" data-action="tt-week" data-step="7">${icon('right')}</button>
        <label class="check no-print">跳到日期<input type="date" value="${date}" data-action="ui-input" data-key="ttDate"></label>
        ${vLabels.length ? html`<span class="pill info">課表${vLabels.join('、')}</span>` : ''}
        ${toolBar(app)}
      </div>
      <div class="scroll"><div class="tt ${app.ui.ttTool ? 'marking' : ''}">
        <div class="ph"></div>${header}
        ${rows.map((p) => html`<div class="ph ${counted(p) ? '' : 'nc'}"><span class="strong m-long">${periodLabel(p)}</span><span class="strong m-short">${p}</span>${counted(p) ? '' : html`<span class="small m-long">不計入</span>`}</div>${cells(p)}`)}
      </div></div>
      <div class="legend-row small">
        <span><b class="t-swap">⇄ 調來</b>：實線框</span><span><s>已調走</s>：劃掉</span>
        <span class="key key-holiday">放假</span><span class="key key-exam">考試／模擬考</span><span class="key key-event">學校活動</span>
        <span class="t-alt">單週／雙週</span><span class="muted">灰底節次不計入（第 0 節、課後）</span>
      </div>
    </section>
    ${sel ? html`<div class="drawer-back no-print" data-action="ui" data-key="ttSel" data-value=""></div>
    <aside class="drawer tt-cell-drawer no-print" role="dialog" aria-modal="true" aria-label="這一節"><div class="row"><span class="spacer"></span><button type="button" class="btn sm" data-action="ui" data-key="ttSel" data-value="">✕ 關閉</button></div>${cellPanel(app, cls, result, sel, absAt)}</aside>` : ''}
  </div>`;
}

function cellPanel(app, cls, result, sel, absAt) {
  const [date, pRaw] = sel.split('#');
  const p = Number(pRaw);
  const sch = result.schedule;
  const a = daySlots(sch, date).find((s) => String(s.period) === String(p));
  const b = sch.baseDay ? sch.baseDay(date).get(String(p)) : null;
  const dm = dayMarksOn(cls, date);
  const pm = periodMarksOn(cls, date, p);
  const abs = absAt.get(sel) ?? [];
  const wd = new Date(date + 'T00:00:00').getDay();
  return html`<h2>${fmtDate(date)} ${periodLabel(p)}</h2>
    ${a?.origin === 'move' ? html`<div class="note ok">⇄ 調來上課：${a.subject}（${a.teacher ?? ''}）<br>原本在 ${fmtDate(a.move.fromDate)} ${periodLabel(a.move.fromPeriod)}</div>` : ''}
    <div class="small">原課表這節：${b ? `${b.subject}（${b.teacher ?? ''}）` : '空堂'}${b && (!a || a.origin === 'move') ? ' → 已調走' : ''}</div>
    <div class="small">實際上課：${a ? `${a.subject}（${a.teacher ?? ''}）` : '無'}</div>
    ${a?.displaced?.length ? html`<div class="note danger">✕ 同節多課：另有 ${a.displaced.map((x) => x.subject).join('、')}，暫以 ${a.subject} 計算，請確認調課單</div>` : ''}
    <div class="small">標記：${[...dm.map((m) => `整天：${m.label}`), ...pm.map((m) => `本節：${m.label}`)].join('、') || '一般上課'}</div>
    ${pm.length ? html`<button class="btn sm" data-action="tt-unmark" data-date="${date}" data-period="${p}">移除本節標記</button>` : ''}
    <div class="small">這節的缺曠：${abs.length ? html`${countNote(abs.length, abs.filter((x) => x.counted).length)}<br>${abs.map((x, i) => html`${i ? '、' : ''}<span class="${x.counted ? 'strong' : 'muted'}">${x.name} ${x.type}</span>`)}` : '無'}</div>
    <hr class="rule">
    <button class="btn sm" data-action="tt-edit-base" data-date="${date}" data-wd="${wd}" data-period="${p}">到課表版本修改這一格</button>
    <a class="btn sm" href="#/moves">新增或修改調課</a>`;
}

function clampDate(app, d) {
  const { startDate, endDate } = app.data.semester;
  if (startDate && d < startDate) return startDate;
  if (endDate && d > endDate) return endDate;
  return d;
}

/** 這一版匯入時沒讀對的地方（#269）：暫停中的給「確認無誤」，按過的可取回 */
function readIssueNote(app, cls, v, held) {
  const list = v.readIssues ?? [];
  if (!list.length) return '';
  const pending = held.has(v.id);
  const log = (app.data.pendingDone ?? []).find((x) => x.kind === 'tt-issues' && x.ids.includes(v.id));
  return html`<div class="note ${pending ? 'warn' : 'info'} read-issues">
    <b>${pending ? '!' : '●'} 匯入時有 ${list.length} 處沒有讀對${pending ? '，這班暫停判定' : v.readIssuesOk ? '，已確認無誤' : '，都不在計入的節次，不影響判定'}</b>
    <ul class="small">${list.map((i) => html`<li>${i.message}</li>`)}</ul>
    ${pending ? html`<p class="small">對照原課表核對下面的格子（漏掉的點格子補上），再按「確認無誤」；或改好原始檔後重新匯入、取代這一版。</p>
    <div class="actions no-print"><button class="btn sm primary" data-action="tt-issues-ok" data-ck="${cls.classKey}" data-id="${v.id}">確認無誤</button></div>`
    : v.readIssuesOk && log ? html`<div class="actions no-print"><button class="btn sm" data-action="pend-restore" data-id="${log.id}">取回</button></div>` : ''}
  </div>`;
}

// ---- 課表版本 ----
function versions(app, cls) {
  const sourceLabel = sourceLabels(app.data);
  const held = new Set(unreadVersions(app.data, cls).map((x) => x.id));
  const vs = cls.timetableVersions;
  const v = vs.find((x) => x.id === app.ui.ttVersion) ?? versionsByDate(vs)[0];
  const no = v ? versionNo(vs, v.id) : 0;
  const sel = app.ui.ttVCell; // "wd#p"
  const cellOf = (wd, p) => v?.cells?.[wd]?.[p];
  const show = (c) => {
    if (!c) return html`<span class="s">—</span>`;
    if (c.odd || c.even) return html`<span class="s">${c.even?.subject ?? '—'}／${c.odd?.subject ?? '—'}</span><span class="tch">${c.even?.teacher ?? ''}／${c.odd?.teacher ?? ''}</span><span class="tag alt">雙週／單週</span>`;
    return html`<span class="s">${c.subject}</span><span class="tch">${c.teacher ?? ''}</span>`;
  };
  const [swd, sp] = (sel ?? '').split('#').map(Number);
  const sc = sel ? cellOf(swd, sp) : null;
  const parity = !!(sc?.odd || sc?.even);
  return html`<div class="cols">
    <section class="card main">
      <div class="card-head"><h2>課表版本（共 ${vs.length} 版本）</h2><button class="btn sm" data-action="ver-add">＋ 新增版本（複製目前這版）</button></div>
      ${vs.length ? html`<p class="small muted">版本依生效（發布）日期編號：版本 1 是原始課表，每發布一次更新多一版。</p>
      <div class="scroll"><table class="t stack ver-list">
        <thead><tr><th>版本</th><th>適用期間</th><th>來源</th><th class="no-print">操作</th></tr></thead>
        <tbody>${versionsByDate(vs).map((x, i) => html`<tr class="pick ${x.id === v?.id ? 'sub' : ''}" data-action="ui" data-key="ttVersion" data-value="${x.id}" tabindex="0" aria-current="${x.id === v?.id ? 'true' : 'false'}" title="點一下查看版本 ${i + 1}">
          <td class="td-head nw">版本 ${i + 1}${x.id === v?.id ? html` <span class="tag no-print">查看中</span>` : ''}${held.has(x.id) ? html` <span class="pill warn">! 讀取錯誤</span>` : ''}</td>
          <td class="nw" data-label="適用期間">${fmtDate(x.startDate, false)}～${fmtDate(x.endDate, false)}</td>
          <td class="l ver-src" data-label="來源">${x.resumes ? '補充課表到期自動接回' : sourceLabel(x) || '手動建立'}</td>
          <td class="td-end ver-del no-print">${x.resumes ? '' : html`<button class="btn sm row-del ${app.ui.armed === `ver-del:${x.id}` ? 'confirm' : ''}" data-action="ver-del" data-id="${x.id}" aria-label="刪除版本 ${i + 1}">${icon('trash', 16)}${app.ui.armed === `ver-del:${x.id}` ? '確定刪除？' : '刪除'}</button>`}</td></tr>`)}</tbody>
      </table></div>` : ''}
      ${v ? html`
      ${readIssueNote(app, cls, v, held)}
      <div class="toolbar">
        <label class="field">名稱<input type="text" value="${v.label}" data-action="ver-field" data-id="${v.id}" data-key="label"></label>
        <label class="field">開始<input type="date" value="${v.startDate}" data-action="ver-field" data-id="${v.id}" data-key="startDate"></label>
        <label class="field">結束<input type="date" value="${v.endDate}" data-action="ver-field" data-id="${v.id}" data-key="endDate"></label>
      </div>
      <div class="scroll"><div class="tt">
        <div class="ph"></div>${[1, 2, 3, 4, 5].map((wd) => html`<div class="items-center ph">${wdName(wd)}</div>`)}
        ${PERIODS.map((p) => html`<div class="ph ${counted(p) ? '' : 'nc'}"><span class="strong m-long">${periodLabel(p)}</span><span class="strong m-short">${p}</span></div>
          ${[1, 2, 3, 4, 5].map((wd) => html`<button class="cell editable ${counted(p) ? '' : 'nc'} ${sel === `${wd}#${p}` ? 'sel' : ''}" data-action="ui" data-key="ttVCell" data-value="${wd}#${p}" title="點一下修改${wdName(wd)}${periodLabel(p)}的科目與老師">${editBadge()}${show(cellOf(wd, p))}</button>`)}`)}
      </div></div>` : html`<div class="empty-state">這班還沒有課表。${fileButton('tt', Object.values(app.data.school?.classes ?? {}).some((x) => x.timetableVersions?.length) ? '新增班級課表…' : '匯入課表檔…', '.docx', true)}<button class="btn" data-action="ver-add">手動建立空白課表</button></div>`}
    </section>
    <aside class="card side">
      ${sel && v ? html`<h2>${wdName(swd)} ${periodLabel(sp)}</h2>
        <label class="check"><input type="checkbox" data-action="ver-parity" ${parity ? 'checked' : ''}> 單雙週不同</label>
        ${parity ? html`
          <div class="small strong">單週</div>
          <label class="field">科目<input type="text" id="vc-odd-s" value="${sc?.odd?.subject ?? ''}"></label>
          <label class="field">教師<input type="text" id="vc-odd-t" value="${sc?.odd?.teacher ?? ''}"></label>
          <div class="small strong">雙週</div>
          <label class="field">科目<input type="text" id="vc-even-s" value="${sc?.even?.subject ?? ''}"></label>
          <label class="field">教師<input type="text" id="vc-even-t" value="${sc?.even?.teacher ?? ''}"></label>`
        : html`<label class="field">科目<input type="text" id="vc-s" value="${sc?.subject ?? ''}"></label>
          <label class="field">教師<input type="text" id="vc-t" value="${sc?.teacher ?? ''}"></label>`}
        <div class="actions"><button class="btn primary" data-action="ver-cell-save" data-parity="${parity}">儲存這一格</button><button class="btn danger" data-action="ver-cell-clear">${app.ui.armed === `cell-clear:${app.ui.ttVCell}` ? '確定清空？' : '清空'}</button></div>
        <p class="small muted">修改只影響版本 ${no}（${fmtDate(v.startDate, false)}～${fmtDate(v.endDate, false)}）。</p>`
      : html`<h2>修改課表</h2><p class="muted">點左邊的格子修改科目與教師。學期中換課表時，新增一個版本並設定起訖日期。</p>`}
    </aside>
  </div>`;
}
