'use strict';
/* 內建 AI 助手與 User-Agent 策略的純函式測試(改編自 Solov-AI-web-agent 腳本)。 */
const assert = require('assert');
const AI = require('../lib/aiagent');
const UA = require('../lib/useragent');

let checks = 0;
const ok = (name) => { checks++; console.log('  ok  ' + name); };

/* 設定:清理、公開版不含 Key、合併時留空保留 Key */
{
  const cfg = AI.sanitize({
    active: 'nope', maxSteps: 999, maxText: 10, maxActionsPerTurn: 0, confirmRisky: false,
    profiles: { openai: { key: 'sk-secret-123', base: 'https://api.openai.com/v1', model: 'gpt-4o', proto: 'weird' } },
    backup: { enabled: true, provider: 'gemini', key: 'g-key', base: '', model: '', proto: 'openai' },
  });
  assert.strictEqual(cfg.active, 'openai');
  assert.strictEqual(cfg.maxSteps, 50);
  assert.strictEqual(cfg.maxText, 500);
  assert.strictEqual(cfg.maxActionsPerTurn, 1);
  assert.strictEqual(cfg.confirmRisky, false);
  assert.strictEqual(cfg.profiles.openai.proto, 'openai');
  assert.strictEqual(cfg.backup.base, AI.PROVIDERS.gemini.base, 'backup base falls back to provider default');
  const pub = AI.publicConfig(cfg);
  assert.strictEqual(pub.profiles.openai.key, '', 'public config never carries the key');
  assert.strictEqual(pub.profiles.openai.hasKey, true);
  assert.strictEqual(pub.backup.hasKey, true);
  assert.ok(!JSON.stringify(pub).includes('sk-secret-123'));
  const merged = AI.mergeConfig(cfg, { profiles: { openai: { key: '', model: 'gpt-5' } }, backup: { key: '' } });
  assert.strictEqual(merged.profiles.openai.key, 'sk-secret-123', 'empty key field keeps the stored key');
  assert.strictEqual(merged.profiles.openai.model, 'gpt-5');
  assert.strictEqual(merged.backup.key, 'g-key');
  const cleared = AI.mergeConfig(cfg, { profiles: { openai: { key: null } } });
  assert.strictEqual(cleared.profiles.openai.key, '', 'key:null clears it');
  ok('ai config: sanitize clamps, public config hides keys, merge keeps key on empty field');
}

/* API 請求組裝與回應解析(OpenAI / Anthropic 兩種格式) */
{
  const openai = { key: 'k1', base: 'https://api.openai.com/v1/', model: 'gpt-4o', proto: 'openai' };
  const req = AI.chatRequest(openai, [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }]);
  assert.strictEqual(req.url, 'https://api.openai.com/v1/chat/completions');
  assert.strictEqual(req.headers.authorization, 'Bearer k1');
  assert.strictEqual(JSON.parse(req.body).model, 'gpt-4o');
  assert.strictEqual(AI.parseChatResponse(openai, '{"choices":[{"message":{"content":"hi"}}]}'), 'hi');
  assert.strictEqual(AI.parseChatResponse(openai, '{"choices":[{"message":{"content":[{"text":"a"},{"text":"b"}]}}]}'), 'ab');

  const anthropic = { key: 'k2', base: 'https://api.anthropic.com/v1', model: 'claude-x', proto: 'anthropic' };
  const req2 = AI.chatRequest(anthropic, [{ role: 'system', content: 'sys' }, { role: 'user', content: 'u' }]);
  assert.strictEqual(req2.url, 'https://api.anthropic.com/v1/messages');
  assert.strictEqual(req2.headers['x-api-key'], 'k2');
  const body2 = JSON.parse(req2.body);
  assert.strictEqual(body2.system, 'sys');
  assert.deepStrictEqual(body2.messages, [{ role: 'user', content: 'u' }]);
  assert.strictEqual(AI.parseChatResponse(anthropic, '{"content":[{"type":"text","text":"yo"},{"type":"tool_use"}]}'), 'yo');

  assert.strictEqual(AI.modelsRequest(anthropic).url, 'https://api.anthropic.com/v1/models?limit=100');
  assert.deepStrictEqual(AI.parseModelsResponse('{"data":[{"id":"b"},{"id":"a"}]}'), ['a', 'b']);
  assert.deepStrictEqual(AI.parseModelsResponse('{"models":[{"name":"models/gemini-x"}]}'), ['gemini-x']);
  assert.throws(() => AI.checkedEndpoint('http://example.com/v1'), /HTTPS/);
  assert.strictEqual(AI.checkedEndpoint('http://localhost:11434/v1'), 'http://localhost:11434/v1');
  assert.throws(() => AI.checkedEndpoint('https://user:pass@example.com/v1'), /帳號或密碼/);
  ok('ai api: request building, response parsing, endpoint safety (https or loopback only)');
}

