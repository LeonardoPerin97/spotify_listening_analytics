# Copertine degli album

La dashboard incorpora le miniature quando genera l’HTML. Puoi aprirla offline e continuare a usarla mentre scarichi le immagini. Se una copertina manca, al suo posto compare un disco.

- [Primo download e avanzamento](#primo-download-e-avanzamento)
- [Se compare HTTP 503](#se-compare-http-503)
- [Comandi e ripresa](#comandi-e-ripresa)
- [Come viene scelta la copertina](#come-viene-scelta-la-copertina)
- [Immagini personali](#immagini-personali)
- [File salvati sul computer](#file-salvati-sul-computer)
- [Dove intervenire nel codice](#dove-intervenire-nel-codice)

## Primo download e avanzamento

Apri PowerShell nella cartella che contiene `run_pipeline.py`. Se hai già elaborato lo storico, puoi saltare il primo comando.

```powershell
python run_pipeline.py
python run_pipeline.py --covers top 500 --covers-only
```

Durante il download puoi controllare i progressi da un secondo terminale.

```powershell
python run_pipeline.py --covers status
```

Lo stato legge i dati elaborati e i file locali, senza scrivere né contattare i servizi. Mostra la copertura dell’archivio e delle Top 50, 500 e 2.000 più piccole dell’archivio. I due conteggi rispondono a domande diverse.

- **Album coperti** indica quanti album hanno una miniatura, per esempio 60 su 500.
- **Riproduzioni coperte** indica quante volte hai ascoltato quegli album sul totale degli ascolti della stessa selezione.

Con 60 immagini già disponibili nella Top 500 restano al massimo 440 album da cercare. Le voci già controllate di recente senza esito possono ridurre ancora il numero. Durante un passaggio, «Esaminate» include anche le ricerche fallite. La velocità conta le immagini salvate al minuto. Il programma sospende la stima del tempo in caso di errori o finché non salva la prima immagine.

**Per vedere le nuove copertine**, esegui `python run_pipeline.py` e ricarica la pagina se era già aperta. Senza `--covers-only` la pipeline aggiorna il report direttamente a fine ricerca. Mantieni un solo download attivo per progetto.

## Se compare HTTP 503

Guarda il nome del servizio prima del codice. Un 503 indica che quella richiesta non è stata soddisfatta. Da solo non permette di stabilire se la causa sia il carico del servizio o un limite di traffico.

**Se leggi ripetutamente “MusicBrainz · HTTP 503”**, premi Ctrl+C una volta, attendi il salvataggio e riprendi lo stesso lotto con la fonte alternativa.

```powershell
python run_pipeline.py --covers resume --wikidata --covers-only
```

Se non hai un lotto salvato, usa `python run_pipeline.py --covers top 500 --wikidata --covers-only`. Con questa opzione il programma evita tutte le richieste a MusicBrainz. Le voci irrisolte rimangono nel lotto. Quando il servizio torna disponibile, completa la ricerca ordinaria e aggiorna la dashboard.

```powershell
python run_pipeline.py --covers resume --covers-only
python run_pipeline.py
```

**Se l’errore riguarda Cover Art Archive**, anche la modalità Wikidata usa quel servizio per scaricare le immagini. Controlla la pausa con `--covers status` e riprendi dopo l’attesa. Se il problema riguarda Wikimedia, puoi riprendere senza `--wikidata` per identificare gli album tramite MusicBrainz.

### Come funzionano le attese

Il programma può lavorare su due album contemporaneamente. Ogni servizio gestisce una richiesta alla volta e ha una pausa indipendente.

| Servizio | Intervallo minimo fra richieste | Timeout di rete |
| --- | ---: | ---: |
| MusicBrainz | 1,2 s | 10 s |
| Cover Art Archive | 0,5 s | 10 s |
| Wikimedia, inclusi Wikidata e Commons | 1,5 s | 25 s |

Gli errori di rete e HTTP 408, 429, 500, 502, 503 e 504 comportano nuovi tentativi fino a 12 passaggi per album, incluso il primo. L’attesa cresce da 2 a 4, 8, 16 secondi e così via, fino a 5 minuti. Se il server chiede più tempo tramite `Retry-After`, prevale la sua indicazione anche al riavvio. Dopo le risposte valide il ritmo torna gradualmente a quello iniziale.

Il programma sospende il servizio per il resto dell’esecuzione dopo 12 errori consecutivi, un HTTP 403 o un’attesa richiesta superiore a un’ora. In caso di 403 ripetuti verifica che il servizio sia accessibile. I progressi già salvati restano disponibili.

## Comandi e ripresa

Queste opzioni seguono `python run_pipeline.py`. Aggiungi `--covers-only` per scaricare senza rigenerare il report, se hai già un CSV o un database elaborato.

| Opzioni | Quando usarle |
| --- | --- |
| `--covers quick` | Per provare sui primi 50 album per riproduzioni |
| `--covers top 500 --limit 100` | Per cercare fino a 100 album ancora da elaborare fra i primi 500 |
| `--covers all --artist "Opeth"` | Per cercare nell’intero storico di un artista |
| `--covers all` | Per estendere la ricerca a tutti gli album |
| `--covers resume` | Per completare l’ultimo lotto, comprese le voci rinviate |
| `--covers retry` | Per riprovare solo gli errori nell’archivio o per l’artista indicato |
| `--covers update` | Per cercare anche le copertine assenti verificate negli ultimi sette giorni |
| `--covers top 500 --wikidata` | Per identificare gli album senza contattare MusicBrainz |
| `--covers top 500 --commons` | Per consentire anche la ricerca di un’immagine su Wikimedia Commons |
| `--covers status` | Per leggere copertura, errori, voci rinviate, pause e lavoro residuo |

Il filtro artista precede la Top. La Top comprende anche le immagini esistenti. Dopo averle escluse, il programma dà priorità agli album mai cercati, poi agli esiti più vecchi. Infine applica `--limit`. Un album può richiedere più richieste HTTP. Per passare al lotto successivo dopo averne completato uno con un limite, ripeti il comando iniziale.

**Ripresa dopo Ctrl+C.** Il programma salva l’ordine degli album e le opzioni del lotto. Con `resume` non indicare di nuovo `--artist`, `--limit` o `--commons`. Ripeti invece `--wikidata` ogni volta che vuoi usare la modalità alternativa. Una nuova ricerca con album da elaborare sostituisce la selezione da riprendere, conservando i risultati precedenti.

| Stato | Significato | Passo successivo |
| --- | --- | --- |
| `found` | Immagine salvata | Rigenera il report |
| `error` | Richiesta o elaborazione fallita | Leggi il motivo, poi usa `resume` per il lotto o `retry` per gli errori |
| `deferred` | Wikidata non ha risolto l’album o manca il fronte del gruppo | Usa `resume` senza `--wikidata` |
| `missing` | Ricerca ordinaria conclusa senza immagine | Aggiungi un file personale, attendi sette giorni o usa `update` |

La ripresa salta gli album già coperti e le assenze confermate durante quel lotto. Per i nuovi lotti, una fonte aggiuntiva applicabile o un file personale possono anticipare il controllo di un’assenza recente. Le immagini valide restano disponibili anche con `update`.

## Come viene scelta la copertina

Il diagramma segue un album selezionato. Le frecce descrivono una ricerca completata. Gli errori di rete seguono le regole di attesa indicate sopra.

```mermaid
flowchart TD
    A{Miniatura già presente?} -->|Sì| B[Riusa il WebP]
    A -->|No| C{File personale univoco?}
    C -->|Sì| D[Converti e salva in WebP]
    C -->|No| E{Modalità}
    E -->|Ordinaria| F[ID locale o MusicBrainz]
    E -->|Wikidata| G[ID locale o Wikidata]
    F --> H[Cover Art Archive · gruppo ed eventuali edizioni]
    G --> I[Cover Art Archive · solo gruppo identificato]
    H --> J{Fronte disponibile?}
    I --> J
    J -->|Sì| D
    J -->|No| K[Valuta Commons se abilitato e con ID noto]
    K --> L[Salva la miniatura o registra l’esito]
```

### Ricerca ordinaria

1. Il programma riusa l’identificativo del gruppo di pubblicazioni, se disponibile. Un gruppo riunisce edizioni diverse dello stesso album, per esempio CD e vinile.
2. Altrimenti cerca in discografia o su [MusicBrainz](https://musicbrainz.org/). Confronta titolo e credito completo dell’artista, uniformando Unicode, maiuscole, spazi e apostrofi tipografici. Accetta un solo identificativo compatibile. Le diciture aggiuntive nel titolo, come “Deluxe”, restano significative.
3. Chiede al [Cover Art Archive](https://coverartarchive.org/) il fronte del gruppo da 250 pixel. Se manca o il gruppo non è stato risolto, cerca fino a tre edizioni ufficiali compatibili, tutte dello stesso gruppo. Un 404 del fronte indica che quell’immagine manca. La copertina trovata può appartenere a un’altra edizione.

**Discografie per 30 giorni.** Con almeno tre album ancora da identificare per lo stesso artista, un abbinamento sicuro con un solo artista accreditato permette di recuperarne il catalogo per ID. Le pagine contengono fino a 100 gruppi. Il programma salva i progressi pagina per pagina e usa solo cataloghi completi per le nuove associazioni automatiche. Per un artista con N album da identificare, il limite è il minore tra 10 e N − 1 pagine. Oltre questa soglia il programma passa alle ricerche mirate. Alla scadenza si aggiorna il catalogo alla prossima ricerca utile. **Le immagini già scaricate non scadono.**

### Due opzioni indipendenti

- **`--wikidata` cambia come si identifica l’album.** Dopo gli ID locali, interroga [Wikidata](https://www.wikidata.org/) a gruppi di massimo sei artisti. Usa i nomi in inglese e italiano, l’interprete (P175) e l’ID del gruppo (P436). Confronta i titoli sul computer ed esclude più interpreti e abbinamenti ambigui. Divide le richieste troppo lunghe o troncate quando possibile. Se il fronte manca, non cerca edizioni su MusicBrainz.
- **`--commons` aggiunge una fonte di immagini.** Se il gruppo è noto e il fronte risulta assente, cerca su Wikidata un’unica immagine (P18) associata al gruppo. Verifica su [Wikimedia Commons](https://commons.wikimedia.org/) che il nome suggerisca una copertina, il formato sia quasi quadrato e i metadati indichino pubblico dominio o CC0 senza obbligo di attribuzione. Conserva file, pagina e indicazione di licenza. La disponibilità è limitata.

**Dati inviati.** MusicBrainz riceve artista, titolo o ID. Cover Art Archive riceve l’ID del gruppo o dell’edizione. La ricerca alternativa invia a Wikidata i nomi degli artisti. Per Commons si usano l’ID del gruppo e il nome del file. I file Spotify, le date, le durate e i conteggi restano sul computer. Non servono chiavi API.

## Immagini personali

Inserisci ad esempio `data/covers/local/Opeth/Damnation.jpg`, poi esegui `python run_pipeline.py --covers all --artist "Opeth"`. Il programma cerca il file personale prima della rete per gli album ancora scoperti. Se due file corrispondono alla stessa coppia normalizzata, non ne sceglie uno arbitrariamente.

Sono ammessi JPEG, PNG e WebP entro 15 MB e 4 milioni di pixel. Le risposte di rete hanno un limite di 2 MB. La conversione mantiene le proporzioni e produce un WebP di massimo 128 × 128 pixel, qualità 80.

Se Windows non accetta un carattere del titolo, leggi il nome atteso in `missing_covers.csv`. Salva direttamente la miniatura in formato WebP entro 100.000 byte con quel nome in `data/covers/images/`, poi esegui `python run_pipeline.py`.

## File salvati sul computer

I percorsi sono relativi a `data/covers/`, esclusa da Git. Puoi aggiornare il codice senza migrare questa cartella.

| Percorso | Contenuto |
| --- | --- |
| `images/` | Miniature pronte per l’HTML |
| `local/` | Immagini personali organizzate per artista e titolo |
| `covers.json` | Indice degli esiti con identificativi, date, provenienza e motivi degli errori disponibili |
| `progress.jsonl` | Esiti successivi all’ultimo salvataggio dell’indice, integrati ogni 500 risultati e alla chiusura |
| `job.json` | Selezione ordinata da riprendere, modalità, artista, data di avvio e scelta di Commons |
| `pauses.json` | Primo istante consentito per riprovare ogni servizio |
| `missing_covers.csv` | Album scoperti nell’archivio o per l’artista esaminato, anche fuori dalla Top, con ascolti e nome del file atteso |
| `discographies/` | Titoli e identificativi MusicBrainz per artista, conservati per 30 giorni |
| `wikidata/` | Cataloghi Wikidata per 30 giorni, oppure sette se vuoti |

La chiave di ogni WebP è lo SHA-256 della coppia esatta artista e titolo serializzata con `json.dumps([artist, album], ensure_ascii=False)` in UTF-8. Spazi e accenti influiscono sulla chiave. Il programma verifica anche le vecchie grafie riconosciute dell’artista, così può riusare i file precedenti.

## Dove intervenire nel codice

Il punto di ingresso per il download è `pipeline.sync_covers()`, che legge lo storico, applica gli alias degli artisti e chiama `covers.sync()`. La modalità `status` termina dopo la lettura. Per generare il report, `build_dashboard.py` chiama `covers.embedded()` e incorpora le miniature degli album presenti nello storico in `DATA.covers`.

| Modulo in [spotify_analytics/covers](../spotify_analytics/covers/) | Responsabilità |
| --- | --- |
| [`__init__.py`](../spotify_analytics/covers/__init__.py) | Espone `sync` ed `embedded` |
| [manager.py](../spotify_analytics/covers/manager.py) | Selezione, ordinamento, stato e ripresa del lotto |
| [batch.py](../spotify_analytics/covers/batch.py) | Esecuzione concorrente, passaggi successivi, avanzamento, Ctrl+C e salvataggi |
| [downloader.py](../spotify_analytics/covers/downloader.py) | Richieste HTTP, pause, diagnosi degli errori e ricerca di una singola immagine |
| [cache.py](../spotify_analytics/covers/cache.py) | Chiavi, indice, registro incrementale, pause salvate e CSV |
| [musicbrainz.py](../spotify_analytics/covers/musicbrainz.py) | Confronto di crediti, gruppi, edizioni e discografie |
| [wikidata.py](../spotify_analytics/covers/wikidata.py) | Identificazione alternativa e cataloghi locali |
| [commons.py](../spotify_analytics/covers/commons.py) | Controllo di nome, proporzioni, provenienza e licenza |
| [images.py](../spotify_analytics/covers/images.py) | File personali, conversione WebP e incorporamento nell’HTML |
| [config.py](../spotify_analytics/covers/config.py) | Indirizzi, tempi, limiti, scadenze e qualità delle immagini |

Per seguire un 503 parti da `Service.get()` e `Service.slow_down()` in `downloader.py`. Poi esamina `Batch.finish()` in `batch.py` per vedere se l’album tornerà in coda. `MAX_ERRORS` riguarda il servizio, `MAX_PASSES` il singolo album. In `config.py` i tempi sono in secondi e le dimensioni in byte o pixel.

Per usare il pacchetto da un altro script importa `sync` ed `embedded` con `from spotify_analytics.covers import sync, embedded`. Per eventuali funzioni di supporto importa direttamente dal modulo indicato in tabella.

Per eseguire le [verifiche](VERIFICHE.md) delle copertine senza contattare servizi esterni usa dalla radice del progetto il comando seguente.

```powershell
python -m unittest discover -s tests -p "*cover*.py"
```
