// 單科缺課明細：判定、兩種算法算式、逐週表（含小計與總計）、每筆缺席追溯、調課紀錄、依據與資料版本
import { backTo } from '../backto.js';
import { modeTag } from './shell.js';
import { locBar } from '../trail.js';
import { totalDoubts } from '../credits.js';
import { doubtMark } from './doubt.js';
import { remindFor } from '../../src/constants.js';
import { weeklyBreakdown, LEAVE_TYPES, MODES, dates, isDeducted, deductionText } from '../../src/index.js';
import { typeCounts } from '../../src/constants.js';
import { html, fmtDate, periodLabel, modeLabel, verdictView, todayIso, officialOf, officialResult, remainingText, reportModeOf, reportGate, blockedNote, provisionalText, icon } from '../ui.js';
import { ELECTIVE_NAMES, ELECTIVE_NOTE, ELECTIVE_REACHED } from '../../src/constants.js';
import { enrollmentText, isEnrolled } from '../../src/enrollment.js';
import { rangeText, uncertainNote } from '../../src/uncertainty.js';
import { allMarkTypes, classView, modeRulesOf, movesConfirmed } from '../model.js';
import { variantSeg, seatName } from './overview.js';
import { coverageNote, moveAlerts } from './movenote.js';
import { subjectRecords, countNote } from '../records.js';
import { homeroomTag } from '../homeroom.js';
import { sheetLabel } from '../../src/schedule.js';
import { subjectDeductions } from './deductions.js';
import { movedText, movedNotes, MOVED_IN_NOTE, MISSING_RULE } from '../../src/wording.js';
import { ST } from './moves.js';

const shortDay = (d) => fmtDate(d, false);

/** 本生的缺曠紀錄來自哪裡（匯入的缺曠檔、週課表補登、手動登記與貼上分開寫） */
function absenceCounts(st) {
  const n = (f) => (st?.absences ?? []).filter((a) => !['duplicate', 'superseded'].includes(a.status) && f(a.source)).length;
  const roll = n((x) => x === '週課表補登');
  return `缺曠匯入 ${n((x) => x === '缺曠匯入')} 節・手動登記 ${n((x) => x !== '缺曠匯入' && x !== '週課表補登')} 節${roll ? `・週課表補登 ${roll} 節` : ''}`;
}

/**
 * 逐週列依月份拆開：跨月的週變兩列，各算自己那個月的上課日。
 * 每週應上節數與日期上的節數不一致時（學分制），差額放在後一列，全學期合計不變。
 */
export function splitByMonth(weeks, s, student, semester, shown) {
  return weeks.flatMap((w) => {
    const { first, last } = dates.weekSpan(w.monday, semester);
    const months = [...new Set([first.slice(0, 7), last.slice(0, 7)])];
    const counted = (list) => list.filter((a) => a.countsTowardThird);
    const build = (month, values, absences) => {
      const from = first.slice(0, 7) === month ? first : `${month}-01`;
      const to = last.slice(0, 7) === month ? last : dates.addDays(`${last.slice(0, 7)}-01`, -1);
      const c = counted(absences);
      return { ...w, ...values, month, first: from, last: to, absences, counted: c.length, split: months.length > 1,
        a: c.filter((x) => x.type === 'absent').length, p: c.filter((x) => x.type === 'personal').length, m: c.filter((x) => x.type === 'missing').length };
    };
    if (months.length === 1) return [build(months[0], {}, w.absences)];
    const inMonth = s.sessions.filter((x) => x.week === w.week && x.date.startsWith(months[0]) && isEnrolled(student, x.date));
    // 調出算在原訂日那個月、調入算在改訂日那個月
    const movedIn = (month) => movedNotes({ movedOut: s.movedOut?.filter((m) => m.date.startsWith(month)), movedIn: s.movedIn?.filter((m) => m.toDate.startsWith(month)) }, (m) => m.week === w.week, shortDay);
    const movedAway = (s.movedOut ?? []).filter((m) => m.week === w.week && m.date.startsWith(months[0])).length;
    const head = Object.fromEntries(MODES.map((m) => [m, Math.min(w[m], inMonth.filter((x) => x.inMode[m]).length)]));
    head.allotted = w.allotted == null ? null : Math.min(w.allotted, inMonth.length + movedAway);
    const tail = Object.fromEntries(MODES.map((m) => [m, w[m] - head[m]]));
    tail.allotted = w.allotted == null ? null : w.allotted - head.allotted;
    const dedOf = (month) => {
      const n = {};
      for (const x of s.sessions) if (x.week === w.week && x.date.startsWith(month)) for (const d of x.deductions) { const k = `${d.label || shown.names?.[d.type] || d.type}${isDeducted(d, shown.mode, shown.rules) ? '' : '（照常上課）'}`; n[k] = (n[k] ?? 0) + 1; }
      return Object.entries(n).map(([k, v]) => `${k} ${v}`).join('、');
    };
    return [build(months[0], { ...head, ded: dedOf(months[0]), moved: movedIn(months[0]) }, w.absences.filter((a) => a.date.startsWith(months[0]))),
      // 跨週調課的附註是整週的，跨月拆列時寫在後半列（節數的差額也算在那一列）
      build(months[1], { ...tail, ded: [dedOf(months[1]), w.shiftNote].filter(Boolean).join('、'), moved: movedIn(months[1]) }, w.absences.filter((a) => a.date.startsWith(months[1])))];
  });
}

