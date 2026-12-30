// 匯入解析層測試。全部使用程式合成的虛構樣本（班級、教師、事件皆為虛構）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { docx, p, timetableTable, movesTable, makeZip } from './helpers/docx-builder.js';
import {
  parseTimetableDocx, assembleVersions, parseMovesDocx, checkMovesAgainstTimetable, toEngineMoves,
  parseIcs, importCalendar, marksForClass, buildClassInput, openZip, periodsFromTitle, scopeOf, SPECIAL_PERIOD_ROWS,
} from '../src/import/index.js';
import { computeClass, isCredited } from '../src/engine.js';

const SEM = { startDate: '2026-08-31', endDate: '2027-01-20' };
const TITLE = (cls) => p(`一一五學年度第一學期領域課程表　${cls}　導師：王小明`);
const NOTE = p('※線右邊單週上課，線左邊雙週上課。');

test('課後輔導常見標示都是第 8 節，課後營隊仍是第 9 節', () => {
  for (const label of ['課後輔導', '輔導課', '課後(輔)', '課後（輔）', '課輔']) {
    assert.equal(SPECIAL_PERIOD_ROWS.find((row) => row.re.test(label))?.period, '8', label);
  }
  assert.equal(SPECIAL_PERIOD_ROWS.find((row) => row.re.test('課後營隊'))?.period, '9');
  assert.equal(SPECIAL_PERIOD_ROWS.some((row) => row.re.test('課後')), false);
});

function sampleGrid() {
  return {
    1: { 1: '數學|林一中', 2: '國語文|陳二華', 3: '英語文|張三明', 6: '音樂|李四方', 8: '數學(輔)|林一中' },
    2: { 1: '物理|黃五德', 3: '臺灣臺語|周六安|客語|吳七平', 4: '資訊科技|(雙語)|鄭八達|Amy' },
    3: { 1: '英語文|張三明', 2: '數學|林一中', 6: '自治活動|／|社團', 7: '自治活動|／|社團', 8: { split: ['地科(輔)|許|九如', '物理(輔)|黃|五德'] } },
    4: { 1: { text: '化學|何十全|地理|孫百川', diagonal: true }, 5: '國文彈性|陳二華|趙千里' },
    5: { 1: '體育|錢萬里', 7: '自主學習|王小明', 9: '數學課後|林一中' },
  };
}

// ───────────── 底層 ─────────────

test('zip：stored 與 deflate 都能讀', async () => {
  for (const compress of [false, true]) {
    const z = openZip(makeZip({ 'a.txt': '中文內容 abc', 'b/c.xml': '<x/>' }, { compress }));
    assert.deepEqual(z.names.sort(), ['a.txt', 'b/c.xml']);
    assert.equal(await z.readText('a.txt'), '中文內容 abc');
    assert.equal(await z.readText('nope'), null);
  }
});

test('docx：不是 zip 時給清楚的錯誤', async () => {
  await assert.rejects(() => parseTimetableDocx(new TextEncoder().encode('hello')), /不是有效的 docx/);
  await assert.rejects(() => parseTimetableDocx(makeZip({ 'x.txt': 'x' })), /缺少 word\/document\.xml/);
});

// ───────────── 課表 ─────────────

test('課表：標題、學年度、各節與時間、課後輔導＝第8節、課後營隊＝第9節', async () => {
  const r = await parseTimetableDocx(docx(TITLE('高一甲班') + timetableTable(sampleGrid()) + NOTE), { semester: SEM });
  assert.equal(r.academicYear, 115);
  assert.equal(r.term, 1);
  assert.equal(r.classes.length, 1);
  const c = r.classes[0];
  assert.equal(c.className, '高一甲班');
  assert.equal(c.grade, 1);
  assert.equal(c.homeroomTeacher, '王小明');
  assert.deepEqual(c.version.cells[1][1], { subject: '數學', teacher: '林一中' });
  assert.deepEqual(c.version.cells[3][2], { subject: '數學', teacher: '林一中' }); // 週三占兩格仍對到週三
  assert.deepEqual(c.version.cells[1][8], { subject: '數學(輔)', teacher: '林一中' });
  assert.deepEqual(c.version.cells[5][9], { subject: '數學課後', teacher: '林一中' });
  assert.deepEqual(c.periodTimes[1], { start: '08:00', end: '08:50' });
  assert.equal(c.version.startDate, SEM.startDate);
  assert.equal(c.version.endDate, SEM.endDate);
});

