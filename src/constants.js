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
  // 高級中等學校學生學習評量辦法第24條列出的假別，都不計入 1/3；學校代碼未確認前不猜單字（「身」使用者 2026-12-29 確認）
  身心調適假: 'wellbeing', 身心調適: 'wellbeing', 身: 'wellbeing',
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
/** 固定不計入的節次：第 8 節（使用者 2026-12-30）。設定頁不能勾；舊存檔或外部設定勾了也照不計入。第 9 節可勾 */
export const LOCKED_UNCOUNTED_PERIODS = Object.freeze([8]);
export const countablePeriods = (periods) => periods.filter((p) => !LOCKED_UNCOUNTED_PERIODS.includes(Number(p)));

/**
 * 有學分的課用排除法判斷（使用者 2026-12-28 定案：越簡單越好，對不上再由老師逐科歸類）：
 * 第 8、9 節本來就不計入（DEFAULT_COUNTED_PERIODS）；課名含以下字樣不算（社團、自治、輔導等也沒有學分，使用者大原則）；
 * 其餘都算。不看排在星期幾、第幾節（使用者 2026-12-28：各年級時段不同，時段規則不實用，回歸看課表上的課名）。可用 subjectSettings 逐科覆寫。
 * 各班每週有學分節數要等於年級標準（高一 31、高二與高三 30），對不上就提醒。
 */
export const DEFAULT_NON_CREDIT_KEYWORDS = Object.freeze(['彈性', '充實', '自主學習', '社團', '自治', '(輔)', '（輔）', '課後']);

/** 不上課標記類型 */
export const MARK_TYPES = Object.freeze({
  holiday: '假日',
  typhoon: '天災停課',
  exam: '考試',
  mock: '模擬考',
  activity: '學校活動',
  opening: '始業式',
  closing: '休業式',
});

/** 始業式預設扣除的節次（第 1～3 節）。休業式上午照常上課，下午固定不列入（見下）。 */
export const DEFAULT_OPENING_PERIODS = Object.freeze([1, 2, 3]);

/** 計算模式（程式代號沿用 broad／loose，以免舊存檔失效） */
export const MODES = Object.freeze(['broad', 'loose']);
/** 畫面與報表上的名稱（使用者 2026-12-26 定案）：2026-12-27 加編號 */
export const MODE_LABELS = Object.freeze({ broad: '到校都算', loose: '照學分算' });
/** 手機、窄欄用的短寫 */
export const MODE_SHORT = MODE_LABELS;

/** 正式判定採用哪一種算法：學校可在計算設定改（使用者 2026-12-26）；沒設定或認不得就用預設 */
export const DEFAULT_OFFICIAL_MODE = 'broad';
export const officialModeOf = (mode) => (MODES.includes(mode) ? mode : DEFAULT_OFFICIAL_MODE);

/** 某算法目前勾選的扣除類別名稱（含自訂類別），順序照類別清單 */
export function deductedLabels(modeRules, markTypes, mode) {
  const rule = modeRules?.[mode] ?? [];
  return [...Object.entries(markTypes).filter(([k]) => rule.includes(k)).map(([, label]) => label), ...rule.filter((k) => !(k in markTypes))];
}

/** 算式裡逐類的節數 [類別, 節數]：勾選的類別都列（0 節也列）；沒勾但單筆指定扣到的接在後面 */
export function typeCounts(ticked = [], byType = {}) {
  return [...ticked, ...Object.keys(byType).filter((t) => !ticked.includes(t))].map((t) => [t, byType[t] ?? 0]);
}

/** 某算法目前扣哪些類別，照實際勾選寫成一句（畫面與報表共用，不寫死） */
export function deductionText(modeRules, markTypes, mode) {
  const names = deductedLabels(modeRules, markTypes, mode);
  return names.length ? `不上課：${names.join('、')}` : '每節都照常上課';
}

