// 待處理事項的唯一資料來源（2026-12-27 通案規則 8、9 與開修裁示）：
// 依根因分組（同一張調課單／同一條換課鏈、同一處驗算不一致、同一個活動、同一科），檢核結果頁只放一行摘要，
// 待處理頁是唯一的處理畫面。兩頁都從這裡讀，不各自判斷。
import { noticeKey, isMoveProblem, subjectWord } from '../src/move-notices.js';
import { sheetLabel } from '../src/schedule.js';
import { LEAVE_TYPES } from '../src/index.js';
import { MARK_TYPES, DEFAULT_COUNTED_PERIODS } from '../src/constants.js';
import { movesOf, isWaiting, dismissedNotices, legacyActivityImpact, unreadVersions, countedReadIssues } from './model.js';
import { openItems, seatName } from './views/overview.js';
import { fmtDate, periodLabel, readableDates } from './ui.js';
import { fixTarget } from './views/fixlink.js';
import { stepOfRoute, setIssueStep } from './flow.js';
import { calendarBasis } from './dashboard.js';
import { sheetActions, withMates } from './move-groups.js';

// 依「要做什麼」分組（設計稿第二份第 23 項）
export const GROUPS = [['ready', '資料還沒齊'], ['slip', '調課單'], ['crosscheck', '驗算不一致'], ['attendance', '缺曠登記要核對'], ['other', '其他要核對']];

const sheetOf = (m) => (m.sheetId && m.sheetId !== '人工' ? `${m.source ?? ''}|${m.sheetId}` : `id|${m.id}`);
const slotKey = (date, period) => `${date}#${String(period).trim()}`;
const short = (date, period) => `${fmtDate(date)} ${periodLabel(period)}`;

/**
 * 一張單有 n 筆要核對（規則 35、#492）：第二行每筆調課列一個日期節次（超過 3 筆寫「等 n 筆」，和標題同一個算法，
 * 原訂、改訂不各算一處），
 * 展開的每一行拿掉標題已有的單號，不重複寫。
 */
