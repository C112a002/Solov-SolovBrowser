'use strict';

/**
 * 索洛夫瀏覽器 (Solov Browser) — 主程序
 *
 * 每個分頁都是一個獨立的 WebContentsView(原生檢視,不是 iframe / <webview>),
 * 直接疊在視窗上,所以同一個畫面可以真正同時顯示多個分頁。
 * 分頁列、工具列、方塊標題列、側邊面板(擴充功能 / 設定)則畫在視窗本身的 UI 頁面(renderer/)。
 *
 * 使用者設定(外觀、版面、搜尋引擎、快速鍵…)集中在一個 settings 物件:
 *   讀檔 / 匯入 / 介面送來的修改 → Settings.sanitize() 驗證 → applySettings() 套用 → 存檔,並推送給介面與新分頁頁面。
 */

const {
  app, BrowserWindow, WebContentsView, ipcMain, Menu, session, shell, dialog, clipboard, nativeTheme, safeStorage,
} = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const net = require('net');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const { computeLayout } = require('./lib/layout');
const { normalizeInput, buildSearchUrl, isNewTabUrl, isRunnableUrl } = require('./lib/urlutil');
const { wrapUserCode, ERR_PREFIX } = require('./lib/scriptwrap');
const { matchesUrl, parseUserscriptHeader } = require('./lib/match');
const Settings = require('./lib/settings');
const Keys = require('./lib/keys');
const Theme = require('./lib/theme');
const Library = require('./lib/library');
const Headless = require('./lib/headless');
const AIAgent = require('./lib/aiagent');
const UserAgent = require('./lib/useragent');
const DevTools = require('./lib/devtools');
const Tor = require('./lib/tor');
const Extensions = require('./lib/extensions');
const Reader = require('./lib/reader');

// Electron 啟動時的預設 UA(含 Electron 與應用程式名稱)。Google 登入網域要用這一份,
// 所以要在 applyUserAgent() 把它覆寫掉之前先存下來(見 lib/useragent.js)。
const DEFAULT_ELECTRON_UA = app.userAgentFallback || '';

// 無頭模式:--headless <網址…> [選項](不開視窗,輸出結果後結束;用法見 lib/headless.js)
const headlessOpts = Headless.parseArgs(process.argv.slice(1));

/* ───────────────────────── 固定值 ───────────────────────── */
const APP_TITLE = '索洛夫瀏覽器';
const MAX_RESTORE_TABS = 40;
const LAYOUTS = Settings.LAYOUT_IDS;            // single | grid | cols | rows(依序切換的順序)
const NEWTAB_FILE = path.join(__dirname, 'renderer', 'newtab.html');
const INDEX_FILE = path.join(__dirname, 'renderer', 'index.html');
const PRELOAD_UI = path.join(__dirname, 'preload-ui.js');
const PRELOAD_TAB = path.join(__dirname, 'preload-tab.js');
const ICON_FILE = path.join(__dirname, 'assets', 'icon.png');
const SETTINGS_PANEL_MIN_W = 480;               // 設定面板比腳本面板需要更多空間
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif', '.svg'];
const VIDEO_EXTS = ['.mp4', '.m4v', '.webm', '.ogv'];
const LEGACY_DATA_DIRS = ['MultiViewBrowser', 'multiview-browser']; // 舊版(MultiView)的資料夾名稱

const DEMO_SCRIPT = {
  id: 'demo-badge',
  name: '範例:在每個分頁右下角顯示網域標籤',
  enabled: false,
  code:
    '// 範例腳本:啟用後,畫面上每個分頁的右下角都會出現一個標籤。\n' +
    '// 這段程式可以重複執行,不會產生重複的標籤。\n' +
    "const ID = '__solov_demo_badge';\n" +
    'document.getElementById(ID)?.remove();\n' +
    "const badge = document.createElement('div');\n" +
    'badge.id = ID;\n' +
    "badge.textContent = '✔ ' + location.hostname;\n" +
    "badge.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;padding:6px 10px;" +
    "border-radius:8px;background:#0b7f8c;color:#fff;font:600 13px system-ui,sans-serif;" +
    "box-shadow:0 2px 8px rgba(0,0,0,.35);pointer-events:none';\n" +
    'document.documentElement.appendChild(badge);\n',
};

/* ───────────────────────── 狀態 ───────────────────────── */
let win = null;
let tabs = [];            // 依分頁列順序
let nextTabId = 1;
let activeId = null;
let layout = 'grid';      // single | grid | cols | rows
let panelOpen = false;
let panelMode = 'scripts'; // 側邊面板顯示什麼:scripts | settings | bookmarks | history | ai
let maximized = false;    // 暫時只顯示使用中的分頁(放大單一方塊),配置本身不變
let audioTimer = null;    // 定時檢查各分頁是否正在發出聲音
let scripts = [];         // { id, name, code, enabled, rev, status }
let lastTiles = [];       // 傳給 UI 畫方塊外框 / 標題列用
let config = {};
let closedTabs = [];      // 供「重新開啟已關閉的分頁」
let settings = Settings.defaults();
let keymap = Keys.buildKeymap({});
let recordingKeys = false; // 設定頁正在錄製快速鍵:這段時間所有按鍵都原封不動交給介面
let recordTimer = null;
let heldCss = null;       // 安全模式下暫時拿掉的自訂 CSS(存檔時要還原回去,免得被清掉)
let zoomManaged = new Map(); // 網站主機 → 「預設縮放」自動設定的縮放等級(使用者自己調過的不在這裡)
let USER_DATA = '';
let CONFIG_FILE = '';
let SCRIPTS_FILE = '';
let SETTINGS_FILE = '';
let BOOKMARKS_FILE = '';
let HISTORY_FILE = '';
let AI_FILE = '';
let aiConfig = AIAgent.defaults(); // 內建 AI 助手的設定(含 API Key,存檔時加密)
let aiRun = null;                  // 進行中的 AI 任務:{ task, tabId, step, running, abort, confirmResolve }
const settingsInfo = {
  loadError: '',
  safeMode: process.argv.includes('--safe-mode'),
  migratedFrom: '',
};

process.on('uncaughtException', (err) => console.error('[uncaughtException]', err));
process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));

/* ───────────────────────── 小工具 ───────────────────────── */
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const alive = (w) => !!w && !w.isDestroyed();
const uiAlive = () => alive(win) && alive(win.webContents);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJson(file, data, compact) {
  try {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, compact ? 0 : 2), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    console.error('[save]', err.message);
  }
}

/** 呼叫某個 Electron API;不存在(版本差異)或丟出例外時只記錄、不影響其他功能 */
function tryCall(obj, name, ...args) {
  try {
    if (obj && typeof obj[name] === 'function') {
      const ret = obj[name](...args);
      if (ret && typeof ret.catch === 'function') ret.catch(() => {});
      return ret;
    }
  } catch (err) {
    console.error(`[${name}]`, err && err.message);
  }
  return undefined;
}

function copyText(text) {
  try {
    // Electron 44 起 clipboard 的寫入變成非同步;包一層 Promise 讓新舊版本都能用
    Promise.resolve(clipboard.writeText(String(text))).catch(() => {});
  } catch (_) { /* ignore */ }
}

function buildUserAgent() {
  // 拿掉預設 UA 裡的 "Electron/x.y.z" 與應用程式名稱,讓一般網站把它當成 Chrome
  return UserAgent.plainChromeUA(process.platform, process.versions.chrome);
}

/** Electron 自己的 UA(含 Electron 與應用程式名稱);Google 登入網域要用這一份 */
function electronUserAgent() {
  return UserAgent.electronUA(
    DEFAULT_ELECTRON_UA, process.platform, process.versions.chrome,
    'SolovBrowser', appVersion(), process.versions.electron,
  );
}

/** 這個網址該用的 UA(使用者自訂優先;Google 登入網域用 Electron 原生 UA) */
function uaForUrl(url) {
  return UserAgent.uaForUrl(url, settings.browsing.userAgent, buildUserAgent(), electronUserAgent());
}

/** 清除 Google 登入網域的 Cookie(被拒絕登入時留下的狀態可能讓拒絕一直重演) */
const incognitoSession = () => {
  try { return session.fromPartition('incognito'); } catch (_) { return null; }
};
const browsingSessions = () => [session.defaultSession, incognitoSession()].filter(Boolean);

async function clearGoogleAuthCookies(ses = session.defaultSession) {
  if (!ses.cookies || typeof ses.cookies.get !== 'function') return;
  for (const host of UserAgent.GOOGLE_SIGNIN_HOSTS) {
    const cookies = await ses.cookies.get({ domain: host }).catch(() => []);
    for (const c of cookies || []) {
      const url = `https://${String(c.domain || host).replace(/^\./, '')}${c.path || '/'}`;
      await ses.cookies.remove(url, c.name).catch(() => {});
    }
  }
}

/** 依分頁目前(或即將前往)的網址設定它的 UA;換到 Google 登入頁時要即時切換 */
function syncTabUserAgent(tab, url) {
  if (!alive(tab.wc)) return;
  const ua = uaForUrl(url || tab.wc.getURL());
  if (tab.ua !== ua) {
    tab.ua = ua;
    tryCall(tab.wc, 'setUserAgent', ua);
  }
}

const appVersion = () => String(tryCall(app, 'getVersion') || '');

function dialogCall(name, options) {
  return alive(win) ? dialog[name](win, options) : dialog[name](options);
}

function showBox(options) {
  return dialogCall('showMessageBox', options);
}

/* ───────────────────────── 使用者設定 ───────────────────────── */
let settingsTimer = null;

function loadSettings() {
  let raw = null;
  settingsInfo.loadError = '';
  try {
    if (fs.existsSync(SETTINGS_FILE)) {
      raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8').replace(/^﻿/, ''));
    }
  } catch (err) {
    settingsInfo.loadError = `settings.json 讀取失敗,這次改用預設設定(原檔已另存為 settings.bad.json):${err.message}`;
    try {
      fs.copyFileSync(SETTINGS_FILE, path.join(USER_DATA, 'settings.bad.json'));
    } catch (_) { /* ignore */ }
  }
  settings = Settings.sanitize(Settings.migrate(raw));
  if (settingsInfo.safeMode && settings.customCss) {
    // 安全模式:這次執行不套用自訂 CSS(萬一 CSS 把介面弄壞了,還有辦法開起來修)
    heldCss = settings.customCss;
    settings.customCss = '';
  }
  keymap = Keys.buildKeymap(settings.shortcuts);
}

function saveSettingsSoon() {
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(saveSettings, 300);
}

function saveSettings() {
  clearTimeout(settingsTimer);
  settingsTimer = null;
  if (!SETTINGS_FILE) return;
  writeJson(SETTINGS_FILE, heldCss !== null ? Object.assign({}, settings, { customCss: heldCss }) : settings);
}

/** 結束前,只有「有尚未寫入的修改」才存檔 */
function flushSettings() {
  if (settingsTimer) saveSettings();
}

/**
 * 修改設定的唯一入口。
 * @param {object} patch  要合併進去的修改(Settings.merge 規則;null = 還原該項預設值);opts.replace 時是整份設定
 * @returns 介面要用的設定資料
 */
function commitSettings(patch, opts = {}) {
  const raw = opts.replace ? patch : Settings.merge(settings, patch);
  const next = Settings.sanitize(raw);
  if (opts.replace || (patch && Object.prototype.hasOwnProperty.call(patch, 'customCss'))) heldCss = null;
  if (same(settings, next)) return settingsPayload(false);

  const prev = settings;
  settings = next;
  if (!same(prev.shortcuts, next.shortcuts)) keymap = Keys.buildKeymap(next.shortcuts);
  applySettings(prev, next);
  saveSettingsSoon();
  pushSettings();
  return settingsPayload(false);
}

/** 把「和上一份不同」的部分實際套用到視窗、分頁與 session */
function applySettings(prev, next) {
  const ch = (k) => !same(prev[k], next[k]);
  if (ch('appearance')) applyAppearance();
  if (ch('window')) applyWindowFlags();
  if (ch('browsing')) applyBrowsing(prev.browsing);
  if (ch('layout') || ch('appearance')) relayout(); // 間距、標題列、面板寬度、介面密度都會影響版面
}

/** 視窗底色:網頁還沒畫出來之前看到的顏色,要和目前的淺色 / 深色一致,才不會閃一下白邊 */
function applyWindowBackground() {
  if (alive(win)) {
    tryCall(win, 'setBackgroundColor', Theme.windowBackground(settings.appearance, !!nativeTheme.shouldUseDarkColors));
  }
}

function applyAppearance() {
  try {
    nativeTheme.themeSource = settings.appearance.theme;
  } catch (_) { /* ignore */ }
  applyWindowBackground();
}

function applyWindowFlags() {
  if (!alive(win)) return;
  tryCall(win, 'setAlwaysOnTop', !!settings.window.alwaysOnTop);
  tryCall(win, 'setOpacity', settings.window.opacity / 100); // 只有 Windows / macOS 有效
}

function applyBrowsing(prev) {
  const b = settings.browsing;
  if (prev.userAgent !== b.userAgent || prev.acceptLanguages !== b.acceptLanguages) applyUserAgent();
  if (!same(prev.permissions, b.permissions)) permissionMemory.clear();
  if (!same(prev.refreshChoices, b.refreshChoices)) {
    for (const t of tabs) if (t.refreshSec && !b.refreshChoices.includes(t.refreshSec)) setAutoRefresh(t.id, 0);
  }
  if (prev.defaultZoom !== b.defaultZoom) for (const t of tabs) syncDefaultZoom(t);
  if (prev.historyDays !== b.historyDays) pruneHistoryNow();
  if (!same(prev.tor, b.tor)) {
    // Tor 設定變了:停掉舊的內建 tor,重新套代理(下次開 .onion 再依新設定啟動)
    stopTor();
    applyTorProxy();
    pushTorStatus();
  }
}

const currentUserAgent = () => settings.browsing.userAgent || buildUserAgent();

function applyUserAgent() {
  const ua = currentUserAgent();
  const langs = settings.browsing.acceptLanguages;
  app.userAgentFallback = ua;
  // 一般與無痕 session 都要套,否則無痕分頁的語言/UA 與設定不一致
  for (const ses of browsingSessions()) {
    // 沒指定語言時不傳第二個參數,Electron 會還原成系統語言的預設值
    if (langs) tryCall(ses, 'setUserAgent', ua, langs);
    else tryCall(ses, 'setUserAgent', ua);
  }
  // 已開啟的分頁各自依目前網址決定(停在 Google 登入頁的分頁要用 Electron 原生 UA)
  for (const t of tabs) { t.ua = ''; syncTabUserAgent(t); }
}

function panelWidth() {
  const w = settings.layout.panelWidth;
  return panelMode === 'settings' ? Math.max(w, SETTINGS_PANEL_MIN_W) : w;
}

/** 介面(分頁列、工具列、方塊標題列、面板)用的尺寸 */
function uiMetrics() {
  const a = settings.appearance;
  const l = settings.layout;
  const d = Theme.DENSITY[a.density] || Theme.DENSITY.normal;
  const tabH = l.showTabStrip ? d.tabH : 0;
  return {
    tabH,
    barH: d.barH,
    chromeH: tabH + d.barH + (findOpen ? FIND_BAR_H : 0), // 網頁區域從這個高度開始(含尋找列)
    ctl: d.ctl,
    panelW: panelWidth(),
    headH: l.showHead ? l.headH : 0,
    frame: l.frame,
  };
}

/** 傳給 computeLayout 的方塊間距等參數 */
function tileMetrics() {
  const l = settings.layout;
  return {
    PAD: l.pad,
    GAP: l.gap,
    HEAD_H: l.showHead ? l.headH : 0,
    FRAME: l.frame,
    MIN_TILE_W: l.minTileW,
    MIN_TILE_H: l.minTileH,
  };
}

/** 介面要用的設定資料(full = 第一次載入,多帶預設值給「還原預設」比對用) */
function settingsPayload(full) {
  const p = {
    settings,
    themeCss: Theme.buildThemeCss(settings.appearance),
    keymap: { byAction: keymap.byAction, conflicts: keymap.conflicts },
    metrics: uiMetrics(),
    info: {
      dataDir: USER_DATA,
      version: appVersion(),
      safeMode: settingsInfo.safeMode,
      loadError: settingsInfo.loadError,
      migratedFrom: settingsInfo.migratedFrom,
      platform: process.platform,
    },
  };
  if (full) p.defaults = Settings.defaults();
  return p;
}

function pushSettings() {
  if (uiAlive()) win.webContents.send('settings:changed', settingsPayload(false));
  pushNewTabs();
}

/* ───────────────────────── 內建新分頁頁面 ───────────────────────── */
const NEWTAB_PATH = (() => {
  try {
    return decodeURIComponent(new URL(pathToFileURL(NEWTAB_FILE).href).pathname).toLowerCase();
  } catch (_) {
    return '';
  }
})();

/** 這個網址是不是「我們自己的」新分頁頁面(而不是別處同名的檔案) */
function isBuiltinNewTab(url) {
  if (typeof url !== 'string' || !isNewTabUrl(url)) return false;
  try {
    return decodeURIComponent(new URL(url).pathname).toLowerCase() === NEWTAB_PATH;
  } catch (_) {
    return false;
  }
}

function newtabPayload() {
  const n = settings.newtab;
  const km = keymap.byAction;
  const first = (id) => Keys.prettyAccel((km[id] && km[id][0]) || '');
  const engine = settings.browsing.engines.find((e) => e.id === settings.browsing.defaultEngine)
    || settings.browsing.engines[0];
  return {
    themeCss: Theme.buildThemeCss(settings.appearance),
    customCss: settings.customCss,
    title: n.title,
    subtitle: n.subtitle,
    showSearch: n.showSearch,
    showLinks: n.showLinks,
    showTips: n.showTips,
    showClock: n.showClock,
    links: n.links,
    theme: n.theme,
    custom: n.custom,
    bg: n.bg,
    search: {
      template: engine.url,
      name: engine.name,
      engines: settings.browsing.engines.filter((e) => e.keyword).map((e) => ({ keyword: e.keyword, url: e.url, name: e.name })),
    },
    keys: {
      newTab: first('tab.new'),
      layoutCycle: first('layout.cycle'),
      maximize: first('view.maximize'),
      scripts: first('panel.scripts'),
      settings: first('panel.settings'),
    },
  };
}

/** 把最新設定推給所有開著新分頁頁面的分頁 */
function pushNewTabs() {
  let payload = null;
  for (const t of tabs) {
    if (!alive(t.wc) || !isBuiltinNewTab(t.wc.getURL())) continue;
    payload = payload || newtabPayload();
    t.wc.send('newtab:update', payload);
  }
}

/** 新分頁要開什麼:null = 內建新分頁頁面 */
function newTabTarget() {
  const b = settings.browsing;
  if (b.newTab === 'blank') return 'about:blank';
  if (b.newTab === 'home' && b.homepage) return b.homepage;
  return null;
}

/* ───────────────────────── 設定檔 / 工作階段 ───────────────────────── */
let saveTimer = null;

function saveConfigSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveConfig, 600);
}

function saveConfig() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!alive(win) || !CONFIG_FILE) return;
  const b = win.getNormalBounds();
  // 只存「下次開啟能還原」的分頁(新分頁頁面與 http/https/file),「使用中」的索引也以過濾後的清單為準
  const keep = tabs.filter((t) => !t.incognito && (t.internal || !t.url || /^(https?|file):/i.test(t.url)));
  config = {
    layout,
    window: { width: b.width, height: b.height, maximized: win.isMaximized() },
    tabs: keep.map((t) => ({ url: t.internal ? '' : t.url, shown: t.shown, refresh: t.refreshSec || 0 })),
    active: Math.max(0, keep.findIndex((t) => t.id === activeId)),
  };
  if (zoomManaged.size) config.zoom = Object.fromEntries(Array.from(zoomManaged).slice(-500));
  writeJson(CONFIG_FILE, config);
}

function persistScripts() {
  if (!SCRIPTS_FILE) return;
  writeJson(SCRIPTS_FILE, scripts.map((s) => ({
    id: s.id, name: s.name, code: s.code, enabled: s.enabled, match: s.match,
  })));
}

/** 第一次用新名稱開啟時,把舊版(MultiView)的視窗狀態與腳本搬過來。網站登入狀態不搬。 */
function migrateLegacyData() {
  if (['config.json', 'scripts.json', 'settings.json'].some((f) => fs.existsSync(path.join(USER_DATA, f)))) return;
  const appData = tryCall(app, 'getPath', 'appData');
  if (!appData) return;
  for (const name of LEGACY_DATA_DIRS) {
    const dir = path.join(appData, name);
    if (path.resolve(dir) === path.resolve(USER_DATA)) continue;
    const files = ['config.json', 'scripts.json'].filter((f) => fs.existsSync(path.join(dir, f)));
    if (!files.length) continue;
    for (const f of files) {
      try {
        fs.copyFileSync(path.join(dir, f), path.join(USER_DATA, f));
      } catch (_) { /* ignore */ }
    }
    settingsInfo.migratedFrom = dir;
    return;
  }
}

/* ───────────────────────── 權限(相機 / 麥克風 / 定位…) ───────────────────────── */
const PERMISSION_ALLOW = new Set(['fullscreen', 'pointerLock', 'keyboardLock', 'clipboard-sanitized-write']);
const PERMISSION_ASK = {
  media: '使用你的攝影機或麥克風',
  geolocation: '取得你的位置',
  notifications: '傳送通知給你',
  'clipboard-read': '讀取你的剪貼簿',
  'display-capture': '擷取你的螢幕畫面',
};
const permissionMemory = new Map(); // "host|permission" → boolean(只在本次執行期間記住)
const incognitoPermissionMemory = new Map(); // 無痕權限決定獨立記,最後一個無痕分頁關閉時清除,不與一般分頁互通
const permissionPending = new Map();

function hostOf(url) {
  try {
    return new URL(url).host || '';
  } catch (_) {
    return '';
  }
}

/** 設定裡每種權限的處理方式:ask(每次詢問,同一個網站只問一次)/ allow / block */
const permissionPolicy = (permission) => settings.browsing.permissions[permission] || 'ask';

function setupPermissions(ses, memory = permissionMemory) {
  if (!ses) return;
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    if (PERMISSION_ALLOW.has(permission)) return callback(true);
    const what = PERMISSION_ASK[permission];
    if (!what) return callback(false);

    const policy = permissionPolicy(permission);
    if (policy === 'allow') return callback(true);
    if (policy === 'block') return callback(false);
    if (headlessOpts.headless) return callback(false); // 無頭模式沒有視窗可以問,一律封鎖需要詢問的權限

    const host = hostOf((details && details.requestingUrl) || (wc && wc.getURL()) || '') || '此網站';
    const key = `${host}|${permission}`;
    if (memory.has(key)) return callback(memory.get(key));

    let pending = permissionPending.get(key);
    if (!pending) {
      pending = showBox({
        type: 'question',
        buttons: ['允許', '封鎖'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
        title: '網站權限要求',
        message: `${host} 想要${what}`,
      })
        .then((r) => r.response === 0)
        .catch(() => false)
        .finally(() => permissionPending.delete(key));
      permissionPending.set(key, pending);
    }
    pending.then((allowed) => {
      memory.set(key, allowed);
      callback(allowed);
    });
    return undefined;
  });

  ses.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
    if (PERMISSION_ALLOW.has(permission)) return true;
    if (!PERMISSION_ASK[permission]) return false;
    const policy = permissionPolicy(permission);
    if (policy === 'allow') return true;
    if (policy === 'block') return false;
    return memory.get(`${hostOf(requestingOrigin)}|${permission}`) === true;
  });
}

/* ───────────────────────── 使用者腳本引擎 ───────────────────────── */
const freshStatus = () => ({ runs: 0, errors: 0, lastAt: 0, lastOk: null, lastError: '', lastTab: '' });

function hydrateScript(s) {
  return {
    id: String(s.id || crypto.randomUUID()),
    name: String(s.name || '未命名腳本').slice(0, 120),
    code: String(s.code == null ? '' : s.code).slice(0, 1000000),
    enabled: !!s.enabled,
    match: String(s.match == null ? '' : s.match).trim().slice(0, 2000), // 網址限定規則;空白 = 所有分頁
    rev: 1,                 // 程式碼或網址限定改變 / 重新啟用時 +1,代表「需要重新套用」
    status: freshStatus(),
  };
}

function publicScripts() {
  return scripts.map((s) => ({
    id: s.id, name: s.name, code: s.code, enabled: s.enabled, match: s.match, status: s.status,
  }));
}

let scriptsTimer = null;
function sendScripts(immediate = false) {
  if (!uiAlive()) return;
  const push = () => {
    scriptsTimer = null;
    if (uiAlive()) win.webContents.send('scripts', publicScripts());
  };
  if (immediate) {
    clearTimeout(scriptsTimer);
    push();
  } else if (!scriptsTimer) {
    scriptsTimer = setTimeout(push, 120);
  }
}

function note(text) {
  if (uiAlive()) win.webContents.send('note', String(text));
}

/** 在單一分頁執行單一腳本;不會拋出例外 */
async function execOnTab(tab, script) {
  const result = { ok: false, skipped: false, error: '' };
  const wc = tab.wc;
  const url = alive(wc) ? wc.getURL() : '';
  if (!alive(wc) || !tab.domReady || !isRunnableUrl(url) || !matchesUrl(script.match, url)) {
    result.skipped = true; // 還沒載入完成、不是一般網頁,或不符合這個腳本的網址限定
    return result;
  }
  try {
    const ret = await wc.executeJavaScript(wrapUserCode(script.code), false);
    if (typeof ret === 'string' && ret.startsWith(ERR_PREFIX)) {
      result.error = ret.slice(ERR_PREFIX.length).split('\n')[0] || '腳本執行時發生錯誤';
    } else {
      result.ok = true;
    }
  } catch (err) {
    result.error = String((err && err.message) || err).split('\n')[0];
  }
  return result;
}

function record(script, tab, res) {
  if (res.skipped) return;
  const st = script.status;
  st.runs += 1;
  st.lastAt = Date.now();
  st.lastOk = res.ok;
  if (!res.ok) {
    st.errors += 1;
    st.lastError = res.error;
    st.lastTab = tab.title || tab.url || '';
  }
  sendScripts();
}

/** 只套用「已啟用、而且這次載入還沒套用過目前版本」的腳本 */
function applyScripts(tab) {
  if (!alive(tab.wc) || !tab.domReady) return;
  for (const s of scripts) {
    if (!s.enabled || tab.applied.get(s.id) === s.rev) continue;
    tab.applied.set(s.id, s.rev);
    execOnTab(tab, s).then((res) => record(s, tab, res));
  }
}

function applyScriptsToDisplayed() {
  if (!scripts.some((s) => s.enabled)) return;
  for (const tab of displayedTabs()) applyScripts(tab);
}

/** 手動「立即執行」:忽略已套用紀錄,對畫面上所有顯示中的分頁各跑一次 */
function runScriptNow(script) {
  script.status = freshStatus();
  const jobs = displayedTabs().map((tab) => {
    tab.applied.set(script.id, script.rev);
    return execOnTab(tab, script).then((res) => {
      record(script, tab, res);
      return res;
    });
  });
  sendScripts(true);
  Promise.all(jobs).then((results) => {
    if (!results.some((r) => !r.skipped)) {
      note(script.match
        ? '畫面上沒有符合這個腳本網址限定、且已載入完成的分頁。'
        : '畫面上沒有已載入完成的網頁分頁可以執行。');
    }
  });
}

/* ───────────────────────── 分頁 ───────────────────────── */
function getTab(id) {
  return tabs.find((t) => t.id === id) || null;
}

const activeTab = () => getTab(activeId);

function tabByWebContentsId(id) {
  return tabs.find((t) => alive(t.wc) && t.wc.id === id) || null;
}

function shownCount() {
  return tabs.filter((t) => t.shown).length;
}

/** 目前畫面上實際顯示的分頁(依分頁列順序) */
function displayedTabs() {
  const act = getTab(activeId);
  if (!act) return [];
  if (layout === 'single' || maximized) return [act];
  return tabs.filter((t) => t.shown);
}

function isDisplayed(tab) {
  return displayedTabs().includes(tab);
}

function navCan(wc, dir) {
  try {
    const nh = wc.navigationHistory;
    if (nh) return dir === 'back' ? nh.canGoBack() : nh.canGoForward();
    return dir === 'back' ? wc.canGoBack() : wc.canGoForward();
  } catch (_) {
    return false;
  }
}

function navGo(wc, dir) {
  try {
    const nh = wc.navigationHistory;
    if (nh) {
      if (dir === 'back') nh.goBack(); else nh.goForward();
    } else if (dir === 'back') wc.goBack();
    else wc.goForward();
  } catch (_) { /* ignore */ }
}

function syncMeta(tab) {
  const wc = tab.wc;
  if (!alive(wc)) return;
  tab.url = wc.getURL();
  tab.internal = isNewTabUrl(tab.url) || tab.url === 'about:blank'; // 新分頁頁面與空白頁:網址列留空
  tab.canGoBack = navCan(wc, 'back');
  tab.canGoForward = navCan(wc, 'forward');
  tab.loading = wc.isLoading();
}

function ensureInvariants() {
  if (!tabs.length) {
    activeId = null;
    return;
  }
  let act = getTab(activeId);
  if (!act) {
    act = tabs[0];
    activeId = act.id;
  }
  act.shown = true; // 使用中的分頁一定會顯示
  if (maximized && (layout === 'single' || shownCount() < 2)) maximized = false; // 只剩一個:沒有東西可以還原了
}

function focusAddress() {
  if (!uiAlive()) return;
  win.webContents.focus();
  win.webContents.send('focus-address');
}

function createTab(target, opts = {}) {
  const { activate = true, afterId = null, shown = true, focus = true, incognito = false } = opts;

  const view = new WebContentsView({
    webPreferences: {
      preload: PRELOAD_TAB,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      // 無痕分頁用非持久 partition:Cookie/儲存只在記憶體,最後一個無痕分頁關閉時清除
      ...(incognito ? { partition: 'incognito' } : {}),
    },
  });
  const wc = view.webContents;
  const tab = {
    id: nextTabId++,
    view,
    wc,
    title: '',
    url: '',
    favicon: '',
    loading: false,
    canGoBack: false,
    canGoForward: false,
    shown,
    internal: false,
    domReady: false,
    applied: new Map(),
    fullscreen: false,
    audible: false,       // 正在發出聲音
    muted: false,         // 已被靜音
    refreshSec: 0,        // 自動重新整理間隔(秒),0 = 關閉
    refreshTimer: null,
    histKey: '',          // 最近一次記進歷史的網址(重新整理同一頁不重複記)
    ua: '',               // 目前套用的 User-Agent(Google 登入頁與其他網站不同)
    googleRejectedCleared: false, // 是否已為這個分頁清過 Google 拒絕登入的 Cookie(避免無限重試)
    incognito,        // 無痕分頁:不記歷史、不還原、不進已關閉清單
  };

  let at = tabs.length;
  if (afterId != null) {
    const i = tabs.findIndex((t) => t.id === afterId);
    if (i >= 0) at = i + 1;
  }
  tabs.splice(at, 0, tab);

  win.contentView.addChildView(view);
  view.setVisible(false);
  wireTab(tab);
  syncTabUserAgent(tab, target || ''); // 載入前就依目標網址選 UA(直接開 Google 登入頁時尤其重要)

  const builtin = !target;
  const blank = builtin || target === 'about:blank'; // 新分頁(內建頁或空白頁):游標移到網址列
  if (builtin) wc.loadFile(NEWTAB_FILE).catch(() => {});
  else loadTabUrl(tab, target);
  syncMeta(tab); // 立刻帶入「待載入」的網址,位址列不用等頁面提交導覽才更新

  if (activate || activeId == null) setActive(tab.id, { force: true });
  else relayout();

  if (activate && blank) focusAddress();
  else if (activate && focus) wc.focus();
  return tab;
}

/** 依「新分頁要開什麼」的設定開新分頁 */
function createNewTab(opts) {
  return createTab(newTabTarget(), opts);
}

function setActive(id, opts = {}) {
  const tab = getTab(id);
  if (!tab) return;
  const same2 = activeId === id && tab.shown;
  activeId = id;
  tab.shown = true;
  if (!same2 || opts.force) relayout();
  if (opts.focus && alive(tab.wc)) tab.wc.focus();
}

/** 使用者直接點到網頁內容時(由 preload / focus 事件觸發) */
function activateByPage(tab) {
  if (!tabs.includes(tab)) return;
  if (activeId === tab.id && tab.shown) return;
  setActive(tab.id);
}

/** 從 rightStart 往右、leftStart 往左,依距離交錯找出最近的「顯示中」分頁 */
function nearestShown(rightStart, leftStart) {
  for (let d = 0; d < tabs.length; d++) {
    const r = tabs[rightStart + d];
    if (r && r.shown) return r;
    const l = tabs[leftStart - d];
    if (l && l.shown) return l;
  }
  return null;
}

function closeTab(id) {
  const index = tabs.findIndex((t) => t.id === id);
  if (index < 0) return;
  const tab = tabs[index];

  if (!tab.incognito && !tab.internal && /^(https?|file):/i.test(tab.url || '')) {
    closedTabs.push({ url: tab.url, shown: tab.shown });
    if (closedTabs.length > 20) closedTabs.shift();
  }

  tabs.splice(index, 1);
  if (tab.incognito && !tabs.some((t) => t.incognito)) {
    try {
      const ses = session.fromPartition('incognito');
      ses.clearStorageData().catch(() => {});
      ses.clearCache().catch(() => {});
      incognitoPermissionMemory.clear();
    } catch (_) { /* ignore */ }
  }
  clearInterval(tab.refreshTimer);
  if (tab.fullscreen && alive(win) && win.isFullScreen()) win.setFullScreen(false);
  try {
    win.contentView.removeChildView(tab.view);
  } catch (_) { /* ignore */ }
  if (alive(tab.wc)) {
    try {
      tab.wc.close();
    } catch (_) { /* ignore */ }
  }

  if (!tabs.length) {
    activeId = null;
    createNewTab();
    return;
  }
  if (activeId === id) {
    // 關掉後,tabs[index] 就是原本右邊的鄰居:優先右邊,其次左邊
    const next = nearestShown(index, index - 1) || tabs[Math.min(index, tabs.length - 1)];
    activeId = next.id;
    next.shown = true;
    relayout();
    if (alive(next.wc)) next.wc.focus();
  } else {
    relayout();
  }
}

function reopenClosedTab() {
  const last = closedTabs.pop();
  if (last) createTab(last.url, { shown: last.shown });
}

function toggleShown(id) {
  const tab = getTab(id);
  if (!tab) return;
  if (tab.shown) {
    if (shownCount() <= 1) return; // 至少要留一個
    tab.shown = false;
    if (activeId === id) {
      const pos = tabs.indexOf(tab);
      const next = nearestShown(pos + 1, pos - 1) || tabs.find((t) => t.shown);
      if (next) activeId = next.id;
    }
  } else {
    tab.shown = true;
  }
  relayout();
}

function showAllTabs() {
  tabs.forEach((t) => { t.shown = true; });
  relayout();
}

function cycleTab(dir) {
  let pool = layout === 'single' ? tabs : displayedTabs();
  if (pool.length < 2) pool = tabs;
  if (pool.length < 2) return;
  const i = pool.findIndex((t) => t.id === activeId);
  const next = pool[(i + dir + pool.length) % pool.length];
  setActive(next.id, { focus: true });
}

function gotoTabNumber(n) {
  if (!tabs.length) return;
  const target = n >= 9 ? tabs[tabs.length - 1] : tabs[n - 1];
  if (target) setActive(target.id, { focus: true });
}

function navigateActive(text) {
  const tab = getTab(activeId);
  if (!tab || !alive(tab.wc)) return;
  const b = settings.browsing;
  const target = normalizeInput(text, Settings.searchTemplate(settings), b.engines);
  if (!target) return;
  loadTabUrl(tab, target);
  syncMeta(tab); // 位址列馬上顯示輸入的網址,不會先閃回舊網址
  scheduleState(true);
  tab.wc.focus();
}

function goHome() {
  const tab = getTab(activeId);
  if (!tab || !alive(tab.wc)) return;
  const home = settings.browsing.homepage;
  if (home) loadTabUrl(tab, home);
  else tab.wc.loadFile(NEWTAB_FILE).catch(() => {});
  syncMeta(tab);
  scheduleState(true);
}

/* ── 縮放 ──
 * 「預設縮放」只動沒被使用者手動調過的網站:網站原本沒有自己的縮放(等級 0)才會套用預設;
 * 預設縮放自己設定過的主機記在 zoomManaged,日後預設值改了,這些網站會跟著改;使用者用 Ctrl+± 調過的網站不再被動。 */
const ZOOM_STEP = 0.5;
const zoomLevelOf = (percent) => Math.log(percent / 100) / Math.log(1.2); // Chromium:每一級放大 20%
const defaultZoomLevel = () => zoomLevelOf(settings.browsing.defaultZoom);
const nearZoom = (a, b) => Math.abs(a - b) < 0.01;

function zoomHostOf(tab) {
  try {
    const u = new URL(tab.url);
    return /^https?:$/.test(u.protocol) ? u.hostname : '';
  } catch (_) {
    return '';
  }
}

function syncDefaultZoom(tab) {
  const wc = tab.wc;
  if (!alive(wc) || tab.internal) return;
  const host = zoomHostOf(tab);
  if (!host) return;
  const want = defaultZoomLevel();
  const cur = wc.getZoomLevel();
  let dirty = false;
  if (zoomManaged.has(host)) {
    if (!nearZoom(cur, zoomManaged.get(host))) { // 之後被使用者調過:交還給使用者
      zoomManaged.delete(host);
      saveConfigSoon();
      return;
    }
  } else if (!nearZoom(cur, 0)) {
    return;                                       // 網站有自己記住的縮放
  }
  if (!nearZoom(cur, want)) wc.setZoomLevel(want);
  if (nearZoom(want, 0)) {
    dirty = zoomManaged.delete(host);
  } else {
    dirty = zoomManaged.get(host) !== want;
    zoomManaged.set(host, want);
  }
  if (dirty) saveConfigSoon();
}

