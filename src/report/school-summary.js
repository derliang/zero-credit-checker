// 全校總表書面報表（DESIGN.md §27，定案稿 docs/design/mockups/全校總表報表.html）。
// buildSchoolSummary 把各班的計算結果整理成一串版面區塊；Word 與列印（PDF）兩種輸出都吃同一份區塊，文字只寫一份。
// 不做新的判定，節數與等級直接取自引擎結果。

import { appealNote } from './appeal-note.js';
import { BASIS_TITLE, basisParts, basisLead } from './basis-section.js';
import { DEFAULT_NEAR, DEFAULT_OFFICIAL_MODE, MODE_LABELS, deductedLabels, remindFor, ELECTIVE_NOTE, electiveMark, actualCourseOf } from '../constants.js';
import { gapOf, GAP_HEAD, denominatorFormula, MOVED_IN_NOTE } from '../wording.js';
import { taiwanDate } from './model.js';
import { addDays } from '../date.js';
import { compareSubjects } from '../subject-order.js';
import { cleanOmit, picker } from './items.js';
import { LEAVE_BAR } from './palette.js';

export const SCHOOL_SIGNERS = Object.freeze(['製表人', '生輔組長', '學務主任', '教務主任', '校長']);
export const PERSONAL_DATA_NOTE = '含學生個資，僅供校內業務使用，不得提供家長或對外';
export const LEVELS = Object.freeze(['reached', 'near', 'remind']);
const SYMBOL = { reached: '✕', near: '!', remind: '△' };
const WORD = { reached: '已達 1/3', near: '預警', remind: '提醒' };
const DASH = '—';

/** 級別小方塊 */
export const sym = (level) => ({ s: level, t: SYMBOL[level] });
const bold = (t) => ({ t, b: true });
const boxed = (t) => ({ t, box: true });

const num = (n) => Number(n).toLocaleString('en-US');
const md = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const seatOf = (s) => s.seat ?? 999;

/** 一格：lines 是多行，每行是片段陣列 */
const cell = (content, o = {}) => ({ lines: [[].concat(content)], ...o });
const stack = (lines, o = {}) => ({ lines: lines.map((l) => [].concat(l)), ...o });
const left = (content, o = {}) => cell(content, { align: 'left', ...o });

/**
 * 整理一班：每位學生歸到最嚴重的一級。
 * 回傳 people（列得出名單的人）、held（暫停判定的人）、checked（這班算進數字的人數）、節數合計、科目列
 */
function readClass(part, mode, variant) {
  const out = { people: [], held: [], checked: 0, safe: 0, soon: 0, absent: 0, personal: 0, rows: [], partHeld: [] };
  for (const st of part.result.students ?? []) {
    out.checked++;
    const who = { seat: st.student.seat ?? '', name: st.student.name ?? '', order: seatOf(st.student) };
    if (st.pendingVerify) { out.held.push(who); continue; }
    const subjects = [];
    let held = 0;
    let soon = false;
    for (const sr of st.subjects) {
      if (sr.hold?.length) { held++; continue; }
      const r = sr.modes[mode][variant];
      const absent = r.absent + (r.missing ?? 0);
      out.absent += absent;
      out.personal += r.personal;
      out.rows.push({ subject: sr.subject, level: LEVELS.includes(r.level) ? r.level : '', absent, personal: r.personal });
      const gap = r.level === 'reached' ? null : gapOf(r.remaining);
      if (gap != null && gap <= 3) soon = true;
      if (LEVELS.includes(r.level)) {
        const elective = r.level === 'reached' ? part.result.subjects?.find((x) => x.subject === sr.subject)?.elective : null;
        const label = elective ? `${sr.subject}（${electiveMark(elective, true, actualCourseOf(part.actualCourses, st.student.id, sr.subject))}）` : sr.subject;
        const appeal = appealNote(part.overturned, st.student.id, sr.subject);
        subjects.push({ subject: sr.subject, label: `${label}${appeal}`, appeal, level: r.level, numerator: r.numerator, total: r.total, absent, personal: r.personal, gap, crossing: r.crossing?.date ?? '' });
      }
    }
    subjects.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
    const top = subjects[0]?.level;
    if (soon && top !== 'reached') out.soon++;
    if (top) out.people.push({ ...who, level: top, subjects });
    else if (held) out.held.push(who);
    else out.safe++;
    if (top && held) out.partHeld.push(who);
  }
  out.people.sort((a, b) => a.order - b.order);
  return out;
}

