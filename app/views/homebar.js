// 首頁最上面的細列（#498，DESIGN.md §61）：能不能出報告、缺曠／調課單／課表三個資料日期、本週該做、下載鈕。
// 首頁（app/views/overview.js）和個人視角、未完成畫面（app/views/home.js）共用。
import { html, raw, fmtDate } from '../ui.js';
import { fileIcon } from '../filebtn.js';
import { movesOf, moveSummary, schoolClassOf } from '../model.js';
import { mondayOf, localDay } from '../../src/date.js';
import { coverageThrough, dataAsOf } from './movenote.js';
import { rollEditCount } from '../home.js';

/** 本週該做：只列有事的 */
export function todoRows(app, model, members, issues, view) {
  const rows = [];
  const pending = members.reduce((n, c) => n + movesOf(app.data, c, { withPending: true }).filter((m) => m.pending).length, 0);
  if (pending) rows.push({ mark: '!', text: `${view.kind === 'class' ? '本班' : '調課單'}有 ${pending} 筆調課待確認，確認前照原課表計算`, label: '去確認', href: '#/moves?move=pending' });
  if (model.ready) {
    if (!model.through) rows.push({ mark: '!', text: '還沒有缺曠資料', label: '匯入缺曠檔', href: '#/leave' });
    else if (model.stale) rows.push({ mark: '!', text: `缺曠檔少了第 ${model.stale.weeks.join('、')} 週（之後 ${model.stale.days} 個上課日沒有紀錄）`, label: '匯入缺曠檔', href: '#/leave' });
    else if (model.through < mondayOf(model.today) && model.today <= app.data.semester.endDate) rows.push({ mark: '●', text: `本週的缺曠檔還沒匯入（資料到 ${fmtDate(model.through)}）`, label: '匯入缺曠檔', href: '#/leave' });
    if (model.behind.length) rows.push({ mark: '!', text: `${model.behind.map((c) => c.name).slice(0, 4).join('、')}${model.behind.length > 4 ? `等 ${model.behind.length} 班` : ''}缺曠資料不完整`, label: '匯入缺曠檔', href: '#/leave' });
    if (view.kind === 'class') {
      const n = rollEditCount(view.cls);
      if (n) rows.push({ mark: '●', text: `本班有 ${n} 格補登，和學務處紀錄不同`, label: '看補登', href: '#/roll' });
    }
  }
  const open = issues?.open.length ?? 0;
  if (open) rows.push({ mark: '●', text: `待處理 ${open} 件`, label: '看待處理', href: '#/todo' });
  return rows;
}

/**
 * 三個資料日期。
 * 缺曠＝全部班都到齊的那一天（有匯入缺曠檔的班裡最早的「到」日），有班比較新另寫最新到哪天；預先登記的未來請假不算。
 * 調課單＝最新一張的發單日期。課表＝最新生效日。
 */
export function barDates(data, classes, rev = 0, today = localDay()) {
  const cov = coverageThrough(data, classes, today);
  const got = cov.map((x) => ({ name: x.name, through: x.through > today ? today : x.through })).filter((x) => x.through);
  const missing = cov.length - got.length;
  const days = got.map((x) => x.through).sort();
  const newest = days.at(-1) ?? '';
  const leading = got.filter((x) => x.through === newest);
  const absence = {
    date: days[0] ?? dataAsOf(data, classes, today).date,
    manual: !got.length,
    note: missing && got.length ? `${missing} 班還沒匯入`
      : days[0] && newest > days[0] ? `${leading.length > 2 ? `有 ${leading.length} 班` : leading.map((x) => x.name).join('、')}另到 ${fmtDate(newest, false)}` : '',
  };
  const moves = moveSummary(data, classes, rev).latestIssued ?? '';
  const timetable = classes.flatMap((c) => schoolClassOf(data, c)?.timetableVersions ?? [])
    .map((v) => v.startDate).filter(Boolean).sort().at(-1) ?? '';
  return { absence, moves, timetable };
}

const date = (label, value, note = '') => html`<div><dt>${label}</dt><dd><b>${value}</b>${note ? html`<span class="small muted">${note}</span>` : ''}</dd></div>`;

/**
 * @param {object} app
 * @param {{ classes: object[], model: object, view: object, issues: object|null, status?: any, downloads?: any }} o
 *   status＝能不能出報告的標籤；downloads＝下載鈕那一排
 */
export function homeBar(app, { classes, model, view, issues, status = '', downloads = '' }) {
  const d = barDates(app.data, classes, app.rev);
  const rows = todoRows(app, model, classes, issues, view);
  const gap = model.ready && (!model.through || model.stale);
  const warn = gap ? html`<p class="small home-stale">! ${model.through ? `缺曠資料只到 ${fmtDate(model.through)}，少了 ${model.stale.weeks.length || 1} 週。下面的數字都只算到那天。` : '還沒有缺曠資料。'}<a class="btn sm primary no-print" href="#/leave">匯入缺曠檔</a></p>` : '';
  const day = (iso) => (iso ? fmtDate(iso) : '—');
  return html`<section class="card hm-bar${gap ? ' warn' : ''}" aria-label="資料狀態與下載">
    <div class="hm-line">${status}
      <dl class="hm-dates">
        ${date(d.absence.manual ? '缺曠（手動登記）到' : '缺曠到', day(d.absence.date), d.absence.note)}
        ${date('調課單', day(d.moves), d.moves ? '最新一張發單日' : '')}
        ${date('課表', d.timetable ? `${fmtDate(d.timetable)}起` : '—', d.timetable ? '最新生效版本' : '')}
      </dl>
      <details class="hm-week no-print"><summary class="btn sm">本週該做 <b>${rows.length}</b> ▾</summary>
        <div class="pop">${rows.length ? html`<ul class="plain-list">${rows.map((r) => html`<li><span>${r.mark} ${r.text}</span><a class="btn sm" href="${r.href}">${r.label}</a></li>`)}</ul>` : html`<p class="small muted">✓ 這週沒有要做的事。</p>`}</div></details>
    </div>
    ${warn}${downloads}
  </section>`;
}

/** 下載鈕那一排（班級、個人視角的簡單版；首頁全校與班級的完整版在 overview.js） */
export function quickDownloads(view) {
  const attrs = view.kind === 'school' ? raw('data-scope="school"') : raw(`data-scope="class" data-cls="${view.cls.id.replace(/"/g, '&quot;')}"`);
  const btn = (report, label) => html`<button type="button" class="btn sm" data-action="dl-open-dialog" data-report="${report}" ${attrs}>${fileIcon('files')}${label}</button>`;
  return html`<div class="hm-dl no-print"><span class="small muted">下載</span>${btn('slip', '預警單')}${view.kind === 'school' ? btn('school', '全校總表') : ''}${btn('evidence', '缺課明細表')}</div>`;
}
