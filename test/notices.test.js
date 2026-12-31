// #330 預警通知紀錄、申復・申訴結果的畫面與學校決定；#327 全校總表與預警單的「判定依據」附錄
import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, formalResult, trackedClasses, timetableOf, movesOf } from '../app/model.js';
import { addWarning, addAppeal, removeRecord, dropStudentRecords, studentRecordCount, trackDecisions, NOTICE_METHODS } from '../app/decisions.js';
import { decisionRows, schoolDecision, decisionText, latestAppeal } from '../app/decisionlist.js';
import { subjectReport, summaryReport, schoolSummaryModel, schoolSummaryDocx, schoolPrintPage } from '../app/report.js';
import { wipeRoster, wipe } from '../app/wipe.js';
import { carryOver } from '../app/terms.js';
import { basisFor } from '../app/basis.js';
import { warningCard, appealCard } from '../app/views/notices.js';
import { factCard } from '../app/views/decisions.js';
import { rosterWipeDialog } from '../app/views/wipe.js';
import { readOnlySafe } from '../app/terms.js';
import { buildWarningSlip, renderWarningDocx, renderWarningXlsx, readZip } from '../src/report/index.js';
import { demoData } from '../app/demo.js';

/** 範例資料：某班某位學生與一個已達 1/3 的科目 */
function setup() {
  const data = demoData();
  for (const cls of data.classes) {
    const result = formalResult(data, cls, compute(data, cls, `n${cls.id}`));
    for (const st of result.students) {
      if (st.pendingVerify || st.blocked) continue;
      const sr = st.subjects.find((s) => !s.hold?.length && s.modes.broad.noExclusion.reached);
      if (sr) return { data, cls, result, id: st.student.id, subject: sr.subject };
    }
  }
  throw new Error('範例資料沒有已達 1/3 的學生');
}
const xmlText = (bytes) => [...readZip(bytes).values()].map((d) => new TextDecoder().decode(d)).join('');
const app = (data, ui = {}) => ({ data, ui, rev: 'n' });

test('預警通知：清單只列這位學生、依日期排，不分科照寫；表單有五種方式', () => {
  const { data, cls, id, subject } = setup();
  addWarning(data, { classId: cls.id, studentId: id, subject, date: '2026-10-09', method: '電話' });
  addWarning(data, { classId: cls.id, studentId: id, subject: '', date: '2026-10-02', method: '紙本通知單' });
  addWarning(data, { classId: cls.id, studentId: 'other', date: '2026-10-03', method: '面談' });
  const closed = String(warningCard(app(data), cls, id, [subject]));
  assert.ok(closed.indexOf('10/2') < closed.indexOf('10/9'));
  assert.ok(closed.includes('不分科') && !closed.includes('面談') && closed.includes('記一次通知') && !closed.includes('data-rec-form'));
  const open = String(warningCard(app(data, { recForm: `warn|${id}` }), cls, id, [subject]));
  for (const m of NOTICE_METHODS) assert.ok(open.includes(`<option value="${m}">`), m);
  assert.ok(open.includes('data-action="warn-add"') && !open.includes('data-action="rec-open"'));
  const armed = String(warningCard(app(data, { armed: `warn-del:${data.warnings[0].id}` }), cls, id, [subject]));
  assert.ok(armed.includes('確定刪除？'));
});

test('定案鎖定或唯讀時，通知與申復的按鈕都算會改資料的動作', () => {
  for (const a of ['rec-open', 'rec-cancel', 'warn-add', 'warn-del', 'appeal-add', 'appeal-del']) assert.equal(readOnlySafe(a), false, a);
});

test('申復改判：學校決定只寫「不以零分計」，計算出的事實不變；刪掉就回到原狀', () => {
  const { data, cls, id, subject } = setup();
  const before = compute(data, cls, 'b1');
  const done = trackDecisions(data);
  const rec = addAppeal(data, { classId: cls.id, studentId: id, subject, date: '2027-01-25', result: 'changed', basis: '申訴評議委員會決議' });
  done(data);
  const after = compute(data, cls, 'b2');
  assert.deepEqual(after.students.find((s) => s.student.id === id).subjects, before.students.find((s) => s.student.id === id).subjects);
  const d = schoolDecision(data, cls, formalResult(data, cls, after), id, subject, 'broad');
  assert.equal(decisionText(d), '改判：不以零分計');
  assert.equal(d.reached, false);
  assert.match(d.basis.join(), /申訴評議委員會決議/);
  const card = String(factCard(app(data), cls, after, id));
  assert.ok(card.includes('改判：不以零分計') && card.includes('已達') && card.includes('申訴評議委員會決議'));
  assert.ok(String(appealCard(app(data), cls, id, [subject])).includes('改判'));
  // 缺曠待驗算時仍列出申復結果，事實欄不寫節數
  const pend = String(factCard(app(data), cls, after, id, '差 1 節'));
  assert.ok(pend.includes('改判：不以零分計') && pend.includes('待驗算') && !pend.includes('缺課 '));
  // 明細表與總表帶學校決定與清單
  const report = subjectReport(data, cls, after, id, subject);
  assert.equal(report.model.schoolDecision.text, '改判：不以零分計');
  assert.ok(report.model.decisionList.some((r) => /申復結果：.*1\/25.*改判/.test(r.what)));
  assert.equal(summaryReport(data, cls, after, id).model.rows.find((r) => r.subject === subject).decision.text, '改判：不以零分計');
  const del = trackDecisions(data);
  assert.ok(removeRecord(data, 'appeals', rec.id));
  del(data);
  assert.ok(!String(factCard(app(data), cls, after, id)).includes('改判'));
  assert.ok(decisionRows(data).some((r) => /^刪除申復結果/.test(r.what)));
});

