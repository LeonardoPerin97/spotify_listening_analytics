# Interfaccia e accessibilità

## Regole visive

La pagina parte dal periodo applicato, poi propone i risultati più importanti. Le formule e i dettagli rimangono accessibili su richiesta. La palette e il carattere sono definiti in `analytics_assets/dashboard.css`.

| Elemento | Scelta |
| --- | --- |
| Fondo e superfici | `#f3f6f4` e bianco, bordi `#dce2dc`, raggio 12 px |
| Testo e note | `#151915` e `#505952`, carattere di sistema, base 16 px |
| Navigazione | Fondo `#1b2520`, selezione `#1ed760` con testo scuro |
| Azione e dati | Verde `#17783c` per le azioni, colori delle serie in `--plot-colors` |
| Spaziatura | Circa 8 px fra controlli e 16 px fra riquadri, con adattamenti per telefoni |

Il menu passa da laterale a orizzontale fino a 950 px. Sotto i 531 px usa due righe di tre sezioni. Le sei schede della Panoramica si dispongono su tre colonne sui computer e su due sul telefono. Le icone di artisti, brani e album sono le stesse delle classifiche. Le classifiche mostrano il testo prima delle barre. La mappa giorno–ora traspone gli assi quando il suo contenitore è più stretto di 620 px. Le tabelle ampie scorrono nel proprio riquadro.

I controlli delle sezioni usano un carattere regolare. I menu, i campi e i comandi di esportazione condividono bordi e altezza minima. Il selettore a pulsanti identifica la scelta attiva con fondo bianco e sottolineatura verde. Il filtro **Periodo applicato** mantiene il proprio stile e vale per tutte le viste.

## Comportamenti condivisi

- **Legende**. Le serie sono elencate sopra i grafici. La barra dello zoom resta sotto le date. Nel confronto tra artisti i nomi lunghi vanno a capo e la legenda scorre quando le righe sono numerose. Il PNG riserva spazio a tutti i nomi.
- **Filtri**. Le date personalizzate rimangono in bozza fino ad Applica o Invio. L’errore lascia in vigore la selezione precedente. Durante lo scorrimento il pulsante compatto riporta al periodo. La scala di un grafico e lo zoom restano locali.
- **Tastiera**. Usa Tab per raggiungere il menu, le frecce per cambiare sezione, Home e Fine per gli estremi. I nomi degli artisti sono pulsanti. Dopo l’apertura di una scheda da una riga, il comando Torna ripristina la vista, i dettagli aperti, la posizione di scorrimento e il focus. Sotto la mappa, Mostra dati permette di leggere da tastiera tutte le medie per ora e giorno della settimana.
- **Stati particolari**. Una serie con un solo risultato ha un marcatore. Le categorie annuali non producono anni decimali. Le barre dei periodi parziali hanno lo stesso riempimento verde delle altre. Le date effettive e la copertura sono consultabili nei dettagli e nelle tabelle. In **Nel tempo** un bordo più scuro identifica la barra selezionata. Una quota senza denominatore appare con un trattino. La schermata vuota consente di tornare all’intero storico.
- **Selezioni**. Il confronto artisti segue i primi tre finché la selezione è automatica. La ricerca è sempre visibile. **Evidenzia** mette in risalto una serie. In Diversità le frecce e il menu cambiano insieme l’anno delle scoperte, dei riascolti e della quota Top 10. Scegli l’indicatore delle scoperte nel menu a sinistra e fino a quale data contare gli ascolti nel menu a destra. Su schermi piccoli i menu sono uno sotto l’altro. Il pulsante sotto il secondo risultato espande o riduce la lista. Il menu consente di tornare a **Intero periodo**.
- **Esportazioni**. La tabella usa gli stessi risultati su cui si basa il grafico. I dettagli possono essere più granulari, come nella distribuzione degli ascolti per brano. Il CSV comprende tutte le righe, anche quelle ancora fuori vista. Il PNG include titolo, periodo e fuso. Evita di condividere esportazioni personali in un repository pubblico.

## Aggiungere un grafico

Per esempio, nella scheda **Giorni della settimana** il titolo identifica la dimensione, la nota spiega il divisore e il selettore indica la misura. La tabella riporta giorno, occorrenze e valore. Il tooltip mostra la misura scelta con il formato corretto.

Usa `card` per titolo e nota, `plotBox` per il contenitore e `dataTable` per i dati. Fornisci un identificativo stabile e un titolo che indichi l’unità. Chiama `renderPlot` dopo `mount`. Per una scala numerica continua specifica `type: 'linear'`, per le date effettive `type: 'date'`. Le altre etichette sono categorie. Verifica prima la tabella e poi i valori del grafico, anche dopo un ridimensionamento e con un solo evento.