/** 資料狀態框：一種狀況一行「狀況：班、班」 */
function statusLines(list) {
  const by = new Map();
  for (const c of list) for (const x of c.problems) by.set(x.short, [...(by.get(x.short) ?? []), c.name]);
  return [...by].map(([short, names]) => `${short}：${names.join('、')}`);
}

/** 熱度格的深淺階：0＝沒有，1～5 依占最大值的比例（和網頁的圖表卡同一套） */
const heatOf = (n, max) => (n > 0 && max > 0 ? Math.min(5, Math.max(1, Math.ceil((n / max) * 5))) : 0);
const HEAT_COLS = 10;   // 一列表格最多放幾科

/** 第 2 頁「全校總表・圖表」（DESIGN.md §53.5，模擬稿 E2）：年級×科目熱度格、本學期請假最多的班 */
function chartBlocks(usable, grades) {
  const blocks = [{ k: 'break' }, { k: 'h2', text: '全校總表・圖表' }, { k: 'h2', text: '一、哪個年級哪一科最需要注意' }];
  const counts = new Map();   // 年級|科目 → { reached, near }
  for (const c of usable) {
    for (const r of c.data.rows) {
      if (r.level !== 'reached' && r.level !== 'near') continue;
      const key = `${c.grade || '其他'}|${r.subject}`;
      if (!counts.has(key)) counts.set(key, { grade: c.grade || '其他', subject: r.subject, reached: 0, near: 0 });
      counts.get(key)[r.level]++;
    }
  }
  const all = [...counts.values()];
  if (!all.length) blocks.push({ k: 'p', style: 'foot', parts: ['目前沒有科目有人已達 1/3 或預警。'] });
  else {
    const subjects = [...new Set(all.map((x) => x.subject))].sort((a, b) => compareSubjects(a, b));
    const max = Math.max(...all.map((x) => x.reached + x.near));
    const head = 64;
    const colWidth = Math.floor((698 - head) / Math.min(subjects.length, HEAT_COLS));
    for (let i = 0; i < subjects.length; i += HEAT_COLS) {
      const part = subjects.slice(i, i + HEAT_COLS);
      blocks.push({
        k: 'table', name: 'heat', widths: [head, ...part.map(() => Math.min(colWidth, 120))],
        head: ['年級', ...part],
        rows: grades.map((g) => ({ cells: [cell(g), ...part.map((subject) => {
          const x = counts.get(`${g}|${subject}`);
          if (!x) return cell('·');
          const text = [x.reached ? `${x.reached}✕` : '', x.near ? `${x.near}!` : ''].filter(Boolean).join('　');
          return cell(bold(text), { heat: heatOf(x.reached + x.near, max) });
        })] })),
      });
    }
    const worst = [...all].sort((a, b) => b.reached + b.near - (a.reached + a.near) || b.reached - a.reached)[0];
    blocks.push(
      { k: 'p', style: 'foot', parts: ['n✕＝已達 1/3 人數，n!＝預警人數；格子越深，兩者合計越多。'] },
      { k: 'p', style: 'defn', parts: [bold('重點：'), `${worst.grade}${worst.subject}已達 ${num(worst.reached)} 人、預警 ${num(worst.near)} 人，最集中。`] },
    );
  }

  const busy = usable.filter((c) => c.leaves?.total).sort((a, b) => b.leaves.total - a.leaves.total).slice(0, 10);
  if (usable.some((c) => c.leaves)) {
    blocks.push({ k: 'h2', text: '二、本學期請假最多的班' });
    if (!busy.length) blocks.push({ k: 'p', style: 'foot', parts: ['本學期還沒有請假紀錄。'] });
    else {
      const max = busy[0].leaves.total;
      blocks.push(
        { k: 'table', name: 'leave', widths: [90, 608], head: ['班級', '請假節數'], rows: busy.map((c) => ({ cells: [
          cell(c.label), { bar: { segments: [c.leaves.total], max, width: 500, label: `${num(c.leaves.total)} 節`, fill: LEAVE_BAR }, lines: [], align: 'left' },
        ] })) },
        { k: 'p', style: 'foot', parts: ['節數含病假、公假等所有假別，只算計入節次、到製表當天為止。'] },
        { k: 'p', style: 'defn', parts: [bold('重點：'), `${busy[0].label}請假最多，其中曠課、事假、缺占 ${Math.round((busy[0].leaves.hard / busy[0].leaves.total) * 100)}%。`] },
      );
    }
  }
  return blocks;
}

