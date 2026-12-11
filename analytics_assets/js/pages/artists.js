function artistList(){
  const top=state.artistListScope==='top',leaders=artistLeaders(),pool=top?leaders.ids.slice(0,20):artistAlpha;
  const q=normalizeSearch(state.artistSearchQuery.trim()),matches=pool.filter(i=>!q||normalizeSearch(DATA.artists[i]).includes(q)),ids=matches.slice(0,200);
  $('artistList').innerHTML=ids.map(i=>`<label><input type="checkbox" value="${i}" ${state.selectedArtists.has(i)?'checked':''}><span>${esc(DATA.artists[i])}</span>${top?`<small>${fmt(state.artistMetric===2?leaders.weights[i]/60000:leaders.weights[i])} ${state.artistMetric===2?'min':'ripr.'}</small>`:''}</label>`).join('') || '<p class="empty">Nessun artista trovato.</p>';
  $('listNote').textContent=matches.length>200?'Primi 200 risultati. Scrivi un nome per restringere la ricerca.':top?'Primi 20 per '+metrics[state.artistMetric].toLocaleLowerCase('it')+' nel periodo del confronto.':'Tutti gli artisti dello storico, in ordine alfabetico.';
  $('defaultArtists').disabled=!leaders.ids.length;
  $('artistList').onchange=e=>{
    if(e.target.type!=='checkbox')return;
    const id=Number(e.target.value);
    if(e.target.checked&&state.selectedArtists.size>=30){e.target.checked=false;$('artistError').textContent='Puoi confrontare fino a 30 artisti.';return;}
    if(e.target.checked)state.selectedArtists.add(id);else state.selectedArtists.delete(id);
    artistSelectionChanged(false);
  };
}
function artistChips(){
  $('artistCount').textContent='Selezionati · '+state.selectedArtists.size;
  $('artistChips').innerHTML=[...state.selectedArtists].map(i=>`<button data-artist="${i}" aria-label="Rimuovi ${esc(DATA.artists[i])}">${esc(DATA.artists[i])} ×</button>`).join('');
  $('artistChips').onclick=e=>{const b=e.target.closest('[data-artist]');if(b){state.selectedArtists.delete(Number(b.dataset.artist));artistSelectionChanged();}};
  $('clearArtists').disabled=!state.selectedArtists.size;
}
function artistSelectionChanged(rebuild=true){if(rebuild)artistList();artistChips();$('artistError').textContent='';renderArtistResults();}

