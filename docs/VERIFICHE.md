# Verifiche e riproducibilità

Procedure per verificare il caricamento dei dati, le analisi e la dashboard usando fixture sintetiche o il proprio export locale.

## Test automatici

Dalla cartella del progetto, dopo avere installato requirements:

```powershell
python -m unittest discover -s tests -v
```

Gli otto test del caricamento verificano priorità CSV/SQLite; equivalenza fra fonti con righe duplicate, offset e cambio ora legale; colonne riordinate e aggiuntive, UTF-8 senza BOM e quoting; rifiuto di durate invalide, URI non musicali o vuoti, date prive di offset; intestazioni mancanti/duplicate; dataset vuoto, escaping JSON e soglia delle sessioni tra mezzanotte e fusi diversi. Le fixture sono sintetiche, non includono la cronologia personale.

I cinque test del preparatore verificano i percorsi predefiniti `data/raw/` e `data/processed/`, la ricerca nelle sottocartelle, la lettura da ZIP con output personalizzato, la conservazione dei duplicati su richiesta e i messaggi per input assenti.

Cinque test del generatore controllano l’ordine dei moduli indicato nel manifest, il loro inserimento nell’HTML, la validazione dei percorsi, i duplicati e la gestione dei file mancanti. I test usano una libreria grafica simulata per verificare l’assemblaggio.

Per verificare sui propri dati esegui

```powershell
python build_dashboard.py "data/processed/streaming_history_musicale.csv" --output "reports/da_csv.html"
python build_dashboard.py "data/processed/streaming_history_musicale.sqlite3" --output "reports/da_db.html"
Get-FileHash reports/da_csv.html
Get-FileHash reports/da_db.html
```

Hash uguali significano HTML identici; usare stessa versione di Plotly, stesso fuso e dati corrispondenti. L'uguaglianza può dipendere dall'ordine originario a parità di timestamp. Un CSV risalvato o un database aggiornato separatamente può legittimamente produrre differenze.

## Verifica dell’interfaccia

Sul report rigenerato è stata controllata la visualizzazione delle sei schede. Per un anno intero, la tabella in **Nel tempo** presenta quattro trimestri con i rispettivi giorni inclusi. Le due viste di **Classifiche** conservano la selezione di brani e riproduzioni di almeno 30 secondi. Nel confronto **Artisti** sono stati provati il cambio del periodo condiviso fra schede, il trimestre, il cambio di indicatore, la selezione dei primi tre, la ricerca in tutto lo storico, la selezione vuota e lo scaricamento del CSV. Sono stati controllati anche i grafici di Abitudini e Diversità.

I controlli su aggregazione trimestrale e selezione per artista possono essere ripetuti con `node tests/test_dashboard.cjs` (Node.js serve solo per questo controllo). Le fixture includono il confine marzo/aprile, trimestri senza eventi, intervalli parziali e artisti con ordini diversi a seconda della metrica.

Il test carica i moduli secondo `analytics_assets/js/modules.json`, usando lo stesso ordine del generatore Python. Verifica anche l’unicità dei percorsi e la posizione finale del modulo di avvio.

Lo stesso test verifica che percentili, media e deviazione standard si leggano senza espandere una tabella e che ogni evento entri in una sola fascia e in una sola barra dell’istogramma. Controlla inoltre il passaggio da totale a media giornaliera su mesi parziali con giorni senza eventi.

Il test JavaScript verifica inoltre sei schede principali e sei secondarie nella Panoramica, minuti senza decimali, tabella delle fasce apribile sotto il grafico e varietà annuale a barre. Per le scoperte controlla separatamente numeratori e denominatori per artisti, brani e album, periodi filtrati, prime comparse nello storico, denominatori nulli e cambio tra valori assoluti e percentuali.

Il test JavaScript controlla i submit dei moduli Top N e periodo, la validazione di limiti e date e la correzione di un periodo dopo un errore. Verifica inoltre la formattazione dei tooltip per conteggi interi e medie decimali, comprese le tracce miste delle medie mobili.

La riorganizzazione viene controllata anche attraverso il cambio effettivo fra le due viste di Classifiche e la corrispondenza tra attributi HTML e proprietà dataset. I percorsi predefiniti vengono provati lanciando gli script da una cartella diversa da quella del progetto.

## Verifica del launcher

`tests/test_run_pipeline.py` verifica il riuso dei risultati, l’esecuzione completa, i cambiamenti ai dati e ai sorgenti, la rimozione di JSON, gli aggiornamenti con data invariata, la gestione degli errori, il recupero della preparazione riuscita, i parametri del launcher e l’apertura del browser. Verifica inoltre la protezione degli aggiornamenti simultanei.

I controlli sui moduli includono modifiche con data invariata e cambiamenti dell’ordine nel manifest. Un modulo dichiarato assente produce un errore e il report precedente resta disponibile.

Il test JavaScript controlla l’intervallo delle date in tutte le sei schede, anche sull’intero storico, e la distribuzione dei conteggi per brano. Verifica sia la somma delle frequenze, uguale al numero di brani distinti, sia la somma ponderata dei conteggi, uguale alle riproduzioni del periodo. Include periodi vuoti e riproduzioni inferiori a 30 secondi.

Le nuove verifiche coprono il passaggio da gennaio a dicembre e viceversa, gli estremi parziali, la quota fuori Top 10 e i mesi senza ascolti. Per un brano nuovo controllano la prima comparsa del suo artista anche prima dell’inizio del filtro. Per la scheda artista verificano le ore per anno, l’assenza di ascolti e il conteggio di un altro artista una sola volta nella stessa sessione.
