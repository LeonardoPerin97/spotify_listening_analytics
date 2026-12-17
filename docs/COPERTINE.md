# Copertine di album e brani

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
    A{File personale valido?} -->|Sì| B[Usa la miniatura personale]
    A -->|No| C{Miniatura già scaricata?}
    C -->|Sì| M[Riusa il WebP]
    C -->|No| E{Modalità di ricerca}
    E -->|Ordinaria| F[ID locale o MusicBrainz]
    E -->|Wikidata| G[ID locale o Wikidata]
    F --> H[Cover Art Archive · gruppo ed eventuali edizioni]
    G --> I[Cover Art Archive · solo gruppo identificato]
    H --> J{Fronte disponibile?}
    I --> J
    J -->|Sì| D[Salva in WebP]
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

### Foto degli artisti nelle classifiche

Crea `data/covers/local_artists/` e salva una foto per artista direttamente nella cartella. Per esempio, usa `data/covers/local_artists/Linkin Park.jpg`. Scegli una foto con il soggetto al centro per il ritaglio circolare. Dopo ogni modifica esegui `python run_pipeline.py` e ricarica la pagina. Le foto restano locali e vengono incorporate nel report. Il comando di download cerca solo copertine di album.

Usa il nome mostrato in dashboard. Il programma riconosce anche le grafie già associate all’artista. Se il nome è ambiguo, la foto è illeggibile o ci sono più file per lo stesso artista, il terminale segnala il problema e la classifica usa la prima alternativa disponibile.

1. Foto personale dell’artista.
2. Copertina dell’album con più riproduzioni nel periodo fra quelli dello stesso artista con un’immagine disponibile.
3. Stesso criterio sull’intero storico se nel periodo manca ogni copertina.
4. Icona dell’artista.

La scelta vale per **Classifiche → Artisti**, per il PNG e per le Top 5 in **Panoramica** e **Nel tempo**. Cambiare l’indicatore della classifica mantiene la stessa immagine a parità di date.

### Assegnare o sostituire una copertina

1. Nella cartella di `run_pipeline.py` crea le sottocartelle mancanti indicate nella tabella.
2. Salva una sola immagine per titolo, usando artista e titolo riportati nella dashboard. Per i brani puoi consultare le colonne **Artista album** e **Titolo in dashboard** di `reports/identita_brani.csv`.
3. Esegui `python run_pipeline.py`. Ricarica la pagina se è già aperta. Questo comando funziona offline.

| Destinazione | Esempio | Effetto |
| --- | --- | --- |
| Album | `data/covers/local/The Ocean/Phanerozoic II - Mesozoic - Cenozoic.jpg` | Cambia la copertina dell’album e di tutti i brani che la usano. |
| Singolo brano | `data/covers/local_tracks/Artista/Titolo del brano.jpg` | Immagine dedicata al brano e alle sue edizioni raggruppate. Ha la precedenza su qualsiasi regola del CSV. |

Per cambiare immagine, sostituisci il file e rilancia lo stesso comando. Se cambi estensione, sposta fuori dalla cartella la copia precedente. Per annullare la scelta, rimuovi il file personale e rigenera l’HTML. La pipeline riconosce le modifiche anche a parità di nome e data del file. La copia in `downloaded/` resta intatta.

### Riutilizzare la copertina di un album

Per far usare a un brano la copertina già disponibile di un album dello stesso artista, modifica `data/covers/track_albums.csv`. Salvalo in UTF-8 con la prima riga di intestazione e una riga per brano. Se un campo contiene un punto e virgola, racchiudilo tra virgolette doppie.

```csv
Artista;Brano;Album
Linkin Park;The Emptiness Machine;From Zero
The Ocean;Jurassic | Cretaceous;Phanerozoic II: Mesozoic | Cenozoic
```

Per questi due brani basta una sola immagine per album. La dashboard usa la copertina di *From Zero* per *The Emptiness Machine* e quella di *Phanerozoic II* per *Jurassic | Cretaceous*, anche quando prevalgono gli ascolti del singolo. Le versioni separate, come quella live e quella strumentale, mantengono le proprie associazioni. Il CSV determina anche il sottotitolo nella scheda artista. Se manca la copertina indicata, resta visibile quella dell’edizione prevalente nel periodo.

