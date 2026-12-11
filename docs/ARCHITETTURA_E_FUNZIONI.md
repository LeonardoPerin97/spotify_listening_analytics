# Architettura e riferimento delle funzioni

## Flusso di esecuzione

Il progetto ha due fasi indipendenti. La prima, `prepare_history.py`, interpreta l'export originale e produce CSV e SQLite equivalenti, più un JSON diagnostico. La seconda, `build_dashboard.py`, legge **uno solo** di questi file, valida gli eventi e genera HTML. Se hai già il CSV, la prima fase non serve. Il browser riceve i dati compatti nell'HTML e calcola le statistiche in JavaScript ogni volta che cambi i filtri. Non serve un server, né un account Spotify, né una chiamata API.

## Launcher — run_pipeline.py

`run_pipeline.py` coordina le due fasi attraverso subprocess e lo stesso interprete Python con cui è stato avviato. Gli script di preparazione e generazione restano utilizzabili come comandi autonomi. Il launcher usa il CSV prioritario oppure SQLite tramite `build_dashboard.default_input()`. Il caricamento di Plotly avviene soltanto durante la generazione HTML.

`fingerprints` calcola SHA-256 dei file e usa percorsi relativi alla radice quando disponibili. `read_state` e `write_state` gestiscono `reports/.pipeline_state.json` con sostituzione atomica. `older_than` riconosce risultati preesistenti al primo utilizzo dello stato. `pipeline_lock` coordina gli avvii contemporanei mediante i blocchi di file del sistema operativo.

`run_pipeline` acquisisce il blocco e richiama `update_dashboard`. Quest’ultima decide quali fasi eseguire. Dopo una preparazione riuscita salva la firma degli originali, in modo da poterla riutilizzare se la generazione HTML fallisce. Il report viene generato in un percorso temporaneo e sostituito dopo il successo. `main` gestisce argomenti, errori e apertura del percorso file tramite `webbrowser`.

`--force` richiede la rigenerazione con i dati disponibili. `--no-open` esegue i controlli e gli eventuali aggiornamenti. L’opzione `--timezone` viene passata al generatore. Il parametro posizionale consente una cartella di JSON o uno ZIP. I file locali di stato e blocco ricadono nelle esclusioni Git della cartella `reports/`.

## Percorsi predefiniti

| Percorso | Contenuto |
|---|---|
| `data/raw/` | JSON originali letti dal preparatore, anche nelle sottocartelle |
| `data/processed/` | CSV, SQLite e report diagnostico prodotti dal preparatore |
| `reports/` | Dashboard HTML generate |
| `analytics_assets/` | Sorgenti HTML, CSS e JavaScript dell’interfaccia |

I percorsi predefiniti partono dalla cartella degli script. Il parametro posizionale `input` di entrambi gli script e `--output` consentono di indicare percorsi diversi. Gli argomenti relativi vengono risolti dalla cartella del terminale. Le cartelle dei dati e dei report conservano un file `.gitkeep` versionato, mentre `.gitignore` esclude i contenuti locali.

## Contratto dei dati

| Campo | Tipo | Significato |
|---|---|---|
| `ts` | testo ISO 8601 con offset o Z | Fine riproduzione |
| `ms_played` | intero positivo | Millisecondi effettivi |
| `spotify_track_uri` | testo con prefisso `spotify:track:` e identificativo non vuoto | Identità brano |
| `master_metadata_track_name` | testo | Titolo |
| `master_metadata_album_artist_name` | testo | Nome artista album |
| `master_metadata_album_album_name` | testo | Titolo album |

CSV con intestazione, delimitatore virgola, UTF-8 con o senza BOM, quoting standard. I sei nomi devono esistere esattamente; l'ordine è libero, le colonne aggiuntive sono ignorate. Non si accettano intestazioni duplicate, righe con colonne mancanti/extra rispetto all'intestazione, durate non intere o non positive, URI non musicali, timestamp senza offset. I metadati vuoti o NULL sono ammessi e sostituiti con etichette di indisponibilità nella rappresentazione della dashboard. SQLite usa la tabella `streaming_history` con rowid, connessione in sola lettura. Non si modificano i file di input. I file possono contenere righe identiche: l'EDA non decide se siano duplicati. Il codice di preparazione esegue tale scelta sui record completi, prima della proiezione sui sei campi.

