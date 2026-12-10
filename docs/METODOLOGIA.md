# Come vengono calcolate le analisi

Questa guida descrive i dati utilizzati, il significato degli indicatori e le regole applicate nella dashboard. I risultati descrivono lo storico disponibile. Il periodo selezionato comprende sia il primo sia l’ultimo giorno indicato.

## Dati utilizzati

### Che cosa conta come riproduzione

Una riproduzione è un evento musicale con URI `spotify:track:` e durata `ms_played > 0`. Può durare anche pochi secondi. Il preparatore conserva gli eventi musicali provenienti dagli export Audio e Video ed esclude podcast, audiolibri e contenuti privi di un identificativo musicale valido.

Il preparatore elimina, per impostazione predefinita, solo duplicati identici in tutti i campi del record originale. L’opzione `--keep-exact-duplicates` li conserva. Due record originali diversi possono produrre righe identiche nei sei campi del CSV. Il generatore della dashboard conserva queste righe.

### Come vengono riconosciuti brani, artisti e album

| Entità | Identificazione | Conseguenze |
| --- | --- | --- |
| Brano | URI Spotify esatto | Versioni con URI diversi sono conteggiate separatamente, anche quando titolo e artista coincidono |
| Artista | Nome esatto dell’artista dell’album | Omonimie e cambi di nome possono influenzare i conteggi. Collaboratori e featuring non vengono identificati separatamente |
| Album | Coppia formata da artista e titolo dell’album | Album omonimi di artisti diversi rimangono separati. Edizioni dello stesso artista con lo stesso titolo possono essere accorpate |

Se uno stesso URI ha più etichette nello storico, viene visualizzata l’ultima disponibile anche nelle analisi di periodi precedenti. Metadati assenti ricevono un’etichetta di indisponibilità e possono confluire nello stesso gruppo. I dati vengono elaborati localmente senza arricchimenti esterni.

### Date, fuso orario e copertura

Il timestamp Spotify indica la fine della riproduzione. Viene convertito nel fuso scelto durante la generazione, predefinito `Europe/Rome`. Tutta la durata dell’evento viene attribuita a quella data e ora, anche quando l’ascolto attraversa la mezzanotte.

Il calendario va dal primo all’ultimo giorno osservato. I giorni interni senza eventi hanno valore zero. Lo storico può contenere lacune, quindi l’assenza di eventi può dipendere anche da una registrazione mancante. Il fuso scelto è applicato uniformemente a tutto lo storico, senza seguire eventuali viaggi. Nei cambi dell’ora legale, le ore ripetute confluiscono nello stesso gruppo orario.

## I tre indicatori di ascolto

Per un insieme di eventi, sia `mᵢ` la durata dell’evento i in millisecondi.

| Indicatore | Calcolo | Lettura |
| --- | --- | --- |
| Riproduzioni, R | Numero di eventi | Include tutte le durate positive |
| Riproduzioni ≥ 30 s, R30 | Numero di eventi con mᵢ ≥ 30.000 | Include la durata esatta di 30 secondi |
| Minuti ascoltati, M | Σ mᵢ / 60.000 | Comprende anche le riproduzioni sotto i 30 secondi |

La soglia di 30 secondi è una convenzione analitica del progetto. Ogni selettore di indicatore cambia la misura usata dal grafico o dall’analisi associata.

I calcoli mantengono conteggi e millisecondi esatti. L’arrotondamento avviene nella visualizzazione. Nella scheda principale i minuti sono mostrati come interi. Per questo somme di valori visualizzati e rapporti ricostruiti da valori arrotondati possono differire leggermente dai risultati calcolati.

## Panoramica

### Totali e medie

Le schede principali mostrano minuti, riproduzioni, riproduzioni di almeno 30 secondi e numero di artisti, brani e album distinti nel periodo.

Un giorno è attivo quando contiene almeno una riproduzione. Le due medie giornaliere rispondono a domande diverse.

- **Media per giorno di calendario**. Minuti totali divisi per tutti i giorni selezionati, inclusi quelli senza eventi.
- **Media per giorno attivo**. Minuti totali divisi per i soli giorni con almeno un evento.

La quota di riproduzioni di almeno 30 secondi è R30 / R. Le ore sono M / 60. Un rapporto con denominatore zero è visualizzato con un trattino.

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

