# Bilarna från Claude 3D Builds (D-063, D-064)

Personbil, kombi, småbil, sportbil och polisbil. Uppe: nära, med en låg kontrollkamera. Nere: i spelets vy. Inget bilmärke och inget riktigt emblem.

| Vad | Bild |
| --- | --- |
| Dag | ![](alla-dag.jpg) |
| Kväll | ![](alla-kvall.jpg) |
| Modellerna i 3D Builds | ![](cad.jpg) |

**Så byggs de:** `tools/cad_cars.py` har en rad mått per bil och skriver ritningarna i `assets/cad/<bil>/`; `tools/convert_cad.mjs` gör om dem till `models/cad.bin` (399 kB).

**Tyngd:** cirka 68 000 trianglar i ritningen, 2 077–2 272 i spelet (gamla bilen 588).

## Provet i december 2026 (D-063)

Vänster: gamla bilen. Höger: den nya.

| Vad | Bild |
| --- | --- |
| Dag, på nära håll | ![](dag-nara.jpg) |
| Kväll, bakifrån | ![](kvall-bak.jpg) |
| Kväll, i spelets vy | ![](kvall-spel.jpg) |
