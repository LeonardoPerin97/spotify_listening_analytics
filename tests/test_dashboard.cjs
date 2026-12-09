// Verifiche numeriche in memoria, senza browser né dati personali.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../analytics_assets/dashboard.js'),'utf8');
const fake={addEventListener(){},setAttribute(){},querySelectorAll(){return [];},focus(){}};
const data={first:'2024-03-31',last:'2025-01-01',artists:['A','B','C'],tracks:[['a','A','A'],['b','B','B'],['c','C','C']],albums:[['A','A'],['B','B'],['C','C']],events:[[0,1,500000,2,2,2,0],[1,1,100000,0,0,0,1],[1,2,10000,1,1,1,1],[1,3,20000,1,1,1,1]]};
const ctx=vm.createContext({DATA:data,document:{getElementById(){return fake;}},assert});
vm.runInContext(source.slice(0,source.lastIndexOf('presetDates();render();')),ctx);
vm.runInContext(`
const a=analyse(0,lastIndex), groups=aggregateDays(a.daily,0,lastIndex,'quarter');
assert.equal([...groups.keys()].join(','),'2024 · T1,2024 · T2,2024 · T3,2024 · T4,2025 · T1');
assert.equal([...groups.values()].map(g=>g.days).join(','),'1,91,92,92,1');
assert.equal(groups.get('2024 · T2').v.join(','),'3,1,130000');
assert.equal(groups.get('2024 · T3').v.join(','),'0,0,0');
assert.equal(artistLeaders().ids.join(','),'2,0,1');
state.lo=1;state.hi=1;assert.equal(artistLeaders().ids.join(','),'0,1');
state.artistMetric=0;assert.equal(artistLeaders().ids.join(','),'1,0');
state.artistMetric=1;assert.equal(artistLeaders().ids.join(','),'0');
state.lo=2;state.hi=4;assert.equal(artistLeaders().ids.length,0);
`,ctx);
console.log('OK: trimestri, giorni parziali, periodi vuoti, graduatorie per periodo e indicatore.');

// Verifica il contenuto effettivo della Panoramica e la serie usata dal grafico.
const panels = new Map(), plots = new Map(), layouts = new Map();
const getPanel = id => {
  if (!panels.has(id)) panels.set(id, {id, ...fake});
  return panels.get(id);
};
ctx.document = {getElementById:getPanel};
ctx.window = {innerWidth:1280};
ctx.Plotly = {newPlot(node, traces, layout) {plots.set(node.id, traces);layouts.set(node.id, layout);}};
const run = expr => vm.runInContext(expr, ctx);
run('renderOverview(analyse(0, lastIndex))');
const overview = getPanel('panel').innerHTML;
assert.doesNotMatch(overview, /metà degli ascolti|Altri indicatori|<h3>Distribuzione per fascia/);
assert.match(overview, /Minuti ascoltati<\/span><b>11<\/b>/);
assert.match(overview, /<details[^>]*><summary>Mostra dati[\s\S]*?<table id="fasce_durata"[\s\S]*?<\/details>/);
assert.equal((overview.match(/<details/g) || []).length, 1);
assert.equal((overview.split('<div class="overview-secondary">')[0].match(/class="kpi"/g) || []).length, 6);
assert.equal((overview.split('<div class="overview-secondary">')[1].split('<div class="grid overview-charts">')[0].match(/class="kpi"/g) || []).length, 6);
assert.match(overview, /Durata mediana<\/span><b>1 min 00 s<\/b><\/div>/);
for (const label of ['Minimo','25° percentile','Mediana (50° percentile)','75° percentile',
                     '90° percentile','95° percentile','Massimo','Media','Deviazione standard (popolazione)']) {
  assert.ok(overview.includes('>'+label+'<'));
}
assert.deepEqual(Array.from(plots.get('hist')[0].y), [1,1,1,1]);
assert.deepEqual(Array.from(plots.get('hist')[0].customdata, bin => bin[0]), [0,15,90,495]);
assert.equal(plots.get('durationClasses')[0].y.join(','), '2,0,1,0,0,0,1');
run('state.timelineMetric=0; state.timelineAggregation="month"; state.timelineScale="daily"; renderTimeline(analyse(0, 3))');
assert.deepEqual(Array.from(plots.get('timeTrend')[0].y), [1,1]);
run('state.timelineScale="total"; renderTimeline(analyse(0, 3))');
assert.deepEqual(Array.from(plots.get('timeTrend')[0].y), [1,3]);
run('renderOverview(analyse(2, 4))');
assert.equal(plots.get('hist')[0].y.length, 0);
assert.match(getPanel('panel').innerHTML, /Durata mediana<\/span><b>—<\/b>/);
console.log('OK: distribuzione completa, istogramma, mediana, totali e medie su mesi parziali.');

