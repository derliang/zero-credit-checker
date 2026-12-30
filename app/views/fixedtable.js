// 固定行事表（清單第 20 項，設計稿 固定行事表-設計稿.html，使用者 2026-12-28 核准）
// 放在學期卡和扣除清單中間：依「學期、國定假日、定期考、模擬考、自訂、使用者自填」分組；
// 每列：固定項目、適用、扣節、日期、來源、操作。改日期與新增項目用對話框。
import { html, raw, esc, fmtDate, officialOf } from '../ui.js';
import { pickAll } from '../pickall.js';
import { GROUPS, BUILTIN_ITEMS, fixedCounts, dateRuns, termName, itemsFor } from '../../src/fixed-events.js';
import { fixedRows, termOf, isRange, markTypeOfItem, NOTE_MAX } from '../fixed.js';
import { modeRulesOf } from '../model.js';
import { MODE_LABELS } from '../../src/constants.js';
import { fileButton } from './shell.js';

const ICS = '.ics,text/calendar';
const GRADE = { 1: '高一', 2: '高二', 3: '高三' };
export const SOURCE = {
  cal: ['從行事曆讀到', 'src-cal'], rule: ['依規定推算', 'src-rule'], manual: ['手動填', 'src-manual'],
  miss: ['缺日期', 'src-miss'], none: ['本學期沒有', 'src-none'],
};
export const FILTERS = [['', '全部', 'all'], ['filled', '已填', 'filled'], ['missing', '缺日期', 'missing'], ['unsure', '待確認有沒有', 'unsure']];

const gradesText = (it) => (it.user ? '依實際' : !it.grades ? '全校' : it.grades.map((g) => GRADE[g]).join('、'));
function run(ps) {
  if (!ps?.length) return '';
  const contiguous = ps.at(-1) - ps[0] === ps.length - 1;
  return contiguous ? `${ps[0]}～${ps.at(-1)}` : ps.join('、');
}
/** 扣節欄：依目前的正式算法寫實際扣不扣（使用者 2026-12-29） */
export function deductText(r, data) {
  const it = r.item;
  const sem = data.semester;
  if (it.deduct === 'none' || it.id === 'start') return html`<span class="muted">不扣</span>`;
  if (it.deduct === 'end') return html`<span class="muted">節數算到這天</span>`;
  // 整段都在學期外（例：春節在寒假）：只列不扣
  if (r.dates.length && sem.startDate && sem.endDate && r.dates.every((d) => d < sem.startDate || d > sem.endDate) && !it.user) return html`<span class="muted" title="不在開學日到休業式之間">學期外，不扣</span>`;
  // 休業式下午學期已結束，哪一種算法都不列入
  if (it.id === 'end') return run(r.periods);
  const official = officialOf(data);
  const rules = modeRulesOf(data)[official];
  if (it.deduct === 'plus') {
    return rules.length ? html`<b class="t-ok">加 1 天</b>` : html`<span class="muted" title="「${MODE_LABELS[official]}」本來就不扣任何日子，補行上課不另外加">不加</span>`;
  }
  if (!rules.includes(markTypeOfItem(it))) return html`<span class="muted" title="「${MODE_LABELS[official]}」這一類照常上課">不扣</span>`;
  if (it.deduct === 'pm') return run(r.periods);
  if (it.deduct === 'periods' && it.periods?.length) return run(it.periods);
  return '1～7';
}
/** 日期欄：連續的寫「起～迄」，不連續逐日列；國定假日補假寫「原日期 → 補 放假日」 */
export function datesText(r) {
  if (!r.dates.length) return html`<span class="muted">—</span>`;
  const runs = dateRuns(r.dates);
  const body = runs.length === 1 && runs[0].from !== runs[0].to ? `${fmtDate(runs[0].from)}～${fmtDate(runs[0].to)}` : r.dates.map((d) => fmtDate(d)).join('、');
  if (r.item.holiday && r.on && r.source !== 'manual' && r.dates.length === 1 && r.dates[0] !== r.on && r.item.id !== 'h-spring') return `${fmtDate(r.on)}→ 補 ${body}`;
  // 手動填的日期有說明（例如颱風名稱）：逐筆寫「日期：說明」（Issue #203）
  const noted = r.source === 'manual' ? (r.entries ?? []).filter((e) => String(e.note ?? '').trim()) : [];
  if (noted.length) return r.entries.map((e) => `${fmtDate(e.date)}${e.endDate && e.endDate > e.date ? `～${fmtDate(e.endDate)}` : ''}${String(e.note ?? '').trim() ? `：${String(e.note).trim()}` : ''}`).join('、');
  return body;
}
const badge = (r) => { const [t, c] = SOURCE[r.source]; return html`<span class="badge src ${c}">${t}</span>`; };

