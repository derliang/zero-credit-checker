// 要在匯入 app/ 的模組之前先裝好假 DOM（import 的順序就是執行順序）
import { installDom } from './fake-dom.js';

export const dom = installDom();