test('同一科多筆申復結果以日期最晚的為準', () => {
  const { data, cls, id, subject } = setup();
  addAppeal(data, { classId: cls.id, studentId: id, subject, date: '2027-01-25', result: 'changed', basis: '甲' });
  addAppeal(data, { classId: cls.id, studentId: id, subject, date: '2027-01-20', result: 'upheld', basis: '乙' });
  assert.equal(latestAppeal(data, cls.id, id, subject).basis, '甲');
});

test('人工決定清單的預警通知寫方式與科目', () => {
  const { data, cls, id } = setup();
  const done = trackDecisions(data);
  addWarning(data, { classId: cls.id, studentId: id, date: '2026-10-02', method: '電話' });
  done(data);
  const [row] = decisionRows(data, { classId: cls.id, studentIds: [id] });
  assert.match(row.what, /^預警通知：.*10\/2 電話（不分科）$/);
  assert.equal(row.basis, '—');
});

test('刪學生名單一起刪通知與申復紀錄；刪缺曠紀錄保留；新學期不帶過去', () => {
  const { data, cls, id, subject } = setup();
  addWarning(data, { classId: cls.id, studentId: id, date: '2026-10-02', method: '電話' });
  addAppeal(data, { classId: cls.id, studentId: id, subject, date: '2027-01-25', result: 'upheld', basis: '甲' });
  const other = data.classes.find((c) => c.id !== cls.id);
  addWarning(data, { classId: other.id, studentId: other.students[0].id, date: '2026-10-02', method: '電話' });
  assert.equal(studentRecordCount(data, { classId: cls.id }), 2);
  wipe(data, 'attendance', { includeManual: true });
  assert.equal(studentRecordCount(data, { classId: cls.id }), 2);
  const next = carryOver(data, { year: 115, term: 2 }, { roster: true });
  assert.deepEqual([next.warnings, next.appeals], [[], []]);
  const dialog = String(rosterWipeDialog({ data, mode: 'manual', ui: { rosterWipe: 'all', cross: true } }));
  assert.ok(dialog.includes('預警通知與申復紀錄 <b>3 筆</b>'));
  const done = trackDecisions(data);
  wipeRoster(data, [cls.id]);
  done(data);
  assert.equal(studentRecordCount(data, { classId: cls.id }), 0);
  assert.equal(data.warnings.length, 1);
  assert.ok(decisionRows(data).some((r) => /^刪除預警通知/.test(r.what)));
  dropStudentRecords(data, { studentIds: [other.students[0].id] });
  assert.equal(data.warnings.length, 0);
});

test('判定依據的「本次使用的資料」讀得到課表與調課', () => {
  const data = demoData();
  const cls = data.classes[0];
  assert.ok(timetableOf(data, cls).length && movesOf(data, cls).length);
  const text = Object.fromEntries(basisFor(data, cls).data);
  assert.match(text['課表'], /^\d+ 個版本（.*起）$/);
  assert.match(text['調課單'], /^[1-9]\d* 張/);
  assert.match(Object.fromEntries(basisFor(data, trackedClasses(data)).data)['課表'], /^\d+ 班共 \d+ 個版本/);
});

test('全校總表附「判定依據」：Word 與列印版面最後另起一頁', () => {
  const data = demoData();
  const m = schoolSummaryModel(data, { rev: 'basis', now: new Date('2026-12-28T00:00:00.000Z') });
  const at = m.blocks.findIndex((b) => b.text === '附錄：判定依據');
  assert.ok(at > 0 && m.blocks[at - 1].k === 'break');
  assert.ok(xmlText(schoolSummaryDocx(data, m).bytes).includes('附錄：判定依據'));
  const html = schoolPrintPage(data, m).html;
  assert.ok(html.includes('附錄：判定依據') && html.includes('第25條第1項') && html.includes('本工具預設'));
});

test('預警單有帶依據才多附錄頁', () => {
  const { data, cls, result, id } = setup();
  const plain = buildWarningSlip(result, { studentId: id, className: cls.name });
  const full = buildWarningSlip(result, { studentId: id, className: cls.name, appendix: basisFor(data, cls) });
  assert.ok(!('appendix' in plain));
  assert.ok(!xmlText(renderWarningDocx(plain)).includes('附錄：判定依據') && !xmlText(renderWarningXlsx(plain)).includes('判定依據'));
  assert.ok(xmlText(renderWarningDocx(full)).includes('附錄：判定依據'));
  assert.ok(xmlText(renderWarningXlsx(full)).includes('附錄：判定依據'));
});
