# 計算引擎說明

高中單科「(曠課＋事假＋缺) ÷ 該科全學期總節數 ≥ 1/3」檢核的計算核心。純 JavaScript ES module，瀏覽器與 Node 皆可執行，無任何相依套件。

```bash
npm test   # node --test，全部測試（引擎、匯入、報表、介面；節數定案算法見 test/modes.test.js）
```

## 計算規則

依據《高級中等學校學生學習評量辦法》（114/12/18 修正）第25條：曠課及事假合計達該科目「全學期總修習節數」1/3，學期成績以零分計；第5條：每學期每週修習一節為一學分。

### 兩種總節數（預設 `totalBasis: 'credits'`，使用者 2026-12-11 定案）

| 模式（代碼） | 總節數 |
|---|---|
| 照學分算（loose） | 完整週×學分＋零星週與換課表週按實際上課日的節數 − 調到不計節次，不扣任何日子 |
| 到校都算（broad，正式判定預設） | 基準節數 − 該科落在假期、颱風假、考試節次的節數 |

- 扣除依實際課表（含調課）逐節判斷；一節同時符合多個扣除類別只扣一次。
- **調課跨過不計節次**（2026-12-29、12-30 裁決）：原訂位置（追到最早一次調課前，週一到週五）或現在的位置任一邊不在計入節次（第 8、9、0 節、沒勾的節次、休業式下午），那一堂不進分母、也不進分子。
  - 調出（原訂計入、現在不計）：分母減 1（歸原訂那一週）。零星週的基準是數原始課表的，原訂節次不在該課表上時不扣。結果附 `movedOut`（`{ week, date, period, toDate, toPeriod }`）；逐節計數的科目本來就是實數，`movedOut` 為空。
  - 調入（原訂不計、現在計入）：不列入實際節次（分母、分子、第26條修習節數都沒有）。結果附 `movedIn`（只供說明）與 `movedFromUncounted`（Map：`date#period` → `{ subject, week, date, period, toDate, toPeriod }`，`date`／`period` 是原訂）。該節的缺席狀態為 `moved_non_counted`、帶 `movedFrom`，不進分子分母；曠課、缺仍進曠課累計（事曠累計跟著），事假不進（使用者 2026-12-31，#313）。驗算端另算曠課累計，不一致時 `crosscheck` 的 `kind: 'absentTotal'` 列在待辦，不暫停科目。
  - `weeklyBreakdown` 的列有 `movedOut`（筆數）；`enrollment.js` 整週不在校時一併減回。
  - 轉入、休學：跨週調課（兩頭都算節數）記在科目的 `crossWeek`（`{ week, toWeek, date, period }`，只有班上有人填了在校日期才附）。整週不在校時份額跟著調課走；和不在校週有關的週次，`weeklyBreakdown` 的列多 `shifted`（正＝移入、負＝移出）。兩套算法各自實作。
- 週末補課（2026-12-15 使用者定案）：週六、週日上課的節次（行事曆補課日、或調課移到週末），只要該模式有扣除項目（到校都算），就把這些節次**加回總節數**：總節數＝學分×週數 − 扣除 ＋ 週末補課。照學分算不扣也不加。調課連鎖時看最早的原訂日期：原本就在週末的課被調走再調回來，仍算週末補課。結果附 `added`（各模式加回節數）與 `makeupCount`。
- 學分：`subjectSettings[科目].credits` 優先；未設定時由課表推算（學期內每個版本、單雙週的每週節數都一樣才採用，否則標 `credits_unknown` 並暫用逐節計數）。
- 基準節數（`weekRule`）：預設 `partialActual`（2026-12-27 使用者定案，[裁決](dispatch/使用者裁決-2026-12-27-零星週與休業式.md)）＝週一到週五全在學期內的週以「學分」計，零星週按原始課表在實際上課日的節數（週末補課另外加回）。休業式剛好在週五時，該週學分扣掉中午以後的節數。
  可給 `semester.weekCount`（行事曆正式週數，學分×週數；結果的 `meta.weekRule` 為 `fixed`）。`weekRule: 'whole'`（零星週也算整週，2026-12-11～12-26 的預設）仍可指定，供相容。
  結果附 `creditFormula`（如「3學分×21週（含零星週2週，算整週）＝63」）與 `weekAllotment` 逐週表定節數。
