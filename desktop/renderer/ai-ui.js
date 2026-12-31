'use strict';

/**
 * 側邊面板的「AI 助手」。改編自使用者的 Solov-AI-web-agent 腳本介面
 * (原作者 C112a002):任務頁(輸入任務、自動執行開關、執行記錄、高風險確認)
 * 與設定頁(供應商、端點、API Key、模型、備援 AI)。
 * 設定與任務都在主程序執行;這裡只負責畫面與把操作回報回去。
 * API Key 只會送給主程序存檔,主程序不會把已存的 Key 回傳到介面。
 */
(function () {
  const AI = window.SolovAI;
  const PROVIDERS = AI ? AI.PROVIDERS : {};
  let ctx = null;       // { api, note }
  let config = null;    // 主程序回傳的公開設定(不含 Key 原文)
  let running = false;
  let built = false;
  let els = {};

  const $ = (sel) => document.querySelector(sel);
  const errText = (err) => String((err && err.message) || err || '')
    .replace(/^Error invoking remote method '[^']*':\s*(Error:\s*)?/, '');

  function h(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function field(label, el, extra) {
    const wrap = h('label', 'ai-field');
    wrap.append(h('span', '', label), el);
    if (extra) wrap.append(extra);
    return wrap;
  }
  function textInput(placeholder, type) {
    const el = h('input');
    el.type = type || 'text';
    el.placeholder = placeholder || '';
    el.spellcheck = false;
    el.autocomplete = 'off';
    return el;
  }
  function selectOf(options) {
    const el = h('select');
    for (const [value, label] of options) {
      const o = h('option', '', label);
      o.value = value;
      el.append(o);
    }
    return el;
  }
  const providerOptions = () => Object.entries(PROVIDERS).map(([id, p]) => [id, p.name]);
  const protoOptions = () => [
    ['openai', 'OpenAI 相容（/chat/completions）'],
    ['anthropic', 'Anthropic（/messages）'],
  ];

  function build() {
    if (built) return;
    built = true;
    const root = $('#view-ai');

    /* 分頁:任務 / 設定 */
    const tabs = h('div', 'ai-tabs');
    els.tabTask = h('button', 'on', '任務');
    els.tabSettings = h('button', '', '設定');
    els.tabTask.type = els.tabSettings.type = 'button';
    tabs.append(els.tabTask, els.tabSettings);

    /* 任務頁 */
    els.badge = h('div', 'ai-badge');
    els.status = h('div', 'ai-status', '待命');
    els.task = h('textarea', 'ai-task');
    els.task.rows = 3;
    els.task.placeholder = '要做什麼？例如：在搜尋欄輸入「天氣」並搜尋（Ctrl+Enter 執行）';
    els.auto = h('input');
    els.auto.type = 'checkbox';
    const autoLabel = h('label', 'ai-check');
    autoLabel.append(els.auto, h('span', '', '自動執行（高風險確認可於設定調整）'));
    els.run = h('button', 'btn primary', '執行');
    els.stop = h('button', 'btn', '停止');
    els.stop.disabled = true;
    els.clearLog = h('button', 'btn', '清除記錄');
    const runRow = h('div', 'ai-row');
    runRow.append(els.run, els.stop, els.clearLog);
    els.log = h('div', 'ai-log');
    const privacy = h('p', 'tip',
      '隱私提示：任務、網址及頁面可見文字會傳送到所選 AI 端點；若切換備援，資料也會送到備援供應商。'
      + '助手會遮蔽常見憑證與敏感輸入欄位，但無法保證辨識所有個資。');
    els.secTask = h('div', 'ai-sec');
    els.secTask.append(els.badge, privacy, els.task, autoLabel, runRow, els.status, els.log);

    /* 設定頁 */
    els.provider = selectOf(providerOptions());
    els.proto = selectOf(protoOptions());
    els.base = textInput('https://…/v1');
    els.key = textInput('API Key（本地模型可留空）', 'password');
    els.key.autocomplete = 'new-password';
    els.model = textInput('可下拉選擇，也可自行輸入');
    els.models = h('datalist');
    els.models.id = 'ai-models';
    els.model.setAttribute('list', 'ai-models');
    els.hint = h('div', 'ai-hint');
    els.steps = textInput('', 'number');
    els.text = textInput('', 'number');
    els.actionsPerTurn = textInput('', 'number');
    els.confirmRisky = h('input');
    els.confirmRisky.type = 'checkbox';
    const confirmLabel = h('label', 'ai-check');
    confirmLabel.append(els.confirmRisky, h('span', '', '高風險操作先詢問我（付款、刪除、送出…）'));

    els.backupEnabled = h('input');
    els.backupEnabled.type = 'checkbox';
    const backupEnabledLabel = h('label', 'ai-check');
    backupEnabledLabel.append(els.backupEnabled, h('span', '', '啟用備援（主要 AI 連線失敗時自動切換）'));
    els.backupProvider = selectOf(providerOptions());
    els.backupProto = selectOf(protoOptions());
    els.backupBase = textInput('https://…/v1');
    els.backupKey = textInput('備用 API Key', 'password');
    els.backupKey.autocomplete = 'new-password';
    els.backupModel = textInput('備用模型');
    els.backupModels = h('datalist');
    els.backupModels.id = 'ai-backup-models';
    els.backupModel.setAttribute('list', 'ai-backup-models');
    els.backupHint = h('div', 'ai-hint');
    els.testBackup = h('button', 'btn', '測試備援');
    els.fetchBackupModels = h('button', 'btn', '取得備援模型');
    const backupBtns = h('div', 'ai-row');
    backupBtns.append(els.testBackup, els.fetchBackupModels);
    const backupBox = h('div', 'ai-backup');
    backupBox.append(
      h('b', '', '備援 AI'),
      backupEnabledLabel,
      field('備援供應商', els.backupProvider),
      field('備援通訊格式（僅自訂端點可改）', els.backupProto),
      field('備援端點網址', els.backupBase),
      field('備援 API Key', els.backupKey),
      field('備援模型', els.backupModel, els.backupModels),
      els.backupHint,
      backupBtns,
    );

    els.save = h('button', 'btn primary', '儲存');
    els.test = h('button', 'btn', '測試連線');
    els.fetchModels = h('button', 'btn', '取得模型清單');
    const saveRow = h('div', 'ai-row');
    saveRow.append(els.save, els.test, els.fetchModels);
    els.msg = h('div', 'ai-msg');

    const grid = h('div', 'ai-grid');
    grid.append(
      field('最多步數', els.steps),
      field('頁面文字上限', els.text),
      field('每回合動作上限', els.actionsPerTurn),
    );
    els.secSettings = h('div', 'ai-sec');
    els.secSettings.hidden = true;
    els.secSettings.append(
      field('供應商', els.provider),
      field('通訊格式（僅自訂端點可改）', els.proto),
      field('端點網址', els.base),
      field('API Key', els.key),
      field('模型', els.model, els.models),
      els.hint,
      grid,
      confirmLabel,
      backupBox,
      saveRow,
      els.msg,
      h('p', 'tip', 'API Key 只存在你的電腦上（用系統加密存檔），不會回傳到這個面板；欄位留空代表保留已存的 Key。'),
    );

    root.append(tabs, els.secTask, els.secSettings);
    bind();
  }

  function showTab(which) {
    els.secTask.hidden = which !== 'task';
    els.secSettings.hidden = which !== 'settings';
    els.tabTask.classList.toggle('on', which === 'task');
    els.tabSettings.classList.toggle('on', which === 'settings');
  }

  function say(text, bad) {
    els.msg.textContent = text || '';
    els.msg.classList.toggle('bad', !!bad);
  }

  function profileFromConfig(id) {
    const p = PROVIDERS[id] || {};
    const saved = (config && config.profiles && config.profiles[id]) || {};
    return {
      key: '',
      hasKey: !!saved.hasKey,
      base: saved.base || p.base || '',
      model: saved.model || (p.models && p.models[0]) || '',
      proto: saved.proto || p.proto || 'openai',
    };
  }

  function loadForm() {
    if (!config) return;
    const id = els.provider.value;
    const p = profileFromConfig(id);
    els.proto.value = p.proto;
    els.proto.disabled = id !== 'custom';
    els.base.value = p.base;
    els.key.value = '';
    els.key.placeholder = p.hasKey ? '已儲存（留空保留，輸入新 Key 覆蓋）' : 'API Key（本地模型可留空）';
    els.model.value = p.model;
    els.models.replaceChildren(...(PROVIDERS[id].models || []).map((m) => {
      const o = h('option');
      o.value = m;
      return o;
    }));
    els.hint.textContent = PROVIDERS[id].hint || '';
  }

  function loadBackupForm() {
    if (!config) return;
    const b = config.backup || {};
    els.backupEnabled.checked = !!b.enabled;
    els.backupProvider.value = PROVIDERS[b.provider] ? b.provider : 'openai';
    const id = els.backupProvider.value;
    els.backupProto.value = b.proto || PROVIDERS[id].proto;
    els.backupProto.disabled = id !== 'custom';
    els.backupBase.value = b.base || PROVIDERS[id].base || '';
    els.backupKey.value = '';
    els.backupKey.placeholder = b.hasKey ? '已儲存（留空保留，輸入新 Key 覆蓋）' : '備用 API Key';
    els.backupModel.value = b.model || (PROVIDERS[id].models && PROVIDERS[id].models[0]) || '';
    els.backupModels.replaceChildren(...(PROVIDERS[id].models || []).map((m) => {
      const o = h('option');
      o.value = m;
      return o;
    }));
    els.backupHint.textContent = PROVIDERS[id].hint || '';
  }

  function refreshFromConfig() {
    if (!config) return;
    els.provider.value = config.active;
    els.steps.value = config.maxSteps;
    els.text.value = config.maxText;
    els.actionsPerTurn.value = config.maxActionsPerTurn;
    els.confirmRisky.checked = !!config.confirmRisky;
    els.auto.checked = !!config.autoRun;
    loadForm();
    loadBackupForm();
    const p = profileFromConfig(config.active);
    els.badge.textContent = `目前 AI：${PROVIDERS[config.active].name} · ${p.model || '（未選模型）'}`;
  }

  /** 把表單組裝成要存的設定;Key 留空時送空字串,主程序會保留已存的 */
  function collectPatch() {
    const profiles = {};
    profiles[els.provider.value] = {
      key: els.key.value.trim(),
      base: els.base.value.trim(),
      model: els.model.value.trim(),
      proto: els.proto.value,
    };
    return {
      active: els.provider.value,
      autoRun: els.auto.checked,
      confirmRisky: els.confirmRisky.checked,
      maxSteps: Number(els.steps.value) || 15,
      maxText: Number(els.text.value) || 5000,
      maxActionsPerTurn: Number(els.actionsPerTurn.value) || 5,
      profiles,
      backup: {
        enabled: els.backupEnabled.checked,
        provider: els.backupProvider.value,
        key: els.backupKey.value.trim(),
        base: els.backupBase.value.trim(),
        model: els.backupModel.value.trim(),
        proto: els.backupProto.value,
      },
    };
  }

  async function save(silent) {
    const res = await ctx.api.save(collectPatch());
    config = res.config;
    refreshFromConfig();
    if (!silent) say('✔ 已儲存');
    return config;
  }

  function log(icon, text, cls) {
    const row = h('div', 'ai-r' + (cls ? ' ' + cls : ''));
    row.append(h('span', 'ai-ic', icon), h('span', 'ai-tx', String(text)));
    els.log.append(row);
    els.log.scrollTop = els.log.scrollHeight;
  }

  function setRunning(on) {
    running = !!on;
    els.run.disabled = running;
    els.stop.disabled = !running;
  }

  function askConfirm(actions) {
    const card = h('div', 'ai-ask');
    card.append(h('b', '', '要執行以下操作嗎？'));
    for (const a of actions || []) {
      card.append(h('div', 'ai-act' + (a.risky ? ' risky' : ''), a.label + (a.risky ? ' ⚠' : '')));
    }
    const row = h('div', 'ai-row');
    const ok = h('button', 'btn primary', '執行');
    const cancel = h('button', 'btn', '取消');
    ok.type = cancel.type = 'button';
    const done = (approved) => {
      card.remove();
      ctx.api.confirm(approved);
    };
    ok.addEventListener('click', () => done(true));
    cancel.addEventListener('click', () => done(false));
    row.append(ok, cancel);
    card.append(row);
    els.log.append(card);
    els.log.scrollTop = els.log.scrollHeight;
  }

  async function startTask() {
    const task = els.task.value.trim();
    if (!task) { ctx.note('請先輸入任務。'); return; }
    try {
      await save(true); // 自動執行開關等設定先存起來,主程序才讀得到
      const res = await ctx.api.run(task);
      if (res && res.error) {
        log('⚠️', res.error, 'final');
        if (res.needSettings) showTab('settings');
      }
    } catch (err) {
      log('⚠️', '啟動失敗：' + errText(err), 'final');
    }
  }

  function bind() {
    els.tabTask.addEventListener('click', () => showTab('task'));
    els.tabSettings.addEventListener('click', () => showTab('settings'));
    els.provider.addEventListener('change', loadForm);
    els.backupProvider.addEventListener('change', () => {
      // 切換備援供應商時,端點/模型換成該供應商的預設(已存的備援設定只屬於原本那家)
      const id = els.backupProvider.value;
      els.backupProto.value = PROVIDERS[id].proto;
      els.backupProto.disabled = id !== 'custom';
      els.backupBase.value = PROVIDERS[id].base || '';
      els.backupModel.value = (PROVIDERS[id].models && PROVIDERS[id].models[0]) || '';
      els.backupHint.textContent = PROVIDERS[id].hint || '';
    });
    els.auto.addEventListener('change', () => { save(true).catch(() => {}); });
    els.run.addEventListener('click', startTask);
    els.stop.addEventListener('click', () => ctx.api.stop());
    els.clearLog.addEventListener('click', () => els.log.replaceChildren());
    els.task.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); startTask(); }
    });
    els.save.addEventListener('click', () => save(false).catch((err) => say('✖ 儲存失敗：' + errText(err), true)));
    const test = (which) => async () => {
      try {
        await save(true);
        say(which === 'backup' ? '測試備援 AI 中…' : '測試連線中…');
        const res = await ctx.api.test(which);
        if (res.error) say('✖ 測試失敗：' + res.error, true);
        else say('✔ 連線成功，模型回覆：' + res.reply);
      } catch (err) {
        say('✖ 測試失敗：' + errText(err), true);
      }
    };
    const fetchModels = (which) => async () => {
      try {
        await save(true);
        say('取得模型清單中…');
        const res = await ctx.api.models(which);
        if (res.error) { say('✖ ' + res.error, true); return; }
        const list = which === 'backup' ? els.backupModels : els.models;
        list.replaceChildren(...res.models.map((m) => {
          const o = h('option');
          o.value = m;
          return o;
        }));
        say(`✔ 取得 ${res.models.length} 個模型，點「模型」欄位即可選擇。`);
      } catch (err) {
        say('✖ ' + errText(err), true);
      }
    };
    els.test.addEventListener('click', test('main'));
    els.testBackup.addEventListener('click', test('backup'));
    els.fetchModels.addEventListener('click', fetchModels('main'));
    els.fetchBackupModels.addEventListener('click', fetchModels('backup'));
  }

  function init(opts) {
    ctx = opts;
    build();
    ctx.onEvent((ev) => {
      if (!ev) return;
      if (ev.type === 'log') log(ev.icon, ev.text, ev.cls);
      else if (ev.type === 'status') els.status.textContent = ev.text;
      else if (ev.type === 'running') setRunning(ev.running);
      else if (ev.type === 'confirm') askConfirm(ev.actions);
    });
  }

  function show() {
    build();
    ctx.api.get().then((res) => {
      config = res.config;
      refreshFromConfig();
      setRunning(res.running);
      if (!res.running) {
        const p = profileFromConfig(config.active);
        if (PROVIDERS[config.active].needKey && !p.hasKey) {
          log('👋', '第一次使用？請先到「設定」填入 API Key，再回來輸入任務。');
        }
      }
    }).catch((err) => ctx.note('AI 設定讀取失敗：' + errText(err)));
  }

  function hide() { /* 任務在主程序繼續跑,不因面板關閉而中斷 */ }

  window.SolovAiUI = { init, show, hide };
}());
