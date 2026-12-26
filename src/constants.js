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

/** 始業式預設扣除的節次（第 1～3 節）。休業式扣全日。 */
export const DEFAULT_OPENING_PERIODS = Object.freeze([1, 2, 3]);

/** 計算模式（程式代號沿用 narrow／broad／loose，以免舊存檔失效） */
export const MODES = Object.freeze(['narrow', 'broad', 'loose']);
/** 畫面與報表上的名稱（使用者 2026-12-26 定案） */
export const MODE_LABELS = Object.freeze({ narrow: '實際有上課', broad: '扣掉放假', loose: '學分×週數' });
/** 手機、窄欄用的短寫 */
export const MODE_SHORT = Object.freeze({ narrow: '實際', broad: '扣假', loose: '學分' });

/** 正式判定採用哪一種算法：學校可在計算設定改（使用者 2026-12-26）；沒設定或認不得就用預設 */
export const DEFAULT_OFFICIAL_MODE = 'narrow';
export const officialModeOf = (mode) => (MODES.includes(mode) ? mode : DEFAULT_OFFICIAL_MODE);

/** 某算法目前扣哪些類別，照實際勾選寫成一句（畫面與報表共用，不寫死） */
export function deductionText(modeRules, markTypes, mode) {
  const rule = modeRules?.[mode] ?? [];
  const names = [...Object.entries(markTypes).filter(([k]) => rule.includes(k)).map(([, label]) => label), ...rule.filter((k) => !(k in markTypes))];
  return names.length ? `扣 ${names.join('、')}` : '不扣任何節次';
}

/**
 * 各模式要扣除的標記類型（預設，使用者 2026-12-11 定案）。使用者可用 input.modeRules 逐模式改勾，
 * 也可用 input.markTypes 新增自訂類別（例：{ fieldtrip: '校外教學' }）。
 * loose（學分×週數）＝學分 × 學期涵蓋週數（零星週算整週），不扣任何日子。
 * broad（扣掉放假）＝loose − 假期、颱風假、始業式第 1～3 節、休業式全日。
 * narrow（實際有上課）＝broad − 考試、學校活動。模擬考預設列為上課（使用者 2026-12-26，推翻 2026-12-11 的扣模擬考）。
 * 預設下 narrow ≤ broad ≤ loose。
 */
export const DEFAULT_MODE_RULES = Object.freeze({
  narrow: Object.freeze(['holiday', 'typhoon', 'opening', 'closing', 'exam', 'activity']),
  broad: Object.freeze(['holiday', 'typhoon', 'opening', 'closing']),
  loose: Object.freeze([]),
});

/** 「接近 1/3」黃燈門檻：(曠課+事假+缺) / 總節數 ≥ 1/4（整數比較） */
export const DEFAULT_NEAR = Object.freeze({ numerator: 1, denominator: 4 });

/** 曠課累計提示門檻 */
export const ABSENT_ALERT_THRESHOLD = 42;
