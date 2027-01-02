// 外框（DESIGN.md §3、§4）：頂部第一列、流程導覽列、手機步驟選單、步驟頁首、空白狀態選擇卡
import { homeroomOf } from '../homeroom.js';
import { html, icon, raw, modeLabel, officialOf } from '../ui.js';
import { STEPS, RESULT, canGoNext } from '../flow.js';
import { trackedStudents, trackedClasses, normGrade, countedPeriodsOf } from '../model.js';
import { periodsText, pmText, MISSING_RULE } from '../../src/wording.js';
import { gradeOfClass, GRADE_NAMES, compareClassName } from '../dashboard.js';
import { gradeOfName } from '../calendar-list.js';
import { scopeSummary, scopeDetail } from './classes.js';
import { MULTI_KINDS } from '../importbatch.js';

const numOf = (s, current) => {
  const cls = s.key === current ? ' now' : s.state === 'done' ? ' done' : s.state === 'attn' ? ' attn' : s.state === 'blocked' ? ' blocked' : '';
  return html`<span class="num${cls}" aria-hidden="true">${s.num}</span>`;   // 一律寫 1～6，看得出共幾步
};
const STATE_WORD = { info: '有資料', done: '已完成', attn: '待處理', todo: '未開始', blocked: '資料不足' };
/** 目前步驟沒完成時摘要寫「進行中」（模擬頁 第一次準備.html）；完成加 ✓、待處理加 ! */
const summaryOf = (s, current) => (s.key === current && s.state === 'todo' ? '進行中' : s.state === 'done' ? `✓ ${s.summary}` : s.state === 'attn' ? `! ${s.summary}` : s.summary);

/**
 * 目前步驟的完成情形（原本頁首下方的狀態列，2026-12-30 併進導覽列）。
 * kind：ok 已完成／warn 還差／info 有資料或還沒開始；pageWarn 是這頁自己知道的缺漏（可帶一顆處理按鈕）。
 */
export function stepStatus(flow, key, pageWarn = '') {
  const s = key === 'overview' ? flow?.result : flow?.steps.find((x) => x.key === key);
  if (!s) return null;
  if (pageWarn) {
    const w = typeof pageWarn === 'string' ? { text: pageWarn } : pageWarn;
    return { kind: 'warn', text: `! 還差${w.count ? ` ${w.count} 件` : ''}：${w.text}`, action: w.action ?? '' };
  }
  if (key === 'overview') return { kind: s.state === 'attn' || s.state === 'blocked' ? 'warn' : s.state === 'done' ? 'ok' : 'info', text: summaryOf(s, key) };
  // 「有資料」不是完成：寫明缺什麼、目前用的是哪些資料，不能說「已完成」
  if (s.state === 'info') return { kind: 'info', text: `● ${INFO_TITLE[key] ?? STATE_WORD.info}・${s.detail ?? s.summary}` };
  if (complete(s)) return { kind: 'ok', text: '✓ 已完成' };   // #301：步驟卡一行短摘要；完成條件在「這頁怎麼用」
  if (s.state === 'todo') return { kind: 'info', text: `● 還沒開始・${NOT_YET[key]?.[0] ?? s.summary}` };
  return { kind: 'warn', text: `! 還差：${s.summary}` };
}

/** 導覽列右端的大按鈕：完成＝下一步；沒完成＝去處理（要先跳過就直接點下一張步驟卡） */
function nextButton(flow, i, status) {
  const cur = flow.steps[i];
  const next = flow.steps[i + 1];
  if (status?.action) return html`<span class="flow-next own">${status.action}</span>`;
  // 第 5 步之後就是首頁的檢核結果
  if (!next) return complete(cur) && status?.kind !== 'warn' ? html`<a class="flow-next go" href="${RESULT.route}" data-nav="root"><small>下一步</small><b>看檢核結果 ›</b></a>` : '';
  if (complete(cur) && status?.kind !== 'warn') return html`<a class="flow-next go" href="${next.route}" data-nav="root"><small>下一步・第 ${next.num} 步</small><b>${next.label} ›</b></a>`;
  const href = fixRoute(cur);
  const inner = html`<small>這一步還沒完成</small><b>${href === cur.route ? '查看清單' : '去處理 ›'}</b>`;
  return href === cur.route ? html`<button type="button" class="flow-next fix" data-action="status-go">${inner}</button>` : html`<a class="flow-next fix" href="${href}" data-nav="root">${inner}</a>`;
}

