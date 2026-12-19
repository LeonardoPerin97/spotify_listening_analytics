# Architettura e funzioni

La pipeline usa file locali e costruisce una pagina autonoma. Chi apre l’HTML non deve installare Python. Il generatore incorpora anche Plotly, senza CDN. Le formule e i denominatori sono in [Metodologia](METODOLOGIA.md).

## Fasi e responsabilità

| Modulo | Ingresso | Responsabilità | Uscita |
| --- | --- | --- | --- |
| `run_pipeline.py` | Argomenti da terminale | Avvia la funzione principale del pacchetto | Esecuzione della pipeline |
| `spotify_analytics/pipeline.py` | Cartella JSON, ZIP esplicito o dati già elaborati | Blocco, firme, scelta delle fasi, recupero, apertura | Report personale e stato locale |
| `spotify_analytics/artist_identity.py` | Profili locali e URI brano per grafia | [Riconoscimento degli artisti](IDENTITA_ARTISTI.md) | Nomi da visualizzare e registro delle corrispondenze |
| `spotify_analytics/track_identity.py` | Eventi, crediti locali e stime delle durate | [Riconoscimento dei brani](IDENTITA_BRANI.md) | Indici dei gruppi e registro CSV |
| `spotify_analytics/history_schema.py` | File e chiavi | Campi condivisi, verifica dell’URI, SHA-256 e sostituzioni | Contratto comune alle altre fasi |
| `spotify_analytics/prepare_history.py` | Record Spotify completi | Classificazione, confronti, deduplicazione, integrità | CSV, SQLite, stime delle durate e diagnostica JSON |
| `spotify_analytics/covers/` | Artisti, titoli, immagini personali e catalogo locale | [Ricerca facoltativa e riuso delle miniature](COPERTINE.md) | WebP, stato del lotto, indice e CSV dei mancanti |
| `spotify_analytics/build_dashboard.py` | CSV o SQLite e fuso IANA | Validazione, ordinamento, dizionari, sessioni e pagina | HTML |
| `analytics_assets/` | Dati incorporati | Calcoli nel browser, interazione ed esportazione | Viste e download locali |

## Miniature offline

La [guida alle copertine](COPERTINE.md) descrive i comandi, il flusso di ricerca, i file locali e le responsabilità dei singoli moduli. Il pacchetto `spotify_analytics.covers` espone due funzioni.

- `covers.sync()` riceve da `pipeline.sync_covers()` le righe dello storico, gli alias e le opzioni. In modalità `status` legge soltanto lo stato. `direct.choose` ordina tutti gli ID compatibili. `album_choice.album_threshold` usa 4 titoli per album e singolo, 6 negli altri casi. `Client.lookup` prova i gruppi in ordine e, con API attiva, le edizioni ufficiali. Il campo `observed_titles` distingue le stime, escluse dai formati verificati per i brani. Per il download la pipeline acquisisce il blocco dedicato. Con `--covers-only` usa il CSV o SQLite già disponibile e può lavorare mentre aggiorni la dashboard.
- `covers.embedded()` riceve dal generatore le coppie titolo e artista nell’ordine del report. Restituisce una mappa dagli indici degli album alle miniature Base64, incorporata in `DATA.covers`. Il browser non esegue richieste esterne.

La pipeline include nel controllo di aggiornamento le impronte delle miniature, dei file personali individuati da `personal.dependencies`, del CSV delle regole e dei moduli Python del pacchetto. Il generatore usa `images.track_artwork` per inserire `DATA.trackCovers` e `DATA.trackCoverAlbums` quando disponibili. `images.artist_photos` incorpora le foto locali in `DATA.artistPhotos` per indice dell’artista. In assenza di una foto, `rankingArtistImage` seleziona una copertina da `DATA.covers` in base alle date attive. `paths.available` collega gli identificativi alle miniature di `downloaded/` tramite il campo `path` dell’indice. La firma della dashboard tiene conto anche dei formati. `album_choice.cached_types` estrae artista, titolo e formato dall’indice. La pipeline calcola un’impronta delle terne ordinate, indipendente dalle date dei tentativi e dalla presenza di immagini. `catalog.signature` aggiunge versione, SHA-256 di origine e numero di gruppi di SQLite. Un aggiornamento delle sole pause lascia invariata la firma.

`pipeline.cover_lock` coordina manutenzione e download. Il processo di generazione può leggere le immagini durante un download separato e rimanda in questo caso la manutenzione. `maintenance.prepare` verifica i file di stato e consolida i progressi. `cache.write_map` salva i JSON in UTF-8 con due spazi di rientro per livello. `paths.Downloads` riserva i nomi di artista e album. Le chiavi SHA-256 collegano i risultati ai singoli album. `manager.schedule` prepara una nuova coda per ogni esecuzione, escludendo immagini valide, assenze recenti e rinvii senza nuovi elementi. I risultati restano disponibili anche passando da una Top a un’altra.

