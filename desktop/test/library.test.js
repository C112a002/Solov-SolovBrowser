'use strict';
/* 書籤與歷史的純函式(lib/library.js)。不需要 Electron。 */
const assert = require('assert');
const L = require('../lib/library');

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok  ' + name); };
const NOW = Date.UTC(2026, 9, 25, 4, 0, 0);

t('urlKey: fragments are ignored, junk is rejected', () => {
  assert.strictEqual(L.urlKey('https://a.test/p?q=1#top'), L.urlKey('https://a.test/p?q=1#bottom'));
  assert.notStrictEqual(L.urlKey('https://a.test/p?q=1'), L.urlKey('https://a.test/p?q=2'));
  assert.strictEqual(L.urlKey('not a url'), '');
});

t('bookmarks: sanitize drops junk, dedupes by URL, fixes ids, keeps only web / file URLs', () => {
  const list = L.sanitizeBookmarks([
    { id: 'a', title: '  Hello \n world ', url: 'https://a.test/x#1', folder: '工作', icon: 'https://a.test/f.ico', added: 5 },
    { id: 'a', title: 'same id', url: 'https://b.test/' },
    { id: 'c', title: 'dup url', url: 'https://a.test/x#2' },
    { title: 'js', url: 'javascript:alert(1)' },
    { title: 'data', url: 'data:text/html,hi' },
    { title: 'file', url: 'file:///C:/docs/a.html' },
    { title: 'space', url: 'https://sp ace/' },
    { url: 'https://c.test/', icon: 'javascript:1' },
    'junk', null, 42,
  ], 1000);
  assert.deepStrictEqual(list.map((b) => b.url), ['https://a.test/x#1', 'https://b.test/', 'file:///C:/docs/a.html', 'https://c.test/']);
  assert.strictEqual(list[0].title, 'Hello world');
  assert.strictEqual(list[0].folder, '工作');
  assert.strictEqual(list[0].added, 5);
  assert.notStrictEqual(list[1].id, 'a', 'a repeated id is replaced');
  assert.strictEqual(new Set(list.map((b) => b.id)).size, list.length);
  assert.strictEqual(list[3].icon, '', 'non-web icon URL dropped');
  assert.strictEqual(list[3].title, 'c.test', 'title falls back to the host name');
  assert.strictEqual(list[3].added, 1000);
  assert.deepStrictEqual(L.sanitizeBookmarks(list), list, 'idempotent');
  assert.deepStrictEqual(L.sanitizeBookmarks('nope'), []);
});

t('bookmarks: add (newest first, no duplicates, bad URLs refused), update, remove', () => {
  let r = L.addBookmark([], { title: 'A', url: 'https://a.test/' }, 1);
  assert.strictEqual(r.added, true);
  const a = r.bookmark;
  r = L.addBookmark(r.list, { title: 'B', url: 'https://b.test/', folder: 'x' }, 2);
  assert.deepStrictEqual(r.list.map((b) => b.title), ['B', 'A']);
  const again = L.addBookmark(r.list, { title: 'A2', url: 'https://a.test/#frag' }, 3);
  assert.strictEqual(again.added, false);
  assert.strictEqual(again.bookmark.id, a.id);
  assert.strictEqual(again.list, r.list);
  assert.strictEqual(L.addBookmark(r.list, { url: 'ftp://x/' }).bookmark, null);
  assert.strictEqual(L.addBookmark(r.list, { url: 'javascript:1' }).added, false);

  const u = L.updateBookmark(r.list, a.id, { title: '  新名稱 ', folder: '資料夾', url: 'https://a.test/new' });
  assert.deepStrictEqual([u.bookmark.title, u.bookmark.folder, u.bookmark.url], ['新名稱', '資料夾', 'https://a.test/new']);
  assert.strictEqual(r.list.find((b) => b.id === a.id).title, 'A', 'the original list is not mutated');
  assert.throws(() => L.updateBookmark(r.list, a.id, { url: 'https://b.test/' }), /相同網址/);
  assert.throws(() => L.updateBookmark(r.list, a.id, { url: 'javascript:1' }), /http/);
  assert.strictEqual(L.updateBookmark(r.list, 'nope', { title: 'x' }).bookmark, null);
  assert.strictEqual(L.updateBookmark(r.list, a.id, { title: '   ' }).bookmark.title, 'a.test', 'empty title → host');
  assert.deepStrictEqual(L.removeBookmark(r.list, a.id).map((b) => b.title), ['B']);
  assert.strictEqual(L.findBookmark(r.list, 'https://b.test/#x').title, 'B');
});