Il grafico per fasce usa gli intervalli in secondi `[0,30)`, `[30,60)`, `[60,120)`, `[120,180)`, `[180,240)`, `[240,300)` e `≥300`. La quota di una fascia è il numero di eventi al suo interno diviso per R. La tabella è disponibile sotto il grafico tramite **Mostra dati**.

L’istogramma dettagliato usa intervalli di 15 secondi, includendo il limite sinistro ed escludendo quello destro.

## Nel tempo

### Aggregazione e media giornaliera

Gli eventi vengono sommati per giorno, settimana, mese, trimestre o anno. Le settimane vanno da lunedì a domenica. I trimestri iniziano a gennaio, aprile, luglio e ottobre.

Si può visualizzare il totale oppure la media per giorno di calendario. La media divide il totale per i giorni effettivamente inclusi nel periodo. Il primo e l’ultimo intervallo possono essere parziali. Gli intervalli senza eventi rimangono nella serie con valore zero.

### Medie mobili

Una media mobile rende più leggibile il livello recente degli ascolti, attenuando le oscillazioni giornaliere. Per il giorno t e una finestra di w giorni

```text
Media mobile(t, w) = somma dei valori dal giorno t−w+1 al giorno t / w
```

Le finestre disponibili sono 7, 30 e 365 giorni. Comprendono il giorno corrente e i giorni precedenti, inclusi quelli senza ascolti. Si usano solo finestre completamente contenute nel periodo selezionato, quindi i primi w−1 giorni non hanno una media mobile.

### Confronti annuali e stagionalità

La media giornaliera annua divide il totale dell’anno per i giorni inclusi di quell’anno. La stagionalità per mese somma gli ascolti di tutti i mesi omonimi selezionati e divide per i relativi giorni di calendario inclusi.

La variazione rispetto all’anno precedente, o YoY, è `(valore attuale / valore precedente − 1) × 100`. Viene calcolata sui totali e sulle medie giornaliere. Richiede che l’anno precedente sia incluso e abbia valore positivo. Usare le medie giornaliere tiene conto dei diversi giorni osservati, mentre stagionalità e lacune dello storico possono ancora influire.

### Giorni consecutivi di ascolto

Una sequenza di ascolto è una successione di giorni con almeno una riproduzione al giorno. Si mostrano la più lunga, quella che termina all’ultimo giorno selezionato e le prime 20 per lunghezza. Le sequenze sono limitate alle date selezionate.

## Abitudini

La mappa giorno–ora raggruppa gli ascolti per giorno della settimana e ora di fine locale.

- In modalità **Totale**, ogni cella contiene la somma dell’indicatore.
- In modalità **Media**, la cella viene divisa per quante volte quel giorno della settimana compare nel periodo, inclusi i giorni senza eventi.

Il grafico per giorno della settimana usa lo stesso denominatore. Nel grafico per ora, la modalità media divide per tutti i giorni di calendario selezionati. Un giorno della settimana assente dal periodo produce una media non definita.

## Diversità e scoperta

### Varietà e prime comparse

La varietà è il numero di artisti, brani o album distinti con almeno una riproduzione nel periodo. Questi conteggi includono anche eventi sotto i 30 secondi.

Un’entità è nuova quando la sua prima comparsa nell’intero storico disponibile cade nel periodo selezionato. La data rappresenta la prima osservazione nell’archivio. Una conoscenza precedente all’inizio dello storico rimane sconosciuta.

Le schede riportano le novità e il totale distinto nel periodo selezionato. In **Varietà nel tempo** scegli artisti, brani o album e un’aggregazione annuale o mensile. Dieci ascolti dello stesso brano nello stesso mese contribuiscono per uno al conteggio dei brani distinti.

**Scoperte nel tempo** divide il totale distinto di ogni intervallo in categorie. Un nome è già conosciuto se compare nello storico prima del primo giorno incluso nell’intervallo. È nuovo se la sua prima comparsa cade nei giorni inclusi. Per i brani nuovi si verifica anche quando è comparso per la prima volta l’artista associato al primo ascolto del brano.

Per esempio, a marzo ascolti 50 brani distinti. Di questi, 30 li avevi già ascoltati, 12 sono nuovi brani di artisti che conoscevi prima di marzo e 8 sono nuovi brani di artisti scoperti a marzo. La barra mostra rispettivamente 60%, 24% e 16%. Se scegli l’anno, un artista scoperto a gennaio è un artista nuovo per quell’anno anche per un brano scoperto a marzo.

