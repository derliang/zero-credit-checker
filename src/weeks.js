// 週次（DESIGN.md §52）：第 1 週是開學日所在那一週，週一起算。目前只有首頁用。
import { addDays, mondayOf, weekIndex } from './date.js';

/** 日期在本學期第幾週；沒設開學日一律當第 1 週 */
export const weekNo = (data, date) => (data.semester?.startDate ? weekIndex(date, mondayOf(data.semester.startDate)) : 1);
/** 本學期總週數（到結業日所在那一週） */
export const weekCount = (data) => (data.semester?.endDate ? Math.max(1, weekNo(data, data.semester.endDate)) : 1);
/** 第幾週的週一 */
export const weekMonday = (data, no) => addDays(mondayOf(data.semester.startDate), (no - 1) * 7);
