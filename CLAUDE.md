# zero-credit-checker 協作說明

- 純前端：`src/` 計算引擎與匯入解析、`app/` 網頁介面（直接開 `app/index.html`，需經由本機伺服器或 GitHub Pages 提供，ES module 不能用 file://）。
- `npm test` 跑全部測試（Node 18+，無相依套件）。改引擎或匯入必須補測試。
- 本機 CI：`.githooks/pre-push` 在 push 前自動跑 `npm test`；新 clone 先跑一次 `npm install`（`prepare` 設定 `core.hooksPath`）才生效。
- 個資：repo 只放虛構資料。真實課表、調課單、行事曆、請假紀錄、學生名單一律不得提交。

## 設計規範（改頁面前必讀）

- 本專案的設計規範在 [docs/design/DESIGN.md](docs/design/DESIGN.md)，定案的模擬頁在 `docs/design/mockups/`。一切頁面、版面、元件、樣式的工作以它為準。
- 新增、改版、調整任何頁面前，先讀它。沿用其中的 tokens 與元件規則，不寫死色碼與間距。
- 新頁面或大改版使用 `設計員` 技能（輸入 `/設計員`）：先在對話中出設計稿給使用者確認，定案後把規範與模擬頁更新回 `docs/design/`，和程式放在同一個 PR。
- 要偏離規範，先更新 DESIGN.md 並取得使用者確認，不要只改程式。
