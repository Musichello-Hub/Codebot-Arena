# Piano di lavoro

Obiettivo dei prossimi mesi, a tappe. Ogni tappa finisce con qualcosa di giocabile.

## Timeline indicativa

| Quando | Tappa | Risultato |
|---|---|---|
| ✅ Fatto 2026-11-28 | **v0.1 core locale** | Match tra bot JS in browser e CLI, replay, test. Repo pubblico su GitHub. |
| ✅ Fatto 2026-11-28 | **v0.2 dev tools** | Watch mode (il tuo IDE), tipi per autocomplete, debugger a tick, save/load replay, env Python, GitHub Pages, scambi di posto permessi. |
| ✅ Fatto 2026-11-28 | **v0.3 seconda modalità** | Radio Silence giocabile (CLI + arena), un sandbox per agente, selettore modalità. Fuel rimandata (vedi sotto). |
| Mesi 3–4 | **v0.5 online** | Ladder: login GitHub, sandbox sicuro, coda match, rating, replay pubblici. |
| Mese 5+ | **v1.0** | MCP server, Agent League, stagioni, GitHub Action "CI per il bot". |

## v0.1 — specifica (pronta da implementare)

Vincoli: JavaScript ES modules puro, **zero dipendenze, zero build**, Node ≥ 20.11.

### File

```
src/rng.js            mulberry32 seedato (stessa sequenza ovunque)
src/engine.js         runMatch(mode, bots, { seed, ...config }) → replay
src/modes/harvest.js  setup, observe, step, isOver, score, snapshot, draw
src/sandbox-node.js   jsBot(code) via node:vm + timeout; processBot(cmd) via stdin/stdout
web/index.html        editor (textarea) + canvas + controlli replay
web/app.js            UI, un Web Worker per bot, timeout → bot ucciso, non la pagina
web/worker.js         esegue il codice del bot, cattura console.log
bots/random.js        baseline
bots/greedy.js        raccoglitore (anche codice iniziale nell'editor)
bots/raider.js        greedy + attacca + cacciatori
bots/external-example.mjs   esempio bot "qualsiasi linguaggio"
cli.mjs               match e tornei round-robin
serve.mjs             server statico locale (solo 127.0.0.1)
test/engine.test.js   node:test
AGENTS.md             doc API per umani e AI  ·  CLAUDE.md → "@AGENTS.md"
README.md, LICENSE (MIT), package.json, .gitignore
```

### Contratto del bot

```js
function tick(obs) {
  return {
    spawn: true,                       // crea unità sulla base se possibile
    units: { 3: { move: 'N' },         // N | S | E | W
             5: { attack: 'E' } },     // colpisce la casella adiacente
  };                                   // unità senza comando = ferma e raccoglie
}
```

`obs` (JSON puro, uguale per ogni linguaggio):
`{ me, tick, width, height, config, energy[], energyMax[], bases[{x,y}], bank[], units[{id, player, x, y, hp, carry}] }`
— `energy` è un array piatto, indice `y * width + x`.

### Regole Harvest — ordine di risoluzione per tick

Costanti default: mappa 24×24, 300 tick, banca iniziale 100, costo unità 50, hp 3, carico max 40,
raccolta 5/tick, ricrescita +1 ogni 4 tick, densità energia 12%. Ogni giocatore parte con 1 unità.

1. Validazione: comandi solo per le proprie unità; tutto ciò che è malformato si ignora
   (`Object.hasOwn` sulle direzioni, niente `DIRS['constructor']`).
2. Attacchi simultanei: 1 danno al nemico adiacente. Morti rimossi, il carico cade sulla casella.
3. Movimenti simultanei: annullati se fuori mappa, se due unità si scambiano posto, o se più
   unità finiscono sulla stessa casella (loop finché stabile; chi è fermo non si sposta mai).
   Treni e rotazioni sono permessi.
4. Unità sulla propria base: depositano tutto. Unità senza comando: raccolgono.
5. Spawn: se richiesto, banca ≥ costo e base libera.
6. Ricrescita energia, `tick++`. Fine a `maxTicks`; vince chi ha più energia in banca.

Mappa a simmetria centrale (casella `i` ↔ `n-1-i`), basi in (2,2) e (w-3,h-3).

### Sandbox

