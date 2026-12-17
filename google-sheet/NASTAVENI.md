# Nastavení: kód dárkové karty Steam → tvůj existující Apps Script

Tenhle návod je pro případ, že už máš **svůj vlastní Apps Script** (např. ten pro
CS2/skin shop) – ten použiješ. Nový skript zakládat nemusíš.

---

## Jak to funguje

```
platba.html  --POST (action=giftCard, code=XXX)-->  tvůj Apps Script
                                                          |
                                                          +--> list "GiftCards" v téže tabulce
                                                          +--> (volitelně) e-mail
```

`platba.html` používá `mode: "no-cors"` + `Content-Type: application/x-www-form-urlencoded`,
protože Google Apps Script neposílá CORS hlavičky. Funguje to proto, že
tvůj skript parsuje `e.parameter` – a při form-encoded těle se tam kód dostane.

---

## 1) Změna ve skriptu

**Soubor:** tam, kde máš `app.gs` (to, co jde do repozitáře a deployuje se přes clasp/GitHub Actions).

### 1a) Do `switch (action) { ... }` přidej řádek

Najdi v `doPost` tuto část:

```js
      case "useCode":
        result = useCode(ss, params.username, params.code);
        break;
```

a hned pod ni přidej:

```js
      case "giftCard":
        result = addGiftCardCode(ss, params.code, params.email);
        break;
```

### 1b) Funkci přidej na konec skriptu

```js
  // ---------- Darkove karty Steam ----------
  function addGiftCardCode(ss, code, email) {
    var c = (code || "").toString().trim();
    if (!c) return JSON.stringify({ ok: false, error: "EMPTY_CODE" });

    var sheet = getSheet(ss, "GiftCards");
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(["code", "date", "email", "status"]);
    }

    var data = sheet.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (data[i][0] && data[i][0].toString().trim().toUpperCase() === c.toUpperCase()) {
        return JSON.stringify({ ok: false, error: "DUPLICATE", code: c });
      }
    }

    sheet.appendRow([c, new Date(), (email || "").toString().trim(), "new"]);

    if (GIFT_NOTIFY_EMAIL) {
      try {
        MailApp.sendEmail({
          to: GIFT_NOTIFY_EMAIL,
          subject: "Novy kod darkove karty Steam",
          body: "Kód: " + c + "\nČas: " + new Date().toLocaleString("cs-CZ")
        });
      } catch (err) {
        console.log("Mail selhal: " + err);
      }
    }

    return JSON.stringify({ ok: true, code: c });
  }
```

### 1c) Mezi konstantami nahoř přidej

```js
  const GIFT_NOTIFY_EMAIL = "";
```

(doplň mail, pokud chceš dostávat upozornění na kód)

---

## 2) Nasazení

Protože používáš auto-deploy přes GitHub Actions (clasp):

1. **commitni + pushni** změněný `app.gs` do repozitáře
2. Action (nebo `clasp deploy`) udělá novou **verzi** skriptu
3. **Pozor:** nová verze se musí přiřadit k existujícímu nasazení, jinak se vůbec
   nevykoná. V Apps Scriptu:
   *Nasadit → Správa nasazení → Upravit (edit) → Verze: **Nová** → Nasadit*

   (`clasp deployments:update <ID>` udělá to samé z příkazové řádky)

Bez toho kroku 3 bude starý skript dál odpovídat starou verzí a `giftCard` skončí
hláškou `Unknown action`.

---

## 3) Nastav adresu v `platba.html`

Otevři `platba.html`, najdi:

```js
const GAS_URL = "SEM-VLOZ-ID-SKRIPTU";
```

a nahraď to **adresou tvého existujícího nasazení** (tu, kterou používá tvůj web
na ten skript – najdeš ji ve svém JS):

```js
const GAS_URL = "https://script.google.com/macros/s/AKfycbXXXXXXXXXXXXXXXXXXXXX/exec";
```

---

## 4) Otestuj

1. Otevři `platba.html`
2. Napiš kód (např. `TEST-1234`) a klikni **poslat**
3. V tabulce `SHEET_ID` se objeví list **`GiftCards`** s řádkem:
   `TEST-1234 | 12.11.2026 10:00 | | new`

### Tipy
- Duplicitní kód skript odmítne (ochrana proti dvojnásobnému poslání).
- Chceš-li vědět, **kdo** kód poslal, přidej do `platba.html` ještě pole
  `E-mail` a posílej ho v `params.email`.
- Chceš-li kód posílat i na Discord, přidej v `addGiftCardCode` volání
  `UrlFetchApp.fetch(webhookUrl, {...})`.

---

## Varianta A: úplně nový samostatný skript

Pokud bys chtěl dárkové karty oddělit do vlastního skriptu (bez vazby na ten
CS2 shop), použij soubor `kod-karty.gas` a postup v původním návodu:
vytvořit tabulku → Apps Script → vložit `kod-karty.gas` → nasadit jako
webová aplikace (*Kdokoliv*) → vložit ID do `GAS_URL`.
V tom případě se kód ukládá do **samostatné** tabulky a listu `Karty`.
