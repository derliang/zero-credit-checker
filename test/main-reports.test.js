// #331、#317：在畫面上勾選報表與格式、按「下載」，解開下載到的 Word／Excel，
// 確認「多元選修 1/3」「分組課程 1/3」與人工填的實際課名真的印出來。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMain } from './helpers/load-main.js';
import { demoData } from './helpers/demo-fixture.js';
import { readZip } from '../src/report/index.js';

/** 把兩個科目改叫「多元選修」「分組課程」，缺曠紀錄照節次算，不用改 */
function electiveData() {
  const data = demoData();
  const names = { 數學: '多元選修', 物理: '分組課程' };
  for (const sc of Object.values(data.school.classes)) {
    for (const v of sc.timetableVersions) {
      for (const day of Object.values(v.cells)) for (const cell of Object.values(day)) if (names[cell.subject]) cell.subject = names[cell.subject];
    }
  }
  return data;
}

const { dom, app } = await loadMain();
await dom.click('demo');
app.data = electiveData();
app.rev++;
const cls = app.data.classes[0];
app.data.currentClassId = cls.id;
/** 換個頁再回來，讓畫面照目前的資料重畫 */
const redraw = async () => { await dom.goto('#/settings'); await dom.goto('#/overview'); };
await redraw();

/** Word／Excel（和包它們的 zip）裡的所有文字 */
async function textsOf(download) {
  const out = [];
  const walk = (name, bytes) => {
    if (/\.(zip|docx|xlsx)$/i.test(name)) for (const [n, b] of readZip(bytes)) walk(`${name}!${n}`, b);
    else if (name.endsWith('.xml')) out.push({ file: name, text: new TextDecoder().decode(bytes).replace(/<[^>]+>/g, '') });
  };
  walk(download.name, new Uint8Array(await download.blob.arrayBuffer()));
  return out;
}

/** 照畫面操作下載：清掉原本勾的，勾指定的報表與格式 */
async function downloadFromDialog(scope, kinds, formats) {
  await dom.click(dom.$(`[data-action="dl-open-dialog"][data-scope="${scope}"]`));
  for (const [action, want] of [['dl-rep', kinds], ['dl-fmt', formats]]) {
    for (const key of dom.all(`[data-action="${action}"]`).map((el) => el.dataset.key)) {
      const box = dom.byAction(action, { key });
      if (!box.disabled && box.checked !== want.includes(key)) await dom.change(box, want.includes(key));
    }
  }
  // 開啟時都不勾（#502）：用快速鈕選全部學生
  await dom.click(dom.byAction('dl-quick', { row: 'range', key: 'all' }));
  const before = dom.downloads.length;
  await dom.click('dl-go');
  // 有未確認的調課單或待處理事項會先問一次
  // （確認框出現 0.6 秒內的點擊不算，避免連按兩下就過關）
  for (const yes of ['moves-ask-yes', 'open-ask-yes']) {
    if (!dom.exists(`[data-action="${yes}"]`)) continue;
    await new Promise((ok) => setTimeout(ok, 650));
    await dom.click(yes);
  }
  // 產生檔案時逐份重畫進度（#506），下載完才結束
  for (let i = 0; i < 200 && dom.downloads.length === before && !app.ui.problem; i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(dom.downloads.length, before + 1, `${kinds} 沒有下載到檔案：${app.ui.problem?.msg ?? ''} ${[...dom.all('[role=dialog] h2')].map((x) => x.textContent)} ${dom.logged}`);
  return dom.downloads.at(-1);
}

const MARKS = ['多元選修 1/3', '分組課程 1/3'];
const has = (texts, s) => texts.some((t) => t.text.includes(s));
const of = (texts, ext) => texts.filter((t) => t.file.includes(`.${ext}!`));

test('清單：檢核結果標出「多元選修 1/3」「分組課程 1/3」', () => {
  for (const mark of MARKS) assert.ok(dom.text.includes(mark), mark);
});

const FORMATS = { slip: ['docx', 'xlsx'], evidence: ['docx', 'xlsx'], summary: ['docx', 'xlsx'], class: ['docx', 'xlsx'], school: ['docx'] };
const NAMES = { slip: '預警單', evidence: '缺課明細表', summary: '各科總表', class: '班級總表', school: '全校總表' };

async function checkReports(actual) {
  for (const [kind, formats] of Object.entries(FORMATS)) {
    const scope = kind === 'school' ? 'school' : 'class';
    if (scope === 'school') app.ui.cross = true; else app.ui.cross = false;
    app.rev++;
    await redraw();
    const texts = await textsOf(await downloadFromDialog(scope, [kind], formats));
    for (const ext of formats) {
      const part = of(texts, ext);
      assert.ok(part.length, `${NAMES[kind]} 沒有 ${ext}`);
      for (const mark of MARKS) assert.ok(has(part, mark), `${NAMES[kind]}（${ext}）沒有「${mark}」`);
      for (const name of actual) assert.ok(has(part, name), `${NAMES[kind]}（${ext}）沒有實際課名「${name}」`);
    }
  }
}

test('沒填實際課名：各種報表的 Word／Excel 印「待填」', async () => {
  await checkReports(['實際課名：待填']);
});

test('在學生頁填實際課名後：各種報表的 Word／Excel 印出課名', async () => {
  app.ui.cross = false;
  app.rev++;
  const filled = new Set();
  for (const student of cls.students) {
    await dom.goto(`#/student/${student.id}`);
    for (const el of dom.all('input[data-action="actual-course"]')) {
      const subject = el.dataset.subject;
      await dom.change(dom.byAction('actual-course', { student: student.id, subject }), `虛構${subject}課`);
      filled.add(`虛構${subject}課`);
    }
  }
  assert.deepEqual([...filled].sort(), ['虛構分組課程課', '虛構多元選修課'].sort());
  await checkReports([...filled]);
  assert.deepEqual(dom.logged, []);
});
