'use strict';

/**
 * 側邊面板的「書籤」與「歷史紀錄」。
 * 資料都在主程序(bookmarks.json / history.json),這裡只負責向主程序要清單、畫出來、把操作回報回去。
 * 整個清單用 DOM API 建立,使用者的標題與網址只當文字處理(不使用 innerHTML)。
 */
(function () {
  const $ = (sel) => document.querySelector(sel);

  const svg = (body) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  const ICON = {
    edit: svg('<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M14.5 7.5l3 3"/>'),
    trash: svg('<path d="M4 7h16M10 7V4h4v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/>'),
    close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  };

  const HISTORY_LIMIT = 300;
  let ctx = null;            // { api, note, setMode, keyOf }
  let mode = '';             // bookmarks | history
  let visible = false;
  let bookmarks = [];
  let historyData = { items: [], total: 0, enabled: true, days: 90 };
  let editingId = null;
  let reqSeq = 0;
  let searchTimer = 0;
  let armedTimer = 0;

  const listEl = () => $('#lib-list');
  const searchEl = () => $('#lib-search');

  const errText = (err) => String((err && err.message) || err || '').replace(/^Error invoking remote method '[^']*':\s*(Error:\s*)?/, '');

  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  const hostOf = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./i, '') || url;
    } catch (_) {
      return url;
    }
  };

  /** 空白分隔的關鍵字都要出現在標題、網址或資料夾裡(和主程序的搜尋規則一樣) */
  function matches(item, words) {
    if (!words.length) return true;
    const hay = ((item.title || '') + ' ' + item.url + ' ' + (item.folder || '')).toLowerCase();
    return words.every((w) => hay.indexOf(w) >= 0);
  }

  /* ───────── 共用的小元件 ───────── */
  function iconEl(item) {
    const box = h('span', 'lib-ico');
    box.textContent = Array.from(hostOf(item.url))[0] || '?';
    if (item.icon) {
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      img.addEventListener('error', () => img.remove());
      img.src = item.icon;
      box.appendChild(img);
    }
    return box;
  }

  function miniButton(cls, title, html) {
    const b = h('button', 'mini ' + cls);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.tabIndex = -1;
    b.innerHTML = html; // 固定的圖示字串,不含使用者資料
    return b;
  }

  /** 日期標題:今天 / 昨天 / 10月23日 星期五(不同年份會帶年份) */
  function dayLabel(ts) {
    const now = new Date();
    const d = new Date(ts);
    const day = (x) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
    const diff = Math.round((day(now) - day(d)) / 86400000);
    if (diff === 0) return '今天';
    if (diff === 1) return '昨天';
    const opts = { month: 'long', day: 'numeric', weekday: 'long' };
    if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString('zh-TW', opts);
  }
  const timeLabel = (ts) => new Date(ts).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

  /* ───────── 載入與畫出 ───────── */
  async function load() {
    if (!ctx || !visible) return;
    const seq = ++reqSeq;
    try {
      if (mode === 'bookmarks') {
        const list = await ctx.api.bookmarks();
        if (seq !== reqSeq) return;
        bookmarks = Array.isArray(list) ? list : [];
      } else {
        const r = await ctx.api.history(searchEl().value, HISTORY_LIMIT);
        if (seq !== reqSeq) return;
        if (r && Array.isArray(r.items)) historyData = r;
      }
      render();
    } catch (err) {
      ctx.note('讀取失敗:' + errText(err));
    }
  }

  function setHint(text) {
    const el = $('#lib-hint');
    el.textContent = text;
    el.hidden = !text;
  }

  function setEmpty(lines) {
    const el = $('#lib-empty');
    el.textContent = '';
    for (const line of lines) el.appendChild(h('p', null, line));
    el.hidden = lines.length === 0;
  }

  function render() {
    if (!visible) return;
    $('#lib-actions-bookmarks').hidden = mode !== 'bookmarks';
    $('#lib-actions-history').hidden = mode !== 'history';
    for (const b of document.querySelectorAll('#lib-tabs button')) {
      const on = b.dataset.mode === mode;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (mode === 'bookmarks') renderBookmarks();
    else renderHistory();
  }

  function renderBookmarks() {
    const list = listEl();
    const q = searchEl().value;
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = bookmarks.filter((b) => matches(b, words));
    list.textContent = '';

    // 沒有資料夾的在最前面,之後每個資料夾一組
    const groups = new Map([['', []]]);
    for (const b of shown) {
      const key = b.folder || '';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    }
    for (const [folder, items] of groups) {
      if (!items.length) continue;
      if (folder) list.appendChild(h('li', 'lib-group', folder));
      for (const b of items) list.appendChild(b.id === editingId ? editorEl(b) : bookmarkEl(b));
    }

    const star = ctx.keyOf('bookmark.toggle');
    setHint(bookmarks.length
      ? `共 ${bookmarks.length} 個書籤。點一下在目前分頁開啟;按住 Ctrl 點擊、或按滑鼠中鍵,會在背景新分頁開啟。`
      : '');
    if (!bookmarks.length) {
      setEmpty(['還沒有書籤。', '開啟網頁後,按網址列右邊的星號' + (star ? '(' + star + ')' : '') + '就能加入。也可以按上面的「匯入…」從其他瀏覽器帶進來。']);
    } else {
      setEmpty(shown.length ? [] : ['沒有符合「' + q.trim() + '」的書籤。']);
    }
  }

  function bookmarkEl(b) {
    const li = h('li', 'lib-item');
    li.dataset.id = b.id;
    li.dataset.url = b.url;
    li.tabIndex = 0;
    li.title = b.title + '\n' + b.url;
    const main = h('div', 'lib-main');
    main.append(h('div', 'lib-title', b.title), h('div', 'lib-url', b.url));
    const acts = h('div', 'lib-acts');
    acts.append(miniButton('edit', '編輯', ICON.edit), miniButton('del', '刪除', ICON.trash));
    li.append(iconEl(b), main, acts);
    return li;
  }

  function editorEl(b) {
    const li = h('li', 'lib-edit');
    li.dataset.id = b.id;
    const field = (label, value, name, max, placeholder) => {
      const wrap = h('label');
      wrap.append(h('span', null, label));
      const input = document.createElement('input');
      input.type = 'text';
      input.name = name;
      input.maxLength = max;
      input.value = value;
      input.spellcheck = false;
      if (placeholder) input.placeholder = placeholder;
      input.setAttribute('aria-label', label);
      wrap.append(input);
      return wrap;
    };
    const actions = h('div', 'actions');
    const cancel = h('button', 'btn', '取消');
    cancel.type = 'button';
    cancel.dataset.act = 'cancel';
    const save = h('button', 'btn primary', '儲存');
    save.type = 'button';
    save.dataset.act = 'save';
    actions.append(cancel, save);
    li.append(
      field('名稱', b.title, 'title', 200),
      field('網址', b.url, 'url', 2000),
      field('資料夾(留空 = 不分類)', b.folder || '', 'folder', 60, '例如:工作'),
      actions);
    return li;
  }

  function renderHistory() {
    const list = listEl();
    const d = historyData;
    list.textContent = '';
    let lastDay = '';
    for (const it of d.items) {
      const label = dayLabel(it.last);
      if (label !== lastDay) {
        lastDay = label;
        list.appendChild(h('li', 'lib-group', label));
      }
      const li = h('li', 'lib-item');
      li.dataset.url = it.url;
      li.tabIndex = 0;
      li.title = (it.title || it.url) + '\n' + it.url + '\n共瀏覽 ' + it.visits + ' 次';
      const main = h('div', 'lib-main');
      main.append(h('div', 'lib-title', it.title || it.url), h('div', 'lib-url', it.url));
      const acts = h('div', 'lib-acts');
      acts.append(miniButton('rm', '從歷史紀錄移除', ICON.close));
      li.append(iconEl({ url: it.url }), main, h('span', 'lib-time', timeLabel(it.last)), acts);
      list.appendChild(li);
    }

    const parts = [];
    if (d.total) parts.push(`共 ${d.total} 筆`);
    parts.push(d.days ? `保留最近 ${d.days} 天` : '永久保留');
    if (d.total > d.items.length) parts.push(`只顯示最近 ${d.items.length} 筆,可用搜尋縮小範圍`);
    if (!d.enabled) parts.unshift('歷史紀錄目前已關閉(設定 → 瀏覽 可以打開),不會再記錄新的瀏覽');
    setHint(parts.join(';') + '。');

    const q = searchEl().value.trim();
    if (!d.total) setEmpty([q ? '沒有符合「' + q + '」的歷史紀錄。' : '還沒有歷史紀錄。']);
    else setEmpty([]);
  }

  /* ───────── 操作 ───────── */
  const open = (url, where) => ctx.api.open(url, where);

  function disarm() {
    clearTimeout(armedTimer);
    for (const b of document.querySelectorAll('#lib-list .mini.del.armed')) {
      b.classList.remove('armed');
      b.innerHTML = ICON.trash;
    }
  }

  function startEdit(id) {
    editingId = id;
    render();
    const input = listEl().querySelector('.lib-edit input[name="title"]');
    if (input) { input.focus(); input.select(); }
  }

  function stopEdit() {
    editingId = null;
    render();
  }

  async function saveEdit(li) {
    const val = (name) => li.querySelector(`input[name="${name}"]`).value;
    try {
      await ctx.api.updateBookmark(li.dataset.id, { title: val('title'), url: val('url'), folder: val('folder') });
      editingId = null;
      await load();
      ctx.note('已儲存書籤。');
    } catch (err) {
      ctx.note('無法儲存:' + errText(err));
    }
  }

  function onListClick(e) {
    const edit = e.target.closest('.lib-edit');
    if (edit) {
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'cancel') stopEdit();
      else if (act && act.dataset.act === 'save') saveEdit(edit);
      return;
    }
    const li = e.target.closest('.lib-item');
    if (!li) return;
    if (e.target.closest('.edit')) {
      startEdit(li.dataset.id);
    } else if (e.target.closest('.del')) {
      const btn = e.target.closest('.del');
      if (btn.classList.contains('armed')) {
        ctx.api.removeBookmark(li.dataset.id);
        li.remove();
        disarm();
      } else {
        // 兩段式刪除:第一次按會變成「確定刪除」,2.5 秒內再按一次才真的刪
        disarm();
        btn.classList.add('armed');
        btn.textContent = '確定刪除';
        armedTimer = setTimeout(disarm, 2500);
      }
    } else if (e.target.closest('.rm')) {
      ctx.api.removeHistory(li.dataset.url);
      li.remove();
    } else {
      open(li.dataset.url, e.ctrlKey || e.metaKey ? 'background' : 'current');
    }
  }

  function bind() {
    const list = listEl();
    list.addEventListener('click', onListClick);
    list.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // 中鍵:避免出現自動捲動圖示
    list.addEventListener('auxclick', (e) => {
      const li = e.target.closest('.lib-item');
      if (li && e.button === 1) open(li.dataset.url, 'background');
    });
    list.addEventListener('keydown', (e) => {
      const edit = e.target.closest('.lib-edit');
      if (edit) {
        if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); saveEdit(edit); }
        else if (e.key === 'Escape') { e.preventDefault(); stopEdit(); }
        return;
      }
      const li = e.target.closest('.lib-item');
      if (!li || e.target !== li) return;
      if (e.key === 'Enter') open(li.dataset.url, e.ctrlKey || e.metaKey ? 'background' : 'current');
      else if (e.key === 'Delete') (li.dataset.id ? ctx.api.removeBookmark(li.dataset.id) : ctx.api.removeHistory(li.dataset.url));
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = Array.from(list.querySelectorAll('.lib-item'));
        const next = items[items.indexOf(li) + (e.key === 'ArrowDown' ? 1 : -1)];
        if (next) { e.preventDefault(); next.focus(); }
      }
    });

    searchEl().addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { editingId = null; if (mode === 'bookmarks') render(); else load(); }, 150);
    });
    searchEl().addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && searchEl().value) { searchEl().value = ''; editingId = null; if (mode === 'bookmarks') render(); else load(); }
      else if (e.key === 'ArrowDown') {
        const first = listEl().querySelector('.lib-item');
        if (first) { e.preventDefault(); first.focus(); }
      }
    });

    for (const b of document.querySelectorAll('#lib-tabs button')) {
      b.addEventListener('click', () => ctx.setMode(b.dataset.mode));
    }

    $('#lib-import').addEventListener('click', () => {
      ctx.api.importBookmarks().then((r) => {
        if (!r || r.canceled) return;
        ctx.note(`已匯入 ${r.added} 個書籤` + (r.skipped ? `(略過 ${r.skipped} 個重複或不能用的)` : '') + '。');
        load();
      }).catch((err) => ctx.note('匯入失敗:' + errText(err)));
    });
    $('#lib-export').addEventListener('click', () => {
      ctx.api.exportBookmarks().then((r) => {
        if (r && r.ok) ctx.note(`已匯出 ${r.count} 個書籤到 ${r.file}`);
      }).catch((err) => ctx.note('匯出失敗:' + errText(err)));
    });
    const clear = (range) => () => {
      ctx.api.clearHistory(range).then((r) => {
        if (r && !r.canceled) ctx.note(`已清除 ${r.removed} 筆歷史紀錄。`);
        load();
      }).catch((err) => ctx.note('清除失敗:' + errText(err)));
    };
    $('#lib-clear-today').addEventListener('click', clear('today'));
    $('#lib-clear-all').addEventListener('click', clear('all'));
  }

  /* ───────── 給 app.js 用 ───────── */
  function init(opts) {
    ctx = opts;
    bind();
  }

  /** 面板切到書籤 / 歷史(或在兩者之間切換) */
  function show(m) {
    const changed = m !== mode;
    mode = m;
    editingId = null;
    if (!visible || changed) {
      visible = true;
      searchEl().value = '';
      load();
      searchEl().focus();
    }
  }

  function hide() {
    visible = false;
    editingId = null;
    clearTimeout(searchTimer);
  }

  /** 主程序說書籤 / 歷史有變:在看的話就重新讀(正在編輯時不要打斷) */
  function refresh() {
    if (visible && !editingId) load();
  }

  window.SolovLibraryUI = { init, show, hide, refresh };
}());