### Catalogo MusicBrainz

`pipeline.run_pipeline` gestisce `--refresh-catalog` prima di aprire lo storico. Il blocco `cover_lock` impedisce aggiornamenti simultanei. `catalog.refresh` confronta l’impronta ufficiale, `catalog.download` gestisce la ripresa del file compresso e `catalog.build` crea una copia temporanea controllata con `PRAGMA quick_check`. Un’unica sostituzione del file pubblica la nuova copia.

| Tabella | Campi e funzione |
| --- | --- |
| `release_groups` | `artist` e `title` normalizzati, `mbid` e `kind`. La chiave primaria composta da artista, titolo e MBID conserva tutti gli omonimi e indicizza la ricerca per coppia |
| `metadata` | `snapshot`, `sha256` e `groups_count` identificano il file di origine e il numero di gruppi |

`catalog.lookup` usa parametri SQL e una connessione in sola lettura. Nel download legge solo i candidati della selezione rimasta. Nel report legge le coppie artista e titolo dello storico, indipendentemente dalle immagini. Ogni consultazione chiude la connessione prima delle operazioni successive. Il database è indipendente dai file Spotify e dal database degli ascolti.

## Prima dell’importazione

`read_history` esamina ricorsivamente i JSON o legge lo ZIP senza estrarlo. Lo ZIP va indicato esplicitamente. I nomi ammessi hanno prefisso `Streaming_History_Audio` o `Streaming_History_Video`, eventualmente seguito da un trattino basso e da un suffisso. Il contenuto deve essere una lista di oggetti. Timestamp senza fuso, durate non intere, metadati con tipo inatteso e URI musicali con identificativo vuoto interrompono la preparazione.

`content_type` verifica prima gli audiolibri, poi i podcast e infine i brani. I rimanenti sono classificati come sconosciuti. `full_key` confronta tutti i campi JSON, indipendentemente dall’ordine delle proprietà. Si conserva la prima copia, partendo da Audio. Le chiavi parziali e `interval_audit` servono a diagnosticare sovrapposizioni. Non comportano altre eliminazioni.

La preparazione con zero righe musicali positive si arresta prima della pubblicazione. `write_outputs` crea il CSV UTF-8 con BOM e separatore virgola, poi la tabella SQLite `streaming_history` con indici su timestamp, URI e artista. Il database deve superare `PRAGMA integrity_check`.

### Contratto dei sei campi

| Campo | Tipo | Trattamento |
| --- | --- | --- |
| `ts` | Testo ISO 8601 con offset o Z | Fine dell’evento. Ordinamento sull’istante UTC. |
| `ms_played` | Intero positivo | Conservato in millisecondi fino al calcolo di minuti e ore. |
| `spotify_track_uri` | Testo | Prefisso `spotify:track:` con identificativo contenente almeno un carattere diverso da uno spazio. |
| `master_metadata_track_name` | Testo o nullo | Titolo registrato nell’evento. |
| `master_metadata_album_artist_name` | Testo o nullo | Nome dell’artista usato per il raggruppamento. |
| `master_metadata_album_album_name` | Testo o nullo | Titolo dell’album, associato al nome dell’artista. |

Il CSV legge le colonne per nome e rifiuta intestazioni duplicate e righe di lunghezza errata. SQLite viene aperto in sola lettura e usa `rowid`. A parità di timestamp l’ordinamento è stabile. Il CSV trasforma i nulli in campi vuoti. Per questo la diagnostica distingue nulli, stringhe vuote e soli spazi prima di esportare. Gli spazi non vengono rimossi dai nomi per evitare fusioni automatiche.

### Come verificare una generazione

- In `report_verifica.json`, `sources` riassume numero di file, record e categorie per fonte. `positive_music_comparison` descrive le sovrapposizioni dopo il filtro.
- `reconciled` verifica che la somma dei record musicali positivi meno le copie integrali eliminate coincida con `output.rows`. `identical_export_rows_extra_retained` conta le ripetizioni dei sei campi conservate.
- `output` contiene estremi temporali, millisecondi totali e conteggi per campo. `blank_fields` somma stringhe vuote e di soli spazi, anche disponibili separatamente come `empty_strings` e `whitespace_only`. `missing_fields` conta i nulli e le chiavi assenti.
- `files` conserva le impronte di CSV e SQLite prodotti. Lo stato in `reports/.pipeline_state.json` identifica anche la sorgente effettiva del report, il fuso, le versioni e l’impronta dell’HTML. Se modifichi il CSV dopo la preparazione, la diagnostica continua a descrivere quella preparazione.

