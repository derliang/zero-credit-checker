// 介面小工具
import { MODES, MODE_LABELS, officialModeOf } from '../src/index.js';
import { weekdayOf, readableDates } from './model.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
/** 範本字串：自動跳脫插入值；用 raw() 包住的值不跳脫；屬性值裡的布林值寫成 true／false */
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    // 屬性值裡的 true／false 照字面輸出（aria-pressed="false"）；其他地方的 false 仍然是「不輸出」
    if (i < vals.length) out += typeof vals[i] === 'boolean' && /="$/.test(s) ? String(vals[i]) : toHtml(vals[i]);
  });
  return new Raw(out);
}
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s));
function toHtml(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(toHtml).join('');
  return esc(v);
}

const WD = ['日', '一', '二', '三', '四', '五', '六', '日'];   // weekdayOf 的週日是 7
/** 2026-11-26 → 11/26（四） */
export function fmtDate(iso, withWeekday = true) {
  if (!iso) return '';
  const [, m, d] = iso.split('-').map(Number);
  return withWeekday ? `${m}/${d}（${WD[weekdayOf(iso)]}）` : `${m}/${d}`;
}
export { readableDates };
export const wdName = (wd) => `週${WD[wd]}`;
export function periodLabel(p) {
  if (p === 8 || p === '8') return '第 8 節（輔導課）';
  if (p === 9 || p === '9') return '第 9 節（課後營隊）';
  if (typeof p === 'string' && !/^\d+$/.test(p)) return p;
  return `第 ${p} 節`;
}
export const modeLabel = (m) => MODE_LABELS[m];
/** 還差幾節達 0 學分（使用者 2026-12-29）。用詞在 src/wording.js */
export { gapSentence as remainingText, gapCell, GAP_HEAD } from '../src/wording.js';

/** 缺課合計＝曠課＋事假＋缺；顯示合計時一定分列，事假不可混稱曠課。只寫有數字的假別 */
export const splitText = (r, full = false) => [['曠', '曠課', r?.absent], ['事', '事假', r?.personal], ['缺', '缺', r?.missing]]
  .filter(([, , n]) => n).map(([short, long, n]) => `${full ? long : short} ${n}`).join('・');
/** 一串缺席紀錄的假別分項 */
export const countTypes = (list) => Object.fromEntries(['absent', 'personal', 'missing'].map((t) => [t, list.filter((a) => a.type === t).length]));
/** 資料目前設定的正式判定算法 */
export const officialOf = (data) => officialModeOf(data?.settings?.officialMode);
/** 這一科這位學生，正式判定那一種算法的數字 */
export const officialResult = (sr, variant, mode) => sr.modes[mode ?? officialModeOf(sr.verdict?.[variant]?.mode)][variant];
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function icon(name, size = 20) {
  const paths = {
    left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6', down: 'M6 9l6 6 6-6', check: 'M5 12l5 5 9-10',
    cal: 'M3 9h18M8 2v4M16 2v4M8 14h3M8 17h6', print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z',
    folder: 'M3 6h6l2 2h10v11H3z', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5', edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
    gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM10 3h4l.5 2.3 1.7 1 2.3-.8 2 3.4L18.8 10.6v2.8l1.7 1.7-2 3.4-2.3-.8-1.7 1L14 21h-4l-.5-2.3-1.7-1-2.3.8-2-3.4 1.7-1.7v-2.8L3.5 8.9l2-3.4 2.3.8 1.7-1z',
    chart: 'M4 4v16h16M8 20v-6M12 20V9M16 20v-9', exit: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
    undo: 'M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-2', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
    sun: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
    moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z', monitor: 'M8 20h8M12 16v4',
    help: 'M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01',
  };
  const extra = { cal: '<rect x="3" y="4" width="18" height="17" rx="2"></rect>', sun: '<circle cx="12" cy="12" r="4"></circle>', monitor: '<rect x="3" y="4" width="18" height="12" rx="2"></rect>', help: '<circle cx="12" cy="12" r="9"></circle>' }[name] ?? '';
  return raw(`<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${extra}<path d="${paths[name]}"></path></svg>`);
}

/**
 * 點了會打開編輯的格子、卡片（使用者 2026-12-28「1 加 2 一起做」，DESIGN-SYSTEM.md〈可編輯的格子〉）：
 * 右上角固定顯示鉛筆＋「編輯」（觸控裝置也看得到）；整格是 button，滑鼠移入或鍵盤聚焦時加深底色、加粗邊框，title 說明點了改什麼。
 */
export const editBadge = () => html`<span class="edit-badge">${icon('edit', 14)}編輯</span>`;

/**
 * 長清單的月份分隔列（設計系統「長清單」，使用者 2026-12-28）：依日期排的清單，月份一換就插一列「9 月」，
 * 捲動時黏在欄名下方。同一份清單出現兩個同月份（跨年超過 12 個月）才加年份。
 * list 要先依日期排好；dateOf(x) 回傳 YYYY-MM-DD；cols 是表格欄數；row(x, i) 畫原本那一列。
 */
