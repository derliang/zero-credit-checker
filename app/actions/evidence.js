// 重現報表（#329）與原始檔核對（#310）的動作（#324）
import { importError } from '../../src/import/common.js';
import { sha256Hex } from '../../src/import/rev.js';
import { ENGINE_VERSION } from '../../src/index.js';
import { trackedClasses } from '../model.js';
import { officialOf } from '../ui.js';
import { isArchiveName } from '../../src/import/archive.js';
import { scanFolder } from '../folderimport.js';
import { buildProof, hashText, sourcesOf, replayProof, findByPrint, proofLabel, detailReports } from '../proof.js';
import { clearArchive, saveOriginal, saveProof, listProofs, loadProofData, checkOriginals, isProof } from '../proofstore.js';
import { localDay } from '../../src/date.js';
import { acceptStale, markChecked, compareOriginals, missingFiles, applyChoices, previewImpact, sourceNames, diffRows, storedReading } from '../originals.js';
import { readOptions } from '../rulepicks.js';
import { downloadFile, fileNamePart, createZip, MIME } from '../../src/report/index.js';
import { REPORT_KINDS } from '../download.js';
import { otherTabNow, readOnlyNow, render, semesterOrNull, change, applyUndoable, val } from '../core.js';
import { toast, problem } from '../feedback.js';
import { parseRoute } from '../route.js';
import { app } from '../state.js';
import { parseImport } from './import.js';

/** 整批刪除勾了「連存證與原始檔一起刪」：資料刪完再清檔案（不能復原） */
export async function wipeArchive() {
  const on = app.ui.wipeFiles;
  app.ui.wipeFiles = false;
  if (!on || app.mode !== 'folder' || otherTabNow() || readOnlyNow()) return;
  try {
    if (!(await app.store.ensurePermission(false))) throw new Error('沒有資料夾的存取權限');
    const n = await clearArchive(app.store.dir);
    app.proofs = null;
    toast(`已刪除報表存證與原始檔 ${n} 個`);
    render();
  } catch (err) { console.error(err); problem(`資料已刪除，但報表存證與原始檔沒有刪乾淨：${err.message}`); }
}

export const pairsOf = (items) => items.map((x) => [x.studentId, x.subject]);

/** 下載正式報表時存一份當時的資料與數字（使用者裁示）。同步取下當下內容，寫檔在背景；失敗只提示，不擋下載 */
export function keepProof(kindName, kind, scopes, { mode, school = false } = {}) {
  if (app.mode === 'demo' || !scopes.length) return;
  const fail = (err) => { console.error(err); problem(`報表已下載，但沒有存到報表存證：${err.message}`); };
  try {
    const spec = { kind, label: proofLabel(app.data, kindName, scopes, { school }), mode, variant: app.ui.variant, scopes, school, today: localDay() };
    const { record, dataText } = buildProof(app.data, spec, { version: ENGINE_VERSION, term: app.data.semester?.label ?? '', rev: app.rev });
    record.sources = sourcesOf(app.data);
    writeProof(record, dataText, app.mode === 'folder' ? app.store : null).catch(fail);
  } catch (err) { fail(err); }
}

/** 定案快照：資料夾模式存進「報表存證」（寫不進去就丟錯，不定案）、手動存檔模式下載一個檔、範例資料不存 */
export async function saveFinalSnapshot({ record, dataText }) {
  if (app.mode === 'demo') return;
  if (readOnlyNow()) throw new Error('目前是唯讀，不能寫入');
  await writeProof(record, dataText, app.mode === 'folder' ? app.store : null, { delay: 0 });
}

async function writeProof(record, dataText, store, { delay = 1200 } = {}) {
  record.dataHash = await hashText(dataText);
  if (!record.dataHash) return;
  if (store) {
    if (!(await store.ensurePermission(false))) throw new Error('沒有資料夾的存取權限');
    await saveProof(store.dir, record, dataText);
    app.proofs = null;
    if (parseRoute().name === 'settings') render();
    return;
  }
  const bytes = new TextEncoder().encode(JSON.stringify({ ...record, data: JSON.parse(dataText) }));
  const save = () => downloadFile({ bytes, mime: 'application/json', fileName: `報表存證_${fileNamePart(record.label)}_${record.day}.json` });
  // 晚一點下載：和報表同一瞬間觸發，瀏覽器可能只放行一個
  if (delay) setTimeout(save, delay); else save();
}

export function keepSchoolProof() {
  keepProof('全校總表', 'school', trackedClasses(app.data).map((k) => ({ classId: k.id })), { mode: officialOf(app.data), school: true });
}

/** 自訂下載：依學生的報表與班級總表記一筆，全校總表另記一筆（指紋不同） */
export function keepPlanProof(m) {
  const scopes = new Map();
  const names = new Set();
  for (const u of m.plan.units) {
    if (u.kind === 'todo' || u.kind === 'school') continue;
    names.add(REPORT_KINDS.find(([k]) => k === u.kind)[1]);
    if (u.kind === 'class') { scopes.set(u.cls.id, { classId: u.cls.id }); continue; }
    for (const e of u.entries) {
      const had = scopes.get(e.cls.id) ?? { classId: e.cls.id, pairs: [] };
      for (const subject of e.subjects) if (had.pairs && !had.pairs.some(([a, b]) => a === e.entry.st.student.id && b === subject)) had.pairs.push([e.entry.st.student.id, subject]);
      scopes.set(e.cls.id, had);
    }
  }
  keepProof([...names].join('＋'), 'custom', [...scopes.values()], { mode: m.mode });
  if (m.plan.units.some((u) => u.kind === 'school')) keepSchoolProof();
}

