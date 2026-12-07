// Light / dark theme for the customer pages. Mode is "auto" (follows the phone), "light" or "dark", kept on this phone.
(function () {
  var mode = 'auto';
  try { mode = localStorage.getItem('svTheme') || 'auto'; } catch (e) {}
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function apply() {
    var dark = mode === 'dark' || (mode === 'auto' && mq && mq.matches);
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    var tc = document.querySelector('meta[name=theme-color]');
    if (tc) tc.setAttribute('content', dark ? '#13110f' : '#dbeee8');
  }
  apply();
  if (mq) { if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply); }
  window.svTheme = {
    get: function () { return mode; },
    set: function (v) { mode = v === 'dark' || v === 'light' ? v : 'auto'; try { localStorage.setItem('svTheme', mode); } catch (e) {} apply(); }
  };
})();
