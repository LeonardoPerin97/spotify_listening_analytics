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