t('history: record (upsert, move to front, count visits), title back-fill, only web pages', () => {
  const h = [];
  assert.strictEqual(L.recordVisit(h, { url: 'https://a.test/', title: 'A' }, 100), true);
  assert.strictEqual(L.recordVisit(h, { url: 'https://b.test/', title: '' }, 200), true);
  assert.strictEqual(L.recordVisit(h, { url: 'https://a.test/#x', title: '' }, 300), true, 'same page, other fragment = same entry');
  assert.deepStrictEqual(h.map((x) => [x.url, x.title, x.last, x.visits]), [['https://a.test/#x', 'A', 300, 2], ['https://b.test/', '', 200, 1]]);
  assert.strictEqual(L.setHistoryTitle(h, 'https://b.test/', 'B 標題'), true);
  assert.strictEqual(h[1].title, 'B 標題');
  assert.strictEqual(h[1].visits, 1, 'back-filling a title does not count as a visit');
  assert.strictEqual(L.setHistoryTitle(h, 'https://b.test/', 'B 標題'), false);
  assert.strictEqual(L.setHistoryTitle(h, 'https://zzz.test/', 'x'), false);
  for (const bad of ['file:///C:/a.html', 'about:blank', 'chrome-error://chromewebdata/', 'javascript:1', '', 'https://sp ace/']) {
    assert.strictEqual(L.recordVisit(h, { url: bad, title: 'x' }, 400), false, bad);
  }
  assert.strictEqual(h.length, 2);
});

t('history: cap drops the oldest, retention days, remove one, clear since', () => {
  const h = [];
  for (let i = 0; i < 12; i++) L.recordVisit(h, { url: `https://s${i}.test/`, title: String(i) }, 1000 + i, 10);
  assert.strictEqual(h.length, 10);
  assert.strictEqual(h[0].title, '11');
  assert.strictEqual(h[9].title, '2');

  const DAY = L.DAY;
  const old = [{ url: 'https://old.test/', title: '', last: NOW - 100 * DAY, visits: 1 },
    { url: 'https://mid.test/', title: '', last: NOW - 40 * DAY, visits: 1 },
    { url: 'https://new.test/', title: '', last: NOW - DAY, visits: 1 }];
  const a = old.map((x) => Object.assign({}, x));
  assert.strictEqual(L.pruneHistory(a, 90, NOW), 1);
  assert.deepStrictEqual(a.map((x) => x.url), ['https://mid.test/', 'https://new.test/']);
  assert.strictEqual(L.pruneHistory(a, 0, NOW), 0, '0 = keep forever');
  assert.strictEqual(a.length, 2);

  const b = old.map((x) => Object.assign({}, x));
  assert.strictEqual(L.removeHistoryUrl(b, 'https://mid.test/#z'), 1);
  assert.strictEqual(b.length, 2);
  const c = old.map((x) => Object.assign({}, x));
  assert.strictEqual(L.clearHistorySince(c, NOW - 50 * DAY), 2, 'everything last seen after the cutoff goes (40 days ago and yesterday)');
  assert.deepStrictEqual(c.map((x) => x.url), ['https://old.test/']);
  assert.strictEqual(L.clearHistorySince(c, 0), 1, 'since = 0 clears everything');
  assert.strictEqual(c.length, 0);
  assert.strictEqual(L.startOfDay(NOW) <= NOW && NOW - L.startOfDay(NOW) < DAY, true);
});

t('history: sanitize sorts newest first, dedupes and caps', () => {
  const h = L.sanitizeHistory([
    { url: 'https://a.test/', title: 'a', last: 1, visits: 3 },
    { url: 'https://b.test/', title: 'b', last: 5, visits: 0 },
    { url: 'https://a.test/#x', title: 'dup', last: 9, visits: 1 },
    { url: 'file:///x', last: 1 }, { url: 'javascript:1' }, 'junk',
  ]);
  assert.deepStrictEqual(h.map((x) => x.url), ['https://b.test/', 'https://a.test/']);
  assert.strictEqual(h[0].visits, 1, 'visits is at least 1');
  assert.strictEqual(L.sanitizeHistory(Array.from({ length: 30 }, (_, i) => ({ url: `https://x${i}.test/`, last: i })), 5).length, 5);
  assert.deepStrictEqual(L.sanitizeHistory(h), h, 'idempotent');
});

