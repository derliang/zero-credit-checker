// 全校總表書面報表（DESIGN.md §27）。學生與班級全部虛構。
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSchoolSummary, renderSchoolDocx, schoolHtmlDocument, SCHOOL_SIGNERS, readZip } from '../src/report/index.js';
import { demoData } from '../app/demo.js';
import { schoolSummaryModel, schoolSummaryDocx } from '../app/report.js';

/** 一科：absent 是曠課節數，total 是應出席節數 */
function subject(name, absent, total, date = '2026-10-01') {
  const reached = absent * 3 >= total;
  const level = reached ? 'reached' : absent * 4 >= total ? 'near' : absent * 5 >= total ? 'remind' : 'safe';
  const r = { total, absent, personal: 0, missing: 0, numerator: absent, level, remaining: reached ? 0 : Math.floor((total - 1) / 3) - absent, crossing: reached ? { date } : null };
  return { subject: name, modes: { broad: { noExclusion: r, majorExcluded: r }, loose: { noExclusion: r, majorExcluded: r } } };
}
const student = (seat, name, ...subjects) => ({ student: { id: `s${seat}`, seat, name }, subjects });
const klass = (name, students, o = {}) => ({ name, grade: name.slice(0, 2), teacher: '測試導師', tracked: students.length, result: { students }, hasAbsence: true, noTimetable: false, gaps: '', through: '2026-12-18', pendingMoves: 0, ...o });
const OPTS = { schoolName: '範例高中', termLabel: '測試學期', allClassCount: 3, lastDate: '2026-12-18', generatedAt: '2026-12-29T06:05:00.000Z', fingerprint: 'abc', modeRules: { broad: ['holiday'], loose: [] }, markTypes: { holiday: '假日' } };

const PARTS = [
  klass('高一甲班', [
    student(1, '甲生', subject('數學', 25, 72, '2026-12-15'), subject('體育', 9, 36), subject('歷史', 8, 36)),
    student(2, '乙生', subject('數學', 18, 72), subject('體育', 0, 36)),
    student(3, '丙生', subject('數學', 15, 72)),
    student(4, '丁生', subject('數學', 0, 72)),
    { ...student(5, '戊生', subject('數學', 30, 72)), pendingVerify: '虛構' },
  ], { gaps: '9/1～9/30' }),
  klass('高二甲班', [student(1, '己生', subject('體育', 12, 36, '2026-12-01'))], { through: '2026-12-05', pendingMoves: 2 }),
  klass('高一乙班', [student(1, '庚生', subject('數學', 72, 72))], { hasAbsence: false }),
];

const table = (m, name) => m.blocks.find((b) => b.k === 'table' && b.name === name);
const textOf = (parts) => parts.map((p) => (typeof p === 'string' ? p : p.t)).join('');
const rowText = (row) => row.cells.map((c) => c.lines.map(textOf).join('/'));

test('人數不重複、人次另計；沒有缺曠紀錄的班不在任何數字裡；暫停判定的人不列', () => {
  const m = buildSchoolSummary(PARTS, OPTS);
  assert.deepEqual(m.counts, { reached: 2, near: 1, remind: 1 });
  assert.deepEqual(m.entries, { reached: 2, near: 2, remind: 2 });
  assert.equal(m.checked, 6);
  assert.equal(m.held, 1);
  const tiles = m.blocks.find((b) => b.k === 'tiles').tiles;
  assert.deepEqual(tiles.map((t) => t.value), ['2', '1', '1']);
  assert.equal(tiles[0].sub, '2 人次・這些科目 0 分');
  const defn = textOf(m.blocks.find((b) => b.k === 'p' && b.style === 'defn').parts);
  assert.match(defn, /三級相加 4 人/);
  assert.match(defn, /檢核 6 人，其餘 1 人未達提醒，1 人暫停判定；另 1 人（高一乙班）沒有缺曠紀錄/);
});

