'use strict';

/**
 * 無頭模式(headless)的命令列參數解析(純函式,不依賴 Electron)。
 *
 * 用法:SolovBrowser.exe --headless <網址…> [選項]
 * 不開視窗,在背景載入網頁,完成後把結果輸出並結束程式。
 * 網址要寫在 --headless 之後(它前面的參數是 Electron / 應用程式路徑,不算網址)。
 */

const VALUE_FLAGS = {
  '--screenshot': 'screenshot',
  '--print-to-pdf': 'pdf',
  '--pdf': 'pdf',
  '--eval': 'evalCode',
  '--output': 'output',
  '--window-size': 'windowSize',
  '--timeout': 'timeout',
  '--wait': 'wait',
  '--virtual-time-budget': 'wait',
  '--user-agent': 'userAgent',
  '--user-data-dir': 'userDataDir',
  '--tor-socks': 'torSocks',
};
// 可以不給值、用預設檔名的旗標
const OPTIONAL_VALUE = { '--screenshot': 'screenshot.png', '--print-to-pdf': 'output.pdf', '--pdf': 'output.pdf' };
const BOOL_FLAGS = {
  '--dump-dom': 'dumpDom',
  '--dump-text': 'dumpText',
  '--json': 'json',
  '--run-scripts': 'runScripts',
  '--tor': 'tor',
  '--use-default-profile': 'useDefaultProfile',
  '--verbose': 'verbose',
};

const USAGE = [
  '索洛夫瀏覽器 Solov Browser — 無頭模式',
  '',
  '用法:SolovBrowser.exe --headless <網址…> [選項]',
  '不開視窗,在背景載入網頁,輸出結果後結束。網址可以是完整網址、網域(example.com)、',
  '本機檔案路徑,或搜尋關鍵字(用設定裡的預設搜尋引擎,支援 @yt 這類關鍵字)。',
  '可以給多個網址,依序處理。',
  '',
  '選項:',
  '  --dump-dom              輸出載入後的 HTML(document.documentElement.outerHTML)',
  '  --dump-text             輸出頁面文字(document.body.innerText)',
  '  --screenshot[=檔名]     截圖成 PNG(預設 screenshot.png;多個網址會加 -1、-2…)',
  '  --print-to-pdf[=檔名]   列印成 PDF(預設 output.pdf;多個網址會加 -1、-2…)',
  '  --eval=<JavaScript>     在頁面執行運算式並輸出結果(可以用 await)',
  '  --run-scripts           先套用已啟用的使用者腳本(遵守各腳本的網址限定),再輸出/截圖',
  '  --tor                   .onion 網址走 Tor(啟動隨附 tor.exe;一般網站直連)',
  '  --tor-socks=<位址>      改用指定的 SOCKS5(例如 127.0.0.1:9050),不啟動內建 tor',
  '  --json                  以 JSON 輸出(網址、標題、是否成功,以及上面要求的內容)',
  '  --output=<檔名>         把文字輸出寫到檔案,而不是印在主控台',
  '  --window-size=寬,高     畫面大小(預設 1280,800;也可以寫 1280x800)',
  '  --wait=<毫秒>           載入完成後再等多久才輸出/截圖(給動態內容時間;別名 --virtual-time-budget)',
  '  --timeout=<毫秒>        每個網址最多等多久(預設 30000)',
  '  --user-agent=<字串>     這次執行用的 User-Agent(不改設定)',
  '  --user-data-dir=<資料夾> 使用指定的設定檔資料夾(Cookie、快取、設定、腳本都在裡面)',
  '  --use-default-profile   共用一般模式的設定檔(登入狀態共用;一般模式開著時不要用)',
  '  --verbose               把頁面的 console 輸出與進度印到 stderr',
  '  --help                  顯示這份說明',
  '',
  '沒有指定任何輸出選項時,只印出每個網址的標題與最終網址(檢查頁面能不能載入)。',
  '結束碼:0 = 全部成功,1 = 有網址載入/執行失敗,2 = 參數錯誤。',
  '',
  '預設使用獨立的無頭設定檔(SolovBrowser-headless),不會干擾一般模式的視窗與登入狀態;',
  '但設定(settings.json)與使用者腳本(scripts.json)仍讀一般模式的那一份。',
  '注意:Windows 的 exe 從命令提示字元執行時,主控台輸出可能不會顯示;',
  '需要文字結果時請加 --output=<檔名>,或用 run.bat 執行。',
].join('\n');

