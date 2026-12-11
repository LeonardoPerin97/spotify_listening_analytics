/* Statistiche descrittive, distribuzione delle durate e copertura. */
function renderOverview(a){
  const d=a.durations.slice().sort((x,y)=>x-y), n=d.length, mean=n?a.total[2]/1000/n:null;
  const sd=n?Math.sqrt(d.reduce((s,x)=>s+(x-mean)**2,0)/n):null;
  const active=a.daily.filter(v=>v[0]>0).length, nd=a.daily.length, minutes=value(a.total,2);
  const primaryStats=[
    ['Minuti ascoltati',fmt(minutes)],
    ['Riproduzioni',fmt(n)],
    ['Riproduzioni ≥ 30 s',fmt(a.total[1]),n?pct(a.total[1]/n)+' delle riproduzioni':'nessuna riproduzione nel periodo'],
    ['Artisti distinti',fmt(a.maps[0].size),'per nome dell’artista dell’album'],
    ['Brani distinti',fmt(a.maps[1].size),'edizioni con URI diversi sono distinte'],
    ['Album distinti',fmt(a.maps[2].size),'artista e titolo']
  ];
  const secondaryStats=[
    ['Giorni attivi',fmt(active),'su '+fmt(nd)+' giorni di calendario'],
    ['Minuti per giorno',f1(minutes/nd),'inclusi giorni senza eventi'],
    ['Ore di ascolto',f1(minutes/60)],
    ['Minuti per giorno attivo',f1(active?minutes/active:null),'solo giorni con ascolti'],
    ['Durata media',duration(mean)],
    ['Durata mediana',duration(quantile(d,.5))]
  ];
  const seconds = new Intl.NumberFormat('it-IT', {minimumFractionDigits:2, maximumFractionDigits:3});
  const stats = [
    ['Minimo', d[0]],
    ['25° percentile', quantile(d, .25)],
    ['Mediana (50° percentile)', quantile(d, .5)],
    ['75° percentile', quantile(d, .75)],
    ['90° percentile', quantile(d, .9)],
    ['95° percentile', quantile(d, .95)],
    ['Massimo', d.at(-1)],
    ['Media', mean],
    ['Deviazione standard (popolazione)', sd]
  ].map(([label, val]) => [label, val == null ? '—' : seconds.format(val)]);
  const limits = [30, 60, 120, 180, 240, 300, Infinity];
  const labels = ['< 30 s', '30–59 s', '1–2 min', '2–3 min', '3–4 min', '4–5 min', '≥ 5 min'];
  const counts = limits.map(() => 0);
  const bins = new Map();
  let band = 0;
  for (const elapsed of d) {
    while (elapsed >= limits[band]) band++;
    counts[band]++;
    const binStart = 15 * Math.floor(elapsed / 15);
    bins.set(binStart, (bins.get(binStart) || 0) + 1);
  }
  const starts = [...bins.keys()];
  const durationTable = table('descrittive_durate', ['Statistica', 'Secondi'], stats);
  const frequencyTable = table('fasce_durata', ['Durata', 'Riproduzioni', 'Quota'],
    labels.map((label, i) => [label, fmt(counts[i]), pct(n ? counts[i] / n : null)]),
    {summary:'Mostra dati'});
  const leaders = ranking(a.maps[0], 0, 2, 5);
  const firstArtistMs = leaders[0]?.[1][2];
  const artistRows = leaders.map(([id, totals]) => {
    const share = totals[2] / a.total[2];
    return `<li><div class="leader-row">
      <span class="leader-name">${esc(DATA.artists[id])}</span>
      <span class="leader-minutes">${f1(value(totals, 2))} min · ${pct(share)}</span>
      </div><div class="leader-track" aria-hidden="true"><i style="width:${100 * totals[2] / firstArtistMs}%"></i></div></li>`;
  }).join('');
  const artistSummary = leaders.length
    ? `<ol class="leaders">${artistRows}</ol><button id="openArtistRanking" class="text-action">Apri classifica</button>`
    : '<p class="empty">Nessun ascolto nel periodo.</p>';
  mount(`
    <div class="overview-primary">${kpis(primaryStats)}</div>
    <div class="overview-secondary">${kpis(secondaryStats)}</div>
    <div class="grid overview-charts">
      ${card('Riproduzioni per durata', plotBox('durationClasses') + frequencyTable, false,
        'Numero di ascolti in ciascuna fascia di durata. La quota è sul totale del periodo.')}
      ${card('Artisti più ascoltati', artistSummary, false,
        'Primi cinque per minuti, con la quota sul tempo totale.')}
      ${card('Distribuzione delle durate', plotBox('hist'), false,
        'Ogni barra conta le riproduzioni in un intervallo di 15 secondi di ascolto effettivo.')}
      ${card('Statistiche della durata', durationTable, false,
        'Il 90° percentile indica entro quanti secondi termina il 90% degli ascolti. La deviazione standard misura quanto le durate si disperdono attorno alla media.')}
    </div>`);
  if (leaders.length) {
    $('openArtistRanking').onclick = () => {
      state.rankingView = 'period';
      state.rankingEntity = 0;
      state.rankingMetric = 2;
      state.rankingSize = 10;
      goToTab(4, true);
    };
  }
  const durationBars = {
    ...bar(labels, counts, 'Riproduzioni'),
    customdata: counts.map(count => [fmt(count), pct(n ? count / n : null)]),
    hovertemplate: '%{x}<br>%{customdata[0]} riproduzioni · %{customdata[1]}<extra></extra>'
  };
  renderPlot('durationClasses', [durationBars], {
    height: 245, margin: {l: 52, r: 12, t: 12, b: 42},
    yaxis: {rangemode:'tozero', nticks:5}, xaxis: {type:'category'},
    bargap: .28
  });
  const histogram = {
    ...bar(starts.map(start => (start + 7.5) / 60), [...bins.values()], 'Riproduzioni'),
    width: .25,
    customdata: starts.map(start => [start, start + 15]),
    hovertemplate: 'Da %{customdata[0]} a meno di %{customdata[1]} s<br>%{y:,d} riproduzioni<extra></extra>'
  };
  renderPlot('hist', [histogram], {
    height: 330, bargap: 0, barcornerradius: 0,
    xaxis: {title: 'Durata ascoltata (minuti)', rangemode:'tozero'},
    yaxis: {title: 'Riproduzioni', rangemode:'tozero'}
  });
}