- **換課表週**（2026-12-30 使用者定案，[裁決](dispatch/使用者裁決-2026-12-30-獨立審核政策題.md)）：`partialActual` 時，完整週的週一到週五用到兩版以上課表，那一週也按原始課表實際節數，不用學分。中間有日子沒有課表是缺資料，仍照學分。節數和學分不同的科目在 `weekAllotment` 標 `switched: true`，算式寫「＋換課表週第N週M節」。
- 核對：「完整週×學分＋零星週原始課表節數」與實際課表逐節計數不同時，標 `total_basis_mismatch`（指定週數時改比 學分×週數）。
- 學分推算（沒有手動設定時）：學期內**每個**課表版本、單雙週的每週節數都相同才採用；有版本是 0 節（科目只出現在部分版本，例如學期中才開的課）也算不同，標 `credits_unknown` 並暫停該科判定，請使用者設定學分。
- `totalBasis: 'slots'` 改以實際課表逐節計數為準。

### 始業式、休業式（`input.ceremonies`）

- 預設由學期設定自動產生：始業式＝`semester.startDate` 第 1～3 節（`DEFAULT_OPENING_PERIODS`），休業式＝`semester.endDate` 上午第 1～`amLast` 節（預設 4）。類別代碼 `opening`、`closing`，兩者預設都不扣（`opening` 可在設定勾選；休業式上午照常上課（2026-12-29：休業式上午照常上課，下午見下節）。
- 行事曆（`dayMarks`／`periodMarks`）已有 `opening`／`closing` 類型的標記時，以行事曆為準，不再自動產生（行事曆匯入會把「始業式」事件判讀成 `opening`）。
- `input.ceremonies = { opening?: false | { date?, periods?, actual?, actualAt? }, closing?: 同左 }`：`false` 關閉，或指定日期、節次、單筆指定。`periods` 沒寫＝預設（始業式第 1～3 節、休業式上午）；`null` 或 `[]`＝全日。
- 該日不是週一～週五 → 不扣，列 `ceremony_not_school_day`；日期不在學期內 → `ceremony_invalid_date`。
- 實際採用的始業式、休業式列在 `meta.ceremonies`：`[{ type, date, periods|null, source: 'semester'|'settings'|'calendar'|'fixed', actual?, noClass? }]`。

#### 休業式只上半天、中午以後學期結束（使用者 2026-12-26、12-27）

休業式當天第 `amLast`＋1～7 節（`input.amLast` 預設 4）不屬於上課時間：

- 兩種算法的基準節數、總節數、分子都不含，也不算「扣除」；第26條的修習總節數同樣不含。不看類別勾選，也不吃單筆指定。
- 這幾節的缺席紀錄狀態為 `after_term`，不進事曠累計與曠課累計。
- 休業式是哪一天：行事曆或手動有適用的 `closing` 標記時用那些日期（學期內）；沒有時用 `ceremonies.closing.date`，再沒有用 `semester.endDate`。`ceremonies.closing: false` 只停用「扣上午」。
- `meta.ceremonies` 仍列一筆 `source: 'fixed'`、`noClass: true`，只供說明；報告的行事曆依據寫「不列入節數」。
- 第二套算法（`src/crosscheck.js`）獨立判斷同一件事。

### 扣除清單：單筆指定（使用者 2026-12-23，`src/deduction.js`）

- 每一筆標記（`dayMarks`、`periodMarks`、`ceremonies`）可帶 `actual`（布林）與 `actualAt`（指定日期）：**這一筆這天算不算上課**（`true`＝扣）。有指定時「到校都算」照指定（使用者 2026-12-26：跟著正式算法），沒有照 `modeRules` 類別勾選；「照學分算」不扣任何日子。
- 同一節被兩筆以上扣到只算一次；任一筆「扣」就扣。`deductedByType` 只歸給真的扣的那些原因。
- 有任何一筆指定「要扣」時，到校都算的週末補課節數照「有扣除項目」處理（加回）。
- 清單與開關顯示的是正式判定算法那一欄的勾選（正式判定是「照學分算」時看「到校都算」）；會讓到校都算偏離類別勾選的才標「單筆指定」。
- 扣除原因（`sessions[].deductions[]`）帶出 `actual`、`actualAt`、`manual`、`edited`、`auto`（沒有的不帶）。`entryImpact(科目, 清單項目, modeRules, 算法)` 回傳這一筆碰得到的節次，分成 `deducted`（算在這筆扣）、`covered`（由另一筆扣）、`free`（最後沒扣）。
- 沒有上述欄位的舊資料，計算結果與以前相同。

