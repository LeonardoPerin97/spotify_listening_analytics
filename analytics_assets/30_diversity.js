function sessionVariety(items) {
  const counts = items.map((item) => item.artistCount).sort((a, b) => a - b);
  const total = items.length;
  const singleArtist = counts.filter((n) => n === 1).length;
  // Ogni sessione con una sola riproduzione ha per definizione un solo artista.
  const onePlay = items.filter((item) => item.n === 1).length;
  return {
    total,
    mean: total ? counts.reduce((sum, n) => sum + n, 0) / total : null,
    median: quantile(counts, 0.5),
    max: counts.at(-1) ?? null,
    singleArtist,
    multiplePlays: total - onePlay,
    singleArtistMultiplePlays: singleArtist - onePlay,
    distribution: groupSessions(items, 'artists'),
  };
}
function sessionVarietyCard(a) {
  const { items, cut } = sessionSummary(a);
  const stats = sessionVariety(items);
  const freq = stats.distribution;
  const share = (label, n, total) => [
    label,
    pct(total ? n / total : null),
    total ? fmt(n) + ' su ' + fmt(total) : 'Nessuna sessione con almeno due riproduzioni',
  ];
  const summary =
    '<div class="session-variety"><div><h4>Artisti distinti per sessione</h4>' +
    kpis([
      ['Media', f2(stats.mean)],
      ['Mediana', Number.isInteger(stats.median) ? fmt(stats.median) : f1(stats.median)],
      ['Massimo', fmt(stats.max)],
    ]) +
    '</div><div><h4>Sessioni con un solo artista</h4>' +
    kpis([
      share('Su tutte le sessioni', stats.singleArtist, stats.total),
      share('Da 2 riproduzioni in su', stats.singleArtistMultiplePlays, stats.multiplePlays),
    ]) +
    '</div></div>';
  return {
    html: card(
      'Varietà all’interno delle sessioni',
      summary +
        plotBox('sessionArtistDistribution') +
        dataTable(
          'distribuzione_artisti_sessione',
          ['Artisti distinti per sessione', 'Sessioni', 'Quota'],
          freq.labels.map((label, i) => [label, fmt(freq.counts[i]), freq.shares[i]]),
          'Artisti distinti per sessione',
        ),
      true,
      cut ? 'Per le sessioni che superano i confini del periodo contano solo le riproduzioni incluse.' : '',
    ),
    draw: () => plotSessionFrequencies(freq, 'sessionArtistDistribution'),
  };
}
function renderDiversity(a) {
  const je = state.jaccardEntity;
  const total = diversity(a.maps, a.total, a.repeat, a.lo, a.hi);
  const annual = [...a.annual].map(([y, v]) => {
    const [lo, hi] = boundYear(y, a.lo, a.hi);
    return { y, v, lo, hi, ...diversity(v.maps, v.total, v.repeat, lo, hi) };
  });
  const years = annual.map((i) => String(i.y));
  const yearly = fold(
    'annualData',
    'Riepilogo annuale · Varietà e scoperte',
    table(
      'riepilogo_varieta',
      [
        'Anno',
        'Copertura',
        'Giorni',
        'Artisti',
        'Brani',
        'Album',
        'Nuovi artisti',
        'Nuovi brani',
        'Nuovi album',
        'Nuovi artisti (%)',
        'Nuovi brani (%)',
        'Nuovi album (%)',
        'Riascolti',
        'Quota riascolti',
      ],
      annual.map((r) => [
        r.y,
        coverage(r, 'year'),
        r.hi - r.lo + 1,
        r.artists,
        r.tracks,
        r.albums,
        r.newArtists,
        r.newTracks,
        r.newAlbums,
        ...['Artists', 'Tracks', 'Albums'].map((k) =>
          pct(r[k.toLowerCase()] ? r['new' + k] / r[k.toLowerCase()] : null),
        ),
        r.repeat,
        pct(r.repeatShare),
      ]),
      { title: 'Varietà e scoperte' },
    ),
  );
  const sets = annual.map((r) => r.v.maps[je]),
    sim = sets.map((s) => sets.map((v) => jaccard(s, v)));
  const pairs = sets.map((s, i) =>
    sets.map((v, j) => {
      const union = sim[i][j] == null ? 0 : Math.round((s.size + v.size) / (1 + sim[i][j]));
      return [s.size + v.size - union, union];
    }),
  );
  const content =
    years.length === 1
      ? empty('Per confrontare anni diversi estendi il periodo.')
      : plotBox('jaccard') +
        dataTable(
          'jaccard_matrix',
          ['Anno', ...years],
          sim.map((r, i) => [years[i], ...r.map(pct)]),
          'Jaccard · ' + entities[je],
        ) +
        table(
          'jaccard_coppie',
          ['Anno A', 'Anno B', 'In comune', 'Unione', 'Somiglianza'],
          pairs.flatMap((r, i) => r.slice(0, i).map((v, j) => [years[i], years[j], ...v, pct(sim[i][j])])),
          { summary: 'Dettaglio delle coppie', title: entities[je] },
        );
  const similarity = card(
    'Somiglianza tra anni · Jaccard',
    controls(choose('jaccardEntity', 'Confronta', entityOptions, je)) + content,
    true,
    'La percentuale indica quanti elementi sono in comune sul totale degli elementi distinti dei due anni.',
  );
  const quota = topShareCard(a);
  const variety = sessionVarietyCard(a);
  const e = state.discoveryEntity,
    g = state.discoveryGrain,
    periods = entityPeriods(a, e, g);
  const counts = periods.map((p) => discoveryBreakdown(p, e)),
    share = state.discoveryScale === 'share',
    distinct = state.discoveryScale === 'distinct';
  const names =
    e === 1
      ? ['Già presenti', 'Nuovi · artista noto', 'Nuovi · artista nuovo']
      : ['Già presenti', 'Nuovi nello storico'];
  const all = a.lo === 0 && a.hi === lastIndex;
  const cards = ['Artists', 'Tracks', 'Albums'].map((k, i) => [
    entities[i] + ' distinti',
    fmt(total[k.toLowerCase()]),
    all ? 'Nell’intero storico' : fmt(total['new' + k]) + ' nuovi nello storico',
  ]);
  const ctrls = controls(
    choose('discoveryEntity', 'Mostra', entityOptions, e) +
      choose('discoveryGrain', 'Raggruppa per', periodOptions, g) +
      choose(
        'discoveryScale',
        'Valori',
        [
          ['share', 'Quota di nuovi'],
          ['count', 'Conteggio per tipo'],
          ['distinct', 'Totale distinto'],
        ],
        state.discoveryScale,
      ),
  );
  const x = periods.map((p) => periodText(p.label));
  const traces = distinct
    ? [
        bar(
          x,
          periods.map((p) => p.map.size),
          entities[e] + ' distinti',
        ),
      ]
    : names.map((name, j) => ({
        ...bar(
          x,
          periods.map((p, i) => (share ? (p.map.size ? counts[i][j] / p.map.size : null) : counts[i][j])),
          name,
          ['#a5bac4', colors[0], colors[1]][j],
        ),
        customdata: periods.map((p, i) => [
          fmt(counts[i][j]),
          fmt(p.map.size),
          pct(p.map.size ? counts[i][j] / p.map.size : null),
        ]),
        hovertemplate:
          '%{x} · %{fullData.name}<br>%{customdata[0]} su %{customdata[1]} · %{customdata[2]}<extra></extra>',
      }));
  const freq = new Map();
  for (const v of a.maps[1].values()) freq.set(v[0], (freq.get(v[0]) || 0) + 1);
  const dist = [...freq].sort(([x], [y]) => x - y),
    tail = dist.filter(([x]) => x > 10).reduce((s, [x, y]) => s + y, 0);
  const compressed = tail && !state.distributionFull;
  const visible = compressed
    ? [...Array.from({ length: 10 }, (_, i) => [String(i + 1), freq.get(i + 1) || 0]), ['>10', tail]]
    : dist;
  const details = card(
    'Quante volte torna un brano?',
    (tail
      ? controls(
          choose(
            'distributionFull',
            'Scala',
            [
              [false, 'Raggruppa oltre 10'],
              [true, 'Tutti i valori'],
            ],
            state.distributionFull,
          ),
        )
      : '') +
      plotBox('trackPlayDistribution') +
      dataTable(
        'distribuzione_ascolti_brani',
        ['Riproduzioni', 'Brani', 'Quota'],
        dist.map(([k, n]) => [k, n, pct(n / total.tracks)]),
        'Frequenze esatte',
      ),
    true,
    'Il ' +
      pct((freq.get(1) || 0) / total.tracks) +
      ' dei brani compare una sola volta. La tabella conserva le frequenze esatte.',
  );
  mount(
    kpis([
      ...cards,
      [
        'Quota di riascolti',
        pct(total.repeatShare),
        [
          fmt(total.repeat) + ' su ' + fmt(a.total[0]),
          'Riproduzioni di brani già ascoltati almeno una volta in passato.',
        ],
      ],
    ]) +
      card(
        'Varietà e scoperte',
        ctrls +
          plotBox('discovery') +
          dataTable(
            'scoperte_per_periodo',
            [
              'Periodo',
              'Copertura',
              'Giorni',
              entities[e] + ' distinti',
              ...names.flatMap((n) => [n, n + ' (%)']),
            ],
            periods.map((p, i) => [
              p.label,
              coverage(p, g),
              p.hi - p.lo + 1,
              p.map.size,
              ...counts[i].flatMap((n) => [n, pct(p.map.size ? n / p.map.size : null)]),
            ]),
            'Scoperte · ' + entities[e],
          ),
        true,
        'Nuovo significa osservato per la prima volta nello storico. ' +
          (e === 1 ? 'Un artista è nuovo se compare per la prima volta nello stesso intervallo. ' : '') +
          (a.lo === 0 ? 'Il primo intervallo non ha uno storico precedente. ' : ''),
      ) +
      yearly +
      quota.html +
      card(
        'Riascolti per anno',
        plotBox('repeat') +
          dataTable(
            'riascolti',
            ['Anno', 'Riproduzioni', 'Riascolti', 'Quota'],
            annual.map((r) => [r.y, r.v.total[0], r.repeat, pct(r.repeatShare)]),
            'Quota di riascolti',
          ),
        true,
      ) +
      details +
      variety.html +
      similarity,
  );
  quota.draw();
  variety.draw();
  bind('jaccardEntity', 'jaccardEntity', Number);
  if (years.length > 1) {
    renderPlot(
      'jaccard',
      [
        {
          type: 'heatmap',
          x: years,
          y: years,
          z: sim,
          customdata: pairs,
          zmin: 0,
          zmax: 1,
          hoverongaps: false,
          colorscale: [
            [0, '#eaf6ed'],
            [0.5, '#57b576'],
            [1, '#0e5c2c'],
          ],
          colorbar: {
            orientation: 'h',
            len: $('jaccard').clientWidth < 520 ? 0.98 : 0.6,
            thickness: 11,
            x: 0.5,
            xanchor: 'center',
            yanchor: 'top',
            y: -0.22,
            ypad: 4,
            outlinewidth: 0,
            ticklen: 0,
            nticks: 5,
            tickformat: '.0%',
          },
          hovertemplate: '%{y} / %{x}<br>%{customdata[0]} su %{customdata[1]} · %{z:.1%}<extra></extra>',
        },
      ],
      {
        height: Math.max(420, years.length * 26 + 120),
        margin: { l: 44, b: 105, r: 12, t: 12 },
        xaxis: {
          type: 'category',
          tickangle: 0,
          nticks: Math.max(3, Math.floor($('jaccard').clientWidth / 54)),
        },
        yaxis: { type: 'category', autorange: 'reversed', dtick: 1, tickformat: '' },
        plot_bgcolor: '#edf0ef',
      },
    );
  }
  bind('discoveryEntity', 'discoveryEntity', Number);
  bind('discoveryGrain', 'discoveryGrain');
  bind('discoveryScale', 'discoveryScale');
  if (tail) bind('distributionFull', 'distributionFull', (v) => v === 'true');
  renderPlot('discovery', traces, {
    barmode: 'stack',
    height: 350,
    yaxis: share ? { range: [0, 1], tickformat: '.0%' } : { title: entities[e] + ' distinti' },
  });
  renderPlot(
    'repeat',
    [
      {
        ...line(
          years,
          annual.map((i) => i.repeatShare),
          'Riascolti',
          colors[0],
        ),
        mode: 'lines+markers',
        hovertemplate: '%{x} · %{y:.1%}<extra></extra>',
      },
    ],
    { height: 245, yaxis: { range: [0, 1.02], tickformat: '.0%' } },
  );
  renderPlot(
    'trackPlayDistribution',
    [
      {
        ...bar(
          visible.map((r) => r[0]),
          visible.map((r) => r[1]),
          'Brani',
        ),
        hovertemplate: '%{x} riproduzioni · %{y:,.0f} brani<extra></extra>',
      },
    ],
    {
      xaxis: {
        type: compressed ? 'category' : 'linear',
        tickformat: compressed ? '' : ',.0f',
        title: 'Riproduzioni per brano',
      },
      yaxis: { title: 'Brani' },
    },
  );
}
function topPeriods(a, e, m, grain) {
  const periods = entityPeriods(a, e, grain),
    tops = periods.map((p) => ranking(p.map, e, m, 10));
  return { periods, tops };
}
function shareTraces(periods, tops, m, e, x) {
  const shares = Array.from({ length: 10 }, (_, i) => ({
    ...bar(
      x,
      tops.map((top, j) => (top[i] ? top[i][1][m] / periods[j].total[m] : null)),
      'Nº ' + (i + 1),
      'hsl(146,50%,' + (25 + i * 5.7) + '%)',
    ),
    customdata: tops.map((t) => (t[i] ? esc(getLabel(e, t[i][0])) : '')),
    hovertemplate: '%{x} · %{fullData.name}<br>%{customdata} · %{y:.1%}<extra></extra>',
  }));
  shares.push({
    ...bar(
      x,
      periods.map((p, i) =>
        p.total[m] ? (p.total[m] - tops[i].reduce((s, [id, v]) => s + v[m], 0)) / p.total[m] : null,
      ),
      'Fuori Top 10',
      '#cad3cd',
    ),
    hovertemplate: '%{x} · fuori Top 10 · %{y:.1%}<extra></extra>',
  });
  return shares;
}
function topShareCard(a) {
  const { shareEntity: e, diversityMetric: m, shareGrain: g } = state;
  const { periods, tops } = topPeriods(a, e, m, g),
    x = periods.map((p) => periodText(p.label));
  const unit = metrics[m],
    suffix = g === 'month' ? 'mese' : 'anno';
  const sumTop = (top) => top.reduce((sum, [, v]) => sum + v[m], 0);
  const share = a.total[m] ? sumTop(ranking(a.maps[e], e, m, 10)) / a.total[m] : null;
  const ratios = periods.map((p, i) => (p.total[m] ? sumTop(tops[i]) / p.total[m] : null));
  const rows = [],
    artists = [];
  tops.forEach((top, i) =>
    top.forEach(([id, v], j) => {
      artists.push(id);
      rows.push([
        periods[i].label,
        coverage(periods[i], g),
        j + 1,
        getLabel(e, id),
        labelValue(value(v, m), m),
        pct(v[m] / periods[i].total[m]),
        ...displayVec(v).filter((_, k) => k !== m),
        ...(e === 1 ? [trackCodes(id)] : []),
      ]);
    }),
  );
  const detail = table(
    'top10_per_periodo',
    [
      'Periodo',
      'Copertura',
      'Posizione',
      'Nome',
      unit,
      'Quota',
      ...metrics.filter((_, i) => i !== m),
      ...(e === 1 ? ['URI del brano · intero storico'] : []),
    ],
    rows,
    {
      summary: 'Top 10 per ciascun ' + suffix,
      title: unit,
      artists: e === 0 ? artists : null,
      artistCol: 3,
      left: [0, 1, 3],
      wrap: [3],
    },
  );

  const filter = controls(
    choose('shareEntity', 'Top 10', entityOptions, e) +
      choose('diversityMetric', 'Indicatore', metricOptions, m) +
      choose('shareGrain', 'Raggruppa per', periodOptions, g),
  );
  const traces = shareTraces(periods, tops, m, e, x);
  const chart = card(
    'Percentuale sul totale · ' + unit.toLowerCase(),
    plotBox('topShare') +
      dataTable(
        'quote_top',
        ['Periodo', ...traces.map((t) => t.name)],
        periods.map((p, i) => [p.label, ...traces.map((t) => pct(t.y[i]))]),
        unit,
      ) +
      detail,
    true,
    'Dal verde scuro del primo posto al verde chiaro del decimo. Il grigio indica la quota fuori dalla Top 10.',
  );
  const html = card(
    'Quota Top 10',
    filter +
      (share == null
        ? empty('Nessuna riproduzione per questo indicatore.')
        : `<p class="top-summary"><strong>${pct(share)}</strong> ${m === 2 ? 'dei minuti ascoltati' : m === 1 ? 'delle riproduzioni oltre 30 s' : 'delle riproduzioni'} nel periodo</p>` +
          plotBox('topRatio') +
          dataTable(
            'quota_top10',
            ['Periodo', 'Copertura', 'Quota Top 10'],
            periods.map((p, i) => [p.label, coverage(p, g), pct(ratios[i])]),
            entities[e] + ' · ' + unit,
          ) +
          fold('shares', 'Dettaglio per posizione', chart)),
    true,
  );
  return {
    html,
    draw() {
      bind('shareEntity', 'shareEntity', Number);
      bind('diversityMetric', 'diversityMetric', Number);
      bind('shareGrain', 'shareGrain');
      if (share == null) return;
      renderPlot(
        'topRatio',
        [
          {
            ...line(x, ratios, 'Top 10', colors[0]),
            mode: 'lines+markers',
            hovertemplate: '%{x} · %{y:.1%}<extra></extra>',
          },
        ],
        { height: 250, yaxis: { range: [0, 1.02], tickformat: '.0%' } },
      );
      renderPlot('topShare', traces, {
        height: 365,
        barmode: 'stack',
        showlegend: false,
        barcornerradius: 0,
        yaxis: { range: [0, 1], tickformat: '.0%' },
      });
    },
  };
}
