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

function mount(html){for(const node of $('panel').querySelectorAll('.js-plotly-plot'))Plotly.purge(node);$('panel').innerHTML=html;}
function bind(id, prop, cast = value => value) {
  $(id).onchange = event => {
    state[prop] = cast(event.target.value);
    render();
    $(id).focus({preventScroll:true});
  };
}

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
