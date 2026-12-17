// ============================================================
//  Darkove karty Steam – pridavka do TVOJEHO existujiciho skriptu
//  (tento skript bezi na GAS: akce "giftCard")
//
//  1) Do `switch (action) { ... }` pridej radek (napr. hned za case "useCode"):
//
//        case "giftCard":
//          result = addGiftCardCode(ss, params.code, params.email);
//          break;
//
//  2) Sem prilozenou funkci `addGiftCardCode` pridej na konec skriptu.
//
//  3) Nahore mezi konstantami pridej:
//
//        const GIFT_NOTIFY_EMAIL = "";
//
//  4) Vysledek: v tabulce SHEET_ID vznikne list "GiftCards"
//     se sloupci: code | date | email | status
//
//  Poznamka k odpovedi: platba.html pouziva JSONP (?callback=...),
//  takze GAS odpoveď zabalí do callbacku automaticky a stranka
//  vidi jestli se kod ulozila ("ok") nebo je duplicitni ("DUPLICATE").
// ============================================================


// ---------- Darkove karty Steam ----------
// Kod zadany na platba.html se ulozi do listu "GiftCards".
function addGiftCardCode(ss, code, email) {
  var c = (code || "").toString().trim();
  if (!c) return JSON.stringify({ ok: false, error: "EMPTY_CODE" });

  var sheet = getSheet(ss, "GiftCards");
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["code", "date", "email", "status"]);
  }

  // kontrola duplicit
  var data = sheet.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] && data[i][0].toString().trim().toUpperCase() === c.toUpperCase()) {
      return JSON.stringify({ ok: false, error: "DUPLICATE", code: c });
    }
  }

  sheet.appendRow([c, new Date(), (email || "").toString().trim(), "new"]);

  // upozorneni na mail (nepovinne - kdyz je adresa prazdna, preskoci se)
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
