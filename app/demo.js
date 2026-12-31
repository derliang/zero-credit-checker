// 範例資料：班級、教師、學生全部虛構，只供試用與截圖。
// 範例要乾淨（第三批回饋規則 29）：學分合計相符、調課不落在考試日、缺曠只挑有上課的一般日子；
// 只放少數幾筆「刻意的問題」示範待處理，並寫明。data.demo 讓待處理每一筆標「範例示範」。
/** 刻意放的問題，單據或備註上都寫這一句 */
export const DEMO_NOTE = '範例：這是刻意放的問題';
import { buildActualSchedule, daySlots, dates } from '../src/index.js';

const { eachDay } = dates;
import { emptyData, movesSignature, newClass, newSchoolClass, uid } from './model.js';
import { applyCalendarRules, DEFAULT_CAL_RULES } from '../src/calendar-rules.js';

const T = (subject, teacher) => ({ subject, teacher });
const TEACH = { 國文: '丙老師', 英文: '丁老師', 數學: '甲老師', 歷史: '戊老師', 地理: '己老師', 公民: '庚老師', 物理: '乙老師', 化學: '辛老師', 生物: '壬老師', 體育: '癸老師', 音樂: '子老師', 美術: '午老師', 資訊: '丑老師', 彈性學習: '導師', 自主學習: '導師', 社團: '導師', 自治活動: '導師', 晨讀: '導師', 輔導課: '甲老師', 課後營隊: '寅老師' };
const C = (s) => T(s, TEACH[s]);

function cellsA() {
  return {
    1: { 0: C('晨讀'), 1: C('國文'), 2: C('英文'), 3: C('數學'), 4: C('歷史'), 5: C('地理'), 6: C('化學'), 7: C('彈性學習'), 8: C('輔導課') },
    2: { 0: C('晨讀'), 1: C('數學'), 2: C('國文'), 3: C('物理'), 4: C('英文'), 5: C('體育'), 6: C('生物'), 7: C('自主學習'), 9: C('課後營隊') },
    3: { 0: C('晨讀'), 1: C('英文'), 2: C('數學'), 3: C('化學'), 4: C('國文'), 5: C('公民'), 6: C('物理'), 7: C('社團') },
    4: { 0: C('晨讀'), 1: C('國文'), 2: C('歷史'), 3: C('物理'), 4: C('數學'), 5: C('生物'), 6: C('英文'), 7: C('自治活動') },
    5: { 0: C('晨讀'), 1: C('數學'), 2: C('英文'), 3: C('國文'), 4: C('地理'), 5: C('化學'), 6: C('音樂'), 7: C('體育') },
  };
}
function cellsB() {
  const c = cellsA();
  // 11/23 起：週四第 3 節物理與週五第 6 節音樂對調（各科每週節數不變）
  c[4][3] = C('音樂'); c[5][6] = C('物理');
  return c;
}

const NAMES = ['林一帆', '陳二立', '張三和', '李四方', '王五月', '吳六安', '趙七星', '周八德', '鄭九思', '孫十全', '黃百川', '許千里'];

