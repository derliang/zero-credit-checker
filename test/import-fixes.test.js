// 匯入解析層的回歸測試（v0.9.2 深度檢查發現的問題）。全部為程式合成的虛構樣本。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, movesTable, p, tbl, timetableTable, textBox, pWith } from './helpers/docx-builder.js';
import { readDocx } from '../src/import/docx.js';
import { parseMovesDocx, parseMovesBlocks } from '../src/import/moves.js';
import { parseTimetableDocx, parseTimetableBlocks, parseVersionRemark, assembleVersions } from '../src/import/timetable.js';
import { toHalfWidth } from '../src/import/common.js';
import { classifyEvent, importCalendar, periodsFromTitle, classesOf, marksForClass, sourceIdOf } from '../src/import/calendar.js';
import { parseIcs } from '../src/import/ics.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };

/** 合成 blocks 用的儲存格與表格（不經 docx） */
const cell = (t, extra = {}) => ({ gridStart: 0, span: 1, vMerge: null, diagonal: null, paragraphs: String(t).split('|'), text: String(t).replace(/\|/g, '\n'), ...extra });
function table(rows) {
  return {
    type: 'table',
    rows: rows.map((r) => { let c = 0; return r.map((x) => { const o = typeof x === 'string' ? cell(x) : cell(x.t, x); o.gridStart = c; c += o.span; return o; }); }),
  };
}

// ───────────── #49 調課單時段 ─────────────

test('#49 toHalfWidth：全形標點（）／～－：也轉半形', () => {
  assert.equal(toHalfWidth('１０／２７（二）～：－'), '10/27(二)~:-');
  assert.equal(toHalfWidth('高一　甲'), '高一 甲');
});

test('#49 調課單時段：全形括號、斜線、國字節次正確；星期空白照讀；節次空白或沒有節次報欄位不完整', () => {
  const cases = [
    ['10月27日（二）第3節', { date: '2026-10-27', weekday: 2, period: '3' }],
    ['10／27（二）3', { date: '2026-10-27', weekday: 2, period: '3' }],
    ['10月27日(二)第三節', { date: '2026-10-27', weekday: 2, period: '3' }],
    ['10月27日星期第3節', { date: '2026-10-27', weekday: null, period: '3' }],
    ['10月27日二第3節', { date: '2026-10-27', weekday: 2, period: '3' }],
    ['10月27日三節', { date: '2026-10-27', weekday: null, period: '3' }],
    ['10月13日星期二第節', null],
    ['10/27', null],
  ];
  for (const [from, want] of cases) {
    const r = parseMovesBlocks([table([['班級', '科目', '原訂', '改訂', '備註'], ['高一甲', '數', from, '10月28日星期三第5節', '']])], { semester: SEM });
    const m = r.sheets[0].moves[0];
    assert.deepEqual(m.from, want, from);
    if (!want) assert.ok(m.warnings.some((w) => w.code === 'move_row_incomplete'), `${from} 應報欄位不完整`);
  }
});

test('#49 調課單 docx：星期空白、節次空白', async () => {
  const buf = docx(movesTable({ className: '高一甲', rows: [['數', [10, 27, '', 3], [10, 28, '三', 5]], ['英', [10, 13, '二', ''], [10, 14, '三', 2]]], range: [115, 10, 26, 10, 30], issued: [10, 22] }));
  const r = await parseMovesDocx(buf, {});
  const [a, b] = r.sheets[0].moves;
  assert.deepEqual(a.from, { date: '2026-10-27', weekday: null, period: '3' });
  assert.equal(b.from, null);
  assert.ok(b.warnings.some((w) => w.code === 'move_row_incomplete'));
});

// ───────────── #50 課表節次欄 ─────────────

