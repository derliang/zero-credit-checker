// 純 JavaScript 的 DEFLATE（RFC 1951）壓縮與解壓，同步執行、瀏覽器與 Node 皆可用。
// 壓縮：LZ77（32KB 視窗、雜湊鏈）＋固定霍夫曼編碼；XML 這類重複性高的內容約可縮到 1/5～1/8。
// 解壓：支援不壓縮、固定與動態霍夫曼三種區塊（可讀一般 ZIP 工具產生的檔案）。

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

// 長度 3..258 → 代碼索引；距離 → 代碼索引
const LEN_CODE = new Uint8Array(259);
for (let i = 0; i < 29; i++) for (let l = LEN_BASE[i]; l < (i < 28 ? LEN_BASE[i + 1] : 259); l++) LEN_CODE[l] = i;
LEN_CODE[258] = 28;
function distCode(d) {
  let lo = 0;
  let hi = 29;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (DIST_BASE[mid] <= d) lo = mid; else hi = mid - 1; }
  return lo;
}

function reverse(code, len) {
  let r = 0;
  for (let i = 0; i < len; i++) { r = (r << 1) | (code & 1); code >>= 1; }
  return r;
}

// 固定霍夫曼：符號 → (反轉後的碼, 長度)
const FIXED_LIT = (() => {
  const codes = new Uint16Array(288);
  const lens = new Uint8Array(288);
  for (let s = 0; s < 288; s++) {
    let c; let l;
    if (s < 144) { c = 0x30 + s; l = 8; } else if (s < 256) { c = 0x190 + s - 144; l = 9; } else if (s < 280) { c = s - 256; l = 7; } else { c = 0xc0 + s - 280; l = 8; }
    codes[s] = reverse(c, l);
    lens[s] = l;
  }
  return { codes, lens };
})();

class BitWriter {
  constructor(size) { this.buf = new Uint8Array(Math.max(1024, size)); this.pos = 0; this.bit = 0; this.cur = 0; }
  write(value, n) {
    this.cur |= value << this.bit;
    this.bit += n;
    while (this.bit >= 8) {
      if (this.pos >= this.buf.length) { const b = new Uint8Array(this.buf.length * 2); b.set(this.buf); this.buf = b; }
      this.buf[this.pos++] = this.cur & 0xff;
      this.cur >>>= 8;
      this.bit -= 8;
    }
  }
  finish() { if (this.bit > 0) this.write(0, 8 - this.bit); return this.buf.subarray(0, this.pos); }
}

/** DEFLATE 壓縮（raw，無 zlib 標頭） */
export function deflateRaw(data) {
  const n = data.length;
  const out = new BitWriter((n >> 1) + 64);
  out.write(1, 1); // BFINAL
  out.write(1, 2); // 固定霍夫曼
  const sym = (s) => out.write(FIXED_LIT.codes[s], FIXED_LIT.lens[s]);
  const HBITS = 15;
  const head = new Int32Array(1 << HBITS).fill(-1);
  const prev = new Int32Array(n);
  const hash = (i) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & ((1 << HBITS) - 1);
  const MAX_CHAIN = 64;
  let i = 0;
  while (i < n) {
    let bestLen = 0;
    let bestDist = 0;
    if (i + 2 < n) {
      const h = hash(i);
      let j = head[h];
      let chain = 0;
      const maxLen = Math.min(258, n - i);
      while (j >= 0 && i - j <= 32768 && chain++ < MAX_CHAIN) {
        if (data[j + bestLen] === data[i + bestLen]) {
          let l = 0;
          while (l < maxLen && data[j + l] === data[i + l]) l++;
          if (l > bestLen) { bestLen = l; bestDist = i - j; if (l === maxLen) break; }
        }
        j = prev[j];
      }
      prev[i] = head[h];
      head[h] = i;
    }
    if (bestLen >= 3) {
      const lc = LEN_CODE[bestLen];
      sym(257 + lc);
      if (LEN_EXTRA[lc]) out.write(bestLen - LEN_BASE[lc], LEN_EXTRA[lc]);
      const dc = distCode(bestDist);
      out.write(reverse(dc, 5), 5);
      if (DIST_EXTRA[dc]) out.write(bestDist - DIST_BASE[dc], DIST_EXTRA[dc]);
      // 把比對範圍內的位置也放進雜湊表
      for (let k = 1; k < bestLen; k++) {
        const p = i + k;
        if (p + 2 < n) { const h = hash(p); prev[p] = head[h]; head[h] = p; }
      }
      i += bestLen;
    } else {
      sym(data[i]);
      i++;
    }
  }
  sym(256);
  return out.finish();
}

