'use strict';

/**
 * 使用者腳本的「網址限定」規則(純函式,不依賴 Electron)。
 *
 * 規則以逗號、空白或換行分隔,每一條可以是:
 *   youtube.com                 只寫網域:符合該網域與所有子網域
 *   *.example.com               同上(也包含 example.com 本身)
 *   https://example.com/*       完整網址樣式,* 代表任意字元
 *   *://example.com/path*       通訊協定也可以用 *
 *   example.com/docs*           沒寫通訊協定:比對「去掉通訊協定」後的網址
 *   !example.com/login*         開頭加 ! 代表排除
 *   *  或  <all_urls>           所有網址
 *
 * 規則是空的 = 所有網址都符合。只有排除規則 = 除了被排除的以外都符合。
 */

const cache = new Map();

function globToRegExp(glob) {
  const body = glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + body + '$', 'i');
}

function compileRule(raw) {
  let rule = raw.trim();
  if (!rule) return null;
  let neg = false;
  if (rule[0] === '!') {
    neg = true;
    rule = rule.slice(1).trim();
    if (!rule) return null;
  }
  if (rule === '*' || rule.toLowerCase() === '<all_urls>') return { neg, test: () => true };

  // 完整網址樣式(含通訊協定)
  if (/^[a-z*][a-z0-9*+.-]*:\/\//i.test(rule)) {
    const re = globToRegExp(rule);
    return { neg, test: (url) => re.test(url) };
  }

  // 只有網域(可帶 *.):子網域也算
  if (!/[/?#]/.test(rule)) {
    if (/^(\*\.)?[^*]+$/.test(rule)) {
      const domain = rule.replace(/^\*\./, '').replace(/^\./, '').toLowerCase();
      return { neg, test: (_url, host) => host === domain || host.endsWith('.' + domain) };
    }
    const re = globToRegExp(rule); // 網域裡還有別的 *,例如 www.*.com
    return { neg, test: (_url, host) => re.test(host) };
  }

  // 沒有通訊協定、但有路徑:比對去掉通訊協定後的網址
  const re = globToRegExp(rule);
  return { neg, test: (url) => re.test(url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')) };
}

function compile(text) {
  const key = String(text == null ? '' : text);
  let rules = cache.get(key);
  if (!rules) {
    rules = key.split(/[\s,]+/).map(compileRule).filter(Boolean);
    if (cache.size > 200) cache.clear();
    cache.set(key, rules);
  }
  return rules;
}

/** 網址是否符合規則文字(空規則 = 一律符合) */
function matchesUrl(text, url) {
  const rules = compile(text);
  if (!rules.length) return true;
  const href = String(url || '');
  let host = '';
  try {
    host = new URL(href).hostname.toLowerCase();
  } catch (_) { /* 沒有主機名稱 */ }
  if (rules.some((r) => r.neg && r.test(href, host))) return false;
  const includes = rules.filter((r) => !r.neg);
  return includes.length === 0 || includes.some((r) => r.test(href, host));
}

/**
 * 解析 Tampermonkey / Greasemonkey 風格的腳本檔頭,匯入檔案時用來帶入名稱與網址限定:
 *   // ==UserScript==
 *   // @name     腳本名稱
 *   // @match    https://*.example.com/*
 *   // @include  https://example.org/*
 *   // @exclude  https://example.com/login*
 *   // ==/UserScript==
 * 沒有檔頭時,只會找 `// @name`。正規表示式形式的 @include(/.../)會被忽略。
 */
function parseUserscriptHeader(code) {
  const text = String(code == null ? '' : code);
  const block = /\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/i.exec(text);
  if (!block) {
    const n = /^\s*\/\/\s*@name\s+(.+?)\s*$/m.exec(text);
    return { name: n ? n[1] : '', match: '' };
  }
  let name = '';
  const includes = [];
  const excludes = [];
  for (const line of block[1].split(/\r?\n/)) {
    const m = /^\s*\/\/\s*@([\w-]+)\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'name') {
      if (!name) name = val;
    } else if (key === 'match' || key === 'include') {
      if (!(val.length > 1 && val[0] === '/' && val[val.length - 1] === '/')) includes.push(val);
    } else if (key === 'exclude' || key === 'exclude-match') {
      if (!(val.length > 1 && val[0] === '/' && val[val.length - 1] === '/')) excludes.push(val);
    }
  }
  return { name, match: [...includes, ...excludes.map((r) => '!' + r)].join(', ') };
}

module.exports = { matchesUrl, parseUserscriptHeader };
