/**
 * 寬表格元件（設計系統「表格」規格）。通案：所有 .scroll 包著的表格
 *   1. 欄位超出寬度時用原生水平捲軸捲動（使用者 2026-12-28：不要 ‹ › 按鈕，直接用水平捲軸）。
 *      捲軸放在表格下方、黏在視窗底部，表格還在畫面上就看得到，不用捲到表格最下面。
 *   2. 包裝 .scroll 用 overflow-x: clip，不當捲動容器：欄名列、月份列的 sticky 才會對整頁固定在頁首下方，
 *      整頁也只有一條垂直捲軸。水平位置由下方捲軸帶動表格平移（transform），觸控板左右滑、Shift＋滾輪、觸控左右滑都可以。
 *   3. 表格加 data-freeze="N" 就把前 N 欄固定在左邊（班級、座號、姓名、曠課累計等識別欄），只有後面的欄位捲動。
 *   4. 右（左）邊還有內容時邊緣淡出；Tab 移到看不到的格子會自動捲過去。
 */

/** 前 N 欄各自的 left 位移（px）：前面各欄寬度累加 */
export function freezeOffsets(widths, n) {
  const out = [];
  let x = 0;
  for (let i = 0; i < Math.min(n, widths.length); i++) { out.push(x); x += widths[i]; }
  return out;
}

/** 捲動狀態：能否往左、往右（容許 1px 誤差）。可見寬 0＝在收合區裡還沒顯示，不算超出 */
export function scrollState({ scrollLeft, scrollWidth, clientWidth }) {
  const over = clientWidth > 0 && scrollWidth - clientWidth > 1;
  return { over, left: over && scrollLeft > 1, right: over && scrollLeft + clientWidth < scrollWidth - 1 };
}

/** 水平位置限制在 0～（表格寬−可見寬） */
export const clampX = (x, scrollWidth, clientWidth) => Math.max(0, Math.min(Math.round(x), Math.max(0, scrollWidth - clientWidth)));

/** 滾輪事件是不是「想左右捲」：有水平量且比垂直量大，或按著 Shift */
export function wheelDx({ deltaX = 0, deltaY = 0, shiftKey = false }) {
  if (shiftKey && !deltaX) return deltaY;
  return Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : 0;
}

/** 讓某一格整格看得到要捲到哪裡（cellLeft/cellRight 是表格座標；frozen 是左邊固定欄的寬度） */
export function revealX(x, { cellLeft, cellRight, clientWidth, frozen = 0 }) {
  if (cellLeft < frozen) return x;   // 固定欄本身
  if (cellLeft - x < frozen) return cellLeft - frozen;
  if (cellRight - x > clientWidth) return cellRight - clientWidth;
  return x;
}

/**
 * 凍結前 n 欄要標哪些格子。要算欄位位置，不能用 row.cells 的順序：直向合併（rowspan）蓋住的列，
 * 第一格已經是第二欄以後。回傳 [[格子, 是不是最右邊那一欄]]。
 */
export function frozenCells(rows, n) {
  const busy = [];   // 每一欄還被上面的合併格蓋住幾列
  const out = [];
  for (const row of rows) {
    let col = 0;
    for (const cell of row.cells) {
      while (busy[col] > 0) col++;
      const width = cell.colSpan || 1;
      if (col < n) out.push([cell, col + width === n]);
      for (let i = 0; i < width; i++) busy[col + i] = cell.rowSpan || 1;
      col += width;
    }
    for (let i = 0; i < busy.length; i++) if (busy[i] > 0) busy[i]--;
  }
  return out;
}

function freeze(table) {
  const n = Number(table.dataset.freeze) || 0;
  if (!n) return 0;
  const head = table.tHead?.rows[0] ?? table.rows[0];
  if (!head) return 0;
  const widths = [...head.cells].slice(0, n).map((c) => c.offsetWidth);
  for (const [c, last] of frozenCells([...table.rows].filter((r) => !r.classList.contains('month-row')), n)) {
    c.classList.add('frz');
    c.classList.toggle('frz-last', last);
  }
  return widths.reduce((a, b) => a + b, 0);
}

const state = new WeakMap();
const sizes = (box) => { const t = box.querySelector(':scope > table'); return { scrollWidth: t ? t.offsetWidth : box.clientWidth, clientWidth: box.clientWidth }; };

function setX(box, x) {
  const st = state.get(box);
  if (!st) return;
  const { scrollWidth, clientWidth } = sizes(box);
  st.x = clampX(x, scrollWidth, clientWidth);
  const table = box.querySelector(':scope > table');
  if (table) {
    table.style.transform = st.x ? `translateX(${-st.x}px)` : '';
    table.style.setProperty('--sx', `${st.x}px`);
    table.style.setProperty('--sxr', `${Math.min(0, st.x + clientWidth - scrollWidth)}px`);   // 固定在右邊的欄（調課紀錄的操作欄）
  }
  if (st.bar.scrollLeft !== st.x) st.bar.scrollLeft = st.x;
  update(box);
}

