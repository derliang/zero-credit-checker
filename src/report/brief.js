// 缺課通知（缺課明細表的簡要版，#517，DESIGN.md §60）：一位學生一頁、多科列在同一張表。
// 數字直接取自引擎結果；「缺課合計＝曠＋事＋缺」對不起來就停止輸出。逐日明細、行事曆與調課依據在詳細版。
import { para, table, buildDocx, docHead, pageFooter } from './docx-writer.js';
import { SZ, PAGE, fitWidths } from './theme.js';
import { HEAD, INK, MUTE, LINE, STATUS } from './palette.js';
import { Sheet, buildXlsx } from './xlsx-writer.js';
import { formatShortDate, weekdayLabel, TRIAL_TEXT } from './model.js';
import { electiveMark, actualCourseOf, officialModeOf } from '../constants.js';

const day = (iso) => (iso ? formatShortDate(iso) : '—');
const HEADS = ['科目', '應上課節數', '曠課', '事假', '缺', '缺曠事假節數', '1/3 門檻', '判定', '達到 1/3 日期'];
const WIDTHS = [2300, 900, 700, 700, 600, 1150, 850, 1350, 1300];
const SIGNERS = ['學生簽名', '家長簽章', '導師'];
export const BRIEF_NOTE = '本通知只列結果。需要逐日缺課明細、行事曆與調課依據，請向學校申請詳細版（附上頁尾的資料指紋）。';

/**
 * @param {object} result computeClass 的結果
 * @param {{ studentId, subjects: string[], mode, variant?, schoolName?, termLabel?, className?, homeroom?, through?, generatedAt: string, fingerprint?, actualCourses?, sign?: boolean }} opts
 */
export function buildBrief(result, opts) {
  const st = result.students.find((s) => s.student.id === opts.studentId);
  if (!st) throw new Error('找不到這位學生');
  if (st.pendingVerify) throw new Error('缺曠驗算不一致，請先處理後再下載');
  const { mode, variant = 'noExclusion' } = opts;
  const rows = st.subjects.filter((s) => opts.subjects.includes(s.subject) && !s.hold?.length).map((s) => {
    const r = s.modes[mode][variant];
    const missing = r.missing ?? 0;
    if (r.absent + r.personal + missing !== r.numerator) throw new Error(`缺課通知自我核對不一致，已停止輸出：${st.student.name ?? ''} ${s.subject}`);
    const info = result.subjects.find((x) => x.subject === s.subject);
    const mark = info?.elective ? electiveMark(info.elective, r.reached, actualCourseOf(opts.actualCourses, st.student.id, s.subject)) : '';
    const threshold = Math.ceil(r.total / 3);
    return {
      subject: s.subject, label: `${s.subject}${info?.credits ? `（${info.credits} 學分）` : ''}${mark ? `（${mark}）` : ''}`,
      total: r.total, absent: r.absent, personal: r.personal, missing, numerator: r.numerator, threshold, reached: r.reached,
      verdict: r.reached ? '✕ 已達' : `還差 ${Math.max(1, threshold - r.numerator)} 節`,
      reachedOn: r.reached && r.crossing ? `${day(r.crossing.date)}（${weekdayLabel(r.crossing.date)}）` : '—',
    };
  });
  const reached = rows.filter((r) => r.reached).map((r) => r.subject);
  const trial = mode !== officialModeOf(result.meta?.officialMode);
  const fp = opts.fingerprint ?? '';
  return {
    rows, trial, sign: !!opts.sign,
    schoolName: opts.schoolName ?? '', termLabel: opts.termLabel ?? '', className: opts.className ?? '', homeroom: opts.homeroom ?? '',
    student: { name: st.student.name ?? '', seat: st.student.seat ?? '' },
    through: opts.through ?? '', generatedAt: opts.generatedAt,
    fingerprintShort: fp.slice(0, 16),
    headline: `${trial ? `【${TRIAL_TEXT}】` : ''}${reached.length ? `✕ ${reached.join('、')}${reached.length > 1 ? ` ${reached.length} 科` : ''}缺課已達應上課節數 1/3` : '目前沒有科目缺課達 1/3'}`,
    anyReached: reached.length > 0,
  };
}

const title = (m) => [m.schoolName, '缺課通知'].filter(Boolean).join('　');
const whoLine = (m) => [`${m.className}　${m.student.seat} 號　${m.student.name}`, m.homeroom ? `導師 ${m.homeroom}` : ''].filter(Boolean).join('　　');
const metaLine = (m) => [m.through ? `缺曠紀錄到 ${day(m.through)}` : '', `製表 ${day(m.generatedAt)}`].filter(Boolean).join('　｜　');
const cells = (r) => [r.label, r.total, r.absent, r.personal, r.missing, r.numerator, r.threshold, r.verdict, r.reachedOn];

export function renderBriefDocx(m) {
  const W = PAGE.width;
  const th = (content) => ({ content, fill: HEAD, color: INK, b: true, align: 'center', sz: SZ.dense });
  const body = [
    docHead({ org: m.termLabel, title: title(m), who: whoLine(m), status: metaLine(m) }),
    para(m.headline, { b: true, sz: SZ.head, after: 120, shade: m.anyReached ? STATUS.reached.bg : HEAD }),
    table([HEADS.map(th), ...m.rows.map((r) => cells(r).map((v, i) => ({ content: String(v), sz: SZ.dense, align: i ? 'center' : 'left', ...(i === 7 && r.reached ? { color: STATUS.reached.text, b: true } : {}) })))],
      fitWidths(WIDTHS, W), { headerRows: 1, borderColor: LINE }),
    para(BRIEF_NOTE, { color: MUTE, sz: SZ.note, before: 160, after: 200 }),
    ...(m.sign ? [para('簽收欄', { sz: SZ.dense, keepNext: true }), table([SIGNERS.map((name) => ({ content: name, color: MUTE, sz: SZ.dense, valign: 'top' }))], fitWidths([1, 1, 1], W), { rowHeight: 900 })] : []),
  ];
  return buildDocx({ body, footer: pageFooter(`資料指紋 ${m.fingerprintShort || '—'}`, W), title: title(m), created: new Date().toISOString() });
}

export function renderBriefXlsx(m) {
  const n = HEADS.length;
  const sh = new Sheet('缺課通知');
  sh.onePage = true;
  [22, 11, 7, 7, 6, 13, 9, 11, 14].forEach((w, i) => sh.width(i + 1, w));
  let r = 1;
  const full = (text, style = 'note') => { sh.merge(r, 1, r, n, { v: text, s: style }); r++; };
  full(title(m), 'title');
  full([m.termLabel, whoLine(m), metaLine(m)].filter(Boolean).join('　'), 'sub');
  full(m.headline, 'lead');
  sh.row(r++, HEADS, 'th');
  for (const row of m.rows) sh.row(r++, cells(row).map((v, i) => ({ v, s: i ? 'tdc' : 'td' })));
  r++;
  full(BRIEF_NOTE);
  if (m.sign) { r++; sh.row(r, SIGNERS, 'th'); r++; sh.height(r, 48); sh.row(r++, SIGNERS.map(() => ''), 'td'); }
  r++;
  full(`資料指紋 ${m.fingerprintShort || '—'}`);
  sh.layout();
  return buildXlsx([sh], { title: title(m) });
}
