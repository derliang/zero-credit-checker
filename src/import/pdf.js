// 文字型 PDF → 和 docx 相同的 blocks（段落與表格），讓課表、調課單、名單的解析器直接沿用。
// 無相依套件：解壓縮用內建的 DecompressionStream('deflate')。
// 讀得到：有文字層、表格有框線的 PDF（Word「另存為 PDF」即是）。
// 不做文字辨識（OCR）：掃描影像、只有隱藏辨識文字層、加密、字型沒有文字對照表的 PDF 一律明確拒絕。
// 讀不準的地方不默默帶過：認不出的字、不支援的壓縮方式都丟出中文錯誤。

const MAX_STREAM_BYTES = 100 * 1024 * 1024;

export class PdfError extends Error {}
const fail = (message) => { throw new PdfError(message); };

export const isPdf = (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;   // %PDF

function toBytes(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** 位元組 → 字串，一個位元組一個字元（不用 TextDecoder：latin1 在瀏覽器是 windows-1252，值會跑掉） */
function binary(b) {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return s;
}

// ---------------------------------------------------------------- 語法

class Name { constructor(n) { this.n = n; } }
class Str { constructor(s) { this.s = s; } }
class Ref { constructor(num) { this.num = num; } }
class Op { constructor(o) { this.o = o; } }

const WS = '\x00\t\n\x0c\r ';
const DELIM = '()<>[]{}/%';
const isRegular = (c) => c !== undefined && !WS.includes(c) && !DELIM.includes(c);

class Lexer {
  constructor(s, pos = 0) { this.s = s; this.i = pos; }
  skip() {
    for (;;) {
      const c = this.s[this.i];
      if (c === '%') { while (this.i < this.s.length && this.s[this.i] !== '\n' && this.s[this.i] !== '\r') this.i++; }
      else if (c !== undefined && WS.includes(c)) this.i++;
      else return;
    }
  }
  /** 下一個值；檔尾回傳 undefined */
  value(depth = 0) {
    if (depth > 60) fail('PDF 結構太深，無法讀取');
    this.skip();
    const s = this.s;
    const c = s[this.i];
    if (c === undefined) return undefined;
    if (c === '/') {
      let j = this.i + 1;
      while (isRegular(s[j])) j++;
      const n = s.slice(this.i + 1, j).replace(/#([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
      this.i = j;
      return new Name(n);
    }
    if (c === '(') return this.literal();
    if (c === '<') {
      if (s[this.i + 1] === '<') {
        this.i += 2;
        const d = Object.create(null);
        for (;;) {
          this.skip();
          if (s[this.i] === '>' && s[this.i + 1] === '>') { this.i += 2; return d; }
          const k = this.value(depth + 1);
          if (k === undefined) return d;
          if (!(k instanceof Name)) continue;
          d[k.n] = this.value(depth + 1);
        }
      }
      const end = s.indexOf('>', this.i + 1);
      let hex = s.slice(this.i + 1, end < 0 ? s.length : end).replace(/[^0-9a-fA-F]/g, '');
      if (hex.length % 2) hex += '0';
      this.i = end < 0 ? s.length : end + 1;
      let out = '';
      for (let k = 0; k < hex.length; k += 2) out += String.fromCharCode(parseInt(hex.slice(k, k + 2), 16));
      return new Str(out);
    }
    if (c === '[') {
      this.i++;
      const a = [];
      for (;;) {
        this.skip();
        if (s[this.i] === ']') { this.i++; return a; }
        const v = this.value(depth + 1);
        if (v === undefined) return a;
        a.push(v);
      }
    }
    if (c === ']' || c === '>' || c === ')' || c === '{' || c === '}') { this.i++; return this.value(depth + 1); }
    let j = this.i;
    while (isRegular(s[j])) j++;
    const word = s.slice(this.i, j);
    this.i = j;
    if (/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(word)) {
      // 「12 0 R」是物件參照
      if (/^\d+$/.test(word)) {
        const m = /^[\x00\t\n\x0c\r ]+(\d+)[\x00\t\n\x0c\r ]+R(?![^\x00\t\n\x0c\r ()<>[\]{}/%])/.exec(s.slice(this.i, this.i + 30));
        if (m) { this.i += m[0].length; return new Ref(Number(word)); }
      }
      return Number(word);
    }
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null') return null;
    return new Op(word);
  }
  literal() {
    const s = this.s;
    let depth = 0;
    let out = '';
    for (this.i++; this.i < s.length; this.i++) {
      let c = s[this.i];
      if (c === '\\') {
        c = s[++this.i];
        const esc = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[c];
        if (esc) out += esc;
        else if (c >= '0' && c <= '7') {
          let oct = c;
          while (oct.length < 3 && s[this.i + 1] >= '0' && s[this.i + 1] <= '7') oct += s[++this.i];
          out += String.fromCharCode(parseInt(oct, 8) & 0xff);
        } else if (c === '\r') { if (s[this.i + 1] === '\n') this.i++; }
        else if (c !== '\n') out += c;
        continue;
      }
      if (c === '(') depth++;
      else if (c === ')') { if (!depth) { this.i++; return new Str(out); } depth--; }
      out += c;
    }
    return new Str(out);
  }
}

// ---------------------------------------------------------------- 物件與串流

async function inflate(bytes) {
  if (typeof DecompressionStream === 'undefined') fail('此瀏覽器不支援 DecompressionStream，無法讀取 PDF');
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_STREAM_BYTES) fail('PDF 內容解壓後太大，不像是一般的文件');
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof PdfError) throw e;
    // 有些產生器在壓縮資料後多放換行：已解出的內容照用；一個位元組都沒有才算壞檔
    if (!size) fail('PDF 內容損毀，無法解壓縮。請重新下載或另存一份再試');
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

async function loadObjects(bytes) {
  const s = binary(bytes);
  const objects = new Map();   // num → { value, raw?: Uint8Array, at }
  const trailers = [];
  const re = /(?<![^\x00\t\n\x0c\r >\]])(\d+)[\x00\t\n\x0c\r ]+(\d+)[\x00\t\n\x0c\r ]+obj(?![A-Za-z])/g;
  let m;
  while ((m = re.exec(s))) {
    const lx = new Lexer(s, re.lastIndex);
    const value = lx.value();
    const obj = { value, at: m.index };
    lx.skip();
    if (s.startsWith('stream', lx.i)) {
      let start = lx.i + 6;
      if (s[start] === '\r') start++;
      if (s[start] === '\n') start++;
      const len = value?.Length;
      let end = typeof len === 'number' && /^\s*endstream/.test(s.slice(start + len, start + len + 20)) ? start + len : -1;
      if (end < 0) {
        end = s.indexOf('endstream', start);
        if (end < 0) fail('PDF 不完整（串流沒有結尾），請重新下載');
        if (s[end - 1] === '\n') end--;
        if (s[end - 1] === '\r') end--;
      }
      obj.raw = bytes.subarray(start, end);
      re.lastIndex = end;
    } else re.lastIndex = Math.max(re.lastIndex, lx.i);
    objects.set(Number(m[1]), obj);
  }
  for (let at = s.indexOf('trailer'); at >= 0; at = s.indexOf('trailer', at + 7)) {
    const v = new Lexer(s, at + 7).value();
    if (v && typeof v === 'object') trailers.push(v);
  }
  for (const o of objects.values()) if (o.value?.Type?.n === 'XRef') trailers.push(o.value);
  if (trailers.some((t) => t.Encrypt)) fail('這份 PDF 有密碼保護或加密，讀不出內容。請改匯入沒有加密的版本');

  const get = (v) => (v instanceof Ref ? objects.get(v.num)?.value ?? null : v);
  const stream = async (v) => {
    const o = v instanceof Ref ? objects.get(v.num) : null;
    if (!o?.raw) return null;
    let data = o.raw;
    const filters = [get(o.value.Filter)].flat().filter(Boolean).map((f) => get(f)?.n);
    for (const f of filters) {
      if (f === 'FlateDecode' || f === 'Fl') data = await inflate(data);
      else fail(`這份 PDF 用了不支援的壓縮方式（${f}），讀不出內容。請改匯入 Word 檔`);
    }
    const parms = [get(o.value.DecodeParms)].flat().map(get).find((p) => p?.Predictor > 1);
    if (parms) fail('這份 PDF 用了不支援的壓縮方式（Predictor），讀不出內容。請改匯入 Word 檔');
    return data;
  };

  // 壓在 ObjStm 裡的物件（Word 2010 以後的 PDF 常見）
  for (const [num, o] of [...objects]) {
    if (o.value?.Type?.n !== 'ObjStm') continue;
    const text = binary(await stream(new Ref(num)));
    const head = new Lexer(text);
    const pairs = [];
    for (let k = 0; k < o.value.N; k++) pairs.push([head.value(), head.value()]);
    for (const [n, off] of pairs) {
      const had = objects.get(n);
      if (had && had.at > o.at) continue;
      objects.set(n, { value: new Lexer(text, o.value.First + off).value(), at: o.at });
    }
  }
  return { objects, get, stream };
}

/** 依頁面樹的順序回傳每一頁（資源、紙張大小、旋轉往下繼承） */
function pageList({ objects, get }) {
  const catalog = [...objects.values()].filter((o) => o.value?.Type?.n === 'Catalog').sort((a, b) => a.at - b.at).at(-1)?.value;
  if (!catalog) fail('PDF 結構讀不出來（找不到頁面目錄），請重新下載或另存一份');
  const pages = [];
  const seen = new Set();
  const visit = (ref, inherited, depth) => {
    const node = get(ref);
    if (!node || depth > 40 || seen.has(node)) return;
    seen.add(node);
    const down = { Resources: node.Resources ?? inherited.Resources, MediaBox: node.MediaBox ?? inherited.MediaBox, Rotate: node.Rotate ?? inherited.Rotate };
    const kids = get(node.Kids);
    if (kids) for (const k of kids) visit(k, down, depth + 1);
    else pages.push({ ...down, Contents: node.Contents, num: ref.num, props: get(node.Resources ?? inherited.Resources)?.Properties });
  };
  visit(catalog.Pages, {}, 0);
  if (pages.length > 500) fail(`PDF 有 ${pages.length} 頁，超過 500 頁，不像是課表或調課單`);
  return { pages, paragraphs: paragraphMap(get(catalog.StructTreeRoot), get) };
}

/** 段落內的行內元素：併到外層段落 */
const INLINE = new Set(['Span', 'Link', 'Quote', 'Reference', 'Annot', 'Em', 'Strong', 'Code', 'Sub']);

/** 有結構標記的 PDF（Word 另存的預設就有）：「頁號|內容編號」→ 屬於哪一個段落。沒有標記回傳空表 */
function paragraphMap(root, get) {
  const map = new Map();
  if (!root) return map;
  const roles = get(root.RoleMap) ?? {};
  const seen = new Set();
  let blocks = 0;
  const walk = (ref, page, block, depth) => {
    const node = get(ref);
    if (typeof node === 'number') { if (block != null) map.set(`${page}|${node}`, block); return; }
    if (Array.isArray(node)) { for (const k of node) walk(k, page, block, depth + 1); return; }
    if (!node || depth > 80 || seen.has(node)) return;
    seen.add(node);
    const pg = node.Pg instanceof Ref ? node.Pg.num : page;
    if (typeof node.MCID === 'number') { if (block != null) map.set(`${pg}|${node.MCID}`, block); return; }
    const role = roles[node.S?.n]?.n ?? node.S?.n;
    const mine = role && !INLINE.has(role) ? ++blocks : block;
    walk(node.K, pg, mine, depth + 1);
  };
  walk(root.K, null, null, 0);
  return map;
}

// ---------------------------------------------------------------- 字型

const hexCode = (str) => [...str].reduce((n, c) => n * 256 + c.charCodeAt(0), 0);
const utf16 = (str) => {
  if (str.length === 1) return str;
  let out = '';
  for (let i = 0; i + 1 < str.length; i += 2) out += String.fromCharCode(str.charCodeAt(i) * 256 + str.charCodeAt(i + 1));
  return out;
};

function parseToUnicode(text) {
  const map = new Map();
  const lx = new Lexer(text);
  let mode = null;
  let args = [];
  let v;
  while ((v = lx.value()) !== undefined) {
    if (v instanceof Op) {
      if (v.o === 'beginbfchar' || v.o === 'beginbfrange') { mode = v.o; args = []; }
      else if (v.o === 'endbfchar' || v.o === 'endbfrange') mode = null;
      continue;
    }
    if (!mode) continue;
    args.push(v);
    if (mode === 'beginbfchar' && args.length === 2) {
      map.set(hexCode(args[0].s), utf16(args[1].s));
      args = [];
    } else if (mode === 'beginbfrange' && args.length === 3) {
      const lo = hexCode(args[0].s);
      const hi = Math.min(hexCode(args[1].s), lo + 0xffff);
      for (let c = lo; c <= hi; c++) {
        if (Array.isArray(args[2])) { if (args[2][c - lo]) map.set(c, utf16(args[2][c - lo].s)); }
        else {
          const base = utf16(args[2].s);
          map.set(c, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + (c - lo)));
        }
      }
      args = [];
    }
  }
  return map;
}