// Le quote delle scoperte usano il totale distinto di ogni categoria e anno.
const diversityData = {
  ...data,
  artists:[...data.artists, 'D'],
  tracks:[...data.tracks, ['d','D','D'], ['e','E','D']],
  albums:[...data.albums, ['D','D']],
  events:[...data.events, [276,1,20000,0,0,0,2], [276,2,30000,3,3,3,2], [276,3,10000,4,3,3,2]]
};
const diversityContext = vm.createContext({DATA:diversityData, document:ctx.document, window:ctx.window, Plotly:ctx.Plotly});
const runDiversity = expression => vm.runInContext(expression, diversityContext);
runDiversity(source.slice(0,source.lastIndexOf('presetDates();render();')));
runDiversity('state.tab=3; render()');
assert.deepEqual(Array.from(plots.get('trackPlayDistribution')[0].x), [1,2]);
assert.deepEqual(Array.from(plots.get('trackPlayDistribution')[0].y), [3,2]);
assert.equal(plots.get('trackPlayDistribution')[0].y.reduce((sum, count) => sum + count, 0), 5);
assert.equal(plots.get('trackPlayDistribution')[0].x.reduce((sum, plays, i) => sum + plays * plots.get('trackPlayDistribution')[0].y[i], 0), 7);
assert.match(getPanel('panel').innerHTML, /<summary>Mostra dati[\s\S]*?<table id="distribuzione_ascolti_brani"/);
assert.ok(plots.get('richness').every(trace => trace.type === 'bar'));
assert.deepEqual(Array.from(plots.get('richness')[0].y), [3,2]);
assert.deepEqual(Array.from(plots.get('discovery')[0].y), [0,.5]);
assert.deepEqual(Array.from(plots.get('discovery')[1].y), [1,.5]);
getPanel('discoveryScale').onchange({target:{value:'count'}});
assert.deepEqual(Array.from(plots.get('discovery')[1].y), [3,1]);
getPanel('discoveryEntity').onchange({target:{value:'1'}});
assert.deepEqual(Array.from(plots.get('discovery'), t => t.y[1]), [1,0,2]);
getPanel('discoveryGrain').onchange({target:{value:'month'}});
assert.equal(plots.get('discovery')[0].x.at(-1),'2025-01');
getPanel('richnessEntity').onchange({target:{value:'2'}});
getPanel('richnessGrain').onchange({target:{value:'month'}});
assert.equal(plots.get('richness')[0].y.at(-1),2);
assert.equal(plots.get('jaccard')[0].z[0][1],1/4);
getPanel('jaccardEntity').onchange({target:{value:'1'}});
assert.equal(plots.get('jaccard')[0].z[0][1],1/5);
getPanel('discoveryEntity').onchange({target:{value:'0'}});
getPanel('discoveryScale').onchange({target:{value:'share'}});
runDiversity('state.lo=276; state.hi=276; state.diversityMetric=1; render()');
assert.match(getPanel('panel').innerHTML, /Nuovi artisti<\/span><b>1<\/b><small>su 2 artisti distinti/);
assert.match(getPanel('panel').innerHTML, /Nuovi brani<\/span><b>2<\/b><small>su 3 brani distinti/);
assert.match(getPanel('panel').innerHTML, /Nuovi album<\/span><b>1<\/b><small>su 2 album distinti/);
assert.equal(plots.get('discovery')[0].y[0], .5);
assert.deepEqual(Array.from(plots.get('trackPlayDistribution')[0].x), [1]);
assert.deepEqual(Array.from(plots.get('trackPlayDistribution')[0].y), [3]);
assert.equal(layouts.get('trackPlayDistribution').yaxis.hoverformat, ',.0f');
runDiversity('state.lo=2; state.hi=4; render()');
assert.ok(plots.get('discovery').every(trace => trace.y[0] === null));
assert.equal(plots.get('trackPlayDistribution')[0].x.length, 0);
assert.equal(plots.get('trackPlayDistribution')[0].y.length, 0);
assert.doesNotMatch(getPanel('panel').innerHTML, /NaN|Infinity|undefined/);
console.log('OK: barre della varietà, scoperte assolute e percentuali per categoria, primi ascolti e periodi vuoti.');

