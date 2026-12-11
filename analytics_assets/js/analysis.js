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
const longDate = new Intl.DateTimeFormat('it-IT',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const longMonth = new Intl.DateTimeFormat('it-IT',{month:'long',year:'numeric',timeZone:'UTC'});
function periodName(lo,hi){return humanDate.format(dateOf(lo))+' – '+humanDate.format(dateOf(hi));}
function compactPeriodName(lo,hi) {
  return longDate.formatRangeToParts(dateOf(lo),dateOf(hi))
    .map(part=>part.type==='day'?String(Number(part.value)):part.value).join('');
}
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

function quantile(sorted,p){if(!sorted.length)return null;const idx=(sorted.length-1)*p,i=Math.floor(idx);return sorted[i]+(sorted[Math.min(i+1,sorted.length-1)]-sorted[i])*(idx-i);}
function duration(s){if(s==null)return '—';const n=Math.round(s);return `${Math.floor(n/60)} min ${String(n%60).padStart(2,'0')} s`;}
function displayVec(v){return [fmt(v[0]),fmt(v[1]),f1(v[2]/60000)];}

/* Classifiche. Si ordina sempre sul valore originale, non arrotondato. */
function ranking(map,e,m,n){return [...map].filter(([,v])=>v[m]>0).sort((x,y)=>y[1][m]-x[1][m]||getLabel(e,x[0]).localeCompare(getLabel(e,y[0]),'it')||x[0]-y[0]).slice(0,n);}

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

function validateRange(start,end){const l=dayIndex(start),h=dayIndex(end);return Number.isInteger(l)&&Number.isInteger(h)&&l>=0&&h<=lastIndex&&l<=h?[l,h]:null;}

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
