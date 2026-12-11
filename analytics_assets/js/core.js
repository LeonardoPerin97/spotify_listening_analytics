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
const monthNames = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
const months = monthNames.map(name=>name.slice(0,3));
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
