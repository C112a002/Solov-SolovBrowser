'use strict';

/**
 * 使用者設定:預設值、驗證(sanitize)、合併(merge)。純函式,不依賴 Electron。
 *
 * 所有進來的資料(settings.json、匯入的檔案、介面送來的修改)都要先經過 sanitize(),
 * 所以其他程式碼可以放心假設設定一定是完整、合法、在範圍內的。
 * sanitize 是冪等的:sanitize(sanitize(x)) 與 sanitize(x) 相同。
 */
const Keys = require('./keys');
const Theme = require('./theme');

const SETTINGS_VERSION = 2;
const LAYOUT_IDS = ['single', 'grid', 'cols', 'rows'];
const PERMISSION_KEYS = ['media', 'geolocation', 'notifications', 'clipboard-read', 'display-capture'];
const SECTIONS = ['appearance', 'layout', 'window', 'browsing', 'newtab', 'shortcuts', 'customCss'];

/** 預設搜尋引擎;關鍵字用 @ 開頭,避免一般搜尋的第一個字剛好撞上(例如搜尋「d major」) */
const DEFAULT_ENGINES = [
  { id: 'google', name: 'Google', keyword: '@g', url: 'https://www.google.com/search?q=%s' },
  { id: 'bing', name: 'Bing', keyword: '@b', url: 'https://www.bing.com/search?q=%s' },
  { id: 'duckduckgo', name: 'DuckDuckGo', keyword: '@d', url: 'https://duckduckgo.com/?q=%s' },
  { id: 'yahoo-tw', name: 'Yahoo!奇摩', keyword: '@y', url: 'https://tw.search.yahoo.com/search?p=%s' },
  { id: 'baidu', name: '百度', keyword: '@bd', url: 'https://www.baidu.com/s?wd=%s' },
  { id: 'youtube', name: 'YouTube', keyword: '@yt', url: 'https://www.youtube.com/results?search_query=%s' },
  { id: 'wikipedia', name: '維基百科', keyword: '@w', url: 'https://zh.wikipedia.org/w/index.php?search=%s' },
  { id: 'github', name: 'GitHub', keyword: '@gh', url: 'https://github.com/search?q=%s' },
];

const DEFAULT_LINKS = [
  { name: 'Google', url: 'https://www.google.com/' },
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: '維基百科', url: 'https://zh.wikipedia.org/' },
  { name: 'GitHub', url: 'https://github.com/' },
  { name: 'Reddit', url: 'https://www.reddit.com/' },
  { name: 'Bing', url: 'https://www.bing.com/' },
];

const DEFAULT_REFRESH = [10, 30, 60, 300, 900];

// 1.2.x 以前新分頁的預設文字(升級時,還是這兩個值的就換成新的預設)
const OLD_DEFAULT_TITLE = '索洛夫瀏覽器';
const OLD_DEFAULT_SUBTITLE = '同一個畫面,同時看很多個分頁。';