export function demoData() {
  const d = emptyData();
  d.demo = true;
  d.semester = { startDate: '2026-08-31', endDate: '2027-01-20', label: '115 學年度第一學期（範例）' };
  // 全校課表與調課（範例只放三班；高一丙班沒有名冊，只能看課表）
  const moves = [
    { id: 'm1', sheetId: '1', subject: '數', issuedDate: '2026-10-15', from: { date: '2026-10-20', period: 1 }, to: { date: '2026-10-22', period: 5 }, note: '範例' },
    { id: 'm2', sheetId: '1', subject: '生', issuedDate: '2026-10-15', from: { date: '2026-10-22', period: 5 }, to: { date: '2026-10-20', period: 1 } },
    { id: 'm3', sheetId: '2', subject: '數', issuedDate: '2026-11-20', from: { date: '2026-11-27', period: 1 }, to: { date: '2026-11-26', period: 3 } },
    { id: 'm4', sheetId: '2', subject: '音', issuedDate: '2026-11-20', from: { date: '2026-11-26', period: 3 }, to: { date: '2026-11-27', period: 1 } },
    { id: 'm5', sheetId: '3', subject: '英', issuedDate: '2026-11-30', from: { date: '2026-12-09', period: 1 }, to: { date: '2026-12-10', period: 6 }, cancelled: true, note: '取消調課' },
  ];
  d.school.classes = {
    高一甲: newSchoolClass('高一甲班', {
      grade: 1, homeroomTeacher: '王大明', moves,
      timetableVersions: [
        { id: 'v1', label: '開學課表', startDate: '2026-08-31', endDate: '2026-11-22', cells: cellsA() },
        { id: 'v2', label: '11/23 起新課表', startDate: '2026-11-23', endDate: '2027-01-20', cells: cellsB() },
      ],
    }),
    高一乙: newSchoolClass('高一乙班', {
      grade: 1, homeroomTeacher: '李小華',
      timetableVersions: [{ id: 'v3', label: '開學課表', startDate: '2026-08-31', endDate: '2027-01-20', cells: cellsC() }],
      moves: [
        // 11/3（二）第 2 節國文與第 4 節英文互換
        { id: 'm6', sheetId: '4', subject: '國', issuedDate: '2026-10-30', from: { date: '2026-11-03', period: 2 }, to: { date: '2026-11-03', period: 4 } },
        { id: 'm7', sheetId: '4', subject: '英', issuedDate: '2026-10-30', from: { date: '2026-11-03', period: 4 }, to: { date: '2026-11-03', period: 2 } },
        // 12/9（三）第 6 節化學與 12/10（四）第 6 節英文互換；化學那筆單據寫「理」，與課表不符 → 存成「待確認」，確認前不套用
        { id: 'm8', sheetId: '5', subject: '理', issuedDate: '2026-12-04', from: { date: '2026-12-09', period: 6 }, to: { date: '2026-12-10', period: 6 }, pending: true, pendingReason: `單據「理」與課表「化學」不符，請確認後才套用（${DEMO_NOTE}）` },
        { id: 'm9', sheetId: '5', subject: '英', issuedDate: '2026-12-04', from: { date: '2026-12-10', period: 6 }, to: { date: '2026-12-09', period: 6 } },
      ],
    }),
    高一丙: newSchoolClass('高一丙班', {
      grade: 1, homeroomTeacher: '陳美玲',
      timetableVersions: [{ id: 'v4', label: '開學課表', startDate: '2026-08-31', endDate: '2027-01-20', cells: cellsC() }],
    }),
  };
  // 行事曆標記全校一份（依年級／班級套到各班）
  const src = (k) => `ics:範例-${k}`;
  // 期中考、期末考各年級不同步（使用者 2026-12-28 規則）：只扣有考的年級；學期最後一場期末考的最後一天全校中午放學，
  // 沒考的年級（高三）只扣下午，由判讀規則自動加上；校慶預演是活動，依規則不扣（記在「依規則不扣」）
  d.school.calendar = applyCalendarRules({
    dayMarks: [
      { date: '2026-09-28', type: 'holiday', label: '教師節', source: src(1) },
      { date: '2026-10-09', type: 'holiday', label: '國慶日補假', source: src(2) },
      { date: '2026-10-14', endDate: '2026-10-15', type: 'exam', label: '第一次期中考', source: src(3) },
      { date: '2026-09-23', type: 'mock', label: '高三第二次模擬考', grades: [3], source: src(13) },
      { date: '2026-11-05', type: 'mock', label: '學測模擬考', grades: [3], source: src(4) },
      { date: '2026-12-09', type: 'mock', label: '高三第四次模擬考', grades: [3], source: src(14) },
      { date: '2026-11-19', endDate: '2026-11-20', type: 'exam', label: '高三第二次期中考', grades: [3], source: src(11) },
      { date: '2026-12-02', endDate: '2026-12-03', type: 'exam', label: '高一二第二次期中考', grades: [1, 2], source: src(5) },
      { date: '2026-12-21', endDate: '2026-12-22', type: 'exam', label: '高三期末考', grades: [3], source: src(12) },
      { date: '2027-01-01', type: 'holiday', label: '元旦', source: src(7) },
      { date: '2027-01-15', type: 'exam', label: '高一二期末考(Day1/3)', grades: [1, 2], source: src(6) },
      { date: '2027-01-18', type: 'exam', label: '高一二期末考(Day2/3)', grades: [1, 2], source: src(9) },
      { date: '2027-01-19', type: 'exam', label: '高一二期末考(Day3/3)', grades: [1, 2], source: src(10) },
    ],
    periodMarks: [
      { date: '2026-11-25', periods: [5, 6, 7], kind: 'activity', label: '校慶預演', source: src(8) },
    ],
  }, DEFAULT_CAL_RULES, { amLast: d.settings.amLast });

  // 高一甲班：整班檢核
  const a = newClass('高一甲班', 'class');
  a.grade = 10; a.homeroomTeacher = '王大明';
  a.students = NAMES.map((name, i) => ({ id: `s${i + 1}`, seat: i + 1, studentNo: `9150${String(i + 1).padStart(2, '0')}`, name }));
  // 高一乙班：名單只放兩位（有名單的就檢核）
  const b = newClass('高一乙班');
  b.grade = 10; b.homeroomTeacher = '李小華';
  b.students = [
    { id: 'b1', seat: 5, studentNo: '915205', name: '何小青' },
    { id: 'b2', seat: 18, studentNo: '915218', name: '呂大同' },
  ];
  d.classes = [a, b];
  a.absences = demoAbsences(d, a);
  b.absences = demoAbsencesB(d, b);
  d.currentClassId = a.id;
  d.settings.movesConfirmed = { sig: movesSignature(d), at: '2026-12-01' };   // 範例資料的調課單視為已確認匯入
  return d;
}