function renderArtistPatterns(a) {
  const {artists,monthCount} = artistPatterns(a);
  if (!artists.length) {
    mount(artistViewSwitch()+'<p class="empty">Nessun artista ascoltato nel periodo selezionato.</p>');
    return;
  }
  const {patternLimit:limit, intensityThreshold, consistencyThreshold} = state;
  const fraction = consistencyThreshold / 100;
  const shown = limit ? artists.slice(0,limit) : artists;
  const groups = listeningGroups.map(() => []);
  const rows = shown.map(artist => {
    const group = listeningGroup(artist,intensityThreshold,fraction);
    groups[group].push(artist);
    return [DATA.artists[artist.id],listeningGroups[group].name,f2(artist.intensity),pct(artist.consistency),
      fmt(artist.days),fmt(artist.returnMonths),fmt(monthCount),fmt(artist.minutes)];
  });
  const controls = control('Artisti mostrati',select('patternLimit',[[50,'Primi 50 per tempo'],[100,'Primi 100 per tempo'],[0,'Tutti gli artisti']],limit))+
    control('Intensità alta da',select('intensityThreshold',[5,10,15,20,30,45,60].map(n => [n,n+' min/giorno']),intensityThreshold))+
    control('Costanza alta da',select('consistencyThreshold',[10,25,50,75,100].map(n => [n,n+'% dei mesi']),consistencyThreshold));
  const musicMonths = monthCount === 1 ? '1 mese' : fmt(monthCount)+' mesi';
  const axisNotes = '<div class="pattern-definitions"><p><b>Intensità</b> Minuti dell’artista divisi per i giorni in cui lo hai ascoltato.</p>'+
    '<p><b>Costanza</b> Mesi con ascolti dell’artista in almeno due giorni distinti, su '+musicMonths+' con musica nel periodo.</p></div>';
  const dataTable = table('intensita_costanza_artisti',
    ['Artista','Gruppo','Minuti per giorno di ascolto','Costanza','Giorni di ascolto','Mesi con almeno 2 giorni','Mesi con musica','Minuti totali'],rows,
    {left:[0,1],wrap:[0],summary:'Mostra dati'});
  mount(artistViewSwitch()+'<section class="card pattern-card"><h3>Intensità e costanza degli artisti</h3>'+axisNotes+
    '<div class="controls">'+controls+'</div>'+plotBox('artistPatterns')+
    '<p class="small pattern-caption">'+fmt(shown.length)+(shown.length===1?' artista su ':' artisti su ')+fmt(artists.length)+
    ' nel periodo. Seleziona un punto per aprire la scheda artista.</p>'+dataTable+'</section>');
  bind('patternLimit','patternLimit',Number);
  bind('intensityThreshold','intensityThreshold',Number);
  bind('consistencyThreshold','consistencyThreshold',Number);
  const xMax = Math.max(intensityThreshold*1.14,shown.reduce((max,p) => Math.max(max,p.intensity),0)*1.12);
  const traces = groups.map((group,i) => {
    const style = listeningGroups[i];
    return {type:'scatter',mode:'markers+text',name:style.name,
      x:group.map(p => p.intensity),y:group.map(p => p.consistency),
      text:group.map((p,j) => j===0 && window.innerWidth>=760 ? esc(DATA.artists[p.id]) : ''),
      textposition:'top center',textfont:{size:11,color:style.color},
      customdata:group.map(p => [p.id,esc(DATA.artists[p.id]),f2(p.intensity),pct(p.consistency),fmt(p.days)+(p.days===1?' giorno':' giorni'),fmt(p.returnMonths)+(p.returnMonths===1?' mese':' mesi'),fmt(monthCount)]),
      marker:{color:style.color,size:shown.length>150?7:10,opacity:shown.length>150?.7:.92,line:{color:'#fff',width:1}},
      hovertemplate:'<b>%{customdata[1]}</b><br>%{customdata[2]} min per giorno di ascolto · %{customdata[4]}'+
        '<br>%{customdata[3]} di costanza · %{customdata[5]} su %{customdata[6]}<br>'+style.name+'<extra></extra>'};
  });
  const shapes = listeningGroups.map((g,i) => ({
    type:'rect',layer:'below',line:{width:0},fillcolor:g.fill,
    x0:i%2 ? intensityThreshold : -xMax*.025, x1:i%2 ? xMax : intensityThreshold,
    y0:i>=2 ? fraction : -.035, y1:i>=2 ? 1.06 : fraction
  }));
  const rule = {type:'line',layer:'below',line:{color:'#97a49b',width:1.2,dash:'dot'}};
  shapes.push({...rule,x0:intensityThreshold,x1:intensityThreshold,y0:0,y1:1,yref:'paper'},
    {...rule,x0:0,x1:1,xref:'paper',y0:fraction,y1:fraction});
  renderPlot('artistPatterns',traces,{
    height:window.innerWidth<600?460:495,margin:{l:65,r:24,t:18,b:56},shapes,
    xaxis:{title:'Intensità · minuti per giorno di ascolto',range:[-xMax*.025,xMax],nticks:8},
    yaxis:{title:'Costanza · quota dei mesi',range:[-.035,1.06],tickvals:[0,.25,.5,.75,1],tickformat:'.0%'},
    legend:{orientation:'h',x:0,y:-.19,font:{size:11}},showlegend:true
  });
  $('artistPatterns').on('plotly_click',event => {
    const id = event.points[0]?.customdata?.[0];
    if (!Number.isInteger(id)) return;
    state.profileArtist = id;
    state.artistView = 'profile';
    render();
    $('profileQuery').focus({preventScroll:true});
  });
}