#### 網頁端資料（`app/`）

- 存檔 `dataVersion` 4：`settings.ceremonies`（始業式、休業式的停用與調整）、行事曆標記的 `actual`／`actualAt`、`data.school.calendar.trash`（已刪除、可復原）。舊存檔不需遷移。
- 重新匯入行事曆：單筆指定依「來源代碼＋開始日期」帶到同一筆；學校改了日期時依事件代碼（沒有代碼的依名稱）找新日期，對到多筆就不帶。`planActualCarry` 供匯入預覽列出，`applyCalendarImport(…, { dropMovedActual })` 可取消帶過。

#### 規則來源（2026-12-11，詳見 `docs/dispatch/使用者裁決-2026-12-11.md` 第四節）

| 規則 | 做法 | 誰決定 |
|---|---|---|
| 始業式日期 | 預設為學期開學日（第 1～3 節）；行事曆有「始業式」標記時以行事曆為準 | **使用者裁示**（問題卡） |
| 開學日或休業式日不在週一～週五 | 那天本來沒課，不扣任何節次；列 `ceremony_not_school_day` 提醒 | 調度員決定（不影響總節數，可改） |
| 颱風假（或其他扣除類別）與始業式／休業式同一天 | 同一節只扣一次，總節數不受影響；`deductedByType` 的原因歸給該模式扣除清單中排在前面的類別（預設順序：假期、颱風假、始業式、休業式、考試、模擬考、學校活動） | 調度員決定（只影響報表原因分類，可改） |
| 舊存檔 | 零星週改算整週（保留「指定週數」）；保留使用者自訂扣除勾選，始業式、休業式補勾到應上、實際 | 施工A 依開工令處理、調度員同意 |

計入 1/3 的假別集中在 `src/constants.js` 的 `COUNTED_LEAVE_TYPES`（曠課、事假、缺）；判定是否計入只看這一處。

### 判定

- 正式判定 `verdict`（2026-12-26 使用者定案）：依 `input.officialMode`（`broad`／`loose`，省略＝`broad`，其他值丟出錯誤）。該算法達標＝`reached`「已達 1/3」，未達＝`none`「未達 1/3」，節數為 0＝`no_sessions`「無上課節數」。`verdict.mode` 與 `meta.officialMode` 記錄用的是哪一種；`reachedModes` 列出兩種中達標的。`enrolled`（第26條修習總節數）同樣依它。舊的「全部達標／部分達標（有爭議）」已取消。

- 全程整數：達標 ⇔ `(曠課+事假+缺) × 3 ≥ 總節數`（剛好 1/3 算達標）。
- 還能再缺幾節：`floor((總節數−1)/3) − (曠課+事假+缺)`。
- 計入假別＝`COUNTED_LEAVE_TYPES`（`src/constants.js`，預設 曠課 absent、事假 personal、缺 missing；「缺」為 2026-12-11 使用者裁決新增）。分子＝該模式所有計入記錄的筆數（`variantResult` 不寫死假別），另附 `absent`、`personal`、`missing` 與 `byType`；算式 `formula` 一定列出曠課＋事假，其他計入假別有數字才列，各項加總必為分子（`test/engine.test.js` 鎖定）。
- 遲到 late、早退 early、自 self、身心調適假 wellbeing、產假／育嬰假 maternity 等假別記錄但不計入（遲到早退不折算；「自」使用者裁示只記錄）。
- 警示：`reached` 已達 1/3／`near` 預警（預設 ≥ 1/4，可設定）／`remind` 提醒（固定 ≥ 1/5，`DEFAULT_REMIND`）／`safe`／`no_sessions` 無課。

## 「缺」、在校期間、第四道鎖（2026-12-26）