function zoomActive(delta) {
  const tab = getTab(activeId);
  if (!tab || !alive(tab.wc)) return;
  const wc = tab.wc;
  const host = zoomHostOf(tab);
  if (delta === 0) { // 還原 = 回到「預設縮放」
    const want = defaultZoomLevel();
    wc.setZoomLevel(want);
    if (host) {
      if (nearZoom(want, 0)) zoomManaged.delete(host);
      else zoomManaged.set(host, want);
      saveConfigSoon();
    }
    return;
  }
  wc.setZoomLevel(clamp(wc.getZoomLevel() + delta, -5, 5));
  if (host && zoomManaged.delete(host)) saveConfigSoon();
}

function toggleDevTools(tab) {
  if (!tab || !alive(tab.wc)) return;
  if (tab.wc.isDevToolsOpened()) tab.wc.closeDevTools();
  else tab.wc.openDevTools({ mode: 'detach' });
}

function setLayout(next) {
  if (!LAYOUTS.includes(next)) return;
  if (next === layout && !maximized) return;
  layout = next;
  maximized = false; // 明確選了配置 → 離開「放大」
  relayout();
}

/** 放大 / 還原:暫時只顯示使用中的分頁(滿版),再按一次回到原本的並排 */
function toggleMaximize(force) {
  const next = typeof force === 'boolean' ? force : !maximized;
  if (next === maximized) return;
  if (next && (layout === 'single' || shownCount() < 2)) return; // 沒有東西可以放大
  maximized = next;
  relayout();
}

/* ───────────────────────── 聲音:靜音與播放指示 ───────────────────────── */
function readAudio(tab) {
  const wc = tab.wc;
  if (!alive(wc)) return false;
  let audible = false;
  let muted = false;
  try {
    audible = !!wc.isCurrentlyAudible();
    muted = !!wc.isAudioMuted();
  } catch (_) { /* ignore */ }
  const changed = audible !== tab.audible || muted !== tab.muted;
  tab.audible = audible;
  tab.muted = muted;
  return changed;
}

function pollAudio() {
  let changed = false;
  for (const tab of tabs) if (readAudio(tab)) changed = true;
  if (changed) scheduleState();
}

function toggleMute(id) {
  const tab = getTab(id);
  if (!tab || !alive(tab.wc)) return;
  tab.wc.setAudioMuted(!tab.wc.isAudioMuted());
  readAudio(tab);
  scheduleState(true);
}

/** 只讓這個分頁出聲,其他分頁全部靜音 */
function soloAudio(id) {
  for (const t of tabs) {
    if (!alive(t.wc)) continue;
    t.wc.setAudioMuted(t.id !== id);
    readAudio(t);
  }
  scheduleState(true);
}

function unmuteAll() {
  for (const t of tabs) {
    if (!alive(t.wc)) continue;
    t.wc.setAudioMuted(false);
    readAudio(t);
  }
  scheduleState(true);
}

/* ───────────────────────── 自動重新整理 ───────────────────────── */
const refreshText = (sec) => {
  if (sec < 60) return `${sec} 秒`;
  if (sec < 3600) return sec % 60 === 0 ? `${sec / 60} 分鐘` : `${Math.round(sec / 6) / 10} 分鐘`;
  return sec % 3600 === 0 ? `${sec / 3600} 小時` : `${Math.round(sec / 360) / 10} 小時`;
};

function setAutoRefresh(id, sec) {
  const tab = getTab(id);
  if (!tab) return;
  clearInterval(tab.refreshTimer);
  tab.refreshTimer = null;
  tab.refreshSec = settings.browsing.refreshChoices.includes(sec) ? sec : 0;
  if (tab.refreshSec) {
    tab.refreshTimer = setInterval(() => tickRefresh(tab), tab.refreshSec * 1000);
    if (tab.refreshTimer.unref) tab.refreshTimer.unref();
  }
  scheduleState(true);
}

/** 時間到:只重新整理「畫面上顯示中、沒在載入、不是全螢幕」的分頁(收起來的分頁不浪費流量) */
function tickRefresh(tab) {
  if (!tabs.includes(tab) || !alive(tab.wc)) {
    clearInterval(tab.refreshTimer);
    return;
  }
  if (tab.internal || tab.fullscreen || tab.wc.isLoading() || !isDisplayed(tab)) return;
  if (alive(win) && win.isMinimized()) return;
  tab.wc.reload();
}

/* ───────────────────────── 書籤與歷史 ─────────────────────────
 * 書籤存在 bookmarks.json、歷史存在 history.json(都在資料夾裡,純文字 JSON)。
 * 資料的驗證、去重、搜尋都在 lib/library.js;這裡負責存檔、記錄瀏覽、回應介面的操作。 */
const BOOKMARK_FILTERS = [{ name: 'HTML 書籤檔', extensions: ['html', 'htm'] }, { name: '所有檔案', extensions: ['*'] }];
let bookmarks = [];
let history = [];
let bookmarksTimer = null;
let historyTimer = null;
let libraryTimer = null;
const libraryRev = { bookmarks: 0, history: 0 };

function loadLibrary() {
  bookmarks = Library.sanitizeBookmarks(readJson(BOOKMARKS_FILE, []));
  history = Library.sanitizeHistory(readJson(HISTORY_FILE, []));
  pruneHistoryNow();
}

function saveBookmarks() {
  clearTimeout(bookmarksTimer);
  bookmarksTimer = null;
  if (BOOKMARKS_FILE) writeJson(BOOKMARKS_FILE, bookmarks);
}
const saveBookmarksSoon = () => {
  clearTimeout(bookmarksTimer);
  bookmarksTimer = setTimeout(saveBookmarks, 300);
};

function saveHistory() {
  clearTimeout(historyTimer);
  historyTimer = null;
  if (HISTORY_FILE) writeJson(HISTORY_FILE, history, true); // 歷史可能上萬筆,不要縮排
}
const saveHistorySoon = () => {
  if (!historyTimer) historyTimer = setTimeout(saveHistory, 2000);
};

/** 結束前,只有「有尚未寫入的修改」才存檔 */
function flushLibrary() {
  if (bookmarksTimer) saveBookmarks();
  if (historyTimer) saveHistory();
}

/** 通知介面:書籤 / 歷史有變(合併短時間內的多次變動;介面自己決定要不要重新讀) */
function notifyLibrary(kind) {
  libraryRev[kind] += 1;
  if (!uiAlive() || libraryTimer) return;
  libraryTimer = setTimeout(() => {
    libraryTimer = null;
    if (uiAlive()) win.webContents.send('library:changed', { bookmarks: libraryRev.bookmarks, history: libraryRev.history });
  }, 300);
  if (libraryTimer.unref) libraryTimer.unref();
}

/** 可以加書籤的分頁:網頁(不是新分頁頁面、空白頁) */
const bookmarkTarget = (tab) => (tab && !tab.internal && Library.bookmarkUrl(tab.url) ? tab : null);
const isBookmarked = (url) => !!Library.findBookmark(bookmarks, url);

function bookmarksChanged() {
  saveBookmarksSoon();
  notifyLibrary('bookmarks');
  scheduleState(true); // 網址列的星號要跟著變
}

function addBookmarkUrl(url, title, icon) {
  try {
    const r = Library.addBookmark(bookmarks, { url, title, icon });
    if (!r.bookmark) { note('這個網址不能加入書籤。'); return { ok: false }; }
    if (r.added) {
      bookmarks = r.list;
      bookmarksChanged();
      note(`已加入書籤:${r.bookmark.title}`);
    } else {
      note(`這個網址已經在書籤裡了:${r.bookmark.title}`);
    }
    return { ok: true, bookmarked: true };
  } catch (err) {
    note(err.message);
    return { ok: false };
  }
}

/** 星號 / Ctrl+D:目前分頁已經是書籤就移除,不是就加入 */
function toggleBookmark(tab) {
  const t = bookmarkTarget(tab);
  if (!t) {
    note('這個頁面不能加入書籤(只有網頁可以)。');
    return { ok: false };
  }
  const found = Library.findBookmark(bookmarks, t.url);
  if (found) {
    bookmarks = Library.removeBookmark(bookmarks, found.id);
    bookmarksChanged();
    note(`已移除書籤:${found.title}`);
    return { ok: true, bookmarked: false };
  }
  return addBookmarkUrl(t.url, t.title, t.favicon);
}

/** 瀏覽記錄:主視窗每導覽到一個新網頁就記一筆(新分頁頁面、錯誤頁、非網頁不記;重新整理同一頁不重複記) */
function recordHistory(tab) {
  if (tab.incognito || !settings.browsing.historyEnabled || !alive(tab.wc)) return;
  const url = tab.wc.getURL();
  const key = Library.urlKey(url);
  if (!key || key === tab.histKey) return;
  tab.histKey = key;
  if (Library.recordVisit(history, { url, title: '' }, Date.now(), Library.MAX_HISTORY)) {
    saveHistorySoon();
    notifyLibrary('history');
  }
}

function pruneHistoryNow() {
  const n = Library.pruneHistory(history, settings.browsing.historyDays);
  if (n) {
    saveHistorySoon();
    notifyLibrary('history');
  }
  return n;
}

/** 從書籤 / 歷史開啟網址:where = current(目前分頁)| new(新分頁)| background(背景新分頁) */
function openLibraryUrl(url, where) {
  const u = Library.bookmarkUrl(url); // http / https / file
  if (!u) return;
  if (where === 'new' || where === 'background') {
    createTab(u, { activate: where !== 'background', afterId: activeId });
    return;
  }
  const tab = getTab(activeId);
  if (!tab || !alive(tab.wc)) {
    createTab(u);
    return;
  }
  loadTabUrl(tab, u);
  syncMeta(tab);
  scheduleState(true);
  tab.wc.focus();
}

