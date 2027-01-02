// 設定頁「我的規則」（#319，DESIGN.md §43；模擬頁 修正規則.html、修正規則-補充.html）
import { fileLabel } from '../filebtn.js';
import { editRule, removeRule, ruleLevel, rulesLogOf, rulesOf, setRuleOn } from '../rules.js';
import { noOf } from '../attendance.js';
import { ruleUsage } from '../ruleuse.js';
import { currentVerdicts } from '../verdicts.js';
import { ATTENDANCE_TYPE_LABELS } from '../../src/attendance/engine.js';
import { USER_FIELDS } from '../../src/import/clean.js';
import { html } from '../ui.js';

const GROUPS = [
  [3, '改「是誰」或「算不算」', '學生對應每份新檔案都要確認'],
  [2, '改「哪一班、哪一科」', ''],
  [1, '只改寫法', '直接生效'],
];
const LEVEL_TEXT = { safe: '未達', remind: '提醒', near: '接近', all: '已達' };
const ACT_TEXT = { apply: '套用', add: '新增', edit: '修改', delete: '刪除', off: '停用', on: '啟用' };
const VERB = { off: '停用', on: '啟用', delete: '刪除', edit: '修改' };

const classByKey = (data, key) => data.classes.find((c) => c.classKey === key);
const classNameOf = (data, key) => classByKey(data, key)?.name ?? data.school?.classes?.[key]?.className ?? key;
const studentText = (data, classKey, no) => {
  const s = classByKey(data, classKey)?.students?.find((x) => noOf(x.studentNo) === noOf(no));
  return s ? `${s.seat ?? ''} 號 ${s.name}（${s.studentNo}）` : no;
};

/** 一條規則的內容：[寫法, 改成什麼, 適用範圍] */
export function ruleText(data, r) {
  if (r.kind === 'student') return [`學號 ${r.match}`, studentText(data, r.scope.classKey, r.to), `${classNameOf(data, r.scope.classKey)}・缺曠檔`];
  if (r.kind === 'class') return [`班名 ${r.match}`, classNameOf(data, r.to), '缺曠檔、名單'];
  if (r.kind === 'code') return [`代碼 ${r.match}`, ATTENDANCE_TYPE_LABELS[r.to] ?? r.to, `${r.scope.classKey ? classNameOf(data, r.scope.classKey) : '全校'}・缺曠檔`];
  if (r.kind === 'subject') return [`科目寫法 ${r.match}`, r.to, `${classNameOf(data, r.scope.classKey)}・調課單`];
  if (r.kind === 'header') return [`欄名 ${r.match}`, USER_FIELDS[r.to] ?? r.to, '缺曠檔、名單'];
  if (r.kind === 'skip') return [`開頭「${r.match}」的列`, '略過', '缺曠檔'];
  return [`姓名 ${r.match}`, r.to, '缺曠檔'];
}
const oneLine = (data, r) => { const [a, b] = ruleText(data, r); return `${r.id.toUpperCase()}　${a}＝${b}`; };

