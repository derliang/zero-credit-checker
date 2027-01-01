// 報表匯出測試（全部虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeClass } from '../src/index.js';
import {
  buildSubjectReport, renderDocx, renderXlsx, exportSubjectReport, createZip, readZip, crc32, sha256Hex, stableStringify, formatDate, reportFileName,
} from '../src/report/index.js';
import { demoInput as rawDemo, demoDisputes, demoOptions } from '../examples/demo-input.js';
import { MORE_TICKED, baseInput, mathSlots, absencesAt } from './fixtures.js';

// 這裡驗的是報表機制（達標日、參考試算、休業式列）。範例資料要「到校都算」多勾開學典禮、學校活動才有達標的科目，
// 因此本檔把它當正式判定算法；預設（到校都算）的行為另見 rules-1226.test.js
const demoInput = { ...rawDemo, modeRules: { broad: [...MORE_TICKED], loose: [] } };
const dec = new TextDecoder();
const GEN = '2026-12-22T02:30:00Z';
const demo = () => {
  const result = computeClass(demoInput);
  const model = buildSubjectReport(result, { studentId: 'st01', subject: '數學', input: demoInput, disputes: demoDisputes, generatedAt: GEN, ...demoOptions });
  return { result, model };
};

test('ZIP：寫出再讀回，內容與 CRC 一致', () => {
  const z = createZip([{ name: 'a.txt', data: 'hello' }, { name: '中文/檔名.xml', data: '<x>測試</x>' }]);
  const files = readZip(z);
  assert.equal(dec.decode(files.get('a.txt')), 'hello');
  assert.equal(dec.decode(files.get('中文/檔名.xml')), '<x>測試</x>');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('SHA-256 標準向量與穩定序列化', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(stableStringify({ b: 1, a: [1, { d: 2, c: 3 }] }), stableStringify({ a: [1, { c: 3, d: 2 }], b: 1 }));
});

test('日期格式：民國與西元', () => {
  assert.equal(formatDate('2026-12-10'), '115/12/10（四）');
  assert.equal(formatDate('2027-01-01', 'iso'), '2027-01-01（五）');
  assert.equal(formatDate('2026-09-01', 'roc', false), '115/09/01');
});

/** 同一份範例、指定算法的報告 */
const demoOf = (result, mode) => buildSubjectReport(result, { studentId: 'st01', subject: '數學', input: demoInput, generatedAt: GEN, ...demoOptions, mode });

test('報表數字全部直接取自引擎，兩種算法各自出報告、兩種排除方式一致', () => {
  const { result } = demo();
  const sr = result.students[0].subjects.find((s) => s.subject === '數學');
  for (const mode of ['broad', 'loose']) {
  const model = demoOf(result, mode);
  for (const block of model.conclusion) {
    for (const row of block.rows) {
      const e = sr.modes[row.mode][block.variant];
      assert.equal(row.total, e.total);
      assert.equal(row.absent, e.absent);
      assert.equal(row.personal, e.personal);
      assert.equal(row.numerator, e.numerator);
      assert.equal(row.reached, e.reached);
      assert.equal(row.threshold * 3 >= row.total && (row.threshold - 1) * 3 < row.total, true);
    }
    assert.deepEqual(block.rows.map((x) => x.mode), [mode]);
  }
  assert.equal(model.checksOk, true);
  }
});

test('範例：到校都算達標、另一種未達 → 正式判定已達；排除重大變故後未達', () => {
  const { result, model } = demo();
  const [noEx, ex] = model.conclusion;
  assert.equal(noEx.verdict.status, 'reached');
  assert.equal(noEx.verdict.short, '達標');
  assert.equal(noEx.verdict.explain, '依「到校都算」已達 1/3');
  const all = ['broad', 'loose'].map((m) => demoOf(result, m).conclusion[0].rows[0]);
  assert.deepEqual(all.map((r) => r.total), [71, 82]);
  assert.deepEqual(all.map((r) => r.numerator), [24, 25]);
  assert.equal(ex.verdict.status, 'none');
  assert.equal(model.hasMajor, true);
  assert.equal(model.majorCount, 4);
  // 達標時間點：實際上課節數 71，第 24 節缺課（12/11 第1節）跨過 1/3
  assert.deepEqual(noEx.rows[0].crossing && { date: noEx.rows[0].crossing.date, period: noEx.rows[0].crossing.period, n: noEx.rows[0].crossing.cumulative }, { date: '2026-12-11', period: '1', n: 24 });
  // 考試節的缺席：到校都算、到校都算都不計（考試節不在分母），只有照學分算計入
  const onExam = model.absences.find((a) => a.id === 'L27');
  assert.deepEqual(onExam.countsIn, { broad: false });
  assert.deepEqual(demoOf(result, 'broad').absences.find((a) => a.id === 'L27').countsIn, { broad: false });
  assert.deepEqual(demoOf(result, 'loose').absences.find((a) => a.id === 'L27').countsIn, { loose: true });
});

test('週次表：每週上課節數加總＝應出席節數，累計缺課最後一週＝合計', () => {
  const { result, model } = demo();
  for (const m of ['broad', 'loose']) {
    const model = demoOf(result, m);
    assert.equal(model.weeks.reduce((a, w) => a + w.sessions[m], 0), model.conclusion[0].rows.find((r) => r.mode === m).total);
    assert.equal(model.weeks.at(-1).cumulativeCounted[m], model.weekTotals.counted[m]);
  }
  // 零星週：開學週（週二開學）與休業式週（週三）
  assert.equal(model.weeks[0].full, false);
  assert.equal(model.weeks.at(-1).full, false);
  // 病假、公假列出但不計入
  assert.equal(model.otherLeaveCount, 3);
});

test('調課：列出本科與對調科目，取消的調課標示已取消', () => {
  const { model } = demo();
  const ids = model.moves.map((m) => `${m.id}:${m.status}:${m.role}`);
  assert.ok(ids.includes('M01:applied:本科'));
  assert.ok(ids.includes('M02:applied:對調科目'));
  assert.ok(ids.includes('M03:cancelled:本科'));
  // 調課後的缺席：L31（12/11 第1節原為化學，調入數學）
  const l31 = model.absences.find((a) => a.id === 'L31');
  assert.equal(l31.slotOrigin, 'move');
  assert.equal(l31.dispute.result, '維持');
});

test('沒有重大變故事假時 hasMajor 為 false', () => {
  const input = baseInput({ absences: absencesAt(mathSlots(), ['曠課', '事假', '曠課']) });
  const result = computeClass(input);
  const model = buildSubjectReport(result, { studentId: 's1', subject: '數學', input, generatedAt: GEN });
  assert.equal(model.hasMajor, false);
  assert.equal(model.checksOk, true);
  assert.equal(model.basis, 'slots');
  renderDocx(model);
  renderXlsx(model);
});

test('Excel：工作表齊全、每個公式都有計算結果', () => {
  const { model } = demo();
  const files = readZip(renderXlsx(model));
  const wb = dec.decode(files.get('xl/workbook.xml'));
  for (const name of ['結論', '週次對照', '缺課明細', '每節明細', '調課與課表', '行事曆依據', '家長異議', '依據與版本']) assert.match(wb, new RegExp(`name="${name}"`));
  let formulas = 0;
  for (const [name, data] of files) {
    if (!name.startsWith('xl/worksheets/')) continue;
    const xml = dec.decode(data);
    for (const m of xml.matchAll(/<f>[^<]*<\/f>(<v>[^<]*<\/v>)?/g)) {
      formulas++;
      assert.ok(m[1], `${name} 有公式沒有計算結果`);
    }
  }
  assert.ok(formulas > 100, String(formulas));
  // 結論表只有「實際有上課」一列：應出席節數 71、曠課+事假 24、判定已達
  const sum = dec.decode(files.get('xl/worksheets/sheet1.xml'));
  assert.match(sum, /<c r="B14"[^>]*><f>'週次對照'!F\d+<\/f><v>71<\/v><\/c>/);
  assert.match(sum, /<c r="E14"[^>]*><f>COUNTIFS\([^<]*(?:"|&quot;)缺(?:"|&quot;)[^<]*\)<\/f><v>0<\/v><\/c>/); // 缺 欄（2026-12-11 起計入）
  assert.match(sum, /<c r="F14"[^>]*><f>C14\+D14\+E14<\/f><v>24<\/v><\/c>/);
  assert.match(sum, /<c r="I14"[^>]*t="str"><f>[^<]*<\/f><v>已達 1\/3<\/v><\/c>/);
});

test('Word：A4、含結論、每筆缺席、規定條文與資料指紋', () => {
  const { model } = demo();
  const files = readZip(renderDocx(model));
  const doc = dec.decode(files.get('word/document.xml'));
  assert.match(doc, /<w:pgSz w:w="11906" w:h="16838"\/>/);
  assert.ok(doc.includes('正式判定（到校都算）'));
  assert.ok(!doc.includes('有爭議'));
  assert.ok(doc.includes('第25條第1項'));
  assert.ok(doc.includes(model.header.fingerprint));
  for (const a of model.absences) assert.ok(doc.includes(`${a.shortDate} 第${a.period}節`), `缺少 ${a.id}`);
  assert.ok(files.has('word/footer1.xml'));
});

test('同樣資料與產生時間 → 輸出位元組完全相同（可重現）', () => {
  const a = exportSubjectReport(computeClass(demoInput), { studentId: 'st01', subject: '數學', input: demoInput, generatedAt: GEN, ...demoOptions });
  const b = exportSubjectReport(computeClass(demoInput), { studentId: 'st01', subject: '數學', input: demoInput, generatedAt: GEN, ...demoOptions });
  assert.deepEqual(a.docx.bytes, b.docx.bytes);
  assert.deepEqual(a.xlsx.bytes, b.xlsx.bytes);
  assert.equal(reportFileName(a.model, 'docx'), '缺課明細表_高一示範班_99_王小明（虛構）_數學_20261222.docx');
});

test('資料一改，指紋就不同', () => {
  const r1 = buildSubjectReport(computeClass(demoInput), { studentId: 'st01', subject: '數學', input: demoInput, generatedAt: GEN });
  const changed = { ...demoInput, absences: demoInput.absences.slice(1) };
  const r2 = buildSubjectReport(computeClass(changed), { studentId: 'st01', subject: '數學', input: changed, generatedAt: GEN });
  assert.notEqual(r1.header.fingerprint, r2.header.fingerprint);
});

test('找不到學生或科目時拋出錯誤', () => {
  const result = computeClass(demoInput);
  assert.throws(() => buildSubjectReport(result, { studentId: 'x', subject: '數學' }), /找不到學生/);
  assert.throws(() => buildSubjectReport(result, { studentId: 'st01', subject: '不存在' }), /找不到科目/);
});

test('DEFLATE：與 Node zlib 互相解壓一致（文字、隨機、空資料、長重複）', async () => {
  const zlib = await import('node:zlib');
  const { deflateRaw, inflateRaw } = await import('../src/report/deflate.js');
  let seed = 7;
  const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) & 0xff;
  const samples = [
    new Uint8Array(0),
    new TextEncoder().encode('<w:p><w:r><w:t>測試</w:t></w:r></w:p>'.repeat(500)),
    Uint8Array.from({ length: 70000 }, rand),
    new Uint8Array(100000).fill(65),
  ];
  for (const s of samples) {
    const mine = deflateRaw(s);
    assert.deepEqual(new Uint8Array(zlib.inflateRawSync(mine)), s);
    assert.deepEqual(inflateRaw(mine), s);
    assert.deepEqual(inflateRaw(new Uint8Array(zlib.deflateRawSync(s))), s); // 動態霍夫曼
  }
});

