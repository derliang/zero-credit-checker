# 匯入解析層說明

把學校的課表、調課單（Word 或文字型 PDF）、Google 日曆 ICS、學生名單檔轉成計算引擎要的資料。純 JavaScript ES module，瀏覽器與 Node 18+ 都能跑，**不需要任何套件**（docx 解壓縮用內建的 `DecompressionStream`，XML 自行解析）。

> 所有匯入結果都是「待確認預覽」，每筆都附來源、理由與警示，**不會自動寫入計算**。
> 警示等級：`error` 紅（必須處理）、`warning` 黃（待確認）、`info` 提示。

```js
import { importers, computeClass } from './src/index.js';

const cal = importers.importCalendar(icsText);                       // 行事曆 → 學期起訖、不上課日
const tt  = await importers.parseTimetableDocx(buf1, { semester: cal.semester });
const mv  = await importers.parseMovesDocx(buf2, { semester: cal.semester });
const { input, moveChecks } = importers.buildClassInput({ timetables: [tt], moves: [mv], calendar: cal, className: '高一甲班' });
const result = computeClass({ ...input, students, absences });
```

匯入前先看檔頭與大小（`src/import/filecheck.js`）：舊版 .doc、把 .xlsx 當缺曠檔、不是行事曆的文字檔、空檔、超過 50 MB 都會擋下並說明原因。

## 1. 課表 docx：`parseTimetableDocx(data, { semester?, pairMode?, fileName? })`

支援的格式（每班一張表）：

- 表格前一段標題：「一一五學年度第一學期領域課程表　高一甲班　導師：○○○」→ 學年度、學期、班級、導師。
- 標頭列含「週一～週五」（可跨格，例如週三占兩格）；左側為節次欄：在第一個星期欄左邊逐格找能判讀成節次（第N節、課後輔導…）的格子，所以最左邊多一欄合併的「上午／下午」也能讀；高中部／初中部兩欄時取第一欄。有星期標頭卻一格都讀不到時報 `timetable_no_cells`（紅）。
- 列：第0～7節、午餐（略過）、**課後輔導＝第8節**、**課後營隊＝第9節**（與調課單、行事曆的節次編號一致）。各節時間存入 `periodTimes`。
- 格內：「科目／教師」，教師可多位；「(雙語)」「(輔)」接回科目名；被拆成單字的姓名會接回。
- **單雙週**：格子有斜線（`tl2br`／`tr2bl` 框線）或以「／」分隔 → 線左（先出現）＝雙週、線右（後出現）＝單週。
- **同格兩科但沒有斜線**（例：本土語文分組、學群分組）→ 預設 `pairMode: 'group'`，當作分組同時上課，科目名以「／」合併，標黃待確認；設 `pairMode: 'parity'` 則當作單雙週。
- **同一天同一節左右分成兩格**（使用者 2026-12-14）→ 左＝雙週、右＝單週，存成 `{ even: 左, odd: 右 }`。一半空白 → 那一週沒課（`null`），標黃待確認。半格內有兩科以上 → 那一週分組同時上課。
- 同一天同一節分成三格以上 → 規則未定，暫時當作分組同時上課，標黃待確認。
- 這條判讀只認「兩個儲存格」的結構；真實課表若用巢狀表格或畫線分割，尚未驗證。
- 學年度只取「學年度」前面 2～3 位數字或國字，標題前面緊接校名（「○○高中一一五學年度…」）也讀得到。
- 表格後的備註：「※自11/23開始調課至期末」「※9/7調課至期末」「※自115/11/23起」→ 版本生效日；並提示「學期初～前一天需要調整前的課表」。年份：備註寫了民國（或西元）年就用；否則依學年度＋學期推；學年度未知時依學期起訖推。只寫「※調課」沒有日期 → 標黃；**有日期卻推不出生效日（日期不存在、缺年份、看不出起訖）→ `timetable_remark_bad_date`（紅）**，不會默默當成從開學日生效。
- 國中部班級（初／國）略過。
- **沒整理過的原始檔（2026-12-26）**，讀不準就指出哪張表哪一列，不默默讀錯：
  - **教師個人課表**（格子寫的是班級，不是任課老師；標題常寫導師班）不匯入（`timetable_teacher_table`）。判斷：有課的格子一半以上寫班名。
  - 有課卻看不出第幾節的列（午餐、打掃、朝會等除外）→ `timetable_row_unread`（紅）。
  - 第1～7節出現兩列且內容不同 → 保留先讀到的，`timetable_period_twice`（紅）。
  - 同一班在一個檔案裡有兩張內容不同的表 → `timetable_duplicate_class`（紅）。
  - 有**刪除線**的文字不讀，列進 `cellNotes`（`interpretation: 'struck'`，黃）。