test('名單：一人一列歸在最嚴重的一級；超過與還差的寫法；最近 7 天標「新」', () => {
  const m = buildSchoolSummary(PARTS, OPTS);
  const reached = table(m, 'list-reached').rows.map(rowText);
  assert.deepEqual(reached[0].slice(0, 3), ['高一甲班＊', '1', '甲生']);
  assert.equal(reached[0][3], '✕數學/!體育/△歷史');
  assert.equal(reached[0][6], '超過 1 節/還差 3 節/還差 4 節');
  assert.equal(reached[0][7], '12/15 新/—/—');
  assert.equal(reached[1][6], '剛好達到');
  assert.equal(reached[1][7], '12/1');
  assert.equal(table(m, 'list-near').rows[0].cells[2].lines[0][0], '乙生');
  assert.deepEqual(rowText(table(m, 'list-remind').rows[0]).slice(0, 4), ['高一甲班＊', '3', '丙生', '數學 15／72']);
  assert.match(textOf(table(m, 'list-near').title.slice(1)), /預警（缺課達 1\/4）　1 人・2 人次/);
  const todo = table(m, 'todo').rows.map(rowText);
  assert.equal(todo[0][1], '1 人');
});

test('資料狀態、班級分布與資料完整度', () => {
  const formula = table(buildSchoolSummary([klass('高一甲班', [])], OPTS), 'basis').rows.map(rowText).find((r) => r[0] === '應出席節數');
  assert.match(formula[1], /學分 × 週數 − 假日 − 休業式下午 − 調到不計節次 ＋ 週末補課/);
  const std = table(buildSchoolSummary(PARTS, OPTS), 'basis').rows.map(rowText).find((r) => r[0] === '判定標準');
  assert.equal(std[1], '缺課節數 ÷ 應出席節數：達三分之一＝已達 1/3；達 1/4＝預警；達 1/5＝提醒');
  const m = buildSchoolSummary(PARTS, OPTS);
  const box = m.blocks.find((b) => b.k === 'box');
  assert.match(box.head, /有 3 班要先看資料狀態/);
  const lines = box.lines.join('\n');   // 一種狀況一行（#519）
  assert.match(lines, /^課表不完整，結果暫定＊：高一甲班$/m);
  assert.match(lines, /^1 人暫停判定：高一甲班$/m);
  assert.match(lines, /^2 筆調課待確認：高二甲班$/m);
  assert.match(lines, /^缺曠只到 12\/5：高二甲班$/m);
  assert.match(lines, /^沒有缺曠紀錄（不在數字裡）：高一乙班$/m);
  const rows = table(m, 'class').rows.map(rowText);
  assert.equal(rows[0].at(-1), '暫定＊');
  assert.equal(rows[2].at(-1), '沒有缺曠紀錄');
  assert.deepEqual(rows[2].slice(3, 8), ['—', '—', '—', '—', '—']);
  assert.deepEqual(rows.at(-1).slice(0, 6), ['合計', '', '6', '2', '1', '1']);
  assert.deepEqual(table(m, 'subject').rows.map((r) => rowText(r)[0]), ['數學', '體育', '歷史', '合計']);
  assert.ok(table(m, 'complete').rows.length >= 5);
});

test('完全沒有缺曠紀錄寫「—」、不出名單；有紀錄但沒有人寫 0', () => {
  const none = buildSchoolSummary(PARTS.map((p) => ({ ...p, hasAbsence: false })), { ...OPTS, lastDate: '' });
  assert.deepEqual(none.blocks.find((b) => b.k === 'tiles').tiles.map((t) => t.value), ['—', '—', '—']);
  assert.equal(table(none, 'list-reached'), undefined);
  assert.equal(none.runRight, '還沒有缺曠紀錄');
  const zero = buildSchoolSummary([klass('高一甲班', [student(1, '甲生', subject('數學', 0, 72))])], OPTS);
  assert.deepEqual(zero.blocks.find((b) => b.k === 'tiles').tiles.map((t) => t.value), ['0', '0', '0']);
  assert.equal(rowText(table(zero, 'list-reached').rows[0])[0], '目前沒有人已達 1/3。');
});

test('非正式算法加「參考試算」；正式判定不加', () => {
  const trial = buildSchoolSummary(PARTS, { ...OPTS, mode: 'loose' });
  assert.equal(trial.title, '全校總表（參考試算）');
  assert.match(trial.blocks[0].trial, /本校正式判定依「到校都算」/);
  assert.equal(buildSchoolSummary(PARTS, OPTS).blocks[0].trial, '');
});

