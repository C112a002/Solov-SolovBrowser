'use strict';

/**
 * 版面運算(純函式,不依賴 Electron,方便單元測試)
 * 座標一律是「視窗內容區」的座標(DIP),原點在左上角。
 */

const METRICS = Object.freeze({
  PAD: 6,      // 內容區左、右、下的留白
  TOP: 4,      // 內容區上方的留白
  GAP: 6,      // 方塊與方塊之間的間距
  HEAD_H: 30,  // 每個方塊上方的標題列高度(含上邊框);0 = 不顯示標題列
  FRAME: 2,    // 方塊邊框寬度(使用中的方塊會換成強調色)
  MIN_TILE_W: 300, // 「左右並排」時,方塊最窄的可用寬度
  MIN_TILE_H: 190, // 「上下堆疊」時,方塊最矮的可用高度(含標題列)
});

/**
 * 預設值 + 使用者的覆寫(例如 { GAP: 0, PAD: 0 })。
 * 沒有明確指定 TOP 時,上方留白跟著 PAD 縮放(預設 6 → 4),所以 PAD 設成 0 就是真的貼齊。
 */
function resolveMetrics(overrides) {
  const m = Object.assign({}, METRICS, overrides || {});
  if (!overrides || overrides.TOP == null) m.TOP = Math.round((m.PAD * 2) / 3);
  return m;
}

/** 把 total 像素切成 count 份(中間夾 gap),回傳 [起點, 長度];全部為整數,且剛好填滿。 */
function splitSpan(total, count, gap) {
  const usable = Math.max(0, total - gap * (count - 1));
  const out = [];
  for (let i = 0; i < count; i++) {
    const start = Math.round((usable * i) / count) + gap * i;
    const end = Math.round((usable * (i + 1)) / count) + gap * i;
    out.push([start, Math.max(0, end - start)]);
  }
  return out;
}

/** 把 n 個方塊平均分到 rows 列,例如 (5, 2) → [3, 2] */
function distribute(n, rows) {
  const base = Math.floor(n / rows);
  const extra = n % rows;
  return Array.from({ length: rows }, (_, i) => base + (i < extra ? 1 : 0));
}

/**
 * 每一列放幾個方塊,例如 5 個方塊 → [3, 2]。
 *  - grid:依可用區域的寬高比自動決定欄數(寬螢幕偏向多欄,直立螢幕偏向多列);gridColumns > 0 時固定欄數
 *  - cols:盡量排成一列;方塊會窄於 MIN_TILE_W 時,自動改成多排
 *  - rows:盡量一個方塊一列;方塊會矮於 MIN_TILE_H 時,自動改成每列放多個
 * @param {number} w 可用區域寬(扣掉留白)
 * @param {number} h 可用區域高(扣掉留白)
 * @param {object} [metrics] resolveMetrics 的結果(省略 = 預設值)
 * @param {number} [gridColumns] 自動網格要固定幾欄;0 或省略 = 自動
 */
function rowPlan(n, layout, w, h, metrics, gridColumns) {
  if (n <= 0) return [];
  const M = metrics || METRICS;
  const gap = M.GAP;

  if (layout === 'cols') {
    let rows = 1;
    while (rows < n) {
      const perRow = Math.ceil(n / rows);
      if ((w - gap * (perRow - 1)) / perRow >= M.MIN_TILE_W) break;
      rows++;
    }
    return distribute(n, rows);
  }

  if (layout === 'rows') {
    let cols = 1;
    while (cols < n) {
      const rows = Math.ceil(n / cols);
      if ((h - gap * (rows - 1)) / rows >= M.MIN_TILE_H) break;
      cols++;
    }
    return distribute(n, Math.ceil(n / cols));
  }

  let cols;
  if (gridColumns > 0) {
    cols = gridColumns;
  } else {
    const ratio = h > 0 && w > 0 ? w / h : 1.6;
    cols = Math.round(Math.sqrt((n * ratio) / 1.5));
  }
  cols = Math.max(1, Math.min(n, cols));
  return distribute(n, Math.ceil(n / cols));
}

/**
 * @param {object} o
 * @param {number} o.width    視窗內容區寬
 * @param {number} o.height   視窗內容區高
 * @param {number} o.chromeH  上方工具列(分頁列 + 網址列)高度
 * @param {number} [o.panelW] 右側擴充功能面板寬度(未開啟請傳 0)
 * @param {number} o.count    要顯示的分頁數
 * @param {string} o.layout   'single' | 'grid' | 'cols' | 'rows'
 * @param {object} [o.metrics]      覆寫 METRICS 的一部分(PAD / GAP / HEAD_H / FRAME / MIN_TILE_W / MIN_TILE_H)
 * @param {number} [o.gridColumns]  自動網格的固定欄數(0 = 自動)
 * @returns {{split:boolean, area:object, tiles:Array<{outer:object, view:object}>}}
 *   outer = 方塊外框(含標題列與邊框);view = 實際放網頁的矩形
 */
function computeLayout({ width, height, chromeH, panelW = 0, count, layout, metrics, gridColumns = 0 }) {
  const area = {
    x: 0,
    y: chromeH,
    w: Math.max(0, width - panelW),
    h: Math.max(0, height - chromeH),
  };
  if (count <= 0) return { split: false, area, tiles: [] };
  if (layout === 'single' || count === 1) {
    return { split: false, area, tiles: [{ outer: area, view: area }] };
  }

  const M = resolveMetrics(metrics);
  const { PAD, TOP, GAP, HEAD_H, FRAME } = M;
  // 有標題列:網頁從標題列下方開始;沒有標題列:只留上邊框
  const top = HEAD_H > 0 ? HEAD_H : FRAME;
  const inner = {
    x: area.x + PAD,
    y: area.y + TOP,
    w: Math.max(0, area.w - PAD * 2),
    h: Math.max(0, area.h - TOP - PAD),
  };
  const plan = rowPlan(count, layout, inner.w, inner.h, M, gridColumns);
  const rows = splitSpan(inner.h, plan.length, GAP);
  const tiles = [];
  plan.forEach((perRow, r) => {
    const [ry, rh] = rows[r];
    splitSpan(inner.w, perRow, GAP).forEach(([cx, cw]) => {
      const outer = { x: inner.x + cx, y: inner.y + ry, w: cw, h: rh };
      const view = {
        x: outer.x + FRAME,
        y: outer.y + top,
        w: Math.max(0, outer.w - FRAME * 2),
        h: Math.max(0, outer.h - top - FRAME),
      };
      tiles.push({ outer, view });
    });
  });
  return { split: true, area, tiles };
}

module.exports = { METRICS, resolveMetrics, splitSpan, rowPlan, computeLayout };