- 「缺」（`src/pending-leave.js`）：`input.otherLeaves`（病假、公假等，只用來判斷返校日）與 `input.attendanceCoverage`（`{ 學生id: [{ from, to, extra? }] }`，缺曠資料涵蓋日期）。返校日起滿一個月、且資料涵蓋到期限之後仍是「缺」→ 該筆轉曠課（`type: absent`、`originalType: missing`、`overdue`）；否則保留並帶 `pendingLeave`，結果附 `provisionalMissing`、`awaitingLeave`。
- 在校期間（`src/enrollment.js`）：`students[].enrolledFrom`、`suspendFrom`、`suspendTo`。分母拿掉不在校期間的節次（`sr.removed`、`sr.totals`），缺席標 `not_enrolled` 不計；第二套算法另寫一份同樣的規則。日期填錯列 `enrollment_invalid` 錯誤。
- 第四道鎖：計入分子的每一筆缺席再對一次該模式分母的節次清單，不在就列 `numerator_outside_denominator` 錯誤並暫停該科。
- 只計第 1～7 節；科目名含「自主學習、彈性、社團、自治、(輔)、課後」預設無學分（課後輔導的科目被調進第1～7節時不當成正課），可逐科覆寫。
- 兩種算法的扣除項目由 `modeRules` 決定（設定頁只勾「到校都算」，「照學分算」固定不扣），預設：

| 模式 | 預設扣除 |
|---|---|
| broad 到校都算 | 假期、颱風假、考試（2026-12-26 定案；舊資料升級時換成這組，自訂類別保留） |
| loose 照學分算 | 不扣 |

  可用 `markTypes` 新增自訂類別（例 `{ fieldtrip: '校外教學' }`），再加進任一模式的 `modeRules`。每科輸出 `deductedByType` 列出各模式依類別扣了幾節（一節符合多類時，歸給該模式扣除清單中排在前面的類別，例如颱風假與始業式同一天歸颱風假）。

- 一節缺席只有在該節屬於某模式的分母時，才計入該模式的分子。
- 重大變故：只排除勾了 `majorEvent` 的「事假」；結果同時給 `noExclusion`（不排除）與 `majorExcluded`（排除）。
- 曠課提示（`absentTotal` ≥ `input.absentAlert` 時 `absentAlert: true`；省略或不是正整數用 42，`meta.absentAlert` 記錄用的節數）：**曠課＋缺**（使用者 2026-12-11「缺就是曠」；假別集中在 `ABSENT_TALLY_TYPES`），第 1～7 節、全部科目（使用者 2026-12-27：第 0、8、9 節都不算，`ABSENT_TALLY_EXCLUDED_PERIODS`；取代 2026-12-15「第 0 節照算」），含沒有對到科目的節次（同節去重、學期內）。與計入 1/3 無關，1/3 的分子不受影響。另有 `leaveAbsentTotal`＝事假＋曠課＋缺（`COUNTED_LEAVE_TYPES`，同樣的節次與去重規則）：畫面與報表寫「事曠累計 N 節（曠 M）」，42 節提示只看 `absentTotal`（2026-12-29）。

## 實際課表還原順序

1. 依日期找課表版本（`startDate`～`endDate`）。
2. 週六若有 `makeup` 標記，依 `followWeekday` 那天的課表上課。
3. 單雙週：以 `weekOneMonday`（預設開學日所在週的週一）為第 1 週＝單週。
4. 調課：依調課單日期分批套用（沒有日期的放最後一批）；同一批裡先全部「移出」原訂節次，再全部「移入」改訂節次（兩節互換不受順序影響）。
   連鎖調課（報告問題 4，2026-12-15）：後一批可以把前一批移進來的課再移走；移出時依單據簡稱挑該節上的課，挑不到就移最後進來的那節。一節最後有兩門課時列 `move_target_conflict`。同一節被兩筆調課移出只在兩筆之間沒有別的課移進來時才算重複（`move_duplicate_from`）。
   **重發與連鎖的分辨**（2026-12-22，真實調課單複查）：學校改調課時，會從原課表把整組重新開一張單（備註「更改」）。舊單已把別科調進同一節時，用單據科目分辨——科目和之前從這一節調走的那一科相同＝重發，取代舊單；其他（含單據沒寫科目）＝在調調進來的那一科。以前一律當成後者，會搬錯科目。
   **同一原訂節次重複、兩張單調進同一節**（2026-12-30，Issue #273）：發單日晚者為準；同一天或沒寫發單日，後匯入的為準（[IMPORT.md §7](IMPORT.md)）。
   待確認調課的影響區間（`src/uncertainty.js`）：「套用之後」會重新判一次誰取代誰（`autoSupersede`）。
   **只失效一部分的舊單**（Issue #490）：`autoSupersede` 逐列處理，只有被取代的列標 `cancelled`、`autoReplacedBy`，同一張單其他列照套。標了的列和 `voided`（舊存檔按過整張不套用的列）照樣交給引擎與第二套算法：不套用，但仍擋住它取代過的舊列，舊列不復活。
   科目依「原訂日期＋節次」在課表上定位；單據上的簡稱只用來比對，不符時列異常但仍依日期節次套用。
   `cancelled: true` 的調課不套用。

