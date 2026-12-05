// 產生範例報表（虛構資料）：node scripts/build-examples.mjs [輸出資料夾]
import { writeFileSync, mkdirSync } from 'node:fs';
import { computeClass } from '../src/index.js';
import { exportSubjectReport } from '../src/report/index.js';
import { demoInput, demoDisputes, demoOptions } from '../examples/demo-input.js';

const outDir = process.argv[2] ?? new URL('../examples/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });
const result = computeClass(demoInput);
const out = exportSubjectReport(result, {
  studentId: 'st01', subject: '數學', input: demoInput, disputes: demoDisputes, generatedAt: '2026-12-22T02:30:00Z', ...demoOptions,
});
writeFileSync(`${outDir}/範例_單科證據報告.docx`, out.docx.bytes);
writeFileSync(`${outDir}/範例_單科證據報告.xlsx`, out.xlsx.bytes);
console.log('已產生', out.docx.fileName, out.xlsx.fileName, '自我核對', out.model.checksOk ? '全部一致' : '有不一致');