test('壓縮後 Word／Excel 明顯變小，且可讀回', () => {
  const { model } = demo();
  const docx = renderDocx(model);
  const xlsx = renderXlsx(model);
  assert.ok(docx.length < 60000, `docx ${docx.length}`);
  assert.ok(xlsx.length < 60000, `xlsx ${xlsx.length}`);
  assert.ok(dec.decode(readZip(docx).get('word/document.xml')).includes('學務處'));
  const stored = createZip([{ name: 'a.xml', data: 'x'.repeat(5000) }], undefined, { compress: false });
  assert.ok(stored.length > 5000);
});

test('簽核欄預設不含家長簽收（匯出檔不給家長簽回）；第5條第2項全文引用並附推算說明', () => {
  const { model } = demo();
  assert.deepEqual(model.signers, ['製表人', '導師', '教務處', '學務處']);
  assert.ok(!dec.decode(readZip(renderDocx(model)).get('word/document.xml')).includes('家長簽收'));
  assert.ok(model.regulations[0].text.includes('或總修習節數達十八節'));
  const doc = dec.decode(readZip(renderDocx(model)).get('word/document.xml'));
  assert.ok(doc.includes('以「學分 × 週數」推算基準節數'));
});

test('選擇版：只輸出勾選的區塊，基本資料一律保留', async () => {
  const { REPORT_SECTIONS } = await import('../src/report/index.js');
  const result = computeClass(demoInput);
  const out = exportSubjectReport(result, { studentId: 'st01', subject: '數學', input: demoInput, disputes: demoDisputes, generatedAt: GEN, ...demoOptions, sections: ['conclusion', 'weekly'] });
  assert.equal(out.model.edition.full, false);
  assert.match(out.docx.fileName, /^缺課明細表\(選擇版\)_/);
  const doc = dec.decode(readZip(out.docx.bytes).get('word/document.xml'));
  assert.ok(doc.includes('王小明（虛構）'));
  assert.ok(doc.includes('結論與算式') && doc.includes('週次對照表'));
  for (const gone of ['達標時間點', '調課紀錄與課表版本', '規定依據與資料版本', '家長簽收', '家長異議與處理結果']) assert.ok(!doc.includes(gone), gone);
  assert.ok(doc.includes('選擇版：正式判定與結論算式、週次對照表（含每週缺課明細）'));
  const files = readZip(out.xlsx.bytes);
  const wb = dec.decode(files.get('xl/workbook.xml'));
  assert.deepEqual([...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]), ['結論', '週次對照', '缺課明細']);
  // 留下的公式不得引用未輸出的工作表
  for (const [name, data] of files) if (name.startsWith('xl/worksheets/')) assert.ok(!dec.decode(data).includes("'每節明細'!"), name);
  // 完整版＝全選
  const fullOut = exportSubjectReport(result, { studentId: 'st01', subject: '數學', input: demoInput, generatedAt: GEN, sections: REPORT_SECTIONS.map((x) => x.key) });
  assert.equal(fullOut.model.edition.full, true);
  assert.throws(() => buildSubjectReport(result, { studentId: 'st01', subject: '數學', sections: ['xxx'] }), /未知的報表區塊/);
});

