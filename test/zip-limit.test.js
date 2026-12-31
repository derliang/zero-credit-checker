// ZIP 解壓上限要邊解邊擋（Issue #314）：合成資料
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { inflateRaw, openZip, MAX_ENTRY_BYTES } from '../src/import/zip.js';
import { makeZip } from './helpers/docx-builder.js';

test('超過上限就停止讀取，不等全部解完', async (t) => {
  const packed = new Uint8Array(deflateRawSync(Buffer.alloc(32 * 1024 * 1024)));
  const Real = globalThis.DecompressionStream;
  let produced = 0;
  // 數一下解壓串流實際被讀出多少
  globalThis.DecompressionStream = class {
    constructor(format) {
      const inner = new Real(format);
      this.writable = inner.writable;
      this.readable = inner.readable.pipeThrough(new TransformStream({ transform(c, out) { produced += c.length; out.enqueue(c); } }));
    }
  };
  t.after(() => { globalThis.DecompressionStream = Real; });
  assert.equal(await inflateRaw(packed, 1024 * 1024), null);
  assert.ok(produced < 4 * 1024 * 1024, `讀了 ${produced} 位元組`);
});

test('沒超過上限：內容和原本一樣', async () => {
  const text = Buffer.from('虛構內容'.repeat(50000));
  const out = await inflateRaw(new Uint8Array(deflateRawSync(text)));
  assert.ok(Buffer.from(out).equals(text));
});

test('目錄謊報大小的超大項目：讀到上限就丟出「超過」的錯誤', async () => {
  const zip = makeZip({ 'word/document.xml': Buffer.alloc(MAX_ENTRY_BYTES + 1024) });
  const b = Buffer.from(zip);
  // 中央目錄的解壓後大小改成很小，讓目錄檢查放行
  b.writeUInt32LE(10, b.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 24);
  await assert.rejects(openZip(new Uint8Array(b)).read('word/document.xml'), /解壓後超過 100 MB/);
});
