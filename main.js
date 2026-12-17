// Petrakshop - staticky web + napojeni na Banku (https://banka.suprduprdomena.fun)
// Spusteni: npm install && npm start
// Vsechny tajne udaje (API klice) jsou v prostredi / .env, nikdy ne v prohlizeci.

const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Jednoduchy .env loader (bez dalsi zavislosti).
function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}

loadDotEnv(path.join(__dirname, '.env'));

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '.data');
const BANKA_BASE_URL = (process.env.BANKA_BASE_URL || 'https://banka.suprduprdomena.fun').replace(/\/$/, '');
const DEFAULT_AMOUNT_KC = Number(process.env.BANKA_DEFAULT_AMOUNT_KC || 150);
const API_KEY = process.env.BANKA_API_KEY || '';
const WEBHOOK_SECRET = process.env.BANKA_WEBHOOK_SECRET || '';

fs.mkdirSync(DATA_DIR, { recursive: true });

// Uloha plateb (minimální "objednavky") - prepisuje se pouze pri webhooku / vytvoreni platby.
const STORE_FILE = path.join(DATA_DIR, 'petrakshop-platby.json');
let platby = {};
try {
  if (fs.existsSync(STORE_FILE)) platby = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) || {};
} catch (err) {
  console.warn('Nepodarilo se nacist ulozene platby:', err.message);
  platby = {};
}

function ulozPlatby() {
  fs.writeFileSync(STORE_FILE, JSON.stringify(platby, null, 2));
}

function nasaAdresa(req) {
  if (process.env.SHOP_BASE_URL) return process.env.SHOP_BASE_URL.replace(/\/$/, '');
  const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
  const host = req.get('x-forwarded-host') || req.get('host') || `127.0.0.1:${PORT}`;
  return `${proto}://${host}`;
}

function overitPodpis(rawBody, header) {
  if (!WEBHOOK_SECRET) return false;
  const [castCas, castPodpis] = String(header || '').split(',');
  const timestamp = Number(castCas && castCas.split('=')[1]);
  const prijaty = castPodpis && castPodpis.split('=')[1];
  if (!Number.isFinite(timestamp) || !prijaty) return false;
  // Ochrana proti opetovnemu odeslani stare zpravy (5 minut).
  if (Math.abs(Date.now() / 1000 - timestamp) > 300) return false;
  const ocekavany = crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest('hex');
  const a = Buffer.from(ocekavany, 'utf8');
  const b = Buffer.from(prijaty, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function bankaFetch(cesta, options) {
  if (!API_KEY) throw new Error('Na serveru neni nastaven BANKA_API_KEY (.env).');
  const odpoved = await fetch(`${BANKA_BASE_URL}${cesta}`, {
    ...options,
    headers: {
      authorization: `Bearer ${API_KEY}`,
      ...(options && options.headers ? options.headers : {}),
    },
  });
  let data = null;
  try { data = await odpoved.json(); } catch (_) { /* ignorovat */ }
  if (!odpoved.ok) {
    const zprava = data && data.error && data.error.message
      ? data.error.message
      : `Banka vratila HTTP ${odpoved.status}`;
    throw new Error(zprava);
  }
  return data;
}

// ---------------------------------------------------------------
// Webhook musi cist SUROVE telo (JSON parsed by zmeni podpis).
// Proto ho registrujeme pred express.json().
// ---------------------------------------------------------------
app.post('/api/banka/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!overitPodpis(rawBody, req.get('x-banka-signature'))) {
    console.warn('Webhook: neplatny podpis nebo chybi BANKA_WEBHOOK_SECRET.');
    return res.status(400).json({ error: 'neplatny podpis' });
  }

  let udalost;
  try { udalost = JSON.parse(rawBody); } catch (_) {
    return res.status(400).json({ error: 'neplatne JSON' });
  }

  const payment = udalost.data && udalost.data.payment;
  if (payment && payment.id) {
    const zaznam = platby[payment.id] || {};
    zaznam.id = payment.id;
    zaznam.status = payment.status;
    zaznam.reference = payment.reference || zaznam.reference || null;
    zaznam.amount = payment.amount || zaznam.amount || null;
    zaznam.updated_at = new Date().toISOString();
    zaznam.webhooky = zaznam.webhooky || [];
    // Banka posila udalosti "at least once" - deduplikace podle ID udalosti.
    if (udalost.id && !zaznam.webhooky.includes(udalost.id)) zaznam.webhooky.push(udalost.id);
    if (payment.status === 'succeeded') {
      zaznam.paid = true;
      zaznam.confirmed_at = payment.confirmed_at || zaznam.confirmed_at || zaznam.updated_at;
    }
    platby[payment.id] = zaznam;
    ulozPlatby();
    console.log(`Webhook: ${udalost.type} pro ${payment.id} (stav: ${payment.status})`);
  }

  // Banka oczekava libovolne 2xx; vratime rychle.
  res.status(200).json({ received: true });
});

