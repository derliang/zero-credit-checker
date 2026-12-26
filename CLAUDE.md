# zero-credit-checker 協作說明

- 純前端：`src/` 計算引擎與匯入解析、`app/` 網頁介面（直接開 `app/index.html`，需經由本機伺服器或 GitHub Pages 提供，ES module 不能用 file://）。
- `npm test` 跑全部測試（Node 18+，無相依套件）。改引擎或匯入必須補測試。
- 本機 CI（範圍化 pre-push）：新 clone 先跑一次 `npm install`（`prepare` 設定 `core.hooksPath`）才生效。`.githooks/pre-push` 只轉呼叫 `.ci/ci-runner.py`，依這次 push 的變更檔決定範圍（設定在 `.ci/scopes.json`）：只改文件不跑測試；改 `app/styles.css` 只跑讀它的測試；改單一模組只跑「匯入到它」的測試；改 hook 或 `.ci/` 只做 runner 自我檢查；改 `package.json`、`app/main.js`、`app/views/*`、測試共用檔或對應不到的檔案，跑全套 `npm test`。同內容測過全綠會命中快取；同一 repo 同時只跑一組測試（機器鎖）。
  - 不提供跳過旗標，不要用 `--no-verify`。強制全套：`PRE_PUSH_FULL=1`；看會跑什麼：`PRE_PUSH_DRYRUN=1 PRE_PUSH_FILES=檔名 python .ci/ci-runner.py plan`。
  - **合併前關卡（整合者併 PR 前必跑）**：`python .ci/ci-runner.py gate`（全套 `npm test`）。範圍化全綠不等於全套全綠。新增測試或讀取新資料檔時，同步檢查 `.ci/scopes.json`。
  - 規則與工具來源：claude-skills 的 `共同記憶/WORKFLOW.md`〈本機 CI：範圍化測試〉。
- **GitHub 上不得出現真實資料**（本 repo 是公開的）：repo 只放虛構資料，真實課表、調課單、行事曆、請假紀錄、學生名單一律不得提交；文件、Issue、PR、留言、commit 訊息與截圖也不得出現由真實資料算出的數字（人數、節數、班級數）、班名、檔名、本機路徑。用真實資料驗證只寫「已在本機驗過」。commit、push、開 PR／Issue 前逐項檢查。

## 設計規範（改頁面前必讀）

- 本專案的設計規範在 [docs/design/DESIGN.md](docs/design/DESIGN.md)，定案的模擬頁在 `docs/design/mockups/`。一切頁面、版面、元件、樣式的工作以它為準。
- 新增、改版、調整任何頁面前，先讀它。沿用其中的 tokens 與元件規則，不寫死色碼與間距。
- 新頁面或大改版使用 `設計員` 技能（輸入 `/設計員`）：先在對話中出設計稿給使用者確認，定案後把規範與模擬頁更新回 `docs/design/`，和程式放在同一個 PR。
- 要偏離規範，先更新 DESIGN.md 並取得使用者確認，不要只改程式。
