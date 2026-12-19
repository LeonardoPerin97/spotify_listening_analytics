# Spotify Listening Analytics

Esplora la tua cronologia estesa di Spotify in una pagina interattiva che funziona offline. Python prepara l’archivio e genera il file. Per consultarlo basta un browser recente.

## Aprire e aggiornare la dashboard

Dalla cartella del progetto esegui `python run_pipeline.py`. Il programma riutilizza le miniature disponibili in `data/covers/`.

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

In **Classifiche → Artisti** ogni nome ha una miniatura circolare. La dashboard usa la foto personale dell’artista, se presente. Altrimenti sceglie l’album con più riproduzioni fra quelli con una copertina disponibile nel periodo. Se nessuno ha una copertina, estende la ricerca all’intero storico dello stesso artista. La stessa scelta vale per le Top 5 di Panoramica e Nel tempo e per il PNG della classifica.

In **Album** e **Brani** accanto alla posizione trovi la copertina quadrata, il titolo e il nome dell’artista. Seleziona il nome per aprire la scheda.

Apri **Artisti** e cerca il nome che ti interessa. Ogni brano mostra la copertina e il titolo dell’album. Se le date selezionate comprendono più anni, trovi anche gli ascolti anno per anno. La barra orizzontale confronta il totale con la prima posizione della stessa classifica. Il filtro del periodo e **Distribuzione per** aggiornano anche i grafici annuali.

**Album, EP e singoli.** Per un brano già unificato la dashboard preferisce l’album in studio, poi l’EP, poi il singolo. Per esempio, con 20 ascolti del singolo e 3 dell’EP, il brano mostra l’EP e conta 23 riproduzioni. Nella classifica degli album i 20 ascolti restano sul singolo e i 3 sull’EP.

