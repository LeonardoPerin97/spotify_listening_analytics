function renderRankings(a){
  const e=state.rankingEntity,m=state.rankingMetric,n=state.rankingSize,r=ranking(a.maps[e],e,m,n),total=a.total[m];
  const headers=['Pos.','Nome',...(e===1?['URI brano']:[]),...metrics,'Quota indicatore'];
  const rows=r.map(([id,v],i)=>[i+1,getLabel(e,id),...(e===1?[DATA.tracks[id][0]]:[]),...displayVec(v),pct(total?v[m]/total:null)]);
  const chart=r.slice(0,100).reverse();
  mount(rankingSwitch()+`<form id="rankingForm" class="controls">${rankingEntityPicker('rankingEntity')}${control('Indicatore',select('rankingMetric',metricOptions,m))}${control('Top N','<input id="rankingSize" type="number" min="1" max="1000" step="1" required value="'+n+'">')}<button id="applyRankingSize" type="submit" class="primary">Aggiorna Top N</button></form><div class="grid">${card('Top '+fmt(r.length)+' · '+entities[e],'<div class="plot-scroll">'+plotBox('rankingChart')+'</div>',true,'Il grafico mostra fino a 100 posizioni; la tabella le include tutte.')}${card('Dettaglio della classifica',table('classifica',headers,rows,{left:e===1?[1,2]:[1],wrap:[1]}),true,'La quota è la percentuale sul totale del periodo, anche quando si mostrano solo le prime posizioni.')}</div>`);
  bind('rankingMetric','rankingMetric',Number);$('rankingForm').onsubmit = event => {
    event.preventDefault();
    const count = Number($('rankingSize').value);
    if (!Number.isInteger(count) || count < 1 || count > 1000) {
      $('rankingSize').reportValidity();
      return;
    }
    state.rankingSize = count;
    render();
    $('rankingSize').focus({preventScroll:true});
  };
  renderPlot('rankingChart',[{
    type:'bar',
    orientation:'h',
    x:chart.map(x=>value(x[1],m)),
    y:chart.map((_,i)=>i),
    marker:{color:colors[0]},
    customdata:chart.map(x=>getLabel(e,x[0])),
    hovertemplate:'%{customdata}<br>%{x:'+metricHoverFormat(m)+'}<extra></extra>'
  }],{
    height:Math.max(300,chart.length*30+60),
    margin:{
      l:Math.min(440,Math.max(145,...chart.map(x=>getLabel(e,x[0]).length*7.5))),
      r:20,t:10,b:50
    },
    xaxis:{title:metrics[m]},
    yaxis:{
      automargin:true,
      tickfont:{size:window.innerWidth<600?13:14,color:'#151915'},
      tickmode:'array',
      tickvals:chart.map((_,i)=>i),
      ticktext:chart.map(([id])=>{
        const name=getLabel(e,id), limit=window.innerWidth<600?22:75;
        return '<b>'+esc(name.length>limit?name.slice(0,limit)+'…':name)+'</b>';
      })
    }
  });
}

