// 調課單問題卡片的按鈕（#491、#492、#493、#488）：整張的動作只有一組、順序一致；要核對的可以取消；回到問題清單。全部虛構資料。
import { app, run } from './helpers/action-ctx.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { demoData } from '../app/demo.js';
import { compute } from '../app/model.js';
import { movesView } from '../app/views/moves.js';
import { issuesFor } from '../app/issues.js';
import { freshUi } from '../app/ui-state.js';
import { movesClick } from '../app/actions/moves.js';
import { sheetActions, withMates } from '../app/move-groups.js';

const at = (date, period) => ({ date, period });
const mv = (id, subject, from, to, more = {}) => ({ id, sheetId: 'S1', source: '虛構.docx', issuedDate: '2026-10-05', subject, from: at(...from), to: at(...to), ...more });
/** 兩組互換，都落在段考日（2026-10-14、10-15）：列為要核對 */
const EXAM = () => [
  mv('a', '英文', ['2026-10-14', 1], ['2026-10-14', 2]), mv('b', '數學', ['2026-10-14', 2], ['2026-10-14', 1]),
  mv('c', '物理', ['2026-10-15', 3], ['2026-10-16', 4]), mv('d', '地理', ['2026-10-16', 4], ['2026-10-15', 3]),
];
function setup(moves, { tracked = true } = {}) {
  const data = demoData();
  const cls = data.classes[0];
  for (const c of Object.values(data.school.classes)) c.moves = [];
  const ck = tracked ? cls.classKey : Object.keys(data.school.classes).find((k) => !data.classes.some((c) => c.classKey === k));
  if (ck) data.school.classes[ck].moves = moves;
  data.currentClassId = cls.id;
  Object.assign(app, { data, ui: { ...freshUi(), cross: false }, mode: 'manual', store: null, saver: null, rev: app.rev + 1, unlocked: new Set(), termKey: null });
  const result = () => compute(data, cls, ++app.rev);
  return { data, cls, ck, moves: () => app.data.school.classes[ck].moves, out: () => String(movesView(app, app.data.classes[0], compute(app.data, app.data.classes[0], ++app.rev))), issue: () => issuesFor(app, cls, result()).open.find((x) => x.group === 'slip') };
}
const card = (out) => out.slice(out.indexOf('id="mv-issues"'), out.indexOf('</section>', out.indexOf('id="mv-issues"')));
/** 按鈕：[動作, 是否亮色, 文字] */
const buttons = (out) => [...out.matchAll(/<button type="button" class="btn sm ?([^"]*)" data-action="([\w-]+)"[^>]*>([^<]*)</g), ...out.matchAll(/<button class="btn sm ?([^"]*)" data-action="([\w-]+)"[^>]*>([^<]*)</g)].map((m) => [m[2], m[1].includes('primary'), m[3]]);
const WAIT = (why) => EXAM().map((m) => ({ ...m, pending: true, pendingReason: why }));
const WHOLE = /^(整張|\d+ 張單都)/;

// ---------- #491 ----------
const KINDS = [
  ['科目不符', '單據「英」與課表「數學」不符', ['整張照單調課（4 筆）', '整張不調課（4 筆維持目前課表）'], [true, false]],
  ['單上寫了取消', '〔x〕待確認：可能已取消（標題同時寫更改與取消），勾選才套用', ['整張照單調課（4 筆）', '整張照單取消（4 筆不調課）'], [false, false]],
  ['改回原安排', '學校改回原安排才勾選', ['整張改回原安排（4 筆）', '整張不改，維持目前安排（4 筆）'], [false, false]],
];
for (const [name, why, labels, bright] of KINDS) {
  test(`#491 待確認（${name}）：整張的按鈕只有卡片最下方一組，調課在前、不調課在後而且不亮`, () => {
    const s = setup(WAIT(why));
    const got = buttons(card(s.out())).filter(([, , text]) => WHOLE.test(text));
    assert.deepEqual(got.map(([a, , text]) => [a, text]), [['sheet-apply', labels[0]], ['sheet-reject', labels[1]]]);
    assert.deepEqual(got.map(([, p]) => p), bright);
    assert.ok(buttons(s.out()).filter(([, , t]) => /不調課|照單取消|不改/.test(t)).every(([, p]) => !p), '不調課的按鈕一律不亮');
  });
}

test('#491 整張只有一筆待確認：那一筆自己就有按鈕，不再重複一組整張的', () => {
  const s = setup([{ ...EXAM()[0], pending: true, pendingReason: '單據「英」與課表「數學」不符' }]);
  const got = buttons(card(s.out())).map(([, , text]) => text);
  assert.ok(!got.some((t) => WHOLE.test(t)), got.join('、'));
  for (const t of ['這筆照單調課', '這筆不調課']) assert.equal(got.filter((x) => x === t).length, 1, t);
});