function cellsC() {
  const c = cellsA();
  // 乙、丙班：週一第 1、2 節國英互換，週三第 6 節物理改化學
  c[1][1] = C('英文'); c[1][2] = C('國文'); c[3][6] = C('化學');
  return c;
}

function scheduleOf(d, cls) {
  const sc = d.school.classes[cls.classKey];
  const marks = d.school.calendar;
  return buildActualSchedule({ semester: d.semester, timetableVersions: sc.timetableVersions, moves: sc.moves.filter((m) => !m.pending), dayMarks: marks.dayMarks });
}

/** 有行事曆標記的日子（含始業式）不排缺曠：範例缺曠只落在一般上課日 */
function markedDays(d) {
  const out = new Set([d.semester.startDate]);
  for (const m of [...d.school.calendar.dayMarks, ...d.school.calendar.periodMarks]) for (const x of eachDay(m.date, m.endDate ?? m.date)) out.add(x);
  return out;
}

function slotsFinder(sch, skip) {
  return (subject) => {
    const out = [];
    for (const [date] of sch.days) {
      if (date > '2026-12-04') break;
      if (skip.has(date)) continue;
      for (const s of daySlots(sch, date)) if (s.subject === subject) out.push({ date, period: s.period });
    }
    return out;
  };
}

/** 乙班：兩位被挑的學生有缺席；未被挑的施明遠也有請假紀錄，但不計入檢核 */
function demoAbsencesB(d, cls) {
  const slotsOf = slotsFinder(scheduleOf(d, cls), markedDays(d));
  const list = [];
  const add = (sid, subject, n, type) => {
    const slots = slotsOf(subject);
    for (let i = 0; i < n; i++) list.push({ id: uid('a'), studentId: sid, date: slots[i].date, period: slots[i].period, type, source: '範例' });
  };
  add('b1', '化學', 20, '曠課');
  add('b2', '英文', 12, '事假');
  return list;
}

/** 依實際課表挑節次產生缺席（到 12/4 為止） */
function demoAbsences(d, cls) {
  const slotsOf = slotsFinder(scheduleOf(d, cls), markedDays(d));
  const list = [];
  const add = (sid, subject, n, pattern, step = 2, offset = 0) => {
    const slots = slotsOf(subject);
    for (let i = 0; i < n; i++) {
      const s = slots[(offset + i * step) % slots.length];
      list.push({ id: uid('a'), studentId: sid, date: s.date, period: s.period, type: pattern[i % pattern.length], source: '範例' });
    }
  };
  add('s1', '數學', 42, ['曠課', '曠課', '事假', '曠課'], 1);
  add('s1', '歷史', 14, ['曠課', '事假'], 1, 2);
  add('s1', '國文', 15, ['曠課', '病假', '曠課'], 3);
  add('s6', '物理', 21, ['事假', '曠課', '曠課'], 1, 4);
  add('s4', '國文', 30, ['事假', '曠課'], 2, 1);
  add('s8', '英文', 30, ['曠課', '事假', '病假'], 2, 3);
  add('s10', '音樂', 3, ['曠課'], 1);
  add('s3', '化學', 4, ['公假', '病假'], 3);
  // 重大變故事假（經會議通過）
  const s1p = list.filter((a) => a.studentId === 's1' && a.type === '事假');
  for (const a of s1p.slice(0, 2)) { a.majorEvent = true; a.note = '家庭重大變故，11/9 學務會議通過（範例）'; a.review = { meeting: '學生事務會議', date: '2026-11-09', resolution: '通過，不計入缺課' }; }
  // 期中考當天登記了一節曠課：照節次規則自動處理（考試那節不計入應出席節數，缺曠也不算），明細註記「當天是期中考」
  list.push({ id: uid('a'), studentId: 's6', date: '2026-12-02', period: 1, type: '曠課', note: '範例：考試當天的曠課，跟著節次規則算', source: '範例' });
  return list;
}
