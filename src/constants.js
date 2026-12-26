// 規則常數。凡是使用者可能要改的，都可由輸入資料覆寫。

/** 假別代碼與中文名稱 */
export const LEAVE_TYPES = Object.freeze({
  absent: '曠課',
  personal: '事假',
  sick: '病假',
  official: '公假',
  bereavement: '喜喪假',
  menstrual: '生理假',
  wellbeing: '身心調適假',
  maternity: '產假／育嬰假',
  disaster: '天災假',
  missing: '缺',
  late: '遲到',
  early: '早退',
  self: '自',
  other: '其他',
});

/** 計入 1/3 的假別 */
export const COUNTED_LEAVE_TYPES = Object.freeze(['absent', 'personal', 'missing']);

/** 中文名稱（含常見寫法）→ 代碼 */
const LEAVE_ALIASES = {
  曠課: 'absent', 曠: 'absent',
  事假: 'personal', 事: 'personal',
  病假: 'sick', 病: 'sick',
  公假: 'official', 公: 'official',
  喜喪假: 'bereavement', 喪假: 'bereavement', 婚假: 'bereavement', 喜喪: 'bereavement', 喪: 'bereavement',
  生理假: 'menstrual', 生理: 'menstrual',
  // 高級中等學校學生學習評量辦法第24條列出的假別，都不計入 1/3；只認名稱，學校代碼未確認前不猜單字
  身心調適假: 'wellbeing', 身心調適: 'wellbeing',
  '產假／育嬰假': 'maternity', 產假: 'maternity', 產前假: 'maternity', 娩假: 'maternity', 分娩假: 'maternity', 流產假: 'maternity', 陪產假: 'maternity', 陪產檢及陪產假: 'maternity', 育嬰假: 'maternity',
  天災假: 'disaster', 天災: 'disaster', 颱風假: 'disaster',
  缺: 'missing', 缺席: 'missing',
  遲到: 'late', 遲: 'late',
  早退: 'early', 早: 'early',
  自: 'self',
  其他: 'other',
};

/** 假別正規化；無法辨識回傳 null */
export function normalizeLeaveType(t) {
  if (t == null) return null;
  const s = String(t).trim();
  if (Object.prototype.hasOwnProperty.call(LEAVE_TYPES, s)) return s;
  return LEAVE_ALIASES[s] ?? null;
}

/** 預設計入的節次：第 1～7 節 */
export const DEFAULT_COUNTED_PERIODS = Object.freeze([1, 2, 3, 4, 5, 6, 7]);

/** 科目名稱含以下字樣者，預設為無學分（不納入）。可用 subjectSettings 逐科覆寫。 */
export const DEFAULT_NON_CREDIT_KEYWORDS = Object.freeze(['自主學習', '彈性', '社團', '自治', '(輔)', '（輔）', '課後']);

/** 不上課標記類型 */
export const MARK_TYPES = Object.freeze({
  holiday: '假日',
  typhoon: '天災停課',
  exam: '考試',
  mock: '模擬考',
  activity: '活動停課',
  opening: '始業式',
  closing: '休業式',
});

/** 始業式預設扣除的節次（第 1～3 節）。休業式只上半天：扣除類別管上午，下午固定沒有課（見下）。 */
export const DEFAULT_OPENING_PERIODS = Object.freeze([1, 2, 3]);

/** 計算模式（程式代號沿用 narrow／broad／loose，以免舊存檔失效） */
export const MODES = Object.freeze(['narrow', 'broad', 'loose']);
/** 畫面與報表上的名稱（使用者 2026-12-26 定案）：只算授課／到校都算／照學分算 */
export const MODE_LABELS = Object.freeze({ narrow: '只算授課', broad: '到校都算', loose: '照學分算' });
/** 手機、窄欄用的短寫 */
export const MODE_SHORT = Object.freeze({ narrow: '授課', broad: '到校', loose: '學分' });

/** 正式判定採用哪一種算法：學校可在計算設定改（使用者 2026-12-26）；沒設定或認不得就用預設 */
export const DEFAULT_OFFICIAL_MODE = 'broad';
export const officialModeOf = (mode) => (MODES.includes(mode) ? mode : DEFAULT_OFFICIAL_MODE);