- Word 文字方塊（例如標題旁的「導師：○○○」）的文字會併入所在段落；Word 同時寫在 `mc:Choice` 與 `mc:Fallback` 的內容只讀 `mc:Choice`，不會讀兩次（課表、調課單共用）。

輸出：`{ academicYear, term, classes: [{ className, classKey, grade, homeroomTeacher, version: { id, label, startDate, endDate, cells }, periodTimes, remarks, cellNotes, warnings }], skipped, warnings, stats }`。
`version.cells` 即引擎的 `timetableVersions[].cells`。

`assembleVersions(versions, semester)`：同一班多份課表依生效日排序，前一版結束日＝下一版開始前一天，最後一版到學期末；備註寫明「至○月○日」（`endsAtSemesterEnd: false`，存檔時保留）或使用者改過的較早結束日不延長。第一版晚於開學日時報 `version_gap_start`。

## 2. 調課單 docx：`parseMovesDocx(data, { semester? })`

- 每張表一張單；以標頭「原訂」「改訂」找欄位，「科目」「備註」欄可有可無。
- 每列：科目簡稱、原訂（月 日 星期 節）、改訂（月 日 星期 節）、備註；空白列略過。
- 時段依「日期 → 星期 → 節次」三段讀，日期後面不得緊接數字（「10月27日」不會被拆成 10/2 第 7 節）；全形（）／～－：先轉半形，「10／27（二）3」「10/27(二)第三節」都可讀。星期空白照讀（只是不檢查星期）；**節次空白或沒寫節次 → 欄位不完整（紅）**。
- 同一個檔有兩種單，依**表尾署名**分辨（Issue #79）：
  - **班級通知單**（署名是班級，如「高二甲(1)」→ 高二甲班、第 1 張）：整張同一班，班級欄通常留白。
  - **任課教師聯**（署名是老師）：逐列採用自己的班級欄，拆成各班。班級通知單已有的同一筆（同班、同原訂、同改訂）拿掉，筆數記在 `stats.teacherDuplicates`；只在教師聯出現的保留並提醒（`move_teacher_only`，黃）；讀不出班級又對不到通知單的報錯（`moves_no_class`，紅），列為未能套用。
  - 國中部的列略過。
- 資料列讀到「教務處」或「調動日期」那一列為止。單據填滿時最後一筆會和「此　致」寫在**同一列**，照樣讀（Issue #78）。有內容但讀不懂的列一律報錯或提醒，不默默略過（`move_row_incomplete`、`move_note_only`）。
- 「※調動日期自 115 年 10 月 27 日至 10 月 29 日止」→ 調動期間與年份（跨年自動處理）；「教務處 10 月 22 日」→ 發單日。
- 檢查：日期與星期不符（紅）、日期不在調動期間（黃）、資料不完整（紅）；備註含「取消／作廢／撤銷」→ `cancelled: true`（黃，確認）。紅色訊息都寫「原始檔第 N 張表第 R 列」。
- **有刪除線的列**（2026-12-26）：可能已作廢，`move_struck`（黃）；就算日期、科目都對得上，核對結果也是 `mismatch`，使用者確認後才套用。

`checkMovesAgainstTimetable(preview, versionsByClass, semester)`：以「原訂日期＋節次」在課表上定位科目，比對簡稱（每個字依序出現在全名即相符，數→數學）。

| status | 意義 | accepted |
|---|---|---|
| ok | 簡稱相符 | ✔ |
| mismatch | 簡稱與課表不符（紅） | ✘，使用者確認後才套用 |
| from_empty | 原訂節次課表上沒課（紅） | ✘ |
| no_version / no_timetable | 該日沒有課表版本／沒有該班課表（紅） | ✘ |
| cancelled / invalid | 取消／資料有誤 | ✘ |

另外，改訂節次原本有課、又沒有被同一個檔案的單（同班）調走時，附 `targetWarning`（黃，可能變成同節兩課）；第1～7節與課後輔導等不計入時段互調時，附 `crossWarning`（黃）。

`assembleVersions` 合併同一班的多份課表（例如換課前、換課後兩個檔）：內容相同且生效日相同（沒標日期＝開學日）的只留一份；依生效日排序後，**只合併相鄰且內容相同**的版本，所以「X → Y（10/1 起）→ 改回 X（12/1 起）」三段都會保留；沒有日期的舊版從開學日到下一版生效前一天；兩份內容不同都沒有日期時報 `version_order_unknown`。網頁匯入（`app/school.js` `planTimetableImport`／`applyTimetableImport`）一律是「新增版本」，上面的合併只用在 `buildClassInput`，網頁不併、不刪已存的版本：