export function monthLabel(ym, withYear = false) {
  const [y, m] = ym.split('-').map(Number);
  return withYear ? `${y} 年 ${m} 月` : `${m} 月`;
}
export function withMonthRows(list, dateOf, cols, row) {
  const months = list.map((x) => String(dateOf(x) ?? '').slice(0, 7));
  const withYear = new Set(months.map((m) => m.slice(5))).size < new Set(months).size;
  let last = '';
  return list.map((x, i) => {
    const ym = months[i];
    const head = ym && ym !== last ? html`<tr class="month-row"><th colspan="${cols}" scope="colgroup">${monthLabel(ym, withYear)}</th></tr>` : '';
    if (ym) last = ym;
    return html`${head}${row(x, i)}`;
  });
}

/** 各頁一律用正式算法（設計稿第 9 項）；要比較其他算法，在學生頁、科目頁的「看其他算法比較」 */
export const reportModeOf = (app) => officialOf(app.data);

/** 學生頁、單科頁的下載限制：參考試算或調課單未確認時不能下載缺課明細表；回傳提示與停用原因 */
export function reportGate(app, confirmed) {
  if (reportModeOf(app) !== officialOf(app.data)) {
    const note = html`<div class="note info">● <span class="pill info">參考試算</span> 這一頁依「${modeLabel(reportModeOf(app))}」算，不能當正式結果，也不能下載缺課明細表。</div>`;
    return { reason: '參考試算不能下載缺課明細表', note };
  }
  // 沒確認不停用下載鈕：按下去會開確認框（第三批回饋第 28 項）
  if (!confirmed) return { reason: '', note: html`<p class="small muted no-print">調課單是否都匯入了，下載時會再問一次。<button type="button" class="btn sm" data-action="moves-confirm">確認都匯入了…</button></p>` };
  return { reason: '', note: '' };
}


/** 課表不完整或沒有課表時的提示（2026-12-29 第五批第 3 項）：照算但是暫定，不出正式文件 */
export const blockedNote = (blocked) => (blocked ? html`<div class="note warn">! ${blocked}，結果是暫定的：不能下載缺課明細表、預警單與總表。<a class="fix-link no-print" href="#/timetable">到課表匯入 ›</a></div>` : '');

/**
 * 正式判定（依學校選定的算法，預設「到校都算」）→ 樣式與文字。
 * cls 'near'＝預警（達 1/4）、'remind'＝提醒（達 1/5）。分子含暫定的「缺」時，文字附註。
 * cls 'all'＝已達 1/3（沿用原本「已達」的樣式名稱）；另一種算法只供參考，不影響判定。
 */
export function verdictView(sr, variant, mode) {
  // 暫停判定（src/gate.js）：有錯誤、驗算不一致或判定前檢查沒過，不顯示達標與否
  if (sr.hold?.length) return { cls: 'held', badge: '✕ 暫停判定', text: sr.hold[0].message };
  const v = sr.verdict[variant];
  const trial = !!mode && mode !== officialModeOf(v.mode);   // 選了參考算法：依它顯示，並標明是試算
  const r = officialResult(sr, variant, mode);
  if (trial ? r.level === 'no_sessions' : v.status === 'no_sessions') return { cls: 'none', badge: '無課', text: '' };
  const note = provisionalText(r);
  if (trial ? r.reached : v.status === 'reached') return { cls: 'all', badge: '✕ 已達', text: [`${trial ? '參考試算：' : ''}依「${MODE_LABELS[mode ?? officialModeOf(v.mode)]}」已達 1/3`, note].filter(Boolean).join('；') };
  if (r.level === 'near') return { cls: 'near', badge: '! 預警', text: note };
  if (r.level === 'remind') return { cls: 'remind', badge: '△ 提醒', text: note };
  return { cls: 'safe', badge: '未達', text: note };
}

/** 分子裡還沒定案的「缺」：一句話；沒有就是空字串 */
export function provisionalText(r) {
  if (!r?.provisionalMissing) return '';
  return `${r.awaitingLeave ? '待補假' : '暫定'}：含缺 ${r.provisionalMissing} 節${r.awaitingLeave ? '，請生輔組確認' : ''}`;
}

// ---------- 鍵盤焦點（畫面整個重繪後找回原本的元件；對話框的焦點管理） ----------

/**
 * 元件的穩定鍵：有 id 用 id；否則用標籤名＋所有 data-* 屬性＋name（勾選框、單選鈕再加 value）。
 * 重繪後同一個按鈕或欄位會得到同一個鍵。沒有可辨識的屬性時回傳 null。
 */
