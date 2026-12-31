'use strict';
/* Tor / .onion:代理設定、停用時擋下、系統 Tor 偵測、擴充套件腳本在 .onion 照常套用。 */
const assert = require('assert');
const net = require('net');
const { startApp } = require('./helpers/fakeapp');

let checks = 0;
const ok = (name) => { checks++; console.log('  ok  ' + name); };
const ONION = 'http://duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion/';

(async () => {
  const app = await startApp();

  /* 啟動時就把 PAC 套上:.onion 指向內建 Tor 的 SOCKS,不會直連洩漏 DNS */
  assert.ok(app.ses.proxy && app.ses.proxy.pacScript, 'PAC proxy applied at startup');
  const pac = Buffer.from(app.ses.proxy.pacScript.split(',')[1], 'base64').toString();
  assert.ok(pac.includes('.onion') && pac.includes('SOCKS5 127.0.0.1:19050') && pac.includes('DIRECT'));
  let st = await app.invoke(app.win, 'tor:status');
  assert.strictEqual(st.status, 'off');
  ok('tor: PAC routes .onion to built-in SOCKS from startup, clearnet stays direct');

  /* 系統 Tor 模式:9050 有東西在聽就用它 */
  const fakeSocks = net.createServer(() => {});
  await new Promise((resolve) => fakeSocks.listen(9050, '127.0.0.1', resolve));
  await app.invoke(app.win, 'settings:update', { browsing: { tor: { mode: 'system' } } });
  const started = await app.invoke(app.win, 'tor:start');
  assert.strictEqual(started.ok, true, started.error || '');
  st = await app.invoke(app.win, 'tor:status');
  assert.strictEqual(st.status, 'ready');
  assert.strictEqual(st.socks.port, 9050);
  const pac2 = Buffer.from(app.ses.proxy.pacScript.split(',')[1], 'base64').toString();
  assert.ok(pac2.includes('SOCKS5 127.0.0.1:9050'), 'PAC updated to the detected system Tor');
  ok('tor: system mode detects a listening Tor on 9050');

  /* 開 .onion 網址:走 loadTabUrl,分頁真的載入該網址 */
  const wc = app.activeWC();
  app.send(app.win, 'nav:go', ONION.replace('http://', ''));
  await app.waitFor(() => wc.loaded && wc.loaded.some((u) => u.includes('.onion')), 'onion tab loads');
  ok('tor: bare .onion address loads through Tor');

  /* 擴充套件(使用者腳本)在 .onion 分頁照常套用 */
  wc._url = ONION;
  wc._loading = false;
  wc.emit('did-navigate');
  const created = await app.invoke(app.win, 'scripts:save', {
    id: null, name: 'onion test', code: 'window.__onionScript = true', enabled: true, match: '*.onion',
  });
  assert.ok(created && created.id, 'script saved');
  wc.emit('dom-ready');
  await app.waitFor(
    () => wc.executed.some((code) => code.includes('__onionScript')),
    'user script runs on the .onion tab');
  ok('extensions: user scripts still apply on .onion tabs (match *.onion works)');

  /* 停用 Tor:.onion 被擋下,不直連 */
  await app.invoke(app.win, 'settings:update', { browsing: { tor: { enabled: false } } });
  assert.deepStrictEqual(app.ses.proxy, { mode: 'direct' });
  const before = (wc.loaded || []).length;
  app.send(app.win, 'nav:go', 'example.onion');
  await new Promise((r) => setTimeout(r, 300));
  assert.strictEqual((wc.loaded || []).length, before, 'onion navigation blocked while Tor disabled');
  const note = app.lastSent(app.win, 'note');
  assert.ok(note && String(note).includes('Tor'), 'user is told why: ' + note);
  ok('tor: disabling Tor blocks .onion instead of leaking DNS');

  fakeSocks.close();
  console.log(`${checks} checks passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
