'use strict';
/* 開發者實用工具純函式:追蹤器清單、格式化、工具箱轉換。 */
const assert = require('assert');
const Dev = require('../lib/devtools');

let checks = 0;
const ok = (name) => { checks++; console.log('  ok  ' + name); };

assert.strictEqual(Dev.isTrackerUrl('https://www.google-analytics.com/analytics.js'), true);
assert.strictEqual(Dev.isTrackerUrl('https://connect.facebook.net/en_US/fbevents.js'), true);
assert.strictEqual(Dev.isTrackerUrl('https://example.com/script.js'), false);
assert.strictEqual(Dev.isTrackerUrl('https://notgoogle-analytics.com.evil.test/'), false);
assert.strictEqual(Dev.isTrackerUrl('not a url'), false);
ok('trackers: known domains and subdomains match, lookalikes do not');

assert.strictEqual(Dev.formatBytes(512), '512 B');
assert.strictEqual(Dev.formatBytes(2048), '2.0 KB');
assert.strictEqual(Dev.formatBytes(5 * 1024 * 1024), '5.0 MB');
assert.strictEqual(Dev.formatDuration(250), '250 ms');
assert.strictEqual(Dev.formatDuration(2500), '2.5 s');
ok('format: bytes and duration');

assert.strictEqual(Dev.jsonFormat('{"a":1}', 2), '{\n  "a": 1\n}');
assert.strictEqual(Dev.jsonFormat('{"a":1}', 0), '{"a":1}');
assert.throws(() => Dev.jsonFormat('{bad'), SyntaxError);
assert.strictEqual(Dev.base64Decode(Dev.base64Encode('索洛夫瀏覽器 ✓')), '索洛夫瀏覽器 ✓', 'base64 round-trips unicode');
const ts = Dev.timestampConvert('1700000000');
assert.strictEqual(ts.seconds, 1700000000);
assert.strictEqual(ts.milliseconds, 1700000000000);
assert.strictEqual(Dev.timestampConvert('1700000000000').seconds, 1700000000, 'milliseconds detected');
assert.throws(() => Dev.timestampConvert('hello'), /看不懂/);
assert.deepStrictEqual(Dev.hexToRgb('#0b7f8c'), { r: 11, g: 127, b: 140, hex: '#0b7f8c' });
assert.strictEqual(Dev.rgbToHex(11, 127, 140), '#0b7f8c');
assert.strictEqual(Dev.hexToRgb('#fff').hex, '#ffffff');
const stats = Dev.textStats('你好 world\n第二行');
assert.strictEqual(stats.lines, 2);
assert.ok(stats.words >= 5);
ok('toolbox: json, base64 unicode, timestamp, color, text stats');

for (const code of [Dev.pageInfoScript(), Dev.pickerScript()]) {
  assert.doesNotThrow(() => new Function('return ' + code), 'injected script parses');
}
assert.ok(Dev.pickerScript().includes('elementFromPoint'));
assert.ok(Dev.DEVICE_PRESETS.iphone.mobile);
assert.strictEqual(Dev.DEVICE_PRESETS.desktop, null);
ok('dev page scripts: page info and element picker generate valid JS');

console.log(`${checks} checks passed`);
