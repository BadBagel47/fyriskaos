# Levande mark (F-072, D-077)

Vänster: före (v0.11.0). Höger: nu (v0.12.0). Grafik Medel, samma platser.

![](dag.jpg)

![](kvall.jpg)

- **Mjuka kanter** mellan gräs, grus, gatsten och plattor i stället för trappsteg.
- **Rätt yta på rätt plats:** grusgångar i parkerna, gatsten på gårdarna, grus på de största öppna ytorna, plattor på trottoarer och torg.
- **Slitage:** smuts längs kantstenen och husen, lagningar, brunnar, galler, oljefläckar, löv under träden och i rännstenen, och vattenpölar som blänker.
- **Kantsten** i granit, en sten i taget, som inte längre går rakt över korsningarna.

**Så byggs den:** `tools/bake_ground.py` ritar en bild av hela kartans mark i förväg (cirka 15 s, 560 kB).

**Kostnad i molnet** (kväll, tre platser, ms per bild, samma mätomgång):

| Grafik | Före | Nu |
| --- | --- | --- |
| Medel | 341, 354, 330 | 283, 256, 251 |
| Låg | 163, 160, 158 | 132, 127, 122 |