test('課表：(雙語) 接回科目名、多位教師、拆成單字的姓名接回', async () => {
  const r = await parseTimetableDocx(docx(TITLE('高一甲班') + timetableTable(sampleGrid())));
  const c = r.classes[0].version.cells;
  assert.deepEqual(c[2][4], { subject: '資訊科技(雙語)', teacher: '鄭八達、Amy' });
  assert.deepEqual(c[4][5], { subject: '國文彈性', teacher: '陳二華、趙千里' });
  // 週三課後輔導左右分兩格 → 左雙週、右單週
  assert.deepEqual(c[3][8], { even: { subject: '地科(輔)', teacher: '許九如' }, odd: { subject: '物理(輔)', teacher: '黃五德' } });
});

test('課表：一節左右分兩格 → 左雙週、右單週；一半空白 → 該週沒課並標黃', async () => {
  const g = sampleGrid();
  g[3][2] = { split: ['音樂|錢三', '美術|孫四'] };
  g[3][4] = { split: ['', '生活科技|李五'] };
  const r = await parseTimetableDocx(docx(TITLE('高一甲班') + timetableTable(g)));
  const c = r.classes[0].version.cells;
  assert.deepEqual(c[3][2], { even: { subject: '音樂', teacher: '錢三' }, odd: { subject: '美術', teacher: '孫四' } });
  assert.ok(!r.warnings.some((w) => w.weekday === 3 && w.period === '2'), '兩半都有課不需確認');
  assert.deepEqual(c[3][4], { even: null, odd: { subject: '生活科技', teacher: '李五' } });
  assert.ok(r.warnings.some((w) => w.code === 'cell_parity' && w.severity === 'warning' && w.weekday === 3 && w.period === '4'));
});

test('課表：同格兩科無斜線 → 預設分組並標黃；pairMode=parity → 單雙週', async () => {
  const d = docx(TITLE('高一甲班') + timetableTable(sampleGrid()));
  const r = await parseTimetableDocx(d);
  const cell = r.classes[0].version.cells[2][3];
  assert.equal(cell.subject, '臺灣臺語／客語');
  assert.deepEqual(cell.group.map((g) => g.subject), ['臺灣臺語', '客語']);
  assert.ok(r.warnings.some((w) => w.code === 'cell_group' && w.severity === 'warning' && w.weekday === 2 && w.period === '3'));
  const r2 = await parseTimetableDocx(d, { pairMode: 'parity' });
  assert.deepEqual(r2.classes[0].version.cells[2][3], { even: { subject: '臺灣臺語', teacher: '周六安' }, odd: { subject: '客語', teacher: '吳七平' } });
});

test('課表：有斜線 → 單雙週（線左＝雙週、線右＝單週）；「／」分隔亦同', async () => {
  const r = await parseTimetableDocx(docx(TITLE('高一甲班') + timetableTable(sampleGrid())));
  const c = r.classes[0].version.cells;
  assert.deepEqual(c[4][1], { even: { subject: '化學', teacher: '何十全' }, odd: { subject: '地理', teacher: '孫百川' } });
  assert.deepEqual(c[3][6], { even: { subject: '自治活動', teacher: '' }, odd: { subject: '社團', teacher: '' } });
  // 有斜線的單雙週不需人工確認
  assert.ok(!r.warnings.some((w) => w.weekday === 4 && w.period === '1'));
});