async function loadFont(doc, ref) {
  const { get, stream } = doc;
  const f = get(ref) ?? {};
  const tu = f.ToUnicode ? parseToUnicode(binary(await stream(f.ToUnicode))) : null;
  if (f.Subtype?.n === 'Type0') {
    const enc = get(f.Encoding)?.n ?? '';
    const desc = get(get(f.DescendantFonts)?.[0]) ?? {};
    const widths = new Map();
    const w = get(desc.W) ?? [];
    for (let i = 0; i < w.length;) {
      const first = get(w[i]);
      const next = get(w[i + 1]);
      if (Array.isArray(next)) { next.forEach((x, k) => widths.set(first + k, get(x))); i += 2; }
      else { for (let c = first; c <= Math.min(next, first + 0xffff); c++) widths.set(c, get(w[i + 2])); i += 3; }
    }
    const ucs2 = /^Uni.*-(UCS2|UTF16)-/.test(enc);
    const identity = /^Identity/.test(enc);
    return {
      bytes: 2,
      // 有 ToUnicode 就照它；沒有的話只有 UCS2 類編碼能直接當字元，其他認不出
      char: (c) => tu?.get(c) ?? (ucs2 ? String.fromCharCode(c) : null),
      width: (c) => widths.get(c) ?? desc.DW ?? 1000,
      supported: identity || ucs2,
    };
  }
  const widths = get(f.Widths) ?? [];
  const first = f.FirstChar ?? 0;
  const symbolic = /Wingdings|Webdings|Symbol/i.test(f.BaseFont?.n ?? '');
  const latin = new TextDecoder('windows-1252');
  return {
    bytes: 1,
    char: (c) => tu?.get(c) ?? (symbolic ? null : latin.decode(new Uint8Array([c]))),
    width: (c) => get(widths[c - first]) ?? 500,
    supported: true,
  };
}

