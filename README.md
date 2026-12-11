# Spotify Listening Analytics

Progetto locale per preparare e analizzare la Extended Streaming History di Spotify. La dashboard è un singolo HTML interattivo, con dati e Plotly incorporati: non richiede un server e si consulta offline.

## Avvio rapido (Windows / VS Code)

Scarica o clona il progetto, apri la cartella in VS Code e usa PowerShell. Per generare la dashboard, usa il tuo export della cronologia estesa di Spotify oppure un CSV già preparato.

Serve Python 3.9 o successivo. Copia i JSON originali in `data/raw/`, anche dentro una sottocartella, e prepara l’ambiente virtuale.

```powershell
python --version
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe run_pipeline.py
```

Il launcher cerca i JSON in `data/raw/`, prepara i dati in `data/processed/` quando necessario e apre `reports/spotify_dashboard.html` nel browser predefinito. I risultati già aggiornati vengono riutilizzati.

Senza ambiente virtuale puoi usare `python -m pip install -r requirements.txt` e `python run_pipeline.py`. L'installazione richiede normalmente Internet; la generazione e la consultazione no.

## Avvio automatico — `run_pipeline.py`

```powershell
python run_pipeline.py
```

Il launcher esegue le fasi necessarie usando gli script di preparazione e generazione già presenti. Riutilizza la dashboard quando è aggiornata e apre il file nel browser. In presenza di un CSV o SQLite già pronto può generare il report direttamente dai dati elaborati.

Al primo avvio, i risultati esistenti vengono confrontati con le date dei file da cui dipendono. Le esecuzioni successive confrontano firme SHA-256 dei JSON, dei dati utilizzati, degli script e dei sorgenti dell’interfaccia. I cambiamenti ai JSON o al preparatore aggiornano i dati e il report. I cambiamenti al CSV o all’interfaccia aggiornano il report. Il controllo rileva anche i cambiamenti di contenuto con data di modifica invariata e la rimozione di singoli JSON.

Il file locale `reports/.pipeline_state.json` conserva le firme. Puoi usare `--force` per rigenerare usando i dati disponibili. `--no-open` esegue gli aggiornamenti lasciando il browser chiuso.

```powershell
python run_pipeline.py --force
python run_pipeline.py --no-open
python run_pipeline.py "data/raw/export.zip"
python run_pipeline.py --timezone "Europe/Rome"
```

La dashboard viene sostituita al termine di una generazione riuscita. In caso di errore, il comando si interrompe indicando la fase da correggere. Una preparazione già completata può essere riutilizzata al tentativo successivo. Il launcher coordina un aggiornamento alla volta.

## Utilizzare direttamente il CSV precedente

Copia `streaming_history_musicale.csv`, prodotto dallo script di preparazione, in `data/processed/`. Il comando senza argomenti preferisce quel CSV e, solo se è assente, cerca `streaming_history_musicale.sqlite3` nella stessa cartella. I percorsi predefiniti sono relativi alla cartella dello script, non al terminale. Se entrambi esistono, **il CSV ha priorità anche se SQLite è più recente**: mantienili sincronizzati oppure indica esplicitamente quello desiderato. Un CSV malformato produce un errore, senza ripiegare silenziosamente su SQLite.

Puoi anche indicare un file in qualsiasi cartella:

```powershell
python build_dashboard.py "C:\Dati\streaming_history_musicale.csv"
python build_dashboard.py "data/processed/streaming_history_musicale.sqlite3"
python build_dashboard.py "C:\Dati\streaming_history_musicale.csv" --output "reports/mio_report.html"
python build_dashboard.py --timezone "Europe/Rome"
python build_dashboard.py --help
```

CSV e SQLite sono alternative, non si concatenano. Non è richiesta la conversione in un database. Il report viene sovrascritto a ogni generazione; i file di input non vengono modificati. Chiudi eventuali editor che tengono bloccati i file su Windows. Il CSV richiesto è quello pulito a sei campi, con virgola e codifica UTF-8 (BOM ammesso). Evita di risalvarlo da Excel con separatori o date diversi.

## Preparazione dei dati — `prepare_history.py`

Il primo script trasforma la cronologia estesa originale di Spotify in una tabella musicale unica, utilizzabile indipendentemente dalla dashboard. Richiede Python 3.9 o successivo e usa soltanto librerie standard: non occorre installare pacchetti per questa fase.

### Input ed esecuzione

