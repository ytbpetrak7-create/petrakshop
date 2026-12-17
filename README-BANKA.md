# Platba přes Banku v Petrakshopu

Původní platba **Steam dárkovou kartou** (Google Apps Script → tabulka `GiftCards`) zůstává v `platba.html` beze změny. Nově je tam přidaná možnost zaplatit přes [Banku](https://banka.suprduprdomena.fun) – hostovanou pokladnu pro školní projekty.

## Jak to funguje

1. Zákazník na `platba.html` zadá částku a klikne na **Zaplatit přes Banku**.
2. Prohlížeč zavolá `POST /api/banka/create-payment` na **tvůj server** (`main.js`). API klíč se do prohlížeče nikdy nedostane.
3. Server vytvoří platbu přes `POST https://banka.suprduprdomena.fun/v1/payments` a vrátí `checkout_url`.
4. Banka zákazníka přesměruje na svou pokladnu; po potvrzení/přerušení ho pošle zpět na `/vysledek.html?payment_id=...&status=...`.
5. Banka zároveň pošle podepsaný webhook na `POST /api/banka/webhook`. Server ověří HMAC podpis, zaznamená platbu do `.data/petrakshop-platby.json` a označí ji jako zaplacenou.
6. `vysledek.html` vždy ověří skutečný stav přes `GET /api/banka/payment/:id` – redirect sám o sobě jako důkaz nestačí.

## Jednorázové nastavení

1. Otevři <https://banka.suprduprdomena.fun/signup>, vytvoř účet.
2. Vytvoř merchant (**Merchants → New merchant**). Zkopíruj:
   - API key `sk_test_…`
   - webhook signing secret `whsec_…`
3. V kořenu projektu zkopíruj `.env.example` na `.env` a doplň:

```dotenv
BANKA_API_KEY=sk_test_...
BANKA_WEBHOOK_SECRET=whsec_...
BANKA_BASE_URL=https://banka.suprduprdomena.fun
# SHOP_BASE_URL=https://petrakshop.suprduprdomena.fun   # nepovinné
BANKA_DEFAULT_AMOUNT_KC=150
```

4. U merchantu v Bance nastav webhook URL na veřejnou adresu:

```text
https://<tvoje-adresa-obchodu>/api/banka/webhook
```

   `localhost` Banka odmítne – použij buď nasazený obchod, nebo tunel (`cloudflared tunnel --url http://localhost:3000`).

5. Spusť locally:

```bash
npm install
npm start
```

   Otevři <http://127.0.0.1:3000/platba.html>.

## Nasazení na platformě suprduprdomena.fun

Repozitář má `deploy.json` se startovacím příkazem `node main.js`. Platforma nastaví `PORT`, `HOST` a `DATA_DIR`. Webhook URL pak musí ukazovat na `https://petrakshop.suprduprdomena.fun/api/banka/webhook` (nebo na skutečný název repozitáře).

> Poznámka: na čistém **GitHub Pages** backend neběží – platba přes Banku tam fungovat nebude (gift-card cesta tam zůstává). Banka vyžaduje Node server.

## Oveření, že je vše nastavené

```bash
curl http://127.0.0.1:3000/api/banka/config
```

Mělo by vrátit `bankaConfigured: true` a `webhookConfigured: true`.

## Bezpečnost

- `BANKA_API_KEY` a `BANKA_WEBHOOK_SECRET` drž pouze v `.env` na serveru. `.env` je v `.gitignore`.
- Podpis webhooku se ověřuje nad **surovým tělem** (`raw body`) s ochranou proti replayi (5 minut).
- Webhooky se deduplikují podle ID udalosti; platba se označí jako zaplacená jen při `status: succeeded`.
- Při ztrátě spojení s Bankou umí `vysledek.html` ukázat lokálně potvrzený webhook.

## Kam se dát částka z produktu

Na produktové stránce můžeš odkázat např.:

```html
<a href="platba.html?castka=150">koupit</a>
```

`platba.html` si hodnotu předvyplní. Server přijímá částky 1–1 000 000 Kč (v haléřích 100–100 000 000).