- **每發布一版課表，每一班都記一版**，內容沒改的也一樣（使用者 2026-12-26）。
- 發布日（`timetablePublishDate`）＝檔內備註與檔名括號（`(1005)`、`(1151005)`，年份依學年度＋學期推）上最新的日期；預覽的「這次課表的生效日」預填它，使用者可改。備註和檔名都沒有日期、班級又已經有版本時（`needdate`），要填了才能套用。
- 每班的生效日：第一份課表照檔案（備註日期；沒寫＝開學日）。之後的課表，備註寫了新日期照備註；備註日期（沒寫＝開學日）已被較早發布的課表用掉，就用發布日。
- 匯入順序不影響結果：每個版本記下發布日（`published`；舊版網站匯入的沒記，看檔名），較晚發布的課表先匯入、占到較早日期時，後匯入較早那份會把它改到它自己的發布日（預覽列出哪一版改成幾月幾日）。
- 同一個檔再匯一次、或同一天同內容 → 「已經匯入過」，不重複新增。舊版網站只匯出部分版本的存檔，重新匯入同一批檔即可補齊。
- 和已存版本生效日相同、內容不同（`sameDateVersions`，多半是修正後重匯），預覽先問「取代舊版本／兩份都保留」，沒選不能套用。
`toEngineMoves(preview, check, { classKey, confirmedIds })` 只輸出已接受或使用者確認過的調課（取消的以 `cancelled: true` 帶入作紀錄）。

## 3. 行事曆 ICS：`importCalendar(text, { semester?, fallbackSemester?, referenceDate?, periodTimes?, classNames? })`

檔案裡找不到「開學日→休業式」時用 `fallbackSemester`（網站傳入已設定的學期，`semesterSource: 'existing'`）。套用前 `calendarImportChanges` 列出原有標記會移除幾筆（Issue #100）。

ICS 解析（`parseIcs`）：

- 全日事件 `DTEND` 不含當天；UTC 時間（`Z`）加 8 小時（`tzOffsetMinutes` 可改）；`TZID` 時間視為本地時間；結束在午夜算前一天。
- 支援折行、跳脫字元、`EXDATE`、`RECURRENCE-ID`，以及 `RRULE`：
  - 頻率 DAILY／WEEKLY／MONTHLY／YEARLY；COUNT、UNTIL、INTERVAL、BYDAY、BYMONTHDAY、BYMONTH、WKST。
  - MONTHLY 的序數 BYDAY（`1WE` 每月第一個週三、`-1FR` 每月最後一個週五）；YEARLY 依 BYMONTH（預設 DTSTART 的月）＋BYMONTHDAY 或序數 BYDAY。
  - 規則依 **DTSTART 自己的時區**展開（UTC 的 `BYDAY=MO` 是 UTC 的週一），UNTIL 也用同一時區比較，展開後再換成本地日期。
  - 沒有結束日的規則展開到「學期結束」「基準日（`referenceDate`，預設今天）後 400 天」「檔案中非重複事件的最晚日期」三者最晚的一天，不是從 DTSTART 起固定天數。
  - 其他規則部分（BYSETPOS、BYWEEKNO、BYYEARDAY、BYHOUR…）略過並列 `ics_rrule_partial`（黃）；不支援的頻率（HOURLY 等）或「一年中第 N 個星期幾」列 `ics_rrule_unsupported`，只取第一次。

判讀（`classifyEvent`），每筆附 `decision`、`confidence`（high／medium／low）、`reason`、來源事件：

| decision | 規則 | 信心度 |
|---|---|---|
| semesterStart / semesterEnd | 「開學日」全日事件／「休業典禮、休業式」 | high |
| opening | 「始業式、始業典禮」→ 始業式標記，預設第1～3節，標題寫明節次時依標題（2026-12-11 定案）；引擎以此取代由開學日自動產生的始業式 | high |
| holiday | 國定假日名稱、補假、放假 | 全日 high |
| typhoon | 颱風假、天災停課、停班停課 | 全日 high |
| exam | 期中考、期末考、段考（排除重補修、自學、補考） | 全日 high |
| mock | 模擬考、模考 | 全日 high |
| activity | 標題寫明「第N節停課」 | high（附「隨班」等說明時 medium） |
| activity | 其他占用第1～7節的學生活動、全天活動、班級校外教學 | low（待確認） |
| exam／mock／holiday／typhoon | 標題同時含命題、成績、送印、截止、公布、公告、提醒、報名、會議等行政字樣 | medium（待確認，不自動採用） |
| makeup | 補課、補班 | 需指定上星期幾的課 |
| ignore | 國中部專屬、週末、教師會議研習、班會社團自主學習等非計分時段、第0節／第8節以後 | high |

