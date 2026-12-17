// L'ordine di navigazione e le funzioni delle viste sono definiti qui.
const sections = [
  ['overview', 'Panoramica', 'Panoramica', renderOverview],
  ['timeline', 'Nel tempo', 'Ascolti nel tempo', (a) => state.timelineView === 'general' ? renderTimeline(a) : renderArtists()],
  ['habits', 'Abitudini', 'Abitudini di ascolto', renderHabits],
  ['diversity', 'Diversità', 'Diversità e scoperta', renderDiversity],
  ['ranking', 'Classifiche', 'Classifiche', renderRankings],
  ['artists', 'Artisti', 'Artisti', renderArtistProfile],
].map(([key, label, title, draw]) => ({ key, label, title, draw }));
const tabNames = sections.map((x) => x.label);
const sectionId = (key) => sections.findIndex((x) => x.key === key);
function presetDates() {
  const custom = $('preset').value === 'custom';
  $('startWrap').hidden = $('endWrap').hidden = $('apply').hidden = !custom;
  $('reset').hidden = $('preset').value === 'all';
  $('globalError').textContent = '';
  const p = $('preset').value,
    y = Number($('year').value);
  const stepping = p === 'year' || p === 'month';
  $('yearWrap').hidden = $('periodSteps').hidden = !stepping;
  $('monthWrap').hidden = p !== 'month';
  let lo = 0,
    hi = lastIndex;
  if (p === 'custom') {
    syncPeriodApply();
    return;
  }
  if (stepping) {
    [lo, hi] = boundYear(y, 0, lastIndex);
    if (p === 'month') {
      const first = calendar[lo].month,
        last = calendar[hi].month;
      const month = Math.min(last, Math.max(first, Number($('month').value)));
      $('month').innerHTML = monthNames
        .map((label, i) => (i >= first && i <= last ? `<option value="${i}">${label}</option>` : ''))
        .join('');
      $('month').value = String(month);
      lo = Math.max(lo, dayIndex(new Date(Date.UTC(y, month, 1)).toISOString().slice(0, 10)));
      hi = Math.min(hi, dayIndex(new Date(Date.UTC(y, month + 1, 0)).toISOString().slice(0, 10)));
    }
    $('prevPeriod').disabled = lo === 0;
    $('nextPeriod').disabled = hi === lastIndex;
  }
  $('globalError').textContent = '';
  $('start').value = iso(lo);
  $('end').value = iso(hi);
  syncPeriodApply();
}
$('tabs').innerHTML = tabNames
  .map(
    (name, i) =>
      `<button id="tab-${i}" role="tab" aria-controls="panel" aria-selected="${i === 0}" data-tab="${i}">
    <i class="nav-icon icon-${i}" aria-hidden="true"></i>${esc(name)}</button>`,
  )
  .join('');
$('tabs').onclick = (event) => {
  const button = event.target.closest('[data-tab]');
  if (button) goToTab(Number(button.dataset.tab));
};
$('tabs').onkeydown = (event) => {
  const last = tabNames.length - 1;
  const next = {
    ArrowDown: (state.tab + 1) % tabNames.length,
    ArrowRight: (state.tab + 1) % tabNames.length,
    ArrowUp: (state.tab + last) % tabNames.length,
    ArrowLeft: (state.tab + last) % tabNames.length,
    Home: 0,
    End: last,
  };
  if (!Object.hasOwn(next, event.key)) return;
  event.preventDefault();
  goToTab(next[event.key], true);
};
if (typeof window !== 'undefined' && window.matchMedia) {
  const railLayout = window.matchMedia('(min-width: 951px)');
  const setOrientation = () =>
    $('tabs').setAttribute('aria-orientation', railLayout.matches ? 'vertical' : 'horizontal');
  setOrientation();
  railLayout.addEventListener('change', setOrientation);
}
$('year').innerHTML = fullYears.map((y) => `<option value="${y}">${y}</option>`).join('');
$('year').value = String(fullYears.at(-1));
$('month').innerHTML = monthNames.map((m, i) => `<option value="${i}">${m}</option>`).join('');
$('month').value = String(calendar.at(-1).month);
for (const id of ['start', 'end']) {
  $(id).min = DATA.first;
  $(id).max = DATA.last;
  $(id).oninput = $(id).onchange = () => {
    $('preset').value = 'custom';
    presetDates();
  };
}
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
$('preset').onchange = $('year').onchange = $('month').onchange = applyPreset;
$('periodForm').onsubmit = (event) => {
  event.preventDefault();
  if ($('preset').value !== 'custom') {
    applyPreset();
    return;
  }
  const range = validateRange($('start').value, $('end').value);
  if (!range) {
    $('globalError').textContent =
      'Periodo non valido. La data finale deve essere uguale o successiva a quella iniziale.';
    return;
  }
  [state.lo, state.hi] = range;
  $('globalError').textContent = '';
  render();
};
$('reset').onclick = () => {
  $('preset').value = 'all';
  presetDates();
  state.lo = 0;
  state.hi = lastIndex;
  render();
};
const jumpToPatterns = typeof window !== 'undefined' && window.location?.hash === '#intensita-e-costanza';
if (jumpToPatterns) state.tab = sectionId('habits');
let returnPoint = null,
  appliedKey = '',
  resizeTimer;
