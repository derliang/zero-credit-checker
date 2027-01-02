// 第二套算法（驗算機制 B）：依 docs/SPEC.md、docs/ENGINE.md 的規則文字，從輸入資料重新算一次應出席節數與分子，
// 再和計算引擎的結果逐項比對。
//
// 刻意不引用 engine.js、schedule.js、constants.js、date.js 的任何函式或常數：
// 兩套程式各自實作同一份規則，同一個錯同時出現在兩邊的機會才小。
// 因此這裡的假別對照、扣除預設、日期運算都是另外寫的；規則改了，兩邊都要改，比對測試會提醒。

const LEAVE_CODE = {
  曠課: 'absent', 曠: 'absent', 事假: 'personal', 事: 'personal', 缺: 'missing', 缺席: 'missing',
  病假: 'sick', 病: 'sick', 公假: 'official', 公: 'official',
  身心調適假: 'wellbeing', 身心調適: 'wellbeing', 身: 'wellbeing',
  '產假／育嬰假': 'maternity', 產假: 'maternity', 產前假: 'maternity', 娩假: 'maternity', 分娩假: 'maternity', 流產假: 'maternity', 陪產假: 'maternity', 陪產檢及陪產假: 'maternity', 育嬰假: 'maternity',
  喜喪假: 'bereavement', 喪假: 'bereavement', 婚假: 'bereavement', 喜喪: 'bereavement', 喪: 'bereavement',
  生理假: 'menstrual', 生理: 'menstrual', 天災假: 'disaster', 天災: 'disaster', 颱風假: 'disaster',
  遲到: 'late', 遲: 'late', 早退: 'early', 早: 'early', 自: 'self', 其他: 'other',
};
const CODES = ['absent', 'personal', 'sick', 'official', 'bereavement', 'menstrual', 'wellbeing', 'maternity', 'disaster', 'missing', 'late', 'early', 'self', 'other'];
/** 計入 1/3：曠課、事假、缺 */
const COUNTED = ['absent', 'personal', 'missing'];
/** 第 26 條曠課累計：曠課、缺 */
const TALLIED = ['absent', 'missing'];
// 有學分的課（另外實作，不引用 credit-rules.js）：課名含這些字不算；不看時段
const NON_CREDIT_WORDS = ['彈性', '充實', '自主學習', '社團', '自治', '(輔)', '（輔）', '課後'];
const BUILTIN_MARKS = ['holiday', 'typhoon', 'exam', 'mock', 'activity', 'opening', 'closing'];
const RULES = {
  broad: ['holiday', 'typhoon', 'exam'],
  loose: [],
};
import { MODE_LABELS } from './constants.js';
import { canonicalInput } from './subject-names.js';
const MODES = ['broad', 'loose'];

const VARIANTS = ['noExclusion', 'majorExcluded'];

