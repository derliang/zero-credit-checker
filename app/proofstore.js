// 重現報表（#329）的資料夾讀寫：「報表存證」放存證與當時的資料，「原始檔」放匯入過的檔。只在使用者選的資料夾裡。
import { sha256Hex as textHash } from '../src/report/sha256.js';
import { sha256Hex } from '../src/import/rev.js';
import { PROOF_FORMAT } from './proof.js';

export const PROOF_DIR = '報表存證';
export const ORIGINAL_DIR = '原始檔';

async function write(dir, name, content) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(content);
  await w.close();
}
const readFile = async (dir, name) => (await dir.getFileHandle(name)).getFile();

async function subdir(dir, name, create = false) {
  try { return await dir.getDirectoryHandle(name, { create }); } catch (e) {
    if (e?.name === 'NotFoundError' && !create) return null;
    throw e;
  }
}
async function names(dir) {
  const out = [];
  if (dir) for await (const [name, h] of dir.entries()) if (h.kind === 'file') out.push(name);
  return out.sort();
}

const safeName = (s) => String(s ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(-80) || '檔案';
const ORIGINAL_RE = /^([0-9a-f]{16})-([a-z]+)-(.*)$/;

/** 封存一個原始檔（檔名含 SHA-256 前 16 碼，同一內容只留一份） */
export async function saveOriginal(dir, { kind, name, bytes }) {
  const sha256 = await sha256Hex(bytes);
  if (!sha256) return '';
  const sub = await subdir(dir, ORIGINAL_DIR, true);
  const prefix = sha256.slice(0, 16);
  if (!(await names(sub)).some((n) => n.startsWith(`${prefix}-`))) await write(sub, `${prefix}-${kind}-${safeName(name)}`, bytes);
  return sha256;
}

/**
 * 原始檔還在不在、內容有沒有被改過。sources：[{sha256, kind, fileName}]。
 * 回傳 { ok, missing, changed }
 */
export async function checkOriginals(dir, sources) {
  const sub = await subdir(dir, ORIGINAL_DIR);
  const files = new Map((await names(sub)).map((n) => [ORIGINAL_RE.exec(n)?.[1], n]));
  const out = { ok: [], missing: [], changed: [] };
  for (const s of sources) {
    const file = files.get(s.sha256.slice(0, 16));
    if (!file) { out.missing.push(s); continue; }
    const same = (await sha256Hex(await (await readFile(sub, file)).arrayBuffer())) === s.sha256;
    out[same ? 'ok' : 'changed'].push(s);
  }
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const dataName = (hash) => `資料-${hash.slice(0, 16)}.json`;
export const proofFileName = (record) => `存證-${stamp(new Date(record.at))}-${(record.prints[0]?.sha256 ?? record.dataHash).slice(0, 8)}.json`;

/**
 * 整批刪除時一併清掉「報表存證」與「原始檔」（使用者裁示，不可復原）。只刪本程式寫的檔；
 * 資料夾裡沒有別的東西才連資料夾一起移掉。回傳刪掉的檔案數
 */
export async function clearArchive(dir) {
  let n = 0;
  for (const [folder, mine] of [[PROOF_DIR, /^(存證|資料)-.*\.json$/], [ORIGINAL_DIR, ORIGINAL_RE]]) {
    const sub = await subdir(dir, folder);
    if (!sub) continue;
    for (const name of await names(sub)) if (mine.test(name)) { await sub.removeEntry(name); n++; }
    let left = false;
    for await (const _ of sub.entries()) { left = true; break; }
    if (!left) await dir.removeEntry(folder);
  }
  return n;
}

/** 寫一筆存證；相同的資料只存一份。回傳檔名 */
export async function saveProof(dir, record, dataText) {
  const sub = await subdir(dir, PROOF_DIR, true);
  const have = new Set(await names(sub));
  if (!have.has(dataName(record.dataHash))) await write(sub, dataName(record.dataHash), dataText);
  let name = proofFileName(record);
  for (let i = 2; have.has(name); i++) name = proofFileName(record).replace(/\.json$/, `-${i}.json`);
  await write(sub, name, JSON.stringify(record));
  return name;
}

export const isProof = (x) => x?.format === PROOF_FORMAT && Array.isArray(x.figures) && Array.isArray(x.prints) && Array.isArray(x.scopes);

/** 全部存證，新的在前；讀不懂的檔略過 */
export async function listProofs(dir) {
  const sub = await subdir(dir, PROOF_DIR);
  const out = [];
  for (const name of await names(sub)) {
    if (!name.startsWith('存證-')) continue;
    try {
      const record = JSON.parse(await (await readFile(sub, name)).text());
      if (isProof(record)) out.push({ ...record, file: name });
    } catch { /* 壞掉的檔不列 */ }
  }
  return out.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

/** 存證當時的資料；檔案不見或內容被改過就丟錯 */
export async function loadProofData(dir, record) {
  const sub = await subdir(dir, PROOF_DIR);
  let text;
  try { text = await (await readFile(sub, dataName(record.dataHash))).text(); } catch { throw new Error('當時的資料檔不見了'); }
  if (textHash(text) !== record.dataHash) throw new Error('當時的資料檔內容被改過');
  return JSON.parse(text);
}
