// 限班的缺曠代碼規則（#319，改「算不算」）：從匯入預覽指定的代碼只算在那一班，每份新檔案都要確認。
// 只補「看不懂」的格子：內建代碼與全校代碼對照認得的字，永遠照它們的意思。純函式。
import { buildAttendance, verifyAttendance, classifyCode, ATTENDANCE_TYPE_LABELS } from '../src/attendance/index.js';
import { eachDay, toDayNumber } from '../src/date.js';
import { matchStudents, rulesFor } from './attendance.js';
import { ruleStamp } from './rules.js';

const weekend = (iso) => ((toDayNumber(iso) + 3) % 7 + 7) % 7 >= 5;

/** 行事曆標的假日（含週末另外算） */
export function holidaysOf(data) {
  const marks = (data.school?.calendar?.dayMarks ?? []).filter((m) => m.type === 'holiday');
  return new Set(marks.flatMap((m) => (m.endDate && m.endDate > m.date ? eachDay(m.date, m.endDate) : [m.date])));
}

/**
 * 限班代碼規則套到這份檔案。why 為 null＝可以套用；unconfirmed＝這份檔案還沒確認；
 * offday＝這個代碼出現在假日或週末（學校的意思多半不同了），不套用。
 * @returns {Map<string, { rule, cls, why: string|null, records: object[] }>} key＝規則的 ruleStamp
 */
export function classCodeHits(data, analysis) {
  const base = analysis.base ?? analysis;
  const rules = rulesFor(data, base, 'code');
  const out = new Map();
  if (!rules.length) return out;
  const matched = matchStudents(data, base);
  const ok = new Set(base.ruleOk);
  const unknown = base.preview.records.filter((r) => !r.type && !r.duplicate);
  if (!unknown.length) return out;
  const holidays = holidaysOf(data);
  for (const rule of rules) {
    const records = unknown.filter((r) => r.code === rule.match && matched.get(r.studentKey)?.cls.classKey === rule.scope.classKey);
    if (!records.length) continue;
    const cls = matched.get(records[0].studentKey).cls;
    const why = records.some((r) => weekend(r.date) || holidays.has(r.date)) ? 'offday'
      : rule.once || ok.has(ruleStamp(rule)) ? null : 'unconfirmed';
    out.set(ruleStamp(rule), { rule, cls, why, records });
  }
  return out;
}

/** 學生鍵 → { 代碼: 假別 }：這份檔案可以套用的部分 */
function codeMapOf(data, analysis) {
  const out = {};
  for (const x of classCodeHits(data, analysis).values()) {
    if (x.why) continue;
    for (const r of x.records) (out[r.studentKey] ??= {})[x.rule.match] = x.rule.to;
  }
  return out;
}

/**
 * 套用限班代碼之後的解析結果（兩條驗算路徑各自套用）。沒有可套用的就回傳原本那一份。
 * 回傳的物件帶 base（原本那一份），規則或名單變了都從 base 重算。
 */
export function withClassCodes(data, imp, analysis) {
  const base = analysis.base ?? analysis;
  const codes = codeMapOf(data, base);
  if (!Object.keys(codes).length) return base;
  const typed = (r) => (!r.type ? codes[r.studentKey]?.[r.code] : undefined);
  const done = new Set();
  const records = base.preview.records.map((r) => {
    const type = typed(r);
    if (!type) return r;
    done.add(`${r.studentKey}|${r.date}|${r.period}`);
    return { ...r, type, typeLabel: ATTENDANCE_TYPE_LABELS[type] };
  });
  const preview = { ...base.preview, records, anomalies: base.preview.anomalies.filter((a) => !(a.code === 'unknown_code' && done.has(`${a.studentKey}|${a.date}|${a.period}`))) };
  const attendance = buildAttendance(preview, base.rules);
  const verification = verifyAttendance(imp.rows, preview, attendance, base.rules, !!imp.date1904, { sheetCells: base.file?.sheetCells, fillDown: !!imp.fillDown, codes, headers: imp.headers, skips: imp.skips });
  for (const s of attendance.students) s.verified = verification.studentOk[s.student.key] === true;
  return { ...base, preview, attendance, verification, codes, base };
}

/** 預覽要問的看不懂代碼：[{ key, cls, code, cells }]；已有限班規則、或本身認得的不列 */
export function unknownCodes(data, analysis) {
  const base = analysis.base ?? analysis;
  const matched = matchStudents(data, base);
  const ruled = new Set([...classCodeHits(data, { ...base, picks: [] }).values()].map((x) => `${x.rule.scope.classKey}|${x.rule.match}`));
  const out = new Map();
  for (const r of base.preview.records) {
    if (r.duplicate || classifyCode(r.code).type) continue;
    const cls = matched.get(r.studentKey)?.cls;
    const key = cls && `${cls.classKey}|${r.code}`;
    if (!key || ruled.has(key)) continue;
    if (!out.has(key)) out.set(key, { key, cls, code: r.code, cells: 0 });
    out.get(key).cells++;
  }
  return [...out.values()];
}
