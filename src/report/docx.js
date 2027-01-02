// 單科缺課明細表 → Word（.docx）。給家長與會議使用：A4 直式、可直接列印。

import { buildDocx, para, table, run, docHead, pageFooter } from './docx-writer.js';
import { SZ, PAGE, fitWidths } from './theme.js';
import { MODE_LABELS } from '../constants.js';
import { GAP_HEAD, gapCell, periodsText, shiftedText, thirdText } from '../wording.js';
import { INK, MUTE, HEAD, ZEBRA, STATUS } from './palette.js';
import { COUNTED_LEAVE_TEXT, TRIAL_TEXT, confidenceText } from './model.js';
import { picker } from './items.js';
import { comparisonDocx, decisionListDocx } from './decision-section.js';
import { basisDocx } from './basis-section.js';

const W = PAGE.width;
const C = {
  navy: INK, ink: INK, mute: MUTE, head: HEAD, zebra: ZEBRA, blue: ZEBRA,
  red: STATUS.reached.text, redBg: STATUS.reached.bg, green: STATUS.ok.text, greenBg: STATUS.ok.bg, amber: STATUS.near.text, amberBg: STATUS.near.bg,
};
const TONE = { bad: [C.red, C.redBg], ok: [C.green, C.greenBg], warn: [C.amber, C.amberBg], muted: [C.mute, C.head] };

const th = (content, extra = {}) => ({ content, fill: C.head, color: C.ink, b: true, align: 'center', sz: SZ.dense, ...extra });
const th2 = (content, extra = {}) => ({ content, fill: C.blue, color: C.navy, b: true, align: 'center', sz: SZ.dense, ...extra });
const td = (content, extra = {}) => ({ content: content ?? '', sz: SZ.dense, ...extra });
const tc = (content, extra = {}) => td(content, { align: 'center', ...extra });

function heading(text, num) {
  return para([{ text: num ? `${num}　` : '', color: C.navy }, text], { style: 'Heading1' });
}
function sub(text) { return para(text, { style: 'Heading2' }); }
function note(text, extra = {}) { return para({ text, color: C.mute, sz: SZ.note }, { after: 60, ...extra }); }

/** 讓一塊內容和下一段同頁：段落加 keepNext；表格只加在最後一列（整張表加會把整段推到下一頁） */
function keepWithNext(xml) {
  const from = xml.startsWith('<w:tbl>') ? xml.lastIndexOf('<w:tr>') : 0;
  const tail = xml.slice(from).replace(/<w:p>(?:<w:pPr>(<w:pStyle [^>]*\/>)?(<w:keepNext\/>)?)?/g, (_, style) => `<w:p><w:pPr>${style ?? ''}<w:keepNext/>${_.includes('<w:pPr>') ? '' : '</w:pPr>'}`);
  return xml.slice(0, from) + tail;
}

