'use strict';
/* 閱讀模式:在頁面內擷取主要文章內容,產生乾淨的閱讀頁。
 * 自製擷取器(概念同 Mozilla Readability):找文字密度最高的區塊,
 * 保留標題與段落/清單/引言/圖片,移除導覽、廣告、表單等雜訊。 */

const EXTRACT_JS = `(() => {
  const clone = document.cloneNode(true);
  clone.querySelectorAll('script,style,noscript,nav,header,footer,aside,form,button,iframe,svg,video,audio,object,embed').forEach(e => e.remove());
  const candidates = clone.querySelectorAll('article,main,[role=main],section,div');
  let best = null, bestScore = 0;
  candidates.forEach(el => {
    const text = (el.innerText || '').trim();
    if (text.length < 200) return;
    const links = el.querySelectorAll('a').length;
    const paras = el.querySelectorAll('p').length;
    const score = text.length * (1 + paras * 0.1) / (1 + links * 0.15);
    if (score > bestScore) { bestScore = score; best = el; }
  });
  const root = best || clone.body;
  const parts = [];
  root.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,pre,img').forEach(el => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'img') {
      const src = el.currentSrc || el.src;
      if (src && !src.startsWith('data:')) parts.push({ tag, src, alt: el.alt || '' });
      return;
    }
    const text = (el.innerText || '').trim();
    if (text.length < (tag === 'p' ? 20 : 2)) return;
    parts.push({ tag, text });
  });
  return JSON.stringify({ title: document.title, url: location.href, parts: parts.slice(0, 400) });
})()`;

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function readerHtml(data) {
  const body = (data.parts || []).map((p) => {
    if (p.tag === 'img') {
      return '<figure><img src="' + escapeHtml(p.src) + '" alt="' + escapeHtml(p.alt) + '">' +
        (p.alt ? '<figcaption>' + escapeHtml(p.alt) + '</figcaption>' : '') + '</figure>';
    }
    if (p.tag === 'li') return '<li>' + escapeHtml(p.text) + '</li>';
    if (p.tag === 'blockquote') return '<blockquote>' + escapeHtml(p.text) + '</blockquote>';
    if (p.tag === 'pre') return '<pre>' + escapeHtml(p.text) + '</pre>';
    if (/^h[1-4]$/.test(p.tag)) return '<' + p.tag + '>' + escapeHtml(p.text) + '</' + p.tag + '>';
    return '<p>' + escapeHtml(p.text) + '</p>';
  }).join('\n');
  return '<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + escapeHtml(data.title) + ' — 閱讀模式</title><style>' +
    'body{margin:0;background:#f7f5f0;color:#222;font-family:"PingFang TC","Microsoft JhengHei",serif}' +
    '@media(prefers-color-scheme:dark){body{background:#17181a;color:#e4e8ec}}' +
    'main{max-width:720px;margin:0 auto;padding:48px 24px 80px;line-height:1.9;font-size:18px}' +
    'h1{font-size:30px;line-height:1.4}h2{font-size:24px}h3{font-size:20px}' +
    'p{margin:1em 0}img{max-width:100%;height:auto;border-radius:8px}' +
    'figcaption{font-size:14px;opacity:.7;text-align:center}' +
    'blockquote{border-left:3px solid #0b7f8c;margin:1em 0;padding:.2em 1em;opacity:.9}' +
    'pre{overflow:auto;background:rgba(127,127,127,.15);padding:12px;border-radius:8px;font-size:14px}' +
    '.src{font-size:14px;opacity:.7;margin-bottom:32px;word-break:break-all}' +
    '</style></head><body><main><h1>' + escapeHtml(data.title) + '</h1>' +
    '<div class="src">閱讀模式 · 來源:' + escapeHtml(data.url) + '</div>' +
    body + '</main></body></html>';
}

module.exports = { EXTRACT_JS, readerHtml, escapeHtml };
