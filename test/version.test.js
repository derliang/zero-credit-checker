// 版號寫在三個地方，要一起改：package.json、src/version.js（engine.js 由此讀）、version.json（Teacher Hub 讀這份）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGINE_VERSION } from '../src/engine.js';
import { isValidDate } from '../src/date.js';
import { RELEASE_DATE } from '../src/version.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (f) => JSON.parse(readFileSync(join(root, f), 'utf8'));

test('三處版號一致，發布日期是存在的日期', () => {
  const v = json('version.json');
  assert.match(ENGINE_VERSION, /^\d+\.\d+\.\d+$/);
  assert.deepEqual({ package: json('package.json').version, version: v.version, label: v.label }, { package: ENGINE_VERSION, version: ENGINE_VERSION, label: ENGINE_VERSION });
  assert.ok(isValidDate(v.releaseDate), `version.json 的 releaseDate 不是正確日期：${v.releaseDate}`);
  assert.equal(RELEASE_DATE, v.releaseDate, 'src/version.js 的 RELEASE_DATE 要和 version.json 的 releaseDate 一起改');
});