Se il filtro inizia a metà mese, gli ascolti precedenti al giorno iniziale restano validi per stabilire che cosa conoscevi già. Le percentuali usano come denominatore i soli nomi distinti ascoltati nei giorni inclusi. Con zero presenze il conteggio è zero e la percentuale è indefinita. Il selettore **Scala** e la tabella consentono di leggere anche i conteggi assoluti.

### Quota di riascolti

Ogni evento successivo al primo dello stesso URI è un riascolto, anche quando il primo evento precede il periodo selezionato. La quota è `numero di riascolti / R`. Misura la parte delle riproduzioni dedicata a brani già comparsi nello storico. A parità di timestamp si conserva l’ordine originale degli eventi.

### Distribuzione degli ascolti per brano

Si contano tutte le riproduzioni di ciascun URI nel periodo. La barra in corrispondenza di k indica quanti brani hanno esattamente k riproduzioni. Le classi con frequenza zero rimangono spazi vuoti sull’asse.

La somma delle altezze delle barre coincide con il numero di brani distinti. La somma di ogni k moltiplicato per l’altezza della sua barra coincide con R. La percentuale in tabella divide il numero di brani della classe per tutti i brani distinti del periodo.

### Shannon, numero effettivo e Gini

Questi indici usano il peso di ciascun artista secondo l’indicatore selezionato. Sia xᵢ il peso dell’artista i, T la somma dei pesi e pᵢ = xᵢ / T la sua quota. Si considerano i soli n artisti con peso positivo. Per i minuti, usare millisecondi o minuti dà le stesse quote.

**Shannon** riassume quanti artisti ascolti e quanto distribuisci l’ascolto fra loro.

```text
H = −Σ pᵢ × ln(pᵢ)
```

Il logaritmo è naturale. H vale 0 con un solo artista. A parità di n, raggiunge il massimo ln(n) quando tutti hanno la stessa quota. Può aumentare sia con il numero di artisti sia con una distribuzione più uniforme.

**Numero effettivo di artisti** esprime la stessa varietà su una scala più immediata.

```text
D = exp(H)
```

Se D vale 20, la distribuzione osservata ha la stessa varietà di 20 artisti ascoltati in egual misura. D è compreso fra 1 e n. Per esempio, due artisti al 50% ciascuno danno D = 2. Con quote 90% e 10%, D è circa 1,38.

**Gini** misura quanto i pesi sono disuguali fra gli artisti considerati. Ordinando i pesi dal più piccolo al più grande, con i da 1 a n

```text
G = Σ [(2i−n−1) × x(i)] / (n × T)
```

Vale 0 quando tutti i pesi sono uguali. Cresce quando l’ascolto si concentra su pochi artisti. Con n fissato, il limite superiore è (n−1)/n. Il calcolo usa la versione senza correzione per n ed esclude i pesi nulli. Con un solo artista G vale 0, quindi va letto insieme al numero di artisti e agli altri indici. Due artisti con quote 90% e 10% danno G = 0,40.

La **quota dei primi 10 artisti** è la somma dei dieci maggiori pesi divisa per T. Con dieci artisti o meno vale 100%.

Se T è zero, gli indici sono non definiti. Il cambio di indicatore influenza questi indici, mentre varietà, novità e riascolti continuano a usare tutte le riproduzioni positive.

### Somiglianza fra anni

Jaccard confronta gli insiemi di artisti, brani o album ascoltati in due anni.

```text
Jaccard = numero di entità presenti in entrambi / numero di entità presenti in almeno uno
```

Vale 0 per insiemi senza elementi comuni e 100% per insiemi uguali. Se entrambi sono vuoti è non definito. Ogni entità conta una volta, indipendentemente da minuti e riproduzioni. Il filtro del periodo limita i giorni di ogni anno considerato.

## Classifiche

Per ogni artista, brano o album si calcolano i tre indicatori. L’ordinamento usa il valore esatto dell’indicatore selezionato, dal maggiore al minore. Le parità vengono risolte per etichetta in ordine italiano e poi per indice interno. Le posizioni sono consecutive.

Le entità con valore zero per l’indicatore scelto sono escluse. La quota di una voce è il suo valore diviso per il totale dello stesso indicatore nel periodo. Il denominatore comprende anche le voci fuori dalla Top N.