const dateOf = (at) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()}`; };
const timeOf = (at) => { const d = new Date(at); return Number.isNaN(d.getTime()) ? '' : `${dateOf(at)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const sourceOf = (from = {}) => [dateOf(from.at), from.file ? `${from.file}${from.row ? ` 第 ${from.row} 列` : ''}` : from.by, '新增'].filter(Boolean).join(' ');

function changed(data, id, act, to) {
  if (act === 'delete') return removeRule(data, id, to);
  if (act === 'edit') return editRule(data, id, to);
  return setRuleOn(data, id, act === 'on');
}

/** 照這個動作做了之後，判定會變的科目：在資料副本上試做，不動原資料 */
export function ruleImpact(data, id, act, to) {
  const next = structuredClone(data);
  changed(next, id, act, to);
  const before = currentVerdicts(data);
  const after = currentVerdicts(next);
  const keys = new Set([...Object.keys(before.items), ...Object.keys(after.items)]);
  return [...keys].flatMap((k) => {
    const a = before.items[k], b = after.items[k];
    if (a && b && a.every((v, i) => v === b[i])) return [];
    const { className, seat, name, subject } = before.info.get(k) ?? after.info.get(k);
    return [{ who: `${className} ${seat ?? ''} 號 ${name}・${subject}`, before: a, after: b }];
  });
}
export const applyRuleChange = (data, { id, act, to }) => changed(data, id, act, act === 'delete' ? oneLine(data, rulesOf(data).find((r) => r.id === id) ?? { id, scope: {} }) : to);

const usageText = (data, r) => {
  const u = ruleUsage(data, r);
  if (!u) return '';
  return u.unused ? '・最近沒用到' : u.last == null || r.kind === 'header' ? '' : `・最近用 ${u.last} ${u.unit ?? '格'}`;
};

function ruleRow(data, r) {
  const [a, b, scope] = ruleText(data, r);
  const off = r.on === false;
  const btn = (act, label) => html`<button class="btn sm" data-action="rule-ask" data-id="${r.id}" data-act="${act}" aria-label="${label} ${oneLine(data, r)}">${label}</button>`;
  return html`<div class="rule-row ${off ? 'muted' : ''}">
    <span><strong>${r.id.toUpperCase()}</strong>　${a} → ${b}${off ? html` <span class="pill">已停用</span>` : ''}<br><span class="small muted">${scope}・${sourceOf(r.from)}${usageText(data, r)}</span></span>
    <span class="actions">${off ? btn('on', '啟用') : btn('off', '停用')}${r.kind === 'skip' ? '' : btn('edit', '修改')}${btn('delete', '刪除')}</span>
  </div>`;
}

export function myRulesCard(app) {
  const data = app.data;
  const list = rulesOf(data);
  return html`<section class="card">
    <h2>我的規則（${list.length} 條）</h2>
    <div class="actions">${list.length ? html`<button class="btn" data-action="rules-export">${fileLabel('rules')}</button>` : ''}
      <label class="btn">匯入規則<input type="file" class="hidden" accept=".json,application/json" data-action="rules-file"></label>
      <button class="btn" data-action="rule-log">規則紀錄</button></div>
    ${list.length ? GROUPS.map(([level, title, note]) => {
      const rows = list.filter((r) => ruleLevel(r) === level);
      return rows.length ? html`<h3>${title}${note ? html` <span class="small muted">${note}</span>` : ''}</h3>${rows.map((r) => ruleRow(data, r))}` : '';
    }) : html`<p class="muted">還沒有任何規則。改過一次並記住的修正會列在這裡。</p>`}
  </section>`;
}

const dialog = (title, body, foot) => html`<div class="dialog-back">
  <section class="dialog" role="dialog" aria-modal="true" aria-labelledby="rule-dlg-title">
    <header><h2 id="rule-dlg-title">${title}</h2></header>
    <div class="body">${body}</div>
    <footer>${foot}</footer>
  </section></div>`;
const close = (label = '取消', primary = false) => html`<button class="btn ${primary ? 'primary' : ''}" data-action="rule-dlg-close">${label}</button>`;

/** 「改成什麼」的輸入欄 */
function toField(data, r) {
  const select = (options) => html`<select id="rule-to" aria-label="改成什麼">${options.map(([v, l]) => html`<option value="${v}" ${v === r.to ? 'selected' : ''}>${l}</option>`)}</select>`;
  if (r.kind === 'student') return select((classByKey(data, r.scope.classKey)?.students ?? []).filter((s) => s.studentNo).map((s) => [noOf(s.studentNo), `${s.seat ?? ''} 號 ${s.name}（${s.studentNo}）`]));
  if (r.kind === 'class') return select(data.classes.map((c) => [c.classKey, c.name]));
  if (r.kind === 'code') return select(Object.entries(ATTENDANCE_TYPE_LABELS));
  if (r.kind === 'header') return select(Object.entries(USER_FIELDS));
  return html`<input type="text" id="rule-to" value="${r.to}" aria-label="改成什麼">`;
}

export function rulesDialog(app) {
  const d = app.ui.rulesDlg;
  if (!d) return '';
  const data = app.data;
  if (d.kind === 'log') {
    const rows = [...rulesLogOf(data)].reverse();
    return dialog('規則紀錄', rows.length ? rows.map((l) => {
      const r = rulesOf(data).find((x) => x.id === l.rule);
      const what = l.act === 'delete' && l.note ? l.note : r ? oneLine(data, r) : l.rule.toUpperCase();
      const used = l.act === 'apply' && l.unit !== '欄' ? `　${l.cells} ${l.unit ?? '格'}${l.confirmed ? '（已確認）' : ''}` : '';
      return html`<p><span class="small muted">${timeOf(l.at)}</span><br>${ACT_TEXT[l.act] ?? l.act} ${what}${used}</p>`;
    }) : html`<p class="muted">還沒有紀錄。</p>`, close('關閉'));
  }
  if (d.kind === 'imported') {
    const { added, same, conflicts } = d.result;
    return dialog('已匯入規則清單', html`<p>新增 ${added} 條，${same} 條原本就有。</p>
      ${conflicts.length ? html`<div class="note warn"><strong>! ${conflicts.length} 條和現有規則不同，保留現有的</strong>${conflicts.map((c) => html`<br>${ruleText(data, c)[0]}：匯入檔＝${ruleText(data, c)[1]}`)}<br>要改的話在清單按「修改」。</div>` : ''}
      <p class="small muted">姓名改正和學生對應不會匯出，也不會匯入。</p>`, close('知道了', true));
  }
  const r = rulesOf(data).find((x) => x.id === d.id);
  if (!r) return '';
  if (d.kind === 'edit') {
    const [a] = ruleText(data, r);
    return dialog(`修改 ${r.id.toUpperCase()}`, html`<p>${a} 改成：</p>${toField(data, r)}
      <p class="small muted">${r.kind === 'student' ? '姓名相同才會套用。' : ''}${r.kind === 'student' || r.kind === 'class' ? '改了之後，之前確認過的檔案要重新確認。' : '原始寫法打錯就刪掉重記。'}</p>`,
    html`${close()}<button class="btn primary" data-action="rule-ask" data-id="${r.id}" data-act="edit-preview">看會改變什麼</button>`);
  }
  const lost = d.impact.filter((x) => x.before?.[0] === 'all' && x.after && x.after[0] !== 'all').length;
  const held = d.impact.filter((x) => !x.after).length;
  const cell = (v) => (v ? `缺 ${v[1]}／${v[2]} ${LEVEL_TEXT[v[0]]}` : '暫停判定');
  return dialog(`${VERB[d.act]} ${oneLine(data, r)}？`, html`<p>${r.kind === 'header' || r.kind === 'skip' ? '只影響之後匯入的檔；已經匯入的檔照匯入時的讀法，不會改變。' : '原始檔案內容不會改，用原始內容重新整理。'}</p>
    ${d.impact.length ? d.impact.map((x) => html`<p><strong>${x.who}</strong><br>${x.before ? cell(x.before) : '暫停判定'} → ${cell(x.after)}</p>`) : html`<p class="muted">目前沒有任何判定會改變。</p>`}
    ${lost ? html`<div class="note warn">! 有 ${lost} 科從「已達」變成「未達」，請確認不是規則原本是對的。</div>` : ''}
    ${held ? html`<div class="note warn">! 有 ${held} 科會改成暫停判定。</div>` : ''}`,
  html`${close()}<button class="btn primary" data-action="rule-apply">${VERB[d.act]}</button>`);
}
