// Un solo intervallo selezionato. Il filtro globale e la sua cache non cambiano.
function labelPeak(trace) {
  const peak = Math.max(...trace.y);
  if (!peak) return;
  const i = trace.y.indexOf(peak);
  trace.text = trace.y.map((v,j) => i === j ? (v < 1 ? f2(v) : fmt(v)) : '');
  trace.textposition = 'outside';
  trace.textfont = { color:'#075d2e', size:13 };
  trace.cliponaxis = false;
  trace.textangle = 0;
  trace.constraintext = 'none';
}
function intervalData(group, grain, metric) {
  const {lo, hi} = group, a = analyse(lo, hi, true);
  const step = {year:'month',quarter:'month',month:'day',week:'day',day:'hour'}[grain];
  let labels, vectors;
  if (step === 'hour') {
    labels = Array.from({length:24}, (_,h) => String(h).padStart(2,'0')+':00');
    vectors = a.heat[calendar[lo].wd];
  } else {
    const data = aggregateDays(a.daily,lo,hi,step);
    labels = [...data.values()].map(g=>step === 'month' ? monthNames[calendar[g.lo].month] : humanDate.format(dateOf(g.lo)));
    vectors = [...data.values()].map(g=>g.v);
  }
  const trace = bar(labels,vectors.map(v=>value(v,metric)),metrics[metric]);
  trace.hovertemplate = '%{x}<br>%{y:'+metricHoverFormat(metric)+'} '+unitFor(metric)+'<extra></extra>';
  labelPeak(trace);
  return {a,trace,step,vectors};
}
function drawTimeline(groups, grain, m, avg, unit) {
  const intervals = [...groups.values()];
  const i = Math.min(state.detailIndex ?? intervals.length - 1, intervals.length - 1);
  const outline = index => intervals.map((_,j)=>j === index ? 2 : 0);
  const main = seriesTrace(groups,grain,m,avg,'bar');
  main.marker.line = {color:'#064e2d', width:outline(i)};
  if (intervals.length * 62 <= $('timeTrend').clientWidth - 60) {
    main.text = main.y.map(v=>avg || (v > 0 && v < 1) ? f1(v) : fmt(v));
    main.textposition = 'outside';
    main.cliponaxis = false;
    main.textangle = 0;
  }
  renderPlot('timeTrend',[main], {
    height:groups.size > 25 ? 330 : 280,
    margin:{t:28},
    bargap:groups.size <= 16 ? .34 : .15,
    xaxis:{rangeslider:{visible:groups.size > 25,thickness:.13}},
    yaxis:{title:unit,rangemode:'tozero'},
  });
  const panel = $('timeDetail');
  function show(index, focus) {
    if (!intervals[index]) return;
    if (state.detailIndex !== index && focus !== 'initial')
      Plotly.restyle($('timeTrend'), {'marker.line.width':[outline(index)]}, [0]);
    state.detailIndex = index;
    const group = intervals[index], {lo,hi} = group;
    const {a,trace,step,vectors} = intervalData(group,grain,m);
    const active = a.daily.filter(v=>v[0]).length;
    const stats = [[metrics[m],labelValue(value(a.total,m),m)]];
    if (grain !== 'day') stats.push(['Media al giorno',f1(value(a.total,m)/group.days)],['Giorni attivi',fmt(active)+' su '+fmt(group.days)]);
    else stats.push(['Artisti distinti',fmt(a.maps[0].size)],['Brani distinti',fmt(a.maps[1].size)]);
    const title = compactPeriodName(lo,hi), axis = {hour:'Ora',day:'Giorno',month:'Mese'}[step];
    if ($('detailPlot')) Plotly.purge($('detailPlot'));
    const controls = stepButtons('interval','Intervallo',index,intervals.length);
    panel.innerHTML = `<div class="card interval-summary"><div class="heading-row"><h3 aria-live="polite">${title}</h3>${controls}</div>
      ${smallStats(stats)}<p class="note">${esc(metrics[m])} per ${axis.toLowerCase()}</p>${plotBox('detailPlot')}
      ${dataTable('dettaglio_intervallo',[axis,...metrics],vectors.map((v,j)=>[trace.x[j],...displayVec(v)]),metrics[m],{lo,hi})}</div>` + topFive(a,false);
    panel.querySelectorAll('[data-table]').forEach(fillTable);
    renderPlot('detailPlot',[trace], {
      height:235, margin:{l:42,r:16,b:48,t:28}, yaxis:{rangemode:'tozero'},
      xaxis:{nticks: $('detailPlot').clientWidth < 390 ? 5 : 8},
    });
    $('intervalPrev').onclick=()=>show(index-1,'intervalPrev');
    $('intervalNext').onclick=()=>show(index+1,'intervalNext');
    if (focus && focus !== 'initial') {
      const button = $(focus);
      (button.disabled ? $(index ? 'intervalPrev':'intervalNext') : button).focus({preventScroll:true});
    }
  }
  $('timeTrend').on('plotly_click',event=>show(event.points[0]?.pointNumber));
  show(i,'initial');
}