- 年級：標題含「高三」「高一二」「高初三」等 → 只對該年級；「高、初中」「全校」或無年級字樣 → 全部年級。班級專屬（如「戶外教學-高一甲」）只對該班；有班級名單時以名單比對，規則同調課單班級欄：班名以數字結尾時後面緊接數字不算（「高一10」不配到「高一1班」），同一位置有較長的班名符合時只算長的。
- 節次：標題「(第6、7節)」「第6~9節」「5到9節停課」，國字也可（「第七節」「第六、七節」「第五至七節」「五到九節」）；沒寫則依時間與 `periodTimes` 重疊推算。
- 來源代碼（`source`，標記與預覽項目共用，勾選採用以此為準）：`ics:UID:開始日`；事件沒有 UID 時以「標題＋起訖日期時間」的雜湊代替（`ics:h1a2b3c4d:開始日`），同一天兩個沒有 UID 的事件不會互相連動。
- 跨日、有時間的事件（例：10/14 13:00 → 10/16 12:00）：逐日推算，第一天從開始時間到當天結束、中間各天全日、最後一天從 0 點到結束時間；占滿第1～7節的日子產生全日標記（`dayMarks`），其餘產生該日的節次標記（`periodMarks`），同一事件共用一個來源代碼。不會判為「不在上課時間」略過；活動類為 low（待確認）。
- 學期：自動配對「開學日 → 休業式」，依 `referenceDate`（預設今天）選學期，標黃請確認。
- 只有 `confidence: 'high'` 的項目預設採用（`accepted`）；其餘列在 `reviewItems` 等使用者確認。

`marksForClass(cal, { className, grade, acceptedSources })` → 該班的 `dayMarks`、`periodMarks`（引擎格式）。

匯入預覽列出「略過的項目」與理由，以及不在學期內的事件數；「待確認」有全選／全部不選。

**取得檔案**（`app/gcal.js`、`app/pickfile.js`）：公開 Google 日曆貼網址 → 下載 .ics → 選檔。網址記在使用者資料裡，下次直接顯示下載與選檔按鈕。支援 `showOpenFilePicker` 的瀏覽器（Chrome、Edge）選檔視窗直接停在「下載」資料夾。**瀏覽器做不到的**：網頁不能直接讀 Google 的網址（跨站），也不能自己到下載資料夾找檔案（Chromium 不讓網頁取得整個「下載」資料夾的權限），一定要使用者點選或拖進視窗。

## 4. 串接：`buildClassInput({ timetables, moves, calendar, semester?, className, confirmedMoveIds?, acceptedMarkSources? })`

組合某一班的引擎輸入（`semester`、`timetableVersions`、`moves`、`dayMarks`、`periodMarks`），另回傳 `moveChecks`（每筆調課的核對結果）與版本缺口警示。學生名單與請假紀錄另外加入。

## 5. 網頁介面怎麼存匯入結果（Issue #9，資料結構第 3 版）

函式在 `app/school.js`（純函式，`test/school.test.js` 測試）。資料結構見 [SPEC.md](SPEC.md) §2.11。

- **課表**（`applyTimetableImport`）：檔案裡每一班的課表都存進 `data.school.classes`，不論有沒有勾選。預覽的「檢核（整班）」欄：勾選的班若還沒有班級資料就建立並設為整班；原本「不檢核」的改成整班；已是「挑學生」的不動。預設勾選＝已在檢核的班；尚無任何班級時全不勾（調度員 2026-12-11 決定）。
- **調課單**（`applyMovesImport`）：用全校課表核對（`checkMovesAgainstTimetable(preview, versionsByClass(data), semester, movesContext(data))`），每一班都存。補課日依指定的星期幾核對；原課表對不到、但先前調課調進這一節的課對得到（連鎖調課）也算相符，判斷直接用引擎的 `buildActualSchedule`。核對相符或使用者確認過的套用；簡稱不符且未確認的存成「待確認」（`pending: true`）不套用，之後在「課表與調課 → 調課紀錄」按「確認套用」（`confirmPendingMove`）。原訂節次沒課、沒有課表、資料有誤的不存（和以前相同）。預覽預設只列有 0 學分檢核對象的班，可勾「顯示其他班」。
- **行事曆**（`applyCalendarImport`）：採用的標記存成全校一份（保留 `grades`／`classes`），之前匯入的行事曆標記整份取代，各班手動標記不動。已設定的學期和檔案裡某個學期重疊時用已設定的（日期不同會提醒），不依今天的日期挑；在預覽改學期起訖時，用新的起訖重新判讀整份檔案（`reclassifyCalendar`）。某班要刪除或改標行事曆來源的標記時，只在該班改成手動標記並記進 `calendarExcluded`，其他班不受影響。
- 之後新增同名班級（`classKey` 相同）時，自動帶入全校課表、調課、行事曆標記。
- 年級：課表與行事曆用 1～3，班級頁用 10～12（高一～高三），比對時統一換算（`normGrade`）。

