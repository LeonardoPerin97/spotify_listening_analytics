# Spotify Listening Analytics

Esplora la tua cronologia estesa di Spotify in una pagina interattiva che funziona offline. Python prepara l’archivio e genera il file. Per consultarlo basta un browser recente.

## Aprire e aggiornare la dashboard

Se hai già un progetto, estrai i file dell’aggiornamento nella cartella che contiene `run_pipeline.py`, mantenendo le sottocartelle. Conserva `data/`, `reports/` e la cartella nascosta `.git/`. Poi esegui `python run_pipeline.py`. Il programma riutilizza le miniature disponibili in `data/covers/`.

Per consultare un report già generato, apri `reports/spotify_dashboard.html` con un doppio clic. La pagina funziona offline. Conserva sul tuo computer i JSON, i dati elaborati, le copertine e i report personali.

## Prima installazione

1. Installa Python 3.9 o successivo. La versione usata nelle verifiche è Python 3.12. Consigliamo un ambiente virtuale.

   | Sistema | Creazione | Attivazione |
   | --- | --- | --- |
   | Windows PowerShell | `py -m venv .venv` | `.\.venv\Scripts\Activate.ps1` |
   | macOS e Linux | `python3 -m venv .venv` | `source .venv/bin/activate` |

2. Esegui `python -m pip install -r requirements.txt`. L’installazione richiede accesso ai pacchetti Python.
3. Richiedi la **Cronologia di ascolto estesa** (*Extended Streaming History*) dalle [impostazioni della privacy del tuo account Spotify](https://www.spotify.com/it/account/privacy/). Il riepilogo ordinario dell’account ha un formato diverso.

   Quando ricevi l’archivio, estrai i file JSON e copiali in `data/raw/`. Puoi mantenere le sottocartelle. Cerca nomi come `Streaming_History_Audio_0.json` e `Streaming_History_Video_0.json`.

4. Avvia la pipeline.

```sh
python run_pipeline.py
```

Il comando aggiorna solo le fasi necessarie e apre `reports/spotify_dashboard.html`. Puoi eseguire di nuovo lo stesso comando dopo aver sostituito i JSON. Tieni separati gli export completi di date diverse, perché record simili possono essere distinti.

Con lo ZIP originale puoi saltare l’estrazione dei JSON e indicare il percorso a ogni importazione.

```sh
python run_pipeline.py "data/raw/export.zip"
```

Se PowerShell blocca l’attivazione, puoi usare direttamente `.\.venv\Scripts\python.exe` al posto di `python` nei comandi. I percorsi facoltativi relativi partono dalla cartella del terminale. Le cartelle predefinite dipendono dalla posizione degli script.

### Prova senza dati personali

```sh
python tests/make_demo.py
```

Apri `reports/demo.html`. I 361 eventi fittizi includono 324 riproduzioni oltre i 30 secondi (89,8%). La prova usa una cartella temporanea e lascia invariato il report personale.

## Come vengono riconosciuti gli artisti

Le grafie che differiscono solo per maiuscole e minuscole vengono unite se appartengono allo stesso profilo Spotify o, in mancanza di una verifica completa, condividono un URI brano senza conflitti. I profili verificati con ID diversi restano separati. La stessa regola vale per le schede, le classifiche, le sessioni e i conteggi di album e brani.

Consulta `reports/identita_artisti.csv` per vedere le decisioni. Le corrispondenze verificate sono in `data/processed/profili_artisti.json`. La [guida alle identità degli artisti](docs/IDENTITA_ARTISTI.md) spiega come controllarle e aggiungere un profilo. Il programma funziona anche senza questo archivio e non effettua richieste a Spotify.

## Come vengono contati i brani

La stessa canzone può avere URI diversi come singolo e come traccia di un album. La dashboard confronta i titoli ignorando maiuscole, accenti, punteggiatura, apostrofi, parentesi e spazi. Conserva le parole tra parentesi. Per esempio, “Luce (Live)” e “Luce - Live” possono coincidere, mentre “Luce” rimane distinta.

Per unire le edizioni devono coincidere anche l’artista dell’album e i nomi degli artisti accreditati. Restano attivi i controlli sulla versione e sulle durate. La grafia mostrata proviene dall’URI più riprodotto nell’intero storico. I conteggi per album e artista usano gli eventi originali.

**Per attivare il confronto tra URI diversi** conserva il file personale `data/processed/crediti_brani.json` nella cartella indicata. I sorgenti pubblici lo escludono. Se mancano i crediti, gli URI interessati restano separati. Esegui `python run_pipeline.py` e apri `reports/identita_brani.csv` per controllare i gruppi. La pipeline aggiorna le stime delle durate dai JSON originali e non scarica i crediti.

La [guida al riconoscimento dei brani](docs/IDENTITA_BRANI.md) spiega come leggere il registro, aggiungere nuovi crediti e verificare le separazioni.

## Copertine nelle classifiche e nella scheda artista

In **Classifiche** seleziona **Album** o **Brani**. Accanto alla posizione trovi la copertina, il titolo e il nome dell’artista. Seleziona il nome per aprire la scheda. Anche il PNG della classifica include le miniature.

Apri **Artisti → Scheda artista**. Ogni brano mostra la copertina e il titolo dell’album. Se le date selezionate comprendono più anni, trovi anche gli ascolti anno per anno. La barra orizzontale confronta il totale con la prima posizione della stessa classifica. Il verde scuro evidenzia l’anno migliore di ogni brano. Il filtro del periodo e **Distribuzione per** aggiornano anche i grafici annuali.

Per ciascun brano si usa l’edizione con più riproduzioni nel periodo. A parità contano prima il tempo ascoltato e poi la riproduzione più recente. La scelta resta la stessa passando da riproduzioni a minuti.

La dashboard è autonoma. Il comando abituale `python run_pipeline.py` incorpora le miniature già disponibili e funziona senza Internet. Se manca un’immagine, compare un’icona a forma di disco.

### Scaricare e aggiornare le copertine

Dalla cartella del progetto, dopo aver preparato lo storico, puoi cercare le copertine dei primi 500 album per riproduzioni. Il secondo comando incorpora le nuove immagini nel report.

```powershell
python run_pipeline.py --covers top 500 --covers-only
python run_pipeline.py
```

Per controllare l’avanzamento usa `python run_pipeline.py --covers status`. Puoi interrompere il download con Ctrl+C e riprenderlo con `python run_pipeline.py --covers resume --covers-only`.

**Se MusicBrainz continua a rispondere con HTTP 503**, premi Ctrl+C una volta e attendi il salvataggio. Riprendi lo stesso lotto senza interrogare MusicBrainz.

```powershell
python run_pipeline.py --covers resume --wikidata --covers-only
```

L’opzione `--wikidata` vale per il singolo avvio. Entrambe le modalità usano Cover Art Archive per le immagini. A fine download esegui `python run_pipeline.py` e ricarica la dashboard se era già aperta.

La ricerca online è facoltativa. A seconda della fonte invia nomi degli artisti, titoli degli album, identificativi o nomi dei file. Le date, i conteggi e le durate restano sul computer. Conserva localmente la cartella `data/covers/`, esclusa da Git.

Nella [guida alle copertine](docs/COPERTINE.md) trovi tutti i comandi, le regole di abbinamento, le immagini personali, la gestione delle pause e la mappa del codice.

## Come leggere la dashboard

| Sezione | Cosa puoi fare |
| --- | --- |
| Panoramica | Consulta minuti, riproduzioni e giorni attivi, oltre alle tre schede dedicate ad artisti, brani e album distinti. Sotto le riproduzioni trovi numero e percentuale degli ascolti oltre 30 secondi. Sotto le statistiche delle riproduzioni trovi durata e numero di ascolti per sessione. Apri un nome per vederne il profilo. |
| Nel tempo | Scegli totale o media giornaliera. Confronta la serie giornaliera con le medie mobili a 7, 30 e 365 giorni sullo stesso grafico e consulta la media giornaliera per mese dell’anno. |
| Abitudini | Esplora la media degli ascolti per giorno e ora e consulta le sequenze di giorni attivi. |
| Diversità | Esplora scoperte, riascolti, quota Top 10 e somiglianza tra anni. Apri il dettaglio della Top 10 per leggere le quote di ciascuna posizione. |
| Classifiche | La classifica si aggiorna mentre modifichi Top N. Puoi confermare anche con Invio. |
| Artisti | Cerca un artista, evidenzia un nome nel grafico temporale o esplora intensità e costanza settimanale. In Mostra dati trovi anche minuti totali e giorni di ascolto. Il confronto segue i primi tre finché non cambi la selezione a mano. |

Anno e mese si applicano subito. Per le date personalizzate usa **Applica** o Invio. **Annulla** ripristina le date applicate. Entrambi gli estremi sono inclusi. Lo zoom agisce solo sul grafico. La selezione corrente rimane in memoria fino al ricaricamento della pagina.

Le tabelle scorrono fino all’ultima riga senza cambi di pagina. I CSV analitici includono l’intera selezione, con date, fuso e intestazioni. Il PNG include titolo e periodo.

## Struttura del progetto

| Percorso | Contenuto |
| --- | --- |
| `run_pipeline.py` | Unico file Python nella radice. Avvia il programma. |
| `spotify_analytics/` | Moduli Python per importazione, identità dei brani, copertine, generazione e aggiornamento |
| `analytics_assets/` | Modello HTML, stili e interfaccia JavaScript |
| `data/` | JSON originali, dati elaborati, crediti locali e copertine |
| `reports/` | Dashboard e registri dei brani e degli artisti |
| `docs/` e `tests/` | Guide e controlli automatici |

## Comandi facoltativi

| Esigenza | Comando |
| --- | --- |
| Aggiornare senza aprire il browser | `python run_pipeline.py --no-open` |
| Rielaborare anche a parità di input | `python run_pipeline.py --force` |
| Usare UTC per tutte le date | `python run_pipeline.py --timezone UTC` |
| Partire da una cartella esterna | `python run_pipeline.py "percorso/cartella"` |
| Preparare i dati separatamente | `python -m spotify_analytics.prepare_history "data/raw" --output "data/processed"` |
| Generare dal database specificato | `python -m spotify_analytics.build_dashboard "data/processed/streaming_history_musicale.sqlite3" --output "reports/da_db.html"` |

Il lanciatore preferisce il CSV al database. Il preparatore diretto ammette `--keep-exact-duplicates`. Per conservare quella scelta usa poi `python -m spotify_analytics.build_dashboard`. Una nuova preparazione standard rimuoverà di nuovo i duplicati integrali. L’opzione `--output` è disponibile nei due script di fase.

## Risultati e riservatezza

In `data/processed/` trovi `streaming_history_musicale.csv`, `streaming_history_musicale.sqlite3`, `durate_brani.json` e `report_verifica.json`. Esamina i conteggi della diagnostica dopo ogni importazione. Se manca lo stato o cambia la sorgente, la pipeline conserva gli elaborati di origine incerta in una sottocartella `precedenti_*` prima di sostituirli. Una generazione fallita lascia disponibile l’ultima versione valida. Il solo HTML può essere riaperto anche senza sorgenti, ma in quel caso il lanciatore non può verificarne l’aggiornamento.

**L’HTML personale contiene la cronologia incorporata.** Conserva localmente HTML, esportazioni, JSON, copie di sicurezza e database. Prima di pubblicare controlla `git status --short` e `git ls-files`. Le esclusioni Git non rimuovono file già versionati. Per pubblicare il progetto usa soltanto i sorgenti, la documentazione e i test.

## Guide

- [Identità degli artisti](docs/IDENTITA_ARTISTI.md)
- [Identità dei brani](docs/IDENTITA_BRANI.md)
- [Copertine degli album](docs/COPERTINE.md)
- [Metodologia e formule](docs/METODOLOGIA.md)
- [Architettura, dati e modifiche al codice](docs/ARCHITETTURA_E_FUNZIONI.md)
- [Interfaccia e accessibilità](docs/INTERFACCIA.md)
- [Test e riproducibilità](docs/VERIFICHE.md)
