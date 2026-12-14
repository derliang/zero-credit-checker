// 課表與調課：實際課表（含調課、行事曆標記，可直接標示）、課表版本（可修改）、調課紀錄、行事曆標記
import { daySlots } from '../../src/index.js';
import { html, esc, fmtDate, periodLabel, wdName, icon, todayIso } from '../ui.js';
import { allMarkTypes, addDays, mondayOf } from '../model.js';
import { moveNote } from './movenote.js';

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
  const tab = app.ui.ttTab;
  const tabs = [['actual', '實際課表（含調課）'], ['versions', `課表版本 ${cls.timetableVersions.length}`], ['moves', `調課紀錄 ${cls.moves.length}`], ['marks', `行事曆標記 ${cls.dayMarks.length + cls.periodMarks.length}`]];
  return html`<div class="page">
    <div class="page-head">
      <div><h1>課表與調課</h1><p class="sub">${cls.name}${cls.scope === 'none' ? '（不統計，只看課表）' : ''}。課表與調課全校共用一份。看任一週套用調課與行事曆後的實際課表；選一種標示工具後點格子或星期，就能標示放假、考試、活動停課。</p></div>
      <div class="actions"><a class="btn" href="#/import">匯入課表、調課單或行事曆</a></div>
    </div>
    ${moveNote(app, cls)}
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => html`<button role="tab" aria-selected="${tab === k}" data-action="ui" data-key="ttTab" data-value="${k}">${l}</button>`)}</div>
    ${tab === 'actual' ? actual(app, cls, result) : tab === 'versions' ? versions(app, cls) : tab === 'moves' ? movesTab(app, cls, result) : marksTab(app, cls)}
  </div>`;
}

function toolBar(app) {
  const types = allMarkTypes(app.data);
  const t = app.ui.ttTool;
  return html`<div class="tools" role="toolbar" aria-label="標示工具">
    <span class="small">標示工具：選一種，再點格子（點星期＝整天）</span>
    ${Object.entries(types).map(([k, l]) => html`<button class="btn sm" aria-pressed="${t === k}" data-action="ui" data-key="ttTool" data-value="${t === k ? '' : k}">${t === k ? '✓ ' : ''}${l}</button>`)}
    <button class="btn sm" aria-pressed="${t === 'clear'}" data-action="ui" data-key="ttTool" data-value="${t === 'clear' ? '' : 'clear'}">${t === 'clear' ? '✓ ' : ''}清除標示</button>
    ${t && t !== 'clear' ? html`<label class="check small">名稱<input type="text" value="${esc(app.ui.ttLabel)}" placeholder="${esc(types[t])}" data-action="ui-input" data-key="ttLabel" style="min-height:36px;width:160px"></label>` : ''}
  </div>`;
}

