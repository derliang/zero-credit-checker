// 版權聲明（使用者 2026-12-31）：條文的唯一來源。LICENSE 是 copyrightText() 的輸出，網頁 #/copyright 也讀這裡。
// 改條文後跑 node -e "import('./app/copyright.js').then(m=>require('fs').writeFileSync('LICENSE',m.copyrightText()))"
// 聲明裡不放姓名、帳號、email 與網址；回報連結只在頁尾。
import { html } from './ui.js';

export const COPYRIGHT_HREF = '#/copyright';

export const COPYRIGHT_TITLE = '版權聲明';

export const COPYRIGHT_INTRO = '本聲明適用於「0 學分檢核小幫手」（zero-credit-checker，以下稱本程式）。';

export const COPYRIGHT_SECTIONS = [
  { heading: '著作權', lines: [
    '本程式是替聖功女中量身打造的工具，© 2026。',
    '本程式公開提供使用，不代表放棄著作權。',
  ] },
  { heading: '允許的使用', lines: [
    '歡迎非商業用途自由使用本網站。',
    '歡迎把本網站的網址分享給有需要的人。',
  ] },
  { heading: '禁止事項', lines: [
    '不得修改原始碼。',
    '不得作為商業用途。',
    '不得另外架設網站，也不得自行複製或散布本程式。',
  ] },
  { heading: '轉載與散布', lines: [
    '本程式只能透過本網站使用。',
    '分享時請給本網站的網址。',
    '不得另外架設網站，也不得自行複製或散布本程式。',
    '署名與版權聲明是原始碼的一部分，移除或改寫即屬修改原始碼。',
  ] },
  { heading: '資料與隱私', lines: [
    '你匯入和輸入的資料只在你的瀏覽器裡處理，不會上傳到任何伺服器。',
    '資料存在你自己選的資料夾或你下載的檔案；瀏覽器另外記住配色設定、你選過的資料夾，以及你是否同意過本聲明。',
    '存檔、備份與下載的報表可能含學生個人資料，請依學校的規定妥善保管。',
  ] },
  { heading: '免責聲明', lines: [
    '本程式依現狀提供，不附任何明示或默示的擔保。',
    '使用本程式即表示同意自行承擔一切風險。',
    '除法律另有強制規定外，開發者不負賠償責任。',
    '檢核結果僅供參考，實際成績與學分以學校核定為準。',
    '正式使用前，請自行核對原始資料與檢核結果，並保留資料備份。',
  ] },
  { heading: '問題回報', lines: [
    '如有任何建議與功能需求，歡迎使用網頁頁尾的「提交 Issue」連結。',
    'Issue 是公開頁面，請勿附上任何學生資料。',
  ] },
  { heading: '聲明修訂', lines: [
    '本聲明可能隨版本更新而修訂，以本網站目前顯示的內容為準。',
  ] },
];

const NUMERALS = '一二三四五六七八九十';

/** 純文字版：LICENSE 的全部內容 */
export function copyrightText() {
  const sections = COPYRIGHT_SECTIONS.map((s, i) => [`${NUMERALS[i]}、${s.heading}`, ...s.lines].join('\n'));
  return `${[`0 學分檢核小幫手（zero-credit-checker）${COPYRIGHT_TITLE}`, COPYRIGHT_INTRO, ...sections].join('\n\n')}\n`;
}

/** home：還沒載入資料時沒有導覽列，給一條回開始頁的連結 */
export function copyrightView({ home = false } = {}) {
  return html`<div class="page legal">
    ${home ? html`<p><a href="#/setup">‹ 回開始頁</a></p>` : ''}
    <div class="page-head"><div class="ph-main"><h1>${COPYRIGHT_TITLE}</h1><p class="sub">${COPYRIGHT_INTRO}</p></div></div>
    <div class="card">${COPYRIGHT_SECTIONS.map((s, i) => html`<section>
      <h2>${NUMERALS[i]}、${s.heading}</h2>${s.lines.map((line) => html`<p>${line}</p>`)}
    </section>`)}</div>
  </div>`;
}
