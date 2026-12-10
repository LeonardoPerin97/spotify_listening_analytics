/* =====================================================================
   DASHBOARD SPOTIFY — logica interattiva locale
   Tutti i calcoli derivano dagli eventi incorporati dal generatore Python.
   Le sezioni sono renderizzate su richiesta per mantenere l'interfaccia rapida.
   ===================================================================== */
'use strict';
const $ = id => document.getElementById(id);
const nf = new Intl.NumberFormat('it-IT', {maximumFractionDigits:0,useGrouping:'always'});
const dec = new Intl.NumberFormat('it-IT', {minimumFractionDigits:1,maximumFractionDigits:1,useGrouping:'always'});
const dec2 = new Intl.NumberFormat('it-IT', {minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:'always'});
const fmt = n => n == null || !Number.isFinite(n) ? '—' : nf.format(n);
const f1 = n => n == null || !Number.isFinite(n) ? '—' : dec.format(n);
const f2 = n => n == null || !Number.isFinite(n) ? '—' : dec2.format(n);
const pct = n => n == null || !Number.isFinite(n) ? '—' : f1(n*100)+'%';
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const days = ['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];
const months = ['Gen','Feb','Mar','Apr','Mag','Giu','Lug','Ago','Set','Ott','Nov','Dic'];
const metrics = ['Riproduzioni','Riproduzioni ≥ 30 s','Minuti ascoltati'];
const entities = ['Artisti','Brani','Album'];
const colors = ['#168443','#6754d8','#df794c','#396fc2','#ad487f','#187e91','#a8781c','#815492','#48849b','#8b5e46'];
const dayms = 86400000;
const origin = Date.parse(DATA.first+'T00:00:00Z');
// Le date sono già state convertite in ora locale in Python. UTC è usato
// qui solo per l'aritmetica sui giorni di calendario, evitando effetti DST.
const dayIndex = s => Math.round((Date.parse(s+'T00:00:00Z')-origin)/dayms);
const dateOf = i => new Date(origin+i*dayms);
const iso = i => dateOf(i).toISOString().slice(0,10);
const lastIndex = dayIndex(DATA.last);
const calendar = Array.from({length:lastIndex+1},(_,i)=>{
  const d=dateOf(i), wd=(d.getUTCDay()+6)%7, year=d.getUTCFullYear(), month=d.getUTCMonth();
  return {date:iso(i),year,month,wd,week:iso(i-wd)};
});
const fullYears = [...new Set(calendar.map(d=>d.year))];
const firstTrack = new Int32Array(DATA.tracks.length).fill(-1);
const firstArtist = new Int32Array(DATA.artists.length).fill(-1);
const firstAlbum = new Int32Array(DATA.albums.length).fill(-1);
const firstTrackEvent = new Int32Array(DATA.tracks.length).fill(-1);
const artistRows = Array.from({length:DATA.artists.length},()=>[]);
// Indici di prima comparsa nell'intera cronologia, non nel periodo filtrato.
DATA.events.forEach((r,i)=>{
  const [d,h,ms,t,a,l]=r;
  if(firstTrack[t]===-1){firstTrack[t]=d;firstTrackEvent[t]=i;}
  if(firstArtist[a]===-1)firstArtist[a]=d;
  if(firstAlbum[l]===-1)firstAlbum[l]=d;
  artistRows[a].push(r);
});
const artistMs = artistRows.map(rows=>rows.reduce((sum,r)=>sum+r[2],0));
const allArtistOrder = DATA.artists.map((_,i)=>i).sort((a,b)=>artistMs[b]-artistMs[a]||DATA.artists[a].localeCompare(DATA.artists[b],'it'));
const artistAlpha = DATA.artists.map((_,i)=>i).sort((a,b)=>DATA.artists[a].localeCompare(DATA.artists[b],'it'));
const state = {
  lo: 0,
  hi: lastIndex,
  tab: 0,
  timelineMetric: 2,
  timelineAggregation: 'month',
  timelineScale: 'total',
  habitsMetric: 2,
  habitsScale: 'mean',
  rankingEntity: 0,
  rankingMetric: 2,
  rankingSize: 10,
  rankingView: 'period',
  diversityMetric: 2,
  jaccardEntity: 0,
  richnessEntity: 0,
  richnessGrain: 'year',
  discoveryEntity: 0,
  discoveryGrain: 'year',
  discoveryScale: 'share',
  rankingGrain: 'year',
  artistView: 'comparison',
  patternLimit: 50,
  intensityThreshold: 20,
  consistencyThreshold: 50,
  profileArtist: allArtistOrder[0],
  profileMetric: 0,
  profileAggregation: 'year',
  artistMetric: 2,
  artistAggregation: 'month',
  selectedArtists: new Set(allArtistOrder.slice(0, 3)),
  artistSearchQuery: '',
  artistListScope: 'top',
  rankingSeries: 'recent'
};
const tabNames=['Panoramica','Nel tempo','Abitudini','Diversità','Classifiche','Artisti'];
const viewTitles=['Panoramica','Ascolti nel tempo','Abitudini di ascolto','Diversità e scoperta','Classifiche','Artisti'];
const vec=()=>[0,0,0];
function add(v,ms){v[0]++;if(ms>=30000)v[1]++;v[2]+=ms;}
function addVec(v,b){for(let i=0;i<3;i++)v[i]+=b[i];}
function value(v,m){return m===2?v[2]/60000:v[m];}
function labelValue(n,m){return m===2?f1(n):fmt(n);}
function metricHoverFormat(metric, average = false) {
  return metric === 2 || average ? ',.2f' : ',.0f';
}
function metricLabel(m){return metrics[m];}
// In caso di titoli/artisti uguali con URI differenti, mantieni etichette
// distinguibili anche nelle legende e nelle classifiche per periodo.
const trackLabels=DATA.tracks.map(t=>t[1]+' — '+t[2]);
const labelCounts=new Map();trackLabels.forEach(l=>labelCounts.set(l,(labelCounts.get(l)||0)+1));
function getLabel(e,id){if(e===0)return DATA.artists[id];if(e===1){const l=trackLabels[id];return labelCounts.get(l)>1?l+' ['+DATA.tracks[id][0].split(':').at(-1)+']':l;}return DATA.albums[id][0]+' — '+DATA.albums[id][1];}
function addMap(map,key,ms){if(!map.has(key))map.set(key,vec());add(map.get(key),ms);}
function buckets(lo,hi,grain){const out=new Map();for(let i=lo;i<=hi;i++){const k=bucket(i,grain);if(!out.has(k))out.set(k,{v:vec(),days:0});out.get(k).days++;}return out;}
function bucket(i,grain){const c=calendar[i];return grain==='day'?c.date:grain==='week'?c.week:grain==='month'?c.date.slice(0,7):grain==='quarter'?c.year+' · T'+(Math.floor(c.month/3)+1):String(c.year);}
function aggregateDays(daily,lo,hi,grain){const out=buckets(lo,hi,grain);for(let i=lo;i<=hi;i++)addVec(out.get(bucket(i,grain)).v,daily[i-lo]);return out;}
function boundYear(y,lo,hi){return [Math.max(lo,dayIndex(y+'-01-01')),Math.min(hi,dayIndex(y+'-12-31'))];}
function fullYear(y,lo,hi){return lo<=dayIndex(y+'-01-01')&&hi>=dayIndex(y+'-12-31');}
const humanDate=new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
function periodName(lo,hi){return humanDate.format(dateOf(lo))+' – '+humanDate.format(dateOf(hi));}
function lowerBoundDay(rows,day){let l=0,h=rows.length;while(l<h){let m=(l+h)>>1;if(rows[m][0]<day)l=m+1;else h=m;}return l;}
let cache=null;
// Un'unica scansione del periodo costruisce le tabelle riusate dalle sezioni della dashboard.
function analyse(lo,hi){
  if(cache&&cache.lo===lo&&cache.hi===hi)return cache;
  const total=vec(), daily=Array.from({length:hi-lo+1},vec), heat=Array.from({length:7},()=>Array.from({length:24},vec));
  const maps=[new Map(),new Map(),new Map()], annual=new Map(), durations=[];
  const start=lowerBoundDay(DATA.events,lo), end=lowerBoundDay(DATA.events,hi+1);
  for(let i=lo;i<=hi;i++){let y=calendar[i].year;if(!annual.has(y))annual.set(y,{total:vec(),maps:[new Map(),new Map(),new Map()],repeat:0});}
  let repeat=0;
  for(let i=start;i<end;i++){
    const [d,h,ms,t,a,l]=DATA.events[i], year=annual.get(calendar[d].year);
    add(total,ms);add(daily[d-lo],ms);add(heat[calendar[d].wd][h],ms);add(year.total,ms);durations.push(ms/1000);
    [a,t,l].forEach((id,j)=>{addMap(maps[j],id,ms);addMap(year.maps[j],id,ms);});
    if(firstTrackEvent[t]!==i){repeat++;year.repeat++;}
  }
  cache={lo,hi,total,daily,heat,maps,annual,durations,repeat};return cache;
}
// Serie contigue entro il filtro, compresi mesi vuoti ed estremi parziali.
function entityPeriods(a, entity, grain) {
  a.periodCache ??= new Map();
  const key = grain + entity;
  if (a.periodCache.has(key)) return a.periodCache.get(key);
  const periods = new Map();
  for (let day = a.lo; day <= a.hi; day++) {
    const label = bucket(day, grain);
    if (!periods.has(label)) {
      const annual = grain === 'year' ? a.annual.get(calendar[day].year) : null;
      periods.set(label, {label, lo:day, hi:day, map:annual?.maps[entity] ?? new Map(), total:annual?.total ?? vec()});
    }
    periods.get(label).hi = day;
  }
  if (grain === 'month') {
    const field = [4, 3, 5][entity];
    const end = lowerBoundDay(DATA.events, a.hi + 1);
    for (let i = lowerBoundDay(DATA.events, a.lo); i < end; i++) {
      const row = DATA.events[i], period = periods.get(bucket(row[0], grain));
      addMap(period.map, row[field], row[2]);
      add(period.total, row[2]);
    }
  }
  const result = [...periods.values()];
  a.periodCache.set(key, result);
  return result;
}
function isCompletePeriod(period, grain) {
  const {year, month} = calendar[period.lo];
  if (grain === 'year') return fullYear(year, period.lo, period.hi);
  return dateOf(period.lo).getUTCDate() === 1 &&
    dateOf(period.hi).getUTCDate() === new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}
function select(id,options,current){return `<select id="${id}">${options.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(current)?'selected':''}>${esc(l)}</option>`).join('')}</select>`;}
const metricOptions=metrics.map((v,i)=>[i,v]);
const entityOptions=entities.map((v,i)=>[i,v]);
const periodOptions=[['year','Anno'],['month','Mese']];
const grainOptions=[['day','Giorno'],['week','Settimana (lun–dom)'],['month','Mese'],['quarter','Trimestre'],['year','Anno']];
function control(name,html){return `<label>${esc(name)}${html}</label>`;}
function rankingEntityPicker(id) {
  return `<div class="ranking-entity-control"><span class="control-label">Classifica</span><div class="entity-picker" role="group" aria-label="Tipo di classifica">${entities.map((name,entity) =>
    `<button id="${id}-${entity}" type="button" data-ranking-entity="${entity}" aria-pressed="${state.rankingEntity===entity}"><span class="entity-icon entity-icon-${entity}" aria-hidden="true"></span>${name}</button>`).join('')}</div></div>`;
}
$('panel').addEventListener('click', event => {
  const button = event.target.closest('[data-ranking-entity]');
  if (!button || button.getAttribute('aria-pressed') === 'true') return;
  state.rankingEntity = Number(button.dataset.rankingEntity);
  render();
  $(button.id).focus({preventScroll:true});
});
function rankingSwitch(){
  return `<div class="switch" role="group" aria-label="Vista della classifica">${[['period','Classifica del periodo'],['evolution','Evoluzione della Top 10']].map(([key,title])=>`<button data-ranking-view="${key}" aria-pressed="${state.rankingView===key}">${title}</button>`).join('')}</div>`;
}
$('panel').addEventListener('click',ev=>{
  const btn=ev.target.closest('[data-ranking-view]');if(!btn||btn.dataset.rankingView===state.rankingView)return;
  state.rankingView=btn.dataset.rankingView;render();$('panel').querySelector('[data-ranking-view="'+state.rankingView+'"]').focus();
});
function card(title,body,wide=false,note=''){return `<div class="card ${wide?'wide':''}"><h3>${esc(title)}</h3>${note?`<p class="note">${esc(note)}</p>`:''}${body}</div>`;}
function plotBox(id){return `<div class="plot" id="${id}"></div>`;}
function kpis(items){return `<div class="kpis">${items.map(([l,v,s])=>`<div class="kpi"><span>${esc(l)}</span><b>${esc(v)}</b>${s?`<small>${esc(s)}</small>`:''}</div>`).join('')}</div>`;}
function table(id,headers,rows,opts={}){
  const {left=[0],wrap=[],csv=true,summary=''}=opts;
  const html=`${csv?`<div class="tabletools"><button data-download="${id}">Scarica CSV</button></div>`:''}<div class="tablewrap"><table id="${id}"><thead><tr>${headers.map((h,i)=>`<th class="${left.includes(i)?'left':''}">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((v,i)=>`<td class="${left.includes(i)?'left':''} ${wrap.includes(i)?'long':''}">${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  if (!summary) return html;
  return `<details class="table-details"><summary>${esc(summary)} · ${fmt(rows.length)} righe</summary>${html}</details>`;
}
function safeCsv(s){s=String(s??'');if(/^[=+@-]/.test(s)&&!/^[-+]?\d+(?:[.,]\d+)?%?$/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function downloadCsv(name,rows){const csv='\ufeff'+rows.map(r=>r.map(safeCsv).join(';')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
$('panel').addEventListener('click',ev=>{const btn=ev.target.closest('[data-download]');if(btn){const t=$(btn.dataset.download);downloadCsv(btn.dataset.download,[...t.rows].map(r=>[...r.cells].map(c=>c.textContent)));}});
function renderPlot(id,traces,extra={}){
  const layout={height:320,autosize:true,margin:{l:65,r:24,t:18,b:56},paper_bgcolor:'#fff',plot_bgcolor:'#fff',font:{family:'system-ui, -apple-system, Segoe UI, sans-serif',size:12,color:'#505952'},hoverlabel:{bgcolor:'#1b2520',bordercolor:'#1b2520',font:{color:'#ffffff',size:13}},colorway:colors,hovermode:'closest',legend:{orientation:'h',y:-.24},xaxis:{gridcolor:'#ebefea',automargin:true},yaxis:{gridcolor:'#ebefea',automargin:true,zerolinecolor:'#cad6cc'},...extra};
  const config={responsive:true,displaylogo:false,displayModeBar:'hover',modeBarButtonsToRemove:['select2d','lasso2d'],toImageButtonOptions:{format:'png',filename:id,scale:2}};
  layout.xaxis={showgrid:false,zeroline:false,...layout.xaxis};
  layout.yaxis={gridcolor:'#ebefea',zeroline:false,...layout.yaxis};
  for(const axis of [layout.xaxis,layout.yaxis])if(typeof axis.title==='string')axis.title={text:axis.title,standoff:12};
  layout.separators=',.';
  layout.barcornerradius ??= 4;
  if(window.innerWidth<600){
    layout.margin={...layout.margin,l:48,r:12};
    if(extra.legend?.orientation==='v')layout.legend={orientation:'h',y:-.25,font:{size:10}};
    if(id==='rankingChart'){layout.margin.l=150;layout.yaxis.automargin=false;}
  }
  Plotly.newPlot($(id),traces,layout,config);
}
function line(x,y,name,color){return {type:'scatter',mode:'lines',x,y,name,line:{color,width:2},connectgaps:false};}
function bar(x,y,name,color){return {type:'bar',x,y,name,marker:{color:color||colors[0]}};}
function mount(html){for(const node of $('panel').querySelectorAll('.js-plotly-plot'))Plotly.purge(node);$('panel').innerHTML=html;}
function bind(id, prop, cast = value => value) {
  $(id).onchange = event => {
    state[prop] = cast(event.target.value);
    render();
    $(id).focus({preventScroll:true});
  };
}
function quantile(sorted,p){if(!sorted.length)return null;const idx=(sorted.length-1)*p,i=Math.floor(idx);return sorted[i]+(sorted[Math.min(i+1,sorted.length-1)]-sorted[i])*(idx-i);}
function duration(s){if(s==null)return '—';const n=Math.round(s);return `${Math.floor(n/60)} min ${String(n%60).padStart(2,'0')} s`;}
function displayVec(v){return [fmt(v[0]),fmt(v[1]),f1(v[2]/60000)];}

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

/* Serie temporali, medie mobili, stagionalità, streak e confronto annuo. */
function renderTimeline(a){
  const {lo,hi,daily,annual}=a,m=state.timelineMetric, grain=state.timelineAggregation;
  const series = aggregateDays(daily, lo, hi, grain);
  const xs = [...series.keys()], dailyMean = state.timelineScale === 'daily';
  const unit = metrics[m] + (dailyMean ? ' / giorno' : '');
  const ys = [...series.values()].map(group => value(group.v, m) / (dailyMean ? group.days : 1));
  const trendTable = table('serie_temporale', ['Periodo', 'Giorni inclusi', ...metrics, metrics[m] + ' / giorno'],
    [...series].map(([key, group]) => [key, fmt(group.days), ...displayVec(group.v), f2(value(group.v, m) / group.days)]),
    {summary:'Dati della serie'});
  const scaleControl = control('Valore per intervallo', select('timelineScale',
    [['total', 'Totale'], ['daily', 'Media giornaliera']], state.timelineScale));
  const calendarNote = grain === 'quarter' ? ' I trimestri iniziano a gennaio, aprile, luglio e ottobre.'
    : grain === 'week' ? ' Le settimane iniziano di lunedì.' : '';
  const trendNote = (dailyMean ? 'Totale diviso per i giorni selezionati in ogni intervallo, compresi quelli senza ascolti.'
    : 'Totale sul periodo incluso in ciascun intervallo.') + calendarNote;
  const dates=daily.map((_,i)=>iso(lo+i)), vals=daily.map(v=>value(v,m));
  // Medie mobili a finestra completa, all'interno del periodo scelto.
  const rolling=[7,30,365].map(w=>{let sum=0;return vals.map((v,i)=>{sum+=v;if(i>=w)sum-=vals[i-w];return i>=w-1?sum/w:null;});});
  const yr=[...annual.keys()], ann=yr.map(y=>{const v=annual.get(y).total,[l,h]=boundYear(y,lo,hi),nd=h-l+1;return {y,v,l,h,nd,avg:value(v,m)/nd,full:fullYear(y,lo,hi)};});
  const season=Array.from({length:12},()=>({v:vec(),n:0}));daily.forEach((v,i)=>{const s=season[calendar[lo+i].month];addVec(s.v,v);s.n++;});
  // Calcola le sequenze di giorni con almeno un evento, comprese quelle ai bordi.
  const streaks=[];let begin=null;for(let i=0;i<=daily.length;i++){if(i<daily.length&&daily[i][0]>0){if(begin===null)begin=i;}else if(begin!==null){streaks.push([lo+begin,lo+i-1,i-begin]);begin=null;}}
  const ending=streaks.find(s=>s[1]===hi), longest=streaks.slice().sort((x,y)=>y[2]-x[2]||x[0]-y[0]);
  const rows=ann.map((x,i)=>{const prev=ann[i-1];const raw=prev&&value(prev.v,m)>0?value(x.v,m)/value(prev.v,m)-1:null;const norm=prev&&prev.avg>0?x.avg/prev.avg-1:null;return [x.y,`${iso(x.l)} / ${iso(x.h)}`,x.full?'Completo':'Parziale',fmt(x.nd),...displayVec(x.v),f2(x.avg),pct(raw),pct(norm)];});
  mount(`<div class="controls">${control('Indicatore',select('timelineMetric',metricOptions,m))}${control('Aggregazione',select('timelineAggregation',grainOptions,grain))}</div>`+kpis([['Giorni consecutivi · massimo',fmt(longest[0]?.[2]||0)],['Sequenza attiva a fine periodo',fmt(ending?.[2]||0)],['Giorni attivi',fmt(daily.filter(x=>x[0]>0).length)],['Media giornaliera',f2(value(a.total,m)/daily.length),metrics[m]]])+`<div class="grid">${card('Andamento nel tempo','<div class="controls trend-scale">'+scaleControl+'</div>'+plotBox('timeTrend')+trendTable,true,trendNote)}${card('Medie mobili giornaliere',plotBox('rolling'),true,'Ogni linea è la media giornaliera degli ultimi 7, 30 o 365 giorni, inclusi i giorni a zero. Appare dalla prima finestra completa.')}${card('Media per giorno di calendario, per anno',plotBox('annualMean'),false,'Totale di ogni anno diviso per i giorni selezionati di quell’anno, anche senza ascolti.')}${card('Stagionalità per mese dell’anno',plotBox('seasonality'),false,'Media per giorno di calendario del mese, calcolata sui soli giorni inclusi.')}${card('Confronto anno su anno (YoY)',table('confronto_annuale',['Anno','Copertura','Stato','Giorni',...metrics,'Media/die','YoY totale','YoY media/die'],rows),true,'Variazione rispetto all’anno precedente: (valore attuale / precedente − 1) × 100. Per anni parziali confronta anche le medie giornaliere.')}${card('Sequenze di ascolto più lunghe',table('streak',['Inizio','Fine','Giorni'],longest.slice(0,20).map(s=>[iso(s[0]),iso(s[1]),fmt(s[2])])),true,'Le sequenze sono limitate ai confini del periodo selezionato.')}</div>`);
  bind('timelineMetric','timelineMetric',Number);bind('timelineAggregation','timelineAggregation');bind('timelineScale','timelineScale');
  renderPlot('timeTrend',[grain==='day'||dailyMean?{...line(xs,ys,unit,colors[0]),mode:xs.length===1?'lines+markers':'lines'}:bar(xs,ys,unit)],{height:360,yaxis:{title:unit,hoverformat:metricHoverFormat(m,dailyMean)},xaxis:{rangeslider:{visible:xs.length>25},type:'category',nticks:12}});
  renderPlot('rolling',[
    {...line(dates,vals,'Giorno','#c2cfc4'),hovertemplate:'%{y:'+metricHoverFormat(m)+'}<extra>%{fullData.name}</extra>'},
    ...rolling.map((r,i)=>({...line(dates,r,[7,30,365][i]+' giorni',colors[i]),
      hovertemplate:'%{y:'+metricHoverFormat(m,true)+'}<extra>%{fullData.name}</extra>'}))
  ],{height:355,yaxis:{title:metrics[m]+' / giorno'},xaxis:{type:'date'},hovermode:'x unified'});
  renderPlot('annualMean',[bar(ann.map(x=>String(x.y)),ann.map(x=>x.avg),metrics[m])],{yaxis:{title:metrics[m]+' / giorno',hoverformat:metricHoverFormat(m,true)}});
  renderPlot('seasonality',[bar(months,season.map(x=>x.n?value(x.v,m)/x.n:null),metrics[m])],{yaxis:{title:metrics[m]+' / giorno',hoverformat:metricHoverFormat(m,true)}});
}

/* Orari e giorni della settimana. */
function renderHabits(a){
  const m=state.habitsMetric,avg=state.habitsScale==='mean',nd=Array(7).fill(0);for(let i=a.lo;i<=a.hi;i++)nd[calendar[i].wd]++;
  const heat=a.heat.map((row,j)=>row.map(v=>nd[j]?(value(v,m)/(avg?nd[j]:1)):null));
  const weekday=a.heat.map((row,j)=>{let v=vec();row.forEach(x=>addVec(v,x));return nd[j]?value(v,m)/(avg?nd[j]:1):null;});
  const hours=Array.from({length:24},(_,h)=>{let v=vec();a.heat.forEach(r=>addVec(v,r[h]));return value(v,m)/(avg?a.daily.length:1);});
  const unit=metrics[m]+(avg?' / giorno':'');
  mount(`<div class="controls">${control('Indicatore',select('habitsMetric',metricOptions,m))}${control('Normalizzazione',select('habitsScale',[['mean','Media per giorno'],['total','Totale']],state.habitsScale))}</div><div class="grid">${card('Ascolti per giorno e ora',plotBox('heat'),true,'Ora di fine ('+DATA.zone+'). '+(avg?'Ogni cella è la media sulle occorrenze del giorno della settimana, anche senza ascolti.':'Ogni cella somma gli ascolti terminati in quel giorno e in quell’ora.'))}${card('Giorni della settimana',plotBox('weekday'),false,'In modalità media, ogni totale è diviso per le occorrenze del relativo giorno della settimana.')}${card('Fasce orarie',plotBox('hours'),false,'In modalità media, ogni ora è divisa per tutti i giorni del periodo, compresi quelli senza eventi.')}</div>`);
  bind('habitsMetric','habitsMetric',Number);bind('habitsScale','habitsScale');
  renderPlot('heat',[{type:'heatmap',x:Array.from({length:24},(_,i)=>i),y:days,z:heat,colorscale:[[0,'#f1f9f2'],[.5,'#6dc988'],[1,'#12662f']],colorbar:{title:{text:unit}},hovertemplate:'%{y}, ore %{x}:00<br>%{z:'+metricHoverFormat(m,avg)+'}<extra></extra>'}],{height:350,xaxis:{title:'Ora di fine',dtick:1},yaxis:{autorange:'reversed'}});
  renderPlot('weekday',[bar(days,weekday,unit)],{yaxis:{title:unit,hoverformat:metricHoverFormat(m,avg)}});
  renderPlot('hours',[bar(Array.from({length:24},(_,i)=>i),hours,unit)],{xaxis:{dtick:2,title:'Ora'},yaxis:{title:unit,hoverformat:metricHoverFormat(m,avg)}});

}

/* Classifiche. Si ordina sempre sul valore originale, non arrotondato. */
function ranking(map,e,m,n){return [...map].filter(([,v])=>v[m]>0).sort((x,y)=>y[1][m]-x[1][m]||getLabel(e,x[0]).localeCompare(getLabel(e,y[0]),'it')||x[0]-y[0]).slice(0,n);}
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
/* Diversità. Le quote sono pesate per l'indicatore selezionato. */
function diversity(maps,total,repeat,lo,hi,m){
  const artistWeights=[...maps[0].values()].map(v=>v[m]).filter(x=>x>0).sort((a,b)=>a-b);
  const n=artistWeights.length,sum=artistWeights.reduce((s,x)=>s+x,0);
  let shannon=null,gini=null,top10=null,effective=null;
  if(sum>0){shannon=-artistWeights.reduce((s,x)=>{const p=x/sum;return s+p*Math.log(p);},0);effective=Math.exp(shannon);gini=artistWeights.reduce((s,x,i)=>s+(2*(i+1)-n-1)*x,0)/(n*sum);top10=artistWeights.slice(-10).reduce((s,x)=>s+x,0)/sum;}
  const newCount=(map,first)=>[...map.keys()].filter(id=>first[id]>=lo&&first[id]<=hi).length;
  return {artists:maps[0].size,tracks:maps[1].size,albums:maps[2].size,newArtists:newCount(maps[0],firstArtist),newTracks:newCount(maps[1],firstTrack),newAlbums:newCount(maps[2],firstAlbum),repeat,repeatShare:total[0]?repeat/total[0]:null,shannon,gini,top10,effective,weightedArtists:n};
}
function jaccard(a,b){if(!a.size&&!b.size)return null;let small=a.size<=b.size?a:b,big=small===a?b:a,inter=0;for(let k of small.keys())if(big.has(k))inter++;return inter/(a.size+b.size-inter);}
function discoveryBreakdown(period, entity) {
  const first = [firstArtist, firstTrack, firstAlbum][entity];
  // Brani nuovi: l'artista è quello registrato al primo evento dell'URI.
  const counts = entity === 1 ? [0,0,0] : [0,0];
  for (const id of period.map.keys()) {
    if (first[id] < period.lo) counts[0]++;
    else if (entity === 1 && firstArtist[DATA.events[firstTrackEvent[id]][4]] >= period.lo) counts[2]++;
    else counts[1]++;
  }
  return counts;
}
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

/* Confronto degli artisti sul periodo generale. */
// Ordinamento sul periodo comune e sulla metrica scelta nella scheda Artisti.
let artistRankCache=null;
function artistLeaders(){
  const {lo,hi,artistMetric:m}=state,key=[lo,hi,m].join(':');
  if(artistRankCache?.key!==key){
    const weights=new Float64Array(DATA.artists.length);
    const stop=lowerBoundDay(DATA.events,hi+1);
    for(let i=lowerBoundDay(DATA.events,lo);i<stop;i++){
      const r=DATA.events[i];weights[r[4]]+=m===2?r[2]:m===1?Number(r[2]>=30000):1;
    }
    const ids=artistAlpha.filter(i=>weights[i]>0).sort((a,b)=>weights[b]-weights[a]||DATA.artists[a].localeCompare(DATA.artists[b],'it')||a-b);
    artistRankCache={key,ids,weights};
  }
  return artistRankCache;
}
const normalizeSearch=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it');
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
function validateRange(start,end){const l=dayIndex(start),h=dayIndex(end);return Number.isInteger(l)&&Number.isInteger(h)&&l>=0&&h<=lastIndex&&l<=h?[l,h]:null;}
function artistViewSwitch() {
  const options = [['comparison','Artisti nel tempo'],['profile','Scheda artista'],['patterns','Intensità e costanza']];
  return '<div class="switch" role="group" aria-label="Vista artisti">'+options.map(([key,title]) =>
    `<button data-artist-view="${key}" aria-pressed="${state.artistView===key}">${title}</button>`).join('')+'</div>';
}
$('panel').addEventListener('click', event => {
  const button = event.target.closest('[data-artist-view]');
  if (!button || state.artistView === button.dataset.artistView) return;
  state.artistView = button.dataset.artistView;
  render();
  $('panel').querySelector('[data-artist-view="'+state.artistView+'"]').focus({preventScroll:true});
});

/* Intensità e costanza: i mesi del denominatore appartengono all'ascoltatore. */
const listeningGroups = [
  {name:'Ascolti occasionali', color:'#647e90', fill:'#f3f6f8'},
  {name:'Passioni concentrate', color:'#c76e3f', fill:'#fff6ef'},
  {name:'Presenze costanti', color:'#7459a8', fill:'#f6f2fb'},
  {name:'Artisti del cuore', color:'#17783c', fill:'#eef8ef'}
];
function artistPatterns(a) {
  if (a.artistPatterns) return a.artistPatterns;
  const listeningMonths = new Set();
  for (let i=0; i<a.daily.length; i++) {
    if (a.daily[i][0]) listeningMonths.add(bucket(a.lo+i,'month'));
  }
  const monthCount = listeningMonths.size;
  const artists = ranking(a.maps[0],0,2,a.maps[0].size).map(([id,total]) => {
    const rows = artistRows[id], end = lowerBoundDay(rows,a.hi+1);
    let lastDay = -1, lastMonth = null, daysInMonth = 0, days = 0, returnMonths = 0;
    for (let i=lowerBoundDay(rows,a.lo); i<end; i++) {
      const day = rows[i][0];
      if (day === lastDay) continue;
      lastDay = day;
      days++;
      const month = bucket(day,'month');
      if (month !== lastMonth) {
        daysInMonth = 0;
        lastMonth = month;
      }
      daysInMonth++;
      if (daysInMonth === 2) returnMonths++;
    }
    const minutes = value(total,2);
    return {id,days,returnMonths,minutes,intensity:minutes/days,consistency:returnMonths/monthCount};
  });
  a.artistPatterns = {artists,monthCount};
  return a.artistPatterns;
}
function listeningGroup(artist, minutes, fraction) {
  const intense = artist.intensity >= minutes;
  const consistent = artist.consistency >= fraction;
  return Number(intense) + 2 * Number(consistent);
}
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


function profileStats(a, id) {
  const history = artistRows[id];
  const rows = history.slice(lowerBoundDay(history,a.lo),lowerBoundDay(history,a.hi + 1));
  const days = new Set(), months = new Map(), years = new Map(), sessions = new Set();
  const tracks = new Map(), albums = new Map(), total = vec();
  for (const [day,,ms,track,,album,session] of rows) {
    add(total,ms);
    days.add(day);
    sessions.add(session);
    addMap(tracks,track,ms);
    addMap(albums,album,ms);
    addMap(months,bucket(day,'month'),ms);
    addMap(years,bucket(day,'year'),ms);
  }
  let peak = null;
  for (const [month,counts] of months) if (!peak || counts[2] > peak[1]) peak = [month,counts[2]];
  const companions = new Map();
  if (sessions.size) {
    const end = lowerBoundDay(DATA.events,a.hi + 1);
    let lastSession = null;
    const seen = new Set();
    for (let i=lowerBoundDay(DATA.events,a.lo); i<end; i++) {
      const row = DATA.events[i], other = row[4], session = row[6];
      if (!sessions.has(session) || other===id) continue;
      if (session !== lastSession) { seen.clear(); lastSession = session; }
      if (!seen.has(other)) {
        seen.add(other);
        companions.set(other,(companions.get(other) ?? 0)+1);
      }
    }
  }
  const peers = [...companions].sort(([ia,na],[ib,nb]) => nb-na || DATA.artists[ia].localeCompare(DATA.artists[ib],'it') || ia-ib);
  return {total,days,months,years,tracks,albums,peak,peers,sessions,firstDay:rows[0]?.[0],lastDay:rows.at(-1)?.[0]};
}
const longDate = new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const longMonth = new Intl.DateTimeFormat('it-IT',{month:'long',year:'numeric',timeZone:'UTC'});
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

/* Navigazione, filtri generali e metodologia. */
function render(){
  $('tabs').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-selected',String(i===state.tab)));
  $('viewTitle').textContent=viewTitles[state.tab];
  $('rangeInfo').hidden=false;
  $('rangeInfo').textContent=`${periodName(state.lo,state.hi)} · ${fmt(state.hi-state.lo+1)} giorni`;
  $('panel').setAttribute('aria-labelledby','tab-'+state.tab);
  $('tabs').querySelectorAll('button').forEach((b,i)=>b.tabIndex=i===state.tab?0:-1);
  $('status').textContent='';
  try {
    if (state.tab === 5) {
      if (state.artistView === 'profile') renderArtistProfile();
      else if (state.artistView === 'patterns') renderArtistPatterns(analyse(state.lo,state.hi));
      else renderArtists();
      return;
    }
    const a=analyse(state.lo,state.hi);
    [renderOverview,renderTimeline,renderHabits,renderDiversity,state.rankingView==='evolution'?renderRankingEvolution:renderRankings][state.tab](a);
    if(!a.total[0]) $('status').textContent='Nessuna riproduzione nel periodo selezionato.';
  }
  catch(err){console.error(err);mount('<p class="error">Errore durante il calcolo: '+esc(err.message)+'</p>');}
}
function presetDates(){
  const custom=$('preset').value==='custom'; $('startWrap').hidden=$('endWrap').hidden=$('apply').hidden=!custom;$('reset').hidden=$('preset').value==='all';$('globalError').textContent='';
  const p = $('preset').value, y = Number($('year').value);
  const stepping = p === 'year' || p === 'month';
  $('yearWrap').hidden = $('periodSteps').hidden = !stepping;
  $('monthWrap').hidden = p !== 'month';
  let lo=0, hi=lastIndex;
  if (p === 'custom') return;
  if (stepping) {
    [lo, hi] = boundYear(y, 0, lastIndex);
    if (p === 'month') {
      const first = calendar[lo].month, last = calendar[hi].month;
      const month = Math.min(last, Math.max(first, Number($('month').value)));
      $('month').innerHTML = months.map((label, i) => i >= first && i <= last ? `<option value="${i}">${label}</option>` : '').join('');
      $('month').value = String(month);
      lo = Math.max(lo, dayIndex(new Date(Date.UTC(y, month, 1)).toISOString().slice(0,10)));
      hi = Math.min(hi, dayIndex(new Date(Date.UTC(y, month + 1, 0)).toISOString().slice(0,10)));
    }
    $('prevPeriod').disabled = lo === 0;
    $('nextPeriod').disabled = hi === lastIndex;
  }
  $('globalError').textContent='';$('start').value=iso(lo);$('end').value=iso(hi);
}
function goToTab(index, focusTab = false) {
  state.tab = index;
  render();
  if (focusTab) $('tab-' + index).focus({preventScroll:true});
  window.scrollTo(0, 0);
}
$('tabs').innerHTML=tabNames.map((name, i) =>
  `<button id="tab-${i}" role="tab" aria-controls="panel" aria-selected="${i===0}" data-tab="${i}">
    <i class="nav-icon icon-${i}" aria-hidden="true"></i>${esc(name)}</button>`
).join('');
$('tabs').onclick = event => {
  const button = event.target.closest('[data-tab]');
  if (button) goToTab(Number(button.dataset.tab));
};
$('tabs').onkeydown = event => {
  const last = tabNames.length - 1;
  const next = {
    ArrowDown: (state.tab + 1) % tabNames.length, ArrowRight: (state.tab + 1) % tabNames.length,
    ArrowUp: (state.tab + last) % tabNames.length, ArrowLeft: (state.tab + last) % tabNames.length,
    Home: 0, End: last
  };
  if (!Object.hasOwn(next, event.key)) return;
  event.preventDefault();
  goToTab(next[event.key], true);
};
if (typeof window !== 'undefined' && window.matchMedia) {
  const railLayout = window.matchMedia('(min-width: 951px)');
  const setOrientation = () => $('tabs').setAttribute('aria-orientation', railLayout.matches ? 'vertical' : 'horizontal');
  setOrientation();
  railLayout.addEventListener('change', setOrientation);
}
$('year').innerHTML=fullYears.map(y=>`<option value="${y}">${y}</option>`).join('');$('year').value=String(fullYears.at(-1));
$('month').innerHTML=months.map((m,i)=>`<option value="${i}">${m}</option>`).join('');$('month').value=String(calendar.at(-1).month);
for(const id of ['start','end']){$(id).min=DATA.first;$(id).max=DATA.last;$(id).onchange=()=>{$('preset').value='custom';$('yearWrap').hidden=true;$('monthWrap').hidden=true;$('globalError').textContent='';};}
function applyPreset(){presetDates();if($('preset').value!=='custom'&&!$('globalError').textContent){[state.lo,state.hi]=validateRange($('start').value,$('end').value);render();}}
function stepPeriod(direction) {
  const day = direction < 0 ? state.lo - 1 : state.hi + 1;
  if (!calendar[day]) return;
  $('year').value = String(calendar[day].year);
  if ($('preset').value === 'month') {
    // Ricrea le opzioni prima di selezionare un mese dell'anno adiacente.
    $('month').innerHTML = months.map((label, i) => `<option value="${i}">${label}</option>`).join('');
    $('month').value = String(calendar[day].month);
  }
  applyPreset();
}
$('prevPeriod').onclick = () => stepPeriod(-1);
$('nextPeriod').onclick = () => stepPeriod(1);
$('preset').onchange=$('year').onchange=$('month').onchange=applyPreset;
$('periodForm').onsubmit = event => {
  event.preventDefault();
  if ($('preset').value !== 'custom') {
    applyPreset();
    return;
  }
  const range = validateRange($('start').value, $('end').value);
  if (!range) {
    $('globalError').textContent = 'Periodo non valido: verifica date e copertura.';
    return;
  }
  [state.lo, state.hi] = range;
  $('globalError').textContent = '';
  render();
};
$('reset').onclick=()=>{$('preset').value='all';presetDates();state.lo=0;state.hi=lastIndex;render();};
if (typeof window !== 'undefined' && window.location?.hash === '#intensita-e-costanza') {
  state.tab = 5;
  state.artistView = 'patterns';
}
presetDates();render();
