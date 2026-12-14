// 「調課已反映到哪一天」提示列（課表與調課頁、檢核結果頁上方）
import { html, fmtDate } from '../ui.js';
import { moveSummary, trackedClasses } from '../model.js';

export function moveNoteText({ count, appliedThrough, latestIssued, unknown }) {
  if (!count) return '目前沒有調課紀錄。';
  const issued = latestIssued ? `（最新調課單 ${fmtDate(latestIssued, false)} 發出）` : '（沒有發單日資料）';
  if (unknown) return `還不能判斷調課反映到哪一天，請檢查學期日期與課表${issued}`;
  return `${appliedThrough ? `調課已反映到 ${fmtDate(appliedThrough, false)}` : '還沒有已套用的調課'}${issued}`;
}

/** 依目前選的班級；選「所有統計對象（跨班）」時合併統計對象所在各班 */
export function moveNote(app, cls) {
  const cross = app.ui.cross;
  const classes = cross ? trackedClasses(app.data) : [cls];
  return html`<p class="note info">● ${cross ? '統計對象各班：' : ''}${moveNoteText(moveSummary(app.data, classes, app.rev))}</p>`;
}
