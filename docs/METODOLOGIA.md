# Come vengono calcolate le analisi

Questa guida descrive i dati utilizzati, il significato degli indicatori e le regole applicate nella dashboard. I risultati descrivono lo storico disponibile. Il periodo selezionato comprende sia il primo sia l’ultimo giorno indicato.

## Dati utilizzati

### Che cosa conta come riproduzione

Una riproduzione è un evento musicale con URI `spotify:track:` e durata `ms_played > 0`. Può durare anche pochi secondi. Il preparatore conserva gli eventi musicali provenienti dagli export Audio e Video ed esclude podcast, audiolibri e contenuti privi di un identificativo musicale valido.

Il preparatore elimina, per impostazione predefinita, solo duplicati identici in tutti i campi del record originale. L’opzione `--keep-exact-duplicates` li conserva. Due record originali diversi possono produrre righe identiche nei sei campi del CSV. Il generatore della dashboard conserva queste righe.

### Come vengono riconosciuti brani, artisti e album

| Entità | Identificazione | Conseguenze |
| --- | --- | --- |
| Brano | URI unico o gruppo di URI compatibili | Si confrontano titolo normalizzato, artista dell’album, insieme dei nomi accreditati, versione e stime affidabili della durata |
| Artista | Nome dell’artista dell’album dopo la verifica delle grafie | Omonimie e cambi di nome possono influenzare i conteggi. Gli ospiti servono a distinguere i brani e non ricevono duplicati degli ascolti |
| Album | Artista riconosciuto e titolo esatto dell’album | Album omonimi di artisti diversi rimangono separati. Edizioni dello stesso artista con lo stesso titolo possono essere accorpate |

Le differenze di maiuscole nei nomi degli artisti si risolvono tramite i profili verificati o gli URI delle tracce condivise, quando mancano gli ID. Profili diversi restano separati. Le [regole per gli artisti](IDENTITA_ARTISTI.md) valgono anche nei conteggi per sessione e per il confronto dei crediti.

Uno stesso URI resta un solo brano con l’ultima etichetta dello storico. Per confrontare URI diversi si ignorano nel titolo maiuscole, accenti, punteggiatura, apostrofi, parentesi e spazi. Restano le parole tra parentesi. L’artista dell’album e tutti i nomi accreditati devono coincidere dopo la verifica delle grafie. Si mostra la grafia dell’URI più riprodotto nello storico. Una differenza fra versioni o fra durate attendibili distanti oltre 3 secondi separa le edizioni. La [guida all’identità dei brani](IDENTITA_BRANI.md) descrive i casi con informazioni mancanti, i controlli e il registro CSV.

Le statistiche usano il titolo dell’album e l’artista di ciascun evento, applicando le corrispondenze delle grafie. Per un brano nuovo conta l’artista della prima riga del gruppo in ordine cronologico. A parità di timestamp si conserva l’ordine di lettura.

### Date, fuso orario e copertura

Il timestamp Spotify indica la fine della riproduzione. Viene convertito nel fuso scelto durante la generazione, predefinito `Europe/Rome`. Tutta la durata dell’evento viene attribuita a quella data e ora, anche quando l’ascolto attraversa la mezzanotte.

Il calendario va dal primo all’ultimo giorno osservato. I giorni interni senza eventi hanno valore zero. Lo storico può contenere lacune, quindi l’assenza di eventi può dipendere anche da una registrazione mancante. Il fuso scelto è applicato uniformemente a tutto lo storico, senza seguire eventuali viaggi. Nei cambi dell’ora legale, le ore ripetute confluiscono nello stesso gruppo orario. Un mese o un anno è completo se il filtro ne comprende tutti i giorni. La dicitura non garantisce che l’export registri ogni ascolto o copra fino a mezzanotte l’ultima giornata.

## I tre indicatori di ascolto

Per un insieme di eventi, sia `mᵢ` la durata dell’evento i in millisecondi.