// I conteggi hanno tooltip interi, le medie mantengono la precisione decimale.
run('state.timelineMetric=0; state.timelineScale="total"; renderTimeline(analyse(0,3))');
assert.equal(layouts.get('timeTrend').yaxis.hoverformat, ',.0f');
assert.match(plots.get('rolling')[0].hovertemplate, /y:,\.0f/);
assert.match(plots.get('rolling')[1].hovertemplate, /y:,\.2f/);
assert.equal(layouts.get('annualMean').yaxis.hoverformat, ',.2f');
run('state.timelineScale="daily"; renderTimeline(analyse(0,3))');
assert.equal(layouts.get('timeTrend').yaxis.hoverformat, ',.2f');
run('state.habitsMetric=1; state.habitsScale="total"; renderHabits(analyse(0,3))');
assert.match(plots.get('heat')[0].hovertemplate, /z:,\.0f/);
assert.equal(layouts.get('weekday').yaxis.hoverformat, ',.0f');
assert.equal(layouts.get('hours').yaxis.hoverformat, ',.0f');
run('state.habitsScale="mean"; renderHabits(analyse(0,3))');
assert.match(plots.get('heat')[0].hovertemplate, /z:,\.2f/);
run('state.lo=0; state.hi=lastIndex; state.tab=4; state.rankingMetric=0; renderRankings(analyse(0,lastIndex))');
assert.match(plots.get('rankingChart')[0].hovertemplate, /x:,\.0f/);
run('state.rankingMetric=2; renderRankings(analyse(0,lastIndex))');
assert.match(plots.get('rankingChart')[0].hovertemplate, /x:,\.2f/);
run('state.rankingMetric=1; renderRankingEvolution(analyse(0,lastIndex))');
assert.equal(layouts.get('topVolume').yaxis.hoverformat, ',.0f');
run('state.artistMetric=0; renderArtistResults()');
assert.equal(layouts.get('artistTrend').yaxis.hoverformat, ',.0f');

// Pulsante e Invio passano dallo stesso submit dei moduli nativi.
run('state.rankingView="period"; renderRankings(analyse(0,lastIndex))');
let prevented = 0;
const submitEvent = {preventDefault(){prevented++;}};
getPanel('rankingSize').value = '2';
getPanel('rankingForm').onsubmit(submitEvent);
assert.equal(run('state.rankingSize'), 2);
assert.equal(plots.get('rankingChart')[0].x.length, 2);
getPanel('rankingSize').value = '2.5';
let invalidTopN = 0;
getPanel('rankingSize').reportValidity = () => invalidTopN++;
getPanel('rankingForm').onsubmit(submitEvent);
assert.equal(run('state.rankingSize'), 2);
assert.equal(invalidTopN, 1);
assert.equal(prevented, 2);