test('#491 沒有名單的班（不列入件數）：一樣每張單只有一組整張的按鈕，順序相同', () => {
  const s = setup(WAIT('〔x〕待確認：可能已取消（檔名含「取消」），勾選才套用'), { tracked: false });
  if (!s.ck) return;   // 範例資料沒有不檢核的班就不適用
  app.ui.cross = true;
  const members = app.data.classes;
  const pseudo = { id: '__all__', name: '全校', members, timetableVersions: [] };
  const out = String(movesView(app, pseudo, null, { cross: true, members, all: null, pseudo }));
  assert.deepEqual(buttons(out).filter(([, , t]) => WHOLE.test(t)).map(([a]) => a), ['sheet-apply', 'sheet-reject']);
});

test('#491 按下去：整張照單調課全部生效、整張不調課全部記成取消，都能復原', () => {
  for (const [action, want] of [['sheet-apply', '調課'], ['sheet-reject', '取消']]) {
    const s = setup(WAIT('單據「英」與課表「數學」不符'));
    run(movesClick, action, { d: s.issue().actions.find((a) => a.action === action).data });
    assert.deepEqual(s.moves().map((m) => (m.pending ? '待確認' : m.cancelled ? '取消' : '調課')), Array(4).fill(want));
  }
});

test('#491 一件問題牽到兩張單：按鈕寫「2 張單都…」並且兩張一起決定', () => {
  const two = [{ ...EXAM()[0], pending: true }, { ...EXAM()[1], sheetId: 'S2', pending: true }];
  const [yes, no] = sheetActions('k', two);
  assert.equal(yes.label, '2 張單都照單調課（2 筆）');
  assert.equal(yes.data.ids, 'a,b');
  assert.equal(no.data.ids, 'a,b');
});

// ---------- #492 ----------
test('#492 要核對：標題的筆數＝清單列數；單筆、勾選、全部都能維持或取消', () => {
  const s = setup(EXAM());
  const item = s.issue();
  const out = card(s.out());
  const rows = out.match(/data-action="ack-pick" /g).length;
  assert.equal(rows, 4);
  assert.match(item.title, /有 4 筆要核對/);
  const got = buttons(out).map(([a, p, t]) => [a, t]);
  const has = (a, t) => assert.ok(got.some((x) => x[0] === a && x[1] === t), `${t}｜${JSON.stringify(got)}`);
  has('issue-ack', '確認無誤，維持調課');
  has('issue-moves-cancel', '取消這組調課（互相輪換的 2 筆）');
  has('issue-ack', '全部確認無誤，維持調課（4 筆）');
  has('issue-moves-cancel', '全部取消調課（4 筆不調課）');
  has('issue-moves-cancel', '取消勾選的調課（0 筆）');
  app.ui.ackPick = [`${item.id}|a`];
  assert.match(card(s.out()), /data-ids="a,b" >取消勾選的調課（2 筆，含互相輪換的）</);
});

test('#492 取消一筆會連同互相輪換的另一筆，不會同節兩門課；另一組照舊', () => {
  const s = setup(EXAM());
  const ids = /data-ids="([^"]*)" >取消這組調課/.exec(card(s.out()))[1];
  assert.equal(ids, 'a,b');
  run(movesClick, 'issue-moves-cancel', { t: { closest: () => null, dataset: {} }, d: { ck: s.ck, ids } });
  assert.deepEqual(s.moves().map((m) => !!m.cancelled), [true, true, false, false]);
  const r = compute(app.data, app.data.classes[0], ++app.rev);
  assert.ok(!r.anomalies.some((a) => a.code === 'move_target_conflict'), '沒有同節多課');
  assert.match(s.issue().title, /有 2 筆要核對/);
  // 全部取消後這一件就沒了
  run(movesClick, 'issue-moves-cancel', { t: { closest: () => null, dataset: {} }, d: s.issue().actions.find((a) => a.action === 'issue-moves-cancel').data });
  assert.equal(s.issue(), undefined);
});

test('#492 輪換的判斷只在同一張單內；已取消、待確認、已被取代的不算', () => {
  const [a, b, c, d] = EXAM();
  assert.deepEqual(withMates([a, b, c, d], ['b']), ['a', 'b']);
  assert.deepEqual(withMates([a, { ...b, sheetId: 'S9' }], ['a']), ['a']);
  for (const off of [{ cancelled: true }, { pending: true }, { autoReplacedBy: {} }]) assert.deepEqual(withMates([a, { ...b, ...off }], ['a']), ['a']);
});

