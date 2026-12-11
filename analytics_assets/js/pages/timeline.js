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
