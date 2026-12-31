'use strict';

/**
 * 快速鍵:動作清單、快速鍵字串的正規化與比對。
 * 純函式,不依賴 Electron;主程序(比對按鍵)與介面(設定頁錄製按鍵)共用同一份。
 *
 * 快速鍵字串的格式是 `Ctrl+Shift+G`、`Alt+ArrowLeft`、`F12`:
 *   - 修飾鍵順序固定為 Ctrl、Alt、Shift(macOS 的 Cmd 一律當成 Ctrl)
 *   - 字母一律大寫;`Ctrl+Shift+=` 這類「要按 Shift 才打得出來的符號」會還原成原本的按鍵 + Shift
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolovKeys = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  const CATEGORIES = [
    { id: 'tab', label: '分頁' },
    { id: 'nav', label: '導覽與縮放' },
    { id: 'view', label: '畫面配置' },
    { id: 'panel', label: '面板與視窗' },
  ];

  const A = (id, cat, label, keys) => ({ id, cat, label, keys: keys || [] });

  /** 所有可以綁快速鍵的動作(順序 = 設定頁的顯示順序;主程序為每個 id 提供執行函式) */
  const ACTIONS = [
    A('tab.new', 'tab', '新增分頁', ['Ctrl+T']),
    A('tab.incognito', 'tab', '新增無痕分頁', ['Ctrl+Shift+N']),
    A('nav.reader', 'nav', '閱讀模式', ['F9']),
    A('tab.reopen', 'tab', '重新開啟已關閉的分頁', ['Ctrl+Shift+T']),
    A('tab.close', 'tab', '關閉目前分頁', ['Ctrl+W', 'Ctrl+F4']),
    A('tab.closeOthers', 'tab', '關閉其他分頁'),
    A('tab.duplicate', 'tab', '複製目前分頁'),
    A('tab.next', 'tab', '下一個分頁 / 方塊', ['Ctrl+Tab', 'Ctrl+PageDown']),
    A('tab.prev', 'tab', '上一個分頁 / 方塊', ['Ctrl+Shift+Tab', 'Ctrl+PageUp']),
    A('tab.goto1', 'tab', '切換到第 1 個分頁', ['Ctrl+1']),
    A('tab.goto2', 'tab', '切換到第 2 個分頁', ['Ctrl+2']),
    A('tab.goto3', 'tab', '切換到第 3 個分頁', ['Ctrl+3']),
    A('tab.goto4', 'tab', '切換到第 4 個分頁', ['Ctrl+4']),
    A('tab.goto5', 'tab', '切換到第 5 個分頁', ['Ctrl+5']),
    A('tab.goto6', 'tab', '切換到第 6 個分頁', ['Ctrl+6']),
    A('tab.goto7', 'tab', '切換到第 7 個分頁', ['Ctrl+7']),
    A('tab.goto8', 'tab', '切換到第 8 個分頁', ['Ctrl+8']),
    A('tab.last', 'tab', '切換到最後一個分頁', ['Ctrl+9']),
    A('tab.toggleShown', 'tab', '從畫面收起 / 放回目前分頁'),
    A('tab.mute', 'tab', '靜音 / 取消靜音目前分頁'),

    A('nav.address', 'nav', '游標移到網址列', ['Ctrl+L', 'F6', 'Alt+D']),
    A('nav.reload', 'nav', '重新整理', ['F5', 'Ctrl+R']),
    A('nav.reloadHard', 'nav', '略過快取重新整理', ['Ctrl+F5', 'Ctrl+Shift+R', 'Shift+F5']),
    A('nav.stop', 'nav', '停止載入'),
    A('nav.back', 'nav', '上一頁', ['Alt+ArrowLeft']),
    A('nav.forward', 'nav', '下一頁', ['Alt+ArrowRight']),
    A('nav.home', 'nav', '回到首頁', ['Alt+Home']),
    A('nav.find', 'nav', '在頁面中尋找', ['Ctrl+F']),
    A('zoom.in', 'nav', '放大網頁', ['Ctrl+=', 'Ctrl+Shift+=']),
    A('zoom.out', 'nav', '縮小網頁', ['Ctrl+-', 'Ctrl+Shift+-']),
    A('zoom.reset', 'nav', '還原網頁縮放', ['Ctrl+0']),
    A('devtools', 'nav', '開發人員工具', ['F12', 'Ctrl+Shift+I']),

    A('layout.cycle', 'view', '依序切換畫面配置', ['Ctrl+Shift+G']),
    A('layout.single', 'view', '切換為「單一分頁」'),
    A('layout.grid', 'view', '切換為「自動網格」'),
    A('layout.cols', 'view', '切換為「左右並排」'),
    A('layout.rows', 'view', '切換為「上下堆疊」'),
    A('view.maximize', 'view', '放大 / 還原使用中的方塊', ['Ctrl+Shift+Enter']),
    A('view.showAll', 'view', '顯示所有分頁'),
    A('view.header', 'view', '顯示 / 隱藏方塊標題列'),
    A('view.tabstrip', 'view', '顯示 / 隱藏分頁列'),

    A('bookmark.toggle', 'panel', '加入 / 移除書籤(目前分頁)', ['Ctrl+D']),
    A('panel.bookmarks', 'panel', '書籤面板', ['Ctrl+Shift+O']),
    A('panel.history', 'panel', '歷史紀錄面板', ['Ctrl+H']),
    A('panel.scripts', 'panel', '擴充功能面板', ['Ctrl+Shift+X']),
    A('panel.settings', 'panel', '設定面板', ['Ctrl+,']),
    A('panel.ai', 'panel', 'AI 助手面板', ['Alt+Shift+A']),
    A('panel.downloads', 'panel', '下載管理面板', ['Ctrl+J']),
    A('panel.dev', 'panel', '開發者工具面板', ['Ctrl+Shift+D']),
    A('window.fullscreen', 'panel', '視窗全螢幕', ['F11']),
    A('window.alwaysOnTop', 'panel', '視窗置頂 / 取消置頂'),
  ];

  const ACTION_BY_ID = {};
  for (const a of ACTIONS) ACTION_BY_ID[a.id] = a;

  /* ───────── 解析與格式化 ───────── */

  // 要按 Shift 才打得出來的符號(美式鍵盤)→ 原本的按鍵
  const SHIFTED = {
    '!': '1', '@': '2', '#': '3', $: '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
    _: '-', '+': '=', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/', '~': '`',
  };

  const NAMED = {
    tab: 'Tab', enter: 'Enter', return: 'Enter', escape: 'Escape', esc: 'Escape',
    space: 'Space', spacebar: 'Space', backspace: 'Backspace', delete: 'Delete', del: 'Delete',
    insert: 'Insert', ins: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
    arrowleft: 'ArrowLeft', left: 'ArrowLeft', arrowright: 'ArrowRight', right: 'ArrowRight',
    arrowup: 'ArrowUp', up: 'ArrowUp', arrowdown: 'ArrowDown', down: 'ArrowDown',
    minus: '-', comma: ',', period: '.', slash: '/', backslash: '\\', semicolon: ';', quote: "'", equal: '=',
    backquote: '`',
  };

  const MODIFIER_KEYS = new Set([
    'control', 'shift', 'alt', 'meta', 'altgraph', 'capslock', 'numlock', 'scrolllock', 'os', 'super', 'hyper',
    'process', 'dead', 'unidentified', 'compose', 'fn', 'fnlock',
  ]);

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /** 單一按鍵名稱 → { key, shift }(shift = 這個符號本身就要按 Shift);無法辨識回傳 null */
  function normKey(raw) {
    if (raw == null) return null;
    const s = String(raw);
    if (s === ' ') return { key: 'Space', shift: false };
    if (s.length === 1) {
      if (/[a-z]/i.test(s)) return { key: s.toUpperCase(), shift: false };
      if (has(SHIFTED, s)) return { key: SHIFTED[s], shift: true };
      if (/^[0-9]$/.test(s) || /^[`\-=[\]\\;',./]$/.test(s)) return { key: s, shift: false };
      return null; // 中文字、表情符號等不能當快速鍵
    }
    const low = s.trim().toLowerCase();
    if (has(NAMED, low)) return { key: NAMED[low], shift: false };
    const f = /^f(\d{1,2})$/.exec(low);
    if (f && +f[1] >= 1 && +f[1] <= 24) return { key: 'F' + +f[1], shift: false };
    if (low === 'plus') return { key: '=', shift: true };
    return null;
  }

  function format(p) {
    return [p.ctrl ? 'Ctrl' : '', p.alt ? 'Alt' : '', p.shift ? 'Shift' : '', p.key].filter(Boolean).join('+');
  }

  /** 快速鍵字串 → { ctrl, alt, shift, key };不合法回傳 null */
  function parseAccel(str) {
    let s = String(str == null ? '' : str).trim();
    if (!s) return null;
    let ctrl = false;
    let alt = false;
    let shift = false;
    for (;;) {
      const m = /^(ctrl|control|cmdorctrl|commandorcontrol|cmd|command|meta|alt|option|shift)\s*\+\s*(?=\S)/i.exec(s);
      if (!m) break;
      const n = m[1].toLowerCase();
      if (n === 'alt' || n === 'option') alt = true;
      else if (n === 'shift') shift = true;
      else ctrl = true;
      s = s.slice(m[0].length);
    }
    const k = normKey(s);
    if (!k) return null;
    return { ctrl, alt, shift: shift || k.shift, key: k.key };
  }

  /** 任意寫法 → 正規化字串;不合法回傳 '' */
  function normalizeAccel(str) {
    const p = parseAccel(str);
    return p ? format(p) : '';
  }

  /**
   * 按鍵事件 → 快速鍵字串。Electron 的 before-input-event(control / meta / shift / alt)
   * 與瀏覽器的 KeyboardEvent(ctrlKey / metaKey / shiftKey / altKey)都能用;只按了修飾鍵時回傳 ''。
   */
  function accelFromInput(i) {
    if (!i || i.key == null) return '';
    if (MODIFIER_KEYS.has(String(i.key).toLowerCase())) return '';
    const k = normKey(i.key);
    if (!k) return '';
    return format({
      ctrl: !!(i.control || i.ctrlKey || i.meta || i.metaKey),
      alt: !!(i.alt || i.altKey),
      shift: !!(i.shift || i.shiftKey) || k.shift,
      key: k.key,
    });
  }

  // 不允許綁定:會吃掉文字編輯用的快速鍵
  const RESERVED = new Set(['Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+A', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z', 'Alt+F4']);

  /**
   * 這個快速鍵能不能綁?必須含 Ctrl 或 Alt(否則會吃掉一般打字),或是 F1–F24。
   * @returns {boolean}
   */
  function isValidBinding(accel) {
    const p = parseAccel(accel);
    if (!p) return false;
    if (RESERVED.has(format(p))) return false;
    if (/^F\d{1,2}$/.test(p.key)) return true;
    return p.ctrl || p.alt;
  }

  /** 顯示用:方向鍵換成箭頭,例如 Alt+ArrowLeft → Alt+← */
  function prettyAccel(accel) {
    return String(accel || '')
      .replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ArrowUp', '↑').replace('ArrowDown', '↓');
  }

  /**
   * 預設 + 使用者覆寫 → 實際生效的對應表。
   * @param {Object<string,string[]>} overrides  只含「被使用者改過」的動作;空陣列 = 刻意取消綁定
   * @returns {{map: Map<string,string>, byAction: Object<string,string[]>, conflicts: Array<{accel:string,a:string,b:string}>}}
   *   同一個快速鍵被兩個動作使用時,排在前面的動作優先,後者列入 conflicts。
   */
  function buildKeymap(overrides) {
    const map = new Map();
    const byAction = {};
    const conflicts = [];
    for (const a of ACTIONS) {
      const list = overrides && has(overrides, a.id) && Array.isArray(overrides[a.id]) ? overrides[a.id] : a.keys;
      byAction[a.id] = list.slice();
      for (const accel of list) {
        if (map.has(accel)) conflicts.push({ accel, a: map.get(accel), b: a.id });
        else map.set(accel, a.id);
      }
    }
    return { map, byAction, conflicts };
  }

  return {
    CATEGORIES, ACTIONS, ACTION_BY_ID,
    parseAccel, normalizeAccel, accelFromInput, isValidBinding, prettyAccel, buildKeymap,
  };
}));
