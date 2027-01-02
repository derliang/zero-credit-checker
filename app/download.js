// 自訂下載（清單第 22 項，設計稿「下載報表」2026-12-28 核准）：
// 選報表（可複選）、格式（可複選）、學生、科目、檔案怎麼分，先算出會產生哪些檔案，再一次產生。
// 只負責規劃與產生檔案，不碰畫面；畫面在 views/downloaddlg.js，按鈕接線在 main.js。
import {
  buildWarningSlip, renderWarningDocx, renderWarningXlsx, buildSubjectReport, renderDocx, renderXlsx,
  buildSummary, renderSummaryDocx, renderSummaryXlsx, captureDocx, buildDocxSections, captureXlsx, mergeXlsx,
  createZip, fileNamePart, uniqueFileNames, dataFingerprint, printDocument, MIME,
} from '../src/report/index.js';
import { buildBrief, renderBriefDocx, renderBriefXlsx } from '../src/report/brief.js';
import { dataAsOf } from './views/movenote.js';
import { formatShortDate } from '../src/report/model.js';
import { ITEMS, cleanOmit } from '../src/report/items.js';
import { engineInput, formalResult } from './model.js';
import { compareSubjects } from '../src/subject-order.js';
import { overturnedSubjects } from './decisionlist.js';
import { reportOptions, decisionExtra, reportDatesText } from './report.js';
import { homeroomOf } from './homeroom.js';
import { drain } from './busy.js';

export const REPORT_KINDS = [['slip', '預警單'], ['evidence', '缺課明細表'], ['summary', '各科總表'], ['class', '班級總表'], ['school', '全校總表'], ['todo', '待處理清單']];
export const FORMATS = [['docx', 'Word'], ['xlsx', 'Excel'], ['pdf', 'PDF']];
export const SPLITS = [['student', '一人一檔（多科合併）'], ['student-subject', '一人一科一檔'], ['one', '合併成一檔']];
/** 依勾選的學生與科目產生的；其餘（班級總表、全校總表、待處理清單）不受學生、科目、分法影響 */
export const PER_STUDENT = ['slip', 'evidence', 'summary'];
/** 沒有的格式：全校總表沒有 Excel，待處理清單沒有 Word */
const NO_FORMAT = { school: ['xlsx'], todo: ['docx'] };
export const hasFormat = (kind, format) => !NO_FORMAT[kind]?.includes(format);
const KIND_NAME = Object.fromEntries(REPORT_KINDS);
const FORMAT_NAME = Object.fromEntries(FORMATS);
/** 「超標」＝已達 1/3、預警、提醒（設計稿：周八德只到提醒也算） */
export const OVER = new Set(['reached', 'near', 'remind']);
const RANK = { reached: 0, near: 1, remind: 2, safe: 3, no_sessions: 4, held: 5 };
export const DEFAULT_PREFS = Object.freeze({ reports: ['slip'], formats: ['docx'], subjectMode: 'all', subjects: [], split: 'student' });
/** 缺課明細表的版本（#517）與範圍（#524，預設只出已達 1/3）、PDF 分檔（#514）、簡要版簽收欄（預設不印）、其他清單 */
export const LEVELS = [['reached', '已達 1/3'], ['near', '預警'], ['remind', '提醒']];
export const VERSIONS = [['brief', '簡要（一頁通知）'], ['full', '詳細（申訴、要證據時用）']];
export const EXTRAS = [['review', '複核清單', 'xlsx'], ['decisions', '人工決定清單', 'csv'], ['rolldiff', '缺曠補登差異清單', 'csv']];
const moreDefaults = () => ({ version: 'brief', levels: ['reached'], pdfSplit: true, sign: false, extra: [] });
const moreOf = (p) => ({
  version: p.version === 'full' ? 'full' : 'brief',
  levels: Array.isArray(p.levels) ? LEVELS.map(([k]) => k).filter((k) => p.levels.includes(k)) : ['reached'],
  pdfSplit: p.pdfSplit !== false,
  sign: p.sign === true,
  extra: Array.isArray(p.extra) ? EXTRAS.map(([k]) => k).filter((k) => p.extra.includes(k)) : [],
});
/** 有沒有依班分開。沒記過的：原本的「全部合成一份」是不分班，其他分法本來就依班放資料夾 */
export const byClassOf = (prefs) => prefs.byClass ?? prefs.split !== 'one';
/** 取消勾選的條項，只留認得的（#260） */
const omitOf = (omit) => Object.fromEntries(Object.keys(ITEMS).map((k) => [k, cleanOmit(k, omit?.[k])]).filter(([, v]) => v.length));

