// 檢核結果（清單 27）：結論、三張名單卡、原因清單（讀 app/issues.js，和待處理頁同一份）、預設收起的全班矩陣、明細抽屜。
import { fileIcon, fileLabel, fmtClass } from '../filebtn.js';
import { pickRowBox } from '../batch.js';
import { setListOrder } from '../listorder.js';
import { doubtLookup } from '../credits.js';
import { doubtMark } from './doubt.js';
import { remindFor, absentAlertOf, electiveTag } from '../../src/constants.js';
import { movesStatus } from './movesconfirm.js';
import { isMoveProblem, noticeKey } from '../../src/move-notices.js';
import { rangeName } from './rangecard.js';
import { crossPanel } from './crosspanel.js';
import { gapSentence, subjectLabel } from '../../src/wording.js';
import { html, raw, modeLabel, verdictView, fmtDate, periodLabel, officialOf, officialResult, reportModeOf, splitText, icon } from '../ui.js';
import { reportItems } from '../report.js';
import { duplicateMessages, trackedClasses, dismissedNotices, compute, classView } from '../model.js';
import { moveNoteOf, coverageThrough, dataAsOf } from './movenote.js';
import { stepHead, modeTag } from './shell.js';
import { fixTarget } from './fixlink.js';
import { pendKey, pendSource, isAcked } from '../pending.js';
import { moveName } from '../../src/schedule.js';
import { countedEntries, pinnedCount, peekView } from './deductions.js';
import { hasAbsenceData } from '../flow.js';
import { issuesFor, issueState, finalStatus } from '../issues.js';
import { classLacks, lackingClasses } from '../lack.js';
import { drawerView } from './drawer.js';
import { overviewChart } from './ovchart.js';
import { printHead } from '../printhead.js';
import { homeBar } from './homebar.js';
import { homeChart, streakCard, topCard } from './home.js';
import { homeModel, allLeaves, halfSummary, weekTotals } from '../home.js';
import { lockedFinal } from '../final.js';
import { homeroomTag, homeroomOf } from '../homeroom.js';
import { staleReason } from '../originals.js';
import { staleBanner } from './originals.js';
import { verdictCard } from './verdictcard.js';
import { reviewCard, patternCard, weekGapCard } from './reminders.js';
import { finalCard, finalLine } from './finalcard.js';
import { isSchoolView } from './scope.js';
import { scopeChanges } from '../verdicts.js';
import { waivedTag, waivedNote } from '../decisionlist.js';

/** #307：三欄名單各先列幾人 */
export const OV_CAP = 10;

/** #500：名單卡姓名旁的三句（使用者指定用詞） */
export const CREDIT_LINES = Object.freeze([['reached', '達學期 0 分', 'st-danger'], ['near', '達學期預警', 'st-warn'], ['remind', '達提醒', '']]);

/**
 * 一位學生各級的學分總計。lists＝{ reached, near, remind }（同一科只在目前那一級，暫停、不適用的不在裡面）。
 * waived(subject)＝改判「不以零分計」，不算進學期 0 分；credits(subject) 沒填的另外數。
 */
export function creditTotals(lists, credits, waived = () => false) {
  return CREDIT_LINES.map(([key, label, cls]) => {
    const subjects = (lists[key] ?? []).filter((sr) => key !== 'reached' || !waived(sr.subject));
    const known = subjects.map((sr) => credits(sr.subject)).filter((n) => Number.isFinite(n));
    return { key, label, cls, sum: known.reduce((a, b) => a + b, 0), unknown: subjects.length - known.length };
  }).filter((x) => x.sum || x.unknown);
}

/** 標題與清單裡的學生寫法：「1 號 林一帆」（DESIGN.md §6） */
export const seatName = (s) => `${s.seat ? `${s.seat} 號 ` : ''}${s.name}`;

/** 學生頁、單科頁連結；跨班總覽時帶 ?class= 讓頁面切到該生所在班級 */
export const stuHref = (st) => `#/student/${encodeURIComponent(st.student.id)}${st.classId ? `?class=${encodeURIComponent(st.classId)}` : ''}`;
export const subjHref = (st, subject) => `#/subject/${encodeURIComponent(st.student.id)}/${encodeURIComponent(subject)}${st.classId ? `?class=${encodeURIComponent(st.classId)}` : ''}`;
/** 單科明細並捲到扣除清單（矩陣的科目標頭用） */
export const dedHref = (st, subject) => `${subjHref(st, subject)}${st.classId ? '&' : '?'}at=ded`;

const checksOf = (result, cross) => (cross ? (result.classes ?? []).flatMap(({ cls, result: r }) => (r.readiness ?? []).map((c) => ({ ...c, who: cls.name, classId: cls.id }))) : result.readiness ?? []);

/** 判定前檢查的這一項讓整班暫停（不是只有某幾科） */
export const isClassHold = (c) => !c.ok && !!c.blocking && !c.subjects?.length;

const SEV = { error: 'danger', warning: 'warn', info: 'info' };

/** 目前範圍裡的班級（跨班時） */
const membersOf = (app, cls) => cls.members ?? trackedClasses(app.data);

