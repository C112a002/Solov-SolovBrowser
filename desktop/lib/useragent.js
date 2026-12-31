'use strict';

/**
 * User-Agent 策略(純函式)。
 *
 * 一般網站:偽裝成一般 Chrome(拿掉 Electron 與應用程式名稱),相容性最好。
 * Google 登入網域(accounts.google.com / accounts.youtube.com):反過來,
 * 必須呈現 Electron 自己的 UA。實測證據(2026 年多個 Electron 瀏覽器專案):
 * 乾淨的 Chrome UA 會被 Google 判定為「聲稱是 Chrome、其他訊號卻是 Chromium」,
 * 回「此瀏覽器或應用程式可能不安全」(signin/rejected);Electron 原生 UA
 * (含 Electron 與應用程式名稱)反而能正常登入,含兩步驟驗證。
 * Client Hints(Sec-CH-UA 等)一律不改,保持 Chromium 原樣。
 */

const GOOGLE_SIGNIN_HOSTS = ['accounts.google.com', 'accounts.youtube.com'];

function isGoogleSignInUrl(url) {
  try {
    return GOOGLE_SIGNIN_HOSTS.includes(new URL(String(url || '')).hostname.toLowerCase());
  } catch (_) {
    return false;
  }
}

/** Google 把登入擋下時落到的頁面;舊的拒絕 Cookie 可能讓它一直重演 */
function isGoogleRejectedUrl(url) {
  try {
    const u = new URL(String(url || ''));
    return isGoogleSignInUrl(url) && /\/signin\/rejected/i.test(u.pathname);
  } catch (_) {
    return false;
  }
}

/** 偽裝成一般 Chrome 的 UA(不含 Electron / 應用程式名稱) */
function plainChromeUA(platform, chromeVersion) {
  const major = String(chromeVersion || '140').split('.')[0];
  let os = 'X11; Linux x86_64';
  if (platform === 'win32') os = 'Windows NT 10.0; Win64; x64';
  else if (platform === 'darwin') os = 'Macintosh; Intel Mac OS X 10_15_7';
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

/**
 * Electron 自己的 UA。優先用 Electron 啟動時的預設值(app.userAgentFallback
 * 在被覆寫之前的那一份);拿不到時照 Electron 的格式自己組:
 * … Chrome/<完整版本> Safari/537.36 <AppName>/<版本> Electron/<版本>
 */
function electronUA(defaultUA, platform, chromeVersion, appName, appVersion, electronVersion) {
  if (defaultUA && /Electron\//.test(defaultUA)) return defaultUA;
  const os = platform === 'win32' ? 'Windows NT 10.0; Win64; x64'
    : platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64';
  const chrome = String(chromeVersion || '140.0.0.0');
  const app = appName ? ` ${appName}/${appVersion || '1.0.0'}` : '';
  // Electron 標記一定要在(Google 認的是它);版本拿不到時用 0.0.0 佔位,真實環境一定有版本
  const electron = ` Electron/${electronVersion || '0.0.0'}`;
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36${app}${electron}`;
}

/**
 * 這個網址該用哪個 UA:
 *   使用者自訂了 UA → 一律用自訂的(不擅自改)
 *   Google 登入網域 → Electron 原生 UA
 *   其他 → 一般 Chrome UA
 */
function uaForUrl(url, customUA, plainUA, electronUAValue) {
  if (customUA) return customUA;
  return isGoogleSignInUrl(url) ? electronUAValue : plainUA;
}

module.exports = { GOOGLE_SIGNIN_HOSTS, isGoogleSignInUrl, isGoogleRejectedUrl, plainChromeUA, electronUA, uaForUrl };
