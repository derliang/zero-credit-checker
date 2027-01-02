// 版號。獨立一個檔、不 import 任何東西：開著舊版分頁時 app/update.js 會重新讀它來比對有沒有新版。
export const VERSION = '1.100.0';
// 版本日期：和 version.json 的 releaseDate 一起改（test/version.test.js 會比對）。頁尾顯示用
export const RELEASE_DATE = '2027-01-02';
