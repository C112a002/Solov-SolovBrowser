'use strict';

/**
 * 書籤與瀏覽歷史:資料的驗證、去重、搜尋、保留天數、匯出入。純函式,不依賴 Electron。
 *
 * 書籤 = [{ id, title, url, folder, icon, added }](新的在前;同一個網址只會有一筆)
 * 歷史 = [{ url, title, last, visits }](最近看的在前;同一個網址只有一筆,visits 是累計次數)
 *
 * 所有進來的資料(檔案、匯入、介面送來的修改)都要先經過 sanitize*(),
 * 所以其他程式碼可以放心假設清單一定是完整、合法、在範圍內的。
 */

const MAX_BOOKMARKS = 5000;
const MAX_HISTORY = 10000;
const DAY = 24 * 60 * 60 * 1000;

const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** 單行文字:去掉控制字元與頭尾空白、限制長度 */
function text(v, max) {
  // eslint-disable-next-line no-control-regex
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** 網址:只收 http / https(書籤再多收 file),不能有空白 / 控制字元;不合格回傳 '' */
function cleanUrl(v, schemes, max) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!s || s.length > (max || 2000)) return '';
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  if (!m || schemes.indexOf(m[1].toLowerCase()) < 0) return '';
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(s)) return '';
  return s;
}

/** 比對用的網址:去掉 # 之後的部分(同一頁的不同錨點算同一個網址);無法解析回傳 '' */
function urlKey(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch (_) {
    return '';
  }
}

/** 清單裡每一筆的比對網址(解析網址不便宜,清單有上萬筆時每次導覽都重算太慢,所以快取起來;網址變了會重算) */
const keyCache = new WeakMap();
function entryKey(e) {
  const c = keyCache.get(e);
  if (c && c.url === e.url) return c.key;
  const key = urlKey(e.url);
  keyCache.set(e, { url: e.url, key });
  return key;
}

const bookmarkUrl = (v) => cleanUrl(v, ['http', 'https', 'file'], 2000);
const historyUrl = (v) => cleanUrl(v, ['http', 'https'], 2000);
const iconUrl = (v) => cleanUrl(v, ['http', 'https'], 1000);

function makeId() {
  return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

const num = (v, def) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : def);

/* ───────────────────────── 書籤 ───────────────────────── */

/** 任何輸入 → 合法的書籤清單(壞掉的項目丟掉、網址重複的只留第一筆、id 重複會重新配) */
function sanitizeBookmarks(raw, now) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  const keys = new Set();
  const ids = new Set();
  const t = now == null ? Date.now() : now;
  for (const b of raw) {
    if (out.length >= MAX_BOOKMARKS) break;
    if (!isPlain(b)) continue;
    const url = bookmarkUrl(b.url);
    const key = url && urlKey(url);
    if (!key || keys.has(key)) continue;
    keys.add(key);
    let id = typeof b.id === 'string' && /^[\w-]{1,40}$/.test(b.id) ? b.id : '';
    while (!id || ids.has(id)) id = makeId();
    ids.add(id);
    out.push({
      id,
      title: text(b.title, 200) || hostOf(url),
      url,
      folder: text(b.folder, 60),
      icon: iconUrl(b.icon),
      added: num(b.added, t),
    });
  }
  return out;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./i, '') || url;
  } catch (_) {
    return url;
  }
}

const findBookmark = (list, url) => {
  const key = urlKey(url);
  return key ? list.find((b) => entryKey(b) === key) || null : null;
};

/**
 * 加入書籤。已經有同一個網址的就不會重複加。
 * @returns {{ list: Array, bookmark: object|null, added: boolean }}  bookmark = null 表示網址不能加成書籤
 */
function addBookmark(list, input, now) {
  const url = bookmarkUrl(input && input.url);
  if (!url) return { list, bookmark: null, added: false };
  const existing = findBookmark(list, url);
  if (existing) return { list, bookmark: existing, added: false };
  if (list.length >= MAX_BOOKMARKS) throw new Error(`書籤太多了(上限 ${MAX_BOOKMARKS} 個)。`);
  const bookmark = {
    id: makeId(),
    title: text(input.title, 200) || hostOf(url),
    url,
    folder: text(input.folder, 60),
    icon: iconUrl(input.icon),
    added: now == null ? Date.now() : now,
  };
  return { list: [bookmark].concat(list), bookmark, added: true };
}

const removeBookmark = (list, id) => list.filter((b) => b.id !== id);

