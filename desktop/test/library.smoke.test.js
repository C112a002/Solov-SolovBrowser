'use strict';
/* 書籤與歷史:用「假的 electron 模組」把 main.js 實際跑起來(記錄瀏覽、IPC、快速鍵、存檔、還原),
 * 另外驗證舊設定檔(1.2.x)升級時時鐘與預設標題會換成新的預設。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { startApp } = require('./helpers/fakeapp');

let checks = 0;
const ok = (name) => { checks++; console.log('  ok  ' + name); };

/** 讓使用中的分頁「導覽到」某個網址(和真的一樣:先有網址,再有 did-navigate,標題晚一點才到) */
function visit(app, url, title) {
  const wc = app.activeWC();
  wc._url = url;
  wc._title = title || '';
  wc.emit('did-navigate');
  if (title) wc.emit('page-title-updated', {}, title);
  return wc;
}
const hist = async (app, query) => (await app.invoke(app.win, 'library:history', { query, limit: 100 }));
const marks = (app) => app.invoke(app.win, 'library:bookmarks');
const activeTabState = (app) => { const st = app.state(); return st.tabs.find((t) => t.id === st.activeId); };

(async () => {
  /* ───────── 歷史 ───────── */
  let app = await startApp();
  let r = await hist(app, '');
  assert.deepStrictEqual(r.items, [], 'a new tab page leaves no history');
  assert.strictEqual(r.enabled, true);
  assert.strictEqual(r.days, 90);

  visit(app, 'https://example.com/', 'Example 範例');
  visit(app, 'https://example.com/', 'Example 範例'); // 重新整理:同一頁不重複記
  visit(app, 'https://example.com/#section', 'Example 範例'); // 同一頁的另一個錨點也一樣
  visit(app, 'https://news.test/a?x=1', '新聞 A');
  r = await hist(app, '');
  assert.deepStrictEqual(r.items.map((x) => [x.url, x.title, x.visits]), [['https://news.test/a?x=1', '新聞 A', 1], ['https://example.com/', 'Example 範例', 1]]);
  visit(app, 'https://example.com/', 'Example 範例'); // 從別頁回來:算又看了一次,而且移到最前面
  r = await hist(app, '');
  assert.deepStrictEqual(r.items.map((x) => [x.url, x.visits]), [['https://example.com/', 2], ['https://news.test/a?x=1', 1]]);
  assert.deepStrictEqual((await hist(app, 'news 新聞')).items.map((x) => x.url), ['https://news.test/a?x=1']);
  assert.strictEqual((await hist(app, 'zzz')).total, 0);
  ok('history: one entry per page, reloads / anchors do not repeat, a return visit counts and moves it to the top, search works');

  const wc = app.activeWC();
  wc._url = 'https://late.test/'; wc.emit('did-navigate'); // 標題還沒來
  assert.strictEqual((await hist(app, 'late')).items[0].title, '');
  wc._title = '晚到的標題'; wc.emit('page-title-updated', {}, '晚到的標題');
  assert.strictEqual((await hist(app, 'late')).items[0].title, '晚到的標題');
  assert.strictEqual((await hist(app, 'late')).items[0].visits, 1, 'a late title is not another visit');
  for (const bad of ['file:///C:/x.html', 'about:blank', 'chrome-error://chromewebdata/', 'javascript:1']) {
    wc._url = bad; wc.emit('did-navigate');
  }
  assert.strictEqual((await hist(app, '')).total, 3);
  ok('history: a title that arrives late is filled in; file:, about:, error pages are not recorded');

  app.send(app.win, 'history:remove', 'https://late.test/');
  assert.strictEqual((await hist(app, '')).total, 2);
  wc._url = 'https://late.test/'; wc.emit('did-navigate');
  assert.strictEqual((await hist(app, 'late')).total, 1, 'after removing a page, visiting it again records it again');
  app.dialogs.box = { response: 1 }; // 取消
  assert.deepStrictEqual(await app.invoke(app.win, 'history:clear', 'all'), { canceled: true });
  assert.strictEqual((await hist(app, '')).total, 3);
  app.dialogs.box = { response: 0 };
  const cleared = await app.invoke(app.win, 'history:clear', 'today');
  assert.strictEqual(cleared.removed, 3);
  assert.strictEqual((await hist(app, '')).total, 0);
  ok('history: remove one, clear (asks first; cancel changes nothing)');

  // 關閉記錄
  await app.invoke(app.win, 'settings:update', { browsing: { historyEnabled: false } });
  visit(app, 'https://private.test/', '不要記');
  assert.strictEqual((await hist(app, '')).total, 0);
  assert.strictEqual((await hist(app, '')).enabled, false);
  await app.invoke(app.win, 'settings:update', { browsing: { historyEnabled: true } });
  visit(app, 'https://private.test/other', '要記');
  assert.strictEqual((await hist(app, '')).total, 1);
  ok('history: switching recording off stops it (and on resumes it)');

  // 設定:清除瀏覽資料
  app.dialogs.box = { response: 0 };
  const cd = await app.invoke(app.win, 'settings:clear-data', ['history']);
  assert.deepStrictEqual(cd.cleared, ['瀏覽歷史']);
  assert.strictEqual((await hist(app, '')).total, 0);
  ok('history: "clear browsing data" can clear history');

  /* ───────── 書籤 ───────── */
  app = await startApp();
  assert.strictEqual(activeTabState(app).bookmarkable, false, 'the new-tab page cannot be bookmarked');
  assert.deepStrictEqual(await app.invoke(app.win, 'bookmarks:toggle'), { ok: false });
  assert(app.lastSent(app.win, 'note').includes('不能加入書籤'));
  visit(app, 'https://example.com/page', 'Example 頁面');
  app.activeWC()._url = 'https://example.com/page';
  await app.flush(80);
  assert.deepStrictEqual([activeTabState(app).bookmarkable, activeTabState(app).bookmarked], [true, false]);
  assert.deepStrictEqual(await app.invoke(app.win, 'bookmarks:toggle'), { ok: true, bookmarked: true });
  await app.flush(80);
  assert.strictEqual(activeTabState(app).bookmarked, true, 'the star is filled');
  let list = await marks(app);
  assert.deepStrictEqual(list.map((b) => [b.title, b.url]), [['Example 頁面', 'https://example.com/page']]);
  assert.deepStrictEqual(await app.invoke(app.win, 'bookmarks:toggle'), { ok: true, bookmarked: false });
  assert.strictEqual((await marks(app)).length, 0);
  await app.flush(80);
  assert.strictEqual(activeTabState(app).bookmarked, false);
  ok('bookmarks: the star adds / removes the current page; new-tab page and non-web pages are refused');

  // 快速鍵:Ctrl+D、Ctrl+Shift+O、Ctrl+H
  assert.strictEqual(app.press(app.activeWC(), { key: 'd', control: true }), true);
  assert.strictEqual((await marks(app)).length, 1);
  app.press(app.activeWC(), { key: 'O', control: true, shift: true });
  await app.flush(30);
  assert.deepStrictEqual([app.state().panelOpen, app.state().panelMode], [true, 'bookmarks']);
  app.press(app.activeWC(), { key: 'h', control: true });
  await app.flush(30);
  assert.deepStrictEqual([app.state().panelOpen, app.state().panelMode], [true, 'history']);
  app.press(app.activeWC(), { key: 'h', control: true });
  await app.flush(30);
  assert.strictEqual(app.state().panelOpen, false);
  app.send(app.win, 'panel:toggle', 'bookmarks'); await app.flush(30);
  assert.strictEqual(app.state().panelMode, 'bookmarks');
  app.send(app.win, 'panel:set', true, 'nonsense'); await app.flush(30);
  assert.strictEqual(app.state().panelMode, 'bookmarks', 'an unknown panel mode is ignored');
  app.send(app.win, 'panel:set', false); await app.flush(30);
  ok('shortcuts: Ctrl+D toggles the bookmark, Ctrl+Shift+O / Ctrl+H open and close their panel');

  // 編輯
  const id = (await marks(app))[0].id;
  const edited = await app.invoke(app.win, 'bookmarks:update', id, { title: '  新名稱 ', folder: '工作', url: 'https://example.com/page2' });
  assert.deepStrictEqual([edited.title, edited.folder, edited.url], ['新名稱', '工作', 'https://example.com/page2']);
  await assert.rejects(app.invoke(app.win, 'bookmarks:update', id, { url: 'javascript:alert(1)' }), /http/);
  await assert.rejects(app.invoke(app.win, 'bookmarks:update', 'nope', { title: 'x' }), /找不到/);
  visit(app, 'https://second.test/', '第二個');
  app.activeWC()._url = 'https://second.test/';
  await app.invoke(app.win, 'bookmarks:toggle');
  await assert.rejects(app.invoke(app.win, 'bookmarks:update', id, { url: 'https://second.test/#frag' }), /相同網址/);
  ok('bookmarks: edit title / folder / URL; bad or duplicate URLs and unknown ids are refused');

  // 開啟
  const tabsBefore = app.win.children.length;
  app.send(app.win, 'library:open', 'https://opened.test/here', 'current');
  assert.strictEqual(app.activeWC().loaded.slice(-1)[0], 'https://opened.test/here');
  app.send(app.win, 'library:open', 'https://opened.test/new', 'new');
  await app.flush(40);
  assert.strictEqual(app.win.children.length, tabsBefore + 1);
  assert.strictEqual(app.activeWC().loaded.slice(-1)[0], 'https://opened.test/new', 'a new tab becomes the active one');
  const activeBefore = app.state().activeId;
  app.send(app.win, 'library:open', 'https://opened.test/bg', 'background');
  await app.flush(40);
  assert.strictEqual(app.win.children.length, tabsBefore + 2);
  assert.strictEqual(app.state().activeId, activeBefore, 'a background tab does not steal focus');
  app.send(app.win, 'library:open', 'javascript:alert(1)', 'new');
  app.send(app.win, 'library:open', 'ftp://x/', 'current');
  await app.flush(30);
  assert.strictEqual(app.win.children.length, tabsBefore + 2, 'non-web URLs are never opened');
  ok('open from the panel: current tab / new tab / background tab; javascript: and ftp: are refused');

  // 右鍵選單
  const tabId = app.state().activeId;
  app.send(app.win, 'tab:menu', tabId);
  const tabMenu = app.calls.menus[app.calls.menus.length - 1];
  const item = tabMenu.find((i) => i.label === '加入書籤' || i.label === '移除書籤');
  assert(item, 'the tab menu has a bookmark item');
  const page = app.activeWC();
  page.emit('context-menu', {}, { linkURL: 'https://link.test/x', linkText: '連結文字', editFlags: {}, x: 0, y: 0 });
  const ctxMenu = app.calls.menus[app.calls.menus.length - 1];
  const linkItem = ctxMenu.find((i) => i.label === '將連結加入書籤');
  assert(linkItem && linkItem.enabled, 'link menu offers to bookmark the link');
  linkItem.click();
  assert((await marks(app)).some((b) => b.url === 'https://link.test/x' && b.title === '連結文字'));
  page.emit('context-menu', {}, { linkURL: 'https://link.test/x', editFlags: {}, x: 0, y: 0 });
  assert.strictEqual(app.calls.menus[app.calls.menus.length - 1].find((i) => i.label === '將連結加入書籤').enabled, false, 'already bookmarked → disabled');
  ok('context menus: tab menu and link menu can bookmark');

  // 匯出 / 匯入
  const out = path.join(app.tmp, 'out', 'bookmarks.html');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  app.dialogs.save = { canceled: false, filePath: out };
  const exp = await app.invoke(app.win, 'bookmarks:export');
  assert.strictEqual(exp.ok, true);
  const html = fs.readFileSync(out, 'utf8');
  assert(html.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>') && html.includes('https://link.test/x') && html.includes('新名稱'));
  const before = (await marks(app)).length;
  app.dialogs.open = { canceled: false, filePaths: [out] };
  const again = await app.invoke(app.win, 'bookmarks:import');
  assert.deepStrictEqual([again.added, again.skipped], [0, before], 'importing what is already there adds nothing');
  const foreign = path.join(app.tmp, 'out', 'chrome.html');
  fs.writeFileSync(foreign, '<DL><p><DT><H3>新聞</H3><DL><p><DT><A HREF="https://n1.test/">N1</A><DT><A HREF="https://n2.test/">N2</A></DL><p></DL><p>');
  app.dialogs.open = { canceled: false, filePaths: [foreign] };
  const imp = await app.invoke(app.win, 'bookmarks:import');
  assert.deepStrictEqual([imp.added, imp.skipped], [2, 0]);
  assert.deepStrictEqual((await marks(app)).filter((b) => b.folder === '新聞').map((b) => b.title).sort(), ['N1', 'N2']);
  const empty = path.join(app.tmp, 'out', 'empty.html');
  fs.writeFileSync(empty, '<html>nothing</html>');
  app.dialogs.open = { canceled: false, filePaths: [empty] };
  await assert.rejects(app.invoke(app.win, 'bookmarks:import'), /找不到任何書籤/);
  app.dialogs.open = { canceled: true, filePaths: [] };
  assert.deepStrictEqual(await app.invoke(app.win, 'bookmarks:import'), { canceled: true });
  ok('bookmarks: export to Netscape HTML, import (dedupes, keeps folders), empty / cancelled files handled');

  // 存檔、重新開啟
  app.electron.app.emit('before-quit');
  const saved = JSON.parse(fs.readFileSync(path.join(app.userData, 'bookmarks.json'), 'utf8'));
  assert(Array.isArray(saved) && saved.length === before + 2);
  assert(fs.existsSync(path.join(app.userData, 'history.json')));
  ok('bookmarks / history are written to bookmarks.json / history.json when the browser closes');

  /* ───────── 讀檔:壞資料、保留天數 ───────── */
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  app = await startApp({
    files: {
      'userData/bookmarks.json': [
        { id: 'a', title: 'Good', url: 'https://good.test/', folder: '工作', added: 1 },
        { id: 'a', title: 'dup id', url: 'https://good2.test/' },
        { title: 'bad', url: 'javascript:alert(1)' }, 'junk', null,
      ],
      'userData/history.json': [
        { url: 'https://fresh.test/', title: '新', last: now - DAY, visits: 3 },
        { url: 'https://stale.test/', title: '舊', last: now - 200 * DAY, visits: 1 },
        { url: 'file:///C:/secret.html', title: 'file', last: now },
        { url: 'javascript:1', last: now },
      ],
    },
  });
  list = await marks(app);
  assert.deepStrictEqual(list.map((b) => b.url), ['https://good.test/', 'https://good2.test/']);
  assert.strictEqual(new Set(list.map((b) => b.id)).size, 2);
  assert.deepStrictEqual((await hist(app, '')).items.map((x) => x.url), ['https://fresh.test/'], 'stale (> 90 days) and non-web entries are dropped on load');
  await app.invoke(app.win, 'settings:update', { browsing: { historyDays: 0 } });
  assert.strictEqual((await hist(app, '')).days, 0);
  ok('loading: junk bookmarks are dropped, ids repaired, history older than the retention time is pruned');

  app = await startApp({ files: { 'userData/bookmarks.json': '{ not json', 'userData/history.json': '###' } });
  assert.deepStrictEqual(await marks(app), []);
  assert.strictEqual((await hist(app, '')).total, 0);
  ok('loading: unreadable bookmark / history files start empty instead of crashing');

  // 其他分頁(網頁)不能碰這些 IPC
  const webWC = app.win.children[0].webContents;
  for (const ch of ['library:bookmarks', 'library:history', 'bookmarks:toggle', 'bookmarks:export', 'history:clear']) {
    app.dialogs.box = { response: 0 };
    await assert.rejects(Promise.resolve().then(() => app.invokeFrom(webWC, ch, {})), undefined, ch + ' must reject a web page sender');
  }
  const nTabs = app.win.children.length;
  app.sendFrom(webWC, 'library:open', 'https://evil.test/', 'new');
  app.sendFrom(webWC, 'history:remove', 'https://fresh.test/');
  app.sendFrom(webWC, 'bookmarks:remove', 'a');
  await app.flush(30);
  assert.strictEqual(app.win.children.length, nTabs);
  ok('security: web pages cannot call the bookmark / history channels');

  /* ───────── 升級舊設定(1.2.x):時鐘與預設標題 ───────── */
  const getNt = async (a) => (await a.invoke(a.win, 'settings:get')).settings.newtab;
  app = await startApp({ files: { 'userData/settings.json': { version: 1, newtab: { showClock: false, title: '索洛夫瀏覽器', subtitle: '同一個畫面,同時看很多個分頁。', theme: undefined, bg: { mode: 'default' } } } } });
  let nt = await getNt(app);
  assert.deepStrictEqual([nt.showClock, nt.title, nt.subtitle, nt.theme], [true, 'Hi Solov', '我的起始頁', 'custom']);
  await app.invoke(app.win, 'settings:update', { newtab: { title: '再改一次' } });
  await app.flush(450);
  assert.strictEqual(app.settingsOnDisk().version, 2, 'the file is saved with the new version');
  assert.strictEqual(app.settingsOnDisk().newtab.showClock, true);
  ok('upgrade: a 1.2.x settings.json (clock off, old default title) gets the new defaults');

  app = await startApp({ files: { 'userData/settings.json': { version: 1, newtab: { showClock: false, title: '我自己的標題', subtitle: '我的副標題' } } } });
  nt = await getNt(app);
  assert.deepStrictEqual([nt.showClock, nt.title, nt.subtitle], [true, '我自己的標題', '我的副標題'], 'a title the user wrote is kept');
  app = await startApp({ files: { 'userData/settings.json': { version: 2, newtab: { showClock: false, title: '索洛夫瀏覽器' } } } });
  nt = await getNt(app);
  assert.deepStrictEqual([nt.showClock, nt.title], [false, '索洛夫瀏覽器'], 'once saved by the new version, the user\'s own choices are never touched again');
  ok('upgrade: user-written titles are kept; settings saved by the new version are left alone');

  console.log(`\n${checks} checks passed`);
  process.exit(0);
})().catch((e) => { console.error('\nFAILED:', e); process.exit(1); });
