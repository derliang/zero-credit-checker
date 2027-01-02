// 整張課表漏匯要擋下（使用者 2027-01-01）：少了整天欄位、整個檔讀不了 → 列出來，勾選確認才能套用。資料全部虛構。
import { reset, run, app, dom } from './helpers/action-ctx.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, tbl } from './helpers/docx-builder.js';
import { readImport, importClick } from '../app/actions/import.js';
import { importPreviewChange } from '../app/actions/import-preview.js';
import { importDialog, timetableMissList } from '../app/views/importview.js';
import { emptyData } from '../app/model.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20', label: '' };
const TITLE = (cls) => p(`一一五學年度第一學期領域課程表　${cls}　導師：王小明`);
const HEADER = ['時間', '週一', '週二', '週三', '週四', '週五'];
const ROW = ['第1節|08:00|08:50', '國文|林一中', '數學|陳二華', '英文|張三明', '物理|黃五德', '化學|何十全'];
const sheet = (cls, header = HEADER) => TITLE(cls) + tbl([header, ROW.slice(0, header.length)]);
const GOOD = sheet('高一甲班');
const NO_WED = TITLE('高一乙班') + tbl([HEADER.filter((d) => d !== '週三'), ROW.filter((_, i) => i !== 3)]);
const NO_TITLE = p('（虛構）') + tbl([HEADER, ROW]);
const file = (name, body) => new File([docx(body)], name);

const data = () => { const d = emptyData(); d.semester = { ...SEM }; return d; };
const dialog = () => String(importDialog(app));
const applyButton = (action = 'tt-apply') => dialog().match(new RegExp(`data-action="${action}"[^>]*>`))[0];
const tick = (checked) => run(importPreviewChange, 'tt-miss-ok', { t: { checked, dataset: {} } });
const classes = () => Object.keys(app.data.school?.classes ?? {});

test('少了整天欄位要確認才能套用；沒有班級名稱的表不提示（#481）', async () => {
  reset(data());
  await readImport('tt', [file('虛構課表.docx', GOOD + NO_WED + NO_TITLE)]);
  assert.deepEqual(timetableMissList([app.ui.imp.tt]), ['高一乙班：課表沒有星期三的欄位']);
  const html = dialog();
  assert.match(html, /有 1 項課表沒有匯入/);
  assert.doesNotMatch(html, /班級標題|2 張表無法讀取|第 3 張表/);
  assert.match(html, /高一乙班：課表沒有星期三的欄位/);
  assert.match(html, /data-action="tt-miss-ok"/);
  assert.match(applyButton(), /disabled/);
  // 停用之外動作本身也擋
  run(importClick, 'tt-apply');
  assert.deepEqual(classes(), []);
  assert.ok(app.ui.imp.tt, '預覽還開著');

  tick(true);
  assert.doesNotMatch(applyButton(), /disabled/);
  run(importClick, 'tt-apply');
  assert.equal(classes().length, 1);
});

test('完整的課表不出現確認框；教師表、初中部不算漏匯', async () => {
  reset(data());
  await readImport('tt', [file('虛構課表.docx', GOOD)]);
  assert.doesNotMatch(dialog(), /tt-miss-ok/);
  assert.doesNotMatch(applyButton(), /disabled/);
  assert.deepEqual(timetableMissList([{ classes: [{}], skipped: [{ teacher: true, reason: '教師個人課表' }, { className: '國一甲班', reason: '非高中部班級' }] }]), []);
});

test('多份課表：少欄位的檔與整個讀不了的檔都列出來，勾選後才能套用', async () => {
  reset(data());
  await readImport('tt', [file('甲.docx', GOOD), file('乙.docx', NO_WED), new File([new Uint8Array([1, 2, 3])], '壞檔.docx')]);
  const html = dialog();
  assert.match(html, /乙\.docx：高一乙班：課表沒有星期三的欄位/);
  assert.match(html, /壞檔\.docx/);
  assert.match(applyButton('tt-apply-many'), /disabled/);
  run(importClick, 'tt-apply-many');
  assert.deepEqual(classes(), []);
  tick(true);
  assert.doesNotMatch(applyButton('tt-apply-many'), /disabled/);
  run(importClick, 'tt-apply-many');
  assert.equal(classes().length, 1);
});

test('只有一個檔讀得了、其他讀不了：也要確認', async () => {
  reset(data());
  await readImport('tt', [file('甲.docx', GOOD), new File([new Uint8Array([1, 2, 3])], '壞檔.docx')]);
  assert.match(dialog(), /壞檔\.docx/);
  assert.match(applyButton(), /disabled/);
});

test('重新選檔後要重新勾選', async () => {
  reset(data());
  await readImport('tt', [file('虛構課表.docx', GOOD + NO_WED)]);
  tick(true);
  await readImport('tt', [file('虛構課表.docx', GOOD + NO_WED)]);
  assert.equal(app.ui.impTtMissOk, false);
  assert.match(applyButton(), /disabled/);
});

test('勾確認框不會清掉剛填、還沒按更新預覽的發布日', async () => {
  reset(data());
  await readImport('tt', [file('虛構課表.docx', GOOD)]);
  run(importClick, 'tt-apply');
  await readImport('tt', [file('虛構課表.docx', GOOD + NO_WED)]);
  dom.document.querySelector('#app').innerHTML = dialog();
  dom.document.getElementById('tt-from').value = '2026-11-02';
  tick(true);
  assert.equal(app.ui.impTtFrom, '2026-11-02');
});
