// Meridian waitlist endpoint — Vercel serverless function (Node, CommonJS).
//
//   GET  /api/waitlist                         → { count }  (queue size = base + rows in the sheet)
//   POST /api/waitlist  { email, source? }     → appends to the Google Sheet, sends a confirmation
//                                                 email through Gmail, notifies the owner.
//
// Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN,
//      WAITLIST_SHEET_ID, WAITLIST_NOTIFY (optional), WAITLIST_FROM (optional).
// The sheet lives on the owner's Drive: https://docs.google.com/spreadsheets/d/<WAITLIST_SHEET_ID>/edit

const BASE = 1344; // where the demo's sample stream puts the queue
const SITE = 'https://meridian.midnightdev.dev';
const FROM = process.env.WAITLIST_FROM || 'Meridian <alex@midnightdev.dev>';
const REPLY_TO = 'alex@midnightdev.dev';
const NOTIFY_TO = process.env.WAITLIST_NOTIFY || 'alex@midnightdev.dev';
const SHEET_ID = process.env.WAITLIST_SHEET_ID || '';
const TAB = 'Waitlist';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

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

async function readEmails(tok) {
  if (!SHEET_ID) return [];
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(TAB + '!B2:B')}`;
  const j = await gapi('GET', url, tok);
  return (j.values || []).map((row) => (row[0] || '').trim().toLowerCase()).filter(Boolean);
}

async function appendRow(tok, row) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(TAB + '!A2:D')}:append?valueInputOption=USER_ENTERED`;
  await gapi('POST', url, tok, { values: [row] });
}

// --- email -------------------------------------------------------------------
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const encSubject = (s) => (/^[\x20-\x7E]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=');
const wrap76 = (s) => s.replace(/(.{76})/g, '$1\r\n');

function mime({ to, subject, html, text, replyTo }) {
  const boundary = 'mrd_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  const head = [
    `From: ${FROM}`,
    `To: ${to}`,
    `Subject: ${encSubject(subject)}`,
    `Reply-To: ${replyTo || REPLY_TO}`,
    `List-Unsubscribe: <mailto:${REPLY_TO}?subject=unsubscribe>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].join('\r\n');
  const part = (type, body) =>
    `--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(body))}\r\n`;
  return head + '\r\n\r\n' + part('text/plain', text) + part('text/html', html) + `--${boundary}--\r\n`;
}

async function sendMail(tok, { to, subject, html, text, replyTo }) {
  const raw = Buffer.from(mime({ to, subject, html, text, replyTo }), 'utf8')
    .toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('gmail ' + r.status + ': ' + JSON.stringify(j).slice(0, 200));
  return j;
}

function confirmation(email, pos) {
  const n = pos.toLocaleString('en-US');
  const subject = `You're #${n} in line — Meridian`;
  const text = [
    `You're in line.`,
    '',
    `You're #${n} in line for Meridian — product analytics that answers the question in plain English.`,
    '',
    `We onboard teams in small batches, so your invite will come in about two weeks. Nothing else to do until then.`,
    '',
    `What happens next:`,
    `  1. We set up a workspace with your sample data.`,
    `  2. We email this address the moment it's ready.`,
    `  3. You paste one line of SDK code and ask your first question.`,
    '',
    `Try the live demo: ${SITE}/app.html`,
    '',
    `— Meridian`,
    `You joined the waitlist at ${SITE}. Reply to this email if you'd rather not hear from us.`,
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#F4F2EC;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F2EC;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FBFAF6;border-radius:18px;padding:40px 36px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#14130F;">
<tr><td style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#6b695f;padding-bottom:26px;">Meridian</td></tr>
<tr><td style="font-size:34px;line-height:1.08;font-weight:700;letter-spacing:-.03em;padding-bottom:14px;">You're in line.</td></tr>
<tr><td style="font-size:17px;line-height:1.55;color:#3c3a33;padding-bottom:16px;">You're <strong style="color:#14130F;">#${n}</strong> in line for Meridian — product analytics that answers the question in plain English.</td></tr>
<tr><td style="font-size:15px;line-height:1.6;color:#3c3a33;padding-bottom:22px;">We onboard teams in small batches, so your invite will come in about two weeks. Nothing else to do until then.</td></tr>
<tr><td style="background:#F4F2EC;border-radius:12px;padding:18px 20px;font-size:14px;line-height:1.7;color:#3c3a33;padding-bottom:18px;">
<strong style="color:#14130F;">What happens next</strong><br>
1. We set up a workspace with your sample data.<br>
2. We email this address the moment it's ready.<br>
3. You paste one line of SDK code and ask your first question.
</td></tr>
<tr><td style="padding-top:26px;"><a href="${SITE}/app.html" style="display:inline-block;background:#5B66D6;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 22px;border-radius:999px;">Try the live demo</a></td></tr>
<tr><td style="padding-top:30px;font-size:12px;line-height:1.6;color:#85826f;">You joined the waitlist at <a href="${SITE}" style="color:#4C56C8;">${SITE.replace(/^https:\/\//, '')}</a>. Reply to this email if you'd rather not hear from us.</td></tr>
</table></td></tr></table></body></html>`;
  return { to: email, subject, html, text };
}

function notification(email, pos, source) {
  const sheet = SHEET_ID ? `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit` : '';
  const text = [
    `New Meridian waitlist signup: ${email}`,
    `Position: #${pos.toLocaleString('en-US')} (base ${BASE} + real signups)`,
    `When: ${new Date().toISOString()}`,
    source ? `Source: ${source}` : '',
    sheet ? `Sheet: ${sheet}` : '',
    '',
    `Reply to this email to answer them directly.`,
  ].filter(Boolean).join('\n');
  return {
    to: NOTIFY_TO,
    subject: `Meridian waitlist: ${email} (#${pos})`,
    text,
    html: `<p>New Meridian waitlist signup: <strong>${email}</strong></p><p>Position: <strong>#${pos.toLocaleString('en-US')}</strong> (base ${BASE} + real signups)</p><p>When: ${new Date().toISOString()}</p>${source ? `<p>Source: ${source}</p>` : ''}${sheet ? `<p><a href="${sheet}">Open the sheet</a></p>` : ''}<p>Reply to this email to answer them directly.</p>`,
    replyTo: email,
  };
}

// --- handler -----------------------------------------------------------------
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const tok = await accessToken();
      const emails = await readEmails(tok);
      return res.status(200).json({ ok: true, count: BASE + emails.length });
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method not allowed' });

    let body = req.body;
    if (typeof body === 'string') body = JSON.parse(body || '{}');
    const email = String((body && body.email) || '').trim().toLowerCase();
    const source = String((body && body.source) || 'site').slice(0, 40);
    if (!EMAIL_RE.test(email) || email.length > 254) return res.status(400).json({ ok: false, error: 'invalid email' });

    const tok = await accessToken();
    const emails = await readEmails(tok);
    const existing = emails.indexOf(email);
    if (existing >= 0) {
      return res.status(200).json({ ok: true, already: true, position: BASE + existing + 1 });
    }

    const pos = BASE + emails.length + 1;
    await appendRow(tok, [new Date().toISOString(), email, pos, source]);

    try { await sendMail(tok, confirmation(email, pos)); }
    catch (e) { console.error('confirmation failed', e.message); }

    try { await sendMail(tok, notification(email, pos, source)); }
    catch (e) { console.error('notification failed', e.message); }

    return res.status(200).json({ ok: true, already: false, position: pos });
  } catch (e) {
    console.error('waitlist error', e.message);
    return res.status(500).json({ ok: false, error: 'waitlist unavailable' });
  }
};
