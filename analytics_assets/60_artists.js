function artistList() {
  const top = state.artistListScope === 'top',
    leaders = artistLeaders(),
    pool = top ? leaders.ids.slice(0, 20) : artistAlpha;
  const q = normalizeSearch(state.artistSearchQuery.trim()),
    matches = pool.filter((i) => !q || normalizeSearch(DATA.artists[i]).includes(q)),
    ids = matches.slice(0, 200);
  $('artistList').innerHTML =
    ids
      .map(
        (i) =>
          `<label><input type="checkbox" value="${i}" ${state.selectedArtists.has(i) ? 'checked' : ''}><span>${esc(DATA.artists[i])}</span>${top ? `<small>${fmt(state.artistMetric === 2 ? leaders.weights[i] / 60000 : leaders.weights[i])} ${state.artistMetric === 2 ? 'min' : 'ripr.'}</small>` : ''}</label>`,
      )
      .join('') || '<p class="empty">Nessun artista trovato.</p>';
  $('listNote').textContent =
    matches.length > 200
      ? 'Primi 200 risultati. Scrivi un nome per restringere la ricerca.'
      : top
        ? 'Primi 20 per ' +
          metrics[state.artistMetric].toLocaleLowerCase('it') +
          ' nel periodo del confronto.'
        : 'Tutti gli artisti dello storico, in ordine alfabetico.';
  $('defaultArtists').disabled = !leaders.ids.length;
  $('artistList').onchange = (e) => {
    if (e.target.type !== 'checkbox') return;
    const id = Number(e.target.value);
    if (e.target.checked && state.selectedArtists.size >= 30) {
      e.target.checked = false;
      $('artistError').textContent = 'Puoi confrontare fino a 30 artisti.';
      return;
    }
    if (e.target.checked) state.selectedArtists.add(id);
    else state.selectedArtists.delete(id);
    artistSelectionChanged(false);
  };
}
function artistChips() {
  $('artistCount').textContent = 'Selezionati · ' + state.selectedArtists.size;
  $('artistChips').innerHTML = [...state.selectedArtists]
    .map(
      (i) =>
        `<button data-artist="${i}" aria-label="Rimuovi ${esc(DATA.artists[i])}">${esc(DATA.artists[i])} ×</button>`,
    )
    .join('');
  $('artistChips').onclick = (e) => {
    const b = e.target.closest('[data-artist]');
    if (b) {
      state.selectedArtists.delete(Number(b.dataset.artist));
      artistSelectionChanged();
    }
  };
  $('clearArtists').disabled = !state.selectedArtists.size;
}
function artistSelectionChanged(rebuild = true, manual = true) {
  state.manualArtists = manual;
  if (rebuild) artistList();
  artistChips();
  $('artistError').textContent = '';
  renderArtistResults();
}
function timelineSwitch() {
  return segmented('timelineView', [['general', 'Ascolti nel tempo'], ['comparison', 'Confronto tra artisti']], 'Vista temporale');
}
// Il calcolo per periodo resta disponibile quando manca una preferenza o la sua immagine.
// Le colonne annuali includono sempre tutte le edizioni del gruppo.
function trackBreakdown(items, rows, lo, hi, metric) {
  const start = calendar[lo].year;
  const years = Array.from({ length: calendar[hi].year - start + 1 }, (_, i) => start + i);
  const series = new Map(items.map(([id]) => [id, { counts: years.map(() => 0), editions: new Map() }]));
  function tally(map, key, ms, pos) {
    if (!map.has(key)) map.set(key, { key, plays: 0, ms: 0 });
    const data = map.get(key);
    data.plays++;
    data.ms += ms;
    data.last = pos;
    return data;
  }
  function winner(map) {
    return [...map.values()].sort((a, b) => b.plays - a.plays || b.ms - a.ms || b.last - a.last)[0];
  }
  for (const [pos, row] of rows.entries()) {
    const [day, , ms, id, , album, , edition = 0] = row;
    const item = series.get(id);
    if (!item || day < lo || day > hi) continue;
    item.counts[calendar[day].year - start] += eventAmount(ms, metric);
    const source = tally(item.editions, edition, ms, pos);
    if (!source.albums) source.albums = new Map();
    tally(source.albums, album, ms, pos);
  }
  let max = 0;
  for (const item of series.values()) {
    const source = winner(item.editions);
    if (source) item.album = winner(source.albums).key;
    max = Math.max(max, ...item.counts);
  }
  return { years, series, max };
}