## 輸入資料結構（JSON 可序列化）

```js
{
  semester: { startDate: '2026-08-31', endDate: '2027-01-19', weekOneMonday?: '2026-08-31', weekCount?: 21 },
  totalBasis?: 'credits' | 'slots',
  weekRule?: 'whole' | 'partialActual',          // 預設 whole
  ceremonies?: { opening?: false | { date?, periods?, actual? }, closing?: false | { date?, periods?, actual? } },
  timetableVersions: [{
    id, label, startDate, endDate,
    cells: {                       // 1=週一 … 5=週五
      1: {
        0: { subject: '晨讀', teacher: '…' },
        1: { subject: '數學', teacher: '…' },
        6: { odd: { subject, teacher }, even: { subject, teacher } },  // 單雙週
        after1: { subject, teacher },  // 課後輔導等非數字節次，不計入
      },
    },
  }],
  moves: [{ id, sheetId?, subject?: '數', from: { date, period }, to: { date, period }, cancelled?: false, note? }],
  dayMarks: [
    { date, endDate?, type: 'holiday'|'typhoon'|'exam'|'mock'|'activity'|'opening'|'closing'|自訂, label, source?, confidence? },
    { date, type: 'makeup', followWeekday: 1, label },
  ],
  periodMarks: [{ date, periods: [5,6,7], kind: 'activity'|'holiday'|'typhoon'|'exam'|'mock'|'opening'|自訂, label }],
  markTypes?: { fieldtrip: '校外教學' },
  subjectSettings: { '國文彈性': { credited: true }, '地理': { credits: 2 } },
  countedPeriods?: [1,2,3,4,5,6,7],   // 第 8 節固定不計（帶了也略過，兩套算法與缺曠解析相同）
  modeRules?: { broad: [...], loose: [...] },
  near?: { numerator: 1, denominator: 4 },
  students: [{ id, studentNo, seat, name }],
  absences: [{ id, studentId, date, period, type: '曠課'|'事假'|'缺'|'病假'|'公假'|'喜喪'|'生理假'|'天災'|'遲到'|'早退'|'自'|'其他', majorEvent?, note?, source? }],
}
```

## 輸出：`computeClass(input)`