/** 明細頁（學生、單科、週課表補登）：所屬步驟只標「你在這一步底下」，不算目前步驟（DESIGN.md §38，#299） */
const UNDER = '● 你在這一步底下';

function stepLink(s, current, dates = {}, status = null, under = null) {
  const cur = s.key === current;
  const below = s.key === under;
  // 摘要已經寫了日期（例如「手動登記到 12/2」）就不重複；日期未知不寫，避免雜訊
  const when = dates[s.key] && !s.summary.includes(dates[s.key].replace(/^\D+/, '').split(' ')[0]) ? dates[s.key] : '';
  const line = cur && status ? status.text : summaryOf(s, current);
  const full = `${line}${when ? `（${when}）` : ''}`;
  // 報讀文字和畫面同一個來源（#305）：目前步驟讀畫面上那一句；其他步驟的 ✓／! 改讀成狀態詞
  const spoken = cur && status ? status.text.replace(/^[✓!●]\s*/, '') : `${STATE_WORD[s.state]}，${s.summary}`;
  return html`<a href="${s.route}" data-nav="root" class="st${cur ? ` on ${status?.kind ?? ''}` : ''}${below ? ' under' : ''}" aria-current="${cur ? 'page' : 'false'}" aria-label="第 ${s.num} 步 ${s.label}：${spoken}${when ? `，${when}` : ''}${below ? '，你在這一步底下' : ''}" title="${s.label}：${full}">${numOf(s, current)}<b class="st-t">${s.label}</b><small class="st-sum">${line}${when ? html` <span class="st-date">${when}</span>` : ''}</small>${below ? html`<small class="st-under">${UNDER}</small>` : ''}</a>`;
}

/**
 * 桌機流程導覽列（DESIGN.md §4、§29）：上一步｜六步｜下一步，全在同一列。
 * 目前步驟加寬並寫完成情形；取代原本頁首下方的狀態列和頁底的「上一步／下一步」列。
 * dates：各步驟的資料更新日。
 */
export function flowNav(flow, current, dates = {}, pageWarn = '', under = null) {
  const i = flow.steps.findIndex((s) => s.key === current);
  const status = stepStatus(flow, current, pageWarn);
  const prev = i > 0 ? flow.steps[i - 1] : null;
  const group = (phase, label) => html`<div class="flow-group" role="group" aria-label="${label}">${flow.steps.filter((s) => s.phase === phase).map((s) => stepLink(s, current, dates, status, under))}</div>`;
  const home = html`<a href="#/home" data-nav="root" class="flow-home${current === 'home' ? ' on' : ''}" aria-current="${current === 'home' ? 'page' : 'false'}">⌂ 首頁</a>`;
  return html`<nav class="flow" aria-label="工作流程">${home}${i < 0 ? '' : prev
    ? html`<a class="flow-prev" href="${prev.route}" data-nav="root" aria-label="上一步：${prev.label}" title="上一步：${prev.label}">${icon('left', 22)}</a>`
    : html`<span class="flow-prev off" aria-hidden="true">${icon('left', 22)}</span>`}${group('prep', '一次準備')}<span class="flow-div" aria-hidden="true"></span>${group('weekly', '每週例行')}${i < 0 ? '' : nextButton(flow, i, status)}</nav>`;
}

