// 已達、預警學分占本學期學分（DESIGN.md §53.3 V11）：學生頁的圖和預警單的那一行共用，只整理引擎結果。
/** 已達、預警學分占本學期學分，與學期缺課比例（V11）。暫停判定的科目不算已達或預警，也不進缺課比例 */
export function creditShare(result, st, mode, variant) {
  const credits = new Map(result.subjects.map((s) => [s.subject, s.credits]));
  const out = { reached: [], near: [], rows: [], total: 0, missed: 0, lessons: 0, unknown: [], held: [] };
  for (const sr of st.subjects) {
    const c = credits.get(sr.subject);
    const m = sr.hold?.length ? null : sr.modes[mode][variant];
    if (m) { out.missed += m.numerator; out.lessons += m.total; } else out.held.push(sr.subject);
    const level = m?.level === 'reached' || m?.level === 'near' ? m.level : m ? 'other' : 'held';
    out.rows.push({ subject: sr.subject, credits: c ?? null, level });
    if (!(c > 0)) { out.unknown.push(sr.subject); continue; }
    out.total += c;
    if (level === 'reached' || level === 'near') out[level].push({ subject: sr.subject, credits: c });
  }
  const sum = (list) => list.reduce((n, x) => n + x.credits, 0);
  out.reachedCredits = sum(out.reached);
  out.nearCredits = sum(out.near);
  return out;
}
