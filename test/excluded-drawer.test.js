// 缺曠「不計入」：摘要卡＋右側抽屜（#261，2026-12-30 定案 1b）。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from './helpers/demo-fixture.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { crossPanel } from '../app/views/crosspanel.js';
import { dashboardData, tally } from '../app/dashboard.js';
import { freshUi } from '../app/ui.js';

const row = (date, cells) => attendanceRow({ cls: '101', clsName: '高一甲班', seat: 1, no: '915001', name: '林一帆', date, cells });
let rev = 0;

/** 第一班只看檔案裡的；另一班保留示範的手動登記（班級篩選要有兩班） */
function setup(rows, { alone = false } = {}) {
  const data = demoData();
  for (const c of alone ? data.classes : data.classes.slice(0, 1)) c.absences = [];
  const { imp, analysis } = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), '缺曠.xls');
  applyAttendanceImport(data, imp, analysis, { id: `x${++rev}` });
  return { data, rev: `excl-${rev}`, ui: freshUi() };
}
const draw = (app, excl = null) => String(crossPanel({ ...app, ui: { ...app.ui, excl } }, app.data.classes, null));
const rows = [row('2026-09-07', { 1: '曠', 2: '病', 3: '公' }), row('2026-09-14', { 4: '遲' })];
const title = (out) => Number(/id="ex-title"[^>]*>不計入明細・(\d+) 節/.exec(out)[1]);

test('摘要卡：缺曠紀錄＝計入＋不計入；沒點開前沒有抽屜，頁面上不再逐筆列出', () => {
  const app = setup(rows);
  const list = dashboardData(app.data, app.rev, { variant: 'noExclusion' }).classes;
  const counted = tally(list).sum;
  const excluded = list.flatMap((c) => c.students.flatMap((s) => s.excluded ?? [])).length;
  const out = draw(app);
  assert.ok(excluded >= 3);
  const nums = [...out.matchAll(/<small>(缺曠紀錄|計入|不計入)<\/small><b>(\d+)<\/b>/g)].map((m) => Number(m[2]));
  assert.deepEqual(nums, [counted + excluded, counted, excluded]);
  assert.match(out, /data-action="excl-open" data-reason="">看不計入明細 ›/);
  assert.match(out, new RegExp(`>全部 ${excluded}<`));
  assert.doesNotMatch(out, /ex-drawer|dash-excluded|<li>[^<]*第 \d 節/);
});

test('抽屜：依班、學生列出，同一原因併成一行；可篩原因與班級', () => {
  const app = setup(rows);
  const out = draw(app, { reason: '', cls: '' });
  const n = title(out);
  assert.match(out, /role="dialog" aria-modal="true" aria-labelledby="ex-title"/);
  assert.match(out, /<h3 class="ex-cls"><span>高一甲班（導師[^）<]+）<\/span>/);
  assert.match(out, /<b>1 號 林一帆<\/b>/);
  assert.match(out, /9\/7 第 2、3 節；9\/14 第 4 節/);
  assert.match(out, /data-action="excl-reason" data-reason="" aria-pressed="true"/);

  const only = draw(app, { reason: 'not_counted_type', cls: '' });
  assert.match(only, /data-reason="not_counted_type" aria-pressed="true"/);
  assert.ok(title(only) <= n);

  const id = app.data.classes[0].id;
  const one = draw(app, { reason: '', cls: id });
  assert.match(one, new RegExp(`<option value="${id}" selected>`));
  // 篩到這班沒有的原因：原因膠囊留著（0），下面說沒有
  const none = draw(app, { reason: 'no_class', cls: id });
  assert.equal(title(none), 0);
  assert.match(none, /這個班沒有這個原因的紀錄。/);
});

test('沒有不計入的紀錄：不畫摘要卡也不畫抽屜', () => {
  const app = setup([row('2026-09-07', { 1: '曠' })], { alone: true });
  assert.doesNotMatch(draw(app, { reason: '', cls: '' }), /ex-sum|ex-drawer/);
});