const keyboardContext = vm.createContext({DATA:data, document:ctx.document, window:ctx.window, Plotly:ctx.Plotly});
const runKeyboard = expression => vm.runInContext(expression, keyboardContext);
runKeyboard(source.slice(0,source.lastIndexOf('presetDates();render();')));
getPanel('preset').value = 'custom';
getPanel('start').value = '2024-04-01';
getPanel('end').value = '2024-04-03';
getPanel('periodForm').onsubmit(submitEvent);
assert.equal(runKeyboard('[state.lo,state.hi].join()'), '1,3');
getPanel('end').value = '2024-03-31';
getPanel('periodForm').onsubmit(submitEvent);
assert.equal(runKeyboard('[state.lo,state.hi].join()'), '1,3');
assert.match(getPanel('globalError').textContent, /Periodo non valido/);
getPanel('end').value = '2024-04-04';
getPanel('periodForm').onsubmit(submitEvent);
assert.equal(runKeyboard('[state.lo,state.hi].join()'), '1,4');
assert.equal(getPanel('globalError').textContent, '');
getPanel('preset').value = 'year';
getPanel('year').value = '2024';
getPanel('periodForm').onsubmit(submitEvent);
assert.equal(runKeyboard('[state.lo,state.hi].join()'), '0,275');
assert.equal(prevented, 6);
getPanel('nextPeriod').onclick();
assert.equal(getPanel('year').value,'2025');
assert.equal(getPanel('nextPeriod').disabled,true);
getPanel('preset').value = 'month';
getPanel('month').value = '0';
getPanel('preset').onchange();
getPanel('prevPeriod').onclick();
assert.equal(getPanel('year').value,'2024');
assert.equal(getPanel('month').value,'11');
assert.equal(getPanel('start').value,'2024-12-01');
getPanel('nextPeriod').onclick();
assert.equal(getPanel('end').value,'2025-01-01');
getPanel('year').value = '2024';
getPanel('month').value = '0';
getPanel('year').onchange();
assert.equal(getPanel('month').value,'2');
assert.equal(getPanel('prevPeriod').disabled,true);
const template = fs.readFileSync(path.join(__dirname,'../analytics_assets/dashboard.html'),'utf8');
assert.match(template, /<form id="periodForm"/);
assert.match(template, /id="apply" type="submit"/);
assert.match(template, /id="reset" type="button"/);
assert.match(source, /<form id="rankingForm"/);
assert.match(source, /id="applyRankingSize" type="submit"/);
console.log('OK: moduli di aggiornamento, validazione e tooltip di conteggi e medie.');

// Gli attributi HTML e i nomi dataset restano allineati dopo le rinomine.
const interfaceNodes = new Map();
const getInterfaceNode = id => {
  if (!interfaceNodes.has(id)) interfaceNodes.set(id, {
    id,
    listeners: new Map(),
    addEventListener(type, handler) {
      const callbacks = this.listeners.get(type) || [];
      callbacks.push(handler);
      this.listeners.set(type, callbacks);
    },
    setAttribute(){},
    querySelectorAll(){return [];},
    querySelector(){return {focus(){}};},
    focus(){}
  });
  return interfaceNodes.get(id);
};
const interfaceContext = vm.createContext({
  DATA:data,
  document:{getElementById:getInterfaceNode, querySelectorAll(){return [];}},
  window:{innerWidth:1280, scrollTo(){}},
  Plotly:ctx.Plotly
});
const runInterface = expression => vm.runInContext(expression, interfaceContext);
runInterface(source.slice(0,source.lastIndexOf('presetDates();render();')));
runInterface('state.tab=4; render()');
assert.match(getInterfaceNode('panel').innerHTML, /data-ranking-view="evolution"/);
function selectRankingView(view) {
  const event = {target:{closest(selector) {
    return selector === '[data-ranking-view]' ? {dataset:{rankingView:view}} : null;
  }}};
  for (const listener of getInterfaceNode('panel').listeners.get('click')) listener(event);
}
selectRankingView('evolution');
assert.equal(runInterface('state.rankingView'), 'evolution');
assert.match(getInterfaceNode('panel').innerHTML, /Top 10 per ciascun anno/);
selectRankingView('period');
assert.equal(runInterface('state.rankingView'), 'period');
assert.match(getInterfaceNode('panel').innerHTML, /Dettaglio della classifica/);
getInterfaceNode('preset').value = 'all';
for (let tab = 0; tab < 6; tab++) {
  runInterface('goToTab('+tab+')');
  assert.equal(getInterfaceNode('rangeInfo').hidden, false);
  assert.match(getInterfaceNode('rangeInfo').textContent, /2024.*2025/);
}
getInterfaceNode('preset').value = 'custom';
runInterface('state.lo=1;state.hi=3;goToTab(4)');
assert.equal(getInterfaceNode('rangeInfo').hidden, false);
assert.match(getInterfaceNode('rangeInfo').textContent, /3 giorni/);
console.log('OK: nomi delle sezioni e cambio di vista delle classifiche.');
console.log('OK: intervallo sempre visibile e distribuzione dei conteggi per brano.');