## 6. 缺曠記錄 .xls（學校系統匯出）：`src/attendance/`

> 2026-12-11 新增。獨立目錄，不經過 `src/import/index.js`；用 `import { ... } from './src/attendance/index.js'`。
> 使用者裁決見 [dispatch/使用者裁決-2026-12-11-缺曠.md](dispatch/使用者裁決-2026-12-11-缺曠.md)。
> 網頁串接在 `app/attendance.js`（對名單、存原始格子、多份匯入合併、與手動登記合併、計算後核對），畫面在 `app/views/attendance.js`。多份匯入的合併規則見 §6.7。

```js
import { parseAttendanceXls, analyzeAttendance, attendanceDetails, toEngineAbsences, toEngineStudents, reconcileWithEngine } from './src/attendance/index.js';

const a = analyzeAttendance(parseAttendanceXls(arrayBuffer));   // 解析 → 彙總（路徑 A）→ 逐格重算核對（路徑 B）
if (!a.verification.ok) { /* 畫面與報表不得顯示計入數字 */ }
const s = a.attendance.students[0];          // s.types：假別 × 第0～9節；s.total 全部；s.counted 計入 1/3
attendanceDetails(a.attendance, s.student.key, 'absent');   // 點假別 → 明細（日期、星期、節次、計入原因）
```

### 6.1 檔案格式

- .xls（OLE 複合文件）：BIFF5／BIFF7（Excel 95，文字依 CODEPAGE 解碼，學校檔為 950＝Big5）與 BIFF8（Excel 97～2003，共用字串表）都支援。讀取器 `cfb.js`＋`xls.js` 零相依，以內建 `TextDecoder` 解碼。
- 一列＝某生某天。欄位：班級、班級名稱、座號、學號、姓名、導師姓名、日期（Excel 日期序號；也接受 115/8/31、1150831、2026-08-31。儲存格是**數字**時：7 位整數＝民國 yyymmdd（1150907）、8 位整數＝西元 yyyymmdd（20260908），其餘才當 Excel 序號，換算後年份要在 1912～2199，超出列為 `invalid_date`）、週別、星期、`o`（第 0 節）、`一`～`九`（第 1～9 節）、登錄日期。
- 節次欄名也接受 `0`～`9`、`第3節`、`早自習`。每格放一個假別字，空字串＝沒請假。
- 學生鍵：學號；沒有學號時用「班級#座號」。
- 有好幾張缺曠工作表時，依欄名對齊後接成一張讀（`multiple_sheets`）；欄位對不起來就整份不匯入並說明。
- 對名單（`matchStudents`）：先用學號（純數字忽略前導零）；檔案或名單沒有學號時才用班級＋座號。兩邊都有學號而且不同＝不同人，座號相同也不配對。同一學號有好幾筆時依序看檔案寫的班級、有沒有檢核、姓名、座號；仍分不出來就列在「名單沒有」，不猜。

### 6.2 假別代碼（`ATTENDANCE_CODES`）

| 格內字 | 假別 | 預設計入 1/3 |
|---|---|---|
| 曠 | 曠課 absent | ✔ |
| 事 | 事假 personal | ✔ |
| 缺 | 缺 missing（使用者：缺就是曠） | ✔（2026-12-11 使用者裁決） |
| 病／公／理 | 病假／公假／生理假 | — |
| 喪、婚 | 喜喪假 | — |
| 遲／早 | 遲到／早退（不折算） | — |
| 自 | 自（使用者：沒有參加第 8、9 節；只記錄、不計入） | — |

完整寫法（曠課、事假…）也認得，包括身心調適假（`wellbeing`）、產前假／娩假／流產假／陪產假／育嬰假（`maternity`），都不計入。這兩類學校用什麼單字代碼還沒查證，只認名稱。其他字一律列為 `unknown_code`（紅），**照原字完整記錄、呈現，不計入**，不會丟掉。

### 6.3 兩套數字

- **全部**：第 0～9 節、所有假別，完整記錄、完整呈現。
- **計入 1/3**：`DEFAULT_ATTENDANCE_RULES.countedPeriods`（第 1～7 節）且假別 ∈ `countedTypes`（曠、事、缺）。規則只在這一處設定，可傳入 `analyzeAttendance(parsed, rules)` 覆寫。
- 每筆記錄附 `counted`、`reason`（counted／period_not_counted／type_not_counted／unknown_code／duplicate）與 `reasonText`（例「第9節不計入 1/3」「病假不計入 1/3」）。

### 6.4 異常（`preview.anomalies`）