| Indicatore | Calcolo | Lettura |
| --- | --- | --- |
| Riproduzioni, R | Numero di eventi | Include tutte le durate positive |
| Riproduzioni > 30 s, R30 | Numero di eventi con mᵢ > 30.000 | Esclude la durata esatta di 30 secondi |
| Minuti ascoltati, M | Σ mᵢ / 60.000 | Comprende anche le riproduzioni sotto i 30 secondi |

La soglia di 30 secondi è una convenzione analitica del progetto. Ogni selettore di indicatore cambia la misura usata dal grafico o dall’analisi associata.

I calcoli mantengono conteggi e millisecondi esatti. L’arrotondamento avviene nella visualizzazione. Nella scheda principale i minuti sono mostrati come interi. Per questo somme di valori visualizzati e rapporti ricostruiti da valori arrotondati possono differire leggermente dai risultati calcolati.

## Panoramica

### Totali e medie

Le sei schede mostrano minuti, riproduzioni, giorni attivi e conteggi distinti di artisti, brani e album. Nelle prime tre schede trovi anche le ore, il numero e la quota degli ascolti oltre 30 secondi e la percentuale di giorni attivi. Con 29.999, 30.000 e 30.001 ms si hanno R = 3, R30 = 1, quota 33,3% e M = 1,5.

La sintesi temporale usa ore di fine per un solo giorno, giorni fino a 40 giorni, mesi fino a 730 giorni e anni oltre i 730 giorni. Nei mesi e negli anni presenta una media al giorno. La Top 5 parte dai minuti e permette di scegliere anche le riproduzioni o quelle oltre 30 secondi. Le barre sono proporzionali al primo posto. La quota usa tutti gli ascolti del periodo per la misura scelta. Il collegamento a Classifiche conserva misura, categoria e date.

Un giorno è attivo quando contiene almeno una riproduzione. Le due medie giornaliere rispondono a domande diverse.

- **Media per giorno di calendario**. Minuti totali divisi per tutti i giorni selezionati, inclusi quelli senza eventi.
- **Media per giorno attivo**. Minuti totali divisi per i soli giorni con almeno un evento.

La quota delle riproduzioni oltre 30 secondi è R30 / R. Gli ascolti di esattamente 30 secondi contano nel denominatore e restano esclusi dal numeratore. Le ore sono M / 60. Un rapporto con denominatore zero è visualizzato con un trattino.

### Durata delle riproduzioni

Le durate sono espresse in secondi, `dᵢ = mᵢ / 1.000`.

- **Media**. Somma delle durate divisa per il numero di eventi.
- **Mediana**. Durata che divide gli eventi ordinati in due metà. Coincide con il 50° percentile.
- **Percentile p**. Soglia sotto la quale si colloca circa la frazione p degli eventi. Per esempio, il 90° percentile descrive la parte alta della distribuzione delle durate.
- **Deviazione standard**. Misura la dispersione delle durate attorno alla media, nella stessa unità dei dati.

Si mostrano minimo, percentili 25, 50, 75, 90 e 95, massimo, media e deviazione standard. I percentili usano l’interpolazione lineare. Ordinando R durate con indici da 0 a R−1, si calcola `h = (R−1)p` e `j = floor(h)`, poi

```text
Q(p) = d[j] + (h−j) × (d[min(j+1, R−1)] − d[j])
```

La deviazione standard è quella della popolazione osservata, `√[Σ(dᵢ−media)² / R]`.

Il grafico per fasce usa gli intervalli in secondi `(0,30]`, `(30,60)`, `[60,120)`, `[120,180)`, `[180,240)`, `[240,300)` e `≥300`. La quota di una fascia è il numero di eventi al suo interno diviso per R. La tabella è disponibile sotto il grafico tramite **Mostra dati**.

L’istogramma dettagliato usa intervalli di 15 secondi, includendo il limite sinistro ed escludendo quello destro.

### Sessioni di ascolto

L’identificativo di sessione viene assegnato sull’intero archivio ordinato, con la regola descritta in **Artisti nelle stesse sessioni**. Il filtro conserva le sessioni con almeno un evento incluso e somma solo gli eventi del periodo. Una sessione che prosegue prima o dopo il filtro è conteggiata una sola volta. La nota compare soltanto se almeno una sessione si estende oltre le date selezionate.