// Profili e sessioni: nel filtro i co-ascolti contano una volta per sessione.
runDiversity('state.lo=0; state.hi=lastIndex; state.profileArtist=0; state.artistView="profile"; state.tab=5; render()');
assert.match(getPanel('panel').innerHTML,/Artisti nelle stesse sessioni/);
assert.equal(runDiversity('profileStats(analyse(0,lastIndex),0).sessions.size'),2);
assert.equal(runDiversity('JSON.stringify(profileStats(analyse(0,lastIndex),0).peers)'),'[[1,1],[3,1]]');
assert.equal(runDiversity('profileStats(analyse(0,0),0).peers.length'),0);
assert.deepEqual(Array.from(plots.get('profileYears')[0].y),[100000/3600000,20000/3600000]);
runDiversity('state.lo=1;state.hi=1;state.profileArtist=2;render()');
assert.match(getPanel('status').textContent,/Nessuna riproduzione/);
assert.doesNotMatch(getPanel('panel').innerHTML,/NaN|undefined|Infinity/);

// Un nuovo brano di un artista già sentito nello stesso mese prima del filtro.
const classifiedData = {...data,tracks:[...data.tracks,['d','D','A']],events:[
  [0,1,1000,0,0,0,0],[1,1,1000,2,2,2,1],[2,1,1000,0,0,0,2],
  [2,1,1000,3,0,0,2],[2,1,1000,1,1,1,2],[2,1,1000,1,1,1,2]
]};
const classified = vm.createContext({DATA:classifiedData, document:ctx.document, window:ctx.window, Plotly:ctx.Plotly});
vm.runInContext(source.slice(0,source.lastIndexOf('presetDates();render();')),classified);
assert.equal(vm.runInContext('discoveryBreakdown(entityPeriods(analyse(2,2),1,"month")[0],1).join()',classified),'1,1,1');

// Per ogni periodo il denominatore include anche chi rimane fuori Top 10.
const names = Array.from({length:12},(_,i) => 'Nome '+i);
const rankData = {...data, artists:names, events:names.map((_,i) => [0,1,1000,0,i,0,0]).concat([[1,1,2000,0,11,0,1]])};
const rankCtx = vm.createContext({DATA:rankData,document:ctx.document,window:ctx.window,Plotly:ctx.Plotly});
vm.runInContext(source.slice(0,source.lastIndexOf('presetDates();render();')),rankCtx);
vm.runInContext('state.rankingGrain="month"; state.rankingMetric=0; renderRankingEvolution(analyse(0,40))',rankCtx);
const shares=plots.get('topShare');
assert.equal(shares.at(-1).y[0],2/12);
assert.equal(shares[0].y[1],1);
assert.ok(shares.every(t => t.y[2]===null));
assert.ok(Math.abs(shares.reduce((sum,t) => sum+t.y[0],0)-1)<1e-12);
assert.match(getPanel('panel').innerHTML,/Top 10 per ciascun mese/);
console.log('OK: profili artista, sessioni condivise, scoperte per tipo e quote mensili sul totale.');
