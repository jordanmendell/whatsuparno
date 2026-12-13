// "Suggest an event" and "Suggest an edit" form for the public page. Suggestions go to the admin review queue (/admin).
// WASuggest.open(null, lang) for a new event; WASuggest.open(item, lang) to suggest a change to a listed item.
(function () {
  var T = {
    en: { newT: 'Suggest an event', editT: 'Suggest an edit', newP: 'Know something that should be here? Tell us and we will add it after a quick check.', editP: 'Fix anything that is wrong below, or just tell us in the note.',
      title: 'Name', date: 'Date', endDate: 'Last day (if it runs several days)', from: 'Starts', to: 'Ends', where: 'Where', url: 'Website or ticket link', desc: 'What is it?', category: 'Type', none: 'Not sure',
      note: 'Anything else we should know?', noteEdit: 'What should change?', contact: 'Your email (optional, only if we have a question)', send: 'Send suggestion', cancel: 'Cancel', close: 'Close', sending: 'Sending…',
      thanks: 'Thank you! We will check it and add it soon.', thanksEdit: 'Thank you! We will check it soon.', fail: 'Could not send. Please try again.',
      music: 'Music', theatre: 'Theatre', exhibition: 'Exhibition', film: 'Film', talks: 'Talk or tour', festival: 'Festival or tradition' },
    it: { newT: 'Segnala un evento', editT: 'Segnala una correzione', newP: 'Conosci qualcosa che dovrebbe esserci? Segnalacelo e lo aggiungiamo dopo un rapido controllo.', editP: 'Correggi qui sotto quello che non va, o scrivicelo nella nota.',
      title: 'Nome', date: 'Data', endDate: 'Ultimo giorno (se dura più giorni)', from: 'Inizio', to: 'Fine', where: 'Dove', url: 'Sito o link ai biglietti', desc: 'Di cosa si tratta?', category: 'Tipo', none: 'Non so',
      note: 'Altro da sapere?', noteEdit: 'Cosa va cambiato?', contact: 'La tua email (facoltativa, solo se abbiamo domande)', send: 'Invia', cancel: 'Annulla', close: 'Chiudi', sending: 'Invio…',
      thanks: 'Grazie! Lo controlliamo e lo aggiungiamo presto.', thanksEdit: 'Grazie! Lo controlliamo presto.', fail: 'Invio non riuscito. Riprova.',
      music: 'Musica', theatre: 'Teatro', exhibition: 'Mostra', film: 'Cinema', talks: 'Incontro o visita', festival: 'Festa o tradizione' }
  };
  var CATS = ['music', 'theatre', 'exhibition', 'film', 'talks', 'festival'];
  var css = '.wsg{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:20px 12px}'
    + '.wsg form{width:100%;max-width:520px;background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:16px;padding:18px 18px 14px;margin:auto 0}'
    + '.wsg h2{margin:0 0 4px}.wsg p{margin:0 0 12px;color:var(--muted);font-size:15px}'
    + '.wsg label{display:block;margin:10px 0 0;font-size:14px;color:var(--muted)}'
    + '.wsg input,.wsg textarea,.wsg select{display:block;width:100%;margin-top:4px;padding:9px 12px;font:inherit;font-size:16px;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:10px}'
    + '.wsg textarea{min-height:70px;resize:vertical}.wsg .row{display:flex;gap:10px}.wsg .row>label{flex:1;min-width:0}'
    + '.wsg .hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}'
    + '.wsg .acts{display:flex;gap:8px;margin-top:16px}.wsg .acts button{flex:1;padding:12px;border-radius:12px;font:inherit;font-size:16px;cursor:pointer;border:1px solid var(--line);background:none;color:var(--text)}'
    + '.wsg .acts button.go{background:var(--accent-strong);border-color:var(--accent-strong);color:var(--accent-ink);font-weight:700}.wsg .acts button:disabled{opacity:.6}'
    + '.wsg .msg{margin-top:10px;font-size:15px}.wsg .msg.err{color:#e0706a}';
  var styled = false;

  function h(tag, props, kids) { var e = document.createElement(tag); for (var k in props || {}) e[k] = props[k]; (kids || []).forEach(function (x) { e.append(x); }); return e; }
  function tr(v, lang) { return v && typeof v === 'object' ? (v[lang] || v.en || '') : (v || ''); }

  function open(item, lang) {
    lang = lang === 'it' ? 'it' : 'en';
    var t = T[lang], edit = !!item, opened = Date.now(), last = document.activeElement;
    if (!styled) { document.head.append(h('style', { textContent: css })); styled = true; }
    var s0 = item && item.schedules && item.schedules[0] || {};
    var isEvent = item && /^feed-/.test(String(item.id));
    var cur = edit ? { title: tr(item.title, lang), where: item.where || '', url: item.link || '', desc: item.desc || tr(item.blurb, lang) || '', category: item.cat || '',
      date: isEvent ? (s0.range ? s0.range[0] : (s0.dates || [])[0]) || '' : '', endDate: isEvent && s0.range ? s0.range[1] : '', from: isEvent ? s0.from || '' : '', to: isEvent ? s0.to || '' : '' } : {};
    var f = {};
    function field(name, type, extra) {
      var input = type === 'textarea' ? h('textarea', { name: name }) : h('input', Object.assign({ name: name, type: type || 'text' }, extra || {}));
      input.value = cur[name] || ''; f[name] = input;
      return h('label', {}, [t[name], input]);
    }
    var cat = h('select', { name: 'category' }, [h('option', { value: '', textContent: t.none })].concat(CATS.map(function (c) { return h('option', { value: c, textContent: t[c] }); })));
    cat.value = cur.category || ''; f.category = cat;
    var note = h('textarea', { name: 'note' }), contact = h('input', { name: 'contact', type: 'email', autocomplete: 'email' });
    var hp = h('input', { name: 'website', type: 'text', tabIndex: -1, autocomplete: 'off' });
    var msg = h('div', { className: 'msg', role: 'status' }), go = h('button', { type: 'submit', className: 'go', textContent: t.send }), cancel = h('button', { type: 'button', textContent: t.cancel });
    var parts = [h('h2', { textContent: edit ? t.editT : t.newT }), h('p', { textContent: edit ? t.editP + ' (' + cur.title + ')' : t.newP }), field('title', 'text', { required: !edit, maxLength: 120 })];
    if (!edit || isEvent) parts.push(h('div', { className: 'row' }, [field('date', 'date', { required: !edit }), field('endDate', 'date')]), h('div', { className: 'row' }, [field('from', 'time'), field('to', 'time')]));
    parts.push(field('where', 'text', { maxLength: 160 }), field('url', 'url', { maxLength: 500, placeholder: 'https://' }));
    if (!edit) parts.push(field('desc', 'textarea'), h('label', {}, [t.category, cat]));
    parts.push(h('label', {}, [edit ? t.noteEdit : t.note, note]), h('label', {}, [t.contact, contact]), h('label', { className: 'hp', ariaHidden: 'true' }, ['Website', hp]), msg, h('div', { className: 'acts' }, [cancel, go]));
    var form = h('form', { noValidate: false }, parts), wrap = h('div', { className: 'wsg', role: 'dialog', ariaModal: 'true' }, [form]);
    wrap.setAttribute('aria-label', edit ? t.editT : t.newT);
    function close() { wrap.remove(); document.removeEventListener('keydown', esc); if (last && last.focus) last.focus(); }
    function esc(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc);
    cancel.onclick = close;
    wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) close(); });
    form.onsubmit = function (e) {
      e.preventDefault();
      var fields = {};
      for (var k in f) { var v = f[k].value.trim(); if (edit ? v !== (cur[k] || '') : v) fields[k] = v; }
      msg.className = 'msg'; msg.textContent = t.sending; go.disabled = true;
      var data = { type: edit ? 'edit' : 'new', fields: fields, note: note.value.trim(), contact: contact.value.trim(), website: hp.value, elapsed: Date.now() - opened };
      if (edit) { data.target = String(item.id); data.targetTitle = cur.title; }
      fetch('/api/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (r) {
          if (!r.ok) { go.disabled = false; msg.className = 'msg err'; msg.textContent = r.j.error || t.fail; return; }
          form.textContent = '';
          var done = h('button', { type: 'button', className: 'go', textContent: t.close, onclick: close });
          form.append(h('h2', { textContent: edit ? t.editT : t.newT }), h('p', { textContent: edit ? t.thanksEdit : t.thanks }), h('div', { className: 'acts' }, [done]));
          done.focus();
        })
        .catch(function () { go.disabled = false; msg.className = 'msg err'; msg.textContent = t.fail; });
    };
    document.body.append(wrap);
    (f.title || note).focus();
  }
  window.WASuggest = { open: open };
})();
