// La prima comparsa è sempre calcolata prima di applicare i filtri.
function diversitySummary(a, total, whole) {
  const tiles = ['Artists','Tracks','Albums'].map((key,i)=>{
    const n=total[key.toLowerCase()], fresh=total['new'+key];
    return `<div class="card"><h3>${entityIcon(i)}${entities[i]} distinti</h3>
      <div class="heading-row"><b>${fmt(n)}</b>${whole?'':`<span>${pct(fresh/n)} nuovi</span>`}</div>
      ${whole?'':greenBar(fresh/n)+`<div class="heading-row small"><span>${fmt(fresh)} nuovi</span><span>${fmt(n-fresh)} già ascoltati</span></div>`}</div>`;
  }).join('');
  const m=state.diversityMetric;
  const shares=entities.map((label,i)=>{
    const n=ranking(a.maps[i],i,m,10).reduce((sum,[,v])=>sum+v[m],0);
    const q=a.total[m]?n/a.total[m]:null;
    return `<div class="quota-line"><span>${label}</span>${greenBar(q)}<span>${pct(q)}</span></div>`;
  }).join('');
  return `<div class="grid diversity-totals">${tiles}</div><div class="grid discovery-pair">
    <div class="card"><h3>Quota di riascolti</h3>
    <p class="note">Riproduzioni di brani già ascoltati almeno una volta.</p>
    <div class="repeat-stats"><div class="repeat-circle" style="--pct:${total.repeatShare*100}%"><div>${pct(total.repeatShare)}</div></div>
    <div class="repeat-numbers"><span>Riascolti</span><b>${fmt(total.repeat)}</b><span>Primi ascolti</span><b>${fmt(a.total[0]-total.repeat)}</b></div></div>
    <div class="heading-row share-heading"><h3>Quota Top 10</h3>${labelledSelect('diversityMetric','Indicatore della Top 10',metricOptions,m)}</div>
    ${shares}</div><div id="finds" class="card"></div></div>`;
}
function discoveryList(lo,hi,entity,scope) {
  const first=[firstArtist,firstTrack,firstAlbum][entity];
  const end=scope==='history'?lastIndex:hi;
  const field=[4,3,5][entity], counts=new Map();
  const stop=lowerBoundDay(DATA.events,end+1);
  // Un solo passaggio anche per l'ordinamento fino all'ultima data disponibile.
  for(let i=lowerBoundDay(DATA.events,lo);i<stop;i++){
    const row=DATA.events[i], id=row[field];
    if(first[id]>=lo && first[id]<=hi) counts.set(id,(counts.get(id)||0)+1);
  }
  const sorted=[...counts].sort(([x,n],[y,k])=>k-n || getLabel(entity,x).localeCompare(getLabel(entity,y),'it') || x-y);
  return {lo,hi,end,field,first,sorted};
}
function discoveryGrainFor(lo,hi) {
  if (lo === hi) return 'hour';
  if (yearSpan(lo,hi)>1) return 'year';
  return hi-lo<31 || bucket(lo,'month')===bucket(hi,'month') ? 'day':'month';
}
function yearSpan(lo,hi) {
  return calendar[hi].year-calendar[lo].year+1;
}
// Stessa scala tra i primi cinque. Le barre prima della prima osservazione restano vuote.
function discoverySeries(list,entity) {
  const {lo,end,field,sorted}=list, grain=discoveryGrainFor(lo,end);
  const groups = grain==='hour' ? Array.from({length:24},(_,h)=>String(h).padStart(2,'0')+':00') : [...buckets(lo,end,grain).keys()];
  const positions=new Map(groups.map((g,i)=>[g,i]));
  const series=new Map(sorted.slice(0,5).map(([id])=>[id,{values:groups.map(()=>0),albums:new Map()}]));
  const stop=lowerBoundDay(DATA.events,end+1);
  for(let i=lowerBoundDay(DATA.events,lo);i<stop;i++){
    const r=DATA.events[i], item=series.get(r[field]);
    if(!item)continue;
    item.values[grain==='hour'?r[1]:positions.get(bucket(r[0],grain))]++;
    if(entity===0) addMap(item.albums,r[5],r[2]);
  }
  const songs=entity===1 ? trackBreakdown(sorted.slice(0,5),DATA.events,lo,end,0).series : null;
  let max=1;
  for(const [id,item] of series) {
    max=Math.max(max,...item.values);
    item.cover=entity===2?id:entity===1?songs.get(id).album:
      ranking(item.albums,2,0,item.albums.size).find(([album])=>DATA.covers?.[album])?.[0];
  }
  return {groups,grain,series,max};
}
function discoverySpark(item, info) {
  const {groups,grain,max}=info, peak=Math.max(...item.values);
  const step=Math.ceil(groups.length/12);
  return '<div class="find-bars">'+item.values.map((n,j)=>{
    const key=groups[j], label=grain==='day'?String(Number(key.slice(-2))):grain==='month'?months[Number(key.slice(5))-1]:grain==='hour'?key.slice(0,2):groups.length>6?'’'+String(key).slice(-2):key;
    const hint=periodText(key)+' · '+fmt(n)+' riproduzioni';
    return `<span title="${hint}" aria-label="${hint}"><i style="height:${n?Math.max(3,100*n/max):0}%">${j===item.values.indexOf(peak)?`<b>${fmt(n)}</b>`:''}</i><small>${j%step===0?label:''}</small></span>`;
  }).join('')+'</div>';
}
function drawDiscoveries(a) {
  const whole=a.lo===0 && a.hi===lastIndex, years=[...a.annual.keys()];
  const entity=state.findsEntity, scope=state.findsScope;
  const year=years.length===1 ? years[0] : state.findsYear || (whole?years.at(-1):'all');
  const [lo,hi]=year==='all'?[a.lo,a.hi]:boundYear(+year,a.lo,a.hi);
  const list=discoveryList(lo,hi,entity,scope), info=discoverySeries(list,entity);
  const {sorted,first,end}=list;
  const short=sorted.slice(0,5);
  const offset=Math.min(state.findsPage,Math.max(0,short.length-2));
  const title=year==='all'?'Scoperte del periodo':!partial({lo,hi},'year')?'Scoperte del '+year:'Scoperte del periodo';
  const dateLabel=title==='Scoperte del periodo' ? compactPeriodName(lo,hi) : '';
  const row=([id,n],i)=>{
    const item=info.series.get(id);
    const name=entity===0?artistLink(id):esc(entity===1?trackName(id):DATA.albums[id][0]);
    const artist=entity===0?'':(entity===1?DATA.tracks[id][2]:DATA.albums[id][1]);
    const artistId=rankingArtistIds.get(artist);
    const cover=entity===0 && item.cover==null ? `<span class="album-art">${entityIcon(0)}</span>` : albumImage(item.cover);
    return `<div class="find-item"><div class="find-meta">${cover}<div>
      <div class="heading-row"><strong>${offset+i+1}. ${name}</strong><span class="small">${fmt(n)} ${n===1?'riproduzione':'riproduzioni'}</span></div>
      ${artist ? `<div class="album-sub">${artistId==null?esc(artist):artistLink(artistId)}</div>` : ''}
      <div class="small first-listen">${outlineIcon('spark')} Primo ascolto · ${humanDate.format(dateOf(first[id]))}</div>
      </div></div>${discoverySpark(item,info)}</div>`;
  };
  const nav=short.length>2 ? stepButtons('finds','Risultato',offset,short.length-1):'';
  const dates=years.length>1 ? labelledSelect('findsYear','Anno di scoperta',[['all','Intero periodo'],...years.map(y=>[String(y),String(y)])],String(year)):'';
  const scopeText=scope==='history'?'Fino al '+humanDate.format(dateOf(lastIndex)):'Nel periodo di scoperta';
  const labels=[['period','Nel periodo di scoperta'],['history','Fino al '+humanDate.format(dateOf(lastIndex))]];
  const detail=table('scoperte',['Posizione','Nome','Primo ascolto','Riproduzioni · '+scopeText],
    sorted.map(([id,n],i)=>[i+1,getLabel(entity,id),iso(first[id]),n]),
    {summary:'Mostra dati',lo,hi:end,title:entities[entity]+' · Scoperte '+periodName(lo,hi),left:[1],wrap:[1],artists:entity===0?sorted.map(r=>r[0]):null,artistCol:1});
  $('finds').innerHTML=`<div class="heading-row"><h3>${title}</h3>${nav}</div>
    <div class="compact-filters">${rankingEntityPicker('findsEntity','findsEntity','')} ${dates}</div>
    <div class="heading-row find-options"><span class="small">Riproduzioni</span>${labelledSelect('findsScope','Conteggio delle riproduzioni',labels,scope)}</div>
    ${dateLabel?`<div class="small">Primo ascolto · ${dateLabel}</div>`:''}
    <div id="findItems" aria-live="polite">${short.length?short.slice(offset,offset+2).map(row).join(''):'<p class="note">Nessuna nuova scoperta in queste date.</p>'}</div>
    ${detail}`;
  $('finds').querySelectorAll('[data-table]').forEach(fillTable);
  for(const id of ['findsYear','findsScope']) if($(id)) $(id).onchange=e=>{
    state[id]=e.target.value;
    state.findsPage=0;
    drawDiscoveries(a);
    $(id).focus({preventScroll:true});
  };
  if(nav) for(const [id,delta] of [['findsPrev',-1],['findsNext',1]]) $(id).onclick=()=>{
    state.findsPage=offset+delta;
    drawDiscoveries(a);
    ($(id).disabled ? $(delta===1?'findsPrev':'findsNext') : $(id)).focus({preventScroll:true});
  };
}
