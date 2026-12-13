// Light / dark theme for the customer pages. Mode is "auto" (dark), "light" or "dark", kept on this phone.
(function () {
  var mode = 'auto';
  try { mode = localStorage.getItem('svTheme') || 'auto'; } catch (e) {}
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function apply() {
    var dark = true;   // The site is dark only now (near-black #121212 background); the light theme is kept in the CSS but not used
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var tc = document.querySelector('meta[name=theme-color]');
    if (tc) tc.setAttribute('content', dark ? '#121212' : '#f3f4f3');
  }
  apply();
  if (mq) { if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply); }
  window.svTheme = {
    get: function () { return mode; },
    set: function (v) { mode = v === 'dark' || v === 'light' ? v : 'auto'; try { localStorage.setItem('svTheme', mode); } catch (e) {} apply(); }
  };
})();
