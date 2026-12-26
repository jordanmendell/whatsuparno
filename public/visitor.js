// Visitor helper (preview): "Florence for food lovers" (/food) and "Plan my free time" (/plan).
// Loaded by florence.html only on those two addresses. Texts come from /api/<city>/food (guides/<prefix>-food.json); hours,
// markets, museums and events from the listings the page already has. Everything is worked out here: no AI calls.
(function () {
  'use strict';
  let X = null, data = null, loading = false, lastKey = '';
  const H = 864e5;
  const say = (en, it) => X.lang === 'it' ? it : en;
  const pick = (v) => X.tr(v);
  // Italian public holidays (and Easter Monday), when many places close or keep Sunday hours. 31 Dec is not one, but many places close early.
  const FIXED = { '01-01': ['New Year\u2019s Day', 'Capodanno'], '01-06': ['Epiphany', 'Epifania'], '04-25': ['Liberation Day', 'Festa della Liberazione'], '05-01': ['Labour Day', 'Primo maggio'], '06-02': ['Republic Day', 'Festa della Repubblica'], '06-24': ['San Giovanni, Florence\u2019s patron saint', 'San Giovanni, patrono di Firenze'], '08-15': ['Ferragosto', 'Ferragosto'], '11-01': ['All Saints\u2019 Day', 'Ognissanti'], '12-08': ['Immaculate Conception', 'Immacolata'], '12-25': ['Christmas Day', 'Natale'], '12-26': ['Santo Stefano', 'Santo Stefano'] };
  function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1; return Date.UTC(y, mo - 1, da); }
  const holiday = (ms) => { const f = FIXED[X.iso(ms).slice(5)]; if (f) return f; return ms === easter(new Date(ms).getUTCFullYear()) + H ? ['Easter Monday', 'Pasquetta'] : null; };
  const holName = (ms) => { const h = holiday(ms); return h ? h[X.lang === 'it' ? 1 : 0] : ''; };
  const isHol = (ms) => !!holiday(ms);
  // A place "knows" a holiday when its own data says something about that day (a closure on it, or dates it opens): then its hours that day are checked.
  const HOLS = Object.keys(FIXED);
  const knowsHol = (it, ms) => { const k = X.iso(ms); return (it.schedules || []).some((s) => (s.exceptDates || []).some((d) => HOLS.includes(d)) || (s.exceptDays || []).some((d) => d === k || HOLS.includes(d.slice(5))) || (Array.isArray(s.dates) && s.dates.includes(k))); };
  const winOn = (it, ms) => (it.schedules || []).filter((s) => s.from && X.schedMatches(s, ms)).sort((a, b) => a.from.localeCompare(b.from));
  const span = (ws) => ws.map((s) => X.hhmm(s.from) + (s.to ? '\u2013' + X.hhmm(s.to) : '')).join(', ');
  const byId = (id) => (X.items || []).find((x) => x.id === id) || ((data && data.places) || []).find((x) => x.id === id) || null;
  // Places suggested by visitors, checked but only on these preview pages: they link to their own website (they have no page here yet).
  const isNew = (it) => !!(data && (data.places || []).includes(it));
  const eatPool = () => (X.items || []).filter((it) => it.cat === 'eat').concat((data && data.places) || []);
  const url = (it) => X.CITY.base + '?e=' + encodeURIComponent(it.slug || it.id) + (X.lang === 'it' ? '&lang=it' : '');
  const el = (...a) => X.el(...a);
  const link = (it, text) => isNew(it) ? el('a', { href: it.link, target: '_blank', rel: 'noopener', textContent: (text || pick(it.title)) + ' \u2197' }) : el('a', { href: url(it), textContent: text || pick(it.title), onclick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); X.go(url(it)); } });
  const mapLink = (q, text) => el('a', { href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q), target: '_blank', rel: 'noopener', textContent: text });
  const dayStr = (ms, long) => X.ld(new Date(ms), { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short', timeZone: 'UTC' });
  const pill = (cls, text) => el('span', { className: 'st vst ' + cls, textContent: text });

  // A place on a day: [pill or null, hours text]. Today it says open/closing/closed now; a holiday with no word from the place says "check first".
  function stateOn(it, ms) {
    const ws = winOn(it, ms), today = ms === X.romeToday();
    if (!ws.length) return [pill('closed', say('Closed', 'Chiuso') + (today ? say(' today', ' oggi') : '')), ''];
    if (isHol(ms) && !knowsHol(it, ms)) return [pill('closing', say('Holiday: check first', 'Festivo: verifica')), span(ws)];
    if (today) {
      const st = it.cat === 'eat' ? X.eatState(ws.filter((s) => s.to), ms) : X.openState(ws.find((s) => s.to) || ws[0], ms);
      if (st === 'closed' && ws.some((s) => +s.from.slice(0, 2) * 60 + +s.from.slice(3, 5) > X.romeMinutes())) return [null, span(ws)];   // a later service today: just the hours
      if (st) return [X.statePill(st), span(ws)];
    }
    return [isHol(ms) ? pill('ok', say('Open, checked', 'Aperto, verificato')) : null, span(ws)];
  }
  const hoursRow = (it, ms) => { const [p, h] = stateOn(it, ms), r = el('div', { className: 'vhr' }); if (p) r.append(p); if (h) r.append(el('span', { textContent: h })); return r; };

  // ---------- Florence for food lovers (/food) ----------
  let foodF = 'all';
  function nextHoliday() { const t0 = X.romeToday(); for (let i = 0; i <= 14; i++) if (isHol(t0 + i * H)) return t0 + i * H; return null; }
  function drawFood(box) {
    const L = data, t0 = X.romeToday(), hol = nextHoliday();
    const card = (x, n) => {
      const it = byId(x.id); if (!it) return null;
      const c = el('article', { className: 'vcard' });
      c.dataset.open = (() => { const ws = winOn(it, t0); const st = ws.length && X.eatState(ws.filter((s) => s.to), t0); return st === 'open' || st === 'closing' ? '1' : '0'; })();
      c.dataset.hol = hol && winOn(it, hol).length && knowsHol(it, hol) ? '1' : '0';
      c.dataset.local = x.local ? '1' : '0'; c.dataset.cheap = x.cheap ? '1' : '0';
      const h = el('h3'); if (n) h.append(el('span', { className: 'n', textContent: n })); h.append(x.dish ? pick(x.dish) : pick(it.title)); c.append(h);
      const w = el('div', { className: 'vwhere' }); if (x.dish) w.append(link(it)); w.append(el('span', { className: 'vty', textContent: [it.type ? X.t('ty1_' + it.type) : '', x.local ? say('Locals\u2019 area', 'Zona dei fiorentini') : '', x.cheap ? say('Cheap', 'Economico') : '', it.where].filter(Boolean).join(' \u00b7 ') }));
      c.append(w, hoursRow(it, t0));
      if (x.book || it.book) c.append(el('div', { className: 'vhol q', textContent: say('Book ahead', 'Prenota') }));
      if (hol && hol !== t0) { const ws = winOn(it, hol), k = knowsHol(it, hol), d = dayStr(hol); c.append(el('div', { className: 'vhol' + (ws.length && !k ? ' q' : ''), textContent: d + ' (' + holName(hol) + '): ' + (!ws.length ? say('closed', 'chiuso') : k ? say('open, checked', 'aperto, verificato') + ' ' + span(ws) : say('not confirmed, check first', 'non confermato, verifica')) })); }
      c.append(el('p', { textContent: pick(x.text) }));
      if (!x.dish) c.querySelector('h3').replaceChildren(link(it));
      return c;
    };
    const sec = (title, id) => el('h2', { className: 'sh', id, textContent: title });
    box.append(el('div', { className: 'kick', textContent: say('Dante\u2019s guide', 'La guida di Dante') }), el('h1', { textContent: pick(L.title) }));
    const intro = el('div', { className: 'vintro' }); intro.append(el('img', { src: '/dante-face-128.png', alt: '', width: 44, height: 44 }), el('p', { textContent: pick(L.intro) })); box.append(intro);
    box.append(el('p', { className: 'vpre', textContent: say('Preview: only you can see this page for now.', 'Anteprima: per ora questa pagina la vedi solo tu.') }));
    const F = [['all', say('All', 'Tutto')], ['open', X.t('nowTag')]];
    if (hol) F.push(['hol', say('Open ', 'Aperto ') + (hol === t0 ? say('today', 'oggi') : dayStr(hol))]);
    F.push(['local', say('Away from the centre', 'Fuori dal centro')], ['cheap', say('Cheap', 'Economico')]);
    const chips = el('div', { className: 'tchips' });
    for (const [k, l] of F) { const b = el('button', { type: 'button', textContent: l, onclick: () => { foodF = foodF === k ? 'all' : k; lastKey = ''; X.render(); } }); b.setAttribute('aria-pressed', String(foodF === k)); chips.append(b); }
    box.append(chips);
    const keep = (c) => foodF === 'all' || c.dataset[foodF] === '1';
    const group = (title, id, list) => { const cards = list.filter(Boolean).filter(keep); if (!cards.length) return; box.append(sec(title, id)); for (const c of cards) box.append(c); return cards.length; };
    let shown = 0;
    shown += group(say('Eat what Florentines eat', 'Mangia come un fiorentino'), 'eat', L.dishes.map((x, i) => card(x, i + 1))) || 0;
    shown += group(say('More trattorias I like', 'Altre trattorie che mi piacciono'), 'more', (L.more || []).map((x) => card(x))) || 0;
    const nf = (L.places || []).map((pl) => card({ id: pl.id, text: pl.text, local: pl.local, cheap: pl.cheap })).filter(Boolean).filter(keep);
    if (nf.length) { box.append(sec(pick(L.placesTitle), 'new'), el('p', { className: 'vmut', textContent: pick(L.placesIntro) })); for (const c of nf) box.append(c); shown += nf.length; }
    if (foodF === 'all' || foodF === 'open' || foodF === 'hol') {
      const ms = (L.markets.ids || []).map(byId).filter(Boolean);
      if (ms.length) { box.append(sec(say('Food markets', 'Mercati alimentari'), 'markets'), el('p', { className: 'vmut', textContent: pick(L.markets.text) })); const ul = el('ul', { className: 'vls' }); for (const m of ms) { const li = el('li'); li.append(link(m), hoursRow(m, t0)); if (hol && hol !== t0) { const ws = winOn(m, hol); li.append(el('div', { className: 'vhol' + (ws.length && !knowsHol(m, hol) ? ' q' : ''), textContent: dayStr(hol) + ': ' + (!ws.length ? say('closed', 'chiuso') : knowsHol(m, hol) ? span(ws) : say('not confirmed, check first', 'non confermato, verifica')) })); } ul.append(li); } box.append(ul); shown++; }
    }
    if (foodF === 'all') {
      box.append(sec('Aperitivo', 'aperitivo')); const ua = el('ul', { className: 'vls' });
      for (const a of L.aperitivo || []) { const it = a.id && byId(a.id), li = el('li'); if (it) li.append(link(it), hoursRow(it, t0)); else li.append(mapLink(a.q || pick(a.title), pick(a.title)), el('span', { className: 'vty', textContent: ' ' + (a.area || '') })); li.append(el('p', { textContent: pick(a.text) })); ua.append(li); }
      box.append(ua);
      box.append(sec(say('Artisan workshops', 'Botteghe artigiane'), 'shops'), el('p', { className: 'vmut', textContent: pick(L.shopsIntro) }));
      const us = el('ul', { className: 'vls' });
      for (const s of L.shops || []) { const it = s.id && byId(s.id), li = el('li'); li.append(it ? link(it) : mapLink(s.q || s.title, s.title), el('span', { className: 'vty', textContent: ' ' + [pick(s.type), s.area].filter(Boolean).join(' \u00b7 ') }));
        if (it) li.append(hoursRow(it, t0)); else { const r = el('div', { className: 'vhr' }); r.append(pill('draft', say('Hours not checked yet', 'Orari da verificare')), el('span', { textContent: s.where })); li.append(r); }
        li.append(el('p', { textContent: pick(s.text) })); us.append(li); }
      box.append(us);
      const fa = (L.fashion || []).map((f) => [byId(f.id), f]).filter((x) => x[0]);
      if (fa.length) { box.append(el('h3', { className: 'vsub', textContent: say('Fashion houses with a museum', 'Le maison con un museo') })); const uf = el('ul', { className: 'vls' }); for (const [it, f] of fa) { const li = el('li'); li.append(link(it), hoursRow(it, t0), el('p', { textContent: pick(f.text) })); uf.append(li); } box.append(uf); }
      box.append(sec(say('Food festivals (sagre)', 'Sagre'), 'sagre'), el('p', { className: 'vmut', textContent: pick(L.sagre) }));
    }
    if (!shown) box.append(el('p', { className: 'tempty', textContent: say('Nothing fits this filter right now. Try another.', 'Niente con questo filtro adesso. Prova un altro.') }));
    const pl = el('p', { className: 'vnext' }); pl.append(el('a', { href: '/plan' + (X.lang === 'it' ? '?lang=it' : ''), textContent: say('Plan my free days with these \u203a', 'Organizza i giorni liberi con questi \u203a'), onclick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); X.go('/plan' + (X.lang === 'it' ? '?lang=it' : '')); } })); box.append(pl);
    document.title = pick(L.title) + ' \u00b7 DanteKnows';
  }

  // ---------- Plan my free time (/plan) ----------
  const INTS = [['food', 'Food', 'Cibo'], ['shops', 'Artisan shops', 'Botteghe'], ['markets', 'Markets', 'Mercati'], ['museums', 'Museums', 'Musei'], ['shows', 'Music and shows', 'Musica e spettacoli'], ['social', 'Meet people', 'Conoscere gente'], ['free', 'Free things', 'Gratis']];
  const WHEN = [['am', 'Mornings', 'Mattina', '08:00', '12:00'], ['pm', 'Afternoons', 'Pomeriggio', '12:00', '18:00'], ['eve', 'Evenings', 'Sera', '18:00', '24:00']];
  const SHOWS = ['music', 'theatre', 'church', 'festival', 'talks'];
  function readPlan() {
    const u = new URLSearchParams(location.search), t0 = X.romeToday(), okD = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && Number.isFinite(Date.parse(v)) ? Date.parse(v) : null;
    let from = okD(u.get('from')), to = okD(u.get('to'));
    if (from === null || from < t0) from = t0;
    if (to === null || to < from) to = from + 6 * H;
    if (to > from + 13 * H) to = from + 13 * H;   // two weeks at most
    const list = (k, all, def) => { const v = (u.get(k) || '').split(',').filter((x) => all.some((a) => a[0] === x)); return v.length ? v : def; };
    return { from, to, i: list('i', INTS, ['food', 'shops', 'markets']), w: list('w', WHEN, ['am', 'pm', 'eve']) };
  }
  function planUrl(p) { const q = new URLSearchParams(); if (X.lang === 'it') q.set('lang', 'it'); q.set('from', X.iso(p.from)); q.set('to', X.iso(p.to)); q.set('i', p.i.join(',')); q.set('w', p.w.join(',')); return '/plan?' + q.toString().replace(/%2C/g, ','); }
  const setPlan = (p) => { try { history.replaceState(history.state, '', planUrl(p)); } catch {} lastKey = ''; X.render(); };
  // A service overlaps the visitor's free time (mornings 8–12, afternoons 12–6, evenings 6–midnight).
  const fits = (s, w) => { const a = s.from || '00:00', b = s.to && s.to > a ? s.to : '24:00'; return w.some((k) => { const W = WHEN.find((x) => x[0] === k); return a < W[4] && b > W[3]; }); };
  const fitsAny = (it, ms, w) => winOn(it, ms).some((s) => fits(s, w));
  function dayCard(ms, idx, p) {
    const strict = X.iso(ms).slice(5) === '12-25', hol = holName(ms), dow = new Date(ms).getUTCDay(), md = X.iso(ms).slice(5), want = (k) => p.i.includes(k);
    const c = el('article', { className: 'vday' }), head = el('header');
    head.append(el('b', { textContent: dayStr(ms, true) })); if (hol) head.append(el('span', { className: 'vholt', textContent: hol + say(', a public holiday', ', festivo') }));
    if (ms === X.romeToday()) head.append(el('span', { className: 'vtoday', textContent: say('Today', 'Oggi') }));
    c.append(head);
    if (md === '12-31') c.append(el('p', { className: 'vwarn', textContent: say('New Year\u2019s Eve: many places close early, and dinner needs booking.', 'San Silvestro: molti locali chiudono prima e la cena va prenotata.') }));
    if (md === '12-25') c.append(el('p', { className: 'vwarn', textContent: say('Christmas Day: almost everything closes, state museums included. The places that open usually serve a set Christmas menu, so book. Trains run a holiday timetable.', 'Natale: chiude quasi tutto, musei statali compresi. Chi apre di solito fa un menù di Natale fisso, quindi prenota. I treni seguono l\u2019orario festivo.') }));
    else if (hol) c.append(el('p', { className: 'vwarn', textContent: say('Trains and buses run a holiday timetable today.', 'Oggi treni e bus seguono l\u2019orario festivo.') }));
    if (hol && md !== '12-25') c.append(el('p', { className: 'vwarn', textContent: say('Many shops and markets close on public holidays. Places marked \u201ccheck first\u201d haven\u2019t told us their holiday hours.', 'Nei festivi molti negozi e mercati chiudono. Dove c\u2019\u00e8 \u201cverifica\u201d, il posto non ci ha detto gli orari festivi.') }));
    const sect = (icon, title) => { c.append(el('h4', { textContent: icon + ' ' + title })); };
    const row = (it, extra) => { const li = el('li'); li.append(link(it)); if (extra) li.append(el('span', { className: 'vty', textContent: ' ' + extra })); li.append(hoursRow(it, ms)); return li; };
    const all = X.items || [];
    // Christmas Day: only places whose own data says they open (almost everything else is shut).
    const avail = (it) => fitsAny(it, ms, p.w) && (!strict || knowsHol(it, ms));
    if (want('food')) {
      const eat = eatPool().filter((it) => avail(it));
      const ok = (it) => !hol || knowsHol(it, ms);   // on holidays the checked ones first (on Christmas Day, only those: see avail)
      // Three different kinds a day (a sit-down meal, a quick bite, a drink or coffee), turning over day by day; on holidays the checked ones first.
      const kinds = [['trattoria', 'restaurant'], ['lampredotto', 'sandwiches', 'pizza'], ['wine', 'coffee', 'gelato']], picks = [];
      for (const k of kinds) { const pool = eat.filter((it) => k.includes(it.type)).sort((a, b) => ok(b) - ok(a) || (X.recs.n[b.id] || 0) - (X.recs.n[a.id] || 0) || pick(a.title).localeCompare(pick(b.title))); const good = pool.filter(ok); const from = good.length ? good : pool; if (from.length) picks.push(from[(idx + kinds.indexOf(k)) % from.length]); }
      sect('\ud83c\udf5d', say('Eat', 'Mangiare'));
      if (picks.length) { const ul = el('ul'); for (const it of picks) ul.append(row(it, it.type ? X.t('ty1_' + it.type) : '')); c.append(ul); } else c.append(el('p', { className: 'vmut', textContent: say('None of my picks is open in your free time today.', 'Nessuno dei miei posti \u00e8 aperto nel tuo tempo libero oggi.') }));
      // Places closed for a stretch over the holidays (a closure on this date in their data): say when they are back.
      const shut = all.filter((it) => it.cat === 'eat' && (it.schedules || []).some((s) => (s.exceptDays || []).includes(X.iso(ms))) && !winOn(it, ms).length);
      if (shut.length) { const pz = el('p', { className: 'vshut' }); pz.append(el('b', { textContent: say('Closed for the holidays: ', 'Chiusi per le feste: ') })); pz.append(shut.map((it) => { let b = ms + H; while (!winOn(it, b).length && b < ms + 30 * H) b += H; return pick(it.title) + ' (' + say('back ', 'riapre ') + dayStr(b) + ')'; }).join(', ')); c.append(pz); }
    }
    if (want('shops')) {
      sect('\u2702\ufe0f', say('Shops and workshops', 'Botteghe'));
      const shops = data.shops || [], open = shops.filter((s) => s.id && byId(s.id) && avail(byId(s.id)));
      const ul = el('ul');
      if (hol || dow === 0) { c.append(el('p', { className: 'vmut', textContent: say('Most workshops close on Sundays and holidays. Save the Oltrarno for a weekday.', 'Molte botteghe chiudono la domenica e i festivi. Tieni l\u2019Oltrarno per un giorno feriale.') })); for (const s of open) ul.append(row(byId(s.id), pick(s.type))); }
      else { const draft = shops.filter((s) => !s.id); const two = [draft[(idx * 2) % draft.length], draft[(idx * 2 + 1) % draft.length]].filter(Boolean);
        for (const s of two) { const li = el('li'); li.append(mapLink(s.q || s.title, s.title), el('span', { className: 'vty', textContent: ' ' + [pick(s.type), s.area].filter(Boolean).join(' \u00b7 ') })); const r = el('div', { className: 'vhr' }); r.append(pill('draft', say('Hours not checked yet', 'Orari da verificare'))); li.append(r); ul.append(li); }
        if (idx % 2) for (const s of open) ul.append(row(byId(s.id), pick(s.type))); }
      if (ul.firstChild) c.append(ul);
    }
    if (want('markets')) {
      const ids = new Set((data.markets && data.markets.ids) || []);
      const mk = all.filter((it) => (it.kind === 'market' || it.kind === 'christmas') && winOn(it, ms).length && avail(it));
      // Food markets first, then the city's other daily markets only when they are special (not the everyday neighbourhood ones).
      const food = mk.filter((it) => ids.has(it.id) || /^farmers-/.test(it.id)), other = mk.filter((it) => !food.includes(it) && !(it.schedules || []).every((s) => Array.isArray(s.days) && !s.nth && !s.dates && !s.range) && it.id !== 'san-lorenzo-stalls');
      sect('\ud83e\uddfa', say('Markets', 'Mercati'));
      const list = food.slice(0, 2).concat(other.slice(0, 2));
      if (list.length) { const ul = el('ul'); for (const it of list) ul.append(row(it)); c.append(ul); } else c.append(el('p', { className: 'vmut', textContent: say('No food market in your free time today.', 'Oggi niente mercato nel tuo tempo libero.') }));
    }
    if (want('museums') || want('free')) {
      const mus = all.filter((it) => it.cat === 'museum' && avail(it));
      const free = mus.filter((it) => Array.isArray(it.freeDays) && it.freeDays.some((f) => X.schedMatches(f, ms)));
      const top = new Set(((X.CITY.top && X.CITY.top.ids) || []).filter(Boolean));
      const list = want('free') && free.length ? free.slice(0, 3) : want('museums') ? mus.filter((it) => top.has(it.id)).slice(idx % 3, idx % 3 + 2) : [];
      if (list.length) { sect('\ud83c\udfdb\ufe0f', want('free') && free.length ? say('Free museums today', 'Musei gratis oggi') : say('Museums', 'Musei')); const ul = el('ul'); for (const it of list) ul.append(row(it)); c.append(ul); }
    }
    if (want('shows') || want('free')) {
      const ev = (X.feedItems || []).filter((e) => SHOWS.includes(e.cat) && (e.schedules || []).some((s) => s.from && (Array.isArray(s.dates) ? s.dates.includes(X.iso(ms)) : false) && fits(s, p.w)) && (!want('free') || want('shows') || e.price === 0));
      ev.sort((a, b) => (a.schedules[0].from || '').localeCompare(b.schedules[0].from || ''));
      if (ev.length) { sect('\ud83c\udfb6', say('On today', 'In programma')); const ul = el('ul'); for (const e of ev.slice(0, 3)) { const li = el('li'); li.append(link(e)); const r = el('div', { className: 'vhr' }); r.append(el('span', { textContent: [X.hhmm(e.schedules[0].from), String(e.where || '').split(',')[0]].filter(Boolean).join(' \u00b7 ') })); li.append(r); ul.append(li); } c.append(ul); }
    }
    if (want('social')) {
      // Things where you end up talking to people: quiz nights, language exchanges, sip-and-paint, aperitivo spots.
      const SOC = /trivia|quiz|language|lingue|exchange|tandem|sip and paint|karaoke|open mic|meetup|aperitivo|jam/i;
      const ev = (X.feedItems || []).filter((e) => (e.kind === 'bar' || SOC.test(pick(e.title))) && (e.schedules || []).some((s) => Array.isArray(s.dates) && s.dates.includes(X.iso(ms)) && fits(s, p.w)));
      sect('\ud83e\udd42', say('Meet people', 'Conoscere gente'));
      const ul = el('ul');
      for (const e of ev.slice(0, 2)) { const li = el('li'); li.append(link(e)); const r = el('div', { className: 'vhr' }); r.append(el('span', { textContent: [X.hhmm(e.schedules[0].from), String(e.where || '').split(',')[0]].filter(Boolean).join(' \u00b7 ') })); li.append(r); ul.append(li); }
      if (p.w.includes('eve')) for (const s of data.social || []) { const it = s.id && byId(s.id); if (it) { if (winOn(it, ms).length && (!strict || knowsHol(it, ms))) ul.append(row(it, say('aperitivo', 'aperitivo'))); } else if (!hol || md === '12-26') { const li = el('li'); li.append(mapLink(s.q, pick(s.title)), el('div', { className: 'vmut', textContent: pick(s.text) })); ul.append(li); } }
      if (ul.firstChild) c.append(ul); else c.append(el('p', { className: 'vmut', textContent: say('Nothing social listed for today. Try an aperitivo in the Oltrarno around 7pm.', 'Oggi niente in elenco. Prova un aperitivo in Oltrarno verso le 19.') }));
    }
    if (p.w.includes('pm') || p.w.includes('eve')) {
      // Sunset (worked out for Florence, no lookup) and a place to watch it from, turning over day by day.
      const ss = sunset(ms), spots = (data.spots || []).filter((x) => !x.id || (byId(x.id) && winOn(byId(x.id), ms).some((w) => w.to && hm(w.to) - 45 >= ss)));
      if (ss && spots.length) { const sp = spots[idx % spots.length], it = sp.id && byId(sp.id), pz = el('p', { className: 'vsun' }); pz.append('\ud83c\udf05 ' + say('Sunset ', 'Tramonto alle ') + X.hhmm(mmToHM(ss)) + ' \u00b7 '); pz.append(it ? link(it, pick(sp)) : mapLink(sp.q, pick(sp))); pz.append(say(' (get there 20 minutes early)', ' (arriva 20 minuti prima)')); c.append(pz); }
    }
    return c;
  }
  const hm = (v) => +v.slice(0, 2) * 60 + +v.slice(3, 5);
  const mmToHM = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(Math.round(m % 60)).padStart(2, '0');
  // Sunset in Florence (43.77 N, 11.26 E) in minutes after local midnight, Italian summer time included (NOAA approximation, within a minute or two).
  function sunset(ms) {
    const lat = 43.7696, lng = 11.2558, rad = Math.PI / 180, d = new Date(ms), y = d.getUTCFullYear();
    const n = Math.round((ms - Date.UTC(y, 0, 1)) / H) + 1, g = 2 * Math.PI / 365 * (n - 1);
    const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
    const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
    const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(dec)) - Math.tan(lat * rad) * Math.tan(dec)) / rad;
    const utc = 720 - 4 * (lng - ha) - eq;   // minutes after midnight UTC
    const off = (() => { try { const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', hourCycle: 'h23', hour: '2-digit' }).formatToParts(new Date(ms + 12 * 3600e3))) p[x.type] = x.value; return (+p.hour - 12) * 60; } catch { return 60; } })();
    return Number.isFinite(utc) ? utc + off : null;
  }
  function drawPlan(box) {
    const p = readPlan(), n = Math.round((p.to - p.from) / H) + 1;
    try { if (location.search !== planUrl(p).slice(5)) history.replaceState(history.state, '', planUrl(p)); } catch {}
    box.append(el('div', { className: 'kick', textContent: say('Plan my free time', 'Organizza il tempo libero') }), el('h1', { textContent: say('Your days in Florence', 'I tuoi giorni a Firenze') }));
    const intro = el('div', { className: 'vintro' }); intro.append(el('img', { src: '/dante-face-128.png', alt: '', width: 44, height: 44 }), el('p', { textContent: say('Tell me your dates and what you love. I\u2019ll fit the places that are actually open into each day, public holidays included.', 'Dimmi le date e cosa ti piace. Metto in ogni giornata i posti davvero aperti, festivi compresi.') })); box.append(intro);
    box.append(el('p', { className: 'vpre', textContent: say('Preview: only you can see this page for now.', 'Anteprima: per ora questa pagina la vedi solo tu.') }));
    const grid = el('div', { className: 'vgrid' }), form = el('div', { className: 'vform' }), res = el('div', { className: 'vres' });
    const lab = (t) => el('label', { className: 'vlab', textContent: t });
    const dt = el('div', { className: 'vdt' }), t0 = X.romeToday();
    const din = (v, min, on) => { const i = el('input', { type: 'date', value: X.iso(v), min: X.iso(min), max: X.iso(t0 + 365 * H) }); i.addEventListener('change', () => { const ms = Date.parse(i.value); if (Number.isFinite(ms)) on(ms); }); return i; };
    dt.append(din(p.from, t0, (ms) => { const len = p.to - p.from; p.from = ms; p.to = ms + len; setPlan(p); }), el('span', { textContent: '\u2192' }), din(p.to, p.from, (ms) => { p.to = ms; setPlan(p); }));
    form.append(lab(say('Your dates', 'Le tue date')), dt, el('small', { className: 'vmut', textContent: say('Up to two weeks.', 'Fino a due settimane.') }));
    const chips = (all, cur, onT) => { const r = el('div', { className: 'tchips vwrap' }); for (const a of all) { const on = cur.includes(a[0]), b = el('button', { type: 'button', textContent: (on ? '\u2713 ' : '') + a[X.lang === 'it' ? 2 : 1], onclick: () => onT(a[0]) }); b.setAttribute('aria-pressed', String(on)); r.append(b); } return r; };
    const tog = (arr, k) => arr.includes(k) ? (arr.length > 1 ? arr.filter((x) => x !== k) : arr) : arr.concat(k);
    form.append(lab(say('I love', 'Mi piace')), chips(INTS, p.i, (k) => { p.i = tog(p.i, k); setPlan(p); }));
    form.append(lab(say('My free time', 'Il mio tempo libero')), chips(WHEN, p.w, (k) => { p.w = tog(p.w, k); setPlan(p); }));
    grid.append(form, res); box.append(grid);
    const hols = []; for (let ms = p.from; ms <= p.to; ms += H) if (isHol(ms)) hols.push(dayStr(ms));
    const nye = (() => { for (let ms = p.from; ms <= p.to; ms += H) if (X.iso(ms).slice(5) === '12-31') return true; return false; })();
    res.append(el('p', { className: 'vsum', textContent: [say(n + (n === 1 ? ' day' : ' days'), n + (n === 1 ? ' giorno' : ' giorni')), hols.length ? say(hols.length + (hols.length === 1 ? ' public holiday' : ' public holidays'), hols.length + (hols.length === 1 ? ' festivo' : ' festivi')) + ' (' + hols.join(', ') + ')' : '', nye ? say('31 Dec: many places close early', '31 dic: molti chiudono prima') : ''].filter(Boolean).join(' \u00b7 ') }));
    const acts = el('div', { className: 'vacts' }), cp = el('button', { type: 'button', className: 'vbtn', textContent: say('Copy link to these days', 'Copia il link a questi giorni') });
    cp.onclick = () => { const u = location.origin + planUrl(p); (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(() => { cp.textContent = say('Link copied', 'Link copiato'); }).catch(() => { prompt('', u); }); };
    acts.append(cp); res.append(acts);
    const days = el('div', { className: 'vdays' }); for (let ms = p.from, i = 0; ms <= p.to; ms += H, i++) days.append(dayCard(ms, i, p)); res.append(days);
    res.append(el('p', { className: 'vmut', textContent: say('Hours come from each place\u2019s own website. They can still change, especially on holidays.', 'Gli orari vengono dal sito di ogni posto. Possono comunque cambiare, soprattutto nei festivi.') }));
    const fl = el('p', { className: 'vnext' }); fl.append(el('a', { href: '/food' + (X.lang === 'it' ? '?lang=it' : ''), textContent: say('Florence for food lovers \u203a', 'Firenze per chi ama mangiare \u203a'), onclick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); X.go('/food' + (X.lang === 'it' ? '?lang=it' : '')); } })); res.append(fl);
    document.title = say('Plan my free time in Florence', 'Organizza il tempo libero a Firenze') + ' \u00b7 DanteKnows';
  }

  // Redrawn by the page (on load, language change and once a minute). The food page redraws each minute for the live pills;
  // the plan only when its address, language or the data change, so a date picker that is open isn't closed under the visitor.
  window.DKV = {
    draw(page, api) {
      X = api; const box = document.getElementById('themep');
      if (!data) {
        if (!loading) { loading = true; fetch('/api/' + X.CITY.id + '/food').then((r) => r.ok ? r.json() : Promise.reject(r.status)).then((j) => { data = j; lastKey = ''; X.render(); }).catch(() => { box.textContent = ''; box.append(el('div', { className: 'empty', textContent: X.t('err') })); }); }
        if (!box.firstChild) box.append(X.skelList(4));
        return;
      }
      if (!X.items) { box.textContent = ''; box.append(X.skelList(4)); lastKey = ''; return; }
      const key = page + '|' + X.lang + '|' + location.search + '|' + (X.feedItems || []).length + '|' + Object.keys(X.recs.n || {}).length + (page === 'food' ? '|' + Math.floor(Date.now() / 60000) : '|' + X.romeToday());
      if (key === lastKey) return; lastKey = key;
      box.textContent = '';
      box.append(el('a', { className: 'back', href: X.CITY.base, textContent: '\u2039 ' + X.t('back'), onclick: (e) => { e.preventDefault(); X.goBack(X.CITY.base); } }));
      const inner = el('div', { className: 'vh v' + page }); box.append(inner);
      if (page === 'food') drawFood(inner); else drawPlan(inner);
    },
  };
})();