/** 手機（< 720px）：上一步｜第 N 步（點開步驟選單）｜下一步，下面一條六段進度 */
export function flowMobile(flow, current, open, pageWarn = '', under = null) {
  const i = flow.steps.findIndex((s) => s.key === current);
  const s = flow.steps[i];
  const below = flow.steps.find((x) => x.key === under);
  const shown = s ?? below;
  const status = stepStatus(flow, current, pageWarn);
  const prev = i > 0 ? flow.steps[i - 1] : null;
  return html`<div class="flow-m">
    <div class="flow-m-row"><a class="flow-home${current === 'home' ? ' on' : ''}" href="#/home" data-nav="root" aria-label="首頁" aria-current="${current === 'home' ? 'page' : 'false'}">⌂</a>${prev ? html`<a class="flow-prev" href="${prev.route}" data-nav="root" aria-label="上一步：${prev.label}">${icon('left', 22)}</a>` : html`<span class="flow-prev off" aria-hidden="true">${icon('left', 22)}</span>`}
      <button type="button" class="flow-m-now ${status?.kind ?? ''}" data-action="ui-toggle" data-key="stepMenu" aria-expanded="${!!open}" aria-haspopup="dialog"><b>${shown ? `${shown.num}／5 ${shown.label}` : '工作流程'} ${open ? '▴' : '▾'}</b>${status ? html`<small>${status.text}</small>` : below ? html`<small>${UNDER}</small>` : ''}</button>
      ${s ? nextButton(flow, i, status) : ''}</div>
    <div class="flow-m-bar" aria-hidden="true">${flow.steps.map((x) => html`<span class="${x.key === current ? 'now' : x.state}"></span>`)}</div>
  </div>`;
}

/** 配色：淺色／深色／跟隨系統（DESIGN.md §2） */
export function themeSwitch(theme = 'system') {
  const opt = (v, label, ic) => html`<button type="button" data-action="theme" data-value="${v}" aria-pressed="${theme === v}" aria-label="配色：${label}" title="配色：${label}">${icon(ic, 18)}</button>`;
  return html`<span class="seg theme-seg" role="group" aria-label="配色">${opt('light', '淺色', 'sun')}${opt('dark', '深色', 'moon')}${opt('system', '跟隨系統', 'monitor')}</span>`;
}

export function stepMenu(flow, current, scope = '', theme = 'system', extra = '', under = null) {
  const row = (s) => html`<a href="${s.route}" data-nav="root" class="sr" aria-current="${s.key === current ? 'page' : 'false'}" data-action="close-menu">${numOf(s, current)}<span><span class="${s.key === current ? 'strong' : ''}">${s.label}</span><span class="block small muted">${summaryOf(s, current)}${s.key === under ? `　${UNDER}` : ''}</span></span></a>`;
  const weekly = flow.steps.filter((s) => s.phase === 'weekly');
  const prep = flow.steps.filter((s) => s.phase === 'prep');
  return html`<div class="sheet-back" data-action="close-menu"></div>
  <section class="sheet" role="dialog" aria-modal="true" aria-label="工作流程">
    <div class="grip" aria-hidden="true"></div>
    ${scope ? html`<div class="sheet-scope">${scope}</div>` : ''}
    <a href="#/home" data-nav="root" class="sr" aria-current="${current === 'home' ? 'page' : 'false'}" data-action="close-menu"><span class="num" aria-hidden="true">⌂</span><span><span class="${current === 'home' ? 'strong' : ''}">首頁</span></span></a>
    <div class="lbl">一次準備${flow.prepDone ? '（已完成）' : ''}</div>${prep.map(row)}
    <div class="lbl">每週例行</div>${weekly.map(row)}
    ${extra}
    <div class="sheet-theme"><span class="small muted">配色</span>${themeSwitch(theme)}</div>
    <div class="actions"><a class="btn" href="#/settings" data-nav="root" data-action="close-menu">設定</a><a class="btn" href="#/settings?backup=1" data-nav="root" data-action="close-menu">資料位置與備份</a></div>
  </section>`;
}

/** 步驟頁首：h1 → 一句說明；右邊放頁首按鈕。「第 N 步」寫在上面的位置列（設計稿第 7 項） */
/** 有檔案可匯入的步驟都能一次選整個資料夾 */
const FOLDER_STEPS = new Set(['timetable', 'moves', 'calendar', 'leave']);
const folderButton = () => html`<label class="btn ghost">${icon('upload', 18)} 匯入整個資料夾…<input type="file" class="hidden" data-action="import-folder" webkitdirectory multiple></label><span class="small muted">瀏覽器若問「要上傳檔案嗎」：檔案只在這台電腦讀取，不會傳出去。也可以把資料夾拖進視窗。</span>`;