async function exportBookmarks() {
  const res = await dialogCall('showSaveDialog', {
    title: '匯出書籤',
    defaultPath: path.join(documentsDir(), 'solov-bookmarks.html'),
    filters: BOOKMARK_FILTERS,
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  fs.writeFileSync(res.filePath, Library.toNetscapeHtml(bookmarks), 'utf8');
  return { ok: true, file: res.filePath, count: bookmarks.length };
}

async function importBookmarks() {
  const res = await dialogCall('showOpenDialog', {
    title: '匯入書籤(Chrome、Edge、Firefox 匯出的 HTML 檔)',
    properties: ['openFile'],
    filters: BOOKMARK_FILTERS,
  });
  if (res.canceled || !res.filePaths || !res.filePaths.length) return { canceled: true };
  const file = res.filePaths[0];
  if (fs.statSync(file).size > 30 * 1024 * 1024) throw new Error('檔案太大了(上限 30 MB)。');
  const items = Library.parseNetscapeHtml(fs.readFileSync(file, 'utf8'));
  if (!items.length) throw new Error('檔案裡找不到任何書籤。');
  const r = Library.mergeBookmarks(bookmarks, items);
  bookmarks = r.list;
  if (r.added) bookmarksChanged();
  return { ok: true, added: r.added, skipped: r.skipped };
}

async function clearHistory(range) {
  const today = range === 'today';
  const r = await showBox({
    type: 'warning',
    buttons: ['清除', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: '清除瀏覽歷史',
    message: today ? '要清除今天的瀏覽歷史嗎?' : '要清除全部的瀏覽歷史嗎?',
    detail: '這個動作無法復原。書籤不會被動到。',
  });
  if (r.response !== 0) return { canceled: true };
  const removed = Library.clearHistorySince(history, today ? Library.startOfDay() : 0);
  for (const t of tabs) t.histKey = '';
  saveHistory();
  notifyLibrary('history');
  return { removed };
}

/* ───────────────────────── 內建 AI 助手 ─────────────────────────
 * 改編自使用者的 Solov-AI-web-agent 腳本(原作者 C112a002):
 * 任務 → 頁面快照(可互動元素編號 + 文字) → AI 回傳 JSON 動作清單 → 執行 → 重複,
 * 直到 AI 回報完成或達到步數上限。差別在於:面板是瀏覽器自己的側邊面板,
 * API 由主程序呼叫(沒有 CORS 問題),API Key 用系統加密存檔,不進網頁。
 * 頁面換頁時任務不會中斷:迴圈在主程序,等新頁面載入完就接著下一步。
 */
const AI_KEY_PREFIX = 'enc:';

function aiEncryptKey(key) {
  if (!key) return '';
  try {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      return AI_KEY_PREFIX + safeStorage.encryptString(key).toString('base64');
    }
  } catch (_) { /* 加密不可用就明文存(和 scripts.json 一樣的等級) */ }
  return key;
}

function aiDecryptKey(stored) {
  if (!stored || !String(stored).startsWith(AI_KEY_PREFIX)) return String(stored || '');
  try {
    return safeStorage.decryptString(Buffer.from(String(stored).slice(AI_KEY_PREFIX.length), 'base64'));
  } catch (_) {
    return ''; // 解不開(換了電腦 / 系統金鑰變了):當作沒存,請使用者重填
  }
}

function loadAiConfig() {
  const raw = readJson(AI_FILE, null);
  aiConfig = AIAgent.sanitize(raw);
  for (const id of Object.keys(aiConfig.profiles)) {
    aiConfig.profiles[id].key = aiDecryptKey(aiConfig.profiles[id].key);
  }
  aiConfig.backup.key = aiDecryptKey(aiConfig.backup.key);
}

function saveAiConfig() {
  const stored = JSON.parse(JSON.stringify(aiConfig));
  for (const id of Object.keys(stored.profiles)) stored.profiles[id].key = aiEncryptKey(stored.profiles[id].key);
  stored.backup.key = aiEncryptKey(stored.backup.key);
  writeJson(AI_FILE, stored);
}

function aiEvent(payload) {
  if (uiAlive()) win.webContents.send('ai:event', payload);
}
const aiLog = (icon, text, cls) => aiEvent({ type: 'log', icon, text: String(text), cls: cls || '' });

/** 呼叫 AI API(主程序 fetch,沒有 CORS);逾時或被使用者停止時丟出錯誤 */
async function aiFetch(request, signal) {
  const timeout = AbortSignal.timeout ? AbortSignal.timeout(180000) : null;
  const signals = [signal, timeout].filter(Boolean);
  const combined = signals.length > 1 && AbortSignal.any ? AbortSignal.any(signals) : signals[0];
  let res;
  try {
    res = await fetch(request.url, {
      method: request.body ? 'POST' : 'GET',
      headers: request.headers,
      body: request.body,
      signal: combined,
    });
  } catch (err) {
    if (signal && signal.aborted) throw new Error('已中止');
    if (err && err.name === 'TimeoutError') throw new Error('請求逾時');
    throw new Error('連線失敗:' + (err && err.message ? err.message : err));
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}:${AIAgent.clip(AIAgent.redactSecrets(text), 240)}`);
  return text;
}

async function aiCall(profile, messages, signal) {
  return AIAgent.parseChatResponse(profile, await aiFetch(AIAgent.chatRequest(profile, messages), signal));
}

let aiBackupPreferredUntil = 0;
async function aiCallWithFallback(messages, primary, signal) {
  const backup = AIAgent.backupProfileOf(aiConfig);
  if (!backup) return aiCall(primary, messages, signal);
  if (Date.now() < aiBackupPreferredUntil) {
    try {
      return await aiCall(backup, messages, signal);
    } catch (backupErr) {
      aiBackupPreferredUntil = 0;
      if (signal && signal.aborted) throw backupErr;
      aiLog('⚠️', '備援 AI 也無法使用,改回嘗試主要 AI。');
      try {
        const result = await aiCall(primary, messages, signal);
        aiBackupPreferredUntil = 0;
        return result;
      } catch (primaryErr) {
        throw new Error(`備援 AI 失敗:${AIAgent.clip(backupErr.message, 160)};主要 AI 亦失敗:${AIAgent.clip(primaryErr.message, 160)}`);
      }
    }
  }
  try {
    const result = await aiCall(primary, messages, signal);
    aiBackupPreferredUntil = 0;
    return result;
  } catch (primaryErr) {
    if (signal && signal.aborted) throw primaryErr;
    aiLog('↪️', '主要 AI 呼叫失敗,正在切換備援 AI:' + AIAgent.clip(primaryErr.message, 120));
    try {
      const result = await aiCall(backup, messages, signal);
      aiBackupPreferredUntil = Date.now() + 60000;
      aiLog('✅', '備援 AI 已接手本次任務。');
      return result;
    } catch (backupErr) {
      aiBackupPreferredUntil = 0;
      throw new Error(`主要 AI 失敗:${AIAgent.clip(primaryErr.message, 160)};備援 AI 亦失敗:${AIAgent.clip(backupErr.message, 160)}`);
    }
  }
}

async function aiAskPlan(messages, profile, signal, elementCount) {
  const raw = await aiCallWithFallback(messages, profile, signal);
  try {
    return AIAgent.parsePlan(raw, aiConfig, elementCount);
  } catch (_) {
    aiLog('⚠️', 'AI 回覆格式不正確,重試一次…');
    const retry = await aiCallWithFallback(
      [...messages,
        { role: 'assistant', content: raw || '(empty)' },
        { role: 'user', content: 'Your reply was not valid JSON. Reply again with the JSON object only.' }],
      profile, signal,
    );
    return AIAgent.parsePlan(retry, aiConfig, elementCount);
  }
}

/** 等分頁載入完成(換頁後接續任務用);逾時就先繼續,快照會反映當下狀態 */
async function aiWaitTabReady(tab, signal, timeoutMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (signal && signal.aborted) return;
    if (!alive(tab.wc)) return;
    if (tab.domReady && !tab.wc.isLoading()) return;
    await sleep(250);
  }
}

function stopAiTask() {
  if (!aiRun || !aiRun.running) return false;
  aiRun.running = false;
  try { aiRun.abort.abort(); } catch (_) { /* ignore */ }
  if (aiRun.confirmResolve) aiRun.confirmResolve(false);
  aiEvent({ type: 'status', text: '已停止', busy: false });
  aiLog('⏹', '已停止');
  aiEvent({ type: 'running', running: false });
  return true;
}

async function runAiTask(taskText) {
  const task = String(taskText || '').trim().slice(0, 4000);
  if (!task) return { error: '請先輸入任務。' };
  const tab = activeTab();
  if (!tab || !alive(tab.wc) || !isRunnableUrl(tab.wc.getURL())) {
    return { error: '請先切換到一個一般網頁分頁,AI 助手才能操作它。' };
  }
  const provider = AIAgent.PROVIDERS[aiConfig.active];
  const profile = AIAgent.profileOf(aiConfig, aiConfig.active);
  if ((provider.needKey && !profile.key) || !profile.base || !profile.model) {
    return { error: '請先在 AI 面板的「設定」填好 API Key、端點網址與模型,再按「儲存」。', needSettings: true };
  }
  if (aiRun && aiRun.running) stopAiTask();

  const run = {
    task, tabId: tab.id, step: 0, running: true,
    abort: new AbortController(), confirmResolve: null, history: [],
  };
  aiRun = run;
  const aliveRun = () => aiRun === run && run.running;
  const end = (msg, isError) => {
    if (!aliveRun()) return;
    run.running = false;
    aiEvent({ type: 'status', text: isError ? '已停止' : '完成', busy: false });
    aiLog(isError ? '⏹' : '✅', msg, 'final');
    aiEvent({ type: 'running', running: false });
  };

  aiLog('▶', task, 'task');
  aiEvent({ type: 'running', running: true });
  (async () => {
    try {
      while (aliveRun()) {
        if (run.step >= aiConfig.maxSteps) {
          return end(`已達步數上限(${aiConfig.maxSteps} 步),任務可能尚未完成。可在 AI 設定調高上限。`, true);
        }
        const current = getTab(run.tabId);
        if (!current || !alive(current.wc)) return end('任務的分頁已被關閉。', true);
        run.step += 1;
        aiEvent({ type: 'status', text: `第 ${run.step} 步 · 讀取頁面`, busy: true });
        await aiWaitTabReady(current, run.abort.signal);
        if (!aliveRun()) return;
        const snap = await current.wc.executeJavaScript(AIAgent.snapshotScript(aiConfig.maxText), false);
        if (!aliveRun()) return;
        aiEvent({ type: 'status', text: `第 ${run.step} 步 · AI 思考中`, busy: true });
        const messages = AIAgent.buildMessages(aiConfig, run.task, run.step, run.history, snap.text);
        const plan = await aiAskPlan(messages, profile, run.abort.signal, snap.count);
        if (!aliveRun()) return;
        if (plan.thought) aiLog('💭', plan.thought);
        const entry = {
          n: run.step,
          thought: AIAgent.clip(plan.thought, 200),
          acts: AIAgent.clip(JSON.stringify(plan.actions), 400),
          res: [],
        };
        run.history.push(entry);
        run.history = run.history.slice(-20);
        if (!plan.actions.length) return end(plan.summary || plan.thought || '完成');

        const inspected = await current.wc.executeJavaScript(AIAgent.inspectScript(plan.actions), false)
          .catch(() => plan.actions.map((a) => ({ label: a.type, risky: !!a.risky, nav: false })));
        if (!aliveRun()) return;
        const mustAsk = !aiConfig.autoRun || (aiConfig.confirmRisky && inspected.some((x) => x.risky));
        if (mustAsk) {
          aiEvent({ type: 'status', text: '等待你確認', busy: false });
          const approved = await new Promise((resolve) => {
            run.confirmResolve = resolve;
            aiEvent({ type: 'confirm', actions: inspected });
          });
          run.confirmResolve = null;
          if (!aliveRun()) return;
          if (!approved) return end('已取消。', true);
        }

        aiEvent({ type: 'status', text: `第 ${run.step} 步 · 執行中`, busy: true });
        for (const action of plan.actions) {
          const target = getTab(run.tabId);
          if (!target || !alive(target.wc)) return end('任務的分頁已被關閉。', true);
          let result;
          try {
            result = await target.wc.executeJavaScript(AIAgent.execScript(action), false);
          } catch (err) {
            // 換頁會讓執行中的 JS 被中斷;這通常代表動作已觸發導覽,等新頁面載入後接續
            result = { ok: true, label: action.type, message: '頁面已換頁', nav: true };
            if (!/destroyed|navigation|aborted/i.test(String(err && err.message))) {
              result = { ok: false, label: action.type, message: String((err && err.message) || err), nav: false };
            }
          }
          entry.res.push(AIAgent.clip(`${result.ok ? '✔' : '✖'} ${result.label}${result.message ? ' — ' + result.message : ''}`, 160));
          aiLog(result.ok ? '⚡' : '⚠️', `${result.label}${result.message ? ' → ' + result.message : ''}`);
          if (!aliveRun()) return;
          await sleep(result.nav ? 1200 : 350);
          if (result.nav) break; // 換頁後元素編號失效,下一回合重新快照
        }
        if (plan.done) return end(plan.summary || '完成');
        const after = getTab(run.tabId);
        if (after) await aiWaitTabReady(after, run.abort.signal, 8000);
      }
    } catch (err) {
      end('錯誤:' + (err && err.message ? err.message : err), true);
    }
  })();
  return { started: true };
}

/* ───────────────────────── Tor / .onion ─────────────────────────
 * .onion 網址一律經 Tor 的 SOCKS5 代理(PAC 路由,名稱在 Tor 端解析,
 * 不洩漏給本機 DNS);一般網站直連,除非設定「全部流量走 Tor」。
 * 模式:builtin = 啟動隨附的 tor.exe;system = 用已在跑的 Tor(9050)或
 * Tor Browser(9150);custom = 使用者指定的 SOCKS5 位址。
 * 擴充套件(使用者腳本)不受影響:.onion 是一般 http 頁面,照常套用。
 */
let torState = { status: 'off', percent: 0, socks: null, message: '' };
let torChild = null;
let torReadyPromise = null;
let torGen = 0; // 每次停止/設定變更 +1,讓舊的啟動流程不要覆寫新狀態

function torStatusText() {
  const t = settings.browsing.tor;
  if (!t.enabled) return 'Tor 已停用(.onion 網址會被擋下,避免 DNS 洩漏)';
  switch (torState.status) {
    case 'ready': return `Tor 已連線(SOCKS5 ${torState.socks.host}:${torState.socks.port})`;
    case 'starting': return 'Tor 啟動中…';
    case 'bootstrapping': return `Tor 連線中 ${torState.percent}%…`;
    case 'error': return 'Tor 無法使用:' + torState.message;
    default: return 'Tor 尚未啟動(第一次開 .onion 網址時自動啟動)';
  }
}

function pushTorStatus() {
  if (uiAlive()) win.webContents.send('tor:status', { ...torState, text: torStatusText() });
}

function setTorState(patch) {
  torState = { ...torState, ...patch };
  pushTorStatus();
}

/** 依目前設定把 PAC 代理套到 session;.onion 永遠指向 SOCKS,就算 Tor 還沒起來也不會直連洩漏 */
function applyTorProxy() {
  const t = settings.browsing.tor;
  const socks = torState.socks || torConfiguredSocks();
  const config = t.enabled
    ? { pacScript: Tor.pacDataUrl(socks.host, socks.port, t.allTraffic) }
    : { mode: 'direct' };
  // 無痕 session 也必須套同一份 PAC,否則無痕分頁開 .onion 會直連、DNS 洩漏
  return Promise.all(browsingSessions()
    .filter((ses) => ses && typeof ses.setProxy === 'function')
    .map((ses) => Promise.resolve(ses.setProxy(config)).catch(() => {})));
}

/** 還沒實際連上前,PAC 先指向的位址(依模式推測) */
function torConfiguredSocks() {
  const t = settings.browsing.tor;
  if (t.mode === 'custom') return Tor.parseSocks(t.socks) || { host: '127.0.0.1', port: 9050 };
  if (t.mode === 'system') return { host: '127.0.0.1', port: Tor.SYSTEM_SOCKS_PORTS[0] };
  return { host: '127.0.0.1', port: Tor.BUILTIN_SOCKS_PORT };
}

function probeSocks(host, port, timeoutMs) {
  return new Promise((resolve) => {
    let done = false;
    const sock = net.connect({ host, port });
    const finish = (ok) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch (_) { /* ignore */ }
      resolve(ok);
    };
    sock.setTimeout(timeoutMs || 1500);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
  });
}

function builtinTorPath() {
  const candidates = [];
  if (process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'tor', 'tor.exe'));
  candidates.push(path.join(__dirname, 'tor', 'tor.exe'));
  candidates.push(path.join(__dirname, 'tor', 'tor'));
  return candidates.find((p) => {
    try { return fs.existsSync(p); } catch (_) { return false; }
  }) || null;
}

function startBuiltinTor() {
  const exe = builtinTorPath();
  if (!exe) {
    return Promise.reject(new Error('找不到隨附的 tor.exe(請確認 tor 資料夾完整,或在設定改用系統 Tor)'));
  }
  const dataDir = path.join(USER_DATA, 'tor-data');
  fs.mkdirSync(dataDir, { recursive: true });
  setTorState({ status: 'starting', percent: 0, message: '' });
  return new Promise((resolve, reject) => {
    const child = spawn(exe, [
      '--SocksPort', `127.0.0.1:${Tor.BUILTIN_SOCKS_PORT}`,
      '--DataDirectory', dataDir,
      '--ClientOnly', '1',
      '--Log', 'notice stdout',
      '--GeoIPFile', '',
      '--GeoIPv6File', '',
    ], { windowsHide: true });
    torChild = child;
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        // 逾時就把 tor 一起停掉:留著它會佔住 SOCKS 埠與資料夾鎖,
        // 下一次啟動會再開一隻 tor 來搶埠而失敗
        try { child.kill(); } catch (_) { /* ignore */ }
        if (torChild === child) torChild = null;
        reject(new Error('Tor 連線逾時(90 秒),請檢查網路或改用系統 Tor'));
      }
    }, 90000);
    const onData = (buf) => {
      for (const line of String(buf).split(/\r?\n/)) {
        const pct = Tor.parseBootstrap(line);
        if (pct != null && torChild === child) {
          setTorState({ status: pct >= 100 ? 'ready' : 'bootstrapping', percent: pct });
          if (pct >= 100 && !settled) {
            settled = true;
            clearTimeout(timer);
            resolve({ host: '127.0.0.1', port: Tor.BUILTIN_SOCKS_PORT });
          }
        }
      }
    };
    if (child.stdout) child.stdout.on('data', onData);
    if (child.stderr) child.stderr.on('data', onData);
    child.once('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    child.once('exit', (code) => {
      if (torChild === child) torChild = null;
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`tor 程序結束(代碼 ${code})`));
      } else if (torState.status === 'ready') {
        setTorState({ status: 'error', message: 'tor 程序已結束' });
        torReadyPromise = null;
      }
    });
  });
}

/** 確保 Tor 可用(需要時才啟動),回傳 SOCKS 位址 */
function ensureTor() {
  const t = settings.browsing.tor;
  if (!t.enabled) return Promise.reject(new Error('Tor 已在設定中停用'));
  if (torState.status === 'ready' && torState.socks) return Promise.resolve(torState.socks);
  if (torReadyPromise) return torReadyPromise;
  const gen = torGen;
  torReadyPromise = (async () => {
    let socks;
    if (t.mode === 'builtin') {
      socks = await startBuiltinTor();
    } else if (t.mode === 'system') {
      setTorState({ status: 'starting', percent: 0, message: '' });
      socks = null;
      for (const port of Tor.SYSTEM_SOCKS_PORTS) {
        if (await probeSocks('127.0.0.1', port)) {
          socks = { host: '127.0.0.1', port };
          break;
        }
      }
      if (!socks) throw new Error('找不到系統 Tor(127.0.0.1:9050 / 9150 都沒回應),請先開啟 Tor 或 Tor Browser');
    } else {
      setTorState({ status: 'starting', percent: 0, message: '' });
      socks = Tor.parseSocks(t.socks);
      if (!socks) throw new Error('SOCKS5 位址格式不正確(例如 127.0.0.1:9050)');
      if (!(await probeSocks(socks.host, socks.port))) {
        throw new Error(`連不到 SOCKS5 ${socks.host}:${socks.port}`);
      }
    }
    setTorState({ status: 'ready', percent: 100, socks, message: '' });
    await applyTorProxy();
    return socks;
  })().catch((err) => {
    if (gen === torGen) {
      torReadyPromise = null;
      setTorState({ status: 'error', message: String((err && err.message) || err) });
    }
    throw err;
  });
  return torReadyPromise;
}

function stopTor() {
  torGen += 1;
  if (torChild) {
    try { torChild.kill(); } catch (_) { /* ignore */ }
    torChild = null;
  }
  torReadyPromise = null;
  setTorState({ status: 'off', percent: 0, socks: null, message: '' });
  applyTorProxy();
}

/**
 * 載入網址的統一入口:.onion 網址先確保 Tor 就緒再載入;
 * Tor 停用時擋下 .onion,避免名稱查詢洩漏到本機 DNS。
 */
function loadTabUrl(tab, url) {
  if (!tab || !alive(tab.wc)) return;
  if (Tor.isOnionUrl(url)) {
    if (!settings.browsing.tor.enabled) {
      note('Tor 已停用,無法開啟 .onion 網址(可在「設定 → 瀏覽 → Tor」開啟)');
      return;
    }
    note('正在連接 Tor…');
    ensureTor()
      .then(() => {
        if (alive(tab.wc)) tab.wc.loadURL(url).catch(() => {});
        note('已透過 Tor 開啟 .onion 網址');
      })
      .catch((err) => note('Tor 連線失敗:' + String((err && err.message) || err)));
    return;
  }
  tab.wc.loadURL(url).catch(() => {});
}

/* ───────────────────────── 下載管理 / 開發者工具 / 頁面尋找 ───────────────────────── */
const FIND_BAR_H = 40;
let findOpen = false;
let downloads = [];        // { id, filename, url, savePath, state, received, total, startedAt, item }
let nextDownloadId = 1;
let consoleLogs = [];      // { at, level, message, source, tabId }
let networkLogs = [];      // { at, method, url, status, type, durationMs, error }
let blockedTrackers = 0;
const requestStartedAt = new Map();

const publicDownloads = () => downloads.map(({ item, ...rest }) => rest);
function pushDownloads() {
  if (uiAlive()) win.webContents.send('downloads:changed', publicDownloads());
}
function pushDevEvent(payload) {
  if (uiAlive()) win.webContents.send('dev:event', payload);
}

const hookedSessions = new WeakSet();
function setupSessionHooks() {
  setupSessionHooksFor(session.defaultSession, false);
  setupSessionHooksFor(incognitoSession(), true);
}

function setupSessionHooksFor(ses, incognito) {
  if (!ses || hookedSessions.has(ses)) return;
  hookedSessions.add(ses);

  // 下載:跳出另存新檔,同時記錄到下載管理面板(進度 / 完成 / 取消)
  tryCall(ses, 'on', 'will-download', (event, item) => {
    const entry = {
      id: nextDownloadId++,
      filename: item.getFilename(),
      url: item.getURL(),
      savePath: '',
      state: 'progressing',
      received: 0,
      total: item.getTotalBytes ? item.getTotalBytes() : 0,
      startedAt: Date.now(),
      item,
    };
    // 無痕下載照樣跳另存新檔,但不進下載清單(關閉無痕後不留檔名/網址)
    if (!incognito) {
      downloads.unshift(entry);
      downloads = downloads.slice(0, 100);
    }
    item.on('updated', (_e, state) => {
      entry.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      entry.received = item.getReceivedBytes();
      entry.total = item.getTotalBytes();
      pushDownloads();
    });
    item.once('done', (_e, state) => {
      entry.state = state; // completed | cancelled | interrupted
      entry.received = item.getReceivedBytes();
      entry.total = item.getTotalBytes();
      entry.savePath = item.getSavePath ? item.getSavePath() : entry.savePath;
      pushDownloads();
      if (state === 'completed') note(`下載完成:${entry.filename}`);
    });
    pushDownloads();
    (async () => {
      try { item.pause(); } catch (_) { /* ignore */ }
      const downloadsDir = tryCall(app, 'getPath', 'downloads') || USER_DATA;
      const res = await dialogCall('showSaveDialog', {
        title: '儲存檔案',
        defaultPath: path.join(downloadsDir, entry.filename),
      });
      if (res.canceled || !res.filePath) {
        entry.state = 'cancelled';
        try { item.cancel(); } catch (_) { /* ignore */ }
        pushDownloads();
        return;
      }
      entry.savePath = res.filePath;
      entry.filename = path.basename(res.filePath);
      try { item.setSavePath(res.filePath); } catch (_) { /* ignore */ }
      try { item.resume(); } catch (_) { /* ignore */ }
      pushDownloads();
    })().catch(() => {});
  });

  // 網路記錄 + 追蹤器攔截(同一個 onBeforeRequest 一起處理,避免互相覆蓋)
  const wr = ses.webRequest;
  if (wr && typeof wr.onBeforeRequest === 'function') {
    wr.onBeforeRequest((details, callback) => {
      requestStartedAt.set(details.id, Date.now());
      if (settings.browsing.blockTrackers && DevTools.isTrackerUrl(details.url)
        && !UserAgent.isGoogleSignInUrl(details.url)) {
        blockedTrackers += 1;
        requestStartedAt.delete(details.id);
        callback({ cancel: true });
        return;
      }
      callback({});
    });
    const finish = (details, error) => {
      if (incognito) { requestStartedAt.delete(details.id); return; } // 無痕請求不進網路記錄
      const started = requestStartedAt.get(details.id);
      requestStartedAt.delete(details.id);
      networkLogs.unshift({
        at: Date.now(),
        method: details.method || 'GET',
        url: String(details.url || '').slice(0, 500),
        status: details.statusCode || 0,
        type: details.resourceType || '',
        durationMs: started ? Date.now() - started : null,
        error: error || '',
      });
      networkLogs = networkLogs.slice(0, 200);
      if (panelOpen && panelMode === 'dev') pushDevEvent({ type: 'network' });
    };
    if (typeof wr.onCompleted === 'function') wr.onCompleted((details) => finish(details, ''));
    if (typeof wr.onErrorOccurred === 'function') {
      wr.onErrorOccurred((details) => finish(details, details.error || 'error'));
    }
  }
}

/** 頁面尋找:開關尋找列(會把網頁區域往下推,不會被原生檢視蓋住) */
function setFindOpen(open) {
  if (findOpen === !!open) {
    if (open && uiAlive()) win.webContents.send('focus-find');
    return;
  }
  findOpen = !!open;
  if (!findOpen) {
    const t = activeTab();
    if (t && alive(t.wc) && t.wc.stopFindInPage) tryCall(t.wc, 'stopFindInPage', 'clearSelection');
  }
  relayout();
  if (findOpen && uiAlive()) win.webContents.send('focus-find');
}

function findInActiveTab(text, forward, findNext) {
  const t = activeTab();
  if (!t || !alive(t.wc) || !t.wc.findInPage) return;
  const query = String(text || '').slice(0, 500);
  if (!query) {
    tryCall(t.wc, 'stopFindInPage', 'clearSelection');
    if (uiAlive()) win.webContents.send('find:result', { matches: 0, active: 0 });
    return;
  }
  t.wc.findInPage(query, { forward: forward !== false, findNext: !!findNext });
}

/** 開發者工具:對目前分頁執行 JS,結果整理成可顯示的字串 */
async function devEval(code) {
  const t = activeTab();
  if (!t || !alive(t.wc)) return { error: '沒有使用中的分頁' };
  const wrapped = `(async () => {
    try {
      const value = await (async () => (${String(code || '')}))();
      if (value === undefined) return { ok: true, text: 'undefined' };
      if (typeof value === 'string') return { ok: true, text: value };
      try { return { ok: true, text: JSON.stringify(value, null, 2) }; }
      catch (_) { return { ok: true, text: String(value) }; }
    } catch (err) {
      return { ok: false, text: String((err && err.stack) || err) };
    }
  })()`;
  try {
    const result = await t.wc.executeJavaScript(wrapped, false);
    return { result: String((result && result.text) || '').slice(0, 20000), ok: !result || result.ok !== false };
  } catch (err) {
    // 直接把程式碼當表達式失敗時(例如多行敘述),再當一般程式碼跑一次
    try {
      const value = await t.wc.executeJavaScript(`(async () => { ${String(code || '')} })()`, false);
      return { result: value === undefined ? 'undefined' : String(value).slice(0, 20000), ok: true };
    } catch (err2) {
      return { result: String((err2 && err2.message) || err2), ok: false };
    }
  }
}

async function devScreenshot() {
  const t = activeTab();
  if (!t || !alive(t.wc)) return { error: '沒有使用中的分頁' };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const res = await dialogCall('showSaveDialog', {
    title: '儲存截圖',
    defaultPath: path.join(tryCall(app, 'getPath', 'downloads') || USER_DATA, `solov-screenshot-${stamp}.png`),
    filters: [{ name: 'PNG 圖片', extensions: ['png'] }],
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  const image = await t.wc.capturePage();
  fs.writeFileSync(res.filePath, image.toPNG());
  return { saved: res.filePath };
}

async function devPdf() {
  const t = activeTab();
  if (!t || !alive(t.wc)) return { error: '沒有使用中的分頁' };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const res = await dialogCall('showSaveDialog', {
    title: '儲存 PDF',
    defaultPath: path.join(tryCall(app, 'getPath', 'downloads') || USER_DATA, `solov-page-${stamp}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  const data = await t.wc.printToPDF({ printBackground: true });
  fs.writeFileSync(res.filePath, data);
  return { saved: res.filePath };
}

/** 清除目前網站的資料(Cookie + localStorage 等),不影響其他網站 */
async function devClearSiteData() {
  const t = activeTab();
  if (!t || !alive(t.wc)) return { error: '沒有使用中的分頁' };
  let origin;
  try {
    origin = new URL(t.wc.getURL()).origin;
  } catch (_) {
    return { error: '這個頁面沒有網站來源' };
  }
  if (!/^https?:/.test(origin)) return { error: '這個頁面沒有網站來源' };
  const r = await showBox({
    type: 'warning',
    buttons: ['清除本站資料', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: '清除本站資料',
    message: `要清除 ${origin} 的 Cookie 與網站資料嗎?`,
    detail: '這個網站會被登出,其他網站不受影響。',
  });
  if (r.response !== 0) return { canceled: true };
  const ses = (t.wc && t.wc.session) || session.defaultSession; // 無痕分頁清無痕 session,不要清到一般分頁
  await Promise.resolve(tryCall(ses, 'clearStorageData', { origin })).catch(() => {});
  const host = new URL(origin).hostname;
  if (ses.cookies && typeof ses.cookies.get === 'function') {
    const cookies = await ses.cookies.get({ domain: host }).catch(() => []);
    for (const c of cookies || []) {
      const url = `https://${String(c.domain || host).replace(/^\./, '')}${c.path || '/'}`;
      await ses.cookies.remove(url, c.name).catch(() => {});
    }
  }
  if (alive(t.wc)) t.wc.reload();
  return { cleared: origin };
}

/* ───────────────────────── 側邊面板(擴充功能 / 設定) ───────────────────────── */
const PANEL_MODES = ['scripts', 'settings', 'bookmarks', 'history', 'ai', 'downloads', 'dev'];
function setPanel(open, mode) {
  const m = PANEL_MODES.includes(mode) ? mode : panelMode;
  if (panelOpen === open && panelMode === m) return;
  panelOpen = open;
  panelMode = m;
  if (!open) stopRecording();
  relayout();
}

function togglePanel(mode) {
  setPanel(!(panelOpen && panelMode === mode), mode);
}

/** 設定頁錄製快速鍵時,主程序暫時不攔截任何按鍵;60 秒沒完成就自動結束,避免快速鍵永遠失效 */
function startRecording() {
  recordingKeys = true;
  clearTimeout(recordTimer);
  recordTimer = setTimeout(stopRecording, 60000);
  if (recordTimer.unref) recordTimer.unref();
}

function stopRecording() {
  recordingKeys = false;
  clearTimeout(recordTimer);
  recordTimer = null;
}

/* ───────────────────────── 版面 / 狀態推送 ───────────────────────── */
function relayout() {
  if (!alive(win)) return;
  ensureInvariants();

  const [W, H] = win.getContentSize();
  const fsTab = tabs.find((t) => t.fullscreen);

  if (fsTab) {
    // 網頁進入 HTML 全螢幕(例如影片):該分頁鋪滿整個視窗,其餘隱藏
    for (const t of tabs) {
      if (t === fsTab) {
        t.view.setBounds({ x: 0, y: 0, width: W, height: H });
        t.view.setVisible(true);
      } else {
        t.view.setVisible(false);
      }
    }
    lastTiles = [];
  } else {
    const displayed = displayedTabs();
    const lay = computeLayout({
      width: W,
      height: H,
      chromeH: uiMetrics().chromeH,
      panelW: panelOpen ? panelWidth() : 0,
      count: displayed.length,
      layout,
      metrics: tileMetrics(),
      gridColumns: settings.layout.gridColumns,
    });
    const visible = new Set();
    displayed.forEach((t, i) => {
      const r = lay.tiles[i].view;
      t.view.setBounds({ x: r.x, y: r.y, width: r.w, height: r.h });
      t.view.setVisible(true);
      visible.add(t.id);
    });
    for (const t of tabs) if (!visible.has(t.id)) t.view.setVisible(false);

    lastTiles = lay.split
      ? lay.tiles.map((tile, i) => ({
        id: displayed[i].id,
        x: tile.outer.x,
        y: tile.outer.y,
        w: tile.outer.w,
        h: tile.outer.h,
      }))
      : [];
  }

  applyScriptsToDisplayed();
  scheduleState(true);
}

function buildState() {
  return {
    tabs: tabs.map((t) => ({
      id: t.id,
      title: t.title,
      url: t.internal ? '' : t.url,
      favicon: t.favicon,
      loading: t.loading,
      shown: t.shown,
      internal: t.internal,
      canGoBack: t.canGoBack,
      canGoForward: t.canGoForward,
      audible: t.audible,
      muted: t.muted,
      refreshSec: t.refreshSec,
      incognito: !!t.incognito,
      bookmarkable: !!bookmarkTarget(t),
      bookmarked: !!bookmarkTarget(t) && isBookmarked(t.url),
    })),
    activeId,
    layout,
    maximized,
    panelOpen,
    panelMode,
    tiles: lastTiles,
    displayedCount: displayedTabs().length,
    metrics: uiMetrics(),
  };
}

let stateTimer = null;
function scheduleState(immediate = false) {
  if (!uiAlive()) return;
  if (immediate) {
    clearTimeout(stateTimer);
    stateTimer = null;
    sendState();
  } else if (!stateTimer) {
    stateTimer = setTimeout(() => {
      stateTimer = null;
      sendState();
    }, 40);
  }
}

function sendState() {
  if (!uiAlive()) return;
  win.webContents.send('state', buildState());
  const act = getTab(activeId);
  win.setTitle(act && act.title ? `${act.title} - ${APP_TITLE}` : APP_TITLE);
  saveConfigSoon();
}

/* ───────────────────────── 動作與快速鍵 ───────────────────────── */
/** 每個動作(lib/keys.js 的 ACTIONS)的實際作用。快速鍵、介面按鈕、設定頁的「試試看」都走這裡。 */

/** 閱讀模式:擷取目前頁面主要內容,在新分頁開乾淨閱讀頁 */
async function openReaderMode() {
  const t = activeTab();
  if (!t || !alive(t.wc) || t.internal) { note('這個頁面不能用閱讀模式'); return; }
  try {
    const raw = await t.wc.executeJavaScript(Reader.EXTRACT_JS, true);
    const data = JSON.parse(raw);
    if (!data.parts || !data.parts.length) { note('這頁擷取不到文章內容'); return; }
    const html = Reader.readerHtml(data);
    const tab = createTab('about:blank', { afterId: t.id, incognito: t.incognito });
    tab.title = (data.title || '閱讀模式') + ' — 閱讀模式';
    await tab.wc.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  } catch (err) {
    note('閱讀模式失敗:' + String(err && err.message ? err.message : err));
  }
}

const ACTION_RUN = {
  'tab.new': () => createNewTab(),
  'tab.incognito': () => createTab(null, { incognito: true }),
  'nav.reader': () => openReaderMode(),
  'tab.reopen': () => reopenClosedTab(),
  'tab.close': () => { const t = activeTab(); if (t) closeTab(t.id); },
  'tab.closeOthers': () => { tabs.filter((t) => t.id !== activeId).forEach((t) => closeTab(t.id)); },
  'tab.duplicate': () => {
    const t = activeTab();
    if (t && !t.internal && t.url) createTab(t.url, { afterId: t.id, incognito: t.incognito });
  },
  'tab.next': () => cycleTab(1),
  'tab.prev': () => cycleTab(-1),
  'tab.last': () => gotoTabNumber(9),
  'tab.toggleShown': () => { const t = activeTab(); if (t) toggleShown(t.id); },
  'tab.mute': () => { const t = activeTab(); if (t) toggleMute(t.id); },

  'nav.address': () => focusAddress(),
  'nav.reload': () => { const t = activeTab(); if (t && alive(t.wc)) t.wc.reload(); },
  'nav.reloadHard': () => { const t = activeTab(); if (t && alive(t.wc)) t.wc.reloadIgnoringCache(); },
  'nav.stop': () => { const t = activeTab(); if (t && alive(t.wc)) t.wc.stop(); },
  'nav.back': () => { const t = activeTab(); if (t) navGo(t.wc, 'back'); },
  'nav.forward': () => { const t = activeTab(); if (t) navGo(t.wc, 'forward'); },
  'nav.home': () => goHome(),
  'zoom.in': () => zoomActive(ZOOM_STEP),
  'zoom.out': () => zoomActive(-ZOOM_STEP),
  'zoom.reset': () => zoomActive(0),
  devtools: () => toggleDevTools(activeTab()),

  'layout.cycle': () => setLayout(LAYOUTS[(LAYOUTS.indexOf(layout) + 1) % LAYOUTS.length]),
  'layout.single': () => setLayout('single'),
  'layout.grid': () => setLayout('grid'),
  'layout.cols': () => setLayout('cols'),
  'layout.rows': () => setLayout('rows'),
  'view.maximize': () => toggleMaximize(),
  'view.showAll': () => showAllTabs(),
  'view.header': () => commitSettings({ layout: { showHead: !settings.layout.showHead } }),
  'view.tabstrip': () => commitSettings({ layout: { showTabStrip: !settings.layout.showTabStrip } }),

  'bookmark.toggle': () => toggleBookmark(activeTab()),
  'panel.bookmarks': () => togglePanel('bookmarks'),
  'panel.history': () => togglePanel('history'),
  'panel.scripts': () => togglePanel('scripts'),
  'panel.settings': () => togglePanel('settings'),
  'panel.ai': () => togglePanel('ai'),
  'panel.downloads': () => togglePanel('downloads'),
  'panel.dev': () => togglePanel('dev'),
  'nav.find': () => setFindOpen(true),
  'window.fullscreen': () => { if (alive(win)) win.setFullScreen(!win.isFullScreen()); },
  'window.alwaysOnTop': () => commitSettings({ window: { alwaysOnTop: !settings.window.alwaysOnTop } }),
};
for (let n = 1; n <= 8; n++) ACTION_RUN[`tab.goto${n}`] = () => gotoTabNumber(n);

function runAction(id) {
  const fn = ACTION_RUN[id];
  if (typeof fn !== 'function') return false;
  try {
    fn();
  } catch (err) {
    console.error(`[action ${id}]`, err);
  }
  return true;
}

/** 按鍵 → 快速鍵字串 → 動作。沒有綁定的按鍵原封不動交給網頁 / 介面。 */
function handleShortcut(event, input) {
  if (!input || input.type !== 'keyDown' || recordingKeys) return;
  const accel = Keys.accelFromInput(input);
  if (!accel) return;
  const id = keymap.map.get(accel);
  if (!id || typeof ACTION_RUN[id] !== 'function') return;
  event.preventDefault();
  runAction(id);
}

function setupMenu() {
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' },
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
}

function showTabMenu(id) {
  const tab = getTab(id);
  if (!tab) return;
  const index = tabs.indexOf(tab);
  const split = layout !== 'single';
  const tpl = [];

  if (split) {
    tpl.push({
      label: tab.shown ? '從畫面隱藏這個分頁' : '顯示在畫面上',
      enabled: !tab.shown || shownCount() > 1,
      click: () => toggleShown(id),
    });
    tpl.push({
      label: '只顯示這個分頁',
      enabled: shownCount() > 1 || !tab.shown,
      click: () => {
        tabs.forEach((t) => { t.shown = t === tab; });
        activeId = id;
        relayout();
      },
    });
    tpl.push({
      label: '顯示所有分頁',
      enabled: shownCount() < tabs.length,
      click: () => showAllTabs(),
    });
    tpl.push({
      label: maximized ? '還原並排顯示' : '放大這個分頁',
      enabled: maximized || shownCount() + (tab.shown ? 0 : 1) >= 2,
      click: () => {
        if (maximized) {
          toggleMaximize(false);
        } else {
          setActive(id);
          toggleMaximize(true);
        }
      },
    });
    tpl.push({ type: 'separator' });
  }
  tpl.push(
    { label: tab.muted ? '取消靜音' : '靜音這個分頁', click: () => toggleMute(id) },
    { label: '只播放這個分頁的聲音', enabled: tabs.length > 1, click: () => soloAudio(id) },
    { label: '取消所有分頁的靜音', enabled: tabs.some((t) => t.muted), click: () => unmuteAll() },
    {
      label: '自動重新整理',
      enabled: !tab.internal,
      submenu: [
        { label: '關閉', type: 'radio', checked: !tab.refreshSec, click: () => setAutoRefresh(id, 0) },
        ...settings.browsing.refreshChoices.map((sec) => ({
          label: `每 ${refreshText(sec)}`,
          type: 'radio',
          checked: tab.refreshSec === sec,
          click: () => setAutoRefresh(id, sec),
        })),
      ],
    },
    { type: 'separator' },
    { label: '重新整理', click: () => alive(tab.wc) && tab.wc.reload() },
    {
      label: '複製分頁',
      enabled: !tab.internal && !!tab.url,
      click: () => createTab(tab.url, { afterId: id, incognito: tab.incognito }),
    },
    {
      label: '複製網址',
      enabled: !tab.internal && !!tab.url,
      click: () => copyText(tab.url),
    },
    {
      label: bookmarkTarget(tab) && isBookmarked(tab.url) ? '移除書籤' : '加入書籤',
      enabled: !!bookmarkTarget(tab),
      click: () => toggleBookmark(tab),
    },
    { type: 'separator' },
    { label: '關閉分頁', click: () => closeTab(id) },
    {
      label: '關閉其他分頁',
      enabled: tabs.length > 1,
      click: () => tabs.filter((t) => t.id !== id).forEach((t) => closeTab(t.id)),
    },
    {
      label: '關閉右側分頁',
      enabled: index < tabs.length - 1,
      click: () => tabs.slice(index + 1).forEach((t) => closeTab(t.id)),
    },
  );
  Menu.buildFromTemplate(tpl).popup({ window: win });
}

function showPageContextMenu(tab, params) {
  const wc = tab.wc;
  const flags = params.editFlags || {};
  const tpl = [];

  if (params.linkURL) {
    tpl.push(
      { label: '在新分頁開啟連結', click: () => createTab(params.linkURL, { afterId: tab.id, incognito: tab.incognito }) },
      { label: '複製連結網址', click: () => copyText(params.linkURL) },
      {
        label: '將連結加入書籤',
        enabled: !!Library.bookmarkUrl(params.linkURL) && !Library.findBookmark(bookmarks, params.linkURL),
        click: () => addBookmarkUrl(params.linkURL, params.linkText),
      },
      { type: 'separator' },
    );
  }
  if (params.mediaType === 'image' && params.srcURL) {
    tpl.push(
      { label: '在新分頁開啟圖片', click: () => createTab(params.srcURL, { afterId: tab.id, incognito: tab.incognito }) },
      { label: '另存圖片…', click: () => wc.downloadURL(params.srcURL) },
      { label: '複製圖片網址', click: () => copyText(params.srcURL) },
      { type: 'separator' },
    );
  }
  if (params.isEditable) {
    tpl.push(
      { label: '復原', enabled: !!flags.canUndo, click: () => wc.undo() },
      { label: '重做', enabled: !!flags.canRedo, click: () => wc.redo() },
      { type: 'separator' },
      { label: '剪下', enabled: !!flags.canCut, click: () => wc.cut() },
      { label: '複製', enabled: !!flags.canCopy, click: () => wc.copy() },
      { label: '貼上', enabled: !!flags.canPaste, click: () => wc.paste() },
      { label: '全選', enabled: !!flags.canSelectAll, click: () => wc.selectAll() },
      { type: 'separator' },
    );
  } else if (params.selectionText) {
    const text = params.selectionText.trim();
    const short = text.length > 18 ? `${text.slice(0, 18)}…` : text;
    tpl.push(
      { label: '複製', click: () => wc.copy() },
      {
        label: `搜尋「${short}」`,
        click: () => createTab(buildSearchUrl(Settings.searchTemplate(settings), text), { afterId: tab.id, incognito: tab.incognito }),
      },
      { type: 'separator' },
    );
  }
  tpl.push(
    { label: '返回', enabled: navCan(wc, 'back'), click: () => navGo(wc, 'back') },
    { label: '前進', enabled: navCan(wc, 'forward'), click: () => navGo(wc, 'forward') },
    { label: '重新整理', click: () => wc.reload() },
    {
      label: bookmarkTarget(tab) && isBookmarked(tab.url) ? '移除此頁書籤' : '將此頁加入書籤',
      enabled: !!bookmarkTarget(tab),
      click: () => toggleBookmark(tab),
    },
    { type: 'separator' },
    { label: '檢查元素', click: () => wc.inspectElement(params.x, params.y) },
  );
  Menu.buildFromTemplate(tpl).popup({ window: win });
}

/* ───────────────────────── 分頁事件綁定 ───────────────────────── */
function wireTab(tab) {
  const wc = tab.wc;

  // window.open / target=_blank / Ctrl+點擊 → 一律開成本瀏覽器的新分頁
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (/^(https?|file):/i.test(url)) {
      createTab(url, { activate: disposition !== 'background-tab', afterId: tab.id, incognito: tab.incognito });
    } else if (/^(mailto|tel):/i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  // 點到 .onion 連結時,先確保 Tor 就緒再前往(停用 Tor 時擋下,避免 DNS 洩漏)
  wc.on('will-navigate', (event, url) => {
    if (!Tor.isOnionUrl(url)) return;
    if (settings.browsing.tor.enabled && torState.status === 'ready') return;
    event.preventDefault();
    loadTabUrl(tab, url);
  });

  // 伺服器重新導向(302 等)不會觸發 will-navigate:導向 .onion 時同樣先確保
  // Tor 就緒;Tor 停用時擋下,避免 .onion 名稱查詢洩漏給本機 DNS
  wc.on('will-redirect', (event, url) => {
    if (!Tor.isOnionUrl(url)) return;
    if (settings.browsing.tor.enabled && torState.status === 'ready') return;
    event.preventDefault();
    loadTabUrl(tab, url);
  });

  // 開發者工具:收集這個分頁的 console 輸出
  wc.on('console-message', (event, level, message, line, sourceId) => {
    const isObj = event && typeof event === 'object' && 'message' in event;
    consoleLogs.unshift({
      at: Date.now(),
      level: isObj ? event.level : level,
      message: String((isObj ? event.message : message) || '').slice(0, 2000),
      source: String((isObj ? event.sourceId : sourceId) || ''),
      line: isObj ? event.lineNumber : line,
      tabId: tab.id,
    });
    consoleLogs = consoleLogs.slice(0, 300);
    if (panelOpen && panelMode === 'dev') pushDevEvent({ type: 'console' });
  });
  wc.on('found-in-page', (_e, result) => {
    if (uiAlive() && tab.id === activeId) {
      win.webContents.send('find:result', {
        matches: result.matches || 0,
        active: result.activeMatchOrdinal || 0,
      });
    }
  });

  wc.on('page-title-updated', (_e, title) => {
    tab.title = title;
    if (settings.browsing.historyEnabled && Library.setHistoryTitle(history, wc.getURL(), title)) {
      saveHistorySoon();
      notifyLibrary('history');
    }
    scheduleState();
  });
  wc.on('page-favicon-updated', (_e, favicons) => {
    tab.favicon = (favicons && favicons[0]) || '';
    scheduleState();
  });
  wc.on('audio-state-changed', () => {
    if (readAudio(tab)) scheduleState();
  });
  wc.on('did-start-loading', () => {
    tab.loading = true;
    scheduleState();
  });
  wc.on('did-stop-loading', () => {
    syncMeta(tab);
    scheduleState();
  });
  // 導覽一開始就依目的地切換 UA:進 Google 登入頁用 Electron 原生 UA,離開就換回一般 Chrome UA。
  // 伺服器轉址進出登入頁時 did-redirect-navigation 也會觸發,第一個請求就用對 UA。
  wc.on('did-start-navigation', (_e, url, isInPlace, isMainFrame) => {
    if (isMainFrame === false || isInPlace) return;
    syncTabUserAgent(tab, url);
  });
  wc.on('did-redirect-navigation', (_e, url, isInPlace, isMainFrame) => {
    if (isMainFrame === false || isInPlace) return;
    syncTabUserAgent(tab, url);
  });
  wc.on('did-navigate', (_e, url) => {
    syncTabUserAgent(tab, url);
    // 之前被 Google 拒絕時留下的 Cookie 可能讓登入一直重演拒絕;第一次落到拒絕頁時清掉登入網域的
    // Cookie 再重新載入登入頁(每個分頁只做一次,避免無限迴圈)
    if (UserAgent.isGoogleRejectedUrl(url) && !tab.googleRejectedCleared && !settings.browsing.userAgent) {
      tab.googleRejectedCleared = true;
      clearGoogleAuthCookies(wc.session).then(() => {
        if (alive(wc)) wc.loadURL('https://accounts.google.com/').catch(() => {});
      }).catch(() => {});
    }
    tab.domReady = false;
    tab.favicon = '';
    syncMeta(tab);
    syncDefaultZoom(tab);
    recordHistory(tab);
    scheduleState();
  });
  wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => {
    if (isMainFrame === false) return;
    syncMeta(tab);
    recordHistory(tab);
    scheduleState();
  });
  wc.on('did-fail-load', (_e, code, _desc, _url, isMainFrame) => {
    if (isMainFrame === false || code === -3) return; // -3 = 使用者自己中止載入
    syncMeta(tab);
    scheduleState();
  });
  wc.on('dom-ready', () => {
    tab.domReady = true;
    tab.applied = new Map(); // 新的文件:之前的套用紀錄作廢
    syncMeta(tab);
    if (isDisplayed(tab)) applyScripts(tab);
    scheduleState();
  });
  wc.on('render-process-gone', () => {
    tab.domReady = false;
    tab.loading = false;
    scheduleState();
  });

  // 點到哪個分頁,哪個就成為使用中的分頁
  wc.on('focus', () => activateByPage(tab));

  wc.on('before-input-event', handleShortcut);
  wc.on('context-menu', (_e, params) => showPageContextMenu(tab, params));

  // 網頁要求 HTML 全螢幕(例如 YouTube 全螢幕)
  wc.on('enter-html-full-screen', () => {
    tab.fullscreen = true;
    relayout();
  });
  wc.on('leave-html-full-screen', () => {
    tab.fullscreen = false;
    relayout();
  });

  // 頁面的 beforeunload 會擋住導覽;沒有處理的話使用者會無法離開該頁
  wc.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(alive(win) ? win : undefined, {
      type: 'question',
      buttons: ['離開', '留在這一頁'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: '要離開這個頁面嗎?',
      message: '這個網站可能不會儲存你所做的變更。',
    });
    if (choice === 0) event.preventDefault();
  });
}

/* ───────────────────────── 視窗 ───────────────────────── */
function createWindow() {
  const saved = config.window || {};
  win = new BrowserWindow({
    width: clamp(Number(saved.width) || 1440, 760, 10000),
    height: clamp(Number(saved.height) || 880, 520, 10000),
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: APP_TITLE,
    backgroundColor: Theme.windowBackground(settings.appearance, !!nativeTheme.shouldUseDarkColors),
    icon: ICON_FILE,
    autoHideMenuBar: true,
    alwaysOnTop: !!settings.window.alwaysOnTop,
    webPreferences: {
      preload: PRELOAD_UI,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  if (saved.maximized) win.maximize();
  applyWindowFlags();

  const ui = win.webContents;
  try {
    // 介面層不可縮放(Ctrl+滾輪),否則方塊外框會和網頁對不齊
    Promise.resolve(ui.setVisualZoomLevelLimits(1, 1)).catch(() => {});
  } catch (_) { /* ignore */ }
  ui.setWindowOpenHandler(() => ({ action: 'deny' }));
  ui.on('will-navigate', (e) => e.preventDefault()); // 把檔案拖進工具列時,不要讓 UI 頁面被導走
  ui.on('before-input-event', handleShortcut);
  win.on('page-title-updated', (e) => e.preventDefault());
  win.on('blur', stopRecording);

  win.once('ready-to-show', () => win.show());
  setTimeout(() => { if (alive(win) && !win.isVisible()) win.show(); }, 2500);

  let resizeTimer = null;
  const later = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(relayout, 60);
  };
  win.on('resize', relayout);
  win.on('maximize', later);
  win.on('unmaximize', later);
  win.on('enter-full-screen', later);
  win.on('leave-full-screen', later);
  win.on('restore', later);

  win.on('close', () => {
    saveConfig();
    flushSettings();
    flushLibrary();
  });
  win.on('closed', () => {
    for (const t of tabs) {
      if (alive(t.wc)) {
        try {
          t.wc.close();
        } catch (_) { /* ignore */ }
      }
    }
    clearInterval(audioTimer);
    for (const t of tabs) clearInterval(t.refreshTimer);
    tabs = [];
    win = null;
  });

  win.loadFile(INDEX_FILE);
  if (process.env.SOLOV_DEBUG) ui.openDevTools({ mode: 'detach' });
}

function restoreSession(extraUrl) {
  const mode = settings.browsing.startup;
  if (mode === 'restore') {
    const saved = Array.isArray(config.tabs) ? config.tabs.slice(0, MAX_RESTORE_TABS) : [];
    for (const s of saved) {
      const url = s && typeof s.url === 'string' ? s.url : '';
      if (url && !/^(https?|file):/i.test(url)) continue;
      const tab = url
        ? createTab(url, { activate: false, shown: !s || s.shown !== false, focus: false })
        : createNewTab({ activate: false, shown: !s || s.shown !== false, focus: false });
      if (s && settings.browsing.refreshChoices.includes(s.refresh)) setAutoRefresh(tab.id, s.refresh);
    }
    if (tabs.length) {
      const idx = clamp(Number.isInteger(config.active) ? config.active : 0, 0, tabs.length - 1);
      setActive(tabs[idx].id, { force: true });
    }
  } else if (mode === 'home' && settings.browsing.homepage) {
    createTab(settings.browsing.homepage);
  } else {
    createNewTab();
  }
  if (extraUrl) createTab(extraUrl);
  else if (!tabs.length) createNewTab();
}

/* ───────────────────────── 匯出 / 匯入 / 清除資料 ───────────────────────── */
const SETTINGS_FILTER = [{ name: '索洛夫瀏覽器設定 (JSON)', extensions: ['json'] }, { name: '所有檔案', extensions: ['*'] }];

function documentsDir() {
  return tryCall(app, 'getPath', 'documents') || USER_DATA;
}

async function exportSettings(withScripts) {
  const res = await dialogCall('showSaveDialog', {
    title: '匯出設定',
    defaultPath: path.join(documentsDir(), 'solov-settings.json'),
    filters: SETTINGS_FILTER,
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  const data = {
    app: 'solov-browser',
    format: 1,
    version: appVersion(),
    exportedAt: new Date().toISOString(),
    settings: heldCss !== null ? Object.assign({}, settings, { customCss: heldCss }) : settings,
  };
  if (withScripts) data.scripts = scripts.map((s) => ({ name: s.name, code: s.code, match: s.match }));
  fs.writeFileSync(res.filePath, JSON.stringify(data, null, 2), 'utf8');
  return { ok: true, file: res.filePath, scripts: withScripts ? scripts.length : 0 };
}

async function importSettings() {
  const res = await dialogCall('showOpenDialog', {
    title: '匯入設定',
    properties: ['openFile'],
    filters: SETTINGS_FILTER,
  });
  if (res.canceled || !res.filePaths || !res.filePaths.length) return { canceled: true };

  const file = res.filePaths[0];
  if (fs.statSync(file).size > 4 * 1024 * 1024) throw new Error('檔案太大,看起來不是設定檔。');
  let obj;
  try {
    obj = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (_) {
    throw new Error('這不是有效的 JSON 檔案。');
  }
  const raw = obj && typeof obj.settings === 'object' && obj.settings ? obj.settings : obj;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || !Settings.SECTIONS.some((k) => Object.prototype.hasOwnProperty.call(raw, k))) {
    throw new Error('檔案裡找不到任何可以匯入的設定。');
  }

  const next = Settings.sanitize(Settings.migrate(raw));
  const current = heldCss !== null ? heldCss : settings.customCss;
  if (next.customCss.trim() && next.customCss !== current) {
    // 自訂 CSS 能改變(甚至藏起)整個介面:來路不明的檔案要讓使用者決定
    const r = await showBox({
      type: 'warning',
      buttons: ['匯入(含自訂 CSS)', '匯入,但不要自訂 CSS', '取消'],
      defaultId: 1,
      cancelId: 2,
      noLink: true,
      title: '匯入設定',
      message: '這個檔案含有自訂 CSS',
      detail: '自訂 CSS 會改變介面的外觀,也可能把按鈕藏起來或讓介面難以操作。只匯入你信任的檔案。',
    });
    if (r.response === 2) return { canceled: true };
    if (r.response === 1) next.customCss = current;
  }
  commitSettings(next, { replace: true });

  let imported = 0;
  if (obj && Array.isArray(obj.scripts)) {
    for (const s of obj.scripts.slice(0, 50)) {
      if (!s || typeof s !== 'object' || typeof s.code !== 'string' || s.code.length > 1000000) continue;
      scripts.push(hydrateScript({ name: s.name, code: s.code, match: s.match, enabled: false })); // 一律先停用
      imported += 1;
    }
    if (imported) {
      persistScripts();
      sendScripts(true);
    }
  }
  return { ok: true, scripts: imported, payload: settingsPayload(false) };
}

function resetSettings(section) {
  if (section == null) return commitSettings({}, { replace: true });
  if (!Settings.SECTIONS.includes(section)) throw new Error('unknown section');
  const def = Settings.defaults();
  return commitSettings(Object.assign({}, settings, { [section]: def[section] }), { replace: true });
}

async function clearBrowsingData(kinds) {
  const want = new Set(Array.isArray(kinds) ? kinds : []);
  const parts = [];
  if (want.has('cache')) parts.push('快取');
  if (want.has('cookies')) parts.push('Cookie(網站登入狀態)');
  if (want.has('storage')) parts.push('網站儲存資料');
  if (want.has('permissions')) parts.push('已記住的網站權限');
  if (want.has('history')) parts.push('瀏覽歷史');
  if (!parts.length) return { cleared: [] };

  const r = await showBox({
    type: 'warning',
    buttons: ['清除', '取消'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    title: '清除瀏覽資料',
    message: `要清除:${parts.join('、')}?`,
    detail: want.has('cookies') || want.has('storage') ? '所有網站會被登出,這個動作無法復原。' : '',
  });
  if (r.response !== 0) return { canceled: true };

  const ses = session.defaultSession;
  if (want.has('cache')) await Promise.resolve(tryCall(ses, 'clearCache'));
  if (want.has('cookies')) {
    await Promise.resolve(tryCall(ses, 'clearStorageData', { storages: ['cookies'] }));
    tryCall(ses, 'clearAuthCache');
  }
  if (want.has('storage')) {
    await Promise.resolve(tryCall(ses, 'clearStorageData', {
      storages: ['localstorage', 'indexdb', 'websql', 'filesystem', 'serviceworkers', 'cachestorage', 'shadercache'],
    }));
  }
  if (want.has('permissions')) permissionMemory.clear();
  if (want.has('history')) {
    history.length = 0;
    for (const t of tabs) t.histKey = '';
    saveHistory();
    notifyLibrary('history');
  }
  return { cleared: parts };
}

/** 讓使用者挑一張圖當新分頁背景:複製進資料夾,之後原檔搬走也不會壞掉 */
async function pickBackgroundImage() {
  const res = await dialogCall('showOpenDialog', {
    title: '選擇背景圖片',
    properties: ['openFile'],
    filters: [{ name: '圖片', extensions: IMAGE_EXTS.map((e) => e.slice(1)) }, { name: '所有檔案', extensions: ['*'] }],
  });
  if (res.canceled || !res.filePaths || !res.filePaths.length) return { canceled: true };

  const src = res.filePaths[0];
  const ext = path.extname(src).toLowerCase();
  if (!IMAGE_EXTS.includes(ext)) throw new Error('不支援這種圖片格式。');
  if (fs.statSync(src).size > 40 * 1024 * 1024) throw new Error('圖片太大了(上限 40 MB)。');

  const dir = path.join(USER_DATA, 'backgrounds');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('newtab-bg-')) {
      try {
        fs.unlinkSync(path.join(dir, f));
      } catch (_) { /* ignore */ }
    }
  }
  const dest = path.join(dir, `newtab-bg-${Date.now()}${ext}`);
  fs.copyFileSync(src, dest);
  return { url: pathToFileURL(dest).href };
}

/** 讓使用者挑一個影片當自訂主題的背景:同樣複製進資料夾(影片較大,用非同步複製) */
async function pickBackgroundVideo() {
  const res = await dialogCall('showOpenDialog', {
    title: '選擇背景影片',
    properties: ['openFile'],
    filters: [{ name: '影片', extensions: VIDEO_EXTS.map((e) => e.slice(1)) }, { name: '所有檔案', extensions: ['*'] }],
  });
  if (res.canceled || !res.filePaths || !res.filePaths.length) return { canceled: true };

  const src = res.filePaths[0];
  const ext = path.extname(src).toLowerCase();
  if (!VIDEO_EXTS.includes(ext)) throw new Error('不支援這種影片格式(支援 mp4、m4v、webm、ogv)。');
  if (fs.statSync(src).size > 500 * 1024 * 1024) throw new Error('影片太大了(上限 500 MB)。');

  const dir = path.join(USER_DATA, 'backgrounds');
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, `newtab-vid-${Date.now()}${ext}`);
  await fs.promises.copyFile(src, dest);
  // 複製成功之後才刪舊的,中途失敗時原本的影片還在
  for (const f of fs.readdirSync(dir)) {
    if (f.startsWith('newtab-vid-') && path.join(dir, f) !== dest) {
      try {
        fs.unlinkSync(path.join(dir, f));
      } catch (_) { /* ignore */ }
    }
  }
  return { url: pathToFileURL(dest).href };
}

async function importScripts() {
  const options = {
    title: '匯入 JavaScript 腳本',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'JavaScript', extensions: ['js'] }, { name: '所有檔案', extensions: ['*'] }],
  };
  const res = await dialogCall('showOpenDialog', options);
  if (res.canceled || !res.filePaths.length) return;

  let count = 0;
  for (const file of res.filePaths.slice(0, 20)) {
    try {
      const code = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
      if (code.length > 1000000) continue;
      const meta = parseUserscriptHeader(code);
      scripts.push(hydrateScript({ name: meta.name || path.basename(file), code, enabled: false, match: meta.match }));
      count += 1;
    } catch (_) { /* 略過讀不到的檔案 */ }
  }
  persistScripts();
  sendScripts(true);
  note(count ? `已匯入 ${count} 個腳本(預設停用,確認內容後再啟用)` : '沒有匯入任何腳本');
}

/* ───────────────────────── IPC ───────────────────────── */
function onUI(channel, fn) {
  ipcMain.on(channel, (event, ...args) => {
    if (!uiAlive() || event.sender !== win.webContents) return;
    try {
      fn(...args);
    } catch (err) {
      console.error(`[ipc ${channel}]`, err);
    }
  });
}

function handleUI(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!uiAlive() || event.sender !== win.webContents) throw new Error('forbidden');
    return fn(...args);
  });
}

