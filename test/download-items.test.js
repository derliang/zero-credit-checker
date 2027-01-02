// #260 下載可勾選條項：取消的段落與欄位不印，認出那一列的欄與警語照印（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { ITEMS, itemKeys, cleanOmit } from '../src/report/items.js';
import { reportOptions, schoolSummaryModel } from '../app/report.js';
import { renderTodoXlsx } from '../src/report/todo-list.js';
import { captureDocx } from '../src/report/docx-writer.js';
import { dialogRoster, overKeys, planDownload, planSummary, buildDownload, mergedPrint, subjectStats, DEFAULT_PREFS } from '../app/download.js';
import { downloadDialog } from '../app/views/downloaddlg.js';
import { renderTodoDocx } from '../src/report/todo-list.js';
import { readZip, buildWarningSlip, renderWarningDocx, renderWarningXlsx, buildSummary, renderSummaryDocx, renderSummaryXlsx, buildSubjectReport, renderDocx, renderXlsx, renderSchoolDocx, schoolHtmlDocument, printDocument } from '../src/report/index.js';

const data = demoData();
const cls = data.classes[0];
const result = compute(data, cls, 'items');
const studentId = result.students.find((s) => s.student.name === '林一帆').student.id;

const xml = (bytes, part = 'word/document.xml') => new TextDecoder().decode(readZip(bytes).get(part));
/** 文件裡看得到的文字（跨 run 接起來） */
const words = (bytes, part) => [...xml(bytes, part).matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
/** 第一張工作表的文字格 */
const sheet = (bytes) => [...xml(bytes, 'xl/worksheets/sheet1.xml').matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]);
/** 預警單的文字格：日期明細列多時在第二張（附頁） */
const slipCells = (bytes) => [...sheet(bytes), ...(readZip(bytes).has('xl/worksheets/sheet2.xml') ? [...xml(bytes, 'xl/worksheets/sheet2.xml').matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]) : [])];
const slip = (omit, extra = {}) => buildWarningSlip(result, { studentId, className: cls.name, generatedAt: '2026-12-28', through: '2026-12-20', omit, ...extra });

test('條項清單：每種資料的代碼不重複；不認得的代碼丟掉', () => {
  assert.deepEqual(Object.keys(ITEMS), ['slip', 'evidence', 'summary', 'class', 'school', 'todo']);
  for (const kind of Object.keys(ITEMS)) assert.equal(new Set(itemKeys(kind)).size, itemKeys(kind).length, kind);
  assert.deepEqual(cleanOmit('slip', ['detail', 'detail', 'summary.ratio', 'x', 'summary.subject']), ['detail', 'summary.ratio']);
  assert.deepEqual(cleanOmit('slip', 'detail'), []);
  assert.deepEqual(cleanOmit('x', ['detail']), []);
});

test('預警單：取消的欄位不印，科目與日期照印', () => {
  const m = slip(['summary.ratio', 'summary.credits', 'detail.credits', 'detail.count']);
  const doc = words(renderWarningDocx(m));
  assert.ok(!doc.includes('缺課比例') && !doc.includes('學分學期') && doc.includes('1/3 門檻'));
  assert.ok(doc.includes('週次日期節次科目') && doc.includes('假別'));
  const cells = slipCells(renderWarningXlsx(m));
  assert.ok(!cells.includes('缺課比例') && !cells.includes('學分') && !cells.includes('節數'));
  assert.ok(cells.includes('日期') && cells.includes('節次') && cells.includes('狀態'));
});

test('預警單：取消段落後小節序號往前遞補；不印假別時同一科併成一列', () => {
  const doc = words(renderWarningDocx(slip(['summary', 'other'])));
  assert.ok(doc.includes('一、缺曠日期明細') && doc.includes('二、說明') && !doc.includes('各科累計') && !doc.includes('另有未列入'));
  assert.ok(sheet(renderWarningXlsx(slip(['summary']))).some((t) => t.startsWith('一、缺曠日期明細')));
  const full = slip();
  const merged = slip(['detail.type']);
  assert.equal(new Set(merged.detail.map((d) => `${d.date}|${d.subject}`)).size, merged.detail.length);   // 同一天同一科只有一列
  assert.equal(merged.detail.reduce((n, d) => n + d.count, 0), full.detail.reduce((n, d) => n + d.count, 0));
});

