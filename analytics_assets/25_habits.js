function habitStats(a, m) {
  const occasions = Array(7).fill(0);
  for (let i=a.lo; i<=a.hi; i++) occasions[calendar[i].wd]++;
  const heat = a.heat.map((row,d)=>row.map(v=>occasions[d] ? value(v,m)/occasions[d] : null));
  const weekday = heat.map((row,d)=>occasions[d] ? row.reduce((sum,n)=>sum+n,0) : null);
  const hours = Array.from({length:24},(_,h)=>a.heat.reduce((sum,row)=>sum+value(row[h],m),0)/a.daily.length);
  const dayParts = [
    ['Mattina','06–12','rise',6], ['Pomeriggio','12–18','sun',12],
    ['Sera','18–24','set',18], ['Notte','00–06','moon',0],
  ].map(([label,range,icon,h])=>{
    const avg=hours.slice(h,h+6).reduce((s,n)=>s+n,0);
    return {label,range,icon,avg,share:a.total[m] ? avg*a.daily.length/value(a.total,m) : null};
  });
  return {occasions,heat,weekday,hours,dayParts};
}
function heatColour(ratio) {
  const stops=[[234,246,238],[191,231,205],[103,199,139],[22,136,68],[5,81,44]];
  const v=Math.min(1,ratio)*4, i=Math.min(3,Math.floor(v));
  return 'rgb('+stops[i].map((c,k)=>Math.round(c+(stops[i+1][k]-c)*(v-i))).join(',')+')';
}

// Mappa e medie marginali condividono le coordinate, anche nel PNG.
function drawHoursMap(heat, weekday, unit) {
  const node=$('heat'), width=node.clientWidth, narrow=width<620;
  const left=narrow ? 23 : 38, top=narrow ? 28 : 2;
  const pitch=narrow ? 22 : 34, height=narrow ? 663 : 306;
  const cell=(width-left-(narrow?0:Math.min(186,width*.21)))/(narrow?7:24);
  const max=Math.max(...heat.flat()), high=Math.max(...weekday);
  const text=(x,y,s,anchor='middle',size=12)=>`<text x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}">${esc(s)}</text>`;
  const rect=(x,y,w,h,fill,inner='')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(5,h/2)}" fill="${fill}">${inner}</rect>`;
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="system-ui,sans-serif" fill="#43574b" role="img" aria-label="Media per giorno e ora">`;
  for (let h=0;h<24;h++)
    svg+=text(narrow?9:left+(h+.5)*cell,narrow?top+h*pitch+14:257,String(h).padStart(2,'0'),'middle',narrow||cell<22 ? 10 : 12);
  for (let d=0;d<7;d++) {
    const y=top+d*pitch, center=left+(d+.5)*cell;
    svg+=text(narrow?center:0,narrow?18:y+21,days[d],narrow?'middle':'start',narrow?11:14);
    for(let h=0;h<24;h++){
      const n=heat[d][h];
      const tip=days[d]+' · '+String(h).padStart(2,'0')+':00 · '+(n==null?'Giorno assente':f2(n)+' '+unit);
      svg+=rect(left+(narrow?d:h)*cell+1.5,top+(narrow?h:d)*pitch+1.5,cell-3,pitch-3,
        n==null ? '#fff':heatColour(n/(max||1)),`<title>${esc(tip)}</title>`);
    }
    const ratio=weekday[d]/(high||1), valueText=f1(weekday[d]);
    if(narrow){
      svg+=rect(center-8,564,16,30,'#e7efe9')+rect(center-8,594-30*ratio,16,30*ratio,barFill);
      svg+=text(center,609,valueText,'middle',Math.min(11,cell/Math.max(3,valueText.length*.63)));
    }else{
      const start=left+24*cell+15, barWidth=width-start-62;
      svg+=rect(start,y+14,barWidth,6,'#e7efe9')+rect(start,y+14,barWidth*ratio,6,barFill);
      svg+=text(width-2,y+21,valueText,'end',13);
    }
  }
  svg+=text(narrow?width/2:width-2,narrow?626:257,unit,narrow?'middle':'end',11);
  const x=width/2;
  svg+=text(x-83,height-9,'0','end');
  for(let i=0;i<8;i++) svg+=rect(x-74+i*19,height-20,16,12,heatColour(i/7));
  svg+=text(x+85,height-9,f2(max),'start');
  svg+='</svg>';
  node.innerHTML=svg;
  node.exportSvg=()=> 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg.replace(`width="${width}" height="${height}"`,
    `width="${width*2}" height="${height*2}" viewBox="0 0 ${width} ${height}"`));
  $('data-giorni_ore').nextElementSibling.insertAdjacentHTML('beforeend','<button data-png="heat" aria-label="Scarica PNG · Ascolti per giorno e ora">PNG ↓</button>');
  const readout=$('heatValue');
  node.querySelectorAll('rect:has(title)').forEach(r=>{
    r.onpointerenter=r.onclick=()=>{readout.textContent=r.textContent;};
  });
  node.onpointerleave=()=>{readout.textContent='';};
}
function renderHabits(a) {
  const m=state.habitsMetric, {occasions,heat,weekday,hours,dayParts}=habitStats(a,m);
  const unit=metrics[m]+' / giorno', labels=hours.map((_,i)=>String(i).padStart(2,'0')+':00');
  const grid=`<div class="card wide">
    <div class="heading-row"><h3>Ascolti per giorno e ora</h3>${labelledSelect('habitsMetric','Indicatore',metricOptions,m)}</div>
    <div id="heat" aria-label="Ascolti per giorno e ora"></div><div id="heatValue" class="small"></div>
    ${dataTable('giorni_ore',['Ora',...days],labels.map((h,i)=>[h,...heat.map(r=>f2(r[i]))]),unit)}
    ${table('giorni_settimana',['Giorno','Occorrenze',unit],days.map((d,i)=>[d,occasions[i],f2(weekday[i])]),{summary:'Medie per giorno della settimana',title:unit})}
  </div>`;
  const max=Math.max(...dayParts.map(d=>d.avg));
  const bands=card('Fasce orarie',dayParts.map(d=>`<div class="part-row">
    <span class="icon-tile">${outlineIcon(d.icon)}</span><div>
      <div class="heading-row"><span><strong>${d.label}</strong> <small>${d.range}</small></span><span class="small">${f1(d.avg)} ${unitFor(m)} · ${pct(d.share)}</span></div>
      ${greenBar(d.avg/(max||1))}</div></div>`).join('') +
      dataTable('fasce_orarie',['Fascia','Ore',unit,'Quota'],dayParts.map(d=>[d.label,d.range,f2(d.avg),pct(d.share)]),unit),
      false,'Media giornaliera e quota sul totale del periodo.');
  const hourly=card('Ora del giorno',plotBox('hours')+
    dataTable('ore',['Ora',unit],hours.map((v,i)=>[labels[i],f2(v)]),unit),false,'Media per fascia oraria su tutti i giorni.');
  mount('<div class="grid habits-grid">'+grid+bands+hourly+'</div><div id="patterns"></div>');
  bind('habitsMetric','habitsMetric',Number);
  drawHoursMap(heat,weekday,unit);
  const t=bar(labels.map(h=>h.slice(0,2)),hours,unit);
  t.hovertemplate='%{x}:00 · %{y:,.2f}<extra>'+unit+'</extra>';
  labelPeak(t);
  renderPlot('hours',[t],{height:245,margin:{t:28,l:40,b:34},xaxis:{dtick:$('hours').clientWidth<420?4:2},yaxis:{rangemode:'tozero'}});
  renderArtistPatterns(a);
}
