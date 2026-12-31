'use strict';

/**
 * 瀏覽器介面(分頁列、工具列、側邊面板)用的 preload。
 * 只公開白名單內的操作,不把 ipcRenderer 整個交給頁面。
 * 介面端用 window.solov 呼叫;主程序會檢查每個訊息是不是真的來自這個介面視窗。
 */
const { contextBridge, ipcRenderer } = require('electron');

const send = (channel, ...args) => ipcRenderer.send(channel, ...args);
const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);
const listen = (channel, cb) => {
  ipcRenderer.on(channel, (_event, payload) => cb(payload));
};

// 頁面一開始畫就需要主題與尺寸(不然會先閃一下預設的顏色),所以在這裡同步跟主程序要一次
let boot = null;
try {
  boot = ipcRenderer.sendSync('ui:boot');
} catch (_) { /* 取不到就用預設外觀 */ }

contextBridge.exposeInMainWorld('solov', {
  boot,

  // 初始化與主程序推送
  ready: () => invoke('ui:ready'),
  onState: (cb) => listen('state', cb),
  onScripts: (cb) => listen('scripts', cb),
  onSettings: (cb) => listen('settings:changed', cb),
  onFocusAddress: (cb) => listen('focus-address', () => cb()),
  onNote: (cb) => listen('note', cb),
  onLibraryChanged: (cb) => listen('library:changed', cb),
  onAiEvent: (cb) => listen('ai:event', cb),
  onDownloads: (cb) => listen('downloads:changed', cb),
  onDevEvent: (cb) => listen('dev:event', cb),
  onTorStatus: (cb) => listen('tor:status', cb),
  onFocusFind: (cb) => listen('focus-find', () => cb()),
  onFindResult: (cb) => listen('find:result', cb),

  // 分頁
  newTab: () => send('tab:new'),
  closeTab: (id) => send('tab:close', id),
  activateTab: (id, toggle) => send('tab:activate', id, !!toggle),
  toggleShown: (id) => send('tab:toggle-shown', id),
  tabMenu: (id) => send('tab:menu', id),
  muteTab: (id) => send('tab:mute', id),
  autoRefresh: (id, sec) => send('tab:auto-refresh', id, Number(sec) || 0),
  maximize: (id) => send('view:maximize', typeof id === 'number' ? id : null),

  // 導覽
  go: (text) => send('nav:go', String(text == null ? '' : text)),
  back: () => send('nav:back'),
  forward: () => send('nav:forward'),
  reload: () => send('nav:reload'),
  stop: () => send('nav:stop'),

  // 版面 / 面板 / 動作
  setLayout: (layout) => send('layout:set', layout),
  setPanel: (open, mode) => send('panel:set', !!open, mode),
  togglePanel: (mode) => send('panel:toggle', mode),
  action: (id) => send('action:run', String(id)),
  recordKeys: (on) => send('keys:record', !!on), // 錄製快速鍵時,通知主程序暫時不要攔截按鍵

  // 擴充功能(使用者腳本)
  scripts: {
    save: (script) => invoke('scripts:save', script),
    remove: (id) => send('scripts:remove', id),
    toggle: (id, enabled) => send('scripts:toggle', id, !!enabled),
    run: (id) => send('scripts:run', id),
    importFiles: () => send('scripts:import'),
    reloadShown: () => send('tabs:reload-shown'),
  },

  // Chrome 商店擴充套件
  extensions: {
    list: () => invoke('extensions:list'),
    install: (input) => invoke('extensions:install', String(input || '')),
    toggle: (id, enabled) => invoke('extensions:toggle', String(id), !!enabled),
    remove: (id) => invoke('extensions:remove', String(id)),
    open: (id) => send('extensions:open', String(id)),
    openStore: () => send('extensions:store'),
    onChanged: (cb) => listen('extensions:changed', cb),
  },

  // 書籤與歷史
  library: {
    bookmarks: () => invoke('library:bookmarks'),
    history: (query, limit) => invoke('library:history', { query: String(query == null ? '' : query), limit: Number(limit) || 200 }),
    toggleBookmark: () => invoke('bookmarks:toggle'),
    updateBookmark: (id, patch) => invoke('bookmarks:update', String(id), {
      title: patch && patch.title, url: patch && patch.url, folder: patch && patch.folder,
    }),
    removeBookmark: (id) => send('bookmarks:remove', String(id)),
    exportBookmarks: () => invoke('bookmarks:export'),
    importBookmarks: () => invoke('bookmarks:import'),
    removeHistory: (url) => send('history:remove', String(url)),
    clearHistory: (range) => invoke('history:clear', range === 'today' ? 'today' : 'all'),
    open: (url, where) => send('library:open', String(url), where === 'new' || where === 'background' ? where : 'current'),
  },

  // 內建 AI 助手
  ai: {
    get: () => invoke('ai:get'),
    save: (patch) => invoke('ai:save', patch),
    run: (task) => invoke('ai:run', String(task == null ? '' : task)),
    stop: () => send('ai:stop'),
    confirm: (approved) => send('ai:confirm', !!approved),
    test: (which) => invoke('ai:test', which === 'backup' ? 'backup' : 'main'),
    models: (which) => invoke('ai:models', which === 'backup' ? 'backup' : 'main'),
  },

  // 頁面尋找
  find: {
    open: () => send('find:open'),
    close: () => send('find:close'),
    query: (text, forward, findNext) => send('find:query', String(text == null ? '' : text), forward !== false, !!findNext),
  },

  // 下載管理
  downloads: {
    list: () => invoke('downloads:list'),
    openFile: (id) => send('downloads:open-file', Number(id)),
    showFolder: (id) => send('downloads:show-folder', Number(id)),
    cancel: (id) => send('downloads:cancel', Number(id)),
    clear: () => send('downloads:clear'),
  },

  // 開發者工具
  dev: {
    state: () => invoke('dev:state'),
    clearConsole: () => send('dev:clear-console'),
    clearNetwork: () => send('dev:clear-network'),
    pageInfo: () => invoke('dev:page-info'),
    eval: (code) => invoke('dev:eval', String(code == null ? '' : code)),
    pick: () => invoke('dev:pick'),
    device: (preset) => invoke('dev:device', String(preset || 'desktop')),
    screenshot: () => invoke('dev:screenshot'),
    pdf: () => invoke('dev:pdf'),
    clearSite: () => invoke('dev:clear-site'),
    viewSource: () => send('dev:view-source'),
  },

  // Tor / .onion
  tor: {
    status: () => invoke('tor:status'),
    start: () => invoke('tor:start'),
    stop: () => send('tor:stop'),
  },

  // 使用者設定
  settings: {
    get: () => invoke('settings:get'),
    update: (patch) => invoke('settings:update', patch),
    reset: (section) => invoke('settings:reset', section == null ? null : String(section)),
    exportFile: (withScripts) => invoke('settings:export', !!withScripts),
    importFile: () => invoke('settings:import'),
    clearData: (kinds) => invoke('settings:clear-data', Array.isArray(kinds) ? kinds.map(String) : []),
    pickImage: () => invoke('settings:pick-image'),
    pickVideo: () => invoke('settings:pick-video'),
    openFolder: () => send('settings:open-folder'),
  },
});