Per ogni sessione si contano gli eventi e si sommano le loro durate in minuti. Il tempo ascoltato esclude le pause e può includere eventi sovrapposti. Per minuti e riproduzioni sono disponibili media, mediana, 25°, 75°, 90° e 95° percentile, minimo e massimo. I percentili seguono l’interpolazione usata per le durate. Le riproduzioni mediane per sessione si ottengono ordinando i conteggi delle riproduzioni nelle singole sessioni e prendendo il valore centrale, oppure la media dei due centrali quando il numero di sessioni è pari. La soglia di pausa è sempre di 30 minuti. Queste stime descrivono sequenze temporali. Non identificano attività, intenzioni o gruppi di comportamento.

## Nel tempo

### Aggregazione e media giornaliera

In **Andamento nel tempo** ogni barra rappresenta un giorno, una settimana, un mese, un trimestre o un anno. Il grafico usa le barre sia per i totali sia per le medie giornaliere. Le settimane vanno da lunedì a domenica. I trimestri iniziano a gennaio, aprile, luglio e ottobre.

Si può visualizzare il totale oppure la media per giorno di calendario. La media divide il totale per i giorni effettivamente inclusi nel periodo. Il primo e l’ultimo intervallo possono essere parziali. Gli intervalli senza eventi rimangono nella serie con valore zero.

All’apertura, il dettaglio mostra l’ultimo intervallo. Puoi selezionare una barra o usare i pulsanti precedente e successivo senza cambiare il periodo generale. Anni e trimestri mostrano i mesi inclusi, mesi e settimane i giorni, un giorno le 24 ore locali. Se il filtro inizia di mercoledì, la prima settimana parte da mercoledì. La Top 5, il totale e le esportazioni del dettaglio usano soltanto le date indicate, anche quando il grafico principale mostra medie giornaliere.

### Medie mobili

Una media mobile rende più leggibile il livello recente degli ascolti, attenuando le oscillazioni giornaliere. Per il giorno t e una finestra di w giorni

```text
Media mobile(t, w) = somma dei valori dal giorno t−w+1 al giorno t / w
```

Le finestre disponibili sono 7, 30 e 365 giorni. Comprendono il giorno corrente e i giorni precedenti, inclusi quelli senza ascolti. Si usano solo finestre completamente contenute nel periodo selezionato, quindi i primi w−1 giorni non hanno una media mobile. Le medie con almeno una finestra completa sono visibili insieme e hanno ciascuna una colonna nella stessa tabella. La serie giornaliera è visibile insieme alle medie. Puoi nascondere o riattivare ogni serie dalla legenda. Con meno di 7 giorni si vede la serie giornaliera. Una finestra con un solo risultato compare come punto.

### Media annuale e media giornaliera per mese dell’anno

La media giornaliera annua divide il totale dell’anno per i giorni inclusi di quell’anno. La stagionalità per mese somma gli ascolti di tutti i mesi omonimi selezionati e divide per i relativi giorni di calendario inclusi.

### Confronto tra artisti

La sezione usa il periodo generale e permette di scegliere indicatore e aggregazione. **Più ascoltati nel periodo** mostra fino a 20 nomi ordinati sulla misura scelta. **Tutti** permette la ricerca nell’intero dizionario e visualizza fino a 200 risultati. Si possono selezionare al massimo 30 artisti.

La selezione automatica segue i primi tre del periodo secondo l’indicatore scelto. Aggiungere, rimuovere o svuotare i nomi fissa la scelta. **Seleziona i primi 3** ripristina l’aggiornamento automatico. Gli intervalli senza eventi valgono zero. La legenda permette di nascondere una serie. **Evidenzia** riduce l’opacità delle altre linee. La tabella e il CSV conservano i tre indicatori per tutti i nomi selezionati.

## Abitudini

### Orari e giorni della settimana