export function overviewView(app, cls, result, { cross = false } = {}) {
  const ui = app.ui;
  const variant = ui.variant;
  const official = officialOf(app.data);
  const mode = reportModeOf(app);
  const trial = mode !== official;
  const classRank = new Map((result.classes ?? []).map((x, i) => [x.cls.id, i]));
  const students = [...result.students].sort((a, b) => (cross ? (classRank.get(a.classId) ?? 0) - (classRank.get(b.classId) ?? 0) : 0) || (a.student.seat ?? 999) - (b.student.seat ?? 999));
  const scope = cross ? membersOf(app, cls) : [cls];
  const sem = app.data.semester;
  const near = app.data.settings.near;
  const absentAlert = absentAlertOf(app.data.settings.absentAlert);

  const doubt = doubtLookup(app.data, cls, result);
  const reached = [], warn = [], held = [], remindOnly = [];
  let remindElsewhere = false;   // 有科目只達提醒、但人已列在已達或預警名單
  const levels = new Map();      // 學生 → 各級科目（姓名旁的學分總計）
  for (const st of students) {
    if (st.pendingVerify) continue;   // 缺曠待驗算：數字不可靠，不列入名單
    const mine = { st, reached: [], near: [], remind: [] };
    for (const sr of st.subjects) {
      const v = verdictView(sr, variant, mode);
      if (v.cls === 'held') held.push({ st, sr });
      else if (v.cls === 'all') mine.reached.push(sr);
      else if (v.cls === 'near') mine.near.push(sr);
      else if (v.cls === 'remind') mine.remind.push(sr);
    }
    levels.set(st, mine);
    if (mine.reached.length) reached.push(mine);
    if (mine.near.length) warn.push(mine);
    // 只達提醒：沒有任何一科已達或預警的人（#259 名單）
    if (mine.remind.length && !mine.reached.length && !mine.near.length) remindOnly.push(mine);
    else if (mine.remind.length) remindElsewhere = true;
  }
  const alerts = students.filter((s) => s.absentAlert).sort((a, b) => b.absentTotal - a.absentTotal);
  const heldNames = [...new Set(held.map((x) => x.sr.subject))];
  // 跨班範圍：暫停判定依班分組，不把某一班的暫停寫成「全校這一科暫停」
  const heldByClass = [];
  if (cross) for (const { st, sr } of held) {
    const key = st.classId ?? '';
    let g = heldByClass.find((x) => x.classId === key);
    if (!g) heldByClass.push(g = { classId: key, className: st.className ?? '', subjects: [], ids: [], why: sr.hold[0].message });
    g.ids.push(sr.subject);
    const name = subjectLabel(sr.subject, creditsOf(result, st, sr.subject));
    if (!g.subjects.includes(name)) g.subjects.push(name);
  }
  const heldShort = cross ? heldByClass.map((g) => `${g.className} ${g.subjects.length} 科`).join('、') : heldNames.join('、');
  const heldCount = cross ? `${heldByClass.length} 班有科目暫停判定` : `${heldNames.length} 科暫停判定`;
  const issues = issuesFor(app, cls, result);
  const status = finalStatus(result, issues);
  const classHolds = checksOf(result, cross).filter(isClassHold);
  const allHeld = new Set(classHolds.map((c) => c.classId ?? '')).size >= scope.length && classHolds.length > 0;
  const noData = !hasAbsenceData(app.data, scope);
  const unknown = allHeld ? '整班暫停判定' : status.key === 'none' ? '還沒匯入課表' : noData ? '還沒有缺曠資料' : '';
  // 資料不足不算待處理（第五批第 3 項）：單班寫在結論卡，跨班另開一張卡逐班寫
  const lacks = cross ? [] : classLacks(app.data, cls, result);
  const lacking = cross ? lackingClasses(app.data, cls, result) : [];
  const partial = !cross && status.key === 'temp';
  // 全校：有些班課表不完整時，不能說整批都可以下載
  const someBlocked = cross && (result.classes ?? []).some(({ result: r }) => r.blocked);

  const cov = coverageThrough(app.data, scope);
  const lastDate = dataAsOf(app.data, scope).date;
  // 第 3 項：分清楚「匯入日」（哪天匯入的）和「涵蓋日」（缺曠紀錄記到哪一天）
  const lastImported = cov.map((x) => x.imported).filter(Boolean).sort().at(-1) ?? '';
  const covText = !cov.length || cov.every((x) => !x.through) ? '尚未匯入缺曠檔（只算手動登記、貼上與補登）'
    : `缺曠紀錄涵蓋到 ${cov.every((x) => x.through === cov[0].through) ? fmtDate(cov[0].through, false) : cov.map((x) => `${x.name} ${x.through ? fmtDate(x.through, false) : '（沒有匯入）'}`).join('、')}${lastImported ? `（最近一次匯入在 ${fmtDate(lastImported, false)}）` : ''}`;
  const stale = cov.some((x) => x.stale);

  const zero = (n, some, none) => (n ? some : none);
  // 結論句的「要預警」不含已達的人（設計稿第二份第 31 項）：同一人不重複算
  const warnOnly = warn.filter((x) => !reached.some((r) => r.st === x.st));
  // 第 14 項：學生頁的上一位／下一位照這頁的順序（先已達、再預警，最後全班名單）
  const who = (st) => ({ id: st.student.id, cls: st.classId ?? cls.id, name: `${cross ? `${st.className} ` : ''}${seatName(st.student)}` });
  setListOrder(app, [...reached.map((x) => who(x.st)), ...warnOnly.map((x) => who(x.st)), ...remindOnly.map((x) => who(x.st)), ...(app.ui.ovMatrix ? students.map(who) : [])]);
  const sentence = unknown
    ? `—　${unknown}${unknown === '整班暫停判定' ? '' : '，不代表沒有缺課'}`
    : `${lastDate ? `截至 ${fmtDate(lastDate, false)}：` : ''}${zero(reached.length, `${reached.length} 人已達 1/3`, '沒有人達 1/3')}、${zero(warnOnly.length, `${reached.length ? '另 ' : ''}${warnOnly.length} 人要預警`, reached.length ? '沒有其他人要預警' : '沒有人要預警')}、${zero(heldNames.length, heldCount, '沒有科目暫停判定')}`;
  // 沒有缺曠紀錄：不寫「可出報告」，寫缺什麼（別的要核對的照樣列在下面）
  const waiting = !trial && noData && status.ok;
  const next = trial ? '這是參考試算，不能當正式結果，也不能下載缺課明細表。'
    : staleReason(app.data) ? '有資料是舊版規則讀的：核對原始檔或確認沿用後，才能下載缺課明細表、預警單與總表。'
    : status.key === 'none' ? '沒有課表就沒有節數，不列達標與否。'
      : partial ? '應出席節數偏少，可能把學生算成超過。補齊前只能看、不能當正式結果。'
        : waiting ? '應出席節數已算好；缺課要匯入後才知道。'
          : status.key === 'temp' ? '課表不完整的班，結果是暫定的，不能下載缺課明細表。'
            : status.blockedAll ? '先把下面的原因處理完，才能下載缺課明細表。'
              : status.key === 'yes' ? `${someBlocked ? '資料齊的班' : ''}可以下載報告了${issues.open.length ? `；另有 ${issues.open.length} 件可再核對，不影響結論。` : '。'}`
                : '結論會受待處理事項影響的學生，處理完才能下載；其他學生現在就能下載。';
  const tone = status.key === 'yes' ? 'ok' : status.key === 'none' ? 'info' : 'warn';
  const pill = trial ? html`<span class="pill info">參考試算</span>`
    : waiting ? html`<span class="pill info pill-lg">還沒有請假或缺曠紀錄</span>`
      : html`<span class="pill pill-lg ${tone}">${status.key === 'yes' ? '✓ ' : status.key === 'none' ? '' : '! '}${status.label}</span>`;
  // 狀態旁邊直接放下一步（第五批第 4 項）：有原因要看的給「看原因清單」；缺資料的給匯入入口
  const gapAction = lacks.find((x) => x.code === 'timetable_partial' || x.code === 'timetable_none') ?? (waiting ? lacks.find((x) => x.code === 'absence') : null);
  const pillAction = html`${!trial && issues.open.length ? html`<button type="button" class="btn sm primary no-print" data-action="goto-reasons">${status.key === 'yes' ? '看要核對的事' : '看原因清單'} ↓</button>` : ''}${gapAction && (status.key === 'none' || partial || waiting) ? html`<a class="btn sm no-print" href="${gapAction.href}">${gapAction.go} ›</a>` : ''}`;
  // 暫定與缺缺曠：狀態標籤沒寫到的，逐條補一行
  const moreLacks = lacks.filter((x) => !(waiting && x.code === 'absence') && !((status.key === 'none' || partial) && x.code.startsWith('timetable')));
  const temps = partial ? '（暫定）' : '';
  // 數字卡一律寫「N 人・M 人次」（#258）：人次＝該名單裡的學生×科目列數
  const count = (n, times) => (unknown ? '—' : html`<span>${n} 人</span>・<span>${times} 人次${n ? temps : ''}</span>`);
  const total = issues.items.length;

  const oldRules = staleReason(app.data);
  const blockReason = oldRules ? oldRules : trial ? '參考試算不能下載缺課明細表' : allHeld ? '整班暫停判定' : ['temp', 'none'].includes(status.key) ? status.label.replace(/^[^：]*：/, '') : '';
  // 課表不完整的班不出預警單、總表
  const slips = warn.filter((x) => !x.st.blocked);
  const sumOff = staleReason(app.data) || (!cross && result.blocked ? `${result.blocked}，結果是暫定的` : '');
  // 沒有缺曠紀錄的班不出班級總表：表上會像全班都沒缺課（使用者 2026-12-30）
  const NO_ABSENCE = '還沒有請假或缺曠紀錄，匯入缺曠檔後才能下載';
  const classSumOff = sumOff || (noData ? NO_ABSENCE : '');
  const noSummary = cross ? scope.filter((c) => !hasAbsenceData(app.data, [c])).length : 0;
  const allNoAbsence = cross && noSummary === scope.length;
  const schoolSumOff = staleReason(app.data) || (allNoAbsence ? NO_ABSENCE : '');
  const reportCount = reportItems(result, { mode, variant }).length;
  // 下載（#498、#505）：首頁最上面細列的第二行，全部攤開
  const dl = (attrs, label, primary = false, kind = '') => html`<button type="button" class="btn${primary ? ' primary' : ' sm'}${kind ? ` ${fmtClass(kind)}` : ''}" ${raw(attrs)}>${label}</button>`;
  // 有兩種格式的收成一顆，點開選
  const menu = (label, buttons) => html`<details class="hm-menu"><summary class="btn sm">${label} ▾</summary><div class="pop">${buttons}</div></details>`;
  // 全校總表（DESIGN.md §27）：固定出全校，看年級或單一班時寫明
  const viewing = cross ? rangeName(app.data, ui) : cls.name;
  const schoolMenu = menu('全校總表', html`${dl(`data-action="school-summary" data-kind="docx" ${oldRules ? 'disabled' : ''}`, fileLabel('word'), false, 'word')}${dl(`data-action="school-summary" data-kind="pdf" title="開啟列印視窗，選「另存為 PDF」" ${oldRules ? 'disabled' : ''}`, fileLabel('pdf'), false, 'pdf')}`);
  const todoList = dl(`data-action="todo-export" ${issues.open.length ? '' : 'disabled'} title="${issues.open.length ? '待處理事項列成一份 Excel，含班級、分類與說明' : '沒有待處理的事'}"`, '待處理清單');
  const notes = [blockReason && `缺課明細表：${blockReason}`,
    cross ? (allNoAbsence ? `班級總表：${NO_ABSENCE}` : noSummary ? `班級總表依班分開，${noSummary} 班沒有缺曠紀錄不產生` : '') : (noData ? `班級總表：${cls.name}・${NO_ABSENCE}` : ''),
    viewing === '全校' ? '' : `全校總表一律全校，不是只有${viewing}`].filter(Boolean);
  const downloads = html`<div class="hm-dl no-print" role="group" aria-label="下載"><span class="small muted">下載${cross ? rangeName(app.data, ui) : '本班'}</span>
    ${cross ? html`${dl(`data-action="report-bundle" data-scope="school" ${reached.length && !blockReason ? '' : 'disabled'} title="${blockReason || '已達 1/3 的科目，每科一份 Word＋Excel 加每位學生的總表；每班一個資料夾'}"`, fileLabel('zip', '缺課明細表（每班一個資料夾）', 18), true)}
      ${dl(`data-action="slip-school" data-mode="${mode}" data-students="${slips.map((x) => `${x.st.classId}:${x.st.student.id}`).join(',')}" ${slips.length && !oldRules ? '' : 'disabled'} title="${oldRules || '每位要預警的學生一份；每班一個資料夾'}"`, '預警單')}
      ${dl(`data-action="summary-school" ${schoolSumOff ? 'disabled' : ''} title="${schoolSumOff || '每班一份 Word＋Excel；每班一個資料夾'}"`, '班級總表')}
      ${todoList}${schoolMenu}
      ${dl('data-action="dl-open-dialog" data-scope="school" title="挑學生、科目、報表與格式再下載"', html`${fileIcon('files')}自訂下載…`)}`
      : html`${dl(`data-action="report-bundle" data-scope="flagged" ${reportCount && !blockReason ? '' : 'disabled'} title="${blockReason || '已達 1/3 的科目，每科一份 Word＋Excel，加上每位學生的總表'}"`, fileLabel('zip', `缺課明細表（${reportCount} 份）`, 18), true)}
      ${dl(`data-action="slip-all" data-mode="${mode}" data-students="${slips.map((x) => x.st.student.id).join(',')}" ${slips.length && !oldRules ? '' : 'disabled'} title="${sumOff}"`, `預警單（${slips.length} 人）`)}
      ${menu('班級總表', html`${dl(`data-action="report-summary" data-scope="class" data-kind="docx" ${classSumOff ? 'disabled' : ''} title="${classSumOff}"`, fileLabel('word'), false, 'word')}${dl(`data-action="report-summary" data-scope="class" data-kind="xlsx" ${classSumOff ? 'disabled' : ''} title="${classSumOff}"`, fileLabel('excel'), false, 'excel')}`)}
      ${todoList}${schoolMenu}
      ${dl(`data-action="dl-open-dialog" data-scope="class" data-cls="${cls.id}" title="挑學生、科目、報表與格式再下載"`, html`${fileIcon('files')}自訂下載…`)}
      ${dl(`data-action="pick-open" data-scope="flagged" ${reportCount && !blockReason ? '' : 'disabled'}`, '挑選缺課明細表項目…')}`}
    ${notes.length ? html`<p class="small muted hm-dl-note">${notes.join('；')}。</p>` : ''}
  </div>`;
  // 多元選修、分組課程達 1/3 的另外標出（#331）
  const subjectName = (st, subject, reached = false) => {
    const kind = reached ? result.subjects.find((x) => x.subject === subject)?.elective : null;
    const name = subjectLabel(subject, creditsOf(result, st, subject));
    return kind ? html`${name} <span class="tag">${electiveTag(kind, true)}</span>` : name;
  };
  const open = (st, subject) => html`data-action="drawer" data-student="${st.student.id}" data-subject="${subject ?? ''}"`;
  const nameBtn = (st, subject) => html`<button type="button" class="ov-name" ${open(st, subject)}>${cross ? `${st.className} ` : ''}${seatName(st.student)}</button>`;
  const numbers = (sr) => officialResult(sr, variant, mode);
  const own = (st) => { const n = st.subjects.filter((x) => x.hold?.length).length; return st.blocked ? html`<span class="small st-warn">! 暫定，不能出報告</span>` : blockReason ? html`<span class="small st-warn">! 暫不能出報告</span>` : n ? html`<span class="small st-warn">! 另有 ${n} 科暫停判定</span>` : html`<span class="small st-ok">✓ 可出報告</span>`; };

  const totals = (st) => {
    const lines = creditTotals(levels.get(st) ?? {}, (subject) => creditsOf(result, st, subject), (subject) => Boolean(waivedNote(app.data, st.classId ?? cls.id, st.student.id, subject)));
    return lines.length ? html`<p class="ov-credits small">${lines.map((x) => html`<span class="nw ${x.cls}">共 ${x.sum} 學分${x.label}${x.unknown ? `（另 ${x.unknown} 科沒填學分）` : ''}</span>`)}</p>` : '';
  };

  // 名單是空的也要寫原因（#259）：待驗算、暫停判定的不在名單裡，免得看成真的沒有人
  const pendCount = students.filter((s) => s.pendingVerify).length;
  const left = [pendCount ? `${pendCount} 位學生缺曠待驗算` : '', heldNames.length ? heldCount : ''].filter(Boolean).join('、');
  const emptyList = (text) => html`<p class="muted">${unknown ? `—（${unknown}）` : `${text}${left ? `（${left}，不列在名單裡）` : ''}`}</p>`;

  const reachedTimes = reached.reduce((n, x) => n + x.reached.length, 0);
  // #307：三欄和上方三張數字卡一一對應。人多的欄先列前 10 人，列印一律印全部
  // #528：看全校、年級時按班收合（點班名展開）；單一班沿用前 10 人
  const byClass = (id, list, render) => {
    const groups = new Map();
    for (const x of list) { const k = x.st.classId ?? ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
    return html`${[...groups].map(([classId, mine]) => {
      const key = `${id}|${classId}`;
      const shown = (ui.ovGroups ?? []).includes(key);
      return html`<div class="ov-group"><button type="button" class="ov-group-head" data-action="ov-group" data-id="${key}" aria-expanded="${shown}"><span aria-hidden="true">${shown ? '▾' : '▸'}</span> ${mine[0].st.className}（${mine.length} 人）</button>
        <div class="ov-group-body${shown ? '' : ' pg-off'}">${mine.map((x) => html`<div class="ov-person">${render(x)}</div>`)}</div></div>`;
    })}`;
  };
  const capped = (id, list, render) => {
    if (cross) return byClass(id, list, render);
    const open = Boolean(ui.ovAll?.[id]);
    return html`${list.map((x, i) => html`<div class="ov-person${!open && i >= OV_CAP ? ' ov-extra' : ''}">${render(x)}</div>`)}`;
  };
  const more = (id, ...lengths) => (!cross && lengths.some((n) => n > OV_CAP) ? html`<button type="button" class="btn sm no-print" data-action="ov-all" data-v="${id}" aria-expanded="${Boolean(ui.ovAll?.[id])}">${ui.ovAll?.[id] ? `只看前 ${OV_CAP} 人` : `看全部 ${lengths.reduce((a, b) => a + b, 0)} 人`}</button>` : '');
  const tab = ui.ovTab ?? 'ov-reached';
  const colClass = (id) => (tab === id ? '' : ' ov-off');
  const reachedCard = html`<section class="card ov-card ov-reached${colClass('ov-reached')}" id="ov-reached" aria-label="已達 1/3">
    <div class="card-head"><h2>✕ 已達 1/3</h2><span class="small muted">${unknown && !reached.length ? '—' : headCount(reached.length, reachedTimes)}</span></div>
    ${capped('ov-reached', reached, ({ st, reached: list }) => html`
      <div class="row">${nameBtn(st, list[0].subject)}${own(st)}</div>${totals(st)}
      ${list.map((sr) => { const r = numbers(sr); const over = r.numerator - Math.ceil(r.total / 3); return ovLine('danger', subjHref(st, sr.subject), html`${subjectName(st, sr.subject, true)}${waivedTag(app.data, st.classId ?? cls.id, st.student.id, sr.subject)}`, over > 0 ? `超過 ${over} 節` : '剛好達 1/3', r, doubtMark(doubt(st, sr.subject))); })}
      <div class="actions no-print"><button type="button" class="btn sm" ${open(st, list[0].subject)}>看明細</button></div>`)}
    ${more('ov-reached', reached.length)}
    ${reached.length ? (blockReason ? html`<p class="small muted">${blockReason}。</p>` : '') : emptyList('目前沒有人達 1/3。')}
  </section>`;

  // 數字卡與名單卡的人數、人次算同一群人（#258）：已達的人另外列在下面，不混進這兩個數字
  const times = (list) => list.reduce((n, x) => n + x.near.length, 0);
  const warnCount = times(warnOnly);
  const alsoNear = warn.filter((x) => !warnOnly.includes(x));
  const warnPerson = ({ st, near: list }) => html`
      <div class="row">${nameBtn(st, list[0].subject)}</div>${totals(st)}
      ${list.map((sr) => { const r = numbers(sr); return ovLine('warn', subjHref(st, sr.subject), subjectName(st, sr.subject), gapSentence(r.remaining), r, doubtMark(doubt(st, sr.subject))); })}
      <div class="actions no-print"><button type="button" class="btn sm" ${open(st, list[0].subject)}>看明細</button></div>`;
  const remindCount = remindOnly.reduce((n, x) => n + x.remind.length, 0);
  const remindText = `${remindFor(near).numerator}/${remindFor(near).denominator}`;
  const warnCard = html`<section class="card ov-card ov-near${colClass('ov-near')}" id="ov-near" aria-label="預警">
    <div class="card-head"><h2>! 預警 ${near.numerator}/${near.denominator}</h2><span class="small muted">${unknown && !warn.length ? '—' : headCount(warnOnly.length, warnCount)}${alsoNear.length ? '（已達的人列在左邊）' : ''}</span></div>
    ${capped('ov-near', warnOnly, warnPerson)}
    ${warnOnly.length ? '' : emptyList(alsoNear.length ? '沒有其他人要預警；已達 1/3 的人另有科目要預警，列在下面。' : '目前沒有人要預警。')}
    ${alsoNear.length ? html`<div class="ov-remind">
      <div class="card-head"><h3>! 已達的人，另有這些科要預警</h3><span class="small muted">${headCount(alsoNear.length, times(alsoNear))}</span></div>
      ${capped('ov-near', alsoNear, warnPerson)}
    </div>` : ''}
    ${more('ov-near', warnOnly.length, alsoNear.length)}
  </section>`;
  const remindCard = html`<section class="card ov-card ov-remind-col${colClass('ov-remind')}" id="ov-remind" aria-label="提醒">
      <div class="card-head"><h2>△ 提醒 ${remindText}</h2><span class="small muted">${unknown && !remindOnly.length ? '—' : headCount(remindOnly.length, remindCount)}</span></div>
      ${capped('ov-remind', remindOnly, ({ st, remind: list }) => html`
        <div class="row">${nameBtn(st, list[0].subject)}</div>${totals(st)}
        ${list.map((sr) => { const r = numbers(sr); return ovLine('', subjHref(st, sr.subject), subjectName(st, sr.subject), gapSentence(r.remaining), r, doubtMark(doubt(st, sr.subject))); })}
        <div class="actions no-print"><button type="button" class="btn sm" ${open(st, list[0].subject)}>看明細</button></div>`)}
      ${more('ov-remind', remindOnly.length)}
      ${remindOnly.length ? '' : emptyList(remindElsewhere ? '沒有人只達提醒；有科目達提醒的人已列在已達或預警名單。' : '目前沒有人只達提醒。')}
  </section>`;

  const most = Math.max(1, ...alerts.map((s) => s.absentTotal));
  const absentCard = html`<section class="card ov-card ov-absent" aria-label="曠課達提示節數">
    <div class="card-head"><h2>曠課（含缺）達 ${absentAlert} 節</h2><span class="small muted">${unknown && !alerts.length ? '—' : `${alerts.length} 人`}</span></div>
    ${alerts.map((st) => html`<button type="button" class="ov-bar" ${open(st, '')}><span class="n">${cross ? `${st.className} ` : ''}${seatName(st.student)}</span><span class="track"><i style="width:${(st.absentTotal / most * 100).toFixed(0)}%"></i></span><span class="v">${st.absentTotal} 節</span></button>`)}
    ${alerts.length ? '' : html`<p class="muted">${unknown ? `—（${unknown}）` : `目前沒有人曠課（含缺）達 ${absentAlert} 節。`}</p>`}
  </section>`;

  const issueOf = (subject) => issues.open.find((x) => x.subjects.has(subject));
  const pend = students.filter((st) => st.pendingVerify);
  const temp = students.reduce((n, st) => n + (st.pendingVerify ? 0 : st.subjects.filter((sr) => !sr.hold?.length && officialResult(sr, variant, mode).provisionalMissing).length), 0);

  const BUTTON = { crosscheck: (x) => `看 ${x.links?.length || x.lines.length} 處`, activity: () => '一次處理', slip: () => '去核對' };
  const label = (x) => (x.group === 'crosscheck' ? BUTTON.crosscheck(x) : x.id.includes(':activity|') ? BUTTON.activity() : x.group === 'slip' ? BUTTON.slip() : '去處理');
  const reason = (x) => html`<li class="reason ${x.status}">
    <span class="dot ${x.status === 'done' ? 'ok' : 'warn'}" aria-hidden="true">${x.status === 'done' ? '✓' : '●'}</span>
    <span class="what"><b>${x.title}</b>${app.data.demo ? html` <span class="pill info">範例示範</span>` : ''}<span class="small muted one-line">${x.status === 'done' ? '已處理' : x.id.includes(':elective|') || x.check ? x.detail : x.students.size || x.affected?.size || !x.detail ? issueState(x) : x.detail}</span></span>
    ${x.status === 'done' ? '' : html`<a class="btn sm no-print" href="#/todo?item=${encodeURIComponent(x.id)}">${label(x)}</a>`}
  </li>`;
  const reasonTitle = !issues.open.length ? '✓ 全部處理好了' : status.ok ? `再核對一下（${issues.open.length} 件，不影響結論）` : `還不能定案的原因（${issues.open.length} 件待處理）`;

  // ---------- 首頁（#505＋#498＋#528）：細列、結論與五張數字卡每個分頁都看得到，下面分頁 ----------
  const model = homeModel(app.data, app.rev, { classIds: scope.map((c) => c.id) });
  const range = cross ? rangeName(app.data, ui) : cls.name;
  const view = { kind: cross ? (ui.range?.grade != null ? 'grade' : 'school') : 'class', label: range, cls: cross ? undefined : model.classes[0] };
  const leaves = model.ready ? allLeaves(model) : [];
  const half = model.ready ? halfSummary(model) : { reached: 0, closest: 0 };
  const week = model.ready ? weekTotals(app.data, leaves, model) : null;
  const weekNote = week ? (week.prev == null ? '第一週' : week.now === week.prev ? '和上週相同' : `比上週${week.now > week.prev ? '多' : '少'} ${Math.abs(week.now - week.prev)} 節`) : '本週還沒有缺曠資料';
  const infoTile = (label, value, note) => html`<div class="ov-tile info static"><span>${label}</span><b>${value}</b><small>${note}</small></div>`;
  const page = ui.ovPage || 'sum';
  const PAGES = [['sum', '總覽'], ['list', '名單'], ['chart', '圖表'], ['cls', cross ? '各班' : '全班每科'], ['todo', '待辦與定案']];
  const panel = (id, body) => html`<div class="pg-panel${page === id ? '' : ' pg-off'}" id="pg-${id}" role="tabpanel" aria-label="${PAGES.find((x) => x[0] === id)[1]}">${body}</div>`;
  const fold = (id, title, note, body) => {
    const open = (ui.ovFolds ?? []).includes(id);
    return html`<section class="card hm-fold"><button type="button" class="hm-fold-head" data-action="ov-fold" data-id="${id}" aria-expanded="${open}"><span aria-hidden="true">${open ? '▾' : '▸'}</span><b>${title}</b><span class="small muted">${note}</span></button><div class="hm-fold-body${open ? '' : ' pg-off'}">${body}</div></section>`;
  };
  const teacher = cross ? '' : homeroomOf(app.data, cls);

  return html`
  <div class="page ov home">
    ${stepHead('overview', `${range}檢核結果`, html`${sem.label || ''}・${fmtDate(sem.startDate, false)}～${fmtDate(sem.endDate, false)}・${students.length} 位學生${teacher ? `・導師${teacher}` : ''}${modeTag(app)}`, html`<button type="button" class="btn sm" data-action="print">列印這頁</button>`)}
    ${printHead(app.data, lastDate, { term: false })}
    ${staleBanner(app)}
    ${trial ? '' : verdictCard(scopeChanges(app.verdictModel, isSchoolView(app) ? null : scope.map((c) => c.id)), { all: !!app.ui.vdAll, readOnly: !!app.termInfo?.readOnly, school: isSchoolView(app) })}
    ${homeBar(app, { classes: scope, model, view, issues, status: html`${pill}${pillAction}`, downloads })}
    <section class="card ov-verdict" aria-labelledby="ov-verdict-h">
      <h2 id="ov-verdict-h">${sentence}</h2>
      <p class="small muted">${lastDate ? `資料截至 ${fmtDate(lastDate, false)}・` : ''}${next}</p>
      ${moreLacks.map((x) => html`<p class="small ov-lack">● ${x.banner} <a class="fix-link no-print" href="${x.href}">${x.go} ›</a></p>`)}
      <div class="ov-tiles">
        <button type="button" class="ov-tile danger" data-action="goto-reasons" data-v="ov-reached"><span>✕ 已達 1/3</span><b>${count(reached.length, reachedTimes)}</b></button>
        <button type="button" class="ov-tile warn" data-action="goto-reasons" data-v="ov-near"><span>! 預警 ${near.numerator}/${near.denominator}</span><b>${count(warnOnly.length, warnCount)}</b></button>
        <button type="button" class="ov-tile info" data-action="goto-reasons" data-v="ov-remind"><span>△ 提醒 ${remindText}</span><b>${count(remindOnly.length, remindCount)}</b></button>
        ${infoTile('達 1/2 要適性輔導', unknown ? '—' : `${half.reached} 人`, half.reached ? '公假除外' : half.closest ? `最接近達 ${half.closest}%` : '')}
        ${infoTile('本週缺課', week ? `${week.now} 節` : '—', weekNote)}
      </div>
      ${lacking.length ? html`<p class="small muted">沒有課表或缺曠紀錄的班不列入人數；課表不完整的班照算、是暫定的。見「各班」分頁的「各班資料還缺什麼」。</p>` : ''}
      ${heldNames.length ? html`<p class="small st-warn">! ${heldCount}：${heldShort}</p>` : ''}
      ${total ? html`<div class="ov-foot"><div class="ov-progress"><progress max="${total}" value="${issues.done.length}" aria-label="處理進度"></progress><span class="small">${status.key === 'yes' && issues.open.length ? `另有 ${issues.open.length} 件可再核對（不影響結論）` : `已處理 ${issues.done.length}／共 ${total} 件`}</span></div></div>` : ''}
    </section>
    <div class="pg-tabs no-print" role="tablist" aria-label="內容分類">${PAGES.map(([id, label]) => html`<button type="button" role="tab" aria-selected="${page === id}" data-action="ui" data-key="ovPage" data-value="${id}">${label}</button>`)}</div>
    ${panel('sum', html`${weekGapCard(app.data, cls, result)}
      <div class="hm-two">${cross && model.ready ? topCard(app, model) : ''}${model.ready ? streakCard(app, model) : ''}</div>`)}
    ${panel('list', html`<div class="ov-tabs no-print" role="group" aria-label="名單">${[['ov-reached', '✕ 已達', reached.length], ['ov-near', '! 預警', warnOnly.length], ['ov-remind', '△ 提醒', remindOnly.length]].map(([id, label, n]) => html`<button type="button" class="cap" aria-pressed="${tab === id}" data-action="ui" data-key="ovTab" data-value="${id}">${label}${unknown && !n ? '' : ` ${n}`}</button>`)}</div>
      <div class="ov-cards">${reachedCard}${warnCard}${remindCard}</div>
    ${cross ? heldByClass.map((g) => { const item = issues.open.find((x) => x.classId === g.classId && g.ids.some((s) => x.subjects.has(s))); const list = g.subjects.length > 4 ? `${g.subjects.slice(0, 4).join('、')}等 ${g.subjects.length} 科` : g.subjects.join('、'); return html`<p class="note ov-held">暫停　<b>${g.className}</b> ${list}暫停判定：${g.why}，修好前這班名單不含這些科目。${item ? html` <a class="btn sm" href="#/todo?item=${encodeURIComponent(item.id)}">去處理</a>` : ''}</p>`; }) : ''}
    ${cross ? '' : heldNames.map((s) => { const item = issueOf(s); const why = held.find((x) => x.sr.subject === s).sr.hold[0].message; return html`<p class="note ov-held">暫停　<b>${subjectLabel(s, creditsOf(result, held.find((x) => x.sr.subject === s).st, s))}</b>暫停判定：${why}，修好前名單不含這一科。${item ? html` <a class="btn sm" href="#/todo?item=${encodeURIComponent(item.id)}">去處理</a>` : ''}</p>`; })}
    ${pend.length ? html`<p class="note ov-held">${pend.length} 位學生的缺曠驗算不一致（${pend.slice(0, 5).map((st) => seatName(st.student)).join('、')}${pend.length > 5 ? '⋯' : ''}），各科標「待驗算」，不列入名單。</p>` : ''}
    ${temp ? html`<p class="small muted">${temp} 人次含「缺」，判定是暫定的。「缺」自返校日起超過一個月仍未請假才轉曠課。</p>` : ''}

`)}
    ${panel('chart', html`${overviewChart(app, cls, result, students, { cross, variant, mode, unknown, lastDate, title: range, stuweek: false })}
      ${model.ready ? homeChart(app, model, leaves, view) : ''}`)}
    ${panel('cls', html`${cross ? html`${crossPanel(app, scope, ui.range?.grade ?? null)}
      ${duplicateMessages(app.data).map((m) => html`<div class="note warn">! ${m}</div>`)}
      ${lackCard(app, lacking)}` : ''}
    <section class="card ov-matrix sticky-list">
      <div class="card-head"><h2>全班每科細節</h2><button type="button" class="btn sm no-print" data-action="ui-toggle" data-key="ovMatrix" aria-expanded="${Boolean(ui.ovMatrix)}">${ui.ovMatrix ? '收起 ▴' : '看全班每科細節 ▾'}</button></div>
      ${ui.ovMatrix ? matrix(app, cls, result, students, { variant, mode, cross }) : ''}
    </section>`)}
    ${panel('todo', html`
      ${fold('review', '請複核與曠課提示', `曠課（含缺）達 ${absentAlert} 節 ${alerts.length} 人`, html`${reviewCard(students, { variant, mode, cross, clsName: cls.name, scopeName: range })}${absentCard}${patternCard(students, { variant, mode, cross })}`)}
      ${fold('final', '學期最終定案', lockedFinal(app.data) ? '已定案' : '尚未定案', html`${(isSchoolView(app) ? finalCard : finalLine)(app, app.termInfo?.cur ?? app.data.semester.label)}`)}
      ${fold('reasons', status.ok || !issues.open.length ? '要核對的事' : '還不能定案的原因', issues.open.length ? `${issues.open.length} 件${status.ok ? '，不影響結論' : ''}` : '全部處理好了', html`
    <section class="card ov-reasons" id="reasons" aria-labelledby="reasons-h">
      <div class="card-head"><h2 id="reasons-h">${reasonTitle}</h2></div>
      ${issues.groups.map((g) => html`<h3>${g.title}（${g.items.filter((x) => x.status === 'open').length}）</h3><ul class="reason-list">${g.items.map(reason)}</ul>`)}
      ${issues.items.length ? '' : html`<p class="muted">沒有待處理的事。</p>`}
    </section>

`)}
      ${fold('basis', '計算依據', '缺曠涵蓋日、調課單、不上課節次', html`
    <section class="card ov-basis" aria-label="計算依據">
      <div class="card-head"><h2>計算依據</h2><button type="button" class="btn sm no-print" data-action="peek" data-what="ded">查看哪些節不上課</button></div>
      <ul class="basis-list small">
        <li class="${stale ? 'st-warn' : ''}">${stale ? '! ' : ''}${covText}${stale ? '，已超過一週沒有匯入新的缺曠檔' : ''}</li>
        <li>${moveNoteOf(app)}</li>
        <li>不上課的節次 ${countedEntries(app.data).length} 筆${pinnedCount(app.data) ? `（${pinnedCount(app.data)} 筆單筆指定）` : ''}</li>
      </ul>
      ${movesStatus(app.data)}
    </section>

`)}`)}
    ${drawerView(app, result, {
      variant, mode, seatName,
      actions: (st) => html`<a class="btn sm" href="${stuHref(st)}">到學生頁下載個人檔案 ›</a>`,
    })}
    ${peekView(app)}
  </div>`;
}

/** 各班資料還缺什麼（第五批第 3 項）：班級膠囊，下面寫缺什麼、影響什麼、去哪匯入。不算待處理 */
function lackCard(app, lacking) {
  if (!lacking.length) return '';
  const pick = lacking.find((x) => x.cls.id === app.ui.lackAt) ?? lacking[0];
  return html`<section class="card ov-lacks" aria-label="各班資料還缺什麼">
    <div class="card-head"><h2>各班資料還缺什麼</h2><span class="pill info">不算待處理</span></div>
    <p class="small muted">有多少資料就檢核多少。點班級看缺什麼、影響哪些結果。</p>
    <div class="caps no-print" role="group" aria-label="資料不齊的班級">${lacking.map((x) => html`<button type="button" class="cap" aria-pressed="${x === pick}" data-action="ui" data-key="lackAt" data-value="${x.cls.id}">${x.cls.name}・${x.items.map((i) => i.short).join('、')}</button>`)}</div>
    ${pick.items.map((i) => html`<div class="lack-item"><b>${pick.cls.name}：${i.title}</b><p class="small">${i.effect}</p><a class="btn sm no-print" href="${i.href}">${i.go} ›</a></div>`)}
  </section>`;
}

/** 這位學生那一班的科目學分（跨班時同名科目各班可能不同） */
export const creditsOf = (result, st, subject) => (result.classes?.find((c) => c.cls.id === st.classId)?.result ?? result).subjects?.find((s) => s.subject === subject)?.credits;

export function variantSeg(ui, bare = false) {
  const seg = html`<div class="seg">
      <button type="button" aria-pressed="${ui.variant === 'noExclusion'}" data-action="ui" data-key="variant" data-value="noExclusion">不排除</button>
      <button type="button" aria-pressed="${ui.variant === 'majorExcluded'}" data-action="ui" data-key="variant" data-value="majorExcluded">排除</button>
    </div>`;
  return bare ? seg : html`<div class="check" role="group" aria-label="重大變故事假"><span class="muted">重大變故事假</span>${seg}</div>`;
}

const emptyText = () => '這個班還沒有學生。';

/** 全班矩陣：列全班、全部科目；格子寫「缺課合計／應上」與曠、事、缺分列，點格子看明細（使用者 2026-12-27） */
const headCount = (people, times) => `${people} 人・${times} 人次`;

/** 窄螢幕預設版型：一位學生一張卡，只列有缺課或待確認的科目（第三批回饋第 29 項） */
function studentCard(st, subjects, { variant, mode, cross, noData, waived }) {
  const lines = subjects.map((s) => {
    const sr = st.subjects.find((x) => x.subject === s.subject);
    if (!sr) return '';
    const line = (kind, text) => html`<button type="button" class="ov-line ${kind}" data-action="drawer" data-student="${st.student.id}" data-subject="${s.subject}"><b>${subjectLabel(s.subject, s.credits)}${s.elective && officialResult(sr, variant, mode).reached ? ` ${electiveTag(s.elective, true)}` : ''}</b><span>${text}</span></button>`;
    if (st.pendingVerify) return '';
    if (sr.hold?.length) return line('', '暫停判定');
    const v = verdictView(sr, variant, mode);
    const r = officialResult(sr, variant, mode);
    if (!r.numerator) return '';
    const text = `${v.cls === 'all' ? '✕ ' : v.cls === 'near' ? '! ' : ''}缺 ${r.numerator}／應出席節數 ${r.total}`;
    return line(v.cls === 'all' ? 'danger' : v.cls === 'near' ? 'warn' : '', v.cls === 'all' ? html`${text}${waived(st, s.subject)}` : text);
  }).filter(Boolean);
  return html`<div class="ov-person"><div class="row"><a href="${stuHref(st)}" class="ov-name">${cross ? `${st.className} ` : ''}${seatName(st.student)}</a><span class="small muted">曠課 ${st.absentTotal}・事假 ${st.leaveAbsentTotal - st.absentTotal}・事曠累計 ${st.leaveAbsentTotal} 節</span></div>
    ${st.pendingVerify ? html`<p class="small st-warn">! 待驗算</p>` : lines.length ? lines : html`<p class="small muted">${noData ? '— 還沒有缺曠資料' : '— 沒有缺課紀錄'}</p>`}</div>`;
}

function matrix(app, cls, result, students, { variant, mode, cross }) {
  if (!students.length) return html`<div class="empty-state">${emptyText(app, cls)}</div>`;
  // 快速篩選（第四批第 12 項）：任一科符合就算；同一人可同時算在兩邊
  const has = (kind) => (st) => !st.pendingVerify && st.subjects.some((sr) => verdictView(sr, variant, mode).cls === kind);
  const FILTERS = [['', '全部學生', () => true], ['all', '已達 1/3', has('all')], ['near', '已達預警', has('near')], ['any', '只顯示有缺課', (st) => !!st.pendingVerify || st.subjects.some((sr) => sr.hold?.length || officialResult(sr, variant, mode).numerator)]].map(([k, label, fn]) => ({ k, label, list: students.filter(fn) }));
  const filter = FILTERS.find((f) => f.k === (app.ui.ovFilter ?? '')) ?? FILTERS[0];
  const opts = { variant, mode, filter };
  const empty = html`<p class="muted">沒有「${filter.label}」的學生。</p>`;
  return html`<div class="seg ov-quick no-print" role="group" aria-label="篩選學生">${FILTERS.map((f) => html`<button type="button" aria-pressed="${f === filter}" data-action="ui" data-key="ovFilter" data-value="${f.k}">${f.label}　<b>${f.list.length}</b></button>`)}</div>
    <p class="small ov-legend"><span><b class="st-danger">✕</b> 已達 1/3</span><span><b class="st-warn">!</b> 預警</span><span><b class="st-warn">⇄</b> 科目名前：這科有調課待處理</span><span><b class="st-warn">! 待確認</b> 這科有事項待確認，點格子看原因</span><span><b class="st-danger">紅底</b> 曠課（含缺）達 ${absentAlertOf(app.data.settings.absentAlert)} 節</span><span>合計＝事假＋曠課（含缺）</span><span>暫停判定</span><span>缺課＝曠課＋事假＋缺；格內第二行：曠＝曠課、事＝事假、缺＝缺</span><span>${hasAbsenceData(app.data, cross ? cls.members ?? [] : [cls]) ? '空白格＝沒有缺課紀錄' : '—＝還沒有缺曠資料，不代表沒有缺課'}</span></p>
    <div class="mx-switch no-print"><button type="button" class="btn sm" data-action="ui-toggle" data-key="ovTable" aria-pressed="${Boolean(app.ui.ovTable)}">${app.ui.ovTable ? '改看學生清單' : '改看表格'}</button></div>
    ${cross ? classTables(app, cls, students, opts) ?? empty : classTable(app, cls, result, students, opts) ?? empty}
    ${result.nonCreditSubjects?.length ? html`<p class="small muted">不列入檢核：${result.nonCreditSubjects.map((s) => s.subject ?? s).join('、')}（可在「設定」修改）。</p>` : ''}`;
}

/** 看年級或全校時一班一張表、可收合（使用者 2026-12-29）；篩選後沒有人的班不列 */
function classTables(app, pseudo, students, opts) {
  const closed = new Set(app.ui.ovClosed ?? []);
  const groups = (pseudo.members ?? []).map((c) => {
    const mine = students.filter((st) => st.classId === c.id);
    if (!mine.some((st) => opts.filter.list.includes(st))) return '';
    const own = compute(app.data, c, app.rev);
    if (own.error) return '';
    const view = classView(app.data, c);
    return html`<details class="ov-class" ${closed.has(c.id) ? '' : raw('open')}>
      <summary data-action="ov-class" data-id="${c.id}"><b>${c.name}</b>${homeroomTag(app.data, c)} <span class="small muted">${mine.length} 人・${classSubjects(view, own, mine).length} 科</span></summary>
      ${classTable(app, view, own, mine, opts)}</details>`;
  }).filter(Boolean);
  return groups.length ? groups : null;
}

/** 這一班有上的科目（沒有任何學生修的不列欄） */
function classSubjects(cls, result, students) {
  return result.subjects.filter((s) => students.some((st) => st.subjects.some((x) => x.subject === s.subject)));
}

function classTable(app, cls, result, students, { variant, mode, filter }) {
  const rows = students.filter((st) => filter.list.includes(st));
  if (!rows.length) return null;
  const subjects = classSubjects(cls, result, students);
  const doubt = doubtLookup(app.data, cls, result);
  const noData = !hasAbsenceData(app.data, [cls]);
  const none = noData ? '還沒有缺曠資料' : '沒有缺課紀錄';
  const head = (s) => {
    // 扣除清單是全班同一份：點標頭用第一位有這一科的學生進單科明細
    const has = (st) => st.subjects.some((x) => x.subject === s.subject);
    const st = students.find((x) => !x.pendingVerify && has(x)) ?? students.find(has);
    const marked = students.some((x) => x.subjects.some((y) => y.subject === s.subject && y.notices?.length));
    const why = students.map((x) => doubt(x, s.subject)).find(Boolean);
    const body = html`<div class="s">${marked ? html`<span class="move-mark"><span aria-hidden="true">⇄ </span><span class="sr-only">有調課待處理：</span></span>` : ''}${s.subject}</div><div class="h2">${s.credits ?? '?'} 學分</div><div class="h2" title="${modeLabel(mode)} ${s.totals[mode]} 節">總 ${s.totals[mode]} 節</div>${why ? html`<div class="h2 st-warn" title="${why}">! 待確認</div>` : ''}`;
    return html`<th scope="col">${st ? html`<a class="mx-head" href="${dedHref(st, s.subject)}" title="看${s.subject}不上課的節次">${body}</a>` : body}</th>`;
  };
  const cell = (st, s) => {
    const sr = st.subjects.find((x) => x.subject === s.subject);
    if (!sr) return html`<td></td>`;
    const who = `${seatName(st.student)} ${s.subject}`;
    const btn = (kind, main, sub, state = '') => html`<td><button type="button" class="c ${kind}" data-action="drawer" data-student="${st.student.id}" data-subject="${s.subject}" aria-label="${who} ${main} ${sub} ${state}"><b>${main}</b><span>${sub}</span></button></td>`;
    if (st.pendingVerify) return btn('pend', '待驗算', '');
    if (sr.hold?.length) return btn('pend', '暫停判定', '');
    const v = verdictView(sr, variant, mode);
    const r = officialResult(sr, variant, mode);
    if (v.cls === 'all') return btn('all', `✕ 缺課 ${r.numerator}／${r.total}`, splitText(r), '已達 1/3');
    if (v.cls === 'near') return btn('near', `! 缺課 ${r.numerator}／${r.total}`, splitText(r), '預警');
    if (r.numerator) return btn('plain', `缺課 ${r.numerator}／${r.total}`, splitText(r));
    return html`<td><span class="c none" title="${none}">${noData ? html`<span aria-hidden="true">—</span>` : ''}<span class="sr-only">${who} ${none}</span></span></td>`;
  };
  return html`<div class="mx-list ${app.ui.ovTable ? 'off' : ''}">${rows.map((st) => studentCard(st, subjects, { variant, mode, cross: false, noData, waived: (x, subject) => waivedTag(app.data, x.classId ?? cls.id, x.student.id, subject) }))}</div>
    <div class="mx-wrap ${app.ui.ovTable ? '' : 'off'}"><div class="scroll"><table class="mx compact" data-freeze="5">
      <thead><tr><th scope="col">座號</th><th scope="col" class="ta-left name-col">姓名</th><th class="nowrap" scope="col">曠課<div class="h2">含缺・紅底＝達 ${absentAlertOf(app.data.settings.absentAlert)}</div></th><th class="nowrap" scope="col">事假<div class="h2">節</div></th><th class="nowrap" scope="col">事曠累計<div class="h2">節</div></th>${subjects.map(head)}</tr></thead>
      <tbody>${rows.map((st) => html`<tr>
        <td class="seat">${st.student.seat ?? ''}</td>
        <th scope="row" class="name"><a href="${stuHref(st)}">${st.student.name}</a></th>
        <td class="nowrap tally ${st.absentAlert ? 'absent-alert' : ''}">${st.absentTotal}</td><td class="nowrap tally">${st.leaveAbsentTotal - st.absentTotal}</td><td class="nowrap tally">${st.leaveAbsentTotal}</td>
        ${subjects.map((s) => cell(st, s))}
      </tr>`)}</tbody></table></div></div>`;
}

/** 待人工確認的清單：使用者確認過的調課不列；連續缺課表的日子併成一筆日期區間 */
export function pendingItems(result, students) {
  const all = [...result.anomalies.map((a) => ({ ...a, who: '' })), ...students.flatMap((s) => s.anomalies.map((a) => ({ ...a, who: `${s.className ? `${s.className} ` : ''}${seatName(s.student)}`, studentId: s.student.id, classId: s.classId })))];
  const out = [];
  const gaps = new Map();
  for (const a of all) {
    if (a.acked) continue;
    if (a.code !== 'no_timetable_version' || !a.run) { out.push(a); continue; }
    const at = a.message.indexOf(fmtDate(a.date));
    const pre = a.message.slice(0, Math.max(0, at >= 0 ? at : a.message.indexOf(a.date)));   // 跨班時前面有班名
    const key = `${a.who}|${pre}|${a.run}`;
    const hit = gaps.get(key);
    if (!hit) { const item = { ...a }; gaps.set(key, { item, n: 1, pre }); out.push(item); continue; }
    hit.n++;
    hit.item.message = `${hit.pre}${fmtDate(hit.item.date)}～${fmtDate(a.date)}（${hit.n} 個上課日）沒有任何課表版本涵蓋`;
  }
  return out;
}
/** 清單上還要處理的項目：補上班級、拿掉已確認的 */
export function openItems(app, cls, result, students) {
  const done = dismissedNotices(app.data);
  // 按過「確認無誤」的調課（含同節多課）：清單和每位學生的相同提醒一起消失
  const okSlots = new Set();
  for (const a of result.anomalies) {
    if (isMoveProblem(a) && done.has(noticeKey({ ...a, classId: a.classId ?? cls.id })) && a.code === 'move_target_conflict') okSlots.add(`${a.date}|${a.period}`);
  }
  const merged = new Map();
  const out = [];
  // 課表缺漏的那幾天造成的訊息不算待處理（2026-12-29 第五批第 3 項）：缺什麼由 app/lack.js 寫
  const gapDays = new Set(result.anomalies.filter((a) => a.code === 'no_timetable_version').map((a) => `${a.classId ?? cls.id}|${a.date}`));
  const fromGap = (a) => a.code === 'no_timetable_version' || (['absence_no_class', 'move_from_empty'].includes(a.code) && gapDays.has(`${a.classId}|${a.date}`));
  for (const a of pendingItems(result, students).map((x) => ({ ...x, classId: x.classId ?? cls.id }))) {
    if (fromGap(a)) continue;
    if (isAcked(app.data, a) || (isMoveProblem(a) && done.has(noticeKey(a)))) continue;
    // 同一學生同一天同一事件（考試、假日、活動）併成一列，一次確認或刪除（第三批回饋第 24 項）
    const event = a.code !== 'absence_on_conflict' && a.studentId && String(a.message).match(/是「(.*?)」，卻登記(.*)$/);
    if (event && a.code?.startsWith('absence_on_')) {
      const key = `event|${a.classId}|${a.studentId}|${a.date}|${a.code}|${event[1]}|${event[2]}`;
      const hit = merged.get(key);
      if (!hit) { const item = { ...a, members: [a] }; merged.set(key, item); out.push(item); continue; }
      hit.members.push(a);
      const pre = String(a.message).slice(0, Math.max(0, String(a.message).indexOf(fmtDate(a.date))));
      hit.message = `${pre}${fmtDate(a.date)} 是「${event[1]}」，卻登記${event[2]} ${hit.members.length} 節（第 ${hit.members.map((x) => x.period).join('、')} 節）`;
      continue;
    }
    if (a.code !== 'absence_on_conflict') { out.push(a); continue; }
    if (okSlots.has(`${a.date}|${a.period}`)) continue;
    const key = `${a.date}|${a.period}|${a.message}`;
    const hit = merged.get(key);
    if (hit) { hit.who = `${hit.who}、${a.who}`; hit.members.push(a); continue; }
    const item = { ...a, members: [a] };
    merged.set(key, item);
    out.push(item);
  }
  return out;
}

/** 每一筆的詳細說明：哪裡有問題、相關日期節次與來源、影響、怎麼處理 */
function pendDetail(a, src) {
  const where = [a.date ? fmtDate(a.date) : '', a.period != null ? periodLabel(a.period) : ''].filter(Boolean).join(' ');
  const source = src?.kind === 'move' ? src.moves.map((m) => `${moveName(m)}：${fmtDate(m.from.date)} ${periodLabel(m.from.period)}${m.subject ? ` ${m.subject}` : ''} → ${fmtDate(m.to.date)} ${periodLabel(m.to.period)}`).join('；')
    : src?.kind === 'absence' ? `手動登記的請假：${fmtDate(src.record.date)} ${periodLabel(src.record.period)}${src.record.reason ? `（${src.record.reason}）` : ''}`
      : src?.kind === 'mark' ? `行事曆項目「${src.entry.label}」（${src.entry.source.startsWith('ics:') ? '行事曆檔匯入' : '手動新增'}）` : '';
  const fix = fixTarget(a, a);
  const how = src?.kind === 'move' ? '按「修改」到調課單查看或更正；這張調課單不算數就按「刪除」（等於取消調課，可在清單下方復原）。'
    : src?.kind === 'absence' ? '按「修改」到學生頁更正；重複或登錯就按「刪除」（可在清單下方復原）。'
      : src?.kind === 'mark' ? '按「修改」改這一筆行事曆項目；不該存在就按「刪除」（可在「學期與行事曆」的「已刪除」復原）。'
        : fix?.href ? `按「修改」${fix.label}處理。` : '請依上面的說明檢查原始資料。';
  return html`<dl class="pend-detail small">
    <dt>哪裡有問題</dt><dd>${a.message}</dd>
    ${where || source ? html`<dt>日期與來源</dt><dd>${[where, source].filter(Boolean).join('。')}</dd>` : ''}
    <dt>影響</dt><dd>${isMoveProblem(a) ? '照常判定，受影響的科目提示再確認；按「確認無誤」收起提示，不改任何節數。' : a.severity === 'error' ? '系統算不出確定的結果，相關科目暫停判定，處理後才顯示。' : '系統照目前的資料計算，這一筆只是請您核對。'}</dd>
    <dt>怎麼處理</dt><dd>${how}${a.severity === 'error' && !isMoveProblem(a) ? '' : '核對後沒問題就按「確認」。'}</dd>
  </dl>`;
}

export function pendRow(app, a, { pick = false } = {}) {
  const key = pendKey(a);
  const src = pendSource(app.data, a);
  const open = app.ui.pendOpen === key;
  const fix = fixTarget(a, a);
  return html`<li class="note pend ${SEV[a.severity] ?? 'info'}">
    ${pick ? pickRowBox(app, 'pend', key, a.message) : ''}<button class="pend-title" data-action="pend-open" data-key="${key}" aria-expanded="${open}">${a.severity === 'error' ? '✕ ' : '! '}${a.who ? html`<b>${a.who}</b>：` : ''}${a.message}</button>
    <span class="pend-acts no-print">
      ${src?.kind === 'mark' ? html`<button class="btn sm" data-action="pend-edit" data-key="${key}">修改</button>` : fix?.href ? html`<a class="btn sm" href="${fix.href}">修改</a>` : ''}
      ${a.severity === 'error' && !isMoveProblem(a) ? '' : html`<button class="btn sm" data-action="pend-ack" data-key="${key}">確認</button>`}
      ${src ? html`<button class="btn sm row-del" data-action="pend-del" data-key="${key}">${icon('trash', 16)}刪除</button>` : ''}
    </span>
    ${open ? pendDetail(a, src) : ''}
    ${a.severity === 'error' && !isMoveProblem(a) ? '' : html`<span class="small muted pend-help no-print">確認＝紀錄保留，只收起提醒${src ? `；刪除＝拿掉${a.members?.length > 1 ? `這 ${a.members.length} 節` : '這筆'}來源資料` : ''}</span>`}
  </li>`;
}


/**
 * 預警／已達卡的一科（設計稿第二份第 34 項）：第一行「科目＋關鍵數字 ›」，第二行明細；
 * 數字與單位用 .nw 包起來，不會在中間換行。
 */
export function ovLine(tone, href, subject, key, r, mark = '') {
  const nw = (t) => html`<span class="nw">${t}</span>`;
  return html`<a class="ov-line ${tone}" href="${href}"><span class="ov-top"><b>${subject}</b><span class="ov-key">${key} ›</span></span>
    <span class="ov-detail small">${nw(`缺 ${r.numerator}`)}（${splitText(r, true)}）／${nw(`應出席節數 ${r.total}`)}・${nw(`門檻 ${Math.ceil(r.total / 3)}`)}${mark}</span></a>`;
}