/* Top 10 indipendente per ciascun anno o mese. */
function renderRankingEvolution(a) {
  const {rankingEntity:e, rankingMetric:m, rankingGrain:grain} = state;
  const periodName = grain === 'year' ? 'anno' : 'mese';
  const periods = entityPeriods(a, e, grain);
  const x = periods.map(p => p.label);
  const tops = periods.map(p => ranking(p.map, e, m, 10));
  const positions = tops.map(top => new Map(top.map(([id], i) => [id, i + 1])));
  const chosen = state.rankingSeries === 'recent'
    ? tops.at(-1).map(([id]) => id) : [...new Set(tops.flatMap(top => top.map(([id]) => id)))];
  const chartStyle = (id, i) => ({
    type:'scatter', mode:'lines+markers', name:esc(getLabel(e,id)), x, connectgaps:false,
    line:{color:colors[i % colors.length], width:1.7, dash:['solid','dash','dot','dashdot'][Math.floor(i / colors.length) % 4]},
    marker:{size:6}
  });
  const rankLines = chosen.map((id,i) => ({
    ...chartStyle(id,i), y:positions.map(pos => pos.get(id) ?? null),
    hovertemplate:'%{fullData.name}<br>%{x} · posizione %{y:.0f}<extra></extra>'
  }));
  const volumes = chosen.map((id,i) => ({
    ...chartStyle(id,i), y:periods.map(p => value(p.map.get(id) ?? vec(),m)),
    hovertemplate:'%{fullData.name}<br>%{x} · %{y:'+metricHoverFormat(m)+'}<extra></extra>'
  }));

  // Al massimo undici serie anche su archivi con centinaia di nomi entrati in Top 10.
  const shareBars = Array.from({length:10}, (_, rank) => {
    const entries = tops.map(top => top[rank]);
    return {...bar(x,entries.map((entry,i) => entry ? entry[1][m]/periods[i].total[m] : null),
      'Nº '+(rank+1),colors[rank]),
      customdata:entries.map(entry => entry ? esc(getLabel(e,entry[0])) : ''),
      hovertemplate:'%{x} · %{fullData.name}<br>%{customdata} · %{y:.1%}<extra></extra>'};
  });
  shareBars.push({...bar(x,periods.map((p,i) => p.total[m] ?
    (p.total[m] - tops[i].reduce((sum,[,v]) => sum+v[m],0)) / p.total[m] : null),'Fuori Top 10','#ccd5ce'),
    hovertemplate:'%{x}<br>Fuori Top 10 · %{y:.1%}<extra></extra>'});

  const headers = [grain === 'year' ? 'Anno' : 'Mese','Copertura','Posizione','Nome',...(e===1?['URI brano']:[]),...metrics,'Quota sul totale'];
  const rows = periods.flatMap((p,i) => tops[i].map(([id,v], rank) =>
    [p.label,isCompletePeriod(p,grain)?'Completo':'Parziale',rank+1,getLabel(e,id),...(e===1?[DATA.tracks[id][0]]:[]),...displayVec(v),pct(v[m]/p.total[m])]));
  const controls = rankingEntityPicker('evolutionEntity') +
    control('Indicatore',select('evolutionMetric',metricOptions,m)) +
    control('Aggregazione',select('rankingGrain',periodOptions,grain)) +
    control('Nomi nei grafici a linee',select('evolutionSeries',[['recent','Top 10 dell’ultimo '+periodName],['all','Tutti i nomi entrati in Top 10']],state.rankingSeries));
  mount(rankingSwitch()+'<div class="controls">'+controls+'</div><div class="grid">'+
    card('Posizioni nel tempo',plotBox('bump'),true,'La prima posizione è in alto. Le interruzioni indicano i periodi fuori dalla Top 10.')+
    card('Volume di ascolto',plotBox('topVolume'),true,'Per i nomi scelti sono inclusi anche i periodi fuori dalla Top 10.')+
    card('Percentuale sul totale',plotBox('topShare'),true,'Ogni barra mostra la Top 10 del singolo '+periodName+'. Il colore indica la posizione. Passa su un segmento per leggere nome e quota. Il grigio raccoglie gli ascolti fuori dalla Top 10.')+
    card('Top 10 per ciascun '+periodName,table('top10_per_periodo',headers,rows,{left:[0,1,3],wrap:[3]}),true,'La quota usa il totale dell’indicatore nei giorni selezionati di ciascun '+periodName+'.')+'</div>');
  bind('evolutionMetric','rankingMetric',Number);
  bind('rankingGrain','rankingGrain');
  bind('evolutionSeries','rankingSeries');
  const xaxis = {type:'category',categoryorder:'array',categoryarray:x,nticks:14};
  const legend = {orientation:'h',y:-.22,font:{size:11},maxheight:.25};
  const noLines = chosen.length ? {} : {annotations:[{xref:'paper',yref:'paper',x:.5,y:.5,showarrow:false,
    text:'Nessun nome nella selezione per queste linee.'}]};
  renderPlot('bump',rankLines,{height:470,xaxis,yaxis:{title:'Posizione',range:[10.5,.5],dtick:1},legend,showlegend:true,...noLines});
  renderPlot('topVolume',volumes,{height:420,xaxis,yaxis:{title:metrics[m],hoverformat:metricHoverFormat(m)},legend,showlegend:true,...noLines});
  renderPlot('topShare',shareBars,{height:410,barmode:'stack',xaxis,yaxis:{title:'Quota sul totale',range:[0,1],tickformat:'.0%'},legend});
}