function actual(app, cls, result) {
  if (!result?.schedule) return html`<div class="card empty-state">請先設定學期日期並匯入課表。</div>`;
  const sch = result.schedule;
  const date = app.ui.ttDate || clampDate(app, todayIso());
  const monday = mondayOf(date);
  const days = [1, 2, 3, 4, 5].map((wd) => addDays(monday, wd - 1));
  const today = todayIso();
  const week = sch.info.get(days.find((d) => sch.info.get(d)?.week) ?? '')?.week;
  const versionIds = new Set(days.map((d) => sch.info.get(d)?.versionId).filter(Boolean));
  const vLabels = cls.timetableVersions.filter((v) => versionIds.has(v.id)).map((v) => `${v.label}（${fmtDate(v.startDate, false)}～${fmtDate(v.endDate, false)}）`);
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
      tags.push(html`<span class="tag in">⇄ 調來・原本 ${fmtDate(actualSlot.move.fromDate)} ${actualSlot.move.fromPeriod}</span>`);
    } else if (!actualSlot && baseSlot) {
      classes.push('out'); subj = baseSlot.subject; teacher = baseSlot.teacher;
      const mv = result.moveLog.find((m) => m.status === 'applied' && m.from.date === d && String(m.from.period) === String(p));
      tags.push(html`<span class="tag nc">已調走${mv ? `・改到 ${fmtDate(mv.to.date)} ${mv.to.period}` : ''}</span>`);
    }
    if (actualSlot?.parity) tags.push(html`<span class="tag alt">${actualSlot.parity === 'odd' ? '單週' : '雙週'}</span>`);
    if (actualSlot?.displaced?.length) tags.push(html`<span class="tag conflict">✕ 同節多課</span>`);
    if (mark) { classes.push(`m-${MARK_CLASS(mark.type)}`); tags.push(html`<span class="tag ${MARK_CLASS(mark.type)}">${mark.label}</span>`); }
    if (actualSlot && result.nonCreditSubjects?.includes(actualSlot.subject) && counted(p)) tags.push(html`<span class="tag nc">無學分・不計</span>`);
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
        <label class="check">跳到日期<input type="date" value="${esc(date)}" data-action="ui-input" data-key="ttDate"></label>
        ${vLabels.length ? html`<span class="pill info">課表版本：${vLabels.join('、')}</span>` : ''}
      </div>
      ${toolBar(app)}
      <div class="scroll"><div class="tt" style="grid-template-columns:110px repeat(5, minmax(120px, 1fr))">
        <div class="ph"></div>${header}
        ${rows.map((p) => html`<div class="ph ${counted(p) ? '' : 'nc'}"><span class="strong">${periodLabel(p)}</span>${counted(p) ? '' : html`<span class="small">不計入</span>`}</div>${cells(p)}`)}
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
    <button class="btn sm" data-action="ui" data-key="ttTab" data-value="moves">新增或修改調課</button>`;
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
  const v = vs.find((x) => x.id === app.ui.ttVersion) ?? vs[0];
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
      <div class="toolbar">
        <div class="seg" role="group" aria-label="課表版本">${vs.map((x) => html`<button aria-pressed="${x.id === v?.id}" data-action="ui" data-key="ttVersion" data-value="${esc(x.id)}">${x.label}</button>`)}</div>
        <button class="btn sm" data-action="ver-add">＋ 新增版本（複製目前這版）</button>
      </div>
      ${v ? html`
      <div class="toolbar">
        <label class="field">名稱<input type="text" value="${esc(v.label)}" data-action="ver-field" data-id="${esc(v.id)}" data-key="label"></label>
        <label class="field">開始<input type="date" value="${esc(v.startDate)}" data-action="ver-field" data-id="${esc(v.id)}" data-key="startDate"></label>
        <label class="field">結束<input type="date" value="${esc(v.endDate)}" data-action="ver-field" data-id="${esc(v.id)}" data-key="endDate"></label>
        <button class="btn sm danger" data-action="ver-del" data-id="${esc(v.id)}">刪除這個版本</button>
      </div>
      <div class="scroll"><div class="tt" style="grid-template-columns:110px repeat(5, minmax(120px, 1fr))">
        <div class="ph"></div>${[1, 2, 3, 4, 5].map((wd) => html`<div class="ph" style="align-items:center">${wdName(wd)}</div>`)}
        ${PERIODS.map((p) => html`<div class="ph ${counted(p) ? '' : 'nc'}"><span class="strong">${periodLabel(p)}</span></div>
          ${[1, 2, 3, 4, 5].map((wd) => html`<button class="cell ${counted(p) ? '' : 'nc'} ${sel === `${wd}#${p}` ? 'sel' : ''}" data-action="ui" data-key="ttVCell" data-value="${wd}#${p}">${show(cellOf(wd, p))}</button>`)}`)}
      </div></div>` : html`<div class="empty-state">還沒有課表。<a class="btn primary" href="#/import">匯入 Word 課表</a><button class="btn" data-action="ver-add">手動建立空白課表</button></div>`}
    </section>
    <aside class="card side">
      ${sel && v ? html`<h2>${wdName(swd)} ${periodLabel(sp)}</h2>
        <label class="check"><input type="checkbox" data-action="ver-parity" ${parity ? 'checked' : ''}> 單雙週不同</label>
        ${parity ? html`
          <div class="small strong">單週</div>
          <label class="field">科目<input type="text" id="vc-odd-s" value="${esc(sc?.odd?.subject ?? '')}"></label>
          <label class="field">教師<input type="text" id="vc-odd-t" value="${esc(sc?.odd?.teacher ?? '')}"></label>
          <div class="small strong">雙週</div>
          <label class="field">科目<input type="text" id="vc-even-s" value="${esc(sc?.even?.subject ?? '')}"></label>
          <label class="field">教師<input type="text" id="vc-even-t" value="${esc(sc?.even?.teacher ?? '')}"></label>`
        : html`<label class="field">科目<input type="text" id="vc-s" value="${esc(sc?.subject ?? '')}"></label>
          <label class="field">教師<input type="text" id="vc-t" value="${esc(sc?.teacher ?? '')}"></label>`}
        <div class="actions"><button class="btn primary" data-action="ver-cell-save" data-parity="${parity}">儲存這一格</button><button class="btn danger" data-action="ver-cell-clear">清空</button></div>
        <p class="small muted">修改只影響「${v.label}」（${fmtDate(v.startDate, false)}～${fmtDate(v.endDate, false)}）。</p>`
      : html`<h2>修改課表</h2><p class="muted">點左邊的格子修改科目與教師。學期中換課表時，新增一個版本並設定起訖日期。</p>`}
    </aside>
  </div>`;
}

