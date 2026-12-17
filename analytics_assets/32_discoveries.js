// La prima comparsa è sempre calcolata prima di applicare i filtri.
function diversitySummary(total, whole) {
  const tiles = ['Artists','Tracks','Albums'].map((key,i)=>{
    const n=total[key.toLowerCase()], fresh=total['new'+key];
    return `<div class="card"><h3>${entityIcon(i)}${entities[i]} distinti</h3>
      <div class="heading-row"><b>${fmt(n)}</b>${whole?'':`<span>${pct(fresh/n)} nuovi</span>`}</div>
      ${whole?'':greenBar(fresh/n)+`<div class="heading-row small"><span>${fmt(fresh)} nuovi</span><span>${fmt(n-fresh)} già ascoltati</span></div>`}</div>`;
  }).join('');
  const m=state.diversityMetric;
  return `<div class="grid diversity-totals">${tiles}</div><div class="grid discovery-pair">
    <div class="card"><div id="repeatSummary" aria-live="polite"></div>
    <div class="heading-row share-heading"><h3 id="topTenTitle">Quota Top 10</h3>${labelledSelect('diversityMetric','Indicatore della Top 10',metricOptions,m)}</div>
    <div id="topTenShares" aria-live="polite"></div></div><div id="finds" class="card"></div></div>`;
}
function discoveryList(lo,hi,entity,scope,metric=0) {
  const first=[firstArtist,firstTrack,firstAlbum][entity];
  const end=scope==='history'?lastIndex:hi;
  const field=[4,3,5][entity], counts=new Map();
  const stop=lowerBoundDay(DATA.events,end+1);
  // Un solo passaggio anche per l'ordinamento fino all'ultima data disponibile.
  for(let i=lowerBoundDay(DATA.events,lo);i<stop;i++){
    const row=DATA.events[i], id=row[field];
    if (first[id] < lo || first[id] > hi) continue;
    const amount = eventAmount(row[2], metric);
    if (amount) counts.set(id, (counts.get(id) || 0) + amount);
  }
  const sorted=[...counts].sort(([x,n],[y,k])=>k-n || getLabel(entity,x).localeCompare(getLabel(entity,y),'it') || x-y);
  return {lo,hi,end,field,first,sorted,metric};
}
function discoveryAmount(n, metric) {
  if (metric === 2) return (n > 0 && n < 3000 ? '< 0,1' : f1(n / 60000)) + ' min';
  const unit = n === 1 ? 'riproduzione' : 'riproduzioni';
  return fmt(n) + ' ' + unit + (metric === 1 ? ' > 30 s' : '');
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
  const {lo,end,field,sorted,metric}=list, grain=discoveryGrainFor(lo,end);
  const groups = grain==='hour' ? Array.from({length:24},(_,h)=>String(h).padStart(2,'0')+':00') : [...buckets(lo,end,grain).keys()];
  const positions=new Map(groups.map((g,i)=>[g,i]));
  const series=new Map(sorted.slice(0,5).map(([id])=>[id,{values:groups.map(()=>0),albums:new Map()}]));
  const stop=lowerBoundDay(DATA.events,end+1);
  for(let i=lowerBoundDay(DATA.events,lo);i<stop;i++){
    const r=DATA.events[i], item=series.get(r[field]);
    if(!item)continue;
    item.values[grain==='hour'?r[1]:positions.get(bucket(r[0],grain))] += eventAmount(r[2], metric);
    if(entity===0) addMap(item.albums,r[5],r[2]);
  }
  const songs=entity===1 ? trackBreakdown(sorted.slice(0,5),DATA.events,lo,end,0).series : null;
  let max=1;
  for(const [id,item] of series) {
    max=Math.max(max,...item.values);
    item.cover=entity===2?id:entity===1?trackCover(id, songs.get(id).album):
      ranking(item.albums,2,0,item.albums.size).find(([album])=>DATA.covers?.[album])?.[0];
  }
  return {groups,grain,series,max,metric};
}
function discoverySpark(item, info) {
  const {groups,grain,max}=info;
  const step=Math.ceil(groups.length/12);
  return '<div class="find-bars">'+item.values.map((n,j)=>{
    const key=groups[j], label=grain==='day'?String(Number(key.slice(-2))):grain==='month'?months[Number(key.slice(5))-1]:grain==='hour'?key.slice(0,2):groups.length>6?'’'+String(key).slice(-2):key;
    const hint=esc(periodText(key)+' · '+discoveryAmount(n, info.metric));
    return `<span title="${hint}" aria-label="${hint}"><i style="height:${n?Math.max(3,100*n/max):0}%"></i><small>${j%step===0?label:''}</small></span>`;
  }).join('')+'</div>';
}
// Scoperte, riascolti e Top 10 condividono un filtro. Le mappe annuali
// rispettano già le date del filtro principale e la prima comparsa nello storico.
function discoveryWindow(a, choice) {
  const years = [...a.annual.keys()];
  const whole = a.lo === 0 && a.hi === lastIndex;
  const year = years.length === 1 ? years[0]
    : choice === 'all' ? 'all'
    : years.includes(Number(choice)) ? Number(choice)
    : whole ? years.at(-1) : 'all';
  const all = year === 'all';
  const [lo, hi] = all ? [a.lo, a.hi] : boundYear(year, a.lo, a.hi);
  const { total, repeat, maps } = all ? a : a.annual.get(year);
  const pos = years.indexOf(year);
  return {
    year, years, lo, hi, repeat, maps, total, plays: total[0],
    label: all ? years[0] + '–' + years.at(-1) : year,
    share: total[0] ? repeat / total[0] : null,
    previous: all ? years.at(-1) : years[pos - 1],
    next: all ? years[0] : years[pos + 1],
  };
}

