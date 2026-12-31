// 畫面上 data-action 的對照表（#324）：點擊、勾選與選擇、打字。各步驟的動作在同一個資料夾的其他檔案。
import { movesClick, movesChange, movesInput } from './moves.js';
import { timetableClick, timetableChange } from './timetable.js';
import { calendarClick, calendarChange } from './calendar.js';
import { resultsClick, resultsChange, resultsInput } from './results.js';
import { evidenceClick, evidenceChange } from './evidence.js';
import { importClick, importChange } from './import.js';
import { importPreviewClick, importPreviewChange, importPreviewInput } from './import-preview.js';
import { workspaceClick, workspaceChange } from './workspace.js';
import { rosterClick, rosterChange, rosterInput } from './roster.js';
import { attendanceClick, attendanceChange, attendanceInput } from './attendance.js';
import { rollClick, rollChange, rollInput } from './roll.js';
import { downloadClick, downloadChange, downloadInput } from './download.js';
import { settingsClick, settingsChange } from './settings.js';
import { viewClick, viewChange } from './view.js';

export const CLICK = {
  ...movesClick,
  ...timetableClick,
  ...calendarClick,
  ...resultsClick,
  ...evidenceClick,
  ...importClick,
  ...importPreviewClick,
  ...workspaceClick,
  ...rosterClick,
  ...attendanceClick,
  ...rollClick,
  ...downloadClick,
  ...settingsClick,
  ...viewClick,
};
export const CHANGE = {
  ...movesChange,
  ...timetableChange,
  ...calendarChange,
  ...resultsChange,
  ...evidenceChange,
  ...importChange,
  ...importPreviewChange,
  ...workspaceChange,
  ...rosterChange,
  ...attendanceChange,
  ...rollChange,
  ...downloadChange,
  ...settingsChange,
  ...viewChange,
};
export const INPUT = {
  ...movesInput,
  ...resultsInput,
  ...importPreviewInput,
  ...rosterInput,
  ...attendanceInput,
  ...rollInput,
  ...downloadInput,
};