/** 上次的選擇：同一學期才沿用（報表、格式、科目、分法）；學生每次都不預選（#502） */
export function downloadPrefs(data) {
  const p = data.settings?.downloadPrefs;
  if (!p || p.term !== (data.semester?.label ?? '')) return { ...DEFAULT_PREFS, reports: [...DEFAULT_PREFS.reports], formats: [...DEFAULT_PREFS.formats], subjects: [], byClass: true, omit: {}, ...moreDefaults() };
  const pickIn = (list, all, dflt) => { const ok = (Array.isArray(list) ? list : []).filter((x) => all.some(([k]) => k === x)); return ok.length ? ok : [...dflt]; };
  return {
    reports: pickIn(p.reports, REPORT_KINDS, DEFAULT_PREFS.reports),
    formats: pickIn(p.formats, FORMATS, DEFAULT_PREFS.formats),
    subjectMode: p.subjectMode === 'pick' ? 'pick' : 'all',
    subjects: Array.isArray(p.subjects) ? p.subjects.map(String) : [],
    split: SPLITS.some(([k]) => k === p.split) ? p.split : DEFAULT_PREFS.split,
    byClass: byClassOf(p),
    omit: omitOf(p.omit),
    ...moreOf(p),
  };
}
export function savePrefs(data, prefs) {
  data.settings.downloadPrefs = { term: data.semester?.label ?? '', reports: [...prefs.reports], formats: [...prefs.formats], subjectMode: prefs.subjectMode, subjects: [...prefs.subjects], split: prefs.split, byClass: byClassOf(prefs), omit: omitOf(prefs.omit), ...moreOf(prefs) };
}

export const levelOf = (sr, mode, variant) => (sr.hold?.length ? 'held' : sr.modes[mode][variant].level);
export const studentKey = (cls, st) => `${cls.id}:${st.student.id}`;

/**
 * 視窗裡的名單：依班分組，每位學生標出超標科目與最嚴重的等級。
 * @param {Array<{cls, result}>} parts 範圍內每一班與計算結果
 */
export function dialogRoster(parts, mode, variant) {
  return parts.filter((p) => p.result && !p.result.error).map(({ cls, result }) => ({
    cls, result,
    students: [...result.students].sort((a, b) => (a.student.seat ?? 999) - (b.student.seat ?? 999)).map((st) => {
      const over = st.subjects.filter((sr) => OVER.has(levelOf(sr, mode, variant)));   // 科目照共用順序
      const top = over.map((sr) => levelOf(sr, mode, variant)).sort((a, b) => RANK[a] - RANK[b])[0] ?? 'safe';
      return { key: studentKey(cls, st), st, over: st.pendingVerify ? [] : over.map((sr) => sr.subject), levels: new Map(over.map((sr) => [sr.subject, levelOf(sr, mode, variant)])), level: st.pendingVerify ? 'pending' : top };
    }),
  }));
}

/** 有超標科目的學生（缺曠待驗算的不算） */
export const overKeys = (roster) => roster.flatMap((g) => g.students.filter((s) => s.over.length).map((s) => s.key));

/**
 * 快速複選（#502）：範圍（all、1、2、3 年級）和狀態（reached、near、remind）都符合的才勾；
 * 只按一排就只照那一排，兩排都沒按就不勾任何人。
 */
export function quickKeys(roster, range = [], status = []) {
  if (!range.length && !status.length) return [];
  const inRange = (g) => !range.length || range.includes('all') || range.includes(String(g.grade));
  return roster.filter(inRange).flatMap((g) => g.students.filter((s) => !status.length || status.includes(s.level)).map((s) => s.key));
}