Se l’album ha già una copertina scaricata, puoi usare direttamente quella. Altrimenti salva la copertina dell’album in `local/Artista/`. Una copia dedicata allo stesso brano in `local_tracks/` impedisce di vedere gli aggiornamenti della copertina dell’album. Per tornare alla scelta automatica, elimina solo la riga interessata dal CSV. Dopo ogni modifica esegui `python run_pipeline.py`.

Fonti delle copertine degli esempi — [From Zero](https://en.wikipedia.org/wiki/File:Linkin_Park_-_From_Zero.png) e [Phanerozoic II](https://www.metalblade.com/theocean/).

### Album di riferimento

La scelta riguarda la copertina dei brani in Panoramica, Nel tempo, Classifiche, Diversità e Artisti, compreso il PNG della classifica. Nella scheda artista il sottotitolo mostra il titolo dell’album di riferimento. Le statistiche, gli URI e gli album di provenienza degli eventi restano invariati.

**Ordine di scelta**

1. L’immagine in `local_tracks/Artista/` ha sempre la precedenza per il brano. Il file da solo non assegna un titolo di album.
2. Una regola univoca in `track_albums.csv` seleziona l’album dello stesso artista e ha precedenza su qualsiasi stima.
3. Per i brani con più URI, la pipeline sceglie un riferimento sull’intero storico dando priorità all’album in studio, poi all’EP e infine al singolo.
4. Senza riferimento, valgono il titolo e la copertina dell’edizione prevalente nel periodo. Se il riferimento esiste ma manca la sua copertina, il sottotitolo resta stabile e solo l’immagine segue l’edizione prevalente. Se manca anche questa, compare l’icona del disco.

Per ogni album l’immagine in `local/Artista/` ha precedenza sulla miniatura scaricata. Quando aggiungi una copertina e rigeneri il report, tutti i brani che fanno riferimento all’album possono usarla.

**Quale pubblicazione viene mostrata**

Il brano deve essere già unificato e comparire con almeno due URI su più pubblicazioni dello stesso artista. Contano solo le pubblicazioni sulle quali hai ascoltato il brano. Il riferimento rimane stabile anche se selezioni un anno in cui avevi ascoltato solo il singolo.

| Pubblicazioni ascoltate | Riferimento |
| --- | --- |
| Singolo ed EP | EP |
| Singolo e album in studio | Album |
| EP e album in studio | Album |
| Singolo, EP e album in studio | Album |
| Singolo e due EP, senza album | Edizione prevalente nel periodo |
| Singolo o EP e due album di pari priorità | Edizione prevalente nel periodo |

**Come si riconosce il formato**

1. Una voce personale in `release_types.json` prevale sui dati automatici, anche quando indica `incerto`.
2. Durante le normali ricerche delle copertine, il programma legge il tipo del gruppo MusicBrainz solo quando la corrispondenza è univoca. Usa `primary-type` e controlla `secondary-types` per escludere raccolte, live, colonne sonore e altre versioni speciali. Registra il formato in `cache/covers.json` anche se manca la miniatura.
3. Per le pubblicazioni senza formato, il programma usa il titolo e il numero di brani distinti ascoltati nello storico. Considera un possibile singolo se il [titolo normalizzato](IDENTITA_BRANI.md) coincide con quello del brano e i brani sono al massimo 3. Considera un possibile album se il titolo è diverso e i brani sono almeno 7. Più URI unificati contano una volta. **Un EP richiede sempre un formato esplicito**. Ascoltare 4, 5 o 6 brani di un disco non basta a identificarlo.

Il formato si raccoglie senza ulteriori richieste di rete. Le vecchie copertine rimangono valide e il programma non le riscarica per completare il campo. La modalità `--wikidata` continua a funzionare senza contattare MusicBrainz. Il normale avvio `python run_pipeline.py` rilegge i formati disponibili offline.

**Casi dubbi ed eccezioni**

- Un album identificato esplicitamente precede un album stimato. In assenza di entrambi si può scegliere un EP al posto del singolo. Se più candidati hanno la stessa priorità massima, la scelta resta al periodo.
- Le indicazioni di raccolta, best of, colonna sonora, edizione speciale, ristampa e live escludono una pubblicazione dalla stima. Con una standard idonea e una deluxe si preferisce la standard. I brani con marcatori espliciti di live, versione acustica o remix nel titolo restano esclusi.
- Se nello storico prevale una pubblicazione estranea al confronto, per esempio una raccolta, la scelta resta al periodo.
- Per determinare la pubblicazione prevalente si sceglie prima l’URI con più riproduzioni e poi la pubblicazione con più riproduzioni di quell’URI. Le parità si risolvono in entrambi i passaggi con la durata ascoltata e poi l’ultimo evento.

Il totale stampato all’avvio include sia le nuove assegnazioni sia i riferimenti che coincidono già con la pubblicazione prevalente. Le associazioni manuali sono contate a parte.

#### Catalogo locale dei formati

Il catalogo facoltativo `data/covers/release_types.json` è un elenco UTF-8. Rimane escluso da Git insieme alle copertine personali. Senza questo file il report usa i formati MusicBrainz già salvati e, dove mancano, gli indizi dello storico. Per ottenere gli stessi risultati su un altro computer, trasferisci tutta la cartella `data/covers/`.

```json
[
  {
    "artista": "Dayseeker",
    "titolo": "Dark Sun",
    "formato": "album",
    "fonte": "https://www.spinefarmrecords.com/313/releases/dark-sun-dayseeker"
  },
  {
    "artista": "Spiritbox",
    "titolo": "The Fear of Fear",
    "formato": "ep",
    "fonte": "https://spiritbox.com/blogs/news/the-fear-of-fear-ep-announced"
  }
]
```

Usa il nome artista della dashboard e il titolo originale della pubblicazione, con la sua punteggiatura. Ogni coppia può comparire una volta. I valori ammessi per `formato` sono `album`, `singolo`, `ep`, `raccolta`, `live`, `ristampa`, `deluxe`, `colonna sonora`, `versione alternativa` e `incerto`. Solo `album`, `ep` e `singolo` partecipano alla scelta automatica tra i formati dichiarati. Gli altri impediscono di usare quella pubblicazione come candidata. I campi delle fonti sono informativi. La pipeline non consulta Internet per assegnare i formati.

Puoi aggiungere `"escludi_brani": ["Titolo"]` a una voce per escludere singoli brani dall’abbinamento con quella pubblicazione. È utile se l’export attribuisce lo stesso titolo a più edizioni. Per cambiare direttamente l’album di un brano, usa il CSV. Rilancia `python run_pipeline.py` dopo ogni modifica. Il controllo degli aggiornamenti rileva anche la modifica o la rimozione del catalogo. In caso di voci duplicate o non valide, correggi il file indicato dal terminale. La dashboard precedente resta disponibile.

### Titoli ambigui e caratteri vietati da Windows

Crea una cartella per artista in `local/` e in `local_tracks/`. Metti il file del brano direttamente nella cartella dell’artista. Lo stesso brano può comparire in più album. Le foto in `local_artists/` hanno come nome quello dell’artista.

Sostituisci ogni carattere `< > : " / \ | ? *` con un trattino tra due spazi. Riduci gli spazi consecutivi a uno ed elimina punti e spazi finali. I nomi riservati, come `CON`, prendono un trattino basso iniziale. La pipeline applica queste regole ai download e riconosce i nomi corrispondenti nelle immagini personali. Il titolo nella dashboard e i campi di `track_albums.csv` mantengono la grafia originale.

| Nome nello storico | Percorso personale relativo a `data/covers/` |
| --- | --- |
| Artista · Titolo \| Sottotitolo | `local_tracks/Artista/Titolo - Sottotitolo.jpg` |
| The Ocean · Phanerozoic II: Mesozoic \| Cenozoic | `local/The Ocean/Phanerozoic II - Mesozoic - Cenozoic.jpg` |
| AC/DC | `local_artists/AC - DC.jpg` |
| Fontaines D.C. | `local_artists/Fontaines D.C.jpg` |

La ricerca tollera differenze di maiuscole, spazi e apostrofi tipografici. Mantieni accenti e diciture come “Deluxe”. I nomi lunghi possono essere abbreviati con un suffisso. Se il percorso è consentito dal sistema, il programma riconosce anche il nome personale per esteso.

**Se due titoli producono lo stesso percorso**, il programma ignora il file ambiguo e stampa i nomi distinti da usare. Per esempio, `A/B` e `A:B` diventano entrambi `A - B`. Per scegliere il brano corretto, confronta il numero di gruppo nel terminale con la colonna **Gruppo** di `reports/identita_brani.csv`. Rinomina il file come suggerito e rilancia `python run_pipeline.py`. Mantieni un solo file per ciascun brano o album.

Per gli album, dopo un download la colonna **Percorso personale** di `missing_covers.csv` riporta il percorso suggerito rispetto a `data/covers/`. Puoi usare l’estensione reale della tua immagine, ad esempio `.jpg` al posto di `.webp`.

### Formati e controlli

Sono ammessi JPEG, PNG e WebP fino a 15 MB e 4 milioni di pixel. Le risposte di rete hanno un limite di 2 MB. La conversione mantiene le proporzioni e produce un WebP di massimo 128 × 128 pixel, qualità 80. Per un file illeggibile o troppo grande, controlla il messaggio nel terminale e riprova con una copia ridotta.

`python run_pipeline.py --covers status` conta anche gli album con immagine personale valida. I download facoltativi li saltano. Le immagini dedicate ai singoli brani lasciano invariato il conteggio degli album coperti. Le immagini e le preferenze personali restano escluse da Git. L’HTML incorpora le miniature e lo storico degli ascolti, quindi conservalo come file privato.

## File salvati sul computer

I percorsi della tabella sono relativi a `data/covers/`. Questa cartella è esclusa da Git. Se trasferisci il progetto su un altro computer, copia l’intera cartella, compreso l’indice `cache/covers.json`.

| Percorso | Contenuto |
| --- | --- |
| `downloaded/Opeth/Damnation.webp` | Miniatura scaricata. Ogni artista ha la propria cartella. |
| `local/Opeth/Damnation.jpg` | Copertina personale dell’album, con precedenza su quella scaricata. |
| `local_artists/Linkin Park.jpg` | Foto dell’artista nelle classifiche. |
| `local_tracks/Artista/Titolo del brano.png` | Immagine riservata al brano. |
| `release_types.json` | Formati verificati, fonti ed eventuali esclusioni per brano. |
| `track_albums.csv` | Preferenze per usare la copertina di un altro album dello stesso artista. |
| `missing_covers.csv` | Album senza copertina, ascolti, stato e percorso personale suggerito. |
| `cache/covers.json` | Indice permanente con artista, album, percorso, ID MusicBrainz, formato, fonte ed esito della ricerca quando disponibili. |
| `cache/discographies/Opeth.json` | Catalogo MusicBrainz dell’artista, valido 30 giorni. |
| `cache/wikidata/opeth.json` | Catalogo alternativo, valido 30 giorni o 7 se vuoto. Il nome dell’artista è normalizzato. |
| `cache/job.json` | Ultimo lotto, in ordine di ricerca, con modalità, artista, data di avvio e opzione Commons. |
| `cache/pauses.json` | Primo istante consentito per riprovare ogni servizio. |
| `cache/progress.jsonl` | Registro temporaneo dei risultati. Entra nell’indice ogni 500 esiti, alla chiusura e dopo un’interruzione. |
| `cache/.download.lock` | Blocco condiviso da manutenzione e download. Può restare su disco anche dopo il rilascio. |

### Come leggere i JSON

I documenti `.json` delle copertine usano UTF-8 e due spazi di rientro per livello. Ecco un estratto semplificato di una voce dell’indice.

```json
{
  "artist": "Opeth",
  "album": "Damnation",
  "release_type": "album",
  "path": "downloaded/Opeth/Damnation.webp",
  "status": "found"
}
```

La chiave di ogni voce dell’indice è il codice SHA-256 calcolato sulla coppia esatta artista e titolo. Il campo `path` si riferisce a `data/covers/` e resta valido se sposti tutto il progetto. Per questo motivo evita di rinominare i file in `downloaded/`. Per i nuovi download il programma riserva i suffissi tra parentesi quadre ai nomi lunghi e ai conflitti tra percorsi. Il titolo mostrato in dashboard rimane quello originale.

Il campo facoltativo `release_type` conserva il formato della pubblicazione. Per correggerlo usa il catalogo personale `release_types.json`. Una modifica al solo formato aggiorna il report anche se l’immagine rimane la stessa.

In una discografia, `artist` indica l’artista e `albums` associa titoli normalizzati e identificativi dei gruppi di pubblicazioni MusicBrainz. Il campo facoltativo `release_types` associa gli stessi identificativi ai formati, così il programma li ritrova quando riusa una discografia. Possono comparire album mai ascoltati. `artist_id` identifica il profilo verificato, `partial` e `offset` conservano le pagine già lette, `complete` indica una lettura conclusa e `too_large` segnala il passaggio a ricerche mirate. Le date `updated`, `tried` e `started` sono espresse in secondi Unix.

Durante un download, `progress.jsonl` conserva un risultato per riga per recuperare quelli completi anche se l’ultima scrittura viene interrotta. Il programma consolida le righe valide in `covers.json` e rimuove il registro temporaneo.

### Pulizia automatica

Al normale avvio e prima di un download il programma elimina solo i cataloghi riconosciuti scaduti in base a `updated`. Le immagini, l’indice, il lotto e le preferenze personali non scadono. I cataloghi rimossi vengono ricreati al successivo download che li richiede. La generazione ordinaria funziona offline.

Se l’indice `cache/covers.json` è danneggiato, il programma interrompe la generazione e conserva il report esistente. Ripristina l’indice dalla tua copia di sicurezza insieme alle sue immagini. La cartella `cache/` contiene anche dati permanenti, quindi conservala quando copi il progetto.

## Dove intervenire nel codice

Il punto di ingresso per il download è `pipeline.sync_covers()`, che legge lo storico, applica gli alias degli artisti e chiama `covers.sync()`. La modalità `status` termina dopo la lettura. Per generare il report, `build_dashboard.py` chiama `covers.embedded()` e incorpora le miniature degli album presenti nello storico in `DATA.covers`. `track_artwork()` aggiunge le immagini dedicate in `DATA.trackCovers` e i rimandi manuali in `DATA.trackCoverAlbums`. `reference_albums()` calcola le associazioni automatiche in `DATA.trackReferenceAlbums`.

| Modulo in [spotify_analytics/covers](../spotify_analytics/covers/) | Responsabilità |
| --- | --- |
| [`__init__.py`](../spotify_analytics/covers/__init__.py) | Espone `sync` ed `embedded` |
| [manager.py](../spotify_analytics/covers/manager.py) | Selezione, ordinamento, stato e ripresa del lotto |
| [batch.py](../spotify_analytics/covers/batch.py) | Esecuzione concorrente, passaggi successivi, avanzamento, Ctrl+C e salvataggi |
| [downloader.py](../spotify_analytics/covers/downloader.py) | Richieste HTTP, pause, diagnosi degli errori e ricerca di una singola immagine |
| [paths.py](../spotify_analytics/covers/paths.py) | Nomi portabili e percorsi delle immagini e dei cataloghi |
| [maintenance.py](../spotify_analytics/covers/maintenance.py) | Controllo dei file di stato, consolidamento dei progressi e pulizia dei cataloghi scaduti |
| [cache.py](../spotify_analytics/covers/cache.py) | Chiavi, indice, registro incrementale, pause salvate e CSV |
| [musicbrainz.py](../spotify_analytics/covers/musicbrainz.py) | Confronto di crediti, gruppi ed edizioni, lettura dei formati e riuso delle discografie |
| [wikidata.py](../spotify_analytics/covers/wikidata.py) | Identificazione alternativa e cataloghi locali |
| [commons.py](../spotify_analytics/covers/commons.py) | Controllo di nome, proporzioni, provenienza e licenza |
| [album_choice.py](../spotify_analytics/covers/album_choice.py) | Scelta dell’album sull’intero storico e lettura dei formati locali |
| [personal.py](../spotify_analytics/covers/personal.py) | Corrispondenza tra nomi e percorsi personali, gestione degli omonimi e delle regole CSV |
| [images.py](../spotify_analytics/covers/images.py) | File personali, conversione WebP e incorporamento nell’HTML |
| [config.py](../spotify_analytics/covers/config.py) | Indirizzi, tempi, limiti, scadenze e qualità delle immagini |

Per seguire un 503 parti da `Service.get()` e `Service.slow_down()` in `downloader.py`. Poi esamina `Batch.finish()` in `batch.py` per vedere se l’album tornerà in coda. `MAX_ERRORS` riguarda il servizio, `MAX_PASSES` il singolo album. In `config.py` i tempi sono in secondi e le dimensioni in byte o pixel.

Per usare il pacchetto da un altro script importa `sync` ed `embedded` con `from spotify_analytics.covers import sync, embedded`. Per eventuali funzioni di supporto importa direttamente dal modulo indicato in tabella.

Per eseguire le [verifiche](VERIFICHE.md) delle copertine senza contattare servizi esterni usa dalla radice del progetto il comando seguente.

```powershell
python -m unittest discover -s tests -p "*cover*.py"
```