test('#50 課表：最左欄是合併的「上午／下午」時，仍以星期欄左邊的節次欄讀出每一格', async () => {
  const rows = [
    ['', '節次', '週一', '週二', '週三', '週四', '週五'],
    [{ text: '上午', vMerge: 'restart' }, '第1節|08:00|08:50', '國文|甲老師', '數學|乙老師', '英文|丙老師', '物理|丁老師', '化學|戊老師'],
    [{ text: '', vMerge: 'continue' }, '第2節|09:00|09:50', '國文|甲老師', '數學|乙老師', '英文|丙老師', '物理|丁老師', '化學|戊老師'],
    [{ text: '下午', vMerge: 'restart' }, '第5節|13:00|13:50', '體育|己老師', '', '', '', ''],
  ];
  const r = await parseTimetableDocx(docx(p('一一五學年度第一學期領域課程表　高一甲班') + tbl(rows)));
  const c = r.classes[0];
  assert.equal(c.stats.cells, 11);
  assert.deepEqual(c.version.cells[1]['1'], { subject: '國文', teacher: '甲老師' });
  assert.deepEqual(c.version.cells[1]['5'], { subject: '體育', teacher: '己老師' });
  assert.deepEqual(c.periodTimes['2'], { start: '09:00', end: '09:50' });
  assert.ok(!r.warnings.some((w) => w.severity === 'error'));
});

test('#50 課表：找到星期標頭卻一格都讀不到 → 錯誤，不是只有提示', async () => {
  const rows = [['', '週一', '週二', '週三'], ['甲', '國文|甲老師', '數學|乙老師', '英文|丙老師']];
  const r = await parseTimetableDocx(docx(p('一一五學年度第一學期領域課程表　高一甲班') + tbl(rows)));
  assert.equal(r.classes[0].stats.cells, 0);
  assert.ok(r.warnings.some((w) => w.code === 'timetable_no_cells' && w.severity === 'error'));
});

// ───────────── #51 課表學年度與備註日期 ─────────────

const ttBody = () => table([
  ['節次', '週一', '週二', '週三', '週四', '週五'],
  ['第1節|08:00|08:50', '國文|甲老師', '數學|乙老師', '英文|丙老師', '物理|丁老師', '化學|戊老師'],
]);

test('#51 課表：標題前緊接校名時仍讀得到學年度，備註「自11/23」的生效日不會遺失', () => {
  for (const title of ['一一五學年度第一學期領域課程表　高一甲班', '虛構高中一一五學年度第一學期領域課程表　高一甲班', '第二虛構高中115學年度第一學期領域課程表 高一甲班']) {
    const r = parseTimetableBlocks([{ type: 'p', text: title }, ttBody(), { type: 'p', text: '※自11/23開始調課至期末' }]);
    assert.equal(r.academicYear, 115, title);
    assert.equal(r.classes[0].version.startDate, '2026-11-23', title);
    assert.equal(r.classes[0].version.startsFromRemark, true);
  }
});

test('#51 課表備註：民國年「自115/11/23起」、學年度未知時依學期推年份、有日期卻解不出來時報錯', () => {
  const r = parseTimetableBlocks([{ type: 'p', text: '一一五學年度第一學期領域課程表 高一甲班' }, ttBody(), { type: 'p', text: '※自115/11/23起調課至期末' }]);
  assert.equal(r.classes[0].version.startDate, '2026-11-23');
  assert.deepEqual(parseVersionRemark('自115/12/21起至1/8', { academicYear: null }), { startDate: '2026-12-21', endDate: '2027-01-08', toSemesterEnd: false, text: '自115/12/21起至1/8' });
  // 標題沒有學年度：用學期起訖推（1 月 → 隔年）
  const r2 = parseTimetableBlocks([{ type: 'p', text: '領域課程表 高一甲班' }, ttBody(), { type: 'p', text: '※自1/4開始調課至期末' }], { semester: SEM });
  assert.equal(r2.classes[0].version.startDate, '2027-01-04');
  // 日期不存在 → 錯誤，不默默當成從開學日生效
  const r3 = parseTimetableBlocks([{ type: 'p', text: '一一五學年度第一學期領域課程表 高一甲班' }, ttBody(), { type: 'p', text: '※自11/31開始調課至期末' }], { semester: SEM });
  assert.ok(r3.warnings.some((w) => w.code === 'timetable_remark_bad_date' && w.severity === 'error'));
  assert.equal(r3.classes[0].version.startsFromRemark, false);
  // 有日期但看不出生效期間 → 錯誤
  const r4 = parseTimetableBlocks([{ type: 'p', text: '一一五學年度第一學期領域課程表 高一甲班' }, ttBody(), { type: 'p', text: '※11/23調課' }], { semester: SEM });
  assert.ok(r4.warnings.some((w) => w.code === 'timetable_remark_bad_date'));
});