/** 只留一位學生的名單（key 空字串＝全部照舊），給「每科幾位超標」計數用 */
export const onlyStudent = (roster, key) => (key ? roster.map((g) => ({ ...g, students: g.students.filter((s) => s.key === key) })) : roster);

/**
 * 科目清單與每科幾位超標（算範圍內所有學生，不只勾選的）。
 * 有人超標的科目排前面，各組內照共用的科目順序（各班學分不同時只照固定順序）。
 */
export function subjectStats(roster) {
  const count = new Map();
  const credits = new Map();
  let mixedCredits = false;
  for (const g of roster) {
    for (const s of g.result.subjects ?? []) {
      if (!credits.has(s.subject)) credits.set(s.subject, s.credits);
      else if (credits.get(s.subject) !== s.credits) mixedCredits = true;
      if (!count.has(s.subject)) count.set(s.subject, 0);
    }
    for (const s of g.students) for (const subj of s.over) count.set(subj, (count.get(subj) ?? 0) + 1);
  }
  const creditsOf = mixedCredits ? null : (x) => credits.get(x);
  return [...count].map(([subject, over]) => ({ subject, over }))
    .sort((a, b) => (b.over > 0) - (a.over > 0) || compareSubjects(a.subject, b.subject, creditsOf));
}

/** 一位學生、一種報表要放哪些科目。沒有可放的科目就不產生檔案（不出空白檔） */
export function subjectsFor(stEntry, kind, prefs, mode) {
  const chosen = prefs.subjectMode === 'pick' ? new Set(prefs.subjects) : null;
  // 缺課明細表預設只出已達 1/3 的科目（#524）；預警單、各科總表照舊包含提醒與預警
  if (!chosen) return kind === 'evidence' && prefs.levels ? stEntry.over.filter((x) => prefs.levels.includes(stEntry.levels.get(x))) : [...stEntry.over];
  if (kind !== 'summary') return stEntry.over.filter((x) => chosen.has(x));
  // 各科總表：勾了但沒有超標、有缺課的科目也照實列出
  if (stEntry.level === 'pending') return [];
  const has = new Set(stEntry.st.subjects.filter((sr) => !sr.hold?.length && (stEntry.over.includes(sr.subject) || sr.modes[mode].noExclusion.numerator > 0)).map((sr) => sr.subject));
  return stEntry.st.subjects.map((sr) => sr.subject).filter((x) => chosen.has(x) && has.has(x));
}

const seat2 = (seat) => (seat == null || seat === '' ? '' : String(seat).padStart(2, '0'));
const subjText = (list) => (list.length === 1 ? list[0] : `${list[0]}等${list.length}科`);
const joinShort = (list, max = 4) => (list.length <= max ? list.join('、') : `${list.slice(0, max).join('、')}等 ${list.length} 科`);

/**
 * 規劃要產生的檔案（還不產生內容）。
 * @param {ReturnType<typeof dialogRoster>} roster
 * @param {Set<string>|string[]} selected 勾選的學生 key
 * @param {object} prefs reports, formats, subjectMode, subjects, split
 * @param {{ mode, scopeName?, day?, trial?, term?, classes?: {cls, result}[], todoName? }} ctx
 *   classes＝可以出班級總表的班（有缺曠紀錄、結果不是暫定的）
 */