const DEFAULTS = {
  version: SETTINGS_VERSION,
  appearance: {
    theme: 'system',          // system | light | dark
    palette: 'default',       // Theme.PALETTES 的 id
    accent: '',               // '' = 跟配色走;或 #rrggbb
    colors: { light: {}, dark: {} }, // 個別覆寫:stage strip bar field line ink
    fontUi: '',               // '' = 預設字型
    fontMono: '',
    fontSize: 13,             // 11–18
    density: 'normal',        // compact | normal | comfortable
    radius: 'normal',         // sharp | small | normal | large | round
    tabWidth: 200,            // 120–320
  },
  layout: {
    startLayout: 'last',      // last = 記住上次;或 single | grid | cols | rows
    gap: 6,                   // 方塊間距 0–24
    pad: 6,                   // 方塊區外距 0–24
    frame: 2,                 // 方塊邊框 1–6
    showHead: true,           // 方塊標題列
    headH: 30,                // 標題列高度 22–44
    gridColumns: 0,           // 自動網格的欄數;0 = 自動
    minTileW: 300,            // 左右並排:方塊最窄寬度,低於這個就換排
    minTileH: 190,            // 上下堆疊:方塊最矮高度
    panelWidth: 420,          // 側邊面板寬度 320–760
    showTabStrip: true,
    toolbar: { nav: true, home: false, layouts: true, ext: true, lib: true, ai: true, downloads: true, dev: true },
  },
  window: { alwaysOnTop: false, opacity: 100 },
  browsing: {
    startup: 'restore',       // restore | home | newtab
    homepage: '',             // '' = 內建新分頁頁面
    newTab: 'builtin',        // builtin | blank | home
    defaultEngine: 'google',
    engines: DEFAULT_ENGINES,
    historyEnabled: true,     // 記錄瀏覽歷史
    blockTrackers: false,     // 攔截常見追蹤 / 廣告網域(內建清單)
    tor: {
      enabled: true,          // .onion 網址走 Tor(內建 tor.exe 或系統 Tor)
      mode: 'builtin',        // builtin | system | custom
      socks: '127.0.0.1:9050', // mode=custom 時的 SOCKS5 位址
      allTraffic: false,      // true = 全部流量走 Tor;false = 只有 .onion
    },
    historyDays: 90,          // 歷史保留天數;0 = 永久
    defaultZoom: 100,         // %
    refreshChoices: DEFAULT_REFRESH,
    permissions: {
      media: 'ask', geolocation: 'ask', notifications: 'ask', 'clipboard-read': 'ask', 'display-capture': 'ask',
    },
    userAgent: '',            // '' = 預設(一般網站偽裝 Chrome;Google 登入頁用 Electron 原生 UA)
    acceptLanguages: '',
  },
  newtab: {
    title: 'Hi Solov',
    subtitle: '我的起始頁',
    showSearch: true,
    showLinks: true,
    showTips: true,
    showClock: true,
    links: DEFAULT_LINKS,
    // 主題:custom = 自訂主題(深色毛玻璃 + 可換成圖片 / 影片的背景);palette = 原本的樣子,跟著瀏覽器配色走
    theme: 'custom',
    // 自訂主題的背景:default = 內建的暈染背景 | image | video
    custom: { bg: { mode: 'default', image: '', video: '', dim: 25 } },
    // 「瀏覽器配色」主題的背景(原本的設定,維持不變)
    bg: { mode: 'default', color: '#1c2a33', image: '', dim: 25 }, // default | color | image
  },
  shortcuts: {},              // 只存「被使用者改過」的動作:{ 'tab.new': ['Ctrl+Shift+N'] }
  customCss: '',
};

/* ───────── 小工具 ───────── */
const clone = (o) => JSON.parse(JSON.stringify(o));
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** 數字:四捨五入、限制在範圍內;不是數字就用預設值 */
function num(v, min, max, def) {
  const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}
const bool = (v, def) => (typeof v === 'boolean' ? v : def);
const oneOf = (v, list, def) => (list.indexOf(v) >= 0 ? v : def);
/** 單行文字:去掉控制字元與頭尾空白、限制長度 */
const text = (v, max, def) => (typeof v === 'string'
  // eslint-disable-next-line no-control-regex
  ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max)
  : def);

/** 字型名稱清單:只留下字母、數字、空白、逗號、引號、點、連字號與非 ASCII 字元(避免破壞 CSS) */
function cleanFont(v) {
  if (typeof v !== 'string') return '';
  const s = v.trim().slice(0, 200);
  if (!s || !/^[\w\s,"'.\-\u0080-\uffff]+$/.test(s)) return '';
  if ((s.match(/"/g) || []).length % 2 || (s.match(/'/g) || []).length % 2) return '';
  return s;
}

/** 網址:只接受指定的通訊協定,且不能有空白 / 控制字元;不合格回傳 '' */
function cleanUrl(v, schemes, max) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!s || s.length > (max || 1000)) return '';
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  if (!m || schemes.indexOf(m[1].toLowerCase()) < 0) return '';
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(s)) return '';
  return s;
}

function hostName(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '') || url;
  } catch (_) {
    return url;
  }
}

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);

