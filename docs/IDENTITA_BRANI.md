# Quando due edizioni contano come un brano

Se ascolti un singolo 12 volte e poi la stessa canzone nell’album 8 volte, la classifica può mostrare **un brano con 20 riproduzioni**. La classifica degli album conserva 12 ascolti sul singolo e 8 sull’album. Se la seconda edizione ha un ospite diverso, trovi due voci distinte.

Il calcolo avviene sul computer, durante la generazione della dashboard. Il file HTML contiene già gli abbinamenti. Puoi usarlo offline.

## Come si confrontano i titoli

Per ogni titolo la dashboard prepara una copia da usare solo per il confronto. Ignora la differenza tra lettere maiuscole e minuscole, gli accenti, la punteggiatura, gli apostrofi, le parentesi e gli spazi. Conserva il contenuto delle parentesi, le cifre e simboli come `+`. Questa regola riguarda soltanto i titoli dei brani. Per i nomi degli artisti si applica la [verifica delle varianti di maiuscole](IDENTITA_ARTISTI.md).

| Primo titolo | Secondo titolo | Esito del confronto dei titoli |
| --- | --- | --- |
| Will o the Wisp | Will O the Wisp | Coincidono |
| L’Éco | L'eco | Coincidono |
| Weird Fishes/ Arpeggi | Weird Fishes / Arpeggi | Coincidono |
| Fade To Black (Remastered) | Fade To Black - Remastered | Coincidono |
| Creep | Creep (Acoustic) | Distinti |
| Parte 1 | Parte 2 | Distinti |

Una corrispondenza tra titoli avvia gli altri controlli. Con artisti accreditati differenti, per esempio, le edizioni restano separate.

