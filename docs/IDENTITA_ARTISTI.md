# Come vengono riconosciuti gli artisti

Ogni riproduzione appartiene all’artista dell’album indicato nello storico Spotify. Uno stesso artista può aver cambiato la grafia del proprio nome. Il programma cerca le varianti che differiscono solo per maiuscole e minuscole e verifica se ci sono elementi sufficienti per riunirle.

## Regole di confronto

| Caso | Come viene contato |
| --- | --- |
| Il nome è identico | Una voce, come nelle versioni precedenti |
| Cambiano solo le maiuscole e il profilo Spotify è lo stesso | Una voce con il nome del profilo verificato |
| Cambiano solo le maiuscole ma i profili verificati sono diversi | Voci separate, anche se compare uno stesso URI brano |
| Mancano uno o più ID artista e le grafie condividono almeno un URI brano | Una voce se non esistono ID in conflitto |
| Mancano sia la verifica del profilo sia un URI brano comune | Voci separate |
| Cambiano accenti, spazi, punteggiatura o altre lettere | Voci separate |

Il confronto usa la conversione in minuscolo del nome completo. Per esempio, “Luce” e “LUCE” sono candidati. “Lùce” e “Lu ce” rimangono distinti. I criteri più permissivi per i [titoli dei brani](IDENTITA_BRANI.md) si applicano solo ai titoli.

Un **URI artista** identifica il profilo Spotify. Un **URI brano** identifica una traccia. Se nel tempo lo stesso codice di traccia compare con “Luce” e con “LUCE”, la cronologia fornisce un indizio di continuità. Un titolo uguale, da solo, non basta.

Se più grafie sono collegate da URI condivisi, il programma esamina l’intero gruppo. Quando emergono due ID artista diversi, conserva le corrispondenze confermate e lascia separate le grafie incerte. In assenza di ID sceglie la grafia con più riproduzioni sull’intero storico. A parità usa l’ordine Unicode dei nomi. Il periodo selezionato non cambia questa decisione.

## Dove controllare i risultati

Apri **Panoramica → Come si contano gli ascolti?** per la regola sintetica. In **Artisti → Scheda artista** puoi cercare indifferentemente una delle grafie unite. Se la ricerca trova due profili distinti, seleziona la grafia esatta dai suggerimenti.

Per verificare le singole decisioni apri `reports/identita_artisti.csv` in Excel con codifica UTF-8 e separatore punto e virgola. Il file riporta le grafie da confrontare e quelle presenti nell’archivio dei profili che hanno ascolti nello storico.

- **Nome nello storico** e **Nome in dashboard** mostrano il prima e il dopo.
- **Riproduzioni originali** conta gli eventi della singola grafia.
- **Riproduzioni in scheda** riporta il totale dell’artista sull’intero storico. Si ripete per tutte le grafie della stessa scheda. Per sommare le righe usa la colonna delle riproduzioni originali.
- **URI artista verificato** indica il profilo associato direttamente alla grafia. Resta vuoto se manca una verifica diretta.
- **URI brano condivisi** conta le tracce distinte che compaiono anche con un’altra grafia dello stesso nome.
- **Criterio** indica la prova usata oppure il motivo della separazione. Cerca “Evidenza insufficiente” o “Conflitto tra profili verificati” per individuare i casi da controllare.

Il registro è un risultato della pipeline. Per cambiare una corrispondenza modifica il file dei profili descritto sotto.

## Effetti sulle statistiche

Le riproduzioni delle grafie riunite confluiscono nella stessa scheda, nelle classifiche, nelle serie temporali, nelle prime comparse e nella diversità. Un giorno o una sessione in cui compaiono due grafie dello stesso artista conta una volta per quell’artista. Un artista non può risultare tra i propri compagni di sessione.

Gli album si raggruppano per artista riconosciuto e titolo esatto dell’album. Le copertine già salvate con una grafia precedente restano utilizzabili. Per i brani si applicano le corrispondenze anche ai nomi degli ospiti, poi si controllano titolo, crediti, versione e durate. Gli ospiti non ricevono riproduzioni aggiuntive.

Gli eventi originali, i millisecondi ascoltati, la soglia stretta di 30 secondi e i confini delle sessioni restano invariati. I file sorgente mantengono le grafie originali.

## Come aggiornare i profili locali

Il programma funziona offline. Il file facoltativo `data/processed/profili_artisti.json` conserva le corrispondenze verificate. L’esportazione usata dal progetto contiene gli URI delle tracce, ma non gli ID di tutti gli artisti. I nuovi profili non vengono scaricati automaticamente.

1. Per un nome dubbio, confronta le tracce e gli album del periodo con i profili su Spotify. In una pagina artista il codice è la parte dopo `/artist/` e prima di un eventuale `?`.
2. Registra una voce per profilo, con il nome visualizzato e le varianti verificate. Usa il prefisso `spotify:artist:` seguito dall’ID di 22 caratteri. Il nome visualizzato è già incluso nel confronto.
3. Salva il file in UTF-8 ed esegui `python run_pipeline.py`. Verifica il registro aggiornato. La modifica viene rilevata anche senza `--force`.

Esempio con codici fittizi. “Luce” e “LUCE” rimandano allo stesso profilo, mentre “Onda” e “ONDA” appartengono a due profili differenti.

```json
{
  "spotify:artist:0000000000000000000001": {
    "nome": "luce",
    "varianti": ["Luce", "LUCE"]
  },
  "spotify:artist:0000000000000000000002": {
    "nome": "Onda",
    "varianti": []
  },
  "spotify:artist:0000000000000000000003": {
    "nome": "ONDA",
    "varianti": []
  }
}
```

Per evitare fusioni accidentali il programma rifiuta varianti con differenze ulteriori e una stessa grafia assegnata a due ID. Un file non valido interrompe la generazione e conserva l’ultimo report riuscito. In assenza del file resta attivo il controllo sugli URI brano condivisi.

**Limite.** Due persone che usano esattamente lo stesso nome, incluse le maiuscole, continuano a essere conteggiate insieme. Per distinguerle occorrerebbe associare ciascuna traccia a un profilo specifico. Il file dei profili e i registri sono personali e risiedono nelle cartelle escluse da Git.
