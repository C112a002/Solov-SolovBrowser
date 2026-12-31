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
  
 return (function pageSnapshot(maxText) {
    const MAX_EL = 150;
    const INTERACTIVE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem],[role=option],[role=combobox],[contenteditable=""],[contenteditable=true],[onclick]';
    const BTN_INPUT = /^(button|submit|reset|image)$/;
    const st = store();
    st.els = [null];
    st.labels = [];
    function deepQuery(rootEl, sel, out) {
      out = out || [];
      rootEl.querySelectorAll(sel).forEach((e) => out.push(e));
      rootEl.querySelectorAll('*').forEach((e) => { if (e.shadowRoot) deepQuery(e.shadowRoot, sel, out); });
      return out;
    }
    const visible = (e, r) => {
      if (r.width < 2 || r.height < 2 || r.right < 0 || r.left > innerWidth) return false;
      const s = getComputedStyle(e);
      return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
    };
    const scroller = () => {
      let best = null;
      let area = 0;
      for (const e of document.querySelectorAll('div,main,section,article,ul,ol,nav,aside')) {
        if (e.scrollHeight <= e.clientHeight + 40 || !/auto|scroll/.test(getComputedStyle(e).overflowY)) continue;
        const a = e.clientWidth * e.clientHeight;
        if (a > area) { area = a; best = e; }
      }
      return best;
    };
    function describe(e, id, r, vh) {
      const tag = e.tagName.toLowerCase();
      const type = attr(e, 'type').toLowerCase();
      const field = tag === 'textarea' || (tag === 'input' && !BTN_INPUT.test(type) && !/^(checkbox|radio)$/.test(type));
      let label = attr(e, 'aria-label');
      if (!label) {
        if (tag === 'input' && BTN_INPUT.test(type)) label = e.value;
        else if (tag === 'input' || tag === 'textarea' || tag === 'select') label = (e.labels && e.labels[0] ? e.labels[0].innerText : '') || attr(e, 'placeholder') || attr(e, 'title') || attr(e, 'name');
        else label = e.innerText || attr(e, 'title') || attr(e, 'alt') || ((e.querySelector('img[alt]') || {}).alt) || '';
      }
      label = clip(label, 60);
      st.labels[id] = clip(label || tag, 30);
      const out = ['[' + id + '] ' + tag + (type ? '(' + type + ')' : '')];
      if (label) out.push('"' + label + '"');
      if (tag === 'a') out.push('href=' + clip(safeURL(attr(e, 'href')), 80));
      if (field || (e.isContentEditable && tag !== 'input')) {
        const secret = isSensitiveField(e);
        const v = secret ? (e.value ? '(hidden)' : '') : clip('value' in e ? e.value : e.innerText, 80);
        if (v) out.push('value="' + v + '"');
      }
      if (tag === 'select') out.push('options=[' + [...e.options].slice(0, 20).map((o) => clip(o.text, 30)).join(' | ') + ']', 'selected="' + clip((e.selectedOptions[0] || {}).text, 30) + '"');
      if (e.checked) out.push('checked');
      if (e.disabled || attr(e, 'aria-disabled') === 'true') out.push('disabled');
      for (const k of ['aria-checked', 'aria-selected', 'aria-expanded']) if (attr(e, k)) out.push(k.slice(5) + '=' + attr(e, k));
      if (r.top >= vh) out.push('↓'); else if (r.bottom <= 0) out.push('↑');
      return out.join(' ');
    }
    const vh = innerHeight;
    const all = deepQuery(document, INTERACTIVE);
    let n = 0;
    for (const e of document.querySelectorAll('div,span,li,img,svg,td,label')) {
      if (++n > 4000) break;
      if (getComputedStyle(e).cursor !== 'pointer') continue;
      const p = e.parentElement;
      if ((p && getComputedStyle(p).cursor === 'pointer') || e.closest(INTERACTIVE)) continue;
      all.push(e);
    }
    const byDoc = (a, b) => (a.e.compareDocumentPosition(b.e) & 4 ? -1 : 1);
    let list = all.map((e) => ({ e, r: e.getBoundingClientRect() })).filter((x) => visible(x.e, x.r)).sort(byDoc);
    if (list.length > MAX_EL) {
      const near = (x) => x.r.bottom > -vh && x.r.top < vh * 2;
      list = [...list.filter(near), ...list.filter((x) => !near(x))].slice(0, MAX_EL).sort(byDoc);
    }
    const lines = list.map((x, i) => { st.els[i + 1] = x.e; return describe(x.e, i + 1, x.r, vh); });
    const de = document.documentElement;
    const inner = de.scrollHeight <= innerHeight + 10 ? scroller() : null;
    const pageText = redactSecrets((document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').trim());
    const text = [
      'URL: ' + safeURL(location.href),
      'Title: ' + document.title,
      'Scroll: ' + Math.round(scrollY) + ' / ' + de.scrollHeight + 'px (viewport ' + innerHeight + 'px)'
        + (inner ? '; inner scroll container: ' + Math.round(inner.scrollTop) + ' / ' + inner.scrollHeight + 'px' : ''),
      '', '## Interactive elements (' + list.length + '; ↓ below viewport, ↑ above)', lines.join('\n') || '(none)',
      '', '## Page text', pageText.length > maxText ? pageText.slice(0, maxText) + '\n…(truncated)' : pageText,
    ].join('\n');
    return { text, count: list.length, url: location.href, title: document.title };
  })(5000); })()