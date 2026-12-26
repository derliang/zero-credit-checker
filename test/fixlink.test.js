// 前往處理連結與缺曠檢核截止日（虛構資料）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoData } from '../app/demo.js';
import { fixTarget } from '../app/views/fixlink.js';
import { coverageNote, coverageThrough } from '../app/views/movenote.js';

test('前往處理：缺曠錯誤到學生請假紀錄的那個月', () => {
  const t = fixTarget({ code: 'absence_unknown', date: '2026-10-22' }, { studentId: 's1', classId: 'c1' });
  assert.equal(t.href, '#/student/s1?tab=leave&month=2026-10&at=2026-10-22&class=c1');
});

test('前往處理：依代碼分到對應頁面', () => {
  assert.equal(fixTarget({ code: 'errors' }).action, 'show-anomalies');
  assert.equal(fixTarget({ code: 'grade' }, { classId: 'c1' }).href, '#/classes?class=c1');
  assert.equal(fixTarget({ code: 'move_unmatched' }).href, '#/moves');
  assert.equal(fixTarget({ code: 'calendar_missing' }).href, '#/calendar');
  assert.equal(fixTarget({ code: 'mode_rule' }).href, '#/settings');
  assert.equal(fixTarget({ code: 'credits_unknown' }).href, '#/settings?tab=credits');
  assert.equal(fixTarget({ code: 'no_timetable', date: '2026-09-01' }).href, '#/timetable?date=2026-09-01');
  assert.equal(fixTarget({ code: 'attendance' }).href, '#/leave');
  assert.equal(fixTarget({ code: 'something_else' }), null);
});

test('缺曠紀錄到：沒匯入缺曠檔時明講', () => {
  const data = demoData();
  data.attendance = { imports: [] };
  assert.deepEqual(coverageThrough(data, data.classes).map((x) => x.through), data.classes.map(() => ''));
  assert.match(String(coverageNote({ data }, data.classes)), /還沒有匯入缺曠檔/);
  assert.equal(coverageNote({ data }, []), '');
});
