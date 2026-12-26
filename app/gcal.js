// 第二輪第 8 條：貼公開 Google 日曆網址 → 轉成 .ics 下載連結。瀏覽器不能跨站直接讀日曆內容，
// 所以由使用者下載後走原本的匯入預覽。不用 API 金鑰、不經任何中轉服務。
const ics = (id) => `https://calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`;
const CAL_ID = /^[^@\s/?#]+@[\w.-]+$/;

/** cid 可能是日曆 ID 本身，或它的 base64 */
function fromCid(value) {
  if (CAL_ID.test(value)) return value;
  try {
    const text = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    return CAL_ID.test(text) ? text : null;
  } catch { return null; }
}

const UNKNOWN = '認不出這個網址。請貼 Google 日曆「整合行事曆」裡的公開網址（iCal 格式）、嵌入網址，或分享連結。';

/** 回傳 { links, secret } 或 { error }。secret＝秘密網址（可以下載，但不記住） */
export function calendarLinks(text) {
  const raw = String(text ?? '').trim().replace(/^<iframe[^>]*\ssrc="([^"]+)"[\s\S]*$/i, '$1').replace(/&amp;/g, '&');
  if (!raw) return { error: '請先貼上行事曆網址。' };
  if (/@(group\.|import\.|group\.v\.)?calendar\.google\.com$/.test(raw) && CAL_ID.test(raw)) return { links: [ics(raw)], secret: false };
  let url;
  try { url = new URL(raw.replace(/^webcal:\/\//i, 'https://')); } catch { return { error: UNKNOWN }; }
  if (url.protocol !== 'https:') return { error: UNKNOWN };
  if (url.hostname === 'calendar.app.google') return { error: '這是短網址，程式看不到它指向哪個日曆。請在瀏覽器打開後，改貼網址列上的完整網址。' };
  const google = url.hostname === 'calendar.google.com' || (url.hostname === 'www.google.com' && url.pathname.startsWith('/calendar'));
  if (/\.ics$/i.test(url.pathname)) return { links: [url.href], secret: /\/private-[^/]+\//.test(url.pathname) };
  if (!google) return { error: UNKNOWN };
  const ids = (url.pathname.endsWith('/embed') ? url.searchParams.getAll('src').map(fromCid) : [fromCid(url.searchParams.get('cid') ?? '')]).filter(Boolean);
  return ids.length ? { links: ids.map(ics), secret: false } : { error: UNKNOWN };
}