La mappa **Ascolti per giorno e ora** raggruppa le riproduzioni per giorno della settimana e ora locale di fine ascolto. Per ogni cella divide il totale della misura per il numero di volte in cui quel giorno della settimana compare nel periodo, inclusi i giorni senza ascolti. Per esempio, se il periodo contiene quattro lunedì, il valore di lunedì alle 10 è la somma dell’indicatore fra le 10 e le 11 di quei lunedì divisa per quattro. Se il periodo non contiene lunedì, quelle celle restano bianche.

Le barre accanto alla mappa mostrano la media per giorno della settimana con lo stesso denominatore. **Ora del giorno** divide invece la somma per fascia oraria per il numero di giorni di calendario selezionati.

Le **Fasce orarie** dividono il giorno in quattro intervalli di sei ore. La notte inizia alle 00, la mattina alle 06, il pomeriggio alle 12 e la sera alle 18. Ogni ascolto appartiene alla fascia in cui termina. La media divide il valore della fascia per tutti i giorni selezionati. La quota lo divide per il totale della misura nel periodo.

### Intensità e costanza degli artisti

Ogni artista ascoltato nel periodo ha due coordinate. Tutte le riproduzioni musicali con durata positiva contribuiscono al calcolo.

- **Intensità (asse X)** = minuti totali dell’artista / giorni distinti in cui lo hai ascoltato. Ripetere un brano dieci volte nello stesso giorno aumenta i minuti, mentre il giorno conta una volta.
- **Costanza (asse Y)** = settimane con almeno una riproduzione dell’artista / settimane con almeno una riproduzione di qualsiasi artista. Le settimane vanno da lunedì a domenica. Ai margini contano soltanto i giorni inclusi nel periodo.

Per esempio, 240 minuti in 12 giorni danno un’intensità di 20 minuti per giorno di ascolto. Se l’artista compare in 4 delle 10 settimane con musica, la sua costanza è il 40%. Con una sola settimana di musica la costanza è il 100% per tutti gli artisti ascoltati.

Le due linee dividono il grafico in quattro gruppi. Le soglie iniziali sono 20 minuti per giorno di ascolto e 50% delle settimane. Sono criteri descrittivi modificabili. Un valore esattamente sulla soglia rientra nella fascia alta.

| | Intensità sotto soglia | Intensità pari o sopra soglia |
|---|---|---|
| Costanza pari o sopra soglia | Presenze costanti | Artisti del cuore |
| Costanza sotto soglia | Ascolti occasionali | Passioni concentrate |

La vista iniziale mostra i primi 50 artisti per tempo di ascolto nei giorni selezionati. Puoi visualizzare i primi 100 o tutti. La selezione delle voci visualizzate e le soglie lasciano invariati i due indici. La tabella e il CSV riportano anche i minuti totali, i giorni di ascolto e le settimane usate per calcolare la costanza.

## Diversità e scoperta

### Varietà e prime comparse

La varietà è il numero di artisti, brani o album distinti con almeno una riproduzione nel periodo. Questi conteggi includono anche eventi sotto i 30 secondi.

Un’entità è nuova quando la sua prima comparsa nell’intero storico disponibile cade nel periodo selezionato. La data rappresenta la prima osservazione nell’archivio. Una conoscenza precedente all’inizio dello storico rimane sconosciuta.

Le schede riportano i totali distinti e, se il periodo è più corto dello storico, le prime comparse nel periodo. In **Varietà e scoperte** scegli artisti, brani o album e un’aggregazione annuale o mensile. Dieci ascolti dello stesso brano nello stesso mese contribuiscono per uno al conteggio dei brani distinti.

Il riquadro delle scoperte mostra le prime due posizioni. Con **Mostra i primi 5** si vedono insieme le posizioni dalla prima alla quinta, o tutte quelle disponibili se sono meno di cinque. La tabella e il CSV riportano l’elenco completo.

Le frecce e il menu scelgono l’anno comune a **Scoperte**, **Quota di riascolti** e **Quota Top 10**. I tre indicatori usano solo le date incluse nel periodo generale, anche per gli anni incompleti. Con lo storico completo si parte dall’ultimo anno disponibile. Con un filtro pluriennale si parte da **Intero periodo**. Da questa vista la freccia sinistra porta all’ultimo anno e la destra al primo. Quando si sceglie un anno, le frecce si fermano ai limiti del filtro.

