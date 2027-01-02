// 提示訊息（#324）：錯誤與注意事項留在操作位置旁、完成訊息用浮動提示
import { errorHelp } from './errorhelp.js';
import { findFocus } from './ui.js';
import { modalDialog } from './focus.js';
import { app, root } from './state.js';

export function setAnchor(focus) { lastAnchor = focus; }

/** 錯誤與需要注意的訊息：留在剛才操作的位置旁邊，直到按「知道了」、換頁或資料改動（規則 24） */
export function problem(msg) {
  app.ui.problem = { msg, tone: /^發生錯誤|失敗|讀不了|無法/.test(msg) ? 'danger' : 'warn', at: lastAnchor, route: location.hash, time: Date.now() };
  setTimeout(paintProblem);
}

export function paintProblem() {
  document.querySelectorAll('.problem').forEach((x) => x.remove());
  const p = app.ui.problem;
  if (!p || p.route !== location.hash) return;
  const note = document.createElement('div');
  note.className = `note ${p.tone} problem no-print`; note.setAttribute('role', 'alert');
  // 三段：發生什麼、為什麼、怎麼修（按鈕直接到該欄位或那一頁）
  const help = errorHelp(p.msg);
  const text = document.createElement('span'); text.className = 'problem-text';
  for (const [tag, line] of [['b', `${p.tone === 'danger' ? '✕' : '!'} ${p.msg}`], ['span', `為什麼：${help.why}`], ['span', `怎麼修：${help.how}`]]) {
    const el = document.createElement(tag); el.textContent = line; text.append(el);
  }
  const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn sm'; ok.textContent = '知道了';
  ok.onclick = () => { app.ui.problem = null; note.remove(); };
  const fix = help.fix && fixButton(help.fix, p);
  note.append(text, ...(fix ? [fix] : []), ok);
  const dlg = modalDialog();
  const el = findFocus(root, p.at);
  if (el && !el.closest('header, .top') && (!dlg || dlg.contains(el))) (el.closest('.actions, .toolbar') ?? el.closest('label') ?? el).insertAdjacentElement('afterend', note);
  else (dlg?.querySelector('.body') ?? root.querySelector('.page') ?? root).prepend(note);
  note.scrollIntoView({ block: 'nearest' });
}

let lastAnchor = null;

let jumpTimer = 0;

/** 跳到名單後框出來幾秒並移焦點（#259：名單已在畫面上時，只捲動看不出有反應） */
export function markJump(el) {
  clearTimeout(jumpTimer);
  document.querySelectorAll('.jump-hit').forEach((x) => x.classList.remove('jump-hit'));
  el.classList.add('jump-hit'); el.setAttribute('tabindex', '-1'); el.focus({ preventScroll: true });
  jumpTimer = setTimeout(() => el.classList.remove('jump-hit'), 2500);
}

function fixButton(fix, p) {
  const el = document.createElement(fix.href ? 'a' : 'button');
  el.className = 'btn sm primary'; el.textContent = fix.label;
  if (fix.href) el.href = fix.href;
  else {
    el.type = 'button';
    if (fix.action) el.dataset.action = fix.action;
    else el.onclick = () => {
      const target = fix.retry ? findFocus(root, p.at) : root.querySelector(fix.focus);
      if (!target) return;
      target.scrollIntoView({ block: 'center' });
      if (fix.retry) (target.closest('label') ?? target).click(); else target.focus();
    };
  }
  return el;
}

/** 匯入視窗開著時，浮著的訊息會蓋住上方的警示：拿下來交給視窗放在內文最上面。有按鈕的不拿 */
export function takeToast() {
  const el = document.querySelector('.toast');
  if (!el || el.querySelector('button')) return '';
  el.remove();
  return el.textContent;
}

/** 匯入視窗的 html；視窗開著時把還浮著的訊息收進內文，關掉視窗就忘掉 */
export function withToastNote(ui, draw) {
  let out = String(draw());
  if (!out) { ui.impNote = ''; return out; }
  const msg = takeToast();
  if (msg) { ui.impNote = msg; out = String(draw()); }
  return out;
}

export function toast(msg, action) {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'toast'; el.setAttribute('role', 'status'); el.textContent = msg;
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn sm'; btn.textContent = action.label;
    btn.addEventListener('click', () => { el.remove(); try { action.run(); } catch (err) { problem(err.message); } });
    el.appendChild(btn);
  }
  document.body.appendChild(el);
  // 對話框開著時放在標題列下方，不蓋住右上角的 ✕；平常放在頂端導覽（含步驟條）下方，不遮住步驟條（設計稿第二份第 28 項）
  setTimeout(() => {
    const dialog = document.querySelector('.dialog-back .dialog > header');
    const head = dialog ?? document.querySelector('.nav');
    // 位置列（右邊有「復原這次套用」與路徑）還看得到時，放在它下面，不蓋住
    const row = dialog ? null : document.querySelector('.loc-row') ?? document.querySelector('.crumbs.loc');
    const below = Math.max(head?.getBoundingClientRect().bottom ?? 0, row?.getBoundingClientRect().bottom ?? 0);
    if (below) { el.style.top = `${Math.max(12, below + 8)}px`; el.style.bottom = 'auto'; }
  });
  setTimeout(() => el.remove(), Math.max(action ? 10000 : 3000, msg.length * 100));
}