Richiedi a Spotify la **Extended Streaming History** e colloca i JSON estratti in `data/raw/`. Lo script cerca ricorsivamente `Streaming_History_Audio*.json` e `Streaming_History_Video*.json`, comprese le sottocartelle dell’export.

Dalla cartella del progetto esegui

```powershell
python prepare_history.py
```

Il percorso predefinito `data/raw/` è relativo alla cartella di `prepare_history.py`. L’output predefinito è `data/processed/`, nella stessa cartella del progetto. Entrambi funzionano anche quando il terminale si trova altrove e lo script viene richiamato con il percorso completo.

Puoi anche indicare esplicitamente uno ZIP, una cartella diversa e una destinazione personalizzata.

```powershell
python prepare_history.py "data/raw/Spotify Extended Streaming History.zip"
python prepare_history.py "C:\Dati\cartella_json"
python prepare_history.py "data/raw/export.zip" --output "C:\Dati\elaborati"
python prepare_history.py --keep-exact-duplicates
python prepare_history.py --help
```

Lo ZIP viene letto direttamente quando è indicato come argomento. I percorsi relativi passati a mano vengono risolti dalla cartella del terminale. `--keep-exact-duplicates` conserva anche i record originali completamente identici.

### Operazioni eseguite e motivazioni

1. **Lettura e validazione**: carica i JSON separando Audio e Video; controlla la struttura, la presenza del timestamp e la validità della durata intera. Un record malformato interrompe l'esecuzione, senza scarti silenziosi.
2. **Classificazione**: distingue audiolibri (metadati specifici), podcast (metadati degli episodi), musica (URI `spotify:track:` non vuoto) e contenuti non identificati. Audiolibri e podcast sono riconosciuti prima della musica. I record privi di URI musicale, inclusi eventuali file locali, non sono inclusi.
3. **Filtro musicale**: conserva i brani da entrambe le fonti con `ms_played > 0`. Nessuna soglia minima di 30 secondi: i tempi effettivi degli ascolti brevi restano disponibili. La soglia di 30 secondi viene usata soltanto come indicatore separato nell'analisi.
4. **Confronto Audio/Video**: confronta i record completi, i sei campi di output, contenuto + timestamp + durata, contenuto + timestamp e solo timestamp, prima e dopo il filtro. Una coincidenza parziale non dimostra che due eventi siano duplicati. Verifica anche le sovrapposizioni temporali dello stesso brano, stimando l'inizio come fine meno durata; si tratta di una stima, non di una ricostruzione delle sessioni.
5. **Unione e deduplicazione**: elimina soltanto i record identici in tutti i campi JSON originali, anche all'interno della stessa fonte (priorità Audio in caso di duplicato tra fonti). Mantiene le coincidenze nei soli sei campi esportati e le sovrapposizioni temporali non dimostrate duplicate. Ordina gli eventi per istante di fine riproduzione, conservando il timestamp originale.
6. **Esportazione**: genera CSV e SQLite con gli stessi sei campi, senza piattaforma, paese o IP. Crea un database nuovo, con indici su timestamp, URI e artista, e ne verifica l'integrità. Scrive un report diagnostico JSON aggregato.

### Struttura dei dati puliti

| Campo | Descrizione |
|---|---|
| `ts` | Timestamp di fine riproduzione, ISO 8601 con fuso |
| `ms_played` | Durata effettiva in millisecondi, intero positivo |
| `spotify_track_uri` | Identificativo Spotify del brano |
| `master_metadata_track_name` | Titolo del brano |
| `master_metadata_album_artist_name` | Nome dell'artista dell'album |
| `master_metadata_album_album_name` | Titolo dell'album |

Nella cartella `data/processed/` vengono scritti:

| File | Contenuto |
|---|---|
| `streaming_history_musicale.csv` | CSV delimitato da virgole, UTF-8 con BOM, sei colonne |
| `streaming_history_musicale.sqlite3` | Database con tabella `streaming_history`, stessi sei campi |
| `report_verifica.json` | Conteggi per fonte, tipo e durata, confronti, duplicati, sovrapposizioni stimate, estremi temporali, durata totale e campi nulli o assenti |

I dati originali non vengono modificati. Le esecuzioni successive sostituiscono gli output; CSV e JSON sono riscritti, mentre SQLite viene creato in un file temporaneo e sostituito dopo il controllo di integrità. Le tre scritture non sono una singola transazione: in caso di interruzione, riesegui la preparazione prima di generare la dashboard.

