// Site navigation shared by the public pages (events, photos, press, Beers & Brains, Who's going, Florence).
// It replaces each page's small logo strip: the page's own EN/IT buttons are moved into the new header, so the
// page keeps controlling its language. Colours come from the page's own CSS variables (light and dark).
(function () {
  if (window.__svnav) return; window.__svnav = true;
  var old = document.querySelector('.top');
  // The ordering page has its own header (logo, table name, profile, language), so there the nav is a slim bar above it:
  // just the menu button (or the links on a wide screen), and the language switch inside the menu presses the page's own buttons.
  var brandHdr = !old && document.querySelector('header .brand');   // the ordering page: its logo, table name, profile and language move into this bar
  var menuPg = !!brandHdr;
  var full = !old && !menuPg && !!document.body && document.body.getAttribute('data-nav') === 'full';   // a page with no header of its own that wants the same bar as the others (logo, name, line under it)
  var compact = !old && !menuPg && !full;
  var ownLang = (compact || full) && !document.querySelector('.lang button[data-lang]');   // a page with no language switch of its own (Pal's gallery): the menu keeps the language itself
  var K = ''; try { K = new URLSearchParams(location.search).get('k') || sessionStorage.getItem('svk') || ''; if (K) sessionStorage.setItem('svk', K); } catch (e) {}
  var lang = function () { var l = document.documentElement.lang; if (ownLang) { try { l = localStorage.getItem('lang') || l; } catch (e) {} } return l === 'it' ? 'it' : 'en'; };
  var T = {
    en: { order: 'Order drinks', orderSub: 'Scan the QR code at the bar', going: 'Who’s going tonight', events: 'Events', photos: 'Photos', bb: 'Beers & Brains', pal: 'Pal Étte’s gallery', flo: 'Florence: markets & events', press: 'Press', find: 'Find us', tonight: 'Tonight', explore: 'Explore', about: 'About', open: 'Open Wed–Sat · 6pm–1am', menu: 'Menu', you: 'You', profile: 'Your profile', tab: 'Show my tab', close: 'Close menu', orderS: 'Order', goingS: 'Who’s going', floS: 'Florence' },
    it: { order: 'Ordina da bere', orderSub: 'Inquadra il QR code al bar', going: 'Chi viene stasera', events: 'Eventi', photos: 'Foto', bb: 'Beers & Brains', pal: 'Galleria di Pal Étte', flo: 'Firenze: mercati ed eventi', press: 'Stampa', find: 'Dove siamo', tonight: 'Stasera', explore: 'Scopri', about: 'Info', open: 'Aperti mer–sab · 18–1', menu: 'Menu', you: 'Tu', profile: 'Il tuo profilo', tab: 'Mostra il conto', close: 'Chiudi il menu', orderS: 'Ordina', goingS: 'Chi viene', floS: 'Firenze' }
  };
  var t = function (k) { return T[lang()][k]; };
  var MAPS = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Surf Ventura, Via Ser Ventura Monachi, 21, 50125 Firenze FI');
  var home = '/' + (K ? '?k=' + encodeURIComponent(K) : '');
  var path = location.pathname.replace(/\/+$/, '') || '/';
  var GROUPS = [
    { g: 'tonight', items: [
      { k: 'order', ic: '🍸', href: home, match: ['/'], sub: !K },
      { k: 'going', ic: '🙋', href: '/whos-going', match: ['/whos-going'] },
      { k: 'events', ic: '📅', href: '/events', match: ['/events'] }] },
    { g: 'explore', items: [
      { k: 'photos', ic: '📷', href: '/photos', match: ['/photos'] },
      { k: 'bb', ic: '🧠', href: '/beers-brains', match: ['/beers-brains', '/beers-brains/events'] },
      { k: 'pal', ic: '🎨', href: '/gallery', match: ['/gallery'] },
      { k: 'flo', ic: '🗺️', href: '/florence', match: ['/florence'] }] },
    { g: 'about', items: [
      { k: 'press', ic: '📰', href: '/press', match: ['/press'] },
      { k: 'find', ic: '📍', href: MAPS, match: [], ext: true, sub: 'Via Ser Ventura Monachi 21' }] }
  ];
  var el = function (tag, attrs) { var n = document.createElement(tag); for (var a in attrs || {}) { if (attrs[a] === null) continue; if (a === 'text') n.textContent = attrs[a]; else if (a === 'class') n.className = attrs[a]; else n.setAttribute(a, attrs[a]); } for (var i = 2; i < arguments.length; i++) if (arguments[i]) n.append(arguments[i]); return n; };

  var css = el('style', { text: [
    '.svnav{position:sticky;top:0;z-index:50;display:flex;align-items:center;gap:12px;padding:10px 14px;background:color-mix(in srgb,var(--bg,#13110f) 92%,transparent);backdrop-filter:blur(8px);border-bottom:1px solid var(--line,#2d2924);font-family:var(--body,system-ui,sans-serif);color:var(--text,#f1ece4)}',
    '.svnav *{box-sizing:border-box}',
    '.svnav .nlogo{display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none;flex:none}',
    '.svnav .nlogo img{width:42px;height:42px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 2px rgba(217,164,90,.35)}',
    '.svnav .nword{font-family:var(--display,Georgia,serif);font-size:20px;color:var(--accent-strong,var(--accent,#d9a45a));white-space:nowrap}',
    '.svnav .nsp{flex:1}',
    '.svnav .nlinks{display:none;align-items:center;gap:20px;margin-left:12px}',
    '.svnav .nlinks a,.svnav .nlinks button{color:inherit;text-decoration:none;font:inherit;font-size:16px;background:none;border:0;padding:6px 0;cursor:pointer;border-bottom:2px solid transparent}',
    '.svnav .nlinks .on{color:var(--accent-strong,var(--accent,#d9a45a));border-bottom-color:var(--accent-strong,var(--accent,#d9a45a))}',
    '.svnav .ndrop{position:relative}',
    '.svnav .nmenu2{position:absolute;top:36px;left:-14px;background:var(--panel,#1c1916);border:1px solid var(--line,#2d2924);border-radius:14px;padding:8px;min-width:240px;box-shadow:0 10px 30px rgba(0,0,0,.35)}',
    '.svnav .nmenu2 a{display:block;padding:10px 12px;border-radius:8px;border:0;font-size:15px}.svnav .nmenu2 a:hover,.svnav .nmenu2 a.on{background:rgba(217,164,90,.14)}',
    '.svnav .nburger{width:44px;height:44px;border-radius:12px;border:1px solid var(--line,#2d2924);background:var(--panel,#1c1916);color:inherit;display:grid;place-content:center;gap:5px;cursor:pointer;padding:0}',
    '.svnav .nburger i{display:block;width:20px;height:2px;background:currentColor;border-radius:2px}',
    '.svnav .nlangbox .lang{display:flex;gap:4px}',
    '.svov{position:fixed;inset:0;z-index:60;background:var(--bg,#13110f);color:var(--text,#f1ece4);font-family:var(--body,system-ui,sans-serif);display:flex;flex-direction:column;overflow-y:auto}',
    '.svov[hidden]{display:none}',
    '.svov .ntop{display:flex;align-items:center;gap:12px;padding:10px 14px}',
    '.svov .nx{width:44px;height:44px;border-radius:12px;border:1px solid var(--line,#2d2924);background:var(--panel,#1c1916);color:inherit;font-size:26px;line-height:1;cursor:pointer;padding:0}',
    '.svov .nsec{padding:4px 18px 0;flex:1}',
    '.svov h4{margin:14px 0 4px;font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted,#a29a8c);font-weight:600}',
    '.svov .nit{display:flex;align-items:center;gap:14px;padding:13px 0;border-bottom:1px solid var(--line,#2d2924);font-size:19px;color:inherit;text-decoration:none;min-height:56px}',
    '.svov .nit small{display:block;color:var(--muted,#a29a8c);font-size:13px}',
    '.svov .nic{width:34px;height:34px;border-radius:10px;background:var(--panel,#1c1916);display:grid;place-content:center;font-size:17px;flex:none}',
    '.svov .nit.on{color:var(--accent-strong,var(--accent,#d9a45a))}.svov .nit.on .nic{background:rgba(217,164,90,.16)}',
    '.svov .nfoot{padding:16px 18px calc(16px + env(safe-area-inset-bottom));display:flex;justify-content:space-between;align-items:center;gap:10px;color:var(--muted,#a29a8c);font-size:14px}',
    '.svov .lang{display:flex;gap:4px}',
    '.svnav.compact{position:relative;background:linear-gradient(rgba(0,0,0,.65),rgba(0,0,0,0));backdrop-filter:none;border-bottom:0;padding:8px 14px 10px;max-width:640px;margin:0 auto -10px;z-index:6;color:#f1ece4}',
    '.svnav.compact .nlinks a,.svnav.compact .nlinks button{text-shadow:0 1px 4px rgba(0,0,0,.8)}',
    '.svnav.compact .nlinks .on{color:#e6b872;border-bottom-color:#e6b872}',
    '.svnav.compact .nlogo,.svnav.compact .nlangbox{display:none}',
    '.svnav.compact .nlinks{margin-left:0}',
    'html[data-theme=dark] .svnav:not(.menupg):not(.compact){position:relative;backdrop-filter:none;border-bottom:0;padding-bottom:34px;background:linear-gradient(180deg,rgba(19,17,15,.35),rgba(19,17,15,.6) 55%,var(--bg,#13110f) 100%),#1c1916 url(/bar-photo.jpg) center 35%/cover no-repeat}',
    'html[data-theme=dark] .svnav:not(.menupg):not(.compact) .nword{color:#fff;text-shadow:0 1px 8px rgba(0,0,0,.7)}',
    '.svnav.menupg{position:relative;background:none;backdrop-filter:none;border-bottom:0;z-index:6;padding:12px 14px 8px;gap:10px}',
    '.svnav.menupg .nlogo{min-width:0}.svnav.menupg .nword{overflow:hidden;text-overflow:ellipsis;font-size:19px}',
    'html[data-theme=dark] .svnav.menupg .nword,html[data-theme=dark] .svnav.menupg .orderingas .who{color:#fff;text-shadow:0 1px 8px rgba(0,0,0,.7)}',
    '.svnav .orderingas{flex:0 1 auto;min-width:0;max-width:110px;margin:0;display:grid}.svnav .orderingas:empty{display:none}',
    '.svnav .orderingas .who{background:none;border:0;padding:8px 0;min-height:44px;cursor:pointer;font:600 10px var(--body,system-ui);letter-spacing:.22em;text-transform:uppercase;color:var(--accent-strong,#8a5a14);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.svnav .profbtn{align-self:center}',
    'body.onprof .svnav,body.onfeed .svnav{display:none}',
    '@media (min-width:860px){.svnav .orderingas{max-width:160px}}',
    '@media (min-width:860px){.svnav.compact{padding:10px 16px 0}.svnav.compact .nlinks{margin-left:0}.svnav.compact .nsp{flex:1}}',
    '@media (min-width:860px){.svnav{padding:12px 28px;gap:16px}.svnav .nlinks{display:flex}.svnav .nburger{display:none}.svnav .nsp{flex:1}.svnav .nlangbox{flex:none}}',
    '@media (max-width:859px){.svnav .nlangbox{display:none}}'
  ].join('\n') });
  document.head.append(css);

  var isOn = function (it) { return it.match.indexOf(path) >= 0; };
  var bar = el('div', { class: 'svnav' + (compact ? ' compact' : '') + (menuPg ? ' menupg' : ''), role: compact ? 'navigation' : 'banner', 'aria-label': compact ? 'Site' : null });
  var logoImg = el('img', { src: '/logo-porthole.png', alt: '' });
  var logo = el('a', { class: 'nlogo', href: home, 'aria-label': 'Surf Ventura' }, logoImg, el('span', { class: 'nword', text: 'Surf Ventura' }));
  var links = el('nav', { class: 'nlinks', 'aria-label': 'Main' });
  var langBox = el('div', { class: 'nlangbox' });
  var burger = el('button', { type: 'button', class: 'nburger', 'aria-expanded': 'false', 'aria-controls': 'svov' }, el('i'), el('i'), el('i'));
  bar.append(logo, links, el('span', { class: 'nsp' }), langBox, burger);

  var ov = el('div', { class: 'svov', id: 'svov', role: 'dialog', 'aria-modal': 'true', hidden: '' });
  var ovTop = el('div', { class: 'ntop' }), ovBody = el('div', { class: 'nsec' }), ovFoot = el('div', { class: 'nfoot' });
  var xBtn = el('button', { type: 'button', class: 'nx', text: '×' });
  ovTop.append(el('a', { class: 'nlogo', href: home, 'aria-label': 'Surf Ventura', style: 'text-decoration:none;color:inherit;display:flex;align-items:center;gap:12px' }, el('img', { src: '/logo-porthole.png', alt: '', style: 'width:42px;height:42px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 2px rgba(217,164,90,.35)' }), el('span', { class: 'nword', text: 'Surf Ventura', style: 'font-family:var(--display,Georgia,serif);font-size:20px;color:var(--accent-strong,var(--accent,#d9a45a))' })), el('span', { class: 'nsp', style: 'flex:1' }), xBtn);
  var openLabel = el('span'), ovLang = el('div'), ovYou = el('div');
  ovFoot.append(openLabel, ovLang);
  ov.append(ovTop, ovBody, ovFoot);

  var langEl = old ? old.querySelector('.lang') : (menuPg ? brandHdr.querySelector('.lang') : null);   // the page's own language buttons: moved, never copied, so the page keeps working
  function proxyLang() {   // compact mode: EN/IT buttons in the menu that press the page's own language buttons
    ovLang.textContent = ''; ovLang.className = 'lang';
    ['en', 'it'].forEach(function (l) {
      var b = el('button', { type: 'button', text: l.toUpperCase(), 'aria-pressed': String(lang() === l), style: 'border:1px solid var(--line,#2d2924);background:' + (lang() === l ? 'var(--text,#f1ece4)' : 'var(--panel,#1c1916)') + ';color:' + (lang() === l ? 'var(--bg,#13110f)' : 'var(--text,#f1ece4)') + ';border-radius:99px;padding:6px 12px;font:inherit;font-size:14px;cursor:pointer' });
      b.onclick = function () { if (ownLang) { try { localStorage.setItem('lang', l); } catch (e) {} build(); proxyLang(); return; } var pb = document.querySelector('.lang button[data-lang="' + l + '"]'); if (pb) pb.click(); };
      ovLang.append(b);
    });
  }
  function placeLang() { if (compact || full) { proxyLang(); return; } if (!langEl) return; var wide = window.matchMedia('(min-width:860px)').matches; (wide ? langBox : ovLang).append(langEl); }

  function youSection() {   // ordering page only: the guest's own things, reached from the page's own buttons
    ovYou.textContent = '';
    if (!menuPg) return;
    var pb = document.getElementById('profBtn'), st = document.getElementById('showTab');
    var rows = [['👤', 'profile', function () { if (pb) pb.click(); }]];
    if (st && !st.hidden) rows.push(['🧾', 'tab', function () { st.click(); }]);
    ovYou.append(el('h4', { text: t('you') }));
    rows.forEach(function (r) {
      var a = el('button', { type: 'button', class: 'nit', style: 'width:100%;background:none;border:0;border-bottom:1px solid var(--line,#2d2924);text-align:left;font-family:inherit;cursor:pointer' }, el('span', { class: 'nic', 'aria-hidden': 'true', text: r[0] }), el('span', { text: t(r[1]) }));
      a.onclick = function () { closeMenu(); r[2](); };
      ovYou.append(a);
    });
  }
  function build() {
    links.textContent = ''; ovBody.textContent = ''; ovBody.append(ovYou); youSection();
    var flat = [];
    GROUPS.forEach(function (grp) { grp.items.forEach(function (it) { flat.push(it); }); });
    // desktop bar: Order, Who's going, Events, Explore (drop-down), Press
    var byK = {}; flat.forEach(function (it) { byK[it.k] = it; });
    [['order', 'orderS'], ['going', 'goingS'], ['events', 'events']].forEach(function (p) { var it = byK[p[0]]; links.append(el('a', { href: it.href, class: isOn(it) ? 'on' : '', text: t(p[1]) })); });
    var drop = el('div', { class: 'ndrop' }), dbtn = el('button', { type: 'button', 'aria-expanded': 'false', text: t('explore') + ' ▾' }), menu2 = el('div', { class: 'nmenu2', hidden: '' });
    var exploreOn = false;
    ['photos', 'bb', 'pal', 'flo'].forEach(function (k) { var it = byK[k]; if (isOn(it)) exploreOn = true; menu2.append(el('a', { href: it.href, class: isOn(it) ? 'on' : '', text: k === 'flo' ? t('floS') : t(k) })); });
    if (exploreOn) dbtn.className = 'on';
    dbtn.onclick = function (e) { e.stopPropagation(); var o = menu2.hidden; menu2.hidden = !o; dbtn.setAttribute('aria-expanded', String(o)); };
    drop.append(dbtn, menu2); links.append(drop);
    var pr = byK.press; links.append(el('a', { href: pr.href, class: isOn(pr) ? 'on' : '', text: t('press') }));
    // phone menu
    GROUPS.forEach(function (grp) {
      ovBody.append(el('h4', { text: t(grp.g) }));
      grp.items.forEach(function (it) {
        var a = el('a', { class: 'nit' + (isOn(it) ? ' on' : ''), href: it.href }, el('span', { class: 'nic', 'aria-hidden': 'true', text: it.ic }), el('span', null, document.createTextNode(t(it.k)), (it.sub ? el('small', { text: it.k === 'order' ? t('orderSub') : it.sub }) : null)));
        if (it.ext) { a.target = '_blank'; a.rel = 'noopener'; }
        if (isOn(it)) a.setAttribute('aria-current', 'page');
        ovBody.append(a);
      });
    });
    openLabel.textContent = t('open'); burger.setAttribute('aria-label', t('menu')); xBtn.setAttribute('aria-label', t('close')); ov.setAttribute('aria-label', t('menu'));
  }

  var lastFocus = null;
  function openMenu() { youSection(); lastFocus = document.activeElement; ov.hidden = false; burger.setAttribute('aria-expanded', 'true'); document.body.style.overflow = 'hidden'; xBtn.focus(); }
  function closeMenu() { if (ov.hidden) return; ov.hidden = true; burger.setAttribute('aria-expanded', 'false'); document.body.style.overflow = ''; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  function track(e) { try { var body = JSON.stringify({ e: e }); if (!(navigator.sendBeacon && navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' })))) fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true }).catch(function () {}); } catch (x) {} }
  var NAVEV = { '/': 'nav_order', '/whos-going': 'nav_going', '/events': 'nav_events', '/photos': 'nav_photos', '/beers-brains': 'nav_bb', '/gallery': 'nav_gallery', '/florence': 'nav_florence', '/press': 'nav_press' };
  function trackLink(e) { var a = e.target.closest && e.target.closest('a[href]'); if (!a || !(bar.contains(a) || ov.contains(a))) return; var u; try { u = new URL(a.href, location.href); } catch (x) { return; } var ev = u.origin !== location.origin ? 'nav_find' : NAVEV[u.pathname.replace(/\/+$/, '') || '/']; if (ev) track(ev); }
  document.addEventListener('click', trackLink, true);
  burger.onclick = function () { track('nav_menu'); openMenu(); }; xBtn.onclick = closeMenu;
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') { closeMenu(); var m = links.querySelector('.nmenu2'); if (m) { m.hidden = true; } } });
  document.addEventListener('click', function (e) { var m = links.querySelector('.nmenu2'); if (m && !m.hidden && !m.contains(e.target)) m.hidden = true; });

  if (menuPg) {
    var hdrEl = brandHdr.closest('header'), tl = document.getElementById('tableLine'), pbn = document.getElementById('profBtn');
    if (tl) bar.insertBefore(tl, langBox); if (pbn) bar.insertBefore(pbn, langBox);
    hdrEl.parentNode.insertBefore(bar, hdrEl);
    hdrEl.style.cssText += ';position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);padding:0;margin:0';   // the page's h1 stays for screen readers
  }
  else if (old) { old.style.display = 'none'; old.setAttribute('aria-hidden', 'true'); old.parentNode.insertBefore(bar, old); }
  else { var hdr = document.querySelector('header') || document.body.firstChild; hdr.parentNode.insertBefore(bar, hdr); }
  document.body.append(ov);
  build(); placeLang();
  window.matchMedia('(min-width:860px)').addEventListener('change', function () { placeLang(); closeMenu(); });
  new MutationObserver(function () { build(); if (compact || full) proxyLang(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
})();
