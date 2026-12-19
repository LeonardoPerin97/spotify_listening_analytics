# Copertine

## Ricerca automatica

Il programma può identificare un album anche quando la sua immagine manca. MusicBrainz associa artista e titolo a uno o più **gruppi di pubblicazioni**. Un gruppo riunisce le edizioni di una stessa opera, per esempio CD e vinile. Cover Art Archive fornisce la **copertina** se disponibile. La dashboard incorpora le immagini e rimane consultabile offline.

[Avvio rapido](#avvio-rapido) · [Ripresa](#riprendere-o-cambiare-selezione) · [Comandi](#comandi) · [Catalogo](#il-catalogo-sqlite) · [Scelta della pubblicazione](#come-si-sceglie-la-pubblicazione) · [Immagini personali](#immagini-personali) · [File locali](#file-salvati-sul-computer)

## Avvio rapido

Se hai già il catalogo pronto, mettilo in `data/covers/cache/catalog.sqlite3`. Per crearlo da zero, apri il terminale nella cartella di `run_pipeline.py` ed esegui il comando seguente. Si può fare anche senza dati Spotify.

```powershell
python run_pipeline.py --refresh-catalog
```

Dopo aver importato lo storico, scegli gli album più ascoltati per numero di riproduzioni. Il comando seguente cerca le immagini nella Top 500 e aggiorna la dashboard.

```powershell
python run_pipeline.py --covers top 500
```

**Se interrompi con Ctrl+C, esegui di nuovo lo stesso comando.** Usa `python run_pipeline.py --covers status` per vedere versione e numero di gruppi del catalogo, copertine effettivamente disponibili e quota di riproduzioni coperta. Per aggiornare la sola dashboard con i file già disponibili usa `python run_pipeline.py`.

## Dal nuovo ascolto alla dashboard

```mermaid
flowchart TD
    A["Selezione aggiornata"] --> B{"Miniatura disponibile?"}
    B -->|Sì| C["Riutilizza immagine"]
    B -->|No| D["Preferenze, ID noti e catalogo SQLite"]
    D --> E{"Candidati compatibili?"}
    E -->|Sì| G["Ordina per formato e titoli ascoltati"]
    E -->|No| I{"Ricerca API consentita?"}
    I -->|Sì| J["Cerca su MusicBrainz"]
    I -->|No| H["Registra il motivo nel CSV"]
    J -->|Candidati| G
    J -->|Nessuno| H
    G --> F["Prova la prossima copertina"]
    F -->|Immagine valida| K["Salva WebP"]
    F -->|Assente o illeggibile| M{"Altre possibilità?"}
    M -->|Sì| F
    M -->|No| H
    K --> L["Report HTML"]
    C --> L
```

1. Il programma legge lo storico elaborato, applica gli alias degli artisti e conta le riproduzioni per artista e album. Applica l’eventuale filtro artista e ordina per riproduzioni, poi per artista e titolo a parità di conteggio. Le date selezionate nel browser non influenzano il download.
2. Controlla prima le copertine personali e i file WebP scaricati. Un file indicizzato ma rimosso o illeggibile può tornare in coda.
3. Per le pubblicazioni rimaste usa le preferenze personali, gli ID già individuati e il catalogo locale. Se un nome è ambiguo applica le [regole di scelta](#come-si-sceglie-la-pubblicazione).
4. Esclude le ricerche senza novità e le assenze recenti. Dà priorità alle immagini con ID disponibile e, a parità, ai tentativi nuovi. Applica `--limit` alle ricerche rimaste. I casi irrisolti sono registrati nel CSV con la motivazione.
5. A partire dal candidato preferito il programma chiede il fronte da 250 pixel a Cover Art Archive, verifica il file e salva una miniatura in `downloaded/Artista/Album.webp`. Un ID da solo non conta come copertina disponibile.
6. Ogni esito viene registrato subito. Il programma consolida il registro ogni 500 esiti, alla fine e dopo Ctrl+C. Se il processo si chiude bruscamente, il prossimo avvio recupera le righe complete.
7. La pipeline incorpora le miniature disponibili nel report HTML. La modalità `--covers-only` rinvia questo passaggio. Per visualizzare le immagini nuove esegui poi `python run_pipeline.py` e ricarica la pagina.

## Riprendere o cambiare selezione

Una ricerca riguarda gli album che soddisfano i criteri **al momento dell’avvio**. I progressi sono conservati per album. Non serve ricordare quale selezione hai usato per ultima.

| Situazione | Che cosa succede |
| --- | --- |
| La Top 500 contiene 370 immagini valide | Restano al massimo 130 album da esaminare, meno se alcune assenze sono ancora valide |
| Salvi altre 60 immagini e interrompi | A classifica invariata restano al massimo 70 album |
| Provi la Top 2.000 e poi torni alla Top 500 | Le immagini già salvate sono disponibili per entrambe le selezioni |
| Importi nuovi ascolti | La classifica può cambiare. Il programma esamina anche le nuove entrate e conserva le copertine uscite dalla Top |
| Album ed EP omonimi passano da cinque a sei titoli utili | Se manca la copertina, il prossimo tentativo parte dall’album. Le immagini valide rimangono al loro posto |
| Modifichi una preferenza personale | Al prossimo tentativo per una copertina mancante il programma ricontrolla la scelta. Per sostituire un’immagine già presente usa `local/` |

Il limite indica quanti album esaminare al massimo in una singola esecuzione. Per esempio, con `--covers top 500 --limit 20` ogni avvio può esaminare fino a 20 album della Top 500 ancora da cercare. Il numero di immagini ottenute può essere inferiore.

## Comandi

| Obiettivo | Comando |
| --- | --- |
| Verificare le immagini disponibili senza rete | `python run_pipeline.py --covers status` |
| Creare o aggiornare il catalogo | `python run_pipeline.py --refresh-catalog` |
| Cercare nella Top 50 | `python run_pipeline.py --covers quick` |
| Cercare nella Top 500 o continuare | `python run_pipeline.py --covers top 500` |
| Consultare anche l’API per la stessa Top | `python run_pipeline.py --covers top 500 --api` |
| Cercare in tutto lo storico senza rigenerare il report | `python run_pipeline.py --covers all --covers-only` |
| Cercare fino a 20 album di un artista | `python run_pipeline.py --covers all --artist "Opeth" --limit 20` |
| Riprovare solo gli errori tecnici dello storico | `python run_pipeline.py --covers retry` |
| Riesaminare tutte le immagini mancanti, anche le assenze recenti | `python run_pipeline.py --covers update` |

`--covers update` riguarda le immagini. `--refresh-catalog` riguarda soltanto i metadati MusicBrainz. Entrambi conservano le miniature già disponibili.

## Il catalogo SQLite

`data/covers/cache/catalog.sqlite3` contiene **tutti i gruppi di pubblicazioni del file MusicBrainz scaricato**, comprese le pubblicazioni mai ascoltate. Per ogni gruppo conserva artista accreditato e titolo normalizzati, identificativo MusicBrainz (MBID) e formato. Le tracce, le singole edizioni e le immagini non fanno parte di questo archivio. Non contiene lo storico personale. I campi di partenza provengono dai [dati di base di MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_Database#Core_data), pubblicati con [licenza CC0](https://musicbrainz.org/doc/About/Data_License).

Se ascolti per la prima volta un album uscito molti anni fa, il programma può già trovarlo. Se una pubblicazione o una correzione è successiva alla tua copia, esegui `--refresh-catalog`. Con una copia locale integra e la stessa impronta del file remoto, il programma evita di scaricare di nuovo l’archivio. Una nuova versione richiede il download completo. Un esempio di versione è `20261216-001001`, pubblicata il 16 dicembre 2026.

Il programma consulta il [catalogo ufficiale MusicBrainz](https://data.metabrainz.org/pub/musicbrainz/data/json-dumps/), scarica `release-group.tar.xz` (circa 1,25 GB), controlla SHA-256 e legge una pubblicazione per volta. Durante la creazione servono spazio per l’archivio compresso, per il nuovo database e per l’eventuale copia in uso. Al termine verifica SQLite, sostituisce il database e rimuove l’archivio temporaneo.

Se interrompi la preparazione, ripeti `--refresh-catalog`. Il download può riprendere se il server supporta la richiesta parziale e il file remoto è invariato. Se il download è completo, si ripete la costruzione del database. La copia precedente rimane disponibile finché la nuova non supera i controlli.

Se il catalogo manca, il normale avvio offline continua a funzionare. Per le immagini restano utilizzabili ID già noti, preferenze manuali e ricerca facoltativa con `--api`. Il download di oltre un gigabyte parte solo con `--refresh-catalog`.

## Come si sceglie la pubblicazione

**Basta una corrispondenza tra artista e titolo per provare a scaricare un’immagine.** Con più corrispondenze, il programma le prova in ordine fino al primo file valido. Un errore temporaneo come HTTP 503 segue invece le [regole di ripresa](#rete-errori-e-ripresa).

1. Le immagini personali e le miniature già valide restano al loro posto. Per sostituire una copertina usa `local/`.
2. Un’edizione indicata in `release_ids.json` vincola la ricerca a quell’ID. Altrimenti il catalogo confronta artista completo e titolo normalizzando Unicode, maiuscole, apostrofi e spazi. Se il catalogo non ha risultati si possono riusare gli ID salvati. Un formato personale in `release_types.json` limita la ricerca a quel formato. Un vincolo incompatibile o `incerto` ferma la scelta automatica.
3. Con più candidati la tabella indica quale provare per primo. Diciture esplicite come “Live”, “EP”, “Soundtrack” o “Remix” favoriscono la versione corrispondente. A parità di formato si usa l’ordine alfabetico degli identificativi MusicBrainz per rendere ripetibile la scelta.
4. Se il fronte è assente o illeggibile, si prova il candidato successivo per lo stesso artista e titolo. Con `--api`, esauriti i gruppi, si cercano anche le edizioni ufficiali. Il limite `--limit` conta le pubblicazioni dello storico esaminate, anche quando ciascuna richiede più tentativi.

| Candidati | Prima scelta per la copertina |
| --- | --- |
| Un solo gruppo | Quel gruppo, anche con una sola traccia ascoltata |
| Album e singolo | Album da **4** titoli distinti, altrimenti singolo |
| Album ed EP | Album da **6** titoli distinti, altrimenti EP |
| Album, EP e singolo | Singolo fino a 3 titoli, EP con 4 o 5, album da 6 |
| Più album dello stesso artista con lo stesso titolo | Primo album con immagine valida, anche se hai ascoltato una sola traccia |

Il programma conta i titoli diversi per artista riconciliato e titolo esatto della pubblicazione. Ignora maiuscole, punteggiatura, accenti e spazi. Ripetizioni e URI duplicati contano una volta. Live, remix e versioni acustiche sono esclusi da questa stima. Con cinque tracce e un remix i titoli utili restano cinque. La scaletta ufficiale non viene scaricata.

**Come controllare una scelta.** In `cache/covers.json` cerca artista e titolo. Per gli omonimi, `candidates` elenca gli ID e i formati in ordine di prova, `observed_titles` indica i titoli utili e `choice_rank` la posizione del candidato riuscito. Per esempio, `choice_rank` uguale a 2 indica che la prima copertina era assente o illeggibile. `mbid` identifica il gruppo scelto. `edition_used` indica l’eventuale edizione trovata via API.

Con due album omonimi può apparire la copertina di un’edizione diversa. Questa scelta riguarda solo l’immagine. Il [formato del brano unificato](#album-di-riferimento) viene valutato a parte e le statistiche rimangono invariate.

### Scegliere un’edizione precisa

In `data/covers/release_ids.json` puoi indicare l’ID che segue `/release/` nell’indirizzo della pagina MusicBrainz di un’edizione. Il campo `formato` è facoltativo. Mantieni eventuali altre voci nello stesso elenco.

```json
[
  {
    "artista": "Lucio Corsi",
    "titolo": "Volevo essere un duro",
    "edizione": "85e04499-8a0c-414c-827d-e4a23cd634d7",
    "formato": "album"
  }
]
```

### Rete, errori e ripresa

La ricerca predefinita usa l’indice locale. Cover Art Archive riceve l’ID del gruppo o dell’edizione per la richiesta dell’immagine. Solo `--api` abilita l’invio di artista e titolo a MusicBrainz per cercare pubblicazioni assenti dall’indice o fino a tre edizioni ufficiali per gruppo senza fronte. Dopo un HTTP 404 del gruppo, la risposta resta valida sette giorni. Nel frattempo `--api` può cercare direttamente le edizioni. L’opzione vale per un singolo avvio. Il programma non invia eventi, date, durate o conteggi.

- **Rinviata** indica nessuna corrispondenza compatibile o l’assenza di tutti i fronti provati in modalità ordinaria. Controlla la motivazione nel CSV. Puoi usare un’immagine personale o indicare il formato o l’edizione.
- **Da riprovare** segnala un errore tecnico. Ogni servizio rallenta separatamente in caso di HTTP 503 o errore temporaneo. Dopo tre errori consecutivi, un HTTP 403 o un’attesa richiesta superiore a 30 secondi, il servizio si sospende. Le scadenze indicate dal server sono rispettate anche al riavvio. Il timeout di rete per operazione è di 20 secondi per le immagini e 10 secondi per i metadati API. I reindirizzamenti possono allungare il tempo totale.
- **Senza immagine** indica che la ricerca si è conclusa senza trovare un file. Nelle ricerche ordinarie l’esito vale sette giorni. `--covers update` permette una nuova verifica anticipata.

Le richieste allo stesso servizio sono distanziate di almeno 1,2 secondi per MusicBrainz e 0,5 secondi per Cover Art Archive. In una singola esecuzione sono previsti al massimo tre passaggi per gli errori temporanei. Se MusicBrainz si sospende, gli ID locali rimangono utilizzabili. Se si sospende Cover Art Archive, attendi il tempo indicato e ripeti il comando.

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
4. Senza riferimento, valgono il titolo e la copertina dell’edizione prevalente nel periodo. Se il riferimento esiste ma manca la sua copertina, il sottotitolo resta stabile e solo l’immagine segue l’edizione prevalente. Se manca anche questa, si cerca un’altra copertina disponibile fra le pubblicazioni dello stesso brano e artista nell’intero storico, partendo da quella con più riproduzioni del brano. In ultima istanza compare l’icona del disco.

Per ogni album l’immagine in `local/Artista/` ha precedenza sulla miniatura scaricata. Quando aggiungi una copertina e rigeneri il report, tutti i brani che fanno riferimento all’album possono usarla.

**Quale pubblicazione viene mostrata**

Il brano deve essere già unificato e comparire con almeno due URI su più pubblicazioni dello stesso artista. Contano solo le pubblicazioni sulle quali hai ascoltato il brano. Il riferimento rimane stabile anche se selezioni un anno in cui avevi ascoltato solo il singolo.

| Pubblicazioni ascoltate | Riferimento |
| --- | --- |
| Singolo ed EP | EP |
| Singolo e album in studio | Album |
| EP e album in studio | Album |
| Singolo, EP e album in studio | Album |
| Singolo e due EP, senza album | EP sul quale hai ascoltato di più il brano |
| Singolo o EP e due album di pari priorità | Album sul quale hai ascoltato di più il brano |

**Come si riconosce il formato**

1. Per il formato prevale `release_types.json`, comprese le esclusioni e il valore `incerto`. Segue il campo facoltativo `formato` in `release_ids.json`.
2. La dashboard consulta direttamente il catalogo SQLite locale anche se non hai mai scaricato copertine. Se tutti i gruppi compatibili indicano lo stesso formato, il programma lo usa senza soglie. Per esempio, se hai ascoltato **Faded** sia come singolo sia su **Different World** di Alan Walker, basta una traccia dall’album per preferirlo quando il formato è confermato.
3. Se SQLite non è disponibile o manca la coppia artista e titolo, restano utilizzabili i formati salvati in `cache/covers.json`. Le immagini scelte fra omonimi non certificano un formato.
4. Per stimare un album si contano i brani distinti sull’intero storico, **compreso quello in esame**. URI già unificati contano una volta. Con album e singolo come soli formati possibili bastano **4 brani**. Se tra i candidati ci sono album ed EP, oppure altri formati insieme all’album, ne servono **6**. Se manca qualunque dato sul formato ne servono **6** e il titolo della pubblicazione deve differire da quello del brano. Per stimare un singolo occorrono al massimo 3 brani e il [titolo normalizzato](IDENTITA_BRANI.md) deve coincidere con quello del brano. Un EP richiede sempre un formato esplicito.

La scelta del riferimento non richiede Internet. Quando cambia la versione del catalogo, il successivo avvio di `python run_pipeline.py` aggiorna il report. Le miniature disponibili restano valide.

**Casi dubbi ed eccezioni**

- Un album identificato esplicitamente precede un album stimato. In assenza di entrambi si può scegliere un EP al posto del singolo. Fra candidati di pari priorità prevale quello con più riproduzioni del brano nello storico. A parità di riproduzioni si segue l’ordine alfabetico del titolo.
- Le indicazioni di raccolta, best of, colonna sonora, edizione speciale, ristampa e live escludono una pubblicazione dalla stima. Con una standard idonea e una deluxe si preferisce la standard. I brani con marcatori espliciti di live, versione acustica o remix nel titolo restano esclusi.
- Se nello storico prevale una pubblicazione estranea al confronto, per esempio una raccolta, la scelta resta al periodo.
- Per determinare la pubblicazione prevalente si sceglie prima l’URI con più riproduzioni e poi la pubblicazione con più riproduzioni di quell’URI. Le parità si risolvono in entrambi i passaggi con la durata ascoltata e poi l’ultimo evento.

Il totale stampato all’avvio include sia le nuove assegnazioni sia i riferimenti che coincidono già con la pubblicazione prevalente. Le associazioni manuali sono contate a parte.

#### Catalogo locale dei formati

Il catalogo facoltativo `data/covers/release_types.json` è un elenco UTF-8. Rimane escluso da Git insieme alle copertine personali. Senza questo file il report usa le altre fonti descritte sopra. Per ottenere gli stessi risultati su un altro computer, trasferisci tutta la cartella `data/covers/`.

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

Tutti i percorsi sono relativi a `data/covers/`. Conserva questa cartella in locale. Il progetto la esclude da Git.

| Percorso | Contenuto |
| --- | --- |
| `cache/catalog.sqlite3` | Catalogo completo dei gruppi, versione, impronta dell’archivio e numero di gruppi |
| `cache/covers.json` | Esito, percorso, provenienza e identificativi di ciascun tentativo. `mbid` indica il gruppo, `release_mbid` la singola edizione |
| `cache/pauses.json` | Scadenze delle pause per servizio |
| `cache/progress.jsonl` | Registro temporaneo, un risultato per riga, consolidato nell’indice anche alla ripresa |
| `downloaded/Artista/Album.webp` | Miniature scaricate |
| `missing_covers.csv` | Artista, album, percorso personale suggerito, stato e riproduzioni |
| `local/`, `local_artists/`, `local_tracks/` | Immagini aggiunte a mano |
| `release_ids.json`, `release_types.json`, `track_albums.csv` | Preferenze per edizioni, formati e associazioni brano–album |

## Dove intervenire nel codice

La cartella [`spotify_analytics/covers/`](../spotify_analytics/covers/) contiene i moduli dedicati. Il comando iniziale viene interpretato in [`pipeline.py`](../spotify_analytics/pipeline.py).

| Funzione | Moduli |
| --- | --- |
| Selezione, titoli distinti, ripresa e priorità | [`manager.py`](../spotify_analytics/covers/manager.py) |
| Creazione, verifica e interrogazione di SQLite | [`catalog.py`](../spotify_analytics/covers/catalog.py) |
| Ordine dei candidati per la copertina, `choose` | [`direct.py`](../spotify_analytics/covers/direct.py) |
| Formati, crediti e singole edizioni | [`musicbrainz.py`](../spotify_analytics/covers/musicbrainz.py) |
| Richieste, attese e salvataggio dei progressi | [`downloader.py`](../spotify_analytics/covers/downloader.py), [`batch.py`](../spotify_analytics/covers/batch.py), [`config.py`](../spotify_analytics/covers/config.py) |
| File di stato e percorsi | [`cache.py`](../spotify_analytics/covers/cache.py), [`paths.py`](../spotify_analytics/covers/paths.py), [`maintenance.py`](../spotify_analytics/covers/maintenance.py) |
| Miniature, foto e preferenze personali | [`images.py`](../spotify_analytics/covers/images.py), [`personal.py`](../spotify_analytics/covers/personal.py) |
| Album di riferimento e soglie condivise, `album_threshold` e `MIN_ALBUM_TRACKS` | [`album_choice.py`](../spotify_analytics/covers/album_choice.py) |

Per approfondire, vedi [Architettura e funzioni](ARCHITETTURA_E_FUNZIONI.md#miniature-offline) e [Verifiche](VERIFICHE.md).

Per eseguire le prove dedicate usa `python -m unittest discover -s tests -p "*cover*.py"` e `python -m unittest discover -s tests -p "test_album_choice.py"`.