export function planDownload(roster, selected, prefs, ctx) {
  const sel = new Set(selected);
  const { mode, scopeName = '', day = '', trial = false, term = '', classes = [], todoName = scopeName } = ctx;
  const perStudent = prefs.reports.filter((k) => PER_STUDENT.includes(k));
  const units = [];
  const people = [];
  const held = [];
  const blocked = new Set();
  let skipped = 0;
  let skipExample = null;
  const chosen = prefs.subjectMode === 'pick' ? prefs.subjects : null;
  for (const g of roster) {
    for (const s of g.students) {
      if (!sel.has(s.key)) continue;
      // 課表不完整的班：結果是暫定的，任何報表都不放
      if (s.st.blocked) { blocked.add(`${g.cls.name}（${s.st.blocked}）`); continue; }
      for (const sr of s.st.subjects) if (sr.hold?.length && (!chosen || chosen.includes(sr.subject))) held.push(`${s.st.student.name ?? ''} ${sr.subject}`);
      const per = {};
      for (const kind of perStudent) per[kind] = subjectsFor(s, kind, prefs, mode);
      const any = Object.values(per).some((x) => x.length);
      people.push({ entry: s, cls: g.cls, result: g.result, per, any });
      if (chosen) {
        const got = new Set(Object.values(per).flat());
        const miss = chosen.filter((x) => !got.has(x));
        skipped += miss.length;
        if (miss.length && !skipExample) skipExample = { name: s.st.student.name ?? '', subject: miss[0] };
      }
    }
  }
  const byClass = byClassOf(prefs);
  const brief = prefs.version === 'brief';
  for (const kind of prefs.reports) {
    if (kind === 'class') { for (const g of classes) units.push({ kind, cls: g.cls, result: g.result, entries: [] }); continue; }
    if (kind === 'school' || kind === 'todo') { units.push({ kind, cls: null, entries: [] }); continue; }
    if (prefs.split === 'one') {
      // 合併成一檔：依班分開＝每班一個合併檔；不分班＝全部一個檔
      const entries = people.filter((p) => p.per[kind].length).map((p) => ({ ...p, subjects: p.per[kind] }));
      const groups = byClass ? [...new Set(entries.map((e) => e.cls))].map((cls) => [cls, entries.filter((e) => e.cls === cls)]) : [[null, entries]];
      for (const [cls, list] of groups) if (list.length) units.push({ kind, cls, merged: true, entries: list, ...(kind === 'evidence' && brief ? { brief } : {}) });
      continue;
    }
    for (const p of people) {
      const list = p.per[kind];
      if (!list.length) continue;
      if (kind === 'evidence' && brief) units.push({ kind, cls: p.cls, brief, entries: [{ ...p, subjects: list }] });   // 一位學生一張（#517）
      else if (prefs.split === 'student-subject') for (const subj of list) units.push({ kind, cls: p.cls, entries: [{ ...p, subjects: [subj] }] });
      else units.push({ kind, cls: p.cls, entries: [{ ...p, subjects: list }] });
    }
  }
  const mark = trial ? '(參考試算)' : '';
  const files = [];
  for (const u of units) {
    for (const format of prefs.formats) {
      if (!hasFormat(u.kind, format)) continue;
      let name;
      const stamp = day ? `_${day}` : '';
      if (u.kind === 'class') name = `${KIND_NAME.class}${mark}_${fileNamePart(u.cls.name)}${stamp}.${format}`;
      else if (u.kind === 'school') name = `${KIND_NAME.school}_${fileNamePart(term)}${stamp}.${format}`;
      else if (u.kind === 'todo') name = `${KIND_NAME.todo}_${fileNamePart(todoName)}${stamp}.${format}`;
      else if (!u.merged) {
        const { st } = u.entries[0].entry;
        name = `${u.brief ? '缺課通知' : KIND_NAME[u.kind]}${mark}_${fileNamePart(u.cls.name)}_${seat2(st.student.seat)}_${fileNamePart(st.student.name)}_${fileNamePart(subjText(u.entries[0].subjects))}.${format}`;
      } else {
        name = `${u.brief ? '缺課通知' : KIND_NAME[u.kind]}${mark}_${fileNamePart(u.cls ? u.cls.name : scopeName)}_${u.entries.length}位學生${day ? `_${day}` : ''}.${format}`;
      }
      files.push({ unit: u, format, folder: byClass && u.cls ? fileNamePart(u.cls.name) : null, name });
    }
  }
  const byKind = Object.fromEntries(prefs.reports.map((k) => [k, units.filter((u) => u.kind === k).length]));
  return { brief, units, files, people: people.filter((p) => p.any), selectedCount: sel.size, byKind, skipped, skipExample, chosen, held, blocked: [...blocked], omit: omitOf(prefs.omit), sign: !!prefs.sign, extras: EXTRAS.filter(([k]) => prefs.extra?.includes(k)),
    noEvidence: perStudent.includes('evidence') && !chosen && prefs.levels ? people.filter((p) => !p.per.evidence.length).length : 0 };
}