// ---- 調課 ----
function movesTab(app, cls, result) {
  const log = new Map((result?.moveLog ?? []).map((m) => [m.id, m]));
  const ST = { applied: ['ok', '✓ 已套用'], cancelled: ['info', '● 已取消'], from_empty: ['danger', '✕ 原訂節次沒課'], outside_semester: ['danger', '✕ 不在學期內'], invalid: ['danger', '✕ 資料不完整'] };
  const moves = [...cls.moves].sort((a, b) => (b.pending ? 1 : 0) - (a.pending ? 1 : 0) || (a.from?.date ?? '').localeCompare(b.from?.date ?? ''));
  const pendingN = moves.filter((m) => m.pending).length;
  const pOpts = (sel) => PERIODS.map((p) => html`<option value="${p}" ${p === sel ? 'selected' : ''}>${periodLabel(p)}</option>`);
  return html`<div class="cols">
    <section class="card main">
      <h2>調課紀錄</h2>
      ${pendingN ? html`<div class="note warn">! ${pendingN} 筆調課的單據簡稱與課表不符，存成「待確認」，確認前不套用。核對課表後按「確認套用」。</div>` : ''}
      ${moves.length ? html`<div class="scroll"><table class="t">
        <thead><tr><th>單號</th><th>單據科目</th><th>原訂</th><th>改訂</th><th>課表上的科目</th><th>狀態</th><th></th></tr></thead>
        <tbody>${moves.map((m) => { const l = log.get(m.id); const [c, t] = m.pending ? ['warn', '! 待確認'] : ST[l?.status] ?? ['info', l?.status ?? '—'];
          return html`<tr style="${m.pending ? 'background:var(--warn-soft)' : ''}"><td>${m.sheetId ?? ''}</td><td>${m.subject ?? ''}</td><td>${fmtDate(m.from?.date)} ${m.from?.period}</td><td>${fmtDate(m.to?.date)} ${m.to?.period}</td>
            <td>${l?.resolvedSubject ?? '—'}</td><td><span class="pill ${c}">${t}</span>${m.pending && m.pendingReason ? html`<div class="small" style="color:var(--warn-text)">${m.pendingReason}</div>` : ''}</td>
            <td><div class="actions">${m.pending ? html`<button class="btn sm primary" data-action="move-confirm" data-id="${esc(m.id)}">確認套用</button>` : ''}<button class="btn sm" data-action="move-cancel" data-id="${esc(m.id)}">${m.cancelled ? '恢復' : '取消調課'}</button><button class="btn sm danger" data-action="move-del" data-id="${esc(m.id)}">刪除</button></div></td></tr>`; })}</tbody>
      </table></div>` : html`<div class="empty-state">沒有調課紀錄。可以匯入調課單，或在右邊手動新增。</div>`}
    </section>
    <aside class="card side">
      <h2>手動新增調課</h2>
      <p class="small muted">兩節互換請新增兩筆。系統依原訂日期＋節次在課表上找科目。</p>
      <label class="field">原訂日期<input type="date" id="mv-from-d"></label>
      <label class="field">原訂節次<select id="mv-from-p">${pOpts(1)}</select></label>
      <label class="field">改訂日期<input type="date" id="mv-to-d"></label>
      <label class="field">改訂節次<select id="mv-to-p">${pOpts(1)}</select></label>
      <label class="field">單據科目（可空白）<input type="text" id="mv-subj" placeholder="例如：數"></label>
      <button class="btn primary" data-action="move-add">新增調課</button>
    </aside>
  </div>`;
}

// ---- 行事曆標記 ----
function marksTab(app, cls) {
  const types = allMarkTypes(app.data);
  const day = [...cls.dayMarks].sort((a, b) => a.date.localeCompare(b.date));
  const per = [...cls.periodMarks].sort((a, b) => a.date.localeCompare(b.date));
  return html`<section class="card">
    <div class="card-head"><h2>行事曆標記</h2><span class="small muted">匯入的行事曆全校共用，依年級、班級套到各班；在這班刪除或修改，只影響這一班</span></div>
    <div class="scroll"><table class="t">
      <thead><tr><th>日期</th><th>範圍</th><th>類別</th><th>名稱</th><th>來源</th><th></th></tr></thead>
      <tbody>
        ${day.map((m, i) => html`<tr><td>${fmtDate(m.date)}${m.endDate ? `～${fmtDate(m.endDate)}` : ''}</td><td>整天</td><td>${m.type === 'makeup' ? `補課（上${wdName(m.followWeekday)}的課）` : types[m.type] ?? m.type}</td><td>${m.label}</td><td class="small muted">${m.source ?? ''}${m.confidence && m.confidence !== 'high' ? '（已人工確認）' : ''}</td>
          <td><button class="btn sm danger" data-action="mark-del" data-kind="day" data-date="${esc(m.date)}" data-label="${esc(m.label)}">刪除</button></td></tr>`)}
        ${per.map((m) => html`<tr><td>${fmtDate(m.date)}</td><td>第 ${m.periods.join('、')} 節</td><td>${types[m.kind] ?? m.kind}</td><td>${m.label}</td><td class="small muted">${m.source ?? ''}</td>
          <td><button class="btn sm danger" data-action="mark-del" data-kind="period" data-date="${esc(m.date)}" data-label="${esc(m.label)}">刪除</button></td></tr>`)}
      </tbody></table></div>
    ${day.length + per.length ? '' : html`<div class="empty-state">還沒有任何標記。</div>`}
  </section>`;
}