t('search: every word must match title, URL or folder (case-insensitive)', () => {
  const items = [
    { title: 'GitHub 首頁', url: 'https://github.com/', folder: '工作' },
    { title: '維基百科', url: 'https://zh.wikipedia.org/wiki/Foo', folder: '' },
    { title: 'Example', url: 'https://example.com/github-clone', folder: '' },
  ];
  assert.strictEqual(L.search(items, '').length, 3);
  assert.deepStrictEqual(L.search(items, 'GITHUB').map((x) => x.title), ['GitHub 首頁', 'Example']);
  assert.deepStrictEqual(L.search(items, 'github 工作').map((x) => x.title), ['GitHub 首頁']);
  assert.deepStrictEqual(L.search(items, 'wiki  foo').map((x) => x.title), ['維基百科']);
  assert.strictEqual(L.search(items, 'nothing').length, 0);
  assert.strictEqual(L.search(items, '', 2).length, 2);
});

t('import / export: Netscape HTML round-trips, nested folders flatten, entities decode, junk is ignored', () => {
  const list = L.sanitizeBookmarks([
    { id: 'n2', title: 'Tom & "Jerry" <b>', url: 'https://a.test/?a=1&b=2', folder: '卡通', added: 2000000 },
    { id: 'n1', title: 'Plain', url: 'https://b.test/', added: 1000000 },
    { id: 'n0', title: 'In folder', url: 'https://c.test/', folder: '卡通', added: 500000 },
  ]);
  const html = L.toNetscapeHtml(list);
  assert(html.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>'));
  assert(html.includes('&amp;b=2') && html.includes('&lt;b&gt;'), 'escaped');
  const back = L.parseNetscapeHtml(html);
  assert.deepStrictEqual(back.map((b) => [b.title, b.url, b.folder]), [
    ['In folder', 'https://c.test/', '卡通'],
    ['Tom & "Jerry" <b>', 'https://a.test/?a=1&b=2', '卡通'],
    ['Plain', 'https://b.test/', ''],
  ]);
  assert.strictEqual(back[1].added, 2000000);
  const merged = L.mergeBookmarks([], back, 1);
  assert.deepStrictEqual(merged.list.map((b) => b.title), ['Plain', 'Tom & "Jerry" <b>', 'In folder'], 'same order as the original list (newest first) after a round trip');
  assert.strictEqual(merged.added, 3);

  const chrome = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
  <DL><p>
    <DT><H3>News</H3>
    <DL><p>
      <DT><A HREF="https://n.test/a" ADD_DATE="1700000000" ICON="data:image/png;base64,AAAA">News &#38; more</A>
    </DL><p>
    <DT><A HREF='https://n.test/b'>Single quoted</A>
    <DT><A HREF="javascript:alert(1)">bad</A>
    <DT><A HREF="https://n.test/c">
  </DL><p>
  <DT><A HREF="https://top.test/">Top</A>
</DL><p>`;
  const items = L.parseNetscapeHtml(chrome);
  assert.deepStrictEqual(items.map((i) => [i.title, i.url, i.folder]), [
    ['News & more', 'https://n.test/a', 'Bookmarks bar / News'],
    ['Single quoted', 'https://n.test/b', 'Bookmarks bar'],
    ['bad', 'javascript:alert(1)', 'Bookmarks bar'],
    ['', 'https://n.test/c', 'Bookmarks bar'], // 少了 </A>:不會把下一筆吞掉
    ['Top', 'https://top.test/', ''],
  ]);
  assert.strictEqual(items[0].added, 1700000000000);
  const m = L.mergeBookmarks([], items, 1);
  assert.strictEqual(m.added, 4, 'the javascript: link is not imported');
  assert.strictEqual(m.skipped, 1);
  assert.deepStrictEqual(L.parseNetscapeHtml('hello <a>no href</a> <dl></dl>'), []);
  assert.deepStrictEqual(L.parseNetscapeHtml(null), []);
});

console.log(`\n${n} checks passed`);
