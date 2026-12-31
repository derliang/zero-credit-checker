// 匯入缺曠預覽的修正規則（#319，DESIGN.md §43 第 1～3 點）：要確認的規則、看不懂的班名、疑似打錯的學號。
// 純函式，畫面與測試共用。使用者的選擇放在一份 choices 裡，按套用前不寫進資料：
//   { on: [確認的學生對應 ruleStamp], off: [這次不要用的班名對應 ruleStamp],
//     cls: { 班級寫法: { to, keep } }, same: { 鍵: { classKey, match, to, keep } }, code: { 'classKey|代碼': { classKey, match, to, keep } } }
import { classCodeHits, unknownCodes } from './classcodes.js';
import { classFinder, classRuleHits, fixedName, matchStudents, noOf, studentRuleHits, withFixes } from './attendance.js';
import { classWriting, ruleConflict, ruleStamp, saveRule } from './rules.js';

export const noChoices = () => ({ on: [], off: [], cls: {}, same: {}, code: {} });

const without = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
const flip = (list, value, has) => (has ? [...new Set([...list, value])] : list.filter((x) => x !== value));

/** 勾／不勾一條清單裡的規則。level 3（改「是誰」）預設不勾；level 2（班名對應）預設勾 */
export const toggleRule = (c, stamp, level, checked) => (String(level) === '3'
  ? { ...c, on: flip(c.on, stamp, checked) }
  : { ...c, off: flip(c.off, stamp, !checked) });
/** 看不懂的班名指給哪一班；預設「以後都這樣」（只改寫法的歸班） */
export const pickClass = (c, writing, to) => ({ ...c, cls: to ? { ...c.cls, [writing]: { to, keep: c.cls[writing]?.keep ?? true } } : without(c.cls, writing) });
/** 「記成同一位」／取消。改「是誰」，預設不記到以後 */
export const pickSame = (c, key, pick) => ({ ...c, same: pick ? { ...c.same, [key]: { ...pick, keep: c.same[key]?.keep ?? false } } : without(c.same, key) });
/** 看不懂的代碼指定假別。改「算不算」，預設不記到以後 */
export const pickCode = (c, key, to) => {
  const [classKey, ...rest] = key.split('|');
  return { ...c, code: to ? { ...c.code, [key]: { classKey, match: rest.join('|'), to, keep: c.code?.[key]?.keep ?? false } } : without(c.code ?? {}, key) };
};
export const keepPick = (c, group, key, keep) => (c[group][key] ? { ...c, [group]: { ...c[group], [key]: { ...c[group][key], keep } } } : c);

const picksOf = (c) => [
  ...Object.entries(c.cls).map(([match, x]) => ({ kind: 'class', match, to: x.to })),
  ...Object.values(c.same).map((x) => ({ kind: 'student', classKey: x.classKey, match: x.match, to: x.to })),
  ...Object.values(c.code ?? {}).map((x) => ({ kind: 'code', classKey: x.classKey, match: x.match, to: x.to })),
];

/** 一份檔案要帶給 withFixes 的 { ruleOk, picks } */
export function ruleChoices(data, analysis, c = noChoices()) {
  const picks = picksOf(c);
  const view = { ...analysis, picks, ruleOk: [] };
  const off = new Set(c.off);
  const on = new Set(c.on);
  const saved = (map) => [...map.values()].map((x) => x.rule).filter((r) => !r.once);
  const who = [
    ...saved(classRuleHits(data, view)).map(ruleStamp).filter((s) => !off.has(s)),
    ...saved(studentRuleHits(data, view)).map(ruleStamp).filter((s) => on.has(s)),
  ];
  // 限班代碼要先知道誰在哪一班
  const codes = saved(classCodeHits(data, { ...(view.base ?? view), picks, ruleOk: who })).map(ruleStamp).filter((s) => on.has(s));
  return { picks, ruleOk: [...new Set([...who, ...codes])].sort() };
}

const writingOf = (st) => classWriting(st.className || st.classCode || '');