export function focusKeyOf(el) {
  if (!el || !el.tagName) return null;
  if (el.id) return `#${el.id}`;
  const tag = el.tagName.toLowerCase();
  const data = Object.entries(el.dataset ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`);
  const name = el.getAttribute?.('name') ?? '';
  const type = (el.getAttribute?.('type') ?? '').toLowerCase();
  const value = (type === 'checkbox' || type === 'radio') ? el.getAttribute?.('value') ?? '' : '';
  if (!data.length && !name) return null;
  return `${tag}|${data.join('&')}|${name}|${value}`;
}

/** 記下目前的焦點：{ key, index }（同鍵的元件有好幾個時，記第幾個） */
export function saveFocus(root, active) {
  const key = focusKeyOf(active);
  if (!key || !root?.contains?.(active)) return null;
  if (key.startsWith('#')) return { key, index: 0 };
  const same = [...root.querySelectorAll(active.tagName.toLowerCase())].filter((x) => focusKeyOf(x) === key);
  return { key, index: Math.max(0, same.indexOf(active)) };
}

/** 依 saveFocus 的結果找回元件；找不到回傳 null */
export function findFocus(root, saved) {
  if (!saved?.key || !root) return null;
  if (saved.key.startsWith('#')) {
    const id = saved.key.slice(1);
    return [...root.querySelectorAll('[id]')].find((x) => x.id === id) ?? null;
  }
  const tag = saved.key.slice(0, saved.key.indexOf('|'));
  const same = [...root.querySelectorAll(tag)].filter((x) => focusKeyOf(x) === saved.key);
  return same[saved.index] ?? same.at(-1) ?? null;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';
/** 對話框裡可以用 Tab 走到的元件（排除隱藏的檔案選擇欄等） */
export function focusablesIn(box) {
  if (!box) return [];
  return [...box.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest?.('.hidden') && !el.classList?.contains('hidden') && el.getAttribute?.('tabindex') !== '-1');
}

/** 對話框打開時的焦點：有 autofocus 用它，否則第一個輸入欄位，再否則標題，最後第一個可以按的元件 */
export function initialFocusIn(box) {
  if (!box) return null;
  const auto = box.querySelector('[autofocus]');
  if (auto) return auto;
  const field = focusablesIn(box).find((el) => ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName));
  if (field) return field;
  const labelId = box.getAttribute?.('aria-labelledby');
  const title = labelId ? [...box.querySelectorAll('[id]')].find((x) => x.id === labelId) : null;
  if (title) { if (!title.hasAttribute?.('tabindex')) title.setAttribute('tabindex', '-1'); return title; }
  return focusablesIn(box)[0] ?? null;
}

/**
 * Tab／Shift+Tab 在對話框裡循環：回傳要改聚焦的元件；不需要介入時回傳 null。
 * @param {Element[]} list 對話框裡可聚焦的元件（focusablesIn）
 * @param {Element|null} active 目前焦點
 * @param {boolean} back 是否按了 Shift
 * @param {(el:Element)=>boolean} inside 焦點是否在對話框裡
 */
export function tabTarget(list, active, back, inside = (el) => list.includes(el)) {
  if (!list.length) return null;
  const first = list[0], last = list.at(-1);
  if (!active || !inside(active)) return back ? last : first;
  if (!list.includes(active)) return back ? last : null;   // 焦點在標題等不在 Tab 順序裡的元件（在最前面）
  if (back && active === first) return last;
  if (!back && active === last) return first;
  return null;
}

// ---------- 畫面暫存 ----------

/** 畫面暫存的預設值 */
export function freshUi() {
  return {
    mode: 'combined', variant: 'noExclusion', overviewView: 'matrix', onlyAlerts: false, showAnomalies: false,
    ttTab: 'actual', ttDate: '', ttTool: '', ttLabel: '', ttSel: '', ttVersion: '', ttVCell: '',
    absDate: '', selAbs: '', imp: {}, impTtFrom: '', ovMatrix: true,
    pick: null, pickMode: 'full', pickWord: true, pickExcel: true,
  };
}

/** 換整份資料時保留的顯示偏好（不指向任何一筆資料）；其餘暫存（預覽、表單、草稿、日期、選取）一律清掉 */
const UI_PREFS = ['mode', 'variant', 'overviewView', 'mobileView', 'onlyAlerts', 'pickMode', 'pickModeSet', 'pickWord', 'pickExcel', 'attSort', 'attDir'];
/** 連結、按鈕結尾的「›」和前一個字黏在一起，不會單獨掉到下一行（設計稿第二份第 36 項） */
export const joinArrows = (markup) => markup.replace(/ ›(?=\s*<\/(?:a|button)>)/g, '\u00a0›');

export function resetUi(ui = {}) {
  const out = freshUi();
  for (const k of UI_PREFS) if (k in ui) out[k] = ui[k];
  return out;
}

/**
 * 狀態徽章（設計系統「狀態標籤」）：✕ 已達、! 預警、✓ 沒問題。
 * 徽章自帶底色（白底＋狀態色字），放在任何底色（含被選中的深色按鈕）上都符合 WCAG AA 對比。
 */
export const markBadge = (level) => {
  const m = { reached: ['danger', '✕', '已達 1/3'], near: ['warn', '!', '預警'], ok: ['ok', '✓', '沒問題'] }[level];
  return m ? raw(`<span class="mark ${m[0]}" aria-label="${m[2]}">${m[1]}</span>`) : '';
};