// ---------------------------------------------------------------- 頁面內容

const mul = (a, b) => [
  a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const IDENTITY = [1, 0, 0, 1, 0, 0];
const THIN = 2.5;

/** 旋轉的頁面轉回正向 */
function pageMatrix(page, get) {
  const [x0, y0, x1, y1] = (get(page.MediaBox) ?? [0, 0, 595, 842]).map(get);
  const w = x1 - x0;
  const h = y1 - y0;
  const rot = ((get(page.Rotate) ?? 0) % 360 + 360) % 360;
  const base = [1, 0, 0, 1, -x0, -y0];
  if (rot === 90) return mul(base, [0, -1, 1, 0, 0, w]);
  if (rot === 180) return mul(base, [-1, 0, 0, -1, w, h]);
  if (rot === 270) return mul(base, [0, 1, -1, 0, h, 0]);
  return base;
}

async function runContent(doc, content, resources, ctm, out, fonts, depth) {
  const { get, stream } = doc;
  const res = get(resources) ?? {};
  const fontRes = get(res.Font) ?? {};
  const xobjects = get(res.XObject) ?? {};
  const fontOf = async (name) => {
    const ref = fontRes[name];
    const key = ref instanceof Ref ? ref.num : ref;
    if (!fonts.has(key)) fonts.set(key, await loadFont(doc, ref));
    return fonts.get(key);
  };
  const lx = new Lexer(content);
  let gs = { ctm, font: null, size: 0, tc: 0, tw: 0, th: 1, tl: 0, rise: 0, render: 0 };
  const stack = [];
  let tm = IDENTITY;
  let lm = IDENTITY;
  let args = [];
  let path = [];    // { x0, y0, x1, y1 } 直線；rect: true 的是矩形
  let cur = null;
  let start = null;
  const marked = [];   // BDC／BMC 的巢狀，記內容編號

  const newline = (tx, ty) => { lm = mul([1, 0, 0, 1, tx, ty], lm); tm = lm; };
  const show = (str) => {
    const font = gs.font;
    if (!font) return;
    if (!font.supported) fail('這份 PDF 的字型編碼不支援，文字讀出來會是錯的。請改匯入 Word 檔');
    for (let i = 0; i < str.length; i += font.bytes) {
      const code = hexCode(str.slice(i, i + font.bytes));
      const w0 = font.width(code) / 1000;
      const trm = mul(tm, gs.ctm);
      const [x, y] = apply(trm, 0, gs.rise);
      const sx = Math.hypot(trm[0], trm[1]);
      const sy = Math.hypot(trm[2], trm[3]);
      const tx = (w0 * gs.size + gs.tc + (font.bytes === 1 && code === 32 ? gs.tw : 0)) * gs.th;
      const c = font.char(code);
      const bad = c === null || c === '' || /[\uE000-\uF8FF\uFFFD\u0000-\u0008]/.test(c);
      // 部首區、相容漢字（部分轉檔工具會用）換回一般字，班名、科目才比對得到
      const text = bad ? '\uFFFD' : /[\u2E80-\u2FDF\uF900-\uFAFF]/.test(c) ? c.normalize('NFKC') : c;
      const mcid = marked.findLast((n) => n != null);
      const glyph = { c: text, x, y, w: w0 * gs.size * gs.th * sx, h: Math.abs(gs.size * sy), block: mcid == null ? null : out.paragraphs.get(`${out.page}|${mcid}`) ?? null };
      if (gs.render === 3) out.hidden++;
      else out.glyphs.push(glyph);
      tm = mul([1, 0, 0, 1, tx, 0], tm);
    }
  };
  const line = (a, b) => path.push({ x0: a[0], y0: a[1], x1: b[0], y1: b[1] });
  const paint = (fill, strokes) => {
    for (const seg of path) {
      if (seg.rect) {
        const xs = seg.pts.map((p) => p[0]);
        const ys = seg.pts.map((p) => p[1]);
        const [l, r, b, t] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        if (fill && t - b <= THIN && r - l > THIN) out.h.push({ y: (t + b) / 2, a: l, b: r });
        else if (fill && r - l <= THIN && t - b > THIN) out.v.push({ x: (l + r) / 2, a: b, b: t });
        else if (strokes) { out.h.push({ y: b, a: l, b: r }, { y: t, a: l, b: r }); out.v.push({ x: l, a: b, b: t }, { x: r, a: b, b: t }); }
      } else if (strokes) {
        const dx = Math.abs(seg.x1 - seg.x0);
        const dy = Math.abs(seg.y1 - seg.y0);
        if (dy <= 0.8 && dx > THIN) out.h.push({ y: (seg.y0 + seg.y1) / 2, a: Math.min(seg.x0, seg.x1), b: Math.max(seg.x0, seg.x1) });
        else if (dx <= 0.8 && dy > THIN) out.v.push({ x: (seg.x0 + seg.x1) / 2, a: Math.min(seg.y0, seg.y1), b: Math.max(seg.y0, seg.y1) });
        else if (dx > 5 && dy > 5) out.diagonals.push(seg);
      }
    }
    path = [];
  };

  let v;
  while ((v = lx.value()) !== undefined) {
    if (!(v instanceof Op)) { args.push(v); continue; }
    const a = args;
    args = [];
    switch (v.o) {
      case 'q': stack.push({ ...gs }); break;
      case 'Q': if (stack.length) gs = stack.pop(); break;
      case 'cm': gs.ctm = mul(a.slice(-6), gs.ctm); break;
      case 'BT': tm = IDENTITY; lm = IDENTITY; break;
      case 'BMC': marked.push(null); break;
      case 'BDC': { const d = a[1] instanceof Name ? get(get(res.Properties)?.[a[1].n]) : a[1]; marked.push(typeof d?.MCID === 'number' ? d.MCID : null); break; }
      case 'EMC': marked.pop(); break;
      case 'Tf': gs.font = await fontOf(a[0]?.n); gs.size = a[1] ?? 0; break;
      case 'Tc': gs.tc = a[0] ?? 0; break;
      case 'Tw': gs.tw = a[0] ?? 0; break;
      case 'Tz': gs.th = (a[0] ?? 100) / 100; break;
      case 'TL': gs.tl = a[0] ?? 0; break;
      case 'Ts': gs.rise = a[0] ?? 0; break;
      case 'Tr': gs.render = a[0] ?? 0; break;
      case 'Td': newline(a[0] ?? 0, a[1] ?? 0); break;
      case 'TD': gs.tl = -(a[1] ?? 0); newline(a[0] ?? 0, a[1] ?? 0); break;
      case 'Tm': lm = a.slice(-6); tm = lm; break;
      case 'T*': newline(0, -gs.tl); break;
      case 'Tj': show(a[0]?.s ?? ''); break;
      case "'": newline(0, -gs.tl); show(a[0]?.s ?? ''); break;
      case '"': gs.tw = a[0]; gs.tc = a[1]; newline(0, -gs.tl); show(a[2]?.s ?? ''); break;
      case 'TJ':
        for (const x of a[0] ?? []) {
          if (x instanceof Str) show(x.s);
          else if (typeof x === 'number') tm = mul([1, 0, 0, 1, (-x / 1000) * gs.size * gs.th, 0], tm);
        }
        break;
      case 'm': cur = apply(gs.ctm, a[0], a[1]); start = cur; break;
      case 'l': { const p = apply(gs.ctm, a[0], a[1]); if (cur) line(cur, p); cur = p; break; }
      case 'c': case 'v': case 'y': cur = apply(gs.ctm, a.at(-2), a.at(-1)); break;
      case 'h': if (cur && start) { line(cur, start); cur = start; } break;
      case 're': {
        const [x, y, w, h] = a.slice(-4);
        path.push({ rect: true, pts: [apply(gs.ctm, x, y), apply(gs.ctm, x + w, y), apply(gs.ctm, x + w, y + h), apply(gs.ctm, x, y + h)] });
        break;
      }
      case 'S': paint(false, true); break;
      case 's': if (cur && start) line(cur, start); paint(false, true); break;
      case 'f': case 'F': case 'f*': paint(true, false); break;
      case 'B': case 'B*': case 'b': case 'b*': paint(true, true); break;
      case 'n': path = []; break;
      case 'Do': {
        const ref = xobjects[a[0]?.n];
        const x = get(ref);
        if (x?.Subtype?.n === 'Image') out.images++;
        else if (x?.Subtype?.n === 'Form' && depth < 8) {
          const m = x.Matrix ? mul(x.Matrix.map(get), gs.ctm) : gs.ctm;
          await runContent(doc, binary(await stream(ref)), x.Resources ?? resources, m, out, fonts, depth + 1);
        }
        break;
      }
      case 'BI': {
        out.images++;
        const end = /[\x00\t\n\x0c\r ]EI(?=[\x00\t\n\x0c\r ]|$)/g;
        end.lastIndex = lx.i;
        lx.i = end.exec(content) ? end.lastIndex : content.length;
        break;
      }
      default: break;
    }
  }
}

// ---------------------------------------------------------------- 表格

/** 同一條線上相接的線段併起來（Word 把框線畫成一段段細矩形） */
function mergeSegments(list, pos) {
  const sorted = [...list].sort((p, q) => p[pos] - q[pos]);
  const lines = [];
  let group = [];
  const flush = () => {
    if (!group.length) return;
    const at = group.reduce((n, s) => n + s[pos], 0) / group.length;
    let now = null;
    for (const s of group.sort((p, q) => p.a - q.a)) {
      if (now && s.a <= now.b + 1.5) now.b = Math.max(now.b, s.b);
      else { now = { [pos]: at, a: s.a, b: s.b }; lines.push(now); }
    }
    group = [];
  };
  for (const s of sorted) {
    if (group.length && s[pos] - group.at(-1)[pos] > 1.5) flush();
    group.push(s);
  }
  flush();
  return lines;
}

const cluster = (values, tol = 2.5) => {
  const out = [];
  let group = [];
  for (const v of [...values].sort((a, b) => a - b)) {
    if (group.length && v - group.at(-1) > tol) { out.push(group.reduce((n, x) => n + x, 0) / group.length); group = []; }
    group.push(v);
  }
  if (group.length) out.push(group.reduce((n, x) => n + x, 0) / group.length);
  return out;
};

/** 線段依相交分組，每組是一個表格 */
function findTables(hRaw, vRaw) {
  const h = mergeSegments(hRaw, 'y');
  const v = mergeSegments(vRaw, 'x');
  const parent = [...h, ...v].map((_, i) => i);
  const root = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  h.forEach((a, i) => v.forEach((b, j) => {
    if (b.x >= a.a - 2 && b.x <= a.b + 2 && a.y >= b.a - 2 && a.y <= b.b + 2) parent[root(i)] = root(h.length + j);
  }));
  const groups = new Map();
  const add = (i, key, line) => { const r = root(i); if (!groups.has(r)) groups.set(r, { h: [], v: [] }); groups.get(r)[key].push(line); };
  h.forEach((l, i) => add(i, 'h', l));
  v.forEach((l, i) => add(h.length + i, 'v', l));
  const tables = [];
  for (const g of groups.values()) {
    const xs = cluster(g.v.map((l) => l.x));
    const ys = cluster(g.h.map((l) => l.y)).reverse();   // 由上往下
    if (xs.length < 2 || ys.length < 2 || (xs.length === 2 && ys.length === 2)) continue;   // 單一方框不是表格
    tables.push({ xs, ys, h: g.h, v: g.v });
  }
  return tables;
}

/** 表格線 → 合併後的儲存格範圍 */
function regions(t) {
  const rows = t.ys.length - 1;
  const cols = t.xs.length - 1;
  const parent = Array.from({ length: rows * cols }, (_, i) => i);
  const root = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const covers = (lines, pos, at, mid) => lines.some((l) => Math.abs(l[pos] - at) <= 2.5 && l.a <= mid + 0.5 && l.b >= mid - 0.5);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (c + 1 < cols && !covers(t.v, 'x', t.xs[c + 1], (t.ys[r] + t.ys[r + 1]) / 2)) parent[root(r * cols + c)] = root(r * cols + c + 1);
      if (r + 1 < rows && !covers(t.h, 'y', t.ys[r + 1], (t.xs[c] + t.xs[c + 1]) / 2)) parent[root(r * cols + c)] = root((r + 1) * cols + c);
    }
  }
  const out = new Map();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = root(r * cols + c);
      const g = out.get(k) ?? { r0: r, r1: r, c0: c, c1: c, n: 0, glyphs: [], diagonal: false };
      Object.assign(g, { r0: Math.min(g.r0, r), r1: Math.max(g.r1, r), c0: Math.min(g.c0, c), c1: Math.max(g.c1, c), n: g.n + 1 });
      out.set(k, g);
    }
  }
  const list = [...out.values()];
  if (list.some((g) => g.n !== (g.r1 - g.r0 + 1) * (g.c1 - g.c0 + 1))) fail('PDF 裡有一個表格的框線不完整，分不出儲存格，讀出來可能錯位。請改匯入 Word 檔');
  return list.map((g) => ({ ...g, left: t.xs[g.c0], right: t.xs[g.c1 + 1], top: t.ys[g.r0], bottom: t.ys[g.r1 + 1] }));
}