/* ───────── 各區塊的驗證 ───────── */
function cleanColors(c) {
  const out = { light: {}, dark: {} };
  if (!isPlain(c)) return out;
  for (const mode of ['light', 'dark']) {
    const m = c[mode];
    if (!isPlain(m)) continue;
    for (const [key] of Theme.COLOR_KEYS) {
      const hex = Theme.normalizeHex(m[key]);
      if (hex) out[mode][key] = hex;
    }
  }
  return out;
}

/** @returns {Array|null} null = 欄位不存在或不是陣列(呼叫端改用預設值) */
function cleanEngines(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  const ids = new Set();
  for (const e of v.slice(0, 30)) {
    if (!isPlain(e)) continue;
    const url = cleanUrl(e.url, ['http', 'https'], 500);
    if (!url) continue;
    const name = text(e.name, 40, '');
    const base = slug(e.id) || slug(name) || 'engine';
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    const keyword = text(e.keyword, 16, '').replace(/[\s:/\\]/g, '').toLowerCase();
    out.push({ id, name: name || id, keyword, url });
  }
  return out;
}

function cleanLinks(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  for (const l of v.slice(0, 24)) {
    if (!isPlain(l)) continue;
    const url = cleanUrl(l.url, ['http', 'https', 'file'], 500);
    if (!url) continue;
    out.push({ name: text(l.name, 30, '') || hostName(url), url });
  }
  return out;
}

function cleanRefresh(v) {
  if (!Array.isArray(v)) return null;
  const set = new Set();
  for (const x of v.slice(0, 24)) {
    const n = typeof x === 'number' ? x : Number(x);
    if (Number.isInteger(n) && n >= 5 && n <= 86400) set.add(n);
  }
  const list = Array.from(set).sort((a, b) => a - b).slice(0, 12);
  return list.length ? list : null;
}

function cleanShortcuts(v) {
  const out = {};
  if (!isPlain(v)) return out;
  for (const a of Keys.ACTIONS) {
    if (!has(v, a.id) || !Array.isArray(v[a.id])) continue;
    const list = [];
    for (const raw of v[a.id].slice(0, 8)) {
      const accel = Keys.normalizeAccel(raw);
      if (accel && Keys.isValidBinding(accel) && list.indexOf(accel) < 0) list.push(accel);
      if (list.length >= 4) break;
    }
    const same = list.length === a.keys.length && list.every((x, i) => x === a.keys[i]);
    if (!list.length && v[a.id].length) continue; // 寫了快速鍵但全部無效 → 當作沒改(不要讓動作悄悄變成「沒有快速鍵」);明確寫 [] 才是取消綁定
    if (!same) out[a.id] = list; // 和預設一樣就不用存
  }
  return out;
}