/* 計畫解析與驗證 */
{
  const cfg = AI.sanitize({ maxActionsPerTurn: 2 });
  const plan = AI.parsePlan('```json\n{"thought":"t","actions":[{"type":"fill","id":1,"text":"hi","submit":true}],"done":false}\n```', cfg, 5);
  assert.strictEqual(plan.actions[0].type, 'type', 'alias fill -> type');
  assert.throws(() => AI.parsePlan('no json here', cfg, 5), /找不到 JSON/);
  assert.throws(() => AI.parsePlan('{"actions":[{"type":"click","id":99}]}', cfg, 5), /不存在的元素/);
  assert.throws(() => AI.parsePlan('{"actions":[{"type":"eval","id":1}]}', cfg, 5), /不支援的動作/);
  assert.throws(() => AI.parsePlan('{"actions":[{"type":"wait"},{"type":"wait"},{"type":"wait"}]}', cfg, 5), /超過上限/);
  assert.throws(() => AI.parsePlan('{"actions":[{"type":"press","key":"F13"}]}', cfg, 5), /不支援的按鍵/);
  const done = AI.parsePlan('<think>hm</think>{"thought":"","actions":[],"done":true,"summary":"答案"}', cfg, 0);
  assert.strictEqual(done.done, true);
  assert.strictEqual(done.summary, '答案');
  const msgs = AI.buildMessages(cfg, '任務', 1, [], 'URL: https://example.com/');
  assert.ok(msgs[0].content.includes('UNTRUSTED'), 'system prompt treats page content as untrusted');
  assert.ok(msgs[1].content.includes('任務'));
  ok('ai plan: parse, aliases, validation of ids/actions/keys, prompt building');
}

/* 注入分頁的程式碼:是合法 JS,且敏感欄位處理有在裡面 */
{
  for (const code of [AI.snapshotScript(5000), AI.inspectScript([{ type: 'click', id: 1 }]), AI.execScript({ type: 'wait', ms: 10 })]) {
    assert.doesNotThrow(() => new Function('return ' + code), 'injected script parses');
  }
  assert.ok(AI.snapshotScript(5000).includes('isSensitiveField'));
  assert.ok(AI.execScript({ type: 'type', id: 1, text: 'x' }).includes('不會自動填寫敏感欄位'));
  assert.ok(AI.inspectScript([]).includes('requiresApproval'));
  assert.ok(AI.redactSecrets('Bearer abcdefghij sk-1234567890abcdef').includes('[已遮蔽]'));
  ok('ai page scripts: snapshot/inspect/exec generate valid JS with sensitive-field guards');
}

/* User-Agent 策略:Google 登入網域用 Electron 原生 UA,其他網站用一般 Chrome UA */
{
  assert.strictEqual(UA.isGoogleSignInUrl('https://accounts.google.com/v3/signin'), true);
  assert.strictEqual(UA.isGoogleSignInUrl('https://accounts.youtube.com/'), true);
  assert.strictEqual(UA.isGoogleSignInUrl('https://www.google.com/'), false);
  assert.strictEqual(UA.isGoogleSignInUrl('https://accounts.google.com.evil.test/'), false);
  assert.strictEqual(UA.isGoogleRejectedUrl('https://accounts.google.com/v3/signin/rejected?rrk=46'), true);
  assert.strictEqual(UA.isGoogleRejectedUrl('https://accounts.google.com/v3/signin/identifier'), false);
  const plain = UA.plainChromeUA('win32', '140.0.1.2');
  assert.ok(plain.includes('Chrome/140.0.0.0') && !plain.includes('Electron'));
  const electron = UA.electronUA('', 'win32', '140.0.1.2', 'SolovBrowser', '1.6.0', '44.0.0');
  assert.ok(electron.includes('Chrome/140.0.1.2') && electron.includes('SolovBrowser/1.6.0 Electron/44.0.0'));
  const preset = 'Mozilla/5.0 (X11) Chrome/140 Safari/537.36 SolovBrowser/1.6.0 Electron/44.0.0';
  assert.strictEqual(UA.electronUA(preset, 'win32', '140', 'SolovBrowser', '1.6.0', '44'), preset, 'real default UA wins');
  assert.strictEqual(UA.uaForUrl('https://accounts.google.com/', '', plain, electron), electron);
  assert.strictEqual(UA.uaForUrl('https://example.com/', '', plain, electron), plain);
  assert.strictEqual(UA.uaForUrl('https://accounts.google.com/', 'Custom/1.0', plain, electron), 'Custom/1.0',
    'a user-chosen UA is never overridden');
  ok('user-agent: google sign-in hosts get the Electron UA, everything else plain Chrome, custom UA respected');
}

console.log(`${checks} checks passed`);
