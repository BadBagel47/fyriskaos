# Nästa grafiska lyft: nuläge och kameravinklar (2026-12-22)

Samma gata, kväll, Hög. Uppifrån: dagens kamera (33° från lodrätt), 48° och 60°. Bara kameran är ändrad.

![](kameravinklar.jpg)

**Det som drar ner mest:** avklippta hus blir stora mörka lådor i nedre tredjedelen av bilden. Kvällens skuggsida är platt: ingen mörkare skugga i hörn, under fasader och runt föremål. Marken fyller det mesta av bilden men är upprepade plattor utan liv. Fasaderna, där detaljerna finns, syns knappt från 33°.

## Hacket: mätt i molnet (inget grafikkort, så tiderna är mycket längre än i en telefon; förhållandena säger mest)

- **Automatisk grafik:** första bytet till Låg bygger om 20 grafikprogram (1,6 s för första bilden mot 0,2 s sedan). Auto minns inte att en nivå var för tung: efter 20 s försöker den igen, så den kan pendla fram och tillbaka hela tiden.
- **Skymning och gryning:** himlens spegling räknas om i fyra steg, och varje steg stoppar spelet (1,2–1,6 s här).
- **Medel, pixelkostnad per bild:** 481 ms med allt; 443 utan glöd, 411 utan kantutjämning i bufferten, 403 utan båda, 289 utan skuggor också. Låg: cirka 200.
- **Geometri:** 354 000 trianglar och 120 ritanrop per bild, varav en tredjedel för skuggorna. Alla 586 fordon är egna objekt.
- **Stadsbygget vid körning:** oftast 0 ms men upp till 13 ms i enstaka bilder; budgeten växer när spelet redan är långsamt.
