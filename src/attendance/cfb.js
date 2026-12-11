// 最小 OLE 複合文件（Compound File Binary, CFB）讀取器：.xls（Excel 97～2003／95）用。
// 無相依套件。支援 512／4096 位元組磁區、DIFAT 延伸、迷你資料流（mini stream）。

const SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;

function u16(b, o) { return b[o] | (b[o + 1] << 8); }
function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

export function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new TypeError('檔案資料必須是 ArrayBuffer 或 Uint8Array');
}

/** 是否為 OLE 複合文件（舊版 .xls／.doc） */
export function isCfb(data) {
  const b = toBytes(data);
  return b.length >= 512 && SIG.every((v, i) => b[i] === v);
}

/**
 * 開啟複合文件。
 * @returns {{ names: string[], read: (name: string) => Uint8Array|null }}
 */
export function openCfb(data) {
  const b = toBytes(data);
  if (!isCfb(b)) throw new Error('不是有效的 .xls 檔（找不到 OLE 檔頭；若是 .xlsx 請另存為 .xls 或直接用 .xlsx 匯入）');
  const shift = u16(b, 0x1e);
  if (shift !== 9 && shift !== 12) throw new Error(`.xls 檔頭損毀（磁區大小 2^${shift}）`);
  const size = 1 << shift;
  const miniSize = 1 << u16(b, 0x20);
  const nFat = u32(b, 0x2c);
  const firstDir = u32(b, 0x30);
  const miniCutoff = u32(b, 0x38);
  const firstMiniFat = u32(b, 0x3c);
  let difatSector = u32(b, 0x44);
  const nSectors = Math.floor((b.length - size) / size) + (((b.length - size) % size) ? 1 : 0);

  const sector = (n) => {
    if (n >= nSectors) throw new Error(`.xls 檔案損毀（磁區 ${n} 超出檔案範圍）`);
    const off = (n + 1) * size;
    const out = new Uint8Array(size);
    out.set(b.subarray(off, Math.min(off + size, b.length)));
    return out;
  };

  // FAT 磁區清單：檔頭 109 筆＋DIFAT 延伸
  const fatSectors = [];
  for (let i = 0; i < 109 && fatSectors.length < nFat; i++) {
    const s = u32(b, 0x4c + i * 4);
    if (s !== FREESECT) fatSectors.push(s);
  }
  const perSector = size / 4;
  let guard = 0;
  while (fatSectors.length < nFat && difatSector !== ENDOFCHAIN && difatSector !== FREESECT) {
    if (++guard > nSectors) throw new Error('.xls 檔案損毀（DIFAT 循環）');
    const s = sector(difatSector);
    for (let i = 0; i < perSector - 1 && fatSectors.length < nFat; i++) {
      const v = u32(s, i * 4);
      if (v !== FREESECT) fatSectors.push(v);
    }
    difatSector = u32(s, size - 4);
  }
  const fat = new Uint32Array(fatSectors.length * perSector);
  fatSectors.forEach((fs, i) => {
    const s = sector(fs);
    for (let j = 0; j < perSector; j++) fat[i * perSector + j] = u32(s, j * 4);
  });

  const chain = (start, table, limit) => {
    const out = [];
    const seen = new Set();
    for (let s = start; s !== ENDOFCHAIN && s !== FREESECT; s = table[s]) {
      if (s >= limit || seen.has(s)) throw new Error('.xls 檔案損毀（磁區鏈錯誤）');
      seen.add(s);
      out.push(s);
    }
    return out;
  };
  const readChain = (start, len) => {
    const secs = chain(start, fat, Math.min(fat.length, nSectors));
    const out = new Uint8Array(secs.length * size);
    secs.forEach((s, i) => out.set(sector(s), i * size));
    return len == null ? out : out.subarray(0, len);
  };

  // 目錄
  const dirBytes = readChain(firstDir);
  const entries = [];
  for (let o = 0; o + 128 <= dirBytes.length; o += 128) {
    const nameLen = u16(dirBytes, o + 64);
    const type = dirBytes[o + 66];
    if (!type) continue;
    let name = '';
    for (let i = 0; i < Math.max(0, nameLen - 2); i += 2) name += String.fromCharCode(u16(dirBytes, o + i));
    entries.push({ name, type, start: u32(dirBytes, o + 116), size: u32(dirBytes, o + 120) });
  }
  const root = entries.find((e) => e.type === 5);

  let mini = null;
  const miniStream = () => {
    if (mini) return mini;
    const miniFatBytes = firstMiniFat === ENDOFCHAIN ? new Uint8Array(0) : readChain(firstMiniFat);
    const miniFat = new Uint32Array(miniFatBytes.length / 4);
    for (let i = 0; i < miniFat.length; i++) miniFat[i] = u32(miniFatBytes, i * 4);
    const data = root && root.start !== ENDOFCHAIN ? readChain(root.start, root.size) : new Uint8Array(0);
    mini = { miniFat, data };
    return mini;
  };

  return {
    names: entries.filter((e) => e.type === 2).map((e) => e.name),
    read(name) {
      const e = entries.find((x) => x.type === 2 && x.name.toLowerCase() === String(name).toLowerCase());
      if (!e) return null;
      if (e.size < miniCutoff) {
        const { miniFat, data } = miniStream();
        const secs = chain(e.start, miniFat, Math.floor(data.length / miniSize));
        const out = new Uint8Array(secs.length * miniSize);
        secs.forEach((s, i) => out.set(data.subarray(s * miniSize, (s + 1) * miniSize), i * miniSize));
        return out.subarray(0, e.size);
      }
      return readChain(e.start, e.size);
    },
  };
}