- Browser: Worker per bot, 2 s per compilare, 100 ms per tick; se scade → worker terminato,
  bot fermo per il resto del match, errore nel log.
- Node: `node:vm` con `timeout` 100 ms (si riprende dopo un loop infinito). **Non è sicuro per
  codice altrui**: solo uso locale. Commento `shortcut:` nel codice.
- `Math.random` sostituito con rng seedato (seed match × 2 + giocatore) → replay riproducibili.
- Processi esterni: una riga JSON `obs` su stdin → una riga JSON comandi su stdout, stderr = log,
  timeout 1 s (le risposte in ritardo vengono scartate senza disallineare i tick).

### CLI

```
node cli.mjs bots/greedy.js bots/raider.js --games 10 --seed 1
node cli.mjs mybot.js "cmd:python mybot.py" --replay out.json
node cli.mjs a.js b.js c.js --mode ./my-mod.js     # torneo + mod
```
Lati alternati per partita, tabella vittorie/pareggi/errori a fine torneo.

### Arena web

Ctrl+Enter = run, codice salvato in localStorage, avversario a scelta (anche "il tuo stesso
codice"), anteprima mappa al cambio seed, play/pausa/slider/velocità, frecce = tick ±1,
log per tick di entrambi i bot, bottone **"Copia prompt per AI"** (AGENTS.md + tuo codice).

### Test (criteri di accettazione)

- Stesso seed → replay identico (anche con bot che usano `Math.random`)
- Mappa simmetrica
- greedy batte random su 3 seed
- Bot con loop infinito: match finisce, errore "timed out" nel log
- Non si possono comandare unità nemiche; collisioni annullano entrambi i movimenti
- Bot esterno via stdin/stdout funziona (spawn al tick 0)

## Decisioni da prendere (tue)

1. ~~**Nome**~~ deciso il 2026-11-29: **Codebot Arena** (prima "Fucina").
2. **Licenza**: MIT (massima adozione) o AGPL (chi ospita un fork deve restare open).
3. **Lingua del repo**: consiglio README/doc in inglese (più contributori), note interne libere.
4. **Prima modalità originale** dopo Harvest: Radio Silence o Fuel (vedi IDEAS.md).

## Rimandato dalla v0.2 (e perché)

- **Editor nell'arena (CodeMirror/Monaco)**: richiede una dipendenza da CDN. Watch mode + tipi danno
  già il tuo IDE vero; rivalutare se i nuovi utenti restano nel browser.
- **What-if fork** (ri-giocare la partita da un tick con codice nuovo): serve ricostruire anche lo
  stato interno dell'avversario. Il debugger attuale copre il caso di un tick singolo.
- **Share via URL**, **fog of war**, **editor mappe**: passano alla v0.3 insieme alle nuove modalità.
- **Env Python**: scritto ma non provato con Python vero (non installato su questa macchina);
  il protocollo `env.mjs` è testato da Node.

## v0.3 — esito playtest

**Radio Silence** (20 partite per riga, chatter = protocollo semplice + relay della base):

| impostazioni | chatter vince | media chatter | media loner |
|---|---|---|---|
| default (vista 4, densità 12%) | 13/20 | 317 | 292 |
| vista 3, densità 6% | 10/20 | 399 | 382 |
| vista 2, densità 5% | 6/20 | 344 | 370 |

Cosa si è imparato:
- Con il protocollo di esempio la radio dà poco vantaggio. Non dimostra che la modalità non
  funzioni: dimostra che il protocollo è ingenuo. Serve un bot "campione" con protocollo serio per
  capire quanto vale la comunicazione.
- Primo problema emerso: copie dello stesso codice scelgono tutte la stessa casella e si
  bloccano per sempre. È il cuore della modalità (coordinarsi senza memoria condivisa), ma va
  spiegato bene ai nuovi giocatori (fatto in AGENTS.md).
- Le unità esplorano poco: l'energia al centro resta intatta. Possibile ritocco: base con vista
  più ampia, o energia più ricca al centro per premiare chi coordina spedizioni.
- Punteggi ~5 volte più bassi di Harvest: normale con vista limitata, da tenere presente per il
  bilanciamento.

**Fuel** rimandata alla fase 2: misurare il costo del pensiero in modo deterministico richiede di
contare le istruzioni (QuickJS/WASM). Col tempo reale la stessa partita darebbe risultati diversi,
violando il pilastro del determinismo. Il sandbox QuickJS serve comunque per l'online: Fuel arriva
"gratis" dopo.

**Decisione tua:** tenere Radio Silence come seconda modalità ufficiale? Il mio consiglio: sì,
ma prima scrivere un bot campione col protocollo serio (autenticazione, assegnazione dei
compiti) per capire se la comunicazione decide davvero le partite.

## v0.4 — modalità Duel (1v1, decisa il 2026-11-28)

Robot contro robot, tutto programmato prima: durante il match non si controlla nulla, si prevede.

Decisioni prese:
- **Vittoria**: KO o uscita dal ring; a fine tempo vince chi ha più vita (in %).
- **Progetto + codice**: budget di punti tra telaio/corazza, arma, abilità. **Il progetto nemico è
  nascosto**: l'arma avversaria si scopre quando la usa o quando è vicina (pochi metri). Velocità e
  posizione si vedono sempre, quindi si può dedurre il telaio.
- **Grafica 3D** (cambiata da 2D): la fisica resta 2D vista dall'alto (robot su un ring piatto,
  deterministica a interi); il 3D è solo il modo di guardarla. Three.js copiato nel repo come singolo
  file (MIT): niente npm, niente build, funziona offline. Robot costruiti con forme semplici in base
  al progetto (arma visibile), luci, ombre, scintille, telecamera che segue l'azione, barre vita,
  telecronaca automatica. Una vista 2D minima resta per il debug.