/** 同步呼叫(sendSync):不管發生什麼事都一定要設定 returnValue,否則呼叫端會卡住 */
function syncUI(channel, fn) {
  ipcMain.on(channel, (event) => {
    let out = null;
    try {
      out = fn(event);
    } catch (err) {
      console.error(`[ipc ${channel}]`, err);
    }
    event.returnValue = out === undefined ? null : out;
  });
}

/** 只有我們自己的新分頁頁面可以讀取設定 */
function builtinNewTabTab(event) {
  const tab = tabByWebContentsId(event.sender.id);
  return tab && alive(tab.wc) && isBuiltinNewTab(tab.wc.getURL()) ? tab : null;
}


/* ───────────────────── Chrome 商店擴充套件 ─────────────────────
 * 從 Chrome 線上應用程式商店下載 CRX、解壓到 userData/extensions/<id>,
 * 用 Electron 內建的 session.extensions.loadExtension 載入。
 * Electron 只實作 chrome.* API 子集:內容腳本型擴充套件多半可用,
 * 重度依賴 declarativeNetRequest / sidePanel 等的可能無法完整運作。 */
let extensionRegistry = []; // {id, name, version, manifestVersion, popup, options, enabled, loaded, error}

function extensionsDir() { return path.join(USER_DATA, 'extensions'); }
function extensionRegistryFile() { return path.join(USER_DATA, 'extensions.json'); }

