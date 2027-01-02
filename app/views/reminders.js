// 智慧提醒的畫面（設計稿 docs/design/mockups/智慧提醒.html）：只陳述事實，不改判定、不算待處理。
import { fileLabel } from '../filebtn.js';
import { html, periodLabel, wdName } from '../ui.js';
import { reviewRows, studentPatterns, weekGaps, gradePeers, previewLevels, flipText, FLIP_PERIODS, PEER_DIFF, PEER_MIN_CLASSES, PATTERN_TOTAL, PATTERN_DAY_SHARE, PATTERN_PERIOD_SHARE, PATTERN_SUBJECT_RATIO, PATTERN_SUBJECT_MIN } from '../reminders.js';
import { seatName, stuHref, subjHref } from './overview.js';
import { GRADE_NAMES, gradeOfClass } from '../dashboard.js';
import { applyAttendanceImport } from '../attendance.js';
import { addRoster } from '../importbatch.js';

const pct = (x) => `${Math.round(x * 100)}%`;
const OPEN_ROWS = 8;
let review = null;   // 下載時抄畫面上這一份

/** 下載複核清單用的資料 */
export const reviewForExport = () => review;

/** 檢核結果：差 1～2 節就翻盤的學生科目 */
export function reviewCard(students, { variant, mode, cross, clsName, scopeName }) {
  const rows = reviewRows(students, { variant, mode });
  review = { scopeName, rows: rows.map((r) => ({ ...r, className: r.st.className ?? clsName, name: seatName(r.st.student) })) };
  if (!rows.length) return '';
  const pill = (r) => (r.reached ? html`<span class="pill danger">✕ 已達 1/3</span>` : r.level === 'near' ? html`<span class="pill warn">! 預警</span>` : html`<span class="pill">未達</span>`);
  const row = (r) => html`<div class="vd-row">
    <a class="link vd-who" href="${subjHref(r.st, r.subject)}">${cross ? `${r.st.className} ` : ''}${seatName(r.st.student)}・${r.subject}</a>
    <span>${pill(r)}</span><span>${r.numerator}／${r.total}</span><span class="small"><b>${flipText(r)}</b></span></div>`;
  return html`<section class="card rm-review" aria-labelledby="rm-review-h">
    <div class="card-head"><h2 id="rm-review-h">請複核：差 1～${FLIP_PERIODS} 節就翻盤 ${rows.length} 筆</h2><span class="pill info">不影響判定</span><button type="button" class="btn sm no-print fmt-excel" data-action="review-export">${fileLabel('excel', '複核清單')}</button></div>
    <div>${rows.slice(0, OPEN_ROWS).map(row)}
    ${rows.length > OPEN_ROWS ? html`<details class="rm-more"><summary>看全部 ${rows.length} 筆</summary>${rows.slice(OPEN_ROWS).map(row)}</details>` : ''}</div>
  </section>`;
}

const patternText = (p) => (p.kind === 'weekday' ? `缺課集中在星期${wdName(p.key)}：${p.total} 節裡 ${p.count} 節（${pct(p.count / p.total)}）`
  : p.kind === 'period' ? `缺課集中在${periodLabel(p.key)}：${p.total} 節裡 ${p.count} 節（${pct(p.count / p.total)}）`
    : `${p.key}缺課 ${pct(p.rate)}，其他科平均 ${pct(p.others)}`);

const PATTERN_RULE = `缺課 ${PATTERN_TOTAL} 節以上且同一星期占 ${pct(PATTERN_DAY_SHARE)} 以上、同一節次占 ${pct(PATTERN_PERIOD_SHARE)} 以上，或某科缺課比例是本人其他科平均的 ${PATTERN_SUBJECT_RATIO} 倍以上且至少 ${PATTERN_SUBJECT_MIN} 節才列。只陳述事實，不下結論。`;

/** 學生頁的型態提示 */
export function patternNotes(st, o) {
  return studentPatterns(st, o).map((p) => html`<div class="note info no-print">● ${patternText(p)}。</div>`);
}

/** 檢核結果最下面的收合清單 */
export function patternCard(students, { variant, mode, cross }) {
  const list = students.map((st) => ({ st, patterns: studentPatterns(st, { variant, mode }) })).filter((x) => x.patterns.length);
  if (!list.length) return '';
  return html`<details class="card rm-patterns no-print"><summary>缺曠型態提醒 ${list.length} 人</summary>
    ${list.map(({ st, patterns }) => html`<div class="vd-log"><a class="link vd-who" href="${stuHref(st)}">${cross ? `${st.className} ` : ''}${seatName(st.student)}</a><span class="small muted">${patterns.map(patternText).join('；')}</span></div>`)}
    <p class="small muted">${PATTERN_RULE}</p></details>`;
}

