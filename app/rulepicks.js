// 匯入缺曠預覽的修正規則（#319，DESIGN.md §43 第 1～3 點）：要確認的規則、看不懂的班名、疑似打錯的學號。
// 純函式，畫面與測試共用。使用者的選擇放在一份 choices 裡，按套用前不寫進資料：
//   { on: [確認的學生對應 ruleStamp], off: [這次不要用的班名對應 ruleStamp],
//     cls: { 班級寫法: { to, keep } }, same: { 鍵: { classKey, match, to, keep } }, code: { 'classKey|代碼': { classKey, match, to, keep } } }
import { classCodeHits, unknownCodes } from './classcodes.js';
import { classFinder, classRuleHits, fixedName, matchStudents, noOf, studentRuleHits, withFixes } from './attendance.js';
import { classRulesOf, classWriting, ruleConflict, ruleStamp, saveRule } from './rules.js';
import { cellCounts, classCells, surgeOf } from './ruleuse.js';
import { rosterWarnings } from '../src/import/clean.js';

export const noChoices = () => ({ on: [], off: [], cls: {}, same: {}, code: {} });

const without = (obj, key) => Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key));
const flip = (list, value, has) => (has ? [...new Set([...list, value])] : list.filter((x) => x !== value));

/** 勾／不勾一條清單裡的規則。level 3（改「是誰」）預設不勾；level 2（班名對應）預設勾，突然大量命中時要按過才算 */
export const toggleRule = (c, stamp, level, checked) => (String(level) === '3'
  ? { ...c, on: flip(c.on, stamp, checked) }
  : { ...c, off: flip(c.off, stamp, !checked), on: flip(c.on, stamp, checked) });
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
  const count = cellCounts(analysis);
  const usualHits = (r) => surgeOf(data, r.id, classCells(analysis, r.match, count)) == null;
  const who = [
    ...saved(classRuleHits(data, view)).filter((r) => !off.has(ruleStamp(r)) && (on.has(ruleStamp(r)) || usualHits(r))).map(ruleStamp),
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
 *   applied: Array<{ rule, cls, cells, on, surge }>,              // 班名對應（依你的規則整理）；surge＝這次格數比平常多很多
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
    const count = cellCounts(analysis);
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
      const cells = classCells(analysis, writing, count);
      if (x.why && x.why !== 'unconfirmed') { add(blocked, `${stamp}|${x.why}`, x, cells); continue; }
      add(applied, stamp, { rule: x.rule, cls: x.cls, surge: null }, cells);
      const usual = surgeOf(data, x.rule.id, cells);
      if (usual != null) applied.get(stamp).surge = { cells, usual };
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
  for (const [stamp, x] of applied) x.on = !off.has(stamp) && (!x.surge || on.has(stamp));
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

// ---- 名單匯入的班名對應（#319）

/** 名單匯入可以指定的班：名單上的、全校課表的、這個檔案裡讀到的 */
export function rosterClassOptions(data, roster) {
  const out = new Map();
  for (const c of data.classes) out.set(c.classKey, c.name);
  for (const [key, sc] of Object.entries(data.school?.classes ?? {})) if (!out.has(key)) out.set(key, sc.className);
  for (const g of roster.classes) if (g.classKey && !out.has(g.classKey)) out.set(g.classKey, g.name);
  return [...out].map(([classKey, name]) => ({ classKey, name }));
}

/**
 * 認不出班名的學生，照班名對應規則或這次指定併到那一班。不改動 data 與傳入的 roster。
 * @returns {{ roster: object, applied: Array<{ rule, cls, cells, on }>, unknown: Array<{ writing, cells, pick }> }}
 *   cells＝人數；roster.classes／problems／warnings 是併完之後的
 */
export function rosterAliases(data, roster, c = noChoices()) {
  const strangers = roster.unknown ?? [];
  const names = new Map(rosterClassOptions(data, roster).map((x) => [x.classKey, x.name]));
  const rules = new Map(classRulesOf(data).map((r) => [r.match, r]));
  const off = new Set(c.off);
  const applied = [];
  const unknown = [];
  const mapped = new Map();   // 班名寫法 → classKey
  for (const u of strangers) {
    const pick = c.cls[u.writing] ?? null;
    const rule = pick ? null : rules.get(u.writing);
    if (rule && names.has(rule.to)) {
      const on = !off.has(ruleStamp(rule));
      applied.push({ rule, cls: { name: names.get(rule.to) }, cells: u.students.length, on });
      if (on) mapped.set(u.writing, rule.to);
    } else {
      unknown.push({ writing: u.writing, cells: u.students.length, pick });
      if (pick && names.has(pick.to)) mapped.set(u.writing, pick.to);
    }
  }
  if (!mapped.size) return { roster, applied, unknown };
  const classes = roster.classes.map((g) => ({ ...g, students: [...g.students] }));
  const seen = new Set(classes.flatMap((g) => g.students.map((s) => s.studentNo).filter(Boolean)));
  const repeated = [];
  for (const u of strangers) {
    const key = mapped.get(u.writing);
    if (!key) continue;
    let group = classes.find((g) => g.classKey === key);
    for (const s of u.students) {
      if (s.studentNo && seen.has(s.studentNo)) { repeated.push({ where: `「${u.sheet}」${u.writing}`, reason: `學號 ${s.studentNo} 重複，沒有再讀一次`, classKey: key }); continue; }
      if (s.studentNo) seen.add(s.studentNo);
      if (!group) classes.push(group = { name: names.get(key), classKey: key, sheet: u.sheet, students: [], vacant: [] });
      group.students.push(s);
    }
  }
  const problems = [...roster.problems.filter((p) => !(p.writing && mapped.has(p.writing))), ...repeated];
  return { roster: { ...roster, classes, problems, warnings: rosterWarnings(classes) }, applied, unknown };
}

/** 套用名單時：勾了「以後都這樣」的班名記成規則（會改 data）。和現有班名衝突的不記 */
export function rememberRosterPicks(data, roster, c = noChoices()) {
  for (const u of roster.unknown ?? []) {
    const pick = c.cls[u.writing];
    if (!pick?.keep) continue;
    const rule = { kind: 'class', scope: { file: 'attendance' }, match: u.writing, to: pick.to };
    if (!ruleConflict(data, rule)) saveRule(data, { ...rule, from: { file: roster.fileName } });
  }
}