function rowOps(app, r) {
  const it = r.item;
  const armed = app.ui.fxDel === it.id;
  if (armed) return html`<div class="actions"><button class="btn sm" data-action="fx-del-cancel">取消</button><button class="btn sm row-del confirm" data-action="fx-del" data-id="${it.id}">再按一次確定刪除</button></div>`;
  if (it.user && !r.dates.length) return html`<div class="actions"><button class="btn sm" data-action="fx-date" data-id="${it.id}">＋ 加日期</button></div>`;
  return html`<div class="actions"><button class="btn sm" data-action="fx-date" data-id="${it.id}">${r.source === 'miss' ? '填日期' : '改日期'}</button>${it.user ? '' : html`<button class="btn sm row-del" data-action="fx-del" data-id="${it.id}">刪除</button>`}</div>`;
}

const keep = (f) => (r) => !f || (f === 'filled' ? r.dates.length > 0 : f === 'missing' ? r.source === 'miss' : r.source === 'none');

/** 卡片內一行結論 */
function statusLine(app, rows, c) {
  const imported = (app.data.school?.sources ?? []).some((s) => s.kind === 'calendar');
  // 和步驟的完成條件一致：只有會扣節的缺日期才算沒做完，不扣節的只是提醒
  const soft = rows.filter((r) => r.source === 'miss' && r.item.deduct === 'none').length;
  const hard = c.missing - soft;
  const softText = soft ? `${soft} 項不扣節的固定行事沒有日期（只是提醒，不影響應出席節數）` : '';
  if (hard) {
    const why = imported ? '行事曆裡找不到這些項目；按「填日期」補上，本學期沒有的就刪掉。'
      : '考試日期要等行事曆。開學日、休業式、國定假日已依規定先推算，匯入行事曆後自動換成行事曆的日期。';
    return html`<div class="note warn fx-status"><span><b>! 還缺 ${hard} 項日期</b>　${why}${softText ? `另有 ${softText}。` : ''}</span>
      ${imported ? '' : fileButton('ics', '匯入行事曆檔…', ICS)}</div>`;
  }
  const srcs = [...new Set(rows.filter((r) => r.dates.length).map((r) => r.source))];
  const how = ['cal', 'rule', 'manual'].filter((s) => srcs.includes(s)).map((s) => ({ cal: '從行事曆讀到', rule: '依規則推算', manual: '手動填' }[s]));
  const howText = how.length > 1 ? `${how.slice(0, -1).join('、')}或${how.at(-1)}` : how[0] ?? '';
  return html`<div class="note ok fx-status"><span><b>✓ ${soft ? '會扣節的固定行事' : '固定行事'}都對到了</b>　${c.filled} 項${howText}${c.unsure ? '；停課日、補行上課日請確認本學期有沒有。' : '。'}${softText ? `另有 ${softText}。` : ''}</span></div>`;
}

