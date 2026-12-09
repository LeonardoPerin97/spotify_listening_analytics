# Metodologia statistica delle analisi

## 1. Universo osservato e indicatori

L'unità statistica è un evento di riproduzione musicale registrato da Spotify, con URI `spotify:track:` e `ms_played > 0`. Non equivale necessariamente a una canzone ascoltata per intero. Si conservano Audio e Video musicali; podcast, audiolibri e contenuti non identificabili sono esclusi a monte. L'EDA assume un input già pulito, controlla il suo schema e non elimina righe: eventuali righe identiche nei sei campi possono provenire da eventi originali differenti. Non è un campione probabilistico; tutte le analisi sono descrittive.

Per un insieme S di eventi, ogni evento i ha durata m_i in millisecondi. Si definiscono:

- R = numero di eventi in S (tutti positivi).
- R30 = somma degli indicatori I(m_i ≥ 30000); 30 secondi inclusi.
- M = somma(m_i) / 60000; ore = M / 60.

La soglia 30 s è una convenzione per confrontare riproduzioni più lunghe, non una ricostruzione verificata dell'algoritmo Wrapped. I minuti includono anche eventi <30 s. Gli aggregati sono conservati come interi (conteggi e millisecondi) e arrotondati solo nella presentazione. I tre indicatori non vanno sommati tra loro.

## 2. Identità e tempo

Brano = URI esatto (versioni con URI diversi rimangono distinte). Artista = nome esatto dell'artista dell'album, non necessariamente ogni artista coinvolto; cambi di nome e omonimie non sono risolvibili senza identificativi aggiuntivi. Album = coppia (artista, titolo), per distinguere omonimi; edizioni con lo stesso nome possono essere accorpate. Per un URI con più etichette si mostra l'ultima nel dataset, anche in un periodo storico. Metadati assenti sono etichettati come non disponibili e possono confluire nello stesso gruppo. Nessuna API esterna per correggere o arricchire i metadati.

`ts` rappresenta la fine della riproduzione, non l'inizio. È letto con offset e convertito in Europe/Rome (o altro fuso IANA scelto alla generazione). Il giorno, l'ora e la settimana derivano dalla fine locale; tutti i millisecondi sono assegnati a quell'istante, anche se l'evento attraversa mezzanotte. Non vengono distribuiti lungo l'intervallo stimato. Il fuso uniforme non segue eventuali viaggi. Nei giorni di cambio ora legale le ore ripetute si sommano nello stesso gruppo e l'ora assente non ha eventi; non si corregge per la durata effettiva di ogni ora.

Il calendario è compreso fra primo e ultimo giorno osservato (estremi inclusi). Gli intervalli scelti sono inclusivi e limitati a questa copertura. Settimana: lunedì–domenica, identificata dal lunedì; mese, trimestre e anno: calendario civile. I trimestri iniziano a gennaio, aprile, luglio e ottobre; un trimestre parziale usa solo i giorni inclusi. I giorni senza eventi vengono valorizzati a zero, ma uno zero può essere un vero mancato ascolto oppure un dato non registrato. Non è dimostrabile che l'export sia completo prima, dopo o all'interno degli estremi osservati. Gli anni parziali sono segnalati in Nel tempo, Diversità e Top 10 annuali; confrontare anni con diversa copertura richiede cautela.

## Panoramica

Per il periodo generale: R, R30, R30/R, M, M/60, brani/artisti/album distinti e giorni attivi. Giorno attivo = almeno un evento positivo. Media per giorno di calendario = M / numero di giorni inclusi; media per giorno attivo = M / giorni attivi. Se il denominatore è zero, si mostra un valore non definito (—).

Distribuzione delle durate d_i = m_i / 1000 in secondi. Media = somma(d_i)/R; mediana = percentile 50. Quantili 25, 50, 75, 90 e 95 con interpolazione lineare: sulla sequenza ordinata a indice zero, h=(R−1)p, j=floor(h), Q(p)=d_j+(h−j)(d_min(j+1,R−1)−d_j). Deviazione standard della popolazione = sqrt(somma((d_i−media)^2)/R), non quella campionaria con R−1. Minimo e massimo completano il riepilogo. Fasce: [0,30), [30,60), [60,120), [120,180), [180,240), [240,300), ≥300 secondi. Quote = eventi della fascia / R. Nell’istogramma ogni barra conta tutti gli eventi con durata nell’intervallo di 15 secondi corrispondente, estremo sinistro incluso ed estremo destro escluso.

## Nel tempo

