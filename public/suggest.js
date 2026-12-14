// "Suggest an event" and "Suggest an edit" form for the public page. Suggestions go to the admin review queue (/admin).
// WASuggest.open(null, lang) for a new event; WASuggest.open(item, lang) to suggest a change to a listed item.
// WASuggest.pick(list, lang) lets the visitor choose which listing to correct (list: [{ item, title, sub }]), or describe one that is not listed.
(function () {
  var T = {
    en: { newT: 'Suggest an event', editT: 'Suggest an edit', newP: 'Know something that should be here? Tell us and we will add it after a quick check.', editP: 'Fix anything that is wrong below, or just tell us in the note.',
      title: 'Name', date: 'Date', endDate: 'Last day (if it runs several days)', from: 'Starts', to: 'Ends', where: 'Where', url: 'Website or ticket link', desc: 'What is it?', category: 'Type', none: 'Not sure',
      note: 'Anything else we should know?', noteEdit: 'What should change?', contact: 'Your email (optional, only if we have a question)', send: 'Send suggestion', cancel: 'Cancel', close: 'Close', sending: 'Sending…',
      thanks: 'Thank you! We will check it and add it soon.', thanksEdit: 'Thank you! We will check it soon.', fail: 'Could not send. Please try again.',
      repeats: 'How often?', once: 'Just once', every: 'Every {d}', firstDate: 'First date (optional)', lastDate: 'Last date (optional)', which: 'Which listing?', pickT: 'Which listing should we fix?', pickP: 'Search for it and tap it.', pickNone: 'Nothing matches.', notListed: 'Not in the list? Tell us about it',
      freeP: 'Tell us which listing it is and what should change.', search: 'Search',
      tipT: 'Add a tip', tipP: 'One line that would help someone going to {t}. We read every tip before it shows on the page.', tipL: 'Your tip', tipSend: 'Send tip', tipThanks: 'Thank you! Your tip will show once we have checked it.',
      music: 'Music', theatre: 'Theatre', exhibition: 'Exhibition', museum: 'Museum', film: 'Film', talks: 'Talk or tour', festival: 'Festival or tradition' },
    it: { newT: 'Segnala un evento', editT: 'Segnala una correzione', newP: 'Conosci qualcosa che dovrebbe esserci? Segnalacelo e lo aggiungiamo dopo un rapido controllo.', editP: 'Correggi qui sotto quello che non va, o scrivicelo nella nota.',
      title: 'Nome', date: 'Data', endDate: 'Ultimo giorno (se dura più giorni)', from: 'Inizio', to: 'Fine', where: 'Dove', url: 'Sito o link ai biglietti', desc: 'Di cosa si tratta?', category: 'Tipo', none: 'Non so',
      note: 'Altro da sapere?', noteEdit: 'Cosa va cambiato?', contact: 'La tua email (facoltativa, solo se abbiamo domande)', send: 'Invia', cancel: 'Annulla', close: 'Chiudi', sending: 'Invio…',
      thanks: 'Grazie! Lo controlliamo e lo aggiungiamo presto.', thanksEdit: 'Grazie! Lo controlliamo presto.', fail: 'Invio non riuscito. Riprova.',
      repeats: 'Quanto spesso?', once: 'Una volta sola', every: 'Ogni {d}', firstDate: 'Prima data (facoltativa)', lastDate: 'Ultima data (facoltativa)', which: 'Quale scheda?', pickT: 'Quale scheda va corretta?', pickP: 'Cercala e toccala.', pickNone: 'Nessun risultato.', notListed: 'Non è in elenco? Raccontacelo',
      freeP: 'Dicci di quale scheda si tratta e cosa va cambiato.', search: 'Cerca',
      tipT: 'Aggiungi un suggerimento', tipP: 'Una riga utile per chi va a {t}. Leggiamo ogni suggerimento prima di pubblicarlo.', tipL: 'Il tuo suggerimento', tipSend: 'Invia', tipThanks: 'Grazie! Il tuo suggerimento apparirà dopo un controllo.',
      music: 'Musica', theatre: 'Teatro', exhibition: 'Mostra', museum: 'Museo', film: 'Cinema', talks: 'Incontro o visita', festival: 'Festa o tradizione' }
  };
  var CATS = ['music', 'theatre', 'exhibition', 'museum', 'film', 'talks', 'festival'];
  var css = '.wsg{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:20px 12px}'
    + '.wsg form{width:100%;max-width:520px;background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:16px;padding:18px 18px 14px;margin:auto 0}'
    + '.wsg h2{margin:0 0 4px}.wsg p{margin:0 0 12px;color:var(--muted);font-size:15px}'
    + '.wsg label{display:block;margin:10px 0 0;font-size:14px;color:var(--muted)}'
    + '.wsg input,.wsg textarea,.wsg select{display:block;width:100%;margin-top:4px;padding:9px 12px;font:inherit;font-size:16px;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:10px}'
    + '.wsg textarea{min-height:70px;resize:vertical}.wsg .row{display:flex;gap:10px}.wsg .row>label{flex:1;min-width:0}'
    + '@media (max-width:479px){.wsg .row{flex-wrap:wrap;gap:0}.wsg .row>label{flex-basis:100%}}'
    // iPhone and Android draw date and time boxes their own way: keep them full width, a normal height when empty, and the value on the left.
    + '.wsg input[type=date],.wsg input[type=time]{-webkit-appearance:none;appearance:none;min-width:0;max-width:100%;min-height:46px;line-height:1.3;text-align:left}'
    + '.wsg input::-webkit-date-and-time-value{text-align:left;min-height:1.3em}.wsg input::-webkit-datetime-edit{padding:0}'
    + '.wsg .hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}'
    + '.wsg .acts{display:flex;gap:8px;margin-top:16px}.wsg .acts button{flex:1;padding:12px;border-radius:12px;font:inherit;font-size:16px;cursor:pointer;border:1px solid var(--line);background:none;color:var(--text)}'
    + '.wsg .acts button.go{background:var(--accent-strong);border-color:var(--accent-strong);color:var(--accent-ink);font-weight:700}.wsg .acts button:disabled{opacity:.6}'
    + '.wsg .pl{max-height:min(52vh,420px);overflow-y:auto;margin:10px 0 0;border:1px solid var(--line);border-radius:12px}'
    + '.wsg .pl button{display:block;width:100%;text-align:left;padding:10px 14px;border:0;border-top:1px solid var(--line);background:none;color:var(--text);font:inherit;font-size:16px;cursor:pointer}'
    + '.wsg .pl button:first-child{border-top:0}.wsg .pl button:hover,.wsg .pl button:focus-visible{background:var(--line);outline:0}.wsg .pl small{display:block;color:var(--muted);font-size:13px}'
    + '.wsg .pl .none{padding:12px 14px;color:var(--muted)}.wsg .alt{display:block;margin:6px 0 0;padding:10px 0;border:0;background:none;color:var(--text);font:inherit;font-size:15px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}'
    + '.wsg .msg{margin-top:10px;font-size:15px}.wsg .msg.err{color:#e0706a}'
    + '.wsg .cnt{text-align:right;font-size:12px;color:var(--muted);margin-top:4px}.wsg p b{color:var(--text);font-weight:600}';
  var styled = false;

  function h(tag, props, kids) { var e = document.createElement(tag); for (var k in props || {}) e[k] = props[k]; (kids || []).forEach(function (x) { e.append(x); }); return e; }
  function tr(v, lang) { return v && typeof v === 'object' ? (v[lang] || v.en || '') : (v || ''); }

  function style() { if (!styled) { document.head.append(h('style', { textContent: css })); styled = true; } }
  // A dialog shell: the backdrop, Escape and a click outside close it, and the focus goes back where it was.
  function shell(label, form) {
    var last = document.activeElement, wrap = h('div', { className: 'wsg', role: 'dialog', ariaModal: 'true' }, [form]);
    wrap.setAttribute('aria-label', label);
    function close() { wrap.remove(); document.removeEventListener('keydown', esc); if (last && last.focus) last.focus(); }
    function esc(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc);
    wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) close(); });
    style(); document.body.append(wrap);
    return close;
  }

  // mode: undefined (new event, or an edit when item is given) or 'free' (an edit to a listing named in words).
  function open(item, lang, mode) {
    lang = lang === 'it' ? 'it' : 'en';
    var t = T[lang], edit = !!item || mode === 'free', opened = Date.now();
    style();
    var s0 = item && item.schedules && item.schedules[0] || {};
    var isEvent = item && /^feed-/.test(String(item.id));
    var cur = item ? { title: tr(item.title, lang), where: item.where || '', url: item.link || '', desc: item.desc || tr(item.blurb, lang) || '', category: item.cat || '',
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
    var head = edit ? t.editT : t.newT;
    var parts = [h('h2', { textContent: head }), h('p', { textContent: mode === 'free' ? t.freeP : edit ? t.editP + ' (' + cur.title + ')' : t.newP })];
    if (mode === 'free') {
      var which = h('input', { name: 'title', type: 'text', required: true, maxLength: 120 }); f.title = which;
      note.required = true;
      parts.push(h('label', {}, [t.which, which]), h('label', {}, [t.noteEdit, note]), h('label', {}, [t.contact, contact]));
    } else parts.push(field('title', 'text', { required: !edit, maxLength: 120 }));
    // A new event can repeat every week on one weekday ("weekly": 0 = Sunday … 6 = Saturday); the dates then become optional bounds.
    var weekly = null;
    if (!edit) {
      weekly = h('select', { name: 'weekly' }, [h('option', { value: '', textContent: t.once })].concat([1, 2, 3, 4, 5, 6, 0].map(function (d) {
        var name = new Date(Date.UTC(2024, 0, 7 + d)).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { weekday: 'long', timeZone: 'UTC' });   // 7 Jan 2024 was a Sunday
        return h('option', { value: String(d), textContent: t.every.replace('{d}', name) });
      })));
      f.weekly = weekly;
      parts.push(h('label', {}, [t.repeats, weekly]));
    }
    if (mode !== 'free' && (!edit || isEvent)) parts.push(h('div', { className: 'row' }, [field('date', 'date', { required: !edit }), field('endDate', 'date')]), h('div', { className: 'row' }, [field('from', 'time'), field('to', 'time')]));
    if (weekly) weekly.onchange = function () {
      var wk = weekly.value !== '';
      f.date.required = !wk;
      f.date.parentNode.firstChild.textContent = wk ? t.firstDate : t.date;
      f.endDate.parentNode.firstChild.textContent = wk ? t.lastDate : t.endDate;
    };
    if (mode !== 'free') {
      parts.push(field('where', 'text', { maxLength: 160 }), field('url', 'url', { maxLength: 500, placeholder: 'https://' }));
      if (!edit) parts.push(field('desc', 'textarea'), h('label', {}, [t.category, cat]));
      parts.push(h('label', {}, [edit ? t.noteEdit : t.note, note]), h('label', {}, [t.contact, contact]));
    }
    parts.push(h('label', { className: 'hp', ariaHidden: 'true' }, ['Website', hp]), msg, h('div', { className: 'acts' }, [cancel, go]));
    var form = h('form', { noValidate: false }, parts), close = shell(head, form);
    cancel.onclick = close;
    form.onsubmit = function (e) {
      e.preventDefault();
      var fields = {};
      for (var k in f) { var v = f[k].value.trim(); if (edit ? v !== (cur[k] || '') : v) fields[k] = v; }
      msg.className = 'msg'; msg.textContent = t.sending; go.disabled = true;
      if (mode === 'free') delete fields.category;
      if (fields.weekly && !fields.date) {   // weekly with no first date: the next one of that weekday, from today in Florence
        var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date()).split('-').map(Number), d0 = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
        d0.setUTCDate(d0.getUTCDate() + (Number(fields.weekly) - d0.getUTCDay() + 7) % 7); fields.date = d0.toISOString().slice(0, 10);
      }
      var data = { type: edit ? 'edit' : 'new', fields: fields, note: note.value.trim(), contact: contact.value.trim(), website: hp.value, elapsed: Date.now() - opened };
      if (item) { data.target = String(item.id); data.targetTitle = cur.title; }
      fetch('/api/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (r) {
          if (!r.ok) { go.disabled = false; msg.className = 'msg err'; msg.textContent = r.j.error || t.fail; return; }
          form.textContent = '';
          var done = h('button', { type: 'button', className: 'go', textContent: t.close, onclick: close });
          form.append(h('h2', { textContent: head }), h('p', { textContent: edit ? t.thanksEdit : t.thanks }), h('div', { className: 'acts' }, [done]));
          done.focus();
        })
        .catch(function () { go.disabled = false; msg.className = 'msg err'; msg.textContent = t.fail; });
    };
    (f.title || note).focus();
  }

  // Choose the listing to correct: a search box over the listings on the page, and a way out for one that is not there.
  function pick(list, lang) {
    lang = lang === 'it' ? 'it' : 'en';
    var t = T[lang];
    var fold = function (v) { return String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); };
    var q = h('input', { type: 'search', autocomplete: 'off', placeholder: t.search }); q.setAttribute('aria-label', t.search);
    var box = h('div', { className: 'pl' }), cancel = h('button', { type: 'button', textContent: t.cancel });
    var alt = h('button', { type: 'button', className: 'alt', textContent: t.notListed });
    var form = h('form', {}, [h('h2', { textContent: t.pickT }), h('p', { textContent: t.pickP }), q, box, alt, h('div', { className: 'acts' }, [cancel])]);
    var close = shell(t.editT, form);
    cancel.onclick = close;
    alt.onclick = function () { close(); open(null, lang, 'free'); };
    form.onsubmit = function (e) { e.preventDefault(); var b = box.querySelector('button'); if (b) b.click(); };
    function draw() {
      var words = fold(q.value).split(/\s+/).filter(Boolean); box.textContent = '';
      var hits = list.filter(function (x) { var hay = fold(x.title + ' ' + (x.sub || '')); return words.every(function (w) { return hay.indexOf(w) >= 0; }); }).slice(0, 60);
      hits.forEach(function (x) { box.append(h('button', { type: 'button', onclick: function () { close(); open(x.item, lang); } }, [x.title, x.sub ? h('small', { textContent: x.sub }) : ''])); });
      if (!hits.length) box.append(h('div', { className: 'none', textContent: t.pickNone }));
    }
    q.addEventListener('input', draw); draw(); q.focus();
  }

  // A one-line tip for a listing, offered after recommending it. It goes to the review queue and shows on the listing's page once approved.
  function tip(item, lang) {
    lang = lang === 'it' ? 'it' : 'en';
    var t = T[lang], opened = Date.now(), title = tr(item.title, lang);
    var p = h('p', {}), parts = t.tipP.split('{t}');
    p.append(parts[0], h('b', { textContent: title }), parts[1] || '');
    var text = h('textarea', { name: 'note', maxLength: 140, required: true, rows: 3 }), cnt = h('div', { className: 'cnt', textContent: '0 / 140' });
    text.addEventListener('input', function () { cnt.textContent = text.value.length + ' / 140'; });
    var hp = h('input', { name: 'website', type: 'text', tabIndex: -1, autocomplete: 'off' });
    var msg = h('div', { className: 'msg', role: 'status' }), go = h('button', { type: 'submit', className: 'go', textContent: t.tipSend }), cancel = h('button', { type: 'button', textContent: t.cancel });
    var form = h('form', {}, [h('h2', { textContent: t.tipT }), p, h('label', {}, [t.tipL, text]), cnt, h('label', { className: 'hp', ariaHidden: 'true' }, ['Website', hp]), msg, h('div', { className: 'acts' }, [cancel, go])]);
    var close = shell(t.tipT, form);
    cancel.onclick = close;
    form.onsubmit = function (e) {
      e.preventDefault();
      var note = text.value.trim(); if (!note) return;
      msg.className = 'msg'; msg.textContent = t.sending; go.disabled = true;
      var data = { type: 'tip', note: note, target: String(item.id), targetTitle: title, website: hp.value, elapsed: Date.now() - opened };
      fetch('/api/suggest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (r) {
          if (!r.ok) { go.disabled = false; msg.className = 'msg err'; msg.textContent = r.j.error || t.fail; return; }
          form.textContent = '';
          var done = h('button', { type: 'button', className: 'go', textContent: t.close, onclick: close });
          form.append(h('h2', { textContent: t.tipT }), h('p', { textContent: t.tipThanks }), h('div', { className: 'acts' }, [done]));
          done.focus();
        })
        .catch(function () { go.disabled = false; msg.className = 'msg err'; msg.textContent = t.fail; });
    };
    text.focus();
  }
  window.WASuggest = { open: open, pick: pick, tip: tip };
})();