/**
 * 同一區的提示合成一則（設計稿第 19 項）：依嚴重度排序，先「要處理」（danger、warn）再「資訊」（info、ok）。
 * 傳入各則提示的 html（空字串略過）；只有一則時原樣回傳。
 */
const NOTE_RANK = { danger: 0, warn: 1, info: 2, ok: 3 };
export function noteStack(...parts) {
  const list = parts.map(String).filter((x) => x.trim());
  if (list.length < 2) return raw(list[0] ?? '');
  const rank = (x) => NOTE_RANK[/class="note (danger|warn|info|ok)\b/.exec(x)?.[1]] ?? 2;
  const [first, ...rest] = list.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x);
  // #301：資料狀態合成一張，只露出最重要的一則，其他收合
  return raw(`<div class="note-stack">${first}<details class="note-rest"><summary>資料狀態還有 ${rest.length} 則</summary>${rest.join('')}</details></div>`);
}

/** 同一個動作的不同格式（例如下載 PDF／Excel）才收進下拉（第 13 項）；會做事的功能不要用這個 */
export function moreMenu(items, label = '其他方式') {
  const list = items.filter(Boolean);
  return list.length ? html`<details class="more"><summary class="btn">${label} ▾</summary><div class="pop more-menu">${list}</div></details>` : '';
}

/**
 * 步驟頁頁首（#303，DESIGN.md §44.2）：actions 是一顆主要＋最多兩顆次要；more、匯入整個資料夾、整批刪除收進「更多 ▾」，
 * 刪除在選單最底、和其他項目用分隔線隔開。「這頁怎麼用」固定在最右。
 */
export function stepHead(key, title, desc, actions = '', more = [], danger = '', menuOpen = false) {
  const extra = [...more, FOLDER_STEPS.has(key) ? folderButton() : ''].filter(Boolean);
  const wipe = danger ? html`<div class="more-danger"><a class="link" href="#/settings?tab=data#bulk">到「設定 → 資料與備份」整批刪除或重新匯入</a>${danger}</div>` : '';
  const menu = extra.length || wipe ? html`<details class="more head-more"${menuOpen ? raw(' open') : ''}><summary class="btn">更多 ▾</summary><div class="pop more-menu">${extra}${wipe}</div></details>` : '';
  // 說明文字三層（使用者 2026-12-28 定案的設計稿）：標題下一句話；完成條件變成狀態列（main 畫在 page-head 後面）；細節規則在「這頁怎麼用」
  return html`<div class="page-head" ${key ? raw(`data-step="${key}"`) : ''}>
    <div class="ph-main"><h1>${title}</h1>${desc ? html`<p class="sub">${desc}</p>` : ''}</div>
    <div class="actions no-print">${actions}${menu}${helpButton(key ?? 'settings')}</div>
  </div>`;
}

/** 「這頁怎麼用」按鈕：右上角有字的按鈕，打開右側說明欄 */
export const helpButton = (key) => (HELP[key] ? html`<button type="button" class="btn sm help-btn" data-action="help-open" data-v="${key}" aria-haspopup="dialog">${icon('help', 16)} 這頁怎麼用</button>` : '');

/**
 * 第三層「這頁怎麼用」：每頁的完成條件與規則說明。只放說明，不放任何功能（功能都在頁面上）。
 * done＝這一步要做到；items＝[標題, 一兩句說明]。
 */