function persistExtensionRegistry() {
  try {
    fs.mkdirSync(USER_DATA, { recursive: true });
    fs.writeFileSync(extensionRegistryFile(), JSON.stringify(
      extensionRegistry.map(({ loaded, error, ...rest }) => rest), null, 2));
  } catch (_) { /* 存不起來就下次重裝 */ }
}

function publicExtensions() {
  return extensionRegistry.map((e) => ({ ...e }));
}

function sendExtensionsChanged() {
  if (uiAlive()) win.webContents.send('extensions:changed', publicExtensions());
}

async function loadOneExtension(entry) {
  const dir = path.join(extensionsDir(), entry.id);
  const ses = session.defaultSession;
  const api = ses.extensions || ses;
  const loaded = await api.loadExtension(dir, { allowFileAccess: true });
  entry.loaded = true;
  entry.error = '';
  entry.runtimeId = loaded && loaded.id ? loaded.id : entry.id;
}

async function loadInstalledExtensions() {
  try {
    const stored = readJson(extensionRegistryFile(), []);
    extensionRegistry = Array.isArray(stored) ? stored.filter((e) => e && e.id) : [];
  } catch (_) { extensionRegistry = []; }
  for (const entry of extensionRegistry) {
    entry.loaded = false;
    entry.error = '';
    if (!entry.enabled) continue;
    try {
      await loadOneExtension(entry);
    } catch (err) {
      entry.error = '載入失敗:' + String(err && err.message ? err.message : err);
    }
  }
  persistExtensionRegistry();
  sendExtensionsChanged();
}