- Le modalità oggi esportano `draw(ctx, frame)` per canvas 2D: il Duel esporterà anche una vista 3D,
  e l'arena userà quella quando c'è.

Bozza tecnica:
- Arena continua (non a griglia), ring circolare con bordo da cui si cade, 20 tick/s, 60 s.
- **Fisica a interi** e tabelle trigonometriche nostre: `Math.sin` non è identico tra browser e il
  determinismo è un pilastro.
- Il progetto sta nel file del bot (`const loadout = {...}`), letto e validato a inizio match:
  budget sforato = progetto di default + errore nel log.
- Armi a sasso-carta-forbice: sega (corpo a corpo, alto danno), cannone (distanza, proiettili
  schivabili), ribaltatore (poco danno, spinta forte verso il bordo).
- Comandi per tick: acceleratore, sterzo, fuoco, abilità. Budget CPU più basso (es. 20 ms/tick).
- Dopo la prima versione: tabellone tornei nell'arena, rallentatore sul KO, highlight.

### v0.4 — fatto (2026-11-29)

- `src/modes/duel.js`: ring di raggio 10, 1200 tick a 20 tick/s, fase build al tick 0, sega /
  cannone / ribaltatore, dash / scudo, collisioni con danno da speronata, KO e uscita dal ring,
  30 tick di "outro" dopo la decisione (solo spettacolo, il risultato è già congelato).
- Determinismo: invece della fisica a interi, float con sole `+ - * /` e `Math.sqrt` (esatti per
  IEEE 754) più `sin`/`atan2` nostri; niente `Math.sin` né `**` nella simulazione.
- `web/duel3d.js` + three.js 0.187 in `web/vendor/three/`: robot costruiti dal progetto, scintille,
  scudo, barre vita, telecamera regista che segue lo scontro. Pulsante per la vista 2D di debug.
- Arena: `hud` e `commentary` opzionali per ogni modalità (telecronaca "▸" nel log).
- Sandbox: la risposta del bot è serializzata dentro la vm (un getter trappola non blocca più il motore).
- Bot: `duel-brawler`, `duel-gunner`, `duel-flipper`; tipi `DuelObs`/`DuelCommand`; `test/duel.test.js`.
- Vista **ASCII 3D** (`src/duel-view.js`, un raggio per carattere, ombre e colori): nell'arena (menu
  vista) e nel terminale con `cli.mjs --watch`. Qualsiasi modalità può averla esportando `ascii()`.
- Non fatto: budget CPU ridotto per il Duel, tabellone tornei, rallentatore sul KO.

Playtest (10 partite per coppia): sasso-carta-forbice **perfetto e troppo netto**: sega batte
ribaltatore, ribaltatore batte cannone, cannone batte sega, tutte 10 a 0. Va bene come punto di
partenza (nessuna build dominante), ma un bot più furbo dovrebbe poter ribaltare un matchup
sfavorevole: da verificare scrivendo un bot che si adatta all'arma nemica scoperta.

