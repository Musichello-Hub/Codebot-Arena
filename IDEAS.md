# Idee — banca idee per Codebot Arena

Brainstorm grezzo, ordinato per area. ⭐ = le mie scelte da fare per prime (motivo in fondo).

## 1. Modalità di gioco (ognuna è una mod)

- **Harvest** ⭐ — modalità base: raccogli energia, depositala alla base, combatti. Spawnare costa
  punti → ogni unità è una scommessa economica. Semplice da capire, profonda da ottimizzare.
- **Radio Silence** ⭐ — fog of war + le unità *non* condividono memoria: comunicano solo via
  "segnali radio" con banda limitata (es. 16 byte/tick, portata limitata, intercettabili dal nemico).
  Il giocatore deve *progettare un protocollo di comunicazione*. È la modalità più "da developer"
  che esista, e non l'ho vista fatta bene altrove.
- **Fuel** ⭐ — il tempo CPU è una risorsa di gioco: ogni tick hai un budget di istruzioni (misurato
  in modo deterministico via WASM/QuickJS). Calcoli di più → unità più lente / meno energia.
  "Pensare costa": premia algoritmi efficienti, non solo intelligenti.
- **Heist** — cattura la bandiera asimmetrica: uno attacca, uno difende, poi si scambiano.
- **Exchange** — economia a order book tra bot: produci risorse diverse e commercia con gli
  avversari (solo valuta di gioco). Premia strategie di mercato, bluff, arbitraggio.
- **Parliament** — free-for-all a 4 con messaggi strutturati tra bot (proposte di alleanza,
  minacce, tradimenti). Terreno naturale per bot con LLM dentro.
- **Puzzle / Kata** — scenari single-player con obiettivo e test (stile Advent of Code). Onboarding
  perfetto: impari l'API risolvendo 10 livelli prima di affrontare umani.
- **Mutators settimanali** — stessa modalità, una regola cambiata (energia doppia, unità fragili,
  mappa 64×64). Rompe le meta-strategie, tiene vivo il ladder.

## 2. "Trainare" il bot

- **Gym environment** ⭐ (Python + JS) sopra il protocollo JSON: chi vuole fa RL con
  PyTorch/Stable-Baselines senza toccare il motore.
- **Self-play league**: il tuo bot gioca contro le sue versioni passate ("ghost") automaticamente.
- **Evoluzione nel browser**: esponi parametri (`// @param aggressivita 0..1`), il gioco lancia
  un algoritmo genetico e mostra live come migliorano. Training visibile anche per chi non fa ML.
- **Dataset di replay pubblici** (JSON) → imitation learning, analisi con pandas/notebook.
- **Curriculum**: scenari di allenamento (difendi la base, raccogli con 1 unità, ecc.).
- **Test di gameplay**: `expect(bot).toWinAgainst('raider', { seeds: 50, rate: 0.7 })`.
- **Leghe separate**: "Hand-crafted" (limite dimensione codice, es. 64 KB) e "Unlimited"
  (reti neurali, pesi grossi). Nessuno si sente schiacciato da chi ha una GPU.

## 3. Paradiso del developer

- **CI per il tuo bot** ⭐ — GitHub Action ufficiale: a ogni PR fa giocare la nuova versione
  contro la vecchia su 200 seed e commenta "win-rate +4.2% (p=0.01)". Killer feature.
- **Submit via git tag** ⭐ — `git tag v12 && git push --tags` → il ladder prende il bot dal repo.
  Il tuo bot è un repo, con storia, branch, fork.
- **Time-travel debugger**: pausa al tick 147, vedi l'`obs` esatto che il bot ha ricevuto,
  modifica il codice e **ri-gioca da quel tick** ("what-if fork" del replay). Possibile solo
  perché il motore è deterministico.
