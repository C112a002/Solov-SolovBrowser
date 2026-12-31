'use strict';

/**
 * 開發者實用工具的純函式:追蹤器清單、格式化、工具箱轉換,
 * 以及注入分頁的頁面資訊 / 元素挑選程式碼。主程序與介面共用。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolovDev = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  /* 常見追蹤 / 廣告網域(子網域也算)。攔截預設關閉,在設定開啟。 */
  const TRACKER_DOMAINS = [
    'google-analytics.com', 'googletagmanager.com', 'googlesyndication.com',
    'doubleclick.net', 'googleadservices.com', 'adservice.google.com',
    'facebook.net', 'connect.facebook.net', 'analytics.twitter.com',
    'ads-twitter.com', 'bat.bing.com', 'clarity.ms', 'hotjar.com',
    'mixpanel.com', 'segment.io', 'segment.com', 'amplitude.com',
    'fullstory.com', 'mouseflow.com', 'crazyegg.com', 'quantserve.com',
    'scorecardresearch.com', 'outbrain.com', 'taboola.com', 'criteo.com',
    'criteo.net', 'adnxs.com', 'rubiconproject.com', 'pubmatic.com',
    'openx.net', 'amazon-adsystem.com', 'adsystem.com', 'moatads.com',
    'adsrvr.org', 'demdex.net', 'everesttech.net', 'branch.io',
    'appsflyer.com', 'adjust.com', 'kochava.com', 'onesignal.com',
    'pushengage.com', 'newrelic.com', 'nr-data.net', 'sentry.io',
    'bugsnag.com', 'loggly.com', 'datadoghq.com', 'intercom.io',
    'drift.com', 'crisp.chat', 'tawk.to', 'zdassets.com',
  ];

  function hostOf(url) {
    try { return new URL(String(url || '')).hostname.toLowerCase(); } catch (_) { return ''; }
  }

  function isTrackerUrl(url) {
    const host = hostOf(url);
    if (!host) return false;
    return TRACKER_DOMAINS.some((d) => host === d || host.endsWith('.' + d));
  }

  function formatBytes(n) {
    const v = Number(n) || 0;
    if (v < 1024) return v + ' B';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1) + ' KB';
    if (v < 1024 * 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB';
    return (v / 1024 / 1024 / 1024).toFixed(2) + ' GB';
  }

  function formatDuration(ms) {
    const v = Math.max(0, Math.round(Number(ms) || 0));
    if (v < 1000) return v + ' ms';
    return (v / 1000).toFixed(1) + ' s';
  }

  /* ───────── 工具箱 ───────── */
  function jsonFormat(text, indent) {
    return JSON.stringify(JSON.parse(String(text)), null, indent == null ? 2 : indent);
  }

  function base64Encode(text) {
    const bytes = new TextEncoder().encode(String(text));
    let bin = '';
    bytes.forEach((b) => { bin += String.fromCharCode(b); });
    return btoa(bin);
  }

  function base64Decode(text) {
    const bin = atob(String(text).trim());
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  /** 時間戳(秒或毫秒)或日期字串 → 兩種表示都給 */
  function timestampConvert(text) {
    const raw = String(text || '').trim();
    let ms;
    if (/^-?\d+(\.\d+)?$/.test(raw)) {
      const n = Number(raw);
      ms = Math.abs(n) < 1e12 ? n * 1000 : n; // 小於 1e12 當作秒
    } else {
      ms = Date.parse(raw);
    }
    if (!Number.isFinite(ms)) throw new Error('看不懂這個時間');
    const d = new Date(ms);
    return {
      seconds: Math.floor(ms / 1000),
      milliseconds: Math.round(ms),
      local: d.toLocaleString('zh-TW', { hour12: false }),
      iso: d.toISOString(),
    };
  }

  function hexToRgb(hex) {
    const m = String(hex || '').trim().replace(/^#/, '').match(/^([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) throw new Error('顏色格式要是 #rgb 或 #rrggbb');
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, hex: '#' + h.toLowerCase() };
  }

  function rgbToHex(r, g, b) {
    const part = (v) => Math.min(255, Math.max(0, Math.round(Number(v) || 0))).toString(16).padStart(2, '0');
    return '#' + part(r) + part(g) + part(b);
  }

  function textStats(text) {
    const s = String(text || '');
    return {
      chars: s.length,
      charsNoSpace: s.replace(/\s/g, '').length,
      words: (s.match(/[\u4e00-\u9fff]|[A-Za-z0-9]+/g) || []).length,
      lines: s ? s.split('\n').length : 0,
      bytes: new TextEncoder().encode(s).length,
    };
  }

  const DEVICE_PRESETS = {
    desktop: null,
    iphone: { label: 'iPhone (390×844)', width: 390, height: 844, deviceScaleFactor: 3, mobile: true },
    android: { label: 'Android (412×915)', width: 412, height: 915, deviceScaleFactor: 2.625, mobile: true },
    ipad: { label: 'iPad (820×1180)', width: 820, height: 1180, deviceScaleFactor: 2, mobile: true },
    laptop: { label: '筆電 (1280×800)', width: 1280, height: 800, deviceScaleFactor: 1, mobile: false },
  };

  /* ───────── 注入分頁的程式碼 ───────── */
  function pageInfo() {
    const nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
    let lsKeys = [];
    let ssKeys = [];
    try { lsKeys = Object.keys(localStorage); } catch (_) { /* ignore */ }
    try { ssKeys = Object.keys(sessionStorage); } catch (_) { /* ignore */ }
    return {
      url: location.href,
      title: document.title,
      userAgent: navigator.userAgent,
      language: navigator.language,
      viewport: innerWidth + ' × ' + innerHeight,
      devicePixelRatio: window.devicePixelRatio,
      screen: screen.width + ' × ' + screen.height,
      domNodes: document.getElementsByTagName('*').length,
      readyState: document.readyState,
      loadMs: nav ? Math.round(nav.loadEventEnd || nav.duration) : null,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      transferBytes: nav ? nav.transferSize : null,
      localStorageKeys: lsKeys.slice(0, 50),
      sessionStorageKeys: ssKeys.slice(0, 50),
      cookieNames: document.cookie ? document.cookie.split(';').map((c) => c.trim().split('=')[0]).filter(Boolean) : [],
    };
  }

  /** 元素挑選器:滑鼠移過去highlight,點一下回傳元素資訊,Esc 取消。回傳 Promise。 */
  function pagePicker() {
    return new Promise((resolve) => {
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #ff3b6b;'
        + 'background:rgba(255,59,107,.12);border-radius:2px;transition:all .05s';
      const tag = document.createElement('div');
      tag.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;background:#ff3b6b;color:#fff;'
        + 'font:12px/1.4 monospace;padding:2px 6px;border-radius:3px;white-space:nowrap';
      document.documentElement.append(box, tag);
      let current = null;
      const selectorOf = (e) => {
        if (e.id) return '#' + e.id;
        const parts = [];
        let node = e;
        while (node && node.nodeType === 1 && parts.length < 5) {
          let part = node.tagName.toLowerCase();
          if (node.className && typeof node.className === 'string' && node.className.trim()) {
            part += '.' + node.className.trim().split(/\s+/).slice(0, 3).join('.');
          }
          const parent = node.parentElement;
          if (parent) {
            const same = [...parent.children].filter((c) => c.tagName === node.tagName);
            if (same.length > 1) part += ':nth-of-type(' + (same.indexOf(node) + 1) + ')';
          }
          parts.unshift(part);
          if (node.id) { parts[0] = '#' + node.id; break; }
          node = parent;
        }
        return parts.join(' > ');
      };
      const cleanup = () => {
        box.remove();
        tag.remove();
        removeEventListener('mousemove', onMove, true);
        removeEventListener('click', onClick, true);
        removeEventListener('keydown', onKey, true);
      };
      const onMove = (ev) => {
        const e = document.elementFromPoint(ev.clientX, ev.clientY);
        if (!e || e === box || e === tag) return;
        current = e;
        const r = e.getBoundingClientRect();
        box.style.left = r.left + 'px';
        box.style.top = r.top + 'px';
        box.style.width = r.width + 'px';
        box.style.height = r.height + 'px';
        tag.textContent = e.tagName.toLowerCase()
          + (e.id ? '#' + e.id : '')
          + ' ' + Math.round(r.width) + '×' + Math.round(r.height);
        tag.style.left = Math.max(0, r.left) + 'px';
        tag.style.top = Math.max(0, r.top - 22) + 'px';
      };
      const onClick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const e = current;
        cleanup();
        if (!e) { resolve(null); return; }
        const r = e.getBoundingClientRect();
        const cs = getComputedStyle(e);
        resolve({
          selector: selectorOf(e),
          tag: e.tagName.toLowerCase(),
          id: e.id || '',
          classes: typeof e.className === 'string' ? e.className : '',
          text: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 200),
          rect: { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) },
          font: cs.fontFamily + ' ' + cs.fontSize + ' / ' + cs.fontWeight,
          color: cs.color,
          background: cs.backgroundColor,
          href: e.href || (e.closest('a') ? e.closest('a').href : ''),
          outerHTML: e.outerHTML.slice(0, 600),
        });
      };
      const onKey = (ev) => {
        if (ev.key === 'Escape') { cleanup(); resolve(null); }
      };
      addEventListener('mousemove', onMove, true);
      addEventListener('click', onClick, true);
      addEventListener('keydown', onKey, true);
    });
  }

  const pageInfoScript = () => `(${pageInfo.toString()})()`;
  const pickerScript = () => `(${pagePicker.toString()})()`;

  return {
    TRACKER_DOMAINS, isTrackerUrl, hostOf, formatBytes, formatDuration,
    jsonFormat, base64Encode, base64Decode, timestampConvert,
    hexToRgb, rgbToHex, textStats, DEVICE_PRESETS,
    pageInfoScript, pickerScript,
  };
}));
