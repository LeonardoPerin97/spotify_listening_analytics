function diversityPeriodControls(prefix, entity, grain) {
  return control('Mostra',select(prefix+'Entity',entityOptions,entity)) +
    control('Aggregazione',select(prefix+'Grain',periodOptions,grain));
}
function periodDiversityCharts(a) {
  const {richnessEntity:re,richnessGrain:rg,discoveryEntity:de,discoveryGrain:dg} = state;
  const richness = entityPeriods(a,re,rg), discoveries = entityPeriods(a,de,dg);
  const known = ['Artisti già conosciuti','Brani già conosciuti','Album già conosciuti'];
  const labels = de === 1 ? [known[1],'Brani nuovi di artisti già conosciuti','Brani nuovi di artisti nuovi'] :
    [known[de],de === 0 ? 'Artisti nuovi' : 'Album nuovi'];
  const counts = discoveries.map(p => discoveryBreakdown(p,de));
  const share = state.discoveryScale === 'share';
  const traces = labels.map((label,j) => ({
    ...bar(discoveries.map(p => p.label),discoveries.map((p,i) => share ?
      (p.map.size ? counts[i][j]/p.map.size : null) : counts[i][j]),label,['#a5bac4',colors[0],colors[1]][j]),
    customdata:discoveries.map((p,i) => [fmt(counts[i][j]),fmt(p.map.size),pct(p.map.size ? counts[i][j]/p.map.size : null)]),
    hovertemplate:'%{x}<br>%{fullData.name}<br>%{customdata[0]} su %{customdata[1]} · %{customdata[2]}<extra></extra>'
  }));
  const rControls = diversityPeriodControls('richness',re,rg);
  const dControls = diversityPeriodControls('discovery',de,dg) +
    control('Scala',select('discoveryScale',[['share','Percentuale'],['count','Conteggio']],state.discoveryScale));
  const coverage = (p,grain) => isCompletePeriod(p,grain) ? 'Completo' : 'Parziale';
  const richnessTable = table('varieta_per_periodo',['Periodo','Copertura',entities[re]+' distinti'],
    richness.map(p => [p.label,coverage(p,rg),fmt(p.map.size)]),{summary:'Mostra dati'});
  const discoveryTable = table('scoperte_per_periodo',['Periodo','Copertura','Totale distinto',...labels.flatMap(l => [l,l+' (%)'])],
    discoveries.map((p,i) => [p.label,coverage(p,dg),fmt(p.map.size),...counts[i].flatMap(n => [fmt(n),pct(p.map.size ? n/p.map.size : null)])]),{summary:'Mostra dati'});
  const markup =
    card('Varietà nel tempo','<div class="controls">'+rControls+'</div>'+plotBox('richness')+richnessTable,true,
      'Ogni nome conta una volta in ciascun intervallo, anche se lo ascolti più volte.')+
    card('Scoperte nel tempo','<div class="controls">'+dControls+'</div>'+plotBox('discovery')+discoveryTable,true,
      'Ogni barra distingue '+entities[de].toLowerCase()+' già presenti nello storico da quelli comparsi per la prima volta nei giorni inclusi.'+
      (de===1?' Per ogni brano nuovo conta anche se hai scoperto il suo artista nello stesso intervallo.':''));
  return {markup, draw() {
    bind('richnessEntity','richnessEntity',Number); bind('richnessGrain','richnessGrain');
    bind('discoveryEntity','discoveryEntity',Number); bind('discoveryGrain','discoveryGrain'); bind('discoveryScale','discoveryScale');
    const xaxis = {type:'category',nticks:14};
    renderPlot('richness',[{...bar(richness.map(p => p.label),richness.map(p => p.map.size),entities[re],colors[0]),
      hovertemplate:'%{x}<br>%{y:,.0f} '+entities[re].toLowerCase()+' distinti<extra></extra>'}],
      {xaxis,yaxis:{title:entities[re]+' distinti',rangemode:'tozero',hoverformat:',.0f'}});
    renderPlot('discovery',traces,{barmode:'stack',xaxis,yaxis:share ?
      {title:'Quota sul totale distinto',range:[0,1],tickformat:'.0%'} : {title:'Conteggio distinto',rangemode:'tozero',hoverformat:',.0f'}});
  }};
}