Top N accetta valori da 1 a 1.000. Il grafico mostra fino a 100 voci, mentre tabella ed esportazione arrivano al numero richiesto o a quello disponibile.

### Evoluzione della Top 10

Scegli anno o mese. La graduatoria riparte da zero a ogni intervallo e considera solo i giorni compresi nel filtro generale. Se scegli dal 15 gennaio al 10 marzo, gennaio e marzo hanno copertura parziale.

Il grafico delle **posizioni** mostra quando un nome entra fra i primi dieci. Un’interruzione indica un periodo fuori dalla Top 10. Nel grafico del **volume** puoi seguire gli ascolti dello stesso nome anche quando scende in classifica. Le linee iniziali seguono i primi dieci dell’ultimo intervallo. Il selettore permette di seguire tutti i nomi entrati in classifica almeno una volta.

Nel grafico **Percentuale sul totale**, ogni barra rappresenta un mese o un anno. I colori identificano le posizioni dalla prima alla decima. Il segmento grigio riunisce le altre posizioni. Con 200 riproduzioni su 1.000, il primo artista occupa il 20% della barra. Nei periodi con totale zero la quota è indefinita e la barra rimane vuota. La tabella riporta il nome, il volume, la quota e la copertura di ogni posizione.

## Artisti

### Artisti nel tempo

La sezione usa il periodo generale e permette di scegliere indicatore e aggregazione. **Più ascoltati nel periodo** mostra fino a 20 nomi ordinati sulla misura scelta. **Tutti** permette la ricerca nell’intero dizionario e visualizza fino a 200 risultati. Si possono selezionare al massimo 30 artisti.

La selezione iniziale contiene i primi tre per minuti dell’intero archivio. **Seleziona i primi 3** ricalcola la scelta sul periodo e sull’indicatore attivi. Il grafico usa totali per intervallo, includendo zeri negli intervalli senza eventi. La legenda permette di nascondere e mostrare le serie. Riepilogo ed esportazione riportano tutti e tre gli indicatori.

### Scheda artista

La scheda usa il periodo generale. Il tempo di ascolto è la somma delle durate in ore. Riproduzioni, giorni distinti, brani e album unici includono tutti gli eventi musicali con durata positiva. **Mesi attivi** conta i mesi con almeno un ascolto dell’artista sul totale dei mesi di calendario toccati dalla selezione, compresi quelli parziali o senza ascolti.

Quattro indicatori sono mostrati nei gruppi **Periodo selezionato** e **Intero storico**. Quando il filtro copre l’intera cronologia disponibile, compare soltanto il gruppo **Intero storico**, con un’unica serie di quattro schede. Questo vale anche per un anno, un mese o un intervallo personalizzato che coincidono con l’intera cronologia.

- **Primo ascolto / Prima apparizione** e **Ultimo ascolto** sono le date della prima e dell’ultima riproduzione dell’artista nell’intervallo indicato dal gruppo. Nel periodo selezionato si usano esclusivamente le riproduzioni comprese tra le due date del filtro, estremi inclusi. La prima apparizione nello storico è la prima osservata nei dati disponibili.
- **Mese di massimo ascolto** è il mese con più tempo di ascolto dell’artista. Ogni scheda riporta anche le ore di quel mese. Nel gruppo del periodo selezionato contano soltanto i giorni inclusi nel filtro, anche quando il mese è parziale. Nel gruppo dell’intero storico si usa tutta la cronologia disponibile. In caso di parità compare il primo mese in ordine cronologico.
- **Posizione nel periodo / Posizione assoluta** ordina gli artisti per tempo di ascolto nel rispettivo intervallo, con lo stesso criterio delle classifiche. La posizione assoluta usa l’intero storico. La posizione nel periodo considera gli artisti con tempo positivo nella selezione.

Se l’artista non ha ascolti nel periodo selezionato, i quattro valori di quel gruppo sono indicati con un trattino. I valori riferiti all’intero storico restano disponibili.

Il grafico **Tempo di ascolto** ripartisce le ore dell’artista per anno, mese, settimana o giorno, secondo l’aggregazione scelta. La vista iniziale usa gli anni. Si applica sempre il periodo generale, includendo con valore zero gli intervalli senza ascolti. Le settimane vanno da lunedì a domenica e sono etichettate con la data del lunedì. Negli intervalli iniziali e finali contano soltanto i giorni inclusi nel filtro, anche quando il lunedì della settimana precede la selezione. La tabella **Mostra dati** e il CSV usano la stessa aggregazione del grafico.