/** 某算法目前扣哪些類別，照實際勾選寫成一句（畫面與報表共用，不寫死） */
export function deductionText(modeRules, markTypes, mode) {
  const rule = modeRules?.[mode] ?? [];
  const names = [...Object.entries(markTypes).filter(([k]) => rule.includes(k)).map(([, label]) => label), ...rule.filter((k) => !(k in markTypes))];
  return names.length ? `扣 ${names.join('、')}` : '不扣任何節次';
}

/**
 * 各模式要扣除的標記類型（預設，使用者 2026-12-26 定案）。使用者可用 input.modeRules 逐模式改勾，
 * 也可用 input.markTypes 新增自訂類別（例：{ fieldtrip: '校外教學' }）。
 * loose（照學分算）＝學分 × 學期涵蓋週數（零星週算整週），不扣任何日子。
 * broad（到校都算，正式判定預設）＝loose − 假日、天災停課、考試節次。始業式、休業式留在分母；
 *   考試逐節標記時只扣考試的節次，考完當天照常上課的節次照算。
 * narrow（只算授課）＝loose − 假日、天災停課、始業式第 1～3 節、休業式上午、考試、學校活動。
 * 休業式當天下午（預設第 5～7 節）放學、沒有課（使用者 2026-12-26）：是事實不是扣除類別，narrow、broad 一律不算。
 * 模擬考兩種都不扣（按節實施，歸到課表科目）。預設下 narrow ≤ broad ≤ loose。
 */
export const DEFAULT_MODE_RULES = Object.freeze({
  narrow: Object.freeze(['holiday', 'typhoon', 'opening', 'closing', 'exam', 'activity']),
  broad: Object.freeze(['holiday', 'typhoon', 'exam']),
  loose: Object.freeze([]),
});

/** 預警兩段（使用者 2026-12-26）：(曠課+事假+缺)×5 ≥ 總節數為「提醒」，×4 ≥ 為「預警」，×3 ≥ 為達零分。整數比較 */
export const DEFAULT_REMIND = Object.freeze({ numerator: 1, denominator: 5 });
export const DEFAULT_NEAR = Object.freeze({ numerator: 1, denominator: 4 });
/** 畫面與報表上的層級名稱 */
export const LEVEL_NAMES = Object.freeze({ reached: '已達 1/3', near: '預警', remind: '提醒' });

/** 停課半天時「上午」的最後一節（上午＝第 1～4 節、下午＝第 5～7 節；可在計算設定改） */
export const DEFAULT_AM_LAST = 4;
/** 上午／下午各是哪幾節 */
export function halfDayPeriods(amLast = DEFAULT_AM_LAST) {
  const n = Number.isInteger(amLast) && amLast >= 1 && amLast <= 6 ? amLast : DEFAULT_AM_LAST;
  return { am: DEFAULT_COUNTED_PERIODS.filter((p) => p <= n), pm: DEFAULT_COUNTED_PERIODS.filter((p) => p > n) };
}

/**
 * 跨班選修、分組上課（使用者 2026-12-26）：照算，結果附提醒「請人工對照修課名單」。
 * 依科目名稱認：含「跨班」「多元選修」＝跨班選修；含「分組」或課表匯入的分組寫法「／」＝分組上課。
 */
export function electiveKind(subject) {
  const s = String(subject ?? '');
  if (/跨班|多元選修/.test(s)) return 'cross';
  if (/分組|／/.test(s)) return 'group';
  return null;
}
export const ELECTIVE_NAMES = Object.freeze({ cross: '跨班選修', group: '分組上課' });
export const ELECTIVE_NOTE = '請人工對照修課名單';

/** 曠課累計提示門檻 */
export const ABSENT_ALERT_THRESHOLD = 42;

/** 休業式下午那一筆固定扣除的名稱與來源（畫面、報表用） */
export const CLOSING_PM_LABEL = '休業式下午放學（沒有課）';
export const CLOSING_PM_SOURCE = '固定規則：休業式只上半天';