## 1. Preparazione — prepare_history.py

Il codice è commentato in italiano. Le librerie sono della standard library: argparse per CLI, json per deserializzazione, csv e sqlite3 per output, zipfile per input, pathlib per percorsi, collections per conteggi/raggruppamenti, bisect per ricerca binaria, datetime per timestamp, tempfile per sostituzione del database.

| Funzione | Input e comportamento | Risultato |
|---|---|---|
| `read_history(path)` | ZIP o directory; individua nomi Audio/Video, controlla JSON (lista di oggetti), timestamp e durata intera. Funzione interna `parse` valida un file. | Dizionario liste per fonte e conteggi dei file |
| `content_type(r)` | Cerca metadati audiolibro prima di episodio; poi riconosce URI musicali. | `audiobook`, `podcast`, `music`, `unknown` |
| `full_key(r)` | Serializza l'intero record con chiavi ordinate, senza alterare i valori. | Stringa confrontabile per deduplicazione esatta |
| `export_key(r)` | Estrae i sei campi nella sequenza `FIELDS`. | Tupla destinata all'export |
| `content_key(r)` | Estrae gli URI di brano, episodio, audiolibro, capitolo. | Tupla identificativa |
| `event_key(r)` | Aggiunge timestamp originale a `content_key`. | Chiave evento per confronti |
| `overlap(data, key)` | Usa Counter per fonte e minimo dei conteggi di ciascuna chiave comune. Conta anche occorrenze eccedenti dentro ogni fonte. | Conteggi di corrispondenze, chiavi comuni ed eccedenze |
| `comparisons(data)` | Applica overlap a record intero, sei campi, contenuto+timestamp+durata, contenuto+timestamp, solo timestamp. | Diagnostica su cinque criteri |
| `end_ms(r)` | Converte ISO con offset in millisecondi Unix arrotondati. | Intero per ordinamento/confronti |
| `interval_audit(music)` | Stima [fine−durata, fine], confronta Audio/Video dello stesso URI. Raggruppa Audio per URI, ordina e usa ricerca binaria per restringere le coppie. | Numero di intersezioni positive e primi 20 esempi (non prova di duplicato) |
| `write_outputs(rows,out)` | Scrive CSV UTF-8 BOM con intestazione e database nuovo, inserimenti parametrizzati in transazione, indici su ts/URI/artista, integrity_check. | Percorsi dei due output |
| `main()` | Coordina lettura, classificazione, controlli, unione, deduplicazione, ordinamento e report JSON. | File e riepilogo terminale |

Il preparatore conserva solo musica con durata positiva. Confronta tutte le registrazioni e la musica positiva separatamente. Le intersezioni temporali stimate non causano cancellazioni: pause, ascolti offline e sincronizzazioni possono rendere impreciso l'inizio. Elimina solo copie integrali (prima Audio, poi Video; disattivabile con `--keep-exact-duplicates`), non record uguali nei sei campi. Gli indici SQLite non impongono unicità. CSV e database sono prodotti dalla stessa lista ordinata; il database è rigenerato in un file temporaneo per non lasciare vecchi dati nelle pagine libere. Il CSV viene scritto direttamente, il database sostituito dopo verifica: non è una transazione atomica fra i due file. In caso di interruzione, rigenerare entrambi.

## 2. Generazione EDA — build_dashboard.py

| Funzione | Compito |
|---|---|
| `default_input()` | Cerca `data/processed/streaming_history_musicale.csv` a partire dalla directory dello script; se assente, restituisce il percorso SQLite. |
| `read_rows(path)` | Generatore comune: controlla estensione e file, legge sei colonne CSV/SQLite, converte `ms_played` CSV a intero; restituisce riferimento diagnostico e valori. |
| `load_data(path,timezone)` | Valida tutti gli eventi, converte timestamp a UTC, ordina stabilmente per istante reale, converte in fuso scelto, costruisce dizionari ed eventi compatti. Non elimina righe. |
| `get_id` (interna a load_data) | Associa una chiave a un indice intero, aggiungendo l'etichetta soltanto alla prima comparsa. |
| `script_json(data)` | Serializza JSON senza spazi superflui ed esegue escaping di caratteri sensibili per inserimento sicuro nel tag script. |
| `javascript_files(assets)` | Legge `js/modules.json`, verifica percorsi e duplicati e restituisce i moduli nell’ordine dichiarato. Segnala i file mancanti. |
| `build_report(data,output)` | Incorpora template, CSS, moduli JavaScript ordinati, Plotly e dati in un unico HTML autonomo. |
| `main()` | Interpreta input, output, fuso; impedisce di scrivere sul file sorgente; segnala errori di input, stampa origine, conteggi, minuti e destinazione. |

