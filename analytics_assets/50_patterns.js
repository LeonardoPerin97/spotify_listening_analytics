function renderArtistPatterns(a) {
  const { artists, weekCount } = artistPatterns(a);
  if (!artists.length) {
    mount(artistViewSwitch() + '<p class="empty">Nessun artista ascoltato nel periodo selezionato.</p>');
    return;
  }
  const { patternLimit: limit, intensityThreshold, consistencyThreshold } = state;
  const fraction = consistencyThreshold / 100;
  const shown = limit ? artists.slice(0, limit) : artists;
  const groups = listeningGroups.map(() => []);
  const rows = shown.map((artist) => {
    const group = listeningGroup(artist, intensityThreshold, fraction);
    groups[group].push(artist);
    return [
      DATA.artists[artist.id],
      listeningGroups[group].name,
      f2(artist.intensity),
      pct(artist.consistency),
      fmt(artist.days),
      fmt(artist.activeWeeks),
      fmt(weekCount),
      f2(artist.minutes),
    ];
  });
  const controls =
    control(
      'Artisti mostrati',
      select(
        'patternLimit',
        [
          [50, 'Primi 50 per tempo'],
          [100, 'Primi 100 per tempo'],
          [0, 'Tutti gli artisti'],
        ],
        limit,
      ),
    ) +
    control(
      'Intensità alta da',
      select(
        'intensityThreshold',
        [5, 10, 15, 20, 30, 45, 60].map((n) => [n, n + ' min/giorno']),
        intensityThreshold,
      ),
    ) +
    control(
      'Costanza alta da',
      select(
        'consistencyThreshold',
        [10, 25, 50, 75, 100].map((n) => [n, n + '% delle settimane']),
        consistencyThreshold,
      ),
    );
  const musicWeeks = weekCount === 1 ? '1 settimana' : fmt(weekCount) + ' settimane';
  const axisNotes =
    '<div class="pattern-definitions"><p><b>Intensità</b> Minuti dell’artista divisi per i giorni in cui lo hai ascoltato.</p>' +
    '<p><b>Costanza</b> Settimane con almeno un ascolto dell’artista, su ' +
    musicWeeks +
    ' con musica nel periodo.</p></div>';
  const dataTable = table(
    'intensita_costanza_artisti',
    [
      'Artista',
      'Gruppo',
      'Minuti per giorno di ascolto',
      'Costanza',
      'Giorni di ascolto',
      'Settimane con l’artista',
      'Settimane con musica',
      'Minuti totali',
    ],
    rows,
    {
      left: [0, 1],
      wrap: [0],
      artists: shown.map((x) => x.id),
      summary: 'Mostra dati',
      title: 'Intensità e costanza · soglie ' + intensityThreshold + ' min e ' + consistencyThreshold + '%',
    },
  );
  mount(
    artistViewSwitch() +
      '<section class="card pattern-card"><h3>Intensità e costanza degli artisti</h3>' +
      axisNotes +
      (weekCount === 1
        ? '<p class="notice">Con una sola settimana di musica la costanza è del 100% per tutti gli artisti ascoltati.</p>'
        : '') +
      '<div class="controls">' +
      controls +
      '</div>' +
      plotBox('artistPatterns') +
      '<p class="small pattern-caption">' +
      fmt(shown.length) +
      (shown.length === 1 ? ' artista su ' : ' artisti su ') +
      fmt(artists.length) +
      ' nel periodo. Seleziona un punto per aprire la scheda artista.</p>' +
      dataTable +
      '</section>',
  );
  bind('patternLimit', 'patternLimit', Number);
  bind('intensityThreshold', 'intensityThreshold', Number);
  bind('consistencyThreshold', 'consistencyThreshold', Number);
  const xMax = Math.max(
    intensityThreshold * 1.14,
    shown.reduce((max, p) => Math.max(max, p.intensity), 0) * 1.12,
  );
  const traces = groups.map((group, i) => {
    const style = listeningGroups[i];
    return {
      type: 'scatter',
      mode: 'markers+text',
      name: style.name,
      x: group.map((p) => p.intensity),
      y: group.map((p) => p.consistency),
      text: group.map((p, j) => (j === 0 && window.innerWidth >= 760 ? esc(DATA.artists[p.id]) : '')),
      textposition: 'top center',
      textfont: { size: 11, color: style.color },
      customdata: group.map((p) => [
        p.id,
        esc(DATA.artists[p.id]),
        f2(p.intensity),
        pct(p.consistency),
        fmt(p.days) + (p.days === 1 ? ' giorno' : ' giorni'),
        fmt(p.activeWeeks) + (p.activeWeeks === 1 ? ' settimana' : ' settimane'),
        fmt(weekCount),
      ]),
      marker: {
        symbol: 'circle',
        color: style.color,
        size: shown.length > 150 ? 7 : 10,
        opacity: shown.length > 150 ? 0.7 : 0.92,
        line: { color: '#fff', width: 1 },
      },
      hovertemplate:
        '<b>%{customdata[1]}</b><br>%{customdata[2]} min per giorno di ascolto · %{customdata[4]}' +
        '<br>%{customdata[3]} di costanza · %{customdata[5]} su %{customdata[6]}<br>' +
        style.name +
        '<extra></extra>',
    };
  });
  const shapes = listeningGroups.map((g, i) => ({
    type: 'rect',
    layer: 'below',
    line: { width: 0 },
    fillcolor: g.fill,
    x0: i % 2 ? intensityThreshold : -xMax * 0.025,
    x1: i % 2 ? xMax : intensityThreshold,
    y0: i >= 2 ? fraction : -0.035,
    y1: i >= 2 ? 1.06 : fraction,
  }));
  const rule = { type: 'line', layer: 'below', line: { color: '#97a49b', width: 1.2, dash: 'dot' } };
  shapes.push(
    { ...rule, x0: intensityThreshold, x1: intensityThreshold, y0: 0, y1: 1, yref: 'paper' },
    { ...rule, x0: 0, x1: 1, xref: 'paper', y0: fraction, y1: fraction },
  );
  renderPlot('artistPatterns', traces, {
    height: window.innerWidth < 600 ? 460 : 495,
    margin: { l: 65, r: 24, t: 18, b: 56 },
    shapes,
    xaxis: {
      type: 'linear',
      title: window.innerWidth < 520 ? 'Minuti per giorno' : 'Intensità · minuti per giorno di ascolto',
      range: [-xMax * 0.025, xMax],
      nticks: 8,
    },
    yaxis: {
      title: window.innerWidth < 520 ? 'Costanza' : 'Costanza · quota delle settimane',
      range: [-0.035, 1.06],
      tickvals: [0, 0.25, 0.5, 0.75, 1],
      tickformat: '.0%',
    },
    legend: { font: { size: 11 } },
    showlegend: true,
  });
  $('artistPatterns').on('plotly_click', (event) => {
    const id = event.points[0]?.customdata?.[0];
    if (!Number.isInteger(id)) return;
    openProfile(id);
  });
}
