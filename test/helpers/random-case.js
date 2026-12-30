// 隨機產生虛構的計算輸入（給第二套算法比對測試用）。用固定種子，每次產生的資料都一樣。
// 涵蓋：兩個課表版本、單雙週、調課（含互換、取消、發單日覆蓋、調過的節再調一次）、假期／考試／活動／補課日、
// 自訂扣除類別、指定週數、學分設定、始業式關閉、各種假別與節次、重大變故事假、學期外的請假。
// enrollment: true 另外給學生轉入、休學日期（預設不給，原有種子的資料不變）。

export function rng(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (a, b) => a + Math.floor(next() * (b - a + 1));
  const pick = (list) => list[int(0, list.length - 1)];
  return { next, int, pick };
}

const SUBJ = ['國文', '英文', '數學', '物理', '化學', '歷史', '地理', '體育', '彈性學習', '自主學習', '音樂'];
const TYPES = ['曠課', '事假', '缺', '病假', '公假', '遲到', '自', '曠', '事', '奇怪假'];
const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const plus = (d, n) => iso(Date.parse(d) + n * DAY);

export function randomCase(R, { students = 3, maxAbsences = 120, enrollment = false } = {}) {
  const start = plus('2026-08-24', R.int(0, 12));
  const end = plus(start, R.int(60, 150));
  const span = (Date.parse(end) - Date.parse(start)) / DAY;
  const anyDay = () => plus(start, R.int(-5, span + 5));
  const cells = () => {
    const c = {};
    for (let wd = 1; wd <= 5; wd++) {
      const row = {};
      for (let p = 0; p <= 9; p++) {
        const r = R.next();
        if (r < 0.08) continue;
        if (r < 0.15 && p >= 1 && p <= 7) row[p] = { odd: { subject: R.pick(SUBJ) }, even: { subject: R.pick(SUBJ) } };
        else row[p] = { subject: R.pick(SUBJ), teacher: 't' };
      }
      c[wd] = row;
    }
    return c;
  };
  let versions;
  if (R.next() < 0.5) {
    const cut = plus(start, R.int(20, 50));
    versions = [{ id: 'v1', startDate: start, endDate: plus(cut, -1), cells: cells() }, { id: 'v2', startDate: cut, endDate: end, cells: cells() }];
  } else versions = [{ id: 'v1', startDate: start, endDate: end, cells: cells() }];
  const moves = [];
  for (let i = R.int(0, 8); i > 0; i--) {
    const a = anyDay(), b = anyDay(), pa = R.int(1, 7), pb = R.int(1, 7);
    const m1 = { id: `m${i}a`, from: { date: a, period: pa }, to: { date: b, period: pb } };
    const m2 = { id: `m${i}b`, from: { date: b, period: pb }, to: { date: a, period: pa } };
    if (R.next() < 0.3) m1.cancelled = m2.cancelled = true;
    if (R.next() < 0.3) m1.issuedDate = m2.issuedDate = plus(start, R.int(0, 30));
    moves.push(...(R.next() < 0.85 ? [m1, m2] : [m1]));
  }
  // 連續調課：把已調入的節次再調一次（發單日較晚、或同一天、或沒有發單日），有時附單據科目
  for (let i = R.int(0, 4); i > 0 && moves.length; i--) {
    const prev = R.pick(moves);
    const c = { id: `c${i}`, from: { ...prev.to }, to: { date: anyDay(), period: R.int(1, 7) } };
    const r = R.next();
    if (r < 0.6) c.issuedDate = plus(prev.issuedDate ?? start, R.int(1, 20));
    else if (r < 0.75 && prev.issuedDate) c.issuedDate = prev.issuedDate;
    if (R.next() < 0.3) c.subject = R.pick(SUBJ).slice(0, 1);
    if (R.next() < 0.1) c.cancelled = true;
    moves.push(c);
  }
  const dayMarks = [];
  for (let i = R.int(0, 8); i > 0; i--) {
    const d = anyDay();
    const type = R.pick(['holiday', 'typhoon', 'exam', 'mock', 'activity', 'makeup', 'fieldtrip']);
    const m = { date: d, type, label: 'x' };
    if (type === 'makeup') { const wd = new Date(d).getUTCDay(); m.date = plus(d, (6 - wd + 7) % 7); m.followWeekday = R.int(1, 5); }
    else if (R.next() < 0.3) m.endDate = plus(d, R.int(1, 3));
    dayMarks.push(m);
  }
  if (R.next() < 0.2) dayMarks.push({ date: plus(start, R.int(0, 3)), type: 'opening', label: '始業式' });
  const periodMarks = [];
  for (let i = R.int(0, 4); i > 0; i--) {
    const ps = [1, 2, 3, 4, 5, 6, 7].filter(() => R.next() < 0.4);
    periodMarks.push({ date: anyDay(), periods: ps.length ? ps : [1], kind: R.pick(['activity', 'exam', 'holiday']) });
  }
  const input = {
    semester: { startDate: start, endDate: end }, timetableVersions: versions, moves, dayMarks, periodMarks,
    subjectSettings: {}, markTypes: { fieldtrip: '校外教學' },
  };
  if (R.next() < 0.3) input.semester.weekCount = R.int(15, 22);
  if (R.next() < 0.3) input.subjectSettings = { [R.pick(SUBJ)]: { credits: R.int(1, 5) }, 彈性學習: { credited: true } };
  if (R.next() < 0.3) input.modeRules = { broad: R.next() < 0.5 ? ['holiday', 'typhoon', 'opening', 'closing', 'exam', 'mock', 'activity', 'fieldtrip'] : ['holiday', 'typhoon', 'opening', 'closing', 'fieldtrip'], loose: [] };
  if (R.next() < 0.15) input.ceremonies = { opening: false };
  if (R.next() < 0.2) input.totalBasis = 'slots';
  input.students = Array.from({ length: students }, (_, i) => ({ id: `s${i}`, name: `虛構生${i}` }));
  input.absences = [];
  for (let i = R.int(0, maxAbsences); i > 0; i--) {
    input.absences.push({ id: `a${i}`, studentId: R.pick(input.students).id, date: anyDay(), period: R.int(0, 9), type: R.pick(TYPES), majorEvent: R.next() < 0.2 });
  }
  if (enrollment) for (const st of input.students) {
    const [a, b] = [anyDay(), anyDay()].sort();
    Object.assign(st, R.pick([{}, { enrolledFrom: a }, { suspendFrom: a }, { suspendTo: a }, { suspendFrom: a, suspendTo: b }]));
  }
  return input;
}
