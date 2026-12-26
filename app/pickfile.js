// 開檔案視窗時直接停在「下載」資料夾。瀏覽器不讓網頁自己讀下載資料夾，檔案仍要由使用者點選。

export const canStartInDownloads = (win) => typeof win?.showOpenFilePicker === 'function';

/**
 * 回傳 File；使用者按取消回傳 null；瀏覽器不支援或打不開回傳 undefined（改用一般的選檔欄位）。
 * 不給 id：有 id 時瀏覽器會停在上次用過的資料夾，不一定是下載。
 */
export async function pickFromDownloads(win, { description, accept }) {
  if (!canStartInDownloads(win)) return undefined;
  try {
    const [handle] = await win.showOpenFilePicker({ startIn: 'downloads', types: [{ description, accept }] });
    return await handle.getFile();
  } catch (err) {
    return err?.name === 'AbortError' ? null : undefined;
  }
}
