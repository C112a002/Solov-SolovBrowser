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
  
 return (function pageInspect(actions) {
    return actions.map((a) => ({
      label: desc(a),
      risky: requiresApproval(a),
      nav: navLike(a),
    }));
  })(__ACTIONS_JSON__); })()