// 「調課已反映到哪一天」提示列（課表與調課頁、檢核結果頁上方）
import { html, fmtDate } from '../ui.js';
import { moveSummary, trackedClasses } from '../model.js';
import { attendanceCoverage } from '../dashboard.js';

/**
 * 缺曠資料統計到哪一天（#91 第 2 項）：有匯入缺曠檔的班取匯入區間的最後一天；
 * 只有手動登記或補登的班不寫日期（那不代表整班都記到那天）。
 * @returns {{ name: string, through: string }[]}
 */
export function coverageThrough(data, classes) {
  const cov = attendanceCoverage(data);
  return classes.map((c) => ({ name: c.name, through: cov.get(c.id)?.ranges.at(-1)?.to ?? '' }));
}

export function coverageNote(app, classes) {
  const list = coverageThrough(app.data, classes);
  if (!list.length) return '';
  const tail = '之後的節次尚未發生或尚未匯入，不是定案。';
  if (list.every((x) => !x.through)) return html`<p class="note info">● 還沒有匯入缺曠檔；目前只計算手動登記、貼上與補登的缺曠。</p>`;
  const same = list.every((x) => x.through === list[0].through);
  return html`<p class="note info">● 缺曠統計到 ${same ? fmtDate(list[0].through, false) : list.map((x) => `${x.name} ${x.through ? fmtDate(x.through, false) : '（沒有匯入）'}`).join('、')}；${tail}</p>`;
}

export function moveNoteText({ count, appliedThrough, latestIssued, unknown }) {
  if (!count) return '目前沒有調課紀錄。';
  const issued = latestIssued ? `（最新調課單 ${fmtDate(latestIssued, false)} 發出）` : '（沒有發單日資料）';
  if (unknown) return `還不能判斷調課反映到哪一天，請檢查學期日期與課表${issued}`;
  return `${appliedThrough ? `調課已反映到 ${fmtDate(appliedThrough, false)}` : '還沒有已套用的調課'}${issued}`;
}

/** 依目前選的班級；選「所有統計對象（跨班）」時合併統計對象所在各班 */
export function moveNoteOf(app, cls) {
  const cross = app.ui.cross;
  const classes = cross ? trackedClasses(app.data) : [cls];
  return `${cross ? '統計對象各班：' : ''}${moveNoteText(moveSummary(app.data, classes, app.rev))}`;
}

export function moveNote(app, cls) {
  return html`<p class="note info">● ${moveNoteOf(app, cls)}</p>`;
}