export function fixedTable(app) {
  const data = app.data;
  const rows = fixedRows(data);
  const term = termOf(data);
  const c = fixedCounts(rows);
  const f = app.ui.fxFilter ?? '';
  const shown = rows.filter(keep(f));
  const removed = (data.settings.fixedItems?.removed ?? []).map((id) => BUILTIN_ITEMS.find((x) => x.id === id)?.name).filter(Boolean);
  const groups = GROUPS.map((g) => ({ g, list: shown.filter((r) => r.item.group === g.key) })).filter((x) => x.list.length);
  const n = { all: c.all, filled: c.filled, missing: c.missing, unsure: c.unsure };
  return html`<section class="card sticky-list fx-card" id="fixed" aria-labelledby="fx-title">
    <div class="card-head"><h2 id="fx-title">固定行事表・${termName(term)}</h2>
      <span class="actions no-print"><button class="btn sm" data-action="fx-new">＋ 新增固定項目</button><button class="btn sm" data-action="fx-restore">還原預設項目</button></span></div>
    <p class="small muted">每學期例行的行事，本學期沒有的可以刪掉。匯入行事曆時依名稱自動對上日期；對不上的標「缺日期」。手動填的日期優先，重新匯入不會蓋掉。扣節欄照目前的正式算法（${MODE_LABELS[officialOf(data)]}）顯示。</p>
    ${statusLine(app, rows, c)}
    <div class="seg fx-filter no-print" role="group" aria-label="篩選固定項目">${FILTERS.map(([v, label, k]) => html`<button type="button" data-action="fx-filter" data-v="${v}" aria-pressed="${f === v}">${label} ${n[k]}</button>`)}</div>
    ${shown.length ? html`<div class="scroll"><table class="t stack fx-table">
      <thead><tr><th>固定項目</th><th>適用</th><th>扣節</th><th>日期</th><th>來源</th><th class="no-print">操作</th></tr></thead>
      <tbody>${groups.map(({ g, list }) => html`<tr class="month-row"><th colspan="6">${g.name}${g.note ? html`<span class="small muted fx-gnote">${g.note}</span>` : ''}</th></tr>
        ${list.map((r) => html`<tr class="${r.source === 'miss' || app.ui.fxDel === r.item.id ? 'row-warn' : ''}" id="fx-${esc(r.item.id)}">
          <td class="td-head l">${r.item.name}</td>
          <td class="nw" data-label="適用">${gradesText(r.item)}</td>
          <td class="nw" data-label="扣節">${deductText(r, data)}</td>
          <td class="l" data-label="日期">${datesText(r)}</td>
          <td class="nw" data-label="來源">${badge(r)}</td>
          <td class="td-full no-print">${rowOps(app, r)}</td></tr>`)}`)}</tbody></table></div>`
      : html`<div class="empty-state">沒有符合篩選的項目。</div>`}
    ${removed.length ? html`<div class="note info no-print">● 已刪除 ${removed.length} 項內建項目（${removed.join('、')}）。<button type="button" class="btn sm" data-action="fx-restore">還原預設項目</button> 會把刪掉的內建項目加回來，你自己新增的項目和手動填的日期不受影響。</div>` : ''}
  </section>`;
}

/** 學期卡下方那一行：開學日、休業式和固定行事表是同一筆（說明 4） */
export function semesterNote(app, weeks) {
  const src = app.data.semester.src ?? {};
  const label = (k) => (src[k] === 'manual' ? '手動填' : src[k] === 'cal' ? '從行事曆讀到' : '依規定推算');
  const a = label('startDate');
  const b = label('endDate');
  return html`<p class="small muted">開學日、休業式由固定行事表帶入（${a === b ? a : `開學日${a}、休業式${b}`}）；在這裡改會同步改表上那一列。${weeks ? `學期涵蓋 ${weeks} 週。` : ''}</p>`;
}