/**
 * 預覽要列出的內容（一次看全部要匯入的檔）。cells＝受影響的格數。
 * @returns {{
 *   confirm: Array<{ rule, st, cls, student, cells, checked }>,  // 改「是誰」，每份檔案確認
 *   blocked: Array<{ rule, st?, cls, student?, why }>,            // 自動檢查擋下
 *   applied: Array<{ rule, cls, cells, on }>,                     // 班名對應（依你的規則整理）
 *   unknown: Array<{ writing, cells, pick }>,                     // 看不懂的班名
 *   similar: Array<{ key, st, cls, student, cells, pick, taken }>, // 名單沒有這個學號、同班有同名的人；taken＝不能記到以後的原因
 *   codes: Array<{ key, cls, code, cells, pick }>,                // 看不懂的代碼（限那一班）
 * }}
 */
export function ruleReview(data, items, c = noChoices()) {
  const confirm = new Map();
  const blocked = new Map();
  const applied = new Map();
  const unknown = new Map();
  const similar = new Map();
  const codes = new Map();
  const on = new Set(c.on);
  const off = new Set(c.off);
  const add = (map, key, entry, cells) => {
    const old = map.get(key);
    if (old) old.cells += cells;
    else map.set(key, { ...entry, cells });
  };
  for (const { analysis } of items) {
    const count = new Map();
    for (const r of analysis.preview.records) if (!r.duplicate) count.set(r.studentKey, (count.get(r.studentKey) ?? 0) + 1);
    const students = analysis.attendance.students.map((x) => x.student);
    const cellsOf = (list) => list.reduce((n, st) => n + (count.get(st.key) ?? 0), 0);
    for (const x of studentRuleHits(data, analysis).values()) {
      if (x.rule.once) continue;
      const stamp = ruleStamp(x.rule);
      if (!x.why || x.why === 'unconfirmed') add(confirm, stamp, { ...x, checked: on.has(stamp) }, cellsOf([x.st]));
      else add(blocked, `${stamp}|${x.why}`, x, cellsOf([x.st]));
    }
    for (const [writing, x] of classRuleHits(data, analysis)) {
      if (x.rule.once) continue;
      const stamp = ruleStamp(x.rule);
      const mine = students.filter((st) => [st.className, st.classCode].filter(Boolean).map(classWriting).includes(writing));
      if (!x.why || x.why === 'unconfirmed') add(applied, stamp, { rule: x.rule, cls: x.cls, on: !off.has(stamp) }, cellsOf(mine));
      else add(blocked, `${stamp}|${x.why}`, x, cellsOf(mine));
    }
    const noCodePicks = { ...(analysis.base ?? analysis), picks: (analysis.picks ?? []).filter((p) => p.kind !== 'code'), ruleOk: analysis.ruleOk };
    for (const x of classCodeHits(data, noCodePicks).values()) {
      const stamp = ruleStamp(x.rule);
      if (x.why === 'offday') add(blocked, `${stamp}|${x.why}`, x, x.records.length);
      else add(confirm, stamp, { rule: x.rule, cls: x.cls, checked: on.has(stamp) }, x.records.length);
    }
    for (const x of unknownCodes(data, noCodePicks)) add(codes, x.key, { key: x.key, cls: x.cls, code: x.code, pick: c.code?.[x.key] ?? null }, x.cells);
    // 底下兩項用「還沒做本次指定」的狀態算，選過的才不會從清單消失
    const bare = { ...analysis, picks: [] };
    const matched = matchStudents(data, bare);
    const classesFor = classFinder(data, bare);
    const ruled = studentRuleHits(data, bare);
    const hasRule = classRuleHits(data, bare);
    const inFileNos = new Set(students.map((st) => noOf(st.studentNo)).filter(Boolean));
    const known = new Set(data.classes.flatMap((cl) => (cl.students ?? []).map((s) => noOf(s.studentNo))).filter(Boolean));
    for (const st of students) {
      if (matched.has(st.key)) continue;
      const writing = writingOf(st);
      const inFile = classesFor(st);
      if (writing && !inFile.length && !hasRule.has(writing)) add(unknown, writing, { writing, pick: c.cls[writing] ?? null }, cellsOf([st]));
    }
    // 班級指定之後才看得出同班的同名者
    const withClass = { ...analysis, picks: (analysis.picks ?? []).filter((p) => p.kind === 'class') };
    const nowMatched = matchStudents(data, withClass);
    const nowClasses = classFinder(data, withClass);
    for (const st of students) {
      const no = noOf(st.studentNo);
      if (nowMatched.has(st.key) || !no || known.has(no) || ruled.has(st.key)) continue;
      const name = String(fixedName(data, st) ?? '').replace(/\s+/g, '');
      if (!name) continue;
      const hits = nowClasses(st).flatMap((cls) => (cls.students ?? [])
        .filter((s) => String(s.name ?? '').replace(/\s+/g, '') === name && noOf(s.studentNo) && !inFileNos.has(noOf(s.studentNo)))
        .map((student) => ({ cls, student })));
      if (hits.length !== 1) continue;
      const key = `${hits[0].cls.classKey}|${no}`;
      const taken = ruleConflict(data, { kind: 'student', scope: { classKey: hits[0].cls.classKey }, match: st.studentNo, to: hits[0].student.studentNo });
      add(similar, key, { key, st, ...hits[0], pick: c.same[key] ?? null, taken }, cellsOf([st]));
    }
  }
  return { confirm: [...confirm.values()], blocked: [...blocked.values()], applied: [...applied.values()], unknown: [...unknown.values()], similar: [...similar.values()], codes: [...codes.values()] };
}

