/* beta1: classic (non-module) boot guard. If the app modules can't load (old browser, flaky network, blocked CDN) the
 * setup screen would otherwise look fine while every button silently does nothing. Shows a plain, calm banner instead.
 * Never writes to the console (QA counts console errors); records page errors on window.__lsErrors for support. */
(function () {
  var errs = window.__lsErrors = [];
  function banner(msg) {
    var el = document.getElementById('boot-banner');
    if (!el) { el = document.createElement('div'); el.id = 'boot-banner'; el.setAttribute('role', 'alert'); (document.body || document.documentElement).appendChild(el); }
    el.textContent = msg; el.hidden = false;
  }
  window.__lsBootBanner = banner;
  var probe = document.createElement('script');
  if (!('noModule' in probe)) { banner('This browser is too old for Light Show. Please open it in a recent Chrome or Safari.'); return; }
  window.addEventListener('error', function (e) {
    if (!(e && e.message)) return; // resource 404s etc. are not boot failures
    errs.push(String(e.message).slice(0, 200));
    if (!window.__lightShow) banner('Light Show hit a problem while starting. Reload the page to try again.');
  });
  window.addEventListener('unhandledrejection', function (e) {
    try { errs.push(String((e && e.reason && (e.reason.message || e.reason)) || 'rejection').slice(0, 200)); } catch (_) { /* */ }
  });
  setTimeout(function () {
    if (!window.__lightShow) banner("Light Show couldn't start. Check your connection and reload. It needs a recent Chrome or Safari.");
  }, 12000);
})();
