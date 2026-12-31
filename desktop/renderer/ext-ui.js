'use strict';
/* Chrome 商店擴充套件區塊(擴充功能面板上方) */
(function () {
  const $ = (s) => document.querySelector(s);
  const input = $('#ext-input');
  const installBtn = $('#ext-install');
  const storeBtn = $('#ext-store');
  const list = $('#ext-list');
  const status = $('#ext-status');
  if (!input || !list || !window.solov || !window.solov.extensions) return;

  function render(items) {
    list.innerHTML = '';
    if (!items.length) {
      const li = document.createElement('li');
      li.className = 'ext-empty';
      li.textContent = '還沒有安裝商店擴充套件。貼上商店頁面網址或擴充套件 ID 即可安裝。';
      list.appendChild(li);
      return;
    }
    for (const ext of items) {
      const li = document.createElement('li');
      li.className = 'ext-item';
      const main = document.createElement('div');
      main.className = 'ext-main';
      const name = document.createElement('strong');
      name.textContent = ext.name;
      const sub = document.createElement('small');
      sub.textContent = 'v' + ext.version + ' · MV' + ext.manifestVersion +
        (ext.loaded ? ' · 已載入' : ' · 未載入') +
        (ext.error ? ' · ' + ext.error : '');
      main.append(name, sub);
      li.appendChild(main);
      if (ext.popup && ext.loaded) {
        const b = document.createElement('button');
        b.className = 'btn'; b.type = 'button'; b.textContent = '開啟';
        b.addEventListener('click', () => window.solov.extensions.open(ext.id));
        li.appendChild(b);
      }
      const toggle = document.createElement('button');
      toggle.className = 'btn'; toggle.type = 'button';
      toggle.textContent = ext.enabled ? '停用' : '啟用';
      toggle.addEventListener('click', async () => {
        render(await window.solov.extensions.toggle(ext.id, !ext.enabled));
      });
      li.appendChild(toggle);
      const remove = document.createElement('button');
      remove.className = 'btn'; remove.type = 'button'; remove.textContent = '移除';
      remove.addEventListener('click', async () => {
        if (remove.dataset.armed) {
          render(await window.solov.extensions.remove(ext.id));
        } else {
          remove.dataset.armed = '1';
          remove.textContent = '再按一次移除';
          setTimeout(() => { delete remove.dataset.armed; remove.textContent = '移除'; }, 3000);
        }
      });
      li.appendChild(remove);
      list.appendChild(li);
    }
  }

  async function refresh() {
    try { render(await window.solov.extensions.list()); } catch (_) { /* 面板未就緒 */ }
  }

  installBtn.addEventListener('click', async () => {
    const value = input.value.trim();
    if (!value) { status.textContent = '請貼上 Chrome 商店的擴充套件網址或 ID。'; return; }
    installBtn.disabled = true;
    status.textContent = '下載與安裝中…';
    try {
      const res = await window.solov.extensions.install(value);
      status.textContent = res.message || (res.ok ? '安裝完成。' : '安裝失敗。');
      if (res.ok) input.value = '';
      render(res.items || []);
    } catch (err) {
      status.textContent = '安裝失敗:' + String(err && err.message ? err.message : err);
    } finally {
      installBtn.disabled = false;
    }
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') installBtn.click();
  });
  storeBtn.addEventListener('click', () => {
    window.solov.extensions.openStore();
  });
  refresh();
  // 主程序載入/安裝/啟停後主動推送,面板不再停留在舊的「未載入」
  if (window.solov.extensions.onChanged) {
    window.solov.extensions.onChanged((items) => render(items || []));
  }
  // 面板每次打開時重新抓一次(保險:錯過推送也不會顯示舊狀態)
  const panel = document.querySelector('#panel');
  if (panel && window.MutationObserver) {
    new MutationObserver(() => { if (!panel.hidden) refresh(); })
      .observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  }
})();
