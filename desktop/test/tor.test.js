'use strict';
/* Tor / .onion 純函式:網址判斷、PAC 路由、SOCKS 解析、啟動進度解析。 */
const assert = require('assert');
const Tor = require('../lib/tor');
const Url = require('../lib/urlutil');

let checks = 0;
const ok = (name) => { checks++; console.log('  ok  ' + name); };

assert.strictEqual(Tor.isOnionUrl('http://duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion/'), true);
assert.strictEqual(Tor.isOnionUrl('https://example.com/'), false);
assert.strictEqual(Tor.isOnionUrl('http://onion.example.com/'), false);
assert.strictEqual(Tor.isOnionUrl('not a url'), false);
ok('onion url detection');

const pac = Tor.pacScript('127.0.0.1', 19050, false);
const findProxy = new Function(pac + '; return FindProxyForURL;')();
assert.strictEqual(findProxy('http://abc.onion/', 'abc.onion'), 'SOCKS5 127.0.0.1:19050');
assert.strictEqual(findProxy('https://example.com/', 'example.com'), 'DIRECT');
assert.strictEqual(findProxy('https://onion.example.com/', 'onion.example.com'), 'DIRECT');
const pacAll = Tor.pacScript('127.0.0.1', 9050, true);
const findAll = new Function(pacAll + '; return FindProxyForURL;')();
assert.strictEqual(findAll('https://example.com/', 'example.com'), 'SOCKS5 127.0.0.1:9050');
assert.ok(Tor.pacDataUrl('127.0.0.1', 19050, false).startsWith('data:application/x-ns-proxy-autoconfig;base64,'));
ok('pac script routes only .onion to Tor by default, everything when allTraffic');

assert.deepStrictEqual(Tor.parseSocks('127.0.0.1:9050'), { host: '127.0.0.1', port: 9050 });
assert.strictEqual(Tor.parseSocks('127.0.0.1'), null);
assert.strictEqual(Tor.parseSocks('127.0.0.1:99999'), null);
assert.strictEqual(Tor.parseSocks(''), null);
ok('socks address parsing');

assert.strictEqual(Tor.parseBootstrap('[notice] Bootstrapped 45% (loading_descriptors): Loading relay descriptors'), 45);
assert.strictEqual(Tor.parseBootstrap('[notice] Bootstrapped 100% (done): Done'), 100);
assert.strictEqual(Tor.parseBootstrap('[notice] Opening Socks listener'), null);
ok('bootstrap progress parsing');

const search = 'https://www.google.com/search?q=%s';
assert.strictEqual(
  Url.normalizeInput('duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion', search, []),
  'http://duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion',
  'bare .onion becomes http (most onion services have no https cert)');
assert.strictEqual(Url.normalizeInput('example.com', search, []), 'https://example.com');
assert.strictEqual(
  Url.normalizeInput('https://abc.onion/', search, []), 'https://abc.onion/',
  'explicit https onion is kept');
ok('address bar: bare .onion defaults to http');

console.log(`${checks} checks passed`);
