# 汉字 KSCX01

Osobná appka na učenie čínštiny pre slovenských študentov: hlavné je 1000 praktických slov na cestu do Číny. Vznikla ako pomôcka ku kurzu KSCX01, školské vety a znaky sú v nej nepovinné.

- 1000 slov podľa užitočnosti v 14 témach (jedlo, platenie, doprava, hotel, zdravie…), krátke kolá po 5 nových
- známe slová sa dajú preskočiť, denný počet sa dopočíta podľa dátumu cesty
- v časti Škola: vety ku *Integrated Chinese, Level 1 Part 1* (po s. 116, koniec 4. lekcie), frázy na cestovanie a 1000 najčastejších slov
- opakovanie v intervaloch, testy po každej dávke, skúšky so životmi
- skladanie viet, posluch, hovorenie, tieňovanie a kreslenie znakov ťah po ťahu
- funguje offline, postup sa ukladá len v prehliadači

## Spustenie

Stačí otvoriť `index.html`. Alebo ju načítaj ako rozšírenie Chromu, ktoré nahradí novú kartu: `chrome://extensions` → režim vývojára → *Load unpacked* → tento priečinok.

Chyba `restore.js` v konzole je v poriadku. Je to môj osobný súbor s postupom a v repozitári nie je.

## Pridanie obsahu

Zdroje sú v `tools/` (`vocab.txt` pre slová do Číny, `sent.txt`, `lex.txt`, `chars.txt`, `words.txt` pre školskú časť). Spúšťaj z tohto priečinka:

```sh
python3 build.py        # vytvorí data.js, sentences.js a vocab.js
mkdir -p newaudio
python3 gen_audio.py    # chýbajúce nahrávky do newaudio/, potrebuje edge-tts
python3 gen_strokes.py  # doplní ťahy znakov do strokes.js
```

Potom skopíruj `data.js`, `sentences.js`, `vocab.js`, `strokes.js` a súbory z `newaudio/` do koreňa repozitára, resp. do `audio/`.

## Licencie a zdroje

- Kód appky: MIT, pozri `LICENSE`. Licencia sa nevzťahuje na materiály tretích strán nižšie.
- [Hanzi Writer](https://github.com/chanind/hanzi-writer) (`hanzi-writer.min.js`): MIT, pozri `licenses/`.
- Dáta ťahov (`strokes.js`) z [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data): Arphic Public License, pozri `licenses/`.
- Nahrávky sú generované cez [edge-tts](https://github.com/rany2/edge-tts) hlasom `zh-CN-XiaoxiaoNeural`.
- Vety s odkazom na stranu vychádzajú z učebnice *Integrated Chinese*. Projekt s jej autormi ani vydavateľom nijako nesúvisí a učebnica tu nie je.
- Písmo [Manrope](https://github.com/sharanda/manrope) (SIL Open Font License) a ikony [Lucide](https://lucide.dev/) sú uložené lokálne. Licencie sú v priečinku `licenses/`.
