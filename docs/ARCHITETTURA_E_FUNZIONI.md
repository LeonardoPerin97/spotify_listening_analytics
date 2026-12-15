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
| `spotify_analytics/album_covers.py` | Titoli e artisti dal CSV o da SQLite | Ricerca facoltativa, normalizzazione e riuso delle miniature | Indice JSON, WebP e CSV dei mancanti |
| `spotify_analytics/build_dashboard.py` | CSV o SQLite e fuso IANA | Validazione, ordinamento, dizionari, sessioni e pagina | HTML |
| `analytics_assets/` | Dati incorporati | Calcoli nel browser, interazione ed esportazione | Viste e download locali |

## Miniature offline

L’opzione `--covers` attiva la ricerca per artista e titolo fra i gruppi di pubblicazioni di MusicBrainz. Le richieste di ricerca partono a distanza di almeno 1,2 secondi. Una corrispondenza univoca, dopo aver normalizzato Unicode, spazi, apostrofi e maiuscole, permette di chiedere il fronte da 250 pixel al Cover Art Archive. Le risposte sono limitate a 2 MB. Pillow verifica il formato e produce miniature WebP.

Per ogni album si verifica prima la miniatura del nome riconosciuto e poi quella delle grafie precedenti. La chiave su disco è lo SHA-256 della coppia esatta artista e titolo, serializzata in JSON. La pipeline include le impronte delle miniature nel controllo di aggiornamento. Il generatore associa le immagini agli indici album correnti e incorpora solo quelle dello storico in uso in `DATA.covers`. L’HTML non contatta servizi esterni.

### Coda di download e ripresa

Il modulo `album_covers.py` elabora al massimo due album contemporaneamente. MusicBrainz e Cover Art Archive hanno blocchi e tempi di attesa indipendenti. Ogni servizio riceve una sola richiesta alla volta. Gli intervalli minimi sono rispettivamente 1,2 e 0,5 secondi, il timeout delle operazioni di rete è 10 secondi. Il ritmo di MusicBrainz segue le [indicazioni del servizio](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting).

`schedule` esclude le immagini presenti e, salvo aggiornamento esplicito, le ricerche concluse senza esito negli ultimi sette giorni. Per le voci precedenti senza data usa la data dell’indice. Applica la priorità e poi il limite. Quando il codice del gruppo di pubblicazioni è disponibile, il tentativo parte dal Cover Art Archive. Se manca il fronte del gruppo, restano disponibili i controlli sulle edizioni ufficiali.

`process_queue` aggiorna l’indice ogni dieci esiti, tra i due passaggi e alla fine. Le risposte HTTP 408, 429, 500, 502, 503 e 504 e gli errori di rete danno luogo a un secondo passaggio sul lotto, se il servizio è disponibile. Le attese crescono con gli errori consecutivi dello stesso servizio e tengono conto di `Retry-After` espresso in secondi o come data HTTP. Una risposta valida riporta gradualmente il servizio alla frequenza ordinaria. Un 404 dal Cover Art Archive indica un’immagine assente.

La sospensione scatta dopo sei errori temporanei consecutivi per servizio, su 403 o per una richiesta di attesa superiore a 60 secondi. La scadenza salvata viene rispettata anche al riavvio. I file delle immagini e gli indici vengono sostituiti atomicamente. La durata della ricerca dipende dal numero di edizioni, dalle risposte della rete e dal servizio. La pipeline non richiede ulteriori librerie.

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

Prima di creare l’HTML, `group_tracks` riassegna l’indice del brano a ogni evento. Si mantengono ordine e molteplicità delle righe, quindi i calcoli nel browser usano la stessa identità anche nelle prime comparse e nei filtri. `trackBreakdown` legge l’indice di edizione per scegliere la copertina. Il registro generato con `--audit` contiene una riga per URI. La pipeline lo pubblica insieme alla pagina e allo stato.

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
| `25_habits.js` | Mappa, orari e giorni consecutivi con `streaks`. |
| `30_diversity.js` | Varietà, riascolti, `topPeriods`, quota Top 10 e somiglianza tra anni. |
| `40_rankings.js` | Classifiche del periodo, barre, quote e immagini esportabili. |
| `50_patterns.js` | Grafico di intensità e costanza settimanale con minuti e giorni di ascolto in tabella. |
| `60_artists.js` | Profilo, distribuzioni, compresenze e confronto automatico o manuale. |
| `90_navigation.js` | Registro `sections`, filtri, tastiera, ritorno e ridimensionamento. |

### Stato e prestazioni

`lowerBoundDay` delimita gli eventi con ricerca binaria. `analyse(lo, hi)` conserva l’ultimo periodo e calcola vettori `[R, R30, millisecondi]` per giorni, ore, anni ed entità. La funzione `over30` verifica che la durata superi 30.000 ms sia in `add` sia nella selezione degli artisti. `entityPeriods` riusa le mappe annuali e memorizza le aggregazioni richieste per entità e frequenza. Ordinamento delle durate, sequenze di sessioni e quadranti sono calcolati quando servono. La graduatoria degli artisti dipende da periodo e indicatore.

`render` ricostruisce la vista corrente. `mount` libera i grafici precedenti. Le tabelle nei dettagli chiusi e i relativi grafici vengono disegnati all’apertura. Le righe complete restano nel registro `datasets` per l’esportazione. Le tabelle con più di 5.000 righe mostrano le prime 1.000 e aggiungono blocchi di 500 durante lo scorrimento. Il confronto può aggiornare i soli risultati. Il ritorno usa una copia temporanea dei controlli, dei dettagli aperti, delle righe caricate e della posizione di scorrimento. Nessun nome viene scritto nell’URL.

Per una nuova vista definisci prima la misura e l’ambito del filtro. Aggiungi la funzione nel modulo dedicato, registrala in `sections` e verifica almeno zero eventi, un solo punto, estremi parziali, cambio di larghezza, CSV e ritorno da tastiera. Vedi [Verifiche](VERIFICHE.md).