```js
{
  meta: { engineVersion, semester, weeks, fullWeeks, firstWeek, lastWeek, weekRule, weekPlan, totalBasis, modeRules, markTypes, near, countedPeriods, ceremonies },
  subjects: [{ subject, teachers, credits, creditsSource: 'settings'|'timetable'|null, weeks, basis: 'credits'|'slots', creditFormula, weekAllotment,
               totals: { broad, loose },          // 判定用（依 basis）
               slotTotals, creditTotals, deducted,        // 核對用
               sessions: [{ date, period, week, teacher, origin: 'timetable'|'move', move, versionId, parity,
                            conflict, deductions: [{ type, label, scope, source, confidence }],
                            inMode: { broad, loose } }] }],
  nonCreditSubjects: [...],
  moveLog: [{ ...move, status: 'applied'|'cancelled'|'from_empty'|'outside_semester'|'invalid', resolvedSubject, resolvedTeacher }],
  anomalies: [{ code, severity: 'error'|'warning', message, ... }],     // 班級層級
  students: [{
    student, absentTotal, absentAlert,
    summary: { noExclusion|majorExcluded: { reached, none, no_sessions } },   // 總覽用：各正式判定科目數
    absences: [{ id, date, period, type, typeLabel, majorEvent, subject, teacher, slotOrigin, move, deductions,
                 status: 'counted'|'not_counted_type'|'no_class'|'non_counted_period'|'non_credit'|'duplicate'|'superseded'|'outside_semester'|'unknown_type'|'invalid',   // superseded：手動登記被缺曠檔取代，列出不計入
                 counted: { broad, loose } }],
    subjects: [{ subject, countedAbsenceIds, otherLeaveIds,
                 verdict: { noExclusion|majorExcluded: { status: 'reached'|'none'|'no_sessions', label, mode: 'broad', reachedModes } },
                 modes: { broad|loose: { noExclusion|majorExcluded: {
                   total, absent, personal, missing, byType, numerator, excludedMajor, formula,
                   reached, remaining, level, crossing: { absenceId, date, period, cumulative } | null,
                   absenceIds, excludedAbsenceIds } } } }],
    anomalies: [...],                                                     // 該生的異常
  }],
  schedule,   // 內部結構；用 daySlots(result.schedule, date) 取任一天的實際課表
}
```

`weeklyBreakdown(result, studentId, subject, mode, variant)` 給報表用：每週上課節數（學分制＝該週表定節數 `allotted` − 該週扣除；另附 `slotSessions` 實際課表節數）、被扣除節數、計入缺課、累計，以及該週缺席明細。

## 異常代碼

| 代碼 | 等級 | 說明 |
|---|---|---|
| credits_unknown | error | 無法確定學分數，暫用逐節計數 |
| student_id_duplicate | error | 兩位學生的內部識別碼相同，分不出缺曠是誰的；兩人全部科目暫停 |
| total_basis_mismatch | warning | 完整週×學分＋零星週課表節數 與 課表逐節計數不同 |
| makeup_conflict | error | 同一個補課日有兩筆標記、指定上不同星期幾的課 |
| timetable_version_overlap | error | 課表版本日期重疊 |
| no_timetable_version | error | 上課日沒有課表版本 |
| move_from_empty | error | 調課原訂節次沒課（不套用） |
| move_subject_mismatch | error／warning | 調課單簡稱與實際搬走的科目不符。匯入的單沒經使用者確認＝error，相關科目提示再確認；確認過（`confirmed`）或手動登記＝warning |
| move_target_conflict | error | 同節多課（暫以調入者計算） |
| move_duplicate_from | error | 同一節被兩筆調課移出 |
| move_to_non_school_day / move_on_marked_day | warning | 調課到非上課日／假日考試日（天災停課不提示，#489） |
| move_outside_semester / move_invalid | error | 調課日期不在學期內／資料不完整 |
| absence_duplicate | warning/error | 同節重複登記（假別相同/不同），以第一筆為準 |
| absence_no_class | warning | 該節實際課表沒課（只限計入 1/3 的節次；第 0、8、9 節等不計入節次沒課是常態，判為 `non_counted_period`、不列異常，不進曠課累計） |
| absence_on_holiday / _exam / _mock / _activity | warning | 缺席落在不上課的日子或節次 |
| absence_on_conflict | error | 缺席節次有同節多課 |
| absence_outside_semester / absence_unknown_type / absence_invalid | warning/error | 學期外／假別無法辨識／資料錯誤 |
| absence_unknown_student | error | 學生不在名單 |
| mark_unknown_type / mark_invalid_date | error | 行事曆標記類別不明／標記有問題而沒有正確扣除（日期不存在、結束日早於開始日、逐節標記沒有節次或跨多天、補課日日期錯誤） |
| mode_rule_unknown_type | error | 扣除項目勾了未定義的類別 |
| ceremony_not_school_day | warning | 始業式／休業式日期不是週一～週五，未扣任何節次 |
| ceremony_invalid_date | error | 始業式／休業式日期不在學期內，未扣除 |

## 判定防護（2026-12-15）

學生某科會因 1/3 直接零分，所以結果要先過三道關才顯示「是否達 1/3」。三道關都不改任何數字，只決定要不要先暫停判定。

