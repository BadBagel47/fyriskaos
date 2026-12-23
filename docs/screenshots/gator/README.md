# Fönster, portar, butiker och gatumöbler (D-073)

Vänster: före. Höger: nu. Tagna med en låg kontrollkamera; i spelet syns allt snett ovanifrån, se `docs/screenshots/kamera/README.md`.

![](fore-efter.jpg)

Kväll:

![](kvall.jpg)

- **Fönster, skyltfönster, portar och butiksskyltar** är målade bilder med djup (`tools/draw_facade.py`), eftersom tusentals syns samtidigt. Lådor och rutor på husen: 133 000 trianglar före, 91 000 nu, i den del av staden som är byggd runt spelaren.
- **Lyktor, bänkar, papperskorgar, cykelställ och cykelkorgar** är nya, svarvade och böjda former i kod (`src/game3d/street.js`), inte i 3D Builds: på spelets avstånd syns ingen skillnad.
