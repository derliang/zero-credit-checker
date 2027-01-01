// 單科缺課明細表 → Excel（.xlsx）。教務留存用：每個數字都能在工作表之間用公式核對。
//
// 公式鏈：每節明細（逐節列出計入／扣除）→ 週次對照（COUNTIFS 加總）→ 結論（引用週次對照總計）
//        缺課明細（逐筆列出是否計入）→ 週次對照、結論（COUNTIFS）
// 每個公式儲存格同時寫入引擎算出的值；Excel 開啟時會重算，結果應完全相同。

import { Sheet, buildXlsx, colName, quoteSheet } from './xlsx-writer.js';
import { MODE_LABELS } from '../constants.js';
import { LAST_ONE, MOVED_OUT_LABEL, periodsText, shiftedText } from '../wording.js';
import { COUNTED_LEAVE_TEXT, OTHER_LEAVE_TEXT, confidenceText } from './model.js';
import { picker } from './items.js';
import { decisionSheet } from './decision-section.js';
import { basisSheets } from './basis-section.js';

const q = quoteSheet;
const NO_SESSIONS = '無上課節數';

export function renderXlsx(model) {
  const h = model.header;
  const mode = model.mode;                 // 整份報告只有這一種算法
  const name = MODE_LABELS[mode];
  const SEC = model.sections;
  const has = picker(model.omit);
  const S = { sum: '結論', week: '週次對照', abs: '缺課明細', sess: '每節明細', move: '調課與課表', cal: '行事曆依據', disp: '家長異議', basis: '依據與版本' };

  // ---------------- 每節明細 ----------------
  const sess = new Sheet(S.sess);
  const sessCols = ['序', '週次', '日期', '節次', '任課教師', '節次來源', '課表版本', '行事曆／停課標記', name, '標記來源', '週末補課'];
  sess.merge(1, 1, 1, sessCols.length, { v: `每節明細：${h.subject}（本學期每一節課，含調課後實際節次）`, s: 'title' });
  sess.merge(2, 1, 2, sessCols.length, { v: '「上課」＝該節屬於應出席節數；「不上課」＝依設定的不上課類別，不算進應出席節數。「週末補課」＝這節原本排在週六、週日（補課），基準節數沒有包含，有不上課的節次時要加回。本表為週次對照「不上課」「補課」的來源。', s: 'note' });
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
      { v: x.deductedIn[mode] ? '不上課' : '上課', s: x.deductedIn[mode] ? 'warn' : 'tdc' },
      x.sources,
      x.makeup ? { v: '補課', s: 'warn' } : '',
    ]);
    // 換週畫粗線；週次每格都寫（COUNTIFS 與排序要用，不能合併儲存格）
    if (i && x.week !== sessRows[i - 1].week) sess.weekRule(r, sessCols.length);
  });
  const SR1 = SR0 + Math.max(sessRows.length, 1) - 1;
  sess.layout({ caps: { 5: 12, 6: 24, 7: 18, 8: 20, 10: 20 } });

  // ---------------- 缺課明細 ----------------
  const abs = new Sheet(S.abs);
  const AN = 10;
  abs.merge(1, 1, 1, AN, { v: `缺課明細：${h.student.name}／${h.subject}`, s: 'title' });
  abs.merge(2, 1, 2, AN, {
    v: `本表依「${name}」。` + '列出本科全部缺課（含病假、公假等不計入 1/3 者）。「計入」＝這節缺課算進 1/3（只有曠課、事假、缺，且該節在應出席節數內）；「不計」的原因寫在說明欄。'
      + '「排除後」一欄是排除「重大變故」事假後的結果，須經學生事務相關會議通過才採用。',
    s: 'note',
  });
  ['序', '週次', '日期', '節次', '假別', '重大\n變故'].forEach((t, i) => abs.merge(4, i + 1, 5, i + 1, { v: t, s: 'th' }));
  abs.merge(4, 7, 5, 7, { v: '是否計入 1/3\n（不排除重大變故）', s: 'th' });
  abs.merge(4, 8, 5, 8, { v: '是否計入 1/3\n（排除後）', s: 'th' });
  abs.merge(4, 9, 5, 9, { v: '累計計入', s: 'th' });
  abs.merge(4, 10, 5, 10, { v: '說明（不計原因、調課、達標點、異議、備註）', s: 'th' });
  abs.freeze = { row: 6, col: 4 };
  abs.printTitleRows = [4, 5];
  const AR0 = 6;
  const IN = (b) => (b ? { v: '計入', s: 'mark' } : { v: '不計', s: 'dim' });
  if (!model.absences.length) abs.merge(AR0, 1, AR0, AN, { v: '本科沒有缺課紀錄', s: 'tdc' });
  model.absences.forEach((a, i) => {
    const r = AR0 + i;
    const counted = a.status === 'counted';
    abs.row(r, [
      { v: a.seq, s: 'tdn' }, { v: a.week ?? '', s: 'tdn' }, { v: a.dateText, s: 'tdc' }, { v: Number(a.period) || a.period, s: 'tdn' },
      { v: a.typeLabel, s: counted ? 'tdc' : 'dim' }, { v: a.majorEvent ? '是' : '', s: a.majorEvent ? 'warn' : 'tdc' },
      IN(a.countsIn[mode]),
      IN(a.countsInExcluded[mode]),
      { v: a.cumulative[mode], f: `COUNTIF(G$${AR0}:G${r},"計入")`, s: 'tdn' },
      { v: a.explainText, s: a.crossingIn.length ? 'badL' : a.dispute ? 'warnL' : 'td' },
    ]);
    if (i && a.week !== model.absences[i - 1].week) abs.weekRule(r, AN);
  });
  const AR1 = AR0 + Math.max(model.absences.length, 1) - 1;
  abs.layout({ caps: { 10: 44 } });
  const absCol = { week: 'B', type: 'E', noExclusion: 'G', majorExcluded: 'H' };
  const absRange = (col) => `${q(S.abs)}!$${col}$${AR0}:$${col}$${AR1}`;
  const sessCol = { week: 'B', mode: 'I', makeup: 'K' };
  const added = model.totalsDetail[0]?.added ?? 0;
  const sessRange = (col) => `${q(S.sess)}!$${col}$${SR0}:$${col}$${SR1}`;

  // ---------------- 週次對照 ----------------
  const wk = new Sheet(S.week);
  const byCredits = model.basis === 'credits';
  // 有調到不計節次時多一欄「調課增減」，公式才對得到應出席節數
  const hasMoves = byCredits && !!model.weekTotals.movedOut;
  const ticked = model.totalsDetail[0]?.rule ?? [];
  const wkCols = ['week', 'range', 'type', 'allotted', ...(hasMoves ? ['moved'] : []), 'deducted', 'sessions', 'counted', 'cumulative', 'detail']
    .filter((key) => !['range', 'type', 'allotted', 'sessions', 'counted', 'cumulative'].includes(key) || has(`week.${key === 'type' ? 'range' : key}`));
  const at = (key) => wkCols.indexOf(key) + 1;   // 0＝沒有這一欄
  const WN = wkCols.length;
  wk.merge(1, 1, 1, WN, { v: `週次對照表：${h.student.name}／${h.subject}`, s: 'title' });
  wk.merge(2, 1, 2, WN, {
    v: byCredits
      ? `每週上課節數＝該週表定節數（學分 ${h.credits} 節；${model.weekRule === 'partialActual' ? '零星週、換課表週依原始課表' : '零星週也算整週'}）${hasMoves ? '＋該週調課增減（調到不計節次記負）' : ''}－該週不上課節數${ticked.length ? `（${ticked.join('、')}）` : '（沒有勾選不上課的類別）'}＋該週週末補課節數（只加在有扣除項目的算法）。最右欄「缺」＝缺席、「扣」＝被扣除的節次。扣除數由「每節明細」COUNTIFS 而來，計入缺課由「缺課明細」COUNTIFS 而來（不排除重大變故）。`
      : '每週上課節數＝「每節明細」中該週計入的節數。計入缺課由「缺課明細」COUNTIFS 而來（不排除重大變故）。',
    s: 'note',
  });
  const wkHead = { week: '週次', range: '日期', type: '週型', allotted: '原定\n節數', moved: '調課增減', deducted: '不上課節數', sessions: '上課節數', counted: '缺課節數', cumulative: '累計缺課節數', detail: '本週缺席與不上課' };
  wkCols.forEach((key, i) => wk.merge(4, i + 1, 5, i + 1, { v: wkHead[key], s: 'th' }));
  wk.freeze = { row: 6, col: 2 };
  wk.printTitleRows = [4, 5];
  const WR0 = 6;
  const L = colName;
  model.weeks.forEach((w, i) => {
    const r = WR0 + i;
    const c = at('cumulative') ? L(at('cumulative')) : '';
    const cnt = at('counted') ? L(at('counted')) : '';
    const shift = w.shifted?.[mode] ?? 0;   // 和不在校週之間的跨週調課
    const away = `${shift ? `${shift > 0 ? '+' : ''}${shift}` : ''}${w.notEnrolled[mode] ? `-${w.notEnrolled[mode]}` : ''}`;   // 轉入前、休學期間
    const sessionsF = () => (!byCredits ? `COUNTIFS(${sessRange(sessCol.week)},$A${r},${sessRange(sessCol.mode)},"計入")${away}`
      : at('allotted') ? `$${L(at('allotted'))}${r}${hasMoves ? `+${L(at('moved'))}${r}` : ''}-${L(at('deducted'))}${r}${added ? `+COUNTIFS(${sessRange(sessCol.week)},$A${r},${sessRange(sessCol.makeup)},"補課")` : ''}${away}` : undefined);
    const cells = {
      week: { v: w.week, s: 'tdn' },
      range: { v: w.rangeText, s: 'tdc' },
      type: { v: w.switched ? '換課表週' : w.full ? '完整週' : '零星週', s: w.full && !w.switched ? 'tdc' : 'warn' },
      allotted: { v: w.allotted ?? '', s: 'tdn' },
      moved: { v: -w.movedOut, s: w.movedOut ? 'warn' : 'tdn' },
      deducted: { v: w.deducted[mode], f: `COUNTIFS(${sessRange(sessCol.week)},$A${r},${sessRange(sessCol.mode)},"不上課")`, s: w.deducted[mode] ? 'warn' : 'tdn' },
      sessions: { v: w.sessions[mode], f: sessionsF(), s: 'tdn' },
      counted: { v: w.counted[mode], f: `COUNTIFS(${absRange(absCol.week)},$A${r},${absRange(absCol.noExclusion)},"計入")`, s: w.counted[mode] ? 'bad' : 'tdn' },
      // 沒有「計入缺課」欄就不能逐週累加，直接寫數值
      cumulative: { v: w.cumulativeCounted[mode], f: !cnt ? undefined : i === 0 ? `${cnt}${r}` : `${c}${r - 1}+${cnt}${r}`, s: 'tdn' },
      detail: {
        v: [
          ...w.absences.map((a) => `缺 ${a.shortDate} 第${a.period}節 ${a.planned ? '預排' : ''}${a.typeLabel}${a.countsIn[mode] ? '' : `（不計${a.tallyNote ? `；${a.tallyNote}` : ''}）`}`),
          ...w.deductions.map((d) => `不上課 ${d.shortDate} 第${d.period}節 ${d.reasons}`),
          ...w.movedNotes,
          ...(w.shifted?.[mode] ? [shiftedText(w.shifted[mode])] : []),
          ...(w.notEnrolled[mode] ? [`轉入前／休學期間 ${w.notEnrolled[mode]} 節不算`] : []),
        ].join('\n'),
        s: 'detail',
      },
    };
    wk.row(r, wkCols.map((key) => cells[key]));
  });
  const WR1 = WR0 + model.weeks.length - 1;
  const WT = WR1 + 1;
  const tot = model.weekTotals;
  const lead = wkCols.filter((key) => ['week', 'range', 'type'].includes(key)).length;
  if (lead > 1) wk.merge(WT, 1, WT, lead, { v: '總計', s: 'total' });
  else wk.set(WT, 1, { v: '總計', s: 'total' });
  if (at('allotted')) wk.set(WT, at('allotted'), byCredits ? { v: tot.allotted, f: `SUM(${L(at('allotted'))}${WR0}:${L(at('allotted'))}${WR1})`, s: 'total' } : { v: '', s: 'total' });
  const sumOf = (key, v) => ({ v, f: `SUM(${L(at(key))}${WR0}:${L(at(key))}${WR1})`, s: 'total' });
  if (hasMoves) wk.set(WT, at('moved'), sumOf('moved', -tot.movedOut));
  wk.set(WT, at('deducted'), sumOf('deducted', tot.deducted[mode]));
  if (at('sessions')) wk.set(WT, at('sessions'), sumOf('sessions', tot.sessions[mode]));
  if (at('counted')) wk.set(WT, at('counted'), sumOf('counted', tot.counted[mode]));
  if (at('cumulative')) wk.set(WT, at('cumulative'), { v: tot.counted[mode], f: `${L(at('cumulative'))}${WR1}`, s: 'total' });
  wk.set(WT, WN, { v: `計入缺課 ${model.absences.filter((a) => a.status === 'counted').length} 筆\n其他假別 ${model.otherLeaveCount} 筆（不計入）`, s: 'totalL' });
  wk.layout({ caps: { [WN]: 30 } });
  const wkTotal = (key) => (at(key) ? `${q(S.week)}!${L(at(key))}${WT}` : null);

  // ---------------- 結論 ----------------
  const sum = new Sheet(S.sum);
  const NC = 11;
  sum.merge(1, 1, 1, NC, { v: h.title, s: 'title' });
  sum.merge(2, 1, 2, NC, { v: [h.schoolName, h.termLabel, h.className].filter(Boolean).join('　'), s: 'sub' });
  const info = [
    ['學生', `${h.student.name}（${has('info.studentNo') ? `學號 ${h.student.studentNo ?? ''}，` : ''}座號 ${h.student.seat ?? ''}）`],
    ['科目', `${h.subject}（${h.credits ?? '—'} 學分）${h.creditsSource === 'opening' ? '（依開學版課表）' : ''}${has('info.teachers') ? `　任課教師：${h.teachers.join('、')}` : ''}`],
    ...(has('info.semester') ? [['學期期間', h.semester.rangeText]] : []),
    ['應出席節數算法', model.basisText],
    ['週數規則', model.weekRuleText],
    ...(h.dataDates && has('info.dataDates') ? [['資料更新', h.dataDates]] : []),
    ...(h.note ? [['備註', h.note]] : []),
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
  // 結論表的欄：取消的不印；公式引用到的欄不在就只留數值。最後一欄併到表格右緣
  const resCols = ['mode', 'total', 'absent', 'personal', 'missing', 'numerator', 'percent', 'threshold', 'verdict', 'gap', 'crossing']
    .filter((key) => key === 'mode' || key === 'crossing' || has(`result.${key}`));
  const col = (key) => (resCols.includes(key) ? colName(resCols.indexOf(key) + 1) : null);
  const resRow = (r, cells) => {
    sum.row(r, resCols.map((key) => cells[key]));
    if (resCols.length < NC) sum.merge(r, resCols.length, r, NC);
  };
  if (SEC.conclusion) {
    for (const block of model.conclusion) {
      const v = block.verdict;
      sum.keep(r, r + block.rows.length + 2);
      sum.merge(r, 1, r, NC, { v: block.label, s: 'section' });
      r++;
      const hr = r;
      const th = (v) => ({ v, s: 'th' });
      resRow(r, { mode: th('算法'), total: th('應出席\n節數'), absent: th('曠課'), personal: th('事假'), missing: th('缺'), numerator: th('缺課\n節數'), percent: th('缺課\n比例'), threshold: th('1/3 門檻\n（節）'), verdict: th('判定'), gap: th('還差幾節\n達 0 學分'), crossing: th('達標時間點') });
      r++;
      const first = r;
      for (const row of block.rows) {
        const colAbs = absCol[block.variant];
        const [B, C, D, E, F] = ['total', 'absent', 'personal', 'missing', 'numerator'].map((key) => (col(key) ? `${col(key)}${r}` : null));
        const ratio = B && F;   // 判定類公式要應出席節數和合計兩欄都在
        const sessionsF = wkTotal('sessions');
        resRow(r, {
          mode: { v: row.modeLabel, s: 'label' },
          total: { v: row.total, f: sessionsF ?? undefined, s: 'tdn' },
          absent: { v: row.absent, f: `COUNTIFS(${absRange(absCol.type)},"曠課",${absRange(colAbs)},"計入")`, s: 'tdn' },
          personal: { v: row.personal, f: `COUNTIFS(${absRange(absCol.type)},"事假",${absRange(colAbs)},"計入")`, s: 'tdn' },
          missing: { v: row.missing, f: `COUNTIFS(${absRange(absCol.type)},"缺",${absRange(colAbs)},"計入")`, s: 'tdn' },
          numerator: { v: row.numerator, f: C && D && E ? `${C}+${D}+${E}` : undefined, s: 'tdn' },
          percent: { v: row.total > 0 ? row.numerator / row.total : 0, f: ratio ? `IF(${B}>0,${F}/${B},0)` : undefined, s: 'pct' },
          threshold: { v: row.threshold, f: B ? `ROUNDUP(${B}/3,0)` : undefined, s: 'tdn' },
          // 應出席節數為 0：引擎判定「無上課節數」（不算達標），公式也要先判斷，否則 0×3≥0 會變成已達
          verdict: { v: row.noSessions ? NO_SESSIONS : row.reached ? '已達 1/3' : '未達', f: ratio ? `IF(${B}<=0,"${NO_SESSIONS}",IF(${F}*3>=${B},"已達 1/3","未達"))` : undefined, s: row.noSessions ? 'dim' : row.reached ? 'bad' : 'ok' },
          gap: { v: row.noSessions ? '—' : row.reached ? '已達' : row.remaining === 0 ? LAST_ONE : (row.remaining ?? 0) + 1, f: ratio ? `IF(${B}<=0,"—",IF(${F}*3>=${B},"已達",IF(INT((${B}-1)/3)-${F}=0,"${LAST_ONE}",INT((${B}-1)/3)-${F}+1)))` : undefined, s: row.reached ? 'bad' : row.level === 'near' ? 'warn' : 'tdn' },
          crossing: { v: !SEC.crossing ? '（未選）' : row.crossing ? `${row.crossing.dateText} 第${row.crossing.period}節\n（累計第 ${row.crossing.cumulative} 節）` : '—', s: row.crossing ? 'badL' : 'tdc' },
        });
        r++;
      }
      conclusionRows[block.variant] = { hr, first, last: r - 1 };
      const officialRow = first;
      const verdictText = v.status === 'reached' ? '已達 1/3' : v.status === 'none' ? '未達 1/3' : NO_SESSIONS;
      sum.set(r, 1, { v: `${model.trial ? '參考試算' : '正式判定'}\n（${name}）`, s: 'label' });
      sum.merge(r, 2, r, 4, {
        v: verdictText,
        f: col('verdict') ? `IF(${col('verdict')}${officialRow}="${NO_SESSIONS}","${NO_SESSIONS}",IF(${col('verdict')}${officialRow}="已達 1/3","已達 1/3","未達 1/3"))` : undefined,
        s: tone[v.tone],
      });
      sum.merge(r, 5, r, NC, { v: v.explain, s: v.tone === 'bad' ? 'badL' : v.tone === 'warn' ? 'warnL' : 'okL' });
      r += 2;
    }
    sum.merge(r, 1, r, NC, {
      v: model.hasMajor
        ? `本科有 ${model.majorCount} 節事假勾選為「重大變故」；是否排除須經學生事務相關會議通過（第25條第1項但書），排除與不排除兩種結果都列出。`
        : '本科沒有勾選「重大變故」的事假，排除與不排除兩種結果相同。',
      s: 'note',
    });
    r += 2;
  }

  if (SEC.totals) {
    // 應出席節數算式
    sum.keep(r, r + model.totalsDetail.length + 2);
    sum.merge(r, 1, r, NC, { v: '全學期應出席節數算式', s: 'section' });
    r++;
    sum.row(r, ['算法', '基準\n節數', '不上課\n節數', undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined], 'th');
    sum.merge(r, 4, r, 5, { v: '應出席\n節數', s: 'th' });
    sum.merge(r, 6, r, 8, { v: '不上課明細', s: 'th' });
    sum.merge(r, 9, r, NC, { v: '不上課的類別', s: 'th' });
    r++;
    for (const t of model.totalsDetail) {
      sum.row(r, [
        { v: t.modeLabel, s: 'label' },
        byCredits ? { v: t.base, f: wkTotal('allotted') ?? undefined, s: 'tdn' } : { v: t.base, f: `COUNTA(${sessRange('C')})`, s: 'tdn' },
        { v: t.deducted, f: wkTotal('deducted'), s: 'tdn' },
      ]);
      sum.merge(r, 4, r, 5, { v: t.total, f: `B${r}${hasMoves ? `+${wkTotal('moved')}` : ''}-C${r}${t.added ? `+COUNTIF(${sessRange(sessCol.makeup)},"補課")` : ''}${t.removed ? `-${t.removed}` : ''}`, s: 'total' });
      sum.merge(r, 6, r, 8, { v: (t.byType.map((b) => `${b.label} ${b.count} 節`).join('、') || '無') + (t.movedOut ? `；${MOVED_OUT_LABEL} ${t.movedOut} 節` : '') + (t.added ? `；加回週末補課 ${t.added} 節` : '') + (t.removed ? `；扣掉不在校期間 ${t.removed} 節` : ''), s: 'td' });
      sum.merge(r, 9, r, NC, { v: t.rule.join('、') || '每節都照常上課', s: 'td' });
      r++;
    }
    sum.merge(r, 1, r, NC, { v: `基準：${model.creditFormula ?? `實際課表逐節計數 ${model.slotTotals.loose} 節`}。課表逐節計數（核對用）：「${name}」${model.slotTotals[mode]} 節。`, s: 'note' });
    for (const t of model.movedNotes) sum.merge(++r, 1, r, NC, { v: t, s: 'note' });
    r += 2;
  }
  sum.merge(r, 1, r, NC, { v: `全部科目事曠累計（事假＋曠課＋缺，${periodsText(model.settings.countedPeriods)}）：${model.leaveAbsentTotal} 節，其中曠課（含缺）${model.absentTotal} 節（${model.absentAlertText}）`, s: model.absentAlert ? 'badL' : 'note' });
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
  if (pins) cal.merge(2, 1, 2, 7, { v: `其中 ${pins} 筆上不上課由使用者指定，與類別的預設不同。`, s: 'note' });
  cal.row(3, ['日期', '類別', '名稱', '範圍', '資料來源', '信心度', name], 'th');
  cal.printTitleRows = [3, 3];
  let cr = 4;
  if (!model.calendar.length) { cal.merge(cr, 1, cr, 7, { v: '本科沒有不上課的節次', s: 'tdc' }); cr++; }
  for (const c of model.calendar) {
    cal.row(cr, [{ v: c.dateText, s: 'tdc' }, { v: c.type, s: 'tdc' }, c.label, { v: c.scope, s: 'tdc' }, c.source, { v: confidenceText(c.confidence), s: c.confidence === 'high' || c.confidence === '' ? 'tdc' : 'warn' }, { v: c.effect ?? '', s: c.pinned ? 'warn' : 'tdc' }]);
    cr++;
  }
  cal.layout({ caps: { 1: 34, 3: 24, 5: 24, 7: 30 } });

  // ---------------- 家長異議 ----------------
  let disp = null;
  if (model.disputes.length) {
    disp = new Sheet(S.disp);
    disp.merge(1, 1, 1, 7, { v: '家長異議與處理結果', s: 'title' });
    disp.row(3, ['缺課節次', '假別', '提出日期', '異議內容', '查核與處理', '結果', '決定日期'], 'th');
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
    ['判定式', '缺課節數（曠課＋事假＋缺）÷ 應出席節數，達三分之一即達標（用整數比算，剛好三分之一算達標）'],
    ['計入假別', `只有${COUNTED_LEAVE_TEXT}計入；${OTHER_LEAVE_TEXT}等列出但不計入`],
    ['計入節次', `第 ${model.settings.countedPeriods.join('、')} 節`],
    ['本報告的算法', model.trial ? `${name}（參考試算，非正式判定）` : name],
    [`「${name}」不上課的類別`, model.settings.modeRules[mode].join('、') || '每節都照常上課'],
    ['應出席節數算法', model.basisText],
    ['週數規則', model.weekRuleText],
    ['預警門檻', `≥ ${model.settings.near.numerator}/${model.settings.near.denominator}（提醒 ≥ ${model.settings.near.numerator}/${model.settings.near.denominator + 1}）`],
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
    ...(model.decisionList.length || model.schoolDecision ? [decisionSheet(model.decisionList)] : []),
    ...basisSheets(model.appendix),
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
