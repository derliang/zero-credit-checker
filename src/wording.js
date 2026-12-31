// 全站共用的用詞。網頁、報表、預警單都從這裡取，不各寫一份。
import { halfDayPeriods } from './constants.js';
//
// 「還差幾節達 0 學分」（使用者 2026-12-29）：再缺幾節就達到 1/3、這科 0 學分。引擎的 remaining 是再缺幾節仍不達，
// 門檻＝ceil(應出席節數/3)，remaining＝門檻−1−已缺，所以還差幾節＝remaining＋1。
// 不寫「還可以缺幾節」這類說法（像是鼓勵缺課）。已達的科目照原本寫「已達」。

export const GAP_HEAD = '還差幾節達 0 學分';
/** 再缺 1 節就達時的格子寫法 */
export const LAST_ONE = '還差 1 節';

/**
 * 資料表欄名詞表（DESIGN.md §53.4）：畫面、手機 data-label、title、aria-label、報表同一個詞。
 * 下面幾個數是不同的東西，不可混用：事曠累計、計入缺課節數、缺課節數、計入 1/3、符合缺課條件。
 */
export const TERMS = Object.freeze({
  leaveAbsent: '事曠累計',        // 學生的事假＋曠課＋缺（第 1～7 節，全部科目）
  inSubjects: '計入缺課節數',     // 其中依課表落到有學分科目的節數（§39.5 取代「列入各科」）
  missed: '缺課節數',             // 某一科的缺課（1/3 的分子）
  counts: '計入 1/3',             // 每筆紀錄的是非欄（✓／—）
  eligible: '符合缺課條件',       // 假別與節次符合（只在缺曠檢核頁）
  verify: '驗算',                 // 核對結果
  status: '狀態',                 // 這筆有沒有效
  source: '來源',                 // 資料從哪來
  dateRange: '適用期間',
  deducted: '扣掉節數',
  expected: '應出席節數',
  ratio: '缺課比例',
  week: '週次',                   // 格內寫數字；日期一律附星期（fmtDate 預設）
  actions: '操作',
});

/** 計入節次 → 「第 1～7 節」（連續數字）或「第 1、2、4 節」「第 1～7、午休 節」 */
export function periodsText(periods) {
  const list = [...new Set((periods ?? []).map((p) => String(p).trim()).filter(Boolean))];
  if (!list.length) return '第 1～7 節';
  const nums = list.filter((p) => /^\d+$/.test(p)).map(Number).sort((x, y) => x - y);
  const others = list.filter((p) => !/^\d+$/.test(p));
  const runs = [];
  for (const n of nums) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  const parts = [
    ...runs.flatMap(([a, b]) => (b - a >= 2 ? [`${a}～${b}`] : a === b ? [String(a)] : [String(a), String(b)])),
    ...others,
  ];
  return `第 ${parts.join('、')} 節`;
}

/** 休業式（停課半天）的下午是哪幾節：依「上午到第幾節」設定 → 「第 5～7 節」 */
export const pmText = (amLast) => periodsText(halfDayPeriods(amLast).pm);
/** 門檻分數：{numerator:1, denominator:4} → 「1/4」 */
export const ratioText = (f) => `${f.numerator}/${f.denominator}`;
/** 「缺」是本校缺曠系統的暫記代碼，不是法定假別（#246） */
export const MISSING_RULE = '「缺」是暫記、還沒完成請假或轉曠的紀錄，依本校規定先算缺課；完成請假或轉曠後結果可能改變';

/** 再缺幾節就達 1/3（remaining＋1）；沒有數字回 null */
export const gapOf = (remaining) => (Number.isInteger(remaining) && remaining >= 0 ? remaining + 1 : null);

/** 表格格子（欄名已寫「還差幾節達 0 學分」）：「3 節」，差 1 節寫「還差 1 節」 */
export const gapCell = (remaining) => { const g = gapOf(remaining); return g == null ? '—' : g === 1 ? LAST_ONE : `${g} 節`; };

/** 句子與清單短句：「還差 3 節達 0 學分」 */
export const gapSentence = (remaining) => { const g = gapOf(remaining); return g == null ? '' : `還差 ${g} 節達 0 學分`; };

// 調課跨過「計入節次」界線時的說法（使用者 2026-12-29／30：分子分母同一個標準）：原訂或調課後任一邊是不計節次，
// 那一堂不算授課、也不算缺課。調出的從應出席節數扣掉；調入的本來就沒算進去，只在說明裡寫出來。
export const MOVED_OUT_LABEL = '調到不計節次';
export const MOVED_IN_LABEL = '不計節次調入';
export const MOVED_IN_REASON = '不算授課、也不算缺課';
/** 調進來那一節的曠課、缺仍要算第 26 條曠課累計（#313） */
export const MOVED_IN_TALLY = '曠課仍算進曠課累計';
/** 公式下方的一句：調進來的那一節為什麼沒有列進公式 */
export const MOVED_IN_NOTE = `從不計節次調進來的課${MOVED_IN_REASON}`;
/**
 * 應出席節數的公式（使用者 2026-12-30：扣除項目依目前勾選逐項列出，含自訂類別，不寫死）。
 * labels＝這個算法勾選的類別名稱；休業式下午、調到不計節次是固定規則；週末補課只在有扣除類別時加回（和引擎一致）。
 */
export const denominatorFormula = (labels) => `學分 × 週數${labels.map((l) => ` − ${l}`).join('')} − 休業式下午 − ${MOVED_OUT_LABEL}${labels.length ? ' ＋ 週末補課' : ''}`;
/** 算式裡的那一項：「 − 調到不計節次 1」；0 回傳空字串 */
export const movedText = (out) => (out ? ` − ${MOVED_OUT_LABEL} ${out}` : '');
/** 週次明細：和不在校週之間的跨週調課（轉入、休學學生）。正數＝移入這一週 */
export const shiftedText = (n) => `跨週調課${n > 0 ? '移入' : '移出'} ${Math.abs(n)} 節`;
/**
 * 一科的調出／調入逐筆說明（畫面與報表共用）：「調到不計節次：12/4 第3節→12/4 第8節」。
 * s＝引擎的科目結果（movedOut／movedIn）；pick 篩要哪幾筆；fmt 把日期寫成顯示格式。
 */
export const movedNotes = (s, pick, fmt) => [[MOVED_OUT_LABEL, s.movedOut], [`${MOVED_IN_LABEL}（${MOVED_IN_REASON}）`, s.movedIn]]
  .flatMap(([label, list]) => (list ?? []).filter(pick).map((m) => `${label}：${fmt(m.date)} 第${m.period}節→${fmt(m.toDate)} 第${m.toPeriod}節`));
/** 檢核結果頁列科目的寫法：「數學（4 學分）」；算不出學分時只寫科目名 */
export const subjectLabel = (name, credits) => (credits == null ? name : `${name}（${credits} 學分）`);
/**
 * 缺課比例的白話寫法（使用者 2026-12-31：取代「× 3 ≥」算式）。達不達標看 reached（引擎的整數比：缺×3≥應出席），
 * 不用百分比判斷；百分比無條件捨去到一位，未達時不會顯示成超過。reached＝null（暫停判定）只寫比例。
 */
export const ratioPercent = (numerator, total) => `${(Math.floor((numerator * 1000) / total) / 10).toFixed(1)}%`;
export const thirdText = (numerator, total, reached) => `缺 ${numerator} 節 ÷ 應出席 ${total} 節 ＝ ${ratioPercent(numerator, total)}${reached == null ? '' : `，${reached ? '已達' : '未達'} 33.3%（門檻 ${Math.ceil(total / 3)} 節）`}`;
