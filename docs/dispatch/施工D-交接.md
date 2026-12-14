# 施工D 交接（2026-12-14，上下文約 25 萬 token 停手）

## 已完成：第 1 件（最後調課日期）
- PR https://github.com/derliang/zero-credit-checker/pull/21 ，分支 `claude/last-move-date`，commit `dcfe23b`，待調度員審核併入。
- `npm test` 156/156；稿件核對通過（稿件版本改為 2026-12-14）。
- 程式：`app/model.js`（`issuedDateOf`、`moveSummary`）、`app/views/movenote.js`、`app/school.js`、DESIGN.md §4／§10。

## 第 2 件：尚未改任何程式
- 本機分支 `claude/ui-1d-shell` 已從 `claude/last-move-date` 開出，沒有 commit、沒 push。
- 分 3 包（已回報調度員），依序、各自可上線：
  - **A 外框**：深淺色跟隨系統、兩段流程導覽列＋步驟狀態、第一次準備上一步／下一步列、手機步驟選單、步驟頁首、「匯入資料」入口分散到各步驟（備份還原移到計算設定）、匯入改預覽對話框、貼上即預覽（Issue #10）。
  - **B 統計對象**：頂部摘要按鈕、挑選對話框／底部面板、班級與學生三態、請假貼上「班級」欄＋「加入並設為統計」、同學號兩班都統計時提醒、跨班總覽。
  - **C 缺曠畫面**：缺曠 .xls 匯入、學生缺曠清單、學生頁缺曠統計分頁與驗算結果（接 `src/attendance/`）、檢核結果與單科頁收尾。

## 接手要讀
- `CLAUDE.md`、`docs/design/DESIGN.md`（§2 深色 tokens、§3 版面與斷點、§4 元件、§5 頁面表）、`docs/design/mockups/`（`第一次準備.html` 有桌機與手機外框；`匯入預覽.html`、`請假紀錄.html`、`檢核結果.html`）。
- 模擬頁很大，先去掉 `<style>`、`<svg>`、`style=` 屬性再看，省很多 token。
- 改頁面前跑 `python ~/.claude/skills/dl-designer/scripts/check-manuscript.py .`。DESIGN.md 有改要同步稿件版本日期並先 commit，否則核對不過。

## 包 A 的現況落點
- `app/main.js`（約 680 行）：`nav()`、`classSwitcher()`、`saveStatus()`、`render()`／`parseRoute()`（`#/import` 要取消）、`readImport()`、`applyIcs/applyTimetable/applyMoves`、事件 `leave-preview`／`paste-preview`（要改成輸入即預覽）。
- `app/views/importview.js`：五種匯入預覽卡（ics、tt、mv、backup、請假貼上）要改成 ≤880px 對話框與各步驟頁；`settings.js`（備份還原搬入）、`classes.js`（名單貼上的預覽鈕）、`timetable.js`（內含 `#/import` 連結）、`overview.js`。
- `app/styles.css`：`:root` 缺 `--on-accent`／`--on-select`／`--on-danger` 與深色區塊；多處寫死 `#fff`（`.btn.primary`、`.tt .dh.sel`、`.tag.*`、`.toast`、`.avatar`、`.tools .btn[aria-pressed]`），深色時要改用 `--on-*`。`.pick-dim` 有寫死的 rgba。
- 流程狀態的判斷建議放成 `app/model.js` 的純函式並補測試（步驟：班級與學生、課表、學期與行事曆、調課單、請假紀錄、檢核結果）；「本學期沒有調課」略過鈕需要存進存檔（`normalizeData` 要能吃舊檔）。

## 環境
- 這台是筆電（主機名 `Liang-NB`），commit 作者用 `Claude-laptop <noreply@anthropic.com>`。
- 瀏覽器驗證：`.claude/launch.json` 用 `python -m http.server 8765 --bind 127.0.0.1`，開 `/app/index.html`，用內建瀏覽器按「試用範例資料」。重新 navigate 會回到開始頁。該檔不提交，本次已刪。

## 注意
- 2026-12-14 交接當下，方案週額度已用 96%（`get_usage` 顯示約 5 小時後重置）。
- 第 1 件沒驗到：真實調課單檔；深色模式（要等包 A）。