function renderDiversity(a) {
  const m = state.diversityMetric, je = state.jaccardEntity;
  const total = diversity(a.maps, a.total, a.repeat, a.lo, a.hi, m);
  const annual = [...a.annual].map(([year, data]) => {
    const [lo, hi] = boundYear(year, a.lo, a.hi);
    return {y:year, v:data, ...diversity(data.maps, data.total, data.repeat, lo, hi, m),
      full:fullYear(year, a.lo, a.hi)};
  });
  const years = annual.map(item => String(item.y));
  const similarity = annual.map(item => annual.map(other => jaccard(item.v.maps[je], other.v.maps[je])));
  const trackFrequencies = new Map();
  for (const totals of a.maps[1].values()) {
    const plays = totals[0];
    trackFrequencies.set(plays, (trackFrequencies.get(plays) || 0) + 1);
  }
  const trackDistribution = [...trackFrequencies].sort(([first], [second]) => first - second);
  const maxTrackFrequency = trackDistribution.reduce((maximum, [, count]) => Math.max(maximum, count), 0);
  const trackDistributionTable = table('distribuzione_ascolti_brani',
    ['Riproduzioni per brano', 'Numero di brani', 'Quota dei brani'],
    trackDistribution.map(([plays, count]) => [fmt(plays), fmt(count), pct(count / total.tracks)]),
    {summary:'Mostra dati'});
  const discoveryTypes = [
    ['newArtists', 'artists', 'Nuovi artisti'],
    ['newTracks', 'tracks', 'Nuovi brani'],
    ['newAlbums', 'albums', 'Nuovi album']
  ];
  const rows = annual.map((item, index) => [
    item.y, item.full ? 'Completo' : 'Parziale',
    fmt(item.artists), fmt(item.tracks), fmt(item.albums),
    fmt(item.newArtists), fmt(item.newTracks), fmt(item.newAlbums),
    f2(item.shannon), f2(item.effective), f2(item.gini), pct(item.top10),
    fmt(item.repeat), pct(item.repeatShare),
    index ? pct(jaccard(item.v.maps[0], annual[index-1].v.maps[0])) : '—',
    index ? pct(jaccard(item.v.maps[1], annual[index-1].v.maps[1])) : '—',
    ...discoveryTypes.map(([newKey, totalKey]) => pct(item[totalKey] ? item[newKey] / item[totalKey] : null))
  ]);
  const discoveryStats = [
    ['Nuovi artisti', fmt(total.newArtists), 'su '+fmt(total.artists)+' artisti distinti ascoltati nel periodo'],
    ['Nuovi brani', fmt(total.newTracks), 'su '+fmt(total.tracks)+' brani distinti ascoltati nel periodo'],
    ['Nuovi album', fmt(total.newAlbums), 'su '+fmt(total.albums)+' album distinti ascoltati nel periodo'],
    ['Riascolti sul totale delle riproduzioni', pct(total.repeatShare), fmt(total.repeat)+' su '+fmt(a.total[0])+' riproduzioni']
  ];
  const indexStats = [
    ['Shannon', f2(total.shannon), 'Riassume quanti artisti ascolti e quanto dividi gli ascolti tra loro. Valori più alti indicano maggiore varietà.'],
    ['Numero effettivo di artisti', f2(total.effective), 'Se vale 20, la tua varietà equivale a quella di 20 artisti ascoltati tutti nella stessa misura.'],
    ['Gini', f2(total.gini), '0 = tutti gli artisti considerati ricevono la stessa quantità di ascolti. Più si avvicina a 1, più gli ascolti si concentrano su pochi artisti.'],
    ['Quota dei primi 10 artisti', pct(total.top10), 'Percentuale del totale attribuita ai 10 artisti più ascoltati secondo l’indicatore scelto.']
  ];
  const periodCharts = periodDiversityCharts(a);
  const jaccardControl = control('Confronta', select('jaccardEntity', entityOptions, je));
  mount(`
    ${kpis(discoveryStats)}
    <p class="note discovery-note">Nuovi artisti, brani e album compaiono per la prima volta nel periodo selezionato e sono assenti dallo storico precedente disponibile.</p>
    <div class="controls">${control('Indicatore di diversità', select('diversityMetric', metricOptions, m))}</div>
    ${kpis(indexStats)}
    <p class="note diversity-note">Gli indici si basano su ${esc(metrics[m].toLocaleLowerCase('it'))} di ciascun artista. Sono considerati gli artisti con un valore maggiore di zero.</p>
    <div class="grid">
      ${card('Distribuzione degli ascolti per brano', plotBox('trackPlayDistribution')+trackDistributionTable, true,
        'Una barra a 5 mostra quanti brani hai ascoltato esattamente 5 volte nel periodo, considerando tutte le riproduzioni.')}
      ${periodCharts.markup}
      ${card('Varietà degli artisti · Shannon', plotBox('shannon'), false,
        'Vale 0 quando ascolti un solo artista. Valori più alti corrispondono a un ascolto più vario e distribuito fra artisti.')}
      ${card('Concentrazione degli ascolti', plotBox('concentration'), false,
        'Il Gini misura quanto gli ascolti si concentrano su pochi artisti. Con un solo artista vale 0 e va letto insieme al numero di artisti. La quota Top 10 mostra la percentuale degli ascolti attribuita ai primi dieci.')}
      ${card('Quota di riascolti per anno', plotBox('repeat'), false,
        'Ogni ascolto dopo il primo dello stesso brano conta come riascolto, anche se il primo precede il periodo selezionato.')}
      ${card('Somiglianza tra anni · Jaccard', '<div class="controls">'+jaccardControl+'</div>'+plotBox('jaccard')+
        table('jaccard_matrix', ['Anno', ...years], years.map((year, i) => [year, ...similarity[i].map(pct)]),
          {summary:'Matrice di somiglianza'}), true,
        'Percentuale di '+entities[je].toLowerCase()+' in comune sul totale distinto dei due anni. Ogni nome conta una volta.'+
        (years.length===1?' Il filtro include un solo anno. Estendi il periodo per confrontare anni diversi.':''))}
      ${card('Indicatori annuali completi', table('diversita_annuale', [
        'Anno','Copertura','Artisti','Brani','Album','Nuovi artisti','Nuovi brani','Nuovi album',
        'Shannon','Artisti effettivi','Gini','Quota top 10','Eventi ripetuti','Quota ripetuti',
        'Jaccard artisti (anno prec.)','Jaccard brani (anno prec.)',
        'Nuovi artisti / artisti distinti','Nuovi brani / brani distinti','Nuovi album / album distinti'
      ], rows), true, 'Gli anni parziali e i diversi volumi di ascolto possono alterare i confronti di varietà e scoperta.')}
    </div>`);
  bind('diversityMetric', 'diversityMetric', Number);
  bind('jaccardEntity', 'jaccardEntity', Number);
  periodCharts.draw();
  renderPlot('trackPlayDistribution', [{
    ...bar(trackDistribution.map(([plays]) => plays), trackDistribution.map(([, count]) => count), 'Brani', colors[1]),
    width: .8,
    customdata: trackDistribution.map(([plays, count]) => [fmt(plays), fmt(count), pct(count / total.tracks)]),
    hovertemplate: '%{customdata[0]} riproduzioni per brano<br>%{customdata[1]} brani · %{customdata[2]}<extra></extra>'
  }], {
    height: 350,
    xaxis: {title:'Riproduzioni per brano', rangemode:'tozero', tickformat:',.0f', hoverformat:',.0f'},
    yaxis: {title:'Numero di brani', rangemode:'tozero', tickformat:',.0f', hoverformat:',.0f',
      dtick: maxTrackFrequency <= 5 ? 1 : undefined}
  });
  renderPlot('shannon', [{...line(years, annual.map(item => item.shannon), 'Shannon', colors[0]), mode:'lines+markers'}],
    {yaxis:{title:'Indice di Shannon'}});
  renderPlot('concentration', [
    {...line(years, annual.map(item => item.gini), 'Gini', colors[0]), mode:'lines+markers'},
    {...line(years, annual.map(item => item.top10), 'Quota top 10', colors[1]), mode:'lines+markers'}
  ], {yaxis:{range:[0,1.02], tickformat:'.0%'}});
  renderPlot('repeat', [{...line(years, annual.map(item => item.repeatShare), 'Quota ripetizioni', colors[0]), mode:'lines+markers'}],
    {yaxis:{range:[0,1.02], tickformat:'.0%'}});
  renderPlot('jaccard', [{type:'heatmap', x:years, y:years, z:similarity, zmin:0, zmax:1,
    colorscale:[[0,'#f1f9f2'],[1,'#12662f']],
    hovertemplate:'%{y} / %{x}<br>'+entities[je]+' in comune · %{z:.1%}<extra></extra>', colorbar:{tickformat:'.0%'}}],
    {height:360, xaxis:{type:'category'}, yaxis:{type:'category',autorange:'reversed'}});
}