test('預警單：提醒句取消了，參考試算仍要寫明', () => {
  const mode = result.meta.officialMode === 'loose' ? 'broad' : 'loose';
  const m = slip(['headline', 'notes'], { mode });
  assert.ok(words(renderWarningDocx(m)).includes('參考試算，非正式判定'));
  assert.ok(sheet(renderWarningXlsx(m)).some((t) => t.includes('參考試算，非正式判定')));
});

test('預警單：累計表只剩科目欄時，日期明細的欄仍排得下', () => {
  const m = slip(itemKeys('slip').filter((k) => k.startsWith('summary.')));
  const cells = slipCells(renderWarningXlsx(m));
  assert.ok(['週次', '日期', '節次', '科目', '學分', '假別', '節數'].every((t) => cells.includes(t)));
});

// ---------- 各科總表／班級總表 ----------
const summary = (omit, extra = {}) => {
  const { subject, sections, ...opts } = reportOptions(data, cls, undefined);
  return buildSummary(result, { ...opts, generatedAt: '2026-12-28T00:00:00.000Z', omit, ...extra });
};

test('班級總表：取消的欄位不印，公式用到的欄不在就改寫數值', () => {
  const m = summary(['list.teachers', 'list.total', 'details.level']);
  const doc = words(renderSummaryDocx(m));
  assert.ok(!doc.includes('任課教師') && !doc.includes('名單學生') && doc.includes('座號') && doc.includes('缺課日期（節次）'));
  const bytes = renderSummaryXlsx(m);
  assert.ok(!sheet(bytes).includes('應出席節數'));
  const formulas = [...xml(bytes, 'xl/worksheets/sheet1.xml').matchAll(/<f>([^<]*)<\/f>/g)].map((x) => x[1]);
  assert.ok(formulas.length && formulas.every((f) => !f.includes('/') && !f.includes('ROUNDUP')), formulas.join());
});

test('班級總表：整段說明取消，不得提供家長的警語照印', () => {
  const m = summary(['list', 'details', 'notes']);
  const doc = words(renderSummaryDocx(m)).split('附錄：判定依據')[0];   // 附錄（#327）一定附上，不算說明段
  assert.ok(doc.includes('本表含全班資料，不可提供給家長') && !doc.includes('算法：') && !doc.includes('任課教師'));
  const cells = sheet(renderSummaryXlsx(m));
  assert.ok(cells.includes('本表含全班資料，不可提供給家長。') && !cells.includes('科目'));
  assert.ok(!xml(renderSummaryXlsx(m), 'xl/workbook.xml').includes('缺課明細'));
});

// ---------- 缺課明細表 ----------
const evidence = (omit) => buildSubjectReport(result, { ...reportOptions(data, cls, studentId, '數學'), generatedAt: '2026-12-28T00:00:00.000Z', omit });

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const colNo = (c) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
/** 讀出整本活頁簿：{ 工作表名稱: Map(儲存格 → { v, f }) } */
function book(bytes) {
  const names = [...xml(bytes, 'xl/workbook.xml').matchAll(/<sheet name="([^"]*)"/g)].map((m) => unescape(m[1]));
  return Object.fromEntries(names.map((name, i) => [name, new Map([...xml(bytes, `xl/worksheets/sheet${i + 1}.xml`).matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>(.*?)<\/c>)/gs)].map(([, ref, body = '']) => {
    const f = /<f>(.*?)<\/f>/s.exec(body)?.[1];
    const v = /<v>(.*?)<\/v>/s.exec(body)?.[1];
    const t = /<t[^>]*>(.*?)<\/t>/s.exec(body)?.[1];
    return [ref, { f: f && unescape(f), v: t != null ? unescape(t) : v == null ? '' : /^-?[\d.eE+-]+$/.test(v) ? Number(v) : unescape(v) }];
  }))]));
}
/** 報表用到的那幾種公式照算一次，回傳和儲存值不一樣的格子 */
function wrongFormulas(bytes) {
  const sheets = book(bytes);
  const match = (value, want) => String(value) === String(want);
  const fns = {
    SUM: (r) => r.reduce((a, x) => a + (Number(x) || 0), 0),
    COUNTA: (r) => r.filter((x) => x !== '').length,
    COUNTIF: (r, want) => r.filter((x) => match(x, want)).length,
    COUNTIFS: (...a) => a[0].filter((_, i) => a.every((x, k) => k % 2 || match(x[i], a[k + 1]))).length,
    ROUNDUP: (x) => Math.ceil(x),
    INT: (x) => Math.floor(x),
    IF: (c, a, b) => (c ? a : b),
  };
  const bad = [];
  let checked = 0;
  for (const [name, cells] of Object.entries(sheets)) {
    for (const [ref, cell] of cells) {
      if (!cell.f) continue;
      const js = cell.f.replace(/"[^"]*"|(?:'([^']+)'!)?\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?|<=|>=|=/g, (tok, sheet, c1, r1, c2, r2) => {
        if (tok.startsWith('"') || tok === '<=' || tok === '>=') return tok;
        if (tok === '=') return '===';
        const target = sheets[sheet ?? name];
        assert.ok(target, `${name}!${ref} 引用了沒有輸出的工作表：${cell.f}`);
        if (!c2) { assert.ok(target.has(`${c1}${r1}`), `${name}!${ref} 引用了空格 ${c1}${r1}`); return `V(${JSON.stringify(sheet ?? name)},"${c1}${r1}")`; }
        const list = [];
        for (let r = Number(r1); r <= Number(r2); r++) for (let c = colNo(c1); c <= colNo(c2); c++) list.push(`V(${JSON.stringify(sheet ?? name)},"${String.fromCharCode(64 + c)}${r}")`);
        return `[${list.join(',')}]`;
      });
      const V = (sheet, at) => sheets[sheet].get(at)?.v ?? '';
      const got = new Function('V', ...Object.keys(fns), `return ${js};`)(V, ...Object.values(fns));
      checked++;
      if (typeof got === 'number' ? Math.abs(got - Number(cell.v)) > 1e-9 : String(got) !== String(cell.v)) bad.push(`${name}!${ref} ${cell.f} 算出 ${got}、存的是 ${cell.v}`);
    }
  }
  return { bad, checked };
}