In **Scoperte** puoi ordinare artisti, brani e album per **Riproduzioni** (predefinito), **Riproduzioni > 30 s** o **Minuti ascoltati**. La scelta aggiorna le posizioni, le barre, la tabella e il CSV. L’indicatore della Top 10 resta indipendente.

La scoperta coincide sempre con il primo ascolto di durata positiva nello storico. Se ascolti un brano per 10 secondi a dicembre e per 2 minuti a gennaio, la scoperta resta a dicembre. Con **Riproduzioni > 30 s** entrano in classifica solo le novità con almeno un ascolto oltre la soglia nell’intervallo di conteggio. Gli ascolti di 30 secondi esatti valgono per le riproduzioni totali e i minuti. Per i minuti si sommano le durate in millisecondi prima di ordinare e arrotondare. A parità di valore si segue l’ordine alfabetico.

**Nel periodo di scoperta** limita il conteggio alla fine dell’intervallo indicato. **Fino al** giorno finale dello storico include anche gli ascolti successivi al filtro. Per esempio, un brano scoperto a dicembre con 2 ascolti a dicembre e altri 8 a gennaio vale 2 nel primo caso e 10 nel secondo, se questi sono tutti i suoi ascolti. I cinque grafici condividono la scala. L’asse mostra ore per un giorno, giorni per intervalli brevi nello stesso anno, mesi per intervalli più lunghi nello stesso anno e anni per intervalli pluriennali.

Il grafico **Varietà e scoperte** divide il totale distinto di ogni intervallo in categorie. Un nome è già conosciuto se compare nello storico prima del primo giorno incluso nell’intervallo. È nuovo se la sua prima comparsa cade nei giorni inclusi. Per i brani nuovi si verifica anche quando è comparso per la prima volta l’artista associato al primo ascolto del brano.

Per esempio, a marzo ascolti 50 brani distinti. Di questi, 30 li avevi già ascoltati, 12 sono nuovi brani di artisti che conoscevi prima di marzo e 8 sono nuovi brani di artisti scoperti a marzo. La barra mostra rispettivamente 60%, 24% e 16%. Se scegli l’anno, un artista scoperto a gennaio è un artista nuovo per quell’anno anche per un brano scoperto a marzo.

Se il filtro inizia a metà mese, gli ascolti precedenti al giorno iniziale restano validi per stabilire che cosa conoscevi già. Le percentuali usano come denominatore i soli nomi distinti ascoltati nei giorni inclusi. Con zero presenze il conteggio è zero e la percentuale è indefinita. Il selettore **Valori** e la tabella consentono di leggere anche i conteggi assoluti.

### Quota di riascolti

Ogni evento successivo al primo dello stesso brano, anche su un altro URI del gruppo, è un riascolto, anche quando il primo evento precede il periodo selezionato. La quota è `numero di riascolti / R`. Il numeratore e il denominatore si riferiscono entrambi alle date indicate nel titolo. Se scegli **Intero periodo**, la quota usa i totali di tutto il periodo. Se scegli di seguire gli ascolti successivi di una scoperta, cambia solo la classifica delle scoperte. In assenza di riproduzioni la quota è indefinita. A parità di timestamp si conserva l’ordine originale degli eventi.

### Distribuzione degli ascolti per brano

Ogni barra indica quanti brani hanno k riproduzioni nel periodo. La vista iniziale raggruppa i valori oltre 10 se presenti. **Tutti i valori**, tabella e CSV distinguono le frequenze osservate.

La somma delle altezze delle barre coincide con il numero di brani distinti. Nella distribuzione esatta, la somma di ogni k moltiplicato per l’altezza della sua barra coincide con R. La percentuale in tabella divide il numero di brani della classe per tutti i brani distinti del periodo.

### Quota Top 10

