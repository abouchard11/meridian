// Meridian events endpoint — Vercel serverless function (Node, CommonJS).
//
//   POST /api/events  { events: [{ site, event, path, referrer?, props?, ts? }] }
//                     → appends rows to the Google Sheet tab "Events".
//   GET  /api/events  → summary: total + per-site counts (all time and last 7 days),
//                     top paths and the latest event time.
//
// Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN,
//      WAITLIST_SHEET_ID (or EVENTS_SHEET_ID), optional EVENTS_SHEET_ID.
// The sheet lives on the owner's Drive: https://docs.google.com/spreadsheets/d/<id>/edit

const SHEET_ID = process.env.EVENTS_SHEET_ID || process.env.WAITLIST_SHEET_ID || '';
const TAB = 'Events';
const HEADER = ['timestamp', 'site', 'event', 'path', 'referrer', 'props'];
const MAX_EVENTS = 20;
const MAX_ROWS = 20000;

let tabReady = false;

// --- google ------------------------------------------------------------------
async function accessToken() {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      refresh_token: process.env.GOOGLE_REFRESH_TOKEN || '',
      grant_type: 'refresh_token',
    }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('google token: ' + JSON.stringify(j).slice(0, 200));
  return j.access_token;
}

async function gapi(method, url, tok, body) {
  const r = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('sheets ' + r.status + ': ' + JSON.stringify(j).slice(0, 200));
  return j;
}

async function ensureTab(tok) {
  if (tabReady) return;
  const meta = await gapi('GET', `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}?fields=sheets.properties.title`, tok);
  const has = (meta.sheets || []).some((s) => s.properties && s.properties.title === TAB);
  if (!has) {
    await gapi('POST', `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}:batchUpdate`, tok, {
      requests: [{ addSheet: { properties: { title: TAB } } }],
    });
    await gapi('PUT', `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(TAB + '!A1:F1')}?valueInputOption=RAW`, tok, {
      values: [HEADER],
    });
  }
  tabReady = true;
}

async function appendRows(tok, rows) {
  await ensureTab(tok);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(TAB + '!A2:F')}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
  await gapi('POST', url, tok, { values: rows });
}

async function readRows(tok) {
  await ensureTab(tok);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(TAB + '!A2:F')}`;
  const j = await gapi('GET', url, tok);
  return j.values || [];
}

// --- validation --------------------------------------------------------------
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const EVENT_RE = /^[a-z0-9][a-z0-9_.:-]{0,49}$/i;
const WHEN_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

function cleanString(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const site = cleanString(raw.site, 40).toLowerCase();
  const event = cleanString(raw.event || raw.name, 50);
  if (!SLUG_RE.test(site) || !EVENT_RE.test(event)) return null;
  let when = typeof raw.ts === 'string' && WHEN_RE.test(raw.ts) ? raw.ts : new Date().toISOString();
  // Guard against replay: never accept a timestamp far in the future or before 2020.
  const t = Date.parse(when);
  const now = Date.now();
  if (!Number.isFinite(t) || t > now + 300000 || t < Date.UTC(2020, 0, 1)) when = new Date(now).toISOString();
  let props = '';
  if (raw.props && typeof raw.props === 'object') {
    try { props = JSON.stringify(raw.props).slice(0, 500); } catch { props = ''; }
  }
  return [
    when,
    site,
    event,
    cleanString(raw.path, 200) || '/',
    cleanString(raw.referrer, 120),
    props,
  ];
}

function summary(rows) {
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const sites = {};
  let total = 0;
  for (const row of rows) {
    const when = row[0] || '';
    const site = (row[1] || '').toLowerCase();
    const event = row[2] || '';
    const path = row[3] || '/';
    if (!site || !event) continue;
    total += 1;
    const s = sites[site] || (sites[site] = { total: 0, last7: 0, pageviews: 0, pageviews7: 0, last: '', pages: {}, pages7: {} });
    s.total += 1;
    const t = Date.parse(when);
    const recent = Number.isFinite(t) && t >= weekAgo;
    if (recent) s.last7 += 1;
    if (event === 'page_view') {
      s.pageviews += 1;
      s.pages[path] = (s.pages[path] || 0) + 1;
      if (recent) {
        s.pageviews7 += 1;
        s.pages7[path] = (s.pages7[path] || 0) + 1;
      }
    }
    if (when > s.last) s.last = when;
  }
  for (const s of Object.values(sites)) {
    s.topPage = Object.entries(s.pages7).sort((a, b) => b[1] - a[1])[0]?.[0] || Object.entries(s.pages).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    delete s.pages;
    delete s.pages7;
  }
  return { ok: true, total, sites, weekAgo: new Date(weekAgo).toISOString(), generatedAt: new Date().toISOString() };
}

// --- handler -----------------------------------------------------------------
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    if (req.method === 'GET') {
      const tok = await accessToken();
      const rows = (await readRows(tok)).slice(-MAX_ROWS);
      return res.status(200).json(summary(rows));
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });

    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body || '{}');
    if (Buffer.isBuffer(body)) body = JSON.parse(body.toString('utf8') || '{}');
    if (!body || typeof body !== 'object') return res.status(400).json({ ok: false, error: 'invalid body' });

    const list = Array.isArray(body.events) ? body.events : [body];
    const rows = list.slice(0, MAX_EVENTS).map(normalizeEvent).filter(Boolean);
    if (!rows.length) return res.status(400).json({ ok: false, error: 'no valid events' });

    const tok = await accessToken();
    await appendRows(tok, rows);
    return res.status(200).json({ ok: true, accepted: rows.length });
  } catch (e) {
    console.error('events error', e.message);
    return res.status(500).json({ ok: false, error: 'events unavailable' });
  }
};
