// 匯入流程看得懂：處理中有進度、內容相同不問日期、必填講清楚、同名檔分得出來（#480 #482 #483 #485）。資料全部虛構。
import { reset, run, app, dom } from './helpers/action-ctx.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, tbl } from './helpers/docx-builder.js';
import { createZip } from '../src/report/zip.js';
import { readImport, importClick } from '../app/actions/import.js';
import { importDialog } from '../app/views/importview.js';
import { planTimetableImport } from '../app/school.js';
import { sourceLabels } from '../app/tt-versions.js';
import { versionsCard } from '../app/views/tt-versions.js';
import { emptyData } from '../app/model.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20', label: '' };
const HEADER = ['時間', '週一', '週二', '週三', '週四', '週五'];
const row = (first) => ['第1節|08:00|08:50', `${first}|林一中`, '數學|陳二華', '英文|張三明', '物理|黃五德', '化學|何十全'];
const sheet = (cls, first = '國文') => p(`一一五學年度第一學期領域課程表　${cls}　導師：王小明`) + tbl([HEADER, row(first)]);
const body = (...sheets) => docx(sheets.join(''));
const file = (name, ...sheets) => new File([body(...sheets)], name);
const data = () => { const d = emptyData(); d.semester = { ...SEM }; return d; };
const dialog = () => String(importDialog(app));
const apply = () => run(importClick, app.ui.imp.tts ? 'tt-apply-many' : 'tt-apply');

test('讀檔中顯示第幾個檔與進度條，讀完換成預覽', async () => {
  reset(data());
  const seen = [];
  const pending = readImport('tt', [file('虛構甲.docx', sheet('高一甲班')), file('虛構乙.docx', sheet('高一乙班'))]);
  const timer = setInterval(() => { const b = app.ui.imp?.busy; if (b && seen.at(-1) !== b.text) { seen.push(b.text); assert.match(dialog(), /<progress max="2"/); } }, 0);
  await pending;
  clearInterval(timer);
  assert.ok(seen.some((t) => /第 [12]／2 個檔案/.test(t)), seen.join('|'));
  assert.equal(app.ui.imp.busy, undefined);
  assert.match(dialog(), /匯入 2 份課表/);
});

test('讀檔中按關閉：不會再跳出預覽', async () => {
  reset(data());
  const pending = readImport('tt', [file('虛構甲.docx', sheet('高一甲班'))]);
  app.ui.imp = {};
  await pending;
  assert.equal(dialog(), '');
});

test('內容完全相同、檔名不同又沒日期：算已匯入，不要求發布日', async () => {
  reset(data());
  await readImport('tt', [file('虛構課表甲.docx', sheet('高一甲班')), file('虛構課表乙.docx', sheet('高一甲班'))]);
  assert.match(dialog(), /1 班已匯入過/);
  assert.doesNotMatch(dialog(), /要填發布日|>必填</);
  apply();
  assert.equal(app.data.school.classes['高一甲'].timetableVersions.length, 1);
  // 之後再單獨匯一次也一樣
  await readImport('tt', [file('另一個名字.docx', sheet('高一甲班'))]);
  assert.deepEqual(planTimetableImport(app.data, app.ui.imp.tt, SEM).map((x) => x.status), ['same']);
});

test('還沒設學期日期時，一次匯入一有日期一沒日期的同內容課表：只算一版（#483）', async () => {
  for (const names of [['虛構課表.docx', '虛構課表(1005).docx'], ['虛構課表(1005).docx', '虛構課表.docx']]) {
    reset(emptyData());
    await readImport('tt', names.map((n) => file(n, sheet('高一甲班'))));
    assert.match(dialog(), /1 班已匯入過/);
    assert.doesNotMatch(dialog(), /要填發布日|>必填</);
    apply();
    const versions = app.data.school.classes['高一甲'].timetableVersions;
    assert.equal(versions.length, 1, names.join());
    assert.equal(versions[0].published, '2026-10-05');
  }
});

test('要填發布日：寫明哪個檔、哪一班、為什麼，有「去填」；不必填的欄標不必填', async () => {
  reset(data());
  await readImport('tt', [file('虛構舊.docx', sheet('高一甲班')), file('虛構新.docx', sheet('高一甲班', '公民')), file('虛構別班.docx', sheet('高一乙班'))]);
  const html = dialog();
  assert.match(html, /套用前要先填發布日/);
  assert.match(html, /「虛構新\.docx」的 高一甲班：已經有課表，而這份的備註和檔名都沒有日期/);
  assert.match(html, /data-action="tt-goto" data-i="1"/);
  assert.match(html, /data-i="1"[^>]*aria-required="true"[^>]*><div class="st-warn small">必填/);
  assert.match(html, /不必填/);
  assert.match(html, /請先填發布日：「虛構新\.docx」（高一甲班要用）/);
  assert.ok(html.indexOf('套用前要先填發布日') < html.indexOf('<table'), '必填提示排在長清單上面');
});

test('兩個壓縮檔裡的同名課表：預覽、版本清單都分得出來', async () => {
  reset(data());
  const zip = (name, first) => new File([createZip([{ name: '課表.docx', data: body(sheet('高一甲班', first)) }])], name);
  await readImport('tt', [zip('虛構九月.zip', '國文'), zip('虛構十月.zip', '公民')]);
  const html = dialog();
  assert.match(html, /課表\.docx（壓縮檔 虛構九月\.zip）/);
  assert.match(html, /課表\.docx（壓縮檔 虛構十月\.zip）/);
  app.ui.impTtFroms = { 1: '2026-10-05' };
  apply();
  const label = sourceLabels(app.data);
  assert.deepEqual(app.data.school.classes['高一甲'].timetableVersions.map(label), ['課表.docx（壓縮檔 虛構九月.zip）', '課表.docx（壓縮檔 虛構十月.zip）']);
  assert.match(String(versionsCard(app)), /壓縮檔 虛構十月\.zip/);
});

test('舊資料沒記壓縮檔：同一班兩版同檔名時加上發布日', () => {
  const version = (published) => ({ id: published, source: '課表.docx', published, startDate: published });
  const d = { school: { classes: { a: { timetableVersions: [version('2026-08-31'), version('2026-10-05')] }, b: { timetableVersions: [version('2026-10-05')] } } } };
  const label = sourceLabels(d);
  assert.deepEqual(d.school.classes.a.timetableVersions.map(label), ['課表.docx（8/31 發布版）', '課表.docx（10/5 發布版）']);
  assert.equal(label(d.school.classes.b.timetableVersions[0]), '課表.docx（10/5 發布版）');
});
