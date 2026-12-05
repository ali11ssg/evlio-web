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
      errModel: 'اكتب اسم الموديل في الإعدادات', errNet: 'مشكلة اتصال',
      copy: 'نسخ', copied: 'تم النسخ', stop: 'إيقاف'
    },
    en: {
      ready: 'Ready', noKey: 'Add your key in Settings', thinking: 'Thinking…',
      hello: 'What are we building?', helloSub: 'Type a request, or pick one below.',
      ph: 'Message Evlio…', chooseModel: 'Choose model', settings: 'Settings',
      provider: 'Provider', key: 'API key', model: 'Model', save: 'Save',
      saved: 'Saved', errKey: 'Add your API key in Settings first ⚙',
      errModel: 'Set a model name in Settings', errNet: 'Connection problem',
      copy: 'Copy', copied: 'Copied', stop: 'Stop'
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

  let lang = localStorage.getItem('evlio.lang') || 'ar';
  let cfg = JSON.parse(localStorage.getItem('evlio.cfg') || 'null') || {
    provider: 'openrouter', baseUrl: PRESETS.openrouter.base, apiKey: '', model: '', temp: 0.7
  };
  let messages = [];
  let busy = false, controller = null;

  const t = k => (T[lang][k] || k);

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

  // ---------- markdown ----------
  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function inline(s) {
    return s
      .replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|\s)\*([^*\n]+)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  }
  function md(src) {
    const parts = String(src).split(/```/);
    let out = '';
    parts.forEach((chunk, i) => {
      if (i % 2 === 1) {
        const nl = chunk.indexOf('\n');
        const code = nl === -1 ? chunk : chunk.slice(nl + 1);
        out += `<pre><button class="copycode">${t('copy')}</button><code>${esc(code.replace(/\n$/, ''))}</code></pre>`;
      } else {
        let html = esc(chunk);
        html = html.replace(/^### (.*)$/gm, '<h3>$1</h3>');
        html = html.replace(/^[-*] (.*)$/gm, '<li>$1</li>');
        html = html.replace(/(<li>[\s\S]*?<\/li>)(?!\s*<li>)/g, '<ul>$1</ul>');
        html = html.split(/\n{2,}/).map(p => {
          if (/^<(h3|ul|pre)/.test(p.trim())) return p;
          return p.trim() ? `<p>${inline(p).replace(/\n/g, '<br>')}</p>` : '';
        }).join('');
        out += html;
      }
    });
    return out;
  }

  // ---------- rendering ----------
  function addMsg(role, text) {
    el.empty.style.display = 'none';
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + (role === 'user' ? 'user' : 'ai');
    if (role === 'ai') {
      wrap.innerHTML = `<div class="avatar">◆</div><div class="body"><div class="prose"></div></div>`;
    } else {
      wrap.innerHTML = `<div class="body"></div>`;
    }
    el.msgs.appendChild(wrap);
    const body = wrap.querySelector('.body');
    if (role === 'user') body.textContent = text;
    scroll();
    return wrap;
  }

  function setProse(node, text, streaming) {
    const p = node.querySelector('.prose') || node;
    p.innerHTML = md(text) + (streaming ? '<span class="caret"></span>' : '');
    p.querySelectorAll('.copycode').forEach(b => {
      b.onclick = () => {
        const code = b.parentElement.querySelector('code').textContent;
        navigator.clipboard.writeText(code).then(() => toast(t('copied'), 1400));
      };
    });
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
    try {
      const r = await fetch(base + '/models', { headers: el.apiKey.value ? { Authorization: 'Bearer ' + el.apiKey.value.trim() } : {} });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      const ids = (j.data || j.models || []).map(m => m.id || m.name).filter(Boolean).sort();
      const dl = $('#modelList');
      dl.innerHTML = ids.map(i => `<option value="${i}">`).join('');
      if (ids.length) { el.model.value = ids[0]; toast(ids.length + ' models', 1800); }
      else toast('0', 1500);
    } catch (e) { toast('⚠️ ' + e.message); }
  };

  el.provider.onchange = () => {
    const p = PRESETS[el.provider.value];
    el.baseWrap.style.display = el.provider.value === 'custom' ? '' : 'none';
    el.baseUrl.value = p.base;
    if (!el.model.value) el.model.value = p.model;
  };

  $('#saveBtn').onclick = () => {
    cfg = {
      provider: el.provider.value,
      baseUrl: (el.baseUrl.value || PRESETS[el.provider.value].base).replace(/\/+$/, ''),
      apiKey: el.apiKey.value.trim(),
      model: el.model.value.trim() || PRESETS[el.provider.value].model,
      temp: parseFloat(el.temp.value) || 0.7
    };
    localStorage.setItem('evlio.cfg', JSON.stringify(cfg));
    el.modelName.textContent = cfg.model;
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