## Riuso, errori e recupero

`run_pipeline` acquisisce un blocco di sistema in `reports/.pipeline.lock`. Il file può restare su disco dopo il rilascio del blocco. `update_dashboard` confronta il contenuto dei file tramite SHA-256.

| Situazione | Comportamento |
| --- | --- |
| Originali nuovi, rimossi in parte, cambiati o stato assente con originali disponibili | Nuova preparazione e nuova pagina, anche se le date dei file sono più vecchie. |
| Originali invariati, CSV modificato a mano | Il CSV ha priorità. Avviso sulla provenienza e ricostruzione dell’HTML se la firma è cambiata. |
| Mancano i JSON | Riuso del CSV, altrimenti SQLite. Se resta solo l’HTML, apertura con avviso, salvo richiesta di rigenerazione forzata. |
| Input esplicito inesistente o privo di file riconosciuti | Errore. |
| Variazione di sorgente, asset, generatore, fuso, versione Python, Plotly o pacchetto tzdata | Rigenerazione dell’HTML quando esiste una sorgente. |
| Modifica, aggiunta o rimozione di `crediti_brani.json` o `profili_artisti.json` | Rigenerazione di entrambi i registri e della pagina. |
| Modifica del modulo di riconoscimento o perdita delle stime già generate | Nuova preparazione se sono presenti gli originali. Se si dispone dei soli dati elaborati si controlla l’impronta della sorgente prima di usare le stime. |
| Tutto invariato | Verifica delle impronte dell’HTML e dei due registri CSV e apertura senza ricalcolo. |

I processi usano lo stesso interprete Python. La pipeline prepara una nuova generazione in cartelle temporanee, conserva gli elaborati di origine incerta in `precedenti_*` e sostituisce le destinazioni solo a generazione riuscita. `publish` salva le versioni correnti prima di ogni sostituzione e, se un’operazione fallisce, ripristina in ordine inverso quelle già sostituite. L’operazione è atomica sul singolo file. Uno spegnimento o una terminazione forzata durante più sostituzioni può impedire il ripristino automatico. In quel caso verifica i file e rilancia con `--force` usando gli originali.

I due script invocati separatamente aggiornano solo i propri risultati. Il lanciatore coordina la generazione completa. Chiudi eventuali editor che bloccano database o CSV prima dell’aggiornamento.

## Dal file pulito al browser

`load_data` assegna gli identificativi in ordine di prima occorrenza. I campi `first`, `last` e `zone` definiscono il calendario locale. `totalMs` conserva i millisecondi complessivi. `sessionCounts` registra i conteggi per tre soglie in minuti sull’intero archivio.

| Elemento | Contenuto |
| --- | --- |
| `artists[id]` | Nome dopo la verifica delle grafie |
| `tracks[id]` | URI con più riproduzioni nello storico, titolo e artista del gruppo. La scelta della miniatura avviene separatamente. |
| `trackUris[id]` | Solo per gruppi con più URI, lista dei codici in ordine di prima occorrenza |
| `trackDetails[id]` | Qualifica visibile in caso di omonimia, per esempio un ospite |
| `identity` | Numero di URI, candidati, crediti mancanti, conflitti di durata e disponibilità del file di stime |
| `albums[id]` | Titolo album e artista |
| `events[i]` | Giorno da zero, ora locale, millisecondi, ID brano, ID artista, ID album, ID sessione a 30 minuti. Solo per i gruppi con più URI segue l’indice di edizione in `trackUris[id]` |

Nel pacchetto `spotify_analytics`, `title_key` crea una chiave per confrontare i titoli. Le etichette originali restano nel registro. Gli URI in `trackUris[id]` mantengono l’ordine di prima occorrenza anche se l’URI scelto per il titolo è in un’altra posizione.

Prima di assegnare gli indici degli eventi, `artist_identity.resolve` riconcilia le grafie dei nomi sull’intero archivio. Il generatore applica la stessa mappa ai nomi degli artisti dell’album e ai crediti. Il modulo delle copertine la usa anche per cercare le miniature salvate con il nome originario. Il registro `reports/identita_artisti.csv` è prodotto dall’opzione `--artist-audit` e pubblicato insieme all’HTML e al registro dei brani.

