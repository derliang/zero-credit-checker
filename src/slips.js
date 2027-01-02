// 調課單通案規則（2026-12-27）：以「單」為單位排序，更改／取消單自動找原單。
// 只處理資料關係，不看課表；課表的套用在 schedule.js，匯入核對在 import/moves.js。
// 第二套算法（crosscheck.js）刻意另外實作一份，兩邊改規則時要一起改。
import { toHalfWidth } from './import/common.js';

const pk = (p) => toHalfWidth(String(p ?? '')).trim();
const at = (x) => `${x?.date}#${pk(x?.period)}`;

/** 發單日：匯入時存在 issuedDate；舊存檔從單號尾端的「@YYYY-MM-DD」取 */
export const issuedDateOf = (m) => m.issuedDate ?? /@(\d{4}-\d{2}-\d{2})(~\d+)?$/.exec(m.sheetId ?? '')?.[1] ?? null;
/** 排序用的日期：沒寫發單日的單，匯入時用檔案裡前一張的日期（orderDate） */
export const orderDateOf = (m) => issuedDateOf(m) ?? m.orderDate ?? null;
/** 張次：匯入時記下檔案裡第幾張（order）；舊存檔用單號裡的號碼 */
export const sheetOrderOf = (m) => m.order ?? Number(/#師?(\d+)/.exec(m.sheetId ?? '')?.[1] ?? 0);

/**
 * 取消單上的列（匯入時存 slip: 'cancel'）：讓調課不成立、回到原課表，有沒有原單都一樣，本身不當成調課（使用者 2027-01-02）。
 * slipOff＝使用者按過「恢復」：這張取消單不算數，原單照調；沒有原單就照單上寫的調。
 */
export const isCancelSlip = (m) => m?.slip === 'cancel';
const CORRECT_NOTE = /更改|更正/;
/** 備註寫取消的列（不是整張取消單） */
export const rowCancelled = (m) => !!m.slipCancel || (/取消|作廢|撤銷|不調/.test(m.note ?? '') && !!issuedDateOf(m));

/**
 * 把一班的調課依單分組，依「發單日 → 張次 → 原本順序」排好。沒有日期的（手動登記）排最後。
 * @returns {Array<{ key, date, order, kind: 'normal'|'correct'|'cancel', rows: object[] }>}
 */
export function groupSheets(moves) {
  const groups = new Map();
  (moves ?? []).forEach((m, i) => {
    // 沒有單號的（手動登記、舊存檔）：同一天的視為同一批，才不會把互換拆開
    const key = m.sheetId && m.sheetId !== '人工' ? `${m.source ?? ''}|${m.sheetId}|${m.className ?? ''}${isCancelSlip(m) ? '|取消單' : ''}` : `無單號|${orderDateOf(m) ?? ''}`;
    if (!groups.has(key)) groups.set(key, { key, date: orderDateOf(m), order: sheetOrderOf(m), first: i, rows: [] });
    groups.get(key).rows.push(m);
  });
  const list = [...groups.values()];
  for (const s of list) {
    s.kind = s.rows.some(isCancelSlip) ? 'cancel'
      : s.rows.some((m) => m.slip === 'correct' || CORRECT_NOTE.test(m.note ?? '')) ? 'correct' : 'normal';
  }
  return list.sort((a, b) => (a.date ?? '￿').localeCompare(b.date ?? '￿') || a.order - b.order || a.first - b.first);
}

/** 可以參與比對的列：日期節次齊全、不是待確認、不是使用者手動取消 */
const usable = (m) => !m.pending && !(m.cancelled && !rowCancelled(m) && !isCancelSlip(m)) && m.from?.date && m.to?.date && m.from.period != null && m.to.period != null;

/** 同一張舊單裡和 hit 接在同一條換課鏈上的列（共用任一節次即相連） */
function chainOf(rows, hit) {
  const out = new Set(hit);
  const slots = new Set([...out].flatMap((m) => [at(m.from), at(m.to)]));
  for (let grew = true; grew;) {
    grew = false;
    for (const m of rows) {
      if (out.has(m) || !(slots.has(at(m.from)) || slots.has(at(m.to)))) continue;
      out.add(m);
      slots.add(at(m.from));
      slots.add(at(m.to));
      grew = true;
    }
  }
  return out;
}

/** 單據是哪一聯：班級通知單（對學生公告的那一聯）｜任課教師聯（單號帶「師」）｜null＝手動登記、沒有單號 */
const copyOf = (m) => (!m.sheetId || !String(m.sheetId).includes('#') ? null : String(m.sheetId).includes('#師') ? 'teacher' : 'class');

/**
 * 一律以班級通知單為準（使用者 2027-01-02：「調課單以班級聯為準，班級聯才是對學生公告的」）。
 * 同一班、同一天發的單，只要有班級通知單，教師聯裡和它相接的列（共用任一原訂或改訂節次，再沿教師聯的列延伸）都不算，
 * 等於沒有匯入過，和匯入先後無關；紀錄留著。沒寫發單日比不出是不是同一張，不在此列。
 * 班級通知單待確認、或使用者取消了那一筆，仍以它為準：不可改照教師聯調課。
 * @param moves 同一班的調課（要含待確認的，才看得到還沒確認的班級通知單）
 * @returns {Map<object, { status: 'duplicate'|'copy', by: object }>} 教師聯的列 → 為準的班級通知單列
 */
export function classCopyWins(moves) {
  const out = new Map();
  const days = new Map();   // 發單日 → { notice: 班級通知單的列, copies: 教師聯的列 }
  for (const m of moves ?? []) {
    if (m.classWins) { out.set(m, { status: 'copy', by: m.classWins }); continue; }   // app/model.js 先比過的（為準的那張還待確認，不在這份清單裡）
    const which = copyOf(m), day = issuedDateOf(m);
    if (!which || !day || !m.from?.date || !m.to?.date || (which === 'class' && isCancelSlip(m))) continue;
    const g = days.get(day) ?? days.set(day, { notice: [], copies: [] }).get(day);
    (which === 'class' ? g.notice : g.copies).push(m);
  }
  for (const { notice, copies } of days.values()) {
    if (!notice.length || !copies.length) continue;
    const reach = new Map();   // 節次 → 為準的班級通知單列
    for (const m of notice) for (const x of [at(m.to), at(m.from)]) if (!reach.has(x)) reach.set(x, m);
    for (let more = true; more;) {
      more = false;
      for (const m of copies) {
        if (out.has(m)) continue;
        const sameFrom = notice.find((x) => at(x.from) === at(m.from));
        const twin = notice.find((x) => at(x.from) === at(m.from) && at(x.to) === at(m.to));
        if (twin && !isCancelSlip(m)) { out.set(m, { status: 'duplicate', by: twin }); more = true; continue; }
        // 教師聯的取消單：班級通知單寫著同一節要調，才以班級通知單為準
        const by = sameFrom ?? (isCancelSlip(m) ? null : reach.get(at(m.from)) ?? reach.get(at(m.to)));
        if (!by) continue;
        out.set(m, { status: 'copy', by });
        if (!isCancelSlip(m)) for (const x of [at(m.from), at(m.to)]) if (!reach.has(x)) reach.set(x, by);
        more = true;
      }
    }
  }
  return out;
}

/**
 * 更改／取消單找原單，回傳哪些列停用。
 * 候選：同班、較早、與新單有任何一列「原訂節次相同」或「改訂節次相同」；重疊列數最多者為原單，同分取最近。
 * 原單中重疊列所在的整條換課鏈停用（只停其中幾列會留下接不起來的半條鏈），原單其他鏈照常。
 * @returns {{ replaced: Map<object, {status, by}>, pairs: object[], orphans: object[] }}
 *   status：'corrected'（被更改單取代）｜'withdrawn'（被取消單取消）｜'duplicate'（同一張單重複匯入）｜'notice'（取消單裡只用來指認的列）
 *   ｜'copy'（教師聯，以班級通知單為準）｜'waiting'（取消單還沒有原單：不調課，原單匯入後自動取消；和匯入先後無關）｜'restored'（使用者恢復過的取消單，照原單調）
 *   pairs：{ sheet, original, stopped, applied }　orphans：找不到原單的更改／取消單
 */
export function pairSheets(moves) {
  const replaced = classCopyWins(moves);
  const sheets = groupSheets((moves ?? []).filter((m) => usable(m) && !replaced.has(m)));
  const pairs = [];
  const orphans = [];
  const seen = new Map();   // 同日、同內容的單（兩份彙整檔重疊）只留一份
  const live = [];
  for (const s of sheets) {
    const off = s.kind === 'cancel' && s.rows.some((m) => m.slipOff);
    const sig = `${s.date}|${s.kind}|${off}|${s.rows.find((m) => m.restated)?.restated ?? ''}|${s.rows[0].slipNo ?? ''}|${s.rows.map((m) => `${at(m.from)}>${at(m.to)}`).sort().join(',')}`;
    const twin = seen.get(sig);
    if (twin && s.date) {
      for (const m of s.rows) replaced.set(m, { status: 'duplicate', by: twin.rows.find((x) => at(x.from) === at(m.from)) ?? twin.rows[0] });
      continue;
    }
    seen.set(sig, s);
    if (s.kind !== 'normal') {
      const noted = s.rows.filter((m) => CORRECT_NOTE.test(m.note ?? ''));
      const keys = s.kind === 'correct' && noted.length ? noted : s.rows;
      const froms = new Set(keys.map((m) => at(m.from)));
      const tos = new Set(keys.map((m) => at(m.to)));
      let best = null;
      // 取消單先認內容完全相同的那一張（含同一天發、或沒寫發單日而排在後面的）；沒有才看重疊最多的
      if (s.kind === 'cancel') {
        const way = (m, back) => (back ? `${at(m.to)}>${at(m.from)}` : `${at(m.from)}>${at(m.to)}`);
        const copy = (o) => {
          if (o.kind === 'cancel') return null;
          const left = o.rows.filter((m) => !replaced.has(m));
          // 整張照抄，或整張反過來寫
          for (const back of [false, true]) {
            const want = new Set(s.rows.map((m) => way(m, back)));
            const hit = left.filter((m) => want.has(way(m)));
            if (new Set(hit.map((m) => way(m))).size === want.size) return { o, hit };
          }
          return null;
        };
        for (const o of live) best = copy(o) ?? best;
        for (const o of sheets.slice(sheets.indexOf(s) + 1)) if (!best && (o.date === s.date || !o.date)) best = copy(o);
      }
      const exact = !!best;
      for (const o of exact ? [] : live) {
        const hit = o.rows.filter((m) => !replaced.has(m) && (froms.has(at(m.from)) || tos.has(at(m.to))));
        if (hit.length && (!best || hit.length >= best.hit.length)) best = { o, hit };   // live 已依時間排序，同分取較近的
      }
      if (off) {
        // 按過「恢復」的取消單：有原單就只是不算數，沒有原單才照單上寫的調
        if (best) for (const m of s.rows) replaced.set(m, { status: 'restored', by: best.hit[0] });
      } else if (best) {
        const stopped = [...chainOf(best.o.rows.filter((m) => !replaced.has(m)), best.hit)];
        const status = s.kind === 'cancel' ? 'withdrawn' : 'corrected';
        // 班級通知單和教師聯是同一張單的兩聯：取消其中一聯，同一天發、碰到同一節的另一聯一起取消（兩聯可能分開匯入）
        const teacher = (o) => String(o.rows[0].sheetId ?? '').includes('#師');
        if (s.kind === 'cancel' && best.o.date) for (const o of sheets) {
          if (o.kind === 'cancel' || o.date !== best.o.date || teacher(o) === teacher(best.o)) continue;
          const left = o.rows.filter((m) => !replaced.has(m) && !stopped.includes(m));
          const hit = left.filter((m) => stopped.some((x) => at(x.from) === at(m.from) || at(x.to) === at(m.to)));
          if (hit.length) stopped.push(...chainOf(left, hit));
        }
        // 同一筆原單可能分在好幾個檔（班級通知單、教師聯分開匯入）：較早、內容相同的列一起取消
        if (s.kind === 'cancel') for (const o of live) for (const m of o.rows) if (o !== best.o && !replaced.has(m) && stopped.some((x) => at(x.from) === at(m.from) && at(x.to) === at(m.to))) stopped.push(m);
        for (const m of stopped) replaced.set(m, { status, by: s.rows.find((x) => at(x.from) === at(m.from) || at(x.to) === at(m.to)) ?? s.rows[0] });
        const pure = s.kind === 'cancel';
        if (pure) for (const m of s.rows) replaced.set(m, { status: 'notice', by: stopped[0] });
        pairs.push({ sheet: s, original: best.o, stopped, applied: pure ? [] : s.rows });
      } else {
        orphans.push(s);
        if (s.kind === 'cancel') for (const m of s.rows) replaced.set(m, { status: 'waiting', by: m });
      }
    }
    live.push(s);
  }
  return { replaced, pairs, orphans };
}