### 第二套算法（`src/crosscheck.js`）

依本文件的規則從頭再寫一次，不引用 `engine.js`、`schedule.js`、`constants.js`、`date.js` 的任何程式，假別對照、扣除類別、調課套用、補課日、始業式休業式、學分推算、週數都各自實作。

- `recompute(input)`：獨立算出每科兩種總節數，與每位學生每科在兩種重大變故處理下的分子、分母、是否達標。
- `crossCheck(input, result)`：拿 `computeClass` 的結果逐一比對，回傳 `{ ok, checked, mismatches }`。對不上的項目分 `total`（某科總節數）、`student`（某生某科）、`subjects`（科目清單不同）。
- 目前不支援的設定（`weekRule: 'partialActual'` 且沒有固定週數、未知的 `totalBasis`）回傳 `skipped`，不算對不上。
- 介面每次計算都會跑；第二套算法本身出錯也當成對不上。

### 判定前檢查（`app/model.js` 的 `readinessChecks`）

| 項目 | 沒過時 |
|---|---|
| 課表涵蓋整學期 | 不暫停判定：照算、結果標「暫定」（`result.blocked`），不出證據報告、預警單與總表；不列待處理（2026-12-29） |
| 課表沒有讀取錯誤（`timetable_errors`，#269） | 整班暫停判定：課表版本的 `readIssues` 落在計入節次或看不出哪一節、還沒按「確認無誤」、版本期間在本學期內 |
| 已匯入行事曆（至少一個非補課日的標記） | 整班暫停判定 |
| 班級年級已設定（行事曆有只限某年級的標記時） | 整班暫停判定 |
| 調課都已確認 | 只提示再確認，不暫停判定（2026-12-27） |
| 已有請假或缺曠資料 | 只提醒 |
| 缺曠匯入驗算通過 | 只提醒（各生已另外標「待驗算」） |
| 調課單都已匯入（使用者確認） | 不列待處理（2026-12-29）；下載證據報告與總表前要先確認（2026-12-26） |
| 缺曠檔每一列都看得出是誰（`attendance_rows`） | 列待處理，不暫停；之後的檔涵蓋到那一天才解除 |
| 第二套算法驗算一致 | 只提醒（對不上的科目已由下一節暫停） |
| 沒有待處理的錯誤 | 只提醒（相關科目已由下一節暫停） |

### 暫停判定（`src/gate.js` 的 `applyHolds`）

在結果上加 `sr.hold = [{ kind, code, message }]`（`kind`：`error`、`crosscheck`、`incomplete`）、`st.heldSubjects`、`result.gate = { held, classReasons }`。範圍盡量縮小到真正受影響的科目：

- 例外：`no_timetable_version`（上課日沒有課表版本）不暫停判定，見上表；沒有課表造成的週次不列入「學分公式和節數對不起來」。
- 全班層級的 error：有 `subjects`／`subject` 的（如 `credits_unknown`、`move_target_conflict`）只暫停那幾科；`absence_unknown_student` 不影響任何人；其他整班暫停。
- 學生層級的 error：`absence_invalid` 暫停該生全部科目；其他依日期、節次對到當節科目（含被調走的科目），對不到課就不暫停。
- 第二套算法對不上：總節數不同 → 全班該科；某生某科不同 → 只有那一格；其他 → 整班。
- 判定前檢查擋判定的項目：有給科目的只暫停那幾科，否則整班。
- 調課問題（`move_` 開頭的 error）例外（2026-12-27 使用者裁示）：不暫停判定。`src/move-notices.js` 產生 `sr.notices` 與 `result.moveNotices`（待確認、無法套用的調課仍不套用），使用者按「確認，解除提示」後記在 `pendingDone`，可取回；不改任何節數。

暫停判定的科目照常顯示數字供核對，但不顯示是否達 1/3、不計入風險清單，`subjectReport` 與 `buildWarningSlip` 會直接拒絕產出。

### 標準案例（`test/golden.test.js`）

14 個人工算好答案的案例（剛好 1/3、差一節、各假別、重大變故、第 0 節與第 8 節後、假日與考試、調課、學期外、始業式、示範資料、週六補課加回、連鎖調課、曠課累計不算第 8、9 節），引擎與第二套算法都要算出同一個答案。另有 `test/crosscheck.test.js` 以固定種子產生 800 個隨機案例比對兩套算法。

