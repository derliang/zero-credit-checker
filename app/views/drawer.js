// 檢核結果頁的明細抽屜（清單 27-5）：一位學生、一科的逐週缺課、每次缺席與扣掉的節次。
// 科目列收成一列（2026-12-29 定案「甲」，mockups/抽屜科目列.html）；科目列以下照 v1.26.0 改版前。
import { totalDoubts } from '../credits.js';
import { doubtMark } from './doubt.js';
import { gapSentence, subjectLabel } from '../../src/wording.js';
import { html, fmtDate, periodLabel, modeLabel, officialOf, splitText, countTypes } from '../ui.js';
import { weekNo } from '../../src/weeks.js';
import { sortState, sortRows, sortHead, mergesWeeks } from '../weektable.js';
import { subjectRecords, countNote } from '../records.js';
import { weeklyBreakdown, LEAVE_TYPES } from '../../src/index.js';
import { MOVED_OUT_LABEL } from '../../src/wording.js';
import { DEFAULT_NEAR, absentAlertOf } from '../../src/constants.js';

const nearOf = (result) => result.meta?.near ?? DEFAULT_NEAR;
const frac = (f) => `${f.numerator}/${f.denominator}`;

const lines = (data, ui, result, st, subject, mode, variant, doubt) => {
  const sr = st.subjects.find((x) => x.subject === subject);
  const r = sr.modes[mode][variant];
  const near = nearOf(result);
  const warnAt = Math.ceil(r.total * near.numerator / near.denominator), third = Math.ceil(r.total / 3);
  const bd = weeklyBreakdown(result, st.student.id, subject, mode, variant);
  const weeks = (bd?.rows ?? []).filter((w) => w.counted || w.absences.length);
  const max = Math.max(1, ...weeks.map((w) => w.counted));
  const crossed = (w, n) => w.cumulativeCounted >= n && w.cumulativeCounted - w.counted < n;
  const absences = subjectRecords(st, subject, r.absenceIds);   // 全部假別，不計入的淡色
  const sessions = result.subjects.find((x) => x.subject === subject)?.sessions ?? [];
  const off = sessions.filter((x) => !x.inMode[mode]);
  const moved = result.subjects.find((x) => x.subject === subject)?.movedOut ?? [];   // 調到第 8 節等不計節次
  return html`
    ${r.reached ? html`<p><span class="pill danger">✕ 已達 1/3</span></p>` : ''}
    <p class="dr-big"><b>缺 ${r.numerator} 節</b>／應出席節數 ${r.total}（門檻 ${third}）</p>
    ${r.numerator ? html`<p class="dr-split">${splitText(r, true)}</p>` : ''}
    ${doubtMark(doubt)}
    <p class="small">達預警 ${frac(near)} 是 ${warnAt} 節、達 1/3 是 ${third} 節。${r.reached ? `已超過 1/3 共 ${r.numerator - third} 節。` : `${gapSentence(r.remaining)}。`}</p>
    <h3>每週缺課</h3>
    ${weeks.length ? html`<ul class="dr-weeks">${weeks.map((w) => { const c = crossed(w, third) ? 'third' : crossed(w, warnAt) ? 'quarter' : ''; return html`<li class="${c}">
      <span>第 ${w.week} 週</span><span class="dr-bar"><i style="width:${(w.counted / max * 100).toFixed(0)}%"></i></span><span>${w.counted} 節${w.counted ? `（${splitText(countTypes(w.absences.filter((a) => a.countsTowardThird)))}）` : ''}${c === 'third' ? '　✕ 這週達 1/3' : c === 'quarter' ? `　! 這週達 ${frac(near)}` : ''}</span></li>`; })}</ul>` : html`<p class="small muted">沒有缺課。</p>`}
    <h3>缺曠紀錄</h3>
    ${absences.length ? html`<p class="small muted">${countNote(absences.length, absences.filter((a) => a.countsTowardThird).length)}</p>` : ''}
    ${absences.length ? html`<div class="scroll"><table class="t dr-days"><thead><tr>${sortHead(ui, 'drSort', 'week', '週次', 'num')}${sortHead(ui, 'drSort', 'date', '日期')}${sortHead(ui, 'drSort', 'period', '節次', 'num')}${sortHead(ui, 'drSort', 'type', '假別')}<th scope="col">計入 1/3</th></tr></thead>
      ${drawerWeeks(data, absences, sortState(ui, 'drSort')).map((g) => html`<tbody class="week-group">${g.list.map((x, i) => html`<tr class="${x.countsTowardThird ? '' : 'nc'}">${i ? '' : html`<td class="num week-cell" rowspan="${g.list.length}">${g.week}</td>`}<td class="nw">${fmtDate(x.date)}</td><td class="num">${x.period}</td><td class="nw">${LEAVE_TYPES[x.type] ?? x.typeLabel ?? x.type}</td><td>${x.countsTowardThird ? '✓' : '—'}</td></tr>`)}</tbody>`)}</table></div>` : html`<p class="small muted">沒有缺曠紀錄。</p>`}
    <details><summary>不算進應出席節數的節次（${off.length + moved.length}）：依「${modeLabel(mode)}」</summary>
      <ul class="small">${off.map((x) => html`<li>${fmtDate(x.date)} ${periodLabel(x.period)}：${(x.deductions ?? []).map((d) => d.label || d.type).join('、') || '不列入'}</li>`)}${moved.map((m) => html`<li>${fmtDate(m.toDate)} ${periodLabel(m.toPeriod)}：${MOVED_OUT_LABEL}（原 ${fmtDate(m.date)} ${periodLabel(m.period)}）</li>`)}</ul></details>`;
};