Si aggrega l'indicatore selezionato per giorno, settimana, mese, trimestre o anno. I bucket includono i periodi senza eventi. Per ogni intervallo la tabella riporta i giorni inclusi, i totali dei tre indicatori e la media giornaliera di quello selezionato. Il grafico permette di passare dal totale alla media calcolata sui giorni inclusi, anche senza eventi. I primi e ultimi bucket possono essere parziali.

Media mobile giornaliera retrospettiva di finestra w = 7, 30 o 365 giorni: somma dei valori degli ultimi w giorni, incluso il giorno corrente, divisa per w. Solo finestre interamente contenute nella selezione; nessun valore per i primi w−1 giorni. Il filtro non attinge a eventi precedenti alla data iniziale per le medie mobili.

Media annua giornaliera = totale annuo della metrica / giorni di calendario inclusi nell'anno. Stagionalità per mese dell'anno = totale della metrica per quel mese (sommato fra anni) / numero di giorni di quel mese inclusi nel periodo. Non è la media non ponderata dei totali mensili.

YoY dei totali = (V_anno/V_anno_precedente−1)×100; YoY normalizzato = stessa formula sulle medie giornaliere. Non definito se l'anno precedente manca o ha valore zero. La normalizzazione compensa la diversa quantità di giorni, non stagionalità o eventuali lacune. L'anno precedente è quello interno al periodo selezionato.

Streak = sequenza massimale di giorni consecutivi con R giornaliero > 0. Si mostra la più lunga, quella che termina all'ultimo giorno selezionato (zero se inattivo), le prime 20 per lunghezza, e i giorni attivi. Le sequenze sono troncate ai limiti del filtro, anche se iniziate prima.

## Abitudini

Heatmap 7×24: ogni cella contiene la metrica selezionata per il giorno della settimana e l'ora finale. In modalità media, divide per il numero di occorrenze di quel giorno della settimana nel calendario selezionato, anche se inattive. Se quel giorno manca dal calendario, cella non definita. Grafico per giorno della settimana: somma sulle 24 ore, con lo stesso denominatore. Grafico orario: somma sui 7 giorni; in modalità media divide per tutti i giorni inclusi. Il trend mensile è consultabile in Nel tempo; la distribuzione delle durate per fasce è nella Panoramica. Non si stima il tasso di skip.

## Classifiche

Per artista, brano o album si calcolano R, R30 e M su tutti gli eventi corrispondenti nel periodo. Ordinamento decrescente sul valore esatto dell'indicatore scelto; parità risolta per etichetta (collazione italiana) e indice interno. Le posizioni sono ordinali (nessun ex aequo). Le entità a zero rispetto alla metrica scelta non entrano nella classifica. Quota = valore dell'entità / totale della stessa metrica nel periodo, non quota sul solo Top N. Top N da 1 a 1000, grafico fino a 100; tabella ed export fino al N richiesto o al numero disponibile. Periodi annuali, mensili o personalizzati si impostano nei filtri generali. Non si può assumere la coincidenza con Spotify Wrapped.

## Diversità e scoperta

Varietà (richness) = numero di artisti, URI o coppie album distinti con almeno un evento positivo; non dipende dal selettore della metrica. Novità = entità la cui prima comparsa assoluta nell'archivio cade nell'intervallo considerato. Prima comparsa osservata non significa primo ascolto nella vita. Le schede delle novità mostrano il numero di prime comparse e il totale distinto della stessa categoria nel periodo. In Scoperte per anno si può scegliere il conteggio oppure la quota di novità, calcolata come nuovi artisti / artisti distinti, nuovi brani / brani distinti e nuovi album / album distinti di ciascun anno. Il filtro del periodo limita sia numeratore sia denominatore. Se il denominatore è zero, la quota è non definita. Il cambio di metrica per Shannon, Gini e quota Top 10 lascia questi conteggi e percentuali basati sulle entità distinte. Ripetizione = evento successivo al primo evento osservato dello stesso URI, anche se precedente al filtro; quota = ripetizioni/R. Eventi con stesso timestamp seguono l'ordine originale del file/rowid.

La distribuzione degli ascolti per brano conta prima le riproduzioni positive di ogni URI nel periodo selezionato. Per ciascun numero intero k, la barra mostra quanti URI hanno esattamente k riproduzioni. Le classi con frequenza zero restano spazi vuoti sull’asse numerico. La somma delle frequenze è il numero di brani distinti. La somma di k moltiplicato per la sua frequenza è il numero totale di riproduzioni. La quota in tabella divide la frequenza per il numero di brani distinti del periodo. Questo grafico include anche riproduzioni sotto i 30 secondi e usa sempre il conteggio totale, indipendentemente dall’indicatore scelto per gli indici degli artisti.

