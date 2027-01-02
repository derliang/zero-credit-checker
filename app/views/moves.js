// 第 4 步 調課單：匯入調課單（預覽對話框）、調課紀錄、待確認的調課、手動新增、「本學期沒有調課」
import { html, raw, fmtDate, periodLabel, icon, todayIso, readableDates, withMonthRows } from '../ui.js';
import { sortState, sortRows, sortHead, sortPick, mergesWeeks, weekBodies } from '../weektable.js';
import { monthFilter, pickedMonth } from './daygrid.js';
import { wipeButton, wipeUndoNote } from './wipe.js';
import { moveNote } from './movenote.js';
import { movesStatus, movesConfirmedText } from './movesconfirm.js';
import { issuesFor } from '../issues.js';
import { describe, moveIssues, moveIssueCard, uncountedRows, backBar } from './movelist.js';
import { movesConfirmed, autoSupersededOf } from '../model.js';
import { manualCheck, sideNote, goBlock } from './movecheck.js';
import { stepHead, choiceCards, fileButton, noteStack } from './shell.js';
import { trackedKeys, leftoverMovesOf, confirmPendingMove } from '../school.js';
import { pendingKind, swapGroups, canSplitSheet, sheetActions, needsWhole } from '../move-groups.js';
import { batchBar, pickRowBox } from '../batch.js';
import { moveCalCard } from './movecal.js';
export { pendingKind };
import { scopeTag, scopeLabel, onlyNote } from './scope.js';
import { resolveMoves, issuedDateOf, sheetLabel, buildActualSchedule, daySlots } from '../../src/schedule.js';
import { classCopyWins } from '../../src/slips.js';
import { noticeKey, subjectWord, moveSubject } from '../../src/move-notices.js';
import { dates } from '../../src/index.js';
import { compareClassName } from '../dashboard.js';
import { homeroomOf } from '../homeroom.js';

const PERIODS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** 「到調課單」指到的那幾筆（app.ui.moveAt：單號清單，或 'pending'） */
const isAt = (app, m) => (app.ui.moveAt === 'pending' ? !!m.pending : !!app.ui.moveAt?.includes(m.id));
const AT_PILL = html`<span class="at-mark no-print"><span class="pill info">● 你剛才點選要看的調課</span> <button type="button" class="btn sm" data-action="move-unmark">取消標示</button></span> `;

export function movesView(app, cls, result, scoped = {}) {
  const head = () => stepHead('moves', html`調課單 ${scopeTag(scopeLabel(app, cls, scoped))}`, '匯入每週的調課單，系統依日期節次核對全校課表。', fileButton('mv', '匯入調課單…', '.docx', true), cls ? [manualButton] : [], wipeButton(app, 'moves'));
  if (!cls && !scoped.cross) return html`<div class="page">${head()}${wipeUndoNote(app, 'moves')}<div class="card empty-state">請先到第 1 步建立班級，或到第 2 步匯入課表。</div></div>`;
  const noMoves = app.data.settings.noMoves;
  const schoolRows = moveRows(app, null, scoped, result);
  if (!schoolRows.length) {
    return html`<div class="page">${stepHead('moves', noMoves ? '調課單' : '還沒有調課單', '選學校的調課單（Word .docx、文字型 PDF 或 ZIP 壓縮檔），有問題的會列出來讓你確認。', '', [], wipeButton(app, 'moves'))}${wipeUndoNote(app, 'moves')}
      ${noMoves ? html`<div class="note ok">✓ 已標記「本學期沒有調課」，這一步算完成。之後有調課單隨時可以匯入。</div>` : ''}
      ${choiceCards(
        { title: '匯入調課單', desc: '調課單的 Word 檔（.docx）、文字型 PDF，或整包壓縮檔（.zip）。可以一次選多個檔，系統會整份讀入全校調課。', action: fileButton('mv', '匯入調課單…', '.docx', true) },
        noMoves
          ? { title: '取消「沒有調課」標記', desc: '這一步會回到未完成。', action: html`<button class="btn" data-action="no-moves" data-value="0">取消標記</button>` }
          : { title: '本學期沒有調課', desc: '按了會把這一步標為完成；之後有調課單隨時可以再匯入。', action: html`<button class="btn" data-action="no-moves" data-value="1">本學期沒有調課</button>` },
      )}
      ${cls ? html`<div class="actions no-print">${manualButton}</div>${manualDialog(app, cls)}` : ''}
    </div>`;
  }
  // 範圍只看頁首（第 8 項）：選一班時只列這班的調課，標出全校共幾筆
  const rows = scoped.cross ? schoolRows : schoolRows.filter((r) => r.k === cls.classKey);
  const keys = [...new Set(rows.map((r) => r.k))];
  const only = scoped.cross ? '' : onlyNote(cls.name, rows.length, moveRows(app, null, { cross: true }, null).length);
  const auto = rows.filter((r) => r.auto).length;
  // 和步驟列同一份待處理（跨班時逐班算再合併），件數才會一致
  const view = scoped.cross ? scoped.pseudo : cls;
  const computed = scoped.cross ? scoped.all : result;
  const issues = computed && !computed.error ? issuesFor(app, view, computed) : null;
  const list = moveIssues(issues).map((item) => describe(app, item, schoolRows));
  const extra = uncountedRows(app, list, rows, pendingOf);
  // 算得出待處理時寫件數；還算不出（沒有學期等）時照待確認筆數寫
  const count = issues ? list.length : extra.length;
  const confirmed = movesConfirmed(app.data);
  return html`<div class="page">${head()}${wipeUndoNote(app, 'moves')}
    ${problemHint(app.data, count, !!issues)}
    ${noteStack(scoped.cross ? '' : moveNote(app), count && confirmed ? '' : movesStatus(app.data), only,
      auto ? html`<div class="note info auto-sum" role="status">● 本次自動取代 ${auto} 筆：較新的調課單和先前的不一致，以較新的為準（發單日較晚；同一天或沒寫看後匯入）；被取代的那筆標「已由…取代」，按「恢復這筆」可改回。</div>` : '',
      ...leftoverNotes(app, keys))}
    ${moveIssueCard(app, list, (r, n) => pendRow(app, r, rows, n))}
    ${uncountedCard(app, extra, rows, !!issues)}
    ${moveCalCard(app, rows, scopeLabel(app, cls, scoped))}
    ${movesBody(app, cls, result, rows, scoped, flaggedMoves(list))}
    ${backBar(app, list)}
    ${cls ? manualDialog(app, cls) : ''}
  </div>`;
}

