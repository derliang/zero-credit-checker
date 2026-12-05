// 範例資料：全部虛構（學校、班級、教師、學生、日期安排皆為虛構，僅供展示報表）。
const T = (subject, teacher) => ({ subject, teacher });

// 第一版課表（數學每週 4 節：一1、一2、三3、五4）
const v1 = {
  1: { 0: T('晨讀', '導師'), 1: T('數學', '虛構甲老師'), 2: T('數學', '虛構甲老師'), 3: T('國語文', '虛構乙老師'), 4: T('英語文', '虛構丙老師'), 5: T('歷史', '虛構丁老師'), 6: T('體育', '虛構戊老師'), 7: T('自主學習', '導師') },
  2: { 1: T('英語文', '虛構丙老師'), 2: T('國語文', '虛構乙老師'), 3: T('物理', '虛構己老師'), 4: T('物理', '虛構己老師'), 5: T('英語文', '虛構丙老師'), 6: T('彈性學習', '導師'), 7: T('彈性學習', '導師') },
  3: { 1: T('國語文', '虛構乙老師'), 2: T('地理', '虛構庚老師'), 3: T('數學', '虛構甲老師'), 4: T('化學', '虛構辛老師'), 5: T('社團活動', '導師'), 6: T('社團活動', '導師') },
  4: { 1: T('公民與社會', '虛構壬老師'), 2: T('英語文', '虛構丙老師'), 3: T('國語文', '虛構乙老師'), 4: T('生物', '虛構癸老師'), 5: T('美術', '虛構子老師'), 6: T('體育', '虛構戊老師') },
  5: { 1: T('化學', '虛構辛老師'), 2: T('國語文', '虛構乙老師'), 3: T('英語文', '虛構丙老師'), 4: T('數學', '虛構甲老師'), 5: T('音樂', '虛構丑老師'), 6: T('班級活動', '導師') },
};
// 第二版課表（11/23 起；數學每週仍 4 節：一3、二1、四2、四3）
const v2 = JSON.parse(JSON.stringify(v1));
v2[1][3] = T('數學', '虛構甲老師'); v2[1][1] = T('國語文', '虛構乙老師'); v2[1][2] = T('英語文', '虛構丙老師');
v2[2][1] = T('數學', '虛構甲老師'); v2[2][2] = T('國語文', '虛構乙老師');
v2[3][3] = T('國語文', '虛構乙老師');
v2[4][2] = T('數學', '虛構甲老師'); v2[4][3] = T('數學', '虛構甲老師'); v2[4][1] = T('英語文', '虛構丙老師');
v2[5][4] = T('公民與社會', '虛構壬老師');

const CAL = '行事曆 ICS（虛構）';
const A = (id, date, period, type, extra = {}) => ({ id, studentId: 'st01', date, period, type, source: '請假統計表（虛構）', ...extra });