/** 視窗下方的一句話：會產生幾份 */
export function planSummary(plan, prefs) {
  const n = plan.selectedCount;
  const perStudent = prefs.reports.filter((k) => PER_STUDENT.includes(k));
  const rest = prefs.reports.filter((k) => !PER_STUDENT.includes(k));
  const extras = (plan.extras ?? []).map(([, name]) => name);
  if (!prefs.reports.length) return extras.length ? { line: extras.join('＋'), note: '' } : { line: '還沒有勾報表', note: '' };
  if (!n && !rest.length) return { line: '還沒有勾學生', note: '' };
  if (!prefs.formats.length) return { line: '還沒有勾格式', note: '' };
  if (perStudent.length && prefs.subjectMode === 'pick' && !prefs.subjects.length) return { line: '還沒有勾科目', note: '' };
  const subj = plan.chosen ? joinShort(plan.chosen) : '達提醒門檻的科目';
  const kinds = prefs.reports.map((k) => `${KIND_NAME[k]} ${plan.byKind[k]} 份`).join('＋');
  const fmt = prefs.formats.map((f) => FORMAT_NAME[f]).join('＋');
  const line = `${perStudent.length ? `${n} 位學生・${subj}・${kinds}（${fmt}）` : `${kinds}（${fmt}）`}${extras.length ? `＋${extras.join('＋')}` : ''}`;
  const notes = [];
  const files = plan.files.filter((f) => f.format !== 'pdf');
  const pdf = plan.files.filter((f) => f.format === 'pdf');
  for (const k of rest) {
    const none = prefs.formats.filter((f) => !hasFormat(k, f));
    if (none.length) notes.push(`${KIND_NAME[k]}沒有 ${none.map((f) => FORMAT_NAME[f]).join('、')}${prefs.formats.length === none.length ? '，這次不會產生' : ''}。`);
  }
  if (rest.includes('class') && !plan.byKind.class) notes.push('沒有缺曠紀錄或結果暫定的班不出班級總表。');
  if (perStudent.length && !n) notes.push('沒有勾學生，依學生的報表不會產生。');
  if (plan.noEvidence) notes.push(`另有 ${plan.noEvidence} 位學生沒有${prefs.levels.length === 1 && prefs.levels[0] === 'reached' ? '已達 1/3 的' : '符合範圍的'}科目，不出缺課明細表。`);
  if (plan.blocked?.length) notes.push(`${joinShort(plan.blocked, 3).replace(/ 科$/, ' 班')}的結果是暫定的，不會放進檔案，補齊課表後再下載。`);
  if (!plan.files.length) { if (!plan.blocked?.length && n && perStudent.length) notes.push('勾選的學生和科目沒有達提醒門檻，也沒有缺課紀錄，不會產生檔案。'); }
  else {
    if (plan.chosen && plan.people.length >= 2 && plan.people.length <= 6) notes.push(plan.people.map((p) => `${p.entry.st.student.name ?? ''}：${[...new Set(Object.values(p.per).flat())].join('、')}`).join('　') + '。');
    if (plan.skipped > 0) notes.push(`勾了但沒達提醒門檻的組合不會產生空白檔${plan.skipExample ? `，例如${plan.skipExample.name}的${plan.skipExample.subject}` : ''}。`);
    if (plan.held.length) notes.push(`${joinShort(plan.held, 3).replace(/ 科$/, ' 項')}暫停判定，不會放進檔案，處理後再下載。`);
    if (files.length) notes.push(files.length === 1 ? `只有一份時直接下載 ${FORMAT_NAME[files[0].format]} 檔，不壓縮。` : `共 ${files.length} 個檔，下載一個 zip${files.some((f) => f.folder) ? '，每班一個資料夾' : ''}。`);
    const pdfKinds = new Set(pdf.filter((f) => f.unit.kind !== 'school').map((f) => f.unit.kind)).size;
    if (pdfKinds > 1 && prefs.pdfSplit) notes.push(`PDF 依報表種類分開，依序開 ${pdfKinds} 次列印視窗，每次選「另存為 PDF」。`);
    else if (pdfKinds) notes.push('PDF 合併成一個檔，按下載後開列印視窗，選「另存為 PDF」。');
    if (pdf.some((f) => f.unit.kind === 'school')) notes.push(`全校總表的 PDF ${pdf.some((f) => f.unit.kind !== 'school') ? '另開一次列印視窗' : '開列印視窗後選「另存為 PDF」'}。`);
    // 各科總表：勾了但沒有人超標的科目也照實列出（設計稿改進 C，接在份數後面）
    if (plan.chosen && prefs.reports.includes('summary')) {
      const overAny = new Set(plan.people.flatMap((p) => p.entry.over));
      const quiet = [...new Set(plan.people.flatMap((p) => p.per.summary ?? []))].filter((x) => !overAny.has(x));
      if (quiet.length) notes.push(`${joinShort(quiet, 3)}沒達提醒門檻也可以勾，總表會照實列出缺課節數。`);
    }
  }
  return { line, note: notes.join('') };
}

