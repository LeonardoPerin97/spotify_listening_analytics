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