/** 修改書籤的名稱 / 網址 / 資料夾;網址不合格或和別的書籤重複會丟出錯誤 */
function updateBookmark(list, id, patch) {
  const i = list.findIndex((b) => b.id === id);
  if (i < 0) return { list, bookmark: null };
  const p = isPlain(patch) ? patch : {};
  const cur = list[i];
  const next = Object.assign({}, cur);
  if (p.url !== undefined) {
    const url = bookmarkUrl(p.url);
    if (!url) throw new Error('網址要以 http://、https:// 或 file:// 開頭,而且不能有空白。');
    const dup = findBookmark(list, url);
    if (dup && dup.id !== id) throw new Error('已經有相同網址的書籤了。');
    next.url = url;
  }
  if (p.title !== undefined) next.title = text(p.title, 200) || hostOf(next.url);
  if (p.folder !== undefined) next.folder = text(p.folder, 60);
  const out = list.slice();
  out[i] = next;
  return { list: out, bookmark: next };
}

/** 把匯入的項目併進清單(網址已經有的略過) */
function mergeBookmarks(list, items, now) {
  let cur = list;
  let added = 0;
  let skipped = 0;
  for (const it of items) {
    if (cur.length >= MAX_BOOKMARKS) { skipped += 1; continue; }
    const r = addBookmark(cur, it, it && it.added != null ? it.added : now);
    if (r.added) { cur = r.list; added += 1; } else { skipped += 1; }
  }
  return { list: cur, added, skipped };
}

/* ───────────────────────── 歷史 ───────────────────────── */

/** 任何輸入 → 合法的歷史清單(最近看的在前、網址不重複、不超過上限) */
function sanitizeHistory(raw, max) {
  const out = [];
  if (!Array.isArray(raw)) return out;
  const keys = new Set();
  for (const h of raw) {
    if (!isPlain(h)) continue;
    const url = historyUrl(h.url);
    const key = url && urlKey(url);
    if (!key || keys.has(key)) continue;
    keys.add(key);
    out.push({
      url,
      title: text(h.title, 200),
      last: num(h.last, 0),
      visits: Math.max(1, num(h.visits, 1)),
    });
  }
  out.sort((a, b) => b.last - a.last);
  return out.slice(0, max || MAX_HISTORY);
}

/**
 * 記一次瀏覽(直接改傳進來的清單,回傳是不是真的記了)。
 * 只記 http / https;已經有的網址:更新時間、次數 +1、移到最前面;超過上限時丟掉最舊的。
 */
function recordVisit(list, visit, now, max) {
  const url = historyUrl(visit && visit.url);
  const key = url && urlKey(url);
  if (!key) return false;
  const i = list.findIndex((h) => entryKey(h) === key);
  let entry;
  if (i >= 0) {
    entry = list.splice(i, 1)[0];
    entry.visits += 1;
    entry.url = url;
  } else {
    entry = { url, title: '', last: 0, visits: 1 };
  }
  const title = text(visit.title, 200);
  if (title) entry.title = title;
  entry.last = now == null ? Date.now() : now;
  list.unshift(entry);
  const cap = max || MAX_HISTORY;
  if (list.length > cap) list.length = cap;
  return true;
}

/** 頁面標題晚一點才出來:補上標題,不增加次數、不改時間。回傳有沒有改到 */
function setHistoryTitle(list, url, title) {
  const key = urlKey(url);
  const t = text(title, 200);
  if (!key || !t) return false;
  const h = list.find((x) => entryKey(x) === key);
  if (!h || h.title === t) return false;
  h.title = t;
  return true;
}

/** 刪掉 days 天以前就沒再看過的項目(0 = 永久保留)。回傳刪掉幾筆 */
function pruneHistory(list, days, now) {
  if (!(days > 0)) return 0;
  const cutoff = (now == null ? Date.now() : now) - days * DAY;
  let removed = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].last < cutoff) { list.splice(i, 1); removed += 1; }
  }
  return removed;
}

function removeHistoryUrl(list, url) {
  const key = urlKey(url);
  if (!key) return 0;
  let removed = 0;
  for (let i = list.length - 1; i >= 0; i--) {
    if (entryKey(list[i]) === key) { list.splice(i, 1); removed += 1; }
  }
  return removed;
}

/** 刪掉「最近一次瀏覽在 since 之後」的項目;since = 0 就是全部。回傳刪掉幾筆 */
function clearHistorySince(list, since) {
  const before = list.length;
  const keep = list.filter((h) => h.last < since);
  list.length = 0;
  keep.forEach((h) => list.push(h));
  return before - list.length;
}