La scelta usa l’intero storico. Un EP richiede un formato esplicito. La dashboard legge direttamente il catalogo SQLite anche prima di scaricare le immagini. Se il formato è univoco basta un brano. Per stimare un album servono 6 brani distinti in totale, oppure 4 se l’unica alternativa nel catalogo è un singolo omonimo. Le correzioni in `data/covers/release_types.json` restano facoltative e hanno la precedenza. Vedi le [regole di scelta](docs/COPERTINE.md#album-di-riferimento) per i casi dubbi e le immagini mancanti.

La dashboard è autonoma. Il comando abituale `python run_pipeline.py` incorpora le miniature già disponibili e funziona senza Internet. Se manca un’immagine, compare il simbolo dell’artista o del disco.

### Dove trovare le copertine scaricate

Le miniature scaricate sono in `data/covers/downloaded/Artista/Album.webp`. Per esempio, trovi `data/covers/downloaded/Linkin Park/From Zero.webp`. Il comando `python run_pipeline.py --covers status` mostra quante copertine sono disponibili senza collegarsi a Internet.

**Conserva anche `data/covers/cache/covers.json`**. Il campo `path` collega ciascun album alla sua immagine. Per personalizzarla usa le cartelle indicate sotto. La [guida alle copertine](docs/COPERTINE.md#file-salvati-sul-computer) spiega quando aggiornare il catalogo e come leggere i JSON.

### Scegliere una copertina a mano

Per gli album e i brani crea una cartella per artista. Per le foto degli artisti basta il nome dell’artista. Sono ammessi JPG, PNG e WebP.

Nei nomi dei file e delle cartelle sostituisci i caratteri vietati da Windows con un trattino tra due spazi. Per esempio, per *Phanerozoic II: Mesozoic | Cenozoic* usa `Phanerozoic II - Mesozoic - Cenozoic.jpg`. La dashboard conserva la grafia originale.

| Cosa vuoi cambiare | Esempio nella cartella del progetto |
| --- | --- |
| Foto dell’artista nelle classifiche | `data/covers/local_artists/Linkin Park.jpg` |
| Album e brani che ne usano la copertina | `data/covers/local/The Ocean/Phanerozoic II - Mesozoic - Cenozoic.jpg` |
| Solo un brano, comprese le sue edizioni raggruppate | `data/covers/local_tracks/Artista/Titolo del brano.jpg` |
| Usare per un brano la copertina di un altro album dello stesso artista | Aggiungi una riga in `data/covers/track_albums.csv` con le colonne `Artista;Brano;Album` |

Se vuoi riutilizzare la copertina di un album, basta una riga nel CSV. Gli [esempi di associazione](docs/COPERTINE.md#riutilizzare-la-copertina-di-un-album) collegano *The Emptiness Machine* a *From Zero* e *Jurassic | Cretaceous* a *Phanerozoic II*. Riserva `local_tracks/` alle immagini specifiche dei brani.

Esegui `python run_pipeline.py` dopo ogni modifica. Il file del brano ha la precedenza sulla regola CSV. Il file dell’album ha la precedenza sul download. Puoi sostituire l’immagine o rimuoverla per tornare alla scelta precedente. Le [istruzioni complete](docs/COPERTINE.md#immagini-personali) spiegano anche come gestire titoli uguali e caratteri vietati da Windows.

### Scaricare e aggiornare le copertine

Se hai già `data/covers/cache/catalog.sqlite3`, passa direttamente alla Top 500. Altrimenti crea il catalogo SQLite di tutti i gruppi di pubblicazioni MusicBrainz. Il download iniziale è di circa 1,25 GB. Puoi farlo anche prima di importare lo storico.

```powershell
python run_pipeline.py --refresh-catalog
```

Per scaricare le immagini mancanti della Top 500 e aggiornare la dashboard, esegui il comando seguente. **Se interrompi, ripeti lo stesso comando.**

```powershell
python run_pipeline.py --covers top 500
```

Ogni avvio ricalcola la Top 500 sullo storico aggiornato e salta le immagini disponibili. Puoi alternare selezioni diverse. Ad esempio, dopo la Top 500 puoi passare a `--covers all` e tornare alla Top 500 senza perdere i progressi. Con `--covers-only` rimandi la generazione della dashboard.

Gli album nuovi per te possono essere già presenti in `data/covers/cache/catalog.sqlite3`. Ripeti `--refresh-catalog` quando vuoi verificare se MusicBrainz ha pubblicato un nuovo archivio. Un catalogo integro con lo stesso contenuto viene riutilizzato.

La ricerca ordinaria confronta artista e titolo in locale. Con più corrispondenze il programma prova le copertine in ordine di preferenza e salva la prima immagine valida. Se più dischi hanno lo stesso titolo può servire una correzione manuale. Vedi [come controllare la scelta](docs/COPERTINE.md#come-si-sceglie-la-pubblicazione).

Per provare anche l’API sui titoli assenti o sui gruppi senza copertina usa `python run_pipeline.py --covers top 500 --api`. Solo questa opzione invia artista e titolo all’API MusicBrainz. Date, durate e conteggi restano locali.

Nella [guida alle copertine](docs/COPERTINE.md) trovi il flusso completo, esempi di ripresa e le regole per risolvere i casi dubbi. Il comando `python run_pipeline.py --covers status` mostra la copertura effettiva senza rete.

## Come leggere la dashboard

| Sezione | Cosa puoi fare |
| --- | --- |
| Panoramica | Consulta i totali e le medie. Nella Top 5 scegli artisti, brani o album e un indicatore. Apri **Classifiche** per proseguire con le stesse scelte. Apri **Durate e statistiche delle riproduzioni** per leggere media e mediana per ascolto. Seguono le statistiche delle sessioni e le regole di conteggio. |
| Nel tempo | Seleziona una barra o usa le frecce sotto il grafico per esplorare le date incluse e la relativa Top 5. Nella stessa sezione trovi medie mobili, medie per mese e **Confronto tra artisti**. |
| Abitudini | Leggi la mappa per giorno e ora, le medie per fascia oraria e per singola ora. In **Intensità e costanza degli artisti** confronta i minuti per giorno di ascolto e la frequenza settimanale. |
| Diversità | Confronta novità e riascolti. Le frecce e il menu delle scoperte cambiano anno anche per la quota di riascolti e la quota Top 10. In **Scoperte** scegli tra riproduzioni, riproduzioni > 30 s e minuti ascoltati. La scelta è indipendente dalla Top 10. Apri **Mostra i primi 5** per espandere i primi due risultati. Restano disponibili la varietà nelle sessioni e la somiglianza tra anni. |
| Classifiche | La classifica si aggiorna mentre modifichi Top N. Puoi confermare anche con Invio. |
| Artisti | Cerca un artista per vedere il primo ascolto nello storico, la posizione per minuti ascoltati e il numero e la quota delle riproduzioni oltre 30 secondi. Sotto i brani e gli album preferiti trovi il grafico temporale, gli artisti nelle stesse sessioni e il confronto con lo storico. |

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
