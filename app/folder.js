// 換資料夾（Issue #146）：讀兩邊、比較、決定要寫什麼。不碰畫面。
// 原則：使用者按下決定之前不寫任何檔案；換過去之後原資料夾的內容不動。
import { unwrap } from './storage.js';
import { normalizeData, trackedClasses, trackedStudents } from './model.js';
import { attendanceCoverage } from './dashboard.js';

/** 一份資料的摘要：統計班級數、學生數、缺曠紀錄到哪一天 */
export function dataSummary(data) {
  const classes = trackedClasses(data);
  let through = '';
  for (const c of attendanceCoverage(data).values()) for (const r of c.ranges) if (r.to > through) through = r.to;
  return { classes: classes.length, students: classes.reduce((n, c) => n + trackedStudents(c).length, 0), through };
}

/** 資料夾裡的資料檔；沒有資料檔回傳 null，內容壞掉丟出中文訊息。只讀不寫 */
export async function readFolder(store) {
  const text = await store.readCurrent();
  if (text === null) return null;
  const obj = unwrap(text);
  return { text, data: normalizeData(obj.data), savedAt: obj.savedAt ?? '' };
}

/**
 * 依使用者的決定寫入「要換過去的資料夾」，回傳換過去後要用的資料。
 * how：load 載入那裡的資料；overwrite 用目前的蓋過去（原檔先進備份）；move 搬過去空資料夾；blank 在空資料夾建立新資料。
 * 任何一步失敗就丟出錯誤，呼叫端維持原資料夾。
 */
export async function applyFolderChoice(store, how, { current, blank }) {
  if (how === 'load') {
    const there = await readFolder(store);
    if (!there) throw new Error('那個資料夾裡的資料檔不見了');
    store.lastText = there.text;
    return { data: there.data, savedAt: there.savedAt };
  }
  const text = await store.readCurrent();
  if (how === 'overwrite') {
    store.lastText = text;
    await store.backupCurrent();   // 備份失敗就不覆蓋
  } else {
    // 選的時候是空的；現在有檔案（雲端硬碟剛同步下來）就不蓋
    if (text !== null) throw new Error('那個資料夾剛剛出現了資料檔（可能是雲端硬碟同步下來的），請再選一次');
    store.lastText = null;
  }
  const data = how === 'blank' ? blank() : current;
  const { savedAt } = await store.save(data);
  return { data, savedAt: savedAt.toISOString() };
}