export const HELP = {
  classes: { items: [['名冊', '匯入全校學生名冊後，有名單的班全部檢核。名單可從 Excel 或 Word 複製貼上。'], ['範圍由頁首決定', '要看哪一班或全校，一律在頁首「目前查看」切換。']] },
  timetable: { items: [['全校課表', '匯入學校的課表檔（Word .docx、文字型 PDF 或 ZIP 壓縮檔），一次就有全校各班。'], ['課表版本', '學期中換課表時再匯入新的一份，系統依起用日期分成不同版本。'], ['學分合計', '各科每週節數和學分要相符；不符的在「設定」的科目學分修正。']] },
  calendar: { items: [['學期日期', '開學日與休業式決定應出席節數的範圍。'], ['不上課的節次', '假日、考試、停課等不上課的節次，不算進應出席節數；各類別上不上課，在「設定」調整。'], ['考試那天', '自動套用：整天考整天不上課；只考上午、考完就放學，下午也不上課。只有只考上午、考完照常上課，才在那一筆按「考完照常上課」改成只有考試節次不上課。'], ['休業式', (s) => `上午照常上課，只有下午${pmText(s.amLast)}不列入。`], ['待確認', '從行事曆檔匯入但看不出那天上不上課的項目，採用前都算照常上課（按「修改」→「儲存並採用」，或勾選後整批採用）。']] },
  moves: { items: [['匯入調課單', '每週把學校的調課單（Word .docx、文字型 PDF 或 ZIP 壓縮檔）匯入，系統依日期節次核對全校課表；較新的單自動取代先前的單（發單日較晚；同一天或沒寫看後匯入）。電腦上也可以把檔案直接拖進視窗。'], ['待確認', '調課單和課表對不上的會列出來，確認前照原課表計算。'], ['問題清單', '調課單的問題逐條列在本頁上方，按「展開處理」就地處理。'], ['都匯入了', '本學期調課單都匯入後按「確認都匯入了…」，下載正式報告時才不會再問。']] },
  leave: { items: [['缺曠紀錄', '匯入學務處系統匯出的缺曠檔（.xls、.xlsx）；同一段日期重複匯入會自動合併。'], ['缺課怎麼算', (s) => `曠課、事假（評量辦法第25條）與缺（本校規定），在${periodsText(countedPeriodsOf(s))}才計入缺課；病假、公假等不計入。${MISSING_RULE}。`], ['週課表補登', '點名不確實時，在週課表直接補登學生出缺，補登疊在匯入的紀錄上。']] },
  overview: { items: [['能不能定案', '影響結論的事都處理完才能定案；只是可再核對的事不影響結論。'], ['算法', '正式判定依設定裡選的算法，其他算法只供參考試算。'], ['下載', '缺課明細表、預警單、班級總表以班為單位；全校時每班一個資料夾。'], ['符號', '✓ 沒問題，! 要注意或預警，✕ 已達 1/3（要 0 分）。']] },
  roll: { items: [['補登', '點一格切換出缺；補登的紀錄疊在學務處的缺曠檔上，不會改到匯入的原始資料，可隨時改回。'], ['範圍', '要補登哪一班，在頁首「目前查看」切換。']] },
  settings: { items: [['立即重算', '改了設定所有判定立即重算，報表會記下用的規則。'], ['還原', '每個設定分頁最上方有「本頁還原預設值」；改過的項目標「已改過」，也可以單項還原。']] },
  student: { items: [['還差幾節達 0 學分', '再缺幾節就達到全學期應出席節數的 1/3。達到者依評量辦法第25條，該科目學期學業成績以零分計算，因此拿不到學分；實際成績與學分由學校核定。'], ['算法', '正式判定依設定裡選的算法；其他算法的數字只供參考。'], ['回到原頁', '左上角「回」會回到你點進來的那一頁。']] },
};
HELP.subject = HELP.student;

/** 右側說明欄 */
export function helpSide(key, data) {
  const h = HELP[key];
  if (!h) return '';
  return html`<div class="side-back no-print" data-action="help-close"></div>
  <aside class="drawer help-side no-print" role="dialog" aria-modal="true" aria-labelledby="help-side-title">
    <header class="todo-side-head"><h2 id="help-side-title" tabindex="-1">這頁怎麼用</h2>
      <button type="button" class="btn sm ghost" data-action="help-close" aria-label="關閉說明">✕</button></header>
    ${DONE_WHEN[key] ? html`<section class="help-item"><h3>這一步要做到</h3><p>${DONE_WHEN[key]}。</p></section>` : ''}
    ${h.items.map(([t, d]) => html`<section class="help-item"><h3>${t}</h3><p>${typeof d === 'function' ? d(data?.settings ?? {}) : d}</p></section>`)}
    <p class="small muted">這裡只放說明，所有功能都在頁面上。</p>
  </aside>`;
}

