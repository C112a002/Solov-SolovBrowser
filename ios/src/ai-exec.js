(() => { 
    const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
    const attr = (e, k) => e.getAttribute(k) || '';
    const SENSITIVE = /(?:pass(?:word|wd)?|secret|token|api[_ -]?key|access[_ -]?key|credit|card|cvv|cvc|security.?code|one.?time|otp|verification.?code|auth(?:orization)?|ssn|social.?security)/i;
    const isSensitiveField = e => {
      const type = attr(e, 'type').toLowerCase();
      const hints = [attr(e, 'autocomplete'), attr(e, 'name'), attr(e, 'id'), attr(e, 'placeholder'), attr(e, 'aria-label')].join(' ');
      return type === 'password' || /^cc-/.test(attr(e, 'autocomplete')) || SENSITIVE.test(hints);
    };
    const redactSecrets = text => String(text || '')
      .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, '$1[已遮蔽]')
      .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[A-Z0-9]{16})\b/g, '[已遮蔽憑證]')
      .replace(/([?&#](?:access[_-]?token|refresh[_-]?token|token|api[_-]?key|apikey|client[_-]?secret|key|code|auth|session(?:id)?|jwt)=)[^&#\s]*/gi, '$1[已遮蔽]');
    const safeURL = (raw) => {
      try {
        const u = new URL(raw, location.href);
        for (const k of [...u.searchParams.keys()]) if (SENSITIVE.test(k) || /^(?:code|state)$/i.test(k)) u.searchParams.set(k, '[已遮蔽]');
        if (u.username || u.password) { u.username = ''; u.password = ''; }
        return redactSecrets(u.href);
      } catch (_) { return '(網址無法解析)'; }
    };
    const store = () => (window.__solovAI = window.__solovAI || { els: [null], labels: [] });
    const RISK_WORDS = /(?:\b(?:pay|payment|purchase|buy|order|checkout|delete|remove|destroy|send|submit|publish|post|share|transfer|withdraw|cancel|unsubscribe|revoke|invite|block|report|confirm|save changes|place order)\b|付款|支付|購買|下單|結帳|刪除|移除|銷毀|傳送|送出|提交|發布|發佈|分享|轉帳|匯款|提款|取消|解除訂閱|撤銷|邀請|封鎖|檢舉|確認|儲存變更)/i;
    const desc = a => [a.type, a.id != null && ('[' + a.id + '] ' + (store().labels[a.id] || '')).trim(), a.text != null && '「' + clip(a.text, 40) + '」', a.value, a.key, a.direction, a.url, a.ms && a.ms + 'ms', a.submit && '＋Enter', a.risky && '⚠ 高風險'].filter(Boolean).join(' ');
    const navLike = a => {
      if (a.type === 'goto' || a.type === 'back' || a.submit || (a.type === 'press' && a.key === 'Enter')) return true;
      const e = a.type === 'click' && store().els[a.id];
      return !!e && !!e.closest('a[href]:not([href^="#"]):not([href^="javascript:"]),button,input[type=submit],input[type=image]');
    };
    const requiresApproval = a => {
      if (a.risky || a.type === 'goto' || a.type === 'back' || a.submit || (a.type === 'press' && a.key === 'Enter')) return true;
      const e = a.type === 'click' && store().els[a.id];
      if (e) {
        const control = e.closest('button,input[type=submit],input[type=image]') || e;
        const link = e.closest('a[href]');
        const form = control.closest('form') || e.closest('form');
        const context = [e.innerText, control.innerText, attr(e, 'aria-label'), attr(control, 'aria-label'), attr(control, 'title'), link && link.href, form && form.action].join(' ');
        const formSubmit = form && ((control.tagName === 'BUTTON' && !/^(button|reset)$/i.test(attr(control, 'type'))) || (control.tagName === 'INPUT' && /^(submit|image)$/i.test(attr(control, 'type'))));
        if (RISK_WORDS.test(context) || formSubmit) return true;
        if (navLike(a)) {
          try { if (new URL((link && link.href) || (control.form && control.form.action) || e.href || location.href, location.href).origin !== location.origin) return true; } catch (_) { return true; }
        }
      }
      if (a.type === 'type') {
        const t = store().els[a.id];
        if (t && /^(email|tel)$/i.test(attr(t, 'type'))) return true;
        if (t && t.closest('form') && RISK_WORDS.test((t.closest('form').action || '') + ' ' + (t.closest('form').innerText || ''))) return true;
      }
      return false;
    };
  
 return (async function pageExec(a) {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const st = store();
    const target = (id) => {
      const e = st.els[id];
      if (!e) throw new Error('找不到元素 [' + id + ']');
      if (!e.isConnected) throw new Error('元素已從頁面移除（頁面可能已更新）');
      if (e.disabled || attr(e, 'aria-disabled') === 'true') throw new Error('此元素目前已停用');
      e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const o = e.style.outline;
      const oo = e.style.outlineOffset;
      e.style.outline = '3px solid #ff3b6b';
      e.style.outlineOffset = '2px';
      setTimeout(() => { e.style.outline = o; e.style.outlineOffset = oo; }, 700);
      return e;
    };
    const mouse = (e, type, C) => e.dispatchEvent(new (C || MouseEvent)(type, { bubbles: true, cancelable: true, composed: true, button: 0, pointerType: 'mouse', isPrimary: true }));
    function pressKey(e, key) {
      const kc = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Delete: 46 }[key]
        || (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
      const init = { key, code: { ' ': 'Space' }[key] || (key.length === 1 ? 'Key' + key.toUpperCase() : key), keyCode: kc, which: kc, bubbles: true, cancelable: true, composed: true };
      const ok = e.dispatchEvent(new KeyboardEvent('keydown', init));
      e.dispatchEvent(new KeyboardEvent('keypress', init));
      e.dispatchEvent(new KeyboardEvent('keyup', init));
      if (key === 'Enter' && ok && e.tagName === 'INPUT' && e.form) {
        if (e.form.requestSubmit) e.form.requestSubmit(); else e.form.submit();
      }
    }
    const scroller = () => {
      let best = null;
      let area = 0;
      for (const e of document.querySelectorAll('div,main,section,article,ul,ol,nav,aside')) {
        if (e.scrollHeight <= e.clientHeight + 40 || !/auto|scroll/.test(getComputedStyle(e).overflowY)) continue;
        const ar = e.clientWidth * e.clientHeight;
        if (ar > area) { area = ar; best = e; }
      }
      return best;
    };
    const ACTIONS = {
      async click(act) {
        const e = target(act.id);
        const link = e.closest('a[href]');
        if (link && /^\s*javascript:/i.test(attr(link, 'href'))) throw new Error('已封鎖可能執行頁面程式碼的 javascript: 連結');
        await sleep(150);
        if (e.tagName === 'A' && e.target === '_blank') e.target = '_self';
        if (typeof PointerEvent === 'function') mouse(e, 'pointerdown', PointerEvent);
        mouse(e, 'mousedown');
        if (e.focus) e.focus();
        if (typeof PointerEvent === 'function') mouse(e, 'pointerup', PointerEvent);
        mouse(e, 'mouseup');
        e.click();
      },
      async type(act) {
        const e = target(act.id);
        const tag = e.tagName;
        const t = attr(e, 'type').toLowerCase();
        if (isSensitiveField(e)) throw new Error('為保護密碼、憑證與驗證碼，AI 助手不會自動填寫敏感欄位');
        if (e.readOnly || attr(e, 'aria-readonly') === 'true') throw new Error('此欄位為唯讀');
        if (tag === 'INPUT' && /^(checkbox|radio|button|submit|reset|file|image|range|color)$/.test(t)) {
          throw new Error('此元素不能輸入文字（請改用 click）');
        }
        const text = String(act.text == null ? '' : act.text);
        e.focus();
        if (tag === 'INPUT' || tag === 'TEXTAREA') {
          Object.getOwnPropertyDescriptor(tag === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype, 'value').set.call(e, text);
          e.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
          e.dispatchEvent(new Event('change', { bubbles: true }));
        } else if (e.isContentEditable) {
          document.execCommand('selectAll', false);
          if (!document.execCommand('insertText', false, text)) {
            e.textContent = text;
            e.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
          }
        } else throw new Error('此元素不是輸入欄位');
        if (act.submit) { await sleep(200); pressKey(e, 'Enter'); }
      },
      async select(act) {
        const e = target(act.id);
        if (e.tagName !== 'SELECT') throw new Error('這不是下拉選單');
        if (e.disabled) throw new Error('此下拉選單目前已停用');
        const v = String(act.value).trim().toLowerCase();
        const opts = [...e.options];
        const o = opts.find((x) => x.value.toLowerCase() === v)
          || opts.find((x) => x.text.trim().toLowerCase() === v)
          || opts.find((x) => x.text.toLowerCase().includes(v));
        if (!o) throw new Error('找不到選項：' + act.value);
        e.value = o.value;
        e.dispatchEvent(new Event('input', { bubbles: true }));
        e.dispatchEvent(new Event('change', { bubbles: true }));
      },
      async press(act) {
        const ae = document.activeElement;
        pressKey(act.id ? target(act.id) : (ae && ae !== document.body ? ae : document.body), String(act.key || 'Enter'));
      },
      async scroll(act) {
        if (act.id && !act.direction) { target(act.id); return ''; }
        const dir = act.direction || 'down';
        const amount = Math.min(2, Math.max(0.1, Number(act.amount) || 0.8));
        const move = (t, hgt) => (dir === 'top' ? t.scrollTo({ top: 0, behavior: 'instant' })
          : dir === 'bottom' ? t.scrollTo({ top: 1e7, behavior: 'instant' })
            : t.scrollBy({ top: (dir === 'up' ? -1 : 1) * hgt * amount, behavior: 'instant' }));
        const el = act.id && st.els[act.id];
        if (el && el.scrollHeight > el.clientHeight + 4) { move(el, el.clientHeight); return '已捲動指定區塊'; }
        const y = scrollY;
        move(window, innerHeight);
        await sleep(150);
        if (Math.abs(scrollY - y) < 2) {
          const b = scroller();
          if (b) { move(b, b.clientHeight); return '已捲動頁面內的捲動區塊'; }
          return '已在頁面邊緣，無法再捲動';
        }
        return 'scrollY=' + Math.round(scrollY);
      },
      async goto(act) {
        if (String(act.url || '').length > 2048) throw new Error('網址過長');
        const u = new URL(String(act.url), location.href);
        if (!/^https?:$/.test(u.protocol)) throw new Error('只允許 http / https 網址');
        if (u.username || u.password) throw new Error('網址不可包含帳號或密碼');
        location.assign(u.href);
      },
      async back() { history.back(); },
      async wait(act) { await sleep(Math.min(Number(act.ms) || 1000, 10000)); },
    };
    const fn = ACTIONS[a.type];
    const label = desc(a);
    if (!fn) return { ok: false, label, message: '未知動作「' + a.type + '」', nav: false };
    const nav = navLike(a);
    try {
      const extra = await fn(a);
      return { ok: true, label, message: extra || '', nav };
    } catch (err) {
      return { ok: false, label, message: err.message, nav: false };
    }
  })(__ACTION_JSON__); })()