let proofLoading = null;

/** 設定頁的清單：資料夾換了或剛存了新的就重讀 */
export function loadProofList() {
  if (app.mode !== 'folder' || !app.store) return;
  const dir = app.store.dir;
  if (app.proofs?.dir === dir || proofLoading === dir) return;
  proofLoading = dir;
  app.proofs = { dir, list: null };
  listProofs(dir).then((list) => ({ dir, list }), (err) => ({ dir, list: null, error: err.message })).then((got) => {
    proofLoading = null;
    if (app.store?.dir !== dir) return;
    app.proofs = got;
    if (parseRoute().name === 'settings') render();
  });
}

/** load() → { snapshot }，丟錯就顯示「無法重現」 */
async function runProof(record, load) {
  const mine = { record, busy: true };
  app.ui.proof = mine;
  render();
  let next;
  try {
    const result = replayProof(record, await load());
    const originals = app.mode === 'folder' ? await checkOriginals(app.store.dir, record.sources ?? []) : null;
    next = { record, result, originals };
  } catch (err) { console.error(err); next = { record, error: err.message }; }
  if (app.ui.proof !== mine) return;
  app.ui.proof = next;
  render();
  document.getElementById('proof-title')?.focus();
}

/** 手動存檔模式：使用者選存證檔 */
async function openProofFile(file) {
  let saved;
  try { saved = JSON.parse(await file.text()); } catch { problem('這不是報表存證檔'); return; }
  if (!isProof(saved) || !saved.data) { problem('這不是報表存證檔'); return; }
  const { data, ...record } = saved;
  await runProof(record, async () => {
    if ((await hashText(JSON.stringify(data))) !== record.dataHash) throw new Error('存證檔裡的資料被改過');
    return data;
  });
}

/** 選放原始檔的資料夾：雜湊對得上的補進「原始檔」，再核對一次 */
async function addProofOriginals(files) {
  const o = app.ui.proof;
  if (!o?.record || !files.length) return;
  const want = new Map((o.record.sources ?? []).map((s) => [s.sha256, s]));
  const found = new Set();
  for (const file of files) {
    const bytes = await file.arrayBuffer();
    const source = want.get(await sha256Hex(bytes));
    if (!source) continue;
    found.add(source.sha256);
    if (app.mode === 'folder' && !otherTabNow()) await saveOriginal(app.store.dir, { kind: source.kind, name: file.name, bytes });
  }
  const originals = app.mode === 'folder' ? await checkOriginals(app.store.dir, [...want.values()])
    : { ok: [...want.values()].filter((s) => found.has(s.sha256)), missing: [...want.values()].filter((s) => !found.has(s.sha256)), changed: [] };
  if (app.ui.proof !== o) return;
  app.ui.proof = { ...o, originals };
  render();
}

/** 讀原始資料夾，用目前規則重讀後和存檔比；只讀不寫（全部一致時只記「核對過」） */
async function readOriginals(files) {
  if (!files.length || !app.ui.orig) return;
  const names = sourceNames(app.data);
  const mine = { step: 'reading', done: 0, total: files.length };
  app.ui.orig = mine;
  render();
  const step = async () => { render(); await new Promise((ok) => setTimeout(ok)); };
  const wanted = files.filter((f) => names.has(f.name) || isArchiveName(f.name));
  const folder = await scanFolder(wanted.map((file) => ({ file, path: file.webkitRelativePath || file.name })), { semester: semesterOrNull(), reading: storedReading(app.data, readOptions(app.data)) });
  if (app.ui.orig !== mine) return;
  const items = folder.items.filter((i) => names.has(i.file.name) && !i.reason?.startsWith('和「'));
  mine.total = items.length;
  const reads = { tt: [], mv: [], att: [] };
  const failed = [];
  for (const item of items) {
    mine.done++;
    await step();
    if (app.ui.orig !== mine) return;
    if (!['tt', 'mv', 'att'].includes(item.kind)) { failed.push({ name: item.path, reason: item.reason ?? '看不出是哪一種檔案' }); continue; }
    try {
      const read = await parseImport(item.kind, item.file, item.kind === 'att' ? storedReading(app.data, readOptions(app.data), item.file.name) : undefined);
      reads[item.kind].push(item.kind === 'tt' ? { tt: read } : read);
    } catch (err) { console.error(err); failed.push({ name: item.path, reason: importError(err).message }); }
  }
  const counts = { tt: reads.tt.length, mv: reads.mv.length, att: reads.att.length, unused: files.filter((f) => !names.has(f.name) && !isArchiveName(f.name)).length };
  if (!counts.tt && !counts.mv && !counts.att) {
    app.ui.orig = { step: 'pick', error: failed.length ? `讀不了：${failed.map((f) => `${f.name}（${f.reason}）`).join('、')}` : '這個資料夾裡沒有存檔用到的原始檔，請選放原始檔的資料夾。' };
    render();
    return;
  }
  const { diffs, same } = compareOriginals(app.data, reads);
  const missing = missingFiles(app.data, reads);
  app.ui.orig = { step: same ? 'same' : 'diff', reads, diffs, missing, failed, counts, choices: {} };
  if (same && !readOnlyNow()) change((data) => { markChecked(data, reads); });
  else render();
  document.getElementById('orig-title')?.focus();
}