/**
 * 各模式要扣除的標記類型（預設，使用者 2026-12-26 定案）。使用者在設定改勾「到校都算」要扣哪些類別，
 * 也可新增自訂類別（例：{ fieldtrip: '校外教學' }，預設不勾）。
 * loose（照學分算）＝完整週×學分＋零星週按實際上課日的節數，固定不扣任何日子（使用者 2026-12-29）。
 * broad（到校都算，正式判定預設）＝loose − 假日、天災停課、考試節次。始業式留在分母；
 *   考試逐節標記時只扣考試的節次，考完當天照常上課的節次照算。
 * 休業式（使用者 2026-12-29）：兩種算法上午第 1～4 節照常上課；下午（預設第 5～7 節）是事實不是扣除類別，一律不列入。
 * 模擬考兩種都不扣（按節實施，歸到課表科目）。預設下 broad ≤ loose。
 */
export const DEFAULT_MODE_RULES = Object.freeze({
  broad: Object.freeze(['holiday', 'typhoon', 'exam']),
  loose: Object.freeze([]),
});

/** 預警兩段（使用者 2026-12-26）：(曠課+事假+缺)×5 ≥ 應出席節數為「提醒」，×4 ≥ 為「預警」，×3 ≥ 為達零分。整數比較 */
export const DEFAULT_REMIND = Object.freeze({ numerator: 1, denominator: 5 });
export const DEFAULT_NEAR = Object.freeze({ numerator: 1, denominator: 4 });
/** 「提醒」固定比「預警」低一級（已達＞預警＞提醒嚴格遞減）：預警 1/4 → 提醒 1/5、1/5 → 1/6、1/6 → 1/7 */
export const remindFor = (near = DEFAULT_NEAR) => Object.freeze({ numerator: near.numerator, denominator: near.denominator + 1 });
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
 * 跨班選修、分組上課（使用者 2026-12-26；2026-12-28 改）：每位學生選的不同，不請使用者核對名單。
 * 照課表上該時段的名稱算 1/3；達到就標「多元選修 1/3」「分組課程 1/3」，實際修的課名由人工填（#331）。
 * 依科目名稱認：含「跨班」「多元選修」＝跨班選修；含「分組」或課表匯入的分組寫法「／」＝分組上課。
 */
export function electiveKind(subject) {
  const s = String(subject ?? '');
  if (/跨班|多元選修/.test(s)) return 'cross';
  if (/分組|／/.test(s)) return 'group';
  return null;
}
export const ELECTIVE_NAMES = Object.freeze({ cross: '多元選修', group: '分組課程' });
export const ELECTIVE_NOTE = '照該時段的課表名稱計算，實際修的課名由人工填寫';
export const ELECTIVE_PENDING = '待填';
/** 「多元選修」或（達 1/3 時）「多元選修 1/3」 */
export const electiveTag = (kind, reached) => `${ELECTIVE_NAMES[kind]}${reached ? ' 1/3' : ''}`;
/** 人工填的實際課名；map 是班級上的 actualCourses：{ 學生 id: { 時段名稱: 課名 } } */
export const actualCourseOf = (map, studentId, subject) => map?.[studentId]?.[subject] ?? '';
/** 清單與報表的標示：「分組課程 1/3・實際課名：待填」 */
export const electiveMark = (kind, reached, actual) => `${electiveTag(kind, reached)}・實際課名：${actual || ELECTIVE_PENDING}`;

/**
 * 授課標記（使用者 2026-12-28）：課名後面括號寫的是授課方式，不是另一門課。
 * 「體育(雙語)」和「體育」是同一科、學分相加（src/subject-names.js）。
 */
export const DELIVERY_MARKERS = Object.freeze(['雙語']);

/**
 * 曠課累計提示門檻：預設是評量辦法第 26 條的 42 節（進修部是 36 節），設定頁可改。
 * 沒填或不是正整數就用預設值。
 */
export const ABSENT_ALERT_THRESHOLD = 42;
export const absentAlertOf = (value) => (Number.isInteger(value) && value > 0 ? value : ABSENT_ALERT_THRESHOLD);

/** 休業式下午那一筆固定扣除的名稱與來源（畫面、報表用） */
export const CLOSING_PM_LABEL = '休業式中午以後（學期結束）';
export const CLOSING_PM_SOURCE = '固定規則：休業式只上半天，中午以後學期結束';