Per artisti, brani o album si sommano i primi dieci valori dell’indicatore scelto e si divide per il totale del periodo. Con al massimo dieci voci e un totale positivo, la quota è 100%. Le frecce e il menu delle scoperte ricalcolano sia la classifica sia il totale per le date dell’anno indicato nel titolo. Con **Intero periodo** si calcolano i primi dieci su tutte le date selezionate insieme. Se il totale è zero compare un trattino. Il menu accanto al titolo permette di scegliere tra minuti, riproduzioni e riproduzioni oltre 30 secondi.

### Somiglianza fra anni

Jaccard confronta gli insiemi di artisti, brani o album ascoltati in due anni.

```text
Jaccard = numero di entità presenti in entrambi / numero di entità presenti in almeno uno
```

Vale 0 per insiemi senza elementi comuni e 100% per insiemi uguali. Se entrambi sono vuoti è non definito. Ogni entità conta una volta, indipendentemente da minuti e riproduzioni. Il filtro del periodo limita i giorni di ogni anno considerato. La diagonale mostra il 100% per ogni anno con almeno un ascolto. La matrice dei dati conserva anche i valori della diagonale e la tabella delle coppie mostra intersezione e unione.

## Classifiche

Per ogni artista, brano o album si calcolano i tre indicatori. L’ordinamento usa il valore esatto dell’indicatore selezionato, dal maggiore al minore. Le parità vengono risolte per etichetta in ordine italiano e poi per indice interno. Le posizioni sono consecutive.

Le entità con valore zero per l’indicatore scelto sono escluse. La quota di una voce è il suo valore diviso per il totale dello stesso indicatore nel periodo. Il denominatore comprende anche le voci fuori dalla Top N.

Top N accetta valori da 1 a 1.000. Il grafico e il PNG mostrano fino a 100 voci. La tabella e il CSV riportano tutte le voci richieste e disponibili.

