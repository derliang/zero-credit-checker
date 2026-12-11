# 匯入解析層說明

把學校的 Word 課表、Word 調課單、Google 日曆 ICS 轉成計算引擎要的資料。純 JavaScript ES module，瀏覽器與 Node 18+ 都能跑，**不需要任何套件**（docx 解壓縮用內建的 `DecompressionStream`，XML 自行解析）。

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

## 1. 課表 docx：`parseTimetableDocx(data, { semester?, pairMode?, fileName? })`

支援的格式（每班一張表）：

- 表格前一段標題：「一一五學年度第一學期領域課程表　高一甲班　導師：○○○」→ 學年度、學期、班級、導師。
- 標頭列含「週一～週五」（可跨格，例如週三占兩格）；左側為節次欄（高中部／初中部兩欄時取第一欄）。
- 列：第0～7節、午餐（略過）、**課後輔導＝第8節**、**課後營隊＝第9節**（與調課單、行事曆的節次編號一致）。各節時間存入 `periodTimes`。
- 格內：「科目／教師」，教師可多位；「(雙語)」「(輔)」接回科目名；被拆成單字的姓名會接回。
- **單雙週**：格子有斜線（`tl2br`／`tr2bl` 框線）或以「／」分隔 → 線左（先出現）＝雙週、線右（後出現）＝單週。
- **同格兩科但沒有斜線**（例：本土語文分組、學群分組）→ 預設 `pairMode: 'group'`，當作分組同時上課，科目名以「／」合併，標黃待確認；設 `pairMode: 'parity'` 則當作單雙週。
- 同一天同一節分成兩格 → 分組同時上課。
- 表格後的備註：「※自11/23開始調課至期末」「※9/7調課至期末」→ 版本生效日；並提示「學期初～前一天需要調整前的課表」。只寫「※調課」沒有日期 → 標黃。
- 國中部班級（初／國）略過。

輸出：`{ academicYear, term, classes: [{ className, classKey, grade, homeroomTeacher, version: { id, label, startDate, endDate, cells }, periodTimes, remarks, cellNotes, warnings }], skipped, warnings, stats }`。
`version.cells` 即引擎的 `timetableVersions[].cells`。

`assembleVersions(versions, semester)`：同一班多份課表依生效日排序，前一版結束日＝下一版開始前一天；第一版晚於開學日時報 `version_gap_start`。

## 2. 調課單 docx：`parseMovesDocx(data, { semester? })`

- 每張表一張單；以標頭「原訂」「改訂」找欄位，「科目」「備註」欄可有可無。
- 每列：科目簡稱、原訂（月 日 星期 節）、改訂（月 日 星期 節）、備註；空白列略過。
- 班級取自表尾（如「高二甲(1)」→ 高二甲班、第 1 張）；國中部略過。
- 「※調動日期自 115 年 10 月 27 日至 10 月 29 日止」→ 調動期間與年份（跨年自動處理）；「教務處 10 月 22 日」→ 發單日。
- 檢查：日期與星期不符（紅）、日期不在調動期間（黃）、資料不完整（紅）；備註含「取消／作廢／撤銷」→ `cancelled: true`（黃，確認）。

`checkMovesAgainstTimetable(preview, versionsByClass, semester)`：以「原訂日期＋節次」在課表上定位科目，比對簡稱（每個字依序出現在全名即相符，數→數學）。

| status | 意義 | accepted |
|---|---|---|
| ok | 簡稱相符 | ✔ |
| mismatch | 簡稱與課表不符（紅） | ✘，使用者確認後才套用 |
| from_empty | 原訂節次課表上沒課（紅） | ✘ |
| no_version / no_timetable | 該日沒有課表版本／沒有該班課表（紅） | ✘ |
| cancelled / invalid | 取消／資料有誤 | ✘ |

另外，改訂節次原本有課、又沒有被同張單調走時，附 `targetWarning`（黃，可能變成同節兩課）；第1～7節與課後輔導等不計入時段互調時，附 `crossWarning`（黃）。