const weekList = (weeks) => {
  const out = [];
  for (const w of weeks) {
    const last = out.at(-1);
    if (last && w === last[1] + 1) last[1] = w; else out.push([w, w]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}～${b}`)).join('、');
};

const partsOf = (cls, result) => (result.classes ?? [{ cls, result }]).map((p) => ({ classId: p.cls.id, students: p.result.students ?? [] }));

/** 缺曠資料缺哪幾週、哪幾週整週空白 */
export function weekGapCard(data, cls, result) {
  const rows = weekGaps(data, partsOf(cls, result));
  if (!rows.length) return '';
  return html`<section class="card rm-weeks" aria-labelledby="rm-weeks-h">
    <div class="card-head"><h2 id="rm-weeks-h">缺曠資料缺哪幾週</h2><span class="pill info">不算待處理</span></div>
    <ul class="plain-list">${rows.map((r) => html`<li class="small"><b>${r.name}</b>
      ${r.missing.length ? html` 第 ${weekList(r.missing)} 週沒有匯入。` : ''}
      ${r.blank.length ? html` <span class="st-warn">! 第 ${weekList(r.blank)} 週整週沒有任何缺曠紀錄（別班有），請確認。</span>` : ''}
      <a class="fix-link no-print" href="#/leave?class=${encodeURIComponent(r.classId)}">匯入缺曠檔 ›</a></li>`)}</ul>
  </section>`;
}

/** 課表頁：這一班所在年級的節數互比 */
export function peerCard(app, cls) {
  const real = app.data.classes.find((c) => c.id === cls.id);
  const grade = real ? gradeOfClass(app.data, real) : 0;
  if (!grade) return '';
  const rows = gradePeers(app.data, app.rev, grade);
  if (!rows.length) return '';
  return html`<section class="card rm-peers" aria-labelledby="rm-peers-h">
    <div class="card-head"><h2 id="rm-peers-h">${GRADE_NAMES[grade]}同年級節數差很多 ${rows.length} 筆</h2><span class="pill warn">! 請確認課表與調課</span></div>
    <div class="scroll"><table class="t stack"><thead><tr><th>班級</th><th>科目</th><th class="num">應出席節數</th><th class="num">同年級中位數</th><th class="num">差</th><th class="no-print">操作</th></tr></thead>
      <tbody>${rows.map((r) => html`<tr><td class="td-head">${r.className}</td><td data-label="科目">${r.subject}（${r.credits} 學分）</td><td class="num" data-label="應出席節數">${r.total}</td><td class="num" data-label="同年級中位數">${r.median}</td><td class="num" data-label="差"><b>${r.diff > 0 ? `多 ${r.diff}` : `少 ${-r.diff}`}</b></td>
        <td class="no-print"><a href="#/timetable?class=${encodeURIComponent(r.classId)}">看這班課表</a></td></tr>`)}</tbody></table></div>
    <p class="small muted">同科名、同學分、至少 ${PEER_MIN_CLASSES} 班才比，和中位數相距 ${PEER_DIFF} 節以上才列。可能是課表漏讀、調課單重複匯入，也可能本來就不同（活動、考試剛好落在那天）。只提醒，不改任何節數。</p>
  </section>`;
}

const LEVEL = { all: ['pill danger', '✕ 已達 1/3'], near: ['pill warn', '! 預警'], remind: ['pill', '△ 提醒'], safe: ['pill', '未達'] };
const memo = new WeakMap();   // 預覽項目 → 試算結果（同一份預覽重畫時不重算）
const pillOf = (level) => html`<span class="${LEVEL[level][0]}">${LEVEL[level][1]}</span>`;

/** 缺曠檔「套用前」：套用後誰的判定會升、會降。roster＝{ groups, keys }（勾了用缺曠檔建名單時） */
export function levelPreview(app, items, roster = null) {
  if (!items.some((x) => !x.skip)) return '';
  const variant = app.ui.variant ?? 'noExclusion';
  let diff = memo.get(items);
  if (!diff || diff.rev !== app.rev || diff.variant !== variant) {
    diff = { rev: app.rev, variant, ...previewLevels(app.data, app.rev, variant, (after) => {
      if (roster?.keys?.length) addRoster(after, roster.groups, roster.keys);
      for (const it of items) if (!it.skip) applyAttendanceImport(after, it.imp, it.analysis);
    }) };
    memo.set(items, diff);
  }
  const { up, down, lost, held } = diff;
  const total = up.length + down.length;
  const row = (x) => html`<div class="vd-row"><span><b>${x.className} ${x.seat ?? ''} 號 ${x.name}・${x.subject}</b></span><span>${pillOf(x.was.level)} → ${pillOf(x.now.level)}</span><span>${x.was.missed}／${x.was.total} → ${x.now.missed}／${x.now.total}</span></div>`;
  const rows = [...down, ...up];
  return html`<section class="rm-preview" aria-label="套用後的判定改變">
    <h3>套用後會改變 ${total} 筆判定</h3>
    ${total ? html`<p class="small">升高 ${up.length}・降低 ${down.length}</p>` : html`<p class="small muted">沒有學生科目的判定升降${held ? '（暫停判定的科目沒辦法比）' : ''}。</p>`}
    ${lost ? html`<p class="note warn small">! 其中 ${lost} 筆本來已達 1/3、套用後沒有達。請確認檔案有沒有選對。</p>` : ''}
    ${rows.slice(0, OPEN_ROWS).map(row)}
    ${rows.length > OPEN_ROWS ? html`<details class="rm-more"><summary>看全部 ${rows.length} 筆</summary>${rows.slice(OPEN_ROWS).map(row)}</details>` : ''}
  </section>`;
}
