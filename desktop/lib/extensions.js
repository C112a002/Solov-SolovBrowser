'use strict';
/* Chrome 線上應用程式商店擴充套件:解析商店網址/ID、下載 CRX、解壓、登記。
 * Electron 內建擴充套件支援(session.extensions.loadExtension),但只實作
 * chrome.* API 的子集;多數內容腳本型擴充套件可用,重度依賴
 * declarativeNetRequest / sidePanel 等 API 的可能無法完整運作。 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ID_RE = /[a-p]{32}/gi;
const ID_SEGMENT_RE = /^[a-p]{32}$/i;

function parseExtensionId(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  // 優先取最後一個路徑段:商店網址 .../detail/<slug>/<id> 的 slug 可能含
  // 32 字元的 a-p 字串,不能搶在真正的 ID 前面被抓走;ID 一律轉小寫
  const segments = s.split(/[/?#]/);
  for (let i = segments.length - 1; i >= 0; i--) {
    if (ID_SEGMENT_RE.test(segments[i])) return segments[i].toLowerCase();
  }
  const matches = s.match(ID_RE);
  return matches ? matches[matches.length - 1].toLowerCase() : null;
}

function crxDownloadUrl(id, prodVersion) {
  const v = prodVersion || '120.0.0.0';
  return 'https://clients2.google.com/service/update2/crx?response=redirect' +
    '&prodversion=' + encodeURIComponent(v) +
    '&acceptformat=crx2,crx3&x=' + encodeURIComponent('id=' + id + '&uc');
}

/* CRX3: "Cr24" + version(4) + headerLength(4) + header + zip
 * CRX2: "Cr24" + version(4) + pubKeyLen(4) + sigLen(4) + key + sig + zip */
function crxToZip(buf) {
  if (!buf || buf.length < 16 || buf.toString('ascii', 0, 4) !== 'Cr24') {
    // 也接受直接的 zip
    if (buf && buf[0] === 0x50 && buf[1] === 0x4b) return buf;
    throw new Error('下載到的檔案不是 CRX 格式(商店可能拒絕或 ID 不正確)');
  }
  const version = buf.readUInt32LE(4);
  if (version === 3) {
    const headerLen = buf.readUInt32LE(8);
    return buf.subarray(12 + headerLen);
  }
  if (version === 2) {
    const pubLen = buf.readUInt32LE(8);
    const sigLen = buf.readUInt32LE(12);
    return buf.subarray(16 + pubLen + sigLen);
  }
  throw new Error('不支援的 CRX 版本:' + version);
}

/* 最小 zip 解壓(store + deflate),防路徑穿越 */
function unzipTo(zip, destDir) {
  // 找 End of Central Directory
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0 && i >= zip.length - 22 - 65536; i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip 格式損壞');
  const count = zip.readUInt16LE(eocd + 10);
  let off = zip.readUInt32LE(eocd + 16);
  let files = 0;
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(off) !== 0x02014b50) throw new Error('zip 目錄損壞');
    const method = zip.readUInt16LE(off + 10);
    const compSize = zip.readUInt32LE(off + 20);
    const nameLen = zip.readUInt16LE(off + 28);
    const extraLen = zip.readUInt16LE(off + 30);
    const commentLen = zip.readUInt16LE(off + 32);
    const localOff = zip.readUInt32LE(off + 42);
    const name = zip.toString('utf8', off + 46, off + 46 + nameLen);
    off += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const safe = path.normalize(name).replace(/^(\.\.[/\\])+/, '');
    if (safe.startsWith('..') || path.isAbsolute(safe)) continue;
    // local header
    const lNameLen = zip.readUInt16LE(localOff + 26);
    const lExtraLen = zip.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const comp = zip.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = Buffer.from(comp);
    else if (method === 8) data = zlib.inflateRawSync(comp);
    else continue;
    const out = path.join(destDir, safe);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, data);
    files++;
  }
  return files;
}

function readManifest(dir) {
  const p = path.join(dir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, ''));
  let name = manifest.name || '';
  if (name.startsWith('__MSG_')) {
    const key = name.slice(6, -2);
    const locale = manifest.default_locale || 'en';
    for (const loc of [locale, 'en', 'zh_TW']) {
      try {
        const msgs = JSON.parse(fs.readFileSync(
          path.join(dir, '_locales', loc, 'messages.json'), 'utf8'));
        const entry = msgs[key] || msgs[key.toLowerCase()];
        if (entry && entry.message) { name = entry.message; break; }
      } catch (_) { /* 下一個語言 */ }
    }
  }
  return {
    name: name || path.basename(dir),
    version: manifest.version || '',
    manifestVersion: manifest.manifest_version || 2,
    description: String(manifest.description || '').startsWith('__MSG_')
      ? '' : (manifest.description || ''),
    popup: (manifest.action && manifest.action.default_popup) ||
      (manifest.browser_action && manifest.browser_action.default_popup) || '',
    options: manifest.options_page ||
      (manifest.options_ui && manifest.options_ui.page) || '',
  };
}

module.exports = { parseExtensionId, crxDownloadUrl, crxToZip, unzipTo, readManifest };
