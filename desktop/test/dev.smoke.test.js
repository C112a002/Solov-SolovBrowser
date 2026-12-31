'use strict';
/* 下載管理 / 開發者工具 / 頁面尋找 / 追蹤器攔截:假 electron 實際執行 main.js。 */
const assert = require('assert');
const { EventEmitter } = require('events');
const { startApp } = require('./helpers/fakeapp');

let checks = 0;
const ok = (name) => { checks++; console.log('  ok  ' + name); };

(async () => {
  const app = await startApp();
  const wc = app.activeWC();
  wc._url = 'https://example.com/';
  wc._loading = false;
  wc.emit('did-navigate');
  wc.emit('dom-ready');

  /* 面板與快速鍵 */
  app.send(app.win, 'panel:toggle', 'dev');
  assert.strictEqual(app.state().panelMode, 'dev');
  app.press(wc, { key: 'J', control: true });
  assert.strictEqual(app.state().panelMode, 'downloads', 'Ctrl+J opens downloads');
  app.press(wc, { key: 'D', control: true, shift: true });
  assert.strictEqual(app.state().panelMode, 'dev', 'Ctrl+Shift+D opens dev tools');
  ok('panels: downloads and dev tools open via toggle and shortcuts');

  /* 頁面尋找 */
  app.press(wc, { key: 'F', control: true });
  assert.ok(app.win.webContents.sent.some(([c]) => c === 'focus-find'), 'Ctrl+F focuses the find bar');
  app.send(app.win, 'find:query', 'hello', true, false);
  assert.deepStrictEqual(wc.findCalls[wc.findCalls.length - 1], ['hello', { forward: true, findNext: false }]);
  wc.emit('found-in-page', {}, { matches: 3, activeMatchOrdinal: 1 });
  const findResult = app.lastSent(app.win, 'find:result');
  assert.deepStrictEqual(findResult, { matches: 3, active: 1 });
  app.send(app.win, 'find:close');
  assert.strictEqual(wc.findStopped, 'clearSelection');
  ok('find: Ctrl+F, query, match count, close clears selection');

  /* Console 收集 */
  wc.emit('console-message', { level: 3, message: 'boom', lineNumber: 7, sourceId: 'https://example.com/app.js' });
  wc.emit('console-message', {}, 1, 'hello log', 1, 'https://example.com/');
  let st = await app.invoke(app.win, 'dev:state');
  assert.strictEqual(st.console.length, 2);
  assert.strictEqual(st.console[0].message, 'hello log');
  assert.strictEqual(st.console[1].level, 3);
  app.send(app.win, 'dev:clear-console');
  st = await app.invoke(app.win, 'dev:state');
  assert.strictEqual(st.console.length, 0);
  ok('dev console: captures both event shapes, clear works');

  /* 網路記錄 + 追蹤器攔截 */
  const wr = app.ses.webRequest.handlers;
  assert.ok(wr.before && wr.completed && wr.error, 'webRequest handlers registered');
  let cbResult = null;
  wr.before({ id: 1, url: 'https://www.google-analytics.com/analytics.js', method: 'GET' }, (r) => { cbResult = r; });
  assert.deepStrictEqual(cbResult, {}, 'tracker allowed while blocking is off');
  await app.invoke(app.win, 'settings:update', { browsing: { blockTrackers: true } });
  wr.before({ id: 2, url: 'https://www.google-analytics.com/analytics.js', method: 'GET' }, (r) => { cbResult = r; });
  assert.deepStrictEqual(cbResult, { cancel: true }, 'tracker blocked when enabled');
  wr.before({ id: 3, url: 'https://example.com/app.js', method: 'GET' }, (r) => { cbResult = r; });
  assert.deepStrictEqual(cbResult, {});
  wr.completed({ id: 3, url: 'https://example.com/app.js', method: 'GET', statusCode: 200, resourceType: 'script' });
  wr.error({ id: 4, url: 'https://example.com/x', method: 'GET', error: 'net::ERR_FAILED' });
  st = await app.invoke(app.win, 'dev:state');
  assert.strictEqual(st.blockedTrackers, 1);
  assert.strictEqual(st.blockTrackers, true);
  assert.strictEqual(st.network[0].error, 'net::ERR_FAILED');
  assert.strictEqual(st.network[1].status, 200);
  assert.strictEqual(st.network[1].type, 'script');
  ok('dev network: requests logged, tracker blocking honors the setting');

  /* JS 主控台 / 頁面資訊 / 裝置模擬 */
  wc.results = [{ ok: true, text: 'Example' }];
  let r = await app.invoke(app.win, 'dev:eval', 'document.title');
  assert.strictEqual(r.result, 'Example');
  assert.ok(wc.executed[wc.executed.length - 1].includes('document.title'));
  wc.results = [{ url: 'https://example.com/', title: 'Example', localStorageKeys: [], sessionStorageKeys: [], cookieNames: [] }];
  app.ses.cookies.list = [{ name: 'a' }, { name: 'b' }];
  r = await app.invoke(app.win, 'dev:page-info');
  assert.strictEqual(r.info.title, 'Example');
  assert.strictEqual(r.cookieCount, 2);
  r = await app.invoke(app.win, 'dev:device', 'iphone');
  assert.strictEqual(r.preset, 'iphone');
  assert.strictEqual(wc.deviceEmulation.screenSize.width, 390);
  assert.strictEqual(wc.deviceEmulation.screenPosition, 'mobile');
  r = await app.invoke(app.win, 'dev:device', 'desktop');
  assert.strictEqual(wc.deviceEmulation, null);
  ok('dev tools: eval, page info with cookie count, device emulation presets');

  /* 下載管理:will-download → 存檔對話框 → 進度 → 完成 */
  const item = new EventEmitter();
  item.getFilename = () => 'file.zip';
  item.getURL = () => 'https://example.com/file.zip';
  item.getTotalBytes = () => 1000;
  item.getReceivedBytes = () => item.received || 0;
  item.getSavePath = () => item.savePath || '';
  item.pause = () => { item.paused = true; };
  item.resume = () => { item.resumed = true; };
  item.cancel = () => { item.cancelled = true; };
  item.setSavePath = (p) => { item.savePath = p; };
  app.dialogs.save = { canceled: false, filePath: '/tmp/downloads/file.zip' };
  const willDownload = app.ses.listeners['will-download'];
  assert.ok(willDownload, 'will-download handler registered');
  willDownload({}, item);
  await app.waitFor(() => item.resumed, 'download resumed after save dialog');
  assert.strictEqual(item.savePath, '/tmp/downloads/file.zip');
  let list = await app.invoke(app.win, 'downloads:list');
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].filename, 'file.zip');
  assert.strictEqual(list[0].state, 'progressing');
  item.received = 500;
  item.emit('updated', {}, 'progressing');
  list = await app.invoke(app.win, 'downloads:list');
  assert.strictEqual(list[0].received, 500);
  item.received = 1000;
  item.emit('done', {}, 'completed');
  list = await app.invoke(app.win, 'downloads:list');
  assert.strictEqual(list[0].state, 'completed');
  app.send(app.win, 'downloads:open-file', list[0].id);
  assert.ok(app.calls.openPath.includes('/tmp/downloads/file.zip'));
  app.send(app.win, 'downloads:show-folder', list[0].id);
  assert.strictEqual(app.calls.shownInFolder, '/tmp/downloads/file.zip');
  app.send(app.win, 'downloads:clear');
  list = await app.invoke(app.win, 'downloads:list');
  assert.strictEqual(list.length, 0, 'clear removes finished downloads');
  ok('downloads: save dialog, progress, completion, open file/folder, clear');

  console.log(`${checks} checks passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
