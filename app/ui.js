// 介面小工具
import { MODE_LABELS } from '../src/index.js';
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

const WD = ['日', '一', '二', '三', '四', '五', '六'];
/** 2026-11-26 → 11/26（四） */
export function fmtDate(iso, withWeekday = true) {
  if (!iso) return '';
  const [, m, d] = iso.split('-').map(Number);
  return withWeekday ? `${m}/${d}（${WD[weekdayOf(iso)]}）` : `${m}/${d}`;
}
export const wdName = (wd) => `週${WD[wd]}`;
export function periodLabel(p) {
  if (p === 8 || p === '8') return '8(輔導課)';
  if (p === 9 || p === '9') return '9(課後營隊)';
  if (typeof p === 'string' && !/^\d+$/.test(p)) return p;
  return `第 ${p} 節`;
}
export const modeLabel = (m) => MODE_LABELS[m];
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function icon(name, size = 20) {
  const paths = {
    left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6', down: 'M6 9l6 6 6-6', check: 'M5 12l5 5 9-10',
    cal: 'M3 9h18M8 2v4M16 2v4M8 14h3M8 17h6', print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z',
    folder: 'M3 6h6l2 2h10v11H3z', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', download: 'M12 4v12M7 11l5 5 5-5M4 20h16',
  };
  const extra = name === 'cal' ? '<rect x="3" y="4" width="18" height="17" rx="2"></rect>' : '';
  return raw(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${extra}<path d="${paths[name]}"></path></svg>`);
}

/** 綜合判定 → 樣式與文字 */
export function verdictView(sr, variant) {
  const v = sr.verdict[variant];
  if (v.status === 'all') return { cls: 'all', badge: '✕ 已達', text: '三種模式皆達 1/3' };
  if (v.status === 'partial') return { cls: 'partial', badge: '◐ 有爭議', text: `${v.reachedModes.map(modeLabel).join('、')}達標` };
  if (v.status === 'no_sessions') return { cls: 'none', badge: '無課', text: '' };
  const near = ['narrow', 'broad', 'loose'].some((m) => sr.modes[m][variant].level === 'near');
  return { cls: near ? 'near' : 'safe', badge: near ? '! 接近' : '未達', text: '' };
}