Il payload contiene `first`, `last` (date locali), `zone`, `totalMs`, `artists` (nomi), `tracks` ([URI,titolo,artista]), `albums` ([titolo,artista]), `events` (righe [indice giorno, ora locale, ms, id brano, id artista, id album, id sessione stimata]). Indici a base zero; il giorno 0 è la prima data. Gli ID sono interni, non ID Spotify. Il generatore assegna un progressivo di sessione quando la pausa stimata tra due eventi supera i 30 minuti. La conversione non conserva nel report il timestamp preciso al secondo, ma il CSV/SQLite sì. A parità di timestamp si conserva l'ordine delle righe CSV o rowid. Vengono caricati gli eventi in memoria e ordinati: O(n log n) nel caso generale, memoria O(n) più dizionari. Le due fonti producono lo stesso payload se hanno gli stessi record e lo stesso ordine per timestamp uguali.

`plotly` fornisce il bundle JavaScript locale e `tzdata` rende disponibili i fusi IANA anche su Windows. Python include sqlite3. `dashboard.html` definisce la struttura dell’interfaccia e `dashboard.css` ne definisce layout e stati. I moduli in `analytics_assets/js/` gestiscono calcoli e interazioni. Le modifiche ai sorgenti vengono incorporate nel report attraverso la rigenerazione.

## 3. JavaScript modulare

### Organizzazione dei sorgenti

| File in `analytics_assets/js/` | Responsabilità |
|---|---|
| `modules.json` | Elenco ordinato dei file da assemblare |
| `core.js` | Formattazione comune, calendario, indici e dizionari derivati dai dati |
| `state.js` | Selezioni, impostazioni delle viste e nomi delle sezioni |
| `analysis.js` | Aggregazioni, classifiche, diversità, sessioni e statistiche degli artisti |
| `components.js` | Selettori, schede, tabelle, CSV e interazioni condivise |
| `charts.js` | Configurazione di Plotly e costruzione di linee e barre |
| `pages/overview.js` | Panoramica e distribuzione delle durate |
| `pages/timeline.js` | Andamento nel tempo, medie mobili e confronti annuali |
| `pages/habits.js` | Giorni della settimana e orari |
| `pages/diversity.js` | Varietà, scoperte e somiglianza fra anni |
| `pages/rankings.js` | Classifiche del periodo ed evoluzione delle Top 10 |
| `pages/artists.js` | Confronto nel tempo, scheda artista e intensità/costanza |
| `navigation.js` | Periodo generale, navigazione e collegamento fra controlli e viste |
| `main.js` | Selezione iniziale e avvio della dashboard |

Il generatore concatena questi moduli JavaScript classici in un unico script. Funzioni e stato condividono l’ambito dello script assemblato. L’ordine del manifest inizializza prima dati, stato e componenti, quindi esegue `main.js`. I test JavaScript leggono lo stesso manifest. Il launcher include nelle firme il manifest e ogni modulo dichiarato, così rileva modifiche di contenuto e ordine.

### Stato, indici, aggregazione

Il calendario usa date già localizzate in Python. `dayIndex`, `dateOf`, `iso` convertono tra indice e data utilizzando UTC per la sola aritmetica di calendario (evita giorni da 23/25 ore). `calendar` contiene data, anno, mese, giorno della settimana e lunedì. `firstTrack`, `firstArtist`, `firstAlbum` e `firstTrackEvent` registrano prime comparse globali; `artistRows` raggruppa gli eventi per artista; `allArtistOrder` ordina per minuti complessivi, `artistAlpha` per nome. `state` conserva filtri, scheda attiva e selezioni. Le proprietà usano nomi espliciti, tra cui `timelineMetric`, `timelineAggregation`, `habitsScale`, `rankingEntity`, `diversityMetric`, `selectedArtists` e `artistAggregation`. Le impostazioni non vengono salvate tra aperture.

