// 開會投影模式（DESIGN.md §36.2）：只改畫面上的字，不改資料、不影響下載的報表。存在 sessionStorage，關掉瀏覽器自動恢復。
const KEY = 'zcc-projection';
export const MASK = '●●●';
const ATTRS = ['title', 'aria-label', 'data-label'];

export const projectionOn = () => { try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; } };
export function setProjection(on) {
  try { if (on) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY); } catch { /* 隱私模式 */ }
}

/** 全部學生姓名，長的在前（避免短名先把長名拆掉）；一個字的不蓋，免得蓋到一般用字 */
export function studentNames(data) {
  const names = (data?.classes ?? []).flatMap((c) => (c.students ?? []).map((s) => String(s.name ?? '').trim()));
  return [...new Set(names)].filter((n) => n.length >= 2).sort((a, b) => b.length - a.length);
}

export function maskText(text, names, mask = MASK) {
  let out = text;
  for (const n of names) if (out.includes(n)) out = out.split(n).join(mask);
  return out;
}

function maskNode(node, names) {
  if (node.nodeType === 3) {
    // 標題（學生頁）只寫座號
    const next = maskText(node.nodeValue, names, node.parentElement?.closest('h1') ? '' : MASK);
    if (next === node.nodeValue) return;
    const option = node.parentElement?.closest('option');
    if (option && !option.hasAttribute('value')) option.setAttribute('value', option.textContent);   // 選單送出的值不能跟著變
    node.nodeValue = next;
    return;
  }
  if (node.nodeType !== 1 || node.tagName === 'SCRIPT' || node.tagName === 'STYLE' || node.tagName === 'TEXTAREA') return;
  for (const a of ATTRS) {
    const v = node.getAttribute(a);
    if (v) { const next = maskText(v, names); if (next !== v) node.setAttribute(a, next); }
  }
  for (const child of node.childNodes) maskNode(child, names);
}

let observer = null;
/** 開著投影模式時蓋住畫面上的姓名，之後新畫出來的（抽屜、提示）也蓋。getNames 每次重讀，改名單後仍有效 */
export function applyProjection(root, getNames) {
  observer?.disconnect();
  observer = null;
  if (!projectionOn()) return;
  const names = getNames();
  if (!names.length) return;
  maskNode(root, names);
  observer = new MutationObserver((list) => {
    observer.disconnect();
    for (const m of list) {
      if (m.type === 'childList') for (const n of m.addedNodes) maskNode(n, names);
      else maskNode(m.target, names);
    }
    watch();
  });
  const watch = () => observer.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  watch();
}