`test/golden-e2e.test.js` 另有從 Excel 檔匯入一路驗到判定的案例（分母 59／60／61、部分更新、重大變故、不認得的代碼）；`test/switch-week.test.js` 是換課表週的手算案例。

所有測試資料皆為虛構。

## 請假來源的優先順序（`app/model.js` 的 `absencesOf`）

同一位學生、同一天、同一節：週課表補登 ＞ 缺曠檔 ＞ 手動登記（含貼上）。手動登記落在缺曠檔涵蓋的日期、檔裡卻沒有那一節時列出但不計入；涵蓋範圍看**班級**（該班檔案的最早日～最晚日），學生沒出現在檔案裡也一樣（使用者 2026-12-25 裁示；驗算沒過的檔案不適用於沒出現的學生）；補登是使用者事後更正，不受這條限制。重大變故標記跟著「學生＋日期＋節次」走。計算引擎與第二套算法收到的都是套完優先順序的清單。

## 學生缺曠模組（`src/attendance/`）

學校系統匯出的缺曠 .xls → 學生 × 假別 × 節次（第 0～9 節完整）檢核與明細、計入 1/3 篩選（規則集中在 `DEFAULT_ATTENDANCE_RULES`）、兩條路徑驗算，再以 `toEngineAbsences` 把計入的缺席交給 `computeClass`。格式、異常與驗算見 [IMPORT.md §6](IMPORT.md)。

## 影響區間判定（src/uncertainty.js）

待確認事項（同節多課、待確認或簡稱不符未確認的調課、行事曆待確認項目）每一筆各重算一次另一種可能，取分子、分母往上與往下的最大幅度，多筆時同方向累加。最壞（分子最大、分母最小）未達＝未達；最好（分子最小、分母最大）已達＝已達；其餘暫停判定。分子、分母顯示目前算法的值；預警與剩餘節數取最壞。資料本身的錯誤、第二套算法不一致、缺少行事曆或年級仍照舊暫停。調課單備註「更改／更正」的列停用同班、較早發出、同科目、移入同一節的舊列。

## 調課核對與待處理（v1.13.0）

- 調課單依發單日期（同日依張次）逐張套用，每張用「原始課表＋前面已套用的調課」核對；任一列待確認時整張一起暫緩。
- 更改／取消單以整張換課鏈找原單：同班、較早、原訂或改訂節次相同者為候選，重疊最多的那張；重疊列停用。取消單先認內容完全相同的那張；取消單上的列一律不調課；還沒有原單時狀態為 `waiting`，不列提示；使用者恢復過的（`slipOff`）不算數，狀態 `restored`（使用者 2027-01-02，細節見 IMPORT.md）。
- 教師聯和同一天發的班級通知單相接的列，一律以班級通知單為準（`classCopyWins`，狀態 `copy` 或 `duplicate`），不參加上面各項比較，和匯入先後無關；第二套算法各自實作（使用者 2027-01-02）。
- 早於最早課表版本的學期內日期，調課科目用最早版本推定（`timetable_version_assumed`）。
- 使用者確認過的「單據寫法＝課表科目」記下來，下次同班同科直接帶入建議（設定頁可刪）。
- 同節多課只在全部套用後檢查；公式節數與逐節計數的差異先自行歸因，解釋不了的才列 `total_basis_mismatch`。
- 驗算不一致只暫停受影響的學生×科目。
- 行事曆活動、考試、假日上的缺曠：算不算一律跟該節是否計入總節數（分子分母同一把尺），不逐筆問、不擋定案；缺曠明細的 `deductions` 只供畫面註記「當天是○○」（1.19 起）。舊資料的 `cls.activityDecisions` 不再套用，`app/model.js` 的 `legacyActivityImpact` 在升級時比對新舊算法，列出改變的學生科目，按「知道了」後設 `activityDecisionsReviewed`。引擎仍接受輸入的 `activitySkipped`（狀態 `activity_skipped`），供相容與測試。
- 待處理事項由 `app/issues.js` 依根因分組，檢核結果頁、待處理頁、步驟列都讀它。