| Funzione | Compito |
|---|---|
| `vec`, `add`, `addVec` | Crea [R,R30,ms]; aggiunge evento oppure aggregato. |
| `value`, `labelValue`, `metricLabel`, `displayVec` | Estrae metrica (minuti = ms/60000), formatta valori/nomi, crea riga per i tre indicatori. |
| `getLabel` | Ricava nome artista, album+artista, titolo+artista; aggiunge ID se etichette brano coincidono. |
| `addMap` | Crea o aggiorna aggregato di un'entità in una Map. |
| `bucket`, `buckets` | Determina chiave giorno/settimana/mese/trimestre/anno; preinizializza tutte le chiavi e conteggia giorni coperti. |
| `aggregateDays` | Somma vettori giornalieri per chiave temporale. |
| `boundYear`, `fullYear`, `periodName` | Interseca anno con selezione; controlla copertura intera; costruisce etichetta. |
| `lowerBoundDay` | Ricerca binaria della prima riga con giorno ≥ limite, su eventi ordinati. |
| `analyse` | Una scansione degli eventi selezionati produce totale, vettori giornalieri, heatmap, Map per entità e anno, durate e ripetizioni. Cache dell'ultimo periodo per riutilizzo tra schede. |

### Funzioni statistiche e sezioni

| Funzione | Compito |
|---|---|
| `quantile` | Interpolazione lineare su array ordinato, null se vuoto. |
| `duration` | Converte secondi in minuti e secondi visualizzati. |
| `renderOverview` | KPI, quantili, deviazione standard di popolazione, fasce, istogramma a intervalli di 15 secondi e primi cinque artisti per minuti. |
| `renderTimeline` | Totali e medie giornaliere per intervallo, medie mobili, stagionalità, YoY e sequenze di giorni attivi. |
| `renderHabits` | Heatmap e aggregati orari/settimanali. Trend mensile in renderTimeline; distribuzione durate in renderOverview. |
| `ranking` | Ordina valori esatti positivi, risolve parità, limita a N. |
| `renderRankings` | Controlli per entità, metrica e N; grafico e tabella. |
| `diversity` | Calcola varietà, novità, ripetizioni, Shannon, exp(H), Gini e quota Top 10. |
| `jaccard` | Scorre le chiavi dell'insieme minore e divide l'intersezione per l'unione. |
| `entityPeriods` | Riusa le mappe annuali o costruisce su richiesta quelle mensili per la categoria scelta. Conserva periodi vuoti ed estremi parziali. |
| `periodDiversityCharts`, `discoveryBreakdown` | Conteggi distinti e ripartizione delle novità, incluse le prime comparse dell’artista dei brani nuovi. |
| `artistPatterns`, `renderArtistPatterns` | Riusa giorni e totali del periodo, conta i mesi con almeno due giorni distinti per artista e mostra il diagramma a dispersione. |
| `profileStats`, `renderArtistProfile` | Scheda individuale, ripartizioni e conteggio degli altri artisti una volta per sessione condivisa nel periodo. |
| `renderDiversity` | Distribuzione delle riproduzioni per brano, indicatori di diversità per periodo e anno, varietà a barre, scoperte in conteggi o percentuali sui totali distinti, grafici e matrice Jaccard. |
| `renderArtists` | Usa il periodo comune e offre indicatore, aggregazione e selezione degli artisti. |
| `artistList`, `artistChips` | Ricerca, visualizza selezioni e gestisce limite 30 artisti. |
| `validateRange` | Controlla gli estremi inclusivi del periodo generale. |
| `renderArtistResults` | Ricerca binaria e scansione separata degli eventi di ogni artista, costruzione di serie complete e CSV. |
| `renderRankingEvolution` | Top 10 per anno o mese, posizioni, volumi e quote sul totale, tabella e CSV. |

### Interfaccia e sicurezza dell'export