**Grafia visibile.** Per ciascun gruppo si mostra il titolo originale dell’URI con più riproduzioni positive nell’intero storico. A parità prevalgono il tempo totale ascoltato, l’ultima riproduzione e infine l’ordine delle righe. Il nome rimane stabile quando si cambia periodo. La [scelta dell’album di riferimento](COPERTINE.md#album-di-riferimento) è successiva al raggruppamento. In mancanza di un riferimento, la copertina segue l’URI prevalente nel periodo selezionato. Le [preferenze personali](COPERTINE.md#immagini-personali) valgono per tutto il gruppo di URI. Per esempio, la riga dei Linkin Park in `track_albums.csv` associa *The Emptiness Machine* a *From Zero* quando la copertina è disponibile. Il sottotitolo riporta l’album anche quando la sua miniatura manca. Gli ascolti restano attribuiti all’album originale di ciascun evento.

## Come controllare un brano

1. Esegui `python run_pipeline.py` dalla cartella del progetto. Leggi nel terminale quanti URI hanno crediti disponibili tra quelli da confrontare.
2. Nella scheda dell’artista apri **Brani più ascoltati → Mostra dati**. L’ultima colonna elenca i codici Spotify del brano sull’intero storico, separati da `|`. Anche Classifiche riporta i codici quando scegli i brani.
3. Per capire una singola decisione, apri `reports/identita_brani.csv` in Excel. Usa il separatore punto e virgola, codifica UTF-8 e colonne testuali per i nomi. Filtra per artista e titolo, oppure cerca un URI.

Il registro ha una riga per URI. Le righe con lo stesso **Gruppo** formano una voce della dashboard. Il numero di gruppo vale per quella generazione e può cambiare al prossimo import. Per confrontare due esportazioni usa l’URI.

| Campo | Come leggerlo |
| --- | --- |
| Titolo | Ultimo titolo osservato per il singolo URI. Conserva la grafia originale. |
| Titolo in dashboard | Grafia scelta per il gruppo. Può essere accompagnata da una dicitura per distinguere ospiti o versioni. |
| Riproduzioni URI | Ascolti positivi di quella sola edizione. Somma le righe del gruppo per ottenere il totale storico del brano. |
| Album prevalente URI | Album più riprodotto per quel codice sull’intero storico. |
| Artisti accreditati | Insieme dei nomi associati all’URI. Può essere vuoto se il titolo era già unico. |
| Durata stabile ms | Stima ottenuta dagli ascolti completati. Un campo vuoto indica che manca una stima affidabile. |
| Esito | **Unico** se il titolo con quell’artista compare per un solo URI, **Unito** se appartiene a un gruppo di più URI, **Separato** se resta da solo dopo i controlli. |
| Motivo separazione nella coppia | Spiega perché una coppia titolo–artista ha più gruppi o perché un URI è rimasto da solo. Può comparire anche su una riga unita, per esempio se due edizioni sono insieme e una terza ha un altro ospite. |

## Regole di confronto, nell’ordine

1. **Stesso URI, un solo brano.** Per confrontarlo con gli altri codici si prendono il titolo e l’artista dell’album dell’ultimo evento nello storico. A parità di orario prevale l’ultima riga letta. Questa etichetta vale anche per gli ascolti più vecchi dello stesso URI, prima di scegliere la grafia del gruppo. Per artista e album si usano i dati di ciascuna riproduzione con le corrispondenze delle grafie applicate.
2. **Si confrontano il titolo normalizzato e l’artista dell’album dopo il riconoscimento delle grafie.** Se il titolo è assente, è vuoto dopo la normalizzazione o manca l’artista, URI differenti restano separati. La normalizzazione utilizza `casefold`, la decomposizione Unicode NFD e la rimozione di segni combinanti, punteggiatura e spazi.
3. **Contano tutti gli artisti accreditati sul brano.** Si confrontano i nomi degli artisti riconosciuti, inclusi gli ospiti, ignorando ordine e duplicati. Con lo stesso artista dell’album, A + B e B + A coincidono. A da solo e A + B restano distinti. Due profili Spotify con lo stesso nome valgono come lo stesso nome. I collaboratori servono al confronto dei brani e non ricevono riproduzioni aggiuntive nella classifica degli artisti.
4. **Controllo della versione.** A parità dei campi precedenti si cercano indicazioni esplicite di live, versione acustica o unplugged e remix nel titolo e nell’album prevalente dell’URI. Per esempio, se soltanto uno dei due album è contrassegnato “(Live)”, le due registrazioni restano distinte. Una raccolta “B-Sides & Remixes” da sola non identifica un remix. Il semplice passaggio da singolo ad album è ammesso.
5. **Controllo della durata.** Una differenza di **oltre 3 secondi** tra stime affidabili separa due edizioni. A 3 secondi esatti possono restare unite. Si possono unire edizioni prive di una stima se i criteri precedenti coincidono e le stime disponibili sono compatibili.

### Come si stima la durata

La durata ascoltata dipende anche da quando hai interrotto la canzone. Per stimare la durata della registrazione si usano solo eventi musicali positivi della fonte Audio terminati con `reason_end = trackdone` e `skipped = false`, dopo il controllo dei duplicati.

Per ogni URI si cerca il gruppo più numeroso di durate comprese in un intervallo di 250 millisecondi. A pari numerosità si sceglie l’intervallo più alto. La mediana di quel gruppo è utilizzabile se ci sono almeno due osservazioni, rappresentano più della metà dei finali validi e la mediana è almeno 30 secondi. Questi criteri riguardano la stima. La metrica **Riproduzioni > 30 s** continua a usare il tempo effettivo di ciascun evento e a escludere i 30 secondi esatti.

Con più edizioni si ordinano le stime crescenti. Si apre un nuovo gruppo appena si superano i 3 secondi dalla durata più breve del gruppo in corso. Per esempio, 180 e 182 secondi stanno insieme, 184 resta fuori. Se esistono più gruppi incompatibili, ciascun URI privo di stima resta separato con motivo **Durata ambigua**. Così un’edizione incerta non collega due registrazioni diverse.

## Effetti nella dashboard

L’identità del brano è comune a tutte le sezioni e resta fissa quando cambi periodo. Le date selezionano gli eventi da sommare.

- **Panoramica e Classifiche** contano le edizioni unite una volta sola e sommano riproduzioni, ascolti oltre 30 secondi e minuti effettivi.
- **Diversità** usa il primo ascolto di qualunque edizione. Se ascolti il singolo a dicembre e la versione album a gennaio, quella di gennaio è un riascolto anche selezionando il solo mese di gennaio. Lo stesso criterio vale per frequenze, scoperte, quota Top 10 e somiglianza tra anni.
- **Scheda artista** somma tutte le edizioni anche nelle colonne annuali. Il sottotitolo e la copertina privilegiano l’album di riferimento sull’intero storico. La scelta è indipendente dall’indicatore selezionato. In assenza di una copertina per l’album scelto, viene mantenuta l’immagine dell’edizione prevalente nel periodo.
- **Sessioni, artisti e album** conservano gli eventi originari. Le unioni non modificano il totale delle riproduzioni, la durata complessiva o i giorni attivi.

## Aggiornare i dati

I JSON della cronologia usati dal progetto riportano l’artista dell’album. Per conoscere tutti gli artisti del brano la pipeline legge un file locale separato. Non effettua richieste a Spotify. Il comando per le copertine opera indipendentemente.

| File | Origine e uso |
| --- | --- |
| `data/processed/crediti_brani.json` | Archivio locale facoltativo di nomi per URI. Resta al suo posto anche con `--force`. |
| `data/processed/durate_brani.json` | Generato dai JSON Audio durante la preparazione. Contiene stime in millisecondi e impronte SHA-256 dei file elaborati. |
| `reports/identita_brani.csv` | Registro rigenerato dalla pipeline. Le modifiche manuali a questo file non cambiano la dashboard. |

### Nuovi URI senza crediti

La pipeline segnala quanti codici hanno bisogno di verifica. Un URI privo di crediti resta separato da quelli omonimi. Se manca tutto l’archivio dei crediti, il conteggio coincide con quello per URI. Un titolo già unico non richiede verifiche.

Per completare il file, filtra **Crediti mancanti** nel registro. Apri la traccia su Spotify usando il codice dopo `spotify:track:` nell’indirizzo `https://open.spotify.com/track/CODICE`. Controlla l’elenco degli artisti della traccia, inclusi i collaboratori. Sono esclusi autori e produttori che non figurano fra gli artisti della traccia.

Aggiungi le nuove voci all’oggetto JSON esistente, mantenendo quelle precedenti. Usa UTF-8, le virgolette doppie e una virgola fra le voci. Esempio con codici fittizi e lo stesso artista dell’album per tutte le edizioni.

```json
{
  "spotify:track:esempio1": ["A", "B"],
  "spotify:track:esempio2": ["B", "A"],
  "spotify:track:esempio3": ["A"]
}
```

Se non puoi verificare un elenco completo, lascia fuori la voce. Salva e rilancia `python run_pipeline.py`. Il programma rileva la modifica. Un JSON non valido o un elenco vuoto interrompe la generazione e la pipeline conserva l’ultimo report valido.

### Se hai soltanto CSV o SQLite

Conserva `durate_brani.json` accanto al file elaborato. Una stima viene usata solo quando l’impronta del CSV o del database coincide con quella dell’importazione. Se manca la corrispondenza, compare un avviso e il confronto continua usando nomi e versione. Per ricostruire le stime rimetti i JSON originali in `data/raw/` ed esegui `python run_pipeline.py --force`. Il file a sei colonne da solo non contiene i dati necessari per riconoscere una fine naturale.

## Limiti e riservatezza

È un confronto fra metadati e tempi di ascolto. Omonimi, crediti cambiati nel catalogo, versioni con etichette ambigue e registrazioni diverse di durata simile possono produrre errori. Eliminare gli spazi può far coincidere parole diverse. Per esempio, “A BC” e “AB C” producono la stessa chiave. Anche un accento può cambiare il significato di un titolo. Il registro serve a individuare questi casi.

Conserva i file personali nelle cartelle escluse da Git. Controlla `git status --short` prima di pubblicare. Le esclusioni non proteggono file già tracciati. Per condividere il progetto usa il pacchetto dei soli sorgenti.