/** 標題下的算法標示（設計稿第 9 項）：各頁只顯示用哪一種，要改到計算設定 */
export function modeTag(app) {
  return html`<span class="mode-tag no-print">依「${modeLabel(officialOf(app.data))}」（正式）<a href="#/settings?tab=rules">改算法</a></span>`;
}

/** 空白狀態兩張選擇卡：建議做法（accent 框＋建議標籤）與替代做法 */
export function choiceCards(recommended, alternative) {
  return html`<div class="choices">
    <section class="card choice rec"><div class="card-head"><h3>${recommended.title}</h3><span class="pill ok">建議</span></div>
      <p class="small muted">${recommended.desc}</p>${recommended.body ?? ''}<div class="actions">${recommended.action}</div></section>
    <section class="card choice"><h3>${alternative.title}</h3>
      <p class="small muted">${alternative.desc}</p>${alternative.body ?? ''}<div class="actions">${alternative.action}</div></section>
  </div>`;
}

/** 選檔按鈕：選好檔案就開預覽對話框（DESIGN.md §1 第 5 條）；調課單、缺曠檔可以一次選多個 */
/** 課表、調課單一律收 Word 和 PDF */
const ACCEPT = { tt: '.docx,.pdf,.zip', mv: '.docx,.pdf,.zip' };
/** primary：true＝主要按鈕、'ghost'＝選單裡的項目、false＝一般 */
export function fileButton(kind, label, accept, primary = false) {
  return html`<label class="btn ${primary === 'ghost' ? 'ghost' : primary ? 'primary' : ''}">${icon('upload', 18)} ${label}<input type="file" class="hidden" accept="${ACCEPT[kind] ?? accept}" data-action="import-file" data-kind="${kind}" ${MULTI_KINDS.has(kind) ? 'multiple' : ''}></label>`;
}

/** 還沒開始時缺的是什麼 */
const TODO_NEED = { classes: '匯入學生名冊', timetable: '匯入全校課表', calendar: '設定學期日期', moves: '匯入調課單，或確認本學期沒有調課', leave: '匯入缺曠紀錄' };
/** 「還差」要連到哪裡；沒有列的就是本頁上方 */
// 調課單的問題清單就在調課單頁（2026-12-29 第五批第 2 項），不再跳到「待處理」
const fixRoute = (s) => (s.state !== 'attn' ? s.route : s.summary === '學分合計不符' ? '#/settings' : s.key === 'leave' && s.summary.endsWith('件待處理') ? '#/todo' : s.route);

/** 每一步要做到什麼（免學習方案第 2 點） */
const DONE_WHEN = {
  classes: '要檢核的班都匯入了學生名冊', timetable: '每班都有課表，學分合計符合規定', calendar: '開學日、休業式都填好，會扣節的固定行事都有日期，行事曆項目沒有待確認',
  moves: '沒有待處理的調課單問題', leave: '缺曠紀錄已匯入，而且驗算一致', overview: '影響結論的事都處理完，結果才能定案',
};
/** 有資料但還沒完成時，狀態列的標題 */
const INFO_TITLE = { leave: '還沒匯入缺曠檔', timetable: '課表還不齊' };
/** 還沒開始時，「現在該做什麼」寫的那一句 */
const NOT_YET = {
  classes: ['還沒有學生名冊', '匯入學生名冊'], timetable: ['還沒有課表', '匯入全校課表'], calendar: ['還沒設定學期日期', '設定學期與行事曆'],
  moves: ['還沒匯入調課單', '匯入調課單，或確認沒有調課'], leave: ['還沒有缺曠紀錄', '匯入缺曠紀錄'],
};
const complete = (s) => s.state === 'done' || s.state === 'info';

