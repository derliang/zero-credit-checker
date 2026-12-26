// 暫停判定與錯誤的「前往處理」連結（DESIGN.md §5〈暫停判定〉、#91 第 3 項）
import { html } from '../ui.js';

/** 錯誤代碼或判定前檢查代碼 → 到哪裡處理；回傳 null＝沒有可以處理的頁面 */
export function fixTarget(item, { studentId = '', classId = '' } = {}) {
  const code = item.code ?? '';
  const q = (params) => {
    const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    return String(s) ? `?${s}` : '';
  };
  if (code === 'errors') return { action: 'show-anomalies', label: '看是哪幾筆' };
  if (studentId && code.startsWith('absence')) return { href: `#/student/${encodeURIComponent(studentId)}${q({ tab: 'leave', month: item.date?.slice(0, 7), at: item.date && item.period != null && item.period !== '' ? `${item.date}_${item.period}` : item.date, class: classId })}`, label: '前往這一筆' };
  if (code === 'moves_imported') return { action: 'moves-confirm', label: '確認都匯入了' };
  if (studentId && code === 'enrollment_invalid') return { href: `#/student/${encodeURIComponent(studentId)}`, label: '到學生頁' };
  if (code === 'grade') return { href: `#/classes${q({ class: classId })}`, label: '到班級與學生' };
  if (code.startsWith('move')) {
    // 指出是哪一筆：判定前檢查的「調課都已確認」指向待確認的那幾筆
    const move = code === 'moves' ? 'pending' : (item.moveIds ?? [item.moveId]).filter(Boolean).join(',');
    return { href: `#/moves${q({ class: classId, move })}`, label: '到調課單' };
  }
  if (/^(calendar|ceremony|mark|makeup|mode_rule)/.test(code)) return { href: code.startsWith('mode') ? '#/settings' : '#/calendar', label: code.startsWith('mode') ? '到計算設定' : '到行事曆' };
  if (code === 'credits_unknown') return { href: `#/settings${q({ class: classId, tab: 'credits' })}`, label: '到計算設定填學分' };
  if (/^(timetable|no_timetable)/.test(code)) return { href: `#/timetable${q({ date: item.date, class: classId })}`, label: '到課表' };
  if (code === 'leave' || code === 'attendance') return { href: `#/leave${q({ class: classId })}`, label: '到請假與缺曠' };
  return null;
}

export function fixLink(item, ctx) {
  const t = fixTarget(item, ctx);
  if (!t) return '';
  return t.action
    ? html` <button class="dash-link no-print" data-action="${t.action}">${t.label} ›</button>`
    : html` <a class="fix-link no-print" href="${t.href}">${t.label} ›</a>`;
}