Prima di creare l’HTML, `group_tracks` riassegna l’indice del brano a ogni evento. Si mantengono ordine e molteplicità delle righe, quindi i calcoli nel browser usano la stessa identità anche nelle prime comparse e nei filtri. `covers.album_choice.reference_albums` lavora dopo il raggruppamento e crea `DATA.trackReferenceAlbums` usando le pubblicazioni osservate. `album_choice.read_catalog` integra i formati MusicBrainz con le correzioni personali. `decide` applica la [priorità fra album, EP e singolo](COPERTINE.md#album-di-riferimento). `trackBreakdown` calcola l’edizione prevalente del periodo. `referenceAlbum` risolve il sottotitolo dando precedenza al CSV. `trackCover` verifica in ordine il riferimento, la pubblicazione prevalente nel periodo e la riserva dello stesso brano e artista in `DATA.trackBackupAlbums`. `albumImage` dà precedenza al file personale del brano. Il registro generato con `--audit` contiene una riga per URI. La pipeline lo pubblica insieme alla pagina e allo stato.

Il calcolo delle sessioni usa timestamp UTC e durate originali. Dal solo giorno e ora del report non è possibile assegnare nuovi ID a una soglia arbitraria. Per modificare la soglia aggiorna `load_data`, rigenera dai dati puliti e verifica `profileStats`, `sessionSummary`, note e test.

`build_report` controlla che i quattro segnaposto nel modello HTML siano univoci e li sostituisce in un passaggio. `script_json` protegge i caratteri significativi nel blocco script. Un titolo simile a un segnaposto rimane un dato. Gli script dell’applicazione sono concatenati in ordine alfabetico in un unico ambito. Non servono compilazione JavaScript o server.

### Mappa dei sorgenti del browser

| File in analytics_assets | Punti di intervento |
| --- | --- |
| `dashboard.html` | Struttura, periodo, navigazione e segnaposto. |
| `dashboard.css` | Colori, griglie, controlli, tabelle e regole per larghezza. |
| `00_data.js` | Calendario, indici, vettori, `analyse`, `entityPeriods`, classifiche, diversità e statistiche degli artisti. |
| `10_ui.js` | Componenti, assi e formati, scorrimento delle righe, registro delle tabelle, CSV e PNG. |
| `20_overview.js` | Panoramica, durate, statistiche delle sessioni con `sessionSummary`, serie e medie mobili simultanee con `moving`. |
| `22_interval.js` | Selezione nel grafico temporale e dettaglio locale con `intervalData`. La chiamata `analyse(lo, hi, true)` conserva in memoria il periodo generale. |
| `25_habits.js` | Medie per giorno, ora e fascia oraria con `habitStats`, mappa SVG ed esportazione PNG. |
| `30_diversity.js` | Varietà, riepilogo annuale e somiglianza tra anni. |
| `32_discoveries.js` | Sintesi delle novità e quota Top 10. `discoveryWindow` seleziona le stesse date per le scoperte, `repeatSummary` e `topTenShares`. `discoveryList` seleziona le prime comparse e ordina i risultati secondo `findsMetric`. `discoverySeries` calcola le serie della Top 5 con lo stesso indicatore. Entrambe usano `eventAmount` per sommare ogni evento. |
| `40_rankings.js` | Top 5 condivisa fra Panoramica e Nel tempo. Classifiche del periodo, barre, quote e immagini esportabili. |
| `50_patterns.js` | Grafico di intensità e costanza settimanale con minuti e giorni di ascolto in tabella. |
| `60_artists.js` | Scheda artista, distribuzioni e compresenze. Il confronto automatico o manuale si apre in Nel tempo. |
| `90_navigation.js` | Registro `sections`, filtri, tastiera, ritorno e ridimensionamento. |

### Stato e prestazioni

`lowerBoundDay` delimita gli eventi con ricerca binaria. `analyse(lo, hi)` conserva l’ultimo periodo e calcola vettori `[R, R30, millisecondi]` per giorni, ore, anni ed entità. La funzione `over30` verifica che la durata superi 30.000 ms sia in `add` sia nella selezione degli artisti. `entityPeriods` riusa le mappe annuali e memorizza le aggregazioni richieste per entità e frequenza. Ordinamento delle durate, sequenze di sessioni e quadranti sono calcolati quando servono. La graduatoria degli artisti dipende da periodo e indicatore.

`render` ricostruisce la vista corrente. `mount` libera i grafici precedenti. Le tabelle nei dettagli chiusi e i relativi grafici vengono disegnati all’apertura. Le righe complete restano nel registro `datasets` per l’esportazione. Le tabelle con più di 5.000 righe mostrano le prime 1.000 e aggiungono blocchi di 500 durante lo scorrimento. Il confronto può aggiornare i soli risultati. Il ritorno usa una copia temporanea dei controlli, dei dettagli aperti, delle righe caricate e della posizione di scorrimento. Nessun nome viene scritto nell’URL.

Per una nuova vista definisci prima la misura e l’ambito del filtro. Aggiungi la funzione nel modulo dedicato, registrala in `sections` e verifica almeno zero eventi, un solo punto, estremi parziali, cambio di larghezza, CSV e ritorno da tastiera. Vedi [Verifiche](VERIFICHE.md).