### Consultare le verifiche

Il report `data/processed/report_verifica.json` contiene i risultati delle verifiche relativi ai dati elaborati nell’ultima esecuzione. Per l’elenco delle funzioni e delle chiavi di confronto consulta [Architettura e funzioni](docs/ARCHITETTURA_E_FUNZIONI.md).

## Aggiornamento completo con un nuovo export

Per aggiornare l’intera analisi, colloca l’export completo aggiornato in `data/raw/` e riesegui i due comandi. Usa una cartella contenente l’export completo che vuoi elaborare.

```powershell
python prepare_history.py
python build_dashboard.py
```

Usa un export completo se desideri sostituire la cronologia intera; non sommare export sovrapposti senza una strategia di integrazione. Il secondo script legge il CSV appena prodotto e genera `reports/spotify_dashboard.html`, senza deduplicare ulteriormente. Se vuoi leggere SQLite, specificane il percorso esplicitamente.

## Usare la dashboard

La **Panoramica** evidenzia minuti ascoltati senza decimali, riproduzioni totali, riproduzioni di almeno 30 secondi (conteggio e percentuale sul totale del periodo), artisti, brani e album distinti. Sotto i sei valori principali sono sempre visibili le schede secondarie, compresa la durata mediana. La tabella con percentili, media e deviazione standard è sempre visibile. **Mostra dati**, sotto **Riproduzioni per durata**, apre la tabella con conteggi e quote per fascia. L’istogramma usa intervalli di 15 secondi. Dal riepilogo dei cinque artisti per minuti puoi aprire la classifica del periodo. Il filtro del periodo applica subito anno e mese; per le date personalizzate premi **Applica**. Le date sono inclusive. Per confermare le date personalizzate puoi premere **Invio** oppure **Applica**.

In **Diversità**, le schede delle scoperte riportano anche il totale distinto di artisti, brani e album ascoltati nel periodo. Una scoperta è una prima comparsa nel periodo selezionato, assente nello storico precedente disponibile. **Varietà nel tempo** conta artisti, brani o album distinti per anno o mese. **Scoperte nel tempo** divide ogni barra tra presenze note e nuove. Per i brani distingue le novità di artisti già conosciuti da quelle di artisti scoperti nello stesso intervallo. Sono disponibili percentuali, conteggi e tabelle CSV. Il selettore accanto alla matrice di Jaccard sceglie quali insiemi confrontare fra gli anni. **Distribuzione degli ascolti per brano** mostra quanti brani hanno totalizzato lo stesso numero di riproduzioni nel periodo selezionato. **Mostra dati** apre i conteggi esatti, con la quota dei brani e il download CSV.

In **Classifiche** alterna **Classifica del periodo** ed **Evoluzione della Top 10**: artista/brano/album e indicatore restano gli stessi. La prima vista permette da 1 a 1.000 posizioni (massimo 100 nel grafico). Dopo aver modificato **Top N**, puoi confermare con **Invio** oppure **Aggiorna Top N**. La seconda ricalcola le Top 10 per anno o mese e mostra posizioni, volumi, quote sul totale e tabella completa.

**Nel tempo** e **Artisti** consentono anche il raggruppamento per **Trimestre** (T1 gennaio–marzo, T2 aprile–giugno, T3 luglio–settembre, T4 ottobre–dicembre). In **Nel tempo**, scegli **Totale** o **Media giornaliera** nel grafico dell’andamento. La media divide per tutti i giorni selezionati in ciascun intervallo, compresi quelli senza ascolti.

Il **Periodo di analisi** è condiviso da tutte le schede. Con **Anno** o **Mese**, le frecce ai lati della selezione passano direttamente all’intervallo adiacente. Puoi anche scegliere direttamente il mese o l’anno. L’intervallo applicato è sempre visibile in forma compatta, con il numero di giorni accanto al titolo. Con **Date personalizzate**, **Applica** si attiva quando modifichi le date. Il pulsante o il tasto **Invio** confermano la selezione. **Tutto lo storico** torna all’intera cronologia disponibile. **Artisti** consente di scegliere indicatore e aggregazione. **Più ascoltati nel periodo** mostra fino a 20 artisti ordinati secondo l’indicatore e le date del confronto; **Tutti** cerca nell’intero storico. Cambiare elenco conserva la selezione. **Seleziona i primi 3** sostituisce la selezione con i primi tre del periodo; puoi confrontare fino a 30 artisti. I risultati si aggiornano subito.

