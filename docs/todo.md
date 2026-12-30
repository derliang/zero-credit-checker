# 待辦

> 只列還沒做完的，一件事只寫一次。現況與規矩看 [交接事項](交接事項.md)，做完的看 [CHANGELOG](../CHANGELOG.md)。2026-12-30 整理前的全文（含各批回饋原話）在 [待辦舊版](歷史/2026-12-30-待辦舊版.md)。

## 接著做（依順序）

### 1. 課表匯入漏課與錯誤閘門（v1.37.0 仍有，未修）

- [ ] [#270](https://github.com/derliang/zero-credit-checker/issues/270) 最左欄「課後(輔)」整列漏讀。已有 [PR #271](https://github.com/derliang/zero-credit-checker/pull/271)（非本專案對話送出，併前要審差異、跑全套、升版號）。**要比 #269 先修或同版**，否則這種寫法的課表會被暫停判定。
- [ ] [#266](https://github.com/derliang/zero-credit-checker/issues/266) 橫跨兩個星期欄的儲存格只記到第一天。
- [ ] [#267](https://github.com/derliang/zero-credit-checker/issues/267) 某列少一個儲存格時當成空堂，可能整排錯位。
- [ ] [#268](https://github.com/derliang/zero-credit-checker/issues/268) 巢狀表格裡的課整格消失。
- [ ] [#269](https://github.com/derliang/zero-credit-checker/issues/269) 課表讀取錯誤要跟著版本保存；該班**暫停正式判定**，直到重新匯入或使用者確認（使用者 2026-12-30 裁示，不是擋下匯入）。

### 2. 使用者新增的判定規則 [#273](https://github.com/derliang/zero-credit-checker/issues/273)

- [ ] 調課單重複時發單日晚者為準；**發單日相同或都沒寫時，以後匯入的為準**（要改 `src/schedule.js`）。
- [ ] 其餘三條（颱風日調課照算、第 8 節不計、缺曠重複整段取代）現行已符合：補測試、寫進 SPEC 與 IMPORT。
- [ ] 要問使用者：設定裡若把第 8 節勾為計入，第 8 節就會計入；是否要鎖住。

## 使用者裁示「先不排」（2026-12-30；沒有使用者點名不要動工）

| Issue | 內容 | 開工前注意 |
|---|---|---|
| [#256](https://github.com/derliang/zero-credit-checker/issues/256) | 取消單筆調課後，整張調課單收合 | 未做：等調課規則那包併入後修 |
| [#257](https://github.com/derliang/zero-credit-checker/issues/257) | 「這頁怎麼用」移到按鈕列最右 | 已做（含 DESIGN.md §28），待檢核併入 |
| [#258](https://github.com/derliang/zero-credit-checker/issues/258) | 三張數字卡顯示「O 人・O 人次」 | 已做（使用者定：一律「N 人・M 人次」），待檢核併入 |
| [#259](https://github.com/derliang/zero-credit-checker/issues/259) | 點「預警」數字卡沒反應 | 沒重現（375、1024、1920 寬點卡片都會捲到名單）；已加落點外框與「只達提醒」名單，待檢核併入 |
| [#260](https://github.com/derliang/zero-credit-checker/issues/260) | 下載可選分班、PDF、輸出條項 | 「條項」範圍要先向使用者確認 |
| [#261](https://github.com/derliang/zero-credit-checker/issues/261) | 缺曠「不計入」明細排版 | 已做（使用者選 1b 側邊抽屜，DESIGN.md §33），待併入 |
| [#262](https://github.com/derliang/zero-credit-checker/issues/262) | 整批刪除表列出檔數與紀錄筆數 | 已做，待檢核併入 |
| [#263](https://github.com/derliang/zero-credit-checker/issues/263) | 年級畫面沒有回全校的入口 | 已做，待檢核併入 |
| [#204](https://github.com/derliang/zero-credit-checker/issues/204) | 只剩逐筆清單「各年級扣幾節」欄沒吃年級篩選（`app/views/deductions.js` 的 `crossImpact`） | 已做，待檢核併入 |
| [#207](https://github.com/derliang/zero-credit-checker/issues/207) | 展開看不計的節次與原因 | 已做，待檢核併入 |

另外 [#255](https://github.com/derliang/zero-credit-checker/issues/255)（匯入新版課表前列出差異）：使用者同意記為待辦，之後做。

## 小項（沒開 Issue，未排）

- [x] 行事曆步驟完成條件和固定行事表的寫法一致（2026-12-30，待併入）：完成判定不變，只有會扣節的缺日期算未完成。
- [x] 匯入行事曆時帶入課表的各節時間（2026-12-30，待併入）：先匯課表再匯行事曆才用得到；反過來仍用預設時間。
- [x] 手機缺曠名單卡頭分兩行；沒有缺曠紀錄的班停用班級總表（2026-12-30，待併入）。
- [x] 缺曠清單列出全部假別（不計入淡色）、班級名稱旁顯示導師、固定頁尾加版權聲明與版本日期、LICENSE（2026-12-30，待併入）。
- [ ] 下載的報表（預警單等）取導師的順序和畫面不同（全校課表優先於手動改的導師欄），且不讀缺曠檔的導師欄；要不要統一待使用者定。
- [ ] 全校總表 Word 版：級別小方塊貼字、第一欄班名略高；列印版班名與說明間少一個空格。
- [ ] 較早的模擬頁（`docs/design/mockups/`）仍畫三種算法、沒照 DESIGN.md §28 重做。

## 等使用者

- [ ] 重新匯出**完整**的全校缺曠檔（只放本機）。收到後：缺曠比對重跑、真實資料複驗、查喜喪假與身心調適假固定列出後是否仍有漏。
- [ ] 在網站上勾選確認一張調課單（細節只在本機報告）。
- [ ] 核對舊存檔裡先前貼上時自動標記的重大變故，是否都經會議通過。
- [ ] 匯入過調課單的舊存檔，把同一批調課單重新匯入一次（v0.11.1 起的要求）。
- [ ] 看新版畫面與下載結果（v1.15.0 之後的各版多半還沒看過），重新匯入課表後確認各班版本數。
- [ ] 決定：第 8、9 節勾選為計入時，「符合缺課條件」會含它們而「假別統計」仍排除，要不要一致。
- [ ] 確認：學校缺曠匯出檔是否包含全勤學生；行事曆待確認的停課項目哪些適用。

## 沒驗到（有機會時補）

- 實體手機、Firefox、Safari、實體印表機與瀏覽器列印對話框。
- 資料夾模式實機（含「匯入整個資料夾」、拖放資料夾、雲端硬碟兩台電腦輪流、兩個分頁同時開）。
- 用真實資料看新畫面；實際開下載的 Word／Excel／ZIP 看新欄名。
- v1.37.0 改過文字的匯入流程、刪除確認框、下載檔內容沒有在畫面上點過。
- PDF 匯入只驗過 Word 轉出的。
- 缺曠人工整理表寫「系統已登」、匯出檔沒有的少數格，原因沒查出（[紀錄](檢核/2026-12-26-匯出與缺曠判讀驗收.md)）。

## 不做（之後有需要再開）

- 效能：整頁重繪、引擎缺曠依科目分桶、自動儲存整檔寫入、解析移到 Web Worker。
- 首次載入打包（2026-12-27 維持現狀）。
- 三步彈出導覽；考試預設不改成只扣考試節次。
- git tag；拆 `app/main.js`。
