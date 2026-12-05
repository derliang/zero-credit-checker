# 單科證據報告（Word／Excel 匯出）

在瀏覽器端直接產生 `.docx`（給家長、會議，A4 直式可列印）與 `.xlsx`（教務留存，可用公式核對），不需要後端、沒有相依套件。
範例檔（全部虛構）：執行 `node scripts/build-examples.mjs` 會在 `examples/` 產生 `範例_單科證據報告.docx` 與 `.xlsx`（`.gitignore` 不提交 Office 檔，以免誤傳真實資料）。

```js
import { computeClass } from './src/index.js';
import { exportSubjectReport, downloadFile } from './src/report/index.js';

const result = computeClass(input);
const out = exportSubjectReport(result, {
  studentId: 'st01', subject: '數學',
  input,                       // 原始資料：計算資料指紋、列出行事曆依據與課表版本
  schoolName: '…', termLabel: '115 學年度第 1 學期', className: '…',
  disputes: [{ absenceId, raisedOn, claim, handling, result: '維持'|'更正', decidedOn }], // 選填：家長異議
  dateStyle: 'roc',            // 預設民國日期；'iso' 為西元
  signers: ['製表人', '導師', '教務處', '學務處', '家長簽收'], // 預設值
  sections: ['conclusion', 'weekly'], // 選填：只輸出這些區塊（選擇版）；省略＝完整版
});
downloadFile(out.docx);       // 瀏覽器下載
downloadFile(out.xlsx);
```

## 完整版與選擇版

省略 `sections` 即「完整版」（全部項目）。給 `sections` 則為「選擇版」：基本資料（學生、科目、學期、產生時間、資料指紋）一律保留，其餘只輸出勾選的區塊；報告首頁與檔名標示「選擇版」與所含項目。可選區塊（`REPORT_SECTIONS`）：

| key | 區塊 | Excel 工作表 |
|---|---|---|
| conclusion | 綜合判定與結論算式 | 結論（判定表） |
| crossing | 達標時間點 | 結論（達標時間點欄） |
| weekly | 週次對照表（含每週缺席明細） | 週次對照、缺席明細 |
| totals | 全學期總修習節數明細（含行事曆依據） | 結論（算式表）、每節明細、行事曆依據 |
| moves | 調課紀錄與課表版本 | 調課與課表 |
| disputes | 家長異議與處理結果 | 家長異議 |
| anomalies | 需人工核對的事項 | 結論（核對事項） |
| regulations | 規定依據與資料版本 | 依據與版本 |
| signoff | 簽核欄 | （Word 才有） |

選擇版的 Excel 若引用到未輸出的工作表，該公式改存數值（數值仍是引擎結果）；自我核對照常執行。

三種模式名稱：實際上課（narrow）、扣除假日（broad）、全學期（loose）。

## 報表內容

| 區塊 | Word | Excel |
|---|---|---|
| 綜合判定（三種都達標／部分達標＝有爭議／都未達標，取自引擎 `verdict`） | 首頁色塊 | 結論 |
| 結論與算式：三模式 × 不排除／排除重大變故 | 一 | 結論（公式） |
| 達標時間點：哪一天哪一節跨過 1/3 | 二 | 結論、缺席明細 |
| 週次對照：每週應上、上課、計入缺課、累計，週下方列缺席與扣除明細 | 三 | 週次對照（公式） |
| 全學期總修習節數明細：基準算式、各模式扣除類別、被扣除節次、行事曆依據 | 四 | 結論、每節明細、行事曆依據 |
| 調課紀錄（含對調科目、已取消者）與課表版本生效期間 | 五 | 調課與課表 |
| 家長異議與處理結果（選填） | 六 | 家長異議 |
| 需人工核對事項（引擎異常） | 有則列出 | 結論 |
| 規定依據、計算設定、版本、資料指紋、自我核對、簽核欄 | 最後 | 依據與版本 |

規定依據逐字引自《高級中等學校學生學習評量辦法》（114 年 12 月 18 日修正）第5條第2項（全文，含「或總修習節數達十八節」）、第25條第1項、第2項，並註明本報表採「每週修習一節為一學分」以學分 × 週數推算。

日期一律用民國年（例：115/12/10（四））。檔案以 DEFLATE 壓縮（純 JavaScript 實作，`src/report/deflate.js`），範例 Word 約 16 KB、Excel 約 34 KB。

## 正確性保證

1. **不重算**：報表的每個數字都直接取自計算引擎結果，報表程式只做彙整與排版。
2. **自我核對**：輸出前核對「週次表上課節數合計＝總修習節數」「週次表與缺席明細的計入數＝曠課＋事假」（三模式共 9 項）；任何一項不一致，`exportSubjectReport` 直接拋錯、不輸出。
3. **Excel 公式鏈**：每節明細（逐節計入／扣除）→ 週次對照（COUNTIFS）→ 結論；缺席明細（逐筆是否計入）→ 週次對照、結論。公式儲存格同時寫入引擎算出的值。
   `python3 scripts/verify-xlsx-formulas.py 檔案.xlsx` 會把所有快取值改成 999，交給 LibreOffice 強制重算，再逐格比對：範例檔 352 個公式全部一致。
4. **資料指紋**：輸入資料（課表、調課、行事曆、請假、設定）的 SHA-256 印在每頁頁尾與版本欄；資料有任何更動，指紋就不同。
5. **可重現**：同一份資料與產生時間，輸出的檔案位元組完全相同。

`npm test` 含報表測試；`node scripts/build-examples.mjs` 重新產生範例檔。
