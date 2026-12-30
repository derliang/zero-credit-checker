// #260 下載可勾選條項：取消的段落與欄位不印，認出那一列的欄與警語照印（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { compute } from '../app/model.js';
import { ITEMS, itemKeys, cleanOmit } from '../src/report/items.js';
import { reportOptions, schoolSummaryModel } from '../app/report.js';
import { renderTodoXlsx } from '../src/report/todo-list.js';
import { readZip, buildWarningSlip, renderWarningDocx, renderWarningXlsx, buildSummary, renderSummaryDocx, renderSummaryXlsx, buildSubjectReport, renderDocx, renderXlsx, renderSchoolDocx, schoolHtmlDocument } from '../src/report/index.js';

const data = demoData();
const cls = data.classes[0];
const result = compute(data, cls, 'items');
const studentId = result.students.find((s) => s.student.name === '林一帆').student.id;

const xml = (bytes, part = 'word/document.xml') => new TextDecoder().decode(readZip(bytes).get(part));
/** 文件裡看得到的文字（跨 run 接起來） */
const words = (bytes, part) => [...xml(bytes, part).matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
/** 第一張工作表的文字格 */
const sheet = (bytes) => [...xml(bytes, 'xl/worksheets/sheet1.xml').matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1]);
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
  assert.ok(doc.includes('科目') && doc.includes('日期（節次）') && doc.includes('假別'));
  const cells = sheet(renderWarningXlsx(m));
  assert.ok(!cells.includes('缺課比例') && !cells.includes('學分') && !cells.includes('節數'));
  assert.ok(cells.includes('日期（節次）') && cells.includes('狀態'));
});

test('預警單：取消段落後小節序號往前遞補；不印假別時同一科併成一列', () => {
  const doc = words(renderWarningDocx(slip(['summary', 'other'])));
  assert.ok(doc.includes('一、缺曠日期明細') && doc.includes('二、說明') && !doc.includes('各科累計') && !doc.includes('另有未列入'));
  assert.ok(sheet(renderWarningXlsx(slip(['summary']))).some((t) => t.startsWith('一、缺曠日期明細')));
  const full = slip();
  const merged = slip(['detail.type']);
  assert.equal(merged.detail.length, merged.subjects.length);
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
  const cells = sheet(renderWarningXlsx(m));
  assert.ok(cells.includes('日期（節次）') && cells.includes('節數') && cells.includes('假別'));
});

// ---------- 各科總表／班級總表 ----------
const summary = (omit, extra = {}) => {
  const { subject, sections, ...opts } = reportOptions(data, cls, undefined);
  return buildSummary(result, { ...opts, generatedAt: '2026-12-28T00:00:00.000Z', omit, ...extra });
};

test('班級總表：取消的欄位不印，公式用到的欄不在就改寫數值', () => {
  const m = summary(['list.teachers', 'list.total', 'details.level']);
  const doc = words(renderSummaryDocx(m));
  assert.ok(!doc.includes('任課教師') && !doc.includes('名單學生') && doc.includes('座號') && doc.includes('缺席日期（節次）'));
  const bytes = renderSummaryXlsx(m);
  assert.ok(!sheet(bytes).includes('應出席節數'));
  const formulas = [...xml(bytes, 'xl/worksheets/sheet1.xml').matchAll(/<f>([^<]*)<\/f>/g)].map((x) => x[1]);
  assert.ok(formulas.length && formulas.every((f) => !f.includes('/') && !f.includes('ROUNDUP')), formulas.join());
});

test('班級總表：整段說明取消，不得提供家長的警語照印', () => {
  const m = summary(['list', 'details', 'notes']);
  const doc = words(renderSummaryDocx(m));
  assert.ok(doc.includes('本表含全班資料，不可提供給家長') && !doc.includes('算法：') && !doc.includes('任課教師'));
  const cells = sheet(renderSummaryXlsx(m));
  assert.ok(cells.includes('本表含全班資料，不可提供給家長。') && !cells.includes('科目'));
  assert.equal(readZip(renderSummaryXlsx(m)).has('xl/worksheets/sheet2.xml'), false);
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
  const m = evidence(['info.teachers', 'info.studentNo', 'info.generated', 'result.percent', 'result.gap', 'week.range', 'week.allotted']);
  const doc = words(renderDocx(m));
  assert.ok(!doc.includes('任課教師：') && !doc.includes('學號／座號') && !doc.includes('比例') && !doc.includes('原定') && !doc.slice(0, doc.indexOf('報告內容')).includes('資料指紋'));
  assert.ok(doc.includes('週次') && doc.includes('上課節數') && doc.includes('1/3 門檻') && doc.includes('正式判定'));
  const texts = Object.values(book(renderXlsx(m))).flatMap((cells) => [...cells.values()].map((c) => String(c.v)));
  assert.ok(!texts.includes('比例') && !texts.includes('原定\n節數') && !texts.includes('週別') && !texts.some((t) => t.includes('資料指紋：')) && !texts.some((t) => t.includes('任課教師：')));
  assert.ok(!words(renderDocx(m), 'word/footer1.xml').includes('資料指紋'));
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
  const m = school(['tiles', 'todo', 'near', 'remind', 'subjects', 'complete', 'sign']);
  assert.deepEqual(tables(m).map((b) => b.name), ['grade', 'list-reached', 'class', 'basis']);
  assert.ok(!m.blocks.some((b) => ['tiles', 'sign'].includes(b.k)));
  const html = schoolHtmlDocument(m);
  assert.ok(html.includes('本報表依序：✕ 已達 1/3 名單 → 班級分布 → 計算依據') && !html.includes('詳見最後的〈資料完整度〉') && html.includes('全校總表') && html.includes(m.footer));
  assert.ok(!words(renderSchoolDocx(m)).includes('要先處理的'));
  const none = school(itemKeys('school').filter((k) => !k.includes('.')));
  assert.equal(tables(none).length, 0);
  assert.ok(!none.blocks.some((b) => b.k === 'break' || b.style === 'toc') && none.blocks[0].k === 'header');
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
  assert.ok(!html.includes('達標日') && !html.includes('缺／應') && !html.includes('導師</th>') && !html.includes('科次合計'));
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