test('課表：備註「自11/23開始調課至期末」→ 版本生效日，並提示需要調整前的課表', async () => {
  const body = TITLE('高一甲班') + timetableTable(sampleGrid()) + NOTE + p('※自11/23開始調課至期末。')
    + TITLE('高一乙班') + timetableTable(sampleGrid()) + NOTE + p('※9/7調課至期末')
    + TITLE('高一丙班') + timetableTable(sampleGrid()) + p('※調課');
  const r = await parseTimetableDocx(docx(body), { semester: SEM });
  const [a, b, c] = r.classes;
  assert.equal(a.version.startDate, '2026-11-23');
  assert.equal(a.version.endDate, SEM.endDate);
  assert.equal(b.version.startDate, '2026-09-07');
  assert.equal(c.version.startDate, SEM.startDate);
  assert.ok(r.warnings.some((w) => w.className === '高一甲班' && w.code === 'timetable_version_from_remark' && /2026-08-31～2026-11-22/.test(w.message)));
  assert.ok(r.warnings.some((w) => w.className === '高一丙班' && w.code === 'timetable_remark_no_date'));
});

test('課表：國中部班級略過', async () => {
  const body = p('一一五學年度第一學期領域課程表　初一甲班　導師：王小明') + timetableTable(sampleGrid()) + TITLE('高二甲班') + timetableTable(sampleGrid());
  const r = await parseTimetableDocx(docx(body, { compress: false }));
  assert.deepEqual(r.classes.map((c) => c.className), ['高二甲班']);
  assert.equal(r.skipped[0].reason, '非高中部班級');
});

test('課表：多版本組合，前一版結束日＝下一版開始前一天；缺第一段時報錯', () => {
  const { versions, warnings } = assembleVersions([
    { id: 'b', startDate: '2026-11-23', endsAtSemesterEnd: true, cells: { 1: { 1: { subject: '英語文' } } } },
    { id: 'a', startDate: null, cells: { 1: { 1: { subject: '數學' } } } },
  ], SEM);
  assert.deepEqual(versions.map((v) => [v.id, v.startDate, v.endDate]), [['a', '2026-08-31', '2026-11-22'], ['b', '2026-11-23', '2027-01-20']]);
  assert.equal(warnings.length, 0);
  const only = assembleVersions([{ id: 'b', startDate: '2026-11-23', cells: {} }], SEM);
  assert.equal(only.warnings[0].code, 'version_gap_start');
});

// ───────────── 調課單 ─────────────

function movesDoc() {
  return docx(
    movesTable({
      className: '高一甲', sheetNo: 1, range: [115, 9, 2, 9, 3], issued: [8, 28],
      rows: [
        ['數', [9, 2, 3, 2], [9, 3, 4, 3]],        // 數學 週三第2節 → 週四第3節
        ['英', [9, 3, 4, 3], [9, 2, 3, 2]],        // 換回（兩節互換）
        ['國', [9, 2, 2, 1], [9, 2, 3, 1]],        // 星期寫錯（9/2 是週三）
        ['音', [9, 7, 1, 6], [9, 8, 2, 5], '取消調課'],
      ],
    })
    + movesTable({ className: '高一甲', sheetNo: 2, range: [115, 12, 28, 1, 4], rows: [['體', [1, 4, 1, 1], [12, 28, 1, 6]]] })
    + movesTable({ className: '初二甲', range: [115, 9, 2, 9, 3], rows: [['數', [9, 2, 3, 2], [9, 3, 4, 3]]] }),
  );
}

test('調課單：班級、張次、期間、發單日、日期補年份、取消、星期檢查；國中部略過', async () => {
  const r = await parseMovesDocx(movesDoc());
  assert.equal(r.sheets.length, 2);
  assert.equal(r.skipped[0].reason, '國中部班級');
  const [s1, s2] = r.sheets;
  assert.equal(s1.className, '高一甲班');
  assert.equal(s1.sheetNo, 1);
  assert.deepEqual([s1.range.startDate, s1.range.endDate], ['2026-09-02', '2026-09-03']);
  assert.equal(s1.issuedDate, '2026-08-28');
  assert.equal(s1.moves.length, 4);
  assert.deepEqual(s1.moves[0].from, { date: '2026-09-02', weekday: 3, period: '2' });
  assert.deepEqual(s1.moves[0].to, { date: '2026-09-03', weekday: 4, period: '3' });
  assert.equal(s1.moves[0].subject, '數');
  assert.ok(s1.moves[2].warnings.some((w) => w.code === 'move_weekday_mismatch' && w.severity === 'warning'));
  assert.equal(s1.moves[3].cancelled, true);
  // 跨年：12/28 → 1/4
  assert.deepEqual([s2.range.startDate, s2.range.endDate], ['2026-12-28', '2027-01-04']);
  assert.equal(s2.moves[0].from.date, '2027-01-04');
  assert.equal(s2.moves[0].to.date, '2026-12-28');
  assert.notEqual(s1.id, s2.id);
});