// ───────────── #52 行事曆跨日有時間的活動 ─────────────

test('#52 行事曆：跨日、有時間的活動逐日標記（第一天到當天結束、中間全天、最後一天到結束時間），不再判為高信心略過', () => {
  const ev = { uid: 't', summary: '高二校外教學', allDay: false, startDate: '2026-10-14', endDate: '2026-10-16', startTime: '13:00', endTime: '12:00' };
  const c = classifyEvent(ev);
  assert.notEqual(c.decision, 'ignore');
  assert.equal(c.decision, 'activity');
  assert.deepEqual(c.dayPeriods.map((d) => [d.date, d.full ? 'full' : d.periods]), [['2026-10-14', [5, 6, 7]], ['2026-10-15', 'full'], ['2026-10-16', [1, 2, 3, 4]]]);

  const ics = ['BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'UID:s', 'SUMMARY:開學日', 'DTSTART;VALUE=DATE:20260831', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:e', 'SUMMARY:休業式', 'DTSTART;VALUE=DATE:20270120', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:trip', 'SUMMARY:高二校外教學', 'DTSTART;TZID=Asia/Taipei:20261014T080000', 'DTEND;TZID=Asia/Taipei:20261016T120000', 'END:VEVENT',
    'END:VCALENDAR', ''].join('\r\n');
  const cal = importCalendar(ics, { referenceDate: '2026-10-01' });
  const day = cal.dayMarks.filter((m) => m.label === '高二校外教學').map((m) => [m.date, m.endDate ?? null]);
  const per = cal.periodMarks.filter((m) => m.label === '高二校外教學').map((m) => [m.date, m.periods]);
  // 08:00 開始 → 第一天也是全天；中間全天；最後一天第1～4節
  assert.deepEqual(day, [['2026-10-14', null], ['2026-10-15', null]]);
  assert.deepEqual(per, [['2026-10-16', [1, 2, 3, 4]]]);
  assert.ok(cal.reviewItems.some((i) => i.event.summary === '高二校外教學'));
});

// ───────────── #53 ICS 重複事件展開 ─────────────

const vcal = (...evs) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...evs.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR', ''].join('\r\n');

