'use strict';
/* 無頭模式命令列解析的純函式測試 */
const assert = require('assert');
const { parseArgs, numberedFile, USAGE } = require('../lib/headless');

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('  ok ', name);
}

check('沒有 --headless 時不是無頭模式,一般模式旗標不報錯', () => {
  const o = parseArgs(['--safe-mode', 'https://example.com']);
  assert.strictEqual(o.headless, false);
  assert.deepStrictEqual(o.urls, []);
  assert.deepStrictEqual(o.errors, []);
});

check('--headless 之後的參數才是網址(前面的應用程式路徑忽略)', () => {
  const o = parseArgs(['.', '--headless', 'https://example.com', 'example.org']);
  assert.strictEqual(o.headless, true);
  assert.deepStrictEqual(o.urls, ['https://example.com', 'example.org']);
  assert.deepStrictEqual(o.errors, []);
});

check('輸出選項:--dump-dom / --dump-text / --json / --eval', () => {
  const o = parseArgs(['--headless', 'https://a.com', '--dump-dom', '--dump-text', '--json', '--eval=document.title']);
  assert.strictEqual(o.dumpDom, true);
  assert.strictEqual(o.dumpText, true);
  assert.strictEqual(o.json, true);
  assert.strictEqual(o.evalCode, 'document.title');
});

check('--screenshot / --print-to-pdf 可以不給檔名,也可以給', () => {
  assert.strictEqual(parseArgs(['--headless', 'a.com', '--screenshot']).screenshot, 'screenshot.png');
  assert.strictEqual(parseArgs(['--headless', 'a.com', '--screenshot=shot.png']).screenshot, 'shot.png');
  assert.strictEqual(parseArgs(['--headless', 'a.com', '--print-to-pdf']).pdf, 'output.pdf');
  assert.strictEqual(parseArgs(['--headless', 'a.com', '--pdf=page.pdf']).pdf, 'page.pdf');
});

check('值可以用空白分隔:--output 結果.txt', () => {
  const o = parseArgs(['--headless', 'a.com', '--dump-dom', '--output', '結果.txt']);
  assert.strictEqual(o.output, '結果.txt');
  assert.deepStrictEqual(o.urls, ['a.com']);
});

check('--window-size 兩種寫法,超出範圍會夾住', () => {
  const a = parseArgs(['--headless', 'a.com', '--window-size=800,600']);
  assert.deepStrictEqual([a.width, a.height], [800, 600]);
  const b = parseArgs(['--headless', 'a.com', '--window-size=1920x1080']);
  assert.deepStrictEqual([b.width, b.height], [1920, 1080]);
  const c = parseArgs(['--headless', 'a.com', '--window-size=10,10']);
  assert.deepStrictEqual([c.width, c.height], [200, 200]);
  assert.ok(parseArgs(['--headless', 'a.com', '--window-size=abc']).errors.length > 0);
});

check('--timeout / --wait / --virtual-time-budget', () => {
  const o = parseArgs(['--headless', 'a.com', '--timeout=5000', '--wait=250']);
  assert.strictEqual(o.timeoutMs, 5000);
  assert.strictEqual(o.waitMs, 250);
  assert.strictEqual(parseArgs(['--headless', 'a.com', '--virtual-time-budget=1000']).waitMs, 1000);
  assert.ok(parseArgs(['--headless', 'a.com', '--timeout=abc']).errors.length > 0);
});

check('--user-agent / --user-data-dir / --run-scripts / --use-default-profile / --verbose', () => {
  const o = parseArgs(['--headless', 'a.com', '--user-agent=TestUA/1.0', '--user-data-dir=D:\\profile',
    '--run-scripts', '--use-default-profile', '--verbose']);
  assert.strictEqual(o.userAgent, 'TestUA/1.0');
  assert.strictEqual(o.userDataDir, 'D:\\profile');
  assert.strictEqual(o.runScripts, true);
  assert.strictEqual(o.useDefaultProfile, true);
  assert.strictEqual(o.verbose, true);
});

check('沒有網址、不認得的選項、缺值都會報錯', () => {
  assert.ok(parseArgs(['--headless', '--dump-dom']).errors.length > 0);
  assert.ok(parseArgs(['--headless', 'a.com', '--nope']).errors.length > 0);
  assert.ok(parseArgs(['--headless', 'a.com', '--output']).errors.length > 0);
});

check('--help 不需要網址', () => {
  const o = parseArgs(['--help']);
  assert.strictEqual(o.help, true);
  assert.deepStrictEqual(o.errors, []);
  assert.ok(USAGE.includes('--headless'));
});

check('-- 之後全部當網址(網址本身以 - 開頭時)', () => {
  const o = parseArgs(['--headless', '--', '-weird']);
  assert.deepStrictEqual(o.urls, ['-weird']);
});

check('numberedFile:多個網址時加編號', () => {
  assert.strictEqual(numberedFile('shot.png', 0, 1), 'shot.png');
  assert.strictEqual(numberedFile('shot.png', 0, 3), 'shot.png');
  assert.strictEqual(numberedFile('shot.png', 1, 3), 'shot-2.png');
  assert.strictEqual(numberedFile('dir/shot', 2, 3), 'dir/shot-3');
});

console.log(`\n${passed} checks passed`);