function syncPeriodApply() {
  const changed =
    $('preset').value === 'custom' &&
    ($('start').value !== iso(state.lo) || $('end').value !== iso(state.hi));
  $('apply').disabled = !changed;
  $('draftInfo').hidden = $('cancelDates').hidden = !changed;
}
function applyPreset() {
  presetDates();
  if ($('preset').value === 'custom') return;
  [state.lo, state.hi] = validateRange($('start').value, $('end').value);
  render();
}
$('cancelDates').onclick = () => {
  $('start').value = iso(state.lo);
  $('end').value = iso(state.hi);
  presetDates();
  $('start').focus();
};
function syncMonth() {
  const c = calendar[state.hi];
  $('year').value = String(c.year);
  $('month').innerHTML = monthNames.map((m, i) => `<option value="${i}">${m}</option>`).join('');
  $('month').value = String(c.month);
}
// Un cambio di filtro può precedere l'evento toggle del browser.
function syncDetails() {
  for (const node of $('panel').querySelectorAll('details[id]')) {
    if (node.open) expanded.add(node.id);
    else expanded.delete(node.id);
  }
}
function render(restoring = false) {
  if (!restoring) syncDetails();
  const key = state.lo + '-' + state.hi;
  if (appliedKey !== key) {
    appliedKey = key;
    state.detailIndex = null;
    state.findsYear = '';
    state.findsPage = 0;
    if ($('preset').value === 'custom') syncMonth();
  }
  datasets.clear();
  $('tabs')
    .querySelectorAll('button')
    .forEach((b, i) => {
      b.setAttribute('aria-selected', String(i === state.tab));
      b.tabIndex = i === state.tab ? 0 : -1;
    });
  $('panel').setAttribute('aria-labelledby', 'tab-' + state.tab);
  $('viewTitle').textContent = sections[state.tab].title;
  const n = state.hi - state.lo + 1;
  $('rangeInfo').textContent = compactPeriodName(state.lo, state.hi);
  $('rangeDays').textContent = fmt(n) + (n === 1 ? ' giorno' : ' giorni');
  $('quickPeriod').textContent =
    $('rangeInfo').textContent + ' · ' + $('rangeDays').textContent + '　 Modifica';
  syncPeriodApply();
  $('status').textContent = '';
  try {
    const a = analyse(state.lo, state.hi);
    if (!a.total[0] && state.tab !== sectionId('artists')) {
      mount(empty('Nessuna riproduzione nel periodo selezionato.'));
      return;
    }
    sections[state.tab].draw(a);
  } catch (err) {
    console.error(err);
    mount('<p class="error" role="alert">Calcolo non riuscito. ' + esc(err.message) + '</p>');
  }
}
function goToTab(index, focusTab = false, keep = false) {
  if (!keep) returnPoint = null;
  state.tab = index;
  render();
  if (focusTab) $('tab-' + index).focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function remember() {
  syncDetails();
  const focus = document.activeElement,
    scope = $('panel');
  return {
    label: state.tab === sectionId('artists') ? 'Scheda artista' :
      state.tab === sectionId('timeline') && state.timelineView === 'comparison' ? 'Confronto tra artisti' :
      tabNames[state.tab],
    state: structuredClone(state),
    y: scrollY,
    focus: [...scope.querySelectorAll('button')].indexOf(focus),
    previous: returnPoint,
    priorOpen: [...expanded],
    scroll: [...scope.querySelectorAll('.tablewrap,.plot-scroll')].map((n) => [
      n.scrollTop,
      n.scrollLeft,
      n.querySelector('tbody')?.rows.length,
    ]),
    form: ['preset', 'year', 'month', 'start', 'end'].map((k) => $(k).value),
  };
}
function restore() {
  const point = returnPoint;
  if (!point) return;
  returnPoint = point.previous;
  Object.assign(state, point.state);
  const [mode, y, m, start, end] = point.form;
  $('preset').value = mode;
  $('year').value = y;
  $('month').innerHTML = monthNames.map((name, i) => `<option value="${i}">${name}</option>`).join('');
  $('month').value = m;
  $('start').value = start;
  $('end').value = end;
  presetDates();
  expanded.clear();
  point.priorOpen.forEach((k) => expanded.add(k));
  appliedKey = state.lo + '-' + state.hi;
  render(true);
  $('panel')
    .querySelectorAll('.tablewrap,.plot-scroll')
    .forEach((n, i) => {
      const [t, l, count] = point.scroll[i] || [0, 0];
      if (count) n.ensureRows?.(count);
      n.scrollTop = t;
      n.scrollLeft = l;
    });
  ($('panel').querySelectorAll('button')[point.focus] || $('panel')).focus({ preventScroll: true });
  window.scrollTo(0, point.y);
}
function openProfile(id) {
  returnPoint = remember();
  state.profileArtist = id;

  goToTab(sectionId('artists'), false, true);
  document.querySelector('.profile-heading')?.focus({ preventScroll: true });
}
$('panel').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button');
  if (!btn) return;
  const d = btn.dataset;
  if (d.download) return exportRows(d.download);
  if (d.png)
    return exportImage(d.png).catch(() => {
      $('status').textContent = 'Esportazione PNG non riuscita. Riprova.';
    });
  if (d.all !== undefined) return $('reset').click();
  if (d.profile !== undefined) return openProfile(+d.profile);
  if (btn.id === 'backToSource') return restore();
  if (d.route) {
    if (d.route === 'timeline') {
      state.detailIndex = null;
      state.timelineView = 'general';
      state.timelineScale = 'daily';
      state.timelineMetric = 2;
      state.timelineAuto = true;
      state.timelineAggregation = state.hi - state.lo >= 730 ? 'year' : 'month';
    }
    goToTab(sectionId(d.route), true);
    return;
  }
  if (btn.id === 'openArtistRanking') {
    returnPoint = remember();
    Object.assign(state, {
      rankingEntity: state.homeEntity,
      rankingMetric: state.homeMetric,
      rankingSize: 10,
    });
    goToTab(sectionId('ranking'), true, true);
    return;
  }
  if (btn.getAttribute('aria-pressed') === 'true') return;
  let focus;
  if (d.choice) {
    state[d.choice] = btn.value;
    focus = '#' + btn.id;
  } else if (d.entityField) {
    state[d.entityField] = Number(btn.value);
    if (d.entityField === 'findsEntity') state.findsPage = 0;
    focus = '#' + btn.id;
  } else return;
  render();
  $('panel').querySelector(focus)?.focus({ preventScroll: true });
});
$('quickPeriod').onclick = () => {
  window.scrollTo(0, 0);
  $('preset').focus({ preventScroll: true });
};
new IntersectionObserver(([entry]) => {
  $('quickPeriod').hidden = entry.isIntersecting || entry.boundingClientRect.top >= 0;
}).observe($('globalFilters'));
let lastWidth = innerWidth;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (lastWidth === innerWidth) return;
    lastWidth = innerWidth;
    const focused = document.activeElement?.id,
      y = scrollY;
    render();
    $(focused)?.focus({ preventScroll: true });
    window.scrollTo(0, y);
  }, 180);
});
presetDates();
render();
if (jumpToPatterns) requestAnimationFrame(() => document.querySelector('.pattern-card')?.scrollIntoView());