/** 一科在科目列上的樣子：已達 d、預警 w；暫停判定與其他不上色 */
const subjectChip = (sr, mode, variant) => {
  const r = sr.modes[mode][variant];
  const level = sr.hold?.length ? '' : r.level;
  const tone = level === 'reached' ? 'd' : level === 'near' ? 'w' : '';
  return {
    tone,
    mark: tone === 'd' ? '✕ ' : tone === 'w' ? '! ' : '',
    count: sr.hold?.length ? '暫停判定' : `${r.numerator}／${r.total}`,
    spoken: `${sr.subject}${tone === 'd' ? '，已達 1/3' : tone === 'w' ? '，預警' : ''}，${sr.hold?.length ? '暫停判定' : `缺 ${r.numerator} 節，應出席 ${r.total} 節`}`,
  };
};

/** 科目列：該生全部科目直接列出，已達 ✕、預警 ! 上色（使用者 2026-12-29，不再左右切換） */
const subjectRow = (st, subject, mode, variant, label) => html`<div class="dr-menu" role="group" aria-label="科目">${st.subjects.map((sr) => {
  const c = subjectChip(sr, mode, variant);
  const on = sr.subject === subject;
  return html`<button type="button" ${on ? html`id="dr-cur"` : ''} class="cap ${c.tone}" aria-pressed="${on}" aria-label="${label(c.spoken, sr.subject)}" data-action="drawer" data-student="${st.student.id}" data-subject="${sr.subject}" data-focus="dr-cur">${c.mark}${label(sr.subject, sr.subject)} ${c.count}</button>`;
})}</div>`;

/** ui.drawer＝{ student, subject }；找不到就不畫 */
/** 缺曠紀錄依週次分組（同一週只寫一次週次，§53.4），日期、節次由早到晚 */
function drawerWeeks(data, absences, state) {
  const week = (x) => (data.semester?.startDate ? weekNo(data, x.date) : '');
  const list = sortRows(absences, state, { week: (x) => x.date, date: (x) => x.date, period: (x) => Number(x.period), type: (x) => LEAVE_TYPES[x.type] ?? x.typeLabel ?? x.type });
  // 按週次或日期排序時一週一組（週次只寫一次）；按其他欄排序時每列自己寫週次
  const groups = [];
  for (const x of list) {
    const w = week(x);
    const last = groups.at(-1);
    if (last && mergesWeeks(state) && last.week === w) last.list.push(x);
    else groups.push({ week: w, list: [x] });
  }
  return groups;
}

export function drawerView(app, result, { variant, mode, seatName, actions }) {
  const d = app.ui.drawer;
  if (!d) return '';
  const st = (result.students ?? []).find((x) => x.student.id === d.student);
  if (!st) return '';
  const warned = st.subjects.filter((sr) => !sr.hold?.length && ['reached', 'near'].includes(sr.modes[mode][variant].level));
  const subject = st.subjects.some((x) => x.subject === d.subject) ? d.subject : warned[0]?.subject;
  const sr = st.subjects.find((x) => x.subject === subject);

  const one = st.classId ? result.classes?.find((c) => c.cls.id === st.classId)?.result ?? result : result;
  // 「科目（N 學分）」；朗讀文字的學分接在科目名後面
  const label = (text, name) => text.replace(name, subjectLabel(name, one.subjects?.find((x) => x.subject === name)?.credits));
  return html`<div class="drawer-back no-print" data-action="drawer-close"></div>
  <section class="drawer no-print" role="dialog" aria-modal="true" aria-labelledby="dr-title">
    <div class="row"><h2 id="dr-title" tabindex="-1">${seatName(st.student)}</h2><button type="button" class="btn ghost sm" data-action="drawer-close" aria-label="關閉明細">✕</button></div>
    <p class="small">曠課 <b>${st.absentTotal} 節</b>・事假 <b>${st.leaveAbsentTotal - st.absentTotal} 節</b>・事曠累計 <b>${st.leaveAbsentTotal} 節</b>${st.absentAlert ? html` <span class="pill danger">曠課已達 ${absentAlertOf(app.data.settings.absentAlert)} 節</span>` : ''}${mode === officialOf(app.data) ? '' : `・參考試算（${modeLabel(mode)}）`}</p>
    ${st.subjects.length > 1 ? subjectRow(st, subject, mode, variant, label) : subject ? html`<h3>${label(subject, subject)}</h3>` : ''}
    ${!sr ? html`<p>沒有科目缺課達 ${frac(nearOf(one))}。</p>` : sr.hold?.length ? html`<p class="note danger">✕ 暫停判定：${sr.hold[0].message}</p>` : lines(app.data, app.ui, one, st, subject, mode, variant, totalDoubts(app.data, app.data.classes.find((c) => c.id === (st.classId ?? app.data.currentClassId)) ?? {}, one).get(subject))}
    <div class="actions">${actions(st, sr)}<a class="btn sm" href="#/student/${encodeURIComponent(st.student.id)}${st.classId ? `?class=${encodeURIComponent(st.classId)}` : ''}">到學生頁</a></div>
  </section>`;
}