function profileDistribution(map, entity, metric, total) {
  const items = ranking(map,entity,metric,map.size);
  const noun = entity===1 ? 'brani' : 'album';
  const displayName = id => entity===1 ? (labelCounts.get(trackLabels[id])>1 ? getLabel(1,id) : DATA.tracks[id][1]) : DATA.albums[id][0];
  const rows = items.map(([id,v]) => [displayName(id),...(entity===1?[DATA.tracks[id][0]]:[]),...displayVec(v),pct(v[metric]/total[metric])]);
  const top = items.slice(0,5).map(([id,v]) => [displayName(id),v[metric]]);
  if (items.length>5) top.push(['Altri '+noun,total[metric]-top.reduce((sum,[,n]) => sum+n,0)]);
  const bars = top.map(([name,n]) => `<li><div class="leader-row"><span class="leader-name">${esc(name)}</span><b class="leader-minutes">${pct(n/total[metric])}</b></div><div class="leader-track" aria-hidden="true"><i style="width:${100*n/total[metric]}%"></i></div></li>`).join('');
  return card(entity===1?'Canzoni più ascoltate':'Ascolti per album',
    (bars ? '<ul class="leaders shares">'+bars+'</ul>' : '<p class="empty">Nessun ascolto per questo indicatore.</p>')+
    table('artista_'+noun,[entity===1?'Brano':'Album',...(entity===1?['URI brano']:[]),...metrics,'Quota'],rows,{wrap:[0],summary:'Mostra tutti i dati'}));
}
function setupProfileSearch(id) {
  const input = $('profileQuery'), list = $('profileSuggestions'), feedback = $('profileError');
  function suggest() {
    const query = normalizeSearch(input.value.trim());
    const matches = query ? artistAlpha.filter(i => normalizeSearch(DATA.artists[i]).includes(query)) : allArtistOrder;
    list.innerHTML = matches.slice(0,60).map(i => '<option value="'+esc(DATA.artists[i])+'"></option>').join('');
    feedback.textContent = '';
  }
  input.oninput = suggest;
  input.onfocus = () => { input.select(); suggest(); };
  $('profileForm').onsubmit = event => {
    event.preventDefault();
    const text = input.value.trim(), query = normalizeSearch(text);
    const exact = DATA.artists.indexOf(text);
    const sameName = exact >= 0 ? [exact] : artistAlpha.filter(i => normalizeSearch(DATA.artists[i]) === query);
    const matches = sameName.length ? sameName : artistAlpha.filter(i => normalizeSearch(DATA.artists[i]).includes(query));
    if (!text || matches.length!==1) {
      feedback.textContent = matches.length ? 'Scegli un nome completo dai suggerimenti.' : 'Nessun artista con questo nome nello storico.';
      return;
    }
    if (matches[0]!==id) { state.profileArtist = matches[0]; render(); $('profileQuery').focus({preventScroll:true}); }
    else { input.value = DATA.artists[id]; feedback.textContent = ''; }
  };
}
function renderArtistProfile() {
  const a = analyse(state.lo,state.hi), id = state.profileArtist, name = DATA.artists[id];
  const p = profileStats(a,id);
  const entireHistory = a.lo === 0 && a.hi === lastIndex;
  const full = entireHistory ? p : profileStats({lo:0,hi:lastIndex},id);
  const selectedMonths = (calendar[a.hi].year-calendar[a.lo].year)*12 + calendar[a.hi].month-calendar[a.lo].month+1;
  const rank = allArtistOrder.indexOf(id)+1, rankNow = ranking(a.maps[0],0,2,a.maps[0].size).findIndex(([other]) => other===id)+1;
  const hours = ms => f1(ms/3600000)+' h';
  const mainStats = [
    ['Tempo di ascolto',hours(p.total[2])],['Riproduzioni',fmt(p.total[0])],['Giorni distinti',fmt(p.days.size)],
    ['Canzoni uniche',fmt(p.tracks.size)],['Album unici',fmt(p.albums.size)],['Mesi attivi',fmt(p.months.size)+' / '+fmt(selectedMonths),'mesi con ascolti sul periodo selezionato']
  ];
  const dateStats = (stats, position, entireHistory) => [
    [entireHistory ? 'Prima apparizione' : 'Primo ascolto',stats.firstDay == null ? '—' : longDate.format(dateOf(stats.firstDay))],
    ['Ultimo ascolto',stats.lastDay == null ? '—' : longDate.format(dateOf(stats.lastDay))],
    ['Mese di massimo ascolto',stats.peak ? longMonth.format(new Date(stats.peak[0]+'-01T00:00:00Z')) : '—',stats.peak ? hours(stats.peak[1]) : 'nessun ascolto'],
    [entireHistory ? 'Posizione assoluta' : 'Posizione nel periodo',position ? '#'+fmt(position) : '—','per tempo di ascolto']
  ];
  const grain = state.profileAggregation;
  const periods = buckets(a.lo,a.hi,grain);
  const history = artistRows[id], end = lowerBoundDay(history,a.hi+1);
  for (let i=lowerBoundDay(history,a.lo);i<end;i++) {
    const row=history[i];
    add(periods.get(bucket(row[0],grain)).v,row[2]);
  }
  const labels = [...periods.keys()];
  const listeningHours = [...periods.values()].map(period=>period.v[2]/3600000);
  const aggregationOptions = grainOptions.filter(([key])=>key!=='quarter');
  const periodLabel = aggregationOptions.find(([key])=>key===grain)[1];
  const listeningTable = table('ore_artista',[periodLabel,'Ore','Minuti'],
    labels.map((label,i)=>[label,f2(listeningHours[i]),fmt(listeningHours[i]*60)]),{summary:'Mostra dati'});
  const listeningControls = '<div class="controls">'+control('Aggregazione',select('profileAggregation',aggregationOptions,grain))+'</div>';
  const peerRows = p.peers.map(([other,n]) => [DATA.artists[other],fmt(n),pct(n/p.sessions.size)]);
  const peerList = peerRows.slice(0,5).map(([other,n,share]) =>
    '<li><div class="leader-row"><span class="leader-name">'+esc(other)+'</span><span class="leader-minutes">'+n+' · '+share+'</span></div></li>').join('');
  const peerContent = (peerList ? '<ol class="leaders">'+peerList+'</ol>' : '<p class="empty">Nessun altro artista nelle sessioni selezionate.</p>')+
    table('artisti_stesse_sessioni',['Artista','Sessioni in comune','Quota delle sessioni'],peerRows,{summary:'Mostra tutti i dati'});
  const metric = state.profileMetric;
  mount(artistViewSwitch()+
    '<form id="profileForm" class="controls"><label>Cerca nello storico<input id="profileQuery" type="search" list="profileSuggestions" autocomplete="off" value="'+esc(name)+'" required></label><datalist id="profileSuggestions"></datalist><button type="submit" class="primary">Apri scheda</button><span id="profileError" class="error" role="status"></span></form>'+
    '<h3 class="profile-heading">'+esc(name)+'</h3><div class="profile-metrics">'+kpis(mainStats)+'</div>'+
    (entireHistory ? '' : '<section class="profile-dates" aria-labelledby="profilePeriodTitle"><h3 id="profilePeriodTitle">Periodo selezionato</h3>'+kpis(dateStats(p,rankNow,false))+'</section>')+
    '<section class="profile-dates" aria-labelledby="profileHistoryTitle"><h3 id="profileHistoryTitle">Intero storico</h3>'+kpis(dateStats(full,rank,true))+'</section>'+
    '<div class="grid">'+card('Tempo di ascolto',listeningControls+plotBox('profileTime')+listeningTable,false,'Ore nel periodo selezionato. Gli intervalli ai margini possono essere parziali.')+
    card('Artisti nelle stesse sessioni',peerContent,false,'Sessioni in comune su '+fmt(p.sessions.size)+' con '+name+' nel periodo. Una pausa stimata superiore a 30 minuti apre una nuova sessione.')+'</div>'+
    '<div class="controls profile-distribution">'+control('Distribuzione per',select('profileMetric',metricOptions,metric))+'</div>'+
    '<div class="grid">'+profileDistribution(p.tracks,1,metric,p.total)+profileDistribution(p.albums,2,metric,p.total)+'</div>');
  if (!p.total[0]) $('status').textContent = 'Nessuna riproduzione di '+name+' nel periodo selezionato.';
  setupProfileSearch(id);
  bind('profileMetric','profileMetric',Number);
  bind('profileAggregation','profileAggregation');
  renderPlot('profileTime',[{...bar(labels,listeningHours,'Ore',colors[0]),hovertemplate:'%{x}<br>%{y:,.2f} h<extra></extra>'}],
    {height:labels.length>25?320:270,xaxis:{type:'category',nticks:14,rangeslider:{visible:labels.length>25}},yaxis:{title:'Ore',rangemode:'tozero'}});
}

