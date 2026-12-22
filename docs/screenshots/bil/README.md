# Prov: personbil från Claude 3D Builds (D-063)

Vänster: dagens bil. Höger: den nya. Nära-bilderna är tagna med en låg kontrollkamera; spelet ses snett ovanifrån.

| Vad | Bild |
| --- | --- |
| Dag, på nära håll | ![](dag-nara.jpg) |
| Kväll, bakifrån | ![](kvall-bak.jpg) |
| Kväll, i spelets vy | ![](kvall-spel.jpg) |
| Modellen i 3D Builds | ![](cad.jpg) |

**Prova:** lägg till `?nybil` i spelets adress (`?kvall&nybil` för kvällen). Alla vanliga sedaner byts, 256 av spelets 585 bilar; polisbilarna, kombi, småbil och sportbil är som förut.

**Tyngd:** CAD-modellen 68 184 trianglar, i spelet 2 135 (dagens bil 588). Filen är 77 kB och hämtas bara med `?nybil`.

**Prestanda** (Medel, kväll, 90 km/h över bron, 4× strypt processor, 30 s per mätning, två omgångar, median per bild): dagens 21,1 och 21,0 ms, nya 22,1 och 17,8 ms, alltså ingen mätbar skillnad. Antalet trianglar per bild ökar från 314 000 till 322 000, ritanropen är lika många. Siffrorna går inte att jämföra med tidigare mätningar, som gjordes på en annan molnmaskin. Molnet har inget grafikkort.
