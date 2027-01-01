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

## Deploy

Vercel project `meridian` (static, root directory = repo root) → https://meridian.midnightdev.dev