| 代碼 | 等級 | 說明 |
|---|---|---|
| unknown_code | error | 假別字無法辨識（記錄、不計入） |
| conflicting_cell | error | 同生同日同節出現兩次且假別不同，以先出現的列為準 |
| invalid_date / missing_student | error | 日期看不懂／沒有學號也沒有座號，該列各格無法採用（格數另計 `droppedCells`） |
| duplicate_cell | warning | 同生同日同節重複且假別相同，不重算 |
| weekday_mismatch / weekend_date | warning | 星期欄與日期不符／日期是週末 |
| student_info_conflict | warning | 同一學號的姓名、座號、班級前後不同 |
| missing_period_columns | warning | 檔案缺少某些節次欄 |
| name_extended_chars | warning | 姓名含 Big5 擴充字／造字（解出的字可能不對），列出座號請使用者核對；建名單時可逐字改正，改一次就記住（存檔的 nameFixes，只套用在同一人）  |
| duplicate_row / empty_row / blank_rows / multiple_classes / multiple_sheets | info | 同生同日多列／整列沒有假別／空白列／多個班級／多張工作表接在一起讀 |

### 6.5 驗算機制（使用者要求「絕不能錯」）

- **路徑 A**：`import.js` 解析 → `engine.js` 彙總。
- **路徑 B**（`verify.js`）：不使用 A 的任何中間結果，直接從工作表原始格子自己找欄位、去重、逐格計數（判斷與 A 相同、程式獨立寫：表頭＝前 30 列中第一個有日期欄、至少一個節次欄、且有學號或座號欄的列，標題列有「日期」字樣不會被誤認；去重前先把日期各自正規化成 YYYY-MM-DD，同一天寫成序號與「115/09/07」算同一天；全形數字與英文字母折成半形。合併驗算 `merge-verify.js` 用同一套 `locateColumns`、`isoOfCell`），與 A 的每一個「假別×節次」數字、每生總數、計入數比對；並檢查 A 自身的加總恆等式（各假別合計＝總數、各節合計＝總數、明細筆數＝總數、原始非空格數＝採用＋重複＋無效列的格）。兩條路徑共用的只有規則與代碼表（測試逐一鎖定）。
- 任何一項不一致 → `verification.ok = false`、該生 `verified = false`；`toEngineAbsences` 拒絕轉交。畫面與報表要明顯標示並且不給計入數字。
- **路徑 C**（本機）：`node scripts/verify-attendance.mjs <缺曠.xls>` 另以 Python xlrd 獨立讀檔重算，只印人數與總數，不印姓名學號；真實檔與輸出不得提交。

### 6.6 銜接每科計算

- `toEngineStudents(a)`、`toEngineAbsences(a)` → `computeClass` 的 `students`、`absences`（預設送計入的，加上第 0～9 節所有的「曠」「缺」——曠課累計要算，不計入節次由每科計算判為不計入、不影響 1/3；`{ include: 'all' }` 連其他不計入的也送）；`reconcileWithEngine(absences, result)` 逐筆核對每科計算有收到、沒有判為「假別不計入」，落在學期外的另列在 `notices`（`code: 'outside_semester'`），不算不一致：整學年的匯出檔會含其他學期的紀錄，不能因此擋下；每科計算另有 `absence_outside_semester` 異常列出。日期讀錯（例如數字日期被當序號）的情形在匯入時就列為日期無效。沒課、無學分科目只列出、不算不一致。
- 既有判定（`COUNTED_LEAVE_TYPES`）與缺曠規則一致：曠、事、缺都計入分子（2026-12-11 放行後完成）。`engineSupport(rules)` 檢查缺曠規則要計入的假別每科計算是否都會計入；若有不一致（例如自訂規則把病假也算進去），`toEngineAbsences` **整批拒絕**，不給少算的結果。

### 6.7 再匯入一次：依日期範圍合併（使用者 2026-12-14 裁示）

原本是「班級重疊就整份取代舊的那份」，已改掉。程式：`merge.js`（合併）、`merge-verify.js`（合併後驗算）、`app/attendance.js`。