// Il titolo resta stabile anche quando si usa una copertina di riserva.
function referenceAlbum(id, periodAlbum) {
  return DATA.trackCoverAlbums?.[id] ?? DATA.trackReferenceAlbums?.[id] ?? periodAlbum;
}

function trackCover(id, periodAlbum) {
  const preferred = referenceAlbum(id, periodAlbum);
  if (DATA.covers?.[preferred]) return preferred;
  if (DATA.covers?.[periodAlbum]) return periodAlbum;
  return DATA.trackBackupAlbums?.[id] ?? periodAlbum;
}

function albumImage(id, trackId) {
  return artThumbnail(DATA.trackCovers?.[trackId] || DATA.covers?.[id], false);
}

function artThumbnail(image, artist) {
  const img = image ? `<img alt="" src="data:image/webp;base64,${image}" onerror="this.remove()">` : '';
  return `<span class="album-art${artist ? ' artist-art' : ''}" aria-hidden="true">${entityIcon(artist ? 0 : 2)}${img}</span>`;
}

function trackYears(info, id, metric) {
  const { counts } = info.series.get(id);
  const bars = counts.map((n, i) => {
    const year = info.years[i];
    const label = metric === 2 ? f2(n / 60000) : fmt(n);
    const text = `${year} · ${label} ${unitFor(metric)}`;
    const v = metric === 2 ? n / 60000 : n;
    const tiny = n && v < 1 ? '&lt;1' : fmt(v);
    const compact = v >= 10000 ? fmt(v / 1000) + 'k' : v >= 1000 ? f1(v / 1000) + 'k' : tiny;
    return `<span class="year-col" title="${esc(text)}" aria-label="${esc(text)}">
      <span class="year-count${v >= 1000 ? ' wide-number' : ''}">${n ? compact : ''}</span>
      <span class="year-bar" style="height:${n ? Math.max(2, 42 * n / info.max) : 1}px"></span>
      <span class="year-date">${info.years.length < 6 ? year : '’' + String(year).slice(-2)}</span></span>`;
  }).join('');
  return `<div class="year-strip" role="group" aria-label="${esc(metrics[metric])} per anno">${bars}</div>`;
}

function profileDistribution(p, entity, metric, period) {
  const songs = entity === 1;
  const map = songs ? p.tracks : p.albums;
  const items = ranking(map, entity, metric, map.size);
  const noun = songs ? 'brani' : 'album';
  const displayName = (id) => songs ? trackName(id) : DATA.albums[id][0];
  const rows = items.map(([id, v]) => [
    displayName(id), ...displayVec(v), pct(v[metric] / p.total[metric]),
    ...(songs ? [trackCodes(id)] : []),
  ]);
  const top = items.slice(0, 5);
  const info = songs && top.length ? trackBreakdown(top, p.rows, period.lo, period.hi, metric) : null;
  const years = info && info.years.length > 1 ? info.years : [];
  const ticks = years.map(y => `<span title="${y}">${years.length < 6 ? y : '’' + String(y).slice(-2)}</span>`).join('');
  const heading = years.length ? `<div class="by-year">${esc(metrics[metric])} per anno<div class="year-ticks">${ticks}</div></div>` : '';
  const shown = n => `<span class="album-value">${labelValue(metric === 2 ? n / 60000 : n, metric)}${metric === 2 ? ' min' : ''} <span>·</span> ${pct(n / p.total[metric])}</span>`;
  const bars = top.map(([id, v], i) => {
    const n = v[metric], periodAlbum = songs ? info.series.get(id).album : id;
    const album = songs ? referenceAlbum(id, periodAlbum) : id;
    const title = songs && DATA.trackDetails?.[id] === DATA.albums[album][0]
      ? DATA.tracks[id][1] : displayName(id);
    const subtitle = songs ? `<div class="album-sub">${esc(DATA.albums[album][0])}</div>` : '';
    return `<li class="album-item">
      <span class="album-rank">${i + 1}</span>${albumImage(songs ? trackCover(id, periodAlbum) : album, songs ? id : undefined)}
      <div class="album-stats"><div class="album-caption">
        <span class="album-name">${esc(title)}</span>${shown(n)}</div>${subtitle}
        <div class="album-line" aria-hidden="true"><span style="width:${100 * n / top[0][1][metric]}%"></span></div>
      </div>${years.length ? trackYears(info, id, metric) : ''}</li>`;
  }).join('');
  const rest = p.total[metric] - top.reduce((sum, [, v]) => sum + v[metric], 0);
  const more = rest > 0 ? `<div class="album-rest">Altri ${noun}${shown(rest)}</div>` : '';
  const tools = table(
    'artista_' + noun,
    [songs ? 'Brano' : 'Album', ...metrics, 'Quota', ...(songs ? ['URI del brano · intero storico'] : [])],
    rows, { wrap: [0], summary: 'Mostra dati', title: DATA.artists[state.profileArtist] + ' · ' + noun + ' · ' + metrics[metric] },
  );
  const list = bars ? `<ol class="album-list">${bars}</ol>${more}` : '<p class="empty">Nessun ascolto per questo indicatore.</p>';
  return `<div class="card record-card ${songs ? 'record-songs' : 'record-albums'} ${years.length ? 'with-years' : ''} ${years.length > 12 ? 'many-years' : ''}" style="--years:${years.length}">
    <div class="record-head"><h3>${entityIcon(entity)}${songs ? 'Brani' : 'Album'} più ascoltati</h3>${heading}</div>
    ${list}${tools}</div>`;
}