async function installExtension(input) {
  const id = Extensions.parseExtensionId(input);
  if (!id) {
    return { ok: false, message: '看不出擴充套件 ID。請貼上 Chrome 商店的擴充套件頁面網址,或 32 字元的 ID。', items: publicExtensions() };
  }
  const dir = path.join(extensionsDir(), id);
  let entry = extensionRegistry.find((e) => e.id === id);
  const prevEntry = entry ? { ...entry } : null;
  let tmpDir = null;
  let backupDir = null;
  let unloadedOld = false;
  try {
    // 下載(60 秒逾時;204/空回應給明確訊息)
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);
    let buf;
    try {
      const res = await fetch(Extensions.crxDownloadUrl(id, process.versions.chrome), {
        headers: { 'User-Agent': DEFAULT_ELECTRON_UA || 'Mozilla/5.0' },
        redirect: 'follow',
        signal: ctrl.signal,
      });
      if (res.status === 204 || res.status === 205) {
        throw new Error('商店沒有回傳檔案(HTTP ' + res.status + ',ID 可能不存在或擴充套件已下架)');
      }
      if (!res.ok) throw new Error('商店回應 HTTP ' + res.status);
      buf = Buffer.from(await res.arrayBuffer());
    } catch (err) {
      if (ctrl.signal.aborted) throw new Error('下載逾時(60 秒),請檢查網路後再試');
      throw err;
    } finally {
      clearTimeout(timer);
    }
    if (!buf.length) throw new Error('商店回傳空檔案(ID 可能不存在或擴充套件已下架)');
    const zip = Extensions.crxToZip(buf);
    // 先解壓到暫存目錄並驗證 manifest,全部通過才換掉舊安裝;
    // 失敗時舊版原封不動,loaded 狀態也不會說謊
    fs.mkdirSync(extensionsDir(), { recursive: true });
    tmpDir = fs.mkdtempSync(path.join(extensionsDir(), '.tmp-' + id + '-'));
    const files = Extensions.unzipTo(zip, tmpDir);
    if (!files) throw new Error('下載到的封包裡沒有檔案');
    const meta = Extensions.readManifest(tmpDir);
    // 驗證通過:卸載舊版(若已載入),再把舊目錄改名備份、暫存目錄換上
    if (entry && entry.loaded) {
      const ses = session.defaultSession;
      const api = ses.extensions || ses;
      if (api.removeExtension) api.removeExtension(entry.runtimeId || entry.id);
      entry.loaded = false;
      unloadedOld = true;
    }
    if (fs.existsSync(dir)) {
      backupDir = path.join(extensionsDir(), '.bak-' + id + '-' + Date.now());
      fs.renameSync(dir, backupDir);
    }
    try {
      fs.renameSync(tmpDir, dir);
      tmpDir = null;
    } catch (err) {
      if (backupDir && !fs.existsSync(dir)) fs.renameSync(backupDir, dir);
      backupDir = null;
      throw err;
    }
    if (!entry) {
      entry = { id, enabled: true, loaded: false, error: '' };
      extensionRegistry.push(entry);
    }
    Object.assign(entry, meta, { enabled: true, loaded: false, error: '' });
    try {
      await loadOneExtension(entry);
    } catch (err) {
      entry.loaded = false;
      entry.error = '已下載但載入失敗:' + String(err && err.message ? err.message : err);
      if (backupDir) {
        // 新版載不起來:回滾舊版並重新載入,不讓使用者失去原本能用的擴充套件
        try {
          fs.rmSync(dir, { recursive: true, force: true });
          fs.renameSync(backupDir, dir);
          backupDir = null;
          Object.assign(entry, prevEntry, { loaded: false, error: '' });
          if (entry.enabled) await loadOneExtension(entry);
          persistExtensionRegistry();
          sendExtensionsChanged();
          return {
            ok: false,
            message: '新版載入失敗,已保留原本的版本:' + String(err && err.message ? err.message : err),
            items: publicExtensions(),
          };
        } catch (_) {
          // 回滾也失敗:保留舊版備份目錄不刪(下方共用清理會刪 backupDir,
          // 這裡先把路徑記下並清空變數,避免把原本能用的舊版一起刪掉)
          entry.loaded = false;
          const keptBackup = backupDir;
          backupDir = null;
          entry.error = '已下載但載入失敗:' + String(err && err.message ? err.message : err) +
            (keptBackup
              ? ';舊版未能自動回滾,備份保留在 ' + keptBackup + ',請關閉瀏覽器後手動改回原目錄名,或在面板重新安裝'
              : ';舊版已回滾但重新載入失敗,請在面板重新啟用');
          persistExtensionRegistry();
          sendExtensionsChanged();
          return {
            ok: false,
            message: entry.error,
            items: publicExtensions(),
          };
        }
      }
    }
    if (backupDir) {
      try { fs.rmSync(backupDir, { recursive: true, force: true }); } catch (_) { /* ignore */ }
      backupDir = null;
    }
    persistExtensionRegistry();
    sendExtensionsChanged();
    return {
      ok: true,
      message: entry.loaded
        ? `已安裝「${entry.name}」v${entry.version} 並載入。已開啟的分頁重新整理後生效。`
        : `已安裝「${entry.name}」,但${entry.error}`,
      items: publicExtensions(),
    };
  } catch (err) {
    // 失敗清理:刪暫存;舊目錄若被移走就移回;舊版若被卸載就重新載入,
    // 讓 entry.loaded 與實際狀態一致
    if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) { /* ignore */ } }
    if (backupDir && !fs.existsSync(dir)) {
      try { fs.renameSync(backupDir, dir); } catch (_) { /* ignore */ }
    }
    if (entry && prevEntry) Object.assign(entry, prevEntry, { loaded: entry.loaded });
    if (unloadedOld && entry && entry.enabled && !entry.loaded && fs.existsSync(dir)) {
      try { await loadOneExtension(entry); } catch (_) { entry.loaded = false; }
    }
    persistExtensionRegistry();
    sendExtensionsChanged();
    return { ok: false, message: '安裝失敗:' + String(err && err.message ? err.message : err), items: publicExtensions() };
  }
}

async function setExtensionEnabled(id, enabled) {
  const entry = extensionRegistry.find((e) => e.id === id);
  if (!entry) return;
  entry.enabled = enabled;
  const ses = session.defaultSession;
  const api = ses.extensions || ses;
  try {
    if (enabled && !entry.loaded) await loadOneExtension(entry);
    if (!enabled && entry.loaded) {
      if (api.removeExtension) api.removeExtension(entry.runtimeId || entry.id);
      entry.loaded = false;
    }
    entry.error = '';
  } catch (err) {
    entry.error = String(err && err.message ? err.message : err);
  }
  persistExtensionRegistry();
  sendExtensionsChanged();
}

async function removeExtension(id) {
  const entry = extensionRegistry.find((e) => e.id === id);
  if (!entry) return;
  const ses = session.defaultSession;
  const api = ses.extensions || ses;
  try {
    if (entry.loaded && api.removeExtension) api.removeExtension(entry.runtimeId || entry.id);
  } catch (_) { /* 已卸載 */ }
  extensionRegistry = extensionRegistry.filter((e) => e.id !== id);
  try { fs.rmSync(path.join(extensionsDir(), id), { recursive: true, force: true }); } catch (_) { /* ignore */ }
  persistExtensionRegistry();
  sendExtensionsChanged();
}

function openExtensionPopup(id) {
  const entry = extensionRegistry.find((e) => e.id === id);
  if (!entry) return;
  const page = entry.popup || entry.options;
  if (!page) { note(`「${entry.name}」沒有 popup 或選項頁`); return; }
  if (!entry.loaded) { note(`「${entry.name}」尚未載入,請先在擴充功能面板啟用後再開啟`); return; }
  createTab(`chrome-extension://${entry.runtimeId || entry.id}/${page}`);
}

function registerIpc() {
  handleUI('ui:ready', () => ({ state: buildState(), scripts: publicScripts(), settings: settingsPayload(true) }));

  // 介面頁面載入的第一刻就要用到主題與尺寸(避免閃一下預設的顏色),所以用同步呼叫
  syncUI('ui:boot', (event) => (uiAlive() && event.sender === win.webContents ? settingsPayload(true) : null));

  // 來自網頁分頁(preload):使用者點到了這個分頁
  ipcMain.on('tab:interact', (event) => {
    const tab = tabByWebContentsId(event.sender.id);
    if (tab) activateByPage(tab);
  });

  // 來自內建新分頁頁面
  syncUI('newtab:boot', (event) => (builtinNewTabTab(event) ? newtabPayload() : null));
  ipcMain.on('newtab:open-settings', (event) => {
    if (builtinNewTabTab(event)) setPanel(true, 'settings');
  });

  onUI('tab:new', () => createNewTab());
  onUI('tab:close', (id) => closeTab(id));
  onUI('tab:activate', (id, toggle) => {
    const tab = getTab(id);
    if (!tab) return;
    if (toggle && layout !== 'single') {
      toggleShown(id);
      if (getTab(id) && getTab(id).shown) setActive(id, { focus: true });
      return;
    }
    setActive(id, { focus: true });
  });
  onUI('tab:toggle-shown', (id) => toggleShown(id));
  onUI('tab:menu', (id) => showTabMenu(id));

  onUI('nav:go', (text) => navigateActive(text));
  onUI('nav:back', () => { const t = getTab(activeId); if (t) navGo(t.wc, 'back'); });
  onUI('nav:forward', () => { const t = getTab(activeId); if (t) navGo(t.wc, 'forward'); });
  onUI('nav:reload', () => { const t = getTab(activeId); if (t && alive(t.wc)) t.wc.reload(); });
  onUI('nav:stop', () => { const t = getTab(activeId); if (t && alive(t.wc)) t.wc.stop(); });

  onUI('layout:set', (next) => setLayout(next));
  onUI('panel:set', (open, mode) => setPanel(!!open, mode));
  onUI('panel:toggle', (mode) => togglePanel(PANEL_MODES.includes(mode) ? mode : 'scripts'));

  // 內建 AI 助手:設定(API Key 不回傳原文)、任務、停止、確認、測試連線、模型清單
  handleUI('ai:get', () => ({
    config: AIAgent.publicConfig(aiConfig),
    running: !!(aiRun && aiRun.running),
  }));
  handleUI('ai:save', (patch) => {
    aiConfig = AIAgent.mergeConfig(aiConfig, patch);
    saveAiConfig();
    return { config: AIAgent.publicConfig(aiConfig) };
  });
  handleUI('ai:run', (task) => runAiTask(task));
  onUI('ai:stop', () => stopAiTask());
  onUI('ai:confirm', (approved) => {
    if (aiRun && aiRun.confirmResolve) aiRun.confirmResolve(!!approved);
  });
  handleUI('ai:test', async (which) => {
    const profile = which === 'backup'
      ? AIAgent.backupProfileOf(Object.assign({}, aiConfig, { backup: Object.assign({}, aiConfig.backup, { enabled: true }) }))
      : AIAgent.profileOf(aiConfig, aiConfig.active);
    if (!profile) return { error: '備援 AI 尚未填好端點、模型或 API Key。' };
    try {
      const reply = await aiCall(profile, [{ role: 'user', content: 'Reply with the single word: OK' }], null);
      return { ok: true, reply: AIAgent.clip(reply, 60) };
    } catch (err) {
      return { error: err.message };
    }
  });
  // 頁面尋找
  onUI('find:open', () => setFindOpen(true));
  onUI('find:close', () => setFindOpen(false));
  onUI('find:query', (text, forward, findNext) => findInActiveTab(text, forward, findNext));

  // 下載管理
  handleUI('downloads:list', () => publicDownloads());
  onUI('downloads:open-file', (id) => {
    const d = downloads.find((x) => x.id === id);
    if (d && d.savePath) shell.openPath(d.savePath).catch(() => {});
  });
  onUI('downloads:show-folder', (id) => {
    const d = downloads.find((x) => x.id === id);
    if (d && d.savePath && shell.showItemInFolder) shell.showItemInFolder(d.savePath);
  });
  onUI('downloads:cancel', (id) => {
    const d = downloads.find((x) => x.id === id);
    if (d && d.item) {
      try { d.item.cancel(); } catch (_) { /* ignore */ }
      d.state = 'cancelled';
      pushDownloads();
    }
  });
  onUI('downloads:clear', () => {
    downloads = downloads.filter((d) => d.state === 'progressing');
    pushDownloads();
  });

  // 開發者工具
  handleUI('dev:state', () => ({
    console: consoleLogs,
    network: networkLogs,
    blockedTrackers,
    blockTrackers: !!settings.browsing.blockTrackers,
    tor: { ...torState, text: torStatusText() },
  }));

  // Tor
  handleUI('tor:status', () => ({ ...torState, text: torStatusText() }));
  handleUI('tor:start', async () => {
    try {
      await ensureTor();
      return { ok: true, text: torStatusText() };
    } catch (err) {
      return { ok: false, text: torStatusText(), error: String((err && err.message) || err) };
    }
  });
  onUI('tor:stop', () => stopTor());
  onUI('dev:clear-console', () => { consoleLogs = []; pushDevEvent({ type: 'console' }); });
  onUI('dev:clear-network', () => { networkLogs = []; blockedTrackers = 0; pushDevEvent({ type: 'network' }); });
  handleUI('dev:page-info', async () => {
    const t = activeTab();
    if (!t || !alive(t.wc)) return { error: '沒有使用中的分頁' };
    try {
      const info = await t.wc.executeJavaScript(DevTools.pageInfoScript(), false);
      const host = DevTools.hostOf(t.wc.getURL());
      let cookieCount = null;
      const ses = session.defaultSession;
      if (host && ses.cookies && typeof ses.cookies.get === 'function') {
        const cookies = await ses.cookies.get({ domain: host }).catch(() => []);
        cookieCount = (cookies || []).length;
      }
      return { info, cookieCount };
    } catch (err) {
      return { error: String((err && err.message) || err) };
    }
  });
  handleUI('dev:eval', (code) => devEval(String(code || '').slice(0, 20000)));
  handleUI('dev:pick', async () => {
    const t = activeTab();
    if (!t || !alive(t.wc)) return { error: '沒有使用中的分頁' };
    try {
      const picked = await t.wc.executeJavaScript(DevTools.pickerScript(), false);
      return { picked };
    } catch (err) {
      return { error: String((err && err.message) || err) };
    }
  });
  handleUI('dev:device', (presetId) => {
    const t = activeTab();
    if (!t || !alive(t.wc)) return { error: '沒有使用中的分頁' };
    const preset = DevTools.DEVICE_PRESETS[presetId];
    if (presetId === 'desktop' || !preset) {
      if (t.wc.disableDeviceEmulation) tryCall(t.wc, 'disableDeviceEmulation');
      return { preset: 'desktop' };
    }
    if (!t.wc.enableDeviceEmulation) return { error: '這個版本不支援裝置模擬' };
    t.wc.enableDeviceEmulation({
      screenPosition: preset.mobile ? 'mobile' : 'desktop',
      screenSize: { width: preset.width, height: preset.height },
      viewSize: { width: preset.width, height: preset.height },
      deviceScaleFactor: preset.deviceScaleFactor,
      viewPosition: { x: 0, y: 0 },
    });
    return { preset: presetId };
  });
  handleUI('dev:screenshot', () => devScreenshot());
  handleUI('dev:pdf', () => devPdf());
  handleUI('dev:clear-site', () => devClearSiteData());
  onUI('dev:view-source', () => {
    const t = activeTab();
    if (t && alive(t.wc) && /^https?:/i.test(t.wc.getURL())) {
      createTab('view-source:' + t.wc.getURL(), { afterId: t.id, incognito: t.incognito });
    }
  });
  handleUI('ai:models', async (which) => {
    const profile = which === 'backup'
      ? AIAgent.backupProfileOf(Object.assign({}, aiConfig, { backup: Object.assign({}, aiConfig.backup, { enabled: true }) }))
      : AIAgent.profileOf(aiConfig, aiConfig.active);
    if (!profile) return { error: '備援 AI 尚未填好端點或 API Key。' };
    try {
      const models = AIAgent.parseModelsResponse(await aiFetch(AIAgent.modelsRequest(profile), null));
      if (!models.length) return { error: '模型清單是空的。' };
      return { models };
    } catch (err) {
      return { error: err.message };
    }
  });
  onUI('view:maximize', (id) => {
    if (typeof id === 'number' && getTab(id)) setActive(id); // 雙擊哪個方塊的標題列,就放大哪一個
    toggleMaximize();
  });
  onUI('tab:mute', (id) => toggleMute(id));
  onUI('tab:auto-refresh', (id, sec) => setAutoRefresh(id, Number(sec) || 0));
  onUI('action:run', (id) => { if (typeof id === 'string' && Keys.ACTION_BY_ID[id]) runAction(id); });
  onUI('keys:record', (on) => { if (on) startRecording(); else stopRecording(); });

  // 書籤與歷史
  handleUI('library:bookmarks', () => bookmarks);
  handleUI('library:history', (q) => {
    const query = String((q && q.query) || '').slice(0, 200);
    const limit = clamp(Math.floor(Number(q && q.limit)) || 200, 1, 500);
    const all = Library.search(history, query);
    return {
      items: all.slice(0, limit),
      total: all.length,
      enabled: settings.browsing.historyEnabled,
      days: settings.browsing.historyDays,
    };
  });
  handleUI('bookmarks:toggle', () => toggleBookmark(getTab(activeId)));
  handleUI('bookmarks:update', (id, patch) => {
    const r = Library.updateBookmark(bookmarks, String(id), patch);
    if (!r.bookmark) throw new Error('找不到這個書籤。');
    bookmarks = r.list;
    bookmarksChanged();
    return r.bookmark;
  });
  onUI('bookmarks:remove', (id) => {
    const next = Library.removeBookmark(bookmarks, String(id));
    if (next.length === bookmarks.length) return;
    bookmarks = next;
    bookmarksChanged();
  });
  handleUI('bookmarks:export', () => exportBookmarks());
  handleUI('bookmarks:import', () => importBookmarks());
  onUI('history:remove', (url) => {
    if (Library.removeHistoryUrl(history, String(url))) {
      for (const t of tabs) t.histKey = '';
      saveHistorySoon();
      notifyLibrary('history');
    }
  });
  handleUI('history:clear', (range) => clearHistory(range === 'today' ? 'today' : 'all'));
  onUI('library:open', (url, where) => openLibraryUrl(String(url), String(where)));

  // 設定
  handleUI('settings:get', () => settingsPayload(true));
  handleUI('settings:update', (patch) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('invalid patch');
    if (JSON.stringify(patch).length > 400000) throw new Error('patch too large');
    return commitSettings(patch);
  });
  handleUI('settings:reset', (section) => resetSettings(section == null ? null : String(section)));
  handleUI('settings:export', (withScripts) => exportSettings(!!withScripts));
  handleUI('settings:import', () => importSettings());
  handleUI('settings:clear-data', (kinds) => clearBrowsingData(kinds));
  handleUI('settings:pick-image', () => pickBackgroundImage());
  handleUI('settings:pick-video', () => pickBackgroundVideo());
  onUI('settings:open-folder', () => { tryCall(shell, 'openPath', USER_DATA); });

  // 使用者腳本
  handleUI('scripts:save', (payload) => {
    const p = payload || {};
    const name = String(p.name || '').trim().slice(0, 120) || '未命名腳本';
    const code = String(p.code == null ? '' : p.code).slice(0, 1000000);
    let s = p.id ? scripts.find((x) => x.id === p.id) : null;
    const match = String(p.match == null ? (s ? s.match : '') : p.match).trim().slice(0, 2000);

    if (!s) {
      s = hydrateScript({ name, code, enabled: p.enabled !== false, match });
      scripts.push(s);
    } else {
      const changed = s.code !== code || s.match !== match;
      s.name = name;
      s.code = code;
      s.match = match;
      if (typeof p.enabled === 'boolean') s.enabled = p.enabled;
      if (changed) {
        s.rev += 1; // 程式碼或網址限定改了:已啟用的話會重新套用到畫面上的分頁
        s.status = freshStatus();
      }
    }
    persistScripts();
    sendScripts(true);
    applyScriptsToDisplayed();
    return { id: s.id, enabled: s.enabled };
  });

  onUI('scripts:remove', (id) => {
    scripts = scripts.filter((s) => s.id !== id);
    for (const t of tabs) t.applied.delete(id);
    persistScripts();
    sendScripts(true);
  });

  onUI('scripts:toggle', (id, enabled) => {
    const s = scripts.find((x) => x.id === id);
    if (!s) return;
    s.enabled = !!enabled;
    if (s.enabled) {
      s.rev += 1; // 重新啟用 → 重新套用
      s.status = freshStatus();
    } else {
      for (const t of tabs) t.applied.delete(id);
    }
    persistScripts();
    sendScripts(true);
    if (s.enabled) applyScriptsToDisplayed();
  });

  onUI('scripts:run', (id) => {
    const s = scripts.find((x) => x.id === id);
    if (s) runScriptNow(s);
  });

  handleUI('extensions:list', () => publicExtensions());
  handleUI('extensions:install', (input) => installExtension(String(input || '')));
  handleUI('extensions:toggle', async (id, enabled) => {
    await setExtensionEnabled(String(id), !!enabled);
    return publicExtensions();
  });
  handleUI('extensions:remove', async (id) => {
    await removeExtension(String(id));
    return publicExtensions();
  });
  onUI('extensions:open', (id) => openExtensionPopup(String(id)));
  onUI('extensions:store', () => createTab('https://chromewebstore.google.com/'));
  onUI('scripts:import', () => {
    importScripts().catch((err) => note(`匯入失敗:${err.message}`));
  });

  onUI('tabs:reload-shown', () => {
    for (const t of displayedTabs()) if (alive(t.wc)) t.wc.reload();
  });
}