/**
 * 依規劃產生檔案內容。回傳 { file: {bytes, fileName, mime} | null, made, failed: [{name, message}], prints }
 * prints＝格式 'pdf' 的部分，不算在 file／made 裡。PDF 靠瀏覽器列印另存：
 * [{ name, specs }] 是版面規格，全部接起來用 printDocument 併成一個分頁檔；[{ name, html }]（全校總表）是做好的列印頁。
 * @param {object} data 整份資料（報表抬頭、學校名稱、學期）
 * @param {{ mode, variant, now?: Date, today: string, scopeName, zipName,
 *   school?: (format: 'docx'|'html') => Uint8Array|string, todo?: (format: 'xlsx'|'docx') => Uint8Array|object }} ctx
 *   school、todo 由呼叫端提供（它們要整個畫面的狀態）
 */
export const buildDownload = (data, plan, ctx) => drain(buildDownloadSteps(data, plan, ctx));

/** 同 buildDownload，但每做一份（合併檔每做一位學生）先 yield 進度（#506） */
export function* buildDownloadSteps(data, plan, ctx) {
  const now = ctx.now ?? new Date();
  const failed = [];
  const perClass = new Map();
  const shared = (cls) => {
    if (!perClass.has(cls.id)) {
      const input = engineInput(data, cls);
      perClass.set(cls.id, { input, fingerprint: dataFingerprint(input) });
    }
    return perClass.get(cls.id);
  };
  const dd = reportDatesText(data, formatShortDate);
  const label = (e, withClass) => `${withClass ? e.cls.name : ''}${seat2(e.entry.st.student.seat)}${e.entry.st.student.name ?? ''}`;

  /** 一位學生、一種報表的各份（預警單、總表一份；缺課明細表每科一份），回傳 [{ label, render(format) }] */
  const pieces = (kind, e, withClass) => {
    const { st } = e.entry;
    const who = `${e.cls.name} ${st.student.seat ?? ''} 號 ${st.student.name ?? ''}`;
    if (kind === 'slip') {
      const model = buildWarningSlip(formalResult(data, e.cls, e.result), {
        studentId: st.student.id, mode: ctx.mode, variant: ctx.variant, subjects: e.subjects,
        className: e.cls.name, termLabel: data.semester?.label ?? '',
        homeroom: homeroomOf(data, e.cls),
        actualCourses: e.cls.actualCourses,
        generatedAt: ctx.today, semester: data.semester, overturned: overturnedSubjects(data, e.cls.id), dataDates: dd, schoolNote: data.settings?.warningNote, omit: plan.omit?.slip,
      });
      if (!model.subjects.length) return [];
      return [{ label: label(e, withClass), who, render: (f) => (f === 'docx' ? renderWarningDocx(model) : renderWarningXlsx(model)) }];
    }
    if (kind === 'summary') {
      const base = reportOptions(data, e.cls, st.student.id, undefined, undefined, shared(e.cls).input);
      const { subject: _j, sections: _x, ...opts } = base;
      const result = formalResult(data, e.cls, e.result);
      const model = buildSummary(result, { ...opts, ...shared(e.cls), ...decisionExtra(data, e.cls, result, [st.student.id], ctx.mode), generatedAt: now.toISOString(), mode: ctx.mode, studentId: st.student.id, subjects: e.subjects, omit: plan.omit?.summary });
      if (!model.rows.length && !model.details.length && !(model.warned ?? []).length) return [];
      return [{ label: label(e, withClass), who, render: (f) => (f === 'docx' ? renderSummaryDocx(model) : renderSummaryXlsx(model)) }];
    }
    if (plan.brief && kind === 'evidence') {
      // 簡要版：一位學生一張（#517）
      const model = buildBrief(formalResult(data, e.cls, e.result), {
        studentId: st.student.id, subjects: e.subjects, mode: ctx.mode, variant: ctx.variant, sign: plan.sign,
        schoolName: reportOptions(data, e.cls, st.student.id, undefined, undefined, shared(e.cls).input).schoolName,
        termLabel: data.semester?.label ?? '', className: e.cls.name, homeroom: homeroomOf(data, e.cls), actualCourses: e.cls.actualCourses,
        through: dataAsOf(data, [e.cls]).date, generatedAt: ctx.today, fingerprint: shared(e.cls).fingerprint,
      });
      return [{ label: label(e, withClass), who, render: (f) => (f === 'docx' ? renderBriefDocx(model) : renderBriefXlsx(model)) }];
    }
    // 缺課明細表：每科一份
    return e.subjects.map((subject) => {
      const result = formalResult(data, e.cls, e.result);
      const model = buildSubjectReport(result, { ...reportOptions(data, e.cls, st.student.id, subject, undefined, shared(e.cls).input), ...shared(e.cls), ...decisionExtra(data, e.cls, result, [st.student.id], ctx.mode), generatedAt: now.toISOString(), mode: ctx.mode, omit: plan.omit?.evidence });
      if (!model.checksOk) throw new Error(`${st.student.name ?? ''} ${subject}報表自我核對不一致`);
      return { label: `${withClass || e.entries > 1 ? label(e, withClass) : ''}${subject}`, who: `${who} ${subject}`, render: (f) => (f === 'docx' ? renderDocx(model) : renderXlsx(model)) };
    });
  };

  const out = [];
  const prints = [];
  /** 班級總表／全校總表／待處理清單：一份就是一個檔 */
  const whole = (f) => {
    const u = f.unit;
    const name = f.name.replace(/\.[a-z]+$/, '');
    if (u.kind === 'school') {
      if (f.format === 'pdf') prints.push({ name, html: ctx.school('html') });
      else out.push({ name: f.name, data: ctx.school('docx'), format: f.format, plain: f.name });
      return;
    }
    if (u.kind === 'todo') {
      if (f.format === 'pdf') prints.push({ kind: u.kind, name, specs: [captureDocx(() => ctx.todo('docx'))] });
      else out.push({ name: f.name, data: ctx.todo('xlsx'), format: f.format, plain: f.name });
      return;
    }
    const { subject: _j, sections: _x, studentId: _s, ...opts } = reportOptions(data, u.cls, undefined, undefined, undefined, shared(u.cls).input);
    const result = formalResult(data, u.cls, u.result);
    const model = buildSummary(result, { ...opts, ...shared(u.cls), ...decisionExtra(data, u.cls, result, (result.students ?? []).map((x) => x.student.id), ctx.mode), generatedAt: now.toISOString(), mode: ctx.mode, omit: plan.omit?.class });
    if (f.format === 'pdf') { prints.push({ kind: u.kind, name, specs: [captureDocx(() => renderSummaryDocx(model))] }); return; }
    const path = f.folder ? `${f.folder}/${f.name}` : f.name;
    out.push({ name: path, data: f.format === 'docx' ? renderSummaryDocx(model) : renderSummaryXlsx(model), format: f.format, plain: f.name });
  };
  const total = plan.files.length;
  for (const [i, f] of plan.files.entries()) {
    const u = f.unit;
    const step = (more = '') => ({ text: `正在產生第 ${i + 1}／${total} 份${more}：${f.name}`, done: i, total });
    yield step();
    if (!PER_STUDENT.includes(u.kind)) {
      try { whole(f); } catch (err) { failed.push({ name: f.name, message: err.message }); }
      continue;
    }
    const many = u.entries.length > 1;
    const list = [];
    for (const [j, e] of u.entries.entries()) {
      if (many && j) yield step(`（第 ${j + 1}／${u.entries.length} 位學生）`);
      if (e.entry.st.pendingVerify) { failed.push({ name: e.entry.st.student.name ?? '', message: `缺曠待驗算（${e.entry.st.pendingVerify}）` }); continue; }
      try { list.push(...pieces(u.kind, { ...e, entries: u.entries.length }, !!u.merged && !u.cls)); } catch (err) { failed.push({ name: e.entry.st.student.name ?? '', message: err.message }); }
    }
    if (!list.length) continue;
    if (f.format === 'pdf') {
      try { prints.push({ kind: u.kind, name: f.name.replace(/\.pdf$/, ''), specs: list.map((p) => captureDocx(() => p.render('docx'))) }); } catch (err) { failed.push({ name: f.name, message: err.message }); }
      continue;
    }
    let bytes;
    try {
      if (list.length === 1 && !many) bytes = list[0].render(f.format);
      else if (f.format === 'docx') bytes = buildDocxSections(list.map((p) => captureDocx(() => p.render('docx'))), { title: f.name.replace(/\.docx$/, ''), created: now.toISOString() });
      else bytes = mergeXlsx(list.map((p) => ({ label: p.label, book: captureXlsx(() => p.render('xlsx')) })), { title: f.name.replace(/\.xlsx$/, ''), created: now.toISOString() });
    } catch (err) { failed.push({ name: f.name, message: err.message }); continue; }
    out.push({ name: f.folder ? `${f.folder}/${f.name}` : f.name, data: bytes, format: f.format, plain: f.name });
  }
  // 其他清單（#524）：格式固定，和報表一起打包
  for (const x of ctx.extras ?? []) out.push({ name: x.name, data: x.data, format: x.format, plain: x.name });
  const names = uniqueFileNames(out.map((x) => x.name));
  out.forEach((x, i) => { x.name = names[i]; });
  if (!out.length) return { file: null, made: 0, failed, prints };
  const file = out.length === 1
    ? { bytes: out[0].data, fileName: out[0].plain, mime: MIME[out[0].format] ?? 'text/csv;charset=utf-8' }
    : { bytes: createZip(out.map((x) => ({ name: x.name, data: x.data })), now), fileName: ctx.zipName, mime: 'application/zip' };
  return { file, made: out.length, failed, prints };
}

