# Piano di lavoro

Obiettivo dei prossimi mesi, a tappe. Ogni tappa finisce con qualcosa di giocabile.

## Timeline indicativa

| Quando | Tappa | Risultato |
|---|---|---|
| ✅ Fatto 2026-11-28 | **v0.1 core locale** | Match tra bot JS in browser e CLI, replay, test. Repo pubblico su GitHub. |
| ✅ Fatto 2026-11-28 | **v0.2 dev tools** | Watch mode (il tuo IDE), tipi per autocomplete, debugger a tick, save/load replay, env Python, GitHub Pages, scambi di posto permessi. |
| Mese 2 | **v0.3 seconda modalità** | Prototipi Radio Silence e Fuel, playtest, se ne tiene una. |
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

1. **Nome** definitivo (controllare GitHub/npm/dominio). "Fucina" è provvisorio.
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

## Prossimo passo concreto

v0.3: prototipare Radio Silence e Fuel (IDEAS.md) come mod, playtest, tenerne una.
