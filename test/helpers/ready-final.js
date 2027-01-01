// 虛構資料：範例資料整理成每一項定案條件都符合（測試共用）
import { demoData } from '../../app/demo.js';
import { movesSignature } from '../../app/model.js';
import { readAttendanceFile } from '../../app/attendance.js';
import { prepareAttendance, applyAttendanceBatch } from '../../app/importbatch.js';
import { BUILTIN_ITEMS } from '../../src/fixed-events.js';
import { currentVerdicts, sourceSignature, updateVerdicts, acknowledgeVerdicts } from '../../app/verdicts.js';
import { buildXls, ATTENDANCE_HEADER, attendanceRow } from './xls-builder.js';

/** 一班、缺曠到最後一天、匯出在期限後、固定行事表不留項目 */
export function readyData() {
  const data = demoData();
  data.classes = [data.classes[0]];
  data.semester.endDate = '2026-12-18';   // 用過去的日期：未來的缺曠算預排，不算涵蓋到
  data.currentClassId = data.classes[0].id;
  data.classes[0].absences = [];
  const s = data.classes[0].students[0];
  const read = readAttendanceFile(buildXls([{ name: '缺曠', rows: [ATTENDANCE_HEADER, attendanceRow({ cls: '101', clsName: data.classes[0].name, seat: s.seat, no: s.studentNo ?? '915001', name: s.name, date: '2026-12-18', cells: { 1: '曠' } })] }]), '缺曠.xls');
  applyAttendanceBatch(data, prepareAttendance(data, [read]));
  data.attendance.imports[0] = { ...data.attendance.imports[0], modified: new Date(2026, 11, 31, 12).getTime() };
  data.settings.fixedItems = { removed: BUILTIN_ITEMS.map((x) => x.id).filter((id) => !['start', 'end'].includes(id)), custom: [] };
  data.school.sources = [...(data.school.sources ?? []), { kind: 'calendar', fileName: '行事曆.ics', importedAt: '2026-09-01T00:00:00Z', covers: { from: '2026-08-31', to: '2027-01-31' } }];
  data.settings.movesConfirmed = { sig: movesSignature(data), at: '2027-01-21T00:00:00Z' };
  data.operator = '承辦甲';
  updateVerdicts(data, currentVerdicts(data, 'r1'), sourceSignature(data, '2027-01-21'));
  acknowledgeVerdicts(data, currentVerdicts(data, 'r2'));
  return data;
}