function update(box) {
  const st = state.get(box);
  if (!st) return;
  const { scrollWidth, clientWidth } = sizes(box);
  const s = scrollState({ scrollLeft: st.x, scrollWidth, clientWidth });
  box.classList.toggle('can-left', s.left);
  box.classList.toggle('can-right', s.right);
  box.classList.toggle('fits', !s.over);
  box.classList.toggle('over', s.over);
  // 右邊還藏著幾欄（Issue #208）：欄名格右緣超出可見範圍的欄數；固定在右邊的操作欄不算
  const head = box.querySelector(':scope > table')?.tHead?.rows[0];
  if (head && s.right) {
    const cells = [...head.cells];
    const fixedRight = box.querySelector(':scope > table')?.dataset.freezeRight ? 1 : 0;
    const more = cells.slice(0, cells.length - fixedRight).filter((c) => c.offsetLeft + c.offsetWidth - st.x > clientWidth + 1).length;
    if (more) box.dataset.more = String(more); else delete box.dataset.more;
  } else delete box.dataset.more;
  // 提示放在表格外（表格上方右側）：.scroll 是 overflow-x: clip，放在裡面會被裁掉或蓋住欄名
  // 寬表格才放這一列（和下方捲軸同時出現），捲到最右邊只是清空文字，版面不跳動
  if (st.hint) { st.hint.hidden = !s.over; st.hint.firstChild.textContent = box.dataset.more ? `→ 還有 ${box.dataset.more} 欄` : ''; }
  st.bar.hidden = !s.over;
  st.bar.firstChild.style.width = `${scrollWidth}px`;
  st.bar.style.width = `${clientWidth}px`;
  if (!s.over && st.x) setX(box, 0);
}

/** 寬度變了（視窗改大小、收合區展開）：固定欄與水平位置重算 */
function refresh(box) {
  const st = state.get(box);
  if (!st) return;
  const t = box.querySelector(':scope > table');
  if (t) st.frozen = freeze(t);
  setX(box, st.x);
}

/** render 之後呼叫：幫每個 .scroll 接上下方捲軸、固定欄、邊緣淡出 */
export function enhanceWideTables(root) {
  for (const box of root.querySelectorAll('.scroll')) {
    if (state.has(box)) { update(box); continue; }
    const table = box.querySelector(':scope > table');
    const frozen = table ? freeze(table) : 0;
    const bar = document.createElement('div');
    bar.className = 'hbar no-print';
    bar.hidden = true;
    bar.setAttribute('aria-hidden', 'true');   // 鍵盤用 Tab 移到格子時會自動捲過去；捲軸本身不必再進 Tab 順序
    bar.tabIndex = -1;
    bar.appendChild(document.createElement('div'));
    box.after(bar);
    const hint = document.createElement('div');
    hint.className = 'more-cols no-print';
    hint.hidden = true;
    hint.setAttribute('aria-hidden', 'true');
    hint.appendChild(document.createElement('span'));
    box.before(hint);
    state.set(box, { x: 0, bar, frozen, hint });
    bar.addEventListener('scroll', () => { if (bar.scrollLeft !== state.get(box).x) setX(box, bar.scrollLeft); }, { passive: true });
    box.addEventListener('wheel', (e) => {
      if (!box.classList.contains('over')) return;
      const dx = wheelDx(e);
      if (!dx) return;
      const before = state.get(box).x;
      setX(box, before + dx);
      if (state.get(box).x !== before) e.preventDefault();
    }, { passive: false });
    let drag = null;
    box.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' && box.classList.contains('over')) drag = { id: e.pointerId, x0: e.clientX, s0: state.get(box).x }; });
    box.addEventListener('pointermove', (e) => { if (drag && e.pointerId === drag.id) setX(box, drag.s0 - (e.clientX - drag.x0)); });
    for (const ev of ['pointerup', 'pointercancel']) box.addEventListener(ev, () => { drag = null; });
    box.addEventListener('focusin', (e) => {
      const cell = e.target.closest('td, th');
      if (!cell || !box.classList.contains('over') || cell.classList.contains('frz')) return;
      const t = box.querySelector(':scope > table');
      const st = state.get(box);
      const left = cell.getBoundingClientRect().left - t.getBoundingClientRect().left;
      setX(box, revealX(st.x, { cellLeft: left, cellRight: left + cell.offsetWidth, clientWidth: box.clientWidth, frozen: st.frozen }));
      box.scrollLeft = 0;   // 瀏覽器自己捲 clip 區時拉回（表格位置只由 transform 決定）
    });
    // 收合區裡的表格畫出來時寬 0，展開才量得到（Issue 476）
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => refresh(box)).observe(box);
    update(box);
  }
}

let wired = false;
/** 視窗大小改變時重算（只接一次） */
export function watchWideTables(getRoot) {
  if (wired || typeof window === 'undefined') return;
  wired = true;
  let queued = false;
  window.addEventListener('resize', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      for (const box of getRoot().querySelectorAll('.scroll')) refresh(box);
    });
  });
}