/** 任何輸入 → 完整、合法的設定物件 */
function sanitize(raw) {
  const r = isPlain(raw) ? raw : {};
  const D = DEFAULTS;
  const a = isPlain(r.appearance) ? r.appearance : {};
  const l = isPlain(r.layout) ? r.layout : {};
  const tb = isPlain(l.toolbar) ? l.toolbar : {};
  const w = isPlain(r.window) ? r.window : {};
  const b = isPlain(r.browsing) ? r.browsing : {};
  const p = isPlain(b.permissions) ? b.permissions : {};
  const n = isPlain(r.newtab) ? r.newtab : {};
  const bg = isPlain(n.bg) ? n.bg : {};
  const cu = isPlain(n.custom) ? n.custom : {};
  const cbg = isPlain(cu.bg) ? cu.bg : {};
  // 舊版設定(還沒有「主題」欄位)如果自己換過純色 / 圖片背景,就留在原本的主題,外觀不會被悄悄改掉
  const legacyKeep = !has(n, 'theme') && !has(n, 'custom') && (bg.mode === 'color' || bg.mode === 'image');

  const engines = cleanEngines(b.engines);
  const engineList = engines && engines.length ? engines : clone(DEFAULT_ENGINES);
  const links = cleanLinks(n.links);
  const refresh = cleanRefresh(b.refreshChoices);

  const permissions = {};
  for (const k of PERMISSION_KEYS) permissions[k] = oneOf(p[k], ['ask', 'allow', 'block'], 'ask');

  return {
    version: SETTINGS_VERSION,
    appearance: {
      theme: oneOf(a.theme, ['system', 'light', 'dark'], D.appearance.theme),
      palette: typeof a.palette === 'string' && has(Theme.PALETTES, a.palette) ? a.palette : D.appearance.palette,
      accent: Theme.normalizeHex(a.accent),
      colors: cleanColors(a.colors),
      fontUi: cleanFont(a.fontUi),
      fontMono: cleanFont(a.fontMono),
      fontSize: num(a.fontSize, 11, 18, D.appearance.fontSize),
      density: oneOf(a.density, Object.keys(Theme.DENSITY), D.appearance.density),
      radius: oneOf(a.radius, Object.keys(Theme.RADIUS), D.appearance.radius),
      tabWidth: num(a.tabWidth, 120, 320, D.appearance.tabWidth),
    },
    layout: {
      startLayout: oneOf(l.startLayout, ['last'].concat(LAYOUT_IDS), D.layout.startLayout),
      gap: num(l.gap, 0, 24, D.layout.gap),
      pad: num(l.pad, 0, 24, D.layout.pad),
      frame: num(l.frame, 1, 6, D.layout.frame),
      showHead: bool(l.showHead, D.layout.showHead),
      headH: num(l.headH, 22, 44, D.layout.headH),
      gridColumns: num(l.gridColumns, 0, 8, D.layout.gridColumns),
      minTileW: num(l.minTileW, 160, 800, D.layout.minTileW),
      minTileH: num(l.minTileH, 100, 600, D.layout.minTileH),
      panelWidth: num(l.panelWidth, 320, 760, D.layout.panelWidth),
      showTabStrip: bool(l.showTabStrip, D.layout.showTabStrip),
      toolbar: {
        nav: bool(tb.nav, D.layout.toolbar.nav),
        home: bool(tb.home, D.layout.toolbar.home),
        layouts: bool(tb.layouts, D.layout.toolbar.layouts),
        ext: bool(tb.ext, D.layout.toolbar.ext),
        lib: bool(tb.lib, D.layout.toolbar.lib),
        ai: bool(tb.ai, D.layout.toolbar.ai),
        downloads: bool(tb.downloads, D.layout.toolbar.downloads),
        dev: bool(tb.dev, D.layout.toolbar.dev),
      },
    },
    window: {
      alwaysOnTop: bool(w.alwaysOnTop, D.window.alwaysOnTop),
      opacity: num(w.opacity, 30, 100, D.window.opacity),
    },
    browsing: {
      startup: oneOf(b.startup, ['restore', 'home', 'newtab'], D.browsing.startup),
      homepage: cleanUrl(b.homepage, ['http', 'https', 'file'], 1000),
      newTab: oneOf(b.newTab, ['builtin', 'blank', 'home'], D.browsing.newTab),
      defaultEngine: engineList.some((e) => e.id === b.defaultEngine) ? b.defaultEngine : engineList[0].id,
      engines: engineList,
      historyEnabled: bool(b.historyEnabled, D.browsing.historyEnabled),
      blockTrackers: bool(b.blockTrackers, D.browsing.blockTrackers),
      tor: (() => {
        const t = (b.tor && typeof b.tor === 'object') ? b.tor : {};
        return {
          enabled: bool(t.enabled, D.browsing.tor.enabled),
          mode: oneOf(t.mode, ['builtin', 'system', 'custom'], D.browsing.tor.mode),
          socks: /^[A-Za-z0-9.-]+:\d{1,5}$/.test(String(t.socks || '').trim())
            ? String(t.socks).trim() : D.browsing.tor.socks,
          allTraffic: bool(t.allTraffic, D.browsing.tor.allTraffic),
        };
      })(),
      historyDays: num(b.historyDays, 0, 3650, D.browsing.historyDays),
      defaultZoom: num(b.defaultZoom, 25, 500, D.browsing.defaultZoom),
      refreshChoices: refresh || DEFAULT_REFRESH.slice(),
      permissions,
      userAgent: text(b.userAgent, 400, ''),
      acceptLanguages: typeof b.acceptLanguages === 'string' && /^[A-Za-z0-9,;=.\- *]{1,100}$/.test(b.acceptLanguages.trim())
        ? b.acceptLanguages.trim() : '',
    },
    newtab: {
      title: text(n.title, 40, D.newtab.title),
      subtitle: text(n.subtitle, 80, D.newtab.subtitle),
      showSearch: bool(n.showSearch, D.newtab.showSearch),
      showLinks: bool(n.showLinks, D.newtab.showLinks),
      showTips: bool(n.showTips, D.newtab.showTips),
      showClock: bool(n.showClock, D.newtab.showClock),
      links: links || clone(DEFAULT_LINKS),
      theme: oneOf(n.theme, ['custom', 'palette'], legacyKeep ? 'palette' : D.newtab.theme),
      custom: {
        bg: {
          mode: oneOf(cbg.mode, ['default', 'image', 'video'], 'default'),
          image: cleanUrl(cbg.image, ['http', 'https', 'file'], 1000),
          video: cleanUrl(cbg.video, ['http', 'https', 'file'], 1000),
          dim: num(cbg.dim, 0, 80, D.newtab.custom.bg.dim),
        },
      },
      bg: {
        mode: oneOf(bg.mode, ['default', 'color', 'image'], 'default'),
        color: Theme.normalizeHex(bg.color) || D.newtab.bg.color,
        image: cleanUrl(bg.image, ['http', 'https', 'file'], 1000),
        dim: num(bg.dim, 0, 80, D.newtab.bg.dim),
      },
    },
    shortcuts: cleanShortcuts(r.shortcuts),
    customCss: typeof r.customCss === 'string' ? r.customCss.slice(0, 100000) : '',
  };
}

