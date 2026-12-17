# Verifica della dashboard

## Riprodurre il controllo

Usa un ambiente virtuale e installa le dipendenze del README. Parti dalla cartella del progetto. Le prove automatiche usano esclusivamente dati fittizi, salvo quando passi un percorso HTML al controllo browser.

```sh
python -m unittest discover -s tests -v
node tests/test_dashboard.cjs
python tests/make_demo.py
```

Il primo comando esegue test unitari e di integrazione. Node verifica i calcoli senza browser e senza pacchetti npm aggiuntivi. La demo genera un HTML separato con nomi fittizi, un titolo lungo, virgolette, accenti e un punto e virgola. Si attendono 361 eventi, 27.010.000 millisecondi, 324 eventi oltre 30 secondi e 36 di esattamente 30 secondi. Il 2 gennaio 2023 è vuoto e il 3 gennaio contiene soltanto una riproduzione breve.

### Browser facoltativi per lo sviluppo

```sh
python -m pip install playwright
python -m playwright install chromium firefox
python tests/check_browser.py
```

Per Firefox usa `BROWSER=firefox python tests/check_browser.py` su Linux o macOS. In PowerShell esegui `$env:BROWSER = "firefox"` e poi `python tests/check_browser.py`. Per tornare al controllo Chromium assegna `"chromium"` alla variabile. Puoi indicare un eseguibile Chromium compatibile con `CHROMIUM_PATH`.

Lo script usa un contesto offline, controlla errori JavaScript e tentativi di connessione HTTP, scarica temporaneamente CSV e PNG e simula azioni su filtri, tabelle, grafici e tastiera. Con `python tests/check_browser.py reports/spotify_dashboard.html` la prova è adatta a uno storico esteso con più anni, almeno 200 artisti, ascolti nel primo giorno. Per archivi piccoli usa la demo come prova di riferimento.

### Prova da un’altra cartella

Con l’ambiente virtuale attivo, sostituisci il percorso con quello reale del progetto. Lo script demo usa sempre il proprio percorso per individuare i moduli.

```sh
cd ..
python "spotify-listening-analytics/tests/make_demo.py"
python "spotify-listening-analytics/tests/check_browser.py"
node "spotify-listening-analytics/tests/test_dashboard.cjs"
```

## Controlli incrociati sui dati personali

Dopo la preparazione, genera due report con lo stesso fuso e la stessa installazione Plotly.

```sh
python -m spotify_analytics.build_dashboard data/processed/streaming_history_musicale.csv --output reports/da_csv.html
python -m spotify_analytics.build_dashboard data/processed/streaming_history_musicale.sqlite3 --output reports/da_db.html
python -c "from pathlib import Path; from spotify_analytics.history_schema import digest; print(digest(Path('reports/da_csv.html')) == digest(Path('reports/da_db.html')))"
```

Il risultato atteso è `True`. Se le impronte differiscono, confronta anzitutto fuso, versione Plotly, modifiche al CSV e corrispondenza delle impronte con il JSON diagnostico. La verifica di parità non sostituisce il controllo degli scarti. Confronta anche i millisecondi e le righe con `output` nel report di verifica.

## Controlli del riconoscimento dei brani

`tests/test_track_identity.py` verifica la normalizzazione dei titoli, la grafia visualizzata, il cambio di titolo dello stesso URI, i nomi degli ospiti, l’ordine dei crediti, i dati mancanti, le versioni, la finestra di 250 ms e la soglia stretta di 3 secondi. Controlla anche che un’edizione senza durata non colleghi due registrazioni incompatibili. I test di integrazione verificano gli scarti Audio, il riuso delle stime, la rigenerazione del registro e il recupero dopo errori.

In JavaScript si controllano la somma delle colonne annuali e la scelta della copertina anche quando più URI condividono un album. Il test nel browser verifica che ogni URI sia presente una volta sola e che sull’intero archivio i riascolti siano pari alle riproduzioni meno i brani distinti.

I test in `tests/test_artist_identity.py` coprono il confronto tra profili verificati, gli URI condivisi, i conflitti tra più grafie, gli archivi non validi e la protezione del CSV. I test di integrazione controllano la rigenerazione dei due registri e la conservazione dei dati originali. Una prova sulle copertine controlla il riuso della miniatura di una grafia precedente senza accesso alla rete.

Le prove del download in `test_album_covers.py` e `test_cover_jobs.py` usano servizi simulati. Controllano la ripresa dopo sei 503, il rispetto di attese di 300 secondi, l’arresto dopo errori persistenti e il salvataggio delle pause lunghe. Verificano la ripresa delle pagine di una discografia, il rifiuto degli abbinamenti ambigui, la provenienza delle immagini, il recupero dei lotti interrotti e la lettura dello stato senza richieste. Queste prove non misurano la velocità dei servizi reali.

I test in `test_wikidata_covers.py` simulano la ripresa con MusicBrainz in pausa, il successivo ritorno alla ricerca ordinaria, le ambiguità, le risposte vuote e i 404 con ID già noto. Controllano che la modalità alternativa non contatti MusicBrainz, che la richiesta dei cataloghi escluda titoli e dati di ascolto e che la stima del tempo si fermi in presenza di errori.