// ---- 日期：用 UTC 毫秒換算天數 ----
const DAY = 86400000;
// 整學期只有一百多天、十幾種節次寫法，同樣的字串轉換記下來重用（#314）。快取只屬於這套算法，不和引擎共用。
const memo = (fn) => {
  const cache = new Map();
  return (key) => {
    let v = cache.get(key);
    if (v === undefined) cache.set(key, v = fn(key));
    return v;
  };
};
const dayNo = memo(parseDay);
function parseDay(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
  return t / DAY;
}
const isoOf = memo((n) => new Date(n * DAY).toISOString().slice(0, 10));
const okDate = (iso) => dayNo(iso) != null;
/** 1＝週一 … 7＝週日 */
const isoWeekday = (n) => { const w = new Date(n * DAY).getUTCDay(); return w === 0 ? 7 : w; };
// 節次鍵：全形轉半形、去空白（另外實作，不引用 schedule.js）
const plainKey = memo((s) => s.replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ').trim());
const pk = (p) => plainKey(String(p));

function leaveCode(t) {
  if (t == null) return null;
  const s = String(t).trim();
  return CODES.includes(s) ? s : (Object.prototype.hasOwnProperty.call(LEAVE_CODE, s) ? LEAVE_CODE[s] : null);
}
/** 課名 → 有沒有學分（只看課名，不看時段）。rules＝input.creditRules（沒給用預設） */
function creditOf(settings, versions, counted, rules) {
  const words = Array.isArray(rules?.keywords) ? rules.keywords.map(String) : NON_CREDIT_WORDS;
  return (subject) => {
    const v = settings?.[subject]?.credited;
    if (typeof v === 'boolean') return v;
    return !words.some((w) => subject.includes(w));
  };
}
const issuedOf = (m) => m.issuedDate ?? /@(\d{4}-\d{2}-\d{2})(~\d+)?$/.exec(m.sheetId ?? '')?.[1] ?? null;
const cancelledBySlip = (m) => !!m.slipCancel || (/取消|作廢|撤銷|不調/.test(m.note ?? '') && !!issuedOf(m));

/**
 * 獨立重算。只支援零星週按實際上課日、整週、指定週數三種；其他設定回傳 skipped。
 * @returns {{ skipped: string|null, totals: Map<subject,{broad,loose}>, students: Map<studentId, Map<subject, {mode:{variant:{total,numerator,reached}}}>> }}
 */
export function recompute(input) {
  const sem = input.semester ?? {};
  const s0 = dayNo(sem.startDate);
  const s1 = dayNo(sem.endDate);
  if (s0 == null || s1 == null) return { skipped: '學期日期錯誤' };
  const fixedWeeks = Number.isInteger(sem.weekCount);
  const rule = input.weekRule ?? 'partialActual';
  if (!fixedWeeks && rule !== 'whole' && rule !== 'partialActual') return { skipped: `不支援的週數算法 ${input.weekRule}` };
  if ((input.totalBasis ?? 'credits') !== 'credits' && input.totalBasis !== 'slots') return { skipped: `不支援的應出席節數算法 ${input.totalBasis}` };
  const bySlots = input.totalBasis === 'slots';

  const monday0 = sem.weekOneMonday ? dayNo(sem.weekOneMonday) : s0 - (isoWeekday(s0) - 1);
  const weekOf = (n) => Math.floor((n - (isoWeekday(n) - 1) - monday0) / 7) + 1;
  const counted = new Set((input.countedPeriods ?? [1, 2, 3, 4, 5, 6, 7]).map(pk).filter((p) => p !== pk(8)));   // 第 8 節固定不計
  const settings = input.subjectSettings ?? {};
  const versions = input.timetableVersions ?? [];
  const credited = creditOf(settings, versions, counted, input.creditRules);

  // 補課日：週六上某個星期幾的課
  const makeupOf = new Map();
  for (const m of input.dayMarks ?? []) if (m.type === 'makeup') makeupOf.set(m.date, Number(m.followWeekday));

  const versionAt = (iso) => {
    let pick = null;
    for (const v of versions) if (v.startDate <= iso && iso <= v.endDate && (!pick || v.startDate > pick.startDate)) pick = v;
    return pick;
  };
  const entryOf = (cell, odd) => {
    if (!cell) return null;
    const e = ('odd' in cell || 'even' in cell) ? (odd ? cell.odd : cell.even) : cell;
    return e && e.subject != null && String(e.subject).trim() !== '' ? String(e.subject).trim() : null;
  };
  /** 依課表（未調課）某天各節的科目 */
  const plain = (n) => {
    const out = new Map();
    if (n < s0 || n > s1) return out;
    const iso = isoOf(n);
    const wd = makeupOf.has(iso) ? makeupOf.get(iso) : isoWeekday(n);
    if (!(wd >= 1 && wd <= 5)) return out;
    const v = versionAt(iso);
    if (!v) return out;
    const row = v.cells?.[wd] ?? v.cells?.[String(wd)] ?? {};
    const odd = weekOf(n) % 2 !== 0;
    for (const [p, cell] of Object.entries(row)) {
      const s = entryOf(cell, odd);
      if (s) out.set(pk(p), s);
    }
    return out;
  };
  const actual = new Map();
  for (let n = s0; n <= s1; n++) actual.set(isoOf(n), plain(n));

  // 調課：待確認不套用；手動取消不套用。這一段刻意不引用 slips.js／schedule.js，獨立照同一套規則做一次。
  const given = (input.moves ?? []).filter((m) => !m.pending);
  // 一律以班級通知單為準：同一天發的教師聯，和班級通知單碰到同一節的列（連同接在一起的教師聯列）當作沒有
  const aside = new Set(given.filter((m) => m.classWins));
  const onPaper = given.filter((m) => !aside.has(m) && /#/.test(m.sheetId ?? '') && issuedOf(m) && m.from?.date && m.to?.date);
  const ends = (m) => [m.from, m.to].map((x) => `${issuedOf(m)}|${x.date}|${pk(x.period)}`);
  const official = onPaper.filter((m) => !/#師/.test(m.sheetId) && m.slip !== 'cancel');
  const starts = new Set(official.map((m) => ends(m)[0]));
  const touched = new Set(official.flatMap(ends));
  let left = onPaper.filter((m) => /#師/.test(m.sheetId));
  for (let before = -1; before !== left.length;) {
    before = left.length;
    left = left.filter((m) => {
      const isVoid = m.slip === 'cancel';
      if (isVoid ? !starts.has(ends(m)[0]) : !ends(m).some((x) => touched.has(x))) return true;
      aside.add(m);
      // 內容和班級通知單完全相同的列，兩端本來就在裡面
      if (!isVoid) for (const x of ends(m)) touched.add(x);
      return false;
    });
  }
  const live = given.filter((m) => !aside.has(m));
  // 撞節被取代、「整張不套用」的列本身不套用，但比先後時要算在內（它取代過的舊列不能復活，#289、#490）
  const unapplied = (m) => !!(m.autoReplacedBy || m.voided);
  const dropped = new Set();
  const spot = (x) => `${x.date}|${pk(x.period)}`;
  const dayOf = (m) => issuedOf(m) ?? m.orderDate ?? '￿';
  const nth = (m) => m.order ?? Number(/#師?(\d+)/.exec(m.sheetId ?? '')?.[1] ?? 0);
  const whole = (m) => m.from?.date && m.to?.date && m.from.period != null && m.to.period != null;
  // 依單分組，照「發單日 → 張次」排
  const bundles = new Map();
  live.forEach((m, i) => {
    const k = m.sheetId && m.sheetId !== '人工' ? [m.source ?? '', m.sheetId, m.className ?? '', m.slip === 'cancel' ? 'void' : ''].join('|') : `day ${dayOf(m)}`;
    (bundles.get(k) ?? bundles.set(k, { day: dayOf(m), no: nth(m), at: i, list: [] }).get(k)).list.push(m);
  });
  const sheets = [...bundles.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.no - b.no || a.at - b.at));
  // 更改／取消單：找重疊最多的較早單，停掉重疊列所在的整條換課鏈
  const earlier = [];
  const twins = new Set();
  for (const sh of sheets) {
    const rows = sh.list.filter((m) => whole(m) && !(m.cancelled && !cancelledBySlip(m) && m.slip !== 'cancel'));
    if (!rows.length) continue;
    const void_ = rows.some((m) => m.slip === 'cancel');
    const fix = !void_ && rows.some((m) => m.slip === 'correct' || /更改|更正/.test(m.note ?? ''));
    const undone = void_ && rows.some((m) => m.slipOff);   // 使用者按過「恢復」的取消單
    const print = [sh.day, void_, undone, fix, rows.find((m) => m.restated)?.restated ?? '', rows[0].slipNo ?? '', ...rows.map((m) => `${spot(m.from)}>${spot(m.to)}`).sort()].join();
    if (sh.day !== '￿' && twins.has(print)) { for (const m of rows) dropped.add(m); continue; }
    twins.add(print);
    if (void_ || fix) {
      const noted = rows.filter((m) => /更改|更正/.test(m.note ?? ''));
      const probe = fix && noted.length ? noted : rows;
      const overlap = (o) => !dropped.has(o) && probe.some((m) => spot(m.from) === spot(o.from) || spot(m.to) === spot(o.to));
      let target = null, most = 0;
      const mirror = (g, m) => [`${spot(g.from)}>${spot(g.to)}`, `${spot(g.to)}>${spot(g.from)}`].includes(`${spot(m.from)}>${spot(m.to)}`);
      // 取消單：先找整張內容都對得上的單（最近的一張；前面沒有，再看同一天發或沒寫發單日、排在後面的）
      if (void_) {
        const fits = (old) => [(m) => `${spot(m.from)}>${spot(m.to)}`, (m) => `${spot(m.to)}>${spot(m.from)}`]
          .some((turn) => rows.every((m) => old.some((g) => !dropped.has(g) && g.slip !== 'cancel' && `${spot(g.from)}>${spot(g.to)}` === turn(m))));
        const after = sheets.slice(sheets.indexOf(sh) + 1).filter((o) => o.day === sh.day || o.day === '￿').map((o) => o.list.filter((m) => whole(m) && !(m.cancelled && !cancelledBySlip(m))));
        target = earlier.filter(fits).at(-1) ?? after.find(fits) ?? null;
      }
      const exact = !!target;
      for (const old of exact ? [] : earlier) {
        const n = old.filter(overlap).length;
        if (n && n >= most) { target = old; most = n; }
      }
      // 取消單本身不調課；恢復過又沒有原單的才照單上寫的調
      if (void_ && !(undone && !target)) for (const m of rows) dropped.add(m);
      if (target && !undone) {
        const pool = target.filter((m) => !dropped.has(m));
        const gone = new Set(pool.filter(exact ? (g) => rows.some((m) => mirror(g, m)) : overlap));
        const touches = (m) => [...gone].some((g) => [spot(g.from), spot(g.to)].some((s) => s === spot(m.from) || s === spot(m.to)));
        for (let more = true; more;) {
          more = false;
          for (const m of pool) if (!gone.has(m) && touches(m)) { gone.add(m); more = true; }
        }
        // 另一聯（班級通知單／教師聯）：同一天發、碰到同一節的換課鏈一起取消
        if (void_) {
          const slipDay = issuedOf(target[0]) ?? target[0].orderDate, part = (m) => /#師/.test(m.sheetId ?? '');
          for (const o of slipDay ? sheets : []) {
            if (o.day !== slipDay || part(o.list[0]) === part(target[0])) continue;
            const rest = o.list.filter((m) => whole(m) && m.slip !== 'cancel' && !dropped.has(m) && !gone.has(m) && !(m.cancelled && !cancelledBySlip(m)));
            const linked = rest.filter((m) => [...gone].some((g) => spot(g.from) === spot(m.from) || spot(g.to) === spot(m.to)));
            for (let i = 0; i < linked.length; i++) for (const m of rest) if (!linked.includes(m) && [spot(m.from), spot(m.to)].some((x) => x === spot(linked[i].from) || x === spot(linked[i].to))) linked.push(m);
            for (const m of linked) gone.add(m);
          }
        }
        if (void_) for (const m of earlier.flat()) if (!dropped.has(m) && [...gone].some((g) => spot(g.from) === spot(m.from) && spot(g.to) === spot(m.to))) gone.add(m);   // 分在別的檔、內容相同的較早列
        for (const m of gone) dropped.add(m);
      }
    }
    earlier.push(rows);
  }
  // 同一原訂節次多筆時，改訂內容相同只算一次、內容不同由發單日較晚者覆蓋；同一天或沒寫發單日則後匯入的覆蓋。
  // 但中間若有別的單把課調進這一節（發單日較早），之後的單調的是「調進來的那一科」，不算覆蓋（分開比較）；
  // 除非單據科目就是之前從這一節調走的那一科：那是學校從原課表重發的單，要和之前那筆放在同一輪比較。
  const arrivals = new Map();   // 'date|p' -> 調入這一節的單的發單日
  for (const m of live) {
    if (dropped.has(m) || m.cancelled || !okDate(m.to?.date) || m.to.period == null) continue;
    const k = spot(m.to);
    arrivals.set(k, [...(arrivals.get(k) ?? []), { day: issuedOf(m), subject: m.subject, from: m }]);
  }
  const looksLike = (hint, name) => {
    const h = String(hint).replace(/\s/g, '');
    if (h === name) return true;
    let i = 0;
    for (const ch of name) if (ch === h[i]) i++;
    return i === h.length;
  };
  const glyph = (s) => String(s ?? '').replace(/\s/g, '').replace(/曆/g, '歷');
  const known2 = [['靈', '靈智教育'], ['數彈', '數學'], ['英作', '英文作文']];
  const sameCourse = (hint, name) => looksLike(glyph(hint), glyph(name)) || known2.some(([a, b]) => glyph(a) === glyph(hint) && glyph(b) === glyph(name));
  const groups = new Map();
  const departed = new Map();   // 'date|p' -> 已看過、從這一節調走的單 [{ day, subject, era }]（依發單日）
  const inOrder = live.map((m, i) => ({ m, i })).sort((a, b) => { const x = issuedOf(a.m) ?? '', y = issuedOf(b.m) ?? ''; return x < y ? -1 : x > y ? 1 : a.i - b.i; });
  for (const { m } of inOrder) {
    if (dropped.has(m) || (m.cancelled && !cancelledBySlip(m) && !unapplied(m))) continue;
    if (!okDate(m.from?.date) || !okDate(m.to?.date) || m.from.period == null || m.to.period == null) continue;
    const slot = spot(m.from);
    const d = issuedOf(m);
    const came = d ? (arrivals.get(slot) ?? []).filter((x) => x.day && x.day < d) : [];
    let era = came.length;
    if (came.length && m.subject) {
      const left = (departed.get(slot) ?? []).filter((x) => x.day && x.day < d && x.subject).reverse();
      let origin = left.find((x) => x.subject === m.subject);
      if (!origin && !came.some((x) => x.subject === m.subject)) origin = left.find((x) => looksLike(x.subject, m.subject) || looksLike(m.subject, x.subject));
      // 那一科中間又調回這一節的，之後調的是調回來的課，另算一輪
      if (origin && !came.some((x) => x.day >= origin.day && x.subject === origin.subject)) era = origin.era;
    }
    departed.set(slot, [...(departed.get(slot) ?? []), { day: d, subject: m.subject, era }]);
    const k = `${slot}|${era}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(m);
  }
  // 匯入先後：importSeq → 清單位置；內容與發單日都相同的，算第一次匯入的那筆（使用者確認改回的另算）
  const content = (m) => [spot(m.from ?? {}), cancelledBySlip(m) ? 'x' : spot(m.to ?? {}), issuedOf(m) ?? '', m.restated ?? '', m.slipNo ?? ''].join('>');
  const entered = new Map();
  live.forEach((m, i) => {
    const now = (m.importSeq ?? 0) * live.length + i;
    const k = content(m);
    if (!entered.has(k) || now < entered.get(k)) entered.set(k, now);
  });
  const enteredAt = (m) => entered.get(content(m));
  const paper = (m) => (m.sheetId ? [m.source ?? '', m.sheetId, m.className ?? '', m.paper ?? m.importSeq ?? ''].join('|') : m);
  // 一節多筆：先依「調去哪」分堆，每堆只留一筆代表；再看哪一堆最後被說到。
  // 有發單日的互比日期（同一天比匯入先後），沒寫的只能比匯入先後；重複列也是一次「說到」，不能丟掉再比。
  const aim = (m) => (cancelledBySlip(m) ? 'cancel' : spot(m.to));
  const day = (m) => issuedOf(m) ?? '';
  /** 同樣有寫日期：日期大的贏，同一天看匯入序；回傳正數＝x 贏 */
  const rankDated = (x, y) => (day(x) === day(y) ? enteredAt(x) - enteredAt(y) : day(x) < day(y) ? -1 : 1);
  const champion = (list) => {
    const withDay = list.filter((m) => day(m)).sort(rankDated).at(-1);
    const without = list.filter((m) => !day(m)).sort((x, y) => enteredAt(x) - enteredAt(y)).at(-1);
    if (!withDay) return { best: null, winner: without };
    return { best: withDay, winner: without && enteredAt(without) > enteredAt(withDay) ? without : withDay };
  };
  for (const [key, g] of groups) {
    if (g.length < 2) continue;
    const piles = new Map();
    for (const m of g) { if (!piles.has(aim(m))) piles.set(aim(m), []); piles.get(aim(m)).push(m); }
    const face = new Map();   // 改訂時段 → 代表列：發單日最晚；同一天時使用者確認改回的那筆，其次先出現的
    for (const [sig, pile] of piles) {
      // 代表列要能套用：不套用的列只有在沒有別列時才當代表
      const ready = pile.filter((m) => !unapplied(m));
      let chosen = (ready.length ? ready : pile)[0];
      for (const m of (ready.length ? ready : pile).slice(1)) {
        if (day(m) > day(chosen) || (day(m) === day(chosen) && (m.restated ?? 0) > (chosen.restated ?? 0))) chosen = m;
      }
      face.set(sig, chosen);
      for (const m of pile) if (m !== chosen) dropped.add(m);
    }
    const open = [...face.keys()].filter((sig) => face.get(sig).sheetId !== '人工');
    if (open.length < 2) continue;
    const listed = (sig) => piles.get(sig).filter((m) => m.sheetId !== '人工');
    const { best, winner } = champion(open.flatMap(listed));
    const slot = key.slice(0, key.lastIndexOf('|'));
    const rivals = (arrivals.get(slot) ?? []).filter((x) => x.day === issuedOf(winner) && paper(x.from) !== paper(winner));
    for (const sig of open) {
      if (sig === aim(winner)) continue;
      const said = listed(sig);
      if (best && said.every((m) => day(m) && day(m) < day(best))) { dropped.add(face.get(sig)); continue; }
      const strongest = champion(said.filter((m) => !day(m) || !best || day(m) >= day(best))).winner;
      if (enteredAt(winner) <= enteredAt(strongest) || paper(winner) === paper(strongest)) continue;
      const sameCourseAsOld = !rivals.length || (!!winner.subject && !!strongest.subject && (winner.subject === strongest.subject
        || (!rivals.some((x) => x.subject === winner.subject) && (looksLike(winner.subject, strongest.subject) || looksLike(strongest.subject, winner.subject)))));
      if (sameCourseAsOld) dropped.add(face.get(sig));
    }
  }
  // 一張單可以同時講很多事：只有被取代的列失效，其餘照套（#490）
  for (const m of live) if (unapplied(m)) dropped.add(m);
  // 一張一張套用；同一張先全部移出再全部移入（同張裡調進來又調走的最後取）。
  // 每節記下「在這一節的科目」清單（通常一科），每一科帶著它原本排課的日期與節次（追週末補課、跨計入節次用）
  const here = new Map();   // 'date|p' -> [{subject, root, rootP}]
  // 早於最早版本的日期：調課的科目用最早那一版推定
  let first = null;
  for (const v of versions) if (!first || v.startDate < first.startDate) first = v;
  const guess = (iso, p) => {
    const n = dayNo(iso);
    const wd = makeupOf.has(iso) ? makeupOf.get(iso) : isoWeekday(n);
    if (!first || iso >= first.startDate || versionAt(iso) || !(wd >= 1 && wd <= 5)) return null;
    const row = first.cells?.[wd] ?? first.cells?.[String(wd)] ?? {};
    const hit = Object.entries(row).find(([key]) => pk(key) === p);
    return hit ? entryOf(hit[1], weekOf(n) % 2 !== 0) : null;
  };
  const at = (iso, p) => {
    const k = `${iso}|${p}`;
    if (!here.has(k)) {
      const s = actual.get(iso).get(p) ?? guess(iso, p);
      here.set(k, s ? [{ subject: s, root: iso, rootP: p }] : []);
    }
    return here.get(k);
  };
  const usable = (m) => {
    if (dropped.has(m) || m.cancelled || !okDate(m.from?.date) || !okDate(m.to?.date) || m.from?.period == null || m.to?.period == null) return false;
    const fd = dayNo(m.from.date), td = dayNo(m.to.date);
    return fd >= s0 && fd <= s1 && td >= s0 && td <= s1;
  };
  for (const sh of sheets) {
    const rows = sh.list.filter(usable);
    const moving = [];
    const take = (m) => {
      const list = at(m.from.date, pk(m.from.period));
      if (!list.length) return;
      let i = list.length - 1;
      if (list.length > 1 && m.subject) {
        let j = list.findIndex((x) => x.subject === m.subject);
        if (j < 0) j = list.findIndex((x) => sameCourse(m.subject, x.subject));
        if (j >= 0) i = j;
      }
      moving.push({ m, item: list.splice(i, 1)[0] });
    };
    const put = () => { for (const { m, item } of moving.splice(0)) at(m.to.date, pk(m.to.period)).push(item); };
    const wait = [];
    for (const m of rows) {
      if (at(m.from.date, pk(m.from.period)).length || !rows.some((o) => o !== m && spot(o.to) === spot(m.from))) take(m);
      else wait.push(m);
    }
    put();
    for (const m of wait) { take(m); put(); }
  }
  /** 週末補課：這一節的課原本排在週六、週日 */
  const makeupAt = new Set();
  for (const [k, list] of here) {
    const [iso, p] = k.split('|');
    if (!list.length) { actual.get(iso).delete(p); continue; }
    const top = list[list.length - 1];
    actual.get(iso).set(p, top.subject);
    if (isoWeekday(dayNo(top.root)) >= 6) makeupAt.add(k);
  }
  for (const [iso, day] of actual) {
    for (const p of day.keys()) if (!here.has(`${iso}|${p}`) && isoWeekday(dayNo(iso)) >= 6) makeupAt.add(`${iso}|${p}`);
  }

  // 扣除標記（含始業式、休業式）。單筆指定（mark.actual）：「到校都算」照指定，沒有照類別勾選；「照學分算」不扣
  const known = new Set([...BUILTIN_MARKS, ...Object.keys(input.markTypes ?? {})]);
  const rules = { ...RULES, ...(input.modeRules ?? {}) };
  const marks = new Map();
  let forced = false;   // 有任何一筆指定「要扣」
  const mark = (iso, type, periods, pin) => {
    if (pin === true) forced = true;
    if (!marks.has(iso)) marks.set(iso, []);
    marks.get(iso).push({ type, periods, pin: typeof pin === 'boolean' ? pin : null });
  };
  for (const m of input.dayMarks ?? []) {
    if (m.type === 'makeup' || !known.has(m.type)) continue;
    if (!okDate(m.date) || (m.endDate && !okDate(m.endDate))) continue;
    for (let n = Math.max(s0, dayNo(m.date)); n <= Math.min(s1, dayNo(m.endDate ?? m.date)); n++) mark(isoOf(n), m.type, null, m.actual);
  }
  for (const m of input.periodMarks ?? []) {
    const type = m.kind ?? 'activity';
    if (!known.has(type)) continue;
    if (!okDate(m.date) || !m.periods?.length || (m.endDate && m.endDate !== m.date)) continue;   // 引擎會列錯誤、整班暫停判定
    mark(m.date, type, new Set((m.periods ?? []).map(pk)), m.actual);
    // 考完就放學：比最後一節考試晚的節次（到第 9 節）當假日。沒寫 dismiss 時，考試全在上午就當考完放學（獨立寫法，不引用引擎）
    const top = Math.max(...m.periods.map(Number).filter((n) => !Number.isNaN(n)));
    const amEnd = Number.isInteger(input.amLast) && input.amLast >= 1 && input.amLast <= 6 ? input.amLast : 4;
    if (type === 'exam' && (m.dismiss === true || (m.dismiss == null && top <= amEnd))) {
      const rest = [];
      for (let p = top + 1; p <= 9; p++) rest.push(pk(p));
      if (rest.length) mark(m.date, 'holiday', new Set(rest), m.actual);
    }
  }
  const all = [...(input.dayMarks ?? []), ...(input.periodMarks ?? [])];
  const cer = input.ceremonies ?? {};
  // 上午到第幾節（停課半天與休業式共用的分界）
  const amLast = Number.isInteger(input.amLast) && input.amLast >= 1 && input.amLast <= 6 ? input.amLast : 4;
  const morning = Array.from({ length: amLast }, (_, i) => i + 1);
  // 行事曆沒有始業式／休業式時自動產生；節次沒寫＝預設（第 1～3 節／上午），空的＝全日
  for (const [type, fallback, preset] of [['opening', sem.startDate, [1, 2, 3]], ['closing', sem.endDate, morning]]) {
    const c = cer[type];
    if (c === false || all.some((m) => (m.type ?? m.kind) === type)) continue;
    const d = c?.date ?? fallback;
    const list = c?.periods === undefined ? preset : c.periods;
    if (okDate(d) && dayNo(d) >= s0 && dayNo(d) <= s1) mark(d, type, list?.length ? new Set(list.map(pk)) : null, c?.actual);
  }
  // 休業式只上半天：那天下午沒有課。有「休業式」標記看標記的日子，否則看自動列的日期（停用時看學期的休業式日期）
  const closingDays = new Set();
  const closingMarks = all.filter((m) => (m.type ?? m.kind) === 'closing');
  for (const m of closingMarks.length ? closingMarks : [{ date: cer.closing?.date ?? sem.endDate }]) {
    if (!okDate(m.date) || (m.endDate && !okDate(m.endDate))) continue;
    for (let n = Math.max(s0, dayNo(m.date)); n <= Math.min(s1, dayNo(m.endDate ?? m.date)); n++) closingDays.add(isoOf(n));
  }
  const noClassAt = (iso, p) => closingDays.has(iso) && Number(p) > amLast && Number(p) <= 7;
  const marksOn = (iso, p) => (marks.get(iso) ?? []).filter((m) => m.periods === null || m.periods.has(p));
  const takesOff = (m, mode) => (mode !== 'loose' && m.pin !== null ? m.pin : rules[mode].includes(m.type));

  // 調課跨過計入節次（使用者 2026-12-29／30：分子分母同一個標準）：原訂（週一到週五）在計入節次、現在不在＝分母扣；
  // 原訂在不計節次、現在落在計入節次＝那一節整堂不收（分子分母都不算）。休業式中午以後不算計入節次
  const counts = (iso, p) => counted.has(p) && !noClassAt(iso, p);
  /** 這五天天天有課表，而且不是同一版（使用者 2026-12-30：換課表那一週照實際節數） */
  const changesTable = (days) => {
    const tables = days.map((n) => versionAt(isoOf(n)));
    return tables.every(Boolean) && tables.some((v) => v !== tables[0]);
  };
  /** 這一節原本的位置有沒有算在那一週的基準裡：照實際上課日算的零星週是數原始課表，版本推定的原訂節次不在裡面 */
  const inBasis = (item) => {
    if (fixedWeeks || rule !== 'partialActual') return true;
    const day = dayNo(item.root);
    const monday = monday0 + (weekOf(day) - 1) * 7;
    const days = [0, 1, 2, 3, 4].map((d) => monday + d);
    const full = days.every((n) => n >= s0 && n <= s1) && !changesTable(days);
    return full || plain(day).get(item.rootP) === item.subject;
  };
  const crossed = new Map();   // 科目 → 調出的週次（每節一筆）
  const trips = new Map();   // 科目 → [原週次, 現在週次]：調到別週而兩頭都算節數的（轉入、休學用）
  const fromUncounted = new Set();   // 'date|p'：調進計入節次的不計節次課
  for (const [k, list] of here) {
    const [iso, p] = k.split('|');
    if (counts(iso, p)) {
      const to = weekOf(dayNo(iso));
      for (const item of list) {
        const day = dayNo(item.root);
        const from = weekOf(day);
        if (from === to || isoWeekday(day) > 5 || !credited(item.subject) || !counts(item.root, item.rootP) || !inBasis(item)) continue;
        (trips.get(item.subject) ?? trips.set(item.subject, []).get(item.subject)).push([from, to]);
      }
      // 同節多課只看排在上面的那一科
      const top = list[list.length - 1];
      if (top && !counts(top.root, top.rootP)) fromUncounted.add(k);
      continue;
    }
    for (const item of list) {
      const day = dayNo(item.root);
      if (isoWeekday(day) > 5 || !credited(item.subject) || !counts(item.root, item.rootP)) continue;
      if (!inBasis(item)) continue;
      (crossed.get(item.subject) ?? crossed.set(item.subject, []).get(item.subject)).push(weekOf(day));
    }
  }
  const awayOf = (subject, week) => (crossed.get(subject) ?? []).filter((w) => week == null || w === week).length;

  // 各科每一節在各模式是否上課
  const sessions = new Map();   // subject -> Map('date|p' -> {broad,loose})
  for (const [iso, day] of actual) {
    for (const [p, subject] of day) {
      // 休業式中午以後學期結束；不計節次調進來的那一堂不收
      if (!counted.has(p) || !credited(subject) || noClassAt(iso, p) || fromUncounted.has(`${iso}|${p}`)) continue;
      const here = marksOn(iso, p);
      const inMode = {};
      for (const mode of MODES) inMode[mode] = !here.some((m) => takesOff(m, mode));
      if (!sessions.has(subject)) sessions.set(subject, new Map());
      inMode.makeup = makeupAt.has(`${iso}|${p}`);
      sessions.get(subject).set(`${iso}|${p}`, inMode);
    }
  }

  // 學分：設定優先；否則每個課表版本、單雙週的每週節數都一樣才採用
  const creditsOf = (subject) => {
    const set = settings[subject]?.credits;
    if (set != null) return Number.isInteger(set) && set >= 0 ? set : null;
    const seen = new Set();
    const lasting = new Set();   // 不含短期補充課表（有結束日、早於休業式）
    for (const v of versions) {
      if ((v.endDate || '9999-12-31') < (sem.startDate || '0000-01-01') || (v.startDate || '0000-01-01') > (sem.endDate || '9999-12-31')) continue;
      let odd = 0, even = 0;
      for (const row of Object.values(v.cells ?? {})) {
        for (const [p, cell] of Object.entries(row ?? {})) {
          if (!counted.has(pk(p)) || !cell) continue;
          if ('odd' in cell || 'even' in cell) {
            if (cell.odd?.subject?.trim() === subject) odd++;
            if (cell.even?.subject?.trim() === subject) even++;
          } else if (cell.subject?.trim() === subject) { odd++; even++; }
        }
      }
      if (odd !== even) return null;
      seen.add(odd);
      if (!(v.endsAtSemesterEnd === false && v.endDate && v.endDate < sem.endDate)) lasting.add(odd);
    }
    if (seen.size > 1 && lasting.size === 1 && !lasting.has(0)) return [...lasting][0];   // 只有短期補充版不同（#320）
    // 每個版本都要有、而且節數一樣；有版本是 0 節就無法推算
    return seen.size === 1 && !seen.has(0) ? [...seen][0] : null;
  };
  const weeks = fixedWeeks ? sem.weekCount : weekOf(s1) - weekOf(s0) + 1;
  /** 某科某週的基準節數：完整週＝學分；零星週（含休業式那一週）、換課表那一週按週一到週五的課表實際節數 */
  const allotOf = (subject, cr, w) => {
    if (fixedWeeks || rule === 'whole') return cr;
    const monday = monday0 + (w - 1) * 7;
    const days = [0, 1, 2, 3, 4].map((d) => monday + d);
    const full = days.every((n) => n >= s0 && n <= s1);
    let held = 0, cut = 0;
    for (const n of days) {
      for (const [p, s] of plain(n)) {
        if (s !== subject || !counted.has(p)) continue;
        if (noClassAt(isoOf(n), p)) cut++;
        else held++;
      }
    }
    return full && !changesTable(days) ? cr - Math.min(cr, cut) : held;
  };
  const baseOf = (subject, cr) => {
    let sum = 0;
    for (let i = 0; i < weeks; i++) sum += allotOf(subject, cr, weekOf(s0) + i);
    return sum;
  };

  const totals = new Map();
  const info = new Map();   // 科目 → 學分、各模式有沒有加回補課（算轉入、休學學生的應出席節數用）
  for (const [subject, list] of sessions) {
    const cr = bySlots ? null : creditsOf(subject);
    const t = {};
    // 學分制：學分×週數 − 被扣掉的節 ＋ 週末補課節（只在有扣除項目的模式加回；使用者 2026-12-15 定案）
    const extra = [...list.values()].filter((x) => x.makeup).length;
    for (const mode of MODES) {
      const held = [...list.values()].filter((x) => x[mode]).length;
      const anyOff = rules[mode].length > 0 || (mode !== 'loose' && forced);
      t[mode] = cr == null ? held : baseOf(subject, cr) - awayOf(subject) - (list.size - held) + (anyOff ? extra : 0);
    }
    totals.set(subject, t);
    info.set(subject, { cr, addsMakeup: Object.fromEntries(MODES.map((m) => [m, cr == null || rules[m].length > 0 || (m !== 'loose' && forced)])) });
  }

  // 轉入、休學（使用者 2026-12-26）：分子分母只算在校期間
  const firstWeek = weekOf(s0);
  /** 這位學生某天是否在校；沒填日期或日期有錯＝全學期在校 */
  const attends = (st) => {
    const { enrolledFrom: from, suspendFrom: a, suspendTo: b } = st;
    const bad = [from, a, b].some((d) => d && !okDate(d)) || (a && b && b < a);
    if (bad || !(from || a || b)) return null;
    return (iso) => !(from && iso < from) && !((a || b) && (!a || iso >= a) && (!b || iso <= b));
  };
  const totalsFor = (subject, here) => {
    const list = sessions.get(subject);
    const { cr, addsMakeup } = info.get(subject);
    const out = {};
    for (const mode of MODES) {
      const weekly = new Map();   // 週次 → { deducted, makeup, inside, held }
      const of = (w) => (weekly.get(w) ?? weekly.set(w, { deducted: 0, makeup: 0, inside: 0, held: 0 }).get(w));
      if (cr != null) for (let i = 0; i < weeks; i++) of(firstWeek + i);
      for (const w of crossed.get(subject) ?? []) of(w);
      const net = new Map();   // 週次 → 移入減移出
      for (const [from, to] of trips.get(subject) ?? []) {
        of(from); of(to);
        net.set(from, (net.get(from) ?? 0) - 1);
        net.set(to, (net.get(to) ?? 0) + 1);
      }
      let held = 0;
      for (const [key, x] of list) {
        const iso = key.split('|')[0];
        const w = of(weekOf(dayNo(iso)));
        if (here(iso)) w.inside++;
        if (x.makeup && addsMakeup[mode]) w.makeup++;
        if (!x[mode]) { w.deducted++; continue; }
        if (here(iso)) held++;
        else if (!x.makeup || addsMakeup[mode]) w.held++;
      }
      if (cr == null) { out[mode] = held; continue; }
      let removed = 0;
      for (const [w, x] of weekly) {
        const monday = monday0 + (w - 1) * 7;
        const days = [0, 1, 2, 3, 4].map((d) => monday + d).filter((n) => n >= s0 && n <= s1);
        const away = days.length > 0 && !x.inside && days.every((n) => !here(isoOf(n)));
        const allot = w >= firstWeek && w < firstWeek + weeks ? allotOf(subject, cr, w) : 0;
        // 整週不在校：拿掉的是「現在落在這一週」的節數，跨週調進來的要算、調出去的不算
        removed += away ? allot + (net.get(w) ?? 0) - awayOf(subject, w) - x.deducted + x.makeup : x.held;
      }
      out[mode] = Math.max(0, totals.get(subject)[mode] - removed);
    }
    return out;
  };

  // 學生：同一節重複登記以第一筆為準；學期外、沒課、不計入節次、無學分科目、不計入假別都不算
  const students = new Map();
  const tallies = new Map();   // 學生 → 曠課累計節數
  for (const st of input.students ?? []) {
    let tally = 0;
    const n = new Map([...sessions.keys()].map((s) => [s, Object.fromEntries(MODES.map((m) => [m, { noExclusion: 0, majorExcluded: 0 }]))]));
    const seen = new Set();
    const here = attends(st);
    for (const a of input.absences ?? []) {
      if (a.studentId !== st.id || a.superseded) continue;   // 被缺曠檔取代的手動登記不算
      const type = leaveCode(a.type);
      const p = a.period == null ? null : pk(a.period);
      if (!okDate(a.date) || p == null || p === '' || !type) continue;
      const key = `${a.date}|${p}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (a.activitySkipped) continue;   // 活動上的曠課登記設為不計
      if (input.asOf && a.date > input.asOf) continue;   // 今天以後的是預排請假，還沒缺課
      const d = dayNo(a.date);
      if (d < s0 || d > s1) continue;
      if (here && !here(a.date)) continue;
      // 曠課累計：全部科目，含沒對到科目的節次；第 0、8、9 節不算（學校自訂計入節次時只算那幾節）。
      // 不看分母：不計節次調進來的那一堂，曠課照算（使用者 2026-12-31）。休業式中午以後沒有課
      const inTally = input.countedPeriods ? !/^\d+$/.test(p) || counted.has(p) : !['0', '8', '9'].includes(p);
      if (TALLIED.includes(type) && inTally && !noClassAt(a.date, p)) tally++;
      const subject = actual.get(a.date)?.get(p);
      if (!subject || !counted.has(p) || noClassAt(a.date, p) || !credited(subject) || !COUNTED.includes(type) || fromUncounted.has(key)) continue;
      const inMode = sessions.get(subject).get(key);
      for (const mode of MODES) {
        if (!inMode[mode]) continue;
        n.get(subject)[mode].noExclusion++;
        if (!(type === 'personal' && a.majorEvent)) n.get(subject)[mode].majorExcluded++;
      }
    }
    const out = new Map();
    for (const [subject, byMode] of n) {
      const r = {};
      const mine = here ? totalsFor(subject, here) : totals.get(subject);
      for (const mode of MODES) {
        r[mode] = {};
        for (const v of VARIANTS) {
          const total = mine[mode];
          const numerator = byMode[mode][v];
          r[mode][v] = { total, numerator, reached: total > 0 && numerator * 3 >= total };
        }
      }
      out.set(subject, r);
    }
    students.set(st.id, out);
    tallies.set(st.id, tally);
  }
  return { skipped: null, totals, students, tallies, sessions, moved: new Set(here.keys()) };
}

/**
 * 用第二套算法驗算 computeClass 的結果。
 * @returns {{ skipped: string|null, ok: boolean, checked: number, mismatches: object[] }}
 *   mismatches：{ kind:'subjects'|'total'|'student'|'absentTotal', subject?, studentId?, mode?, variant?, expected, actual, message }
 *   checked：比對過的數字個數
 */
export function crossCheck(rawInput, result) {
  const input = canonicalInput(rawInput);   // 和引擎一樣先把同一科的不同寫法併成一種
  const me = recompute(input);
  if (me.skipped) return { skipped: me.skipped, ok: true, checked: 0, mismatches: [] };
  const mismatches = [];
  let checked = 0;
  const engineSubjects = new Map((result.subjects ?? []).map((s) => [s.subject, s]));
  for (const subject of new Set([...me.totals.keys(), ...engineSubjects.keys()])) {
    const mine = me.totals.get(subject);
    const theirs = engineSubjects.get(subject);
    if (!mine || !theirs) {
      mismatches.push({ kind: 'subjects', subject, expected: !!mine, actual: !!theirs, message: `${subject}：第二套算法${mine ? '有' : '沒有'}這一科，計算引擎${theirs ? '有' : '沒有'}` });
      continue;
    }
    for (const mode of MODES) {
      checked++;
      if (mine[mode] !== theirs.totals[mode]) {
        mismatches.push({ kind: 'total', subject, mode, expected: mine[mode], actual: theirs.totals[mode], message: `${subject}（${MODE_LABELS[mode]}）應出席節數：第二套算法 ${mine[mode]}，計算引擎 ${theirs.totals[mode]}` });
      }
    }
  }
  for (const st of result.students ?? []) {
    const mine = me.students.get(st.student.id);
    if (!mine) continue;
    const tally = me.tallies.get(st.student.id);
    checked++;
    if (tally !== st.absentTotal) {
      mismatches.push({ kind: 'absentTotal', studentId: st.student.id, expected: tally, actual: st.absentTotal, message: `${st.student.name ?? st.student.id} 曠課累計：第二套算法 ${tally} 節，計算引擎 ${st.absentTotal} 節` });
    }
    for (const sr of st.subjects) {
      const m = mine.get(sr.subject);
      if (!m) continue;
      for (const mode of MODES) for (const v of VARIANTS) {
        const a = m[mode][v];
        const b = sr.modes[mode][v];
        checked += 3;
        if (a.total !== b.total || a.numerator !== b.numerator || a.reached !== b.reached) {
          mismatches.push({
            kind: 'student', studentId: st.student.id, subject: sr.subject, mode, variant: v,
            expected: a, actual: { total: b.total, numerator: b.numerator, reached: b.reached },
            message: `${st.student.name ?? st.student.id} ${sr.subject}（${MODE_LABELS[mode]}${v === 'majorExcluded' ? '、重大事假除外' : ''}）：第二套算法 ${a.numerator}／${a.total}，計算引擎 ${b.numerator}／${b.total}`,
          });
        }
      }
    }
  }
  // 追查用：差在哪一步、哪一天哪一節（課表／調課／行事曆扣除／缺曠對應）
  for (const m of mismatches) {
    if (m.kind === 'subjects') { m.step = '課表'; m.where = []; continue; }
    if (m.kind === 'absentTotal') { m.step = '曠課累計'; m.where = []; continue; }
    m.where = slotDiffs(me, engineSubjects.get(m.subject), m.subject, m.mode);
    m.step = m.where[0]?.step ?? (m.kind === 'student' && m.expected.total === m.actual.total ? '缺曠對應' : '週數與學分換算');
  }
  return { skipped: null, ok: mismatches.length === 0, checked, mismatches };
}

/** 兩套算法在某科的逐節清單哪裡不同 */
function slotDiffs(me, theirs, subject, mode) {
  const mine = me.sessions.get(subject) ?? new Map();
  const eng = new Map((theirs?.sessions ?? []).map((x) => [`${x.date}|${pk(x.period)}`, x]));
  const out = [];
  for (const key of new Set([...mine.keys(), ...eng.keys()])) {
    const a = mine.get(key);
    const b = eng.get(key);
    if (a && b && !!a[mode] === !!b.inMode[mode]) continue;
    const [date, period] = key.split('|');
    out.push({ date, period, second: !!a?.[mode], engine: !!b?.inMode[mode], step: a && b ? '行事曆不上課' : me.moved.has(key) || b?.move ? '調課' : '課表' });
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || Number(x.period) - Number(y.period));
}
