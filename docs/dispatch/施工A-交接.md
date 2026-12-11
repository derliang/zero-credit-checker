# 施工A 交接（2026-12-11，台北時間）：給接手 Issue #9 實作的新對話

> 施工A session：local_a46130ea-dbe5-4527-8333-3824ed8a5609（A 軌，調度員 local_aa043321-76aa-4cf0-a6b2-57a47ee3a0e7）。
> 調度員決定：施工A 只寫完方案與交接；**實作由新對話接手**，且**方案定案（調度員回覆同意）前不動程式**。

## 1. 已完成（已在 main）
- PR #12（裁決記錄）、PR #14（三種節數算法＋本機 CI）已併入 main `07088f4`，正式站部署成功；main `npm test` 119 個全過。
- 三種節數：實際上課節數（narrow）／應上課節數（broad）／表定上課節數（loose）；始業式（開學日第1～3節）、休業式（全日）扣除；表定零星週算整週；`dataVersion` 1→2 遷移。規則與決定者見 `docs/ENGINE.md`〈規則來源〉、`docs/dispatch/使用者裁決-2026-12-11.md` 第四節。
- 本機 CI：`.githooks/pre-push` 自動跑 `npm test`；新 worktree／clone 先跑一次 `npm install`（`prepare` 設 `core.hooksPath`）。

## 2. 接手要做的事：Issue #9（方案 v2，**調度員 2026-12-11 已同意，可實作**）
- **方案全文**：同資料夾 `施工A-工作2-Issue9方案.md`（v2）。先讀它。
- 使用者原話：「讀全校檔，建立全校每天正式課表，但只統計使用者指定的學生」＋「我要最大彈性，可以挑選班級，也可以挑選個別學生」。
- 已定案：方案 B（`data.school` 全校一份，dataVersion 2→3）；統計對象＝整班或跨班個別學生（使用者）；課表匯入「統計」欄預設＝已統計的班勾、無班級時全不勾；行事曆標記存全校一份；其他班簡稱不符的調課存「待確認」不套用（後三項調度員決定）。
- **v2 的 3 題已定案（調度員決定，皆照建議）**：
  1. 挑個別學生時，該班名單可以只放被挑的幾位，不必先輸入全班。
  2. 「整班」時，名單上新增的學生自動算進統計。
  3. 跨班總覽本 PR 先做最小版：一張表多一欄「班級」。
- 分支：從 **main `07088f4`** 另開 `claude/issue9-school-timetable`（不要從 PR #14 分支開）。A 軌：push＋開 PR，不自己併、不碰 main、不部署。commit 作者 `git -c user.name="Claude-laptop" -c user.email="noreply@anthropic.com" commit`（筆電）。
- 介面只做最小可用改動，版面不重排（設計員 PR #13 全站改版另包；方案第四節的 8 個入口是給設計員的需求）。

## 3. 現況程式地圖（實作會碰的地方）
- `app/model.js`：`DATA_VERSION`（現為 2）、`migrateSettings`／`normalizeData`（遷移寫這裡）、`engineInput`（組引擎輸入）、`compute`（每班快取）、`subjectOrder`。
- `app/main.js`：`readImport`／`buildMovePreview`／`applyIcs`／`applyTimetable`／`applyMoves`（約 510–605 行）；課表與調課編輯動作（`tt-*`、`ver-*`、`move-*`，約 238–297、439–456 行）；班級切換 `class-switch`／`class-pick`。直接讀寫 `cls.timetableVersions`／`cls.moves` 約 30 處，改走 `timetableOf`／`movesOf` 存取函式。
- `app/views/importview.js`（課表預覽 `ttPreview`、調課預覽 `mvPreview`、行事曆 `icsPreview`）、`app/views/timetable.js`、`app/views/classes.js`、`app/views/subject.js`（129–140 行讀版本與調課）、`app/demo.js`（範例資料要改 v3）。
- 匯入函式庫 `src/import/index.js` `buildClassInput`、`checkMovesAgainstTimetable(preview, versionsByClass, sem)`（可直接餵全校 versionsByClass）、`marksForClass`（依 grade／className 過濾行事曆標記）。
- 引擎 `src/engine.js` 不需要改；計入假別只看 `src/constants.js` `COUNTED_LEAVE_TYPES`。

## 4. 測試與驗證（必做，交付前 `npm test` 全綠並附結果）
- 遷移 v2→v3：課表、調課、行事曆標記搬到 `data.school`；手動標記留班級；舊班級設 scope='class'；遷移前後 `computeClass` 結果相同。
- 統計對象：整班；挑學生（只算被挑的人，未挑者請假不影響結果；名單可只有被挑的人）；整班時新增到名單的學生自動被統計；跨班總覽合併兩班學生並帶班級。
- 全校匯入：未勾選班級的課表、調課仍存在；之後新增同名班級自動帶入課表、調課、行事曆標記；課表匯入「統計」欄預設勾選規則。
- 調課：核對使用全校課表；非統計班級簡稱不符存「待確認」不套用，改成統計並確認後才套用。
- 用虛構 3 班 docx 跑完整流程；再用瀏覽器實測範例資料。
- `npm test`（Node 18+）；改匯入或引擎輸入必補測試。虛構 docx 用 `test/helpers/docx-builder.js`；遷移測試範例見 `test/app.test.js`〈舊存檔（第 1 版）遷移〉。
- 遷移 v2→v3 要驗「遷移前後 `computeClass` 結果相同」。
- 瀏覽器實測：worktree 建 `.claude/launch.json`（`python -m http.server 8765`，不提交），開 `/app/`，用「試用範例資料」。

## 5. 注意
- 施工B（local_f15302be-015c-4603-907e-eff066bd0905，分支 absence-engine）在做缺曠 .xls 匯入，可能改計入假別（曠＋事＋缺）並改 SPEC.md；與本工作重疊時後併者 rebase。缺曠檔若帶全校學生名單，可當「挑個別學生」的名單來源（方案已預留，不依賴）。
- 既有規則觀察（不改，調度員已轉告使用者）：缺席登在被扣除的節次只計入表定，可能「只有表定達標」。
- 個資：repo 只放虛構資料。
- 更新 `docs/todo.md` 第 3 項狀態、SPEC.md §3、IMPORT.md、ENGINE.md（若引擎輸入說明有變）。