/**
 * 套用時：勾了「以後都這樣」的指定記成規則（會改 data），那份檔案改用規則並記下已確認。
 * 回傳要匯入的項目（不改原本的預覽項目）。
 */
export function rememberPicks(data, items, c = noChoices()) {
  const keep = [
    ...Object.entries(c.cls).filter(([, x]) => x.keep).map(([match, x]) => ({ kind: 'class', match, to: x.to })),
    ...Object.values(c.same).filter((x) => x.keep).map((x) => ({ kind: 'student', classKey: x.classKey, match: x.match, to: x.to })),
    ...Object.values(c.code ?? {}).filter((x) => x.keep).map((x) => ({ kind: 'code', classKey: x.classKey, match: x.match, to: x.to })),
  ];
  if (!keep.length) return items;
  const same = (a, b) => a.kind === b.kind && a.match === b.match && a.to === b.to && (a.classKey ?? '') === (b.classKey ?? '');
  const saved = new Map();
  return items.map((it) => {
    if (it.skip) return it;
    const picks = it.imp.picks ?? [];
    const used = picks.filter((p) => keep.some((k) => same(k, p)) && usedBy(data, it.analysis, p));
    if (!used.length) return it;
    // 和現有規則衝突的不記（saveRule 會丟錯、整批套用中斷），那個指定照舊只用在這份匯入
    const made = used.filter((p) => {
      const id = JSON.stringify(p);
      if (saved.has(id)) return true;
      const rule = { kind: p.kind, scope: { file: 'attendance', ...(p.classKey ? { classKey: p.classKey } : {}) }, match: p.match, to: p.to };
      if (ruleConflict(data, rule)) return false;
      saved.set(id, ruleStamp(saveRule(data, { ...rule, from: { file: it.imp.fileName } })));
      return true;
    });
    if (!made.length) return it;
    const stamps = made.map((p) => saved.get(JSON.stringify(p)));
    const next = withFixes(it, {
      fillDown: !!it.imp.fillDown, seatMatch: !!it.imp.seatMatch,
      ruleOk: [...new Set([...(it.imp.ruleOk ?? []), ...stamps])].sort(),
      picks: picks.filter((p) => !made.includes(p)),
    });
    return { ...it, ...next };
  });
}

/** 這份檔案真的用得到這個指定（沒出現那個寫法或學號的檔案不記成規則來源） */
function usedBy(data, analysis, p) {
  const hits = p.kind === 'class' ? classRuleHits(data, analysis) : p.kind === 'code' ? classCodeHits(data, analysis) : studentRuleHits(data, analysis);
  return [...hits.values()].some((x) => x.rule.once && x.rule.match === p.match && x.rule.to === p.to && !x.why);
}
