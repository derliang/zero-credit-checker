// 整個資料夾匯入：自動分辨種類、認不出的列出原因、依固定順序一步一步預覽。全部使用虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, timetableTable, movesTable } from './helpers/docx-builder.js';
import { makeXlsx } from './helpers/xlsx-builder.js';
import { scanFolder, defaultFolderChoice, folderQueue, filesFromEntries } from '../app/folderimport.js';
import { importDialog } from '../app/views/importview.js';
import { emptyData } from '../app/model.js';
import { freshUi } from '../app/ui.js';

const enc = (s) => new TextEncoder().encode(s);
const file = (name, bytes, lastModified = 0) => ({
  name, size: bytes.length, lastModified,
  arrayBuffer: async () => bytes.slice().buffer,
  text: async () => new TextDecoder().decode(bytes),
  slice: (a, b) => ({ arrayBuffer: async () => bytes.slice(a, b).buffer }),
});
const ics = (day) => enc(`BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${day}\r\nSUMMARY:開學日\r\nDTSTART;VALUE=DATE:${day}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
const TITLE = p('一一五學年度第一學期領域課程表　高一甲班　導師：王小明');
const tt = () => docx(TITLE + timetableTable({ 1: { 1: '數學|林一中' } }));
const mv = () => docx(movesTable({ className: '高一甲', range: [115, 9, 7, 9, 11], rows: [['數', [9, 7, 1, 1], [9, 8, 2, 2]]] }));
const roster = () => makeXlsx([{ name: '名單', rows: [['班級', '座號', '姓名'], ['高一甲', 1, '王小明']] }]);

const folder = () => [
  ['學期/調課/b.docx', mv()], ['學期/調課/a.docx', mv()], ['學期/課表.docx', tt()], ['學期/名冊.xlsx', roster()],
  ['學期/舊.ics', ics('20260831')], ['學期/新.ics', ics('20260901')],
  ['學期/照片.jpg', enc('x')], ['學期/公文.doc', enc('x')], ['學期/全部.zip', enc('x')], ['學期/說明.docx', docx(p('這是一般公文'))],
  ['學期/~$課表.docx', enc('x')], ['學期/.DS_Store', enc('x')], ['學期/空的.pdf', new Uint8Array(0)], ['學期/壞的.docx', enc('不是 zip')],
].map(([path, bytes], i) => ({ path, file: file(path.split('/').at(-1), bytes, i) }));

test('分辨各檔種類；暫存檔不列；認不出的各有原因', async () => {
  const progress = [];
  const r = await scanFolder(folder(), { onProgress: async (done, total) => progress.push(`${done}/${total}`) });
  assert.equal(r.name, '學期');
  assert.equal(progress.at(-1), '12/12');
  const by = Object.fromEntries(r.items.map((i) => [i.file.name, i.kind ?? i.reason]));
  assert.equal(by['課表.docx'], 'tt');
  assert.equal(by['a.docx'], 'mv');
  assert.equal(by['名冊.xlsx'], 'roster');
  assert.equal(by['新.ics'], 'ics');
  assert.match(by['照片.jpg'], /OCR/);
  assert.match(by['公文.doc'], /\.docx/);
  assert.match(by['全部.zip'], /解壓縮/);
  assert.match(by['說明.docx'], /看不出是課表、調課單還是名單/);
  assert.match(by['空的.pdf'], /空檔案/);
  assert.match(by['壞的.docx'], /zip|docx/);
  assert.equal(r.items.some((i) => /~\$|DS_Store/.test(i.path)), false);
});

test('預設只勾最新的行事曆；佇列順序：課表→行事曆→名單→調課單（併成一步）', async () => {
  const r = await scanFolder(folder());
  const chosen = defaultFolderChoice(r.items);
  const picked = r.items.filter((i) => chosen.includes(i.id));
  assert.deepEqual(picked.filter((i) => i.kind === 'ics').map((i) => i.file.name), ['新.ics']);
  const steps = [];
  for (let s = folderQueue(picked); s; s = s.next) steps.push([s.kind, s.files.map((f) => f.name)]);
  assert.deepEqual(steps, [['tt', ['課表.docx']], ['ics', ['新.ics']], ['roster', ['名冊.xlsx']], ['mv', ['a.docx', 'b.docx']]]);
  assert.equal(folderQueue([]), null);
});

test('資料夾預覽：逐檔可勾、有全選、不匯入的列出原因；接著的步驟列在各預覽裡', async () => {
  const r = await scanFolder(folder());
  const app = { data: emptyData(), ui: { ...freshUi(), imp: { folder: r }, impFolder: defaultFolderChoice(r.items) } };
  const html = String(importDialog(app));
  assert.match(html, /data-action="folder-choose"/);
  assert.match(html, /data-action="folder-all" data-value="1"/);
  assert.match(html, /不匯入的檔案/);
  assert.match(html, /依序預覽 5 個檔/);
  const next = folderQueue(r.items.filter((i) => app.ui.impFolder.includes(i.id))).next;
  app.ui.imp = { error: '讀不了', kind: 'tt', next };
  const step = String(importDialog(app));
  assert.match(step, /套用後接著預覽行事曆（1 個檔案）。之後還有：名單、調課單。按「取消」後面的都不匯入。/);
  assert.match(step, /略過課表，看行事曆/);
});

test('拖進來的資料夾：逐層讀完（瀏覽器一次只給一批）', async () => {
  const leaf = (name) => ({ name, isFile: true, isDirectory: false, file: (ok) => ok({ name }) });
  const dir = (name, batches) => ({ name, isFile: false, isDirectory: true, createReader: () => { let i = 0; return { readEntries: (ok) => ok(batches[i++] ?? []) }; } });
  const out = await filesFromEntries([dir('學期', [[leaf('a.docx')], [dir('調課', [[leaf('b.docx')]])]]), leaf('c.ics')]);
  assert.deepEqual(out.map((x) => x.path), ['學期/a.docx', '學期/調課/b.docx', 'c.ics']);
});
