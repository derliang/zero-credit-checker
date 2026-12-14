# 施工D 交接：介面改版（方案 1d）

更新：2026-12-14。接手者照這份接 `claude/ui-1d-shell`，做完後刪改本檔。

## 目前狀態
- 第 1 件「最後調課日期」：PR #21 已併入 main（3e0e927），正式站已部署。
- 介面改版分 3 包，調度員已同意順序：A 外框 → B 統計對象 → C 缺曠畫面。每包一個 PR，審過、使用者授權後才併。
- **包 A**：分支 `claude/ui-1d-shell`（基於 main 3e0e927），尚未開 PR。

## 包 A 進度
- [x] 深淺色跟隨系統（`bc63813`）：`app/styles.css` 深色 tokens（只限螢幕，列印維持淺色）、寫死白字改 token、新增 `--on-grade`（DESIGN.md §2）、`test/theme.test.js`。`npm test` 158/158。**深色畫面還沒用瀏覽器看過。**
- [ ] 兩段流程導覽列＋步驟狀態、頂部第一列（DESIGN.md §3、§4）
- [ ] 第一次準備模式的上一步／下一步列、完成後收起「一次準備」
- [ ] 手機（< 720px）步驟選單
- [ ] 步驟頁首（第 N 步，共 6 步）與空白狀態兩張選擇卡
- [ ] 取消「匯入資料」頁：匯入入口分散到各步驟，備份還原移到計算設定
- [ ] 匯入改預覽對話框；請假、名單貼上即預覽（Issue #10）
- [ ] 瀏覽器驗證（桌機與手機寬度、深淺色、空白與錯誤狀態、主控台無錯誤）後開 PR

下一步：做導覽列。流程狀態建議寫成 `app/model.js` 的純函式並補測試（班級與學生、課表、學期與行事曆、調課單、請假紀錄、檢核結果）。「本學期沒有調課」略過鈕要存進存檔，`normalizeData` 要能吃舊檔。

## 包 A 的現況落點
- `app/main.js`：`nav()`、`classSwitcher()`、`saveStatus()`、`render()`／`parseRoute()`（`#/import` 要取消）、`readImport()`、`applyIcs`／`applyTimetable`／`applyMoves`、事件 `leave-preview`／`paste-preview`（改成輸入即預覽）。
- `app/views/importview.js`：ics、課表、調課單、備份、請假貼上五張預覽卡，要改成寬 ≤ 880px 的對話框與各步驟頁。
- 另有 `#/import` 連結或預覽鈕：`timetable.js`、`settings.js`、`classes.js`、`overview.js`。
- `movenote.js` 的最後調課日期提示要保留（DESIGN.md §4）。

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
