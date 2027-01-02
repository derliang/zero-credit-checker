// 網址與範圍（#324）：目前在哪一頁、看全校還是某一班
import { stepOfRoute } from './flow.js';
import { app } from './state.js';

const DETAIL_ROUTES = ['student', 'subject', 'roll'];

export function stepMarks(route) {
  const step = stepOfRoute(route);
  return DETAIL_ROUTES.includes(route) ? { cur: null, under: step } : { cur: step, under: null };
}

/** 首頁個人視角換了「目前查看」：回到範圍首頁 */
export function leaveHomeStudent() {
  const r = parseRoute();
  if (r.name === 'home' && r.args.length) history.replaceState(null, '', '#/home');
}

/** 目前範圍的代號：用來判斷「範圍被換掉了」（#300） */
export const scopeKey = () => (app.ui.cross ? `r:${app.ui.range?.grade ?? ''}:${app.ui.range?.ids?.join(',') ?? ''}` : `c:${app.data.currentClassId}`);

/** 不是用頁首選單、而是點卡片或連結把範圍縮小了：記下來，畫面上說一次 */
export function noteNarrowed(before) {
  if (scopeKey() === before || (app.ui.cross && !app.ui.range)) return;
  app.ui.scopeNote = scopeKey();
  app.ui.scopeFlash = true;
}

export function narrowTo(classId) {
  const before = scopeKey();
  app.data.currentClassId = classId; app.ui.cross = false; app.ui.range = null;
  noteNarrowed(before);
}

/** 第 1、8 項：頁首「目前查看」在每一頁都能選全校；學生頁、單科明細只屬一班（點進來自動切到該生班級，返回時仍是全校） */
export const crossRoute = (route) => !['student', 'subject'].includes(route);

/** 第 1、15 項：開啟資料時的預設畫面（設定頁「開啟時預設畫面」）：預設全校；也可記住上次的班級 */
export function openingView() {
  const s = app.data.settings ?? {};
  const last = s.defaultScope === 'last' && app.data.classes.some((c) => c.id === app.data.currentClassId);
  // 導師：沒指定「上次看的班」時，打開就看自己的班（§52）
  const mine = !last && app.data.classes.find((c) => c.name === s.homeroomClass);
  if (mine) app.data.currentClassId = mine.id;
  app.ui.cross = !last && !mine;
  if (app.ui.cross) app.ui.range = null;
  const h = location.hash;
  if (!h || h === '#' || h === '#/') { if (app.data.classes.length) history.replaceState(null, '', startHash()); }
  else if (s.defaultPage === 'todo' && (h === '#/home' || h === '#/overview')) history.replaceState(null, '', '#/todo');
}

/** 「打開時的頁面」：首頁（預設，就是檢核結果，舊的 'results' 也算）、待處理 */
export const startHash = () => ({ todo: '#/todo' })[app.data?.settings?.defaultPage] ?? '#/home';

export function parseRoute() {
  const [path, query] = (location.hash.slice(1) || '/home').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  return { name: parts[0] || 'home', args: parts.slice(1), query: new URLSearchParams(query ?? '') };
}