/** 學校重發調課單只改一部分：舊單剩下的列造成同節多課，提示並可一鍵取消（不自動取消） */
export function leftoverNotes(app, keys) {
  const slot = (x) => `${fmtDate(x.date)} ${periodLabel(x.period)}`;
  return keys.flatMap((k) => leftoverMovesOf(app.data, k).map((g) => html`<div class="note warn leftover">! ${app.data.school.classes[k].className ?? k} ${slot(g)} 同節多課（${g.subjects.join('、')}）：可能是學校重發調課單時沒有一併作廢的舊調課。
    <ul>${g.moves.map((m) => html`<li>${issuedDateOf(m) ? `${fmtDate(issuedDateOf(m), false)} 發的舊單：` : ''}${m.subject ?? ''} ${slot(m.from)} → ${slot(m.to)}</li>`)}</ul>
    <span class="small">請先向學校確認；取消後可在調課紀錄按「恢復這筆」。</span>
    <button class="btn sm" data-action="move-cancel-leftover" data-ck="${k}" data-ids="${JSON.stringify(g.moves.map((m) => m.id))}">取消這 ${g.moves.length} 筆舊調課</button></div>`));
}

/** 有問題的調課：說明放在該筆下面一整列，不擠在狀態格裡 */
const msgRow = (tone, cols, messages) => (messages.length ? html`<tr class="row-msg ${tone === 'danger' ? 'row-danger' : tone === 'warn' ? 'row-warn' : ''}"><td class="l td-full ${tone}" colspan="${cols}">${messages.map((x) => html`<div>${x}</div>`)}</td></tr>` : '');

/** 被取代或重複的那筆：寫出以哪一張單為準 */
function replacedNote(by, status) {
  if (status === 'corrected') return `已被 ${fmtDate(issuedDateOf(by), false)} 單更正`;
  if (status === 'withdrawn') return `已被取消單取消${issuedDateOf(by) ? `（${fmtDate(issuedDateOf(by), false)} 發）` : ''}`;
  if (status === 'notice' || status === 'waiting') return '這張單寫明取消：不調課，照原課表';
  if (status === 'copy') return `教師聯只留紀錄；${by.pending ? `班級通知單（${sheetLabel(by)}）還待確認，確認前不調課` : by.cancelled ? `班級通知單（${sheetLabel(by)}）已取消調課` : `照班級通知單（${sheetLabel(by)}）調課`}`;
  if (status === 'restored') return '你按過「恢復」：這張取消單不算數，照原單調課';
  return `以 ${sheetLabel(by) || '較新的單'}為準：${by.cancelled ? '取消調課' : `改訂 ${fmtDate(by.to.date)} ${periodLabel(by.to.period)}`}`;
}

/** 這筆調課的問題：撞課時寫出另一筆並可一起看；附「確認無誤」。已確認的不再列 */
export function problemNotes(app, cls, result, m) {
  const open = new Set((result?.moveNotices ?? []).map((n) => n.key));
  // 手動新增沒寫單據科目的也要看得出是哪一科
  const word = (x) => subjectWord(moveSubject(result, (result.moveLog ?? []).find((y) => y.id === x.id) ?? x));
  return (result?.anomalies ?? []).filter((a) => a.severity === 'error' && (a.moveId === m.id || a.moveIds?.includes(m.id) || a.relatedIds?.includes(m.id)))
    .map((a) => ({ a, key: noticeKey({ ...a, classId: cls.id }) })).filter((x) => open.has(x.key))
    .map(({ a, key }) => {
      // 同一個問題牽到幾筆調課（規則 32）：完整說明只寫在一筆，其他筆只指過去
      const anchor = (cls.moves ?? []).find((x) => x.id === (a.moveId ?? a.relatedIds?.[0] ?? a.moveIds?.[0]));
      if (anchor && anchor.id !== m.id) return html`同一節的提示寫在另一筆（${sheetLabel(anchor) || '另一張單'}，原訂 ${fmtDate(anchor.from.date)} ${periodLabel(anchor.from.period)} ${word(anchor)}）<span class="move-msg-acts no-print"><a class="btn sm" href="#/moves?move=${anchor.id}">看那一筆</a></span>`;
      const others = (cls.moves ?? []).filter((x) => x.id !== m.id && a.relatedIds?.includes(x.id));
      return html`${a.message}${others.map((x) => html`<span class="move-other">　另一筆：${sheetLabel(x)}，原訂 ${fmtDate(x.from.date)} ${periodLabel(x.from.period)} ${word(x)} → 改訂 ${fmtDate(x.to.date)} ${periodLabel(x.to.period)}</span>`)}
        <span class="move-msg-acts no-print">${others.length ? html`<a class="btn sm" href="#/moves?move=${a.relatedIds.join(',')}">兩筆一起看</a>` : ''}<button type="button" class="btn sm" data-action="movenote-ok" data-key="${key}">確認無誤</button></span>`;
    });
}

