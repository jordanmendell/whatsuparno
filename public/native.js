// Two jobs, both small:
// 1. In a browser: register the service worker, so the site can be installed on a home screen and still opens offline.
// 2. Inside the DanteKnows iPhone app (Capacitor, see app/): links to other sites open in an in-app Safari sheet,
//    "Add to calendar" goes through Safari's calendar sheet, and listings get a native Share button.
(function () {
  const cap = window.Capacitor, on = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  const P = (on && cap.Plugins) || {};
  window.DKNative = {
    on,
    share(title, url) {
      if (P.Share) return P.Share.share({ title, text: title, url, dialogTitle: title }).catch(() => {});
      if (navigator.share) return navigator.share({ title, url }).catch(() => {});
    },
    addToCalendar(ics, name) {
      const b64 = btoa(unescape(encodeURIComponent(ics))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const url = location.origin + '/api/ics?n=' + encodeURIComponent(name || 'event') + '&d=' + b64;
      if (P.Browser) return P.Browser.open({ url, presentationStyle: 'popover' });
      location.href = url;
    },
  };
  if (on) {
    document.documentElement.classList.add('in-app');
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (!a || !P.Browser) return;
      const u = new URL(a.href, location.href);
      if (u.origin === location.origin || !/^https?:$/.test(u.protocol)) return;
      e.preventDefault();
      // Maps links go to the Maps app; everything else opens in a Safari sheet on top of the app.
      if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname.startsWith('/maps')) { window.open(u.href, '_system'); return; }
      P.Browser.open({ url: u.href, toolbarColor: '#121212' });
    }, true);
    if (P.SplashScreen) setTimeout(() => P.SplashScreen.hide().catch(() => {}), 150);
  } else if ('serviceWorker' in navigator && location.protocol === 'https:') {
    addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
})();