const CJK = /[\u3000-\u303F\u3400-\u9FFF\uFF00-\uFFEF]/;

/** 字依基線分行；回傳由上到下 { text, y, left, right, h } */
function toLines(glyphs) {
  const sorted = [...glyphs].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const g of sorted) {
    const l = lines.at(-1);
    if (l && Math.abs(l.y - g.y) <= Math.max(l.h, g.h) * 0.45) { l.glyphs.push(g); l.h = Math.max(l.h, g.h); }
    else lines.push({ y: g.y, h: g.h, glyphs: [g] });
  }
  return lines.map((l) => {
    let text = '';
    let prev = null;
    const solid = [];
    for (const g of l.glyphs.sort((a, b) => a.x - b.x)) {
      if (prev) {
        const gap = g.x - (prev.x + prev.w);
        // 中文字之間的小空隙是分散對齊，不是空格
        const limit = CJK.test(prev.c) && CJK.test(g.c) ? l.h * 2 : l.h * 0.25;
        if (gap > limit && !/\s$/.test(text) && !/^\s/.test(g.c)) text += ' ';
      }
      text += g.c;
      prev = g;
      if (g.c.trim()) solid.push(g);
    }
    return { text, y: l.y, h: l.h, block: solid[0]?.block ?? null, left: solid.length ? solid[0].x : 0, right: solid.length ? solid.at(-1).x + solid.at(-1).w : 0 };
  }).filter((l) => l.text.trim());
}

