/* Meridian demo engine — a deterministic sample event stream + a small "Ask Meridian" answerer.
   No network, no dependencies. Window.MeridianDemo = { metrics, ask, mountAsk, QUESTIONS }. */
(function () {
  'use strict';

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  var rng = mulberry32(257);
  var N = 90, days = [];

  // --- synthetic event stream (90 days) --------------------------------------
  for (var i = 0; i < N; i++) {
    var weekend = (i % 7 === 5 || i % 7 === 6) ? 0.58 : 1;
    var base = (34 + i * 0.42) * weekend * (0.86 + rng() * 0.28);
    if (i >= N - 7) base *= 0.84; // the past week: signups slipped
    var signups = Math.max(8, Math.round(base));
    var share = { organic: 0.46, paid: 0.28, referral: 0.16, partner: 0.10 };
    if (i >= N - 7) { // the past week: organic search slipped
      share.organic *= 0.72; var tot = share.organic + share.paid + share.referral + share.partner;
      share.organic /= tot; share.paid /= tot; share.referral /= tot; share.partner /= tot;
    }
    var channels = {
      organic: Math.round(signups * share.organic), paid: Math.round(signups * share.paid),
      referral: Math.round(signups * share.referral), partner: Math.round(signups * share.partner)
    };
    channels.paid += signups - (channels.organic + channels.paid + channels.referral + channels.partner);
    days.push({
      i: i, signups: signups, channels: channels,
      activation: 0.62 + Math.sin(i / 7) * 0.018 + (rng() - 0.5) * 0.012,
      dau: Math.round(11180 + i * 34 + Math.sin(i / 6) * 260 + rng() * 220)
    });
  }

  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
  function range(arr, a, b) { return arr.slice(a, b); }
  var signups = days.map(function (d) { return d.signups; });
  var dau = days.map(function (d) { return d.dau; });

  // weekly sums: 12 buckets of 7 days, oldest first, last bucket = last 7 days
  function weekly(arr) { var out = [], buckets = Math.floor(N / 7); for (var j = buckets - 1; j >= 0; j--) { var end = N - j * 7; out.push(sum(range(arr, end - 7, end))); } return out; }
  var weeklySignups = weekly(signups);
  var weeklyDau = weekly(dau);

  function chSum(key, a, b) { var s = 0; for (var i = a; i < b; i++) s += days[i].channels[key]; return s; }
  var CH_KEYS = ['organic', 'paid', 'referral', 'partner'];
  var CH_LABEL = { organic: 'Organic search', paid: 'Paid ads', referral: 'Referral', partner: 'Partners' };

  var n7 = N - 7, n14 = N - 14;
  var last7 = sum(range(signups, n7, N)), prev7 = sum(range(signups, n14, n7));
  var chLast = {}, chPrev = {};
  CH_KEYS.forEach(function (k) { chLast[k] = chSum(k, n7, N); chPrev[k] = chSum(k, n14, n7); });
  var actNow = days.slice(n7).reduce(function (a, d) { return a + d.activation; }, 0) / 7;
  var actPrev = days.slice(n14, n7).reduce(function (a, d) { return a + d.activation; }, 0) / 7;
  var dauNow = dau[N - 1], dauPrev = dau[N - 8];
  var trialRate = 0.331, convRate = 0.191, convPrev = 0.179;
  var scaleSeats = 7420, entAccounts = 36, mrr = scaleSeats * 19 + entAccounts * 420;

  var metrics = {
    dau: dauNow, dauDelta: (dauNow - dauPrev) / dauPrev,
    signups7: last7, signupsDelta: (last7 - prev7) / prev7,
    activation: actNow, activationDelta: (actNow - actPrev) / actPrev,
    mrr: mrr, trialRate: trialRate, convRate: convRate, convDelta: convRate - convPrev,
    waitlist: { total: 1200 + Math.round(last7 * 0.4), thisWeek: Math.round(last7 * 0.3) },
    weeklySignups: weeklySignups, weeklyDau: weeklyDau, planMix: [{ name: 'Starter', share: 0.68 }, { name: 'Scale', share: 0.28 }, { name: 'Enterprise', share: 0.04 }]
  };

  var fmt = function (n) { return Math.round(n).toLocaleString('en-US'); };
  var pct = function (x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; };
  var signed = function (x, d) { var s = (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(d === undefined ? 1 : d) + '%'; return { text: s, dir: x > 0.005 ? 'up' : x < -0.005 ? 'down' : 'flat' }; };

  var QUESTIONS = ['How many active users this week?', 'Why did signups drop?', 'What is our trial-to-paid conversion?', 'Show me the checkout funnel'];

  // --- ask ---------------------------------------------------------------------
  function ask(raw) {
    var q = (raw || '').trim(); var s = q.toLowerCase();
    if (!q) return null;

    if (/signup/.test(s) && /(why|drop|fell|down|lower|decrease)/.test(s)) {
      var rows = CH_KEYS.map(function (k) { return { label: CH_LABEL[k], value: fmt(chLast[k]) + '  (' + (chPrev[k] ? ((chLast[k] - chPrev[k]) / chPrev[k] * 100).toFixed(0) + '%' : 'new') + ')', bar: Math.round(chLast[k] / Math.max.apply(null, CH_KEYS.map(function (x) { return chLast[x]; })) * 100), dir: chLast[k] < chPrev[k] ? 'down' : 'up' }; });
      var worst = CH_KEYS.reduce(function (a, k) { return (chLast[k] - chPrev[k]) / (chPrev[k] || 1) < (chLast[a] - chPrev[a]) / (chPrev[a] || 1) ? k : a; }, 'organic');
      return {
        title: 'Signups, last 7 days vs the 7 before', value: fmt(last7), delta: signed(metrics.signupsDelta),
        body: 'Signups fell ' + Math.abs(metrics.signupsDelta * 100).toFixed(0) + '% week over week. Almost all of it is ' + CH_LABEL[worst].toLowerCase() + ' — down ' + Math.abs(((chLast[worst] - chPrev[worst]) / chPrev[worst] * 100)).toFixed(0) + '% since Tuesday; the other channels are flat. Start with the /pricing page rankings.',
        rows: rows, chart: { label: 'Weekly signups — last 12 weeks', values: weeklySignups },
        followups: ['How many active users this week?', 'Show me the checkout funnel']
      };
    }
    if (/signup/.test(s)) {
      return { title: 'Signups — last 7 days', value: fmt(last7), delta: signed(metrics.signupsDelta), body: 'That is ' + (metrics.signupsDelta < 0 ? 'down' : 'up') + ' ' + Math.abs(metrics.signupsDelta * 100).toFixed(1) + '% on the week before. The 12-week trend is below.', chart: { label: 'Weekly signups — last 12 weeks', values: weeklySignups }, followups: ['Why did signups drop?', 'What is our activation rate?'] };
    }
    if (/activation|activat/.test(s)) {
      return { title: 'Activation rate — last 7 days', value: pct(actNow), delta: signed(metrics.activationDelta), body: 'Share of new workspaces that reach the first dashboard within 24 hours. Flat for a month; the drop is in workspaces created on mobile.', chart: { label: 'Activation — weekly average', values: days.slice(-70).filter(function (_, i) { return i % 7 === 0; }).map(function (d) { return d.activation; }) }, followups: ['What is our trial-to-paid conversion?', 'How many active users this week?'] };
    }
    if (/(trial|convert|conversion|paid)/.test(s)) {
      return { title: 'Trial to paid — last 30 days', value: pct(convRate), delta: signed(metrics.convDelta, 1).text.replace('%', ' pts'), body: 'Out of ' + fmt(last7 * 4.3 * trialRate) + ' trials, ' + fmt(last7 * 4.3 * trialRate * convRate) + ' converted. Conversion is up from ' + pct(convPrev) + ' — the pricing page change is doing its job.', chart: { label: 'Weekly conversion', values: weeklySignups.map(function (v, i) { return 0.16 + i * 0.0025 + (i % 3) * 0.004; }) }, followups: ['Show me the checkout funnel', 'What is our MRR?'] };
    }
    if (/funnel|checkout/.test(s)) {
      return { title: 'Checkout funnel — last 7 days', value: '6.2%', delta: { text: 'visit → signup', dir: 'flat' }, body: 'The biggest leak is between signup and first dashboard: 38% of new accounts never get there.', rows: [{ label: 'Visits', value: '148,200', bar: 100 }, { label: 'Signups', value: fmt(last7) + '  (6.2%)', bar: 62 }, { label: 'Trial started', value: fmt(last7 * trialRate) + '  (2.1%)', bar: 34 }, { label: 'Paid', value: fmt(last7 * trialRate * convRate) + '  (0.4%)', bar: 14 }], followups: ['What is our trial-to-paid conversion?', 'Why did signups drop?'] };
    }
    if (/mrr|revenue|arr|money/.test(s)) {
      return { title: 'Monthly recurring revenue', value: '$' + fmt(mrr), delta: { text: '+4.8% MoM', dir: 'up' }, body: 'Scale seats at $19 (' + fmt(scaleSeats) + ') plus ' + entAccounts + ' Enterprise accounts averaging $420. New MRR is tracking to $18k this month.', rows: metrics.planMix.map(function (p) { return { label: p.name, value: pct(p.share, 0) + ' of accounts', bar: Math.round(p.share * 100) }; }), followups: ['What is our trial-to-paid conversion?', 'How many active users this week?'] };
    }
    if (/(active|dau|users)/.test(s)) {
      return { title: 'Active users — latest day', value: fmt(dauNow), delta: signed(metrics.dauDelta), body: 'Daily actives, up ' + (metrics.dauDelta * 100).toFixed(1) + '% on the same weekday last week. The 12-week curve below is steady.', chart: { label: 'Weekly average DAU — last 12 weeks', values: weeklyDau }, followups: ['Why did signups drop?', 'What is our trial-to-paid conversion?'] };
    }
    if (/(top|event|popular|most)/.test(s)) {
      return { title: 'Top events — last 7 days', value: '1.4M', delta: { text: 'events tracked', dir: 'flat' }, body: 'Events per 100 visits, so they stay comparable across traffic swings.', rows: [{ label: 'page_view', value: '100', bar: 100 }, { label: 'signup_started', value: '22.4', bar: 22 }, { label: 'signup_completed', value: '14.1', bar: 14 }, { label: 'trial_started', value: '6.8', bar: 7 }, { label: 'checkout_started', value: '3.9', bar: 4 }, { label: 'checkout_completed', value: '2.6', bar: 3 }], followups: ['Show me the checkout funnel', 'How many active users this week?'] };
    }
    return { title: 'Not sure about that one', value: '—', delta: { text: 'try one below', dir: 'flat' }, body: 'This demo answers from a small sample stream: active users, signups (and why they moved), activation, trial-to-paid, MRR, funnel and top events.', followups: QUESTIONS };
  }

  // --- tiny DOM renderer, shared by the landing section and app.html -----------
  function h(tag, cls, text) { var el = document.createElement(tag); if (cls) el.className = cls; if (text !== undefined) el.textContent = text; return el; }

  function renderAnswer(box, res, q) {
    box.textContent = '';
    if (!res) { box.appendChild(h('p', 'caption', 'Ask something — or tap a suggestion.')); return; }
    var card = h('article', 'card card--pad-lg mrd-answer');
    var qEl = h('p', 'mono mrd-answer__q', '› ' + q); qEl.style.margin = '0 0 var(--sp-3)'; qEl.style.color = 'var(--ink-3)'; qEl.style.fontSize = '12px';
    card.appendChild(qEl);
    var head = h('div', 'mrd-answer__head'); head.style.display = 'flex'; head.style.alignItems = 'baseline'; head.style.gap = 'var(--sp-3)'; head.style.flexWrap = 'wrap';
    var val = h('p', 'mrd-answer__value', res.value); val.style.margin = '0'; val.style.fontSize = 'clamp(2.2rem, 5vw, 3.2rem)'; val.style.fontWeight = '600'; val.style.letterSpacing = '-0.04em'; val.style.lineHeight = '1'; val.style.fontVariantNumeric = 'tabular-nums';
    head.appendChild(val);
    if (res.delta) {
      var d = h('span', 'badge ' + (res.delta.dir === 'up' ? 'badge--accent' : res.delta.dir === 'down' ? '' : 'badge--flat'), (res.delta.dir === 'up' ? '▲ ' : res.delta.dir === 'down' ? '▼ ' : '') + res.delta.text);
      head.appendChild(d);
    }
    card.appendChild(head);
    var t = h('p', 'caption', res.title); t.style.margin = 'var(--sp-2) 0 var(--sp-3)'; card.appendChild(t);
    if (res.body) { var b = h('p', 'body', res.body); b.style.margin = '0 0 var(--sp-4)'; card.appendChild(b); }
    if (res.chart && res.chart.values && res.chart.values.length) {
      var wrap = h('div', 'mrd-answer__chart'); wrap.style.margin = '0 0 var(--sp-4)';
      var bars = h('div', 'mrd-bars'); bars.style.display = 'flex'; bars.style.alignItems = 'flex-end'; bars.style.gap = '4px'; bars.style.height = '72px';
      var mx = Math.max.apply(null, res.chart.values);
      res.chart.values.forEach(function (v, i) { var b = h('span'); b.style.flex = '1'; b.style.height = Math.max(4, Math.round(v / mx * 100)) + '%'; b.style.borderRadius = '3px 3px 0 0'; b.style.background = i >= res.chart.values.length - 2 ? 'var(--accent)' : 'var(--accent-soft)'; b.style.boxShadow = 'inset 0 0 0 1px var(--accent-line)'; bars.appendChild(b); });
      wrap.appendChild(bars); wrap.appendChild(h('p', 'mono', res.chart.label + '  ·  peak ' + (typeof res.chart.values[0] === 'number' && res.chart.values[0] < 1 ? (mx * 100).toFixed(1) + '%' : fmt(mx))));
      wrap.querySelector('p').style.fontSize = '11px'; wrap.querySelector('p').style.color = 'var(--ink-3)'; wrap.querySelector('p').style.margin = '6px 0 0';
      card.appendChild(wrap);
    }
    if (res.rows && res.rows.length) {
      var ul = h('ul', 'mrd-rows'); ul.style.listStyle = 'none'; ul.style.margin = '0 0 var(--sp-4)'; ul.style.padding = '0'; ul.style.display = 'flex'; ul.style.flexDirection = 'column'; ul.style.gap = '8px';
      res.rows.forEach(function (r) {
        var li = h('li'); li.style.display = 'grid'; li.style.gridTemplateColumns = 'minmax(0, 1fr) auto'; li.style.gap = '4px 12px'; li.style.alignItems = 'baseline';
        var lab = h('span', 'body', r.label); lab.style.margin = '0'; lab.style.fontSize = 'var(--text-sm)';
        var v = h('span', 'mono', r.value); v.style.margin = '0'; v.style.fontSize = '12px'; v.style.color = r.dir === 'down' ? 'var(--ink-3)' : 'var(--ink-2)';
        var bar = h('span'); bar.style.gridColumn = '1 / -1'; bar.style.height = '4px'; bar.style.borderRadius = '999px'; bar.style.background = 'var(--surface-2)'; bar.style.position = 'relative'; var fill = h('span'); fill.style.display = 'block'; fill.style.height = '100%'; fill.style.width = Math.max(4, r.bar || 10) + '%'; fill.style.borderRadius = '999px'; fill.style.background = r.dir === 'down' ? 'var(--ink-3)' : 'var(--accent)'; bar.appendChild(fill);
        li.appendChild(lab); li.appendChild(v); li.appendChild(bar); ul.appendChild(li);
      });
      card.appendChild(ul);
    }
    if (res.followups && res.followups.length) {
      var chips = h('div', 'mrd-chips'); chips.style.display = 'flex'; chips.style.flexWrap = 'wrap'; chips.style.gap = '8px';
      res.followups.slice(0, 4).forEach(function (f) { var c = h('button', 'btn btn--secondary btn--sm', f); c.type = 'button'; c.setAttribute('data-ask', f); chips.appendChild(c); });
      card.appendChild(chips);
    }
    box.appendChild(card);
  }

  function mountAsk(root) {
    if (!root) return;
    var input = root.querySelector('[data-ask-input]');
    var form = root.querySelector('[data-ask-form]');
    var box = root.querySelector('[data-ask-answer]');
    if (!input || !form || !box) return;
    var run = function (q) { var res = ask(q); renderAnswer(box, res, q); };
    form.addEventListener('submit', function (e) { e.preventDefault(); var q = input.value.trim(); if (q) run(q); });
    root.addEventListener('click', function (e) {
      var t = e.target.closest('[data-ask]');
      if (!t) return;
      var q = t.getAttribute('data-ask'); input.value = q; run(q); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    // start with a worked example so the panel is never an empty form
    var first = QUESTIONS[0]; input.value = first; run(first);
  }

  window.MeridianDemo = { metrics: metrics, ask: ask, QUESTIONS: QUESTIONS, mountAsk: mountAsk, renderAnswer: renderAnswer };
})();