export function subjectView(app, cls, result, studentId, subject) {
  // 課表、調課、行事曆標記在全校資料裡：傳進來的是班級資料本身時，先組成檢視用物件
  if (!cls.isView) cls = classView(app.data, cls);
  const st = result.students.find((s) => s.student.id === studentId);
  const s = result.subjects.find((x) => x.subject === subject);
  const sr = st?.subjects.find((x) => x.subject === subject);
  if (!st || !s || !sr) return html`<div class="page"><div class="card empty-state">找不到這位學生或科目。<a class="btn" href="#/overview">回檢核結果</a></div></div>`;
  const variant = app.ui.variant;
  const other = variant === 'noExclusion' ? 'majorExcluded' : 'noExclusion';
  const shown = reportModeOf(app);
  const trial = shown !== officialOf(app.data);
  const basis = trial ? '參考試算' : '正式判定';
  const gate = reportGate(app, movesConfirmed(app.data));
  const off = st.blocked || gate.reason;
  const v = verdictView(sr, variant, shown);
  const vo = verdictView(sr, other, shown);
  const markNames = allMarkTypes(app.data);
  const rules = modeRulesOf(app.data);
  const official = officialOf(app.data);
  const majorCount = st.absences.filter((a) => a.subject === subject && a.majorEvent && a.type === 'personal').length;
  const records = subjectRecords(st, subject, sr.modes[shown][variant].absenceIds);   // 全部假別，含只列出的
  const absById = new Map(records.map((a) => [a.id, a]));

  const held = sr.hold?.length ? sr.hold : null;
  const cards = MODES.map((m) => {
    const r = sr.modes[m][variant];
    const ded = s.deductedByType?.[m] ?? {};
    const dedText = typeCounts(rules[m], ded).map(([k, n]) => `${markNames[k] ?? k} ${n}`).join('、');
    const base = s.creditFormula ? s.creditFormula.replace(/＝\d+$/, '') : `課表逐節計數`;
    const cross = r.crossing ? `${fmtDate(r.crossing.date)} ${periodLabel(r.crossing.period)}，累計第 ${r.crossing.cumulative} 節` : '尚未達標';
    return html`<div class="mode-card${m === official || m === shown ? '' : ' ref-mode'}">
      <div class="card-head"><h3>${modeLabel(m)}（${deductionText(rules, markNames, m)}）${m === official ? html` <span class="pill info">正式</span>` : ''}</h3>
        ${held ? html`<span class="pill danger">✕ 暫停判定</span>` : html`<span class="badge ${r.reached ? 'v-all' : r.level === 'near' ? 'v-near' : r.level === 'remind' ? 'v-remind' : 'v-safe'}">${r.reached ? '✕ 已達' : r.level === 'near' ? '! 預警' : r.level === 'remind' ? '△ 提醒' : '未達'}</span>`}</div>
      <div class="big">${r.numerator} <span class="unit muted">／ ${r.total} 節</span></div>
      <div class="small">${r.formula}</div>
      <div class="small">應出席節數：${base}${movedText(s.movedOut?.length)}${s.basis === 'credits' && dedText ? ` − 不上課 ${s.deducted[m]}（${dedText}）` : ''}${s.basis === 'credits' && s.added?.[m] ? ` ＋ 週末補課 ${s.added[m]}` : ''}${sr.removed?.[m] ? ` − 轉入前／休學期間 ${sr.removed[m]}` : ''} ＝ ${r.total}</div>
      ${held ? '' : html`<div class="small">${r.reached ? `達標時間點：${cross}` : remainingText(r.remaining)}</div>`}
      ${r.excludedMajor ? html`<div class="small muted">已排除重大變故事假 ${r.excludedMajor} 節</div>` : ''}
    </div>`;
  });

  // 逐週
  const sch = result.schedule;
  const weekOf = (a) => (s.sessions.find((x) => x.date === a.date && x.period === a.period) ?? result.movedFromUncounted?.get(`${a.date}#${a.period}`) ?? sch?.info.get(a.date))?.week;
  const bd = Object.fromEntries(MODES.map((m) => [m, weeklyBreakdown(result, studentId, subject, m, variant)]));
  const weeks = bd[shown].rows.map((w) => {
    const per = Object.fromEntries(MODES.map((m) => [m, bd[m].rows.find((x) => x.week === w.week)?.sessions ?? 0]));
    const sessions = s.sessions.filter((x) => x.week === w.week);
    const dedNotes = {};
    for (const x of sessions) for (const d of x.deductions) {
      const k = `${d.label || markNames[d.type] || d.type}${isDeducted(d, shown, rules) ? '' : '（照常上課）'}`;
      dedNotes[k] = (dedNotes[k] ?? 0) + 1;
    }
    const { notEnrolled: away, shifted } = bd[shown].rows.find((x) => x.week === w.week) ?? {};
    const shiftNote = shifted ? `跨週調課${shifted > 0 ? '移入' : '移出'} ${Math.abs(shifted)}` : '';
    if (away) dedNotes['轉入前／休學期間'] = away;
    const counted = w.absences.filter((a) => a.countsTowardThird);
    return {
      week: w.week, monday: w.monday, allotted: w.allotted, ...per,
      moved: movedNotes(s, (x) => x.week === w.week, shortDay),
      a: counted.filter((a) => a.type === 'absent').length, p: counted.filter((a) => a.type === 'personal').length, m: counted.filter((a) => a.type === 'missing').length,
      cum: w.cumulativeCounted, ded: [shiftNote, ...Object.entries(dedNotes).map(([k, n]) => `${k} ${n}`)].filter(Boolean).join('、'), shiftNote, absences: records.filter((a) => weekOf(a) === w.week),
    };
  });
  const today = todayIso();
  // 月小計依每一堂的上課日期歸月；跨月的週拆成兩列（第三批回饋規則 22）
  let running = 0;
  const parts = splitByMonth(weeks, s, st.student, app.data.semester, { mode: shown, rules }).map((w) => ({ ...w, cum: (running += w.counted) }));
  const groups = [];
  for (const w of parts) {
    const key = w.month;
    let g = groups.at(-1);
    if (!g || g.key !== key) groups.push(g = { key, label: `${Number(key.slice(5))} 月`, rows: [] });
    g.rows.push(w);
  }
  const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
  const sel = app.ui.selAbs ? absById.get(app.ui.selAbs) : null;
  const moves = (result.moveLog ?? []).filter((m) => m.resolvedSubject === subject);

  return html`<div class="page">
    ${(() => { const stu = { href: `#/student/${encodeURIComponent(studentId)}`, label: seatName(st.student) }; return locBar(backTo(app, [stu]), [stu, subject]); })()}
    <div class="page-head">
      <div><h1><span class="muted">${cls.name}${homeroomTag(app.data, cls)}</span> <span class="nw">${seatName(st.student)}</span>・${subject}</h1>
        <p class="sub">${st.student.studentNo ? `學號 ${st.student.studentNo}・` : ''}${s.credits ?? '?'} 學分・任課 ${(s.teachers ?? []).join('、') || '—'}・${app.data.semester.label || ''}${modeTag(app)}</p></div>
      <div class="actions no-print">
        <button class="btn primary" data-action="report" data-kind="docx" data-student="${studentId}" data-subject="${subject}" ${held || off ? 'disabled' : ''} title="${off}">${icon('download', 18)} 缺課明細表 Word</button>
        <button class="btn" data-action="report" data-kind="xlsx" data-student="${studentId}" data-subject="${subject}" ${held || off ? 'disabled' : ''} title="${off}">Excel</button>
        <button class="btn" data-action="pick-open" data-scope="subject" data-student="${studentId}" data-subject="${subject}" aria-expanded="${app.ui.pick?.scope === 'subject'}" ${off ? 'disabled' : ''} title="${off}">選擇項目…</button>
        <button class="btn" data-action="print">列印</button>
      </div>
    </div>

    ${blockedNote(st.blocked)}
    ${gate.note}
    ${coverageNote(app, [cls])}
    ${moveAlerts(sr.notices, { showSubjects: false })}
    ${sr.uncertain?.length && !held ? html`<div class="note info">▲ ${uncertainNote(sr, official, variant)}。${rangeText(sr.range?.[official]?.[variant])}
      <ul class="list-tight">${sr.uncertain.map((i) => html`<li>${i.title} <a class="fix-link" href="${i.href}">去確認</a></li>`)}</ul></div>` : ''}
    ${enrollmentText(st.student) ? html`<div class="note info">● 在校期間：${enrollmentText(st.student)}；應出席節數與缺課只算在校期間。</div>` : ''}
    ${!s.elective ? '' : v.cls === 'all'
      ? html`<div class="note warn">! ${ELECTIVE_NAMES[s.elective]}：${ELECTIVE_REACHED}。學生該時段實際修的課請自行對照。</div>`
      : html`<div class="note info">● ${ELECTIVE_NAMES[s.elective]}：${ELECTIVE_NOTE}。</div>`}
    ${!held && v.text && officialResult(sr, variant, shown).provisionalMissing ? html`<div class="note warn">! ${provisionalText(officialResult(sr, variant, shown))}。「缺」自返校日起超過一個月仍未請假才轉曠課。</div>` : ''}
    ${held ? html`<div class="note danger">✕ 這一科暫停判定，不顯示是否達 1/3，也不出缺課明細表。下面的數字只供核對，處理好以下問題後會自動重新判定：
      <ul class="list-tight">${held.map((h) => html`<li>${h.message}${h.items ? h.items.map((i) => html` <a class="fix-link" href="${i.href}">去確認：${i.title} ›</a>`) : fixLink(h, { studentId, classId: cls.id })}</li>`)}</ul>
      <a class="fix-link" href="#/todo">到「待處理」專區 ›</a></div>` : ''}
    <section class="card">
      <div class="toolbar">
        ${held ? html`<span class="pill-lg pill danger">✕ ${basis}：暫停判定</span>` : html`<span class="pill-lg badge v-${v.cls}">${v.cls === 'all' ? `✕ ${basis}：已達 1/3（依「${modeLabel(shown)}」）` : v.cls === 'near' ? `! ${basis}：未達，已達預警門檻（依「${modeLabel(shown)}」）` : v.cls === 'remind' ? `△ ${basis}：未達，提醒（達 ${remindFor(app.data.settings.near).numerator}/${remindFor(app.data.settings.near).denominator}，依「${modeLabel(shown)}」）` : v.cls === 'none' ? `${basis}：「${modeLabel(shown)}」的節數為 0，無法判定` : `${basis}：未達 1/3（依「${modeLabel(shown)}」）`}</span>`}
        ${doubtMark(totalDoubts(app.data, cls, result).get(subject))}
        ${majorCount && !held ? html`<span class="small">本科重大變故事假 ${majorCount} 節；${variant === 'noExclusion' ? '排除' : '不排除'}時：${vo.cls === 'all' ? '已達 1/3' : '未達 1/3'}</span>` : ''}
      </div>
      <div class="mode-cards ${app.ui.allModes ? '' : 'ref-hidden'}">${cards}</div>
      <div class="actions no-print"><button type="button" class="btn sm" data-action="ui-toggle" data-key="allModes" aria-pressed="${Boolean(app.ui.allModes)}">${app.ui.allModes ? '收起其他算法' : '看其他算法比較'}</button>${app.ui.allModes ? variantSeg(app.ui) : ''}</div>
      ${s.movedOut?.length || s.movedIn?.length ? html`<ul class="list-tight small">${movedNotes(s, () => true, shortDay).map((t) => html`<li>${t}</li>`)}</ul>` : ''}
      ${s.basisNote ? html`<details class="small"${s.basisNote.unexplained.length ? ' open' : ''}><summary>${s.basisNote.unexplained.length ? '! 學分公式和逐節計數有解釋不了的差額' : '● 學分公式和逐節計數為什麼不同'}</summary>
        <ul class="list-tight">${s.basisNote.lines.map((l) => html`<li>${l}</li>`)}${s.basisNote.unexplained.map((u) => html`<li>第${u.week}週：${u.why}</li>`)}</ul></details>` : ''}
    </section>

    ${subjectDeductions(app, cls, result, studentId, subject)}

    <section class="card">
      <div class="card-head"><h2>逐週上課與缺課</h2><span class="small muted">本科缺曠紀錄${countNote(records.length, records.filter((a) => a.countsTowardThird).length)}</span><span class="small muted no-print">點缺席標籤可追溯：課表版本、調課、行事曆標記、請假資料來源</span></div>
      <div class="cols">
        <div class="main scroll">
          <table class="minw900 t">
            <thead><tr><th>週次</th><th>日期</th>${s.basis === 'credits' ? html`<th class="num">原定</th>` : ''}<th>不上課節數與原因</th>${MODES.map((m) => html`<th class="num">${modeLabel(m)}</th>`)}<th class="num">曠課</th><th class="num">事假</th><th class="num">缺</th><th class="num">累計</th><th class="minw240">缺曠明細（日期・節次・假別；淡色＝不計入）</th></tr></thead>
            <tbody>
              ${groups.map((g) => html`${g.rows.map((w) => html`<tr class="${w.first > today ? 'future' : ''}">
                <td>${w.week}${w.split ? html`<span class="small muted">（跨月）</span>` : ''}</td><td class="nowrap">${fmtDate(w.first, false)}～${fmtDate(w.last, false)}</td>
                ${s.basis === 'credits' ? html`<td class="num">${w.allotted}</td>` : ''}
                <td class="small">${[w.ded, ...w.moved].filter(Boolean).join('、') || '—'}</td>
                ${MODES.map((m) => html`<td class="num">${w[m]}</td>`)}
                <td class="num">${w.a || ''}</td><td class="num">${w.p || ''}</td><td class="num">${w.m || ''}</td>
                <td class="num">${w.cum}</td>
                <td><div class="chips">${w.absences.map((a) => html`<button class="chip ${a.countsTowardThird ? a.type : 'other'}" aria-pressed="${app.ui.selAbs === a.id}" data-action="sel-abs" data-id="${a.id}">${fmtDate(a.date)} ${a.period} ${a.typeLabel}${a.countsTowardThird ? '' : '（不計）'}${a.majorEvent ? '・重大變故' : ''}</button>`)}</div></td>
              </tr>`)}
              <tr class="sub"><td></td><td>${g.label}小計</td>${s.basis === 'credits' ? html`<td class="num">${sum(g.rows, 'allotted')}</td>` : ''}<td></td>
                ${MODES.map((m) => html`<td class="num">${sum(g.rows, m)}</td>`)}<td class="num">${sum(g.rows, 'a')}</td><td class="num">${sum(g.rows, 'p')}</td><td class="num">${sum(g.rows, 'm')}</td><td class="num">${g.rows.at(-1).cum}</td><td></td></tr>`)}
              <tr class="tot"><td></td><td>全學期總計</td>${s.basis === 'credits' ? html`<td class="num">${sum(weeks, 'allotted')}</td>` : ''}<td class="small">${MODES.map((m) => `${modeLabel(m)}不上課 ${s.deducted[m]}`).join('、')}${s.movedOut?.length ? html`<br>${movedText(s.movedOut.length).trim()}` : ''}</td>
                ${MODES.map((m) => html`<td class="num">${sr.modes[m][variant].total}</td>`)}
                <td class="num">${sum(weeks, 'a')}</td><td class="num">${sum(weeks, 'p')}</td><td class="num">${sum(weeks, 'm')}</td><td class="num">${weeks.at(-1)?.cum ?? 0}</td><td class="small">計入「${modeLabel(shown)}」的缺課</td></tr>
            </tbody>
          </table>
          <p class="mt8 small muted">每週「${MODES.map(modeLabel).join('／')}」為該週計入該算法應出席節數的節數${s.basis === 'credits' ? `（該週原定節數減去該週不上課的節數；調到第 8 節等不計節次的課再減掉，週末補課加回；${MOVED_IN_NOTE}）` : ''}。曠課、事假、缺、累計以${basis}的「${modeLabel(shown)}」計（累計＝曠課＋事假＋缺）；某節若只在部分算法被扣除，該節缺席只計入其餘算法。灰字週次尚未發生。月小計依每一堂的上課日期歸月，跨月的週拆成兩列。</p>
        </div>
        ${sel ? html`<aside class="pop trace-pop no-print" aria-label="缺席追溯">${trace(app, cls, result, s, sel, markNames)}</aside>` : ''}
      </div>
    </section>

    <section class="cols">
      <div class="card main">
        <h2>本科調課紀錄</h2>
        ${moves.length ? html`<ul class="plain-list">${moves.map((m) => html`<li class="${m.status === 'applied' ? '' : 'muted'}">${m.sheetId ? `${sheetLabel(m)}・` : ''}${fmtDate(m.from.date)} ${periodLabel(m.from.period)} ${m.subject || s.subject} → ${fmtDate(m.to.date)} ${periodLabel(m.to.period)}${m.pending ? '　● 待確認，未套用' : m.status === 'applied' ? '' : `　${ST[m.status]?.[1] ?? '● 狀態不明，請核對調課單'}`}</li>`)}</ul>` : html`<p class="muted">本科沒有調課。</p>`}
      </div>
      <div class="card side small">
        <h2>規定依據與資料版本</h2>
        <div>《高級中等學校學生學習評量辦法》第 25 條條文：曠課與事假合計達該科目全學期總修習節數三分之一者，該科目學期學業成績以零分計算（條文的總修習節數，本頁稱「應出席節數」）；第 5 條：每週 1 節為 1 學分。</div>
        <div>本校規定：${MISSING_RULE}。</div>
        <div>課表：${cls.timetableVersions.map((v) => `${v.label}（${fmtDate(v.startDate, false)}～${fmtDate(v.endDate, false)}）`).join('、') || '無'}</div>
        <div>調課 ${cls.moves.filter((m) => !m.pending).length} 筆${cls.moves.some((m) => m.pending) ? `（另有 ${cls.moves.filter((m) => m.pending).length} 筆待確認，未套用）` : ''}・行事曆標記 ${cls.dayMarks.length + cls.periodMarks.length} 筆・${absenceCounts(st)}</div>
        <div>不上課的類別：${MODES.map((m) => `${modeLabel(m)}＝${deductionText(rules, markNames, m)}`).join('；')}。正式判定依「${modeLabel(official)}」。</div>
        <div>計算引擎 ${result.meta.engineVersion}・產生於 ${new Date().toLocaleString('zh-TW', { hour12: false })}</div>
      </div>
    </section>
  </div>`;
}

function trace(app, cls, result, s, a, markNames) {
  const sess = s.sessions.find((x) => x.date === a.date && x.period === a.period);
  const ver = cls.timetableVersions.find((v) => v.id === sess?.versionId);
  const modesIn = MODES.filter((m) => a.counted?.[m]);
  return html`
    <div class="card-head"><h3>${fmtDate(a.date)} ${periodLabel(a.period)}・${a.typeLabel}</h3><button class="btn sm" data-action="sel-abs" data-id="">關閉</button></div>
    <div><b>課表：</b>${ver ? `版本「${ver.label}」` : '—'}${sess?.parity ? `（${sess.parity === 'odd' ? '單週' : '雙週'}）` : ''}，本節 ${s.subject}${sess?.teacher ? `（${sess.teacher}）` : ''}</div>
    <div><b>調課：</b>${sess?.move ? `${sheetLabel(result.moveLog.find((m) => m.id === sess.move.id) ?? {}) || '調課'}，原本在 ${fmtDate(sess.move.fromDate)} ${periodLabel(sess.move.fromPeriod)}，調到這一節` : '無'}</div>
    <div><b>行事曆：</b>${sess?.deductions?.length ? sess.deductions.map((d) => `${d.label || markNames[d.type]}（${markNames[d.type] ?? d.type}${d.source ? `，來源 ${d.source}` : ''}${isDeducted(d, officialOf(app.data), modeRulesOf(app.data)) ? '' : '，照常上課'}）`).join('、') : '一般上課日，照常上課'}</div>
    <div><b>請假資料：</b>${a.source || '人工登記'}${a.note ? `；備註：${a.note}` : ''}</div>
    <div><b>計入：</b>${modesIn.length ? modesIn.map(modeLabel).join('、') : '不計入 1/3'}${a.majorEvent ? '（重大變故事假，選「排除」時不計）' : ''}</div>
    <a class="btn sm" href="#/timetable?date=${encodeURIComponent(a.date)}">看當天實際課表</a>`;
}
export { LEAVE_TYPES };