/**
 * 儲存格內的行 → 段落。有結構標記時：同一段落、而且上一行已經排滿（放不下下一行的第一個字）＝自動換行，接在一起；
 * 其他情形（不同段落、手動換行）各自一段。沒有標記就一行一段（由呼叫端提醒使用者核對）。
 */
function cellParagraphs(lines, width) {
  const out = [];
  let prev = null;
  for (const l of lines) {
    if (prev && l.block != null && prev.block === l.block && prev.right - prev.left + l.h * 1.2 > width - 11) out[out.length - 1] += l.text;
    else out.push(l.text.trim());
    prev = l;
  }
  return out;
}

function buildPage(out) {
  const tables = findTables(out.h, out.v).map((t) => ({ ...t, cells: regions(t) }));
  const free = [];
  for (const g of out.glyphs) {
    const cx = g.x + g.w / 2;
    const cy = g.y + g.h * 0.35;
    let home = null;
    for (const t of tables) {
      if (cx < t.xs[0] || cx > t.xs.at(-1) || cy > t.ys[0] || cy < t.ys.at(-1)) continue;
      home = t.cells.find((c) => cx >= c.left && cx <= c.right && cy <= c.top && cy >= c.bottom) ?? null;
      if (home) break;
    }
    if (home) home.glyphs.push(g);
    else free.push(g);
  }
  for (const d of out.diagonals) {
    const cx = (d.x0 + d.x1) / 2;
    const cy = (d.y0 + d.y1) / 2;
    for (const t of tables) for (const c of t.cells) {
      if (cx > c.left && cx < c.right && cy < c.top && cy > c.bottom && Math.abs(d.x1 - d.x0) > (c.right - c.left) * 0.6) c.diagonal = true;
    }
  }
  const blocks = toLines(free).map((l) => ({ top: l.y, block: { type: 'p', text: l.text } }));
  for (const t of tables) {
    const rows = [];
    for (let r = 0; r < t.ys.length - 1; r++) {
      rows.push(t.cells.filter((c) => c.r0 <= r && c.r1 >= r).sort((a, b) => a.c0 - b.c0).map((c) => {
        const first = c.r0 === r;
        const paragraphs = first ? cellParagraphs(toLines(c.glyphs), c.right - c.left) : [''];
        const paras = paragraphs.length ? paragraphs : [''];
        return {
          gridStart: c.c0, span: c.c1 - c.c0 + 1,
          vMerge: c.r1 > c.r0 ? (first ? 'restart' : 'continue') : null,
          diagonal: c.diagonal ? 'pdf' : null, paragraphs: paras, text: paras.join('\n'),
        };
      }));
    }
    blocks.push({ top: t.ys[0], left: t.xs[0], block: { type: 'table', rows } });
  }
  return blocks.sort((a, b) => b.top - a.top || (a.left ?? 0) - (b.left ?? 0)).map((x) => x.block);
}