function topTenShares({maps, total}, metric) {
  return maps.map((map, i) => {
    if (!total[metric]) return null;
    const top = ranking(map, i, metric, 10);
    return top.reduce((sum, [, v]) => sum + v[metric], 0) / total[metric];
  });
}

function repeatSummary({ year, label, lo, hi, plays, repeat, share }) {
  const dates = year !== 'all' && partial({lo, hi}, 'year') ? compactPeriodName(lo, hi) + ' · ' : '';
  return `<h3>Quota di riascolti · ${label}</h3>
    <p class="note">${dates}Riproduzioni di brani già ascoltati almeno una volta.</p>
    ${plays ? `<div class="repeat-stats">
      <div class="repeat-circle" style="--pct:${share*100}%"><div>${pct(share)}</div></div>
      <div class="repeat-numbers"><span>Riascolti</span><b>${fmt(repeat)}</b>
        <span>Primi ascolti</span><b>${fmt(plays-repeat)}</b></div></div>`
    : '<p class="note">Nessuna riproduzione in queste date.</p>'}`;
}

function drawDiscoveries(a) {
  const interval = discoveryWindow(a, state.findsYear);
  const {year, years, lo, hi, previous, next} = interval;
  $('repeatSummary').innerHTML = repeatSummary(interval);
  $('topTenTitle').textContent = 'Quota Top 10 · ' + interval.label;
  $('topTenShares').innerHTML = topTenShares(interval, state.diversityMetric).map((q, i) =>
    `<div class="quota-line"><span>${entities[i]}</span>${greenBar(q)}<span>${pct(q)}</span></div>`
  ).join('');
  const entity=state.findsEntity, scope=state.findsScope, metric=state.findsMetric;
  const list=discoveryList(lo,hi,entity,scope,metric), info=discoverySeries(list,entity);
  const {sorted,first,end}=list;
  const short=sorted.slice(0,5);
  const title=year==='all'?'Scoperte del periodo':'Scoperte del '+year;
  const dateLabel=year==='all' || partial({lo,hi},'year') ? compactPeriodName(lo,hi) : '';
  const row=([id,n],i)=>{
    const item=info.series.get(id);
    const name=entity===0?artistLink(id):esc(entity===1?trackName(id):DATA.albums[id][0]);
    const artist=entity===0?'':(entity===1?DATA.tracks[id][2]:DATA.albums[id][1]);
    const artistId=rankingArtistIds.get(artist);
    const cover=entity===0 && item.cover==null ? `<span class="album-art">${entityIcon(0)}</span>` : albumImage(item.cover, entity === 1 ? id : undefined);
    return `<div class="find-item"><div class="find-meta">${cover}<div>
      <div class="heading-row"><strong>${i+1}. ${name}</strong><span class="small">${esc(discoveryAmount(n, metric))}</span></div>
      ${artist ? `<div class="album-sub">${artistId==null?esc(artist):artistLink(artistId)}</div>` : ''}
      <div class="small first-listen">${outlineIcon('spark')} Primo ascolto · ${humanDate.format(dateOf(first[id]))}</div>
      </div></div>${discoverySpark(item,info)}</div>`;
  };
  const arrow = (id, label, y, icon) =>
    `<button type="button" id="${id}" aria-label="${label}${y ? ' · '+y : ''}" ${y ? '' : 'disabled'}>${icon}</button>`;
  const nav = years.length > 1 ? `<div class="step-buttons">
    ${arrow('findsPrev','Anno precedente',previous,'‹')}
    ${arrow('findsNext','Anno successivo',next,'›')}</div>` : '';
  const dates=years.length>1 ? labelledSelect('findsYear','Anno di scoperta',[['all','Intero periodo'],...years.map(y=>[String(y),String(y)])],String(year)):'';
  const scopeText=scope==='history'?'Fino al '+humanDate.format(dateOf(lastIndex)):'Nel periodo di scoperta';
  const labels=[['period','Nel periodo di scoperta'],['history','Fino al '+humanDate.format(dateOf(lastIndex))]];
  const detail=table('scoperte',['Posizione','Nome','Primo ascolto',metrics[metric]+' · '+scopeText],
    sorted.map(([id,n],i)=>[i+1,getLabel(entity,id),iso(first[id]),metric===2?f2(n/60000):n]),
    {summary:'Mostra dati',lo,hi:end,title:entities[entity]+' · Scoperte '+periodName(lo,hi),left:[1],wrap:[1],artists:entity===0?sorted.map(r=>r[0]):null,artistCol:1});
  const empty = metric === 1 ? 'Nessuna scoperta con riproduzioni oltre 30 secondi.' : 'Nessuna nuova scoperta in queste date.';
  const toggle = short.length > 2 ? `<button id="findsToggle" type="button" aria-controls="findItems"
    aria-expanded="${state.findsExpanded}"></button>` : '';
  $('finds').innerHTML=`<div class="heading-row"><h3>${title}</h3>${nav}</div>
    <div class="compact-filters">${rankingEntityPicker('findsEntity','findsEntity','')} ${dates}</div>
    <div class="heading-row find-options">${labelledSelect('findsMetric','Indicatore delle scoperte',metricOptions,metric)}
      ${labelledSelect('findsScope','Periodo di conteggio delle scoperte',labels,scope)}</div>
    ${dateLabel?`<div class="small">Primo ascolto · ${dateLabel}</div>`:''}
    <div id="findItems" aria-live="polite">${short.length?short.map(row).join(''):'<p class="note">'+empty+'</p>'}</div>
    ${toggle}${detail}`;
  $('finds').querySelectorAll('[data-table]').forEach(fillTable);
  function expand() {
    $('findItems').querySelectorAll('.find-item').forEach((el,i) => {
      el.hidden = i >= 2 && !state.findsExpanded;
    });
    $('findsToggle').setAttribute('aria-expanded', String(state.findsExpanded));
    $('findsToggle').textContent = state.findsExpanded ? 'Mostra solo i primi 2' : 'Mostra i primi ' + short.length;
  }
  if (toggle) {
    expand();
    $('findsToggle').onclick = () => {
      state.findsExpanded = !state.findsExpanded;
      expand();
      if (!state.findsExpanded) $('findsToggle').scrollIntoView({block:'nearest'});
    };
  }
  function changeYear(year, focus) {
    state.findsYear = String(year);
    drawDiscoveries(a);
    ($(focus).disabled ? $('findsYear') : $(focus)).focus({preventScroll:true});
  }
  if (nav) {
    $('findsYear').onchange = e => changeYear(e.target.value, 'findsYear');
    $('findsPrev').onclick = () => changeYear(previous, 'findsPrev');
    $('findsNext').onclick = () => changeYear(next, 'findsNext');
  }
  for (const id of ['findsMetric', 'findsScope']) {
    $(id).onchange = e => {
      state[id] = id === 'findsMetric' ? Number(e.target.value) : e.target.value;
      drawDiscoveries(a);
      $(id).focus({preventScroll:true});
    };
  }
}