I test in `test_cover_compatibility.py` verificano le funzioni pubbliche del pacchetto, il nome esatto di una miniatura con accenti, il riuso tramite alias e la ripresa di un lotto con l’ultima riga del registro troncata. Verificano anche la lettura delle pause senza modificare i file e la conversione proporzionale alla dimensione impostata in `config.py`. La [guida alle copertine](COPERTINE.md) indica come eseguire le sole prove di questi moduli.

Il test del browser verifica miniature e collegamenti nelle classifiche di brani e album, il ritorno dalla scheda artista, l’esportazione PNG, le dimensioni su schermi piccoli e la Top 5 in Panoramica. Il test JavaScript confronta anche le regole per le edizioni e gli indicatori della scheda artista.

**Verifica del 17 dicembre 2026.** Superati 92 test Python e 29 gruppi JavaScript. In Chromium 158, con la rete disattivata, la demo e lo storico esteso hanno superato le verifiche di navigazione, filtri, controlli, tabelle ed esportazioni. Le nuove prove coprono i dettagli temporali nei cinque raggruppamenti, le fasce orarie, le scoperte con e senza ascolti successivi e la scelta delle copertine. Il controllo sulle barre verifica il riempimento uniforme e la selezione tramite bordo. L’aggiornamento applicato a una copia della versione precedente ha prodotto lo stesso HTML a parità di dati e copertine.

**Verifica del 16 dicembre 2026.** Dopo la riorganizzazione di `spotify_analytics/covers/` sono passati 92 test Python e 25 gruppi di test JavaScript. In Chromium 158 sono state verificate offline la demo e la dashboard dello storico esteso. Con gli stessi dati e le stesse miniature, l’HTML rigenerato e l’output di `--covers status` sono identici byte per byte ai risultati precedenti.

**Verifica del 15 dicembre 2026.** Superati 71 test Python e 23 gruppi di test JavaScript. Percorso offline completato su demo e storico esteso in Chromium 158. I due formati dello stesso import hanno prodotto pagine HTML identiche. Le prove precedenti sono riportate sotto con la rispettiva data.

## Esito delle prove del 14 dicembre 2026

Ambiente Linux, Python 3.12.16, Plotly 6.9.0, tzdata 2026.6, Node 24.24.0, Playwright 1.62.0. Browser in modalità senza interfaccia grafica.

| Prova | Risultato |
| --- | --- |
| Python | 31 test superati. Inclusi processi reali, sorgenti retrodatate, copie manuali, URI vuoto, risultato senza musica, rollback, output di fusi diversi e segnaposto nei metadati. |
| JavaScript | 14 gruppi superati. Inclusi soglia, anni bisestili, giorni a zero, parità, quota Top 10, compresenze, quadranti e selezione automatica. |
| Chromium 158 | Percorso offline completato su demo e archivio esteso. CSV con BOM e campi complessi, PNG, cambio larghezza, tastiera, filtri, zoom, ritorno e ricerca. |
| Firefox 153 | Percorso offline completato sull’archivio esteso. Nessuna richiesta HTTP né errore JavaScript osservato. |
| Adattamento | In Chromium, 8 viste a 320, 390, 1.024 e 1.440 px. Nessuna eccedenza orizzontale dell’intera pagina nei 32 casi. Le tabelle ampie scorrono nel proprio contenitore. |
| Dati | Sullo stesso export CSV e SQLite prodotti coincidono byte per byte con le versioni di riferimento. Identico anche l’HTML ottenuto dalle due sorgenti con la nuova versione. |

### Esempi di riferimento

- Per 29.999, 30.000 e 30.001 ms si attendono un solo evento oltre 30 secondi (33,3%) e 1,5 minuti totali.
- Per due artisti con 90 s e 10 s le quote per posizione sono 90% e 10% usando il tempo. Per numero di riproduzioni le due quote sono entrambe del 50%.
- Una pausa stimata di 30 minuti esatti avvia una nuova sessione.
- Con 30 giorni di calendario si possono calcolare 24 medie a 7 giorni e una a 30 giorni. La media a 365 giorni resta assente.

## Controlli prima di distribuire una modifica

1. Apri la demo a 1.440 e 390 px, poi passa a 320 e 1.024 senza ricaricare. Verifica visivamente che testi lunghi, indicatori, legenda e pulsanti rimangano leggibili.
2. Cambia più volte anno e mese, controlla gli intervalli parziali e prova date invertite. Ripeti con finestre di 1, 7, 30 e 365 giorni.
3. Da una riga oltre la centesima della tabella di una classifica apri un artista e torna indietro. Verifica il focus e lo scorrimento. Ripeti dai quadranti.
4. Controlla intestazioni, titoli dei PNG e numero di righe nei CSV. Verifica che il pacchetto da distribuire non includa dati, cartelle di backup o report generati.
5. Le prove automatiche non coprono dispositivi fisici, tecnologie assistive o test di comprensione con nuovi utenti. Per una verifica d’uso chiedi di confrontare due anni, trovare un artista e spiegare la differenza tra quota Top 10 e quota di riascolti.