async function sampleTimetable() {
  const tt = await parseTimetableDocx(docx(TITLE('高一甲班') + timetableTable({
    1: { 1: '數學|林一中', 6: '音樂|李四方' },
    2: { 1: '國語文|陳二華', 5: '公民與社會|周六安' },
    3: { 1: '英語文|張三明', 2: '數學|林一中' },
    4: { 3: '英語文|張三明', 4: '地理|孫百川' },
    5: { 1: '體育|錢萬里' },
  })), { semester: SEM });
  return tt;
}

test('調課單對照課表：簡稱相符 → 接受；不符 → 標紅不套用；原節次沒課 → 標紅', async () => {
  const tt = await sampleTimetable();
  const byClass = { 高一甲: [tt.classes[0].version] };
  const mv = await parseMovesDocx(docx(movesTable({
    className: '高一甲', range: [115, 9, 2, 9, 4],
    rows: [
      ['數', [9, 2, 3, 2], [9, 3, 4, 3]],
      ['英', [9, 3, 4, 3], [9, 2, 3, 2]],
      ['公', [9, 3, 4, 4], [9, 4, 5, 2]],  // 9/3 第4節是地理 → 不符
      ['國', [9, 4, 5, 3], [9, 2, 3, 5]],  // 9/4 第3節沒課
    ],
  })));
  const chk = checkMovesAgainstTimetable(mv, byClass, SEM);
  // 有問題的列讓整張暫緩：前兩列對得上也先不套用
  assert.deepEqual(chk.results.map((r) => r.status), ['mismatch', 'mismatch', 'mismatch', 'from_empty']);
  assert.deepEqual(chk.results.map((r) => !!r.hold), [true, true, false, false]);
  assert.match(chk.results[0].message, /整張待確認/);
  assert.equal(chk.results[0].timetableSubject, '數學');
  assert.equal(chk.results[2].severity, 'error');
  assert.equal(chk.results[0].targetWarning, undefined); // 互換：改訂節次被另一筆移出
  const em = toEngineMoves(mv, chk);
  assert.equal(em.length, 0);
  const em2 = toEngineMoves(mv, chk, { confirmedIds: chk.results.slice(0, 3).map((r) => r.moveId) });
  assert.equal(em2.length, 3);
});

test('調課單對照課表：改訂節次原本有課又沒被調走 → 黃色提示', async () => {
  const tt = await sampleTimetable();
  const mv = await parseMovesDocx(docx(movesTable({ className: '高一甲', range: [115, 9, 2, 9, 2], rows: [['數', [9, 2, 3, 2], [9, 2, 3, 1]]] })));
  const chk = checkMovesAgainstTimetable(mv, { 高一甲: [tt.classes[0].version] }, SEM);
  // 只調過去、沒有調回來：另外列待確認（單據各列要接得回起點）
  assert.deepEqual([chk.results[0].status, chk.results[0].hold], ['mismatch', true]);
  assert.match(chk.results[0].targetWarning, /英語文/);
});

test('調課單對照課表：正課與課後輔導互調 → 黃色提示；(輔) 科目預設無學分', async () => {
  const tt = await sampleTimetable();
  const v = tt.classes[0].version;
  v.cells[3][8] = { subject: '歷史(輔)', teacher: '何十全' };
  const mv = await parseMovesDocx(docx(movesTable({ className: '高一甲', range: [115, 9, 2, 9, 4], rows: [['歷', [9, 2, 3, 8], [9, 4, 5, 1]], ['體', [9, 4, 5, 1], [9, 2, 3, 8]]] })));
  const chk = checkMovesAgainstTimetable(mv, { 高一甲: [v] }, SEM);
  assert.deepEqual(chk.results.map((r) => r.status), ['ok', 'ok']);
  assert.ok(chk.results.every((r) => r.crossWarning && r.severity === 'warning'));
  assert.equal(chk.stats.crossWarnings, 2);
  assert.equal(isCredited('歷史(輔)'), false);
  assert.equal(isCredited('數學課後'), false);
  assert.equal(isCredited('歷史'), true);
});

