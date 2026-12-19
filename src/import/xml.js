// 最小 XML 解析器：把 docx 的 XML 轉成 { name, attrs, children } 樹。
// 不處理 DTD；文字節點以 { text } 表示。瀏覽器與 Node 都能用（不依賴 DOMParser）。

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      // 超出 Unicode 範圍（> 0x10FFFF）或代理區的數字實體照原樣保留，不丟 RangeError
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

const ATTR_RE = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

export function parseXml(xml) {
  const root = { name: '#root', attrs: {}, children: [] };
  const stack = [root];
  const tagRe = /<(\/?)([^\s/>!?]+)([^>]*?)(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g;
  let last = 0;
  let m;
  while ((m = tagRe.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m.index > last) {
      const t = xml.slice(last, m.index);
      if (t) top.children.push({ text: decodeEntities(t) });
    }
    last = tagRe.lastIndex;
    if (m[5] !== undefined) { top.children.push({ text: m[5] }); continue; }
    if (!m[2]) continue; // 註解、宣告
    if (m[1]) {
      // 結束標籤：往上找到同名者
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === m[2]) { stack.length = i; break; }
      }
      continue;
    }
    const attrs = {};
    let a;
    ATTR_RE.lastIndex = 0;
    while ((a = ATTR_RE.exec(m[3]))) attrs[a[1]] = decodeEntities(a[3] ?? a[4] ?? '');
    const el = { name: m[2], attrs, children: [] };
    top.children.push(el);
    if (!m[4] && !m[3].endsWith('/')) stack.push(el);
  }
  return root;
}

/** 直接子元素 */
export function kids(el, name) {
  return (el?.children ?? []).filter((c) => c.name && (name == null || c.name === name));
}

export function kid(el, name) {
  return (el?.children ?? []).find((c) => c.name === name) ?? null;
}

/** 深度優先走訪所有元素；skip(元素) 為真時整個子樹略過 */
export function* walk(el, skip = null) {
  for (const c of el?.children ?? []) {
    if (c.name && !(skip && skip(c))) {
      yield c;
      yield* walk(c, skip);
    }
  }
}