Per canzoni e album, la quota divide il valore della voce per il totale dello stesso artista e dello stesso indicatore nel periodo. La vista iniziale usa le riproduzioni. Il riepilogo mostra le prime cinque voci e accorpa le successive. La tabella e il CSV riportano l’intera distribuzione con peso positivo.

### Artisti nelle stesse sessioni

Spotify fornisce l’ora di fine e la durata di ogni riproduzione. Il progetto stima l’inizio sottraendo la durata dall’ora di fine. Scorrendo gli eventi in ordine di fine, inizia una nuova sessione quando fra la fine dell’evento precedente e l’inizio stimato del successivo passano **più di 30 minuti**. Una pausa di esattamente 30 minuti o una sovrapposizione mantiene la stessa sessione. Una sessione può attraversare la mezzanotte. Pause interne a un brano e registrazioni offline possono rendere imprecisa la stima.

Si considerano le sessioni con almeno un ascolto dell’artista nei giorni selezionati. Un altro artista conta una volta per ogni sessione in cui entrambi hanno un evento nel periodo. Se in 8 delle 20 sessioni dell’artista compare anche un secondo artista, la sua quota è 8/20 = 40%, indipendentemente da quanti suoi brani hai ascoltato in quelle sessioni. Più artisti possono comparire nella stessa sessione, quindi le loro percentuali possono sommare a più del 100%.

### Intensità e costanza degli artisti

Ogni artista ascoltato nel periodo ha due coordinate. Tutte le riproduzioni musicali con durata positiva contribuiscono al calcolo.

- **Intensità (asse X)** = minuti totali dell’artista / giorni distinti in cui lo hai ascoltato. Ripetere un brano dieci volte nello stesso giorno aumenta i minuti, mentre il giorno conta una volta.
- **Costanza (asse Y)** = mesi in cui hai ascoltato l’artista in almeno due giorni distinti / mesi in cui hai ascoltato musica di qualsiasi artista. Lo stesso denominatore vale per tutti e comprende anche i mesi con un solo giorno di musica. Nei mesi parziali contano solo i giorni inclusi nel filtro. Un periodo senza musica produce una vista vuota.

Per esempio, 240 minuti in 12 giorni danno un’intensità di 20 minuti per giorno di ascolto. Se l’artista raggiunge due giorni distinti in 4 dei 10 mesi con musica, la sua costanza è 40%. In una selezione di un solo mese con musica la costanza può valere solo 0% o 100%.

Le due linee dividono il grafico in quattro gruppi. Le soglie iniziali sono 20 minuti per giorno di ascolto e 50% dei mesi. Sono criteri descrittivi modificabili. Un valore esattamente sulla soglia rientra nella fascia alta.

| | Intensità sotto soglia | Intensità pari o sopra soglia |
|---|---|---|
| Costanza pari o sopra soglia | Presenze costanti | Artisti del cuore |
| Costanza sotto soglia | Ascolti occasionali | Passioni concentrate |

La vista iniziale mostra i primi 50 artisti per tempo di ascolto nei giorni selezionati. Puoi visualizzare i primi 100 o tutti. La selezione delle voci visualizzate e le soglie lasciano invariati i due indici. La tabella mostra anche giorni, mesi e minuti usati nel calcolo.

## Come leggere i risultati nel loro insieme

Copertura, volume di ascolto, identità dei brani e anni parziali influenzano i confronti. Gli indici descrivono gli eventi disponibili. Il progetto mantiene un’impostazione descrittiva, senza test inferenziali, stime causali o correzioni per la diversa numerosità delle osservazioni.

Il dataset analitico contiene sei campi e manca della durata nominale dei brani. Completamento, motivi di interruzione e generi richiederebbero altre informazioni. I criteri di Spotify Wrapped possono differire da quelli di questo progetto.

Il report HTML incorpora gli eventi compatti e i metadati dello storico personale. La sua condivisione rende disponibili anche questi dati. Il pacchetto preparato per GitHub contiene i sorgenti e le cartelle predisposte, con regole di esclusione per dati e report locali.
