// 扣除清單（使用者 2026-12-23）：每一筆標記可以單獨指定「這天算不算上課」（mark.actual：true＝扣）。
// 有指定時「只算授課」「到校都算」都照指定（使用者 2026-12-26：跟著正式算法），沒有就照各自的類別勾選；「照學分算」不扣任何日子。
// 第二套算法（crosscheck.js）刻意不引用本檔，自己另外寫一份同樣的規則。
import { periodKey } from './schedule.js';

/** 這個扣除原因在這個模式扣不扣。d＝session.deductions 的一項（或任何有 type、actual 的標記） */
export function isDeducted(d, mode, modeRules) {
  // 沒有課的節次（休業式下午）：不看類別勾選與單筆指定；「照學分算」照舊不扣
  if (d.noClass) return mode !== 'loose';
  if (mode !== 'loose' && typeof d.actual === 'boolean') return d.actual;
  return modeRules[mode].includes(d.type);
}

/** 清單上的這一筆和這個扣除原因是不是同一件事 */
function sameEntry(entry, session, d) {
  if (d.type !== entry.type) return false;
  if (session.date < entry.date || session.date > (entry.endDate ?? entry.date)) return false;
  const periods = entry.periods?.length ? entry.periods.map(periodKey) : null;
  if (periods && !periods.includes(session.period)) return false;
  // 固定沒有課的那一列只認自己那一種扣除原因
  if (entry.noClass || d.noClass) return !!entry.noClass && !!d.noClass;
  // 自動產生的始業式、休業式：名稱與來源由引擎決定，只認「自動」
  if (entry.auto) return !!d.auto;
  return !d.auto && d.scope === (periods ? 'period' : 'day') && (!entry.source || d.source === entry.source) && (!entry.label || d.label === entry.label);
}

/**
 * 清單上一筆項目對某一科的影響（看 mode 這一種算法）。
 * 同一節被兩筆扣到只算一次，算在第一筆扣除的那一筆上。
 * @param {{sessions:object[]}} subject computeClass 結果的一科
 * @param {object} entry { date, endDate?, periods?, type, label?, source?, auto? }
 * @returns {{ sessions: object[], deducted: object[], covered: object[], free: object[] }}
 *   sessions＝這筆碰得到的節次；deducted＝算在這一筆扣掉的；covered＝由另一筆扣掉的；free＝最後沒有扣（有上課）的
 */
export function entryImpact(subject, entry, modeRules, mode = 'narrow') {
  const out = { sessions: [], deducted: [], covered: [], free: [] };
  for (const s of subject?.sessions ?? []) {
    const i = s.deductions.findIndex((d) => sameEntry(entry, s, d));
    if (i < 0) continue;
    out.sessions.push(s);
    const by = s.deductions.findIndex((d) => isDeducted(d, mode, modeRules));
    if (by < 0) out.free.push(s);
    else if (by === i) out.deducted.push(s);
    else out.covered.push(s);
  }
  return out;
}
