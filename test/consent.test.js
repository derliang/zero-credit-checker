// 使用前同意：沒同意就蓋著對話框；條文改了要重新同意。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CONSENT_KEY, consentDialog, hasConsent, saveConsent, termsStamp } from '../app/consent.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

test('條文不同指紋就不同；舊指紋不算同意', () => {
  assert.notEqual(termsStamp('甲'), termsStamp('乙'));
  const s = memory();
  s.setItem(CONSENT_KEY, termsStamp('舊條文'));
  assert.equal(hasConsent(s), false);
});

test('沒同意過要問；同意後記在瀏覽器，寫不進去時這個分頁內也記得', () => {
  const s = memory();
  assert.equal(hasConsent(s), false);
  saveConsent({ setItem() { throw new Error('隱私模式'); } });
  assert.equal(hasConsent(s), true);
  saveConsent(s);
  assert.equal(s.getItem(CONSENT_KEY), termsStamp());
});

test('對話框：寫明自行承擔風險、按鈕預設停用、沒有取消、連到版權聲明', () => {
  const out = String(consentDialog());
  assert.ok(out.includes('同意自行承擔使用本程式的一切風險'));
  assert.match(out, /data-action="consent-accept" disabled/);
  assert.ok(out.includes('href="#/copyright"'));
  assert.doesNotMatch(out, /取消/);
});

test('接線：還沒載入資料的畫面沒同意就蓋上對話框；版權聲明頁不蓋', () => {
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.match(main, /hasConsent\(\) \? '' : consentDialog\(\)/);
  assert.match(main, /case 'consent-accept':/);
  assert.match(main, /e\.target\.id === 'consent-check'/);
  const copyrightBranch = main.slice(main.indexOf("if (!app.data && r.name === 'copyright')"), main.indexOf("if (!app.data || r.name === 'setup')"));
  assert.doesNotMatch(copyrightBranch, /consentDialog/);
});

test('接線：沒同意時背景設成 inert，鍵盤 Tab 走不到後面的按鈕', () => {
  const main = readFileSync(new URL('../app/main.js', import.meta.url), 'utf8');
  assert.match(main, /if \(!hasConsent\(\)\) for \(const el of root\.children\) if \(!el\.classList\.contains\('dialog-back'\)\) el\.inert = true;/);
});
