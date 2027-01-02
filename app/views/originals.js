// 原始檔核對（#310，DESIGN.md §42）：黃色提示、確認沿用、選資料夾、差異清單、套用前看影響。
import { html, fmtDate, icon } from '../ui.js';
import { staleSummary, staleReason, acceptedAt, diffRows } from '../originals.js';

const atText = (at) => {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const md = (iso) => (iso ? fmtDate(iso, false) : '（沒有日期）');

const actions = (compact = false) => html`<div class="actions"><button type="button" class="btn primary${compact ? ' sm' : ''}" data-action="orig-open">去原始檔核對</button><button type="button" class="btn${compact ? ' sm' : ''}" data-action="orig-accept">確認沿用舊資料…</button></div>`;

/** 檢核結果最上面：有舊版規則讀的資料就提示；確認沿用過的留一行紀錄 */
export function staleBanner(app) {
  const s = staleSummary(app.data);
  if (s) return html`<div class="note warn orig-note no-print" role="status"><strong>! 有資料是舊版規則讀的，正式文件暫時不能下載</strong><br>${s.text}。畫面判定照常顯示。${actions()}</div>`;
  const at = acceptedAt(app.data);
  return at ? html`<p class="small muted no-print">● 已於 ${atText(at)} 確認沿用舊資料。<button type="button" class="btn sm" data-action="orig-open">去原始檔核對</button></p>` : '';
}

/** 下載對話框、下載區塊裡寫原因，附同樣兩個按鈕 */
export function staleNote(app) {
  return staleReason(app.data) ? html`<div class="note warn orig-note no-print">! 有資料是舊版規則讀的，請先核對。${actions(true)}</div>` : '';
}

/** 確認沿用的確認框 */
function acceptDialog(app) {
  const ask = app.ui.origAccept;
  if (!ask) return '';
  const s = staleSummary(app.data);
  const what = ask.names ? `這 ${ask.names.length} 個找不到的原始檔（${ask.names.join('、')}）讀出的資料` : `${s?.text ?? ''}`;
  return html`<div class="dialog-back no-print"><section class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="orig-accept-title">
    <header><h2 id="orig-accept-title" tabindex="-1">確認沿用舊資料？</h2></header>
    <div class="body">
      <p>${what}沒有用目前規則核對過，應出席節數或缺課節數可能不同。</p>
      <p class="small muted">確認後可以下載正式文件，程式記下確認時間。之後匯入的新資料不受影響。</p>
    </div>
    <footer><button type="button" class="btn" data-action="orig-accept-no">取消</button><button type="button" class="btn primary" data-action="orig-accept-yes">確認沿用</button></footer>
  </section></div>`;
}

const cellName = (c) => {
  if (!c) return '（空白）';
  if (c.odd || c.even) return `單週 ${cellName(c.odd)}／雙週 ${cellName(c.even)}`;
  return c.teacher ? `${c.subject}（${c.teacher}）` : c.subject ?? '（空白）';
};
const MOVE_STATE = { applied: '套用', pending: '待確認', cancelled: '已取消' };
const LOG_NAME = { confirm: '照單調課', reject: '不調課', cancel: '取消', restore: '恢復', original: '改用原始檔' };
const classNameOf = (data, key) => data.school?.classes?.[key]?.className ?? `${key}班`;
const slot = (s) => `${md(s.date)}第 ${s.period} 節`;

/** 一列差異的文字：{ title, sub, stored, original } */
export function rowText(data, row) {
  const d = row.diff;
  if (row.group === 'timetable') {
    const who = classNameOf(data, d.classKey);
    const from = `課表（${md(d.startDate)} 起）`;
    if (row.type === 'cell') return { title: `${who}・週${'一二三四五六日'[row.cell.day - 1] ?? row.cell.day}第 ${row.cell.period} 節`, sub: from, stored: cellName(row.cell.stored), original: cellName(row.cell.original) };
    if (row.type === 'date') return { title: `${who}・版本起用日`, sub: from, stored: `${md(d.startDate)} 起`, original: `${md(d.originalStart)} 起` };
    if (row.type === 'only-original') return { title: `${who}・整個版本`, sub: d.fileName, stored: '沒有這一版', original: `${md(d.startDate)} 起的課表` };
    return { title: `${who}・整個版本`, sub: d.fileName, stored: `${md(d.startDate)} 起的課表`, original: '沒有這一版' };
  }
  if (row.group === 'moves') {
    const log = (d.log ?? []).at(-1);
    return {
      title: `${classNameOf(data, d.classKey)}・${slot(d.from)} → ${slot(d.to)}`,
      sub: `${d.subject}・調課單 ${md(d.issuedDate)}${log ? `・你在 ${atText(log.at)} 按過「${LOG_NAME[log.action] ?? log.action}」` : ''}`,
      stored: MOVE_STATE[d.stored] ?? '沒有這一筆', original: MOVE_STATE[d.original] ?? '沒有這一筆',
    };
  }
  if (row.type === 'only-stored') return { title: d.fileName, sub: '缺曠檔', stored: '整份缺曠紀錄', original: '原始檔裡沒有這張工作表' };
  if (row.type === 'days') return { title: d.fileName, sub: '缺曠檔', stored: '有紀錄的日期不同', original: '照原始檔' };
  const st = d.student ?? {};
  return {
    title: `${st.className || st.classCode || ''}${st.seat ? ` ${st.seat} 號` : ''} ${st.name ?? d.studentKey}・${md(d.date)}第 ${d.period} 節`, sub: d.fileName,
    stored: d.stored ?? '沒有紀錄', original: d.original ?? '沒有紀錄',
  };
}

const GROUPS = [
  ['timetable', '課表格子', '預選原始檔：舊版漏讀的格子。整個版本的刪除與起用日預選存檔。'],
  ['moves', '調課狀態', '預選存檔：可能是你手動取消或恢復過的，舊存檔分不出來。'],
  ['attendance', '缺曠格', '預選原始檔。'],
];

function diffRow(app, o, row) {
  const t = rowText(app.data, row);
  const pick = o.choices?.[row.key] ?? row.def;
  const btn = (v, label) => html`<button type="button" data-action="orig-choose" data-key="${row.key}" data-value="${v}" aria-pressed="${String(pick === v)}">${label}</button>`;
  return html`<li class="orig-row">
    <span><b>${t.title}</b><span class="small muted">${t.sub}</span></span>
    <span><span class="small muted">存檔</span>${t.stored}</span>
    <span><span class="small muted">原始檔</span><b>${t.original}</b></span>
    <span class="seg" role="group" aria-label="採用哪一邊">${btn('stored', '用存檔')}${btn('original', '用原始檔')}</span>
  </li>`;
}

const missingNote = (o) => (o.missing?.length ? html`<div class="note warn">! 有 ${o.missing.length} 份找不到：${o.missing.join('、')}。這些檔讀的資料沒有核對到，仍算舊規則讀的，正式文件仍不能下載。</div>` : '');
const failedNote = (o) => (o.failed?.length ? html`<div class="note danger">✕ ${o.failed.length} 份讀不了：${o.failed.map((f) => `${f.name}（${f.reason}）`).join('、')}</div>` : '');
const countText = (o) => `讀了 ${o.counts.tt + o.counts.mv + o.counts.att} 份：課表 ${o.counts.tt}、調課單 ${o.counts.mv}、缺曠檔 ${o.counts.att}。${o.counts.unused ? `資料夾裡另有 ${o.counts.unused} 份存檔沒用到的檔，沒有核對。` : ''}`;
const LEVEL = { all: '已達 1/3', near: '預警', remind: '提醒', safe: '未達', held: '暫停判定', none: '無課' };

/** 選資料夾的檔案欄（main.js 的 change 事件接手） */
const folderButton = (label, primary = true) => html`<label class="btn${primary ? ' primary' : ''}">${icon('folder', 18)} ${label}<input type="file" class="hidden" data-action="orig-folder" webkitdirectory multiple></label>`;

function parts(app, o) {
  const cancel = html`<button type="button" class="btn" data-action="orig-close">${o.step === 'same' ? '關閉' : '取消'}</button>`;
  if (o.step === 'pick') {
    return { title: '原始檔核對', body: html`<p>選放課表、調課單、缺曠檔的資料夾。檔案只在這台電腦讀取，不會傳出去，也不會被改動。</p><div class="actions">${folderButton('選擇資料夾…')}</div>${o.error ? html`<div class="note danger">✕ ${o.error}</div>` : ''}`, footer: cancel };
  }
  if (o.step === 'reading') return { title: '原始檔核對', body: html`<div class="note info" role="status">● 讀取中：${o.done}／${o.total} 份</div>`, footer: cancel };
  if (o.step === 'same') {
    const n = o.counts.tt + o.counts.mv + o.counts.att;
    return {
      title: o.missing.length ? `找到的 ${n} 份與原始檔一致` : '與原始檔一致',
      body: html`<p>${countText(o)}${o.missing.length ? '' : '沒有不同。提示已解除。'}</p>${missingNote(o)}${failedNote(o)}
        ${o.missing.length ? html`<div class="actions">${folderButton('再選一次資料夾')}<button type="button" class="btn" data-action="orig-accept" data-missing="1">這份確認沿用舊資料…</button></div>` : ''}`,
      footer: cancel,
    };
  }
  const rows = diffRows(o.diffs);
  if (o.step === 'impact') {
    const who = (x) => { const v = x.after ?? x.before; return `${v.className} ${v.seat ?? ''} 號 ${v.name}・${v.subject}`; };
    const num = (v) => (v ? `缺 ${v.missed}／${v.total}` : '—');
    return {
      title: o.impact.length ? `套用後會改變 ${o.impact.length} 個學生科目` : '套用後不會改變任何科目',
      body: o.impact.length ? html`<ul class="orig-rows">${o.impact.map((x) => html`<li class="orig-row"><span><b>${who(x)}</b></span><span>${num(x.before)} → ${num(x.after)}</span><span>${LEVEL[x.before?.level] ?? '—'} → <b>${LEVEL[x.after?.level] ?? '—'}</b></span><span></span></li>`)}</ul>`
        : html`<p>缺課節數、應出席節數與判定都和現在相同。</p>`,
      footer: html`<button type="button" class="btn" data-action="orig-back">回上一步</button><button type="button" class="btn primary" data-action="orig-apply">照選擇更新資料（${rows.length} 處）</button>`,
    };
  }
  return {
    title: `核對結果：${rows.length} 處不同`,
    body: html`<p>${countText(o)}</p>${missingNote(o)}${failedNote(o)}
      ${GROUPS.map(([group, name, hint]) => {
        const list = rows.filter((r) => r.group === group);
        if (!list.length) return '';
        return html`<details class="orig-group" open><summary>${name}　${list.length} 處不同</summary>
          <p class="small muted">${hint}</p>
          <div class="actions"><button type="button" class="btn sm" data-action="orig-all" data-group="${group}" data-value="original">這組全部用原始檔</button><button type="button" class="btn sm" data-action="orig-all" data-group="${group}" data-value="stored">這組全部用存檔</button></div>
          <ul class="orig-rows">${list.map((r) => diffRow(app, o, r))}</ul></details>`;
      })}`,
    footer: html`<span class="small muted">核對只讀不寫；按「照選擇更新資料」後才改資料。</span>${cancel}<button type="button" class="btn" data-action="orig-preview">先看會改變什麼</button><button type="button" class="btn primary" data-action="orig-apply">照選擇更新資料（${rows.length} 處）</button>`,
  };
}

export function originalsDialog(app) {
  const o = app.ui.orig;
  if (!o) return acceptDialog(app);
  const p = parts(app, o);
  return html`<div class="dialog-back no-print"><section class="dialog" role="dialog" aria-modal="true" aria-labelledby="orig-title">
    <header><div class="row"><h2 id="orig-title" tabindex="-1">${p.title}</h2><button type="button" class="btn ghost sm" data-action="orig-close" aria-label="關閉">✕</button></div></header>
    <div class="body">${p.body}</div>
    <footer>${p.footer}</footer>
  </section></div>${acceptDialog(app)}`;
}