/** zip 名稱：報表_學期_範圍_日期.zip */
/** 版面規格併成一個列印頁（一人一檔的 PDF 也併成一個分頁檔，使用者 2026-12-31 選 2A） */
export function mergedPrint(prints, fileName) {
  const list = prints.filter((p) => p.specs);
  if (!list.length) return null;
  const name = list.length === 1 ? list[0].name : fileName.replace(/\.zip$/, '');
  return { name, html: printDocument(list.flatMap((p) => p.specs), { title: name }) };
}

/** PDF 依報表種類分開（#514）：一種一個列印頁，依序開列印視窗 */
export function splitPrints(prints, fileName) {
  const kinds = [...new Set(prints.filter((p) => p.specs).map((p) => p.kind))];
  if (kinds.length < 2) return [mergedPrint(prints, fileName)].filter(Boolean);
  const base = fileName.replace(/\.zip$/, '').replace(/^報表/, '');
  return kinds.map((kind) => {
    const name = `${KIND_NAME[kind]}${base}`;
    return { name, html: printDocument(prints.filter((p) => p.specs && p.kind === kind).flatMap((p) => p.specs), { title: name }) };
  });
}

export const zipNameOf = (termLabel, scopeName, day, trial) => `報表${trial ? '(參考試算)' : ''}_${fileNamePart(termLabel)}_${fileNamePart(scopeName)}_${day}.zip`;