/** 依資料狀態只挑一件事（免學習方案第 1 點）。回傳 { text, label, href } */
export function nextTask(flow, open = 0, final = null) {
  const step = flow.steps.find((s) => !complete(s));
  // 課表不齊：結果是暫定的，不能寫「資料都到齊了」
  if (!open && ['temp', 'none'].includes(final?.key) && step?.state !== 'todo') return { text: '課表還不齊，結果是暫定的', label: '到課表匯入', href: '#/timetable' };
  // 影響結論的事都處理完了：就是可以定案，剩下的只是可再核對
  if (final?.ok && step?.state !== 'todo') return { text: open ? `可以定案了（另有 ${open} 件可再核對）` : '可以定案了', label: '下載缺課明細表', href: '#/home' };
  if (step?.state === 'todo') return { text: NOT_YET[step.key][0], label: NOT_YET[step.key][1], href: step.route };
  if (step) {
    const href = fixRoute(step);
    return { text: `第 ${step.num} 步${step.label}：${step.summary}`, label: href === '#/todo' ? '去處理' : href === '#/settings' ? '到設定修正' : `到第 ${step.num} 步`, href };
  }
  if (open) return { text: `有 ${open} 件待處理`, label: '去處理', href: '#/todo' };
  return { text: '資料都到齊了', label: '看檢核結果', href: '#/home' };
}

/**
 * 頂端一行待辦（設計稿第 13 項）：只有在有事時出現，待處理頁是唯一的待辦清單。
 * final.ok＝影響結論的事都處理完，剩下的只是可再核對。
 */
/** 第 10 項：頁首固定「待處理 N」按鈕（儲存狀態旁）：有事橘色、沒事灰色；取代每頁那一行「還有 N 件…」 */
export function todoButton(issues, open = false, school = null) {
  const n = issues?.open.length ?? 0;
  const more = school != null && school > n;
  const title = more ? `目前範圍 ${n} 件，全校 ${school} 件，點開看是哪幾件` : n ? `還有 ${n} 件要處理，點開看是哪幾件` : '目前沒有要處理的事';
  return html`<button type="button" class="btn sm todo-btn${n || more ? ' has' : ''}" data-action="ui-toggle" data-key="todoSide" aria-expanded="${!!open}" aria-haspopup="dialog" title="${title}">待處理 <b>${n}</b>${more ? html`<span class="todo-all">（全校 ${school}）</span>` : ''}</button>`;
}

/** 第 10 項：點「待處理 N」打開的側邊清單：依步驟分組，每件都能直接跳到那一筆 */
export function todoSide(issues, { stepOf, hrefOf, school = null }) {
  const open = issues?.open ?? [];
  const groups = [...STEPS, RESULT].map((s) => ({ s, items: open.filter((it) => stepOf(it) === s.key) })).filter((g) => g.items.length);
  return html`<div class="side-back no-print" data-action="ui-toggle" data-key="todoSide"></div>
  <aside class="drawer todo-side no-print" role="dialog" aria-modal="true" aria-labelledby="todo-side-title">
    <header class="todo-side-head"><h2 id="todo-side-title" tabindex="-1">待處理（${open.length} 件）</h2>
      <button type="button" class="btn sm ghost" data-action="ui-toggle" data-key="todoSide" aria-label="關閉待處理清單">✕</button></header>
    ${open.length ? groups.map(({ s, items }) => html`<section class="todo-side-group">
        <h3><span class="num attn" aria-hidden="true">${s.num}</span> ${s.label} <small>${items.length} 件</small></h3>
        <ul>${items.map((it) => html`<li><a href="${hrefOf(it)}" data-action="todo-side-go">${it.title}${it.detail ? html`<small>${it.detail}</small>` : ''}<span class="go">前往 ›</span></a></li>`)}</ul>
      </section>`)
    : html`<p class="muted">${school > 0 ? '目前範圍沒有要處理的事。' : '目前沒有要處理的事。'}</p>`}
    ${school != null && school > open.length ? html`<div class="note warn">! 全校共 ${school} 件，這裡只列目前範圍的。<button type="button" class="btn sm" data-action="todo-school">看全校 ${school} 件</button></div>` : ''}
    <p class="small"><a href="#/todo" data-action="todo-side-go">看完整待處理頁（含已處理的）›</a></p>
  </aside>`;
}