function renderArtists(){
  mount(artistViewSwitch()+`<div class="card selector"><div class="controls">
    ${control('Indicatore',select('artistMetric',metricOptions,state.artistMetric))}${control('Aggregazione',select('artistAggregation',grainOptions,state.artistAggregation))}</div>
    <div class="artistbox"><div><div class="switch" role="group" aria-label="Elenco artisti"><button data-scope="top">Più ascoltati nel periodo</button><button data-scope="all">Tutti</button></div>
    <input id="artistSearch" type="search" aria-label="Cerca artista" placeholder="Cerca un artista…" value="${esc(state.artistSearchQuery)}"><div class="artistlist" id="artistList"></div><p id="listNote" class="small"></p></div>
    <div class="selected"><strong id="artistCount"></strong><div id="artistChips" class="chips"></div><div class="controls"><button id="defaultArtists">Seleziona i primi 3</button><button id="clearArtists">Svuota</button></div></div></div><div id="artistError" class="error" role="alert"></div></div><div id="artistResults"></div>`);
  const syncScope=()=>document.querySelectorAll('[data-scope]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.scope===state.artistListScope)));
  document.querySelectorAll('[data-scope]').forEach(b=>b.onclick=()=>{state.artistListScope=b.dataset.scope;syncScope();artistList();});
  syncScope();artistList();artistChips();
  $('artistSearch').oninput=e=>{state.artistSearchQuery=e.target.value;artistList();};
  $('clearArtists').onclick=()=>{state.selectedArtists.clear();artistSelectionChanged();};
  $('defaultArtists').onclick=()=>{state.selectedArtists=new Set(artistLeaders().ids.slice(0,3));artistSelectionChanged();};
  $('artistMetric').onchange=e=>{state.artistMetric=Number(e.target.value);artistSelectionChanged();};
  $('artistAggregation').onchange=e=>{state.artistAggregation=e.target.value;renderArtistResults();};
  renderArtistResults();
}
function renderArtistResults(){
  const {lo,hi,artistMetric:m,artistAggregation:grain}=state;
  for(const node of $('artistResults').querySelectorAll('.js-plotly-plot'))Plotly.purge(node);
  const selected=[...state.selectedArtists];if(!selected.length){$('artistResults').innerHTML='<p class="empty">Scegli un artista per vedere il suo andamento.</p>';return;}
  const keys=[...buckets(lo,hi,grain).keys()], totals=[], csvRows=[['Artista','Periodo',...metrics]];
  const traces=selected.map((id,j)=>{
    const group=buckets(lo,hi,grain),total=vec(),rows=artistRows[id],start=lowerBoundDay(rows,lo),end=lowerBoundDay(rows,hi+1);
    for(let i=start;i<end;i++){let r=rows[i];add(group.get(bucket(r[0],grain)).v,r[2]);add(total,r[2]);}
    totals.push([DATA.artists[id],...displayVec(total)]);
    for(const [k,v] of group)csvRows.push([DATA.artists[id],k,...displayVec(v.v)]);
    return {...line(keys,[...group.values()].map(v=>value(v.v,m)),esc(DATA.artists[id]),colors[j%colors.length]),mode:keys.length<60?'lines+markers':'lines',line:{color:colors[j%colors.length],width:2,dash:['solid','dash','dot'][Math.floor(j/colors.length)%3]}};
  });
  $('artistResults').innerHTML=`<div class="grid" style="margin-top:16px">${card('Andamento degli artisti · '+periodName(lo,hi),'<div class="tabletools"><button id="artistExport">Scarica serie completa CSV</button></div>'+plotBox('artistTrend'),true,grain==='quarter'?'Totali per trimestre di calendario, compresi quelli senza ascolti. I trimestri ai margini possono essere parziali.':'Totali per artista e intervallo, compresi i periodi senza ascolti.')}${card('Riepilogo del periodo',table('artisti_selezionati',['Artista',...metrics],totals,{left:[0]}),true)}</div>`;
  $('artistExport').onclick=()=>downloadCsv('serie_artisti',csvRows);
  renderPlot('artistTrend', traces, {
    height: 460,
    hovermode: 'x unified',
    showlegend: true,
    legend: {
      orientation: 'h',
      x: 0, xanchor: 'left',
      y: 1.02, yanchor: 'bottom',
      itemclick: 'toggle',
      itemdoubleclick: 'toggleothers'
    },
    yaxis: {title: metrics[m], hoverformat: metricHoverFormat(m)},
    xaxis: {type: 'category', nticks: 14, rangeslider: {visible: keys.length > 25}}
  });
}
