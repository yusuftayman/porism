(() => {
  if (window.__formalGuard) return;
  window.__formalGuard = true;
  const WRITE_WORDS = /(^|[\/_.-])(save|create|store|update|edit|delete|remove|destroy|duplicate|launch|publish|activate|deactivate|pause|resume|archive|rename|upload|import|assign|send|schedule|approve|submit|sync|bulk|attach|add)([\/_.?-]|$)/i;
  const EXTRA = __FORMAL_GUARD_CONFIG__;
  const toRe = list => (list || []).map(x => new RegExp(x, 'i'));
  const READ_POST = [
    /autocomplete/i,
    /\/get[-_]/,
    /\/list(\?|\/|$)/,
    /\/search(\?|\/|$)/,
    /permissions/,
    /google-analytics|googletagmanager|doubleclick|hotjar|sentry|datadog|clarity|segment\.io|mixpanel|amplitude/i,
    /\/collect(\?|$)/,
    ...toRe(EXTRA.readPost),
  ];
  const ALWAYS_ALLOW = toRe(EXTRA.alwaysAllow);
  const ALLOW_DELETE = toRe(EXTRA.allowDelete);
  let patches = [];
  try { patches = JSON.parse(sessionStorage.getItem('__formalPatches') || '[]'); } catch (e) { patches = []; }
  window.__formalPatches = patches;
  window.__rec = [];
  const find = (m, u) => window.__formalPatches.find(p => (!p.method || p.method === m) && new RegExp(p.url).test(u));
  const isRead = m => ['GET', 'HEAD', 'OPTIONS'].includes(m);
  const blocks = (m, u) => {
    if (isRead(m)) return false;
    if (m === 'DELETE' && ALLOW_DELETE.some(r => r.test(u))) return false;
    if (m !== 'POST') return true;
    const path = u.replace(/^https?:\/\/[^/]+/, '');
    if (ALWAYS_ALLOW.some(r => r.test(path))) return false;
    if (WRITE_WORDS.test(path)) return true;
    return !READ_POST.some(r => r.test(u));
  };
  const note = (m, u, body, kind) => window.__rec.push({ t: Date.now(), m, u, kind, body: body == null ? null : String(body).slice(0, 20000) });

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const u = typeof input === 'string' ? input : (input && input.url) || String(input);
    const m = String(init.method || (input && input.method) || 'GET').toUpperCase();
    const p = find(m, u);
    if (p && p.passthrough) { note(m, u, init.body, 'passthrough'); return realFetch(input, init); }
    if (p || blocks(m, u)) {
      note(m, u, init.body, p ? 'patched' : 'blocked');
      if (p && p.delayMs) await new Promise(r => setTimeout(r, p.delayMs));
      const status = p ? (p.status || 200) : 200;
      const body = p ? p.body : { success: true, status: true, data: {}, message: 'blocked by formal guard' };
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }
    if (!isRead(m)) note(m, u, init.body, 'allowed');
    return realFetch(input, init);
  };

  const proto = XMLHttpRequest.prototype;
  const realOpen = proto.open;
  const realSend = proto.send;
  proto.open = function (method, url, ...rest) {
    this.__m = String(method || 'GET').toUpperCase();
    this.__u = String(url);
    return realOpen.call(this, method, url, ...rest);
  };
  proto.send = function (body) {
    const m = this.__m;
    const u = this.__u;
    const p = find(m, u);
    if (p && p.passthrough) { note(m, u, body, 'passthrough'); return realSend.call(this, body); }
    if (!p && !blocks(m, u)) {
      if (!isRead(m)) note(m, u, body, 'allowed');
      return realSend.call(this, body);
    }
    note(m, u, body, p ? 'patched' : 'blocked');
    const xhr = this;
    const status = p ? (p.status || 200) : 200;
    const payload = p ? p.body : { success: true, status: true, data: {}, message: 'blocked by formal guard' };
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const define = (k, v) => Object.defineProperty(xhr, k, { configurable: true, get: () => v });
    setTimeout(() => {
      define('readyState', 4);
      define('status', status);
      define('statusText', status >= 400 ? 'Error' : 'OK');
      define('responseText', text);
      define('response', xhr.responseType === 'json' ? JSON.parse(text) : text);
      define('responseURL', u);
      xhr.getAllResponseHeaders = () => 'content-type: application/json\r\n';
      xhr.getResponseHeader = name => (String(name).toLowerCase() === 'content-type' ? 'application/json' : null);
      ['readystatechange', 'load', 'loadend'].forEach(type => {
        const handler = xhr['on' + type];
        if (typeof handler === 'function') handler.call(xhr, new Event(type));
        xhr.dispatchEvent(new Event(type));
      });
    }, (p && p.delayMs) || 0);
  };
})();
