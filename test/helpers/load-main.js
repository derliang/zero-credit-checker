// 在假 DOM 上載入 app/main.js（每個測試檔是獨立行程，各載一次）
import { installDom } from './fake-dom.js';

export async function loadMain(options = {}) {
  const dom = installDom(options);
  const logged = [];
  console.error = (...args) => logged.push(args.map((x) => x?.stack ?? String(x)).join(' '));
  dom.logged = logged;   // main.js 抓到的例外都走 console.error，測試結束時應該是空的
  const { app } = await import('../../app/main.js');
  await dom.tick();
  await dom.tick();
  return { dom, app };
}
