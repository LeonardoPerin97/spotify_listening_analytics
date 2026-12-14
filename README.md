# Spotify Listening Analytics

Esplora la tua cronologia estesa di Spotify in una pagina interattiva che funziona offline. Python prepara l’archivio e genera il file. Per consultarlo basta un browser recente.

## Avvio

Se hai già il file **spotify_dashboard.html**, aprilo direttamente nel browser. Per rigenerarlo, estrai il progetto ed esegui i comandi dalla cartella che contiene `run_pipeline.py`.

1. Installa Python 3.9 o successivo. La versione usata nelle verifiche è Python 3.12. Consigliamo un ambiente virtuale.

   | Sistema | Creazione | Attivazione |
   | --- | --- | --- |
   | Windows PowerShell | `py -m venv .venv` | `.\.venv\Scripts\Activate.ps1` |
   | macOS e Linux | `python3 -m venv .venv` | `source .venv/bin/activate` |

2. Esegui `python -m pip install -r requirements.txt`. L’installazione richiede accesso ai pacchetti Python.
3. Richiedi la **Cronologia di ascolto estesa** (*Extended Streaming History*) dalle [impostazioni della privacy del tuo account Spotify](https://www.spotify.com/it/account/privacy/). Il riepilogo ordinario dell’account ha un formato diverso.

   Quando ricevi l’archivio, estrai i file JSON e copiali in `data/raw/`. Puoi mantenere le sottocartelle. Cerca nomi come `Streaming_History_Audio_0.json` e `Streaming_History_Video_0.json`.

4. Avvia la pipeline.

```sh
python run_pipeline.py
```

Il comando aggiorna solo le fasi necessarie e apre `reports/spotify_dashboard.html`. Puoi eseguire di nuovo lo stesso comando dopo aver sostituito i JSON. Tieni separati gli export completi di date diverse, perché record simili possono essere distinti.

Con lo ZIP originale puoi saltare l’estrazione dei JSON e indicare il percorso a ogni importazione.

```sh
python run_pipeline.py "data/raw/export.zip"
```

Se PowerShell blocca l’attivazione, puoi usare direttamente `.\.venv\Scripts\python.exe` al posto di `python` nei comandi. I percorsi facoltativi relativi partono dalla cartella del terminale. Le cartelle predefinite dipendono dalla posizione degli script.

### Prova senza dati personali

```sh
python tests/make_demo.py
```

Apri `reports/demo.html`. I 361 eventi fittizi includono 324 riproduzioni oltre i 30 secondi (89,8%). La prova usa una cartella temporanea e lascia invariato il report personale.

## Come leggere la dashboard

| Sezione | Cosa puoi fare |
| --- | --- |
| Panoramica | Consulta minuti, riproduzioni e giorni attivi, oltre alle tre schede dedicate ad artisti, brani e album distinti. Sotto le riproduzioni trovi numero e percentuale degli ascolti oltre 30 secondi. Apri un nome per vederne il profilo. |
| Nel tempo | Scegli totale o media giornaliera. Confronta la serie giornaliera con le medie mobili a 7, 30 e 365 giorni sullo stesso grafico e consulta la media giornaliera per mese dell’anno. |
| Abitudini | Esplora la media degli ascolti per giorno e ora, consulta le sequenze di giorni attivi e confronta media, mediana e percentili dei minuti e delle riproduzioni per sessione. |
| Diversità | Esplora scoperte, riascolti, quota Top 10 e somiglianza tra anni. Apri il dettaglio della Top 10 per leggere le quote di ciascuna posizione. |
| Classifiche | La classifica si aggiorna mentre modifichi Top N. Puoi confermare anche con Invio. |
| Artisti | Cerca un artista, evidenzia un nome nel grafico temporale o esplora intensità e costanza settimanale. In Mostra dati trovi anche minuti totali e giorni di ascolto. Il confronto segue i primi tre finché non cambi la selezione a mano. |

Anno e mese si applicano subito. Per le date personalizzate usa **Applica** o Invio. **Annulla** ripristina le date applicate. Entrambi gli estremi sono inclusi. Lo zoom agisce solo sul grafico. La selezione corrente rimane in memoria fino al ricaricamento della pagina.

Le tabelle scorrono fino all’ultima riga senza cambi di pagina. I CSV analitici includono l’intera selezione, con date, fuso e intestazioni. Il PNG include titolo e periodo.

## Aggiornare una versione precedente

Se hai già un progetto, conserva le cartelle dei dati e dei report. Aggiorna i sorgenti, compreso il nuovo modulo **history_schema.py**. Il vecchio **analytics_assets/dashboard.js** è stato suddiviso in file numerati. Il generatore ignora il vecchio file anche se è ancora presente. Prima di fare un commit verifica che i moduli nuovi siano tracciati.

## Comandi facoltativi

| Esigenza | Comando |
| --- | --- |
| Aggiornare senza aprire il browser | `python run_pipeline.py --no-open` |
| Rielaborare anche a parità di input | `python run_pipeline.py --force` |
| Usare UTC per tutte le date | `python run_pipeline.py --timezone UTC` |
| Partire da una cartella esterna | `python run_pipeline.py "percorso/cartella"` |
| Preparare i dati separatamente | `python prepare_history.py "data/raw" --output "data/processed"` |
| Generare dal database specificato | `python build_dashboard.py "data/processed/streaming_history_musicale.sqlite3" --output "reports/da_db.html"` |

Il lanciatore preferisce il CSV al database. Il preparatore diretto ammette `--keep-exact-duplicates`. Per conservare quella scelta usa poi `python build_dashboard.py`. Una nuova preparazione standard rimuoverà di nuovo i duplicati integrali. L’opzione `--output` è disponibile nei due script di fase.

## Risultati e riservatezza

In `data/processed/` trovi `streaming_history_musicale.csv`, `streaming_history_musicale.sqlite3` e `report_verifica.json`. Esamina i conteggi della diagnostica dopo ogni importazione. Se manca lo stato o cambia la sorgente, la pipeline conserva gli elaborati di origine incerta in una sottocartella `precedenti_*` prima di sostituirli. Una generazione fallita lascia disponibile l’ultima versione valida. Il solo HTML può essere riaperto anche senza sorgenti, ma in quel caso il lanciatore non può verificarne l’aggiornamento.

**L’HTML personale contiene la cronologia incorporata.** Conserva localmente HTML, esportazioni, JSON, copie di sicurezza e database. Prima di pubblicare controlla `git status --short` e `git ls-files`. Le esclusioni Git non rimuovono file già versionati. Il pacchetto sorgente comprende soltanto codice, documentazione, test e cartelle vuote per i dati.

## Guide

- [Metodologia e formule](docs/METODOLOGIA.md)
- [Architettura, dati e modifiche al codice](docs/ARCHITETTURA_E_FUNZIONI.md)
- [Interfaccia e accessibilità](docs/INTERFACCIA.md)
- [Test e riproducibilità](docs/VERIFICHE.md)