function defaults() {
  return sanitize({});
}

/**
 * 舊版存下來的設定檔(version 1,也就是 1.2.x 以前)升級到目前的版本。
 * 設定檔是整份寫進磁碟的,所以舊檔裡「時鐘關閉」與舊的預設標題都是明確寫進去的值,
 * 新的預設值蓋不過去 —— 這裡一次性把它們換成新的預設(新分頁的時鐘、問候標題)。
 * 只在讀檔 / 匯入時呼叫一次;存檔之後 version 就是新的,之後使用者自己改的不會被動到。
 * 純函式:不改傳進來的物件。
 */
function migrate(raw) {
  if (!isPlain(raw)) return raw;
  const v = typeof raw.version === 'number' ? raw.version : 1;
  if (v >= SETTINGS_VERSION) return raw;
  const out = clone(raw);
  const n = isPlain(out.newtab) ? out.newtab : (out.newtab = {});
  n.showClock = true;
  if (n.title === OLD_DEFAULT_TITLE) n.title = DEFAULTS.newtab.title;
  if (n.subtitle === OLD_DEFAULT_SUBTITLE) n.subtitle = DEFAULTS.newtab.subtitle;
  out.version = SETTINGS_VERSION;
  return out;
}

/**
 * 把修改合併進設定(之後要再 sanitize)。
 *  - 一般物件:逐層合併
 *  - 陣列與基本型別:整個換掉
 *  - null:刪除這個欄位(= 還原成預設值,或移除那個覆寫)
 */
function merge(base, patch) {
  if (!isPlain(patch)) return patch;
  const out = Object.assign({}, isPlain(base) ? base : {});
  for (const k of Object.keys(patch)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    const pv = patch[k];
    if (pv === null) delete out[k];
    else if (isPlain(pv)) out[k] = merge(out[k], pv);
    else out[k] = pv;
  }
  return out;
}

/** 目前預設搜尋引擎的網址樣板 */
function searchTemplate(settings) {
  const b = settings && settings.browsing;
  const list = (b && b.engines) || DEFAULT_ENGINES;
  const e = list.find((x) => x.id === (b && b.defaultEngine)) || list[0];
  return e.url;
}

module.exports = {
  SETTINGS_VERSION, LAYOUT_IDS, PERMISSION_KEYS, SECTIONS,
  DEFAULT_ENGINES, DEFAULT_LINKS, DEFAULT_REFRESH, DEFAULTS,
  sanitize, defaults, migrate, merge, searchTemplate, cleanUrl, hostName,
};
