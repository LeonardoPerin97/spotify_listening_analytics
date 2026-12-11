/* Navigazione, filtri generali e metodologia. */
function render(){
  $('tabs').querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-selected',String(i===state.tab)));
  $('viewTitle').textContent=viewTitles[state.tab];
  $('rangeInfo').hidden=false;
  $('rangeInfo').textContent=compactPeriodName(state.lo,state.hi);
  $('rangeDays').textContent=fmt(state.hi-state.lo+1)+' giorni';
  syncPeriodApply();
  $('panel').setAttribute('aria-labelledby','tab-'+state.tab);
  $('tabs').querySelectorAll('button').forEach((b,i)=>b.tabIndex=i===state.tab?0:-1);
  $('status').textContent='';
  try {
    if (state.tab === 5) {
      if (state.artistView === 'profile') renderArtistProfile();
      else if (state.artistView === 'patterns') renderArtistPatterns(analyse(state.lo,state.hi));
      else renderArtists();
      return;
    }
    const a=analyse(state.lo,state.hi);
    [renderOverview,renderTimeline,renderHabits,renderDiversity,state.rankingView==='evolution'?renderRankingEvolution:renderRankings][state.tab](a);
    if(!a.total[0]) $('status').textContent='Nessuna riproduzione nel periodo selezionato.';
  }
  catch(err){console.error(err);mount('<p class="error">Errore durante il calcolo: '+esc(err.message)+'</p>');}
}
function presetDates(){
  const custom=$('preset').value==='custom'; $('startWrap').hidden=$('endWrap').hidden=$('apply').hidden=!custom;$('reset').hidden=$('preset').value==='all';$('globalError').textContent='';
  const p = $('preset').value, y = Number($('year').value);
  const stepping = p === 'year' || p === 'month';
  $('yearWrap').hidden = $('periodSteps').hidden = !stepping;
  $('monthWrap').hidden = p !== 'month';
  let lo=0, hi=lastIndex;
  if (p === 'custom') { syncPeriodApply(); return; }
  if (stepping) {
    [lo, hi] = boundYear(y, 0, lastIndex);
    if (p === 'month') {
      const first = calendar[lo].month, last = calendar[hi].month;
      const month = Math.min(last, Math.max(first, Number($('month').value)));
      $('month').innerHTML = monthNames.map((label, i) => i >= first && i <= last ? `<option value="${i}">${label}</option>` : '').join('');
      $('month').value = String(month);
      lo = Math.max(lo, dayIndex(new Date(Date.UTC(y, month, 1)).toISOString().slice(0,10)));
      hi = Math.min(hi, dayIndex(new Date(Date.UTC(y, month + 1, 0)).toISOString().slice(0,10)));
    }
    $('prevPeriod').disabled = lo === 0;
    $('nextPeriod').disabled = hi === lastIndex;
  }
  $('globalError').textContent='';$('start').value=iso(lo);$('end').value=iso(hi);
  syncPeriodApply();
}
function syncPeriodApply() {
  const unchanged = $('start').value===iso(state.lo) && $('end').value===iso(state.hi);
  $('apply').disabled = $('preset').value!=='custom' || unchanged;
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
$('month').innerHTML=monthNames.map((m,i)=>`<option value="${i}">${m}</option>`).join('');$('month').value=String(calendar.at(-1).month);
for (const id of ['start','end']) {
  $(id).min=DATA.first;
  $(id).max=DATA.last;
  $(id).oninput=$(id).onchange=()=>{ $('preset').value='custom'; presetDates(); };
}
function applyPreset(){presetDates();if($('preset').value!=='custom'&&!$('globalError').textContent){[state.lo,state.hi]=validateRange($('start').value,$('end').value);render();}}
function stepPeriod(direction) {
  const day = direction < 0 ? state.lo - 1 : state.hi + 1;
  if (!calendar[day]) return;
  $('year').value = String(calendar[day].year);
  if ($('preset').value === 'month') {
    // Ricrea le opzioni prima di selezionare un mese dell'anno adiacente.
    $('month').innerHTML = monthNames.map((label, i) => `<option value="${i}">${label}</option>`).join('');
    $('month').value = String(calendar[day].month);
  }
  applyPreset();
}
$('prevPeriod').onclick = () => stepPeriod(-1);
$('nextPeriod').onclick = () => stepPeriod(1);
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
