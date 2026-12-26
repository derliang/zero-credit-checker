// 第 2 步 課表：全校每日正式課表（含調課、行事曆標記，可直接標示）、課表版本（可修改）。
// 調課紀錄在第 4 步（moves.js），行事曆標記清單在第 3 步（calendar.js）。
import { daySlots } from '../../src/index.js';
import { html, fmtDate, periodLabel, wdName, icon, todayIso } from '../ui.js';
import { allMarkTypes, addDays, mondayOf } from '../model.js';
import { moveNote } from './movenote.js';
import { stepHead, choiceCards, fileButton } from './shell.js';
import { versionsByDate, versionNo } from '../credits.js';
import { creditStatsCard } from './creditstats.js';

const PERIODS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const counted = (p) => p >= 1 && p <= 7;
const MARK_CLASS = (t) => (['holiday', 'typhoon', 'exam', 'mock', 'activity'].includes(t) ? t : 'custom');

export function dayMarksOn(cls, date) {
  return cls.dayMarks.filter((m) => m.type !== 'makeup' && m.date <= date && date <= (m.endDate ?? m.date));
}
export function periodMarksOn(cls, date, period) {
  return cls.periodMarks.filter((m) => m.date === date && m.periods.map(Number).includes(Number(period)));
}

export function timetableView(app, cls, result) {
  const desc = '課表與調課全校共用一份。看任一週套用調課與行事曆後的實際課表；選一種標示工具後點格子或星期，就能標示放假、考試、活動停課。';
  const schoolN = Object.values(app.data.school?.classes ?? {}).filter((x) => x.timetableVersions?.length).length;
  const anySchool = schoolN > 0;
  // 課表已匯入但還沒選任何班：不能再顯示「匯入」空白頁，看起來像沒匯進去
  if (!cls && anySchool) {
    return html`<div class="page">${stepHead('timetable', '課表', `全校課表已匯入 ${schoolN} 班。`, fileButton('tt', '新增班級課表…', '.docx'))}
      <div class="card empty-state">要看某一班的課表，從上方「目前班級」選單挑；要檢核哪些班，到第 1 步勾選。<div class="actions"><a class="btn primary" href="#/classes">到第 1 步挑要檢核的班</a></div></div>
    </div>`;
  }
  if (!cls || (!cls.timetableVersions.length && !anySchool)) {
    return html`<div class="page">${stepHead('timetable', '建立課表', '有了課表，系統才知道每一科一週上幾節、哪天上哪一節。')}
      ${choiceCards(
        { title: '匯入全校課表', desc: '課表的 Word 檔（.docx）或文字型 PDF，一班一張表。整份讀入，建立全校每天的正式課表，再勾選要檢核的班級。', action: fileButton('tt', '匯入課表檔…', '.docx', true) },
        { title: '手動建立空白課表', desc: cls ? `為「${cls.name}」建立一份空白課表，再逐格填科目與教師。` : '先到第 1 步新增班級，再回來手動建立課表。', action: cls ? html`<button class="btn" data-action="ver-add">建立空白課表</button>` : html`<a class="btn" href="#/classes">到第 1 步新增班級</a>` },
      )}
    </div>`;
  }
  const tab = cls.timetableVersions.length ? app.ui.ttTab : 'versions';
  const tabs = [['actual', '實際課表（含調課）'], ['versions', `課表版本（共 ${cls.timetableVersions.length} 版本）`]];
  return html`<div class="page">
    ${stepHead('timetable', '課表', html`${cls.name}${cls.scope === 'none' ? '（不檢核，只看課表）' : ''}・${desc}`, fileButton('tt', anySchool ? '新增班級課表…' : '匯入課表檔…', '.docx'))}
    ${cls.timetableVersions.length ? '' : html`<div class="note warn">! 全校課表裡沒有「${cls.name}」。檢查班級名稱是否和課表檔一致，或在「課表版本」手動建立。</div>`}
    ${moveNote(app, cls)}
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button role="tab" aria-selected="${tab === k}" data-action="ui" data-key="ttTab" data-value="${k}">${l}</button>`)}</div>
    <div class="toolbar no-print"><button class="btn sm" data-action="tt-undo" ${canUndo(app, cls) ? '' : 'disabled'}>${icon('undo', 16)} 還原上一步</button><span class="small muted">課表頁的修改可以一步一步還原（Ctrl+Z）</span></div>
    ${tab === 'versions' ? versions(app, cls) : actual(app, cls, result)}
    ${cls.timetableVersions.length ? creditStatsCard(app, cls, shownVersion(app, cls, result, tab)) : ''}
  </div>`;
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
  return html`<div class="tools" role="toolbar" aria-label="標示工具">
    <span class="small">標示工具：選一種，再點格子（點星期＝整天）</span>
    ${Object.entries(types).map(([k, l]) => html`<button class="btn sm" aria-pressed="${t === k}" data-action="ui" data-key="ttTool" data-value="${t === k ? '' : k}">${t === k ? '✓ ' : ''}${l}</button>`)}
    <button class="btn sm" aria-pressed="${t === 'clear'}" data-action="ui" data-key="ttTool" data-value="${t === 'clear' ? '' : 'clear'}">${t === 'clear' ? '✓ ' : ''}清除標示</button>
    ${t && t !== 'clear' ? html`<label class="check small">名稱<input type="text" value="${app.ui.ttLabel}" placeholder="${types[t]}" data-action="ui-input" data-key="ttLabel" style="min-height:36px;width:160px"></label>` : ''}
  </div>`;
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
  for (const st of result.students) for (const a of st.absences) {
    const k = `${a.date}#${a.period}`;
    if (!absAt.has(k)) absAt.set(k, []);
    absAt.get(k).push({ name: st.student.name, type: a.typeLabel });
  }

  const header = days.map((d) => {
    const info = sch.info.get(d);
    const dm = dayMarksOn(cls, d);
    const cls2 = [d === date && !app.ui.ttTool ? 'sel' : '', dm[0] ? MARK_CLASS(dm[0].type) : '', d === today ? 'today' : ''].join(' ');
    const note = dm.length ? dm.map((m) => m.label).join('、') : !info?.schoolDay ? '非上課日' : d === today ? '今天' : '';
    return html`<button class="dh ${cls2}" data-action="tt-day" data-date="${d}"><span class="small">${wdName(info?.weekday ?? 0)}</span><span class="dn">${fmtDate(d, false)}</span><span class="small">${note}</span></button>`;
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
      </div>
      ${toolBar(app)}
      <div class="scroll"><div class="tt">
        <div class="ph"></div>${header}
        ${rows.map((p) => html`<div class="ph ${counted(p) ? '' : 'nc'}"><span class="strong m-long">${periodLabel(p)}</span><span class="strong m-short">${p}</span>${counted(p) ? '' : html`<span class="small m-long">不計入</span>`}</div>${cells(p)}`)}
      </div></div>
      <div class="small" style="display:flex;flex-wrap:wrap;gap:8px 20px;color:var(--ink-2)">
        <span><b style="color:var(--swap-text)">⇄ 調來</b>：實線框</span><span><s>已調走</s>：劃掉</span>
        <span style="background:var(--holiday-soft);padding:0 6px">放假</span><span style="background:var(--exam-soft);color:var(--exam-text);padding:0 6px">考試／模擬考</span><span style="background:var(--event-soft);color:var(--event-text);padding:0 6px">活動停課</span>
        <span style="color:var(--alt-text)">單週／雙週</span><span class="muted">灰底節次不計入（第 0 節、課後）</span>
      </div>
    </section>
    <aside class="card side">${sel ? cellPanel(app, cls, result, sel, absAt) : html`<h2>這一節</h2><p class="muted">點課表格子看詳細：原課表、調課、標記與當節缺席。</p>`}</aside>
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
    <div class="small">這節的缺席：${abs.length ? abs.map((x) => `${x.name} ${x.type}`).join('、') : '無'}</div>
    <hr style="border:0;border-top:1px solid var(--line);width:100%">
    <button class="btn sm" data-action="tt-edit-base" data-date="${date}" data-wd="${wd}" data-period="${p}">到課表版本修改這一格</button>
    <a class="btn sm" href="#/moves">新增或修改調課</a>`;
}

function clampDate(app, d) {
  const { startDate, endDate } = app.data.semester;
  if (startDate && d < startDate) return startDate;
  if (endDate && d > endDate) return endDate;
  return d;
}

// ---- 課表版本 ----
function versions(app, cls) {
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
        <thead><tr><th>版本</th><th>生效（發布）日期</th><th>適用期間</th><th>來源</th></tr></thead>
        <tbody>${versionsByDate(vs).map((x, i) => html`<tr class="pick ${x.id === v?.id ? 'sub' : ''}" data-action="ui" data-key="ttVersion" data-value="${x.id}" tabindex="0" aria-current="${x.id === v?.id ? 'true' : 'false'}" title="點一下查看版本 ${i + 1}">
          <td class="td-head nw">版本 ${i + 1}${x.id === v?.id ? html` <span class="tag no-print">查看中</span>` : ''}</td>
          <td class="nw" data-label="生效日期">${fmtDate(x.startDate)}</td>
          <td class="nw" data-label="適用期間">${fmtDate(x.startDate, false)}～${fmtDate(x.endDate, false)}</td>
          <td class="l" data-label="來源">${x.source || '手動建立'}</td></tr>`)}</tbody>
      </table></div>` : ''}
      ${v ? html`
      <div class="toolbar">
        <label class="field">名稱<input type="text" value="${v.label}" data-action="ver-field" data-id="${v.id}" data-key="label"></label>
        <label class="field">開始<input type="date" value="${v.startDate}" data-action="ver-field" data-id="${v.id}" data-key="startDate"></label>
        <label class="field">結束<input type="date" value="${v.endDate}" data-action="ver-field" data-id="${v.id}" data-key="endDate"></label>
        <button class="btn sm row-del ${app.ui.armed === `ver-del:${v.id}` ? 'confirm' : ''}" data-action="ver-del" data-id="${v.id}">${icon('trash', 16)}${app.ui.armed === `ver-del:${v.id}` ? '確定刪除？' : `刪除版本 ${no}`}</button>
      </div>
      <div class="scroll"><div class="tt">
        <div class="ph"></div>${[1, 2, 3, 4, 5].map((wd) => html`<div class="ph" style="align-items:center">${wdName(wd)}</div>`)}
        ${PERIODS.map((p) => html`<div class="ph ${counted(p) ? '' : 'nc'}"><span class="strong m-long">${periodLabel(p)}</span><span class="strong m-short">${p}</span></div>
          ${[1, 2, 3, 4, 5].map((wd) => html`<button class="cell ${counted(p) ? '' : 'nc'} ${sel === `${wd}#${p}` ? 'sel' : ''}" data-action="ui" data-key="ttVCell" data-value="${wd}#${p}">${show(cellOf(wd, p))}</button>`)}`)}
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