// ---------------- 解壓 ----------------

function buildTree(lengths) {
  const counts = new Uint16Array(16);
  for (const l of lengths) counts[l]++;
  counts[0] = 0;
  const offs = new Uint16Array(16);
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
  const symbols = new Uint16Array(lengths.length);
  for (let s = 0; s < lengths.length; s++) if (lengths[s]) symbols[offs[lengths[s]]++] = s;
  return { counts, symbols };
}

/** DEFLATE 解壓（raw） */
export function inflateRaw(src) {
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;
  let out = new Uint8Array(Math.max(1024, src.length * 4));
  let op = 0;
  const ensure = (k) => {
    if (op + k <= out.length) return;
    let size = out.length * 2;
    while (size < op + k) size *= 2;
    const b = new Uint8Array(size); b.set(out); out = b;
  };
  const bits = (k) => {
    while (bitCnt < k) {
      if (pos >= src.length) throw new Error('DEFLATE 資料不完整');
      bitBuf |= src[pos++] << bitCnt; bitCnt += 8;
    }
    const v = bitBuf & ((1 << k) - 1);
    bitBuf >>>= k; bitCnt -= k;
    return v;
  };
  const decode = (t) => {
    let code = 0; let first = 0; let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const c = t.counts[len];
      if (code - c < first) return t.symbols[index + (code - first)];
      index += c; first += c; first <<= 1; code <<= 1;
    }
    throw new Error('DEFLATE 霍夫曼碼錯誤');
  };
  const fixedLit = buildTree(Array.from({ length: 288 }, (_, s) => (s < 144 ? 8 : s < 256 ? 9 : s < 280 ? 7 : 8)));
  const fixedDist = buildTree(new Array(30).fill(5));
  let final = 0;
  while (!final) {
    final = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0; bitCnt = 0;
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      ensure(len);
      out.set(src.subarray(pos, pos + len), op);
      op += len; pos += len;
      continue;
    }
    let lit = fixedLit; let dist = fixedDist;
    if (type === 2) {
      const hlit = bits(5) + 257; const hdist = bits(5) + 1; const hclen = bits(4) + 4;
      const order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
      const cl = new Array(19).fill(0);
      for (let k = 0; k < hclen; k++) cl[order[k]] = bits(3);
      const clTree = buildTree(cl);
      const lens = [];
      while (lens.length < hlit + hdist) {
        const s = decode(clTree);
        if (s < 16) lens.push(s);
        else if (s === 16) { const p = lens[lens.length - 1]; for (let r = bits(2) + 3; r > 0; r--) lens.push(p); }
        else if (s === 17) { for (let r = bits(3) + 3; r > 0; r--) lens.push(0); }
        else { for (let r = bits(7) + 11; r > 0; r--) lens.push(0); }
      }
      lit = buildTree(lens.slice(0, hlit));
      dist = buildTree(lens.slice(hlit));
    } else if (type !== 1) throw new Error('DEFLATE 區塊類型錯誤');
    for (;;) {
      const s = decode(lit);
      if (s < 256) { ensure(1); out[op++] = s; continue; }
      if (s === 256) break;
      const li = s - 257;
      const len = LEN_BASE[li] + bits(LEN_EXTRA[li]);
      const di = decode(dist);
      const d = DIST_BASE[di] + bits(DIST_EXTRA[di]);
      if (d > op) throw new Error('DEFLATE 距離錯誤');
      ensure(len);
      for (let k = 0; k < len; k++, op++) out[op] = out[op - d];
    }
  }
  return out.slice(0, op);
}