export function renderDocx(model) {
  const h = model.header;
  const mode = model.mode;                 // 整份報告只有這一種算法
  const name = MODE_LABELS[mode];
  const body = [];
  const has = picker(model.omit);
  const subjTitle = `${h.subject}`;

  // ---------- 標題 ----------
  body.push(docHead({ org: [h.schoolName, h.termLabel].filter(Boolean).join('　'), title: h.title, who: `${h.className}　${h.student.seat ?? ''} 號　${h.student.name}　　科目：${subjTitle}` }));

  // 基本資料
  const lab = (t) => td(t, { fill: C.head, b: true, color: C.navy });
  const pairRows = (...cells) => {
    const list = cells.filter(Boolean);
    if (!list.length) return [];
    return list.length === 2 ? [[lab(list[0][0]), td(list[0][1]), lab(list[1][0]), td(list[1][1])]] : [[lab(list[0][0]), td(list[0][1], { span: 3 })]];
  };
  body.push(table([
    ...pairRows(['學生', `${h.student.name}`], has('info.studentNo') ? ['學號／座號', `${h.student.studentNo ?? ''}／${h.student.seat ?? ''}`] : null),
    ...pairRows(['科目', `${h.subject}（${h.credits ?? '—'} 學分）${h.creditsSource === 'opening' ? '（依開學版課表）' : ''}`], has('info.teachers') ? ['任課教師', h.teachers.join('、')] : null),
    ...(has('info.semester') ? pairRows(['學期期間', h.semester.rangeText]) : []),
    ...(h.dataDates && has('info.dataDates') ? pairRows(['資料更新', h.dataDates]) : []),
    ...(h.note ? pairRows(['備註', h.note]) : []),
    [lab('產生時間'), td(h.generatedAtText), lab('資料指紋'), td(h.fingerprintShort || '—')],
  ], fitWidths([1500, 3433, 1500, 3433])));

  // 報告內容（完整版／選擇版）
  body.push(para([{ text: '報告內容：', b: true, color: C.navy, sz: SZ.dense }, { text: model.edition.text, color: C.ink, sz: SZ.dense }], { before: 80, after: 0 }));
  let n = 1;
  const num = () => `${['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][n++]}、`;
  const S = model.sections;

  // ---------- 判定（依所選算法） ----------
  if (S.conclusion) {
    body.push(para('', { after: 60 }));
    const main = model.conclusion[0];
    const [fg, bg] = TONE[main.verdict.tone];
    const verdictParas = [
      para([{ text: `${model.trial ? TRIAL_TEXT : '正式判定'}（${name}）　`, color: fg, sz: SZ.body }, { text: main.verdict.label, b: true, color: fg, sz: SZ.title }], { after: 40, before: 40 }),
      para({ text: main.verdict.explain, color: fg }, { after: 40 }),
    ];
    if (model.hasMajor) {
      const ex = model.conclusion[1];
      verdictParas.push(para({ text: `若排除重大變故事假（${model.majorCount} 節，須經學生事務相關會議通過）：${ex.verdict.label}`, color: C.ink }, { after: 40 }));
    }
    body.push(table([[{ paras: verdictParas, fill: bg, borderTop: fg }]], [W], { noBorders: true, padV: 80 }));
  }

  // ---------- 一、結論與算式 ----------
  if (S.conclusion) {
    body.push(heading('結論與算式', num()));
    body.push(note('判定式：缺課節數（曠課＋事假＋缺）÷ 全學期應出席節數，達三分之一即達標（用整數比算，剛好三分之一也算達標）。本報告依「' + name + '」計算' + (model.trial ? `（${TRIAL_TEXT}）` : '') + '。'));
    for (const block of model.conclusion) {
      if (block.variant === 'majorExcluded' && !model.hasMajor) continue;
      body.push(sub(block.label));
      const keys = [null, 'total', 'absent', 'personal', 'missing', 'numerator', 'percent', 'threshold', 'verdict', 'gap'];
      const keep = (cells) => cells.filter((_, i) => keys[i] == null || has(`result.${keys[i]}`));
      const rows = [keep([th('算法'), th('應出席\n節數'), th('曠課'), th('事假'), th('缺'), th('缺課\n節數'), th('缺課\n比例'), th('1/3 門檻'), th('判定'), th(GAP_HEAD.replace('達', '\n達'))])];
      for (const r of block.rows) {
        const tone = r.reached ? [C.red, C.redBg] : r.level === 'near' ? [C.amber, C.amberBg] : [C.green, C.greenBg];
        rows.push(keep([
          td(r.modeLabel, { b: true, fill: C.head, align: 'center' }), tc(r.total), tc(r.absent), tc(r.personal), tc(r.missing), tc(r.numerator, { b: true }),
          tc(r.percentText), tc(r.noSessions ? '—' : `${r.threshold} 節`),
          r.noSessions ? tc('無上課節數', { b: true, color: C.mute, fill: C.head }) : tc(r.reached ? '已達 1/3' : '未達', { b: true, color: tone[0], fill: tone[1] }),
          tc(r.reached || r.noSessions ? '—' : gapCell(r.remaining), { color: r.level === 'near' ? C.amber : undefined }),
        ]));
      }
      body.push(table(rows, fitWidths(keep([1000, 1150, 760, 760, 760, 860, 960, 1106, 1450, 1060])), { headerRows: 1 }));
      body.push(para(block.rows.map((r) => ({ text: `${r.modeLabel}：${r.formula}　` })), { after: 40, sz: SZ.note, color: C.mute }));
    }
    if (!model.hasMajor) body.push(note('本科沒有勾選「重大變故」的事假，排除與不排除兩種結果相同。'));
    body.push(note(`全部科目事曠累計（事假＋曠課＋缺，${periodsText(model.settings.countedPeriods)}）${model.leaveAbsentTotal} 節，其中曠課（含缺）${model.absentTotal} 節${model.absentAlert ? `，${model.absentAlertText}。` : `（${model.absentAlertText}）。`}`));
  }

  // ---------- 二、達標時間點 ----------
  if (S.crossing) {
    body.push(heading('達標時間點', num()));
    const crossRows = [[th('算法'), th('達標節次'), th('說明')]];
    for (const block of model.conclusion) {
      if (block.variant === 'majorExcluded' && !model.hasMajor) continue;
      for (const r of block.rows) {
        const label = model.hasMajor ? `${r.modeLabel}（${block.variant === 'noExclusion' ? '不排除' : '排除'}）` : r.modeLabel;
        crossRows.push(r.crossing
          ? [td(label, { b: true }), tc(`${r.crossing.dateText} 第${r.crossing.period}節`, { b: true, color: C.red }), td(`第 ${r.crossing.cumulative} 節計入缺課（${r.crossing.typeLabel}）；${thirdText(r.crossing.cumulative, r.total)}，達三分之一`)]
          : r.noSessions
            ? [td(label, { b: true }), tc('無上課節數', { color: C.mute }), td('這種算法的應出席節數為 0，不判定是否達 1/3')]
            : [td(label, { b: true }), tc('未達標', { color: C.green }), td(`目前 ${r.numerator} 節，達 ${r.threshold} 節才達 1/3`)]);
      }
    }
    body.push(table(crossRows, fitWidths([2300, 2800, 4766]), { headerRows: 1 }));
  }

  // ---------- 三、週次對照表 ----------
  if (S.weekly) {
    body.push(heading('週次對照表', num()));
    const byCredits = model.basis === 'credits';
    body.push(note(byCredits
      ? `每週應上課節數＝該週表定節數（${h.credits} 學分＝每週 ${h.credits} 節；${model.weekRule === 'partialActual' ? '開學週、休業式週等零星週與換課表的那一週依原始課表' : '開學週、休業式週等零星週也算整週'}）－該週調到不計節次的節數－該週被扣除的節數${model.totalsDetail[0]?.rule.length ? `（${model.totalsDetail[0].rule.join('、')}）` : '（沒有勾選不上課的類別）'}＋該週週末補課節數（只加在有扣除項目的算法）。缺課只計曠課、事假、缺；其他假別列出但不計入。`
      : '每週應上課節數＝該週實際課表（含調課）屬於該模式的節數。缺課只計曠課、事假、缺；其他假別列出但不計入。', { keepNext: true }));
    const mw = 1500;
    const keys = [null, 'range', ...(byCredits ? ['allotted'] : []), 'sessions', 'counted', 'cumulative'];
    const keep = (cells) => cells.filter((_, i) => keys[i] == null || has(`week.${keys[i]}`));
    const widths = keep(byCredits ? [700, 0, 900, mw, mw, mw] : [700, 0, mw, mw, mw]);
    const hasRange = has('week.range');
    // 日期欄吃剩下的寬度；沒印日期時分給其他欄
    if (hasRange) widths[1] = W - widths.reduce((a, b) => a + b, 0);
    else widths.splice(0, widths.length, ...fitWidths(widths, W));
    const head = keep([th('週次'), th('日期'), ...(byCredits ? [th('學分節數')] : []), th('應上課節數'), th('缺曠事假節數'), th('累計缺曠事假')]);
    const wrows = [head];
    model.weeks.forEach((w, i) => {
      const fill = i % 2 ? C.zebra : undefined;
      const hasAbs = w.absences.length > 0;
      const kn = hasAbs || w.deductions.length > 0; // 週列與下方明細列同頁
      wrows.push(keep([
        tc(`${w.week}`, { fill, b: true, keepNext: kn }), tc(`${w.rangeText}${w.switched ? '（換課表週）' : w.full ? '' : '（零星週）'}`, { fill, keepNext: kn }), ...(byCredits ? [tc(w.allotted ?? '', { fill, keepNext: kn })] : []),
        tc(w.sessions[mode], { fill, keepNext: kn, color: w.deducted[mode] ? C.amber : undefined, b: !!w.deducted[mode] }),
        tc(w.counted[mode] || '·', { keepNext: kn, fill: w.counted[mode] ? C.redBg : fill, color: w.counted[mode] ? C.red : C.mute, b: !!w.counted[mode] }),
        tc(w.cumulativeCounted[mode], { fill, keepNext: kn, color: hasAbs ? C.ink : C.mute }),
      ]));
      const lines = [];
      for (const a of w.absences) {
        const counted = a.countsIn[mode];
        const parts = [
          { text: `${a.shortDate} 第${a.period}節　`, b: true, color: counted ? C.ink : C.mute },
          { text: `${a.planned ? '預排' : ''}${a.typeLabel}`, b: true, color: counted ? C.red : C.mute },
          { text: counted ? '' : `（不計入${a.tallyNote ? `；${a.tallyNote}` : ''}）`, color: C.mute },
          a.majorEvent ? { text: '　重大變故', color: C.amber, b: true } : null,
          { text: `　${a.slotOrigin === 'move' ? a.originText : '課表節次'}`, color: C.mute },
          a.crossingIn.length ? { text: '　◆ 在此節達 1/3', color: C.red, b: true } : null,
          a.dispute ? { text: `　▲ 家長異議：${a.dispute.result}`, color: C.amber, b: true } : null,
        ].filter(Boolean);
        lines.push(para(parts, { sz: SZ.note, after: 0, before: 0, line: 240 }));
      }
      for (const d of w.deductions) {
        lines.push(para([{ text: `${d.shortDate} 第${d.period}節　${d.reasons}`, color: C.amber, sz: SZ.note }, { text: '　（不上課）', color: C.mute, sz: SZ.note }], { after: 0, before: 0, line: 240 }));
      }
      for (const t of w.movedNotes) lines.push(para([{ text: t, color: C.amber, sz: SZ.note }], { after: 0, before: 0, line: 240 }));
      if (w.shifted?.[mode]) lines.push(para([{ text: shiftedText(w.shifted[mode]), color: C.mute, sz: SZ.note }], { after: 0, before: 0, line: 240 }));
      if (w.notEnrolled[mode]) lines.push(para([{ text: `轉入前／休學期間 ${w.notEnrolled[mode]} 節不算`, color: C.mute, sz: SZ.note }], { after: 0, before: 0, line: 240 }));
      // 只剩週次一欄時，明細自己占一整列
      const detailSpan = Math.max(widths.length - 1, 1);
      if (lines.length) {
        // 明細分兩欄排（由上而下、由左而右），同樣的內容少一半高度
        const inner = widths.slice(widths.length - detailSpan).reduce((a, x) => a + x, 0) - 200;
        const half = Math.ceil(lines.length / 2);
        const none = { val: 'nil' };
        const nb = { top: none, left: none, bottom: none, right: none };
        const cols = table([[{ paras: lines.slice(0, half), valign: 'top', borders: nb }, { paras: lines.length > half ? lines.slice(half) : [para('', { after: 0 })], valign: 'top', borders: nb }]],
          fitWidths([1, 1], inner), { noBorders: true, padV: 0, padH: 40, cantSplit: false });
        wrows.push([...(widths.length > 1 ? [td('', { fill })] : []), { paras: [cols, '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>'], span: detailSpan, fill }]);
      }
    });
    const T = model.weekTotals;
    // 「總計」橫跨週次與日期兩欄
    wrows.push([
      td('總計', { span: hasRange ? 2 : 1, b: true, fill: C.head, align: 'center' }), ...keep([
        null, null, ...(byCredits ? [tc(T.allotted, { b: true, fill: C.head })] : []),
        tc(T.sessions[mode], { b: true, fill: C.head }),
        tc(T.counted[mode], { b: true, fill: C.head, color: C.red }),
        tc(T.counted[mode], { b: true, fill: C.head }),
      ]).filter(Boolean),
    ]);
    body.push(table(wrows, widths, { headerRows: 1 }));
    body.push(note('應上課節數為橘色者，表示該週有不上課的節次（明細列於該週下方）。◆＝跨過 1/3 的那一節；▲＝家長曾提出異議。', { before: 60 }));
  }

  // ---------- 四、應出席節數明細 ----------
  if (S.totals) {
    body.push(heading('全學期應出席節數明細', num()));
    body.push(para([{ text: '計算基準：', b: true }, model.basisText]));
    if (model.creditFormula) body.push(para([{ text: '基準節數：', b: true }, `${model.creditFormula} 節（${model.weekRuleText}）`]));
    // 有調到不計節次時多一欄，「基準＋調課增減−不上課＋補課」才對得到應出席節數
    const moved = model.totalsDetail.some((t) => t.movedOut);
    const trows = [[th('算法'), th('不上課的類別'), th('基準'), ...(moved ? [th('調課增減')] : []), th('不上課'), th('應出席節數'), th('不上課明細')]];
    for (const t of model.totalsDetail) {
      trows.push([td(t.modeLabel, { b: true, fill: C.head, align: 'center' }), td(t.rule.join('、') || '每節都照常上課'), tc(t.base),
        ...(moved ? [tc(t.movedOut ? `−${t.movedOut}` : '0')] : []),
        tc(t.deducted ? `−${t.deducted}` : '0'), tc(t.total, { b: true }),
        td([...t.byType.map((b) => `${b.label} ${b.count}`), ...(t.added ? [`加回週末補課 ${t.added}`] : []), ...(t.removed ? [`不在校期間 ${t.removed}`] : [])].join('、') || '—')]);
    }
    body.push(table(trows, fitWidths(moved ? [900, 2400, 900, 900, 900, 1300, 2566] : [900, 2900, 900, 900, 1300, 2966]), { headerRows: 1 }));
    for (const t of model.movedNotes) body.push(note(t));
    body.push(note(`核對：實際課表（含調課）逐節計數，「${name}」為 ${model.slotTotals[mode]} 節。`));
    if (model.deductedSessions.length) {
      body.push(sub('不上課的節次'));
      const drows = [[th('日期'), th('節次'), th('原因'), th('類別')]];
      for (const d of model.deductedSessions) drows.push([tc(d.dateText), tc(`第${d.period}節`), td(d.reasons), tc(d.types)]);
      body.push(table(drows, fitWidths([2200, 900, 4466, 2300]), { headerRows: 1 }));
    }
    if (model.calendar.length) {
      body.push(sub('行事曆依據'));
      const pins = model.calendar.filter((c) => c.pinned).length;
      if (pins) body.push(note(`其中 ${pins} 筆上不上課由使用者指定，與類別的預設不同。`));
      const crows = [[th('日期'), th('類別'), th('名稱'), th('範圍'), th('資料來源'), th(name)]];
      for (const c of model.calendar) crows.push([td(c.dateText), tc(c.type), td(c.label), tc(c.scope), td(`${c.source}${c.confidence && c.confidence !== 'high' ? `（信心度：${confidenceText(c.confidence)}）` : ''}`), td(c.effect ?? '')]);
      body.push(table(crows, fitWidths([2600, 1000, 1700, 1100, 1800, 1666]), { headerRows: 1 }));
    }
  }

  // ---------- 五、調課紀錄與課表版本 ----------
  if (S.moves) {
    body.push(heading('調課紀錄與課表版本', num()));
    if (model.versions.length) {
      const vrows = [[th('課表版本'), th('生效期間'), th('本科節數（逐節）')]];
      for (const v of model.versions) vrows.push([td(v.label), tc(v.rangeText), tc(v.sessions)]);
      body.push(table(vrows, fitWidths([3400, 4066, 2400]), { headerRows: 1 }));
      body.push(para('', { after: 60 }));
    }
    if (model.moves.length) {
      const mrows = [[th('調課單'), th('科目'), th('原訂'), th('改訂'), th('狀態'), th('備註')]];
      for (const m of model.moves) {
        const tone = m.status === 'applied' ? C.green : m.status === 'cancelled' ? C.mute : C.red;
        mrows.push([td(m.sheetShort || m.id), tc(`${m.subjectOnSheet}${m.role === '本科' ? '' : '（對調）'}`, { color: m.role === '本科' ? undefined : C.mute }), tc(m.from), tc(m.to), tc(m.statusLabel, { color: tone, b: true }), td(m.note)]);
      }
      body.push(table(mrows, fitWidths([1400, 1100, 2300, 2300, 1300, 1466]), { headerRows: 1 }));
      body.push(note('調課單上的科目常為簡稱；系統以「原訂日期＋節次」在課表上定位科目，簡稱只用來比對。'));
    } else {
      body.push(note('本科沒有調課紀錄。'));
    }
  }

  // ---------- 六、家長異議 ----------
  if (S.disputes) {
    if (model.disputes.length) {
      body.push(heading('家長異議與處理結果', num()));
      for (const d of model.disputes) {
        body.push(table([
          [td('缺課節次', { fill: C.head, b: true }), td(`${d.absence.dateText} 第${d.absence.period}節　${d.absence.typeLabel}`), td('提出日期', { fill: C.head, b: true }), td(d.raisedOnText)],
          [td('異議內容', { fill: C.head, b: true }), td(d.claim, { span: 3 })],
          [td('查核與處理', { fill: C.head, b: true }), td(d.handling, { span: 3 })],
          [td('結果', { fill: C.head, b: true }), td(d.result, { b: true, color: d.result === '更正' ? C.amber : C.ink }), td('決定日期', { fill: C.head, b: true }), td(d.decidedOnText)],
        ], fitWidths([1500, 3433, 1500, 3433])));
        body.push(para('', { after: 60 }));
      }
    }
  }

  // ---------- 需人工核對 ----------
  if (S.anomalies) {
    if (model.anomalies.length) {
      body.push(heading('需人工核對的事項', num()));
      const arows = [[th('等級'), th('內容')]];
      for (const a of model.anomalies) arows.push([tc(a.severityLabel, { color: a.severity === 'error' ? C.red : C.amber, b: true, fill: a.severity === 'error' ? C.redBg : C.amberBg }), td(a.message)]);
      body.push(table(arows, fitWidths([1000, 8866]), { headerRows: 1 }));
    }
  }

  // ---------- 規定依據與資料版本 ----------
  if (S.regulations) {
    if (model.uncertain) {
      body.push(heading('附錄：待確認事項', num()));
      body.push(note(`下列事項尚未確認，但不論結果如何都不影響本報告的判定。目前算法之外的兩種極端情況：${model.uncertainRange || '本算法的數字不受影響'}。`));
      body.push(table([[th('事項'), th('說明')], ...model.uncertain.map((i) => [td(i.title), td(i.detail)])], fitWidths([3600, 6266]), { headerRows: 1 }));
    }
    body.push(heading('規定依據與資料版本', num()));
    for (const r of model.regulations) {
      body.push(para([{ text: r.title, b: true, color: C.navy }], { after: 20, keepNext: true }));
      body.push(para({ text: `「${r.text}」`, color: C.ink, sz: SZ.dense }, { indent: 360, after: 100 }));
    }
    body.push(para([{ text: '說明：', b: true, color: C.navy }, model.regulationNote], { after: 160, sz: SZ.dense }));
    const okCount = model.checks.filter((c) => c.ok).length;
    body.push(table([
      [td('計算設定', { fill: C.head, b: true }), td(`計入節次：第 ${model.settings.countedPeriods.join('、')} 節；只有${COUNTED_LEAVE_TEXT}計入。「${name}」不上課的類別：${model.settings.modeRules[mode].join('、') || '每節都照常上課'}。`)],
      [td('產生時間', { fill: C.head, b: true }), td(h.generatedAtText)],
      [td('版本', { fill: C.head, b: true }), td(`計算引擎 ${h.engineVersion}　報表 ${model.reportVersion}`)],
      [td('資料指紋', { fill: C.head, b: true }), td(h.fingerprint ? `SHA-256　${h.fingerprint}` : '（未提供原始資料）', { sz: SZ.note })],
      [td('報表自我核對', { fill: C.head, b: true }), td(`${okCount}／${model.checks.length} 項一致（週次表合計＝應出席節數、週次表與缺課明細的計入數＝曠課＋事假＋缺）`, { color: model.checksOk ? C.green : C.red, b: true })],
    ], fitWidths([1700, 8166])));
    body.push(note('資料指紋由本報告使用的全部輸入資料（課表、調課、行事曆、請假記錄與設定）計算而得；資料有任何更動，指紋就會不同。', { before: 60 }));
  }

  // ---------- 學校決定與人工決定清單（#330） ----------
  if (model.schoolDecision || model.decisionList.length) {
    if (model.schoolDecision) {
      const r = model.conclusion[0].rows[0];
      const fact = r.noSessions ? '無上課節數' : `缺課 ${r.numerator}／${r.total} 節，${r.reached ? '已達 1/3' : '未達 1/3'}`;
      body.push(heading('事實與學校決定', num()));
      body.push(comparisonDocx(fact, model.schoolDecision, W));
    }
    if (model.decisionList.length) {
      body.push(heading('人工決定清單', num()));
      body.push(...decisionListDocx(model.decisionList, W));
      body.push(para('', { after: 0 }));
    }
  }

  // ---------- 簽核 ----------
  if (S.signoff) {
    // 簽核欄不可單獨掉到下一頁（#132）：前面兩塊（段落，或表格的最後一列）、空行與簽核表頭都與下一段同頁
    for (let i = Math.max(0, body.length - 2); i < body.length; i++) {
      body[i] = body[i].startsWith('<w:tbl>') ? body[i].split('<w:tr>').map((x, k) => (k ? keepWithNext(x) : x)).join('<w:tr>') : keepWithNext(body[i]);
    }
    body.push(para('', { after: 200, keepNext: true }));
    const sg = model.signers;
    const sw = Math.floor(W / sg.length);
    body.push(table([sg.map((s) => ({ ...th2(s), keepNext: true })), sg.map(() => td('', {}))], sg.map((_, i) => (i === sg.length - 1 ? W - sw * (sg.length - 1) : sw)), { rowHeight: 900 }));
  }

  const header = para({ text: `${h.className}　${h.student.seat ?? ''} 號　${h.student.name}　｜　${h.subject}　｜　${h.title}`, color: C.mute, sz: SZ.note }, { after: 120, border: HEAD });
  const footer = pageFooter(`資料指紋 ${h.fingerprintShort || '—'}　產生 ${h.generatedAtText}`);

  body.push(...basisDocx(model.appendix, W));

  return buildDocx({ body, header, footer, titlePg: true, title: `${h.title}－${h.student.name}－${h.subject}`, created: h.generatedAt });
}

export { run };
