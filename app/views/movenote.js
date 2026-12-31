// 「調課已反映到哪一天」提示列（課表與調課頁、檢核結果頁上方）
import { html, fmtDate } from '../ui.js';
import { moveSummary, trackedClasses } from '../model.js';
import { attendanceCoverage, staleDays } from '../dashboard.js';
import { localDay } from '../../src/date.js';

/**
 * 缺曠紀錄到哪一天（#91 第 2 項）：有匯入缺曠檔的班取匯入區間的最後一天；
 * 只有手動登記或補登的班不寫日期（那不代表整班都記到那天）。
 * @returns {{ name: string, through: string }[]}
 */
export function coverageThrough(data, classes, today) {
  const cov = attendanceCoverage(data);
  return classes.map((c) => {
    const through = cov.get(c.id)?.ranges.at(-1)?.to ?? '';
    const imported = (cov.get(c.id)?.lastImport ?? '').slice(0, 10);
    return { name: c.name, through, imported, stale: staleDays(data, c, through, today) > 0 };
  });
}

/**
 * 「資料截至」日期（全站同一個算法）：每班先看匯入的缺曠區間最後一天；
 * 那班還沒匯入缺曠檔時，取那班所有缺曠紀錄（手動登記、貼上、補登）最晚的日期，
 * 不是單一學生自己的最後一筆。多班時取最晚的那班，並回報各班是否不同。
 * @returns {{ date: string, mixed: boolean }}
 */
export function dataAsOf(data, classes, today) {
  const cov = coverageThrough(data, classes, today);
  const per = classes.map((c, i) => cov[i].through
    || (c.absences ?? []).map((a) => a.date).filter((d) => d && d <= (today ?? localDay())).sort().at(-1) || '');
  const dates = per.filter(Boolean);
  return { date: dates.sort().at(-1) ?? '', mixed: new Set(dates).size > 1 };
}

export function coverageNote(app, classes, today) {
  const list = coverageThrough(app.data, classes, today);
  if (!list.length) return '';
  const tail = '之後的節次尚未發生或尚未匯入，這不是全學期的最終結果。';
  if (list.every((x) => !x.through)) return html`<p class="note info">● 還沒有匯入缺曠檔；目前只計算手動登記、貼上與補登的缺曠。</p>`;
  const same = list.every((x) => x.through === list[0].through);
  const stale = list.some((x) => x.stale);
  return html`<p class="note ${stale ? 'warn' : 'info'}">${stale ? '!' : '●'} 缺曠紀錄涵蓋到 ${same ? fmtDate(list[0].through, false) : list.map((x) => `${x.name} ${x.through ? fmtDate(x.through, false) : '（沒有匯入）'}`).join('、')}${stale ? '，超過一週沒有匯入新的缺曠' : ''}；${tail}</p>`;
}

/**
 * 調課單匯入到哪一張（設計稿第二份第 32 項）：先講匯入到哪天發的單，再講其中最晚調到哪天，
 * 不說「某天以前的調課都已算進去」（那天之前的單如果漏匯，這句話就不對）。
 */
export function moveNoteText({ count, appliedThrough, latestIssued, unknown, pending }) {
  if (!count) return '目前沒有調課紀錄。';
  const head = latestIssued ? `調課單已匯入到 ${fmtDate(latestIssued, false)} 發的那一張` : '';
  const waiting = pending ? `；另有 ${pending} 筆待確認，還沒算進去` : '';
  if (unknown) return `${head ? `${head}；` : ''}還不能判斷調課調到哪一天，請檢查學期日期與課表`;
  if (!appliedThrough) return `${head ? `${head}（還沒有已套用的調課）` : '還沒有已套用的調課（沒有發單日資料）'}${waiting}`;
  const latest = fmtDate(appliedThrough, false);
  return `${head ? `${head}（其中最晚調到 ${latest}）` : `已套用的調課最晚調到 ${latest}（沒有發單日資料）`}${waiting}`;
}

/** 調課單頁、檢核結果、儀表板同一個數字（第三批回饋第 14 項）：一律看全部檢核班級 */
export function moveNoteOf(app) {
  const classes = trackedClasses(app.data);
  return `${classes.length > 1 ? '全部檢核班級：' : ''}${moveNoteText(moveSummary(app.data, classes, app.rev))}`;
}

export function moveNote(app) {
  return html`<p class="note info">● ${moveNoteOf(app)}</p>`;
}

/**
 * 調課有問題的提示（不擋判定）：寫出哪一天、原因，附「確認」解除。
 * @param {object[]} notices result.moveNotices 或 sr.notices
 * @param {{ showSubjects?: boolean }} opts
 */
export function moveAlerts(notices, { showSubjects = true } = {}) {
  if (!notices?.length) return '';
  const item = (n) => html`<li class="note warn move-alert">
    <span class="move-alert-text"><b>! ${n.className ? `${n.className} ` : ''}${showSubjects && n.subjects.length ? `${n.subjects.join('、')}：` : ''}${n.title}</b><span class="small">${n.detail}</span></span>
    ${n.moveIds?.length ? html`<a class="fix-link no-print" href="#/moves?move=${n.moveIds.map(encodeURIComponent).join(',')}">看調課單 ›</a>` : ''}
    <button type="button" class="btn sm no-print" data-action="movenote-ok" data-key="${n.key}">確認無誤</button>
  </li>`;
  const head = notices.slice(0, 3), rest = notices.slice(3);
  return html`<section class="card move-alerts" aria-label="調課待處理">
    <div class="card-head"><h2>調課待處理（${notices.length}）</h2><span class="small muted no-print">判定照常顯示；核對過就按「確認無誤」，只收起提示，不改任何節數。</span></div>
    <ul>${head.map(item)}</ul>
    ${rest.length ? html`<details><summary class="strong">其餘 ${rest.length} 則</summary><ul>${rest.map(item)}</ul></details>` : ''}
  </section>`;
}