test('缺課明細表：取消基本資料與表格欄位後不印', () => {
  const m = evidence(['info.teachers', 'info.studentNo', 'result.percent', 'result.gap', 'week.range', 'week.allotted']);
  const doc = words(renderDocx(m));
  assert.ok(!doc.includes('任課教師：') && !doc.includes('學號／座號') && !doc.includes('比例') && !doc.includes('原定'));
  assert.ok(doc.includes('週次') && doc.includes('上課節數') && doc.includes('1/3 門檻') && doc.includes('正式判定'));
  const texts = Object.values(book(renderXlsx(m))).flatMap((cells) => [...cells.values()].map((c) => String(c.v)));
  assert.ok(!texts.includes('比例') && !texts.includes('原定\n節數') && !texts.includes('週型') && !texts.some((t) => t.includes('任課教師：')));
  // 產生時間與資料指紋固定印出（使用者 2026-12-31），舊設定裡的取消代碼忽略
  assert.ok(words(renderDocx(evidence(['info.generated'])), 'word/footer1.xml').includes('資料指紋'));
  assert.ok(doc.slice(0, doc.indexOf('報告內容')).includes('資料指紋') && texts.some((t) => t.includes('資料指紋：')));
  assert.ok(!itemKeys('evidence').includes('info.generated'));
});

test('缺課明細表：任意取消欄位後，留下的公式仍算得出儲存值', () => {
  const all = itemKeys('evidence').filter((k) => k.includes('.'));
  const cases = [[], ...all.map((k) => [k]), all, all.filter((k) => k.startsWith('result.')), all.filter((k) => k.startsWith('week.'))];
  let total = 0;
  for (const omit of cases) {
    const { bad, checked } = wrongFormulas(renderXlsx(evidence(omit)));
    assert.deepEqual(bad, [], omit.join(','));
    assert.ok(renderDocx(evidence(omit)).length > 1000);
    total += checked;
  }
  assert.ok(total > 500, `只核對到 ${total} 個公式`);
});

test('缺課明細表：條項清單裡取消的段落和區塊勾選一樣', () => {
  const m = evidence(['weekly', 'signoff']);
  assert.equal(m.sections.weekly, false);
  assert.equal(m.sections.conclusion, true);
  assert.equal(m.edition.label, '選擇版');
  assert.ok(!words(renderDocx(m)).includes('週次對照表'));
  assert.deepEqual(wrongFormulas(renderXlsx(m)).bad, []);
});

// ---------- 全校總表 ----------
const school = (omit) => schoolSummaryModel({ ...data, settings: { ...data.settings, schoolSummarySign: true } }, { rev: 'items', now: new Date('2026-12-28T00:00:00.000Z'), omit });
const tables = (m) => m.blocks.filter((b) => b.k === 'table');

