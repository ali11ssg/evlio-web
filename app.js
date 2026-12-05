(() => {
  const PRESETS = {
    openrouter: { base: 'https://openrouter.ai/api/v1', model: '' },
    openai:     { base: 'https://api.openai.com/v1', model: '' },
    groq:       { base: 'https://api.groq.com/openai/v1', model: '' },
    deepseek:   { base: 'https://api.deepseek.com', model: '' },
    gemini:     { base: 'https://generativelanguage.googleapis.com/v1beta/openai', model: '' },
    custom:     { base: '', model: '' }
  };

  const T = {
    ar: {
      ready: 'جاهز', noKey: 'أضف مفتاحك من الإعدادات', thinking: 'يفكّر…',
      hello: 'إيش نشتغل عليه؟', helloSub: 'اكتب طلبك، أو اختار من تحت.',
      ph: 'اكتب هنا…', chooseModel: 'اختر موديل', settings: 'الإعدادات',
      provider: 'المزوّد', key: 'المفتاح', model: 'الموديل', save: 'حفظ',
      saved: 'تم الحفظ', errKey: 'أضف مفتاحك الأول من الإعدادات ⚙',
      errKeyBind: 'أعد إدخال المفتاح لهذا المزوّد', errModel: 'اكتب اسم الموديل في الإعدادات',
      errNet: 'مشكلة اتصال', copy: 'نسخ', copied: 'تم النسخ', stop: 'إيقاف'
    },
    en: {
      ready: 'Ready', noKey: 'Add your key in Settings', thinking: 'Thinking…',
      hello: 'What are we building?', helloSub: 'Type a request, or pick one below.',
      ph: 'Message Evlio…', chooseModel: 'Choose model', settings: 'Settings',
      provider: 'Provider', key: 'API key', model: 'Model', save: 'Save',
      saved: 'Saved', errKey: 'Add your API key in Settings first ⚙',
      errKeyBind: 'Re-enter your key for this provider', errModel: 'Set a model name in Settings',
      errNet: 'Connection problem', copy: 'Copy', copied: 'Copied', stop: 'Stop'
    }
  };

  const $ = s => document.querySelector(s);
  const el = {
    chat: $('#chat'), msgs: $('#msgs'), empty: $('#empty'), input: $('#input'),
    send: $('#sendBtn'), sheet: $('#sheet'), toast: $('#toast'),
    provider: $('#provider'), baseUrl: $('#baseUrl'), apiKey: $('#apiKey'),
    model: $('#model'), temp: $('#temp'), modelName: $('#modelName'),
    status: $('#statusLine'), hello: $('#helloTitle'), hellosub: $('#helloSub'),
    baseWrap: $('#baseWrap')
  };

  const CFG_STORE = 'evlio.cfg';

  // The API key is never written to storage: it lives in memory for this tab only.
  function loadCfg() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(CFG_STORE) || 'null'); } catch (_) {}
    if (saved && Object.prototype.hasOwnProperty.call(saved, 'apiKey')) {
      delete saved.apiKey;
      try { localStorage.setItem(CFG_STORE, JSON.stringify(saved)); } catch (_) {}
    }
    const base = (saved && saved.provider) ? saved : {
      provider: 'openrouter', baseUrl: PRESETS.openrouter.base, model: '', temp: 0.7
    };
    return { provider: base.provider, baseUrl: base.baseUrl || PRESETS[base.provider].base || '',
             model: base.model || '', temp: base.temp ?? 0.7, apiKey: '' };
  }

  let lang = localStorage.getItem('evlio.lang') || 'ar';
  let cfg = loadCfg();
  let keyFor = null;              // provider|baseUrl the in-memory key belongs to
  let messages = [];
  let busy = false, controller = null;

  const t = k => (T[lang][k] || k);
  const binding = c => c.provider + '|' + c.baseUrl;

  function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    $('#langBtn').textContent = lang === 'ar' ? 'EN' : 'ع';
    el.hello.textContent = t('hello');
    el.hellosub.textContent = t('helloSub');
    el.input.placeholder = t('ph');
    el.status.textContent = cfg.apiKey ? t('ready') : t('noKey');
    el.modelName.textContent = cfg.model || t('chooseModel');
    document.querySelectorAll('#chips .chip').forEach(c => {
      if (c.dataset.en) c.textContent = lang === 'ar' ? c.dataset.ar : c.dataset.en;
    });
  }

  function toast(msg, ms = 2600) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (el.toast.hidden = true), ms);
  }

  // ---------- markdown, built with DOM nodes (no HTML injection) ----------
  const INLINE = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;

  function renderInline(text, parent) {
    let i = 0, m;
    INLINE.lastIndex = 0;
    while ((m = INLINE.exec(text))) {
      if (m.index > i) parent.appendChild(document.createTextNode(text.slice(i, m.index)));
      if (m[1] !== undefined) {
        const c = document.createElement('code'); c.textContent = m[1]; parent.appendChild(c);
      } else if (m[2] !== undefined) {
        const s = document.createElement('strong'); s.textContent = m[2]; parent.appendChild(s);
      } else if (m[3] !== undefined) {
        const e = document.createElement('em'); e.textContent = m[3]; parent.appendChild(e);
      } else if (m[4] !== undefined) {
        let safe = null;
        try {
          const u = new URL(m[5]);
          if (u.protocol === 'http:' || u.protocol === 'https:') safe = u.href;
        } catch (_) {}
        if (safe) {
          const a = document.createElement('a');
          a.href = safe; a.target = '_blank'; a.rel = 'noopener noreferrer';
          a.textContent = m[4];
          parent.appendChild(a);
        } else {
          parent.appendChild(document.createTextNode(m[0]));
        }
      }
      i = INLINE.lastIndex;
    }
    if (i < text.length) parent.appendChild(document.createTextNode(text.slice(i)));
  }

  function renderBlocks(text, container) {
    const lines = text.split('\n');
    let list = null, para = [];
    const flushPara = () => {
      if (!para.length) return;
      const p = document.createElement('p');
      para.forEach((ln, idx) => {
        if (idx) p.appendChild(document.createElement('br'));
        renderInline(ln, p);
      });
      container.appendChild(p);
      para = [];
    };
    const flushList = () => { if (list) { container.appendChild(list); list = null; } };
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      if (!line.trim()) { flushPara(); flushList(); continue; }
      let m;
      if ((m = line.match(/^###\s+(.*)$/))) {
        flushPara(); flushList();
        const h = document.createElement('h3'); renderInline(m[1], h); container.appendChild(h);
        continue;
      }
      if ((m = line.match(/^[-*]\s+(.*)$/))) {
        flushPara();
        if (!list) list = document.createElement('ul');
        const li = document.createElement('li'); renderInline(m[1], li); list.appendChild(li);
        continue;
      }
      flushList(); para.push(line);
    }
    flushPara(); flushList();
  }

  function renderMarkdown(src, container, streaming) {
    container.textContent = '';
    const parts = String(src).split(/```/);
    parts.forEach((chunk, i) => {
      if (i % 2 === 1) {
        const nl = chunk.indexOf('\n');
        const code = (nl === -1 ? chunk : chunk.slice(nl + 1)).replace(/\n$/, '');
        const pre = document.createElement('pre');
        const btn = document.createElement('button');
        btn.type = 'button'; btn.className = 'copycode'; btn.textContent = t('copy');
        const codeEl = document.createElement('code');
        codeEl.textContent = code;
        btn.addEventListener('click', () => {
          navigator.clipboard.writeText(codeEl.textContent).then(() => toast(t('copied'), 1400));
        });
        pre.appendChild(btn); pre.appendChild(codeEl); container.appendChild(pre);
      } else {
        renderBlocks(chunk, container);
      }
    });
    if (streaming) {
      const caret = document.createElement('span'); caret.className = 'caret'; container.appendChild(caret);
    }
  }

  // ---------- rendering ----------
  function addMsg(role, text) {
    el.empty.style.display = 'none';
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + (role === 'user' ? 'user' : 'ai');
    wrap.innerHTML = role === 'ai'
      ? '<div class="avatar">◆</div><div class="body"><div class="prose"></div></div>'
      : '<div class="body"></div>';
    el.msgs.appendChild(wrap);
    const body = wrap.querySelector('.body');
    if (role === 'user') body.textContent = text;
    scroll();
    return wrap;
  }

  function setProse(node, text, streaming) {
    const p = node.querySelector('.prose') || node;
    renderMarkdown(text, p, streaming);
  }

  function scroll() { el.chat.scrollTop = el.chat.scrollHeight; }

  function clearChat() {
    messages = [];
    el.msgs.innerHTML = '';
    el.empty.style.display = '';
    scroll();
  }

  // ---------- settings ----------
  function openSheet() {
    el.provider.value = cfg.provider;
    el.baseUrl.value = cfg.baseUrl || PRESETS[cfg.provider].base;
    el.apiKey.value = cfg.apiKey || '';
    el.model.value = cfg.model || '';
    el.temp.value = cfg.temp ?? 0.7;
    el.baseWrap.style.display = cfg.provider === 'custom' ? '' : 'none';
    el.sheet.hidden = false;
  }
  function closeSheet() { el.sheet.hidden = true; }

  $('#setBtn').onclick = openSheet;
  $('#modelChip').onclick = openSheet;
  el.sheet.addEventListener('click', e => { if (e.target.dataset.close !== undefined) closeSheet(); });

  $('#fetchModels').onclick = async () => {
    const base = (el.baseUrl.value || PRESETS[el.provider.value].base).replace(/\/+$/, '');
    const key = el.apiKey.value.trim();
    try {
      const r = await fetch(base + '/models', { headers: key ? { Authorization: 'Bearer ' + key } : {} });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      const ids = (j.data || j.models || []).map(m => m.id || m.name).filter(Boolean).sort();
      const dl = $('#modelList');
      dl.textContent = '';
      ids.forEach(id => {
        const o = document.createElement('option');
        o.value = id;
        dl.appendChild(o);
      });
      if (ids.length) { el.model.value = ids[0]; toast(ids.length + ' models', 1800); }
      else toast('0', 1500);
    } catch (e) { toast('⚠️ ' + e.message); }
  };

  el.provider.onchange = () => {
    const p = PRESETS[el.provider.value];
    el.baseWrap.style.display = el.provider.value === 'custom' ? '' : 'none';
    el.baseUrl.value = p.base;
    if (!el.model.value) el.model.value = p.model;
    // A key is only good for the provider and endpoint it was entered for.
    el.apiKey.value = '';
    cfg.apiKey = '';
    keyFor = null;
  };

  $('#saveBtn').onclick = () => {
    const provider = el.provider.value;
    const baseUrl = (el.baseUrl.value || PRESETS[provider].base).replace(/\/+$/, '');
    const key = el.apiKey.value.trim();
    cfg = {
      provider,
      baseUrl,
      apiKey: key,
      model: el.model.value.trim() || PRESETS[provider].model,
      temp: parseFloat(el.temp.value) || 0.7
    };
    keyFor = key ? provider + '|' + baseUrl : null;
    // Only non-secret settings are persisted.
    try {
      localStorage.setItem(CFG_STORE, JSON.stringify({
        provider: cfg.provider, baseUrl: cfg.baseUrl, model: cfg.model, temp: cfg.temp
      }));
    } catch (_) {}
    el.modelName.textContent = cfg.model || t('chooseModel');
    el.status.textContent = cfg.apiKey ? t('ready') : t('noKey');
    closeSheet();
    toast(t('saved'), 1600);
  };

  $('#langBtn').onclick = () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    localStorage.setItem('evlio.lang', lang);
    applyLang();
  };
  $('#newBtn').onclick = clearChat;

  document.querySelectorAll('#chips .chip').forEach((c, i) => {
    c.dataset.ar = c.textContent;
    c.dataset.en = ['Python CSV helper', 'Explain a concept', 'Review my code'][i] || c.dataset.ar;
    c.onclick = () => { el.input.value = c.dataset.p; autoSize(); el.input.focus(); };
  });

  // ---------- input ----------
  function autoSize() {
    el.input.style.height = 'auto';
    el.input.style.height = Math.min(el.input.scrollHeight, 180) + 'px';
  }
  el.input.addEventListener('input', autoSize);
  el.input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 720) {
      e.preventDefault(); send();
    }
  });
  el.send.onclick = () => (busy ? stop() : send());

  function stop() {
    if (controller) controller.abort();
    controller = null; busy = false;
    el.send.disabled = false;
  }

  // ---------- send ----------
  async function send() {
    const text = el.input.value.trim();
    if (!text || busy) return;
    if (!cfg.apiKey) { toast(t('errKey')); openSheet(); return; }
    if (keyFor !== binding(cfg)) {
      cfg.apiKey = ''; keyFor = null;
      toast(t('errKeyBind')); openSheet(); return;
    }
    if (!cfg.model) { toast(t('errModel')); openSheet(); return; }

    el.input.value = ''; autoSize();
    messages.push({ role: 'user', content: text });
    addMsg('user', text);

    const node = addMsg('ai', '');
    const prose = node.querySelector('.prose');
    prose.innerHTML = '<div class="typing"><i></i><i></i><i></i></div>';
    el.status.textContent = t('thinking');

    busy = true; el.send.disabled = false; controller = new AbortController();
    let acc = '';

    try {
      const res = await fetch(cfg.baseUrl + '/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + cfg.apiKey,
          'HTTP-Referer': location.origin,
          'X-Title': 'Evlio'
        },
        body: JSON.stringify({
          model: cfg.model,
          messages: [{ role: 'system', content: 'You are Evlio, a precise and helpful assistant. Answer in the language the user writes in. Use markdown and fenced code blocks.' }, ...messages],
          temperature: cfg.temp,
          stream: true
        })
      });

      if (!res.ok) {
        let detail = '';
        try { const j = await res.json(); detail = j.error?.message || j.message || ''; } catch (_) {}
        throw new Error(`${res.status} ${detail || res.statusText}`);
      }

      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          const s = line.trim();
          if (!s.startsWith('data:')) continue;
          const data = s.slice(5).trim();
          if (data === '[DONE]') continue;
          try {
            const j = JSON.parse(data);
            const d = j.choices?.[0]?.delta || {};
            const piece = d.content || d.reasoning_content || '';
            if (piece) { acc += piece; setProse(node, acc, true); scroll(); }
          } catch (_) {}
        }
      }
      setProse(node, acc || '…', false);
      messages.push({ role: 'assistant', content: acc });
    } catch (e) {
      if (e.name === 'AbortError') {
        if (acc) { setProse(node, acc, false); messages.push({ role: 'assistant', content: acc }); }
        else node.remove();
      } else {
        setProse(node, `⚠️ ${t('errNet')}: ${e.message}`, false);
      }
    } finally {
      busy = false; controller = null;
      el.status.textContent = cfg.apiKey ? t('ready') : t('noKey');
      scroll();
    }
  }

  applyLang();
  autoSize();
  if (location.hash === '#settings') openSheet();
})();
