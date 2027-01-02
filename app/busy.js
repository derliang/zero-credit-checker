// 產生檔案時的進度視窗（#506）：進度條和匯入共用 progressBlock；期間整頁停用（inert），不會重按。
// 產生檔案的函式寫成產生器（每做一份先 yield 一次），同步版用 drain 跑完、畫面版用 runBusy 邊跑邊重畫。
import { html } from './ui.js';
import { progressBlock } from './views/progress.js';

export function drain(gen) {
  let r = gen.next();
  while (!r.done) r = gen.next();
  return r.value;
}

const paint = () => new Promise((ok) => setTimeout(ok, 30));
let running = false;

/**
 * 顯示進度並跑完產生器，回傳它的回傳值；已經有一件在跑時回傳 null。
 * @param {Element} root 產生期間停用的畫面
 * @param {Generator<{text, done, total}>} gen
 */
export async function runBusy(root, gen) {
  if (running) return null;
  running = true;
  const focused = document.activeElement;
  const box = document.createElement('div');
  box.className = 'dialog-back busy-back no-print';
  const show = (step) => {
    box.innerHTML = String(html`<section class="dialog busy-dialog" aria-label="正在產生檔案"><div class="body">${progressBlock(step)}</div></section>`);
  };
  try {
    show({ text: '正在產生檔案…' });
    document.body.append(box);
    root.inert = true;
    await paint();
    let r = gen.next();
    while (!r.done) {
      show(r.value);
      await paint();
      r = gen.next();
    }
    return r.value;
  } finally {
    running = false;
    root.inert = false;
    box.remove();
    focused?.focus?.({ preventScroll: true });
  }
}