/** 今天 0 點(本地時間)的時間戳 */
function startOfDay(now) {
  const d = new Date(now == null ? Date.now() : now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/* ───────────────────────── 搜尋 ───────────────────────── */

/** 空白分隔的關鍵字,每一個都要出現在「標題 + 網址 + 資料夾」裡(不分大小寫) */
function search(items, query, limit) {
  const words = String(query == null ? '' : query).toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  const max = limit > 0 ? limit : Infinity;
  for (const it of items) {
    if (out.length >= max) break;
    if (words.length) {
      const hay = ((it.title || '') + ' ' + it.url + ' ' + (it.folder || '')).toLowerCase();
      if (!words.every((w) => hay.indexOf(w) >= 0)) continue;
    }
    out.push(it);
  }
  return out;
}

/* ───────────────────────── 匯出入(Netscape 書籤 HTML,所有瀏覽器都讀得懂) ───────────────────────── */

const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function unescHtml(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeChar(parseInt(d, 10)))
    .replace(/&quot;/gi, '"').replace(/&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&');
}
function safeChar(n) {
  try {
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  } catch (_) {
    return '';
  }
}

function toNetscapeHtml(list) {
  const line = (b, pad) => `${pad}<DT><A HREF="${escHtml(b.url)}" ADD_DATE="${Math.floor(b.added / 1000)}">${escHtml(b.title)}</A>`;
  const folders = new Map();
  const loose = [];
  // 舊的在前(匯入後的順序才會和原本一致,因為我們是「新的在前」)
  for (const b of list.slice().reverse()) {
    if (b.folder) {
      if (!folders.has(b.folder)) folders.set(b.folder, []);
      folders.get(b.folder).push(b);
    } else {
      loose.push(b);
    }
  }
  const out = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file. It will be read and overwritten. DO NOT EDIT! -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];
  for (const [name, items] of folders) {
    out.push(`    <DT><H3>${escHtml(name)}</H3>`, '    <DL><p>');
    for (const b of items) out.push(line(b, '        '));
    out.push('    </DL><p>');
  }
  for (const b of loose) out.push(line(b, '    '));
  out.push('</DL><p>', '');
  return out.join('\n');
}

/**
 * 讀 Netscape 書籤 HTML(Chrome、Edge、Firefox 匯出的都是這個格式)。
 * 巢狀的資料夾會合併成「A / B」一個資料夾名稱。回傳 [{ title, url, folder, added }],順序和檔案裡一樣。
 */
function parseNetscapeHtml(html) {
  const src = String(html == null ? '' : html);
  const tag = /<\s*(\/?)\s*(dl|h3|a)\b([^>]*)>/gi;
  const items = [];
  const stack = [];
  let pendingFolder = null;
  let m;
  while ((m = tag.exec(src))) {
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    if (name === 'dl') {
      if (closing) { stack.pop(); } else { stack.push(pendingFolder); pendingFolder = null; }
    } else if (name === 'h3' && !closing) {
      const end = src.slice(tag.lastIndex).search(/<\s*\/\s*h3\s*>/i);
      if (end >= 0) {
        pendingFolder = text(unescHtml(src.slice(tag.lastIndex, tag.lastIndex + end).replace(/<[^>]*>/g, '')), 60) || null;
        tag.lastIndex += end;
      }
    } else if (name === 'a' && !closing) {
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[3]);
      if (!href) continue;
      // 標題到 </A> 為止;檔案少了 </A> 時,到下一個連結 / 項目 / 資料夾開始前為止(免得把下一筆吞掉)
      const rest = src.slice(tag.lastIndex);
      const stop = /<\s*\/\s*a\s*>|<\s*\/?\s*(?:a|dt|dl|h3)\b/i.exec(rest);
      const end = stop ? stop.index : rest.length;
      const add = /\badd_date\s*=\s*"?(\d{1,13})/i.exec(m[3]);
      const title = text(unescHtml(rest.slice(0, end).replace(/<[^>]*>/g, '')), 200);
      tag.lastIndex += end;
      items.push({
        title,
        url: unescHtml(href[1] != null ? href[1] : href[2]),
        folder: text(stack.filter(Boolean).join(' / '), 60),
        added: add ? Number(add[1]) * 1000 : undefined,
      });
    }
  }
  return items;
}

module.exports = {
  MAX_BOOKMARKS, MAX_HISTORY, DAY,
  urlKey, hostOf, bookmarkUrl, historyUrl,
  sanitizeBookmarks, findBookmark, addBookmark, removeBookmark, updateBookmark, mergeBookmarks,
  sanitizeHistory, recordVisit, setHistoryTitle, pruneHistory, removeHistoryUrl, clearHistorySince, startOfDay,
  search, toNetscapeHtml, parseNetscapeHtml,
};