/** 第 10 項：下載報告／總表時還有未處理項目，跳一次確認並列出 */
export function openAskDialog(app) {
  const ask = app.ui.openAsk;
  if (!ask) return '';
  const shown = ask.list.slice(0, 8);
  return html`<div class="dialog-back no-print"><section class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="open-ask-title">
    <header><h2 id="open-ask-title" tabindex="-1">還有 ${ask.list.length} 件沒處理，仍要下載嗎？</h2></header>
    <div class="body">
      <ul class="open-ask-list">${shown.map((it) => html`<li>${it.title}</li>`)}${ask.list.length > shown.length ? html`<li class="muted">等 ${ask.list.length} 件</li>` : ''}</ul>
      <p class="small muted">這些項目可能讓報告的數字還不是最後結果。這次確認後，同樣的資料不會再問。</p>
    </div>
    <footer><button type="button" class="btn" data-action="open-ask-no">取消</button>
      <button type="button" class="btn" data-action="open-ask-list">先去處理</button>
      <button type="button" class="btn primary" data-action="open-ask-yes">仍要下載</button></footer>
  </section></div>`;
}

/** 頂部只用文字寫檢核對象人數；設定在第 1 步（第三批回饋第 03 項） */
export function scopeText(data) {
  if (!data.classes.length) return '';
  const total = data.classes.reduce((n, c) => n + trackedStudents(c).length, 0);
  return html`<span class="scope-text"><a class="small" href="#/classes" title="${scopeDetail(data)}" data-action="close-menu">檢核對象 ${total} 人</a></span>`;
}

/**
 * 頂部第一列的目前班級選單（DESIGN.md §3）：全校與各年級（檢核結果、待處理有）、各年級的班
 * @param {{ label?: string, allowCross?: boolean, cross?: boolean }} opts
 */
/**
 * 頁首「目前查看」選單（2026-12-28 第 1 項定案）：預設檢核全校，選單只決定「看哪裡」。
 * 第一項固定「全校」，接著依年級分組：每組先「整個年級」，再列課表裡有的每一班。
 */
export function classSelect(data, { label = '班級', allowCross = false, cross = false, range = null, id = 'class-switch', teachers = false } = {}) {
  const others = Object.entries(data.school?.classes ?? {}).filter(([k]) => !data.classes.some((c) => c.classKey === k));
  if (!data.classes.length && !others.length) return '';
  const isCross = allowCross && cross;
  const people = (list) => list.reduce((n, c) => n + trackedStudents(c).length, 0);
  const rows = [
    ...data.classes.map((c) => ({ g: gradeOfClass(data, c), name: c.name, value: c.id, cls: c })),
    ...others.map(([k, sc]) => ({ g: normGrade(sc.grade) ?? gradeOfName(data, sc.className) ?? 0, name: sc.className, value: `school:${k}`, cls: null, school: sc })),
  ].sort((a, b) => compareClassName(a.name, b.name));
  const grades = [1, 2, 3, 0].map((g) => ({ g, list: rows.filter((r) => r.g === g) })).filter((x) => x.list.length);
  // #501：頁首「目前查看」寫「班名（姓名師）」；查不到導師只寫班名
  const label_ = (r) => { const t = teachers ? homeroomOf(data, r.cls ?? r.school) : ''; return t ? `${r.name}（${t}師）` : r.name; };
  const opt = (r) => html`<option value="${r.value}" ${!isCross && r.cls && r.cls.id === data.currentClassId ? 'selected' : ''}>${label_(r)}</option>`;
  const all = trackedClasses(data);
  const inGrade = (g) => all.filter((c) => gradeOfClass(data, c) === g);
  return html`<select id="${id}" class="class-pick" data-action="class-switch" aria-label="${label}" title="${label}">
    ${!isCross && !data.classes.some((c) => c.id === data.currentClassId) ? html`<option value="" disabled selected>選一班</option>` : ''}
    <option value="__all__" ${isCross && range?.grade == null ? 'selected' : ''}>全校（${people(all)} 人）</option>
    ${grades.map(({ g, list }) => html`<optgroup label="${GRADE_NAMES[g]}">
      ${grades.length > 1 && g ? html`<option value="__grade:${g}" ${isCross && range?.grade === g ? 'selected' : ''}>整個${GRADE_NAMES[g]}（${people(inGrade(g))} 人）</option>` : ''}
      ${list.map(opt)}
    </optgroup>`)}
  </select>`;
}
