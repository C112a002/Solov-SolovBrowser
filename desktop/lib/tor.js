'use strict';

/**
 * Tor / .onion 支援的純函式:網址判斷、PAC 代理腳本、SOCKS 位址解析、
 * tor 程序輸出(Bootstrapped 進度)解析。
 *
 * 路由原則:只有 .onion 網址走 Tor 的 SOCKS5 代理(名稱解析也在 Tor 端完成,
 * 不會把 .onion 查詢洩漏給本機 DNS),一般網站維持直連;
 * 使用者可在設定改成「全部流量走 Tor」。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolovTor = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const BUILTIN_SOCKS_PORT = 19050; // 內建 tor 的 SOCKS 埠(避開系統 Tor 的 9050 / Tor Browser 的 9150)
  const SYSTEM_SOCKS_PORTS = [9050, 9150];

  function isOnionHost(host) {
    return typeof host === 'string' && /\.onion$/i.test(host.trim());
  }

  function isOnionUrl(url) {
    try {
      return isOnionHost(new URL(String(url || '')).hostname);
    } catch (_) {
      return false;
    }
  }

  /** '127.0.0.1:9050' → { host, port };不合法回傳 null */
  function parseSocks(text) {
    const m = /^\s*([A-Za-z0-9.-]+):(\d{1,5})\s*$/.exec(String(text || ''));
    if (!m) return null;
    const port = Number(m[2]);
    if (port < 1 || port > 65535) return null;
    return { host: m[1], port };
  }

  /**
   * PAC 腳本:Chromium 依此決定每個請求走哪條路。
   * .onion → SOCKS5(遠端解析);allTraffic 時全部走 SOCKS5;其餘直連。
   */
  function pacScript(host, port, allTraffic) {
    const socks = `SOCKS5 ${host}:${port}`;
    if (allTraffic) {
      return `function FindProxyForURL(url, host) { return "${socks}"; }`;
    }
    return 'function FindProxyForURL(url, host) {\n'
      + '  host = (host || "").toLowerCase();\n'
      + `  if (host === "onion" || host.slice(-6) === ".onion") return "${socks}";\n`
      + '  return "DIRECT";\n'
      + '}';
  }

  function pacDataUrl(host, port, allTraffic) {
    const script = pacScript(host, port, allTraffic);
    const b64 = typeof Buffer !== 'undefined'
      ? Buffer.from(script, 'utf8').toString('base64')
      : btoa(script);
    return 'data:application/x-ns-proxy-autoconfig;base64,' + b64;
  }

  /** tor stdout 的一行 → Bootstrapped 百分比(0-100)或 null */
  function parseBootstrap(line) {
    const m = /Bootstrapped\s+(\d{1,3})%/.exec(String(line || ''));
    if (!m) return null;
    return Math.min(100, Number(m[1]));
  }

  return {
    BUILTIN_SOCKS_PORT, SYSTEM_SOCKS_PORTS,
    isOnionHost, isOnionUrl, parseSocks, pacScript, pacDataUrl, parseBootstrap,
  };
}));
