// 最小假 DOM：讓測試真的載入 app/main.js、按畫面上畫出來的按鈕（#317）。
// 只做 main.js 用得到的部分：把 innerHTML 解析成元素樹、簡單選擇器、事件往上傳。不排版、不計算樣式。
// 用法：const dom = installDom(); await import('../app/main.js'); 之後 dom.click(...)、dom.change(...)。

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => (e[0] === '#'
  ? String.fromCodePoint(Number(e[1] === 'x' || e[1] === 'X' ? `0${e.slice(1)}` : e.slice(1))) : ENTITIES[e] ?? m));
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

class Target {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(fn); }
  removeEventListener(type, fn) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter((x) => x !== fn)); }
}

class Text {
  constructor(data) { this.data = data; this.parentElement = null; }
  get textContent() { return this.data; }
}

class Element extends Target {
  constructor(tag, doc) {
    super();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.attributes = new Map();
    this.childNodes = [];
    this.parentElement = null;
    this.style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; }, getPropertyValue(k) { return this[k] ?? ''; } };
    this.scrollTop = 0; this.scrollLeft = 0; this.offsetHeight = 0; this.offsetWidth = 0;
    this.clientWidth = 0; this.scrollWidth = 0; this.clientHeight = 0; this.scrollHeight = 0;
  }
  // ---- 屬性 ----
  getAttribute(n) { return this.attributes.get(n) ?? null; }
  setAttribute(n, v) { this.attributes.set(n, String(v)); }
  removeAttribute(n) { this.attributes.delete(n); }
  hasAttribute(n) { return this.attributes.has(n); }
  get id() { return this.getAttribute('id') ?? ''; }
  set id(v) { this.setAttribute('id', v); }
  get className() { return this.getAttribute('class') ?? ''; }
  set className(v) { this.setAttribute('class', v); }
  get name() { return this.getAttribute('name') ?? ''; }
  get type() { return this.getAttribute('type') ?? (this.tagName === 'INPUT' ? 'text' : this.tagName === 'BUTTON' ? 'submit' : ''); }
  set type(v) { this.setAttribute('type', v); }
  get href() { return this.getAttribute('href') ?? ''; }
  set href(v) { this.setAttribute('href', v); }
  get download() { return this.getAttribute('download') ?? ''; }
  set download(v) { this.setAttribute('download', v); }
  get classList() {
    const el = this;
    const list = () => el.className.split(/\s+/).filter(Boolean);
    return {
      contains: (c) => list().includes(c),
      add: (...cs) => { el.className = [...new Set([...list(), ...cs])].join(' '); },
      remove: (...cs) => { el.className = list().filter((x) => !cs.includes(x)).join(' '); },
      toggle(c, on = !list().includes(c)) { this[on ? 'add' : 'remove'](c); return on; },
    };
  }
  get dataset() {
    const el = this;
    return new Proxy({}, {
      get: (_, k) => el.attributes.get(`data-${kebab(String(k))}`),
      set: (_, k, v) => { el.setAttribute(`data-${kebab(String(k))}`, v); return true; },
      deleteProperty: (_, k) => { el.removeAttribute(`data-${kebab(String(k))}`); return true; },
      has: (_, k) => el.attributes.has(`data-${kebab(String(k))}`),
      ownKeys: () => [...el.attributes.keys()].filter((n) => n.startsWith('data-')).map((n) => camel(n.slice(5))),
      getOwnPropertyDescriptor: (_, k) => ({ enumerable: true, configurable: true, value: el.attributes.get(`data-${kebab(String(k))}`) }),
    });
  }
  // ---- 表單 ----
  get value() {
    if (this._value !== undefined) return this._value;
    if (this.tagName === 'SELECT') {
      const opts = this.querySelectorAll('option');
      return (opts.find((o) => o.hasAttribute('selected')) ?? opts[0])?.value ?? '';
    }
    if (this.tagName === 'TEXTAREA') return this.textContent;
    if (this.tagName === 'OPTION') return this.getAttribute('value') ?? this.textContent;
    return this.getAttribute('value') ?? (['checkbox', 'radio'].includes(this.type) ? 'on' : '');
  }
  set value(v) { this._value = String(v); }
  get checked() { return this._checked ?? this.hasAttribute('checked'); }
  set checked(v) { this._checked = !!v; }
  get disabled() { return this.hasAttribute('disabled'); }
  set disabled(v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled'); }
  get open() { return this.hasAttribute('open'); }
  set open(v) { if (v) this.setAttribute('open', ''); else this.removeAttribute('open'); }
  // ---- 樹 ----
  get children() { return this.childNodes.filter((n) => n instanceof Element); }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this.childNodes = []; if (v !== '') this.append(String(v)); }
  get innerHTML() { return this._html ?? ''; }
  set innerHTML(v) { this._html = String(v); this.childNodes = []; parseInto(this, this._html); }
  set outerHTML(v) {
    const p = this.parentElement;
    if (!p) return;
    const box = new Element('div', this.ownerDocument);
    box.innerHTML = v;
    for (const n of box.childNodes) n.parentElement = p;
    p.childNodes.splice(p.childNodes.indexOf(this), 1, ...box.childNodes);
  }
  _adopt(n) {
    if (typeof n === 'string') n = new Text(n);
    n.remove?.();
    n.parentElement = this;
    return n;
  }
  appendChild(n) { this.childNodes.push(this._adopt(n)); return n; }
  append(...ns) { for (const n of ns) this.appendChild(n); }
  prepend(...ns) { this.childNodes.unshift(...ns.map((n) => this._adopt(n))); }
  insertAdjacentHTML(where, markup) {
    const box = new Element('div', this.ownerDocument);
    box.innerHTML = markup;
    for (const n of where === 'afterbegin' || where === 'afterend' ? [...box.childNodes].reverse() : [...box.childNodes]) this.insertAdjacentElement(where, n);
  }
  after(...ns) { let at = this; for (const n of ns) { at.insertAdjacentElement('afterend', n); at = n; } }
  before(...ns) { for (const n of ns) this.insertAdjacentElement('beforebegin', n); }
  replaceChildren(...ns) { this.childNodes = []; this.append(...ns); }
  get nextElementSibling() { const s = this.parentElement?.children ?? []; return s[s.indexOf(this) + 1] ?? null; }
  get previousElementSibling() { const s = this.parentElement?.children ?? []; return s[s.indexOf(this) - 1] ?? null; }
  insertAdjacentElement(where, el) {
    const p = this.parentElement;
    if (where === 'afterbegin') this.prepend(el);
    else if (where === 'beforeend') this.append(el);
    else if (p) { const i = p.childNodes.indexOf(this) + (where === 'afterend' ? 1 : 0); p.childNodes.splice(i, 0, p._adopt(el)); }
    return el;
  }
  remove() {
    const p = this.parentElement;
    if (p) p.childNodes.splice(p.childNodes.indexOf(this), 1);
    this.parentElement = null;
  }
  contains(n) { for (let x = n; x; x = x.parentElement) if (x === this) return true; return false; }
  *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
  matches(sel) { return parseSelector(sel).some((chain) => matchChain(this, chain)); }
  closest(sel) { for (let x = this; x; x = x.parentElement) if (x.matches(sel)) return x; return null; }
  querySelectorAll(sel) { const list = parseSelector(sel); return [...this.walk()].filter((el) => list.some((chain) => matchChain(el, chain, this))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  getElementById(id) { for (const el of this.walk()) if (el.id === id) return el; return null; }
  // ---- 表格 ----
  get tHead() { return this.children.find((e) => e.tagName === 'THEAD') ?? null; }
  get tFoot() { return this.children.find((e) => e.tagName === 'TFOOT') ?? null; }
  get tBodies() { return this.children.filter((e) => e.tagName === 'TBODY'); }
  get rows() { return [...this.walk()].filter((e) => e.tagName === 'TR'); }
  get cells() { return this.children.filter((e) => e.tagName === 'TD' || e.tagName === 'TH'); }
  get colSpan() { return Number(this.getAttribute('colspan') ?? 1); }
  get rowSpan() { return Number(this.getAttribute('rowspan') ?? 1); }
  get cellIndex() { return this.parentElement?.cells.indexOf(this) ?? -1; }
  // ---- 畫面行為（不做事） ----
  focus() { this.ownerDocument.activeElement = this; }
  blur() { this.ownerDocument.activeElement = this.ownerDocument.body; }
  click() { return this.ownerDocument.fire(this, 'click'); }
  scrollIntoView() {}
  scrollTo() {}
  scrollBy() {}
  getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  getClientRects() { return []; }
  setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
}

// ---- 解析 ----
const TOKEN = /<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'=<>`/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|[^<]+|</g;
const ATTR = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function parseInto(root, html) {
  const stack = [root];
  for (const m of html.matchAll(TOKEN)) {
    const [all, close, open, attrs, selfClose] = m;
    const top = stack.at(-1);
    if (close) {
      const i = stack.findLastIndex((e) => e.tagName === close.toUpperCase());
      if (i > 0) stack.length = i;
    } else if (open) {
      const el = new Element(open, root.ownerDocument);
      for (const a of attrs.matchAll(ATTR)) el.attributes.set(a[1], decode(a[2] ?? a[3] ?? a[4] ?? ''));
      el.parentElement = top;
      top.childNodes.push(el);
      if (!selfClose && !VOID.has(open.toLowerCase())) stack.push(el);
    } else if (!all.startsWith('<!')) {
      const t = new Text(decode(all));
      t.parentElement = top;
      top.childNodes.push(t);
    }
  }
}

// ---- 選擇器：tag、#id、.class、[attr]、[attr="v"]、[attr^="v"]、:not()、:disabled、:checked、:scope、後代與子代、逗號 ----
const cache = new Map();
function splitTop(s, seps) {
  const out = []; let depth = 0; let quote = ''; let cur = '';
  for (const ch of s) {
    if (quote) { if (ch === quote) quote = ''; } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '[' || ch === '(') depth++; else if (ch === ']' || ch === ')') depth--;
    if (!quote && !depth && seps.includes(ch)) { out.push(cur, ch); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}
function parseCompound(s) {
  const tests = [];
  const re = /^([a-zA-Z][\w-]*|\*)|#((?:\\.|[\w-])+)|\.((?:\\.|[\w-])+)|\[\s*([\w-]+)\s*(?:([\^$*]?=)\s*(?:"((?:\\.|[^"])*)"|'((?:\\.|[^'])*)'|([^\]\s]+))\s*)?\]|:not\(((?:[^()]|\([^()]*\))*)\)|:(disabled|checked|enabled|scope)/y;
  let i = 0;
  while (i < s.length) {
    re.lastIndex = i;
    const m = re.exec(s);
    if (!m) throw new Error(`假 DOM 不支援的選擇器：${s}`);
    i = re.lastIndex;
    const [, tag, id, cls, attr, op, v1, v2, v3, not, pseudo] = m;
    const unesc = (x) => x.replace(/\\(.)/g, '$1');
    if (tag && tag !== '*') tests.push((el) => el.tagName === tag.toUpperCase());
    else if (id) tests.push((el) => el.id === unesc(id));
    else if (cls) tests.push((el) => el.classList.contains(unesc(cls)));
    else if (attr) {
      const want = v1 ?? v2 ?? v3;
      const v = want === undefined ? undefined : unesc(want);
      tests.push((el) => {
        const got = el.getAttribute(attr);
        if (got === null) return false;
        return op === undefined ? true : op === '=' ? got === v : op === '^=' ? got.startsWith(v) : op === '$=' ? got.endsWith(v) : got.includes(v);
      });
    } else if (not !== undefined) { const inner = parseSelector(not); tests.push((el) => !inner.some((c) => matchChain(el, c))); }
    else if (pseudo === 'scope') tests.push((el, scope) => el === scope);
    else if (pseudo) tests.push((el) => (pseudo === 'checked' ? el.checked : pseudo === 'disabled' ? el.disabled : !el.disabled));
  }
  return (el, scope) => tests.every((t) => t(el, scope));
}
function parseSelector(sel) {
  if (cache.has(sel)) return cache.get(sel);
  const list = splitTop(sel, [',']).filter((x) => x !== ',').map((one) => {
    const parts = splitTop(one.trim().replace(/\s*>\s*/g, '>'), [' ', '>']).filter((x) => x !== '');
    const chain = []; let comb = null;
    for (const p of parts) {
      if (p === ' ' || p === '>') comb = comb === '>' ? '>' : p;
      else { chain.push({ test: parseCompound(p), comb }); comb = null; }
    }
    return chain;
  });
  cache.set(sel, list);
  return list;
}
function matchChain(el, chain, scope, i = chain.length - 1) {
  if (!chain[i].test(el, scope)) return false;
  if (i === 0) return true;
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (matchChain(p, chain, scope, i - 1)) return true;
    if (chain[i].comb === '>') return false;
  }
  return false;
}

/** 裝到 globalThis；回傳操作用的小工具 */
export function installDom({ hash = '#/overview', consent = true } = {}) {
  const window = new Target();
  const document = new Element('#document', null);
  document.ownerDocument = document;
  const html = new Element('html', document);
  const body = new Element('body', document);
  document.appendChild(html);
  html.appendChild(body);
  body.innerHTML = '<div id="update-bar"></div><div id="app"></div>';
  Object.assign(document, {
    documentElement: html, body, activeElement: body, title: '',
    createElement: (t) => new Element(t, document),
    fonts: { ready: Promise.resolve() },
  });

  const store = new Map(consent ? [['zcc-consent', '1']] : []);
  const localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const downloads = [];
  let current = hash;
  const hashEvent = () => queueMicrotask(() => { for (const fn of window.listeners.get('hashchange') ?? []) fn({ type: 'hashchange' }); });
  const location = {
    origin: 'http://localhost', pathname: '/app/index.html', search: '',
    get hash() { return current; },
    set hash(v) { const next = v.startsWith('#') ? v : `#${v}`; if (next !== current) { current = next; hashEvent(); } },
    get href() { return `${this.origin}${this.pathname}${current}`; },
    replace(v) { this.hash = v; },
    reload() {},
  };
  const history = { state: null, replaceState(_, __, url) { if (url?.startsWith('#')) current = url; }, pushState(a, b, url) { this.replaceState(a, b, url); } };
  Object.assign(window, {
    document, location, history, localStorage, scrollY: 0, scrollX: 0, innerWidth: 1280, innerHeight: 800,
    scrollTo() {}, scrollBy() {}, print() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: (fn) => setTimeout(fn),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    zccBooted: undefined,
  });

  // 下載：<a download> 按下時記下檔名與內容
  const blobs = new Map();
  const createObjectURL = (b) => { const url = `blob:${blobs.size + 1}`; blobs.set(url, b); return url; };
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = () => {};

  const define = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  define('window', window);
  define('document', document);
  define('location', location);
  define('history', history);
  define('localStorage', localStorage);
  define('navigator', { userAgent: 'node', locks: null });
  define('CSS', { escape: (s) => String(s).replace(/["\\\]\[#.:()]/g, '\\$&') });
  define('requestAnimationFrame', window.requestAnimationFrame);
  define('getComputedStyle', window.getComputedStyle);
  define('matchMedia', window.matchMedia);
  define('Node', Element);
  define('HTMLElement', Element);
  // main.js 的提示訊息用長計時器自己收掉；不讓它們拖住測試結束
  const realTimeout = globalThis.setTimeout;
  const later = (fn, ms, ...args) => { const t = realTimeout(fn, ms, ...args); if (ms >= 1000) t.unref?.(); return t; };
  define('setTimeout', later);
  Object.assign(window, { setTimeout: later, clearTimeout, setInterval: () => 0, clearInterval() {} });

  const app = () => document.getElementById('app');
  const tick = () => new Promise((ok) => realTimeout(ok));
  const errors = [];

  /** 事件從元素往上傳到 document、window；回傳 Promise（等 async 的處理跑完） */
  async function fire(target, type, init = {}) {
    const e = {
      type, target, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, stopped: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; },
      ...init,
    };
    // 冒泡路徑先定下來：處理過程中整頁重畫不影響
    const path = [];
    for (let x = target; x; x = x.parentElement) path.push(x);
    path.push(window);
    const waits = [];
    for (const node of path) {
      e.currentTarget = node;
      for (const fn of [...(node.listeners?.get(type) ?? [])]) waits.push(fn.call(node, e));
      if (e.stopped) break;
    }
    if (type === 'click' && !e.defaultPrevented) {
      const link = target.closest('a[href]');
      if (link?.hasAttribute('download')) downloads.push({ name: link.getAttribute('download'), blob: blobs.get(link.href) });
      else if (link?.href.startsWith('#')) location.hash = link.href;
    }
    await Promise.all(waits);
    await tick();
    return e;
  }

  /** 畫面上找一個元素；找不到就失敗（測試按的必須是畫出來的東西） */
  function $(selector) {
    const el = document.querySelector(selector);
    if (!el) throw new Error(`畫面上找不到 ${selector}（目前 ${current}）`);
    return el;
  }
  const byAction = (action, data = {}) => $(`[data-action="${action}"]${Object.entries(data).map(([k, v]) => `[data-${kebab(k)}="${CSS.escape(v)}"]`).join('')}`);

  document.fire = fire;

  return {
    window, document, downloads, errors, fire, $, tick,
    get html() { return app().innerHTML; },
    get text() { return app().textContent; },
    exists: (selector) => !!document.querySelector(selector),
    all: (selector) => document.querySelectorAll(selector),
    byAction,
    /** 按按鈕或連結 */
    async click(action, data) {
      const el = typeof action === 'string' ? byAction(action, data) : action;
      if (el.disabled) throw new Error(`按鈕停用中：${el.getAttribute('data-action')}`);
      return fire(el, 'click');
    },
    /** 改方塊（boolean）、下拉或欄位（字串）、選檔（File 陣列） */
    async change(el, value) {
      if (typeof value === 'boolean') el.checked = value;
      else if (Array.isArray(value)) el.files = value;
      else el.value = value;
      return fire(el, 'change');
    },
    async goto(h) { location.hash = h; await tick(); },
  };
}