// ---------- 對話框 ----------
const WD = ['一', '二', '三', '四', '五'];
/** 改日期：考試填起訖、國定假日／自填項目可多筆（補行上課日多一欄「上週幾的課」） */
export function fixedDateDialog(app) {
  const s = app.ui.fxDate;
  if (!s) return '';
  const row = fixedRows(app.data).find((r) => r.item.id === s.id);
  if (!row) return '';
  const it = row.item;
  const range = isRange(it);
  const multi = it.user || it.holiday || it.custom;
  const entries = s.entries;
  const line = (e, i) => html`<div class="toolbar fx-entry">
    <label class="field">${range ? '第一天' : '日期'}<input type="date" name="fx-d" value="${e.date ?? ''}"></label>
    ${range || it.id === 'typhoon' || it.holiday ? html`<label class="field">${range ? '最後一天' : '到（連續多天才填）'}<input type="date" name="fx-e" value="${e.endDate ?? ''}"></label>` : raw('<input type="hidden" name="fx-e" value="">')}
    ${it.deduct === 'plus' ? html`<label class="field">上哪一天的課<select name="fx-w"><option value="">照當天星期</option>${WD.map((w, k) => html`<option value="${k + 1}" ${Number(e.followWeekday) === k + 1 ? raw('selected') : ''}>週${w}的課</option>`)}</select></label>` : raw('<input type="hidden" name="fx-w" value="">')}
    ${['start', 'end'].includes(it.id) ? '' : html`<label class="field grow">說明（選填）<input type="text" name="fx-note" maxlength="${NOTE_MAX}" value="${e.note ?? ''}" placeholder="${it.id === 'typhoon' ? '例如：○○颱風、地震' : '例如：校慶補假'}"></label>`}
    ${multi && entries.length > 1 ? html`<button type="button" class="btn sm ghost self-end" data-action="fx-date-rm" data-i="${i}">移除</button>` : ''}
  </div>`;
  const back = row.source === 'manual' && !['start', 'end'].includes(it.id);
  return html`<div class="dialog-back" data-action="fx-date-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="fx-date-title">
    <header><h2 id="fx-date-title" tabindex="-1">${row.source === 'miss' || !row.dates.length ? '填日期' : '改日期'}：${it.name}</h2>
      <span class="small muted">手動填的日期優先，重新匯入行事曆不會蓋掉。${['start', 'end'].includes(it.id) ? '開學日、休業式和學期卡是同一筆。' : ''}</span></header>
    <div class="body">
      ${row.dates.length && row.source !== 'manual' ? html`<p class="small">目前：${datesText(row)}（${SOURCE[row.source][0]}）</p>` : ''}
      ${entries.map(line)}
      ${multi ? html`<p><button type="button" class="btn sm" data-action="fx-date-add">＋ 再加一個日期</button></p>` : ''}
      ${s.error ? html`<div class="note danger">✕ ${s.error}</div>` : ''}
    </div>
    <footer class="actions">
      ${back ? html`<button type="button" class="btn ghost" data-action="fx-date-clear">清掉手動填，改回${row.matched?.length ? '行事曆' : '規定'}的日期</button>` : ''}
      <button type="button" class="btn" data-action="fx-date-cancel">取消</button>
      <button type="button" class="btn primary" data-action="fx-date-save">儲存</button>
    </footer>
  </section></div>`;
}