// ───────────── ICS ─────────────

const ICS = [
  'BEGIN:VCALENDAR', 'X-WR-CALNAME:虛構高中行事曆',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260831', 'DTEND;VALUE=DATE:20260901', 'SUMMARY:開學日', 'UID:a1', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:20260830T232500Z', 'DTEND:20260830T235500Z', 'SUMMARY:全校大掃除(第0節)', 'UID:a2', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261006', 'DTEND;VALUE=DATE:20261009', 'SUMMARY:高、初中期中考1', 'UID:a3', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261009', 'DTEND;VALUE=DATE:20261010', 'SUMMARY:國慶日補假', 'UID:a4', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;TZID=Asia/Taipei:20261021T135000', 'DTEND;TZID=Asia/Taipei:20261021T153500', 'SUMMARY:學群說明會(第6、7節\\, 視聽', ' 教室)', 'UID:a5', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:20260902T064500Z', 'DTEND:20260902T073000Z', 'RRULE:FREQ=WEEKLY;COUNT=3;BYDAY=WE', 'EXDATE:20260909T064500Z', 'SUMMARY:班會(第7節)', 'UID:a6', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270120', 'DTEND;VALUE=DATE:20270121', 'SUMMARY:休業式', 'UID:a7', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260902', 'DTEND;VALUE=DATE:20260904', 'SUMMARY:高三學測模擬考', 'UID:a8', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260908', 'DTEND;VALUE=DATE:20260909', 'SUMMARY:初三模擬考', 'UID:a9', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261013', 'DTEND;VALUE=DATE:20261014', 'SUMMARY:戶外教學-高一甲', 'UID:a10', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:20261224T045500Z', 'DTEND:20261224T093000Z', 'SUMMARY:下午第5到9節停課', 'UID:a11', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:20261224T055000Z', 'DTEND:20261224T093000Z', 'SUMMARY:校慶園遊會(第6~9節)', 'UID:a12', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART:20260915T010000Z', 'DTEND:20260915T015000Z', 'SUMMARY:課程委員會議(第2節)', 'UID:a13', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261121', 'DTEND;VALUE=DATE:20261122', 'SUMMARY:高三留校自習', 'UID:a14', 'END:VEVENT',
  'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261124', 'DTEND;VALUE=DATE:20261125', 'SUMMARY:高一二期中考2', 'UID:a15', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

test('ICS：全日 DTEND 不含、UTC+8 跨日、TZID 本地時間、折行與跳脫、RRULE＋EXDATE', () => {
  const { calendarName, events } = parseIcs(ICS);
  assert.equal(calendarName, '虛構高中行事曆');
  const by = (uid) => events.filter((e) => e.uid === uid);
  assert.deepEqual([by('a1')[0].startDate, by('a1')[0].endDate, by('a1')[0].allDay], ['2026-08-31', '2026-08-31', true]);
  assert.deepEqual([by('a3')[0].startDate, by('a3')[0].endDate], ['2026-10-06', '2026-10-08']);
  assert.deepEqual([by('a2')[0].startDate, by('a2')[0].startTime, by('a2')[0].endTime], ['2026-08-31', '07:25', '07:55']);
  assert.deepEqual([by('a5')[0].startTime, by('a5')[0].summary], ['13:50', '學群說明會(第6、7節, 視聽教室)']);
  assert.deepEqual(by('a6').map((e) => e.startDate), ['2026-09-02', '2026-09-16']);
});

test('行事曆判讀：節次抽取與年級範圍', () => {
  assert.deepEqual(periodsFromTitle('校慶園遊會(第6~9節)'), [6, 7, 8, 9]);
  assert.deepEqual(periodsFromTitle('學生會政策發表會(第6、 7節)'), [6, 7]);
  assert.deepEqual(periodsFromTitle('中作比賽(第6.7節)'), [6, 7]);
  assert.deepEqual(periodsFromTitle('下午課程5到9節停課'), [5, 6, 7, 8, 9]);
  assert.deepEqual([...scopeOf('高一二、初中期中考2').grades], [1, 2]);
  assert.equal(scopeOf('高、初中期中考1').grades, null);
  assert.deepEqual([...scopeOf('高初三留校自習').grades], [3]);
  assert.equal(scopeOf('初三模擬考').high, false);
});

test('行事曆判讀：各類事件', () => {
  const cal = importCalendar(ICS, { referenceDate: '2026-12-01' });
  const d = (uid) => cal.items.find((i) => i.event.uid === uid);
  assert.deepEqual([cal.semester.startDate, cal.semester.endDate, cal.semester.label], ['2026-08-31', '2027-01-20', '115上']);
  assert.equal(d('a2').decision, 'ignore');
  assert.deepEqual([d('a3').decision, d('a3').confidence, d('a3').grades], ['exam', 'high', null]);
  assert.deepEqual([d('a4').decision, d('a4').confidence], ['holiday', 'high']);
  assert.deepEqual([d('a5').decision, d('a5').confidence, d('a5').periods], ['activity', 'low', [6, 7]]);
  assert.equal(d('a6').decision, 'ignore');
  assert.deepEqual([d('a8').decision, d('a8').grades], ['mock', [3]]);
  assert.equal(d('a9').decision, 'ignore');
  assert.deepEqual([d('a10').decision, d('a10').classes, d('a10').needsReview], ['activity', ['高一甲班'], true]);
  assert.deepEqual([d('a11').decision, d('a11').confidence, d('a11').periods], ['activity', 'high', [5, 6, 7]]);
  assert.deepEqual([d('a12').decision, d('a12').confidence, d('a12').periods], ['activity', 'low', [6, 7]]);
  assert.equal(d('a13').decision, 'ignore');
  assert.equal(d('a14').decision, 'ignore'); // 週六
  assert.deepEqual(d('a15').grades, [1, 2]);
});

test('行事曆：marksForClass 依年級／班級／是否採用過濾', () => {
  const cal = importCalendar(ICS, { referenceDate: '2026-12-01' });
  const g1 = marksForClass(cal, { className: '高一甲班', grade: 1 });
  const g3 = marksForClass(cal, { className: '高三甲班', grade: 3 });
  const has = (m, label) => [...m.dayMarks, ...m.periodMarks].some((x) => x.label === label);
  assert.ok(has(g1, '高一二期中考2') && !has(g3, '高一二期中考2'));
  assert.ok(has(g3, '高三學測模擬考') && !has(g1, '高三學測模擬考'));
  assert.ok(has(g1, '國慶日補假') && has(g3, '國慶日補假'));
  assert.ok(!has(g1, '戶外教學-高一甲')); // 低信心，未確認不採用
  const src = cal.dayMarks.find((m) => m.label === '戶外教學-高一甲').source;
  assert.ok(has(marksForClass(cal, { className: '高一甲班', grade: 1, acceptedSources: [src] }), '戶外教學-高一甲'));
  assert.ok(!has(marksForClass(cal, { className: '高一乙班', grade: 1, acceptedSources: [src] }), '戶外教學-高一甲'));
  const exam = g1.dayMarks.find((m) => m.label === '高、初中期中考1');
  assert.deepEqual([exam.date, exam.endDate, exam.type], ['2026-10-06', '2026-10-08', 'exam']);
  assert.equal(exam.grades, undefined); // 引擎輸入不帶內部欄位
});

test('行事曆：多學期時依基準日選學期', () => {
  const two = ICS.replace('END:VCALENDAR', [
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270217', 'DTEND;VALUE=DATE:20270218', 'SUMMARY:開學日', 'UID:b1', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20270630', 'DTEND;VALUE=DATE:20270701', 'SUMMARY:休業典禮', 'UID:b2', 'END:VEVENT',
    'END:VCALENDAR'].join('\r\n'));
  assert.equal(importCalendar(two, { referenceDate: '2026-12-01' }).semester.label, '115上');
  assert.equal(importCalendar(two, { referenceDate: '2027-03-01' }).semester.label, '115下');
  assert.equal(importCalendar(two, { referenceDate: '2027-03-01' }).semesterCandidates.length, 2);
});

// ───────────── 串接計算引擎 ─────────────

test('串接：三種匯入 → buildClassInput → computeClass 節數正確', async () => {
  const sem = { startDate: '2026-08-31', endDate: '2026-09-11' }; // 兩個完整週
  const tt = await parseTimetableDocx(docx(TITLE('高一甲班') + timetableTable({
    1: { 1: '數學|林一中' },
    3: { 2: '數學|林一中' },
    4: { 3: '英語文|張三明' },
  })), { semester: sem });
  const mv = await parseMovesDocx(docx(movesTable({
    className: '高一甲', range: [115, 9, 2, 9, 3],
    rows: [['數', [9, 2, 3, 2], [9, 3, 4, 3]], ['英', [9, 3, 4, 3], [9, 2, 3, 2]]],
  })), { semester: sem });
  const ics = ['BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260907', 'DTEND;VALUE=DATE:20260908', 'SUMMARY:颱風假', 'UID:t1', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260910', 'DTEND;VALUE=DATE:20260911', 'SUMMARY:高一二期中考', 'UID:t2', 'END:VEVENT',
    'END:VCALENDAR'].join('\r\n');
  const cal = importCalendar(ics, { semester: sem });
  assert.equal(cal.items.find((i) => i.event.uid === 't1').decision, 'typhoon');
  const { input, moveChecks } = buildClassInput({ timetables: [tt], moves: [mv], calendar: cal, className: '高一甲班' });
  assert.equal(moveChecks.filter((r) => r.status === 'ok').length, 2);
  assert.equal(input.moves.length, 2);
  const res = computeClass({
    ...input,
    modeRules: { broad: ['holiday', 'typhoon', 'exam', 'opening'] },
    students: [{ id: 's1', seat: 1, name: '虛構學生' }],
    absences: [{ id: 'x1', studentId: 's1', date: '2026-09-03', period: 3, type: '曠課' }],
  });
  const math = res.subjects.find((s) => s.subject === '數學');
  // 數學 2 學分 × 2 週＝照學分 4；到校都算扣 9/7 颱風假 1 節＝3；開學典禮也勾起來再扣 8/31 第1節 1 節＝2。
  // 9/10 期中考（英語文那天，數學已調到 9/3）不影響數學。休業式 9/11（五）沒有數學、英語文
  assert.deepEqual(math.totals, { loose: 4, broad: 2 });
  assert.deepEqual(math.deductedByType.broad, { typhoon: 1, opening: 1 });
  const eng = res.subjects.find((s) => s.subject === '英語文');
  assert.deepEqual(eng.totals, { loose: 2, broad: 1 });
  // 9/3 第3節已調成數學 → 這筆曠課記在數學
  const st = res.students[0].subjects.find((s) => s.subject === '數學');
  assert.equal(st.modes.loose.noExclusion.absent, 1);
});

test('課表：新舊兩份課表合併：內容相同只留一份；舊版到新版生效前一天；兩份都沒日期報錯', () => {
  const A = { 1: { 1: { subject: '數學', teacher: '林一中' } } };
  const B = { 1: { 1: { subject: '英語文', teacher: '張三明' } } };
  // 先匯入新版（11/23 起），再匯入舊版（無日期）
  let r = assembleVersions([{ id: 'new', startDate: '2026-11-23', cells: B }, { id: 'old', startDate: null, cells: A }], SEM);
  assert.deepEqual(r.versions.map((v) => [v.id, v.startDate, v.endDate]), [['old', '2026-08-31', '2026-11-22'], ['new', '2026-11-23', '2027-01-20']]);
  // 已有整學期版本，再匯入同內容（重複匯入）→ 不重複
  r = assembleVersions([{ id: 'a', startDate: '2026-08-31', endDate: '2027-01-20', cells: A }, { id: 'b', startDate: null, cells: A }], SEM);
  assert.deepEqual(r.versions.map((v) => [v.id, v.startDate, v.endDate]), [['a', '2026-08-31', '2027-01-20']]);
  // 新舊檔同內容、都從 9/7 起 → 一份，並提示缺開學週
  r = assembleVersions([{ id: 'x', startDate: '2026-09-07', cells: A }, { id: 'y', startDate: '2026-09-07', cells: A }], SEM);
  assert.equal(r.versions.length, 1);
  assert.equal(r.warnings[0].code, 'version_gap_start');
  // 舊檔 9/7 起、新檔 11/23 起
  r = assembleVersions([{ id: 'n', startDate: '2026-11-23', cells: B }, { id: 'o', startDate: '2026-09-07', cells: A }], SEM);
  assert.deepEqual(r.versions.map((v) => [v.id, v.startDate, v.endDate]), [['o', '2026-09-07', '2026-11-22'], ['n', '2026-11-23', '2027-01-20']]);
  // 兩份內容不同都沒日期 → 無法判斷先後
  r = assembleVersions([{ id: 'p', startDate: null, cells: A }, { id: 'q', startDate: null, cells: B }], SEM);
  assert.ok(r.warnings.some((w) => w.code === 'version_order_unknown'));
});

test('行事曆：始業式 → 始業式標記（預設第1～3節，標題寫明節次則依標題），引擎改用行事曆日期', () => {
  const sem = { startDate: '2026-08-31', endDate: '2026-09-11' };
  const ics = ['BEGIN:VCALENDAR',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260901', 'DTEND;VALUE=DATE:20260902', 'SUMMARY:高一二始業式', 'UID:o1', 'END:VEVENT',
    'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20260901', 'DTEND;VALUE=DATE:20260902', 'SUMMARY:高三始業式(第1、2節)', 'UID:o2', 'END:VEVENT',
    'END:VCALENDAR'].join('\r\n');
  const cal = importCalendar(ics, { semester: sem });
  const o1 = cal.items.find((i) => i.event.uid === 'o1');
  assert.equal(o1.decision, 'opening');
  assert.equal(o1.accepted, true);
  assert.deepEqual(o1.periods, [1, 2, 3]);
  assert.deepEqual(cal.items.find((i) => i.event.uid === 'o2').periods, [1, 2]);
  assert.equal(cal.stats.opening, 2);
  const g1 = marksForClass(cal, { className: '高一甲班', grade: 1 });
  assert.deepEqual(g1.periodMarks.map((m) => [m.date, m.kind, m.periods]), [['2026-09-01', 'opening', [1, 2, 3]]]);
  // 引擎：有行事曆的始業式，就不再由開學日 8/31 自動產生
  const res = computeClass({
    semester: sem, ...g1,
    timetableVersions: [{ id: 'v', startDate: sem.startDate, endDate: sem.endDate, cells: { 1: { 1: { subject: '數學' } }, 2: { 2: { subject: '英語文' } } } }],
  });
  assert.deepEqual(res.meta.ceremonies.find((c) => c.type === 'opening'), { type: 'opening', date: '2026-09-01', periods: ['1', '2', '3'], source: 'calendar' });
  assert.deepEqual(res.subjects.find((s) => s.subject === '數學').totals, { loose: 2, broad: 2 });
  assert.deepEqual(res.subjects.find((s) => s.subject === '英語文').totals, { loose: 2, broad: 2 });
});

test('調課單：班級欄寫「班名 2-(1)」兩行時，班名不可把「2-」併進去（否則整張單對不到課表）', async () => {
  const xml = movesTable({ className: '高一甲|2-', sheetNo: 1, rows: [['數', [9, 2, 3, 2], [9, 3, 4, 3]]], range: [115, 9, 2, 9, 3] });
  const r = await parseMovesDocx(docx(xml));
  assert.equal(r.sheets[0].className, '高一甲班');
  assert.equal(r.sheets[0].sheetNo, 1);
});
