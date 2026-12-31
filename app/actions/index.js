// 畫面上 data-action 的對照表（#324）：點擊、勾選與選擇、打字。各步驟的動作在同一個資料夾的其他檔案。
import { movesClick, movesChange, movesInput } from './moves.js';
import { timetableClick, timetableChange } from './timetable.js';
import { calendarClick, calendarChange } from './calendar.js';
import { resultsClick, resultsChange, resultsInput } from './results.js';

export const CLICK = {
  ...movesClick,
  ...timetableClick,
  ...calendarClick,
  ...resultsClick,
};
export const CHANGE = {
  ...movesChange,
  ...timetableChange,
  ...calendarChange,
  ...resultsChange,
};
export const INPUT = {
  ...movesInput,
  ...resultsInput,
};