Shannon riassume il numero degli artisti e quanto gli ascolti sono distribuiti fra loro. Il numero effettivo traduce la stessa varietà nel numero equivalente di artisti ascoltati in egual misura. Il Gini descrive quanto gli ascolti sono distribuiti in modo disuguale fra gli artisti considerati.

Per concentrazione e diversità si usa la distribuzione degli artisti: peso x_i = indicatore scelto (R, R30 o millisecondi equivalenti ai minuti); entrano solo artisti con peso > 0. Posto T = somma(x_i), p_i = x_i/T:

- Shannon H = −somma(p_i ln(p_i)). Logaritmo naturale; H = 0 con un solo artista, massimo ln(n) a quote uniformi tra n artisti.
- Numero effettivo = exp(H), interpretabile come numero di artisti equiprobabili che darebbe la stessa entropia.
- Gini = somma[(2i−n−1)x_(i)] / (nT), i da 1 a n, pesi ordinati crescenti. 0 con distribuzione uniforme; massimo teorico per n finito (n−1)/n nel limite di concentrazione. Non corretto per la numerosità, non include artisti a peso zero. Con un solo artista Gini=0: il valore va letto insieme alla varietà, non come misura autonoma della diversità.
- Quota Top 10 = somma dei dieci maggiori pesi / T (se meno di dieci artisti, tutti quelli con peso positivo).

Se T=0, gli indici sono non definiti. H, Gini e quota Top 10 rispondono alla metrica scelta; conteggi distinti e novità no. Variazioni di numerosità, volume, copertura e concentrazione possono alterare questi indici senza un vero cambiamento dei gusti. Non si effettuano rarefazione o test inferenziali.

Jaccard fra anni A e B = cardinalità(A∩B)/cardinalità(A∪B), sugli insiemi di artisti, URI o album con almeno un evento positivo. 0 indica nessuna entità in comune, 1 insiemi uguali; se entrambi vuoti non definito. È non ponderato, indipendente da R30 o minuti. La tabella numerica è espandibile sotto la mappa. La matrice è simmetrica; la diagonale è 1 per insiemi non vuoti. La tabella annuale include anche Jaccard con anno precedente per artisti e brani.

## Artisti

Periodo comune a tutte le schede. In Artisti si scelgono indicatore e aggregazione (giorno, settimana, mese, trimestre, anno). In “Più ascoltati nel periodo” si selezionano al massimo i primi 20 artisti con peso positivo per la metrica e le date attive del confronto. Le parità sono ordinate per nome, poi per indice. In “Tutti” la ricerca è su tutto il dizionario; la lista visualizza fino a 200 risultati. Le selezioni si conservano tra i due elenchi (massimo 30 artisti). Il confronto iniziale mostra i tre artisti con più minuti nell’intero archivio. “Seleziona i primi 3” ricalcola sul periodo e sulla metrica correnti. Il grafico, la graduatoria e il CSV si aggiornano con il periodo generale applicato. Ogni serie è aggregata con le definizioni di Nel tempo; gli artisti senza eventi in un bucket assumono zero. Si confrontano volumi assoluti, non quote o valori normalizzati. Il riepilogo e il CSV riportano i tre indicatori.

## Classifiche: evoluzione annuale

Per ogni anno incluso nel periodo generale, applica le regole delle Classifiche separatamente con N=10. Il bump chart rappresenta le posizioni (1 in alto, 10 in basso); un'entità fuori Top 10 ha posizione non definita e la linea si interrompe. La vista iniziale mostra solo i nomi nella Top 10 dell’ultimo anno selezionato; è possibile mostrare tutte le entità entrate almeno una volta. Il secondo grafico mostra invece il valore effettivo della metrica anche negli anni fuori Top 10, inclusi gli zeri. La tabella annuale mostra i dieci nomi e il valore scelto; il CSV include anche copertura e tre indicatori. I confronti sono condizionati da periodo, metriche, edizioni dei brani, regole di parità e anni parziali. Non interpretare automaticamente una perdita di posizione come riduzione del tempo di ascolto.

## Limiti trasversali

Nessun dato su durata nominale, genere, motivo di avvio/fine o sessione nella fonte a sei campi. Non si possono calcolare in modo affidabile completamento, skip, sessioni o generi. I risultati non sono inferenze causali e non sono una replica di Wrapped. Le visualizzazioni e i CSV di riepilogo sono arrotondati; per valori esatti usare i millisecondi della fonte. Il report HTML contiene eventi compatti e metadati musicali personali: conservarlo localmente se non si desidera condividerli.
