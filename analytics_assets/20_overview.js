function activeDayCard(active, nd) {
  return [
    'Giorni attivi',
    fmt(active),
    'su ' + fmt(nd) + (nd === 1 ? ' giorno' : ' giorni') + ' · ' + pct(active / nd),
  ];
}
function renderOverview(a) {
  const d = (a.sortedDurations ??= a.durations.slice().sort((x, y) => x - y)),
    n = d.length,
    mean = n ? a.total[2] / 1000 / n : null;
  const sd = n ? Math.sqrt(d.reduce((s, x) => s + (x - mean) ** 2, 0) / n) : null;
  const active = a.daily.filter((v) => v[0] > 0).length,
    nd = a.daily.length,
    minutes = value(a.total, 2);
  const seconds = new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  const stats = [
    ['Minimo', d[0]],
    ['25° percentile', quantile(d, 0.25)],
    ['Mediana (50° percentile)', quantile(d, 0.5)],
    ['75° percentile', quantile(d, 0.75)],
    ['90° percentile', quantile(d, 0.9)],
    ['95° percentile', quantile(d, 0.95)],
    ['Massimo', d.at(-1)],
    ['Media', mean],
    ['Deviazione standard (popolazione)', sd],
  ].map(([label, val]) => [label, val == null ? '—' : seconds.format(val)]);
  const limits = [30, 60, 120, 180, 240, 300, Infinity];
  const labels = ['≤ 30 s', '> 30 e < 60 s', '1–<2 min', '2–<3 min', '3–<4 min', '4–<5 min', '≥ 5 min'];
  const counts = limits.map(() => 0);
  const bins = new Map();
  let band = 0;
  for (const elapsed of d) {
    while (band === 0 ? elapsed > limits[0] : elapsed >= limits[band]) band++;
    counts[band]++;
    const binStart = 15 * Math.floor(elapsed / 15);
    bins.set(binStart, (bins.get(binStart) || 0) + 1);
  }
  const starts = [...bins.keys()];
  const durationTable = table('descrittive_durate', ['Statistica', 'Secondi'], stats);
  const frequencyTable = table(
    'fasce_durata',
    ['Durata', 'Riproduzioni', 'Quota'],
    labels.map((label, i) => [label, fmt(counts[i]), pct(n ? counts[i] / n : null)]),
    { summary: 'Mostra dati' },
  );
  const leaders = ranking(a.maps[0], 0, 2, 5);

  const summary = kpis([
    ['Minuti ascoltati', fmt(minutes), f1(minutes / 60) + ' ore'],
    ['Riproduzioni', fmt(n), 'di cui > 30 s: ' + fmt(a.total[1]) + ' · ' + pct(n ? a.total[1] / n : null)],
    activeDayCard(active, nd),
    ['Artisti distinti', fmt(a.maps[0].size), null, 0],
    ['Brani distinti', fmt(a.maps[1].size), null, 1],
    ['Album distinti', fmt(a.maps[2].size), null, 2],
  ]);
  const daily = nd <= 40,
    hourly = nd === 1;
  const grain = nd > 730 ? 'year' : daily ? 'day' : 'month';
  const groups = aggregateDays(a.daily, a.lo, a.hi, grain);
  const t = hourly
    ? bar(
        Array.from({ length: 24 }, (_, i) => i),
        a.heat[calendar[a.lo].wd].map((v) => value(v, 2)),
        'Minuti',
      )
    : seriesTrace(groups, grain, 2, true, grain === 'day' || groups.size > 24 ? 'line' : 'bar');
  const rows = hourly
    ? t.x.map((x, i) => [x + ':00', f2(t.y[i])])
    : [...groups].map(([k, p]) => [k, coverage(p, grain), fmt(p.days), f2(value(p.v, 2) / p.days)]);
  const trend = card(
    hourly ? 'Minuti per ora di fine' : 'Minuti al giorno',
    '<button class="jump" data-route="timeline">Nel tempo →</button>' +
      plotBox('glance') +
      dataTable(
        'sintesi_tempo',
        hourly ? ['Ora', 'Minuti'] : ['Periodo', 'Copertura', 'Giorni', 'Minuti/giorno'],
        rows,
        'Sintesi temporale',
      ),
    false,
    hourly
      ? DATA.zone
      : daily
        ? 'Giorni di calendario, inclusi quelli senza ascolti.'
        : (grain === 'year' ? 'Media annuale' : 'Media mensile') +
          ' · ' +
          ([...groups.values()].some((p) => partial(p, grain))
            ? 'tratteggio per periodi parziali'
            : 'inclusi i giorni senza ascolti'),
  );
  const top = card(
    'Artisti più ascoltati',
    '<button class="jump" id="openArtistRanking">Classifica →</button>' + rankBars(leaders, 0, 2, a.total[2]),
    false,
    'Primi cinque per minuti e quota del tempo totale.',
  );
  const histogram = state.durationMode === 'hist';
  const detail =
    card(
      'Riproduzioni per durata',
      segmented(
        'durationMode',
        [
          ['bands', 'Fasce'],
          ['hist', 'Ogni 15 s'],
        ],
        'Distribuzione',
      ) +
        plotBox(histogram ? 'hist' : 'durationClasses') +
        (histogram
          ? dataTable(
              'durate_15s',
              ['Da (s)', 'A escluso (s)', 'Riproduzioni'],
              starts.map((s) => [s, s + 15, fmt(bins.get(s))]),
              'Durate per 15 secondi',
            )
          : frequencyTable),
      false,
      histogram
        ? 'Ogni intervallo include il limite inferiore ed esclude quello superiore.'
        : 'La prima fascia include gli ascolti di esattamente 30 secondi.',
    ) +
    card(
      'Statistiche della durata',
      durationTable,
      false,
      'Percentili interpolati e deviazione standard sull’intera selezione.',
    );
  const recap = `<div class="summary-row"><span>Durata mediana <b>${duration(quantile(d, 0.5))}</b></span><span>Durata media <b>${duration(mean)}</b></span><span>Minuti al giorno <b>${f1(minutes / nd)}</b></span><span>Per giorno attivo <b>${f1(active ? minutes / active : null)}</b></span></div>`;
  mount(
    '<div class="headline overview-summary">' +
      summary +
      '</div><div class="grid home-grid">' +
      trend +
      top +
      '</div>' +
      recap +
      fold('durations', 'Durate e statistiche', '<div class="grid">' + detail + '</div>') +
      fold(
        'definitions',
        'Come si contano gli ascolti?',
        `<ul>
<li><strong>Riproduzioni:</strong> ogni ascolto di durata superiore a zero, anche di pochi secondi.</li>
<li><strong>Minuti ascoltati:</strong> somma della durata effettiva di tutti gli ascolti.</li>
<li><strong>Riproduzioni &gt; 30 s (%):</strong> quota degli ascolti durati più di 30 secondi sul totale delle riproduzioni.</li>
<li><strong>Brani distinti:</strong> identificati dal codice Spotify (URI).</li>
<li><strong>Artisti distinti:</strong> identificati dal nome dell'artista dell'album.</li>
<li><strong>Album distinti:</strong> identificati dalla combinazione di titolo e artista.</li>
<li><strong>Giorni attivi:</strong> giorni con almeno una riproduzione.</li>
</ul>
<p>Tutti gli ascolti sono attribuiti alla data e all'ora in cui terminano, secondo il fuso orario${DATA.zone === 'Europe/Rome' ? ' italiano' : ''} (${esc(DATA.zone)}).</p>`,
      ),
  );
  renderPlot('glance', [t], {
    height: 245,
    yaxis: { rangemode: 'tozero', tickformat: ',.0f' },
    xaxis: { nticks: 7 },
  });
  if (histogram)
    renderPlot(
      'hist',
      [
        {
          ...bar(
            starts.map((s) => (s + 7.5) / 60),
            [...bins.values()],
            'Riproduzioni',
          ),
          width: 0.25,
          customdata: starts.map((s) => [s, s + 15]),
          hovertemplate:
            'Da %{customdata[0]} a meno di %{customdata[1]} s<br>%{y:,.0f} riproduzioni<extra></extra>',
        },
      ],
      {
        bargap: 0,
        barcornerradius: 0,
        xaxis: { type: 'linear', title: 'Durata ascoltata (minuti)', rangemode: 'tozero' },
      },
    );
  else
    renderPlot(
      'durationClasses',
      [
        {
          ...bar(labels, counts, 'Riproduzioni'),
          customdata: counts.map((v) => pct(v / n)),
          hovertemplate: '%{x}<br>%{y:,.0f} riproduzioni · %{customdata}<extra></extra>',
        },
      ],
      { xaxis: { tickangle: -35 } },
    );
}
function moving(series, w) {
  let sum = 0;
  return series.map((v, i) => {
    sum += v;
    if (i >= w) sum -= series[i - w];
    return i + 1 < w ? null : sum / w;
  });
}
function renderTimeline(a) {
  const { lo, hi, daily } = a,
    m = state.timelineMetric,
    grain = state.timelineAuto && daily.length <= 31 ? 'day' : state.timelineAggregation;
  const groups = aggregateDays(daily, lo, hi, grain),
    avg = state.timelineScale === 'daily',
    unit = metrics[m] + (avg ? ' / giorno' : '');
  const ctrls = controls(
    choose('timelineMetric', 'Indicatore', metricOptions, m) +
      choose('timelineAggregation', 'Raggruppa per', grainOptions, grain) +
      choose(
        'timelineScale',
        'Mostra',
        [
          ['total', 'Totale'],
          ['daily', 'Media giornaliera'],
        ],
        state.timelineScale,
      ) +
      '<button id="annualShortcut">Medie annuali</button>',
  );
  const trend = card(
    'Andamento nel tempo',
    ctrls +
      plotBox('timeTrend') +
      dataTable(
        'serie_temporale',
        ['Periodo', 'Dal incluso', 'Al incluso', 'Copertura', 'Giorni', ...metrics, metrics[m] + ' / giorno'],
        [...groups].map(([k, p]) => [
          k,
          iso(p.lo),
          iso(p.hi),
          coverage(p, grain),
          p.days,
          ...displayVec(p.v),
          f2(value(p.v, m) / p.days),
        ]),
        unit,
      ),
    true,
    'L’indicatore vale per tutta la pagina. Raggruppamento, scala e zoom cambiano solo questo grafico.' +
      (avg ? ' La media include i giorni senza eventi.' : '') +
      ([...groups.values()].some((p) => partial(p, grain)) ? ' Gli intervalli al bordo sono parziali.' : ''),
  );
  const vals = daily.map((v) => value(v, m)),
    dates = daily.map((_, i) => iso(lo + i)),
    available = [7, 30, 365].filter((n) => n <= daily.length);
  const traces = [],
    rows = dates.map((dt, i) => [dt, f2(vals[i])]),
    headers = ['Data', metrics[m]];
  traces.push({
    ...line(dates, vals, 'Serie giornaliera', available.length ? '#b4c6bc' : colors[0]),
    ...(available.length ? { line: { color: '#b4c6bc', width: 1 } } : {}),
  });
  const styles = [
    { color: '#269861', width: 1.55, dash: 'solid' },
    { color: '#5544b8', width: 2.2, dash: 'solid' },
    { color: '#c75720', width: 2.6, dash: 'solid' },
  ];
  available.forEach((win, i) => {
    const smoothed = moving(vals, win);
    headers.push('Media ' + win + ' giorni');
    smoothed.forEach((v, j) => rows[j].push(f2(v)));
    traces.push({ ...line(dates, smoothed, win + ' giorni', styles[i].color), line: styles[i] });
  });
  const roll = card(
    'Medie mobili · ' + metrics[m].toLowerCase(),
    plotBox('rolling') + dataTable('medie_mobili', headers, rows, metrics[m]),
    true,
    available.length
      ? 'Ogni media usa una finestra completa nel periodo, inclusi i giorni senza ascolti.'
      : 'Servono almeno 7 giorni. È visibile il valore giornaliero.',
  );
  const season = months.map(() => ({ v: vec(), n: 0, years: new Set() }));
  daily.forEach((v, i) => {
    const c = calendar[lo + i],
      s = season[c.month];
    addVec(s.v, v);
    s.n++;
    s.years.add(c.year);
  });
  const seasons = card(
    'Media giornaliera per mese dell’anno',
    plotBox('seasonality') +
      dataTable(
        'mesi_anno',
        ['Mese', 'Anni', 'Giorni', metrics[m] + ' / giorno'],
        season.map((s, i) => [months[i], s.years.size, s.n, f2(s.n ? value(s.v, m) / s.n : null)]),
        metrics[m],
      ),
    true,
  );
  mount('<div class="grid">' + trend + roll + seasons + '</div>');
  bind('timelineMetric', 'timelineMetric', Number);
  bind('timelineScale', 'timelineScale');
  $('timelineAggregation').onchange = (e) => {
    state.timelineAuto = false;
    state.timelineAggregation = e.target.value;
    render();
    $('timelineAggregation').focus({ preventScroll: true });
  };
  $('annualShortcut').onclick = () => {
    state.timelineAuto = false;
    state.timelineAggregation = 'year';
    state.timelineScale = 'daily';
    render();
    $('timelineAggregation').focus({ preventScroll: true });
  };
  renderPlot('timeTrend', [seriesTrace(groups, grain, m, avg, 'bar')], {
    height: 330,
    xaxis: { rangeslider: { visible: groups.size > 25, thickness: 0.13 } },
    yaxis: { title: unit, rangemode: 'tozero' },
  });
  for (const t of traces)
    t.hovertemplate =
      '%{x|%d/%m/%Y}<br>%{y:' +
      metricHoverFormat(m, t.name !== 'Serie giornaliera') +
      '}<extra>%{fullData.name}</extra>';
  renderPlot('rolling', traces, {
    height: $('rolling').clientWidth < 500 ? 360 : 375,
    showlegend: available.length > 0,
    legend: { x: 0.5, xanchor: 'center' },
    xaxis: { type: 'date', tickformat: '%d/%m/%y' },
    hovermode: 'x unified',
    yaxis: { title: metrics[m] + ' / giorno' },
  });
  renderPlot('seasonality', [
    {
      ...bar(
        months,
        season.map((s) => (s.n ? value(s.v, m) / s.n : null)),
        metrics[m] + ' / giorno',
      ),
      customdata: season.map((s) => s.n),
      hovertemplate: '%{x} · %{y:,.2f} per giorno<br>%{customdata} giorni<extra></extra>',
    },
  ]);
}