test('全校總表：取消段落整塊不印，導覽句跟著改；抬頭與個資警語照印', () => {
  const m = school(['tiles', 'todo', 'charts', 'near', 'remind', 'subjects', 'complete', 'sign']);
  // 最後的「判定依據」附錄（name: appendix）固定印，不受取消項目影響
  assert.deepEqual(tables(m).map((b) => b.name).filter((n) => n !== 'appendix'), ['grade', 'list-reached', 'class', 'basis']);
  assert.ok(!m.blocks.some((b) => ['tiles', 'sign'].includes(b.k)));
  const html = schoolHtmlDocument(m);
  assert.ok(html.includes('本報表依序：✕ 已達 1/3 名單 → 班級分布 → 計算依據') && !html.includes('詳見最後的〈資料完整度〉') && html.includes('全校總表') && html.includes(m.footer));
  assert.ok(!words(renderSchoolDocx(m)).includes('要先處理的'));
  const none = school(itemKeys('school').filter((k) => !k.includes('.')));
  assert.equal(tables(none).filter((b) => b.name !== 'appendix').length, 0);
  const front = none.blocks.slice(0, none.blocks.findIndex((b) => b.text === '附錄：判定依據') - 1);
  assert.ok(!front.some((b) => b.k === 'break' || b.style === 'toc') && none.blocks[0].k === 'header');
  assert.ok(renderSchoolDocx(none).length > 1000);
});

test('全校總表：取消欄位後整欄拿掉，表寬不變、各列格數一致', () => {
  const full = school();
  const omit = itemKeys('school').filter((k) => k.includes('.'));
  const m = school(omit);
  for (const b of tables(m)) {
    const before = tables(full).find((x) => x.name === b.name);
    assert.equal(b.widths.reduce((a, w) => a + w, 0), before.widths.reduce((a, w) => a + w, 0), b.name);
    for (const row of b.rows) assert.equal(row.cells.reduce((n, c) => n + (c.span ?? 1), 0), b.widths.length, b.name);
    if (b.head) assert.equal(b.head.length, b.widths.length, b.name);
  }
  const html = schoolHtmlDocument(m);
  assert.ok(!html.includes('達標日') && !html.includes('缺／應') && !html.includes('導師</th>') && !html.includes('人次合計'));
  assert.ok(html.includes('姓名') && html.includes('科目'));
  assert.ok(renderSchoolDocx(m).length > 1000);
});

// ---------- 待處理清單 ----------
test('待處理清單：取消欄位後只剩勾選的欄，「事項」固定印出', () => {
  const rows = [{ className: '甲班', group: '資料', title: '事項一', detail: '說明一', state: '未處理' }];
  const base = { title: '待處理清單', scopeName: '全校', generatedAtText: '12/28', rows };
  const cells = sheet(renderTodoXlsx({ ...base, omit: ['table.class', 'table.detail'] }));
  assert.ok(['分類', '事項', '狀態', '事項一'].every((t) => cells.includes(t)) && !cells.includes('班級') && !cells.includes('說明一'));
  const only = sheet(renderTodoXlsx({ ...base, rows: [], omit: itemKeys('todo') }));
  assert.ok(only.includes('事項') && only.includes('沒有待處理的事') && !only.includes('分類'));
});

