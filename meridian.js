/*! Meridian analytics — one line of SDK.
 * <script src="https://meridian.midnightdev.dev/meridian.js" data-site="armature" defer></script>
 * Sends page views and explicit events to /api/events. No cookies, no fingerprinting. */
(function () {
  'use strict';
  var script = document.currentScript;
  var site = (script && script.getAttribute('data-site')) || location.hostname.replace(/^www\./, '');
  var endpoint = (script && script.getAttribute('data-endpoint')) || 'https://meridian.midnightdev.dev/api/events';
  var bot = /bot|crawl|spider|slurp|lighthouse|headless|facebookexternalhit/i.test(navigator.userAgent || '');
  var lastPath = null;

  function view() {
    return (location.pathname || '/') + (location.search || '');
  }

  function ref() {
    try { return document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; }
    catch (e) { return ''; }
  }

  function send(events) {
    if (!events.length) return;
    var body = JSON.stringify({ events: events });
    try {
      if (navigator.sendBeacon) {
        var blob = new Blob([body], { type: 'text/plain;charset=UTF-8' });
        if (navigator.sendBeacon(endpoint, blob)) return;
      }
      fetch(endpoint, {
        method: 'POST',
        mode: 'cors',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: body
      }).catch(function () {});
    } catch (e) { /* analytics must never break the page */ }
  }

  function event(name, props) {
    return {
      site: String(site).slice(0, 40),
      event: String(name || 'event').slice(0, 50),
      path: view().slice(0, 200),
      referrer: ref(),
      props: props && typeof props === 'object' ? props : {},
      ts: new Date().toISOString()
    };
  }

  function track(name, props) {
    if (bot) return;
    send([event(name, props)]);
  }

  function pageview() {
    if (bot) return;
    var p = view();
    if (p === lastPath) return;
    lastPath = p;
    send([event('page_view')]);
  }

  window.meridian = window.meridian || {};
  window.meridian.track = track;
  window.meridian.page = pageview;
  window.meridian.site = site;

  pageview();

  if (window.history && window.history.pushState) {
    var push = history.pushState, replace = history.replaceState;
    history.pushState = function () { push.apply(this, arguments); pageview(); };
    history.replaceState = function () { replace.apply(this, arguments); pageview(); };
    window.addEventListener('popstate', pageview);
    window.addEventListener('hashchange', pageview);
  }
})();
