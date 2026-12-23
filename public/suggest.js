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
      music: 'Music', theatre: 'Theatre', exhibition: 'Exhibition', museum: 'Museum', film: 'Film', talks: 'Talk or tour', church: 'In a church', festival: 'Festival or tradition' },
    it: { newT: 'Segnala un evento', editT: 'Segnala una correzione', newP: 'Conosci qualcosa che dovrebbe esserci? Segnalacelo e lo aggiungiamo dopo un rapido controllo.', editP: 'Correggi qui sotto quello che non va, o scrivicelo nella nota.',
      title: 'Nome', date: 'Data', endDate: 'Ultimo giorno (se dura più giorni)', from: 'Inizio', to: 'Fine', where: 'Dove', url: 'Sito o link ai biglietti', desc: 'Di cosa si tratta?', category: 'Tipo', none: 'Non so',
      note: 'Altro da sapere?', noteEdit: 'Cosa va cambiato?', contact: 'La tua email (facoltativa, solo se abbiamo domande)', send: 'Invia', cancel: 'Annulla', close: 'Chiudi', sending: 'Invio…',
      thanks: 'Grazie! Lo controlliamo e lo aggiungiamo presto.', thanksEdit: 'Grazie! Lo controlliamo presto.', fail: 'Invio non riuscito. Riprova.',
      repeats: 'Quanto spesso?', once: 'Una volta sola', every: 'Ogni {d}', firstDate: 'Prima data (facoltativa)', lastDate: 'Ultima data (facoltativa)', which: 'Quale scheda?', pickT: 'Quale scheda va corretta?', pickP: 'Cercala e toccala.', pickNone: 'Nessun risultato.', notListed: 'Non è in elenco? Raccontacelo',
      freeP: 'Dicci di quale scheda si tratta e cosa va cambiato.', search: 'Cerca',
      tipT: 'Aggiungi un suggerimento', tipP: 'Una riga utile per chi va a {t}. Leggiamo ogni suggerimento prima di pubblicarlo.', tipL: 'Il tuo suggerimento', tipSend: 'Invia', tipThanks: 'Grazie! Il tuo suggerimento apparirà dopo un controllo.',
      music: 'Musica', theatre: 'Teatro', exhibition: 'Mostra', museum: 'Museo', film: 'Cinema', talks: 'Incontro o visita', church: 'In una chiesa', festival: 'Festa o tradizione' }
  };
  var CATS = ['music', 'theatre', 'exhibition', 'museum', 'film', 'talks', 'church', 'festival'];
  var css = '.wsg{position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.5);display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:20px 12px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y}'
    // While a form is open the page behind is pinned in place (see lock), so only the form scrolls.
    + 'html.wsg-on,html.wsg-on body{overflow:hidden;overscroll-behavior:none}'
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
  // Page scroll lock for phones. overflow:hidden alone does not stop iPhone Safari from scrolling the page behind a fixed
  // layer, so the body is pinned with position:fixed at its current offset and put back at exactly that spot on close.
  // The page reads data-lock-y (instead of scrollY, which is 0 while pinned) when it saves where the list was.
  var locks = 0, lockY = 0;
  function lock() {
    if (locks++) return;
    var de = document.documentElement, b = document.body;
    lockY = window.scrollY || de.scrollTop || 0;
    de.dataset.lockY = String(Math.round(lockY));
    de.classList.add('wsg-on');
    b.style.position = 'fixed'; b.style.top = -lockY + 'px'; b.style.left = '0'; b.style.right = '0'; b.style.width = '100%';
  }
  function unlock() {
    if (!locks || --locks) return;
    var de = document.documentElement, b = document.body;
    b.style.position = b.style.top = b.style.left = b.style.right = b.style.width = '';
    de.classList.remove('wsg-on');
    var sb = de.style.scrollBehavior; de.style.scrollBehavior = 'auto';
    window.scrollTo(0, lockY);
    de.style.scrollBehavior = sb;
    delete de.dataset.lockY;
  }
  // When the on-screen keyboard opens, the layer is fitted to the part of the screen that is still visible, so the form
  // scrolls inside it instead of the browser sliding the whole page up.
  function fitViewport(wrap) {
    var vv = window.visualViewport;
    if (!vv) return function () {};
    function fit() { wrap.style.top = vv.offsetTop + 'px'; wrap.style.height = vv.height + 'px'; wrap.style.bottom = 'auto'; }
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
    return function () { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }
  function shell(label, form) {
    var last = document.activeElement, wrap = h('div', { className: 'wsg', role: 'dialog', ariaModal: 'true' }, [form]), unfit, closed = false;
    wrap.setAttribute('aria-label', label);
    function close() {
      if (closed) return; closed = true;
      wrap.remove(); unfit(); unlock(); document.removeEventListener('keydown', esc);
      if (last && last.focus) try { last.focus({ preventScroll: true }); } catch (e) { last.focus(); }
    }
    function esc(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', esc);
    wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) close(); });
    style(); lock(); document.body.append(wrap); unfit = fitViewport(wrap);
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
      fetch('/api/suggest' + (window.CITY && CITY.id !== 'florence' ? '?c=' + CITY.id : ''), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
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
      fetch('/api/suggest' + (window.CITY && CITY.id !== 'florence' ? '?c=' + CITY.id : ''), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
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

  // ---------- Remind me ----------
  // WASuggest.remind(item, lang, ctx): an email reminder for one listing. ctx comes from the page:
  //   { dates: [{ date: 'YYYY-MM-DD', from: 'HH:MM' | '' }], ongoing: bool, check(date) -> { from } | null, min, max }
  // Ongoing listings (museums, long exhibitions) get a date box; others a choice of their next dates.
  // Lead times match fireTime in remind.js on the server.
  var R = {
    en: { h: 'Remind me', p: 'I’ll email you about {t}.', which: 'Which date?', day: 'Which day are you going?', closed: 'It is not open that day. Please pick another.',
      when: 'When shall I write to you?', l1h: '1 hour before', l3h: '3 hours before', lmorning: 'The morning of', l1d: 'The day before', leve: 'The evening before', l1w: 'A week before',
      none: 'It is too soon for a reminder on this date.', email: 'Your email', priv: 'I use your email only for this reminder (a confirmation now, the reminder later) and delete it once it’s sent. Every email has a link to cancel.',
      send: 'Remind me', ok: 'I’ll remind you', okP: 'I’ll write to {e} on {w}.', conf: 'I’ve sent a confirmation too, with a link to cancel.', mine: 'See all my reminders', bad: 'Please check your email address.' },
    it: { h: 'Ricordamelo', p: 'Ti scrivo per ricordarti {t}.', which: 'Quale data?', day: 'In che giorno ci vai?', closed: 'Quel giorno è chiuso. Scegline un altro.',
      when: 'Quando vuoi che ti scriva?', l1h: '1 ora prima', l3h: '3 ore prima', lmorning: 'La mattina stessa', l1d: 'Il giorno prima', leve: 'La sera prima', l1w: 'Una settimana prima',
      none: 'È troppo presto per un promemoria in questa data.', email: 'La tua email', priv: 'Uso la tua email solo per questo promemoria (una conferma ora, il promemoria poi) e la cancello dopo l\u2019invio. Ogni email ha un link per annullare.',
      send: 'Ricordamelo', ok: 'Te lo ricorderò', okP: 'Scriverò a {e} {w}.', conf: 'Ti ho mandato anche una conferma, con un link per annullare.', mine: 'Vedi tutti i miei promemoria', bad: 'Controlla il tuo indirizzo email.' }
  };
  css += '.wsg .lead{display:flex;flex-direction:column;gap:6px;margin-top:6px}'
    + '.wsg .lead label{display:flex;align-items:center;gap:10px;margin:0;padding:10px 12px;border:1px solid var(--line);border-radius:10px;color:var(--text);font-size:16px;cursor:pointer}'
    + '.wsg .lead label:has(input:checked){border-color:var(--accent-strong);background:rgba(232,50,47,.12)}'
    + '.wsg .lead input{display:inline;width:auto;margin:0;accent-color:var(--accent-strong);flex:none}.wsg .lead small{margin-left:auto;color:var(--muted);font-size:14px;text-align:right}'
    + '.wsg .priv{font-size:13px;color:var(--muted);margin:8px 0 0}.wsg fieldset{border:0;margin:10px 0 0;padding:0;min-width:0}.wsg legend{padding:0;font-size:14px;color:var(--muted)}';
  function romeOffset(ms) {
    var p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
  }
  function romeToUtc(date, time) {
    var a = date.split('-').map(Number), b = (time || '00:00').split(':').map(Number), g = Date.UTC(a[0], a[1] - 1, a[2], b[0], b[1]);
    return g - romeOffset(g - romeOffset(g));
  }
  function romeDate(ms) { return new Date(ms + romeOffset(ms)).toISOString().slice(0, 10); }
  function addDays(d, n) { var x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function fireTime(date, from, lead) {
    if (from) {
      var st = romeToUtc(date, from);
      return lead === '1h' ? st - 36e5 : lead === '3h' ? st - 108e5 : lead === 'morning' ? (from >= '10:00' ? romeToUtc(date, '08:00') : null) : lead === '1d' ? romeToUtc(addDays(date, -1), from) : lead === '1w' ? romeToUtc(addDays(date, -7), from) : null;
    }
    return lead === 'morning' ? romeToUtc(date, '08:00') : lead === 'eve' ? romeToUtc(addDays(date, -1), '18:00') : lead === '1w' ? romeToUtc(addDays(date, -7), '08:00') : null;
  }
  // The lead times still ahead for one date, furthest first. "3 hours before" is left out for a morning start (it would come before 8am).
  function leadsFor(d, now) {
    var out = [];
    (d.from ? ['1w', '1d', 'morning', '3h', '1h'] : ['1w', 'eve', 'morning']).forEach(function (k) {
      if (k === '3h' && d.from < '11:00') return;
      var f = fireTime(d.date, d.from, k); if (f != null && f > now + 5 * 60e3) out.push([k, f]);
    });
    return out;
  }
  function remind(item, lang, ctx) {
    lang = lang === 'it' ? 'it' : 'en';
    var t = T[lang], r = R[lang], L = lang === 'it' ? 'it-IT' : 'en-GB', opened = Date.now(), title = tr(item.title, lang);
    var tm = function (ms) { var o = { timeZone: 'Europe/Rome', hour: 'numeric', minute: '2-digit' }; if (lang === 'it') o.hourCycle = 'h23'; else o.hour12 = true; return new Date(ms).toLocaleTimeString(L, o).replace(/\s?([ap])\.?m\.?/i, function (_, x) { return x.toLowerCase() + 'm'; }).replace(':00', lang === 'it' ? ':00' : ''); };
    var dl = function (d, long) { return new Date(d + 'T12:00:00Z').toLocaleDateString(L, { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', timeZone: 'UTC' }); };
    var hm = function (v) { return tm(romeToUtc('2025-01-15', v)); };
    var sel = null, dateIn = null, cur = null, err = h('div', { className: 'msg err' });
    var parts = [h('h2', { textContent: r.h }), h('p', {}, [r.p.split('{t}')[0], h('b', { textContent: title }), r.p.split('{t}')[1] || ''])];
    var dates = ctx.dates, live = dates.filter(function (d) { return leadsFor(d, Date.now()).length; });
    if (ctx.ongoing) {
      dateIn = h('input', { type: 'date', name: 'date', required: true, min: ctx.min, max: ctx.max });
      dateIn.value = (live[0] || dates[0] || {}).date || '';   // the first open day that still has a reminder time left (today is often too late)
      parts.push(h('label', {}, [r.day, dateIn]), err);
    } else {
      if (live.length) dates = live;   // dates too close for any reminder are left out
      if (dates.length > 1) {
        sel = h('select', { name: 'date' }, dates.map(function (d, i) { return h('option', { value: String(i), textContent: dl(d.date) + (d.from ? ', ' + hm(d.from) : '') }); }));
        parts.push(h('label', {}, [r.which, sel]));
      } else if (dates[0]) parts.push(h('p', { textContent: dl(dates[0].date, true) + (dates[0].from ? ', ' + hm(dates[0].from) : '') }));
    }
    var leads = h('div', { className: 'lead', role: 'radiogroup' }), fs = h('fieldset', {}, [h('legend', { textContent: r.when }), leads]);
    var email = h('input', { name: 'email', type: 'email', autocomplete: 'email', required: true, maxLength: 120, inputMode: 'email', spellcheck: false });
    try { email.value = localStorage.getItem('dkEmail') || ''; } catch (e) {}
    var hp = h('input', { name: 'website', type: 'text', tabIndex: -1, autocomplete: 'off' });
    var msg = h('div', { className: 'msg', role: 'status' }), go = h('button', { type: 'submit', className: 'go', textContent: r.send }), cancel = h('button', { type: 'button', textContent: t.cancel });
    parts.push(fs, h('label', {}, [r.email, email]), h('p', { className: 'priv', textContent: r.priv }), h('label', { className: 'hp', ariaHidden: 'true' }, ['Website', hp]), msg, h('div', { className: 'acts' }, [cancel, go]));
    var form = h('form', {}, parts), close = shell(r.h, form);
    cancel.onclick = close;
    // The lead times still in the future for the chosen date, each with when it would arrive.
    function draw() {
      var keep = (leads.querySelector('input:checked') || {}).value;
      leads.textContent = ''; err.textContent = ''; cur = null;
      if (dateIn) { var s = dateIn.value && ctx.check(dateIn.value); if (dateIn.value && !s) err.textContent = r.closed; cur = s ? { date: dateIn.value, from: s.from || '' } : null; }
      else cur = dates[sel ? Number(sel.value) : 0] || null;
      var now = Date.now(), opts = cur ? leadsFor(cur, now) : [];
      var pref = ['1d', 'eve', 'morning', '3h', '1h', '1w'].filter(function (k) { return opts.some(function (o) { return o[0] === k; }); })[0];
      opts.forEach(function (o) {
        var fd = romeDate(o[1]), hint = fd === cur.date || fd === romeDate(now) ? tm(o[1]) : dl(fd) + ', ' + tm(o[1]);
        var inp = h('input', { type: 'radio', name: 'lead', value: o[0], checked: (keep && opts.some(function (x) { return x[0] === keep; }) ? keep : pref) === o[0] });
        leads.append(h('label', {}, [inp, r['l' + o[0]], h('small', { textContent: hint })]));
      });
      if (cur && !opts.length) leads.append(h('div', { className: 'msg', textContent: r.none }));
      go.disabled = !opts.length;
    }
    if (dateIn) dateIn.addEventListener('change', draw); if (sel) sel.addEventListener('change', draw);
    draw();
    form.onsubmit = function (e) {
      e.preventDefault();
      var lead = (leads.querySelector('input:checked') || {}).value, em = email.value.trim();
      if (!cur || !lead) return;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { msg.className = 'msg err'; msg.textContent = r.bad; email.focus(); return; }
      msg.className = 'msg'; msg.textContent = t.sending; go.disabled = true;
      var data = { id: String(item.id), city: window.CITY ? CITY.id : 'florence', date: cur.date, lead: lead, email: em, lang: lang, website: hp.value, elapsed: Date.now() - opened };
      fetch('/api/remind' + (window.CITY && CITY.id !== 'florence' ? '?c=' + CITY.id : ''), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (x) { return x.json().catch(function () { return {}; }).then(function (j) { return { ok: x.ok, j: j }; }); })
        .then(function (x) {
          if (!x.ok) { go.disabled = false; msg.className = 'msg err'; msg.textContent = x.j.error || t.fail; return; }
          try { localStorage.setItem('dkEmail', em); if (x.j.rid && x.j.rt) { var kept = JSON.parse(localStorage.getItem('dkRem') || '[]').filter(function (k) { return k.id !== x.j.rid; }); kept.push({ id: x.j.rid, t: x.j.rt, listing: String(item.id), date: cur.date, fireAt: x.j.fireAt, lead: lead }); localStorage.setItem('dkRem', JSON.stringify(kept.slice(-50))); } } catch (e2) {}   // My reminders lists what this browser set
          var f = Date.parse(x.j.fireAt) || fireTime(cur.date, cur.from, lead), fd = romeDate(f);
          var w = (lang === 'it' ? dl(fd, true) + ' alle ' : dl(fd, true) + ' at ') + tm(f);
          if (typeof ctx.onSet === 'function') ctx.onSet();
          form.textContent = '';
          var done = h('button', { type: 'button', className: 'go', textContent: t.close, onclick: close });
          var p2 = h('p', {}); var bits = r.okP.split(/(\{e\}|\{w\})/);
          bits.forEach(function (b) { p2.append(b === '{e}' ? h('b', { textContent: em }) : b === '{w}' ? h('b', { textContent: w }) : b); });
          form.append(h('h2', { textContent: r.ok }), h('p', { textContent: title }), p2); if (x.j.confirm) form.append(h('p', { textContent: r.conf })); form.append(h('p', {}, [h('a', { href: '/reminders' + (lang === 'it' ? '?lang=it' : ''), textContent: r.mine, style: 'color:var(--text);text-underline-offset:3px;text-decoration-color:var(--accent-strong)' })])); form.append(h('div', { className: 'acts' }, [done]));
          done.focus();
        })
        .catch(function () { go.disabled = false; msg.className = 'msg err'; msg.textContent = t.fail; });
    };
    if (!email.value && window.matchMedia && matchMedia('(pointer:fine)').matches) email.focus();   // no keyboard popping up over the choices on a phone
  }

  // WASuggest.updates(lang, preset, onDone): sign up for emails of new listings in chosen categories (weekly or daily).
  // The server sends a confirm email; nothing else is sent until the link in it is used. preset: categories ticked to start with.
  var U = {
    en: { h: 'Let me tell you what’s new', p: 'Tell me what you like, and I’ll write when something new turns up.', what: 'What shall I tell you about?', all: 'Select all', none: 'Clear',
      how: 'How often?', week: 'Weekly digest', weekS: 'Thursday morning, plans for the weekend', day: 'Daily digest', dayS: '8am, only on days with something new', rec: 'Suggested',
      email: 'Your email', priv: 'Only used for these updates. Every email has a one-click unsubscribe.', send: 'Subscribe', pick: 'Pick at least one thing to hear about.', bad: 'Please check your email address.',
      doneH: 'Check your email', doneP: 'I’ve sent a link to {e}. Tap it and we’re on. Until then, I won’t write a word.', doneS: 'Not there? Look in spam, or try again in a few minutes.', off: 'Thanks! My email isn’t switched on yet. As soon as it is, I’ll send you a link to confirm.', ok: 'Done',
      market: 'Markets', christmas: 'Christmas markets', event: 'Events', music: 'Music', theatre: 'Theatre', exhibition: 'Exhibitions', film: 'Film', talks: 'Talks and tours', church: 'Churches', festival: 'Festivals' },
    it: { h: 'Lascia che ti racconti le novità', p: 'Dimmi cosa ti piace e ti scrivo quando arriva qualcosa di nuovo.', what: 'Di cosa vuoi che ti scriva?', all: 'Seleziona tutto', none: 'Deseleziona',
      how: 'Ogni quanto?', week: 'Riepilogo settimanale', weekS: 'Il giovedì mattina, per organizzare il weekend', day: 'Riepilogo giornaliero', dayS: 'Alle 8, solo quando c’è qualcosa di nuovo', rec: 'Consigliato',
      email: 'La tua email', priv: 'Usata solo per questi aggiornamenti. Ogni email ha un link per annullare l’iscrizione con un tocco.', send: 'Iscriviti', pick: 'Scegli almeno una categoria.', bad: 'Controlla il tuo indirizzo email.',
      doneH: 'Controlla la tua email', doneP: 'Ho mandato un link a {e}. Toccalo e si parte. Fino ad allora non ti scrivo una parola.', doneS: 'Non è arrivata? Guarda nello spam, o riprova tra qualche minuto.', off: 'Grazie! Le mie email non sono ancora attive. Appena lo saranno, ti mando un link per confermare.', ok: 'Fatto',
      market: 'Mercati', christmas: 'Mercatini di Natale', event: 'Eventi', music: 'Musica', theatre: 'Teatro', exhibition: 'Mostre', film: 'Cinema', talks: 'Incontri e visite', church: 'Chiese', festival: 'Feste e tradizioni' }
  };
  var UCATS = ['market', 'christmas', 'event', 'music', 'theatre', 'exhibition', 'film', 'talks', 'church', 'festival'], UICON = { market: 'food', christmas: 'xmas', event: 'event' };
  var ucss = '.wsg .ucats{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}'
    + '.wsg .ucats label{position:relative;display:inline-flex;align-items:center;gap:6px;margin:0;border:1px solid var(--line);background:var(--bg);color:var(--text);border-radius:99px;padding:6px 12px 6px 8px;font-size:15px;cursor:pointer}'
    + '.wsg .ucats input{position:absolute;opacity:0;width:1px;height:1px;margin:0}.wsg .ucats label:has(input:focus-visible){outline:3px solid var(--accent-strong);outline-offset:2px}'
    + '.wsg .ucats .cic{width:20px;height:20px;border-radius:5px;overflow:hidden;flex:none}.wsg .ucats .cic svg{display:block;width:100%;height:100%}'
    + '.wsg .ucats label:has(input:checked){background:var(--accent-strong);border-color:var(--accent-strong);color:var(--accent-ink)}.wsg .ucats label:has(input:checked)::after{content:"✓";font-weight:700;margin-left:2px}'
    + '.wsg .usa{display:inline-block;margin:8px 0 0;padding:4px 0;border:0;background:none;color:var(--text);font:inherit;font-size:14px;text-decoration:underline;text-decoration-color:var(--accent-strong);text-underline-offset:3px;cursor:pointer}'
    + '.wsg .lead label span small{display:block;margin:0;text-align:left}.wsg .lead em{font-style:normal;margin-left:4px;vertical-align:2px;font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--accent-text,#ff6b5e);border:1px solid rgba(232,50,47,.5);border-radius:99px;padding:2px 7px;white-space:nowrap}'
    + '.wsg .udone{text-align:center;padding:8px 4px 0}.wsg .udone .env{width:64px;height:64px;margin:4px auto 10px;border-radius:50%;background:rgba(232,50,47,.14);display:flex;align-items:center;justify-content:center}.wsg .udone p b{color:var(--text)}';
  var ustyled = false;
  function updates(lang, preset, onDone) {
    lang = lang === 'it' ? 'it' : 'en';
    var u = U[lang], t = T[lang], opened = Date.now();
    if (!ustyled) { document.head.append(h('style', { textContent: ucss })); ustyled = true; }
    var boxes = UCATS.map(function (c) {
      var inp = h('input', { type: 'checkbox', name: 'cat', value: c, checked: (preset || []).indexOf(c) >= 0 });
      var ic = h('span', { className: 'cic', ariaHidden: 'true' });
      try { var svg = typeof ICONS !== 'undefined' && ICONS[UICON[c] || c]; if (svg) ic.innerHTML = svg; } catch (e) {}   // fixed drawings from the page
      return h('label', {}, [inp, ic, u[c]]);
    });
    var cats = h('div', { className: 'ucats' }, boxes);
    var sa = h('button', { type: 'button', className: 'usa' });
    function saText() { var all = boxes.every(function (b) { return b.firstChild.checked; }); sa.textContent = all ? u.none : u.all; return all; }
    sa.onclick = function () { var all = saText(); boxes.forEach(function (b) { b.firstChild.checked = !all; }); saText(); };
    cats.addEventListener('change', saText); saText();
    var freq = h('div', { className: 'lead', role: 'radiogroup' }, [['week', u.week, u.weekS, true], ['day', u.day, u.dayS]].map(function (o) {
      return h('label', {}, [h('input', { type: 'radio', name: 'freq', value: o[0], checked: o[0] === 'week' }), h('span', {}, [o[1]].concat(o[3] ? [' ', h('em', { textContent: u.rec })] : []).concat([h('small', { textContent: o[2] })]))]);
    }));
    var email = h('input', { name: 'email', type: 'email', autocomplete: 'email', required: true, maxLength: 120, inputMode: 'email', spellcheck: false });
    try { email.value = localStorage.getItem('dkEmail') || ''; } catch (e) {}
    var hp = h('input', { name: 'website', type: 'text', tabIndex: -1, autocomplete: 'off' });
    var msg = h('div', { className: 'msg', role: 'status' }), go = h('button', { type: 'submit', className: 'go', textContent: u.send }), cancel = h('button', { type: 'button', textContent: t.cancel });
    var form = h('form', { noValidate: true }, [h('h2', { textContent: u.h }), h('p', { textContent: u.p }),
      h('fieldset', {}, [h('legend', { textContent: u.what }), cats, sa]),
      h('fieldset', {}, [h('legend', { textContent: u.how }), freq]),
      h('label', {}, [u.email, email]), h('p', { className: 'priv' }, [u.priv + ' ', h('a', { href: '/privacy', textContent: 'Privacy', style: 'color:var(--text)' })]),
      h('label', { className: 'hp', ariaHidden: 'true' }, ['Website', hp]), msg, h('div', { className: 'acts' }, [cancel, go])]);
    var close = shell(u.h, form);
    cancel.onclick = close;
    form.onsubmit = function (e) {
      e.preventDefault();
      var picked = boxes.filter(function (b) { return b.firstChild.checked; }).map(function (b) { return b.firstChild.value; }), em = email.value.trim();
      if (!picked.length) { msg.className = 'msg err'; msg.textContent = u.pick; return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { msg.className = 'msg err'; msg.textContent = u.bad; email.focus(); return; }
      msg.className = 'msg'; msg.textContent = t.sending; go.disabled = true;
      var data = { email: em, cats: picked, freq: (freq.querySelector('input:checked') || {}).value || 'week', lang: lang, website: hp.value, elapsed: Date.now() - opened };
      fetch('/api/updates' + (window.CITY && CITY.id !== 'florence' ? '?c=' + CITY.id : ''), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
        .then(function (x) { return x.json().catch(function () { return {}; }).then(function (j) { return { ok: x.ok, j: j }; }); })
        .then(function (x) {
          if (!x.ok) { go.disabled = false; msg.className = 'msg err'; msg.textContent = x.j.error || t.fail; return; }
          try { localStorage.setItem('dkEmail', em); } catch (e2) {}
          if (typeof onDone === 'function') onDone();
          form.textContent = '';
          var env = h('div', { className: 'env', ariaHidden: 'true' });
          env.innerHTML = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#ff6b5e" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6l8.5 7 8.5-7"/></svg>';
          var pp = h('p', {}); var parts = u.doneP.split('{e}'); pp.append(parts[0], h('b', { textContent: em }), parts[1] || '');
          var ok = h('button', { type: 'button', className: 'go', textContent: u.ok }); ok.onclick = close;
          var off = x.j.email === 'off';
          form.append(h('div', { className: 'udone' }, [env, h('h2', { textContent: u.doneH }), off ? h('p', { textContent: u.off }) : pp, off ? '' : h('p', { textContent: u.doneS })]), h('div', { className: 'acts' }, [ok]));
          ok.focus();
        })
        .catch(function () { go.disabled = false; msg.className = 'msg err'; msg.textContent = t.fail; });
    };
  }

  window.WASuggest = { open: open, pick: pick, tip: tip, remind: remind, updates: updates };
})();