/* ───────────────────────── 無頭模式 ───────────────────────── */
/**
 * --headless:不開視窗,用離屏(offscreen)視窗在背景載入網頁,
 * 依選項輸出 HTML / 文字 / 截圖 / PDF / JS 執行結果,完成後以結束碼離開。
 * 不拿單一實例鎖,所以可以和一般模式同時跑、也可以平行跑好幾個;
 * 預設用獨立的設定檔資料夾(SolovBrowser-headless)存 Cookie 與快取,
 * 但設定與使用者腳本仍讀一般模式的那一份。
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function headlessLog(...args) {
  if (headlessOpts.verbose) console.error('[headless]', ...args);
}

async function runHeadless() {
  const opts = headlessOpts;
  app.setAppUserModelId('local.solov.browser');

  // 設定與腳本的來源:指定了 --user-data-dir 就用那個資料夾,否則用一般模式的設定檔
  const configDir = opts.userDataDir ? path.resolve(opts.userDataDir) : DEFAULT_USER_DATA;
  USER_DATA = configDir;
  try {
    fs.mkdirSync(USER_DATA, { recursive: true });
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
  } catch (_) { /* ignore */ }
  SETTINGS_FILE = path.join(USER_DATA, 'settings.json');
  SCRIPTS_FILE = path.join(USER_DATA, 'scripts.json');
  loadSettings();
  if (opts.userAgent) settings.browsing.userAgent = opts.userAgent;
  applyAppearance();
  applyUserAgent();
  setupPermissions(session.defaultSession);
  // 無頭模式沒有人可以按「另存新檔」:下載一律取消
  tryCall(session.defaultSession, 'on', 'will-download', (event) => event.preventDefault());

  // Tor:.onion 網址走 SOCKS5(內建 tor 或指定位址);沒加 --tor 時 .onion 也先指向 SOCKS 避免 DNS 洩漏
  if (opts.torSocks) {
    settings.browsing.tor = { enabled: true, mode: 'custom', socks: opts.torSocks, allTraffic: false };
  } else if (opts.tor) {
    settings.browsing.tor = { ...settings.browsing.tor, enabled: true, mode: 'builtin' };
  }
  await applyTorProxy();
  if (opts.tor || opts.torSocks || opts.urls.some((u) => Tor.isOnionUrl(normalizeInput(u, Settings.searchTemplate(settings), settings.browsing.engines) || u))) {
    try {
      await ensureTor();
      headlessLog('Tor 已連線');
    } catch (err) {
      headlessLog('Tor 連線失敗:', String((err && err.message) || err));
    }
  }

  if (opts.runScripts) {
    const stored = readJson(SCRIPTS_FILE, null);
    scripts = Array.isArray(stored)
      ? stored.filter((s) => s && typeof s === 'object').map(hydrateScript)
      : [];
  }

  const results = [];
  for (let i = 0; i < opts.urls.length; i++) {
    results.push(await headlessOne(opts.urls[i], i, opts.urls.length));
  }

  const text = opts.json
    ? JSON.stringify(opts.urls.length === 1 ? results[0] : results, null, 2)
    : results.map((r) => r.text).filter((t) => t !== '').join('\n');
  if (text) {
    if (opts.output) {
      try {
        fs.writeFileSync(path.resolve(opts.output), text.endsWith('\n') ? text : text + '\n', 'utf8');
        headlessLog('輸出已寫入', opts.output);
      } catch (err) {
        console.error(`[headless] 無法寫入 ${opts.output}:${err.message}`);
        return exitHeadless(1);
      }
    } else {
      console.log(text);
    }
  }
  exitHeadless(results.every((r) => r.ok) ? 0 : 1);
}

function exitHeadless(code) {
  if (torChild) {
    try { torChild.kill(); } catch (_) { /* ignore */ }
    torChild = null;
  }
  if (typeof app.exit === 'function') app.exit(code);
  else process.exit(code);
}

/** 載入一個網址並收集結果;失敗也回傳結果物件(ok:false),不丟例外 */
async function headlessOne(input, index, total) {
  const opts = headlessOpts;
  const result = { input, url: '', title: '', ok: false, text: '' };
  const url = normalizeInput(input, Settings.searchTemplate(settings), settings.browsing.engines);
  if (!url) {
    result.error = `無法辨識的網址:${input}`;
    console.error(`[headless] ${result.error}`);
    return result;
  }
  result.url = url;
  headlessLog('載入', url);

  const headlessWin = new BrowserWindow({
    width: opts.width,
    height: opts.height,
    show: false,
    webPreferences: {
      offscreen: true, // 離屏渲染:不顯示視窗也能截圖
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  const wc = headlessWin.webContents;
  tryCall(wc, 'setUserAgent', uaForUrl(url)); // Google 登入網域在無頭模式也用 Electron 原生 UA
  wc.setWindowOpenHandler(() => ({ action: 'deny' })); // 彈出視窗在無頭模式沒有地方去
  if (opts.verbose) {
    wc.on('console-message', (event, level, message) => {
      // 新版 Electron 把 level / message 放在事件物件上,舊版是位置參數
      const lvl = event && event.level !== undefined ? event.level : level;
      const msg = event && event.message !== undefined ? event.message : message;
      console.error(`[page console:${lvl}]`, msg);
    });
  }

  try {
    await loadWithTimeout(wc, url, opts.timeoutMs);
    if (opts.waitMs) await sleep(opts.waitMs);
    result.url = wc.getURL() || url;
    result.title = wc.getTitle() || '';

    if (opts.runScripts) result.scripts = await applyHeadlessScripts(wc, result.url);

    const parts = [];
    if (opts.evalCode) {
      const value = await wc.executeJavaScript(`(async () => await (${opts.evalCode}))()`);
      result.evalResult = value === undefined ? null : value;
      parts.push(typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? String(value));
    }
    if (opts.dumpDom) {
      result.dom = await wc.executeJavaScript('document.documentElement ? document.documentElement.outerHTML : ""');
      parts.push(result.dom);
    }
    if (opts.dumpText) {
      result.pageText = await wc.executeJavaScript('document.body ? document.body.innerText : ""');
      parts.push(result.pageText);
    }
    if (opts.screenshot) {
      const file = Headless.numberedFile(opts.screenshot, index, total);
      tryCall(wc, 'invalidate'); // 離屏視窗:先要求重繪,截圖才不會是空白
      await sleep(50);
      const image = await wc.capturePage();
      fs.writeFileSync(path.resolve(file), image.toPNG());
      result.screenshot = file;
      headlessLog('截圖已存', file);
    }
    if (opts.pdf) {
      const file = Headless.numberedFile(opts.pdf, index, total);
      const data = await wc.printToPDF({ printBackground: true });
      fs.writeFileSync(path.resolve(file), data);
      result.pdf = file;
      headlessLog('PDF 已存', file);
    }
    if (parts.length === 0 && !opts.screenshot && !opts.pdf) {
      parts.push(result.title ? `${result.title}\n${result.url}` : result.url);
    }
    result.text = parts.join('\n');
    result.ok = true;
  } catch (err) {
    result.error = err && err.message ? err.message : String(err);
    result.url = wc.getURL() || url;
    result.title = wc.getTitle() || '';
    console.error(`[headless] ${input} 失敗:${result.error}`);
  } finally {
    try {
      headlessWin.destroy();
    } catch (_) { /* ignore */ }
  }
  return result;
}

/** 等頁面載入完成;主框架載入失敗或逾時就丟出錯誤 */
function loadWithTimeout(wc, url, timeoutMs) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, arg) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      fn(arg);
    };
    const timer = setTimeout(
      () => finish(reject, new Error(`載入逾時(${timeoutMs} 毫秒):${url}`)),
      timeoutMs,
    );
    wc.once('did-finish-load', () => finish(resolve));
    wc.once('did-fail-load', (_e, errorCode, errorDescription, _validatedUrl, isMainFrame) => {
      if (isMainFrame && errorCode !== -3) { // -3 是 ERR_ABORTED(被下一個導覽取代),不算失敗
        finish(reject, new Error(`載入失敗(${errorCode} ${errorDescription || ''}):${url}`));
      }
    });
    Promise.resolve(wc.loadURL(url)).catch((err) => finish(reject, err));
  });
}

/** --run-scripts:把已啟用、且網址限定符合的使用者腳本套用到這一頁 */
async function applyHeadlessScripts(wc, url) {
  const ran = [];
  if (!isRunnableUrl(url)) return ran;
  for (const s of scripts) {
    if (!s.enabled || !matchesUrl(s.match, url)) continue;
    try {
      const ret = await wc.executeJavaScript(wrapUserCode(s.code));
      const error = typeof ret === 'string' && ret.startsWith(ERR_PREFIX)
        ? ret.slice(ERR_PREFIX.length).trim()
        : '';
      ran.push(error ? { name: s.name, ok: false, error } : { name: s.name, ok: true });
      if (error) console.error(`[headless] 腳本「${s.name}」出錯:${error}`);
    } catch (err) {
      ran.push({ name: s.name, ok: false, error: err.message });
      console.error(`[headless] 腳本「${s.name}」出錯:${err.message}`);
    }
  }
  return ran;
}

/* ───────────────────────── 啟動 ───────────────────────── */
function urlFromArgv(argv) {
  return (argv || []).find((a) => /^https?:\/\//i.test(a)) || null;
}

async function start() {
  app.setAppUserModelId('local.solov.browser');

  USER_DATA = app.getPath('userData');
  try {
    fs.mkdirSync(USER_DATA, { recursive: true });
  } catch (_) { /* ignore */ }
  CONFIG_FILE = path.join(USER_DATA, 'config.json');
  SCRIPTS_FILE = path.join(USER_DATA, 'scripts.json');
  SETTINGS_FILE = path.join(USER_DATA, 'settings.json');
  BOOKMARKS_FILE = path.join(USER_DATA, 'bookmarks.json');
  HISTORY_FILE = path.join(USER_DATA, 'history.json');
  AI_FILE = path.join(USER_DATA, 'ai.json');

  migrateLegacyData();
  config = readJson(CONFIG_FILE, {}) || {};
  loadSettings();
  loadLibrary();
  loadAiConfig();
  setupSessionHooks();
  applyTorProxy(); // .onion 先指向 Tor SOCKS,就算還沒啟動也不會直連洩漏 DNS

  if (config.zoom && typeof config.zoom === 'object' && !Array.isArray(config.zoom)) {
    for (const [host, lvl] of Object.entries(config.zoom).slice(0, 500)) {
      if (typeof lvl === 'number' && Number.isFinite(lvl) && Math.abs(lvl) <= 5) zoomManaged.set(host, lvl);
    }
  }

  const startLayout = settings.layout.startLayout;
  if (LAYOUTS.includes(startLayout)) layout = startLayout;
  else if (LAYOUTS.includes(config.layout)) layout = config.layout;

  const stored = readJson(SCRIPTS_FILE, null);
  if (Array.isArray(stored)) {
    scripts = stored.filter((s) => s && typeof s === 'object').map(hydrateScript);
  } else {
    scripts = [hydrateScript(DEMO_SCRIPT)]; // 第一次執行:放一個(停用的)範例腳本
    persistScripts();
  }

  applyAppearance();
  tryCall(nativeTheme, 'on', 'updated', applyWindowBackground); // 主題是「跟隨系統」時,系統切換深淺色後底色也要跟著換
  applyUserAgent();
  setupPermissions(session.defaultSession);
  setupPermissions(incognitoSession(), incognitoPermissionMemory);
  setupMenu();
  registerIpc();
  // 先等已安裝擴充套件載入完再開視窗/還原分頁:面板第一次顯示就是正確狀態,
  // 還原的分頁也吃得到內容腳本。30 秒還沒好就先開視窗,載完會推送 extensions:changed
  await Promise.race([
    loadInstalledExtensions().catch(() => {}),
    new Promise((r) => setTimeout(r, 30000)),
  ]);
  createWindow();
  audioTimer = setInterval(pollAudio, 1500);
  if (audioTimer.unref) audioTimer.unref();
  const pruneTimer = setInterval(() => pruneHistoryNow(), 60 * 60 * 1000); // 開著不關也要定期清掉過期的歷史
  if (pruneTimer.unref) pruneTimer.unref();
  win.webContents.once('did-finish-load', () => restoreSession(urlFromArgv(process.argv.slice(1))));
}

// 一般模式的設定檔位置;無頭模式預設改用旁邊的 SolovBrowser-headless 存 Cookie 與快取,
// 設定與腳本仍讀一般模式的那一份(--use-default-profile 或 --user-data-dir 時除外)
const DEFAULT_USER_DATA = app.getPath('userData');

if (headlessOpts.help) {
  console.log(Headless.USAGE);
  exitHeadless(headlessOpts.errors.length ? 2 : 0);
} else if (headlessOpts.headless) {
  if (headlessOpts.errors.length) {
    for (const e of headlessOpts.errors) console.error(`[headless] ${e}`);
    console.error('用 --help 看用法。');
    exitHeadless(2);
  } else {
    tryCall(app, 'disableHardwareAcceleration'); // 無頭模式不需要 GPU,關掉比較穩
    if (headlessOpts.userDataDir) tryCall(app, 'setPath', 'userData', path.resolve(headlessOpts.userDataDir));
    else if (!headlessOpts.useDefaultProfile) tryCall(app, 'setPath', 'userData', `${DEFAULT_USER_DATA}-headless`);
    app.on('window-all-closed', () => {}); // 無頭模式自己決定何時結束,不跟著視窗關閉離開
    app.whenReady().then(() => runHeadless().catch((err) => {
      console.error('[headless]', err && err.message ? err.message : err);
      exitHeadless(1);
    }));
  }
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (!alive(win)) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const url = urlFromArgv(argv);
    if (url) createTab(url);
    else createNewTab();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    if (torChild) {
      try { torChild.kill(); } catch (_) { /* ignore */ }
      torChild = null;
    }
    saveConfig();
    flushSettings();
    flushLibrary();
  });
  app.whenReady().then(start);
}