- **A/B test**: confronta due versioni sugli stessi 500 seed, con statistica seria.
- **Profiler per tick**: quale tick ha mangiato il budget, flamegraph.
- **CLI `codebot`**: `new`, `test`, `match`, `tournament`, `submit`, `replay --ascii` (replay nel
  terminale).
- **Estensione VS Code**: autocomplete dei tipi dell'osservazione, run match con un tasto, replay
  in un pannello.
- **Tutto è dato**: mappe JSON, modalità JS, skin CSS/sprite, replay JSON. Niente di chiuso.
- **Badge README** con il rating live del tuo bot.
- **API pubblica del ladder** + webhook ("il tuo bot ha perso 5 di fila" su Discord).

## 4. AI

- **AGENTS.md** ⭐ — una sola doc dell'API scritta per umani *e* modelli. Bottone "Copia prompt
  per AI" nell'arena: incolla in Claude/ChatGPT/modello locale e chiedi miglioramenti.
- **Server MCP del gioco** ⭐ — tool `run_match`, `get_replay`, `submit_bot`, `list_opponents`.
  Un agente AI (Claude Code o altri) può iterare sul bot da solo: scrive, testa, guarda il replay,
  corregge.
- **Agent League** — classifica dove competono *agenti AI autonomi* che migliorano il proprio
  bot tra un match e l'altro. Umani vs agenti su leaderboard separate e confrontabili. Molto
  attuale, ottimo per far parlare del progetto.
- **"Perché ho perso?"** — riassunto del replay passato a un LLM che spiega l'errore chiave.
- **Generatore di mod** — descrivi una modalità a parole, l'AI scrive il file, la test suite
  (determinismo, simmetria, niente crash) deve passare prima che sia giocabile.
- **Telecronista AI** dei replay (testo, magari voce) per gli highlight.
- **Bring-your-own-key + Ollama**: nessuna AI obbligatoria, nessun costo per il progetto.

## 5. Community e meta

- **Stagioni** con regole votate via GitHub Discussions/PR: la community *modifica il gioco*
  letteralmente.
- **Code reveal** a fine stagione: i bot top diventano open source → si impara dai migliori.
- **Albero genealogico dei bot**: "questo bot è un fork di X" — chi ha ispirato chi.
- **Boss bot**: bot ufficiale fortissimo, bounty/badge per chi lo batte.
- **Tornei live** con replay viewer per lo streaming, rilevamento automatico degli highlight.
- **Classifiche per linguaggio**: miglior bot in Rust, in Python, in Go…

## 6. Scelte tecniche consigliate

- **Arena web statica su GitHub Pages**: si gioca senza installare nulla, costo zero.
- **Server online accetta solo JS (QuickJS-wasm) e moduli WASM**: sicuro, deterministico, con
  misurazione CPU esatta (serve anche per la modalità Fuel). Rust/Go/C/AssemblyScript compilano
  in WASM. Il protocollo stdin/stdout resta per uso locale e training.
- **Backend piccolo**: Node + SQLite all'inizio, una VPS economica. Scalare dopo, se serve.
- **Zero dipendenze nel core**: chiunque clona e gioca in 10 secondi.

## 7. Sostenibilità (senza tradire l'open source)

GitHub Sponsors / Open Collective, skin cosmetiche fatte dalla community, nessun pay-to-win,
nessun vantaggio a pagamento sul ladder. Mai.

## Perché le ⭐

1. **Harvest** — serve una modalità semplice per validare tutto il resto (motore, sandbox, UI).
2. **Gym + protocollo JSON** — copre "trainare" dal giorno uno, con poco codice.
3. **AGENTS.md + MCP** — costo minimo, e rende il gioco "AI-native" davvero.
4. **CI per il bot + submit via git** — trasforma il gioco in workflow da developer vero; è
   il motivo per cui un dev lo preferirebbe ad altri giochi di programmazione.
5. **Radio Silence / Fuel** — le due idee più originali: danno identità al progetto. Da
   prototipare dopo Harvest per vedere quale diverte di più.
