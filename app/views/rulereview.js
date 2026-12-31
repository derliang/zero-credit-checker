// 匯入缺曠預覽的修正規則區塊（#319，DESIGN.md §43；模擬頁 修正規則.html ①）。
import { html } from '../ui.js';
import { noChoices, noReadPicks, readFilesOf, readReview, ruleReview, studentNoChoices } from '../rulepicks.js';
import { ruleStamp } from '../rules.js';
import { ATTENDANCE_TYPE_LABELS } from '../../src/attendance/engine.js';
import { USER_FIELDS } from '../../src/import/clean.js';

const BLOCKED = {
  name: '檔案的姓名和名單不同', class: '檔案的班級和規則不同', owned: '這個學號現在是名單上另一位的',
  many: '有一個以上的學號指到同一位', target: '規則指的對象不在名單上',
  seatover: '檔案的座號超過那班人數', known: '這個班級寫法名單上是別班', offday: '這個代碼出現在假日或週末',
};
const who = (cls, s) => `${cls.name}${s.seat ? ` ${s.seat} 號` : ''} ${s.name ?? ''}`;
const code = (r) => r.id.toUpperCase();
/** 欄名、略過列規則的內容 */
const readText = (kind, match, to) => (kind === 'header' ? html`欄名 <code>${match}</code> → ${USER_FIELDS[to]}` : html`略過「<code>${match}</code>」開頭的列`);
const isRead = (kind) => kind === 'header' || kind === 'skip';
const ruleText = (data, r, cls) => (isRead(r.kind) ? readText(r.kind, r.match, r.to) : r.kind === 'class'
  ? html`班名 <code>${r.match}</code> → ${cls?.name ?? data.classes.find((c) => c.classKey === r.to)?.name ?? r.to}`
  : r.kind === 'code' ? html`代碼 <code>${r.match}</code> ＝${ATTENDANCE_TYPE_LABELS[r.to]}`
    : html`學號 <code>${r.match}</code> ＝ <code>${r.to}</code>`);

function confirmList(list) {
  if (!list.length) return '';
  const counts = list.some((x) => x.rule.kind === 'code');
  const text = (x) => (x.rule.kind === 'code'
    ? html`${code(x.rule)}　代碼 <code>${x.rule.match}</code>＝${ATTENDANCE_TYPE_LABELS[x.rule.to]}（限${x.cls.name}）　${x.cells} 格<br><span class="small muted">沒確認前，這 ${x.cells} 格算「看不懂」，相關學生暫停判定。</span>`
    : html`${code(x.rule)}　學號 <code>${x.rule.match}</code>＝${who(x.cls, x.student)}　${x.cells} 格<br><span class="small muted">姓名相同才套用。沒確認前，${x.student.name ?? '這位學生'}各科暫停判定。</span>`);
  return html`<div class="note warn rule-confirm"><span class="strong">這 ${list.length} 條規則會改到「是誰」${counts ? '或「算不算」' : ''}，確認後這份檔案才套用</span>
    ${list.map((x) => html`<label class="check"><input type="checkbox" data-action="att-rule" data-level="3" data-stamp="${ruleStamp(x.rule)}" ${x.checked ? 'checked' : ''}> <span>${text(x)}</span></label>`)}</div>`;
}

const KEPT = { leave: '節次欄有假別代碼，這是缺曠資料', data: '這一列有學號和日期，是缺曠資料' };

function blockedList(data, list, kept = [], many = false) {
  if (!list.length && !kept.length) return '';
  return html`<div class="note warn"><span class="pill warn">! 規則沒有套用</span>
    <ul class="att-list">${list.map((x) => html`<li class="small">${code(x.rule)}　${ruleText(data, x.rule)}：${BLOCKED[x.why]}。</li>`)}${kept.slice(0, 5).map((x) => html`<li class="small">${x.rule ? html`${code(x.rule)}　` : ''}${many ? `「${x.file}」` : ''}第 ${x.row} 列符合開頭文字，但${KEPT[x.why]}，沒有略過。</li>`)}${kept.length > 5 ? html`<li class="small muted">⋯ 另外 ${kept.length - 5} 列</li>` : ''}</ul>
    <span class="small muted">規則在「設定 → 我的規則」查看、停用或修改。</span></div>`;
}

/** 依你的規則整理；unit＝缺曠檔算「格」、名單算「人」；act＝按鈕的動作 */
export function appliedList(data, list, { unit = '格', act = 'att-rule-off' } = {}) {
  if (!list.length) return '';
  const cells = list.reduce((n, x) => n + (x.on && !isRead(x.rule.kind) ? x.cells : 0), 0);
  // 欄名規則不寫數量；略過列寫列數
  const amount = (x) => (x.rule.kind === 'header' ? '' : x.rule.kind === 'skip' ? (x.on ? `　${x.cells} 列` : '') : `　${x.cells} ${unit}`);
  const state = (x) => {
    if (x.on) return '';
    return html`　<span class="pill warn">${x.surge ? `! 這次 ${x.surge.cells} 格，平常約 ${x.surge.usual} 格，先不套用` : '! 這次不用'}</span>`;
  };
  return html`<details class="rule-applied" ${list.some((x) => !x.on) ? 'open' : ''}><summary class="pick-row">依你的規則整理 ${list.filter((x) => x.on).length} 條${cells ? `、${cells} ${unit}` : ''}</summary>
    ${list.map((x) => html`<div class="rule-pick"><span>${code(x.rule)}　${ruleText(data, x.rule, x.cls)}${amount(x)}${state(x)}</span>
      <button class="btn small" data-action="${isRead(x.rule.kind) ? 'read-off' : act}" data-key="${ruleStamp(x.rule)}" data-value="${x.on ? '' : '1'}">${x.on ? '這次不要用' : x.surge ? '照樣使用' : '改回使用'}</button></div>`)}</details>`;
}