/**
 * PDF 檔（ArrayBuffer/Uint8Array）→ blocks（和 readDocx 相同格式）。
 * 讀不準就丟 PdfError（中文訊息），不回傳半套內容。
 */
export async function readPdf(data) {
  const bytes = toBytes(data);
  if (!isPdf(bytes)) fail('不是 PDF 檔');
  const doc = await loadObjects(bytes);
  const fonts = new Map();
  const blocks = [];
  const scanned = [];
  let chars = 0;
  let unknown = 0;
  const { pages, paragraphs } = pageList(doc);
  let tagged = true;
  for (const [i, page] of pages.entries()) {
    const out = { glyphs: [], h: [], v: [], diagonals: [], images: 0, hidden: 0, page: page.num, paragraphs };
    const parts = [];
    for (const ref of [page.Contents].flatMap((c) => (Array.isArray(doc.get(c)) ? doc.get(c) : [c]))) {
      const s = await doc.stream(ref);
      if (s) parts.push(binary(s));
    }
    await runContent(doc, parts.join('\n'), page.Resources, pageMatrix(page, doc.get), out, fonts, 0);
    const solid = out.glyphs.filter((g) => g.c.trim());
    // 整頁沒有看得到的字、卻有影像或隱藏文字：掃描頁
    if (!solid.length && (out.images || out.hidden)) { scanned.push(i + 1); continue; }
    chars += solid.length;
    unknown += solid.filter((g) => g.c === '\uFFFD').length;
    // 頁首頁尾本來就沒有段落標記；大半的字都沒有才算這份 PDF 沒有標記
    if (solid.filter((g) => g.block != null).length < solid.length / 2) tagged = false;
    blocks.push(...buildPage(out));
  }
  if (scanned.length) {
    fail(scanned.length === pages.length
      ? '這份 PDF 是掃描影像，沒有可以直接讀的文字。程式不做文字辨識（OCR），請改匯入 Word 檔，或由原始檔另存 PDF'
      : `這份 PDF 的第 ${scanned.join('、')} 頁是掃描影像，讀不到內容。整份沒有匯入，避免漏掉這幾頁`);
  }
  if (!chars) fail('這份 PDF 裡讀不到任何文字（可能是圖片或向量圖形）。請改匯入 Word 檔');
  if (unknown) fail(`這份 PDF 有 ${unknown} 個字讀不出來（字型沒有文字對照表），為避免讀錯整份沒有匯入。請改匯入 Word 檔`);
  // 給解析器用：來源是 PDF；沒有段落標記時，格子裡的分段是依版面推測的
  return Object.assign(blocks, { fromPdf: true, tagged });
}
