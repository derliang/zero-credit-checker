// 測試用虛構資料（班級、教師、學生皆為虛構）
//
// 學期：2026-09-07（一）～ 2026-10-30（五），共 8 週，第 1 週週一 = 09-07
//   W1 09/07-11  W2 09/14-18  W3 09/21-25  W4 09/28-10/02
//   W5 10/05-09  W6 10/12-16  W7 10/19-23  W8 10/26-30
//
// 基本課表（每週）：
//   週一：第0節 晨讀、第1節 數學、第2節 數學、第3節 國文、課後輔導 數學
//   週二：第1節 英文、第2節 英文、第3節 自主學習
//   週三：第3節 數學、第4節 國文彈性
//   週四：第1節 物理
//   週五：第5節 社團、第6節 單週美術／雙週音樂
//
// 因此（無任何假日時）每學期：數學 3×8=24、英文 16、國文 8、物理 8、美術 4、音樂 4

export const T = (subject, teacher = '甲老師') => ({ subject, teacher });

export function baseCells() {
  return {
    1: { 0: T('晨讀', '導師甲'), 1: T('數學', '張老師'), 2: T('數學', '張老師'), 3: T('國文', '李老師'), after1: T('數學', '張老師') },
    2: { 1: T('英文', '陳老師'), 2: T('英文', '陳老師'), 3: T('自主學習', '導師甲') },
    3: { 3: T('數學', '張老師'), 4: T('國文彈性', '李老師') },
    4: { 1: T('物理', '林老師') },
    5: { 5: T('社團', '導師甲'), 6: { odd: T('美術', '吳老師'), even: T('音樂', '周老師') } },
  };
}

// 既有測試驗證的是「課表逐節計數」機制，因此明確指定 totalBasis: 'slots'；
// 學分×週數（預設算法）另見 credits.test.js
// 既有標準答案不含始業式、休業式的扣除（2026-12-11 新增的預設），因此在此關閉自動扣除，
// 讓這些答案只驗證各自的規則；始業式、休業式與三種節數的定案算法另見 modes.test.js
// 既有標準答案的模擬考照扣（2026-12-26 起預設改列為上課，新預設另見 mock-default.test.js）
export function baseInput(overrides = {}) {
  return {
    totalBasis: 'slots',
    ceremonies: { opening: false, closing: false },
    modeRules: { narrow: ['holiday', 'typhoon', 'opening', 'closing', 'exam', 'mock', 'activity'] },
    semester: { startDate: '2026-09-07', endDate: '2026-10-30' },
    timetableVersions: [{ id: 'v1', label: '第一版', startDate: '2026-09-07', endDate: '2026-10-30', cells: baseCells() }],
    moves: [],
    dayMarks: [],
    periodMarks: [],
    subjectSettings: {},
    students: [{ id: 's1', studentNo: 'T0001', seat: 1, name: '測試生甲' }],
    absences: [],
    ...overrides,
  };
}

/** 數學課的節次（依時間排序），供製造缺席用：週一1、週一2、週三3 */
export function mathSlots() {
  const out = [];
  const mondays = ['2026-09-07', '2026-09-14', '2026-09-21', '2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'];
  const wednesdays = ['2026-09-09', '2026-09-16', '2026-09-23', '2026-09-30', '2026-10-07', '2026-10-14', '2026-10-21', '2026-10-28'];
  for (let i = 0; i < 8; i++) {
    out.push({ date: mondays[i], period: 1 }, { date: mondays[i], period: 2 }, { date: wednesdays[i], period: 3 });
  }
  return out;
}

/** 依類型清單產生缺席；types 例：['曠課','曠課','事假'] */
export function absencesAt(slots, types, studentId = 's1') {
  return types.map((type, i) => ({ id: `a${i + 1}`, studentId, date: slots[i].date, period: slots[i].period, type }));
}

export function subjectOf(result, name) {
  return result.subjects.find((s) => s.subject === name);
}

export function studentSubject(result, name, studentId = 's1') {
  return result.students.find((s) => s.student.id === studentId).subjects.find((s) => s.subject === name);
}

export function codes(list) {
  return list.map((a) => a.code).sort();
}
