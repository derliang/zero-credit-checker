// 缺曠清單列出全部假別、班級名稱旁的導師、固定頁尾（使用者 2026-12-30）。全部虛構資料。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { demoData } from './helpers/demo-fixture.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './helpers/xls-builder.js';
import { compute, classView } from '../app/model.js';
import { readAttendanceFile, applyAttendanceImport } from '../app/attendance.js';
import { allRecords, subjectRecords } from '../app/records.js';
import { homeroomOf, homeroomTag } from '../app/homeroom.js';
import { applyTimetableImport } from '../app/school.js';
import { studentView } from '../app/views/student.js';
import { subjectView } from '../app/views/subject.js';
import { drawerView } from '../app/views/drawer.js';
import { leaveView } from '../app/views/leave.js';
import { dashboardData } from '../app/dashboard.js';
import { appFoot, ISSUES_URL } from '../app/foot.js';
import { freshUi } from '../app/ui.js';
import { VERSION, RELEASE_DATE } from '../src/version.js';
import { officialModeOf } from '../src/constants.js';

const A = { cls: '101', clsName: '高一甲班' };
const row = (cells, extra = {}) => attendanceRow({ ...A, seat: 1, no: '915001', name: '林一帆', date: '2026-09-07', cells, ...extra });
let rev = 0;

/** 匯入一份缺曠檔（先清掉示範資料的手動登記，清單只看檔案裡的） */
function setup(rows, { teacher = null } = {}) {
  const d = demoData();
  const cls = d.classes[0];
  cls.absences = [];
  if (teacher !== null) {
    cls.homeroomTeacher = teacher;
    d.school.classes[cls.classKey].homeroomTeacher = teacher;
  }
  const { imp, analysis } = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, ...rows] }]), '缺曠.xls');
  applyAttendanceImport(d, imp, analysis, { id: `a${++rev}` });
  const result = compute(d, cls, Symbol('rev'));
  const st = result.students.find((s) => s.student.studentNo === '915001');
  return { d, cls, result, st, app: { data: d, rev: 1, ui: freshUi() } };
}
const full = () => setup([row({ 1: '曠', 2: '病', 3: '公', 4: '遲', 5: '事' })]);
const page = (s, ui = {}) => String(studentView({ ...s.app, ui: { ...freshUi(), ...ui } }, classView(s.d, s.cls), s.result, s.st.student.id));

test('缺曠紀錄分頁列出全部假別，寫共幾筆、計入幾筆；不計入的淡色', () => {
  const s = full();
  const out = page(s, { stuTab: 'leave' });
  assert.match(out, /<h2>缺曠紀錄<\/h2>[\s\S]*共 5 筆，其中計入 2 筆。/);
  assert.match(out, /顯示 5／5 筆，其中計入 2 筆/);
  assert.doesNotMatch(out, /name="absMonth"/, '只有一個月就不放月份篩選');
  for (const t of ['曠課', '病假', '公假', '遲到', '事假']) assert.match(out, new RegExp(`<option value="${t}"`), `假別篩選要有${t}`);
  assert.match(out, /<span class="strong" title="第 1 節[^"]*曠課">曠<\/span>/);
  assert.match(out, /<span class="muted" title="第 2 節[^"]*病假">病<\/span>/);
  assert.match(out, /第 2、3、4 節不計入/);
  // 篩到病假：只剩 1 筆、計入 0
  assert.match(page(s, { stuTab: 'leave', absKind: '病假' }), /顯示 1／5 筆，其中計入 0 筆/);
});

test('只列出的紀錄不送進計算：節數、判定、曠課累計和沒有那幾筆時一樣', () => {
  const base = setup([row({ 1: '曠', 5: '事' })]);
  const s = full();
  const slots = (x) => x.st.absences.map((a) => `${a.date}#${a.period} ${a.type} ${a.status}`);
  assert.deepEqual(slots(s), slots(base));
  assert.deepEqual(s.st.subjects, base.st.subjects);
  assert.equal(s.st.absentTotal, base.st.absentTotal);
  assert.equal(s.st.leaveAbsentTotal, base.st.leaveAbsentTotal);
  assert.equal(allRecords(s.st).length, 5);
  assert.equal(s.st.absences.length, 2, '整理清單不能改到計算結果本身');
  const mode = officialModeOf(s.d.settings.officialMode);
  for (const sr of s.st.subjects) {
    const list = subjectRecords(s.st, sr.subject, sr.modes[mode].noExclusion.absenceIds);
    assert.equal(list.filter((a) => a.countsTowardThird).length, sr.modes[mode].noExclusion.numerator, sr.subject);
  }
});