test('Excel 列印：每頁一頁寬、固定內容欄寬足夠、缺課明細用「計入／不計」', async () => {
  const { textWidth } = await import('../src/report/xlsx-writer.js');
  assert.equal(textWidth('115/12/10（四）'), 15);
  const { model } = demo();
  const files = readZip(renderXlsx(model));
  const wb = dec.decode(files.get('xl/workbook.xml'));
  const names = [...wb.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
  names.forEach((name, i) => {
    const xml = dec.decode(files.get(`xl/worksheets/sheet${i + 1}.xml`));
    assert.match(xml, /<pageSetup paperSize="9" orientation="(portrait|landscape)" fitToWidth="1" fitToHeight="0"\/>/, name);
    // 日期欄（含星期）寬度要放得下一整行
    const widths = Object.fromEntries([...xml.matchAll(/<col min="(\d+)" max="\d+" width="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]));
    for (const m of xml.matchAll(/<c r="([A-Z]+)\d+" s="\d+" t="inlineStr"><is><t xml:space="preserve">(1\d\d\/\d\d\/\d\d（.）)<\/t>/g)) {
      const col = [...m[1]].reduce((c, ch) => c * 26 + ch.charCodeAt(0) - 64, 0);
      if (widths[col] != null) assert.ok(widths[col] >= textWidth(m[2]), `${name} ${m[1]} 欄太窄`);
    }
  });
  const absIdx = names.indexOf('缺課明細') + 1;
  const abs = dec.decode(files.get(`xl/worksheets/sheet${absIdx}.xml`));
  assert.ok(!/<t xml:space="preserve">否<\/t>/.test(abs));
  assert.ok(abs.includes('>計入<') && abs.includes('>不計<'));
  assert.ok(abs.includes('病假不列入 1/3'));
  assert.match(wb, /_xlnm.Print_Titles" localSheetId="\d+">'缺課明細'!\$4:\$5</);
});

test('節數算法名稱與始業式／休業式：報表用新名稱，休業式扣除列入行事曆依據', () => {
  const { result, model } = demo();
  assert.deepEqual(model.conclusion[0].rows.map((r) => r.modeLabel ?? r.label ?? r.mode), ['到校都算']);
  // 範例休業式 116/01/21（四）：上午照常上課，數學第2、3節不扣
  assert.deepEqual(result.subjects.find((s) => s.subject === '數學').deductedByType.broad, { holiday: 2, typhoon: 2, exam: 5, activity: 2 });
  const row = model.calendar.find((c) => c.type === '休業式');
  assert.ok(row, '行事曆依據缺休業式');
  assert.equal(row.scope, '第1、2、3、4節');
  assert.equal(row.source, '學期設定：休業式');
  const pm = model.calendar.find((c) => c.label === '休業式中午以後（學期結束）');
  assert.deepEqual([pm?.type, pm?.scope, pm?.source, pm?.effect], ['休業式', '第5、6、7節', '固定規則：休業式只上半天，中午以後學期結束', '不列入節數']);
  assert.match(model.weekRuleText, /按實際上課日/);
  const doc = dec.decode(readZip(exportSubjectReport(result, { studentId: 'st01', subject: '數學', input: demoInput, generatedAt: GEN, ...demoOptions }).docx.bytes).get('word/document.xml'));
  assert.ok(doc.includes('到校都算'));
  for (const other of ['照學分算', '參考試算']) assert.ok(!doc.includes(other), `只輸出選到的算法：${other}`);
  for (const old of ['扣除假日', '>全學期<']) assert.ok(!doc.includes(old), old);
});

test('報表含「缺」：結論列分欄、合計＝曠＋事＋缺，報表自我核對全部一致', () => {
  const input = baseInput({ absences: absencesAt(mathSlots(), ['曠課', '缺', '事假', '缺', '病假', '缺']) });
  const result = computeClass(input);
  const model = buildSubjectReport(result, { studentId: 's1', subject: '數學', input, generatedAt: GEN, mode: 'loose' });
  const row = model.conclusion.find((b) => b.variant === 'noExclusion').rows.find((r) => r.mode === 'loose');
  assert.deepEqual([row.absent, row.personal, row.missing, row.numerator], [1, 1, 3, 5]);
  assert.ok(model.checksOk, JSON.stringify(model.checks.filter((c) => c.expected !== c.actual)));
  const files = readZip(renderXlsx(model));
  const sum = dec.decode(files.get('xl/worksheets/sheet1.xml'));
  assert.match(sum, /<f>C(\d+)\+D\1\+E\1<\/f><v>5<\/v>/);
  const doc = dec.decode(readZip(renderDocx(model)).get('word/document.xml'));
  assert.match(doc, /缺課節數（曠課＋事假＋缺）÷ 全學期應出席節數，達三分之一/);
});

test('報表說明文字的計入假別依設定產生，不寫死「曠課、事假」', () => {
  const input = baseInput({ absences: absencesAt(mathSlots(), ['缺']) });
  const model = buildSubjectReport(computeClass(input), { studentId: 's1', subject: '數學', input, generatedAt: GEN });
  const doc = dec.decode(readZip(renderDocx(model)).get('word/document.xml'));
  assert.match(doc, /只有曠課、事假、缺計入/);
  const xml = [...readZip(renderXlsx(model)).entries()].filter(([n]) => n.startsWith('xl/worksheets/')).map(([, d]) => dec.decode(d)).join('');
  assert.match(xml, /只有曠課、事假、缺計入；病假、[^<]*遲到、早退、自等列出但不計入/);
  assert.doesNotMatch(doc + xml, /只有曠課、事假計入/);
});

test('某種算法應出席節數為 0：Excel 判定公式與引擎一致（無上課節數），Word 不出現 null 節', () => {
  // 物理整段停課到只剩照學分算有節數 → 到校都算、到校都算的節數為 0
  const input = baseInput({ dayMarks: [{ date: '2026-08-01', endDate: '2027-02-28', type: 'typhoon', label: '長期停課' }] });
  const result = computeClass(input);
  const sr = result.students[0].subjects.find((s) => s.subject === '物理');
  assert.equal(sr.modes.broad.noExclusion.level, 'no_sessions');
  // 正式判定依到校都算：節數為 0 → 無上課節數（不給 0 分）
  assert.equal(sr.verdict.noExclusion.status, 'no_sessions');
  const model = buildSubjectReport(result, { studentId: 's1', subject: '物理', input, generatedAt: GEN });
  const row = model.conclusion[0].rows.find((r) => r.mode === 'broad');
  assert.equal(row.noSessions, true);
  assert.doesNotMatch(row.formula, /0 < 0|≥ 0/);

  const sum = dec.decode(readZip(renderXlsx(model)).get('xl/worksheets/sheet1.xml'));
  const cell = (ref) => new RegExp(`<c r="${ref}"[^>]*>(?:<f>([^<]*)</f>)?<v>([^<]*)</v></c>`).exec(sum);
  // 結論表第一組：14 列資料、15 列正式判定
  const i14 = cell('I14');
  assert.equal(i14[2], '無上課節數');
  assert.match(i14[1], /^IF\(B14&lt;=0,(?:"|&quot;)無上課節數(?:"|&quot;),IF\(F14\*3&gt;=B14/);
  assert.equal(cell('J14')[2], '—');
  const b15 = cell('B15');
  assert.equal(b15[2], '無上課節數');
  assert.match(b15[1], /^IF\(I14=(?:"|&quot;)無上課節數(?:"|&quot;)/);
  // 改用有節數的算法出參考試算：照一般公式判定
  const trial = buildSubjectReport(result, { studentId: 's1', subject: '物理', input, generatedAt: GEN, mode: 'loose' });
  assert.equal(trial.trial, true);
  assert.match(dec.decode(readZip(renderXlsx(trial)).get('xl/worksheets/sheet1.xml')), /<c r="I14"[^>]*><f>[^<]*<\/f><v>未達<\/v>/);

  const doc = dec.decode(readZip(renderDocx(model)).get('word/document.xml')).replace(/<[^>]+>/g, '');
  assert.doesNotMatch(doc, /null/);
  assert.doesNotMatch(doc, /達 0 節才達/);
  assert.match(doc, /無上課節數/);
});

test('檔名日期與壓縮檔內檔案時間一律用台灣時間（UTC+8），台灣早上 8 點前不會差一天', async () => {
  const { bundleReports } = await import('../app/report.js');
  const { demoData } = await import('./helpers/demo-fixture.js');
  const { compute } = await import('../app/model.js');
  const { taiwanDate, buildWarningSlip } = await import('../src/report/index.js');
  const at = '2026-12-21T23:30:00Z'; // 台灣 2026-12-22 07:30
  assert.equal(taiwanDate(at), '2026-12-22');
  assert.equal(taiwanDate(new Date(at)), '2026-12-22');
  const result = computeClass(demoInput);
  const model = buildSubjectReport(result, { studentId: 'st01', subject: '數學', input: demoInput, generatedAt: at, ...demoOptions });
  assert.match(model.header.generatedAtText, /^115\/12\/22 07:30$/);
  assert.match(reportFileName(model, 'docx'), /_20261222\.docx$/);

  const dos = (zip) => {
    const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const t = dv.getUint16(10, true);
    const d = dv.getUint16(12, true);
    return `${(d >> 9) + 1980}-${(d >> 5) & 15}-${d & 31} ${t >> 11}:${(t >> 5) & 63}`;
  };
  assert.equal(dos(createZip([{ name: 'a', data: 'x' }], new Date(at))), '2026-12-22 7:30');
  assert.equal(dos(createZip([{ name: 'a', data: 'x' }])), '2026-1-1 0:0'); // 預設固定時間（台灣 2026-01-01 00:00）

  const d = demoData();
  const cls = d.classes[0];
  const r = compute(d, cls, 1);
  const st = r.students.find((s) => !s.pendingVerify && s.subjects.length);
  const out = bundleReports(d, cls, r, [{ studentId: st.student.id, subject: st.subjects[0].subject }], ['docx'], '缺課明細表', undefined, new Date(at));
  assert.match(out.file.fileName, /_20261222\.zip$/);
  assert.equal(dos(out.file.bytes), '2026-12-22 7:30');
  assert.match([...readZip(out.file.bytes).keys()][0], /_20261222\.docx$/);

  // 預警單未給製表日期時用台灣今天
  const slip = buildWarningSlip(r, { studentId: st.student.id });
  assert.equal(slip.generatedAt, taiwanDate());
});

test('報表檔強化：特殊字元、_xHHHH_ 轉義、工作表名稱、檔名、Word 不詢問更新欄位', async () => {
  const { Sheet, buildXlsx, esc, validateSheetName } = await import('../src/report/xlsx-writer.js');
  const { fileNamePart, uniqueFileNames } = await import('../src/report/index.js');
  const NASTY = 'A&B<C>\u0001D￾E￿F\uD800G';
  assert.equal(esc(NASTY), 'A&amp;B&lt;C&gt;DEFG');
  assert.equal(esc('😀'), '😀'); // 成對的代理字元保留

  // 1、2：姓名含 U+FFFE／U+FFFF 仍是合法 XML；_x0041_ 寫成 _x005F_x0041_
  const input = structuredClone(demoInput);
  input.students[0].name = NASTY;
  input.absences[0].note = 'code_x0041_';
  const result = computeClass(input);
  const model = buildSubjectReport(result, { studentId: 'st01', subject: '數學', input, generatedAt: GEN, ...demoOptions, className: NASTY });
  for (const bytes of [renderXlsx(model), renderDocx(model)]) {
    for (const [name, data] of readZip(bytes)) {
      if (!name.endsWith('.xml')) continue;
      assert.doesNotMatch(dec.decode(data), /[￾￿\u0001]/, name);
    }
  }
  const absXml = [...readZip(renderXlsx(model))].filter(([n]) => n.startsWith('xl/worksheets/')).map(([, d]) => dec.decode(d)).join('');
  assert.match(absXml, /code_x005F_x0041_/);
  assert.doesNotMatch(absXml, /code_x0041_/);

  // 3：工作表名稱驗證、列印標題的單引號
  for (const bad of ['', '   ', "'a", "a'", 'History', 'history', 'a/b', 'x'.repeat(32)]) assert.throws(() => validateSheetName(bad), /工作表名稱不合法/);
  assert.throws(() => buildXlsx([new Sheet('表'), new Sheet('表')]), /工作表名稱重複/);
  const sh = new Sheet("王's 表");
  sh.set(1, 1, { v: 'x' });
  sh.printTitleRows = [1, 1];
  const wb = dec.decode(readZip(buildXlsx([sh])).get('xl/workbook.xml'));
  assert.match(wb, /<definedName name="_xlnm.Print_Titles" localSheetId="0">'王''s 表'!\$1:\$1<\/definedName>/);

  // 4：檔名去控制字元、結尾句點；壓縮檔內同名檔案去重
  assert.equal(fileNamePart(' 王\u0001小明.￾'), '王小明');
  assert.equal(fileNamePart('..a.b..'), 'a.b');
  assert.doesNotMatch(reportFileName(model, 'docx'), /[\u0000-\u001f￾￿]/);
  assert.deepEqual(uniqueFileNames(['a.docx', 'A.docx', 'a.docx', 'b.xlsx']), ['a.docx', 'A(2).docx', 'a(3).docx', 'b.xlsx']);

  // 5：Word 不設定 updateFields（開檔不再詢問是否更新欄位）
  const settings = dec.decode(readZip(renderDocx(model)).get('word/settings.xml'));
  assert.doesNotMatch(settings, /updateFields/);
});

test('整批打包：同名報告不互相覆蓋', async () => {
  const { bundleReports } = await import('../app/report.js');
  const { demoData } = await import('./helpers/demo-fixture.js');
  const { compute } = await import('../app/model.js');
  const d = demoData();
  const cls = d.classes[0];
  const r = compute(d, cls, 1);
  const st = r.students.find((s) => !s.pendingVerify && s.subjects.length);
  const item = { studentId: st.student.id, subject: st.subjects[0].subject };
  const out = bundleReports(d, cls, r, [item, item], ['docx'], '缺課明細表', undefined, new Date(GEN));
  const names = [...readZip(out.file.bytes).keys()];
  assert.equal(names.length, 2);
  assert.notEqual(names[0], names[1]);
  assert.match(names[1], /\(2\)\.docx$/);
});

test('整批報告共用一次資料指紋：傳入 fingerprint 就不重算，且與單份報告算出的相同', async () => {
  const { dataFingerprint } = await import('../src/report/index.js');
  const result = computeClass(demoInput);
  const fp = dataFingerprint(demoInput);
  assert.equal(fp, sha256Hex(stableStringify(demoInput)));
  assert.equal(dataFingerprint(undefined), null);
  // 傳入的 fingerprint 直接採用（不再對 input 做 SHA-256）
  const given = buildSubjectReport(result, { studentId: 'st01', subject: '數學', input: demoInput, fingerprint: 'f'.repeat(64), generatedAt: GEN, ...demoOptions });
  assert.equal(given.header.fingerprint, 'f'.repeat(64));
  const own = buildSubjectReport(result, { studentId: 'st01', subject: '數學', input: demoInput, generatedAt: GEN, ...demoOptions });
  assert.equal(own.header.fingerprint, fp);

  // 整批打包：每份報告頁尾的指紋都等於整批共用的那一個
  const { bundleReports } = await import('../app/report.js');
  const { demoData } = await import('./helpers/demo-fixture.js');
  const { compute, engineInput } = await import('../app/model.js');
  const d = demoData();
  const cls = d.classes[0];
  const r = compute(d, cls, 1);
  const items = r.students.filter((s) => !s.pendingVerify).flatMap((s) => s.subjects.slice(0, 1).map((x) => ({ studentId: s.student.id, subject: x.subject }))).slice(0, 3);
  const out = bundleReports(d, cls, r, items, ['docx'], '缺課明細表', undefined, new Date(GEN));
  const short = dataFingerprint(engineInput(d, cls)).slice(0, 16);
  for (const [, bytes] of readZip(out.file.bytes)) {
    const footer = dec.decode(readZip(bytes).get('word/footer1.xml'));
    assert.match(footer, new RegExp(`資料指紋 ${short}`));
  }
});

test('週六補課（2026-12-15 定案）：報表的應出席節數算式、週次表、每節明細與 Excel 公式都加回補課節數', () => {
  const input = baseInput({
    dayMarks: [{ date: '2026-09-28', type: 'holiday', label: '虛構假日' }, { date: '2026-09-26', type: 'makeup', label: '補課', followWeekday: 1 }],
    absences: absencesAt(mathSlots().slice(0, 2), ['曠課', '曠課']),
  });
  delete input.totalBasis;
  const result = computeClass(input);
  const model = buildSubjectReport(result, { studentId: 's1', subject: '數學', input, generatedAt: GEN });
  const broad = model.totalsDetail.find((t) => t.mode === 'broad');
  assert.deepEqual([broad.base, broad.deducted, broad.added, broad.total], [24, 2, 2, 24]);
  assert.match(broad.formula, /24 − 2（.*） ＋ 週末補課 2 ＝ 24/);
  const of = (mode) => buildSubjectReport(result, { studentId: 's1', subject: '數學', input, generatedAt: GEN, mode });
  assert.equal(of('loose').totalsDetail[0].added, 0);
  for (const m of ['broad', 'loose']) {
    const model = of(m);
    assert.equal(model.weeks.reduce((a, w) => a + w.sessions[m], 0), model.conclusion[0].rows.find((r) => r.mode === m).total, m);
  }
  assert.equal(model.sessions.filter((x) => x.makeup).length, 2);
  const files = readZip(renderXlsx(model));
  const all = [...files.entries()].filter(([k]) => k.startsWith('xl/worksheets/')).map(([, v]) => dec.decode(v)).join('');
  assert.match(all, /週末補課/);
  assert.match(all, /COUNTIFS\([^<]*(?:"|&quot;)補課(?:"|&quot;)\)/);
});

test('#132：缺課明細表簽核欄和前面的內容綁在同一頁', () => {
  const xml = dec.decode(readZip(renderDocx(demo().model)).get('word/document.xml'));
  const tables = xml.split('<w:tbl>');
  const sign = tables.at(-1);
  assert.match(sign.split('</w:tr>')[0], /<w:keepNext\/>/);
  assert.match(tables.at(-2).split('</w:tbl>').at(-1), /^(<w:p><w:pPr><w:keepNext\/>.*?<\/w:p>)+$/);
});

test('預警單累計表的欄名照詞表（DESIGN.md §53.4）', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/report/warning.js', import.meta.url), 'utf8');
  assert.match(src, /'應出席節數', '1\/3 門檻', '缺課節數'/);
  const reports = ['docx', 'xlsx', 'summary', 'items', 'warning'].map((f) => readFileSync(new URL(`../src/report/${f}.js`, import.meta.url), 'utf8')).join('');
  for (const old of ['缺席明細', '缺席比例', "'學期應出席節數'", '已累計', '曠課＋事\\n假＋缺']) assert.ok(!reports.includes(old), old);
});
