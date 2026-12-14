# 施工D 交接：介面改版（方案 1d）

更新：2026-12-14。接手者照這份接 `claude/ui-1d-shell`，做完後刪改本檔。

## 目前狀態
- 第 1 件「最後調課日期」：PR #21 已併入 main（3e0e927），正式站已部署。
- 介面改版分 3 包，調度員已同意順序：A 外框 → B 統計對象 → C 缺曠畫面。每包一個 PR，審過、使用者授權後才併。
- **包 A**：分支 `claude/ui-1d-shell`（基於 main 3e0e927），尚未開 PR。

## 包 A 進度
- [x] 深淺色跟隨系統（`bc63813`）：`app/styles.css` 深色 tokens（只限螢幕，列印維持淺色）、寫死白字改 token、新增 `--on-grade`（DESIGN.md §2）、`test/theme.test.js`。
- [x] 兩段流程導覽列＋步驟狀態、頂部第一列（DESIGN.md §3、§4）：狀態是純函式 `app/flow.js`（`flowStatus`、`canGoNext`），測試 `test/flow.test.js`；元件在 `app/views/shell.js`。
- [x] 第一次準備模式的上一步／下一步列（只在一次準備還沒全部完成時出現）、完成後「一次準備」收成一顆按鈕。
- [x] 手機（< 720px）步驟選單（底部面板，Esc 或點外面關閉）。
- [x] 步驟頁首（第 N 步，共 6 步）與空白狀態兩張選擇卡（班級與學生、課表、學期與行事曆、調課單）。
- [x] 取消「匯入資料」頁（`#/import` 轉到 `#/classes`）：課表、行事曆、調課單各回到自己的步驟頁（新增 `app/views/calendar.js`、`moves.js`、`leave.js`），備份還原移到計算設定（`#/settings?backup=1`）。
- [x] 「本學期沒有調課」略過鈕存在 `settings.noMoves`（舊檔由 `normalizeData` 補預設值）。
- [x] 匯入改預覽對話框（寬 ≤ 880px，按套用前不改資料）；名單、請假貼上即預覽（Issue #10）。
- [x] 先匯課表、後設學期（第 2 步在第 3 步前）時課表沒有起訖、整份算不出來：學期日期設定或行事曆匯入後由 `fillVersionDates`（`app/school.js`）補上，測試在 `test/school.test.js`。
- [x] 順手修：新頁面裡 `html` 範本內多包一層 `esc()` 造成雙重跳脫（名稱有 `&`、引號時刪除標記會對不上）。其他舊頁面（classes、settings、student、subject、timetable）還有同樣寫法，未改。
- [ ] **瀏覽器驗證**：雲端環境沒有瀏覽器，只用 jsdom 跑過各頁與完整第一次準備流程（空白→名單→匯入課表→學期→行事曆→調課單→請假→檢核結果、錯誤檔），沒有例外。**版面、深色、手機寬度都還沒看過**，開 PR 前要在真的瀏覽器看一次。

## 包 B（統計對象）
頂部摘要按鈕（短寫法「3 班＋5 位學生」，現有 `scopeSummary`）、挑選對話框／手機底部面板、班級與學生三態、請假貼上「班級」欄與「加入並設為統計」、同一學號在兩班都被統計時提醒、跨班總覽。計算引擎判定不改。

## 包 C（缺曠畫面）
缺曠 .xls 匯入（共用預覽對話框）、學生缺曠清單、學生頁缺曠統計分頁與明細、驗算結果呈現（不一致時不顯示計入數字、各科標待驗算、不出報告），接 `src/attendance/`。規則見 DESIGN.md §5〈缺曠統計〉。

## 注意
- 開工與比對前跑設計員的 `check-manuscript.py`。改 DESIGN.md 要同步稿件版本日期並先 commit，否則核對不過。
- 模擬頁很大，先去掉 `<style>`、`<svg>`、`style=` 再看。
- 本機 commit 作者依全域規則用裝置簡稱（這次是 `Claude-laptop`）。
- 瀏覽器驗證：暫時建 `.claude/launch.json`（`python -m http.server 8765 --bind 127.0.0.1`），開 `/app/index.html`，按「試用範例資料」；重新 navigate 會回到開始頁。該檔不提交。
- repo 只放虛構資料。
