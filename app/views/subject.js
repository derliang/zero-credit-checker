// 單科證據明細：判定、三模式算式、逐週表（含小計與總計）、每筆缺席追溯、調課紀錄、依據與資料版本
import { weeklyBreakdown, LEAVE_TYPES, MODES, dates, isDeducted, deductionText } from '../../src/index.js';
import { html, fmtDate, periodLabel, modeLabel, verdictView, todayIso, officialOf, officialResult, reportModeSelect, provisionalText } from '../ui.js';
import { ELECTIVE_NAMES, ELECTIVE_NOTE } from '../../src/constants.js';
import { enrollmentText } from '../../src/enrollment.js';
import { allMarkTypes, classView } from '../model.js';
import { variantSeg, seatName } from './overview.js';
import { coverageNote } from './movenote.js';
import { sheetLabel } from '../../src/schedule.js';
import { subjectDeductions, deductionDialogs } from './deductions.js';

/** 本生的缺曠紀錄來自哪裡（匯入的缺曠檔、週課表補登、手動登記與貼上分開寫） */
function absenceCounts(st) {
  const n = (f) => (st?.absences ?? []).filter((a) => !['duplicate', 'superseded'].includes(a.status) && f(a.source)).length;
  const roll = n((x) => x === '週課表補登');
  return `缺曠匯入 ${n((x) => x === '缺曠匯入')} 節・手動登記 ${n((x) => x !== '缺曠匯入' && x !== '週課表補登')} 節${roll ? `・週課表補登 ${roll} 節` : ''}`;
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
  const v = verdictView(sr, variant);
  const vo = verdictView(sr, other);
  const markNames = allMarkTypes(app.data);
  const rules = app.data.settings.modeRules;
  const official = officialOf(app.data);
  const majorCount = st.absences.filter((a) => a.subject === subject && a.majorEvent && a.type === 'personal').length;
  const absById = new Map(st.absences.map((a) => [a.id, a]));

  const held = sr.hold?.length ? sr.hold : null;
  const cards = MODES.map((m) => {
    const r = sr.modes[m][variant];
    const ded = s.deductedByType?.[m] ?? {};
    const dedText = Object.entries(ded).map(([k, n]) => `${markNames[k] ?? k} ${n}`).join('、');
    const base = s.creditFormula ? s.creditFormula.replace(/＝\d+$/, '') : `課表逐節計數`;
    const cross = r.crossing ? `${fmtDate(r.crossing.date)} ${periodLabel(r.crossing.period)}，累計第 ${r.crossing.cumulative} 節` : '尚未達標';
    return html`<div class="mode-card">
      <div class="card-head"><h3>${modeLabel(m)}（${deductionText(rules, markNames, m)}）${m === official ? html` <span class="pill info">正式</span>` : ''}</h3>
        ${held ? html`<span class="pill danger">✕ 暫停判定</span>` : html`<span class="badge ${r.reached ? 'v-all' : r.level === 'near' ? 'v-near' : r.level === 'remind' ? 'v-remind' : 'v-safe'}">${r.reached ? '✕ 已達' : r.level === 'near' ? '! 預警' : r.level === 'remind' ? '△ 提醒' : '未達'}</span>`}</div>
      <div class="big">${r.numerator} <span class="muted" style="font-size:15px;font-weight:400">／ ${r.total} 節</span></div>
      <div class="small">${r.formula}</div>
      <div class="small">總節數：${base}${s.basis === 'credits' && dedText ? ` − 扣除 ${s.deducted[m]}（${dedText}）` : ''}${sr.removed?.[m] ? ` − 轉入前／休學期間 ${sr.removed[m]}` : ''} ＝ ${r.total}</div>
      ${held ? '' : html`<div class="small">${r.reached ? `達標時間點：${cross}` : `還能再缺 ${r.remaining} 節`}</div>`}
      ${r.excludedMajor ? html`<div class="small muted">已排除重大變故事假 ${r.excludedMajor} 節</div>` : ''}
    </div>`;
  });

  // 逐週
  const bd = Object.fromEntries(MODES.map((m) => [m, weeklyBreakdown(result, studentId, subject, m, variant)]));
  const weeks = bd[official].rows.map((w) => {
    const per = Object.fromEntries(MODES.map((m) => [m, bd[m].rows.find((x) => x.week === w.week)?.sessions ?? 0]));
    const sessions = s.sessions.filter((x) => x.week === w.week);
    const dedNotes = {};
    for (const x of sessions) for (const d of x.deductions) {
      const k = `${d.label || markNames[d.type] || d.type}${isDeducted(d, official, rules) ? '' : '（列為上課）'}`;
      dedNotes[k] = (dedNotes[k] ?? 0) + 1;
    }
    const away = bd[official].rows.find((x) => x.week === w.week)?.notEnrolled;
    if (away) dedNotes['轉入前／休學期間'] = away;
    const counted = w.absences.filter((a) => a.countsTowardThird);
    return {
      week: w.week, monday: w.monday, allotted: w.allotted, ...per,
      a: counted.filter((a) => a.type === 'absent').length, p: counted.filter((a) => a.type === 'personal').length, m: counted.filter((a) => a.type === 'missing').length,
      cum: w.cumulativeCounted, ded: Object.entries(dedNotes).map(([k, n]) => `${k} ${n}`).join('、'), absences: w.absences,
    };
  });
  const today = todayIso();
  const groups = [];
  for (const w of weeks) {
    const key = w.monday.slice(0, 7);
    let g = groups.at(-1);
    if (!g || g.key !== key) groups.push(g = { key, label: `${Number(key.slice(5))} 月`, rows: [] });
    g.rows.push(w);
  }
  const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);
  const sel = app.ui.selAbs ? absById.get(app.ui.selAbs) : null;
  const moves = (result.moveLog ?? []).filter((m) => m.resolvedSubject === subject);

  return html`<div class="page">
    <nav class="crumbs no-print" aria-label="位置"><a href="#/overview">檢核結果</a><span>›</span><a href="#/student/${encodeURIComponent(studentId)}">${seatName(st.student)}</a><span>›</span><span>${subject}</span></nav>
    <div class="page-head">
      <div><h1><span class="muted">${cls.name}</span> ${seatName(st.student)}・${subject}</h1>
        <p class="sub">${st.student.studentNo ? `學號 ${st.student.studentNo}・` : ''}${s.credits ?? '?'} 學分・任課 ${(s.teachers ?? []).join('、') || '—'}・${app.data.semester.label || ''}</p></div>
      <div class="actions no-print">
        <button class="btn" data-action="print">列印</button>
        ${reportModeSelect(app)}
        <button class="btn" data-action="pick-open" data-scope="subject" data-student="${studentId}" data-subject="${subject}" aria-expanded="${app.ui.pick?.scope === 'subject'}">選擇項目…</button>
        <button class="btn" data-action="report" data-kind="xlsx" data-student="${studentId}" data-subject="${subject}" ${held ? 'disabled' : ''}>下載 Excel</button>
        <button class="btn primary" data-action="report" data-kind="docx" data-student="${studentId}" data-subject="${subject}" ${held ? 'disabled' : ''}>下載 Word 證據報告</button>
      </div>
    </div>

    ${coverageNote(app, [cls])}
    ${enrollmentText(st.student) ? html`<div class="note info">● 在校期間：${enrollmentText(st.student)}；總節數與缺課只算在校期間。</div>` : ''}
    ${s.elective ? html`<div class="note warn">! ${ELECTIVE_NAMES[s.elective]}：${ELECTIVE_NOTE}。</div>` : ''}
    ${!held && v.text && officialResult(sr, variant).provisionalMissing ? html`<div class="note warn">! ${provisionalText(officialResult(sr, variant))}。「缺」自返校日起超過一個月仍未請假才轉曠課。</div>` : ''}
    ${held ? html`<div class="note danger">✕ 這一科暫停判定，不顯示是否達 1/3，也不出證據報告。下面的數字只供核對，處理好以下問題後會自動重新判定：
      <ul style="margin:4px 0 0;padding-left:20px">${held.map((h) => html`<li>${h.message}</li>`)}</ul></div>` : ''}
    <section class="card">
      <div class="toolbar">
        ${held ? html`<span class="pill danger" style="font-size:16px;line-height:24px;padding:6px 14px">✕ 正式判定：暫停判定</span>` : html`<span class="badge v-${v.cls}" style="font-size:16px;line-height:24px;padding:6px 14px">${v.cls === 'all' ? `✕ 正式判定：已達 1/3（依「${modeLabel(official)}」）` : v.cls === 'near' ? `! 正式判定：未達，已達預警門檻（依「${modeLabel(official)}」）` : v.cls === 'remind' ? `△ 正式判定：未達，提醒（達 1/5，依「${modeLabel(official)}」）` : v.cls === 'none' ? `正式判定：「${modeLabel(official)}」的節數為 0，無法判定` : `正式判定：未達 1/3（依「${modeLabel(official)}」）`}</span>`}
        <span class="no-print">${variantSeg(app.ui)}</span>
        ${majorCount && !held ? html`<span class="small">本科重大變故事假 ${majorCount} 節；${variant === 'noExclusion' ? '排除' : '不排除'}時：${vo.cls === 'all' ? '已達 1/3' : '未達 1/3'}</span>` : ''}
      </div>
      <div class="mode-cards">${cards}</div>
    </section>

    ${subjectDeductions(app, cls, result, studentId, subject)}

    <section class="card">
      <div class="card-head"><h2>逐週上課與缺課</h2><span class="small muted no-print">點缺席標籤可追溯：課表版本、調課、行事曆標記、請假資料來源</span></div>
      <div class="cols">
        <div class="main scroll">
          <table class="t" style="min-width:900px">
            <thead><tr><th>週次</th><th>日期</th>${s.basis === 'credits' ? html`<th class="num">原定</th>` : ''}<th>扣除節數與原因</th>${MODES.map((m) => html`<th class="num">${modeLabel(m)}</th>`)}<th class="num">曠課</th><th class="num">事假</th><th class="num">缺</th><th class="num">累計</th><th style="min-width:240px">缺席明細（日期・節次・假別）</th></tr></thead>
            <tbody>
              ${groups.map((g) => html`${g.rows.map((w) => html`<tr class="${w.monday > today ? 'future' : ''}">
                <td>${w.week}</td><td style="white-space:nowrap">${fmtDate(dates.weekSpan(w.monday, app.data.semester).first, false)}～${fmtDate(dates.weekSpan(w.monday, app.data.semester).last, false)}</td>
                ${s.basis === 'credits' ? html`<td class="num">${w.allotted}</td>` : ''}
                <td class="small">${w.ded || '—'}</td>
                ${MODES.map((m) => html`<td class="num">${w[m]}</td>`)}
                <td class="num">${w.a || ''}</td><td class="num">${w.p || ''}</td><td class="num">${w.m || ''}</td>
                <td class="num">${w.cum}</td>
                <td><div class="chips">${w.absences.map((a) => html`<button class="chip ${a.countsTowardThird ? a.type : 'other'}" aria-pressed="${app.ui.selAbs === a.id}" data-action="sel-abs" data-id="${a.id}">${fmtDate(a.date)} ${a.period} ${a.typeLabel}${a.countsTowardThird ? '' : '（不計）'}${a.majorEvent ? '・重大變故' : ''}</button>`)}</div></td>
              </tr>`)}
              <tr class="sub"><td></td><td>${g.label}小計</td>${s.basis === 'credits' ? html`<td class="num">${sum(g.rows, 'allotted')}</td>` : ''}<td></td>
                ${MODES.map((m) => html`<td class="num">${sum(g.rows, m)}</td>`)}<td class="num">${sum(g.rows, 'a')}</td><td class="num">${sum(g.rows, 'p')}</td><td class="num">${sum(g.rows, 'm')}</td><td class="num">${g.rows.at(-1).cum}</td><td></td></tr>`)}
              <tr class="tot"><td></td><td>全學期總計</td>${s.basis === 'credits' ? html`<td class="num">${sum(weeks, 'allotted')}</td>` : ''}<td class="small">${MODES.map((m) => `${modeLabel(m)}扣 ${s.deducted[m]}`).join('、')}</td>
                ${MODES.map((m) => html`<td class="num">${sr.modes[m][variant].total}</td>`)}
                <td class="num">${sum(weeks, 'a')}</td><td class="num">${sum(weeks, 'p')}</td><td class="num">${sum(weeks, 'm')}</td><td class="num">${weeks.at(-1)?.cum ?? 0}</td><td class="small">計入「${modeLabel(official)}」的缺課</td></tr>
            </tbody>
          </table>
          <p class="small muted" style="margin-top:8px">每週「${MODES.map(modeLabel).join('／')}」為該週計入該算法總節數的節數${s.basis === 'credits' ? '（該週原定節數減去該週被扣除的節數）' : ''}。曠課、事假、缺、累計以正式判定的「${modeLabel(official)}」計（累計＝曠課＋事假＋缺）；某節若只在部分算法被扣除，該節缺席只計入其餘算法。灰字週次尚未發生。</p>
        </div>
        ${sel ? html`<aside class="side pop" aria-label="缺席追溯">${trace(app, cls, result, s, sel, markNames)}</aside>` : ''}
      </div>
    </section>

    <section class="cols">
      <div class="card main">
        <h2>本科調課紀錄</h2>
        ${moves.length ? html`<ul style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px">${moves.map((m) => html`<li class="${m.status === 'applied' ? '' : 'muted'}">${m.sheetId ? `${sheetLabel(m)}・` : ''}${fmtDate(m.from.date)} ${periodLabel(m.from.period)} → ${fmtDate(m.to.date)} ${periodLabel(m.to.period)}${m.status === 'cancelled' ? '　已取消，不套用' : m.status !== 'applied' ? `　未套用（${m.status}）` : ''}</li>`)}</ul>` : html`<p class="muted">本科沒有調課。</p>`}
      </div>
      <div class="card side small">
        <h2>規定依據與資料版本</h2>
        <div>《高級中等學校學生學習評量辦法》第 25 條：曠課＋事假達全學期總修習節數 1/3，學期成績以零分計（缺曠紀錄的「缺」視同曠課計入）；第 5 條：每週 1 節為 1 學分。</div>
        <div>課表：${cls.timetableVersions.map((v) => `${v.label}（${fmtDate(v.startDate, false)}～${fmtDate(v.endDate, false)}）`).join('、') || '無'}</div>
        <div>調課 ${cls.moves.filter((m) => !m.pending).length} 筆${cls.moves.some((m) => m.pending) ? `（另有 ${cls.moves.filter((m) => m.pending).length} 筆待確認，未套用）` : ''}・行事曆標記 ${cls.dayMarks.length + cls.periodMarks.length} 筆・${absenceCounts(st)}</div>
        <div>扣除規則：${MODES.map((m) => `${modeLabel(m)}＝${deductionText(rules, markNames, m)}`).join('；')}。正式判定依「${modeLabel(official)}」。</div>
        <div>計算引擎 ${result.meta.engineVersion}・產生於 ${new Date().toLocaleString('zh-TW', { hour12: false })}</div>
      </div>
    </section>
    ${deductionDialogs(app, cls, st.student)}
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
    <div><b>行事曆：</b>${sess?.deductions?.length ? sess.deductions.map((d) => `${d.label || markNames[d.type]}（${markNames[d.type] ?? d.type}${d.source ? `，來源 ${d.source}` : ''}${isDeducted(d, officialOf(app.data), app.data.settings.modeRules) ? '' : '，列為上課'}）`).join('、') : '一般上課日，無扣除'}</div>
    <div><b>請假資料：</b>${a.source || '人工登記'}${a.note ? `；備註：${a.note}` : ''}</div>
    <div><b>計入：</b>${modesIn.length ? modesIn.map(modeLabel).join('、') : '不計入 1/3'}${a.majorEvent ? '（重大變故事假，選「排除」時不計）' : ''}</div>
    <a class="btn sm" href="#/timetable?date=${encodeURIComponent(a.date)}">看當天實際課表</a>`;
}
export { LEAVE_TYPES };
