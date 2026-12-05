// 單科證據報告 → Excel（.xlsx）。教務留存用：每個數字都能在工作表之間用公式核對。
//
// 公式鏈：每節明細（逐節列出計入／扣除）→ 週次對照（COUNTIFS 加總）→ 結論（引用週次對照總計）
//        缺席明細（逐筆列出是否計入）→ 週次對照、結論（COUNTIFS）
// 每個公式儲存格同時寫入引擎算出的值；Excel 開啟時會重算，結果應完全相同。

import { Sheet, buildXlsx, colName } from './xlsx-writer.js';
import { MODES, MODE_LABELS } from '../constants.js';

const YN = (b) => (b ? '是' : '否');
const q = (name) => `'${name}'`;

export function renderXlsx(model) {
  const h = model.header;
  const SEC = model.sections;
  const S = { sum: '結論', week: '週次對照', abs: '缺席明細', sess: '每節明細', move: '調課與課表', cal: '行事曆依據', disp: '家長異議', basis: '依據與版本' };

  // ---------------- 每節明細 ----------------
  const sess = new Sheet(S.sess);
  sess.landscape = true;
  const sessCols = ['序', '週次', '日期', '星期', '節次', '任課教師', '節次來源', '課表版本', '行事曆／停課標記', '實際上課', '扣除假日', '全學期', '標記來源'];
  sess.merge(1, 1, 1, sessCols.length, { v: `每節明細：${h.subject}（本學期每一節課，含調課後實際節次）`, s: 'title' }).height(1, 26);
  sess.merge(2, 1, 2, sessCols.length, { v: '「計入」＝該節屬於該模式的總修習節數；「扣除」＝依扣除項目設定不列入。本表為週次對照「扣除」欄的來源。', s: 'note' });
  sess.row(4, sessCols, 'th');
  sess.freeze = { row: 5, col: 1 };
  sess.printTitleRows = [4, 4];
  const SR0 = 5;
  const sessRows = model.sessions;
  sessRows.forEach((x, i) => {
    const r = SR0 + i;
    sess.row(r, [
      { v: i + 1, s: 'tdn' }, { v: x.week, s: 'tdn' }, { v: x.dateText, s: 'tdc' }, { v: x.weekday, s: 'tdc' }, { v: Number(x.period) || x.period, s: 'tdn' },
      x.teacher ?? '', x.originText, x.versionLabel, x.reasons,
      ...MODES.map((m) => ({ v: x.deductedIn[m] ? '扣除' : '計入', s: x.deductedIn[m] ? 'warn' : 'tdc' })),
      x.sources,
    ]);
  });
  const SR1 = SR0 + Math.max(sessRows.length, 1) - 1;
  [5, 6, 13, 6, 5, 11, 22, 22, 18, 7, 7, 7, 18].forEach((w, i) => sess.width(i + 1, w));

  // ---------------- 缺席明細 ----------------
  const abs = new Sheet(S.abs);
  abs.landscape = true;
  const absCols = ['序', '週次', '日期', '星期', '節次', '假別', '重大變故', '實際上課計入', '扣除假日計入', '全學期計入',
    '實際上課計入(排除)', '扣除假日計入(排除)', '全學期計入(排除)', '實際上課累計', '狀態', '科目來源', '任課教師', '行事曆標記', '登錄來源', '備註', '家長異議'];
  abs.merge(1, 1, 1, absCols.length, { v: `缺席明細：${h.student.name}／${h.subject}`, s: 'title' }).height(1, 26);
  abs.merge(2, 1, 2, absCols.length, { v: '列出本科全部缺席（含病假、公假等不計入 1/3 者）。「計入」欄＝是否計入該模式的曠課＋事假；「(排除)」欄＝排除重大變故事假後。', s: 'note' });
  abs.row(4, absCols, 'th');
  abs.height(4, 33);
  abs.freeze = { row: 5, col: 4 };
  abs.printTitleRows = [4, 4];
  const AR0 = 5;
  model.absences.forEach((a, i) => {
    const r = AR0 + i;
    const counted = a.status === 'counted';
    abs.row(r, [
      { v: a.seq, s: 'tdn' }, { v: a.week ?? '', s: 'tdn' }, { v: a.dateText, s: 'tdc' }, { v: a.weekday, s: 'tdc' }, { v: Number(a.period) || a.period, s: 'tdn' },
      { v: a.typeLabel, s: counted ? 'tdc' : 'dim' }, { v: YN(a.majorEvent), s: a.majorEvent ? 'warn' : 'tdc' },
      ...MODES.map((m) => ({ v: YN(a.countsIn[m]), s: a.countsIn[m] ? 'bad' : 'dim' })),
      ...MODES.map((m) => ({ v: YN(a.countsInExcluded[m]), s: a.countsInExcluded[m] ? 'bad' : 'dim' })),
      { v: a.cumulative.narrow, f: `COUNTIF(H$${AR0}:H${r},"是")`, s: 'tdn' },
      { v: a.statusLabel + (a.crossingIn.length ? `；${a.crossingIn.map((m) => MODE_LABELS[m]).join('、')}在此節達 1/3` : ''), s: a.crossingIn.length ? 'badL' : 'td' },
      a.originText, a.teacher ?? '', a.deductionText, a.source ?? '', a.note ?? '',
      { v: a.dispute ? `${a.dispute.result}：${a.dispute.claim}` : '', s: a.dispute ? 'warnL' : 'td' },
    ]);
  });
  const AR1 = AR0 + Math.max(model.absences.length, 1) - 1;
  [5, 6, 13, 5, 5, 7, 7, 7, 7, 7, 8, 8, 8, 7, 22, 22, 11, 14, 16, 18, 28].forEach((w, i) => abs.width(i + 1, w));
  const absCol = { week: 'B', type: 'F', noExclusion: { narrow: 'H', broad: 'I', loose: 'J' }, majorExcluded: { narrow: 'K', broad: 'L', loose: 'M' } };
  const absRange = (col) => `${q(S.abs)}!$${col}$${AR0}:$${col}$${AR1}`;
  const sessCol = { week: 'B', narrow: 'J', broad: 'K', loose: 'L' };
  const sessRange = (col) => `${q(S.sess)}!$${col}$${SR0}:$${col}$${SR1}`;

  // ---------------- 週次對照 ----------------
  const wk = new Sheet(S.week);
  wk.landscape = true;
  const byCredits = model.basis === 'credits';
  wk.merge(1, 1, 1, 19, { v: `週次對照表：${h.student.name}／${h.subject}`, s: 'title' }).height(1, 26);
  wk.merge(2, 1, 2, 19, {
    v: byCredits
      ? `每週上課節數＝該週應上節數（學分 ${h.credits} 節；零星週依原始課表）－該週被扣除節數。扣除數由「每節明細」COUNTIFS 而來，計入缺課由「缺席明細」COUNTIFS 而來（不排除重大變故）。`
      : '每週上課節數＝「每節明細」中該週計入的節數。計入缺課由「缺席明細」COUNTIFS 而來（不排除重大變故）。',
    s: 'note',
  }).height(2, 30);
  wk.merge(4, 1, 5, 1, { v: '週次', s: 'th' });
  wk.merge(4, 2, 5, 2, { v: '起', s: 'th' });
  wk.merge(4, 3, 5, 3, { v: '迄', s: 'th' });
  wk.merge(4, 4, 5, 4, { v: '完整週', s: 'th' });
  wk.merge(4, 5, 5, 5, { v: '應上節數', s: 'th' });
  const groups = [['扣除節數', 6], ['上課節數', 9], ['計入缺課', 12], ['累計缺課', 15]];
  for (const [label, c] of groups) {
    wk.merge(4, c, 4, c + 2, { v: label, s: 'th' });
    MODES.forEach((m, i) => wk.set(5, c + i, { v: MODE_LABELS[m], s: 'th2' }));
  }
  wk.merge(4, 18, 5, 18, { v: '本週缺席（日期 節次 假別）', s: 'th' });
  wk.merge(4, 19, 5, 19, { v: '本週扣除（日期 節次 原因）', s: 'th' });
  wk.freeze = { row: 6, col: 2 };
  wk.printTitleRows = [4, 5];
  const WR0 = 6;
  model.weeks.forEach((w, i) => {
    const r = WR0 + i;
    const cells = [
      { v: w.week, s: 'tdn' }, { v: w.firstDayText, s: 'tdc' }, { v: w.lastDayText, s: 'tdc' }, { v: w.full ? '是' : '零星週', s: w.full ? 'tdc' : 'warn' },
      { v: w.allotted ?? '', s: 'tdn' },
    ];
    MODES.forEach((m) => cells.push({ v: w.deducted[m], f: `COUNTIFS(${sessRange(sessCol.week)},$A${r},${sessRange(sessCol[m])},"扣除")`, s: w.deducted[m] ? 'warn' : 'tdn' }));
    MODES.forEach((m, k) => cells.push(byCredits
      ? { v: w.sessions[m], f: `$E${r}-${colName(6 + k)}${r}`, s: 'tdn' }
      : { v: w.sessions[m], f: `COUNTIFS(${sessRange(sessCol.week)},$A${r},${sessRange(sessCol[m])},"計入")`, s: 'tdn' }));
    MODES.forEach((m) => cells.push({ v: w.counted[m], f: `COUNTIFS(${absRange(absCol.week)},$A${r},${absRange(absCol.noExclusion[m])},"是")`, s: w.counted[m] ? 'bad' : 'tdn' }));
    MODES.forEach((m, k) => {
      const c = colName(15 + k);
      const prevCounted = colName(12 + k);
      cells.push({ v: w.cumulativeCounted[m], f: i === 0 ? `${prevCounted}${r}` : `${c}${r - 1}+${prevCounted}${r}`, s: 'tdn' });
    });
    cells.push({ v: w.absences.map((a) => `${a.shortDate} 第${a.period}節 ${a.typeLabel}${a.countsIn.narrow || a.countsIn.loose ? '' : '（不計）'}`).join('\n'), s: 'detail' });
    cells.push({ v: w.deductions.map((d) => `${d.shortDate} 第${d.period}節 ${d.reasons}`).join('\n'), s: 'detail' });
    wk.row(r, cells);
    const lines = Math.max(w.absences.length, w.deductions.length);
    if (lines > 1) wk.height(r, 14 * lines + 4);
  });
  const WR1 = WR0 + model.weeks.length - 1;
  const WT = WR1 + 1;
  const tot = model.weekTotals;
  wk.merge(WT, 1, WT, 4, { v: '總計', s: 'total' });
  wk.set(WT, 5, byCredits ? { v: tot.allotted, f: `SUM(E${WR0}:E${WR1})`, s: 'total' } : { v: '', s: 'total' });
  MODES.forEach((m, k) => {
    wk.set(WT, 6 + k, { v: tot.deducted[m], f: `SUM(${colName(6 + k)}${WR0}:${colName(6 + k)}${WR1})`, s: 'total' });
    wk.set(WT, 9 + k, { v: tot.sessions[m], f: `SUM(${colName(9 + k)}${WR0}:${colName(9 + k)}${WR1})`, s: 'total' });
    wk.set(WT, 12 + k, { v: tot.counted[m], f: `SUM(${colName(12 + k)}${WR0}:${colName(12 + k)}${WR1})`, s: 'total' });
    wk.set(WT, 15 + k, { v: tot.counted[m], f: `${colName(15 + k)}${WR1}`, s: 'total' });
  });
  wk.set(WT, 18, { v: `計入缺課 ${model.absences.filter((a) => a.status === 'counted').length} 筆；其他假別 ${model.otherLeaveCount} 筆（不計入）`, s: 'totalL' });
  wk.set(WT, 19, { v: '', s: 'totalL' });
  [6, 12, 12, 8, 9, ...Array(12).fill(6.5), 30, 30].forEach((w, i) => wk.width(i + 1, w));
  const wkTotal = (startCol, m) => `${q(S.week)}!${colName(startCol + MODES.indexOf(m))}${WT}`;

  // ---------------- 結論 ----------------
  const sum = new Sheet(S.sum);
  const NC = 10;
  sum.merge(1, 1, 1, NC, { v: h.title, s: 'title' }).height(1, 30);
  sum.merge(2, 1, 2, NC, { v: [h.schoolName, h.termLabel, h.className].filter(Boolean).join('　'), s: 'sub' });
  const info = [
    ['學生', `${h.student.name}（學號 ${h.student.studentNo ?? ''}，座號 ${h.student.seat ?? ''}）`, '科目', `${h.subject}（${h.credits ?? '—'} 學分）`],
    ['任課教師', h.teachers.join('、'), '學期期間', h.semester.rangeText],
    ['總節數算法', model.basisText, '週數規則', model.weekRuleText],
    ['產生時間', h.generatedAtText, '資料指紋', h.fingerprintShort || '（未提供原始資料）'],
    ['報告內容', model.edition.text, undefined, undefined],
  ];
  info.forEach((row, i) => {
    const r = 4 + i;
    sum.set(r, 1, { v: row[0], s: 'label' });
    if (row[2] !== undefined) sum.merge(r, 2, r, 5, { v: row[1], s: 'td' });
    if (row[2] === undefined) { sum.merge(r, 2, r, NC, { v: row[1], s: 'td' }); sum.height(r, 30); return; }
    sum.set(r, 6, { v: row[2], s: 'label' });
    sum.merge(r, 7, r, NC, { v: row[3], s: 'td' });
    sum.height(r, 30);
  });
  let r = 4 + info.length + 1;
  const tone = { bad: 'bannerBad', ok: 'bannerOk', warn: 'bannerWarn', muted: 'bannerMuted' };
  const conclusionRows = {};
  if (SEC.conclusion) {
    for (const block of model.conclusion) {
      const v = block.verdict;
      sum.merge(r, 1, r, NC, { v: block.label, s: 'section' });
      sum.height(r, 22);
      r++;
      const hr = r;
      sum.row(r, ['模式', '總修習節數', '曠課', '事假', '曠課＋事假', '比例', '1/3 門檻（節）', '判定', '還能再缺', '達標時間點'], 'th');
      sum.height(r, 30);
      r++;
      const first = r;
      for (const row of block.rows) {
        const m = row.mode;
        const colAbs = absCol[block.variant][m];
        sum.row(r, [
          { v: row.modeLabel, s: 'label' },
          { v: row.total, f: wkTotal(9, m), s: 'tdn' },
          { v: row.absent, f: `COUNTIFS(${absRange(absCol.type)},"曠課",${absRange(colAbs)},"是")`, s: 'tdn' },
          { v: row.personal, f: `COUNTIFS(${absRange(absCol.type)},"事假",${absRange(colAbs)},"是")`, s: 'tdn' },
          { v: row.numerator, f: `C${r}+D${r}`, s: 'tdn' },
          { v: row.total > 0 ? row.numerator / row.total : 0, f: `IF(B${r}>0,E${r}/B${r},0)`, s: 'pct' },
          { v: row.threshold, f: `ROUNDUP(B${r}/3,0)`, s: 'tdn' },
          { v: row.reached ? '已達 1/3' : '未達', f: `IF(E${r}*3>=B${r},"已達 1/3","未達")`, s: row.reached ? 'bad' : 'ok' },
          { v: row.remaining ?? 0, f: `IF(E${r}*3>=B${r},0,INT((B${r}-1)/3)-E${r})`, s: row.reached ? 'bad' : row.level === 'near' ? 'warn' : 'tdn' },
          { v: !SEC.crossing ? '（未選）' : row.crossing ? `${row.crossing.dateText} 第${row.crossing.period}節（第 ${row.crossing.cumulative} 節缺課）` : '—', s: row.crossing ? 'badL' : 'tdc' },
        ]);
        r++;
      }
      conclusionRows[block.variant] = { hr, first, last: r - 1 };
      const verdictText = v.status === 'all' ? '三種都達標' : v.status === 'partial' ? '部分達標（有爭議）' : v.status === 'none' ? '都未達標' : '無上課節數';
      sum.set(r, 1, { v: '綜合判定', s: 'label' });
      sum.merge(r, 2, r, 4, {
        v: verdictText,
        f: `IF(COUNTIF(H${first}:H${r - 1},"已達 1/3")=3,"三種都達標",IF(COUNTIF(H${first}:H${r - 1},"已達 1/3")=0,"都未達標","部分達標（有爭議）"))`,
        s: tone[v.tone],
      });
      sum.merge(r, 5, r, NC, { v: v.explain, s: v.tone === 'bad' ? 'badL' : v.tone === 'warn' ? 'warnL' : 'okL' });
      sum.height(r, 26);
      r += 2;
    }
    sum.merge(r, 1, r, NC, {
      v: model.hasMajor
        ? `本科有 ${model.majorCount} 節事假勾選為「重大變故」；是否排除須經學生事務相關會議通過（第25條第1項但書），兩種結果並列。`
        : '本科沒有勾選「重大變故」的事假，排除與不排除兩種結果相同。',
      s: 'note',
    });
    sum.height(r, 30);
    r += 2;
  }

  if (SEC.totals) {
    // 總節數算式
    sum.merge(r, 1, r, NC, { v: '全學期總修習節數算式', s: 'section' });
    r++;
    sum.row(r, ['模式', '基準節數', '扣除節數', undefined, undefined, undefined, undefined, undefined, undefined, undefined], 'th');
    sum.merge(r, 4, r, 5, { v: '總修習節數', s: 'th' });
    sum.merge(r, 6, r, 8, { v: '扣除明細', s: 'th' });
    sum.merge(r, 9, r, NC, { v: '扣除項目設定', s: 'th' });
    r++;
    for (const t of model.totalsDetail) {
      sum.row(r, [
        { v: t.modeLabel, s: 'label' },
        byCredits ? { v: t.base, f: `${q(S.week)}!E${WT}`, s: 'tdn' } : { v: t.base, f: `COUNTA(${sessRange('C')})`, s: 'tdn' },
        { v: t.deducted, f: wkTotal(6, t.mode), s: 'tdn' },
      ]);
      sum.merge(r, 4, r, 5, { v: t.total, f: `B${r}-C${r}`, s: 'total' });
      sum.merge(r, 6, r, 8, { v: t.byType.map((b) => `${b.label} ${b.count} 節`).join('、') || '無', s: 'td' });
      sum.merge(r, 9, r, NC, { v: t.rule.join('、') || '不扣除', s: 'td' });
      sum.height(r, 22);
      r++;
    }
    sum.merge(r, 1, r, NC, { v: `基準：${model.creditFormula ?? `實際課表逐節計數 ${model.slotTotals.loose} 節`}。課表逐節計數（核對用）：${MODES.map((m) => `${MODE_LABELS[m]} ${model.slotTotals[m]}`).join('、')} 節。`, s: 'note' });
    sum.height(r, 30);
    r += 2;
  }
  sum.merge(r, 1, r, NC, { v: `全部科目曠課累計：${model.absentTotal} 節${model.absentAlert ? '（已達 42 節，依規定應進行適性輔導）' : '（未達 42 節）'}`, s: model.absentAlert ? 'badL' : 'note' });
  r++;
  if (SEC.anomalies && model.anomalies.length) {
    r++;
    sum.merge(r, 1, r, NC, { v: `需人工核對的事項（${model.anomalies.length}）`, s: 'section' });
    r++;
    for (const a of model.anomalies) {
      sum.set(r, 1, { v: a.severityLabel, s: a.severity === 'error' ? 'bad' : 'warn' });
      sum.merge(r, 2, r, NC, { v: a.message, s: 'td' });
      r++;
    }
  }
  [11, 10, 7, 7, 10, 8, 10, 10, 9, 26].forEach((w, i) => sum.width(i + 1, w));

  // ---------------- 調課與課表 ----------------
  const mv = new Sheet(S.move);
  mv.landscape = true;
  mv.merge(1, 1, 1, 8, { v: `調課紀錄與課表版本：${h.subject}`, s: 'title' }).height(1, 26);
  mv.merge(3, 1, 3, 8, { v: '課表版本', s: 'section' });
  mv.row(4, ['版本', '名稱', '生效期間', undefined, '本科節數（逐節）'], 'th');
  mv.merge(4, 3, 4, 4, { v: '生效期間', s: 'th' });
  let mr = 5;
  for (const v of model.versions) {
    mv.row(mr, [{ v: v.id, s: 'tdc' }, v.label]);
    mv.merge(mr, 3, mr, 4, { v: v.rangeText, s: 'tdc' });
    mv.set(mr, 5, { v: v.sessions, s: 'tdn' });
    mr++;
  }
  mr++;
  mv.merge(mr, 1, mr, 8, { v: '調課紀錄（本科與對調科目）', s: 'section' });
  mr++;
  mv.row(mr, ['編號', '調課單', '單據科目', '本科／對調', '原訂', '改訂', '狀態', '備註'], 'th');
  mr++;
  if (!model.moves.length) { mv.merge(mr, 1, mr, 8, { v: '本科沒有調課紀錄', s: 'tdc' }); mr++; }
  for (const m of model.moves) {
    mv.row(mr, [
      { v: m.id, s: 'tdc' }, m.sheetId, { v: m.subjectOnSheet, s: 'tdc' }, { v: m.role, s: 'tdc' }, { v: m.from, s: 'tdc' }, { v: m.to, s: 'tdc' },
      { v: m.statusLabel, s: m.status === 'applied' ? 'ok' : m.status === 'cancelled' ? 'dim' : 'bad' }, m.note,
    ]);
    mr++;
  }
  [8, 14, 9, 10, 22, 22, 18, 24].forEach((w, i) => mv.width(i + 1, w));

  // ---------------- 行事曆依據 ----------------
  const cal = new Sheet(S.cal);
  cal.merge(1, 1, 1, 6, { v: '行事曆依據（影響本科節數者）', s: 'title' }).height(1, 26);
  cal.row(3, ['日期', '類別', '名稱', '範圍', '資料來源', '信心度'], 'th');
  let cr = 4;
  if (!model.calendar.length) { cal.merge(cr, 1, cr, 6, { v: '本科沒有被扣除的節次', s: 'tdc' }); cr++; }
  for (const c of model.calendar) {
    cal.row(cr, [{ v: c.dateText, s: 'tdc' }, { v: c.type, s: 'tdc' }, c.label, { v: c.scope, s: 'tdc' }, c.source, { v: c.confidence, s: c.confidence === 'high' || c.confidence === '' ? 'tdc' : 'warn' }]);
    cr++;
  }
  [30, 10, 18, 12, 20, 8].forEach((w, i) => cal.width(i + 1, w));

  // ---------------- 家長異議 ----------------
  let disp = null;
  if (model.disputes.length) {
    disp = new Sheet(S.disp);
    disp.landscape = true;
    disp.merge(1, 1, 1, 7, { v: '家長異議與處理結果', s: 'title' }).height(1, 26);
    disp.row(3, ['缺席節次', '假別', '提出日期', '異議內容', '查核與處理', '結果', '決定日期'], 'th');
    model.disputes.forEach((d, i) => {
      disp.row(4 + i, [
        { v: `${d.absence.dateText} 第${d.absence.period}節`, s: 'tdc' }, { v: d.absence.typeLabel, s: 'tdc' }, { v: d.raisedOnText, s: 'tdc' },
        d.claim, d.handling, { v: d.result, s: d.result === '更正' ? 'warn' : 'tdc' }, { v: d.decidedOnText, s: 'tdc' },
      ]);
      disp.height(4 + i, 48);
    });
    [18, 7, 13, 34, 40, 7, 13].forEach((w, i) => disp.width(i + 1, w));
  }

  // ---------------- 依據與版本 ----------------
  const bs = new Sheet(S.basis);
  bs.merge(1, 1, 1, 4, { v: '規定依據、計算設定與資料版本', s: 'title' }).height(1, 26);
  let br = 3;
  bs.merge(br, 1, br, 4, { v: '規定依據', s: 'section' }); br++;
  for (const reg of model.regulations) {
    bs.set(br, 1, { v: reg.title, s: 'label' });
    bs.merge(br, 2, br, 4, { v: reg.text, s: 'td' });
    bs.height(br, 48);
    br++;
  }
  bs.set(br, 1, { v: '說明', s: 'label' });
  bs.merge(br, 2, br, 4, { v: model.regulationNote, s: 'td' });
  bs.height(br, 34);
  br++;
  br++;
  bs.merge(br, 1, br, 4, { v: '計算設定', s: 'section' }); br++;
  const settingRows = [
    ['判定式', '（曠課＋事假）× 3 ≥ 總修習節數，即達 1/3（全程整數運算，剛好 1/3 算達標）'],
    ['計入假別', '只有曠課、事假計入；病假、公假、喜喪假、生理假等列出但不計入'],
    ['計入節次', `第 ${model.settings.countedPeriods.join('、')} 節`],
    ...MODES.map((m) => [`${MODE_LABELS[m]}扣除項目`, model.settings.modeRules[m].join('、') || '不扣除']),
    ['總節數算法', model.basisText],
    ['週數規則', model.weekRuleText],
    ['接近門檻（黃燈）', `≥ ${model.settings.near.numerator}/${model.settings.near.denominator}`],
  ];
  for (const [k, v] of settingRows) { bs.set(br, 1, { v: k, s: 'label' }); bs.merge(br, 2, br, 4, { v, s: 'td' }); br++; }
  br++;
  bs.merge(br, 1, br, 4, { v: '資料版本', s: 'section' }); br++;
  const verRows = [
    ['產生時間', h.generatedAtText],
    ['計算引擎版本', h.engineVersion],
    ['報表版本', model.reportVersion],
    ['輸入資料指紋（SHA-256）', h.fingerprint ?? '（未提供原始資料）'],
  ];
  for (const [k, v] of verRows) { bs.set(br, 1, { v: k, s: 'label' }); bs.merge(br, 2, br, 4, { v, s: 'td' }); br++; }
  br++;
  bs.merge(br, 1, br, 4, { v: '報表自我核對', s: 'section' }); br++;
  bs.row(br, ['核對項目', '應為', '報表', '結果'], 'th'); br++;
  for (const c of model.checks) {
    bs.row(br, [c.name, { v: c.expected, s: 'tdn' }, { v: c.actual, s: 'tdn' }, { v: c.ok ? '一致' : '不一致', s: c.ok ? 'ok' : 'bad' }]);
    br++;
  }
  [26, 30, 30, 30].forEach((w, i) => bs.width(i + 1, w));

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