/** 這次指定的欄名與略過字樣：勾「以後都這樣」套用時記成規則 */
export function readPickList(list) {
  return list.map((x) => html`<div class="rule-pick"><span>${readText(x.kind, x.match, x.to)}${x.kind === 'skip' ? `　${x.rows} 列` : ''}</span>
    <span class="rule-pick-do"><label class="check"><input type="checkbox" data-action="read-keep" data-group="${x.kind === 'skip' ? 'skip' : 'cols'}" data-key="${x.match}" ${x.keep ? 'checked' : ''}> 以後都這樣</label>
      <button class="btn small" data-action="read-drop" data-group="${x.kind === 'skip' ? 'skip' : 'cols'}" data-key="${x.match}">取消指定</button></span></div>`);
}

/** 缺曠檔沒認到學號欄：可以指定是哪一欄，不指定也能照舊匯入（模擬頁 ②） */
function studentNoAsk(app, choices) {
  if (!choices.length) return '';
  return html`<div class="note warn"><strong>! 請確認</strong><br>缺曠檔沒認到學號欄，改用班級＋座號對名單。
    <span class="rule-pick-do"><select class="btn" data-action="att-no-col" aria-label="學號是哪一欄"><option value="">沒有這一欄</option>${choices.map((c) => html`<option value="${c.title}">${c.letter} 欄「${c.title}」${c.sample === '' ? '' : `・例 ${c.sample}`}</option>`)}</select>
    <label class="check"><input type="checkbox" data-action="att-no-keep" ${app.ui.imp.noKeep === false ? '' : 'checked'}> 以後都這樣</label></span></div>`;
}

export function unknownList(classes, list, { unit = '格', prefix = 'att' } = {}) {
  if (!list.length) return '';
  const rows = list.map((x) => html`<div class="rule-pick"><span class="strong">看不懂的班名 <code>${x.writing}</code>　${x.cells} ${unit}</span>
    <span class="rule-pick-do"><select class="btn" data-action="${prefix}-class-as" data-key="${x.writing}" aria-label="${x.writing} 對應的班級"><option value="">不指定</option>${classes.map((c) => html`<option value="${c.classKey}" ${x.pick?.to === c.classKey ? 'selected' : ''}>${c.name}</option>`)}</select>
      ${x.pick ? html`<label class="check"><input type="checkbox" data-action="${prefix}-class-keep" data-key="${x.writing}" ${x.pick.keep ? 'checked' : ''}> 以後都這樣</label>` : ''}</span></div>`);
  // 全校匯出的檔可能有很多班不在名單上：多的時候收起來
  return list.length > 3 && !list.some((x) => x.pick)
    ? html`<details><summary class="pick-row">看不懂的班名 ${list.length} 個（名單上沒有這些班就不用處理）</summary>${rows}</details>`
    : rows;
}

function similarList(list) {
  return list.map((x) => html`<div class="rule-pick"><span><span class="strong">名單沒有 <code>${x.st.studentNo}</code></span>，同班有同名的 ${who(x.cls, x.student)}（${x.student.studentNo}）　${x.cells} 格</span>
    <span class="rule-pick-do"><button class="btn" data-action="att-same-pick" data-key="${x.key}" aria-pressed="${x.pick ? 'true' : 'false'}" data-value="${x.pick ? '' : JSON.stringify({ classKey: x.cls.classKey, match: x.st.studentNo, to: x.student.studentNo })}">${x.pick ? '✓ 已記成同一位（取消）' : '記成同一位'}</button>
      ${!x.pick ? '' : x.taken ? html`<span class="small muted">${x.taken}這次只用在這份匯入。</span>` : html`<label class="check"><input type="checkbox" data-action="att-same-keep" data-key="${x.key}" ${x.pick.keep ? 'checked' : ''}> 以後都這樣</label>`}</span></div>`);
}

function codeList(list) {
  return list.map((x) => html`<div class="rule-pick"><span class="strong">看不懂的代碼 <code>${x.code}</code>（${x.cls.name}）　${x.cells} 格</span>
    <span class="rule-pick-do"><select class="btn" data-action="att-code-as" data-key="${x.key}" aria-label="${x.cls.name}的代碼 ${x.code} 是哪一種假別"><option value="">不指定</option>${Object.entries(ATTENDANCE_TYPE_LABELS).map(([v, l]) => html`<option value="${v}" ${x.pick?.to === v ? 'selected' : ''}>${l}</option>`)}</select>
      ${x.pick ? html`<label class="check"><input type="checkbox" data-action="att-code-keep" data-key="${x.key}" ${x.pick.keep ? 'checked' : ''}> 以後都這樣</label>` : ''}</span></div>`);
}

export function ruleBlock(app, items) {
  const r = ruleReview(app.data, items, app.ui.impAttRules ?? noChoices());
  const read = readReview(app.data, readFilesOf(items), app.ui.imp?.readPicks ?? noReadPicks());
  const noCol = studentNoChoices(items);
  if (![...Object.values(r), ...Object.values(read), noCol].some((x) => x.length)) return '';
  return html`<div class="rule-review">${studentNoAsk(app, noCol)}${confirmList(r.confirm)}${blockedList(app.data, r.blocked, read.kept, items.length > 1)}${appliedList(app.data, [...read.applied, ...r.applied])}${readPickList(read.picked)}${unknownList(app.data.classes, r.unknown)}${similarList(r.similar)}${codeList(r.codes)}</div>`;
}