test('科目頁、明細抽屜、總覽的不計入清單也列出病假', () => {
  const s = full();
  const subject = s.st.otherRecords.find((r) => r.typeLabel === '病假').subject;
  const view = classView(s.d, s.cls);
  const sub = String(subjectView(s.app, view, s.result, s.st.student.id, subject));
  assert.match(sub, /本科缺曠紀錄共 \d+ 筆，其中計入 \d+ 筆/);
  assert.match(sub, /class="chip other"[^>]*>[^<]*病假（不計）/);
  const mode = officialModeOf(s.d.settings.officialMode);
  const drawer = String(drawerView({ ...s.app, ui: { ...freshUi(), drawer: { student: s.st.student.id, subject } } }, s.result, { variant: 'noExclusion', mode, seatName: (x) => x.name, actions: () => '' }));
  assert.match(drawer, /<h3>缺曠紀錄<\/h3>\s*<p class="small muted">共 \d+ 筆，其中計入 \d+ 筆/);
  assert.match(drawer, /<td class="num">2<\/td><td class="nw">病假<\/td><td>—<\/td>/);
  const c = dashboardData(s.d, Symbol('rev'), {}).classes.find((x) => x.id === s.cls.id);
  const off = c.students.find((x) => x.student.id === s.st.student.id).excluded;
  assert.deepEqual(off.map((x) => Number(x.period)).sort(), [2, 3, 4]);
});

test('請假與缺曠名單：不計入的假別欄淡色', () => {
  const s = full();
  const out = String(leaveView(s.app, s.cls, s.result, {}));
  assert.match(out, /<td class="num td-type nc [^"]*" data-label="病假">1<\/td>/);
  assert.match(out, /<td class="num td-type " data-label="曠課">1<\/td>/);
});

test('導師：班級設定優先，其次缺曠檔的導師欄；沒有或分不出來就不顯示', () => {
  const teacher = (name) => row({ 1: '曠' }, { teacher: name });
  const set = setup([teacher('林檔案')], { teacher: '王設定' });
  assert.equal(homeroomOf(set.d, set.cls), '王設定');
  const fromFile = setup([teacher('林檔案')], { teacher: '' });
  assert.equal(homeroomOf(fromFile.d, fromFile.cls), '林檔案');
  assert.equal(homeroomTag(fromFile.d, fromFile.cls), '（導師林檔案）');
  // 別班的班名不能借用
  const other = fromFile.d.classes[1];
  other.homeroomTeacher = '';
  fromFile.d.school.classes[other.classKey].homeroomTeacher = '';
  assert.equal(homeroomTag(fromFile.d, other), '');
  const none = setup([teacher('')], { teacher: '' });
  assert.equal(homeroomTag(none.d, none.cls), '');
  const two = setup([teacher('林檔案'), row({ 2: '曠' }, { seat: 2, no: '915002', name: '陳二立', teacher: '趙另一' })], { teacher: '' });
  assert.equal(homeroomTag(two.d, two.cls), '', '同一份檔案寫了兩位就不猜');
});

test('匯入新版課表換導師：班級紀錄跟著換；自己改過的保留', () => {
  const run = (own) => {
    const d = demoData();
    const cls = d.classes[0];
    const sc = d.school.classes[cls.classKey];
    cls.homeroomTeacher = own ?? '王舊任';
    sc.homeroomTeacher = '王舊任';
    const tc = { classKey: cls.classKey, className: cls.name, grade: sc.grade, homeroomTeacher: '趙新任', version: { ...sc.timetableVersions[0] } };
    applyTimetableImport(d, { fileName: '新版.docx', classes: [tc] }, []);
    return homeroomOf(d, d.classes[0]);
  };
  assert.equal(run(), '趙新任');
  assert.equal(run('林自填'), '林自填');
});

test('班級名稱出現的標題都帶導師', () => {
  const s = setup([row({ 1: '曠' })], { teacher: '王大明' });
  const view = classView(s.d, s.cls);
  const subject = s.st.subjects[0].subject;
  assert.match(page(s), /高一甲班（導師王大明）<\/span>/);
  assert.match(String(subjectView(s.app, view, s.result, s.st.student.id, subject)), /高一甲班（導師王大明）<\/span>/);
  assert.match(String(leaveView(s.app, s.cls, s.result, {})), /範圍：高一甲班（導師王大明）/);
});

test('頁尾：版本與版本日期、版權聲明、Issue 連結', () => {
  const out = String(appFoot());
  assert.ok(out.includes(`版本 ${VERSION}（${RELEASE_DATE}）`));
  assert.ok(out.includes('本程式是替聖功女中量身打造的工具。歡迎非商業用途自由使用，不得修改原始碼或作為商業用途。'));
  assert.ok(out.includes(`href="${ISSUES_URL}"`));
  assert.ok(out.includes('請勿附上學生資料'));
  const root = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.equal(JSON.parse(root('package.json')).license, 'SEE LICENSE IN LICENSE');
  assert.match(root('LICENSE'), /不得修改原始碼[\s\S]*不得作為商業用途/);
});
