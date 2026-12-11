// 規則常數。凡是使用者可能要改的，都可由輸入資料覆寫。

/** 假別代碼與中文名稱 */
export const LEAVE_TYPES = Object.freeze({
  absent: '曠課',
  personal: '事假',
  sick: '病假',
  official: '公假',
  bereavement: '喜喪假',
  menstrual: '生理假',
  disaster: '天災假',
  missing: '缺',
  late: '遲到',
  early: '早退',
  other: '其他',
});

/** 計入 1/3 的假別：曠課、事假、缺（「缺」為 2026-12-11 使用者裁決新增；遲到早退不折算） */
export const COUNTED_LEAVE_TYPES = Object.freeze(['absent', 'personal', 'missing']);

/** 中文名稱（含常見寫法）→ 代碼 */
const LEAVE_ALIASES = {
  曠課: 'absent', 曠: 'absent',
  事假: 'personal', 事: 'personal',
  病假: 'sick', 病: 'sick',
  公假: 'official', 公: 'official',
  喜喪假: 'bereavement', 喪假: 'bereavement', 婚假: 'bereavement', 喜喪: 'bereavement', 喪: 'bereavement',
  生理假: 'menstrual', 生理: 'menstrual',
  天災假: 'disaster', 天災: 'disaster', 颱風假: 'disaster',
  缺: 'missing', 缺席: 'missing',
  遲到: 'late', 遲: 'late',
  早退: 'early', 早: 'early',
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
});

/** 計算模式 */
export const MODES = Object.freeze(['narrow', 'broad', 'loose']);
export const MODE_LABELS = Object.freeze({ narrow: '實際上課', broad: '扣除假日', loose: '全學期' });

/**
 * 各模式要扣除的標記類型（預設）。使用者可用 input.modeRules 逐模式改勾，
 * 也可用 input.markTypes 新增自訂類別（例：{ fieldtrip: '校外教學' }）。
 * 實際上課＝教師真正上課的節數 → 假日、考試、模擬考、活動停課都扣。
 * 扣除假日＝只扣假日。全學期＝開學日至休業式，不扣任何假日。
 */
export const DEFAULT_MODE_RULES = Object.freeze({
  narrow: Object.freeze(['holiday', 'typhoon', 'exam', 'mock', 'activity']),
  broad: Object.freeze(['holiday', 'typhoon']),
  loose: Object.freeze([]),
});

/** 「接近 1/3」黃燈門檻：(曠課+事假) / 總節數 ≥ 1/4（整數比較） */
export const DEFAULT_NEAR = Object.freeze({ numerator: 1, denominator: 4 });

/** 曠課累計提示門檻 */
export const ABSENT_ALERT_THRESHOLD = 42;
