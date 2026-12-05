// 範例資料：班級、教師、學生全部虛構，只供試用與截圖。
import { buildActualSchedule, daySlots } from '../src/index.js';
import { emptyData, newClass, uid } from './model.js';

const T = (subject, teacher) => ({ subject, teacher });
const TEACH = { 國文: '丙老師', 英文: '丁老師', 數學: '甲老師', 歷史: '戊老師', 地理: '己老師', 公民: '庚老師', 物理: '乙老師', 化學: '辛老師', 生物: '壬老師', 體育: '癸老師', 音樂: '子老師', 美術: '午老師', 資訊: '丑老師', 彈性學習: '導師', 自主學習: '導師', 社團: '導師', 自治活動: '導師', 晨讀: '導師', 輔導課: '甲老師', 課後營隊: '寅老師' };
const C = (s) => T(s, TEACH[s]);

function cellsA() {
  return {
    1: { 0: C('晨讀'), 1: C('國文'), 2: C('英文'), 3: C('數學'), 4: C('歷史'), 5: C('地理'), 6: C('化學'), 7: C('彈性學習'), 8: C('輔導課') },
    2: { 0: C('晨讀'), 1: C('數學'), 2: C('國文'), 3: C('物理'), 4: C('英文'), 5: C('體育'), 6: { odd: C('生物'), even: C('地理') }, 7: C('自主學習'), 9: C('課後營隊') },
    3: { 0: C('晨讀'), 1: C('英文'), 2: C('數學'), 3: C('化學'), 4: C('國文'), 5: C('公民'), 6: C('物理'), 7: C('社團') },
    4: { 0: C('晨讀'), 1: C('國文'), 2: C('歷史'), 3: C('物理'), 4: C('數學'), 5: C('生物'), 6: C('英文'), 7: C('自治活動') },
    5: { 0: C('晨讀'), 1: C('數學'), 2: C('英文'), 3: C('國文'), 4: C('地理'), 5: C('化學'), 6: C('音樂'), 7: C('體育') },
  };
}
function cellsB() {
  const c = cellsA();
  // 11/23 起：週四第 3 節物理與週五第 6 節音樂對調，週二第 6 節改為美術／生物單雙週
  c[4][3] = C('音樂'); c[5][6] = C('物理');
  c[2][6] = { odd: C('生物'), even: C('美術') };
  return c;
}

const NAMES = ['林一帆', '陳二立', '張三和', '李四方', '王五月', '吳六安', '趙七星', '周八德', '鄭九思', '孫十全', '黃百川', '許千里'];

export function demoData() {
  const d = emptyData();
  d.semester = { startDate: '2026-08-31', endDate: '2027-01-20', label: '115 學年度第一學期（範例）' };
  const cls = newClass('高一甲班');
  cls.grade = 10; cls.homeroomTeacher = '導師';
  cls.timetableVersions = [
    { id: 'v1', label: '開學課表', startDate: '2026-08-31', endDate: '2026-11-22', cells: cellsA() },
    { id: 'v2', label: '11/23 起新課表', startDate: '2026-11-23', endDate: '2027-01-20', cells: cellsB() },
  ];
  cls.moves = [
    { id: 'm1', sheetId: '1', subject: '數', from: { date: '2026-10-13', period: 1 }, to: { date: '2026-10-15', period: 5 }, note: '範例' },
    { id: 'm2', sheetId: '1', subject: '生', from: { date: '2026-10-15', period: 5 }, to: { date: '2026-10-13', period: 1 } },
    { id: 'm3', sheetId: '2', subject: '數', from: { date: '2026-11-27', period: 1 }, to: { date: '2026-11-26', period: 3 } },
    { id: 'm4', sheetId: '2', subject: '音', from: { date: '2026-11-26', period: 3 }, to: { date: '2026-11-27', period: 1 } },
    { id: 'm5', sheetId: '3', subject: '英', from: { date: '2026-12-02', period: 1 }, to: { date: '2026-12-03', period: 6 }, cancelled: true, note: '取消調課' },
  ];
  cls.dayMarks = [
    { date: '2026-09-28', type: 'holiday', label: '教師節', source: '範例' },
    { date: '2026-10-09', type: 'holiday', label: '國慶日補假', source: '範例' },
    { date: '2026-10-14', endDate: '2026-10-15', type: 'exam', label: '第一次期中考', source: '範例' },
    { date: '2026-11-05', type: 'mock', label: '學測模擬考', source: '範例' },
    { date: '2026-12-02', endDate: '2026-12-03', type: 'exam', label: '第二次期中考', source: '範例' },
    { date: '2027-01-18', endDate: '2027-01-19', type: 'exam', label: '期末考', source: '範例' },
    { date: '2027-01-01', type: 'holiday', label: '元旦', source: '範例' },
  ];
  cls.periodMarks = [
    { date: '2026-11-25', periods: [5, 6, 7], kind: 'activity', label: '校慶預演', source: '範例' },
  ];
  cls.students = NAMES.map((name, i) => ({ id: `s${i + 1}`, seat: i + 1, studentNo: `9150${String(i + 1).padStart(2, '0')}`, name }));
  cls.subjectSettings = { 地理: { credits: 2 }, 生物: { credits: 2 }, 美術: { credits: 1 } };
  cls.absences = demoAbsences(d, cls);
  d.classes = [cls];
  d.currentClassId = cls.id;
  return d;
}

/** 依實際課表挑節次產生缺席（到 12/4 為止） */
function demoAbsences(d, cls) {
  const sch = buildActualSchedule({ semester: d.semester, timetableVersions: cls.timetableVersions, moves: cls.moves, dayMarks: cls.dayMarks });
  const slotsOf = (subject) => {
    const out = [];
    for (const [date] of sch.days) {
      if (date > '2026-12-04') break;
      for (const s of daySlots(sch, date)) if (s.subject === subject) out.push({ date, period: s.period });
    }
    return out;
  };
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
  for (const a of s1p.slice(0, 2)) { a.majorEvent = true; a.note = '家庭重大變故，11/9 學務會議通過（範例）'; }
  return list;
}