test('簽核欄預設不印；勾了才印，空白用定案稿五格', () => {
  const sign = (signers) => buildSchoolSummary(PARTS, { ...OPTS, signers }).blocks.find((b) => b.k === 'sign')?.names;
  assert.equal(sign(null), undefined);
  assert.deepEqual(sign([]), [...SCHOOL_SIGNERS]);
  assert.deepEqual(sign(['承辦人', '主任']), ['承辦人', '主任']);
});

test('Word 與列印版面吃同一份內容', () => {
  const m = buildSchoolSummary(PARTS, { ...OPTS, signers: [] });
  const zip = readZip(renderSchoolDocx(m));
  const xml = new TextDecoder().decode(zip.get('word/document.xml'));
  const html = schoolHtmlDocument(m);
  for (const text of ['全校總表', '高一甲班＊', '超過 1 節', '資料完整度與暫定原因', '校長']) {
    assert.ok(xml.includes(text), `Word 缺 ${text}`);
    assert.ok(html.includes(text), `列印版面缺 ${text}`);
  }
  assert.match(xml, /<w:tblHeader\/>/);
  assert.match(html, /@page/);
  assert.match(html, /僅供校內業務使用/);
});

test('網頁組資料：固定出全校，簽核欄看勾選，簽核文字照填的名稱', () => {
  const data = demoData();
  const now = new Date('2026-12-29T06:00:00.000Z');
  const m = schoolSummaryModel(data, { rev: 9001, now });
  assert.ok(m.checked > 0);
  assert.equal(m.blocks.find((b) => b.k === 'sign'), undefined);
  assert.match(schoolSummaryDocx(data, m).fileName, /^全校總表_.*_20261229\.docx$/);
  data.settings.schoolSummarySign = true;
  data.settings.signers = '承辦人、教務主任';
  assert.deepEqual(schoolSummaryModel(data, { rev: 9002, now }).blocks.find((b) => b.k === 'sign').names, ['承辦人', '教務主任']);
});

test('Word：表頭的級別記號和字之間有空格；名單第一列多行時班名往下墊到中間', () => {
  const xml = new TextDecoder().decode(readZip(renderSchoolDocx(buildSchoolSummary(PARTS, OPTS))).get('word/document.xml'));
  const texts = [...xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((x) => x[1]);
  const head = texts.indexOf('已達');
  assert.equal(texts[head - 1], ' ');
  assert.equal(texts[head - 2], '✕');
  // 第一列三科：上面墊一行高的空白段落，遮「（續）」的小矩形掛在那一段
  const first = xml.slice(xml.indexOf('超過／'));
  const cellXml = first.slice(first.indexOf('</w:tr>'), first.indexOf('高一甲班', first.indexOf('</w:tr>')));
  assert.match(cellXml, /<w:spacing w:before="0" w:after="0" w:line="320" w:lineRule="exact"\/>(?:(?!<\/w:p>).)*<w:pict>/s);
});


test('第 2 頁圖表：年級×科目熱度格與請假最多的班（#427，模擬稿 E2）', () => {
  const parts = PARTS.map((p, i) => ({ ...p, leaves: { total: [12, 30, 99][i], hard: [6, 21, 99][i] } }));
  const m = buildSchoolSummary(parts, OPTS);
  const heat = table(m, 'heat');
  assert.deepEqual(heat.head, ['年級', '數學', '體育']);
  assert.deepEqual(heat.rows.map(rowText), [['高一', '1✕　1!', '1!'], ['高二', '·', '1✕']]);
  assert.ok(heat.rows[0].cells[1].heat >= heat.rows[1].cells[2].heat);
  // 沒有缺曠紀錄的班不在圖裡
  assert.deepEqual(table(m, 'leave').rows.map((r) => textOf(r.cells[0].lines[0])), ['高二甲班', '高一甲班＊']);
  const texts = m.blocks.filter((b) => b.k === 'p' && b.style === 'defn').map((b) => textOf(b.parts));
  assert.ok(texts.some((t) => t === '重點：高一數學已達 1 人、預警 1 人，最集中。'), texts.join('｜'));
  assert.ok(texts.some((t) => t.includes('高二甲班請假最多，其中曠課、事假、缺占 70%')));
  assert.match(schoolHtmlDocument(m), /全校總表・圖表/);
  assert.ok(renderSchoolDocx(m).length > 1000);
  assert.ok(!table(buildSchoolSummary(parts, { ...OPTS, omit: ['charts'] }), 'heat'));
});
