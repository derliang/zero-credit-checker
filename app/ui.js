// 介面小工具
import { MODES, MODE_LABELS, officialModeOf } from '../src/index.js';
import { weekdayOf } from './model.js';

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
/** 引擎訊息裡的 ISO 日期換成畫面寫法（DESIGN.md §6） */
export const readableDates = (text) => String(text ?? '').replace(/\d{4}-\d{2}-\d{2}/g, (iso) => fmtDate(iso));
export const wdName = (wd) => `週${WD[wd]}`;
export function periodLabel(p) {
  if (p === 8 || p === '8') return '8(輔導課)';
  if (p === 9 || p === '9') return '9(課後營隊)';
  if (typeof p === 'string' && !/^\d+$/.test(p)) return p;
  return `第 ${p} 節`;
}
export const modeLabel = (m) => MODE_LABELS[m];
/** 資料目前設定的正式判定算法 */
export const officialOf = (data) => officialModeOf(data?.settings?.officialMode);
/** 這一科這位學生，正式判定那一種算法的數字 */
export const officialResult = (sr, variant) => sr.modes[officialModeOf(sr.verdict?.[variant]?.mode)][variant];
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
  };
  const extra = { cal: '<rect x="3" y="4" width="18" height="17" rx="2"></rect>', sun: '<circle cx="12" cy="12" r="4"></circle>', monitor: '<rect x="3" y="4" width="18" height="12" rx="2"></rect>' }[name] ?? '';
  return raw(`<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${extra}<path d="${paths[name]}"></path></svg>`);
}

/** 下載報告用的算法：沒另外選就是學校正式判定的算法 */
export const reportModeOf = (app) => app.ui.reportMode ?? officialOf(app.data);

/** 「報告算法」下拉：證據報告與總表只輸出選到的這一種 */
export function reportModeSelect(app) {
  const current = reportModeOf(app);
  const official = officialOf(app.data);
  return html`<label class="check report-mode">報告算法<select data-action="report-mode">${MODES.map((m) => html`<option value="${m}" ${m === current ? raw('selected') : ''}>${modeLabel(m)}${m === official ? '（正式）' : '（參考試算）'}</option>`)}</select></label>`;
}

/**
 * 正式判定（依學校選定的算法，預設「到校都算」）→ 樣式與文字。
 * cls 'near'＝預警（達 1/4）、'remind'＝提醒（達 1/5）。分子含暫定的「缺」時，文字附註。
 * cls 'all'＝已達 1/3（沿用原本「已達」的樣式名稱）；另外兩種算法只供參考，不影響判定。
 */
export function verdictView(sr, variant) {
  // 暫停判定（src/gate.js）：有錯誤、驗算不一致或判定前檢查沒過，不顯示達標與否
  if (sr.hold?.length) return { cls: 'held', badge: '✕ 暫停判定', text: sr.hold[0].message };
  const v = sr.verdict[variant];
  if (v.status === 'no_sessions') return { cls: 'none', badge: '無課', text: '' };
  const r = officialResult(sr, variant);
  const note = provisionalText(r);
  if (v.status === 'reached') return { cls: 'all', badge: '✕ 已達', text: [`依「${MODE_LABELS[officialModeOf(v.mode)]}」已達 1/3`, note].filter(Boolean).join('；') };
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
    absDate: '', selAbs: '', imp: {}, impTtFrom: '',
    pick: null, pickMode: 'full', pickWord: true, pickExcel: true,
  };
}

/** 換整份資料時保留的顯示偏好（不指向任何一筆資料）；其餘暫存（預覽、表單、草稿、日期、選取）一律清掉 */
const UI_PREFS = ['mode', 'variant', 'overviewView', 'mobileView', 'onlyAlerts', 'slipMode', 'pickMode', 'pickModeSet', 'pickWord', 'pickExcel', 'attSort', 'attDir'];
export function resetUi(ui = {}) {
  const out = freshUi();
  for (const k of UI_PREFS) if (k in ui) out[k] = ui[k];
  return out;
}