- **規則**：新檔對它包含的每一班，只取代「該班在新檔最早日～最晚日（含端點）」內的舊紀錄；範圍外保留。
- **範圍**：用該班在新檔的所有可採用資料列，**沒有任何假別的列也算**（代表那天有匯出、沒有缺曠）。各班各自算，新檔沒有的班完全不動。
- **範圍內沒出現在新檔的學生**，他們範圍內的舊紀錄一樣移除。預覽列出人數、姓名與筆數。
- **班級怎麼認**：一律看**紀錄當初匯出檔所屬的班**（檔案寫的班級；檔案班名對不到名單時才用學生目前所在班）。新檔蓋掉哪一班的範圍、舊紀錄會被哪一班的範圍蓋掉，都用這個班，不用學生目前在名單上的班。這樣轉班生（例如 9/4 前在甲班、之後轉乙班）甲班時期的紀錄只會被之後的甲班檔取代，不會被乙班檔蓋掉，而且結果與甲、乙兩檔的匯入先後無關（Issue #43）。合併驗算路徑 B 重放時也記下每格的匯出班級，只清掉同班範圍內的格。檔案班名對名單：先找班名或班級代號完全相同的班；沒有才用開頭比對，且名單班名接在後面的字不能是數字（「高一1」不會對到「高一10」，Issue #45）。
- **存檔格式沒變**：每份仍只存原始格子，合併結果每次重新推導；舊存檔直接可讀。整份（含它自己蓋掉的範圍）都落在新範圍內的舊匯入才移除，例如同一檔重匯或較新的累計檔。**新檔驗算沒過**（自己的兩條路徑或合併後驗算）時不移除任何舊匯入（Issue #46）：舊紀錄仍被新檔範圍遮住、相關學生待驗算，刪掉新檔即可復原。
- **合併後驗算**：路徑 A 是「各份解析結果，去掉被後面匯入蓋到的紀錄」；路徑 B 不用 A 的紀錄，從各份原始格子照匯入順序逐份重放（先清範圍、再放入），兩邊逐「學生×日期×節次」比對假別與計入數。各份檔案自己的兩條路徑驗算照舊。任一層不一致，或某生的舊紀錄只被驗算沒過的檔案移除 → 該生「待驗算」，不交給各科、不出報告。
- **邊界的測試**：`test/attendance-merge.test.js`（部分重疊、端點、新檔在舊檔內、不重疊、同一檔重匯、部分學生、多班、三份並存、轉班生兩種匯入順序、舊存檔、驗算失敗）。
- **效能**：`mergedAttendance(data)` 的合併＋驗算結果會快取（Issue #62），匯入清單、清單內的每份匯入、名單上影響對名單的欄位（班 id、班名、班級代號、是否檢核、學生 id、座號、學號、姓名）都沒變時直接共用；任一項變了就重算。快取的結果呼叫端只能讀、不能改。
- **範圍外的舊紀錄**（更正檔最早或最晚那天已銷掉時，新檔範圍會變窄）：和新檔範圍重疊的舊匯入若有超出新檔範圍的紀錄，預覽列出日期、筆數與來源檔，問「要一併清掉嗎」，**預設保留**。勾了才把那些日期記在這份匯入的 `clears`（班 → 日期清單），合併與路徑 B 驗算都當成範圍內處理；刪掉這份匯入即復原。不重疊的其他匯入、同一批其他檔涵蓋的日期不列入。測試：`test/attendance-stale.test.js`。
- **要注意**：新檔裡只要有一列日期打錯成很早或很晚，範圍就會跟著變大。匯入前看預覽的起訖日與移除筆數。

## 7. 調課單：多張單與班名（v0.7.1）

- 同一原訂日期＋節次出現多筆：改訂時段相同 → 只算一次；不同 → 發單日較晚者覆蓋，畫面標「被後發單取代」並寫出以哪張為準。沒有發單日或同一天不猜。
- 重新匯入**同檔名、同發單日**的檔：v0.11.0 以前留下的「教師聯他班列記到別班」「同一筆記兩次」會自動清掉（這次檔案裡找得到出處的才清，其他不動）；使用者按過的「確認套用」「取消調課」會留著。
- 更正單少了幾列（同檔名、同發單日，這次的檔案沒有）：預覽列出來問要不要一併刪除，**預設保留**（`missingMoves`）。
- 沒有發單日又同檔名的單：原訂節次不同就當成另一筆，另給單號，不蓋掉上週的；原訂節次相同才當更正。
- 班級欄以全校課表的班名做開頭比對，後面的版本後綴忽略；對不到課表的單在匯入預覽列出，不套用。

## 7-1. 用缺曠檔建名單（2026-12-25，`rosterCandidates`／`addRoster`）

- 缺曠檔裡對不到名單的學生，依檔案的班名分組；使用者勾哪一班才加哪一班（學號、座號、姓名照檔案）。名單上沒有的班會新增（整班檢核）；「挑學生」的班加完列入檢核。
- 缺曠檔只列有缺曠紀錄的學生，**全勤的學生不在裡面**，名單要自己補齊。
- 不自動加：學號已在某班名單、同班有同名（或沒有學號時同座號）的人、班名對到不只一班、檔案沒寫班名。

## 8. 一次多個檔與拖放（v0.11.1，`app/importbatch.js`）

> 種類判斷自 2026-12-26 起看內容：`classifyFile` 讀 Excel 分辨缺曠檔與名單，讀 Word／PDF 分辨課表、調課單、名單。

