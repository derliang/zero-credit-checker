// #324：下載、設定、只改畫面的動作模組直接呼叫；另查對照表沒有重名（全部虛構資料）
import { app, dom, cls, painted, reset, run } from './helpers/action-ctx.js';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { viewClick, viewChange } from '../app/actions/view.js';
import { settingsClick, settingsChange } from '../app/actions/settings.js';
import { downloadClick, downloadChange, blockedByStale, FORMAL_DOCS } from '../app/actions/download.js';

beforeEach(() => reset());

test('畫面：分頁籤、收合、點班級都只改畫面狀態，不改資料', () => {
  const before = JSON.stringify(app.data);
  run(viewClick, 'ui', { d: { key: 'setTab', value: 'data' } });
  assert.equal(app.ui.setTab, 'data');
  run(viewClick, 'ui-toggle', { d: { key: 'todoSide' } });
  assert.equal(app.ui.todoSide, true);
  run(viewChange, 'ui-check', { d: { key: 'pickWord' }, t: { checked: false } });
  assert.equal(app.ui.pickWord, false);
  app.ui.cross = true;
  run(viewClick, 'pick-class', { d: { id: cls().id } });
  assert.equal(app.ui.cross, false);
  assert.ok(painted.count >= 4);
  assert.equal(JSON.stringify(app.data), before);
});

test('設定：改值、還原預設、新增類別', () => {
  run(settingsChange, 'set-check', { d: { key: 'sample' }, t: { checked: true } });
  assert.equal(app.data.settings.sample, true);
  run(settingsChange, 'operator', { t: { value: ' 虛構承辦 ' } });
  assert.equal(app.data.operator, '虛構承辦');
  run(settingsChange, 'am-last', { t: { value: '5' } });
  assert.equal(app.data.settings.amLast, 5);
  dom.document.querySelector('#app').innerHTML = '<input id="new-marktype" value="虛構類別">';
  run(settingsClick, 'marktype-add');
  assert.ok(Object.values(app.data.settings.markTypes).includes('虛構類別'));
});

test('設定：整批刪除缺曠後可以復原', () => {
  const count = () => app.data.classes.reduce((n, c) => n + c.absences.length, 0);
  const before = count();
  run(settingsClick, 'wipe-open', { d: { kind: 'attendance' } });
  run(settingsChange, 'wipe-manual', { t: { checked: true } });
  run(settingsClick, 'wipe-confirm');
  assert.equal(count(), 0);
  run(settingsClick, 'wipe-undo');
  assert.equal(count(), before);
});

test('下載：正式文件清單、浮層開關與勾選', () => {
  assert.ok(FORMAL_DOCS.has('report'));
  assert.equal(blockedByStale('report'), false);
  for (const map of [downloadClick, downloadChange]) assert.ok(Object.keys(map).length > 0);
  app.ui.openAsk = { list: [] };
  run(downloadClick, 'open-ask-no');
  assert.equal(app.ui.openAsk, null);
});

test('對照表：各模組的動作名稱不重複，每個模組都有直接呼叫的測試', () => {
  const dir = new URL('../app/actions/', import.meta.url);
  const tests = readdirSync(new URL('./', import.meta.url)).filter((f) => f.startsWith('actions-'))
    .map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  return Promise.all(readdirSync(dir).filter((f) => f !== 'index.js').map(async (f) => {
    assert.ok(tests.includes(`app/actions/${f}`), `${f} 沒有直接呼叫的測試`);
    return import(new URL(f, dir));
  })).then((mods) => {
    for (const kind of ['Click', 'Change', 'Input']) {
      const names = mods.flatMap((m) => Object.entries(m).filter(([k]) => k.endsWith(kind)).flatMap(([, v]) => Object.keys(v)));
      assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], `${kind} 重名`);
    }
  });
});