/** 新增固定項目 */
export function fixedNewDialog(app) {
  const v = app.ui.fxNew;
  if (!v) return '';
  const chk = (name, val, on, label) => html`<label class="check"><input type="checkbox" name="${name}" value="${val}" ${on ? raw('checked') : ''}>${label}</label>`;
  const radio = (val, label) => html`<label class="check"><input type="radio" name="fx-n-deduct" value="${val}" data-action="fx-new-deduct" ${v.deduct === val ? raw('checked') : ''}>${label}</label>`;
  return html`<div class="dialog-back" data-action="fx-new-backdrop"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="fx-new-title">
    <header><h2 id="fx-new-title" tabindex="-1">新增固定項目</h2><span class="small muted">之後每學期都會列出來；匯入行事曆時用關鍵字對上日期。</span></header>
    <div class="body">
      <label class="field">項目名稱<input type="text" id="fx-n-name" value="${v.name ?? ''}" placeholder="例如：校慶補假"></label>
      <fieldset class="field"><legend>適用年級</legend><div class="toolbar" data-pick="fx-n-grade">${pickAll('fx-n-grade', { what: '適用年級', unit: '個年級' })}${[1, 2, 3].map((g) => chk('fx-n-grade', g, (v.grades ?? [1, 2, 3]).includes(g), GRADE[g]))}</div></fieldset>
      <fieldset class="field"><legend>扣節</legend><div class="toolbar">${radio('day', '整天')}${radio('periods', '指定節次')}${radio('none', '不扣')}${radio('plus', '加 1 天（補行上課）')}</div></fieldset>
      ${v.deduct === 'periods' ? html`<fieldset class="field"><legend>扣哪幾節</legend><div class="toolbar" data-pick="fx-n-period">${pickAll('fx-n-period', { what: '扣哪幾節', unit: '節' })}${[1, 2, 3, 4, 5, 6, 7].map((p) => chk('fx-n-period', p, (v.periods ?? []).includes(p), `第 ${p} 節`))}</div></fieldset>` : ''}
      <fieldset class="field"><legend>學期</legend><div class="toolbar" data-pick="fx-n-term">${pickAll('fx-n-term', { what: '學期', unit: '個學期' })}${chk('fx-n-term', 1, (v.term ?? [1, 2]).includes(1), '上學期')}${chk('fx-n-term', 2, (v.term ?? [1, 2]).includes(2), '下學期')}</div></fieldset>
      <label class="field">比對用的關鍵字<input type="text" id="fx-n-words" value="${v.keywords ?? ''}" placeholder="例如：校慶、運動會（用頓號分開；空白就用項目名稱）"></label>
      ${v.error ? html`<div class="note danger">✕ ${v.error}</div>` : ''}
    </div>
    <footer class="actions"><button type="button" class="btn" data-action="fx-new-cancel">取消</button><button type="button" class="btn primary" data-action="fx-new-save">新增</button></footer>
  </section></div>`;
}

/** 設定頁：固定項目清單（上下學期分開），可新增、刪除、還原；日期在學期與行事曆頁填 */
export function fixedSettingsCard(app) {
  const s = app.data.settings;
  const removed = (s.fixedItems?.removed ?? []).map((id) => BUILTIN_ITEMS.find((x) => x.id === id)?.name).filter(Boolean);
  const item = (it) => {
    const armed = app.ui.fxDel === it.id;
    return html`<li class="fx-set-row ${armed ? 'row-warn' : ''}"><span><b>${it.name}</b> <span class="small muted">${gradesText(it)}${it.custom ? '・自己新增' : ''}</span></span>
      <span class="actions">${armed ? html`<button class="btn sm" data-action="fx-del-cancel">取消</button><button class="btn sm row-del confirm" data-action="fx-del" data-id="${it.id}">再按一次確定刪除</button>`
        : html`<button class="btn sm row-del" data-action="fx-del" data-id="${it.id}">刪除</button>`}</span></li>`;
  };
  const term = (t) => html`<div><h3>${t === 1 ? '上學期' : '下學期'}</h3><ul class="fx-set-list">${itemsFor(s.fixedItems, t).map(item)}</ul></div>`;
  return html`<section class="card" id="fixed-items" tabindex="-1">
    <div class="card-head"><h2>固定行事表的項目</h2>
      <span class="actions no-print"><button class="btn sm" data-action="fx-new">＋ 新增固定項目</button><button class="btn sm" data-action="fx-restore">還原預設項目</button></span></div>
    <p class="small">每學期都會列在「學期與行事曆」的固定行事表；匯入行事曆時依名稱對上日期。某一項不再舉辦就刪掉，之後每學期都不再出現。日期在學期與行事曆頁填。</p>
    ${removed.length ? html`<div class="note info no-print">● 已刪除 ${removed.length} 項內建項目（${removed.join('、')}）。<button type="button" class="btn sm" data-action="fx-restore">還原預設項目</button> 會把刪掉的內建項目加回來，你自己新增的項目和手動填的日期不受影響。</div>` : ''}
    <div class="fx-set-terms">${term(1)}${term(2)}</div>
  </section>`;
}
