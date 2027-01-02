# Meridian

**Product analytics that answers the question.** A demo brand made real: a landing page, a working "Ask Meridian" box over a sample event stream, and a small app page with live-computed numbers.

Built with [Armature](https://armature.midnightdev.dev) — four stylesheets and one script, zero dependencies.

## Pages

| file | what |
|---|---|
| `index.html` | the Meridian landing — hero, dashboard mock, stats band, features bento, **live Ask Meridian** widget, alerts, quote, pricing, FAQ, footer |
| `app.html` | the live demo — KPI cards, 14-week signup chart, and the **Ask Meridian** box (six questions + free text) |
| `src/css/*` | Armature kit: `tokens.css`, `base.css`, `components.css`, `effects.css` |
| `src/js/armature.js` | Armature behaviours (theme toggle, reveals, counters, nav) |
| `src/js/meridian-demo.js` | the demo engine: deterministic 90-day sample event stream + rule-based answerer (`window.MeridianDemo`) |

## Run

```bash
python3 -m http.server 4173     # from this folder
# → http://localhost:4173/       the landing
# → http://localhost:4173/app.html  the demo
```

## The demo engine

`meridian-demo.js` builds a seeded 90-day event stream (signups, channels, activation, DAU) and answers questions from it:

- "How many active users this week?" → latest DAU, delta vs last week, 14-week curve
- "Why did signups drop?" → week-over-week signups, channel breakdown (organic search slipped), 14-week bars
- "What is our trial-to-paid conversion?" · "What is our activation rate?" · "What is our MRR?"
- "Show me the checkout funnel" · "Top events"

Answers are computed in the browser from the same data the KPI cards read — no network, no keys. The data is a **sample**, labelled as such on the page.

## Events (the SDK)

`meridian.js` is the whole SDK: one script tag.

```html
<script src="https://meridian.midnightdev.dev/meridian.js" data-site="armature" defer></script>
```

- On load it sends a `page_view` (`site`, `path`, `referrer`, `ts`) to **`POST /api/events`**; SPA route changes
  (`pushState`/`popstate`) send another. Explicit events: `window.meridian.track('cta_click', { label: 'pricing' })`.
- `POST /api/events` (`api/events.js`) validates and appends rows to the same Google Sheet, tab `Events`
  (timestamp, site, event, path, referrer, props). Accepts a single event or `{ events: [...] }` (≤ 20), text/plain or JSON, CORS `*`.
- `GET /api/events` returns the live summary: `total`, plus per-site `total`, `last7`, `pageviews`, `pageviews7`,
  `topPage`, `last` event time.
- Hooked sites (`data-site`): `armature`, `meridian`, `evil-twin`, `asidebot`, `maison-diane`.
- Env: same Google credentials as the waitlist; `EVENTS_SHEET_ID` optional (falls back to `WAITLIST_SHEET_ID`).

## Waitlist

The waitlist band on `index.html` posts to **`/api/waitlist`** (`api/waitlist.js`, Vercel Node function):

- `POST { email, source? }` → validates, appends a row to the **Meridian waitlist** Google Sheet
  (`WAITLIST_SHEET_ID`, tab `Waitlist`: timestamp, email, position, source), replies `{ ok, position, already }`,
  then sends through Gmail as `Meridian <alex@midnightdev.dev>`:
  a confirmation email to the joiner ("You're #1,346 in line") and a one-line notification to `WAITLIST_NOTIFY`
  (Reply-To = the joiner). Re-submitting the same email returns `already: true` with its position and sends nothing.
- `GET /api/waitlist` → `{ count }` = 1,344 (the demo's base queue) + rows in the sheet. The landing page reads this
  on load and after each join, so the "teams on the waitlist" line is real.
- Env (Vercel production): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` (the Hermes Google
  token for alex@midnightdev.dev — gmail.send + spreadsheets), `WAITLIST_SHEET_ID`, `WAITLIST_NOTIFY`, `WAITLIST_FROM`.
- Runs locally only through `vercel dev`; a plain static server has no `/api`, so the form shows a retry error.

## Deploy

Vercel project `meridian` (static, root directory = repo root) → https://meridian.midnightdev.dev