- 調課單、缺曠 .xls 可以一次選或拖進多個檔（兩種也可以一起拖，先調課單、再缺曠檔，2026-12-25）；課表、行事曆、備份檔一次一個。結果必須和一個一個依序匯入相同（`test/importbatch.test.js`）。
- 缺曠：依檔案最後日期由舊到新匯入；最後日期相同時，檔案修改時間早的先。日期範圍重疊的檔，修改時間晚的一定排後面（更正檔把最後一天銷掉時，最後日期反而較早），預覽會寫明。每一份的預覽都以「前面幾份已匯入」計算。名單對不到任何人的檔不匯入並寫明。
- 調課單：每個檔都以「前面幾個檔已匯入」核對（`previewMoves`），再合併列出，每筆標來源檔。不同檔的單號可能相同，勾選用「第幾個檔＋單號」辨識。
- 讀不了的檔列出原因，其他檔照常；預覽期間不改動資料。
- 拖放：.ics、.json、.doc 看副檔名，.docx／.pdf 看內容分辨（同時有「原訂」「改訂」欄＝調課單；標題有「課表」「課程表」＝課表；`src/import/docxkind.js`）。看不出來，或混放調課單＋缺曠檔以外的不同種類時不匯入，請使用者改用按鈕，不猜。

## 9. PDF（`src/import/pdf.js`，2026-12-26）

`readDocx` 遇到 `%PDF` 開頭就改走 `readPdf`，輸出和 Word 相同的 blocks（段落與表格，含合併格、斜線），課表、調課單、名單的解析器直接沿用。**沒有用第三方函式庫**。

- 讀得到：有文字層、表格有框線的 PDF。格子裡自動換行靠 PDF 的段落標記（Word「另存為 PDF」預設有）接回；沒有標記時一行一段，並提醒核對（`pdf_untagged`）。
- 整份拒絕並說明：掃描影像（不做 OCR；只要有一頁是掃描頁就整份不匯入）、密碼保護或加密、字型沒有文字對照表、不支援的壓縮方式、表格框線不完整到分不出儲存格。
- PDF 讀不到刪除線（刪除線只是畫上去的線）：可能有作廢內容時請匯入 Word 檔。
- 驗證範圍：只用 Word 轉出的 PDF 驗過（本機真實檔＋`test/helpers/pdf-builder.js` 合成樣本）；其他軟體產生的 PDF 沒有驗過。若之後常遇到讀不了的 PDF，替代方案是內建 pdf.js（Apache-2.0，體積遠大於現在的讀取器）。

## 10. 學生名單檔（`src/import/roster.js`、`src/import/xlsx.js`，2026-12-26）

`parseRosterFile(data)` 依內容分辨 .xlsx、.xls、.docx／.pdf 表格、.csv／.tsv／.txt（UTF-8 或 Big5）。

- 版面一：標題列有「姓名」和「學號」或「座號」（可另有「班級」欄；沒有時用標題列上方的班名或工作表名稱）。
- 版面二：各班並排，班名寫在學號欄上方，右邊的座號、姓名欄看內容判斷。
- 只讀學號、座號、姓名；帳號、信箱等不讀。國中部略過。
- 列在「讀不準」不匯入：缺姓名、學號或座號看不懂、有刪除線、隱藏的列、學號重複、班名認不出。異動紀錄等看不出名單欄位的工作表列出名稱。
- 網站端（`rosterFileCandidates`／`addRoster`）：已在名單的學號、同班同名、（沒學號時）同座號不重複加；不會改掉或刪除既有學生。檔案沒寫班名加到目前的班級。預設只勾檢核中的班。

## 11. 整個資料夾（`app/folderimport.js`，2026-12-26）

第 2～6 步中有匯入檔案的頁首「匯入整個資料夾…」，或把資料夾拖進視窗。

- 逐檔分辨種類並列出內容（幾班、幾筆）；不匯入的列原因（舊版 .doc、壓縮檔、圖片、存檔檔案、教師個人課表、只有國中部、看不出種類、空檔、壞檔）。暫存檔（`~$`、`.DS_Store` 等）不列。一次最多 500 個檔。
- 勾選的依「課表 → 行事曆 → 名單 → 調課單 → 缺曠檔」一步步開原本的預覽，每一步按套用才寫入；調課單、缺曠檔各併成一步。行事曆有多份時預設只勾最新修改的一份。
- 瀏覽器可能先問「要上傳 N 個檔案嗎」：那是瀏覽器的固定用語，檔案只在本機讀，網站的 CSP 不准對外連線。

## 個資

測試只用程式合成的虛構樣本（`test/helpers/docx-builder.js`）。真實課表、調課單、行事曆不得提交；`.gitignore` 已擋 `*.docx`、`*.ics` 等資料檔。