In **Artisti → Scheda artista**, cerca un nome e premi **Apri scheda** o **Invio**. Trovi le ore annuali, i mesi attivi, le date, il picco mensile, la posizione assoluta, le quote di brani e album e gli artisti presenti nelle stesse sessioni. Le sessioni sono stimate con una soglia di pausa di 30 minuti.

In **Artisti → Intensità e costanza** ogni punto rappresenta un artista. Puoi variare le soglie dei quattro gruppi, visualizzare tutti i nomi e selezionare un punto per aprirne la scheda.

I tooltip mostrano i conteggi delle riproduzioni senza decimali. Le medie giornaliere e mobili mantengono i decimali.

Grafici con zoom, legenda, tooltip e download PNG; tabelle con download CSV (punto e virgola, BOM UTF-8, valori visualizzati arrotondati). I tre indicatori restano distinti: riproduzioni positive, riproduzioni ≥30 secondi e minuti effettivi. Da tastiera puoi usare le frecce nella barra delle sezioni e i tasti Home ed End.

## Documentazione

- [Metodologia statistica](docs/METODOLOGIA.md): filtri, formule, denominatori, interpretazione e limiti di tutte le sezioni.
- [Architettura e riferimento delle funzioni](docs/ARCHITETTURA_E_FUNZIONI.md): flusso dei dati, formato, funzioni Python e JavaScript, struttura dei file e gestione degli errori.
- [Verifiche e test](docs/VERIFICHE.md): procedura di controllo riproducibile e test del progetto.

## File principali

| Percorso | Funzione |
|---|---|
| `run_pipeline.py` | Aggiorna le fasi necessarie e apre la dashboard nel browser |
| `prepare_history.py` | Prepara CSV, SQLite e report di verifica a partire dall’export Spotify |
| `build_dashboard.py` | Genera la dashboard HTML da CSV o SQLite |
| `data/raw/` | JSON originali dell’export Spotify |
| `data/processed/` | CSV, SQLite e report diagnostico generati |
| `reports/` | Dashboard HTML generate |
| `analytics_assets/` | Template HTML, foglio CSS e logica JavaScript |
| `analytics_assets/js/modules.json` | Elenco ordinato dei moduli JavaScript da incorporare nell’HTML |
| `analytics_assets/js/` | Moduli condivisi per dati, stato, analisi, componenti, grafici e navigazione |
| `analytics_assets/js/pages/` | Codice delle sei pagine della dashboard |
| `requirements.txt` | Dipendenze Python |
| `docs/` | Metodologia, architettura e verifiche riproducibili |
| `tests/` | Test con dati sintetici |
| `.gitignore` | Regole per escludere dati personali, risultati generati e ambiente virtuale |

Le esecuzioni creano localmente `data/processed/` con CSV, SQLite e report diagnostico e `reports/` con la dashboard. L’HTML incorpora la cronologia musicale personale. Le regole di `.gitignore` escludono i contenuti di `data/raw/`, `data/processed/` e `reports/`, gli export Spotify e gli archivi ZIP dai commit Git. I file `.gitkeep` mantengono visibili le tre cartelle vuote nel repository. I template in `analytics_assets/` sono sorgenti del progetto e vengono versionati.

## Organizzazione del JavaScript

I sorgenti sono suddivisi per responsabilità. `core.js` prepara indici e dizionari, `state.js` raccoglie le selezioni, `analysis.js` contiene calcoli e aggregazioni, `components.js` costruisce gli elementi dell’interfaccia e `charts.js` configura Plotly. I file in `pages/` compongono le sei pagine. `navigation.js` gestisce filtri e navigazione, mentre `main.js` avvia la dashboard.

`build_dashboard.py` legge i file nell’ordine dichiarato in `analytics_assets/js/modules.json` e li incorpora in un unico script nel report HTML, insieme a CSS, Plotly e dati. Per aggiornare il report esegui `python run_pipeline.py`. Il launcher controlla le firme del manifest e di tutti i moduli elencati. Il generatore Python esegue l’assemblaggio dei sorgenti.

Per intervenire su una pagina, modifica il relativo file in `pages/`. Per aggiungere un modulo, inserisci il percorso relativo alla cartella `js/` in `modules.json`, collocandolo prima dei file che ne inizializzano i valori. `main.js` avvia l’applicazione dopo il caricamento degli altri moduli.