// ---------- #493 ----------
test('#493 從問題清單跳到調課紀錄：有固定的「回到問題清單」，按了回到原本那一件與原本的篩選', () => {
  const s = setup(EXAM());
  const id = s.issue().id;
  assert.doesNotMatch(s.out(), /data-action="mv-back"/);
  assert.match(card(s.out()), new RegExp(`data-action="mv-see" data-id="${id}"`));
  app.ui.mvKind = 'check';
  run(movesClick, 'mv-see', { d: { id } });
  Object.assign(app.ui, { moveAt: ['a', 'b', 'c', 'd'], mvIssue: '', mvKind: '' });   // render.js 讀網址後的狀態
  const out = s.out();
  assert.match(out, new RegExp(`class="mv-back no-print"[\\s\\S]*正在看「[^」]*有 4 筆要核對」的調課紀錄[\\s\\S]*data-action="mv-back" data-id="${id}">↑ 回到問題清單<`));
  assert.match(out, new RegExp(`id="mvi-${id}"`));
  const keep = globalThis.scrollTo; globalThis.scrollTo = () => {}; globalThis.window ??= globalThis;
  try { run(movesClick, 'mv-back', { d: { id } }); } finally { globalThis.scrollTo = keep; }
  assert.deepEqual([app.ui.mvIssue, app.ui.mvKind, app.ui.moveAt, app.ui.mvBack], [id, 'check', null, null]);
  assert.doesNotMatch(s.out(), /data-action="mv-back"/);
});

test('#493 在紀錄裡把那一件處理完：照實寫，仍然回得去', () => {
  const s = setup(EXAM().map((m) => ({ ...m, cancelled: true })));
  Object.assign(app.ui, { mvBack: { id: '不在了', cls: '', kind: '' }, moveAt: ['a'] });
  assert.match(s.out(), /✓ 問題清單都處理完了[\s\S]*↑ 回到頁首/);
});

// ---------- #488 ----------
test('#488 按鈕與勾選框不可只寫「套用」：看得出套用的是什麼', () => {
  const dir = new URL('../app/views/', import.meta.url);
  const bad = [];
  for (const f of readdirSync(dir)) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    for (const m of src.matchAll(/<(button|label)\b[^`]*?>([^<`]*套用[^<`]*)</g)) {
      const text = m[2].replace(/<[^>]*>/g, '').trim();
      // 「確認套用」「照單套用」「這張套用」「套用 N 筆」都看不出對象；要寫出是課表、行事曆標記、調課……
      if (/^[^$]{0,4}套用(這[張組筆]|勾選的|選擇|到)?[\s$]*(\{[^}]*\})?\s*[筆節處張]?$/.test(text)) bad.push(`${f}：${text}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('#491 同組就是整張：列上不再放「這組…」，只留卡片最下方一組；另有別組時照放', () => {
  const why = '單據「英」與課表「數學」不符';
  const one = setup(EXAM().slice(0, 2).map((m) => ({ ...m, pending: true, pendingReason: why })));
  const got = buttons(card(one.out())).map(([a, , text]) => [a, text]);
  assert.ok(!got.some(([a]) => a === 'mvg-apply' || a === 'mvg-reject'), JSON.stringify(got));
  assert.deepEqual(got.filter(([, t]) => WHOLE.test(t)).map(([, t]) => t), ['整張照單調課（2 筆）', '整張不調課（2 筆維持目前課表）']);
  const two = buttons(card(setup(WAIT(why)).out())).map(([, , t]) => t);
  assert.equal(two.filter((t) => t === '這組照單調課（2 筆）').length, 4);
});

test('#492 摘要的筆數和標題相同：原訂、改訂不各算一處', () => {
  const item = setup(EXAM()).issue();
  assert.match(item.title, /有 4 筆要核對/);
  assert.match(item.detail, / 等 4 筆$/);
  assert.doesNotMatch(item.detail, /處/);
});

test('#474 調課紀錄照定案稿：節次格寫「第 N 節」，老師和科目同一行', () => {
  const s = setup(EXAM());
  app.ui.mvView = 'list';
  const out = s.out();
  for (const label of ['原訂節次', '改訂節次']) {
    const cells = [...out.matchAll(new RegExp(`data-label="${label}">([^<]*)<`, 'g'))].map((m) => m[1]);
    assert.ok(cells.length >= 4, label);
    assert.ok(cells.every((x) => /^第 \d+ 節$/.test(x)), cells.join('、'));
  }
  const css = readFileSync(new URL('../app/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /data-label="科目・老師"\][^{]*\{[^}]*display:\s*block/);
});