`assembleVersions` 合併同一班的多份課表（例如換課前、換課後兩個檔）：內容完全相同的只留生效最早的一份；沒有日期的舊版從開學日到下一版生效前一天；兩份內容不同都沒有日期時報 `version_order_unknown`。
`toEngineMoves(preview, check, { classKey, confirmedIds })` 只輸出已接受或使用者確認過的調課（取消的以 `cancelled: true` 帶入作紀錄）。

## 3. 行事曆 ICS：`importCalendar(text, { semester?, referenceDate?, periodTimes?, classNames? })`

ICS 解析（`parseIcs`）：

- 全日事件 `DTEND` 不含當天；UTC 時間（`Z`）加 8 小時（`tzOffsetMinutes` 可改）；`TZID` 時間視為本地時間；結束在午夜算前一天。
- 支援折行、跳脫字元、`RRULE`（DAILY／WEEKLY／MONTHLY，COUNT／UNTIL／INTERVAL／BYDAY／BYMONTHDAY）、`EXDATE`、`RECURRENCE-ID`。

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
| makeup | 補課、補班 | 需指定上星期幾的課 |
| ignore | 國中部專屬、週末、教師會議研習、班會社團自主學習等非計分時段、第0節／第8節以後 | high |

- 年級：標題含「高三」「高一二」「高初三」等 → 只對該年級；「高、初中」「全校」或無年級字樣 → 全部年級。班級專屬（如「戶外教學-高一甲」）只對該班。
- 節次：標題「(第6、7節)」「第6~9節」「5到9節停課」；沒寫則依時間與 `periodTimes` 重疊推算。
- 學期：自動配對「開學日 → 休業式」，依 `referenceDate`（預設今天）選學期，標黃請確認。
- 只有 `confidence: 'high'` 的項目預設採用（`accepted`）；其餘列在 `reviewItems` 等使用者確認。

`marksForClass(cal, { className, grade, acceptedSources })` → 該班的 `dayMarks`、`periodMarks`（引擎格式）。

## 4. 串接：`buildClassInput({ timetables, moves, calendar, semester?, className, confirmedMoveIds?, acceptedMarkSources? })`

組合某一班的引擎輸入（`semester`、`timetableVersions`、`moves`、`dayMarks`、`periodMarks`），另回傳 `moveChecks`（每筆調課的核對結果）與版本缺口警示。學生名單與請假紀錄另外加入。

## 5. 網頁介面怎麼存匯入結果（Issue #9，資料結構第 3 版）

函式在 `app/school.js`（純函式，`test/school.test.js` 測試）。資料結構見 [SPEC.md](SPEC.md) §2.11。

- **課表**（`applyTimetableImport`）：檔案裡每一班的課表都存進 `data.school.classes`，不論有沒有勾選。預覽的「統計（整班）」欄：勾選的班若還沒有班級資料就建立並設為整班；原本「不統計」的改成整班；已是「挑學生」的不動。預設勾選＝已在統計的班；尚無任何班級時全不勾（調度員 2026-12-11 決定）。
- **調課單**（`applyMovesImport`）：用全校課表核對（`checkMovesAgainstTimetable(preview, versionsByClass(data), semester)`），每一班都存。核對相符或使用者確認過的套用；簡稱不符且未確認的存成「待確認」（`pending: true`）不套用，之後在「課表與調課 → 調課紀錄」按「確認套用」（`confirmPendingMove`）。原訂節次沒課、沒有課表、資料有誤的不存（和以前相同）。預覽預設只列有統計對象的班，可勾「顯示其他班」。
- **行事曆**（`applyCalendarImport`）：採用的標記存成全校一份（保留 `grades`／`classes`），之前匯入的行事曆標記整份取代，各班手動標記不動。某班要刪除或改標行事曆來源的標記時，只在該班改成手動標記並記進 `calendarExcluded`，其他班不受影響。
- 之後新增同名班級（`classKey` 相同）時，自動帶入全校課表、調課、行事曆標記。
- 年級：課表與行事曆用 1～3，班級頁用 10～12（高一～高三），比對時統一換算（`normGrade`）。

## 6. 個資

測試只用程式合成的虛構樣本（`test/helpers/docx-builder.js`）。真實課表、調課單、行事曆不得提交；`.gitignore` 已擋 `*.docx`、`*.ics` 等資料檔。
