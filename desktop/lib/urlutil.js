'use strict';

/**
 * 網址列輸入的解析(純函式)。主程序與內建新分頁頁面共用。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolovUrl = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  let pathToFileURL = null;
  try {
    if (typeof require === 'function') pathToFileURL = require('url').pathToFileURL;
  } catch (_) { /* 瀏覽器環境沒有 url 模組:只是少了 Windows 路徑轉換 */ }

  // 已經帶有通訊協定的輸入,直接使用
  const SCHEME_RE = /^(https?|file|about|data|blob|view-source|ftp):/i;

  /**
   * 把搜尋內容放進搜尋網址。樣板裡的 %s 會被取代成編碼後的內容;
   * 沒有 %s 的話(舊式的「網址前綴」),內容直接接在後面。
   */
  function buildSearchUrl(template, query) {
    const q = encodeURIComponent(String(query == null ? '' : query));
    const t = String(template == null ? '' : template);
    return t.indexOf('%s') >= 0 ? t.split('%s').join(q) : t + q;
  }

  /**
   * 位址列輸入 → 要載入的網址;無法辨識成網址時改用搜尋引擎。
   * @param {string} raw        使用者輸入
   * @param {string} searchUrl  預設搜尋引擎的網址樣板(含 %s),或舊式的網址前綴,例如 'https://www.google.com/search?q='
   * @param {Array<{keyword:string,url:string}>} [engines]  有設定關鍵字的搜尋引擎;輸入「關鍵字 + 空白 + 內容」時改用該引擎
   * @returns {string|null}
   */
  function normalizeInput(raw, searchUrl, engines) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    if (SCHEME_RE.test(s)) return s;

    // 搜尋關鍵字:「@yt 貓咪」→ 用 YouTube 搜尋「貓咪」
    if (engines && engines.length) {
      const m = /^(\S+)\s+([\s\S]+)$/.exec(s);
      if (m) {
        const kw = m[1].toLowerCase();
        const eng = engines.find((e) => e && e.keyword && String(e.keyword).toLowerCase() === kw && e.url);
        if (eng) return buildSearchUrl(eng.url, m[2].trim());
      }
    }

    // Windows 路徑:C:\foo\bar.html 或 \\server\share\x.html
    if (pathToFileURL && (/^[a-zA-Z]:[\\/]/.test(s) || /^\\\\[^\\]/.test(s))) {
      try {
        return pathToFileURL(s).href;
      } catch (_) { /* 當作搜尋 */ }
    }

    if (!/\s/.test(s)) {
      if (/^localhost(:\d{1,5})?([/?#].*)?$/i.test(s)) return 'http://' + s;
      if (/^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?([/?#].*)?$/.test(s)) return 'http://' + s;
      if (/^\[[0-9a-f:.]+\](:\d{1,5})?([/?#].*)?$/i.test(s)) return 'http://' + s;
      if (/^[a-z0-9-]+:\d{1,5}([/?#].*)?$/i.test(s)) return 'http://' + s; // 主機名:埠號
      if (/^([a-z0-9\u00a1-\uffff-]+\.)+[a-z\u00a1-\uffff]{2,}(:\d{1,5})?([/?#].*)?$/i.test(s)) {
        // .onion 多數是 http(https 需要 onion 憑證,少數站才有);使用者明寫 https:// 時上面已直接使用
        return (/\.onion(:\d{1,5})?([/?#].*)?$/i.test(s) ? 'http://' : 'https://') + s;
      }
    }
    return buildSearchUrl(searchUrl, s);
  }

  /** 是否為內建的「新分頁」頁面(renderer/newtab.html) */
  function isNewTabUrl(u) {
    try {
      const p = new URL(u);
      return p.protocol === 'file:' && /\/renderer\/newtab\.html$/i.test(p.pathname);
    } catch (_) {
      return false;
    }
  }

  /** 使用者腳本只會跑在一般網頁(http/https)與本機檔案(file),不會跑在內建頁面或錯誤頁 */
  function isRunnableUrl(u) {
    if (typeof u !== 'string') return false;
    if (/^https?:/i.test(u)) return true;
    if (/^file:/i.test(u)) return !isNewTabUrl(u);
    return false;
  }

  return { normalizeInput, buildSearchUrl, isNewTabUrl, isRunnableUrl };
}));