function slipDetail(list, sheetNames, subjectOf = () => '') {
  const strip = (t) => sheetNames.reduce((x, name) => x.replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(調課單)?：`), ''), t);
  const lines = [...new Set(list.map((f) => strip(f.text)))];
  const at = (f) => (f.anomaly?.date ? [f.anomaly.date, f.anomaly.period] : f.pending?.from?.date ? [f.pending.from.date, f.pending.from.period] : null);
  const named = (f) => { const [d, p] = at(f); const s = subjectWord(subjectOf(f)); return [d, p, `${short(d, p)}${s ? ` ${s}` : ''}`]; };
  const byMove = new Map();
  for (const f of list.filter(at)) { const k = f.moveIds.join('|'); if (!byMove.has(k)) byMove.set(k, named(f)); }
  const places = [...new Set([...byMove.values()].sort((a, b) => `${a[0]}#${a[1]}`.localeCompare(`${b[0]}#${b[1]}`)).map((x) => x[2]))];
  const n = new Set(list.flatMap((f) => f.moveIds)).size;
  const detail = places.length > 1 ? `${places.slice(0, 3).join('、')}${places.length > 3 ? ` 等 ${n} 筆` : ''}` : lines[0];
  return { detail, lines };
}
// 原因清單的標題要短：整段訊息放到說明行
const HEADLINES = { total_basis_mismatch: (a) => `${a.subject}：學分公式和實際課表節數對不起來` };
const clip = (s) => { const head = String(s).split(/[；。]/)[0]; return head.length > 44 ? `${head.slice(0, 43)}…` : head; };
/** 行事曆上的事件（假日、考試、始業式…）卻有缺曠登記 */
/** 一位學生一列：「1 號 林一帆 第 1、2、3 節（曠課 3 節）」 */
const byPerson = (list) => {
  const groups = new Map();
  for (const a of list) {
    const key = `${a.who}|${a.type}`;
    if (!groups.has(key)) groups.set(key, { who: a.who, type: a.type, periods: [] });
    groups.get(key).periods.push(a.period);
  }
  return [...groups.values()].map((g) => `${g.who}：第 ${g.periods.sort((x, y) => Number(x) - Number(y)).join('、')} 節（${LEAVE_TYPES[g.type] ?? '曠課'} ${g.periods.length} 節）`);
};
/** 判定等級的白話名稱（升級影響說明用） */
const LEVEL_WORD = { reached: '已達 1/3', near: '預警', remind: '提醒', safe: '未達', no_sessions: '沒有節數' };
const onEvent = (a) => Object.keys(MARK_TYPES).some((t) => a.code === `absence_on_${t}`);

/** 跨班時逐班算再合併 */
/** 每件待處理屬於第幾步（第 10 項）：看它要去哪一頁處理；沒有頁面的依分組 */
const GROUP_STEP = { slip: 'moves', crosscheck: 'leave', attendance: 'leave', enroll: 'classes', other: 'overview', ready: 'overview' };
export function issueHref(item) {
  if (item.href) return item.href;
  const t = item.check ? fixTarget(item.check, { classId: item.classId }) : null;
  return t?.href ?? (item.check?.code === 'moves_imported' ? '#/moves' : '#/todo');
}
export function issueStep(item) {
  if (item.check?.code === 'moves_imported') return 'moves';
  const route = /^#\/([a-z]+)/.exec(issueHref(item))?.[1];
  return stepOfRoute(route) ?? GROUP_STEP[item.group] ?? 'overview';
}
setIssueStep(issueStep);
/** 未處理項目依步驟分組：Map(step → items) */
export function openByStep(issues) {
  const m = new Map();
  for (const it of issues?.open ?? []) { const k = issueStep(it); if (!m.has(k)) m.set(k, []); m.get(k).push(it); }
  return m;
}

export function issuesFor(app, view, result) {
  const list = result.classes ? result.classes.flatMap(({ cls, result: r }) => classIssues(app, cls, r, { prefix: `${cls.name}：` })) : classIssues(app, view, result);
  const open = list.filter((x) => x.status === 'open');
  return {
    items: list,
    open,
    done: list.filter((x) => x.status === 'done'),
    blocking: open.filter((x) => x.students.size),
    groups: GROUPS.map(([key, title]) => ({ key, title, items: list.filter((x) => x.group === key) })).filter((g) => g.items.length),
  };
}

function classIssues(app, cls, result, { prefix = '' } = {}) {
  const real = app.data.classes.find((c) => c.id === cls.id) ?? cls;
  const students = result.students ?? [];
  const dismissed = dismissedNotices(app.data);
  const moves = movesOf(app.data, real, { withPending: true });
  const byId = new Map(moves.map((m) => [m.id, m]));
  const out = [];
  const make = (group, id, extra) => {
    const item = { id: `${cls.id}:${group}:${id}`, group, classId: cls.id, title: '', detail: '', lines: [], actions: [], students: new Set(), subjects: new Set(), status: 'open', ...extra };
    item.title = prefix + item.title;
    out.push(item);
    return item;
  };
  const touch = (item, st, subject) => { item.students.add(st.student.id); if (subject) item.subjects.add(subject); };
  const who = (st) => seatName(st.student);

  // ---------- 調課單：以單為根因；同一個錯誤牽到兩張單時併成一項 ----------
  const parent = new Map();
  const find = (k) => { while (parent.has(k) && parent.get(k) !== k) k = parent.get(k); return k; };
  const union = (keys) => { const [first, ...rest] = keys.map(find); parent.set(first, first); for (const k of rest) if (k !== first) parent.set(k, first); return first; };
  const facts = [];   // { sheets: string[], text, key?（可解除的提示）, pending?, moveIds }
  const sheetsOf = (ids) => [...new Set(ids.map((i) => byId.get(i)).filter(Boolean).map(sheetOf))];
  const push = (ids, fact) => { const sheets = sheetsOf(ids); if (!sheets.length) return false; union(sheets); facts.push({ sheets, moveIds: ids.filter((i) => byId.has(i)), ...fact }); return true; };

  const withSubject = (s) => (s ? ` ${subjectWord(s)}` : '');
  for (const m of moves.filter(isWaiting)) push([m.id], { text: m.pendingReason ? readableDates(m.pendingReason) : `${short(m.from?.date, m.from?.period)}${withSubject(m.subject)} → ${short(m.to?.date, m.to?.period)} 待確認`, pending: m, noticeKey: noticeKey({ classId: cls.id, code: 'move_pending', moveId: m.id, date: m.from?.date, period: m.from?.period }) });
  const touched = new Set();   // 調課動到的節次 → 缺曠登記對不上時併到那張單
  const slotMoves = new Map();
  for (const m of result.moveLog ?? []) for (const x of [m.from, m.to]) if (x?.date && byId.has(m.id)) { const k = slotKey(x.date, x.period); slotMoves.set(k, [...(slotMoves.get(k) ?? []), m.id]); }
  const rest = [];
  for (const a of openItems(app, cls, result, students)) {
    const ids = a.relatedIds ?? a.moveIds ?? (a.moveId ? [a.moveId] : []);
    const fact = { text: a.who ? `${a.who}：${a.message}` : a.message, anomaly: a, noticeKey: isMoveProblem(a) ? noticeKey(a) : null };
    if (ids.length && push(ids, fact)) continue;
    const near = a.date && a.period != null && /^absence_(on_conflict|no_class)$/.test(a.code) ? slotMoves.get(slotKey(a.date, a.period)) : null;
    if (near && push(near, fact)) { touched.add(slotKey(a.date, a.period)); continue; }
    rest.push(a);
  }
  const bySheet = new Map();
  for (const f of facts) { const root = find(f.sheets[0]); bySheet.set(root, [...(bySheet.get(root) ?? []), f]); }
  for (const [root, list] of bySheet) {
    const ids = [...new Set(list.flatMap((f) => f.moveIds))];
    const sheetNames = [...new Set(ids.map((i) => sheetLabel(byId.get(i))).filter(Boolean))];
    const first = byId.get(ids[0]);
    const pending = list.filter((f) => f.pending);
    const keys = [...new Set(list.map((f) => f.noticeKey).filter(Boolean))];
    const issued = first?.issuedDate ? `${fmtDate(first.issuedDate)} 發的` : '';
    // 單號本身帶發單日（「12/4 發第5張」），和前面的日期重複：寫成「12/4（五）第5張調課單」
    const day = first?.issuedDate ? `${Number(first.issuedDate.slice(5, 7))}/${Number(first.issuedDate.slice(8, 10))} 發` : '';
    const short = day && sheetNames.length && sheetNames.every((n) => n.startsWith(`${day}第`));
    const what = short ? `${fmtDate(first.issuedDate)}${sheetNames.map((n) => n.slice(day.length)).join('、')}調課單`
      : `${issued}調課單${sheetNames.length ? ` ${sheetNames.join('、')}` : ''}`;
    const item = make('slip', root, {
      title: `${what}：${pending.length ? `整張待確認（${pending.length} 筆還沒套用）` : `有 ${ids.length} 筆要核對`}`,
      ...slipDetail(list, sheetNames, (f) => { const m = byId.get(f.moveIds[0]); return (result.moveLog ?? []).find((x) => x.id === m?.id)?.resolvedSubject || m?.subject || ''; }), moveIds: ids, noticeKeys: keys,
      href: `#/moves?move=${ids.map(encodeURIComponent).join(',')}`,
    });
    // 可解除的每一件：記下牽到哪幾筆調課，讓畫面逐筆解除
    item.ackFacts = list.filter((f) => f.anomaly && !(f.anomaly.severity === 'error' && !isMoveProblem(f.anomaly))).map((f) => ({ anomaly: f.anomaly, moveIds: f.moveIds, text: f.text }));
    item.acks = item.ackFacts.map((f) => f.anomaly);
    if (pending.length) item.actions.push(...sheetActions(real.classKey, pending.map((f) => f.pending)));
    else if (item.acks.length) {
      // 要核對的：維持或取消都給（#492）；互相輪換的一起取消
      const mine = [...new Set(item.ackFacts.flatMap((f) => f.moveIds))];
      const all = withMates(moves, mine.filter((i) => !byId.get(i).cancelled));
      item.actions.push({ label: `全部確認無誤，維持調課（${mine.length} 筆）`, action: 'issue-ack', data: { id: item.id }, primary: true });
      if (all.length) item.actions.push({ label: `全部取消調課（${all.length} 筆不調課）`, action: 'issue-moves-cancel', data: { ck: real.classKey, ids: all.join(',') } });
    }
    // 影響到誰：區間判定、受影響科目的提示
    const mine = new Set(keys);
    for (const st of students) for (const sr of st.subjects) {
      if ((sr.hold ?? []).some((r) => r.items?.some((i) => mine.has(i.key)))) touch(item, st, sr.subject);
    }
    item.affected = new Set();
    for (const st of students) for (const sr of st.subjects) if ((sr.notices ?? []).some((n) => mine.has(n.key)) || (sr.uncertain ?? []).some((i) => mine.has(i.key))) item.affected.add(`${who(st)}・${sr.subject}`);
  }

  // ---------- 第二套算法不一致：同一步、同一節的併成一項 ----------
  const cc = new Map();
  for (const m of result.crosscheck?.mismatches ?? []) {
    const at = m.where?.[0];
    const key = `${m.subject ?? ''}|${m.step ?? ''}|${at ? slotKey(at.date, at.period) : ''}`;
    cc.set(key, [...(cc.get(key) ?? []), m]);
  }
  for (const [key, list] of cc) {
    const at = list[0].where?.[0];
    const item = make('crosscheck', key, {
      title: `${list[0].subject ?? (list[0].kind === 'absentTotal' ? '全部科目' : '科目清單')}：兩套算法在「${list[0].step ?? '節數'}」不一致${at ? `（${short(at.date, at.period)}）` : ''}`,
      detail: `影響 ${list.length} 處`,
      lines: list.map((m) => m.message),
      links: list.filter((m) => m.studentId && m.subject).map((m) => ({ studentId: m.studentId, subject: m.subject })),
    });
    for (const st of students) for (const sr of st.subjects) if (sr.subject === list[0].subject && (sr.hold ?? []).some((r) => r.kind === 'crosscheck')) touch(item, st, sr.subject);
  }

  // ---------- 資料還沒齊、缺曠、修課名單 ----------
  for (const c of result.readiness ?? []) {
    // 缺課表、缺曠紀錄、調課單還沒確認匯入完：資料不足不算待處理（2026-12-29 第五批第 3 項，見 app/lack.js）
    if (c.ok || ['moves', 'errors', 'crosscheck', 'attendance', 'timetable', 'leave', 'moves_imported'].includes(c.code)) continue;
    // 課表讀取錯誤（#269）：逐項列出沒讀對的地方，核對後按「確認無誤」解除
    const unread = c.code === 'timetable_errors' ? unreadVersions(app.data, real).flatMap((v) => countedReadIssues(app.data, v).map((i) => i.message)) : null;
    const item = make(unread ? 'other' : 'ready', `ready|${c.code}`, unread
      ? { title: c.label, detail: '核對課表後按「確認無誤」（漏掉的格子可以到課表版本點格子補上），或改好原始檔後重新匯入、取代這一版', lines: unread, linesTitle: '沒有讀對的地方', check: c, href: `#/timetable?class=${encodeURIComponent(cls.id)}&tab=versions` }
      : { title: c.label, detail: c.message, check: c });
    if (unread) item.actions.push({ label: '確認無誤', action: 'tt-issues-ok', data: { ck: real.classKey }, primary: true });
    if (c.blocking) for (const st of students) for (const sr of st.subjects) if (!c.subjects?.length || c.subjects.includes(sr.subject)) touch(item, st, sr.subject);
  }
  const pend = students.filter((s) => s.pendingVerify);
  if (pend.length) {
    const item = make('attendance', 'attendance', { title: `缺曠匯入驗算不一致（${pend.length} 位學生）`, detail: pend.map(who).join('、'), href: '#/leave' });
    for (const st of pend) for (const sr of st.subjects) touch(item, st, sr.subject);
  }
  // 第 5 項（2026-12-28）：活動上的曠課不再逐筆問，照節次規則算。舊資料設過「全部改為不計」的，升級時列一次影響、按「知道了」收掉
  const impact = legacyActivityImpact(app.data, real);
  if (impact) {
    const lines = impact.rows.map((r) => `${r.seat} 號 ${r.name}・${r.subject}：缺課 ${r.before.numerator} → ${r.after.numerator} 節${r.before.level !== r.after.level ? `（${LEVEL_WORD[r.before.level] ?? r.before.level} → ${LEVEL_WORD[r.after.level] ?? r.after.level}）` : ''}`);
    const item = make('attendance', 'activity-legacy', {
      title: impact.rows.length ? `活動上的曠課改照節次規則計算：${impact.rows.length} 個學生科目缺課節數改變${impact.levelChanged ? `，其中 ${impact.levelChanged} 個判定改變` : ''}` : '活動上的曠課改照節次規則計算：這班的結果沒有改變',
      detail: '以前設為「全部改為不計」的活動，現在跟著行事曆：該節照常上課，缺曠就算；活動那天其實不上課的話，請到學期與行事曆把它改為不列入教學節數。',
      lines, href: '#/calendar',
    });
    item.actions.push({ label: '知道了', action: 'activity-legacy-ok', data: { class: cls.id }, primary: true });
  }
  // 多元選修、同時段跑班（跨班選修／分組上課）：每位學生選的不同，照課表上的名稱算 1/3，不列待處理（使用者 2026-12-28）
  const calPending = calendarBasis(app.data).pending;
  if (calPending) make('ready', 'calendar', { title: `行事曆 ${calPending} 筆待確認`, detail: '這幾天上不上課還沒決定，目前算照常上課', href: '#/calendar' });
  // 其他待人工確認：同一類（同一科）併成一項
  const others = new Map();
  for (const a of rest.filter((x) => !onEvent(x))) {
    const key = `${a.code}|${a.subject ?? ''}`;
    others.set(key, [...(others.get(key) ?? []), a]);
  }
  for (const [key, list] of others) {
    const [a0] = list;
    const head = HEADLINES[a0.code]?.(a0) ?? clip(list.length > 1 || !a0.who ? a0.message : `${a0.who}：${a0.message}`);
    const names = list.length > 1 ? list.map((a) => a.who).filter(Boolean).join('、') : '';
    const item = make(a0.code?.startsWith('absence') || a0.absenceId ? 'attendance' : 'other', `other|${key}`, { title: list.length > 1 ? `${head}（同類共 ${list.length} 筆）` : head, detail: names || (head === a0.message ? '' : a0.message), anomalies: list });
    for (const a of list) {
      const st = a.studentId && students.find((x) => x.student.id === a.studentId);
      if (st) for (const sr of st.subjects) if ((sr.hold ?? []).some((r) => r.message === a.message)) touch(item, st, sr.subject);
    }
    if (list.every((a) => a.severity === 'error')) for (const st of students) for (const sr of st.subjects) if ((sr.hold ?? []).some((r) => list.some((a) => a.message === r.message))) touch(item, st, sr.subject);
  }
  // 保底：有暫停判定卻沒有任何一項提到的，也要列得出來
  const covered = new Set();
  for (const x of out) if (x.status === 'open') for (const id of x.students) for (const s of x.subjects) covered.add(`${id}|${s}`);
  const loose = new Map();
  for (const st of students) for (const sr of st.subjects) {
    if (!sr.hold?.length || covered.has(`${st.student.id}|${sr.subject}`)) continue;
    const r = sr.hold[0];
    const entry = loose.get(r.message) ?? loose.set(r.message, { reason: r, list: [] }).get(r.message);
    entry.list.push({ st, subject: sr.subject });
  }
  for (const [message, g] of loose) {
    const item = make('other', `hold|${message}`, { title: clip(message), detail: g.list.map((x) => `${who(x.st)}・${x.subject}`).join('、'), lines: [message], check: g.reason });
    for (const x of g.list) touch(item, x.st, x.subject);
  }
  return out;
}

/** 一項的狀態字樣 */
export const issueState = (item) => (item.status === 'done' ? '已處理' : item.students.size ? `${item.students.size} 位學生、${item.subjects.size} 科暫停判定` : item.affected?.size ? `影響 ${item.affected.size} 個學生科目，結論不變` : '待核對');

/**
 * 能不能出報告（結論卡與步驟列同一套；最終定案另由 app/final.js 判斷，這裡不寫「定案」）：以「學生×科目」判斷；全班一起停用只有整班暫停判定。
 * 資料不足不是待處理：調課單還沒確認匯入完不影響結論（下載時的確認框照舊）；
 * 整個範圍的課表都不完整時寫「暫定」或「無法計算」（2026-12-29 第五批第 3 項）。
 */
export function finalStatus(result, issues) {
  const open = issues.open.length;
  const checks = result.classes ? result.classes.flatMap(({ result: r }) => r.readiness ?? []) : result.readiness ?? [];
  const blockedAll = checks.some((c) => !c.ok && c.blocking && !c.subjects?.length);
  const students = result.students ?? [];
  const held = students.filter((s) => s.pendingVerify || s.subjects.some((x) => x.hold?.length));
  const ready = students.length - held.length;
  if (blockedAll || (held.length && !ready)) return { key: 'no', ok: false, label: `還不能出報告（${open} 件待處理）`, ready: 0, held: held.length, blockedAll };
  if (held.length) return { key: 'part', ok: false, label: `部分可出報告（${ready} 人可出、${held.length} 人待處理）`, ready, held: held.length, blockedAll };
  const parts = result.classes?.map((x) => x.result) ?? [result];
  if (parts.length && parts.every((r) => r.blocked)) {
    const none = parts.every((r) => r.blocked === '還沒匯入課表');
    const label = none ? '無法計算：還沒匯入課表' : parts.length === 1 ? `暫定：${parts[0].blocked}` : '暫定：課表不完整';
    return { key: none ? 'none' : 'temp', ok: false, label, ready: 0, held: 0, blockedAll };
  }
  return { key: 'yes', ok: true, label: '可出報告', ready, held: 0, blockedAll };
}