test('#53 RRULE：MONTHLY 序數 BYDAY（1WE、-1FR）、YEARLY（含 BYMONTH／BYMONTHDAY）', () => {
  let r = parseIcs(vcal(['UID:m1', 'SUMMARY:每月第一個週三', 'DTSTART;TZID=Asia/Taipei:20260902T100000', 'DTEND;TZID=Asia/Taipei:20260902T110000', 'RRULE:FREQ=MONTHLY;BYDAY=1WE;COUNT=4']));
  assert.deepEqual(r.events.map((e) => e.startDate), ['2026-09-02', '2026-10-07', '2026-11-04', '2026-12-02']);
  assert.equal(r.warnings.length, 0);
  r = parseIcs(vcal(['UID:m2', 'SUMMARY:每月最後一個週五', 'DTSTART;VALUE=DATE:20260925', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR;UNTIL=20261231']));
  assert.deepEqual(r.events.map((e) => e.startDate), ['2026-09-25', '2026-10-30', '2026-11-27', '2026-12-25']);
  r = parseIcs(vcal(['UID:y1', 'SUMMARY:國慶日', 'DTSTART;VALUE=DATE:20241010', 'DTEND;VALUE=DATE:20241011', 'RRULE:FREQ=YEARLY']), { referenceDate: '2026-10-01' });
  assert.ok(r.events.some((e) => e.startDate === '2026-10-10'), 'YEARLY 要展開到今年');
  assert.deepEqual(r.events.map((e) => e.startDate).slice(0, 3), ['2024-10-10', '2025-10-10', '2026-10-10']);
  r = parseIcs(vcal(['UID:y2', 'SUMMARY:x', 'DTSTART;VALUE=DATE:20260301', 'RRULE:FREQ=YEARLY;BYMONTH=3,9;BYMONTHDAY=1;COUNT=4']));
  assert.deepEqual(r.events.map((e) => e.startDate), ['2026-03-01', '2026-09-01', '2027-03-01', '2027-09-01']);
});

test('#53 RRULE：沒有結束日的規則展開到學期結束（不是固定 800 天）', () => {
  const ev = ['UID:w1', 'SUMMARY:週會(第7節)', 'DTSTART;TZID=Asia/Taipei:20230904T144500', 'DTEND;TZID=Asia/Taipei:20230904T153500', 'RRULE:FREQ=WEEKLY;BYDAY=MO'];
  const r = parseIcs(vcal(ev), { semester: { startDate: '2026-08-31', endDate: '2027-01-20' }, referenceDate: '2026-09-01' });
  const inTerm = r.events.filter((e) => e.startDate >= '2026-08-31' && e.startDate <= '2027-01-20');
  assert.equal(inTerm.length, 21);
  assert.equal(inTerm.at(-1).startDate, '2027-01-18');
});

test('#53 RRULE：BYDAY 依 DTSTART 原時區判斷（UTC 週一 17:00 ＝ 台灣週二 01:00）', () => {
  const r = parseIcs(vcal(['UID:u1', 'SUMMARY:x', 'DTSTART:20261012T170000Z', 'DTEND:20261012T180000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO;COUNT=3']));
  assert.deepEqual(r.events.map((e) => `${e.startDate} ${e.startTime}`), ['2026-10-13 01:00', '2026-10-20 01:00', '2026-10-27 01:00']);
  // UNTIL 也用 UTC 比較：UNTIL 在第二次之前一秒 → 只有一次
  const r2 = parseIcs(vcal(['UID:u2', 'SUMMARY:x', 'DTSTART:20261012T170000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261019T165959Z']));
  assert.deepEqual(r2.events.map((e) => e.startDate), ['2026-10-13']);
});

test('#53 RRULE：不支援的部分一律列警告', () => {
  const r = parseIcs(vcal(['UID:p1', 'SUMMARY:x', 'DTSTART;VALUE=DATE:20260901', 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3']));
  assert.ok(r.warnings.some((w) => w.code === 'ics_rrule_partial' && /BYSETPOS/.test(w.message)));
  const r2 = parseIcs(vcal(['UID:p2', 'SUMMARY:x', 'DTSTART;VALUE=DATE:20260901', 'RRULE:FREQ=HOURLY;COUNT=3']));
  assert.ok(r2.warnings.some((w) => w.code === 'ics_rrule_unsupported'));
  assert.equal(r2.events.length, 1);
});

// ───────────── #54 行事曆標題判讀 ─────────────

test('#54 行事曆：國字節次（第七節、第六、七節、五到九節）讀得到，不再當整天停課；年級「高一」不受影響', () => {
  assert.deepEqual(periodsFromTitle('高三第七節停課'), [7]);
  assert.deepEqual(periodsFromTitle('第六、七節停課'), [6, 7]);
  assert.deepEqual(periodsFromTitle('高一、高二第五至七節停課'), [5, 6, 7]);
  assert.deepEqual(periodsFromTitle('五到九節停課'), [5, 6, 7, 8, 9]);
  assert.deepEqual(periodsFromTitle('高一二第三節'), [3]);
  const c = classifyEvent({ uid: 'x', summary: '高三第七節停課', allDay: true, startDate: '2026-10-14', endDate: '2026-10-14' });
  assert.deepEqual([c.decision, c.confidence, c.periods], ['activity', 'high', [7]]);
});

test('#54 行事曆：班名比對後面緊接數字不算（「高一10」不配到「高一1班」），同位置取較長的班名', () => {
  assert.deepEqual(classesOf('戶外教學-高一10', ['高一1班', '高一10班']), ['高一10班']);
  assert.deepEqual(classesOf('戶外教學-高一1', ['高一1班', '高一10班']), ['高一1班']);
  assert.deepEqual(classesOf('高一甲乙戶外教學', ['高一甲班', '高一甲乙班']), ['高一甲乙班']);
  assert.deepEqual(classesOf('高一甲、高一甲乙戶外教學', ['高一甲班', '高一甲乙班']), ['高一甲班', '高一甲乙班']);
});

test('#54 行事曆：沒有 UID 的事件來源代碼不再互撞', () => {
  const ics = vcal(
    ['SUMMARY:開學日', 'DTSTART;VALUE=DATE:20260831'],
    ['SUMMARY:休業式', 'DTSTART;VALUE=DATE:20270120'],
    ['SUMMARY:高一戶外教學', 'DTSTART;VALUE=DATE:20261014'],
    ['SUMMARY:高三全天活動', 'DTSTART;VALUE=DATE:20261014'],
  );
  const c = importCalendar(ics, { referenceDate: '2026-10-01' });
  const srcs = c.dayMarks.map((m) => m.source);
  assert.equal(srcs.length, 2);
  assert.notEqual(srcs[0], srcs[1]);
  assert.ok(srcs.every((x) => /^ics:h[0-9a-f]{8}:2026-10-14$/.test(x)));
  // 預覽項目帶同一個代碼（畫面勾選採用用這個）
  assert.deepEqual(c.reviewItems.map((i) => i.source).sort(), [...srcs].sort());
  // 只採用其中一個：另一個不會跟著套用
  const marks = marksForClass(c, { className: '高一甲班', grade: 1, acceptedSources: [c.reviewItems.find((i) => i.event.summary === '高三全天活動').source] });
  assert.equal(marks.dayMarks.length, 0);
  assert.equal(sourceIdOf({ uid: 'abc', startDate: '2026-10-14' }), 'ics:abc:2026-10-14');
});

// ───────────── #55 課表改回舊版 ─────────────

test('#55 assembleVersions：X → Y（10/1 起）→ 改回 X（12/1 起）三段都保留；相鄰同內容仍合併、重複匯入仍去重', () => {
  const X = { 1: { 1: { subject: '國文' } } };
  const Y = { 1: { 1: { subject: '數學' } } };
  const sem = { startDate: '2026-09-01', endDate: '2027-01-20' };
  let r = assembleVersions([{ id: 'a', cells: X, startDate: null }, { id: 'b', cells: Y, startDate: '2026-10-01' }, { id: 'c', cells: X, startDate: '2026-12-01' }], sem);
  assert.deepEqual(r.versions.map((v) => [v.id, v.startDate, v.endDate]), [['a', '2026-09-01', '2026-09-30'], ['b', '2026-10-01', '2026-11-30'], ['c', '2026-12-01', '2027-01-20']]);
  // 再匯入一次「改回 X」與原本沒日期的 X → 不增加
  r = assembleVersions([...r.versions, { id: 'c2', cells: X, startDate: '2026-12-01' }, { id: 'a2', cells: X, startDate: null }], sem);
  assert.deepEqual(r.versions.map((v) => v.id), ['a', 'b', 'c']);
  // 相鄰同內容（X 沒日期、X 11/1 起、中間沒有別的版本）→ 合併成一份
  r = assembleVersions([{ id: 'a', cells: X, startDate: null }, { id: 'd', cells: X, startDate: '2026-11-01' }], sem);
  assert.deepEqual(r.versions.map((v) => [v.id, v.startDate, v.endDate]), [['a', '2026-09-01', '2027-01-20']]);
});

// ───────────── #56 Word 文字方塊讀兩次 ─────────────

test('#56 docx：文字方塊（mc:Choice＋mc:Fallback）只讀一次；標題旁的「導師：○」不會變成「○導師：○」', async () => {
  const grid = { 1: { 1: '數學|甲老師' } };
  const buf = docx(pWith(['一一五學年度第一學期領域課程表　高一甲班', textBox('導師：王小明')]) + timetableTable(grid));
  const blocks = await readDocx(buf);
  assert.equal(blocks[0].text, '一一五學年度第一學期領域課程表　高一甲班導師：王小明');
  const r = await parseTimetableDocx(buf);
  assert.equal(r.classes[0].homeroomTeacher, '王小明');
  // 儲存格裡的文字方塊
  const cellBuf = docx(tbl([[{ text: '' }]]).replace('<w:p><w:r><w:t xml:space="preserve"></w:t></w:r></w:p>', pWith(['國文', textBox('甲老師')])));
  const [t] = await readDocx(cellBuf);
  assert.deepEqual(t.rows[0][0].paragraphs, ['國文甲老師']);
});