// ---------- 列印版面（另存 PDF） ----------
/** HTML 裡看得到的文字 */
const seen = (html) => html.replace(/<style>[\s\S]*?<\/style>|<title>[\s\S]*?<\/title>/g, '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const squeeze = (t) => t.replace(/\s+/g, '');
/** 每張表每一列佔滿的欄數（含上面 rowspan 佔掉的）要等於欄數 */
function brokenTables(html) {
  const stack = [];
  const bad = [];
  for (const [tag, close, name] of html.matchAll(/<(\/)?(table|tr|td|col)\b[^>]*>/g)) {
    const top = stack.at(-1);
    if (name === 'table' && !close) stack.push({ cols: 0, carry: [], used: 0 });
    else if (name === 'table') stack.pop();
    else if (name === 'col') top.cols++;
    else if (name === 'tr' && !close) { top.used = top.carry.length; top.carry = top.carry.map((n) => n - 1).filter(Boolean); }
    else if (name === 'tr') { if (top.used !== top.cols) bad.push(`${top.used}/${top.cols}`); }
    else if (!close) {
      const span = Number(/colspan="(\d+)"/.exec(tag)?.[1] ?? 1);
      const rows = Number(/rowspan="(\d+)"/.exec(tag)?.[1] ?? 1);
      top.used += span;
      if (rows > 1) for (let i = 0; i < span; i++) top.carry.push(rows - 1);
    }
  }
  return bad;
}

test('列印版面：文字和 Word 一樣、表格格子對得上（含上下合併與巢狀表格）', () => {
  for (const [name, render] of [['預警單', () => renderWarningDocx(slip())], ['缺課明細表', () => renderDocx(evidence())], ['班級總表', () => renderSummaryDocx(summary())]]) {
    const html = printDocument([captureDocx(render)], { title: name });
    assert.equal(squeeze(seen(html)), squeeze(words(render())), name);
    assert.deepEqual(brokenTables(html), [], name);
    assert.ok(!/<w:|undefined|NaN/.test(html), name);
  }
  assert.ok(printDocument([captureDocx(() => renderWarningDocx(slip()))]).includes('rowspan='));
});

test('列印版面：一份寫得出共幾頁；合併時每份換頁、各自的頁首頁尾與紙張方向', () => {
  const one = printDocument([captureDocx(() => renderDocx(evidence()))], { title: '明細_甲' });
  assert.ok(one.includes('<title>明細_甲</title>') && one.includes('counter(pages)') && one.includes('@bottom-left{content:"資料指紋') && one.includes('@page d1:first{@top-left{content:none}}'));
  const specs = [captureDocx(() => renderDocx(evidence())), captureDocx(() => renderSummaryDocx(summary()))];
  const both = printDocument(specs);
  assert.equal(both.match(/<section class="doc"/g).length, 2);
  assert.ok(both.includes('@page d1{size:A4 portrait') && both.includes('@page d2{size:A4 landscape') && !both.includes('counter(pages)') && both.includes('.doc+.doc{break-before:page}'));
  // 頁尾左側的文字（指紋、班級姓名）要在
  assert.ok(printDocument([captureDocx(() => renderWarningDocx(slip()))]).includes(`@bottom-left{content:"${cls.name}　1 號　林一帆"`));
  assert.throws(() => printDocument([]));
});

test('列印版面：頁首頁尾的內容收不掉 style 區塊', () => {
  const html = printDocument([{ body: ['<w:p/>'], footer: '<w:p><w:r><w:t>&lt;/style&gt;&lt;script&gt;x"\\</w:t></w:r></w:p>' }], { title: '<b>' });
  assert.equal(html.match(/<\/style>/g).length, 1);
  assert.ok(!html.includes('<script>') && html.includes('<title>&lt;b&gt;</title>'));
});

test('下載格式 pdf：不產生檔案，交出版面規格；取消的條項帶進去', () => {
  const roster = dialogRoster([{ cls, result }], result.meta.officialMode, 'noExclusion');
  const prefs = { reports: ['slip', 'summary'], formats: ['pdf', 'docx'], subjectMode: 'over', subjects: [], split: 'student', byClass: true, omit: { slip: ['summary.ratio'], summary: ['list.teachers', 'list.ratio'] } };
  const plan = planDownload(roster, overKeys(roster), prefs, { mode: result.meta.officialMode, scopeName: cls.name, day: '20261228' });
  const out = buildDownload(data, plan, { mode: result.meta.officialMode, variant: 'noExclusion', today: '2026-12-28', zipName: 'x.zip' });
  assert.deepEqual(out.failed, []);
  assert.equal(out.prints.length, plan.files.length / 2);
  assert.equal(out.made, plan.files.length / 2);
  const text = seen(printDocument(out.prints.flatMap((p) => p.specs)));
  assert.ok(text.includes('學生缺曠預警單') && !text.includes('缺課比例') && !text.includes('任課教師'));
  assert.ok(out.prints.every((p) => p.name && !p.name.endsWith('.pdf')));
});

// ---------- 自訂下載：班級總表、全校總表、待處理清單與 PDF ----------
const mode = result.meta.officialMode;
const roster = () => dialogRoster([{ cls, result }], mode, 'noExclusion');
const wholePrefs = (over = {}) => ({ ...DEFAULT_PREFS, reports: ['class', 'school', 'todo'], formats: ['docx', 'xlsx', 'pdf'], subjects: [], byClass: true, omit: {}, ...over });
const todoList = { title: '待處理清單', scopeName: cls.name, termLabel: '', generatedAtText: '2026-12-28', rows: [{ className: cls.name, group: '資料', title: '事項甲', detail: '說明乙', state: '未處理' }] };
const planWhole = (p, selected = []) => planDownload(roster(), selected, p, { mode, scopeName: cls.name, day: '20261228', term: '示範學期', classes: [{ cls, result }] });

test('班級總表、全校總表、待處理清單：不必勾學生，各自只出有的格式', () => {
  const plan = planWhole(wholePrefs());
  assert.deepEqual(plan.files.map((f) => `${f.unit.kind}.${f.format}`), ['class.docx', 'class.xlsx', 'class.pdf', 'school.docx', 'school.pdf', 'todo.xlsx', 'todo.pdf']);
  assert.equal(plan.files[0].folder, cls.name);
  const s = planSummary(plan, wholePrefs());
  assert.ok(s.line.startsWith('班級總表 1 份'), s.line);
  for (const t of ['全校總表沒有 Excel。', '待處理清單沒有 Word。', 'PDF 合併成一個檔', '全校總表的 PDF 另開一次列印視窗。', '共 4 個檔']) assert.ok(s.note.includes(t), t);
  assert.equal(planSummary(planWhole(wholePrefs({ reports: ['slip'] })), wholePrefs({ reports: ['slip'] })).line, '還沒有勾學生');
  const onlyXlsx = wholePrefs({ reports: ['school'], formats: ['xlsx'] });
  assert.ok(planSummary(planWhole(onlyXlsx), onlyXlsx).note.includes('這次不會產生'));
});

test('班級總表、全校總表、待處理清單：產生檔案與列印頁', () => {
  const plan = planWhole(wholePrefs({ omit: { class: ['list.teachers'] } }));
  const out = buildDownload(data, plan, {
    mode, variant: 'noExclusion', today: '2026-12-28', zipName: '報表_測試.zip',
    school: (f) => (f === 'html' ? '<!doctype html><p>全校列印頁</p>' : new Uint8Array([1, 2, 3])),
    todo: (f) => (f === 'docx' ? renderTodoDocx(todoList) : renderTodoXlsx(todoList)),
  });
  assert.deepEqual(out.failed, []);
  assert.equal(out.made, 4);
  const names = [...readZip(out.file.bytes).keys()];
  assert.equal(names.length, 4);
  assert.ok(names.some((n) => n.startsWith(`${cls.name}/班級總表_`) && n.endsWith('.docx')));
  assert.ok(!words(readZip(out.file.bytes).get(names.find((n) => n.endsWith('.docx') && n.includes('班級總表')))).includes('任課教師'));
  const merged = mergedPrint(out.prints, out.file.fileName);
  assert.equal(merged.name, '報表_測試');
  for (const t of ['事項甲', '本表含全班資料，不可提供給家長']) assert.ok(merged.html.includes(t), t);
  assert.deepEqual(out.prints.filter((p) => p.html).map((p) => p.html.includes('全校列印頁')), [true]);
  assert.equal(mergedPrint([{ name: 'x', html: 'y' }], 'a.zip'), null);
});

test('下載視窗：條項逐份收合、少了幾項看得到；簽核欄沒開時不能勾', () => {
  const prefs = wholePrefs({ reports: ['slip', 'school'], omit: { slip: ['summary.ratio'] } });
  const draw = (dl, extra = {}) => String(downloadDialog(dl, { roster: roster(), stats: subjectStats(roster()), plan: planWhole(prefs), prefs, summary: { line: 'x', note: '' }, title: 't', trial: false, signOff: false, ...extra }));
  const out = draw({ scope: 'class', selected: overKeys(roster()), prefs, q: '' });
  assert.equal((out.match(/<details class="dl-items"/g) ?? []).length, 2);
  assert.equal((out.match(/<details class="dl-items" open/g) ?? []).length, 1);
  assert.ok(out.includes('少了 1 項') && /全部 \d+ 項/.test(out));
  assert.match(out, /data-kind="slip" data-key="summary\.ratio" *>/);
  assert.match(out, /data-kind="school" data-key="sign" disabled/);
  for (const t of ['5 條項', '6 檔案怎麼分', '依班分開（每班一個資料夾）', '不分班', '一人一檔（多科合併）', '合併成一檔', 'PDF', '產生時間與資料指紋']) assert.ok(t === '產生時間與資料指紋' ? !out.includes(t) : out.includes(t), t);
  assert.match(draw({ scope: 'class', selected: [], prefs, q: '', openItems: ['school'] }, { signOff: true }), /data-kind="school" data-key="sign" checked/);
});
