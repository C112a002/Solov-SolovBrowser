'use strict';
/* 內建 AI 助手 + Google 登入 UA:用假 electron 把 main.js 跑起來,
 * AI API 用假的 fetch,頁面快照/動作結果用假 webContents 的佇列回傳。 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { startApp } = require('./helpers/fakeapp');

let checks = 0;
const ok = (name) => { checks++; console.log('  ok  ' + name); };

const aiEvents = (app) => app.win.webContents.sent.filter(([c]) => c === 'ai:event').map(([, p]) => p);
const planReply = (plan) => ({
  ok: true,
  text: async () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(plan) } }] }),
});

(async () => {
  const app = await startApp();
  const wc = app.activeWC();
  wc._url = 'https://example.com/';
  wc.emit('did-navigate');
  wc._loading = false;
  wc.emit('dom-ready');

  /* 面板與快速鍵 */
  app.send(app.win, 'panel:toggle', 'ai');
  assert.strictEqual(app.state().panelMode, 'ai');
  assert.strictEqual(app.state().panelOpen, true);
  app.press(wc, { key: 'A', alt: true, shift: true });
  assert.strictEqual(app.state().panelOpen, false, 'Alt+Shift+A toggles the AI panel');
  ok('ai panel: opens via panel toggle, Alt+Shift+A shortcut works');

  /* 設定:Key 加密存檔、介面拿不到原文 */
  let r = await app.invoke(app.win, 'ai:get');
  assert.strictEqual(r.config.active, 'openai');
  assert.strictEqual(r.running, false);
  r = await app.invoke(app.win, 'ai:save', {
    active: 'openai', autoRun: true,
    profiles: { openai: { key: 'sk-test-key-123', base: 'https://api.openai.com/v1', model: 'gpt-4o', proto: 'openai' } },
  });
  assert.strictEqual(r.config.profiles.openai.hasKey, true);
  assert.strictEqual(r.config.profiles.openai.key, '');
  const onDisk = fs.readFileSync(path.join(app.userData, 'ai.json'), 'utf8');
  assert.ok(!onDisk.includes('sk-test-key-123'), 'api key is not stored in plain text');
  assert.ok(onDisk.includes('enc:'), 'api key stored encrypted');
  ok('ai config: key encrypted on disk, never returned to the UI');

  /* 任務迴圈:快照 → AI 計畫 → 執行 → 下一回合完成 */
  const fetchCalls = [];
  const plans = [
    { thought: '點搜尋', actions: [{ type: 'click', id: 1 }], done: false, summary: '' },
    { thought: '', actions: [], done: true, summary: '完成了' },
  ];
  global.fetch = async (url, opts) => {
    fetchCalls.push({ url, opts });
    return planReply(plans.shift());
  };
  wc.results = [
    { text: 'URL: https://example.com/\n[1] button "搜尋"', count: 1, url: 'https://example.com/', title: 'Example' },
    [{ label: 'click [1] 搜尋', risky: false, nav: false }],
    { ok: true, label: 'click [1] 搜尋', message: '', nav: false },
    { text: 'URL: https://example.com/\n結果頁', count: 0, url: 'https://example.com/', title: 'Example' },
  ];
  r = await app.invoke(app.win, 'ai:run', '幫我搜尋');
  assert.strictEqual(r.started, true);
  await app.waitFor(() => aiEvents(app).some((e) => e.type === 'log' && e.cls === 'final' && e.text === '完成了'), 'ai task done').catch((e) => { console.log(JSON.stringify(aiEvents(app), null, 1)); throw e; });
  assert.strictEqual(fetchCalls.length, 2);
  assert.strictEqual(fetchCalls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.strictEqual(fetchCalls[0].opts.headers.authorization, 'Bearer sk-test-key-123');
  const sentBody = JSON.parse(fetchCalls[0].opts.body);
  assert.ok(sentBody.messages[1].content.includes('幫我搜尋'));
  assert.ok(sentBody.messages[1].content.includes('[1] button'));
  assert.ok(wc.executed.some((c) => c.includes('pageSnapshot') || c.includes('Interactive elements')), 'snapshot script injected');
  r = await app.invoke(app.win, 'ai:get');
  assert.strictEqual(r.running, false);
  ok('ai task: snapshot -> plan -> execute -> done, api called from main with stored key');

  /* 手動模式:執行前要確認,取消就停 */
  await app.invoke(app.win, 'ai:save', { autoRun: false });
  plans.push({ thought: '', actions: [{ type: 'click', id: 1 }], done: false, summary: '' });
  wc.results = [
    { text: 'URL: https://example.com/', count: 1, url: 'https://example.com/', title: 'Example' },
    [{ label: 'click [1] 刪除', risky: true, nav: false }],
  ];
  const before = aiEvents(app).length;
  r = await app.invoke(app.win, 'ai:run', '刪掉它');
  assert.strictEqual(r.started, true);
  await app.waitFor(() => aiEvents(app).slice(before).some((e) => e.type === 'confirm'), 'confirm request');
  const confirm = aiEvents(app).slice(before).find((e) => e.type === 'confirm');
  assert.strictEqual(confirm.actions[0].risky, true);
  app.send(app.win, 'ai:confirm', false);
  await app.waitFor(() => aiEvents(app).slice(before).some((e) => e.type === 'log' && e.cls === 'final'), 'cancelled end');
  assert.ok(aiEvents(app).slice(before).some((e) => e.text === '已取消。'));
  ok('ai task: manual mode asks before executing, cancel stops the task');

  /* 沒填 Key 時不啟動,提示去設定 */
  await app.invoke(app.win, 'ai:save', { active: 'gemini', profiles: { gemini: { key: null, base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash', proto: 'openai' } } });
  r = await app.invoke(app.win, 'ai:run', '做事');
  assert.ok(r.error && r.needSettings);
  ok('ai task: missing api key refuses to start and points to settings');

  /* Google 登入 UA:進登入網域切 Electron 原生 UA,離開換回一般 Chrome UA */
  wc.emit('did-start-navigation', {}, 'https://accounts.google.com/v3/signin/identifier', false, true);
  assert.ok(wc.ua.includes('Electron/'), 'google sign-in gets the Electron UA: ' + wc.ua);
  assert.ok(wc.ua.includes('SolovBrowser/'), 'google sign-in UA carries the app name');
  wc.emit('did-start-navigation', {}, 'https://example.com/', false, true);
  assert.ok(!wc.ua.includes('Electron'), 'other sites get plain Chrome UA: ' + wc.ua);
  wc.emit('did-redirect-navigation', {}, 'https://accounts.youtube.com/accounts/SetSID', false, true);
  assert.ok(wc.ua.includes('Electron/'), 'redirect into google sign-in also switches UA');
  ok('google sign-in: UA switches to Electron identity on sign-in hosts only');

  /* 落到拒絕頁:清掉登入網域 Cookie 並重新載入登入頁(只做一次) */
  app.ses.cookies.list = [{ name: 'SID', domain: '.google.com', path: '/' }, { name: 'HSID', domain: 'accounts.google.com', path: '/' }];
  wc._url = 'https://accounts.google.com/v3/signin/rejected?rrk=46';
  wc.emit('did-navigate', {}, wc._url);
  await app.waitFor(() => app.ses.cookies.removed.length >= 2, 'auth cookies cleared');
  await app.waitFor(() => wc.loaded.includes('https://accounts.google.com/'), 'sign-in reloaded');
  const removedOnce = app.ses.cookies.removed.length;
  wc._url = 'https://accounts.google.com/v3/signin/rejected?rrk=46';
  wc.emit('did-navigate', {}, wc._url);
  await app.flush(150);
  assert.strictEqual(app.ses.cookies.removed.length, removedOnce, 'cookie clearing happens once per tab, no loop');
  ok('google sign-in: rejected page clears auth cookies once and reloads sign-in');

  delete global.fetch;
  console.log(`${checks} checks passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