export const demoInput = {
  semester: { startDate: '2026-09-01', endDate: '2027-01-20' },
  timetableVersions: [
    { id: 'v1', label: '第一版課表', startDate: '2026-09-01', endDate: '2026-11-22', cells: v1 },
    { id: 'v2', label: '第二版課表（11/23 起）', startDate: '2026-11-23', endDate: '2027-01-20', cells: v2 },
  ],
  moves: [
    { id: 'M01', sheetId: '調課單 A-03', subject: '數', from: { date: '2026-10-05', period: 1 }, to: { date: '2026-10-06', period: 5 }, note: '教師公假' },
    { id: 'M02', sheetId: '調課單 A-03', subject: '英', from: { date: '2026-10-06', period: 5 }, to: { date: '2026-10-05', period: 1 } },
    { id: 'M03', sheetId: '調課單 A-07', subject: '數', from: { date: '2026-11-13', period: 4 }, to: { date: '2026-11-12', period: 5 }, cancelled: true, note: '取消調課' },
    { id: 'M04', sheetId: '調課單 A-07', subject: '美', from: { date: '2026-11-12', period: 5 }, to: { date: '2026-11-13', period: 4 }, cancelled: true, note: '取消調課' },
    { id: 'M05', sheetId: '調課單 B-02', subject: '數', from: { date: '2026-12-10', period: 2 }, to: { date: '2026-12-11', period: 1 } },
    { id: 'M06', sheetId: '調課單 B-02', subject: '化', from: { date: '2026-12-11', period: 1 }, to: { date: '2026-12-10', period: 2 } },
  ],
  dayMarks: [
    { date: '2026-09-25', type: 'holiday', label: '中秋節', source: CAL, confidence: 'high' },
    { date: '2026-09-28', type: 'typhoon', label: '颱風停課', source: '人工輸入', confidence: 'high' },
    { date: '2026-10-09', type: 'holiday', label: '國慶日補假', source: CAL, confidence: 'high' },
    { date: '2026-10-14', endDate: '2026-10-15', type: 'exam', label: '第一次期中考', source: CAL, confidence: 'high' },
    { date: '2026-11-05', type: 'mock', label: '全校模擬考', source: CAL, confidence: 'medium' },
    { date: '2026-12-02', endDate: '2026-12-03', type: 'exam', label: '第二次期中考', source: CAL, confidence: 'high' },
    { date: '2027-01-01', type: 'holiday', label: '開國紀念日', source: CAL, confidence: 'high' },
    { date: '2027-01-18', endDate: '2027-01-19', type: 'exam', label: '期末考', source: CAL, confidence: 'high' },
  ],
  periodMarks: [
    { date: '2026-12-24', periods: [2, 3, 4], kind: 'activity', label: '聖誕活動', source: '人工標記' },
  ],
  subjectSettings: {},
  students: [{ id: 'st01', studentNo: '000000', seat: 99, name: '王小明（虛構）' }],
  absences: [
    A('L01', '2026-09-14', 1, '病假'),
    A('L02', '2026-09-14', 2, '病假'),
    A('L03', '2026-10-05', 1, '曠課', { note: '當節為調入之英語文' }),
    A('L04', '2026-10-06', 5, '曠課'),
    A('L05', '2026-10-19', 1, '曠課'),
    A('L06', '2026-10-19', 2, '曠課'),
    A('L07', '2026-10-21', 3, '事假'),
    A('L08', '2026-10-30', 4, '公假'),
    A('L09', '2026-11-02', 1, '曠課'),
    A('L10', '2026-11-02', 2, '曠課'),
    A('L11', '2026-11-04', 3, '曠課'),
    A('L12', '2026-11-06', 4, '曠課'),
    A('L13', '2026-11-09', 1, '事假', { majorEvent: true, note: '家中重大變故（虛構）' }),
    A('L14', '2026-11-09', 2, '事假', { majorEvent: true, note: '家中重大變故（虛構）' }),
    A('L15', '2026-11-11', 3, '事假', { majorEvent: true, note: '家中重大變故（虛構）' }),
    A('L16', '2026-11-13', 4, '事假', { majorEvent: true, note: '家中重大變故（虛構）' }),
    A('L17', '2026-11-16', 1, '曠課'),
    A('L18', '2026-11-16', 2, '曠課'),
    A('L19', '2026-11-18', 3, '曠課'),
    A('L20', '2026-11-20', 4, '曠課'),
    A('L21', '2026-11-23', 3, '曠課'),
    A('L22', '2026-11-24', 1, '曠課'),
    A('L23', '2026-11-26', 2, '事假'),
    A('L24', '2026-11-26', 3, '事假'),
    A('L25', '2026-11-30', 3, '曠課'),
    A('L26', '2026-12-01', 1, '曠課'),
    A('L27', '2026-12-03', 2, '曠課', { note: '期中考日' }),
    A('L30', '2026-12-10', 3, '曠課'),
    A('L31', '2026-12-11', 1, '曠課', { note: '調課後之數學' }),
  ],
};

/** 家長異議（虛構）：對應缺席記錄 id */
export const demoDisputes = [
  { absenceId: 'L31', raisedOn: '2026-12-18', claim: '家長表示當天第1節原本是化學課，學生並未缺數學課。', handling: '調閱調課單 B-02：12/10 第2節數學與 12/11 第1節化學互換，當節實際為數學。', result: '維持', decidedOn: '2026-12-21' },
];

export const demoOptions = {
  schoolName: '示範高級中學（虛構）',
  termLabel: '115 學年度第 1 學期',
  className: '高一示範班',
};
