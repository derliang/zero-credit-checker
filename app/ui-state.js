// 畫面狀態（app.ui）的唯一定義（#324）。新增欄位先寫在這裡。
//   init：一開始就有的值（物件與陣列寫成函式，每次給新的一份）；沒有 init 的欄位一開始不存在。
//   keep：顯示偏好，換整份資料（resetUi）時保留；沒標的一律清掉。
//   leave：換頁時設回的值；list：true 的欄位在進出明細頁（學生、單科）時保留。
// 這裡只管「存在哪些欄位、何時清掉」；個別動作自己的清除（例如換班級）寫在各動作裡。
export const UI_FIELDS = {
  // ---------- 顯示偏好（換資料保留） ----------
  mode: { init: 'combined', keep: true },
  variant: { init: 'noExclusion', keep: true },        // 重大變故事假切換；離開學生頁、科目頁時另外回到正式判定
  overviewView: { init: 'matrix', keep: true },
  mobileView: { keep: true },
  onlyAlerts: { init: false, keep: true },
  pickMode: { init: 'full', keep: true },              // 缺課明細表「選擇項目」面板
  pickModeSet: { keep: true },
  pickWord: { init: true, keep: true },
  pickExcel: { init: true, keep: true },
  attSort: { keep: true },                             // 缺曠清單排序
  attDir: { keep: true },
  stuWeekAll: { keep: true },                          // 「學生×週」熱度圖顯示全部週次（預設一次 10 週）
  stuWeekTypes: { keep: true },                        // 熱度算哪些假別（'all'＝全部；預設曠課、事假、缺）
  stuWeekSort: { keep: true },                         // 表頭排序：sum（預設）、sum-asc、seat、seat-desc
  stuWeekHalf: {},                                     // 看前十週（1）或第 11 週起（2）；沒選＝今天所在那一段

  // ---------- 全站：範圍、導覽、提示、浮層 ----------
  cross: {},                                           // 頁首「目前查看」是全校或年級；undefined＝還沒決定開啟畫面
  range: {},                                           // cross 時的年級範圍（{ grade }），null＝全校
  scopeNote: {},                                       // 範圍被卡片或連結縮小時要說一次的那個範圍代號
  scopeFlash: {},
  narrow: {},                                          // 首頁是否以手機寬度畫
  trail: {},                                           // 位置列的足跡
  here: {},                                            // 目前這一頁（下一頁的返回目標）
  from: {},                                            // 明細頁是從哪一頁點進來的（listorder.js 的「上一位／下一位」）
  crumbOpen: { leave: false },
  stepMenu: { leave: false },
  termMenu: {},
  helpSide: { leave: '' },
  todoSide: {},
  todoAt: { leave: '' },
  todoSeq: {},
  openAsk: {},                                         // 下載前「還有未處理項目」確認框
  openAck: {},
  problem: {},                                         // 錯誤與注意訊息
  undo: {},                                            // 套用類動作的整批復原
  armed: { leave: '' },                                // 按兩下才執行的按鈕，第一下記住是哪一顆
  confirmSource: { leave: '' },                        // 換整份資料前的第二次確認
  folderAsk: {},
  termWiz: {},                                         // 開始新學期精靈
  termWizBase: {},
  sel: { leave: () => ({}) },                          // 各清單的批次勾選
  selLast: {},
  listOrder: {},
  dl: { leave: null },                                 // 下載報表視窗
  pick: { init: null },                                // 缺課明細表「選擇項目」面板
  proof: {},                                           // 重現報表
  proofQuery: {},
  proofAll: {},
  orig: {},                                            // 原始檔核對
  origAccept: {},
  verdictLog: {},
  vdAll: {},
  wipe: {},                                            // 整批刪除確認框
  wipeFiles: {},
  wipeUndo: {},
  dashQuery: { leave: '', list: true },

  // ---------- 第 1 步：班級與學生 ----------
  clsQuery: {},
  clsFirst: {},                                        // 要檢核的班排前面；離開這一步就重排
  rosterOpen: {},
  pasteText: {},
  pastePreview: {},
  pasteFor: {},                                        // 名單貼上預覽是哪一班的
  confirmDelClass: {},
  enrollEdit: {},
  rosterWipe: {},
  rosterUndo: {},

  // ---------- 第 2 步：課表 ----------
  ttTab: { init: 'actual' },
  ttDate: { init: '' },
  ttTool: { init: '' },
  ttLabel: { init: '' },
  ttSel: { init: '' },
  ttVersion: { init: '' },
  ttVCell: { init: '' },
  verDlg: {},                                          // 全校課表版本對話框
  verPick: {},
  verUndo: {},

  // ---------- 第 3 步：學期與行事曆 ----------
  calForm: { leave: null },
  calNext: {},                                         // 別頁按「修改」：換頁後打開編輯
  calMain: {},                                         // 週曆／逐筆清單
  calDay: { leave: '' },                              // 週曆上點開的那一天
  calView: {},
  calType: {},
  calGrade: {},
  calNormal: {},
  calShowAll: {},
  calPicked: {},
  calGradeBulk: { leave: '' },
  dedDel: { leave: '' },
  dedOpen: {},
  dedZero: {},
  dedTrash: {},
  gcal: { leave: null },
  fxDate: { leave: null },
  fxNew: { leave: null },
  fxFilter: {},
  ruleInfoClosed: {},

  // ---------- 第 4 步：調課單 ----------
  mv: {},                                              // 手動新增調課的欄位
  mvf: {},                                             // 調課紀錄篩選
  mvView: {},
  mvIssue: {},
  mvCls: {},
  mvKind: {},
  mvDay: {},
  mvVer: {},
  mvSheets: {},
  mvMore: {},
  mvOpen: {},
  mvFilter: {},
  mvFix: {},                                           // 改正待確認調課的表單
  mvPick: { leave: () => [] },
  mvBack: { leave: null },                             // 從問題清單跳到調課紀錄前在看的那一件（#493）
  moveAt: { leave: null },                             // 「前往處理」指到的調課
  movesAsk: {},                                        // 「調課單都匯入了嗎」確認框
  sheetPin: { leave: null },
  sheetOpen: { leave: () => ({}) },

  // ---------- 第 5 步：請假與缺曠 ----------
  absDate: { init: '' },
  selAbs: { init: '', leave: '' },
  confirmDelAbs: {},
  absMonth: {},                                        // 請假紀錄的月份篩選（'YYYY-MM'；沒有＝全部）
  absSubject: {},
  absKind: {},
  absDayOpen: {},
  attSel: {},
  attMonth: {},                                        // 缺曠檢核明細的月份篩選
  mixTab: {},                                          // 缺曠組成卡：分頁、收合、看表格
  mixFold: {},
  mixTable: {},
  diffTab: {},                                         // 補登差異卡
  diffFold: {},
  diffTable: {},
  diffAll: {},                                         // 差異清單「全部顯示」
  dedMonth: {},                                        // 日期類表的月份篩選與排序（§53.4）
  dedSort: {},
  mvMonth: {},
  mvSort: {},
  diffSort: {},
  absSort: {},                                         // 學生頁缺曠紀錄、缺曠檢核明細的日期方向
  attDaySort: {},
  drSort: {},
  attAll: {},
  attWipe: { leave: false },
  attUndo: {},
  leaveText: {},                                       // 請假批次貼上
  leavePreview: {},
  leavePaste: {},
  leaveReplace: {},

  // ---------- 週課表補登 ----------
  rollMode: {},
  rollSid: {},
  rollDate: {},
  rollBrush: {},
  rollTool: {},
  rollMenu: {},
  rollAnchor: {},
  rollMulti: {},
  rollSlot: {},
  rollReason: {},
  rollUntil: {},

  // ---------- 檢核結果（首頁）、待處理、學生頁 ----------
  showAnomalies: { init: false },
  issueAt: {},
  pendOpen: {},
  ovAll: {},
  impNote: {},                                         // 匯入視窗開著時，從浮動提示收進來的訊息
  ovPage: {},                                          // 首頁的分頁（sum 總覽、list、chart、cls、todo）
  ovGroups: {},                                        // 名單裡展開的班
  ovFolds: {},                                         // 「待辦與定案」展開的區塊
  ovClosed: {},
  ovFilter: {},
  ovMatrix: { init: true },
  ovTab: {},
  ovTable: {},
  wkcFold: {},                                         // 學期週曆
  covcTab: {},                                         // 請假與缺曠頁的資料覆蓋
  covcFold: {},
  covcTable: {},
  ovchartTab: {},                                      // 檢核結果的圖表卡
  ovchartTable: {},
  ovchartFold: {},
  ovCell: { leave: '' },                               // 圖上點開的那一格（熱度圖、節次）
  ovSlot: { leave: '' },
  homeTab: {},
  homeTable: {},
  homeFold: {},
  lackAt: {},
  drawer: { leave: null },
  peek: { leave: null },
  excReason: {},
  excClass: {},
  stuTab: {},
  stuFor: {},
  stucTab: {},                                         // 學生頁圖表卡（chartCard 的分頁、收合、看表格）
  stucFold: {},
  stucTable: {},
  stuDay: { leave: '' },                               // 缺曠日曆點開的那一天
  subjcTab: {},                                        // 單科明細圖表卡
  subjcFold: {},
  subjcTable: {},
  subjSeg: { leave: '' },                              // 拆解圖點開的那一段
  subjWeeks: {},                                       // 單科逐週表是否展開
  stuAt: { leave: '' },
  majorEdit: {},
  recForm: { leave: '' },                              // 預警通知、申復的表單
  finalReason: {},
  finalBy: {},
  finalizing: {},
  ackPick: {},
  creditFrom: {},                                      // 從設定頁看某班學分前的範圍

  // ---------- 設定 ----------
  setTab: {},
  resetDlg: { leave: '' },
  resetPick: {},
  rulesDlg: {},

  // ---------- 匯入預覽 ----------
  imp: { init: () => ({}) },
  weekBefore: {},                                      // 整批匯入前的預警／已達狀態
  impTtFrom: { init: '' },
  impTtFroms: {},
  impTtClasses: {},
  impTtReplace: {},
  impTtMissOk: {},
  impDiffOpen: {},
  impIcsAccept: {},
  impIcsDrop: {},
  impIcsAllRemoved: {},
  impIcsAllHeld: {},
  impMvConfirm: {},
  impMvCancel: {},                                     // 選了「照單取消」的列（#487）
  impMvRestore: {},
  impMvPrev: {},
  impMvDropMissing: {},
  impRoster: {},
  impRosterRules: {},
  impFolder: {},
  impAttRules: {},
  impAttConflict: {},
  impAttRows: {},
  impAttClear: {},
  impAttFill: {},
  impAttSeat: {},
  impAttRoster: {},
  impAttNames: {},
  impAttSame: {},
  impAttDiffNames: {},
};

const valueOf = (v) => (typeof v === 'function' ? v() : v);
const fields = Object.entries(UI_FIELDS);

export function freshUi() {
  return Object.fromEntries(fields.filter(([, f]) => 'init' in f).map(([k, f]) => [k, valueOf(f.init)]));
}

/** 換整份資料時保留顯示偏好（不指向任何一筆資料）；其餘暫存（預覽、表單、草稿、日期、選取）一律清掉 */
export function resetUi(ui = {}) {
  const out = freshUi();
  for (const [k, f] of fields) if (f.keep && k in ui) out[k] = ui[k];
  return out;
}

/** 換頁時清掉只屬於上一頁的暫存（就地改 ui） */
export function leaveRoute(ui, { keepList = false } = {}) {
  for (const [k, f] of fields) if ('leave' in f && !(keepList && f.list)) ui[k] = valueOf(f.leave);
}
