// 解析規則版號（#310）：匯入時跟著資料存起來，之後規則改了才知道哪些資料要拿原始檔重新核對。
// 某種檔的讀法改了、同一個原始檔會讀出不同結果時，那一種加一；只改訊息或畫面不加。
// 沒有版號的舊資料當成 0。
export const PARSER_REV = Object.freeze({ timetable: 1, moves: 1, attendance: 1 });

/** 原始檔的 SHA-256（十六進位）；環境沒有 Web Crypto（非 https、非 localhost）回傳空字串 */
export async function sha256Hex(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return '';
  return [...new Uint8Array(await subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export const parserStamp = (kind, sha256 = '') => ({ kind, rev: PARSER_REV[kind], ...(sha256 ? { sha256 } : {}) });

export const isStaleParser = (kind, item) => (item?.parser?.rev ?? 0) < PARSER_REV[kind];
