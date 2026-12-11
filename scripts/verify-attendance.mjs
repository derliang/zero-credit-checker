// 本機驗算：對學校匯出的缺曠 .xls 跑兩條（有 Python xlrd 時三條）獨立路徑核對，只印人數與總數，不印姓名學號。
// 用法：node scripts/verify-attendance.mjs <缺曠.xls>
// ⛔ 真實檔案與輸出都不可提交（.gitignore 已擋 *.xls）。
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseAttendanceXls, analyzeAttendance } from '../src/attendance/index.js';

const file = process.argv[2];
if (!file) { console.error('用法：node scripts/verify-attendance.mjs <缺曠.xls>'); process.exit(2); }

const a = analyzeAttendance(parseAttendanceXls(readFileSync(file)));
const { preview: pv, attendance: att, verification: v } = a;
const out = [];
const line = (s) => out.push(s);
line(`班級數 ${pv.classes.length}｜學生 ${att.totals.students} 人｜資料列 ${pv.stats.dataRows}｜空白列 ${pv.stats.blankRows}｜無效列 ${pv.stats.invalidRows}`);
line(`日期範圍 ${pv.dateRange?.from ?? '—'} ～ ${pv.dateRange?.to ?? '—'}`);
line(`非空格 ${pv.stats.rawCells}｜採用記錄 ${att.totals.records}｜重複格 ${att.totals.duplicates}｜無效列的格 ${pv.stats.droppedCells}`);
line(`規則：計入節次 ${att.rules.countedPeriods.join(',')}；計入假別 ${att.rules.countedTypes.join(',')}`);
line('假別（全部／計入 1/3）：' + att.totals.byType.map((t) => `${t.label} ${t.total}/${t.countedTotal}`).join('、'));
line(`計入 1/3 合計 ${att.totals.counted} 節`);
const anomalyCount = {};
for (const x of pv.anomalies) anomalyCount[`${x.code}(${x.severity})`] = (anomalyCount[`${x.code}(${x.severity})`] ?? 0) + 1;
line('異常：' + (Object.entries(anomalyCount).map(([k, n]) => `${k}×${n}`).join('、') || '無'));
line('— 路徑 A（匯入＋彙總）vs 路徑 B（原始格子逐格重算）—');
for (const c of v.checks) line(`${c.ok ? '✓' : '✗'} ${c.name}：${c.expected} / ${c.actual}`);
line(`逐生一致 ${Object.values(v.studentOk).filter(Boolean).length}／${att.students.length} 人；不一致項目 ${v.mismatches.length}`);

// 路徑 C：Python xlrd（完全獨立的 .xls 讀取器）。沒裝就略過並說明。
let thirdOk = null;
const py = spawnSync('python', [fileURLToPath(new URL('./verify-attendance-xlrd.py', import.meta.url)), file, att.rules.countedPeriods.join(',')], { encoding: 'utf-8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
if (py.status === 0) {
  const c = JSON.parse(py.stdout);
  const mine = Object.fromEntries(att.students.map((s) => [s.student.key, [s.total, s.counted]]));
  const keys = new Set([...Object.keys(c.students), ...Object.keys(mine)]);
  let diff = 0;
  for (const k of keys) if (JSON.stringify(c.students[k] ?? null) !== JSON.stringify(mine[k] ?? null)) diff++;
  const byCode = Object.entries(c.codes).map(([k, n]) => `${k} ${n}`).join('、');
  line(`— 路徑 C（Python xlrd 獨立讀檔）— 非空格 ${c.cells}｜計入 ${c.counted}｜各假別字 ${byCode}｜逐生不一致 ${diff} 人`);
  thirdOk = diff === 0 && c.cells === pv.stats.rawCells && c.counted === att.totals.counted;
} else {
  line(`— 路徑 C 略過：${(py.stderr || py.error?.message || '無法執行 python').split('\n').filter(Boolean).pop()}`);
}
const ok = v.ok && thirdOk !== false;
line(ok ? '結論：驗算通過' : '結論：⚠ 驗算不一致，不可採用計入數字');
console.log(out.join('\n'));
process.exit(ok ? 0 : 1);
