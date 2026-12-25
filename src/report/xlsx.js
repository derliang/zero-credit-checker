// 單科證據報告 → Excel（.xlsx）。教務留存用：每個數字都能在工作表之間用公式核對。
//
// 公式鏈：每節明細（逐節列出計入／扣除）→ 週次對照（COUNTIFS 加總）→ 結論（引用週次對照總計）
//        缺席明細（逐筆列出是否計入）→ 週次對照、結論（COUNTIFS）
// 每個公式儲存格同時寫入引擎算出的值；Excel 開啟時會重算，結果應完全相同。

import { Sheet, buildXlsx, colName, quoteSheet } from './xlsx-writer.js';
import { MODES, MODE_LABELS } from '../constants.js';
import { COUNTED_LEAVE_TEXT, OTHER_LEAVE_TEXT, confidenceText } from './model.js';

const q = quoteSheet;
const NO_SESSIONS = '無上課節數';

export function renderXlsx(model) {
  const h = model.header;
  const SEC = model.sections;
  const S = { sum: '結論', week: '週次對照', abs: '缺席明細', sess: '每節明細', move: '調課與課表', cal: '行事曆依據', disp: '家長異議', basis: '依據與版本' };

  // ---------------- 每節明細 ----------------
  const sess = new Sheet(S.sess);
  const sessCols = ['序', '週次', '日期', '節次', '任課教師', '節次來源', '課表版本', '行事曆／停課標記', MODE_LABELS.narrow, MODE_LABELS.broad, MODE_LABELS.loose, '標記來源', '週末補課'];
  sess.merge(1, 1, 1, sessCols.length, { v: `每節明細：${h.subject}（本學期每一節課，含調課後實際節次）`, s: 'title' });
  sess.merge(2, 1, 2, sessCols.length, { v: '「計入」＝該節屬於該模式的總修習節數；「扣除」＝依扣除項目設定不列入。「週末補課」＝這節原本排在週六、週日（補課），學分×週數沒有包含，有扣除項目的算法要加回。本表為週次對照「扣除」「補課」的來源。', s: 'note' });
  sess.row(4, sessCols, 'th');
  sess.freeze = { row: 5, col: 1 };
  sess.printTitleRows = [4, 4];
  const SR0 = 5;
  const sessRows = model.sessions;
  sessRows.forEach((x, i) => {
    const r = SR0 + i;
    sess.row(r, [
      { v: i + 1, s: 'tdn' }, { v: x.week, s: 'tdn' }, { v: `${x.dateText}（${x.weekday}）`, s: 'tdc' }, { v: Number(x.period) || x.period, s: 'tdn' },
      x.teacher ?? '', x.originText, x.versionLabel, x.reasons,
      ...MODES.map((m) => ({ v: x.deductedIn[m] ? '扣除' : '計入', s: x.deductedIn[m] ? 'warn' : 'tdc' })),
      x.sources,
      x.makeup ? { v: '補課', s: 'warn' } : '',
    ]);
  });
  const SR1 = SR0 + Math.max(sessRows.length, 1) - 1;
  sess.layout({ caps: { 5: 12, 6: 24, 7: 18, 8: 20, 12: 20 } });

  // ---------------- 缺席明細 ----------------
  const abs = new Sheet(S.abs);
  const AN = 14;
  abs.merge(1, 1, 1, AN, { v: `缺席明細：${h.student.name}／${h.subject}`, s: 'title' });
  abs.merge(2, 1, 2, AN, {
    v: '列出本科全部缺席（含病假、公假等不計入 1/3 者）。「計入」＝這節缺課算進該模式的 1/3（只有曠課、事假、缺，且該節在總修習節數內）；「不計」的原因寫在說明欄。'
      + '右邊一組是排除「重大變故」事假後的結果，須經學生事務相關會議通過才採用。',
    s: 'note',
  });
  ['序', '週次', '日期', '節次', '假別', '重大\n變故'].forEach((t, i) => abs.merge(4, i + 1, 5, i + 1, { v: t, s: 'th' }));
  abs.merge(4, 7, 4, 9, { v: '是否計入 1/3\n（不排除重大變故）', s: 'th' });
  abs.merge(4, 10, 4, 12, { v: '是否計入 1/3\n（排除重大變故事假後）', s: 'th' });
  MODES.forEach((m, i) => { abs.set(5, 7 + i, { v: MODE_LABELS[m], s: 'th2' }); abs.set(5, 10 + i, { v: MODE_LABELS[m], s: 'th2' }); });
  abs.merge(4, 13, 5, 13, { v: `累計計入\n（${MODE_LABELS[model.officialMode]}）`, s: 'th' });
  abs.merge(4, 14, 5, 14, { v: '說明（不計原因、調課、達標點、異議、備註）', s: 'th' });
  abs.freeze = { row: 6, col: 4 };
  abs.printTitleRows = [4, 5];
  const AR0 = 6;
  const IN = (b) => (b ? { v: '計入', s: 'mark' } : { v: '不計', s: 'dim' });
  const officialCol = { narrow: 'G', broad: 'H', loose: 'I' }[model.officialMode];   // 缺席明細裡正式算法那一欄
  if (!model.absences.length) abs.merge(AR0, 1, AR0, AN, { v: '本科沒有缺席紀錄', s: 'tdc' });
  model.absences.forEach((a, i) => {
    const r = AR0 + i;
    const counted = a.status === 'counted';
    abs.row(r, [
      { v: a.seq, s: 'tdn' }, { v: a.week ?? '', s: 'tdn' }, { v: a.dateText, s: 'tdc' }, { v: Number(a.period) || a.period, s: 'tdn' },
      { v: a.typeLabel, s: counted ? 'tdc' : 'dim' }, { v: a.majorEvent ? '是' : '', s: a.majorEvent ? 'warn' : 'tdc' },
      ...MODES.map((m) => IN(a.countsIn[m])),
      ...MODES.map((m) => IN(a.countsInExcluded[m])),
      { v: a.cumulative[model.officialMode], f: `COUNTIF(${officialCol}$${AR0}:${officialCol}${r},"計入")`, s: 'tdn' },
      { v: a.explainText, s: a.crossingIn.length ? 'badL' : a.dispute ? 'warnL' : 'td' },
    ]);
  });
  const AR1 = AR0 + Math.max(model.absences.length, 1) - 1;
  abs.layout({ caps: { 14: 44 } });
  const absCol = { week: 'B', type: 'E', noExclusion: { narrow: 'G', broad: 'H', loose: 'I' }, majorExcluded: { narrow: 'J', broad: 'K', loose: 'L' } };
  const absRange = (col) => `${q(S.abs)}!$${col}$${AR0}:$${col}$${AR1}`;
  const sessCol = { week: 'B', narrow: 'I', broad: 'J', loose: 'K', makeup: 'M' };
  const addedOf = (m) => model.totalsDetail.find((t) => t.mode === m)?.added ?? 0;
  const sessRange = (col) => `${q(S.sess)}!$${col}$${SR0}:$${col}$${SR1}`;

  // ---------------- 週次對照 ----------------
  const wk = new Sheet(S.week);
  const byCredits = model.basis === 'credits';
  const WN = 17;
  wk.merge(1, 1, 1, WN, { v: `週次對照表：${h.student.name}／${h.subject}`, s: 'title' });
  wk.merge(2, 1, 2, WN, {
    v: byCredits
      ? `每週上課節數＝該週表定節數（學分 ${h.credits} 節；${model.weekRule === 'partialActual' ? '零星週依原始課表' : '零星週也算整週'}）－該週被扣除節數＋該週週末補課節數（只加在有扣除項目的算法）。最右欄「缺」＝缺席、「扣」＝被扣除的節次。扣除數由「每節明細」COUNTIFS 而來，計入缺課由「缺席明細」COUNTIFS 而來（不排除重大變故）。`
      : '每週上課節數＝「每節明細」中該週計入的節數。計入缺課由「缺席明細」COUNTIFS 而來（不排除重大變故）。',
    s: 'note',
  });
  ['週次', '日期', '週別', '原定\n節數'].forEach((t, i) => wk.merge(4, i + 1, 5, i + 1, { v: t, s: 'th' }));
  const WG = { deducted: 5, sessions: 8, counted: 11, cumulative: 14 };
  for (const [label, c] of [['扣除節數', WG.deducted], ['上課節數', WG.sessions], ['計入缺課', WG.counted], ['累計缺課', WG.cumulative]]) {
    wk.merge(4, c, 4, c + 2, { v: label, s: 'th' });
    MODES.forEach((m, i) => wk.set(5, c + i, { v: MODE_LABELS[m].replace(/節數$/, '\n節數'), s: 'th2' }));
  }
  wk.merge(4, WN, 5, WN, { v: '本週缺席與扣除', s: 'th' });
  wk.freeze = { row: 6, col: 2 };
  wk.printTitleRows = [4, 5];
  const WR0 = 6;
  const L = colName;
  model.weeks.forEach((w, i) => {
    const r = WR0 + i;
    const cells = [
      { v: w.week, s: 'tdn' }, { v: w.rangeText, s: 'tdc' }, { v: w.full ? '完整週' : '零星週', s: w.full ? 'tdc' : 'warn' },
      { v: w.allotted ?? '', s: 'tdn' },
    ];
    MODES.forEach((m) => cells.push({ v: w.deducted[m], f: `COUNTIFS(${sessRange(sessCol.week)},$A${r},${sessRange(sessCol[m])},"扣除")`, s: w.deducted[m] ? 'warn' : 'tdn' }));
    MODES.forEach((m, k) => cells.push(byCredits
      ? { v: w.sessions[m], f: `$D${r}-${L(WG.deducted + k)}${r}${addedOf(m) ? `+COUNTIFS(${sessRange(sessCol.week)},$A${r},${sessRange(sessCol.makeup)},"補課")` : ''}`, s: 'tdn' }
      : { v: w.sessions[m], f: `COUNTIFS(${sessRange(sessCol.week)},$A${r},${sessRange(sessCol[m])},"計入")`, s: 'tdn' }));
    MODES.forEach((m) => cells.push({ v: w.counted[m], f: `COUNTIFS(${absRange(absCol.week)},$A${r},${absRange(absCol.noExclusion[m])},"計入")`, s: w.counted[m] ? 'bad' : 'tdn' }));
    MODES.forEach((m, k) => {
      const c = L(WG.cumulative + k);
      const cnt = L(WG.counted + k);
      cells.push({ v: w.cumulativeCounted[m], f: i === 0 ? `${cnt}${r}` : `${c}${r - 1}+${cnt}${r}`, s: 'tdn' });
    });
    cells.push({
      v: [
        ...w.absences.map((a) => `缺 ${a.shortDate} 第${a.period}節 ${a.typeLabel}${a.countsIn[model.officialMode] || a.countsIn.loose ? '' : '（不計）'}`),
        ...w.deductions.map((d) => `扣 ${d.shortDate} 第${d.period}節 ${d.reasons}`),
      ].join('\n'),
      s: 'detail',
    });
    wk.row(r, cells);
  });
  const WR1 = WR0 + model.weeks.length - 1;
  const WT = WR1 + 1;
  const tot = model.weekTotals;
  wk.merge(WT, 1, WT, 3, { v: '總計', s: 'total' });
  wk.set(WT, 4, byCredits ? { v: tot.allotted, f: `SUM(D${WR0}:D${WR1})`, s: 'total' } : { v: '', s: 'total' });
  MODES.forEach((m, k) => {
    const sumOf = (c, v) => ({ v, f: `SUM(${L(c)}${WR0}:${L(c)}${WR1})`, s: 'total' });
    wk.set(WT, WG.deducted + k, sumOf(WG.deducted + k, tot.deducted[m]));
    wk.set(WT, WG.sessions + k, sumOf(WG.sessions + k, tot.sessions[m]));
    wk.set(WT, WG.counted + k, sumOf(WG.counted + k, tot.counted[m]));
    wk.set(WT, WG.cumulative + k, { v: tot.counted[m], f: `${L(WG.cumulative + k)}${WR1}`, s: 'total' });
  });
  wk.set(WT, WN, { v: `計入缺課 ${model.absences.filter((a) => a.status === 'counted').length} 筆\n其他假別 ${model.otherLeaveCount} 筆（不計入）`, s: 'totalL' });
  wk.layout({ caps: { [WN]: 30 } });
  const wkTotal = (startCol, m) => `${q(S.week)}!${L(startCol + MODES.indexOf(m))}${WT}`;

  // ---------------- 結論 ----------------
  const sum = new Sheet(S.sum);
  const NC = 11;
  sum.merge(1, 1, 1, NC, { v: h.title, s: 'title' });
  sum.merge(2, 1, 2, NC, { v: [h.schoolName, h.termLabel, h.className].filter(Boolean).join('　'), s: 'sub' });
  const info = [
    ['學生', `${h.student.name}（學號 ${h.student.studentNo ?? ''}，座號 ${h.student.seat ?? ''}）`],
    ['科目', `${h.subject}（${h.credits ?? '—'} 學分）　任課教師：${h.teachers.join('、')}`],
    ['學期期間', h.semester.rangeText],
    ['總節數算法', model.basisText],
    ['週數規則', model.weekRuleText],
    ...(h.dataDates ? [['資料更新', h.dataDates]] : []),
    ['產生時間', `${h.generatedAtText}　資料指紋：${h.fingerprintShort || '（未提供原始資料）'}`],
    ['報告內容', model.edition.text],
  ];
  info.forEach(([k, v], i) => {
    sum.set(4 + i, 1, { v: k, s: 'label' });
    sum.merge(4 + i, 2, 4 + i, NC, { v, s: 'td' });
  });
  let r = 4 + info.length + 1;
  const tone = { bad: 'bannerBad', ok: 'bannerOk', warn: 'bannerWarn', muted: 'bannerMuted' };
  const conclusionRows = {};
  if (SEC.conclusion) {
    for (const block of model.conclusion) {
      const v = block.verdict;
      sum.keep(r, r + block.rows.length + 2);
      sum.merge(r, 1, r, NC, { v: block.label, s: 'section' });
      r++;
      const hr = r;
      sum.row(r, ['模式', '總修習\n節數', '曠課', '事假', '缺', '曠課＋事\n假＋缺', '比例', '1/3 門檻\n（節）', '判定', '還能\n再缺', '達標時間點'], 'th');
      r++;
      const first = r;
      for (const row of block.rows) {
        const m = row.mode;
        const colAbs = absCol[block.variant][m];
        sum.row(r, [
          { v: row.modeLabel, s: 'label' },
          { v: row.total, f: wkTotal(WG.sessions, m), s: 'tdn' },
          { v: row.absent, f: `COUNTIFS(${absRange(absCol.type)},"曠課",${absRange(colAbs)},"計入")`, s: 'tdn' },
          { v: row.personal, f: `COUNTIFS(${absRange(absCol.type)},"事假",${absRange(colAbs)},"計入")`, s: 'tdn' },
          { v: row.missing, f: `COUNTIFS(${absRange(absCol.type)},"缺",${absRange(colAbs)},"計入")`, s: 'tdn' },
          { v: row.numerator, f: `C${r}+D${r}+E${r}`, s: 'tdn' },
          { v: row.total > 0 ? row.numerator / row.total : 0, f: `IF(B${r}>0,F${r}/B${r},0)`, s: 'pct' },
          { v: row.threshold, f: `ROUNDUP(B${r}/3,0)`, s: 'tdn' },
          // 總修習節數為 0：引擎判定「無上課節數」（不算達標），公式也要先判斷，否則 0×3≥0 會變成已達
          { v: row.noSessions ? NO_SESSIONS : row.reached ? '已達 1/3' : '未達', f: `IF(B${r}<=0,"${NO_SESSIONS}",IF(F${r}*3>=B${r},"已達 1/3","未達"))`, s: row.noSessions ? 'dim' : row.reached ? 'bad' : 'ok' },
          { v: row.noSessions ? '—' : row.remaining ?? 0, f: `IF(B${r}<=0,"—",IF(F${r}*3>=B${r},0,INT((B${r}-1)/3)-F${r}))`, s: row.reached ? 'bad' : row.level === 'near' ? 'warn' : 'tdn' },
          { v: !SEC.crossing ? '（未選）' : row.crossing ? `${row.crossing.dateText} 第${row.crossing.period}節\n（累計第 ${row.crossing.cumulative} 節）` : '—', s: row.crossing ? 'badL' : 'tdc' },
        ]);
        r++;
      }
      conclusionRows[block.variant] = { hr, first, last: r - 1 };
      // 正式判定＝學校選定算法那一列的判定
      const officialRow = first + block.rows.findIndex((x) => x.mode === model.officialMode);
      const verdictText = v.status === 'reached' ? '已達 1/3' : v.status === 'none' ? '未達 1/3' : NO_SESSIONS;
      sum.set(r, 1, { v: `正式判定\n（${MODE_LABELS[model.officialMode]}）`, s: 'label' });
      sum.merge(r, 2, r, 4, {
        v: verdictText,
        f: `IF(I${officialRow}="${NO_SESSIONS}","${NO_SESSIONS}",IF(I${officialRow}="已達 1/3","已達 1/3","未達 1/3"))`,
        s: tone[v.tone],
      });
      sum.merge(r, 5, r, NC, { v: v.explain, s: v.tone === 'bad' ? 'badL' : v.tone === 'warn' ? 'warnL' : 'okL' });
      r += 2;
    }
    sum.merge(r, 1, r, NC, {
      v: model.hasMajor
        ? `本科有 ${model.majorCount} 節事假勾選為「重大變故」；是否排除須經學生事務相關會議通過（第25條第1項但書），兩種結果並列。`
        : '本科沒有勾選「重大變故」的事假，排除與不排除兩種結果相同。',
      s: 'note',
    });
    r += 2;
  }

  if (SEC.totals) {
    // 總節數算式
    sum.keep(r, r + model.totalsDetail.length + 2);
    sum.merge(r, 1, r, NC, { v: '全學期總修習節數算式', s: 'section' });
    r++;
    sum.row(r, ['模式', '基準\n節數', '扣除\n節數', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined], 'th');
    sum.merge(r, 4, r, 5, { v: '總修習\n節數', s: 'th' });
    sum.merge(r, 6, r, 8, { v: '扣除明細', s: 'th' });
    sum.merge(r, 9, r, NC, { v: '扣除項目設定', s: 'th' });
    r++;
    for (const t of model.totalsDetail) {
      sum.row(r, [
        { v: t.modeLabel, s: 'label' },
        byCredits ? { v: t.base, f: `${q(S.week)}!D${WT}`, s: 'tdn' } : { v: t.base, f: `COUNTA(${sessRange('C')})`, s: 'tdn' },
        { v: t.deducted, f: wkTotal(WG.deducted, t.mode), s: 'tdn' },
      ]);
      sum.merge(r, 4, r, 5, { v: t.total, f: `B${r}-C${r}${t.added ? `+COUNTIF(${sessRange(sessCol.makeup)},"補課")` : ''}`, s: 'total' });
      sum.merge(r, 6, r, 8, { v: (t.byType.map((b) => `${b.label} ${b.count} 節`).join('、') || '無') + (t.added ? `；加回週末補課 ${t.added} 節` : ''), s: 'td' });
      sum.merge(r, 9, r, NC, { v: t.rule.join('、') || '不扣除', s: 'td' });
      r++;
    }
    sum.merge(r, 1, r, NC, { v: `基準：${model.creditFormula ?? `實際課表逐節計數 ${model.slotTotals.loose} 節`}。課表逐節計數（核對用）：${MODES.map((m) => `${MODE_LABELS[m]} ${model.slotTotals[m]}`).join('、')} 節。`, s: 'note' });
    r += 2;
  }
  sum.merge(r, 1, r, NC, { v: `全部科目曠課累計（曠課＋缺，第 0～7 節）：${model.absentTotal} 節${model.absentAlert ? '（已達 42 節，依規定應進行適性輔導）' : '（未達 42 節）'}`, s: model.absentAlert ? 'badL' : 'note' });
  r++;
  if (SEC.anomalies && model.anomalies.length) {
    r++;
    sum.keep(r, r + Math.min(model.anomalies.length, 3));
    sum.merge(r, 1, r, NC, { v: `需人工核對的事項（${model.anomalies.length}）`, s: 'section' });
    r++;
    for (const a of model.anomalies) {
      sum.set(r, 1, { v: a.severityLabel, s: a.severity === 'error' ? 'bad' : 'warn' });
      sum.merge(r, 2, r, NC, { v: a.message, s: 'td' });
      r++;
    }
  }
  sum.layout({ caps: { 1: 12 } });

  // ---------------- 調課與課表 ----------------
  const mv = new Sheet(S.move);
  mv.merge(1, 1, 1, 8, { v: `調課紀錄與課表版本：${h.subject}`, s: 'title' });
  mv.merge(3, 1, 3, 8, { v: '課表版本', s: 'section' });
  mv.row(4, ['版本', '名稱', '生效期間', undefined, '本科節數（逐節）'], 'th');
  mv.merge(4, 3, 4, 4, { v: '生效期間', s: 'th' });
  let mr = 5;
  for (const v of model.versions) {
    mv.row(mr, [{ v: v.no, s: 'tdc' }, v.label]);
    mv.merge(mr, 3, mr, 4, { v: v.rangeText, s: 'tdc' });
    mv.set(mr, 5, { v: v.sessions, s: 'tdn' });
    mr++;
  }
  mr++;
  mv.merge(mr, 1, mr, 8, { v: '調課紀錄（本科與對調科目）', s: 'section' });
  mr++;
  mv.row(mr, ['編號', '調課單', '單據科目', '本科／對調', '原訂', '改訂', '狀態', '備註'], 'th');
  mv.printTitleRows = [mr, mr];   // 調課紀錄跨頁時續頁也有表頭
  mr++;
  if (!model.moves.length) { mv.merge(mr, 1, mr, 8, { v: '本科沒有調課紀錄', s: 'tdc' }); mr++; }
  for (const [i, m] of model.moves.entries()) {
    mv.row(mr, [
      { v: i + 1, s: 'tdc' }, m.sheetShort || m.id, { v: m.subjectOnSheet, s: 'tdc' }, { v: m.role, s: 'tdc' }, { v: m.from, s: 'tdc' }, { v: m.to, s: 'tdc' },
      { v: m.statusLabel, s: m.status === 'applied' ? 'ok' : m.status === 'cancelled' ? 'dim' : 'bad' }, m.note,
    ]);
    mr++;
  }
  mv.layout({ caps: { 2: 28, 8: 30 } });

  // ---------------- 行事曆依據 ----------------
  const cal = new Sheet(S.cal);
  cal.merge(1, 1, 1, 7, { v: '行事曆依據（影響本科節數者）', s: 'title' });
  const pins = model.calendar.filter((c) => c.pinned).length;
  if (pins) cal.merge(2, 1, 2, 7, { v: `其中 ${pins} 筆的「實際有上課」扣不扣由使用者指定，與類別的預設不同。`, s: 'note' });
  cal.row(3, ['日期', '類別', '名稱', '範圍', '資料來源', '信心度', MODE_LABELS.narrow], 'th');
  cal.printTitleRows = [3, 3];
  let cr = 4;
  if (!model.calendar.length) { cal.merge(cr, 1, cr, 7, { v: '本科沒有被扣除的節次', s: 'tdc' }); cr++; }
  for (const c of model.calendar) {
    cal.row(cr, [{ v: c.dateText, s: 'tdc' }, { v: c.type, s: 'tdc' }, c.label, { v: c.scope, s: 'tdc' }, c.source, { v: confidenceText(c.confidence), s: c.confidence === 'high' || c.confidence === '' ? 'tdc' : 'warn' }, { v: c.narrow ?? '', s: c.pinned ? 'warn' : 'tdc' }]);
    cr++;
  }
  cal.layout({ caps: { 1: 34, 3: 24, 5: 24, 7: 30 } });

  // ---------------- 家長異議 ----------------
  let disp = null;
  if (model.disputes.length) {
    disp = new Sheet(S.disp);
    disp.merge(1, 1, 1, 7, { v: '家長異議與處理結果', s: 'title' });
    disp.row(3, ['缺席節次', '假別', '提出日期', '異議內容', '查核與處理', '結果', '決定日期'], 'th');
    model.disputes.forEach((d, i) => {
      disp.row(4 + i, [
        { v: `${d.absence.dateText} 第${d.absence.period}節`, s: 'tdc' }, { v: d.absence.typeLabel, s: 'tdc' }, { v: d.raisedOnText, s: 'tdc' },
        d.claim, d.handling, { v: d.result, s: d.result === '更正' ? 'warn' : 'tdc' }, { v: d.decidedOnText, s: 'tdc' },
      ]);
    });
    disp.layout({ caps: { 4: 30, 5: 36 } });
  }

  // ---------------- 依據與版本 ----------------
  const bs = new Sheet(S.basis);
  const BN = 5;
  bs.merge(1, 1, 1, BN, { v: '規定依據、計算設定與資料版本', s: 'title' });
  let br = 3;
  const kv = (rows) => {
    for (const [k, v] of rows) { bs.set(br, 1, { v: k, s: 'label' }); bs.merge(br, 2, br, BN, { v, s: 'td' }); br++; }
  };
  const section = (title, n) => { bs.keep(br, br + n); bs.merge(br, 1, br, BN, { v: title, s: 'section' }); br++; };
  section('規定依據', model.regulations.length + 1);
  kv([...model.regulations.map((reg) => [reg.title, reg.text]), ['說明', model.regulationNote]]);
  br++;
  const settingRows = [
    ['判定式', '（曠課＋事假＋缺）× 3 ≥ 總修習節數，即達 1/3（全程整數運算，剛好 1/3 算達標）'],
    ['計入假別', `只有${COUNTED_LEAVE_TEXT}計入；${OTHER_LEAVE_TEXT}等列出但不計入`],
    ['計入節次', `第 ${model.settings.countedPeriods.join('、')} 節`],
    ...MODES.map((m) => [`${MODE_LABELS[m]}扣除項目`, model.settings.modeRules[m].join('、') || '不扣除']),
    ['總節數算法', model.basisText],
    ['週數規則', model.weekRuleText],
    ['接近門檻（黃燈）', `≥ ${model.settings.near.numerator}/${model.settings.near.denominator}`],
  ];
  section('計算設定', settingRows.length);
  kv(settingRows);
  br++;
  const verRows = [
    ['產生時間', h.generatedAtText],
    ['計算引擎版本', h.engineVersion],
    ['報表版本', model.reportVersion],
    ['輸入資料指紋（SHA-256）', h.fingerprint ?? '（未提供原始資料）'],
  ];
  section('資料版本', verRows.length);
  kv(verRows);
  br++;
  section('報表自我核對', 3);
  bs.merge(br, 1, br, 2, { v: '核對項目', s: 'th' });
  bs.row(br, ['應為', '報表', '結果'], 'th', 3);
  bs.printTitleRows = null;
  br++;
  for (const c of model.checks) {
    bs.merge(br, 1, br, 2, { v: c.name, s: 'td' });
    bs.row(br, [{ v: c.expected, s: 'tdn' }, { v: c.actual, s: 'tdn' }, { v: c.ok ? '一致' : '不一致', s: c.ok ? 'ok' : 'bad' }], 'td', 3);
    br++;
  }
  [24, 36, 10, 10, 10].forEach((w, i) => bs.width(i + 1, w));
  bs.layout();

  const sheets = [
    sum,
    ...(SEC.weekly ? [wk, abs] : []),
    ...(SEC.totals ? [sess, cal] : []),
    ...(SEC.moves ? [mv] : []),
    ...(SEC.disputes && disp ? [disp] : []),
    ...(SEC.regulations ? [bs] : []),
  ];
  // 選擇版：引用到未輸出工作表的公式改為只留數值（數值仍是引擎算出的結果）
  const kept = new Set(sheets.map((x) => x.name));
  const missing = Object.values(S).filter((name) => !kept.has(name));
  for (const sh of sheets) {
    for (const row of sh.cells.values()) {
      for (const cell of row.values()) {
        if (cell.f && missing.some((name) => cell.f.includes(q(name)))) delete cell.f;
      }
    }
  }
  // 同一列內引用了已移除公式的儲存格仍保留公式（例如 E＝C＋D），結果不變
  return buildXlsx(sheets, { title: `${h.title}－${h.student.name}－${h.subject}`, created: h.generatedAt });
}
