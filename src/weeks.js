// 週次（DESIGN.md §53.4），全站與報表共用：第 1 週是開學日所在那一週，週一起算；週末（含補課的週六）算在同一週。
import { addDays, mondayOf, weekIndex } from './date.js';

/** 日期在本學期第幾週；沒設開學日一律當第 1 週 */
export const weekNo = (data, date) => (data.semester?.startDate ? weekIndex(date, mondayOf(data.semester.startDate)) : 1);
/** 起訖日涵蓋幾週（含零星週）；沒填或起日晚於訖日＝0 */
export const semesterWeeks = (startDate, endDate) => (startDate && endDate && startDate <= endDate ? weekIndex(endDate, mondayOf(startDate)) : 0);
/** 本學期總週數（到結業日所在那一週）；學期日期不全時當 1 週 */
export const weekCount = (data) => Math.max(1, semesterWeeks(data.semester?.startDate, data.semester?.endDate));
/** 第幾週的週一 */
export const weekMonday = (data, no) => addDays(mondayOf(data.semester.startDate), (no - 1) * 7);