### Sfida via link — fatto (2026-11-30)

- "Share challenge ⚔" comprime modalità, nome, seed e codice del bot nel link dopo `#c=`
  (deflate + base64url, ~900 caratteri per un bot di 1 KB). Chi lo apre ha l'avversario "⚔ nome".
- Nessun server: la parte dopo `#` non arriva mai a GitHub Pages.
- Sicurezza (best effort): il worker del bot perde fetch/XHR/WebSocket/EventSource/Worker/IndexedDB/
  cache/timer, `eval` e tutti i costruttori `Function` prima che il bot esegua la prima riga; il
  codice con la parola `import` è rifiutato (`import()` è sintassi, non si può cancellare).
  Verificato con un bot ostile: tutto bloccato, nessuna richiesta di rete. Resta: CPU durante il
  match (limitata dal timeout), codice leggibile dall'avversario (servirà il server per nasconderlo).
- Corretto anche: "Load replay" accettava solo replay di Harvest.

## v0.5 — Laboratorio: robot ingegnerizzati (deciso il 2026-11-30)

Decisioni: prima il laboratorio (la classifica online diventa la v0.6, su **GitHub Actions**: iscrizione
con pull request, tornei notturni, classifica e replay su Pages); fisica **2.5D in unità reali**; il
progetto vero **sostituisce** i punti armor/engine/power del Duel.

Obiettivo: un ingegnere e un programmatore che lavorano sullo stesso robot devono avere entrambi
qualcosa di serio da ottimizzare. Ogni numero ha un'unità SI e un significato fisico.

### Il progetto (`design`, JSON nel file del bot)
- **Limite di peso 15 kg**: è l'unico vincolo, come nelle leghe vere. Il budget a punti sparisce.
- **Telaio**: lunghezza, larghezza, altezza (m) e materiale. Massa dal volume delle piastre.
- **Corazza per lato** (fronte, retro, sinistra, destra, sopra): materiale + spessore in mm.
  Materiali con densità, soglia (energia per mm sotto cui il colpo rimbalza) e tenacità (energia per
  mm che la piastra assorbe prima di rompersi): alluminio, acciaio temprato, titanio, UHMW, policarbonato.
- **Trazione**: 2 o 4 ruote motrici, motore da catalogo (Kv, resistenza, corrente massima, massa),
  riduttore (rapporto), ruote (diametro, gomma/schiuma/poliuretano = attrito), posizione delle ruote.
- **Batteria LiPo**: celle in serie (S) e capacità (Ah) → tensione, energia, corrente massima, massa,
  resistenza interna; posizione lungo il telaio (sposta il baricentro).
- **Arma**: nessuna, spinner orizzontale (barra o disco), drum verticale, flipper pneumatico; più un
  **cuneo** (wedge) opzionale sul fronte.

### La fisica (deterministica: solo + − × ÷ √ e trigonometria nostra)
- 20 tick/s per il bot, **10 sottopassi** di fisica per tick (5 ms). Partita: 3 minuti (3600 tick).
- **Motori elettrici veri**: corrente = (tensione applicata − forza controelettromotrice) / resistenza,
  limitata dalla corrente massima; coppia = Kt × corrente. Da qui escono da sole la curva
  coppia/velocità, lo spunto, la velocità massima.
- **Batteria**: tensione che cala con la carica e sotto carico (resistenza interna); corrente totale
  limitata (se la superi, tutti i motori ricevono meno); a carica zero il robot si ferma.
- **Aderenza**: la spinta di ogni lato è limitata da attrito × peso sulle ruote motrici. Con 2 ruote
  motrici il peso dipende dal baricentro rispetto all'asse ruote e al pattino: un ingegnere può
  calcolarlo, il laboratorio lo mostra. Il 4×4 spinge di più ma sterza peggio (strisciamento).
- **Spinner/drum**: momento d'inerzia dalla forma (disco ½mr², barra ⅓mr²), lo spin-up passa dallo
  stesso modello motore + cinghia. Al contatto: "morso" = velocità di avvicinamento × tempo tra due
  denti; l'energia trasferita dipende dal morso. Reazione uguale e contraria sull'attaccante; la
  coppia di spin-up fa ruotare il robot (spinner orizzontale).
