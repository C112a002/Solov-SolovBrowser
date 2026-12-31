'use strict';
/* Chrome 商店擴充套件:ID 解析、CRX 解包、zip 解壓、manifest 讀取。 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const EXT = require('../lib/extensions');

let checks = 0;
const ok = (name) => { checks++; console.log('  ok  ' + name); };

assert.strictEqual(
  EXT.parseExtensionId('https://chromewebstore.google.com/detail/ublock-origin/cjpalhdlnbpafiamejdnhcphjbkeiagm'),
  'cjpalhdlnbpafiamejdnhcphjbkeiagm');
assert.strictEqual(EXT.parseExtensionId('cjpalhdlnbpafiamejdnhcphjbkeiagm'),
  'cjpalhdlnbpafiamejdnhcphjbkeiagm');
assert.strictEqual(EXT.parseExtensionId('https://example.com/'), null);
ok('商店網址與純 ID 都能解析');

assert.strictEqual(EXT.parseExtensionId('CJPalHDlnBPAFIAMEJDNHCPHJBKEIAGM'),
  'cjpalhdlnbpafiamejdnhcphjbkeiagm');
assert.strictEqual(
  EXT.parseExtensionId('https://chromewebstore.google.com/detail/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/cjpalhdlnbpafiamejdnhcphjbkeiagm?hl=zh-TW'),
  'cjpalhdlnbpafiamejdnhcphjbkeiagm');
ok('ID 大小寫不敏感,優先取最後路徑段而非 slug');

const url = EXT.crxDownloadUrl('cjpalhdlnbpafiamejdnhcphjbkeiagm');
assert.ok(url.startsWith('https://clients2.google.com/service/update2/crx?'));
assert.ok(decodeURIComponent(url).includes('id=cjpalhdlnbpafiamejdnhcphjbkeiagm&uc'));
ok('CRX 下載網址正確');

/* 組一個最小 zip(store + deflate 各一檔) */
function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content, method] of entries) {
    const nameBuf = Buffer.from(name);
    const raw = Buffer.from(content);
    const comp = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, comp);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const centralSize = centrals.reduce((a, b) => a + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

const zip = makeZip([
  ['manifest.json', JSON.stringify({
    name: '__MSG_appName__', version: '1.2.3', manifest_version: 3,
    default_locale: 'en', action: { default_popup: 'popup.html' },
  }), 8],
  ['_locales/en/messages.json', JSON.stringify({ appName: { message: 'Test Ext' } }), 0],
  ['../evil.txt', 'nope', 0],
]);

/* 包成 CRX3 */
const header = Buffer.alloc(10);
const crx = Buffer.concat([
  Buffer.from('Cr24'), Buffer.from([3, 0, 0, 0]),
  Buffer.from([header.length, 0, 0, 0]), header, zip,
]);
const extracted = EXT.crxToZip(crx);
assert.ok(extracted.equals(zip));
ok('CRX3 外殼正確剝除');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solov-ext-'));
const files = EXT.unzipTo(extracted, dir);
assert.strictEqual(files, 3); // ../evil.txt 被壓回 destDir 內
assert.ok(!fs.existsSync(path.join(dir, '..', 'evil.txt')));
ok('zip 解壓與路徑穿越防護');

const meta = EXT.readManifest(dir);
assert.strictEqual(meta.name, 'Test Ext');
assert.strictEqual(meta.version, '1.2.3');
assert.strictEqual(meta.manifestVersion, 3);
assert.strictEqual(meta.popup, 'popup.html');
ok('manifest 與多語名稱讀取');

assert.throws(() => EXT.crxToZip(Buffer.from('not a crx at all......')));
ok('非 CRX 檔案會報錯');

console.log('extensions.test.js: ' + checks + ' checks passed');
