'use strict';
/* 無頭模式整合測試:用假的 electron 實際跑 main.js 的 --headless 流程 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { startApp } = require('./helpers/fakeapp');

let passed = 0;
async function check(name, fn) {
  await fn();
  passed++;
  console.log('  ok ', name);
}

/** 攔截 console.log / console.error,回傳收集到的文字 */
function captureConsole() {
  const out = [];
  const err = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...a) => out.push(a.join(' '));
  console.error = (...a) => err.push(a.join(' '));
  return {
    out, err,
    restore() { console.log = origLog; console.error = origErr; },
  };
}

async function headlessApp(argv, opts = {}) {
  const cap = captureConsole();
  try {
    const app = await startApp({ argv, skipLoad: true, ...opts });
    const wc = app.windows[0].webContents;
    await app.waitFor(() => wc.loaded.length > 0, 'headless loadURL');
    return { app, wc, cap };
  } catch (e) {
    cap.restore();
    throw e;
  }
}

async function finish(app, wc, cap) {
  wc.emit('did-finish-load');
  await app.waitFor(() => app.electron.app.exitCode !== undefined, 'headless exit');
  cap.restore();
  return app.electron.app.exitCode;
}

(async () => {
  await check('--headless --dump-dom:離屏視窗載入、輸出 HTML、結束碼 0', async () => {
    const { app, wc, cap } = await headlessApp(['--headless', 'https://example.com/', '--dump-dom']);
    assert.strictEqual(app.win.opts.show, false);
    assert.strictEqual(app.win.opts.webPreferences.offscreen, true);
    assert.strictEqual(app.electron.app.hwAccelDisabled, true);
    assert.ok(app.electron.app.getPath('userData').endsWith('-headless'), '預設用獨立的無頭設定檔');
    wc._title = 'Example';
    wc.nextResult = '<html><body>hi</body></html>';
    const code = await finish(app, wc, cap);
    assert.strictEqual(code, 0);
    assert.ok(cap.out.join('\n').includes('<html><body>hi</body></html>'));
  });

  await check('沒有輸出選項時印標題與最終網址;裸網域會補 https', async () => {
    const { app, wc, cap } = await headlessApp(['--headless', 'example.com']);
    assert.strictEqual(wc.loaded[0], 'https://example.com');
    wc._title = 'Example Domain';
    const code = await finish(app, wc, cap);
    assert.strictEqual(code, 0);
    assert.ok(cap.out.join('\n').includes('Example Domain'));
  });

  await check('--screenshot 與 --print-to-pdf 會寫出檔案', async () => {
    const shot = path.join(require('os').tmpdir(), `solov-shot-${Date.now()}.png`);
    const pdf = shot.replace(/\.png$/, '.pdf');
    const { app, wc, cap } = await headlessApp(
      ['--headless', 'https://example.com/', `--screenshot=${shot}`, `--print-to-pdf=${pdf}`],
    );
    const code = await finish(app, wc, cap);
    assert.strictEqual(code, 0);
    assert.strictEqual(fs.readFileSync(shot, 'utf8'), 'fake-png');
    assert.strictEqual(fs.readFileSync(pdf, 'utf8'), 'fake-pdf');
    fs.unlinkSync(shot);
    fs.unlinkSync(pdf);
  });

  await check('--eval + --json + --output:結果以 JSON 寫入檔案', async () => {
    const outFile = path.join(require('os').tmpdir(), `solov-out-${Date.now()}.json`);
    const { app, wc, cap } = await headlessApp(
      ['--headless', 'https://example.com/', '--eval=document.title', '--json', `--output=${outFile}`],
    );
    wc._title = 'T';
    wc.nextResult = 'T';
    const code = await finish(app, wc, cap);
    assert.strictEqual(code, 0);
    const data = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    assert.strictEqual(data.ok, true);
    assert.strictEqual(data.title, 'T');
    assert.strictEqual(data.evalResult, 'T');
    fs.unlinkSync(outFile);
  });

  await check('載入失敗:結束碼 1,錯誤印到 stderr', async () => {
    const { app, wc, cap } = await headlessApp(['--headless', 'https://nope.example/', '--dump-dom']);
    wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://nope.example/', true);
    await app.waitFor(() => app.electron.app.exitCode !== undefined, 'headless exit');
    cap.restore();
    assert.strictEqual(app.electron.app.exitCode, 1);
    assert.ok(cap.err.join('\n').includes('載入失敗'));
  });

  await check('--run-scripts 只套用已啟用且網址符合的腳本', async () => {
    const { app, wc, cap } = await headlessApp(
      ['--headless', 'https://example.com/', '--run-scripts', '--dump-text'],
      {
        files: {
          'userData/scripts.json': [
            { id: '1', name: 'on', code: 'window.__on = 1;', enabled: true, match: 'example.com' },
            { id: '2', name: 'off', code: 'window.__off = 1;', enabled: false, match: '' },
            { id: '3', name: 'other', code: 'window.__other = 1;', enabled: true, match: 'other.com' },
          ],
        },
      },
    );
    wc.nextResult = 'page text';
    const code = await finish(app, wc, cap);
    assert.strictEqual(code, 0);
    const ran = wc.executed.join('\n');
    assert.ok(ran.includes('__on'));
    assert.ok(!ran.includes('__off'));
    assert.ok(!ran.includes('__other'));
  });

  await check('無頭模式權限:需要詢問的一律封鎖,不跳對話框', async () => {
    const { app, wc, cap } = await headlessApp(['--headless', 'https://example.com/']);
    const handler = app.permHandler();
    assert.ok(handler, 'permission handler registered');
    const allowed = await new Promise((resolve) => {
      handler(wc, 'media', resolve, { requestingUrl: 'https://example.com/' });
    });
    assert.strictEqual(allowed, false);
    assert.strictEqual(app.boxes.length, 0);
    await finish(app, wc, cap);
  });

  console.log(`\n${passed} checks passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