/** 手動新增的月份只列學期內的月份，年份自動帶（只有 12 月到 1 月會跨年） */
export function semesterMonths(semester) {
  const { startDate, endDate } = semester ?? {};
  if (!startDate || !endDate || startDate > endDate) return [];
  const out = [];
  let y = Number(startDate.slice(0, 4));
  let m = Number(startDate.slice(5, 7));
  while (out.length < 14) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    out.push(ym);
    if (ym === endDate.slice(0, 7)) break;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

/** 選的月份＋填的日 → 日期；不存在的日期回傳空字串 */
export function pickedDate(ym, day) {
  const n = Number(day);
  if (!ym || !Number.isInteger(n) || n < 1) return '';
  const iso = `${ym}-${String(n).padStart(2, '0')}`;
  return dates.isValidDate(iso) ? iso : '';
}

export const weekdayNote = (ym, day) => {
  if (!day) return '';
  const iso = pickedDate(ym, day);
  return iso ? `＝ ${fmtDate(iso)}` : '沒有這一天';
};

const PERIOD_SHORT = { 8: '8 輔', 9: '9 課' };

/** 表單目前的選擇（重畫不清掉）：{ from, to, subject } */
export function manualValue(app) {
  const months = semesterMonths(app.data.semester);
  const saved = app.ui.mv ?? {};
  const today = todayIso().slice(0, 7);
  const side = (key) => {
    const period = Number(saved[`${key}-p`] ?? 1);
    if (!months.length) return { date: saved[`${key}-d`] ?? '', period };
    const ym = months.includes(saved[`${key}-m`]) ? saved[`${key}-m`] : months.includes(today) ? today : months[0];
    const day = saved[`${key}-day`] ?? '';
    return { date: pickedDate(ym, day), period, typed: !!day };
  };
  return { from: side('from'), to: side('to'), subject: (saved.subj ?? '').trim() };
}

function manualForm(app, cls) {
  const months = semesterMonths(app.data.semester);
  const saved = app.ui.mv ?? {};
  const today = todayIso().slice(0, 7);
  const check = manualCheck(app, cls, manualValue(app));
  const side = (key, label) => {
    const p = Number(saved[`${key}-p`] ?? 1);
    const periods = html`<fieldset class="pick-radios"><legend>${label}節次</legend>${PERIODS.map((x) => html`<label><input type="radio" name="mv-${key}-p" value="${x}" data-action="mv-field" data-key="${key}-p" ${x === p ? raw('checked') : ''} aria-label="${periodLabel(x)}"><span>${PERIOD_SHORT[x] ?? x}</span></label>`)}</fieldset>`;
    if (!months.length) return html`<div class="mv-side"><label class="field">${label}日期<input type="date" id="mv-${key}-d" value="${saved[`${key}-d`] ?? ''}" data-action="mv-field" data-key="${key}-d"></label>${periods}${sideNote(label, check[key])}</div>`;
    const ym = months.includes(saved[`${key}-m`]) ? saved[`${key}-m`] : months.includes(today) ? today : months[0];
    const day = saved[`${key}-day`] ?? '';
    return html`<div class="mv-side" id="mv-${key}-d">
      <fieldset class="pick-radios"><legend>${label}月份</legend>${months.map((x) => html`<label><input type="radio" name="mv-${key}-m" value="${x}" data-action="mv-field" data-key="${key}-m" ${x === ym ? raw('checked') : ''} aria-label="${x.slice(0, 4)} 年 ${Number(x.slice(5))} 月"><span>${Number(x.slice(5))}月</span></label>`)}</fieldset>
      <label class="mv-day">${label}日<input type="number" id="mv-${key}-day" min="1" max="31" inputmode="numeric" value="${day}" data-action="mv-field" data-key="${key}-day"><span class="small" id="mv-${key}-wd" role="status">${weekdayNote(ym, day)}</span></label>
      ${periods}${sideNote(label, check[key])}</div>`;
  };
  return html`<p class="small muted">兩節互換請新增兩筆。系統依原訂日期＋節次在課表上找科目${months.length ? '；年份依學期自動帶入' : ''}。</p>
      ${side('from', '原訂')}
      ${side('to', '改訂')}
      <div class="mv-go-row"><label class="field">單據科目（可空白）<input type="text" id="mv-subj" placeholder="例如：數" value="${saved.subj ?? ''}" data-action="mv-field" data-key="subj"></label>
      ${goBlock(check, app.ui.mv?.ask)}</div>`;
}

/** 「9/4（五）第 7 節 國文科 → 9/4（五）第 1 節」（使用者 2026-12-29：要看得出是哪一科） */
const moveSpan = (m, subject = m.subject) => html`<span class="nw">${fmtDate(m.from?.date)} ${periodLabel(m.from?.period)}${subject ? ` ${subjectWord(subject)}` : ''}</span> → <span class="nw">${fmtDate(m.to?.date)} ${periodLabel(m.to?.period)}</span>`;

/** 這一列調的是哪一科：套用後找到的 → 單據寫的 → 原訂那節課表上的 */
const rowSubject = (r) => r.log?.resolvedSubject || r.m.subject || tableSubject(r.sc, r.m.from);
function tableSubject(sc, slot) {
  if (!slot?.date) return '';
  const v = (sc?.timetableVersions ?? []).find((x) => (!x.startDate || x.startDate <= slot.date) && (!x.endDate || slot.date <= x.endDate));
  const c = v?.cells?.[new Date(`${slot.date}T00:00:00Z`).getUTCDay()]?.[slot.period];
  return c?.subject ?? c?.odd?.subject ?? c?.even?.subject ?? '';
}

const manualButton = html`<button type="button" class="btn ghost" data-action="mv-open">＋ 手動新增調課…</button>`;

/** 手動新增用視窗：整張表單一個畫面做完，不用捲動（第四批第 5 項）；新增後不關，方便接著填下一筆 */
const manualDialog = (app, cls) => (app.ui.mvOpen ? html`<div class="dialog-back no-print" data-action="mv-backdrop"><section class="dialog mv-manual" role="dialog" aria-modal="true" aria-labelledby="mv-title">
    <header><h2 id="mv-title" tabindex="-1">手動新增調課（${cls.name}${homeroomOf(app.data, cls) ? `・導師${homeroomOf(app.data, cls)}` : ''}）</h2></header>
    <div class="body">${manualForm(app, cls)}</div>
    <footer><button type="button" class="btn" data-action="mv-close">關閉</button></footer>
  </section></div>` : '');

// ---- 調課紀錄（第 6、7、9 項） ----
export const ST = { applied: ['ok', '✓ 已套用'], cancelled: ['info', '● 已取消'], from_empty: ['danger', '✕ 原訂節次沒課'], outside_semester: ['danger', '✕ 不在學期內'], invalid: ['danger', '✕ 資料不完整'], superseded: ['info', '● 被後發單取代'], duplicate: ['info', '● 重複，只算一次'], corrected: ['info', '● 已被更正'], withdrawn: ['info', '● 已被取消單取消'], notice: ['info', '● 取消單'], copy: ['info', '● 以班級通知單為準'] };
const RESOLVED = { superseded: '● 被後發單取代', corrected: '● 已被更正', withdrawn: '● 已被取消單取消', notice: '● 取消單', waiting: '● 取消單', restored: '● 取消單，已恢復調課', copy: '● 以班級通知單為準', duplicate: '● 重複，只算一次' };
const STATE_NAMES = { applied: '已套用', pending: '待確認', conflict: '同節多課', cancelled: '已取消', replaced: '被取代或重複' };
/** 待確認的問題分類（第 7 項）：科目不符／課表版本不同／同一張單連帶待確認 */
const KIND_NAMES = { subject: '科目不符', version: '課表版本不同', linked: '連帶待確認', revert: '改回舊安排？', maybe: '可能已取消', empty: '原訂節次沒課' };
/** 「單據寫／課表是」對照（第 7 項） */
export function pendingPair(m) {
  const hit = /單據「([^」]*)」[^「]*課表「([^」]*)」/.exec(m.pendingReason ?? '');
  return { slip: m.subject ?? hit?.[1] ?? '', table: m.seen ?? hit?.[2] ?? '' };
}

/** 那一天那一節的任課老師（取當天適用的課表版本） */
function teacherAt(sc, slot) {
  if (!slot?.date) return '';
  const v = (sc.timetableVersions ?? []).find((x) => (!x.startDate || x.startDate <= slot.date) && (!x.endDate || slot.date <= x.endDate));
  const wd = new Date(`${slot.date}T00:00:00Z`).getUTCDay();
  const cell = v?.cells?.[wd]?.[slot.period];
  return cell?.teacher ?? cell?.odd?.teacher ?? cell?.even?.teacher ?? '';
}

/** 被較新的單或更改單取代（不含重複、被取消單取消） */
const isReplaced = (by) => by?.status === 'superseded' || by?.status === 'corrected';

/**
 * 範圍內每一筆調課（含註記）：k 班級代碼、m 原始資料、a 自動取代後（含 autoReplacedBy／autoReplaces）、
 * by 手動的取代或重複、beats 被這一筆取代掉的舊列（兩種取代都算）、state 篩選用狀態、log 計算結果裡這一筆（有算的班才有）。
 * scoped.cross＝全校或年級；只看一班時由呼叫端再過濾。
 */
export function moveRows(app, _cls, scoped = {}, result = null) {
  const data = app.data;
  const tracked = trackedKeys(data);
  const keysIn = scoped.cross && scoped.members?.length && scoped.pseudo?.name !== '全校' ? new Set(scoped.members.map((c) => c.classKey)) : null;
  const logs = new Map();
  for (const { cls: c, result: r } of scoped.all?.classes ?? []) logs.set(c.classKey, new Map((r.moveLog ?? []).map((x) => [x.id, x])));
  if (result?.moveLog && _cls) logs.set(_cls.classKey, new Map(result.moveLog.map((x) => [x.id, x])));
  return Object.entries(data.school?.classes ?? {}).filter(([k]) => !keysIn || keysIn.has(k)).flatMap(([k, sc]) => {
    const raw = sc.moves ?? [];
    if (!raw.length) return [];
    const annotated = autoSupersededOf(data, sc).moves;
    const resolved = resolveMoves(raw);
    const copies = classCopyWins(raw);
    const beats = new Map();   // 新單的列 → 被它取代的舊列（#490 逐列取代、更改單）
    for (const [old, r] of resolved) if (isReplaced(r)) beats.set(r.by, [...(beats.get(r.by) ?? []), old]);
    const conflict = new Set(leftoverMovesOf(data, k).flatMap((g) => g.moves.map((m) => m.id)));
    const log = logs.get(k);
    return raw.map((stored, i) => {
      const a = annotated[i] ?? stored;
      // 取消掉的待確認列照「已取消」顯示、不算筆數（存的 pending 不動，恢復後回到待確認）
      const m = stored.cancelled && stored.pending ? { ...stored, pending: false } : stored;
      const by = resolved.get(stored);
      const state = m.pending ? 'pending' : a.autoReplacedBy || by ? 'replaced' : m.cancelled ? 'cancelled' : conflict.has(m.id) ? 'conflict' : 'applied';
      return { k, name: sc.className ?? k, sc, m, a, by, copy: copies.has(stored), auto: a.autoReplacedBy, beats: [...(a.autoReplaces ?? []), ...(beats.get(stored) ?? [])], state, t: tracked.has(k), log: log?.get(m.id), teacher: teacherAt(sc, m.from) };
    });
  });
}

/** 多條件交叉篩選（班級、科目或老師、日期區間、狀態、問題分類）；日期只要原訂或改訂其中一個在區間內 */
export function filterMoves(rows, f) {
  const word = (f.subj ?? '').trim();
  const inRange = (d) => !!d && (!f.from || d >= f.from) && (!f.to || d <= f.to);
  return rows.filter((r) => (!f.cls || r.k === f.cls)
    && (!word || String(r.m.subject ?? '').includes(word) || String(r.teacher ?? '').includes(word))
    && ((!f.from && !f.to) || inRange(r.m.from?.date) || inRange(r.m.to?.date))
    && (!f.state || r.state === f.state)
    && (!f.kind || (r.m.pending && pendingKind(r.m) === f.kind))
    && (!f.sheet || sheetLabel(r.m) === f.sheet));
}

function filterBar(app, rows, shown, multi) {
  const f = app.ui.mvf ?? {};
  const classes = [...new Map(rows.map((r) => [r.k, r.name]))].sort((a, b) => compareClassName(a[1], b[1]));
  const opt = (v, label, cur) => html`<option value="${v}" ${String(cur ?? '') === String(v) ? raw('selected') : ''}>${label}</option>`;
  const active = Object.values(f).some(Boolean);
  return html`<div class="toolbar move-filter" role="search" aria-label="篩選調課">
    ${multi ? html`<label class="field">班級<select data-action="mv-filter" data-key="cls">${opt('', '全部', f.cls)}${classes.map(([k, n]) => opt(k, n, f.cls))}</select></label>` : ''}
    <label class="field">科目或老師<input class="w120" type="search" id="mvf-subj" value="${f.subj ?? ''}" data-action="mv-filter" data-key="subj" placeholder="例如：數、王老師"></label>
    <label class="field">日期從<input type="date" value="${f.from ?? ''}" data-action="mv-filter" data-key="from"></label>
    <label class="field">到<input type="date" value="${f.to ?? ''}" data-action="mv-filter" data-key="to"></label>
    <label class="field">狀態<select data-action="mv-filter" data-key="state">${opt('', '全部', f.state)}${Object.entries(STATE_NAMES).map(([k, n]) => opt(k, n, f.state))}</select></label>
    <div class="actions"><span class="strong" role="status">符合 ${shown.length}／${rows.length} 筆</span><button class="btn sm" data-action="mv-filter-clear" ${active ? '' : raw('disabled')}>清除篩選</button></div>
  </div>`;
}

/** 狀態格：自動取代與被取代互相註明（第 9 項） */
function stateCell(app, r) {
  const { m, a, by, log } = r;
  const at = isAt(app, m) ? AT_PILL : '';
  if (m.pending) return html`${at}<span class="pill warn">! 待確認</span> <span class="tag">${KIND_NAMES[pendingKind(m)]}</span>`;
  if (a.autoReplacedBy) return html`${at}<span class="pill info">● 已由 ${a.autoReplacedBy.label || sheetLabel(a.autoReplacedBy) || '較新的單'}取代</span>`;
  if (by) return html`${at}<span class="pill info">${by.byImport ? '● 被後匯入的單取代' : RESOLVED[by.status] ?? '● 被取代'}</span><span class="small mv-why">${replacedNote({ ...by.by, issuedDate: issuedDateOf(by.by) }, by.status)}</span>`;
  if (m.cancelled) return html`${at}<span class="pill info">● 已取消</span>`;
  if (r.state === 'conflict') return html`${at}<span class="pill warn">! 同節多課</span>`;
  const odd = log?.mismatch;
  const [c, t] = odd ? ['danger', '✕ 科目與課表不符'] : ST[log?.status] ?? ['ok', '✓ 已套用'];
  return html`${at}<span class="pill ${c}">${t}</span>${r.beats.length ? html`<span class="small mv-why">取代 ${[...new Set(r.beats.map((x) => x.label || sheetLabel(x)))].join('、')}</span>` : ''}`;
}

function rowActions(app, r, i) {
  const { k, m, a } = r;
  const ck = html`data-ck="${k}" data-id="${m.id}"`;
  if (a.autoReplacedBy) return html`<button class="btn sm" data-action="move-keep" ${ck} title="不再由較新的單自動取代；同一節若有兩筆會列為同節多課">恢復這筆</button>`;
  // 教師聯一律以班級通知單為準，恢復或取消它都不會改變課表：只留刪除
  if (r.copy) return html`<button class="btn sm row-del" data-action="move-del" ${ck} aria-label="刪除第 ${i + 1} 筆">刪除</button>`;
  // 取消單與被它取消的原單：「恢復」讓整張取消單不算數；恢復過的可以改回取消
  const slip = (m.slip === 'cancel' && !m.pending) || (r.by?.status === 'withdrawn' && r.by.by?.slip === 'cancel');
  const undo = slip && html`<button class="btn sm" data-action="move-slip" data-off="${m.slipOff ? '0' : '1'}" ${ck} title="${m.slipOff ? '取消單照樣算，回到原課表' : '這張取消單不算數，整張照樣調課'}">${m.slipOff ? '取消調課' : '恢復這張調課'}</button>`;
  return html`${!m.pending && !slip && r.log?.mismatch ? html`<button class="btn sm primary" data-action="move-confirm" ${ck}>確認無誤，照單調課</button>` : ''}${m.keep ? html`<button class="btn sm" data-action="move-keep" ${ck} title="改回由較新的單自動取代">改回自動取代</button>` : ''}${undo || html`<button class="btn sm" data-action="move-cancel" ${ck}>${m.cancelled ? '恢復這筆' : '取消調課'}</button>`}<button class="btn sm row-del" data-action="move-del" ${ck} aria-label="刪除第 ${i + 1} 筆">刪除</button>`;
}

/** 明細表（逐筆、某一張單、某一天共用）：有班級、老師欄 */
function moveTable(app, all, { multi, cls, result, flagged = new Map(), byMonth = false }) {
  // 週次｜原訂日期｜原訂節次｜改訂日期｜改訂節次（§53.4，取代「序」與「原訂 → 改訂」）
  const days = all.map((r) => ({ date: r.m.from?.date ?? '' })).filter((d) => d.date).sort((a, b) => a.date.localeCompare(b.date));
  const month = byMonth ? pickedMonth(days, app.ui.mvMonth) : '';
  const state = sortState(app.ui, 'mvSort');
  const list = sortRows(month ? all.filter((r) => r.m.from?.date?.startsWith(month)) : all, state, {
    week: (r) => r.m.from?.date ?? '', date: (r) => r.m.from?.date ?? '', period: (r) => r.m.from?.period,
    toDate: (r) => r.m.to?.date ?? '', toPeriod: (r) => Number(r.m.to?.period), subject: (r) => rowSubject(r) ?? '',
  });
  if (!list.length) return html`<div class="empty-state">沒有符合條件的調課。</div>`;
  const cols = multi ? 9 : 8;   // 週次欄以外的欄數
  // 清單上「要核對」的那幾筆：在紀錄表也寫原因、可直接按「確認無誤」
  const checkRow = (r) => {
    const f = r.m.pending ? null : flagged.get(r.m.id);
    return f ? html`<tr class="row-msg row-warn"><td class="l td-full warn" colspan="${cols}"><div>! 要核對：${f.texts.join('；')} <button type="button" class="btn sm no-print" data-action="issue-ack" data-id="${f.id}" data-moves="${r.m.id}">確認無誤，維持調課</button></div></td></tr>` : '';
  };
  // 批次列（#302）：自動取代的列只能個別恢復
  const keyOf = (r) => `${r.k}|${r.m.id}`;
  const pickable = list.filter((r) => !r.a.autoReplacedBy);
  const keysIf = (f) => pickable.filter(f).map(keyOf);
  const bar = batchBar(app, 'mv', pickable.map(keyOf), [
    { action: 'mv-batch-confirm', primary: true, label: (n) => `照單調課 ${n} 筆`, keys: keysIf((r) => r.m.pending || r.log?.mismatch) },
    { action: 'mv-batch-cancel', label: (n) => `取消 ${n} 筆調課`, keys: keysIf((r) => !r.m.cancelled && r.m.slip !== 'cancel') },
    { action: 'mv-batch-restore', label: (n) => `恢復 ${n} 筆調課`, keys: keysIf((r) => r.m.cancelled) },
    { action: 'mv-batch-del', del: true, label: (n) => `刪除 ${n} 筆調課` },
  ]);
  const head = (col, label, cls) => sortHead(app.ui, 'mvSort', col, label, cls);
  const when = (x) => (x?.date ? fmtDate(x.date) : '');
  const slotNo = (x) => (x?.date ? periodLabel(x.period) : '');   // 定案稿 T4：格內寫「第 3 節」（#474）
  return html`${byMonth ? monthFilter(days, 'mvMonth', month) : ''}${sortPick(app.ui, 'mvSort', [['date', '原訂日期'], ['toDate', '改訂日期'], ['subject', '科目']])}${bar}<div class="scroll"><table class="t stack moves-t" data-freeze="2">
    <thead><tr>${head('week', '週次', 'num')}${head('date', '原訂日期')}${head('period', '原訂節次')}${head('toDate', '改訂日期')}${head('toPeriod', '改訂節次')}${multi ? html`<th>班級</th>` : ''}<th>單號</th>${head('subject', '科目・老師')}<th>狀態</th><th>操作</th></tr></thead>
    ${weekBodies(app.data, list, { date: (r) => r.m.from?.date, merge: mergesWeeks(state), row: (r, i) => {
      const messages = cls && !r.m.pending && r.k === cls.classKey && !flagged.has(r.m.id) ? problemNotes(app, cls, result, r.m) : [];
      const focus = isAt(app, r.m);
      return {
        attrs: html`class="${[focus && 'row-focus', r.m.pending && 'row-warn', messages.length && 'has-msg'].filter(Boolean).join(' ')}" ${focus ? raw('tabindex="-1"') : ''}`,
        cells: html`<td class="td-head nw" data-label="原訂日期">${r.a.autoReplacedBy || pickable.length < 2 ? '' : pickRowBox(app, 'mv', keyOf(r), `第 ${i + 1} 筆`)}${when(r.m.from)}</td><td class="nw" data-label="原訂節次">${slotNo(r.m.from)}</td><td class="nw" data-label="改訂日期">${when(r.m.to)}</td><td class="nw" data-label="改訂節次">${slotNo(r.m.to)}</td>${multi ? html`<td class="nw" data-label="班級">${r.name}${r.t ? '' : html` <span class="small muted">（沒有名單）</span>`}</td>` : ''}<td class="nw" data-label="單號">${sheetLabel(r.m)}</td><td class="nw" data-label="科目・老師">${r.m.subject ?? ''}${r.log?.resolvedSubject && r.log.resolvedSubject !== r.m.subject ? ` → ${r.log.resolvedSubject}` : ''}${r.teacher ? html`<span class="small muted">・${r.teacher}</span>` : ''}</td>
        <td class="td-full mv-state">${stateCell(app, r)}</td><td class="td-full"><div class="actions">${rowActions(app, r, i)}</div></td>`,
        after: [msgRow('danger', cols, messages), checkRow(r)],
      };
    } })}</table></div>`;
}

/** 清單上「要核對」的件 → 每筆調課的原因（給調課紀錄表用） */
function flaggedMoves(list) {
  const out = new Map();
  for (const d of list) for (const f of d.item.ackFacts ?? []) for (const id of f.moveIds) {
    const hit = out.get(id) ?? out.set(id, { id: d.item.id, texts: [] }).get(id);
    if (!hit.texts.includes(f.text)) hit.texts.push(f.text);
  }
  return out;
}

const pendingOf = (rows) => rows.filter((r) => r.m.pending || r.state === 'conflict');

/** 黃色提示（第五批第 1 項）：寫件數，右側按鈕跳到本頁清單；已確認匯入完整的事放在同一列尾端 */
function problemHint(data, n, counted) {
  if (!n) return '';
  return html`<div class="status-bar warn page-status" role="status"><b>! ${n} ${counted ? '件調課單問題要處理' : '筆待確認'}</b><span>待確認的先照原課表計算</span>
    <button type="button" class="btn sm primary no-print" data-action="goto-reasons" data-v="${counted ? 'mv-issues' : 'mv-uncounted'}">前往處理 ↓</button>${movesConfirmed(data) ? html`<span class="small status-tail">${movesConfirmedText(data)}<button type="button" class="btn sm ghost no-print" data-action="moves-revoke">撤銷確認</button></span>` : ''}</div>`;
}

/** 不列入件數的待確認（不檢核的班，或還算不出結果的班） */
function uncountedCard(app, list, rows, counted) {
  if (!list.length) return '';
  const papers = new Map();   // 一張單一組，整張的按鈕放在那張單的最下方（#491）
  for (const r of list) { const k = `${r.k}|${r.m.source ?? ''}|${r.m.sheetId ?? r.m.id}`; papers.set(k, [...(papers.get(k) ?? []), r]); }
  return html`<details class="card pending-card" id="mv-uncounted" ${counted && !list.some((r) => isAt(app, r.m)) ? '' : raw('open')}>
    <summary>${counted ? `另有 ${list.length} 筆待確認不列入件數（沒有名單的班，不影響結果）` : `待確認 ${list.length} 筆`}</summary>
    ${[...papers.values()].map((g) => {
      const pending = g.filter((r) => r.m.pending).map((r) => r.m);
      const acts = pending.length > 1 || (pending.length && needsWhole(pending)) ? sheetActions(g[0].k, pending) : [];
      return html`<ul class="pend-items">${g.map((r) => pendRow(app, r, rows, pending.length))}</ul>${acts.length ? html`<div class="actions no-print">${acts.map((a) => html`<button type="button" class="btn sm ${a.primary ? 'primary' : ''}" data-action="${a.action}" data-ck="${a.data.ck}" data-ids="${a.data.ids}">${a.label}</button>`)}</div>` : ''}`;
    })}</details>`;
}

const kindOf = (r) => (r.m.pending ? pendingKind(r.m) : 'conflict');
const kindName = (k) => (k === 'conflict' ? '同節多課' : k === 'linked' ? '同張單其他筆有問題' : KIND_NAMES[k]);

/**
 * 一筆待確認（或同節多課）的處理列：問題一句話、調課或不調課、當天課表（第 7 項）。
 * inCard：這張卡片共幾筆待確認。同組就是全部時，「這組…」和卡片最下方「整張…」是同一件事，列上不重複放（#491）
 */
function pendRow(app, r, rows, inCard = 0) {
  const fix = app.ui.mvFix;
  const p = pendingPair(r.m);
  p.table ||= tableSubject(r.sc, r.m.from);   // 單據與課表的科目都寫出來
  const linked = r.m.pending && pendingKind(r.m) === 'linked';
  const editing = fix?.ck === r.k && fix?.id === r.m.id;
  const dayOpen = app.ui.mvDay === `${r.k}|${r.m.id}`;
  const verOpen = app.ui.mvVer === `${r.k}|${r.m.id}`;
  const differ = p.slip && p.table && p.slip !== p.table;
  // 設計稿 P06：問題寫成一句話；當天課表是看得到的按鈕，不藏在下拉箭頭
  // 改回舊安排：只能整張一起決定（只套其中一列會留下半套互換）
  const revert = r.m.pending && pendingKind(r.m) === 'revert';
  // 標題或檔名寫了取消（#311）：整張一起決定，先寫出原因，不給逐筆的按鈕
  const maybe = r.m.pending && pendingKind(r.m) === 'maybe';
  const why = maybe ? `${r.m.pendingReason.match(/可能已取消（.*?）(?=，勾選|；|$)/)?.[0] ?? '可能已取消'}。單子作廢了就選「整張照單取消」；學校仍照這張單上課才選「整張照單調課」。${differ ? `另外，調課單寫「${p.slip}」，但課表這節是「${p.table}」。` : ''}`
    : revert ? '和後來已被別張單改掉的舊內容相同。只是重匯舊檔就選「整張不改，維持目前安排」；學校改回原安排才選「整張改回原安排」。'
    : differ ? `調課單寫「${p.slip}」，但課表這節是「${p.table}」。` : kindOf(r) === 'conflict' ? '這一節同時排了兩門課。' : linked ? '同一張調課單的其他筆有問題，整張一起確認。' : kindOf(r) === 'empty' ? '原訂那一節課表上沒有課：多半是前一張調課單還沒匯入，匯入後自動解除。' : `${kindName(kindOf(r))}。`;
  const days = [...new Set([r.m.from?.date, r.m.to?.date].filter(Boolean))].map((d) => fmtDate(d, false)).join('、');
  // 互換組不能只套一半（#308）：同組還有別筆待確認時，「照單調課」改成整組一起
  const sheet = (r.sc.moves ?? []).filter((m) => m.sheetId === r.m.sheetId && m.source === r.m.source);
  const group = r.m.pending && sheet.length > 1 && canSplitSheet(sheet) ? swapGroups(sheet).find((g) => g.some((m) => m.id === r.m.id)) ?? [] : [];
  const mates = group.filter((m) => m.pending).map((m) => m.id);
  const same = mates.length > 1 && mates.length === inCard;
  const asIs = () => (mates.length > 1
    ? html`<button class="btn sm" data-action="mvg-apply" data-ck="${r.k}" data-id="${r.m.id}" data-ids="${mates.join(',')}">這組照單調課（${mates.length} 筆）</button>`
    : html`<button class="btn sm" data-action="move-confirm-one" data-ck="${r.k}" data-id="${r.m.id}">這筆照單調課</button>`);
  // 互換組不能只取消一半：同組一起不調課
  const off = mates.length > 1
    ? html`<button class="btn sm" data-action="mvg-reject" data-ck="${r.k}" data-id="${r.m.id}" data-ids="${mates.join(',')}">這組不調課（${mates.length} 筆）</button>`
    : html`<button class="btn sm" data-action="move-cancel" data-ck="${r.k}" data-id="${r.m.id}">${r.m.pending ? '這筆不調課' : '取消這筆調課'}</button>`;
  return html`<li class="pend-item${isAt(app, r.m) ? ' row-focus' : ''}${linked ? ' pend-linked' : ''}" ${isAt(app, r.m) ? raw('tabindex="-1"') : ''}>
    <div class="pend-line">${isAt(app, r.m) ? AT_PILL : ''}<span class="pend-span">${moveSpan(r.m, rowSubject(r))}</span><span class="pill ${linked ? 'info' : 'danger'}">${kindName(kindOf(r))}</span></div>
    <p class="pend-why">${why}</p>
    <div class="actions no-print">${maybe || revert ? '' : html`${r.m.pending ? html`<button class="btn sm primary" data-action="move-fix" data-ck="${r.k}" data-id="${r.m.id}">${differ ? `改成${p.table}再調課…` : '修正後調課…'}</button>${same || kindOf(r) === 'empty' ? '' : asIs()}` : ''}${same ? '' : off}`}
      <span class="spacer"></span>${r.m.pending && (r.sc.timetableVersions ?? []).length > 1 ? html`<button class="btn sm" data-action="mv-ver" data-value="${r.k}|${r.m.id}" aria-expanded="${verOpen}">換一版課表比對</button>` : ''}<button class="btn sm" data-action="mv-day" data-value="${r.k}|${r.m.id}" aria-expanded="${dayOpen}">${dayOpen ? '收起' : '看'} ${days} 課表</button></div>
    ${editing ? fixForm(fix) : ''}${verOpen ? html`<div class="pend-sub">${versionCompare(r)}</div>` : ''}${dayOpen ? html`<div class="pend-sub">${dayTables(app, r, rows)}</div>` : ''}</li>`;
}

/** 換一版課表比對（第 7 項）：列出各版課表在原訂、改訂兩節是什麼科目，和單據對得上的那一版可以直接照它套用 */
function versionCompare(r) {
  const vs = r.sc.timetableVersions ?? [];
  if (vs.length < 2 || !r.m.from?.date) return '';
  const subjectAt = (v, slot) => {
    if (!slot?.date) return '';
    const wd = new Date(`${slot.date}T00:00:00Z`).getUTCDay();
    const c = v.cells?.[wd]?.[slot.period];
    return c?.subject ?? c?.odd?.subject ?? c?.even?.subject ?? '';
  };
  const want = String(r.m.subject ?? '');
  const fits = (x) => !!want && !!x && (x.includes(want) || want.includes(x));
  return html`<div class="ver-cmp"><table class="t compact"><thead><tr><th>課表版本</th><th>原訂那節</th><th>改訂那節</th><th>操作</th></tr></thead><tbody>
    ${vs.map((v) => { const a = subjectAt(v, r.m.from); const b = subjectAt(v, r.m.to); const ok = fits(a);
      return html`<tr class="${ok ? 'ver-fit' : ''}"><td>${v.label ?? v.id}<div class="small muted">${fmtDate(v.startDate, false)}～${fmtDate(v.endDate, false)}</div></td><td>${ok ? '✓ ' : ''}${a || '沒課'}</td><td>${b || '沒課'}</td>
        <td>${ok ? html`<button class="btn sm" data-action="move-confirm-one" data-ck="${r.k}" data-id="${r.m.id}">照這版課表調課</button>` : ''}</td></tr>`; })}
  </tbody></table><p class="small muted">單據寫「${want || '（沒寫科目）'}」；打勾的版本和單據對得上，可能是照舊課表開的單。</p></div>`;
}

/** 點一列看那天的小課表（第 7 項）：這班當天套用前、套用後各節，標出移走與移入的位置 */
function dayTables(app, r, rows) {
  const sc = r.sc;
  if (!sc?.timetableVersions?.length || !app.data.semester?.startDate) return html`<p class="small muted">這班沒有課表，看不到那天的課。</p>`;
  // 套用前／套用後：照清單原本的順序（匯入先後會影響哪一筆有效）
  const saved = autoSupersededOf(app.data, sc).moves;
  // 被取代、整張不套用的列也要交給引擎：它們不套用，但擋住自己取代過的舊列（#289）
  const applied = saved.filter((m) => !m.pending && m.id !== r.m.id);
  const dayMarks = app.data.school.calendar?.dayMarks ?? [];
  const build = (moves) => buildActualSchedule({ semester: app.data.semester, timetableVersions: sc.timetableVersions, moves, dayMarks });
  // 套用後＝整張單按確認之後的課表（和「整張照單調課」同樣的結果，在複本上做），只套一列會出現空堂或同節兩科
  const trial = structuredClone(app.data);
  confirmPendingMove(trial, r.k, r.m.id);
  const confirmed = autoSupersededOf(trial, trial.school.classes[r.k]).moves;
  const sheetRows = confirmed.filter((m) => !m.pending && saved.some((x) => x.id === m.id && x.pending && x.sheetId === r.m.sheetId && x.source === r.m.source)).length;
  let before, after;
  try { before = build(applied); after = build(confirmed.filter((m) => !m.pending)); } catch { return ''; }
  const days = [...new Set([r.m.from?.date, r.m.to?.date].filter(Boolean))];
  // 一節的內容（同節兩科都列出）
  const text = (sch, date, p) => { const x = daySlots(sch, date).find((s) => String(s.period) === String(p)); return x ? [...(x.displaced ?? []).map((o) => o.subject), x.subject].join('＋') : '空堂'; };
  // 整張一起套用時，同一天的其他節次也可能跟著變
  const periodsOn = (date) => [...new Set([...daySlots(before, date), ...daySlots(after, date), r.m.from, r.m.to].filter((x) => x && (!x.date || x.date === date)).map((x) => String(x.period)))].sort((x, y) => Number(x) - Number(y));
  const changes = days.flatMap((date) => periodsOn(date).map((period) => ({ s: { date, period }, was: text(before, date, period), now: text(after, date, period) })));
  const entry = after.moveLog.find((m) => m.id === r.m.id);
  const status = entry?.status;
  // 這幾種狀態課表不會動：寫原因，不畫「套用後」（以前照節次硬標移走、移入，兩欄卻一樣）
  const WHY = { superseded: '同一節已有發文日期較新的調課單，以較新那張為準', duplicate: '和另一張調課單重複', cancelled: '這筆已取消', outside_semester: '日期不在學期內', invalid: '日期或節次看不懂' };
  const stuck = !!WHY[status];
  const why = stuck ? after.anomalies.find((a) => a.moveId === r.m.id && a.severity === 'error')?.message ?? (entry.replacedBy?.byImport ? '同一節有後匯入的調課單，以那一張為準' : WHY[status]) : '';
  const same = !stuck && changes.every((c) => c.was === c.now);
  const head = stuck ? html`<p class="note warn">! 套用不了，課表不會改變：${readableDates(why)}</p>`
    : same ? html`<p class="note info">● 調的兩節是同樣的課，套用前後科目相同。</p>`
      : html`<ul class="day-changes">${changes.filter((c) => c.was !== c.now).map((c) => html`<li><span class="nw">${fmtDate(c.s.date)} ${periodLabel(c.s.period)}</span>：${c.was} → <b>${c.now}</b></li>`)}</ul>`;
  const whole = !stuck && sheetRows > 1 ? html`<p class="small muted">「套用後」是整張調課單 ${sheetRows} 筆待確認都套用的結果。</p>` : '';
  return html`<div class="day-pair">${head}${whole}${days.map((date) => {
    const periods = periodsOn(date);
    const changed = (p) => text(before, date, p) !== text(after, date, p);
    const row = (label, sch, mark) => html`<tr><th scope="row">${label}</th>${periods.map((p) => html`<td class="${mark && changed(p) ? 'day-diff' : ''}">${text(sch, date, p)}</td>`)}</tr>`;
    return html`<div class="scroll"><table class="t compact day-t"><caption>${r.name ?? ''} ${fmtDate(date)}</caption><thead><tr><th></th>${periods.map((p) => html`<th>${periodLabel(p)}</th>`)}</tr></thead>
      <tbody>${row(stuck || same ? '目前' : '套用前', before, false)}${stuck || same ? '' : row('套用後', after, true)}</tbody></table></div>`;
  })}</div>`;
}

/** 修正後調課：就地改科目、日期、節次 */
function fixForm(f) {
  const p = (key) => html`<select data-action="mvfix-field" data-key="${key}">${PERIODS.map((x) => html`<option value="${x}" ${String(f[key]) === String(x) ? raw('selected') : ''}>${periodLabel(x)}</option>`)}</select>`;
  return html`<div class="fix-form no-print">
    <label class="field">單據科目<input type="text" value="${f.subject ?? ''}" data-action="mvfix-field" data-key="subject"></label>
    <label class="field">原訂日期<input type="date" value="${f.fromDate ?? ''}" data-action="mvfix-field" data-key="fromDate"></label><label class="field">原訂節次${p('fromPeriod')}</label>
    <label class="field">改訂日期<input type="date" value="${f.toDate ?? ''}" data-action="mvfix-field" data-key="toDate"></label><label class="field">改訂節次${p('toPeriod')}</label>
    <div class="actions"><button class="btn sm primary" data-action="move-fix-apply">改好並調課</button><button class="btn sm" data-action="move-fix-close">取消</button></div></div>`;
}

const VIEWS = [['sheet', '依調課單分組'], ['list', '逐筆列表'], ['date', '依日期查']];

/** 調課紀錄（第 6 項）：預設依調課單分組；也可逐筆、或挑一天看全校當天的調課 */
function movesBody(app, cls, result, rows, scoped, flagged) {
  const view = VIEWS.some(([k]) => k === app.ui.mvView) ? app.ui.mvView : 'sheet';
  const multi = new Set(rows.map((r) => r.k)).size > 1 || !!scoped.cross;
  const shown = app.ui.moveAt ? rows : filterMoves(rows, app.ui.mvf ?? {});
  const seg = html`<div class="seg" role="group" aria-label="檢視方式">${VIEWS.map(([k, l]) => html`<button aria-pressed="${view === k}" data-action="ui" data-key="mvView" data-value="${k}">${l}</button>`)}</div>`;
  const opts = { multi, cls: scoped.cross ? null : cls, result, flagged };
  let body;
  if (view === 'list') body = moveTable(app, shown, { ...opts, byMonth: true });
  else if (view === 'date') {
    const day = app.ui.mvDay || todayIso();
    const list = shown.filter((r) => r.m.from?.date === day || r.m.to?.date === day);
    body = html`<div class="toolbar"><label class="field">日期<input type="date" value="${day}" data-action="ui-input" data-key="mvDay"></label><span class="small muted">${fmtDate(day)}：原訂或改訂在這一天的調課 ${list.length} 筆</span></div>${moveTable(app, list, opts)}`;
  } else body = sheetGroups(app, shown, opts);
  return html`<section class="card sticky-list">
    <div class="card-head"><h2 class="title-bar">調課紀錄</h2>${seg}</div>
    ${filterBar(app, rows, shown, multi)}
    ${body}
  </section>`;
}

/** 依調課單分組：每張一列（發單日與張次、筆數、牽涉班級、待確認、自動取代），點「看明細」展開 */
function sheetGroups(app, rows, opts) {
  if (!rows.length) return html`<div class="empty-state">沒有符合條件的調課。</div>`;
  const groups = new Map();
  for (const r of rows) { const key = `${String(r.m.sheetId ?? '').replace(/@.*$/, '')}|${issuedDateOf(r.m) ?? ''}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(r); }
  const open = new Set(app.ui.mvSheets ?? []);
  const list = [...groups].sort((a, b) => (issuedDateOf(b[1][0].m) ?? '').localeCompare(issuedDateOf(a[1][0].m) ?? '') || a[0].localeCompare(b[0], 'zh-Hant', { numeric: true }));
  return html`<div class="scroll"><table class="t stack sheet-t"><thead><tr><th>調課單</th><th class="num">筆數</th>${opts.multi ? html`<th>牽涉班級</th>` : ''}<th>狀態</th><th>操作</th></tr></thead>
    <tbody>${withMonthRows(list, ([, g]) => issuedDateOf(g[0].m), opts.multi ? 5 : 4, ([key, g]) => {
      const on = open.has(key) || g.some((r) => isAt(app, r.m));
      const pend = g.filter((r) => r.m.pending).length;
      // 收合時也看得到有被蓋掉的：撞節自動取代、發單日較新的單、更改單都算；同一天而後匯入的另外寫
      const late = g.filter((r) => r.by?.byImport).length;
      const rep = g.filter((r) => r.auto || (isReplaced(r.by) && !r.by.byImport)).length;
      const wins = new Set(g.flatMap((r) => r.beats.map((m) => `${r.k}|${m.id}`))).size;
      const copies = g.filter((r) => r.copy).length;   // 教師聯：以班級通知單為準，只留紀錄
      const classes = [...new Set(g.map((r) => r.name))];
      return html`<tr class="${pend ? 'row-warn' : ''}"><td class="td-head nw">${sheetLabel(g[0].m) || '（沒有單號）'}</td><td class="num" data-label="筆數">${g.length}</td>${opts.multi ? html`<td class="small" data-label="牽涉班級">${classes.slice(0, 6).join('、')}${classes.length > 6 ? ` 等 ${classes.length} 班` : ''}</td>` : ''}
        <td class="td-full">${pend ? html`<span class="pill warn">! ${pend} 筆待確認</span> ` : copies === g.length ? html`<span class="pill info">● 以班級通知單為準</span> ` : html`<span class="pill ok">✓ 已核對</span> `}${copies && (pend || copies < g.length) ? html`<span class="small">${copies} 筆以班級通知單為準</span> ` : ''}${rep ? html`<span class="small">${rep} 筆已由較新的單取代</span> ` : ''}${late ? html`<span class="small">${late} 筆被後匯入的單取代</span> ` : ''}${wins ? html`<span class="small">取代先前 ${wins} 筆</span>` : ''}</td>
        <td class="td-end no-print"><button class="btn sm" data-action="mv-sheet-toggle" data-key="${key}" aria-expanded="${on}">${on ? '收起明細' : '看明細'}</button></td></tr>
        ${on ? html`<tr class="sheet-detail"><td colspan="${opts.multi ? 5 : 4}">${moveTable(app, g, opts)}</td></tr>` : ''}`;
    })}</tbody></table></div>`;
}
