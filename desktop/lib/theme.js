'use strict';

/**
 * 外觀:內建配色、強調色運算、使用者設定 → CSS 變數。
 * 純函式,不依賴 Electron;主程序(替新分頁頁面與視窗背景算顏色)與介面(設定頁預覽)共用。
 *
 * 基本色票(淺色 / 深色)寫在 renderer/tokens.css;這裡只負責「和基本色票不同的部分」,
 * 所以使用預設設定時 buildThemeCss() 會回傳空字串,畫面和以前完全一樣。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SolovTheme = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  /* ───────── 顏色小工具 ───────── */
  function parseHex(h) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h == null ? '' : h).trim());
    if (!m) return null;
    let x = m[1];
    if (x.length === 3) x = x.split('').map((c) => c + c).join('');
    return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16)];
  }
  const toHex = (c) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const rgba = (c, a) => `rgba(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])}, ${a})`;

  function luminance(c) {
    const f = (v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function contrast(a, b) {
    const la = luminance(a);
    const lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  /** '#abc' / '#aabbcc' / 'AABBCC' → '#aabbcc';不是顏色回傳 '' */
  function normalizeHex(h) {
    const c = parseHex(h);
    return c ? toHex(c) : '';
  }

  /* ───────── 基本色票(要和 renderer/tokens.css 一致) ───────── */
  const BASE = {
    light: {
      stage: '#e8ebee', strip: '#d6dce1', bar: '#f7f8f9', field: '#ffffff', line: '#c3cbd2',
      ink: '#1c2329', ink2: '#55616c', ink3: '#85909a', page: '#f3f5f7', card: '#ffffff',
    },
    dark: {
      stage: '#14171a', strip: '#1a1e22', bar: '#232830', field: '#171a1f', line: '#353c45',
      ink: '#e4e8ec', ink2: '#a2adb7', ink3: '#75808a', page: '#14171a', card: '#1c2025',
    },
  };
  const BASE_SANS = '"Segoe UI Variable Text", "Segoe UI", "Microsoft JhengHei UI", "PingFang TC", "Noto Sans CJK TC", system-ui, sans-serif';
  const BASE_MONO = '"Cascadia Code", "Cascadia Mono", Consolas, "SF Mono", Menlo, "Noto Sans Mono CJK TC", monospace';

  /** 使用者可以個別改的色票項目(強調色另外處理) */
  const COLOR_KEYS = [
    ['stage', '背景'], ['strip', '分頁列'], ['bar', '工具列與標題列'],
    ['field', '輸入框與卡片'], ['line', '外框線'], ['ink', '文字'],
  ];

  /* ───────── 內建配色:accent + 淺色/深色的底色 ───────── */
  const PALETTES = {
    default: { name: '預設青綠', accent: '' },
    ocean: {
      name: '海洋藍', accent: '#2f6fed',
      light: {
        stage: '#e5ebf4', strip: '#d2dcea', bar: '#f5f8fc', field: '#ffffff', line: '#bccadf',
        ink: '#162033', ink2: '#4f5f7a', ink3: '#8190a8', page: '#f1f5fa', card: '#ffffff',
      },
      dark: {
        stage: '#0e131b', strip: '#131a25', bar: '#1a2331', field: '#121923', line: '#2b384c',
        ink: '#e2e8f2', ink2: '#9eaec6', ink3: '#70809b', page: '#0e131b', card: '#18202c',
      },
    },
    forest: {
      name: '森林綠', accent: '#2f8f5b',
      light: {
        stage: '#e5ece6', strip: '#d3ddd5', bar: '#f5f9f6', field: '#ffffff', line: '#bfcec3',
        ink: '#19251d', ink2: '#52645a', ink3: '#82938a', page: '#f1f6f2', card: '#ffffff',
      },
      dark: {
        stage: '#0f1411', strip: '#141a16', bar: '#1b231e', field: '#131915', line: '#2d3a32',
        ink: '#e1eae4', ink2: '#9eb1a5', ink3: '#71847a', page: '#0f1411', card: '#19211c',
      },
    },
    rose: {
      name: '玫瑰粉', accent: '#d6336c',
      light: {
        stage: '#efe6ea', strip: '#e2d3d9', bar: '#fbf6f8', field: '#ffffff', line: '#d5c1ca',
        ink: '#2a1b22', ink2: '#67505a', ink3: '#98838e', page: '#f8f1f4', card: '#ffffff',
      },
      dark: {
        stage: '#171013', strip: '#1d1418', bar: '#261b20', field: '#191215', line: '#42303a',
        ink: '#efe3e8', ink2: '#baa4af', ink3: '#8b7580', page: '#171013', card: '#231a1f',
      },
    },
    amber: {
      name: '琥珀橘', accent: '#d97706',
      light: {
        stage: '#eee9df', strip: '#dfd8c7', bar: '#faf7f0', field: '#ffffff', line: '#cfc6b0',
        ink: '#292317', ink2: '#675d47', ink3: '#958b76', page: '#f6f2ea', card: '#ffffff',
      },
      dark: {
        stage: '#15120d', strip: '#1b1711', bar: '#251f17', field: '#181410', line: '#3f3727',
        ink: '#ebe5d6', ink2: '#b6ab92', ink3: '#887e66', page: '#15120d', card: '#221d15',
      },
    },
    violet: {
      name: '紫羅蘭', accent: '#7c3aed',
      light: {
        stage: '#e9e6f1', strip: '#dad5e8', bar: '#f7f6fb', field: '#ffffff', line: '#c8c1db',
        ink: '#201b32', ink2: '#5b5376', ink3: '#8b84a5', page: '#f3f1f8', card: '#ffffff',
      },
      dark: {
        stage: '#110e19', strip: '#171320', bar: '#201a2c', field: '#141020', line: '#392f4f',
        ink: '#e8e4f3', ink2: '#a8a0c4', ink3: '#7b7298', page: '#110e19', card: '#1d1829',
      },
    },
    graphite: {
      name: '石墨灰', accent: '#5b6675',
      light: {
        stage: '#e8e8e8', strip: '#d8d8d8', bar: '#f6f6f6', field: '#ffffff', line: '#c6c6c6',
        ink: '#1e1e1e', ink2: '#585858', ink3: '#8a8a8a', page: '#f2f2f2', card: '#ffffff',
      },
      dark: {
        stage: '#111111', strip: '#171717', bar: '#202020', field: '#151515', line: '#353535',
        ink: '#e8e8e8', ink2: '#a6a6a6', ink3: '#787878', page: '#111111', card: '#1b1b1b',
      },
    },
  };
  const PALETTE_ORDER = ['default', 'ocean', 'forest', 'rose', 'amber', 'violet', 'graphite'];

  const ACCENT_PRESETS = [
    ['#0b7f8c', '青綠'], ['#2f6fed', '藍'], ['#4f46e5', '靛'], ['#7c3aed', '紫'], ['#db2777', '粉紅'],
    ['#dc2626', '紅'], ['#ea580c', '橘'], ['#d97706', '琥珀'], ['#16a34a', '綠'], ['#5b6675', '灰'],
  ];

  /** 介面密度:分頁列高、工具列高、按鈕大小(px) */
  const DENSITY = {
    compact: { tabH: 32, barH: 38, ctl: 28 },
    normal: { tabH: 38, barH: 44, ctl: 30 },
    comfortable: { tabH: 44, barH: 52, ctl: 34 },
  };
  /** 圓角倍率 */
  const RADIUS = { sharp: 0, small: 0.5, normal: 1, large: 1.6, round: 2.2 };

  const FONT_PRESETS = [
    ['', '預設(系統字型)'],
    ['"Microsoft JhengHei UI", "Microsoft JhengHei", sans-serif', '微軟正黑體'],
    ['"Noto Sans TC", "Noto Sans CJK TC", "Source Han Sans TC", sans-serif', '思源黑體'],
    ['"PingFang TC", "Heiti TC", sans-serif', '蘋方'],
    ['"Segoe UI Variable Text", "Segoe UI", sans-serif', 'Segoe UI'],
    ['"Noto Serif TC", "Source Han Serif TC", PMingLiU, serif', '宋體 / 襯線'],
    ['"Cascadia Code", Consolas, monospace', '等寬字'],
  ];
  const MONO_PRESETS = [
    ['', '預設'],
    ['"Cascadia Code", "Cascadia Mono", monospace', 'Cascadia Code'],
    ['Consolas, monospace', 'Consolas'],
    ['"JetBrains Mono", monospace', 'JetBrains Mono'],
    ['"Fira Code", monospace', 'Fira Code'],
    ['"Source Code Pro", monospace', 'Source Code Pro'],
    ['Menlo, "SF Mono", monospace', 'Menlo / SF Mono'],
  ];

  /* ───────── 色票運算 ───────── */
  const OVERRIDE_KEYS = COLOR_KEYS.map((k) => k[0]);

  /** 某個配色在某個模式下的完整底色(給設定頁預覽;沒有覆寫的項目沿用基本色票) */
  function paletteSurfaces(id, mode) {
    const pal = PALETTES[id] || PALETTES.default;
    return Object.assign({}, BASE[mode], pal[mode] || {});
  }

  /** 配色 + 使用者個別覆寫 → 這個模式下實際使用的底色 */
  function surfaces(a, mode) {
    const m = mode === 'dark' ? 'dark' : 'light';
    const s = paletteSurfaces(a && a.palette, m);
    const ov = (a && a.colors && a.colors[m]) || {};
    for (const k of OVERRIDE_KEYS) {
      const hex = normalizeHex(ov[k]);
      if (hex) s[k] = hex;
    }
    const ink = parseHex(ov.ink);
    if (ink) {
      // 只改了文字顏色:次要文字與提示文字用文字色往工具列底色混合推出來
      const bar = parseHex(s.bar);
      s.ink2 = toHex(mix(ink, bar, 0.3));
      s.ink3 = toHex(mix(ink, bar, 0.55));
    }
    if (parseHex(ov.stage)) s.page = s.stage; // 新分頁頁面的底色跟著背景走
    if (parseHex(ov.field)) s.card = s.field;
    return s;
  }

  /** 由強調色推出介面要用的四個顏色:實心底色、文字/外框用色、淡色底、實心底色上的文字 */
  function deriveAccent(hex, dark, surfaceHex) {
    const solid0 = parseHex(hex) || [11, 127, 140];
    const surf = parseHex(surfaceHex) || (dark ? [35, 40, 48] : [247, 248, 249]);
    const white = [255, 255, 255];
    const deep = [16, 22, 26];

    let solid = solid0;
    // 深色模式下實心底色不能和背景糊在一起(例如選了很深的藍)
    for (let i = 0; dark && i < 12 && contrast(solid, surf) < 1.8; i++) solid = mix(solid, white, 0.08);

    // 文字 / 圖示 / 外框用的顏色:和底色要有足夠的對比
    let fg = solid;
    for (let i = 0; i < 24 && contrast(fg, surf) < 3.8; i++) fg = mix(fg, dark ? white : [0, 0, 0], 0.07);

    const onAccent = contrast(solid, white) >= contrast(solid, deep) ? '#ffffff' : '#10161a';
    return { accent: toHex(solid), accentFg: toHex(fg), accentSoft: rgba(fg, dark ? 0.16 : 0.14), onAccent };
  }

  const cssName = (k) => '--' + k.replace(/([0-9])$/, '-$1'); // ink2 → --ink-2

  /** 這個模式下,和基本色票不同的 CSS 變數(宣告字串陣列) */
  function modeVars(a, mode) {
    const base = BASE[mode];
    const s = surfaces(a, mode);
    const vars = [];
    for (const k of Object.keys(base)) if (s[k] !== base[k]) vars.push(`${cssName(k)}:${s[k]}`);
    if (s.ink !== base.ink) {
      const ink = parseHex(s.ink);
      vars.push(`--hover:${rgba(ink, mode === 'dark' ? 0.09 : 0.08)}`, `--press:${rgba(ink, mode === 'dark' ? 0.16 : 0.14)}`);
    }
    const pal = PALETTES[a && a.palette] || PALETTES.default;
    const accentHex = normalizeHex(a && a.accent) || pal.accent;
    if (accentHex) {
      const d = deriveAccent(accentHex, mode === 'dark', s.bar);
      vars.push(`--accent:${d.accent}`, `--accent-fg:${d.accentFg}`, `--accent-soft:${d.accentSoft}`, `--on-accent:${d.onAccent}`);
    }
    return vars;
  }

  /**
   * 使用者的外觀設定 → 要接在 tokens.css 後面的 CSS 文字。
   * 預設設定回傳 ''。介面與內建新分頁頁面共用這一份。
   */
  function buildThemeCss(a) {
    const out = [];
    for (const mode of ['light', 'dark']) {
      const vars = modeVars(a || {}, mode);
      if (vars.length) out.push(`@media (prefers-color-scheme: ${mode}){:root{${vars.join(';')}}}`);
    }
    const g = [];
    if (a && a.fontUi) g.push(`--sans:${a.fontUi}, ${BASE_SANS}`);
    if (a && a.fontMono) g.push(`--mono:${a.fontMono}, ${BASE_MONO}`);
    if (a && a.fontSize && a.fontSize !== 13) g.push(`--fs:${a.fontSize}px`);
    const r = a && Object.prototype.hasOwnProperty.call(RADIUS, a.radius) ? RADIUS[a.radius] : 1;
    if (r !== 1) g.push(`--round:${r}`);
    if (a && a.tabWidth && a.tabWidth !== 200) g.push(`--tab-w:${a.tabWidth}px`);
    if (g.length) out.push(`:root{${g.join(';')}}`);
    return out.join('\n');
  }

  /** 視窗還沒畫出內容前的底色(避免開啟時閃一下錯的顏色) */
  function windowBackground(a, dark) {
    return surfaces(a || {}, dark ? 'dark' : 'light').stage;
  }

  return {
    BASE, BASE_SANS, BASE_MONO, PALETTES, PALETTE_ORDER, ACCENT_PRESETS, COLOR_KEYS,
    DENSITY, RADIUS, FONT_PRESETS, MONO_PRESETS,
    parseHex, normalizeHex, contrast, paletteSurfaces, surfaces, deriveAccent, buildThemeCss, windowBackground,
  };
}));