/**
 * @param {Array<object>} parts 依學校班序，每個檢核班級一項：
 *   { name, grade（「高一」等）, teacher, tracked（檢核人數）, result（計算結果或 null）,
 *     hasAbsence, noTimetable, gaps（課表缺的期間文字，沒缺給 ''）, through（缺曠紀錄到哪天 ISO）, pendingMoves,
 *     leaves（本學期請假 { total, hard }，hard＝曠課、事假、缺；沒給就不畫請假圖） }
 * @param {object} opts schoolName、termLabel、allClassCount、mode、officialMode、variant、near、modeRules、markTypes、countedPeriods、
 *   lastDate（缺曠紀錄最後一天 ISO）、dataDates（文字）、movesConfirmed、generatedAt、fingerprint、signers（null＝不印簽核欄；空陣列＝定案稿五格）、
 *   omit（取消勾選的條項，items.js 的 school；抬頭、參考試算、資料狀態提醒與個資警語固定印）
 */
export function buildSchoolSummary(parts, opts = {}) {
  const official = opts.officialMode ?? DEFAULT_OFFICIAL_MODE;
  const mode = opts.mode ?? official;
  const trial = mode !== official;
  const variant = opts.variant ?? 'noExclusion';
  const near = opts.near ?? DEFAULT_NEAR;
  const remind = remindFor(near);
  const nearText = `${near.numerator}/${near.denominator}`;
  const remindText = `${remind.numerator}/${remind.denominator}`;
  const generatedAt = opts.generatedAt ?? new Date().toISOString();
  const lastDate = opts.lastDate ?? '';
  const has = picker(cleanOmit('school', opts.omit));
  // 取消的欄位整欄拿掉，空出來的寬度給 flex 那一欄；跨欄的「目前沒有人」列跟著縮
  const dropCols = (block, keys, flex) => {
    const keep = keys.map((k) => k == null || has(k));
    if (keep.every(Boolean)) return block;
    const widths = block.widths.filter((_, i) => keep[i]);
    widths[keep.slice(0, flex).filter(Boolean).length] += block.widths.reduce((n, w, i) => n + (keep[i] ? 0 : w), 0);
    return {
      ...block, widths,
      head: block.head.filter((_, i) => keep[i]),
      rows: block.rows.map((row) => ({ ...row, cells: row.cells.length === 1 ? [{ ...row.cells[0], span: widths.length }] : row.cells.filter((_, i) => keep[i]) })),
    };
  };
  const newFrom = lastDate ? addDays(lastDate, -6) : '';

  // ---------- 各班狀態與數字 ----------
  const classes = parts.map((p) => {
    const usable = !!p.result && !p.result.error && !p.noTimetable && p.hasAbsence;
    const data = usable ? readClass(p, mode, variant) : null;
    const label = `${p.name}${p.gaps && !p.noTimetable ? '＊' : ''}`;
    const behind = usable && p.through && lastDate && p.through < lastDate;
    const problems = [];
    if (p.noTimetable) {
      problems.push({ status: '沒有課表', short: '沒有課表（不在數字裡）', what: '沒有課表', effect: '整班不在人數、名單、節數裡', todo: '匯入課表' });
    } else if (p.result?.error) {
      problems.push({ status: '無法計算', short: '無法計算（不在數字裡）', what: '計算失敗', effect: '整班不在人數、名單、節數裡', todo: '到檢核結果看原因' });
    } else if (!p.hasAbsence) {
      problems.push({ status: '沒有缺曠紀錄', short: '沒有缺曠紀錄（不在數字裡）', what: '沒有缺曠紀錄', effect: '整班不在人數、名單、節數裡', todo: '匯入缺曠檔' });
    }
    if (p.gaps && !p.noTimetable) {
      problems.push({ status: '暫定＊', short: '課表不完整，結果暫定＊', what: `課表缺 ${p.gaps}`, effect: '照算，這班結果是暫定＊，不能下載缺課明細表', todo: `匯入 ${p.gaps} 課表` });
    }
    if (data?.held.length) {
      const seats = data.held.map((x) => x.seat).filter((x) => x !== '').join('、');
      problems.push({ status: `${data.held.length} 人暫停判定`, short: `${data.held.length} 人暫停判定`, what: `${seats ? `${seats} 號` : `${data.held.length} 人`}暫停判定（缺曠驗算或資料檢查未通過）`, effect: `這 ${data.held.length} 人暫停判定，不在人數裡`, todo: '到缺曠清單核對' });
    }
    if (data?.partHeld.length) {
      problems.push({ status: '有科目暫停判定', short: `${data.partHeld.length} 人有科目暫停判定`, what: `${data.partHeld.length} 人部分科目暫停判定`, effect: '暫停判定的科目不在名單與節數裡', todo: '到檢核結果看原因' });
    }
    if (p.pendingMoves) {
      problems.push({ status: '調課待確認', short: `${p.pendingMoves} 筆調課待確認`, what: `${p.pendingMoves} 筆調課待確認`, effect: '待確認的先照原課表計算', todo: '到調課單確認' });
    }
    if (behind) {
      problems.push({ status: `缺曠只到 ${md(p.through)}`, short: `缺曠只到 ${md(p.through)}`, what: `缺曠只到 ${md(p.through)}，其他班到 ${md(lastDate)}`, effect: `${md(addDays(p.through, 1))} 之後的缺課沒算到`, todo: '匯入缺曠檔' });
    }
    return { ...p, label, usable, data, problems };
  });
  const usable = classes.filter((c) => c.usable);
  const excluded = classes.filter((c) => !c.usable);
  const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
  const people = usable.flatMap((c) => c.data.people.map((p) => ({ ...p, cls: c.label, grade: c.grade })));
  const byLevel = Object.fromEntries(LEVELS.map((l) => [l, people.filter((p) => p.level === l)]));
  const entries = Object.fromEntries(LEVELS.map((l) => [l, sum(people, (p) => p.subjects.filter((s) => s.level === l).length)]));
  const checked = sum(usable, (c) => c.data.checked);
  const heldCount = sum(usable, (c) => c.data.held.length);
  const trackedTotal = sum(classes, (c) => c.tracked);
  const noData = !usable.length;
  const isNew = (s) => s.level === 'reached' && newFrom && s.crossing >= newFrom;
  const newPeople = people.filter((p) => p.subjects.some(isNew)).length;
  const soon = sum(usable, (c) => c.data.soon);

  // ---------- 版面區塊 ----------
  const blocks = [];
  const school = [opts.schoolName, opts.termLabel].filter(Boolean).join('　');
  const algorithm = `${MODE_LABELS[mode]}${trial ? '' : '（正式判定）'}・${variant === 'majorExcluded' ? '排除重大變故事假' : '不排除重大變故事假'}`;
  const gen = `${md(taiwanDate(generatedAt))} ${new Date(Date.parse(generatedAt) + 8 * 3600000).toISOString().slice(11, 16)}`;
  blocks.push({
    k: 'header', school, title: '全校總表', sub: '缺課達 1/3 檢核',
    trial: trial ? `參考試算，非正式判定（本校正式判定依「${MODE_LABELS[official]}」）` : '',
    info: [
      ['範圍', [`0 學分檢核對象 ${classes.length} 班 ${num(trackedTotal)} 人${opts.allClassCount ? `（全校課表共 ${opts.allClassCount} 班）` : ''}`]],
      ['資料截至', [bold(lastDate ? `缺曠紀錄到 ${md(lastDate)}` : '還沒有缺曠紀錄'), opts.dataDates ? `　資料更新　${opts.dataDates}` : '']],
      ['算法', [`${algorithm}　／　製表 ${gen}`]],
    ],
  });

  const tileSub = {
    reached: (p, n) => (p ? `${num(n)} 人次・這些科目 0 分` : '目前沒有人已達 1/3'),
    near: (p, n) => (p ? `${num(n)} 人次・缺課達 ${nearText}` : '目前沒有人預警'),
    remind: (p, n) => (p ? `${num(n)} 人次・缺課達 ${remindText}` : '目前沒有人提醒'),
  };
  if (has('tiles')) blocks.push({
    k: 'tiles',
    tiles: LEVELS.map((l) => ({ level: l, label: WORD[l], value: noData ? DASH : num(byLevel[l].length), sub: noData ? '無法列人數' : tileSub[l](byLevel[l].length, entries[l]) })),
  });

  const statusList = classes.filter((c) => c.problems.length);
  const statusBox = statusList.length ? {
    k: 'box',
    head: `這份數字有 ${statusList.length} 班要先看資料狀態，通知家長前請確認`,
    // 同一種狀況（含缺曠資料到哪一天）的班寫同一行（#519）
    lines: [...statusLines(statusList), ...(has('complete') ? ['詳見最後的〈資料完整度〉。'] : [])],
  } : null;

  if (noData) {
    blocks.push({ k: 'box', head: '還沒有缺曠紀錄，這份報表沒有人數與名單', text: '「—」代表沒有資料，不是沒有人缺課。匯入缺曠檔後重新下載。' });
  } else {
    const listed = people.length;
    if (has('tiles')) blocks.push({
      k: 'p', style: 'defn',
      parts: [
        '人數不重複：每人只算一次，歸在最嚴重的一級，三級相加 ', bold(`${num(listed)} 人`),
        `。人次＝學生×科目，每一科各算一次。檢核 ${num(checked)} 人，其餘 ${num(checked - listed - heldCount)} 人未達提醒${heldCount ? `，${num(heldCount)} 人暫停判定` : ''}${excluded.length ? `；另 ${num(sum(excluded, (c) => c.tracked))} 人（${excluded.map((c) => c.name).join('、')}）${excluded.every((c) => !c.hasAbsence && !c.noTimetable) ? '沒有缺曠紀錄' : '資料不足'}，不在任何數字裡` : ''}。`,
      ],
    });
    if (has('todo')) blocks.push({ k: 'h2', text: '要先處理的' }, {
      k: 'table', name: 'todo', widths: [392, 56, 250],
      rows: [
        { cells: [left(`最近 7 天（${lastDate ? `${md(newFrom)}～${md(lastDate)}` : DASH}）新達 1/3（名單標「新」）`), cell(bold(`${num(newPeople)} 人`)), left('本週通知學生與家長')] },
        { cells: [left('還差 3 節以內達 0 學分（名單「還差 1～3 節」）'), cell(bold(`${num(soon)} 人`)), left('導師約談、提醒出席')] },
      ],
    });

    // 各年級
    const grades = [...new Set(classes.map((c) => c.grade || '其他'))];
    const gradeRows = grades.map((g) => {
      const mine = usable.filter((c) => (c.grade || '其他') === g);
      const counts = LEVELS.map((l) => sum(mine, (c) => c.data.people.filter((p) => p.level === l).length));
      return { g, mine, counts, missing: excluded.filter((c) => (c.grade || '其他') === g) };
    });
    const gradeMax = Math.max(1, ...gradeRows.map((r) => r.counts[0] + r.counts[1] + r.counts[2]));
    if (has('grades')) blocks.push({ k: 'h2', text: '各年級' }, {
      k: 'table', name: 'grade', widths: [64, 52, 52, 52, 52, 60, 60, 306],
      head: ['年級', '檢核', [sym('reached'), '已達'], [sym('near'), '預警'], [sym('remind'), '提醒'], '曠課', '事假', '需注意人數'],
      rows: gradeRows.map((r) => {
        const mark = r.missing.length ? '†' : '';
        if (!r.mine.length) return { cls: 'nodata', cells: [cell(`${r.g}${mark}`), ...Array.from({ length: 6 }, () => cell(DASH)), cell('')] };
        return { cells: [
          cell(`${r.g}${mark}`), cell(num(sum(r.mine, (c) => c.data.checked))),
          cell(bold(num(r.counts[0]))), cell(num(r.counts[1])), cell(num(r.counts[2])),
          cell(num(sum(r.mine, (c) => c.data.absent))), cell(num(sum(r.mine, (c) => c.data.personal))),
          { bar: { segments: r.counts, max: gradeMax, width: 250, label: num(r.counts[0] + r.counts[1] + r.counts[2]) }, lines: [], align: 'left' },
        ] };
      }),
    });
    const missingNote = gradeRows.filter((r) => r.missing.length).map((r) => `${r.g}不含${r.missing.every((c) => !c.hasAbsence && !c.noTimetable) ? '沒有缺曠紀錄的' : '資料不足的'}${r.missing.map((c) => c.name).join('、')}。`).join('');
    if (has('grades')) blocks.push({ k: 'p', style: 'foot', parts: [`${missingNote ? `† ${missingNote}` : ''}曠課含「缺」，節數只計會算進 1/3 的節次。`] });
    if (statusBox) blocks.push(statusBox);
    const order = [has('charts') && '圖表', has('reached') && '✕ 已達 1/3 名單', has('near') && '! 預警名單', has('remind') && '△ 提醒名單', has('classes') && '班級分布', has('subjects') && '科目分布',
      [has('complete') && '資料完整度', has('basis') && '計算依據'].filter(Boolean).join('與')].filter(Boolean);
    if (order.length) blocks.push({ k: 'p', style: 'toc', parts: [`本報表依序：${order.join(' → ')}`] });
    if (has('charts')) blocks.push(...chartBlocks(usable, grades));

    // ---------- 名單 ----------
    if (['reached', 'near', 'remind'].some((k) => has(k))) blocks.push({ k: 'break' });
    const listTitle = (level) => [sym(level), `${level === 'reached' ? '已達 1/3' : `${WORD[level]}（缺課達 ${level === 'near' ? nearText : remindText}）`}　${num(byLevel[level].length)} 人${byLevel[level].length ? `・${num(entries[level])} 人次` : ''}`];
    const listWidths = [78, 36, 76, 130, 76, 56, 152, 94];
    const emptyRow = (level, n) => ({ cells: [left(`目前沒有人${level === 'reached' ? '已達 1/3' : WORD[level]}。`, { span: n })] });
    for (const level of ['reached', 'near'].filter((k) => has(k))) {
      blocks.push(dropCols({
        k: 'table', name: `list-${level}`, level, widths: listWidths, title: listTitle(level),
        head: ['班級', '座號', '姓名', '科目', '缺／應出席', '曠・事', level === 'reached' ? `超過／${GAP_HEAD}` : GAP_HEAD, '達標日'],
        rows: byLevel[level].length ? byLevel[level].map((p) => ({
          cells: [
            cell(p.cls), cell(String(p.seat)), cell(p.name, { wrap: true }),
            stack(p.subjects.map((s) => [sym(s.level), s.label]), { align: 'left' }),
            stack(p.subjects.map((s) => `${s.numerator}／${s.total}`)),
            stack(p.subjects.map((s) => `${s.absent}・${s.personal}`)),
            stack(p.subjects.map((s) => {
              if (s.level === 'reached') { const over = s.numerator - Math.ceil(s.total / 3); return over > 0 ? `超過 ${over} 節` : '剛好達到'; }
              if (s.gap == null) return DASH;
              return s.gap <= 3 ? bold(`還差 ${s.gap} 節`) : `還差 ${s.gap} 節`;
            })),
            stack(p.subjects.map((s) => (s.level !== 'reached' || !s.crossing ? DASH : isNew(s) ? [md(s.crossing), ' ', boxed('新')] : md(s.crossing)))),
          ],
        })) : [emptyRow(level, 8)],
      }, [null, null, null, null, 'list.ratio', 'list.leave', 'list.gap', 'list.crossing'], 3));
    }
    const half = (p) => (p ? [cell(p.cls), cell(String(p.seat)), cell(p.name), stack(p.subjects.filter((s) => s.level === 'remind').map((s) => (has('list.ratio') ? `${s.subject}${s.appeal} ${s.numerator}／${s.total}` : `${s.subject}${s.appeal}`)), { align: 'left' })] : [cell(''), cell(''), cell(''), cell('')]);
    const reminds = byLevel.remind;
    const remindHead = has('list.ratio') ? '科目 缺／應' : '科目';
    if (has('remind')) blocks.push({
      k: 'table', name: 'list-remind', level: 'remind', widths: [66, 30, 60, 193, 66, 30, 60, 193], title: listTitle('remind'), split: 4,
      head: ['班級', '座號', '姓名', remindHead, '班級', '座號', '姓名', remindHead],
      rows: reminds.length ? Array.from({ length: Math.ceil(reminds.length / 2) }, (_, i) => ({ cells: [...half(reminds[i * 2]), ...half(reminds[i * 2 + 1])] })) : [emptyRow('remind', 8)],
    });

    // ---------- 班級分布 ----------
    // 提醒名單很短時接著排，不讓它自己佔一頁
    if (reminds.length > 10 && has('remind') && has('classes')) blocks.push({ k: 'break' });
    const classMax = Math.max(1, ...usable.map((c) => c.data.people.length));
    if (has('classes')) blocks.push(dropCols({
      k: 'table', name: 'class', widths: [76, 56, 34, 46, 46, 46, 48, 48, 102, 196], title: ['班級分布（照學校班序）'],
      head: ['班級', '導師', '檢核', [sym('reached'), '已達'], [sym('near'), '預警'], [sym('remind'), '提醒'], '曠課', '事假', '需注意人數', '資料狀態'],
      rows: [
        ...classes.map((c) => {
          const status = cell(c.problems[0]?.status ?? DASH);
          if (!c.usable) return { cls: 'nodata', cells: [cell(c.label), cell(c.teacher ?? ''), cell(num(c.tracked)), ...Array.from({ length: 5 }, () => cell(DASH)), cell(''), status] };
          const counts = LEVELS.map((l) => c.data.people.filter((p) => p.level === l).length);
          return { cells: [
            cell(c.label), cell(c.teacher ?? ''), cell(num(c.data.checked)),
            cell(bold(num(counts[0]))), cell(num(counts[1])), cell(num(counts[2])),
            cell(num(c.data.absent)), cell(num(c.data.personal)),
            { bar: { segments: counts, max: classMax, width: 92 }, lines: [], align: 'left' }, status,
          ] };
        }),
        { cls: 'total', cells: [cell('合計'), cell(''), cell(num(checked)), ...LEVELS.map((l) => cell(num(byLevel[l].length))), cell(num(sum(usable, (c) => c.data.absent))), cell(num(sum(usable, (c) => c.data.personal))), cell(''), cell('')] },
      ],
    }, [null, 'classes.teacher', null, null, null, null, 'classes.absent', 'classes.personal', null, 'classes.status'], 8));
    if (has('classes')) blocks.push({ k: 'p', style: 'foot', parts: ['已達、預警、提醒是不重複學生人數。曠課、事假是這班全部檢核學生計入 1/3 的節數。'] });

    // ---------- 科目分布 ----------
    const subjects = new Map();
    for (const c of usable) {
      for (const r of c.data.rows) {
        let s = subjects.get(r.subject);
        if (!s) subjects.set(r.subject, s = { name: r.subject, reached: 0, near: 0, remind: 0, classes: new Set(), absent: 0, personal: 0 });
        s.absent += r.absent;
        s.personal += r.personal;
        if (r.level) { s[r.level]++; s.classes.add(c.label); }
      }
    }
    const totalOf = (s) => s.reached + s.near + s.remind;
    const shown = [...subjects.values()].filter(totalOf).sort((a, b) => b.reached - a.reached || totalOf(b) - totalOf(a) || a.name.localeCompare(b.name, 'zh-Hant'));
    const subjectMax = Math.max(1, ...shown.map(totalOf));
    if (has('subjects')) blocks.push(dropCols({
      k: 'table', name: 'subject', widths: [108, 52, 52, 52, 38, 52, 52, 292],
      title: ['科目分布（依已達人次多到少）', { t: '　同名科目跨班合併；曠課、事假是全部檢核學生計入 1/3 的節數', small: true }],
      head: ['科目', [sym('reached'), '人次'], [sym('near'), '人次'], [sym('remind'), '人次'], '班數', '曠課', '事假', '人次合計'],
      rows: shown.length ? [
        ...shown.map((s) => ({ cells: [
          left(s.name), cell(bold(num(s.reached))), cell(num(s.near)), cell(num(s.remind)), cell(num(s.classes.size)), cell(num(s.absent)), cell(num(s.personal)),
          { bar: { segments: LEVELS.map((l) => s[l]), max: subjectMax, width: 220, label: num(totalOf(s)) }, lines: [], align: 'left' },
        ] })),
        { cls: 'total', cells: [left('合計'), ...LEVELS.map((l) => cell(num(entries[l]))), cell(''), cell(num(sum(shown, (s) => s.absent))), cell(num(sum(shown, (s) => s.personal))), cell('')] },
      ] : [{ cells: [left('目前沒有科目有人被列入。', { span: 8 })] }],
    }, [null, null, null, null, 'subjects.classes', 'subjects.absent', 'subjects.personal', 'subjects.total'], has('subjects.total') ? 7 : 0));
  }

  // ---------- 資料完整度與計算依據 ----------
  const problemRows = statusList.flatMap((c) => c.problems.map((x) => ({ cells: [left(c.name), left(x.what, { wrap: true }), left(x.effect, { wrap: true }), left(x.todo, { wrap: true })] })));
  if (has('complete')) blocks.push({
    k: 'table', name: 'complete', widths: [74, 196, 280, 148], title: ['資料完整度與暫定原因'],
    head: ['班級', '狀況', '對這份報表的影響', '要做的事'],
    rows: problemRows.length ? problemRows : [{ cells: [left('沒有需要注意的班級。', { span: 4 })] }],
  });
  const rest = classes.length - statusList.length;
  if (has('complete')) blocks.push({
    k: 'p', style: 'foot',
    parts: [`${rest ? `${statusList.length ? '其餘 ' : ''}${rest} 班：課表涵蓋整學期${lastDate ? `、缺曠紀錄到 ${md(lastDate)}` : ''}。` : ''}${opts.movesConfirmed ? '調課單已確認都匯入。' : '調課單還沒按「確認都匯入了」。'}`],
  });

  const counted = (opts.countedPeriods ?? []).map(String);
  const periods = counted.length
    ? (counted.every((p, i) => i === 0 || Number(p) === Number(counted[i - 1]) + 1) && counted.length > 1 ? `第 ${counted[0]}～${counted.at(-1)} 節` : `第 ${counted.join('、')} 節`)
    : '第 1～7 節';
  const factor = (f) => `達 ${f.numerator}/${f.denominator}`;
  if (has('basis')) blocks.push({ k: 'h2', text: '計算依據' }, {
    k: 'table', name: 'basis', widths: [130, 568],
    rows: [
      ['判定標準', `缺課節數 ÷ 應出席節數：達三分之一＝已達 1/3；${factor(near)}＝預警；${factor(remind)}＝提醒`],
      ['缺課算哪些', `曠課（含「缺」）與事假，${periods}；病假、公假等不計`],
      ['應出席節數', `${MODE_LABELS[mode]}：${denominatorFormula(deductedLabels(opts.modeRules, opts.markTypes ?? {}, mode))}。${MOVED_IN_NOTE}`],
      ['重大變故事假', variant === 'majorExcluded' ? '本表已排除勾選「重大變故」的事假。是否排除須經學生事務相關會議通過（第 25 條第 1 項但書）' : '本表不排除。是否排除須經學生事務相關會議通過（第 25 條第 1 項但書）'],
      ['多元選修、分組課程', ELECTIVE_NOTE],
      ['法規', '高級中等學校學生學習評量辦法第 25 條'],
      ['資料指紋', `${opts.fingerprint ? opts.fingerprint.slice(0, 16) : DASH}（同一份資料重新下載會相同）`],
    ].map(([k, v]) => ({ cells: [left(k), left(v, { wrap: true })] })),
  });
  if (opts.signers && has('sign')) blocks.push({ k: 'sign', names: opts.signers.length ? [...opts.signers] : [...SCHOOL_SIGNERS] });

  // 最後另起一頁「附錄：判定依據」（#327），和缺課明細表、總表同一份內容
  if (opts.appendix) {
    blocks.push({ k: 'break' }, { k: 'h2', text: BASIS_TITLE }, { k: 'p', style: 'foot', parts: [basisLead(opts.appendix).join('　')] });
    for (const part of basisParts(opts.appendix)) {
      blocks.push({ k: 'h2', text: part.title }, ...(part.note ? [{ k: 'p', style: 'foot', parts: [part.note] }] : []), {
        k: 'table', name: 'appendix', widths: [130, 568], head: part.head,
        rows: part.rows.map((r) => ({ cells: r.map((v) => left(v, { wrap: true })) })),
      });
    }
  }

  return {
    title: `全校總表${trial ? '（參考試算）' : ''}`,
    runLeft: [school, `全校總表${trial ? '（參考試算）' : ''}`].filter(Boolean).join('　'),
    runRight: lastDate ? `缺曠紀錄到 ${md(lastDate)}` : '還沒有缺曠紀錄',
    footer: PERSONAL_DATA_NOTE,
    trial, mode, generatedAt, noData,
    counts: Object.fromEntries(LEVELS.map((l) => [l, byLevel[l].length])),
    entries, checked, held: heldCount,
    blocks,
  };
}

