'use strict';

/**
 * 側邊面板的「下載管理」與「開發者工具」。
 * 開發者工具分頁:頁面資訊 / Console / JS 主控台 / 網路 / 工具箱。
 * 資料與動作都在主程序;這裡只負責畫面。工具箱轉換在本機完成,不送出任何資料。
 */
(function () {
  const Dev = window.SolovDev;
  let ctx = null; // { api, downloads, note, settings }
  let built = false;
  let els = {};
  let devState = { console: [], network: [], blockedTrackers: 0, blockTrackers: false };
  let downloadsList = [];

  const $ = (sel) => document.querySelector(sel);
  const errText = (err) => String((err && err.message) || err || '')
    .replace(/^Error invoking remote method '[^']*':\s*(Error:\s*)?/, '');

  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function btn(label, cls, onClick) {
    const b = h('button', 'btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  const timeText = (at) => new Date(at).toLocaleTimeString('zh-TW', { hour12: false });

  /* ───────── 下載管理 ───────── */
  function buildDownloads() {
    const root = $('#view-downloads');
    const actions = h('div', 'ai-row');
    actions.append(btn('清除已完成', '', () => ctx.downloads.clear()));
    els.dlList = h('div', 'dl-list');
    els.dlEmpty = h('div', 'empty', '還沒有下載紀錄。下載檔案時會出現在這裡,可以看進度、開啟檔案或所在資料夾。');
    root.append(actions, els.dlList, els.dlEmpty);
  }

  function renderDownloads() {
    if (!els.dlList) return;
    els.dlEmpty.hidden = downloadsList.length > 0;
    els.dlList.replaceChildren(...downloadsList.map((d) => {
      const row = h('div', 'dl-item');
      const pct = d.total > 0 ? Math.min(100, Math.round((d.received / d.total) * 100)) : null;
      const stateText = {
        progressing: pct == null ? '下載中…' : `下載中 ${pct}%`,
        completed: '已完成',
        cancelled: '已取消',
        interrupted: '已中斷',
      }[d.state] || d.state;
      const info = h('div', 'dl-info');
      info.append(
        h('div', 'dl-name', d.filename),
        h('div', 'dl-meta', `${stateText} · ${Dev.formatBytes(d.received)}${d.total ? ' / ' + Dev.formatBytes(d.total) : ''} · ${timeText(d.startedAt)}`),
        h('div', 'dl-url', d.url),
      );
      if (d.state === 'progressing' && pct != null) {
        const bar = h('div', 'dl-bar');
        const fill = h('i');
        fill.style.width = pct + '%';
        bar.append(fill);
        info.append(bar);
      }
      const acts = h('div', 'dl-acts');
      if (d.state === 'completed') {
        acts.append(
          btn('開啟', '', () => ctx.downloads.openFile(d.id)),
          btn('資料夾', '', () => ctx.downloads.showFolder(d.id)),
        );
      } else if (d.state === 'progressing') {
        acts.append(btn('取消', '', () => ctx.downloads.cancel(d.id)));
      }
      row.append(info, acts);
      return row;
    }));
    const active = downloadsList.filter((d) => d.state === 'progressing').length;
    const badge = $('#downloads-badge');
    if (badge) {
      badge.hidden = active === 0;
      badge.textContent = active ? String(active) : '';
    }
  }

  /* ───────── 開發者工具 ───────── */
  function buildDev() {
    const root = $('#view-dev');
    const tabs = h('div', 'ai-tabs dev-tabs');
    els.devTabs = {};
    for (const [id, label] of [['info', '頁面'], ['console', 'Console'], ['eval', 'JS'], ['network', '網路'], ['tools', '工具箱']]) {
      const b = h('button', id === 'info' ? 'on' : '', label);
      b.type = 'button';
      b.addEventListener('click', () => showDevTab(id));
      els.devTabs[id] = b;
      tabs.append(b);
    }
    root.append(tabs);
    els.devSecs = {};

    /* 頁面資訊 */
    const infoSec = h('div', 'ai-sec');
    els.infoBox = h('div', 'dev-info');
    const infoBtns = h('div', 'ai-row');
    infoBtns.append(
      btn('重新整理資訊', '', loadPageInfo),
      btn('元素挑選器', '', pickElement),
      btn('檢視原始碼', '', () => ctx.api.viewSource()),
    );
    els.pickBox = h('div', 'dev-pick');
    const deviceRow = h('div', 'ai-row');
    const deviceSel = h('select');
    for (const [id, p] of Object.entries(Dev.DEVICE_PRESETS)) {
      const o = h('option', '', id === 'desktop' ? '桌面(還原)' : p.label);
      o.value = id;
      deviceSel.append(o);
    }
    els.deviceSel = deviceSel;
    deviceRow.append(
      h('span', 'dev-label', '裝置模擬'),
      deviceSel,
      btn('套用', '', async () => {
        const res = await ctx.api.device(deviceSel.value).catch((e) => ({ error: errText(e) }));
        ctx.note(res.error ? '裝置模擬失敗:' + res.error : '已套用裝置模擬(重新整理頁面效果最完整)');
      }),
    );
    const captureRow = h('div', 'ai-row');
    captureRow.append(
      btn('截圖存檔', '', async () => {
        const res = await ctx.api.screenshot().catch((e) => ({ error: errText(e) }));
        if (res.saved) ctx.note('截圖已存:' + res.saved);
        else if (res.error) ctx.note('截圖失敗:' + res.error);
      }),
      btn('存成 PDF', '', async () => {
        const res = await ctx.api.pdf().catch((e) => ({ error: errText(e) }));
        if (res.saved) ctx.note('PDF 已存:' + res.saved);
        else if (res.error) ctx.note('PDF 失敗:' + res.error);
      }),
      btn('清除本站資料', '', async () => {
        const res = await ctx.api.clearSite().catch((e) => ({ error: errText(e) }));
        if (res.cleared) ctx.note('已清除 ' + res.cleared + ' 的資料');
        else if (res.error) ctx.note(res.error);
      }),
    );
    infoSec.append(infoBtns, els.infoBox, els.pickBox, deviceRow, captureRow,
      h('p', 'tip', '元素挑選器:按下去後在網頁上移動滑鼠,點一下元素就顯示它的選擇器與樣式;Esc 取消。'));
    els.devSecs.info = infoSec;

    /* Console */
    const consoleSec = h('div', 'ai-sec');
    const consoleBtns = h('div', 'ai-row');
    els.consoleFilter = h('select');
    for (const [v, label] of [['all', '全部'], ['error', '只看錯誤'], ['warn', '警告以上']]) {
      const o = h('option', '', label);
      o.value = v;
      els.consoleFilter.append(o);
    }
    els.consoleFilter.addEventListener('change', renderConsole);
    consoleBtns.append(els.consoleFilter, btn('清除', '', () => ctx.api.clearConsole()));
    els.consoleBox = h('div', 'dev-log');
    consoleSec.append(consoleBtns, els.consoleBox,
      h('p', 'tip', '收集所有分頁的 console 輸出(最近 300 筆)。完整的開發人員工具按 F12。'));
    els.devSecs.console = consoleSec;

    /* JS 主控台 */
    const evalSec = h('div', 'ai-sec');
    els.evalInput = h('textarea', 'dev-eval');
    els.evalInput.rows = 4;
    els.evalInput.placeholder = '在目前分頁執行 JavaScript,例如 document.title（Ctrl+Enter 執行）';
    els.evalInput.spellcheck = false;
    els.evalOut = h('pre', 'dev-out', '');
    const evalBtns = h('div', 'ai-row');
    evalBtns.append(
      btn('執行', 'primary', runEval),
      btn('清除輸出', '', () => { els.evalOut.textContent = ''; }),
    );
    els.evalInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runEval(); }
    });
    evalSec.append(els.evalInput, evalBtns, els.evalOut);
    els.devSecs.eval = evalSec;

    /* 網路 */
    const netSec = h('div', 'ai-sec');
    els.netSummary = h('div', 'ai-badge');
    els.blockToggle = h('input');
    els.blockToggle.type = 'checkbox';
    const blockLabel = h('label', 'ai-check');
    blockLabel.append(els.blockToggle, h('span', '', '攔截常見追蹤 / 廣告網域'));
    els.blockToggle.addEventListener('change', () => {
      ctx.settings.update({ browsing: { blockTrackers: els.blockToggle.checked } })
        .then(() => ctx.note(els.blockToggle.checked ? '已開啟追蹤器攔截' : '已關閉追蹤器攔截'))
        .catch((e) => ctx.note('設定失敗:' + errText(e)));
    });
    const netBtns = h('div', 'ai-row');
    netBtns.append(btn('清除紀錄', '', () => ctx.api.clearNetwork()));
    els.netBox = h('div', 'dev-log');
    netSec.append(els.netSummary, blockLabel, netBtns, els.netBox,
      h('p', 'tip', '記錄最近 200 個網路請求(方法、狀態、類型、耗時)。攔截清單是內建的常見追蹤網域,開啟後某些網站功能可能受影響。'));
    els.devSecs.network = netSec;

    /* 工具箱 */
    const toolsSec = h('div', 'ai-sec');
    els.toolInput = h('textarea', 'dev-eval');
    els.toolInput.rows = 4;
    els.toolInput.placeholder = '貼上要轉換的文字…';
    els.toolInput.spellcheck = false;
    els.toolOut = h('pre', 'dev-out', '');
    const toolBtns = h('div', 'ai-row dev-tools');
    const run = (fn) => () => {
      try {
        els.toolOut.textContent = String(fn(els.toolInput.value));
      } catch (err) {
        els.toolOut.textContent = '✖ ' + err.message;
      }
    };
    toolBtns.append(
      btn('JSON 格式化', '', run((t) => Dev.jsonFormat(t, 2))),
      btn('JSON 壓縮', '', run((t) => Dev.jsonFormat(t, 0))),
      btn('Base64 編碼', '', run((t) => Dev.base64Encode(t))),
      btn('Base64 解碼', '', run((t) => Dev.base64Decode(t))),
      btn('URL 編碼', '', run((t) => encodeURIComponent(t))),
      btn('URL 解碼', '', run((t) => decodeURIComponent(t))),
      btn('時間戳轉換', '', run((t) => {
        const r = t.trim() ? Dev.timestampConvert(t) : Dev.timestampConvert(String(Date.now()));
        return `秒:${r.seconds}\n毫秒:${r.milliseconds}\n本地:${r.local}\nISO:${r.iso}`;
      })),
      btn('產生 UUID', '', run(() => (crypto.randomUUID ? crypto.randomUUID() : '此環境不支援'))),
      btn('SHA-256', '', async () => {
        try {
          const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(els.toolInput.value));
          els.toolOut.textContent = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
        } catch (err) {
          els.toolOut.textContent = '✖ ' + err.message;
        }
      }),
      btn('顏色轉換', '', run((t) => {
        const rgb = Dev.hexToRgb(t);
        return `${rgb.hex}\nrgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
      })),
      btn('字數統計', '', run((t) => {
        const s = Dev.textStats(t);
        return `字元:${s.chars}(不含空白 ${s.charsNoSpace})\n字詞:${s.words}\n行數:${s.lines}\n位元組:${s.bytes}`;
      })),
      btn('複製結果', '', () => {
        if (els.toolOut.textContent) {
          navigator.clipboard.writeText(els.toolOut.textContent).then(() => ctx.note('已複製'));
        }
      }),
    );
    toolsSec.append(els.toolInput, toolBtns, els.toolOut,
      h('p', 'tip', '工具箱全部在本機轉換,不會把文字送出去。時間戳留空按「時間戳轉換」會顯示現在的時間。'));
    els.devSecs.tools = toolsSec;

    for (const sec of Object.values(els.devSecs)) {
      sec.hidden = sec !== infoSec;
      root.append(sec);
    }
  }

  function showDevTab(id) {
    for (const [key, b] of Object.entries(els.devTabs)) b.classList.toggle('on', key === id);
    for (const [key, sec] of Object.entries(els.devSecs)) sec.hidden = key !== id;
    if (id === 'info') loadPageInfo();
    if (id === 'console' || id === 'network') refreshDevState();
  }

  async function loadPageInfo() {
    if (!els.infoBox) return;
    const res = await ctx.api.pageInfo().catch((e) => ({ error: errText(e) }));
    if (res.error) {
      els.infoBox.textContent = '讀不到頁面資訊:' + res.error;
      return;
    }
    const i = res.info;
    const rows = [
      ['標題', i.title], ['網址', i.url], ['User-Agent', i.userAgent],
      ['語言', i.language], ['可視區域', i.viewport], ['裝置像素比', i.devicePixelRatio],
      ['螢幕', i.screen], ['DOM 節點', i.domNodes], ['狀態', i.readyState],
      ['載入時間', i.loadMs == null ? '—' : Dev.formatDuration(i.loadMs)],
      ['DOMContentLoaded', i.domContentLoadedMs == null ? '—' : Dev.formatDuration(i.domContentLoadedMs)],
      ['傳輸大小', i.transferBytes == null ? '—' : Dev.formatBytes(i.transferBytes)],
      ['Cookie', res.cookieCount == null ? (i.cookieNames.join(', ') || '無') : res.cookieCount + ' 個'],
      ['localStorage', i.localStorageKeys.length ? i.localStorageKeys.join(', ') : '無'],
      ['sessionStorage', i.sessionStorageKeys.length ? i.sessionStorageKeys.join(', ') : '無'],
    ];
    els.infoBox.replaceChildren(...rows.map(([k, v]) => {
      const row = h('div', 'dev-row');
      row.append(h('span', 'dev-k', k), h('span', 'dev-v', String(v)));
      return row;
    }));
  }

  async function pickElement() {
    els.pickBox.textContent = '在網頁上點一個元素…(Esc 取消)';
    const res = await ctx.api.pick().catch((e) => ({ error: errText(e) }));
    if (res.error) { els.pickBox.textContent = '挑選失敗:' + res.error; return; }
    if (!res.picked) { els.pickBox.textContent = '已取消挑選。'; return; }
    const p = res.picked;
    const rows = [
      ['選擇器', p.selector], ['標籤', p.tag], ['文字', p.text || '—'],
      ['位置 / 大小', `${p.rect.x}, ${p.rect.y} · ${p.rect.width}×${p.rect.height}`],
      ['字型', p.font], ['顏色', p.color], ['背景', p.background],
    ];
    if (p.href) rows.push(['連結', p.href]);
    els.pickBox.replaceChildren(
      h('b', '', '挑選的元素'),
      ...rows.map(([k, v]) => {
        const row = h('div', 'dev-row');
        row.append(h('span', 'dev-k', k), h('span', 'dev-v', String(v)));
        return row;
      }),
      h('pre', 'dev-out', p.outerHTML),
    );
  }

  async function runEval() {
    const code = els.evalInput.value.trim();
    if (!code) return;
    els.evalOut.textContent = '執行中…';
    const res = await ctx.api.eval(code).catch((e) => ({ error: errText(e) }));
    els.evalOut.textContent = res.error ? '✖ ' + res.error : (res.ok ? res.result : '✖ ' + res.result);
  }

  const LEVEL_NAMES = ['verbose', 'info', 'warning', 'error'];
  function renderConsole() {
    if (!els.consoleBox) return;
    const filter = els.consoleFilter.value;
    const rows = devState.console.filter((c) => {
      if (filter === 'error') return c.level >= 3;
      if (filter === 'warn') return c.level >= 2;
      return true;
    });
    els.consoleBox.replaceChildren(...(rows.length ? rows.map((c) => {
      const row = h('div', 'dev-log-row lvl' + Math.min(3, c.level || 0));
      row.append(
        h('span', 'dev-time', timeText(c.at)),
        h('span', 'dev-lvl', LEVEL_NAMES[Math.min(3, c.level || 0)] || ''),
        h('span', 'dev-msg', c.message),
      );
      return row;
    }) : [h('div', 'empty', '還沒有 console 輸出。')]));
  }

  function renderNetwork() {
    if (!els.netBox) return;
    els.netSummary.textContent = `最近 ${devState.network.length} 個請求 · 已攔截追蹤器 ${devState.blockedTrackers} 個`;
    els.blockToggle.checked = !!devState.blockTrackers;
    els.netBox.replaceChildren(...(devState.network.length ? devState.network.map((n) => {
      const row = h('div', 'dev-log-row' + (n.error || n.status >= 400 ? ' lvl3' : ''));
      row.append(
        h('span', 'dev-time', timeText(n.at)),
        h('span', 'dev-lvl', n.error ? 'ERR' : String(n.status || '')),
        h('span', 'dev-msg', `${n.method} ${n.url}${n.type ? ' · ' + n.type : ''}${n.durationMs != null ? ' · ' + Dev.formatDuration(n.durationMs) : ''}${n.error ? ' · ' + n.error : ''}`),
      );
      return row;
    }) : [h('div', 'empty', '還沒有網路紀錄,重新整理頁面看看。')]));
  }

  async function refreshDevState() {
    const res = await ctx.api.state().catch(() => null);
    if (!res) return;
    devState = res;
    renderConsole();
    renderNetwork();
  }

  function build() {
    if (built) return;
    built = true;
    buildDownloads();
    buildDev();
  }

  function init(opts) {
    ctx = opts;
    build();
    ctx.onDownloads((list) => {
      downloadsList = list || [];
      renderDownloads();
    });
    ctx.onDevEvent(() => refreshDevState());
    ctx.downloads.list().then((list) => {
      downloadsList = list || [];
      renderDownloads();
    }).catch(() => {});
  }

  function show(mode) {
    build();
    if (mode === 'downloads') {
      ctx.downloads.list().then((list) => {
        downloadsList = list || [];
        renderDownloads();
      }).catch(() => {});
    } else if (mode === 'dev') {
      refreshDevState();
      loadPageInfo();
    }
  }

  function hide() { /* 面板關閉不清除紀錄 */ }

  window.SolovDevUI = { init, show, hide };
}());
