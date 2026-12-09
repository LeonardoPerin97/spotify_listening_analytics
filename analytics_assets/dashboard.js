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
const colors = ['#07847d','#6754d8','#df794c','#396fc2','#ad487f','#26895b','#a8781c','#815492','#48849b','#8b5e46'];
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
  discoveryScale: 'count',
  artistMetric: 2,
  artistAggregation: 'month',
  selectedArtists: new Set(allArtistOrder.slice(0, 3)),
  artistSearchQuery: '',
  artistListScope: 'top',
  annualRankingSeries: 'recent'
};
const tabNames=['Panoramica','Nel tempo','Abitudini','Classifiche','Diversità','Artisti'];
const viewTitles=['Panoramica','Ascolti nel tempo','Abitudini di ascolto','Classifiche','Diversità e scoperta','Confronto tra artisti'];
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
// distinguibili anche nelle legende e nelle classifiche annuali.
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
function select(id,options,current){return `<select id="${id}">${options.map(([v,l])=>`<option value="${esc(v)}" ${String(v)===String(current)?'selected':''}>${esc(l)}</option>`).join('')}</select>`;}
const metricOptions=metrics.map((v,i)=>[i,v]);
const entityOptions=entities.map((v,i)=>[i,v]);
const grainOptions=[['day','Giorno'],['week','Settimana (lun–dom)'],['month','Mese'],['quarter','Trimestre'],['year','Anno']];
function control(name,html){return `<label>${esc(name)}${html}</label>`;}
function rankingSwitch(){
  return `<div class="switch" role="group" aria-label="Vista della classifica">${[['period','Classifica del periodo'],['annual','Evoluzione annuale']].map(([key,title])=>`<button data-ranking-view="${key}" aria-pressed="${state.rankingView===key}">${title}</button>`).join('')}</div>`;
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
  const layout={height:320,autosize:true,margin:{l:65,r:24,t:18,b:56},paper_bgcolor:'#fff',plot_bgcolor:'#fff',font:{family:'system-ui, -apple-system, Segoe UI, sans-serif',size:12,color:'#526476'},hoverlabel:{bgcolor:'#172b35',bordercolor:'#172b35',font:{color:'#ffffff',size:13}},colorway:colors,hovermode:'closest',legend:{orientation:'h',y:-.24},xaxis:{gridcolor:'#eef1ed',automargin:true},yaxis:{gridcolor:'#eef1ed',automargin:true,zerolinecolor:'#cddbd1'},...extra};
  const config={responsive:true,displaylogo:false,displayModeBar:'hover',modeBarButtonsToRemove:['select2d','lasso2d'],toImageButtonOptions:{format:'png',filename:id,scale:2}};
  layout.xaxis={showgrid:false,zeroline:false,...layout.xaxis};
  layout.yaxis={gridcolor:'#eef1ed',zeroline:false,...layout.yaxis};
  for(const axis of [layout.xaxis,layout.yaxis])if(typeof axis.title==='string')axis.title={text:axis.title,standoff:12};
  layout.separators=',.';
  layout.barcornerradius ??= 4;
  if(window.innerWidth<600){
    layout.margin={...layout.margin,l:48,r:12};
    if(extra.legend?.orientation==='v')layout.legend={orientation:'h',y:-.25,font:{size:10}};
    if(id==='rankingChart'){layout.margin.l=135;layout.yaxis.automargin=false;layout.yaxis.ticktext=layout.yaxis.ticktext.map(t=>t.length>23?t.slice(0,22)+'…':t);}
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
      goToTab(3, true);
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
    {...line(dates,vals,'Giorno','#c4d2c9'),hovertemplate:'%{y:'+metricHoverFormat(m)+'}<extra>%{fullData.name}</extra>'},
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
  renderPlot('heat',[{type:'heatmap',x:Array.from({length:24},(_,i)=>i),y:days,z:heat,colorscale:[[0,'#f1faf8'],[.5,'#61c8b9'],[1,'#04675f']],colorbar:{title:{text:unit}},hovertemplate:'%{y}, ore %{x}:00<br>%{z:'+metricHoverFormat(m,avg)+'}<extra></extra>'}],{height:350,xaxis:{title:'Ora di fine',dtick:1},yaxis:{autorange:'reversed'}});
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
  mount(rankingSwitch()+`<form id="rankingForm" class="controls">${control('Classifica',select('rankingEntity',entityOptions,e))}${control('Ordina per',select('rankingMetric',metricOptions,m))}${control('Top N','<input id="rankingSize" type="number" min="1" max="1000" step="1" required value="'+n+'">')}<button id="applyRankingSize" type="submit" class="primary">Aggiorna Top N</button></form><div class="grid">${card('Top '+fmt(r.length)+' · '+entities[e],'<div class="plot-scroll">'+plotBox('rankingChart')+'</div>',true,'Il grafico mostra fino a 100 posizioni; la tabella le include tutte.')}${card('Dettaglio della classifica',table('classifica',headers,rows,{left:e===1?[1,2]:[1],wrap:[1]}),true,'La quota è la percentuale sul totale del periodo, anche quando si mostrano solo le prime posizioni.')}</div>`);
  bind('rankingEntity','rankingEntity',Number);bind('rankingMetric','rankingMetric',Number);$('rankingForm').onsubmit = event => {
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
  renderPlot('rankingChart',[{type:'bar',orientation:'h',x:chart.map(x=>value(x[1],m)),y:chart.map((x,i)=>i),marker:{color:colors[0]},customdata:chart.map(x=>getLabel(e,x[0])),hovertemplate:'%{customdata}<br>%{x:'+metricHoverFormat(m)+'}<extra></extra>'}],{height:Math.max(300,chart.length*25+60),margin:{l:Math.min(390,Math.max(125,...chart.map(x=>getLabel(e,x[0]).length*6))),r:20,t:10,b:50},xaxis:{title:metrics[m]},yaxis:{automargin:true,tickmode:'array',tickvals:chart.map((_,i)=>i),ticktext:chart.map(x=>esc(getLabel(e,x[0]).slice(0,75)))}});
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
  const discoveryShare = state.discoveryScale === 'share';
  const discoveryTraces = discoveryTypes.map(([newKey, totalKey, label], index) => {
    const shares = annual.map(item => item[totalKey] ? item[newKey] / item[totalKey] : null);
    return {
      ...bar(years, discoveryShare ? shares : annual.map(item => item[newKey]), label, colors[index]),
      customdata: annual.map((item, i) => [fmt(item[newKey]), fmt(item[totalKey]), pct(shares[i])]),
      hovertemplate: '%{x}<br>%{fullData.name}<br>%{customdata[0]} su %{customdata[1]} · %{customdata[2]}<extra></extra>'
    };
  });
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
  const discoveryControl = control('Visualizza scoperte', select('discoveryScale',
    [['count', 'Valore assoluto'], ['share', 'Percentuale sul totale annuo']], state.discoveryScale));
  const discoveryNote = discoveryShare
    ? 'Nuovi artisti / artisti distinti, nuovi brani / brani distinti, nuovi album / album distinti di ogni anno. Si considerano i soli giorni selezionati.'
    : 'Prime comparse nell’anno, entro il periodo selezionato. Il passaggio alla percentuale usa il totale distinto della stessa categoria in quell’anno.';
  mount(`
    <div class="controls">
      ${control('Misura per artista', select('diversityMetric', metricOptions, m))}
      ${control('Somiglianza tra', select('jaccardEntity', [[0,'Artisti'],[1,'Brani (URI)'],[2,'Album']], je))}
    </div>
    ${kpis(discoveryStats)}
    <p class="note discovery-note">Nuovi artisti, brani e album compaiono per la prima volta nel periodo selezionato e sono assenti dallo storico precedente disponibile.</p>
    ${kpis(indexStats)}
    <p class="note diversity-note">Gli indici si basano su ${esc(metrics[m].toLocaleLowerCase('it'))} di ciascun artista. Sono considerati gli artisti con un valore maggiore di zero.</p>
    <div class="grid">
      ${card('Distribuzione degli ascolti per brano', plotBox('trackPlayDistribution')+trackDistributionTable, true,
        'Una barra a 5 mostra quanti brani hai ascoltato esattamente 5 volte nel periodo, considerando tutte le riproduzioni.')}
      ${card('Varietà per anno', plotBox('richness'), true,
        'Numero di artisti, brani e album distinti ascoltati in ciascun anno, entro il periodo selezionato.')}
      ${card('Scoperte per anno', '<div class="controls">'+discoveryControl+'</div>'+plotBox('discovery'), true, discoveryNote)}
      ${card('Varietà degli artisti · Shannon', plotBox('shannon'), false,
        'Vale 0 quando ascolti un solo artista. Valori più alti corrispondono a un ascolto più vario e distribuito fra artisti.')}
      ${card('Concentrazione degli ascolti', plotBox('concentration'), false,
        'Il Gini misura quanto gli ascolti si concentrano su pochi artisti. Con un solo artista vale 0 e va letto insieme al numero di artisti. La quota Top 10 mostra la percentuale degli ascolti attribuita ai primi dieci.')}
      ${card('Quota di riascolti per anno', plotBox('repeat'), false,
        'Ogni ascolto dopo il primo dello stesso brano conta come riascolto, anche se il primo precede il periodo selezionato.')}
      ${card('Somiglianza tra anni · Jaccard', plotBox('jaccard')+
        table('jaccard_matrix', ['Anno', ...years], years.map((year, i) => [year, ...similarity[i].map(pct)]),
          {summary:'Matrice di somiglianza'}), false,
        'Nomi in comune divisi per i nomi presenti in almeno uno dei due anni. 100% = stessi insiemi, indipendentemente dai minuti.')}
      ${card('Indicatori annuali completi', table('diversita_annuale', [
        'Anno','Copertura','Artisti','Brani','Album','Nuovi artisti','Nuovi brani','Nuovi album',
        'Shannon','Artisti effettivi','Gini','Quota top 10','Eventi ripetuti','Quota ripetuti',
        'Jaccard artisti (anno prec.)','Jaccard brani (anno prec.)',
        'Nuovi artisti / artisti distinti','Nuovi brani / brani distinti','Nuovi album / album distinti'
      ], rows), true, 'Gli anni parziali e i diversi volumi di ascolto possono alterare i confronti di varietà e scoperta.')}
    </div>`);
  bind('diversityMetric', 'diversityMetric', Number);
  bind('jaccardEntity', 'jaccardEntity', Number);
  bind('discoveryScale', 'discoveryScale');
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
  renderPlot('richness', [
    bar(years, annual.map(item => item.artists), 'Artisti', colors[0]),
    bar(years, annual.map(item => item.tracks), 'Brani', colors[1]),
    bar(years, annual.map(item => item.albums), 'Album', colors[2])
  ], {barmode:'group', xaxis:{type:'category'}, yaxis:{title:'Conteggi distinti', rangemode:'tozero', hoverformat:',.0f'}});
  renderPlot('discovery', discoveryTraces, {
    barmode:'group', xaxis:{type:'category'},
    yaxis: discoveryShare ? {title:'Quota di nuove presenze', range:[0,1.05], tickformat:'.0%'}
      : {title:'Conteggi distinti nuovi', rangemode:'tozero'}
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
    colorscale:[[0,'#f1faf8'],[1,'#04675f']],
    hovertemplate:'%{y} / %{x}<br>Jaccard: %{z:.3f}<extra></extra>', colorbar:{tickformat:'.0%'}}],
    {height:360, yaxis:{autorange:'reversed'}});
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
function renderArtists(){
  mount(`<div class="card selector"><div class="controls">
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

/* Top 10 annuali e traiettorie delle posizioni (bump chart). */
function renderAnnualRankings(a){
  const e=state.rankingEntity,m=state.rankingMetric,years=[...a.annual.keys()],ys=years.map(String);
  const top=years.map(y=>ranking(a.annual.get(y).maps[e],e,m,10));
  const ids=[...new Set(top.flatMap(r=>r.map(x=>x[0])))];
  const allRank=new Map(ids.map(id=>[id,[]]));top.forEach(r=>{const pos=new Map(r.map(([id,v],i)=>[id,{rank:i+1,v}]));ids.forEach(id=>allRank.get(id).push(pos.get(id)||null));});
  const chosen=state.annualRankingSeries==='recent'?ids.filter(id=>top.at(-1).some(x=>x[0]===id)):ids;
  const traces=chosen.map((id,i)=>({type:'scatter',mode:'lines+markers',name:esc(getLabel(e,id)),x:ys,y:allRank.get(id).map(v=>v?v.rank:null),customdata:allRank.get(id).map(v=>v?labelValue(value(v.v,m),m):''),line:{color:colors[i%colors.length],width:1.6,dash:['solid','dash','dot','dashdot'][Math.floor(i/colors.length)%4]},marker:{size:7},connectgaps:false,hovertemplate:'%{fullData.name}<br>%{x}: posizione %{y:.0f}<br>%{customdata}<extra></extra>'}));
  const valueTraces=chosen.map((id,i)=>({...line(ys,years.map(y=>value(a.annual.get(y).maps[e].get(id)||vec(),m)),esc(getLabel(e,id)),colors[i%colors.length]),mode:'lines+markers',line:{color:colors[i%colors.length],width:1.6,dash:['solid','dash','dot','dashdot'][Math.floor(i/colors.length)%4]},marker:{size:5}}));
  const header=['Pos.',...years.map(y=>String(y)+(fullYear(y,a.lo,a.hi)?'':' *'))];
  const annualRankingTable=`<div class="tabletools"><button id="annualRankExport">Scarica Top 10 annuali CSV</button></div><div class="tablewrap"><table><thead><tr>${header.map(h=>`<th class="left">${esc(h)}</th>`).join('')}</tr></thead><tbody>${Array.from({length:10},(_,i)=>`<tr><td><strong>${i+1}</strong></td>${top.map(t=>{const entry=t[i];return entry?`<td class="rankcell">${esc(getLabel(e,entry[0]))}<small>${esc(labelValue(value(entry[1],m),m))}</small></td>`:'<td>—</td>';}).join('')}</tr>`).join('')}</tbody></table></div>`;
  const exportRows=[['Anno','Copertura','Posizione','Nome',...(e===1?['URI brano']:[]),...metrics]];
  top.forEach((r,j)=>r.forEach(([id,v],i)=>exportRows.push([years[j],fullYear(years[j],a.lo,a.hi)?'Completo':'Parziale',i+1,getLabel(e,id),...(e===1?[DATA.tracks[id][0]]:[]),...displayVec(v)])));
  mount(rankingSwitch()+`<div class="controls">${control('Classifica',select('annualRankingEntity',entityOptions,e))}${control('Indicatore',select('annualRankingMetric',metricOptions,m))}${control('Linee nel grafico',select('annualRankingSeries',[['all','Tutti i nomi entrati in Top 10'],['recent','Top 10 dell’ultimo anno']],state.annualRankingSeries))}</div><div class="grid">${card('Posizioni nel tempo · Top 10',plotBox('bump'),true,'La posizione 1 è in alto. La linea si interrompe negli anni fuori dalla Top 10.')}${card('Volume di ascolto delle entità in Top 10',plotBox('topVolume'),true,'Lo stesso gruppo di nomi, misurato anche negli anni fuori dalla Top 10.')}${card('Top 10 per ciascun anno',annualRankingTable,true,'* Anno parziale rispetto al calendario; il valore sotto ogni nome è l’indicatore selezionato.')}</div>`);
  bind('annualRankingEntity','rankingEntity',Number);bind('annualRankingMetric','rankingMetric',Number);bind('annualRankingSeries','annualRankingSeries');$('annualRankExport').onclick=()=>downloadCsv('top10_annuali',exportRows);
  renderPlot('bump',traces,{height:530,xaxis:{type:'category',categoryorder:'array',categoryarray:ys},yaxis:{title:'Posizione',range:[10.5,.5],dtick:1},margin:{l:65,r:15,t:15,b:55},legend:{orientation:'v',x:1.01,y:1,traceorder:'normal',font:{size:10}},showlegend:true});
  renderPlot('topVolume',valueTraces,{height:450,xaxis:{type:'category',categoryorder:'array',categoryarray:ys},yaxis:{title:metrics[m],hoverformat:metricHoverFormat(m)},legend:{orientation:'v',x:1.01,y:1,font:{size:10}}});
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
  try{if(state.tab===5){renderArtists();return;}const a=analyse(state.lo,state.hi);[renderOverview,renderTimeline,renderHabits,state.rankingView==='annual'?renderAnnualRankings:renderRankings,renderDiversity][state.tab](a);if(!a.total[0])$('status').textContent+=' Nessuna riproduzione nel periodo selezionato.';}
  catch(err){console.error(err);mount('<p class="error">Errore durante il calcolo: '+esc(err.message)+'</p>');}
}
function presetDates(){
  const custom=$('preset').value==='custom'; $('startWrap').hidden=$('endWrap').hidden=$('apply').hidden=!custom;$('reset').hidden=$('preset').value==='all';$('globalError').textContent='';
  const p=$('preset').value,y=Number($('year').value),mo=Number($('month').value);$('yearWrap').hidden=!['year','month'].includes(p);$('monthWrap').hidden=p!=='month';
  let lo=0,hi=lastIndex;
  if(p==='custom')return;
  if(p==='year'){[lo,hi]=boundYear(y,0,lastIndex);}
  if(p==='month'){const start=`${y}-${String(mo+1).padStart(2,'0')}-01`,last=new Date(Date.UTC(y,mo+1,0)).toISOString().slice(0,10);lo=Math.max(0,dayIndex(start));hi=Math.min(lastIndex,dayIndex(last));}
  if(lo>hi){$('globalError').textContent='Mese fuori dallo storico: scegli un altro mese.';return;}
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
presetDates();render();
