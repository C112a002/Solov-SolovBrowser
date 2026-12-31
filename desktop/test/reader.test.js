'use strict';
const assert = require('assert');
const Reader = require('../lib/reader');
let checks = 0;
const ok = (n) => { checks++; console.log('  ok  ' + n); };
const html = Reader.readerHtml({
  title: '測試 <文章>',
  url: 'https://example.com/a?x=1&y=2',
  parts: [
    { tag: 'p', text: '第一段 <script>alert(1)</script>' },
    { tag: 'h2', text: '小標' },
    { tag: 'img', src: 'https://example.com/i.png', alt: '圖' },
    { tag: 'li', text: '項目' },
  ],
});
assert.ok(html.includes('測試 &lt;文章&gt;'));
assert.ok(!html.includes('<script>alert'));
assert.ok(html.includes('<h2>小標</h2>'));
assert.ok(html.includes('閱讀模式'));
ok('閱讀頁產生與跳脫');
assert.ok(Reader.EXTRACT_JS.includes('querySelectorAll'));
ok('擷取腳本存在');
console.log('reader.test.js: ' + checks + ' checks passed');