- **Flipper**: forza = pressione × area del pistone, energia = forza × corsa; il gas nel serbatoio
  limita il numero di lanci. Lancia in aria l'avversario; serve anche a raddrizzarsi.
- **2.5D**: quota, velocità verticale e rotazione di beccheggio. Un robot che atterra oltre 90° è
  **capovolto**: se le ruote non sporgono da entrambi i lati (diametro ≤ altezza telaio) non guida più.
- **Danni in joule**: colpi e urti producono energia; la piastra del lato colpito la ferma sotto
  soglia, la assorbe fino a rompersi, poi passa all'interno (struttura, 1000 J = 100%).
- **Vittoria**: KO (struttura a zero), fuori dal ring, **count-out** (immobile 10 s: capovolto senza
  raddrizzarsi o batteria scarica); a tempo scaduto vince chi ha più struttura.

### Comandi e sensori
- Comandi: `left`/`right` (motori dei due lati, −1..1) oppure `throttle`/`turn`; `weapon` 0..1
  (giri dello spinner/drum); `fire` (flipper, raddrizzamento).
- Sensori propri completi (tensione, corrente, carica, giri arma, energia, gas, corazze per lato,
  capovolto). Del nemico: posizione, velocità, struttura %, capovolto; l'arma solo quando si vede.

### Il laboratorio (web/lab.html)
- Editor del progetto con tutti i campi, **scheda tecnica** calcolata dal vivo (massa per componente,
  baricentro, peso sulle motrici, velocità massima, spinta, energia arma, tempo di spin-up, autonomia),
  pianta quotata vista dall'alto e anteprima 3D.
- **Banco prova** con la stessa fisica della partita: accelerazione, spinta contro un muro, spin-up
  dell'arma, autonomia della batteria, con grafici.
- Il progetto esce come JSON: si incolla nel bot (`const design = {...}`) o si apre nell'arena.

### Non in questa versione
Temperatura dei motori, danni ai singoli componenti (ruota persa, motore bruciato), martelli/asce,
arena con muri e trappole, giroscopio dello spinner. Candidati per dopo, se il playtest li chiede.

### v0.5 — fatto (2026-12-12)

- `src/duel/`: catalogo parti (`parts.js`), controllo e calcolo del progetto (`design.js`), fisica a
  200 passi/s (`physics.js`), banco prova (`bench.js`), trigonometria deterministica (`math.js`).
  `src/modes/duel.js` ora usa solo questi: via armi a punti, cannone, dash e scudo.
- Laboratorio `web/lab.html`: editor del progetto, massa per componente, scheda tecnica, pianta
  quotata, anteprima 3D, 4 prove al banco con grafici, "Put in my Duel bot" (sostituisce solo
  `const design = {…}` nel bot salvato). Link "Lab 🔧" nell'arena in modalità Duel.
- Bot: `duel-brawler` (4×4 a cuneo), `duel-spinner` (barra orizzontale, nuovo), `duel-flipper`;
  `duel-gunner` eliminato con il cannone. Lo spinner sterza con lo smorzamento su `turnRate` (un 2WD
  gira a ~3 giri/s e senza smorzamento oscillava su sé stesso) e frena in base a dove sarà tra 0,6 s.
- Test: tutti i progetti di esempio sotto i 15 kg, progetto non valido → robot di default con il
  motivo, arma nemica nascosta fino all'uso o sotto i 3 m, nessuna funzione matematica non
  deterministica nella simulazione, banco prova coerente con la scheda tecnica, `replaceDesign`
  (che ora salta un `const design` lasciato in un commento).
- Documenti: sezione Duel di AGENTS.md riscritta dal codice, tipi `DuelDesign`/`DuelObs`/`DuelCommand`.

Playtest (10 partite per coppia, `cli.mjs ... -q`): **lo spinner vince 20 a 0**, brawler 5 vittorie,
flipper 4. Una barra da ~6 kJ contro 1000 J di struttura chiude in uno o due colpi (KO in ~9 s su
180). Da decidere: più struttura o soglie più alte, morso più piccolo, oppure cuneo che toglie il
colpo allo spinner quando entra sotto. Il cuneo oggi alleggerisce le ruote dell'altro ma non
devia l'arma.

## Prossimo passo concreto

Bilanciamento Duel v0.5 (sopra), poi v0.6 classifica su GitHub Actions.