// Konfigurace pro frontend (bez tajnych udaju).
app.get('/api/banka/config', (req, res) => {
  res.json({
    bankaConfigured: Boolean(API_KEY),
    webhookConfigured: Boolean(WEBHOOK_SECRET),
    baseUrl: BANKA_BASE_URL,
    defaultAmountKc: DEFAULT_AMOUNT_KC,
  });
});

// Vytvoreni platby - vola se z platba.html, API klik neverejnime.
app.post('/api/banka/create-payment', express.json({ limit: '16kb' }), async (req, res) => {
  const amountKc = Number(req.body && req.body.amountKc !== undefined ? req.body.amountKc : DEFAULT_AMOUNT_KC);
  if (!Number.isFinite(amountKc) || amountKc <= 0) {
    return res.status(400).json({ error: 'Zadej kladnou castku v Kc.' });
  }
  const amountMinor = Math.round(amountKc * 100);
  if (amountMinor < 100 || amountMinor > 100000000) {
    return res.status(400).json({ error: 'Castka musi byt mezi 1 Kc a 1 000 000 Kc.' });
  }

  const reference = String((req.body && req.body.reference) || `objednavka-${Date.now()}`).slice(0, 120);
  const origin = nasaAdresa(req);
  const body = {
    amount: amountMinor,
    description: `Petrakshop - ${reference}`,
    reference,
    metadata: { order_id: reference, source: 'petrakshop' },
    success_url: `${origin}/vysledek.html`,
    cancel_url: `${origin}/vysledek.html`,
  };

  try {
    const payment = await bankaFetch('/v1/payments', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': String((req.body && req.body.idempotencyKey) || `petrakshop-${reference}-1`),
      },
      body: JSON.stringify(body),
    });

    platby[payment.id] = {
      id: payment.id,
      reference,
      amount: payment.amount,
      status: payment.status,
      checkout_url: payment.checkout_url,
      created_at: new Date().toISOString(),
      paid: false,
    };
    ulozPlatby();

    res.json({ checkout_url: payment.checkout_url, payment_id: payment.id });
  } catch (err) {
    console.error('Vytvoreni platby selhalo:', err.message);
    res.status(502).json({ error: err.message });
  }
});

// Vysledek - overeni stavu platby (redirect sam o sobě neni dukaz o zaplaceni).
app.get('/api/banka/payment/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^pay_[A-Za-z0-9_-]+$/.test(id)) {
    return res.status(400).json({ error: 'Neplatne ID platby.' });
  }
  const lokalne = platby[id] || null;
  try {
    const payment = await bankaFetch(`/v1/payments/${encodeURIComponent(id)}`, { method: 'GET' });
    return res.json({
      id: payment.id,
      status: payment.status,
      amount: payment.amount,
      currency: payment.currency,
      reference: payment.reference,
      confirmed_at: payment.confirmed_at,
      paid: payment.status === 'succeeded' || Boolean(lokalne && lokalne.paid),
    });
  } catch (err) {
    // I kdyz Banka neni dostupna, lokalne potvrzeny webhook zustava platny.
    if (lokalne && lokalne.paid) {
      return res.json({
        id: lokalne.id,
        status: lokalne.status,
        amount: lokalne.amount,
        reference: lokalne.reference,
        confirmed_at: lokalne.confirmed_at,
        paid: true,
        warning: 'Stav overen z lokalniho webhooku (Banka nyni nedostupna).',
      });
    }
    return res.status(502).json({ error: err.message });
  }
});

// Staticky web - musi byt az za API routami.
app.use(express.static(__dirname, { index: 'index.html' }));

app.listen(PORT, HOST, () => {
  console.log(`Petrakshop bezi na http://${HOST}:${PORT}`);
  console.log(`Banka API: ${BANKA_BASE_URL}`);
  console.log(`BANKA_API_KEY: ${API_KEY ? 'nastaven' : 'CHYBI - dopln .env'}`);
  console.log(`BANKA_WEBHOOK_SECRET: ${WEBHOOK_SECRET ? 'nastaven' : 'CHYBI - dopln .env'}`);
});