function parseArgs(argv) {
  const opts = {
    headless: false,
    help: false,
    urls: [],
    dumpDom: false,
    dumpText: false,
    screenshot: '',
    pdf: '',
    evalCode: '',
    output: '',
    json: false,
    runScripts: false,
    tor: false,
    torSocks: '',
    useDefaultProfile: false,
    verbose: false,
    width: 1280,
    height: 800,
    timeoutMs: 30000,
    waitMs: 0,
    userAgent: '',
    userDataDir: '',
    errors: [],
  };
  const args = Array.isArray(argv) ? argv.map(String) : [];
  let seenHeadless = false;
  let onlyUrls = false; // '--' 之後全部當網址

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (onlyUrls) {
      opts.urls.push(arg);
      continue;
    }
    if (arg === '--') {
      onlyUrls = true;
      continue;
    }
    if (arg === '--headless' || arg.startsWith('--headless=')) {
      opts.headless = true;
      seenHeadless = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (!arg.startsWith('-')) {
      // --headless 之前的位置參數是應用程式路徑(例如開發模式的 '.');之後才是網址
      if (seenHeadless) opts.urls.push(arg);
      continue;
    }
    if (!seenHeadless) continue; // 一般模式的旗標(例如 --safe-mode)不歸這裡管

    const eq = arg.indexOf('=');
    const flag = eq >= 0 ? arg.slice(0, eq) : arg;
    let value = eq >= 0 ? arg.slice(eq + 1) : null;

    if (BOOL_FLAGS[flag]) {
      opts[BOOL_FLAGS[flag]] = true;
      continue;
    }
    if (VALUE_FLAGS[flag]) {
      if (value === null) {
        const next = args[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          value = next;
          i++;
        } else if (OPTIONAL_VALUE[flag]) {
          value = OPTIONAL_VALUE[flag];
        } else {
          opts.errors.push(`${flag} 需要一個值,例如 ${flag}=…`);
          continue;
        }
      }
      applyValue(opts, flag, value);
      continue;
    }
    opts.errors.push(`不認得的選項:${flag}(用 --help 看用法)`);
  }

  if (opts.headless && !opts.help && opts.urls.length === 0 && opts.errors.length === 0) {
    opts.errors.push('無頭模式需要至少一個網址,例如:--headless https://example.com --dump-dom');
  }
  return opts;
}

function applyValue(opts, flag, value) {
  const key = VALUE_FLAGS[flag];
  if (key === 'windowSize') {
    const m = /^(\d+)[,xX](\d+)$/.exec(String(value).trim());
    if (!m) {
      opts.errors.push(`--window-size 格式不對:${value}(要像 1280,800)`);
      return;
    }
    opts.width = Math.min(10000, Math.max(200, Number(m[1])));
    opts.height = Math.min(10000, Math.max(200, Number(m[2])));
    return;
  }
  if (key === 'timeout' || key === 'wait') {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) {
      opts.errors.push(`${flag} 要是毫秒數:${value}`);
      return;
    }
    if (key === 'timeout') opts.timeoutMs = Math.min(600000, Math.max(1000, Math.round(n)));
    else opts.waitMs = Math.min(600000, Math.round(n));
    return;
  }
  opts[key] = String(value);
}

/** 多個網址共用同一個輸出檔名時,第 2 個起在副檔名前加 -2、-3… */
function numberedFile(file, index, total) {
  if (total <= 1 || index === 0) return file;
  const dot = file.lastIndexOf('.');
  const slash = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  if (dot > slash + 1) return `${file.slice(0, dot)}-${index + 1}${file.slice(dot)}`;
  return `${file}-${index + 1}`;
}

module.exports = { parseArgs, numberedFile, USAGE };
