// #330：人工決定紀錄、重大變故審議資料、預警與申復紀錄
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyData, newClass, normalizeData, DATA_VERSION } from '../app/model.js';
import { addAppeal, addWarning, isReviewed, majorReviewOf, setMajorReview, trackDecisions, removeRecord } from '../app/decisions.js';
import { saveRule } from '../app/rules.js';
import { setFixedDates } from '../app/fixed.js';
import { decisionRows } from '../app/decisionlist.js';

function sample() {
  const d = emptyData();
  const c = { ...newClass('甲班'), id: 'c1', students: [{ id: 's1', name: '王小明', seat: 1 }] };
  d.classes = [c];
  d.school.classes.k = { moves: [{ id: 'm1', from: { date: '2026-09-01', period: 1 }, to: { date: '2026-09-02', period: 2 }, pending: true }] };
  return d;
}
const run = (data, fn) => { const done = trackDecisions(data); fn(data); return done(data); };

test('手動決定記下時間、操作者、內容', () => {
  const d = sample();
  d.operator = '承辦人';
  const out = run(d, () => { d.classes[0].majorEventMarks = [{ studentId: 's1', date: '2026-09-03', period: '3' }]; });
  assert.equal(out.length, 1);
  assert.deepEqual([out[0].act, out[0].kind, out[0].by], ['add', 'major', '承辦人']);
  assert.ok(out[0].at);
  assert.equal(d.decisions.length, 1);
});

test('匯入進來的調課、行事曆不算決定；確認、取消調課要記', () => {
  const d = sample();
  assert.deepEqual(run(d, () => {
    d.school.classes.k.moves.push({ id: 'm2', from: {}, to: {}, pending: true });
    d.school.calendar.dayMarks.push({ date: '2026-09-05', type: 'holiday', source: 'ics:a' });
  }), []);
  const out = run(d, () => { d.school.classes.k.moves[0] = { ...d.school.classes.k.moves[0], pending: false }; });
  assert.deepEqual(out.map((x) => [x.act, x.kind]), [['change', 'move']]);
  assert.equal(run(d, () => d.school.calendar.dayMarks.push({ date: '2026-09-07', type: 'typhoon', source: '人工' }))[0].kind, 'calendar');
});

test('復原整份資料時紀錄不會跟著消失，還多一筆反向紀錄', () => {
  let d = sample();
  const before = structuredClone(d);
  run(d, () => saveRule(d, { kind: 'code', scope: { file: 'attendance' }, match: 'X', to: 'sick' }));
  const done = trackDecisions(d);
  d = before;
  done(d);
  assert.deepEqual(d.decisions.map((x) => [x.act, x.kind]), [['add', 'rule'], ['remove', 'rule']]);
});

test('姓名改正的紀錄不寫姓名', () => {
  const d = sample();
  run(d, () => saveRule(d, { kind: 'name', scope: { file: 'attendance', studentKey: 'x' }, match: '王小名', to: '王小明' }));
  assert.ok(!JSON.stringify(d.decisions).includes('王小'));
});

test('重大變故審議資料：會議名稱、日期、決議都要有', () => {
  const c = sample().classes[0];
  c.majorEventMarks = [{ studentId: 's1', date: '2026-09-03', period: '3' }];
  assert.equal(setMajorReview(c, 's1', '2026-09-04', 3, {}), false);
  assert.equal(setMajorReview(c, 's1', '2026-09-03', 3, { meeting: '學務會議', date: '2026-09-10', resolution: '通過' }), true);
  assert.ok(isReviewed(majorReviewOf(c, 's1', '2026-09-03', 3)));
  assert.ok(!isReviewed({ meeting: '學務會議', date: '2026-09-10', resolution: ' ' }));
  assert.ok(!isReviewed(null));
});

test('預警、申復紀錄：缺欄位就擋，編號不重用', () => {
  const d = sample();
  assert.throws(() => addWarning(d, { classId: 'c1', studentId: 's1', date: '', method: '通知單' }));
  assert.throws(() => addAppeal(d, { classId: 'c1', studentId: 's1', subject: '數學', date: '2027-01-01', result: 'changed', basis: '' }));
  const w = { classId: 'c1', studentId: 's1', date: '2026-10-01', method: '通知單' };
  run(d, () => addWarning(d, w));
  run(d, () => removeRecord(d, 'warnings', 'w1'));
  run(d, () => assert.equal(addWarning(d, w).id, 'w2'));
  run(d, () => addAppeal(d, { classId: 'c1', studentId: 's1', subject: '數學', date: '2027-01-01', result: 'upheld', basis: '申評會決議' }));
  assert.equal(d.decisions.at(-1).kind, 'appeal');
});

test('舊版（第 15 版）存檔升級：補上空清單，原資料不變', () => {
  const old = JSON.parse(JSON.stringify(sample()));
  old.dataVersion = 15;
  delete old.decisions; delete old.warnings; delete old.appeals;
  const d = normalizeData(old);
  assert.equal(d.dataVersion, DATA_VERSION);
  assert.deepEqual([d.decisions, d.warnings, d.appeals], [[], [], []]);
  assert.equal(d.classes[0].students[0].name, '王小明');
  assert.throws(() => normalizeData({ ...old, decisions: {} }));
});

// #504：日期來源（semester.src）不是人工決定，舊版記進去的也不列
test('改休業式只記日期，不把日期來源記成決定；清單沒有英文代號', () => {
  const d = sample();
  run(d, () => setFixedDates(d, 'end', [{ date: '2027-01-20' }]));
  assert.deepEqual(d.decisions.map((x) => x.key), ['semester|endDate']);
  d.decisions.push({ at: d.decisions[0].at, act: 'add', kind: 'semester', key: 'semester|src', value: { endDate: 'manual' } });
  assert.deepEqual(decisionRows(d).map((r) => r.what), ['修改學期資料：休業式日 2027-01-20']);
});