function applyOriginals() {
  const o = app.ui.orig;
  if (!o?.reads) return;
  let n = 0;
  const undo = applyUndoable((data) => { n = applyChoices(data, o.diffs, o.choices, o.reads); });
  undo.undoText = '復原這次改用原始檔';
  undo.label = `已套用原始檔核對：改用原始檔 ${n} 處`;
  app.ui.orig = null;
  render();
  toast(o.missing.length ? `已套用；有 ${o.missing.length} 份找不到的原始檔仍算舊規則讀的` : '已套用，原始檔核對完成');
}

/** 用存下的資料下載詳細版缺課明細表（#517） */
async function downloadDetail(record) {
  try {
    const { files, failed } = detailReports(record, await loadProofData(app.store.dir, record));
    if (!files.length) throw new Error(failed[0] ?? '存證裡沒有可以產生的科目');
    downloadFile(files.length === 1
      ? { bytes: files[0].data, fileName: files[0].name, mime: MIME.docx }
      : { bytes: createZip(files), fileName: `缺課明細表_${fileNamePart(record.label)}_${record.day}.zip`, mime: 'application/zip' });
    if (failed.length) problem(`詳細版有 ${failed.length} 份沒有產生：${failed.slice(0, 3).join('、')}`);
    else toast(`已產生詳細版缺課明細表 ${files.length} 份`);
  } catch (err) { console.error(err); problem(`沒有產生詳細版：${err.message}`); }
}

export const evidenceClick = {
  'proof-detail': async ({ d }) => {
    const record = app.proofs?.list?.find((x) => x.file === d.file);
    if (record) await downloadDetail(record);
  },
  'proof-run': async ({ d }) => {
    const record = app.proofs?.list?.find((x) => x.file === d.file);
    if (record) await runProof(record, () => loadProofData(app.store.dir, record));
  },
  'proof-find': async () => {
    app.ui.proofQuery = val('proof-print').trim();
    const found = findByPrint(app.proofs?.list ?? [], app.ui.proofQuery);
    if (found.length === 1) await runProof(found[0], () => loadProofData(app.store.dir, found[0])); else render();
  },
  'proof-find-clear': () => { app.ui.proofQuery = ''; render(); },
  'proof-backdrop': ({ t, e }) => { if (e.target === t) { app.ui.proof = null; render(); } },
  'proof-close': () => { app.ui.proof = null; render(); },
  'orig-open': () => { app.ui.dl = null; app.ui.pick = null; app.ui.drawer = null; app.ui.orig = { step: 'pick' }; render(); document.getElementById('orig-title')?.focus(); },
  'orig-close': () => { app.ui.orig = null; render(); },
  'orig-accept': ({ d }) => { app.ui.origAccept = { names: d.missing ? app.ui.orig?.missing ?? [] : null }; render(); document.getElementById('orig-accept-title')?.focus(); },
  'orig-accept-no': () => { app.ui.origAccept = null; render(); },
  'orig-accept-yes': () => {
    const names = app.ui.origAccept?.names ?? null; app.ui.origAccept = null; app.ui.orig = null; change((data) => { acceptStale(data, new Date().toISOString(), names); }); toast('已確認沿用舊資料，可以下載正式文件');
  },
  'orig-choose': ({ d }) => { app.ui.orig.choices = { ...app.ui.orig.choices, [d.key]: d.value }; render(); },
  'orig-all': ({ d }) => {
    app.ui.orig.choices = { ...app.ui.orig.choices, ...Object.fromEntries(diffRows(app.ui.orig.diffs).filter((r) => r.group === d.group).map((r) => [r.key, d.value])) }; render();
  },
  'orig-preview': () => {
    const o = app.ui.orig; o.impact = previewImpact(app.data, o.diffs, o.choices, o.reads, app.ui.variant); o.step = 'impact'; render(); document.getElementById('orig-title')?.focus();
  },
  'orig-back': () => { app.ui.orig.step = 'diff'; render(); },
  'orig-apply': () => { applyOriginals(); },
};

export const evidenceChange = {
  'orig-folder': async ({ t }) => { const files = [...(t.files ?? [])]; t.value = ''; await readOriginals(files); },
  'proof-originals': async ({ t }) => { const files = [...(t.files ?? [])]; t.value = ''; await addProofOriginals(files); },
  'proof-file': async ({ t }) => { const f = t.files?.[0]; t.value = ''; if (f) await openProofFile(f); },
};
