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

`test_cover_direct.py` verifica la lettura del catalogo compresso, la ripresa del download, SHA-256 e la conservazione di un database valido dopo errori. Controlla che il catalogo includa pubblicazioni mai ascoltate, che sia aggiornabile senza storico e che una versione identica eviti un nuovo download. Verifica le soglie 3/4 e 5/6, i duplicati, le versioni speciali, i formati personali e gli album omonimi. Controlla il passaggio al prossimo candidato dopo un fronte assente o illeggibile, la ricerca per edizione via API e la rivalutazione al cambio dei candidati.

`test_album_covers.py` e `test_cover_jobs.py` simulano HTTP 503, il recupero dopo due errori, la sospensione dopo tre, il rispetto di `Retry-After` e la lettura dello stato offline. La ripetizione del comando dopo Ctrl+C controlla le immagini già salvate e ricalcola la Top anche dopo nuovi ascolti. Si verificano il limite per esecuzione e il mancato invio di richieste duplicate dopo HTTP 404. La velocità dei servizi reali dipende dalla rete.

Le prove in `test_personal_covers.py` verificano i file per titolo e ID, gli alias, gli URI alternativi, le regole CSV e i conflitti. `test_integration.py` controlla che aggiunta, sostituzione e rimozione delle immagini aggiornino l’HTML mantenendo intatti i dati e i download. Per le scoperte si verificano anche le tre metriche, i due intervalli di conteggio, le somme delle barre, la stabilità del primo ascolto e il CSV dei minuti. Il controllo nel browser ricalcola dai singoli eventi le tre quote Top 10 per anno e per indicatore e le confronta con i valori visualizzati.

`test_cover_storage.py` verifica la formattazione dei JSON, il consolidamento dei progressi, la protezione degli indici danneggiati e la conservazione dei file esterni all’indice. Verifica inoltre la conservazione del catalogo locale, i nomi riservati, i conflitti di maiuscole e i percorsi fuori dall’archivio. I casi Windows sono simulati su Linux.

I test in `test_cover_compatibility.py` verificano le funzioni pubbliche del pacchetto, la codifica dei nomi con accenti, il riuso tramite alias e la ripresa di un lotto con l’ultima riga del registro troncata. Verificano anche la lettura delle pause senza modificare i file e la conversione proporzionale alla dimensione impostata in `config.py`. La [guida alle copertine](COPERTINE.md) indica come eseguire le sole prove di questi moduli.

`tests/test_cover_jobs.py` simula le risposte MusicBrainz e controlla il numero di richieste, i formati secondari e il recupero del formato dopo un errore con ID già noto.

`tests/test_album_choice.py` verifica la priorità tra album, EP e singolo, la precedenza delle correzioni personali, le soglie sulle pubblicazioni, le edizioni speciali, i conflitti, l’assenza di modifiche agli eventi e il catalogo facoltativo. Le prove d’integrazione controllano la rigenerazione dopo aggiunta, aggiornamento o rimozione di SQLite, modifiche al catalogo personale o al solo formato nell’indice e la conservazione del report quando il file è danneggiato. In JavaScript si verificano anche il sottotitolo con periodo ristretto, la precedenza delle regole manuali e la copertina di riserva.

Le prove sui percorsi verificano i caratteri vietati da Windows, i nomi riservati, le collisioni, le edizioni raggruppate e la lettura delle immagini salvate nei percorsi suggeriti dal CSV.

I test delle foto personali verificano il riconoscimento delle grafie associate, la gestione dei file duplicati e la rigenerazione del report quando si aggiunge o rimuove una foto. In JavaScript si controllano la precedenza della foto, la scelta dell’album con più riproduzioni fra quelli con copertina e il ricorso all’intero storico.

Il test del browser verifica miniature e collegamenti nelle classifiche di artisti, brani e album, il ritorno dalla scheda artista, l’esportazione PNG, le dimensioni su schermi piccoli e la Top 5 in Panoramica. Il test JavaScript confronta anche le regole per le edizioni e gli indicatori della scheda artista.

## Verifiche automatiche

I test nel browser controllano la navigazione offline, i filtri, le tabelle, le esportazioni e la resa su schermi di diverse larghezze. Per ogni modifica esegui i test Python, quelli JavaScript e le prove di navigazione con la demo. Se hai un archivio esteso, ripeti il controllo sul report completo.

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
