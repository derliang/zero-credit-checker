// 拖放匯入時分辨 Word 檔是調課單還是課表：只看表格欄名與標題，不解析內容。
// 判斷不了就回傳 null，由呼叫端請使用者改用按鈕選檔，不猜。

const flat = (s) => String(s ?? '').replace(/\s+/g, '');

/**
 * @param {object[]} blocks readDocx 的結果
 * @returns {'mv'|'tt'|null} 調課單／課表／看不出來
 */
export function docxKindOf(blocks) {
  const texts = blocks.map((b) => flat(b.type === 'table' ? b.rows.flat().map((c) => c.text).join(' ') : b.text));
  // 調課單的表格一定同時有「原訂」「改訂」兩欄（和 parseMovesBlocks 的判斷相同）
  if (blocks.some((b, i) => b.type === 'table' && texts[i].includes('原訂') && texts[i].includes('改訂'))) return 'mv';
  if (texts.some((t) => /課程表|課表/.test(t))) return 'tt';
  return null;
}