`render` aggiorna il titolo. `kpis` e `card` collocano le note accanto ai dati. Le due viste di Classifiche usano `renderRankings` e `renderRankingEvolution`, con entità e metrica condivise. `artistLeaders` calcola i pesi tra le due date incluse, conservandoli in cache finché restano invariate date e metrica. Il filtro del periodo resta visibile in tutte le schede. Graduatoria, serie e CSV degli artisti usano gli stessi estremi di calendario. La navigazione aggiorna aria-selected, aria-labelledby e tabindex e gestisce frecce, Home ed End. I pesi complessivi degli artisti sono precalcolati una sola volta in `artistMs` prima dell’ordinamento iniziale.


| Funzione | Compito |
|---|---|
| `$`, `fmt`, `f1`, `f2`, `pct`, `esc` | Accesso DOM, formattazione italiana, gestione null, escaping HTML. |
| `select`, `control`, `rankingSwitch`, `card`, `plotBox`, `kpis` | Generano elementi HTML riutilizzabili. |
| `table` | Genera intestazioni, celle e pulsante CSV con escaping dei contenuti. La tabella è sempre visibile salvo quando il chiamante fornisce un titolo `summary` per aprirla sotto un grafico. |
| `metricHoverFormat` | Formato numerico dei tooltip, con conteggi interi e valori decimali per minuti e medie. |
| `safeCsv`, `downloadCsv` | Quoting, protezione di base dalle formule per stringhe che iniziano con =,+,-,@, BOM e delimitatore ;, scaricamento Blob locale. Le tabelle riportano valori visualizzati, non esatti. |
| `renderPlot`, `line`, `bar` | Configura Plotly, crea tracce e layout, consente zoom, legenda, PNG. |
| `mount` | Rimuove grafici precedenti con Plotly.purge e sostituisce pannello. |
| `bind` | Aggiorna una proprietà dello stato e richiama render al cambio di controllo. |
| `render` | Aggiorna navigazione e stato periodo, chiama sezione corrente o mostra errore. |
| `presetDates` | Imposta date da preset anno/mese/intero; segnala mesi fuori copertura. |

I moduli HTML di Top N e del periodo usano un unico handler submit per pulsante e tasto Invio. I controlli impediscono di applicare un Top N non intero o fuori limite e periodi con date invalide o invertite. `syncPeriodApply` abilita Applica quando le date personalizzate differiscono dall’intervallo applicato. Gli handler finali gestiscono schede, date, Applica/Tutto lo storico e avvio. Il report usa risorse incorporate e non richiede Internet. I limiti dei grafici (100 barre, 30 artisti) riducono la complessità visiva; non campionano i dati. La memoria dipende dal numero di eventi, entità, giorni e grafici; gli export molto più grandi possono richiedere più RAM. Le funzioni statistiche sono in JS per aggiornare in tempo reale senza rigenerare l'HTML.

## 4. Errori e manutenzione

- File inesistente: controllare percorso e virgolette nel terminale. Se usi l'argomento esplicito, non c'è fallback.
- Colonne mancanti: usare CSV del preparatore senza rinominare i campi. CSV con separatore `;` non è il formato di input previsto.
- Durata non positiva, URI invalido o timestamp malformato: correggere o rigenerare l'input; non vengono scartati silenziosamente.
- Fuso sconosciuto: installare tzdata e usare nome IANA valido, es. Europe/Rome.
- Modulo Plotly non trovato: installare requirements nello stesso interprete Python utilizzato per eseguire il codice.
- File bloccati su Windows: chiudere editor e viewer che mantengono lock, ripetere comando.
- Periodo senza eventi: conteggi zero e indici con denominatore zero non definiti.
- Periodi vuoti fuori dalla copertura: scegliere date entro gli estremi osservati.

Per aggiungere un'analisi: definire prima unità, metrica e denominatore; aggiungere aggregato in `analyse` o calcolo dedicato, funzione di sezione, controlli e note metodologiche. Per modificare layout, intervenire su template/CSS. Per aggiungere colonne al dataset, aggiornare il contratto FIELDS e valutare impatto privacy. Eseguire i test di parità e rigenerare il report dopo le modifiche.