function setupProfileSearch(id) {
  const input = $('profileQuery'),
    list = $('profileSuggestions'),
    feedback = $('profileError');
  function suggest() {
    const query = normalizeSearch(input.value.trim());
    const matches = query
      ? artistAlpha.filter((i) => normalizeSearch(DATA.artists[i]).includes(query))
      : allArtistOrder;
    list.innerHTML = matches
      .slice(0, 60)
      .map((i) => '<option value="' + esc(DATA.artists[i]) + '"></option>')
      .join('');
    feedback.textContent = '';
  }
  input.oninput = suggest;
  input.onfocus = () => {
    input.select();
    suggest();
  };
  $('profileForm').onsubmit = (event) => {
    event.preventDefault();
    const text = input.value.trim(),
      query = normalizeSearch(text);
    const exact = DATA.artists.indexOf(text);
    const sameName =
      exact >= 0 ? [exact] : artistAlpha.filter((i) => normalizeSearch(DATA.artists[i]) === query);
    const matches = sameName.length
      ? sameName
      : artistAlpha.filter((i) => normalizeSearch(DATA.artists[i]).includes(query));
    if (!text || matches.length !== 1) {
      feedback.textContent = matches.length
        ? 'Scegli un nome completo dai suggerimenti.'
        : 'Nessun artista con questo nome nello storico.';
      return;
    }
    if (matches[0] !== id) {
      state.profileArtist = matches[0];
      render();
      $('profileQuery').focus({ preventScroll: true });
    } else {
      input.value = DATA.artists[id];
      feedback.textContent = '';
    }
  };
}
function profileTimeSeries(rows, lo, hi, grain, metric) {
  const groups = buckets(lo, hi, grain);
  for (const [day, , ms] of rows) add(groups.get(bucket(day, grain)).v, ms);
  const trace = seriesTrace(groups, grain, metric);
  // La scheda mostra le ore sul grafico e anche i minuti nel dettaglio.
  if (metric === 2) {
    trace.name = 'Ore';
    trace.y = trace.y.map((minutes, i) => {
      trace.customdata[i].push(f2(minutes));
      return minutes / 60;
    });
    trace.hovertemplate =
      '%{customdata[0]} · %{customdata[1]} gg%{customdata[2]}<br>%{y:,.2f} h · %{customdata[3]} min<extra></extra>';
  }
  return { groups, trace };
}
// I primi album disponibili per riproduzioni, con recupero dallo storico senza duplicati.
function profileCovers(period, history) {
  const covers = new Map();
  for (const sample of new Set([period,history])) {
    for (const [id] of ranking(sample.albums,2,0,sample.albums.size)) {
      const image = DATA.covers?.[id];
      if (image && !covers.has(image)) covers.set(image,id);
      if (covers.size===3) return [...covers.values()];
    }
  }
  return [...covers.values()];
}
function renderArtistProfile(a) {
  const id = state.profileArtist,
    name = DATA.artists[id],
    p = profileStats(a, id),
    whole = a.lo === 0 && a.hi === lastIndex;
  const full = whole ? p : profileStats({ lo: 0, hi: lastIndex }, id);
  const rank = allArtistOrder.indexOf(id) + 1,
    now = ranking(a.maps[0], 0, 2, a.maps[0].size).findIndex(([other]) => other === id) + 1;
  const time = (ms) =>
    ms > 0 && ms < 3600000
      ? ms < 60000
        ? f1(ms / 1000) + ' s'
        : f1(ms / 60000) + ' min'
      : f1(ms / 3600000) + ' h';
  const pos = (n) => (n ? '#' + fmt(n) : '—');
  const date = (i) => (i == null ? '—' : humanDate.format(dateOf(i)));
  const stats = kpis([
    ['Tempo di ascolto', time(p.total[2]), p.total[2] >= 3600000 ? f1(p.total[2] / 60000) + ' min' : null],
    ['Riproduzioni', fmt(p.total[0])],
    ['Riproduzioni > 30 s', fmt(p.total[1]), p.total[0] ? pct(p.total[1] / p.total[0]) + ' del totale' : null],
    activeDayCard(p.days.size, a.hi - a.lo + 1),
    ['Primo ascolto', date(full.firstDay), whole ? null : 'nello storico'],
    ['Brani distinti', fmt(p.tracks.size), null, 1],
    ['Album distinti', fmt(p.albums.size), null, 2],
    ['Posizione', pos(now), 'per minuti nel periodo'],
  ]);
  const comparison = [
    ['calendar','Primo ascolto',s=>date(s.firstDay)],
    ['calendar','Ultimo ascolto',s=>date(s.lastDay)],
    ['peak','Mese di picco',s=>s.peak?periodText(s.peak[0])+' · '+time(s.peak[1]):'—'],
    ['clock','Tempo di ascolto',s=>time(s.total[2])],
    ['play','Riproduzioni',s=>fmt(s.total[0])],
    ['play','Riproduzioni > 30 s',s=>fmt(s.total[1])+' · '+pct(s.total[0]?s.total[1]/s.total[0]:null),s=>s.total[0]?s.total[1]/s.total[0]:null],
    ['calendar','Giorni attivi',(s,d)=>coverageText(s.days.size,d.days),(s,d)=>s.days.size/d.days],
    ['calendar','Mesi attivi',(s,d)=>coverageText(s.months.size,d.months),(s,d)=>s.months.size/d.months],
    [1,'Brani distinti',s=>fmt(s.tracks.size),s=>s.tracks.size/(full.tracks.size||1)],
    [2,'Album distinti',s=>fmt(s.albums.size),s=>s.albums.size/(full.albums.size||1)],
    ['rank','Posizione per minuti',(_,d)=>pos(d.rank)],
  ].filter(([,label])=>!whole || ['Ultimo ascolto','Mese di picco','Mesi attivi'].includes(label));
  function coverageText(n,d) {return fmt(n)+' su '+fmt(d)+' · '+pct(n/d);}
  const cols = [
    {label:'Periodo',stats:p,rank:now,days:a.hi-a.lo+1,months:buckets(a.lo,a.hi,'month').size},
    {label:'Intero storico',stats:full,rank,days:calendar.length,months:buckets(0,lastIndex,'month').size},
  ].slice(whole?1:0);
  const headers=['Indicatore',...cols.map(c=>c.label)];
  const rows=comparison.map(([,label,show])=>[label,...cols.map(c=>show(c.stats,c))]);
  datasets.set('profilo',{headers,rows,opts:{title:'Profilo · '+name}});
  const details=`<div class="card profile-recap"><div class="heading-row"><h3>${whole?'Intero storico':'Periodo e intero storico'}</h3>
    <button class="csv-action" data-download="profilo" aria-label="Scarica CSV del profilo">CSV ↓</button></div>
    <table id="profilo"><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>${comparison.map(([icon,label,,bar],i)=>`<tr><th scope="row">${outlineIcon(icon)}${esc(label)}</th>
    ${cols.map((c,j)=>`<td>${esc(rows[i][j+1])}${bar?greenBar(bar(c.stats,c)):''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const covers=profileCovers(p,full);
  const stack=covers.length ? `<div class="sleeves" style="--sleeves:${covers.length}">${covers.map((l,i)=>`<div style="--order:${i}" title="${esc(DATA.albums[l][0])}">${albumImage(l)}</div>`).join('')}</div>`:'';
  const g = state.profileAggregation,
    m = state.profileTimeMetric,
    isTime = m === 2,
    indicator = isTime ? 'Tempo di ascolto' : metrics[m],
    { groups, trace } = profileTimeSeries(p.rows, a.lo, a.hi, g, m);
  const timeCard = card(
    'Ascolti nel tempo',
    controls(
      choose('profileTimeMetric', 'Indicatore', [[2, 'Tempo di ascolto'], ...metricOptions.slice(0, 2)], m) +
        choose('profileAggregation', 'Raggruppa per', grainOptions, g),
    ) +
      plotBox('profileTime') +
      dataTable(
        'ascolti_artista',
        ['Periodo', 'Copertura', 'Giorni', ...(isTime ? ['Ore', 'Minuti'] : [indicator])],
        [...groups].map(([k, group]) => [
          k, coverage(group, g), group.days,
          ...(isTime ? [f2(group.v[2] / 3600000), f2(group.v[2] / 60000)] : [group.v[m]]),
        ]),
        name + ' · ' + indicator,
      ),
    false,

  );
  const peers = p.peers.map(([id, n]) => [DATA.artists[id], fmt(n), pct(n / p.sessions.size)]);
  const companion = card(
    'Artisti nelle stesse sessioni',
    peers.length
      ? '<ol class="leaders">' +
          peers
            .slice(0, 5)
            .map(
              ([v, n, q], i) =>
                `<li><div class="leader-row"><span class="leader-name">${artistLink(p.peers[i][0])}</span><span class="leader-minutes">${n} · ${q}</span></div></li>`,
            )
            .join('') +
          '</ol>' +
          dataTable(
            'artisti_stesse_sessioni',
            ['Artista', 'Sessioni comuni', 'Quota'],
            peers,
            'Sessioni · ' + name,
            { artists: p.peers.map((r) => r[0]), wrap: [0] },
          )
      : '<p>Nessun altro artista nelle sessioni del periodo.</p>',
    false,
    'Sessioni in comune su ' + fmt(p.sessions.size) + ' con ' + name + ' nel periodo.',
  );
  const search = `<form id="profileForm" class="controls"><label>Cerca artista<input id="profileQuery" type="search" list="profileSuggestions" autocomplete="off" value="${esc(name)}" required></label><datalist id="profileSuggestions"></datalist><button type="submit" class="primary">Apri scheda</button><span id="profileError" class="error" role="status"></span></form>`;
  mount(
    backControl() +
      `<div class="card profile-head"><div class="heading-row"><div class="profile-name">${stack}<h3 class="profile-heading" tabindex="-1">${esc(name)}</h3></div>
        ${search}</div><div class="headline">${stats}</div></div>` +
      (p.total[0]
        ? '<section class="profile-distribution" aria-label="Brani e album più ascoltati">' +
          controls(choose('profileMetric', 'Distribuzione per', metricOptions, state.profileMetric) + '<span class="small">Quote sul totale dell’artista</span>') +
          '<div class="grid">' +
          profileDistribution(p, 1, state.profileMetric, a) +
          profileDistribution(p, 2, state.profileMetric, a) +
          '</div></section><div class="grid profile-grid">' + timeCard + companion + '</div>'
        : empty('Nessuna riproduzione di questo artista nel periodo.')) + details,
  );
  setupProfileSearch(id);
  if (!p.total[0]) return;
  bind('profileMetric', 'profileMetric', Number);
  bind('profileTimeMetric', 'profileTimeMetric', Number);
  bind('profileAggregation', 'profileAggregation');
  const yaxis = { title: trace.name, rangemode: 'tozero' };
  if (!isTime) {
    const peak = Math.max(...trace.y);
    if (peak <= 5) yaxis.dtick = 1;
    if (!peak) yaxis.range = [0, 1];
  }
  renderPlot('profileTime', [trace], {
    height: groups.size > 25 ? 320 : 270,
    xaxis: { rangeslider: { visible: groups.size > 25 } },
    yaxis,
  });
}
function seedArtists() {
  if (!state.manualArtists) state.selectedArtists = new Set(artistLeaders().ids.slice(0, 3));
}
function renderArtists() {
  seedArtists();
  mount(
    timelineSwitch() +
      `<div class="card selector">
  <div class="controls">${choose('artistMetric', 'Indicatore', metricOptions, state.artistMetric)}${choose('artistAggregation', 'Raggruppa per', grainOptions, state.artistAggregation)}</div>
  <div class="artistbox"><div><div class="switch" role="group" aria-label="Elenco artisti"><button data-scope="top">Più ascoltati nel periodo</button><button data-scope="all">Tutti</button></div>
  <input id="artistSearch" type="search" aria-label="Cerca artista" placeholder="Cerca un artista…" value="${esc(state.artistSearchQuery)}"><div class="artistlist" id="artistList"></div><p id="listNote" class="small"></p></div>
  <div class="selected"><strong id="artistCount"></strong><div id="artistChips" class="chips"></div><div class="controls"><button id="defaultArtists">Seleziona i primi 3</button><button id="clearArtists">Svuota</button></div></div></div><div id="artistError" class="error" role="alert"></div></div><div id="artistResults"></div>`,
  );
  const sync = () =>
    document
      .querySelectorAll('[data-scope]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scope === state.artistListScope)));
  document.querySelectorAll('[data-scope]').forEach(
    (b) =>
      (b.onclick = () => {
        state.artistListScope = b.dataset.scope;
        sync();
        artistList();
      }),
  );
  sync();
  artistList();
  artistChips();
  $('artistSearch').oninput = (e) => {
    state.artistSearchQuery = e.target.value;
    artistList();
  };
  $('clearArtists').onclick = () => {
    state.selectedArtists.clear();
    artistSelectionChanged();
  };
  $('defaultArtists').onclick = () => {
    state.manualArtists = false;
    seedArtists();
    artistSelectionChanged(true, false);
  };
  $('artistMetric').onchange = (e) => {
    state.artistMetric = Number(e.target.value);
    seedArtists();
    artistSelectionChanged(true, state.manualArtists);
  };
  $('artistAggregation').onchange = (e) => {
    state.artistAggregation = e.target.value;
    renderArtistResults();
  };
  renderArtistResults();
}
const artistColors = new Map();
// Misura i nomi con lo stesso carattere della legenda. I dati e le esportazioni tabellari restano intatti.
function artistLegend(traces, ids, plotWidth) {
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '12px ' + getComputedStyle(document.documentElement).fontFamily;
  const available = Math.max(100, plotWidth - 80);
  const maxText = available - 60;
  let widest = 0,
    rowHeight = 0;
  ids.forEach((id, i) => {
    const name = DATA.artists[id];
    const lines = [];
    let line = '';
    for (const char of name) {
      if (line && ctx.measureText(line + char).width > maxText) {
        const space = line.lastIndexOf(' ');
        const cut = space > 0 ? space + 1 : line.length;
        lines.push(line.slice(0, cut).trimEnd());
        line = line.slice(cut);
      }
      line += char;
    }
    lines.push(line);
    traces[i].name = lines.map(esc).join('<br>');
    const width = Math.max(...lines.map((text) => ctx.measureText(text).width)) + 55;
    widest = Math.max(widest, width);
    rowHeight = Math.max(rowHeight, 20 * lines.length);
  });
  const perRow = Math.max(1, Math.floor(available / widest));
  return Math.ceil(ids.length / perRow) * rowHeight;
}

// Una legenda esportata non può scorrere. Ricalcola le righe alla larghezza del PNG.
function artistTrendForExport(plot) {
  const width = 1200;
  const data = plot.data.map((trace) => ({ ...trace }));
  const legendHeight = artistLegend(data, [...state.selectedArtists], width);
  const height = 460 + legendHeight;
  const layout = {
    ...plot.layout,
    width,
    height,
    autosize: false,
    legend: { ...plot.layout.legend, maxheight: 0.7 },
  };
  return Plotly.toImage({ data, layout }, { format: 'png', width, height, scale: 2 });
}

function renderArtistResults() {
  syncDetails();
  const { lo, hi, artistMetric: m, artistAggregation: g } = state,
    ids = [...state.selectedArtists];
  const node = $('artistResults');
  for (const el of node.querySelectorAll('.js-plotly-plot')) Plotly.purge(el);
  $('artistCount').textContent = state.manualArtists
    ? 'Selezione manuale · ' + ids.length
    : 'Selezionati · ' + ids.length + ' · Primi del periodo in automatico';
  if (ids.length < 2 || !ids.some((id) => String(id) === state.highlight)) state.highlight = '';
  if (!ids.length) {
    node.innerHTML = empty(
      state.manualArtists
        ? 'Nessun artista selezionato. Scegli i nomi dall’elenco.'
        : 'Nessun artista con ascolti per questo indicatore.',
    );
    return;
  }
  const totals = [],
    series = [];
  const emphasized = (id) => state.highlight !== '' && String(id) === state.highlight;
  const opacity = (id) => (state.highlight === '' || emphasized(id) ? 1 : 0.18);
  const width = (id) => (emphasized(id) ? 3.4 : 2);
  const traces = ids.map((id) => {
    if (!artistColors.has(id)) artistColors.set(id, artistColors.size);
    const c = artistColors.get(id),
      groups = buckets(lo, hi, g),
      total = vec(),
      rows = artistRows[id],
      stop = lowerBoundDay(rows, hi + 1);
    for (let i = lowerBoundDay(rows, lo); i < stop; i++) {
      const r = rows[i];
      add(groups.get(bucket(r[0], g)).v, r[2]);
      add(total, r[2]);
    }
    totals.push([DATA.artists[id], ...displayVec(total)]);
    for (const [k, v] of groups) series.push([DATA.artists[id], k, coverage(v, g), ...displayVec(v.v)]);
    return {
      ...line(
        [...groups.keys()].map(periodText),
        [...groups.values()].map((v) => value(v.v, m)),
        esc(DATA.artists[id]),
        colors[c % 10],
      ),
      opacity: opacity(id),
      marker: { symbol: 'circle', size: emphasized(id) ? 9 : 6 },
      mode: groups.size < 60 ? 'lines+markers' : 'lines',
      line: {
        color: colors[c % 10],
        width: width(id),
        dash: ['solid', 'dash', 'dot'][Math.floor(c / 10) % 3],
      },
      customdata: [...groups.values()].map((p) => compactPeriodName(p.lo, p.hi)),
      hovertemplate: '%{customdata}<br>%{y:' + metricHoverFormat(m) + '}<extra>%{fullData.name}</extra>',
    };
  });
  node.innerHTML =
    card(
      'Andamento nel tempo · ' + metrics[m].toLowerCase(),
      (ids.length > 1
        ? controls(
            choose(
              'highlightArtist',
              'Evidenzia',
              [['', 'Tutti'], ...ids.map((id) => [id, DATA.artists[id]])],
              state.highlight,
            ),
          )
        : '') +
        plotBox('artistTrend') +
        dataTable('serie_artisti', ['Artista', 'Periodo', 'Copertura', ...metrics], series, metrics[m], {
          wrap: [0],
        }),
      true,
      'Totali per artista e intervallo',
    ) +
    card(
      'Riepilogo del periodo',
      table('artisti_selezionati', ['Artista', ...metrics], totals, { artists: ids, wrap: [0] }),
      true,
    );
  node.querySelectorAll('[data-table]').forEach(fillTable);
  const plotWidth = $('artistTrend').clientWidth;
  const narrow = plotWidth < 500;
  const slider = traces[0].x.length > 25;
  const legendLimit = 150;
  const legendHeight = Math.min(legendLimit, artistLegend(traces, ids, plotWidth));
  renderPlot('artistTrend', traces, {
    height: 390 + legendHeight,
    hovermode: 'x unified',
    showlegend: true,
    legend: { maxheight: legendLimit },
    xaxis: { nticks: narrow ? 4 : 12, rangeslider: { visible: slider, thickness: 0.12 } },
    yaxis: { title: metrics[m] },
  });
  if ($('highlightArtist'))
    $('highlightArtist').onchange = (event) => {
      state.highlight = event.target.value;
      Plotly.restyle($('artistTrend'), {
        opacity: ids.map(opacity),
        'line.width': ids.map(width),
        'marker.size': ids.map((id) => (emphasized(id) ? 9 : 6)),
      });
    };
}