Nella classifica degli artisti la [foto personale](COPERTINE.md#foto-degli-artisti-nelle-classifiche) ha la precedenza. Se manca, si ordinano gli album dello stesso artista con una copertina disponibile per numero di riproduzioni nel periodo, anche quando la classifica usa i minuti o gli ascolti oltre 30 secondi. A parità si segue l’ordine alfabetico del titolo e poi l’indice interno. Solo se nessun album ascoltato nel periodo ha una copertina si ripete la ricerca sull’intero storico. Se anche questa ricerca è vuota, si usa l’icona dell’artista.

Nelle classifiche dei brani si applicano le [regole per l’album di riferimento](COPERTINE.md#album-di-riferimento) della scheda artista. Per un gruppo di URI si preferisce l’album in studio, poi l’EP e infine il singolo. A pari priorità prevalgono le riproduzioni del brano sulla pubblicazione, poi il titolo in ordine alfabetico. Il catalogo SQLite è consultato offline anche senza immagini. Un formato confermato non richiede una soglia. Se il formato è sconosciuto o album ed EP sono omonimi, servono 6 brani distinti in totale per stimare un album. Se la scelta è solo fra album e singolo ne bastano 4. Un EP richiede un formato esplicito. I file personali e le regole del CSV prevalgono sulla scelta automatica. Se manca l’immagine, si usa quella dell’edizione prevalente nel periodo e poi una copertina disponibile per lo stesso brano e artista nello storico. In classifica album ogni voce conserva la propria immagine e le sue effettive riproduzioni. Selezionando il nome dell’artista si apre la scheda corrispondente.

## Artisti

### Scheda artista

La scheda usa il periodo generale. Il tempo di ascolto somma le durate e viene espresso in ore decimali o, per totali brevi, in minuti o secondi. Riproduzioni, giorni distinti, brani e album unici includono tutti gli eventi musicali con durata positiva. **Mesi attivi** conta i mesi con almeno un ascolto dell’artista sul totale dei mesi di calendario toccati dalla selezione, compresi quelli parziali o senza ascolti.

Le otto schede mostrano tempo di ascolto, riproduzioni totali, riproduzioni oltre 30 secondi, giorni attivi, primo ascolto, brani distinti, album distinti e posizione per minuti ascoltati. La quota oltre 30 secondi si calcola sulle riproduzioni dell’artista nel periodo. Il dettaglio affianca il periodo selezionato all’intero storico. Le righe **Tempo di ascolto** e **Riproduzioni** riportano solo i valori numerici. Quando coincidono, la tabella mostra solo ultimo ascolto, mese di picco e mesi attivi, perché gli altri valori sono già in alto. La scheda **Primo ascolto** si riferisce sempre allo storico. Le immagini in alto sono fino a tre copertine diverse disponibili, in ordine di riproduzioni nel periodo. Se ne mancano, si usano le più ascoltate dello stesso artista nello storico.

- **Primo ascolto / Prima apparizione** e **Ultimo ascolto** sono le date della prima e dell’ultima riproduzione dell’artista nell’intervallo indicato dal gruppo. Nel periodo selezionato si usano esclusivamente le riproduzioni comprese tra le due date del filtro, estremi inclusi. La prima apparizione nello storico è la prima osservata nei dati disponibili.
- **Mese di massimo ascolto** è il mese con più tempo di ascolto dell’artista. Accanto al mese si legge il tempo corrispondente. Nel gruppo del periodo selezionato contano soltanto i giorni inclusi nel filtro, anche quando il mese è parziale. Nel gruppo dell’intero storico si usa tutta la cronologia disponibile. In caso di parità compare il primo mese in ordine cronologico.
- **Posizione nel periodo / Posizione assoluta** ordina gli artisti per tempo di ascolto nel rispettivo intervallo, con lo stesso criterio delle classifiche. La posizione assoluta usa l’intero storico. La posizione nel periodo considera gli artisti con tempo positivo nella selezione.

Se mancano ascolti dell’artista nella selezione, i conteggi sono zero. Le date, il mese di picco e la posizione sono assenti. I riferimenti storici restano consultabili.

Nella scheda artista, **Ascolti nel tempo** mostra inizialmente le ore di ascolto per anno. Dal menu **Indicatore** puoi scegliere fra **Tempo di ascolto**, **Riproduzioni** e **Riproduzioni > 30 s**. Il primo somma la durata di tutti gli ascolti e mostra anche i minuti nel dettaglio. Il secondo conta tutte le riproduzioni di durata positiva. Il terzo conta solo quelle che superano 30 secondi, escludendo quelle di 30 secondi esatti. La scelta è indipendente da **Distribuzione per** nei brani e negli album.

Con **Raggruppa per** puoi scegliere anno, trimestre, mese, settimana o giorno. Si applica sempre il periodo generale, includendo con valore zero gli intervalli senza ascolti. Le settimane vanno da lunedì a domenica e sono etichettate con la data del lunedì. Negli intervalli iniziali e finali contano soltanto i giorni inclusi nel filtro, anche quando il lunedì della settimana precede la selezione. La tabella **Mostra dati**, il CSV e il PNG seguono sia l’indicatore sia il raggruppamento scelti.

Per canzoni e album, la quota divide il valore della voce per il totale dello stesso artista e dello stesso indicatore nel periodo. La vista iniziale usa le riproduzioni. Il riepilogo mostra le prime cinque voci e accorpa le successive. La tabella e il CSV riportano l’intera distribuzione con peso positivo.

Le barre orizzontali sono proporzionali al primo classificato della rispettiva lista. Le colonne annuali dei cinque brani condividono la stessa scala e compaiono solo se le date iniziale e finale appartengono ad anni diversi. I periodi parziali contano solo per i giorni selezionati. Le etichette dei minuti sono arrotondate, i calcoli usano i millisecondi. Se mancano preferenze e un album di riferimento, la copertina e il sottotitolo seguono l’URI con più riproduzioni dell’artista nel periodo e, per quell’URI, la pubblicazione più ascoltata. A parità prevalgono tempo totale e ascolto più recente. La metrica scelta modifica i valori delle barre. Per ogni brano si sommano tutte le edizioni del gruppo ascoltate per quell’artista.

### Artisti nelle stesse sessioni

Spotify fornisce l’ora di fine e la durata di ogni riproduzione. Il progetto stima l’inizio sottraendo la durata dall’ora di fine. Scorrendo gli eventi in ordine di fine, inizia una nuova sessione quando fra la fine dell’evento precedente e l’inizio stimato del successivo passano **almeno 30 minuti**. Una pausa più breve o una sovrapposizione mantiene la stessa sessione. Una sessione può attraversare la mezzanotte. Pause interne a un brano e registrazioni offline possono rendere imprecisa la stima.

Si considerano le sessioni con almeno un ascolto dell’artista nei giorni selezionati. Un altro artista conta una volta per ogni sessione in cui entrambi hanno un evento nel periodo. Se in 8 delle 20 sessioni dell’artista compare anche un secondo artista, la sua quota è 8/20 = 40%, indipendentemente da quanti suoi brani hai ascoltato in quelle sessioni. Più artisti possono comparire nella stessa sessione, quindi le loro percentuali possono sommare a più del 100%.

## Come leggere i risultati nel loro insieme

Copertura, volume di ascolto, identità dei brani e anni parziali influenzano i confronti. Gli indici descrivono gli eventi disponibili. Il progetto mantiene un’impostazione descrittiva, senza test inferenziali, stime causali o correzioni per la diversa numerosità delle osservazioni.

Il dataset analitico contiene sei campi e manca della durata nominale dei brani. Completamento, motivi di interruzione e generi richiederebbero altre informazioni. I criteri di Spotify Wrapped possono differire da quelli di questo progetto.

Il report HTML incorpora gli eventi compatti e i metadati dello storico personale. La sua condivisione rende disponibili anche questi dati. Il pacchetto preparato per GitHub contiene i sorgenti e le cartelle predisposte, con regole di esclusione per dati e report locali.

## Dal calcolo alla tabella

Gli identificativi indicano la parte del nome CSV che precede le due date ISO. I CSV analitici usano il punto e virgola, codifica UTF-8 con BOM, decimali italiani e valori visualizzati arrotondati. Per calcoli esatti usa il CSV preparato o SQLite.

| Indicatore e unità | Filtro e denominatore | Funzione | Tabella o CSV |
| --- | --- | --- | --- |
| R30 e quota % | Eventi nel periodo, quota su R | `add`, `renderOverview` | Conteggio e quota nella scheda Riproduzioni |
| Media della misura al giorno | Giorni inclusi per intervallo | `aggregateDays` | `serie_temporale` |
| Dettaglio temporale | Giorni inclusi nella barra scelta | `intervalData` | `dettaglio_intervallo` |
| Media e quota per fascia | Giorni o totale della misura nel filtro | `habitStats` | `fasce_orarie` |
| Indicatore delle scoperte | Primo ascolto nell’intervallo di scoperta, valore positivo nelle date di conteggio | `discoveryList`, `discoverySeries` | `scoperte` |
| Medie mobili | 7, 30 e 365 giorni interamente nel filtro | `moving` | `medie_mobili` |
| Giorno e ora, media | Occorrenze del giorno nel filtro | `renderHabits` | `giorni_ore` |
| Sessioni e minuti | ID con almeno un evento incluso | `sessionSummary` | `sessioni`, `statistiche_sessioni` |
| Prime comparse % | Entità distinte dell’intervallo | `discoveryBreakdown` | `scoperte_per_periodo` |
| Quota Top 10 | Totale dell’indicatore nelle date delle scoperte | `discoveryWindow`, `topTenShares` | Riepilogo in Diversità |
| Quota di riascolti | Riproduzioni nelle date delle scoperte | `discoveryWindow`, `repeatSummary` | Riepilogo annuale in Diversità |
| Jaccard % | Unione delle presenze nei due anni | `jaccard` | `jaccard_coppie` |
| Posizione e quota % | Tutte le voci del periodo, anche fuori Top N | `ranking` | `classifica` |
| Ascolti nel tempo | Riproduzioni dell’artista nel periodo | `profileTimeSeries` | `ascolti_artista` |
| Compresenze % | Sessioni dell’artista nel filtro | `profileStats` | `artisti_stesse_sessioni` |
| Intensità e costanza | Giorni dell’artista e settimane con musica | `artistPatterns` | `intensita_costanza_artisti` |
