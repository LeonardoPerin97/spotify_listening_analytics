// Sessioni globali, contenuto calcolato unicamente sugli eventi nel filtro.
function sessionSummary(a) {
  if (a.sessionStats) return a.sessionStats;
  const rows = DATA.events,
    start = lowerBoundDay(rows, a.lo),
    stop = lowerBoundDay(rows, a.hi + 1);
  const items = [];
  for (let i = start; i < stop; i++) {
    const [day, , ms, , , , id] = rows[i];
    if (items.at(-1)?.id !== id) items.push({ id, start: day, ms: 0, n: 0, cut: rows[i - 1]?.[6] === id });
    const x = items.at(-1);
    x.ms += ms;
    x.n++;
    x.end = day;
  }
  if (items.length && rows[stop]?.[6] === items.at(-1).id) items.at(-1).cut = true;
  const mins = items.map((x) => x.ms / 60000).sort((a, b) => a - b),
    counts = items.map((x) => x.n).sort((a, b) => a - b);
  a.sessionStats = {
    items,
    cut: items.filter((i) => i.cut).length,
    stats: [
      ['Media', null],
      ['Mediana', 0.5],
      ['25° percentile', 0.25],
      ['75° percentile', 0.75],
      ['90° percentile', 0.9],
      ['95° percentile', 0.95],
      ['Minimo', 0],
      ['Massimo', 1],
    ].map(([label, p]) => [
      label,
      ...[mins, counts].map((values) =>
        p == null ? values.reduce((sum, n) => sum + n, 0) / values.length : quantile(values, p),
      ),
    ]),
  };
  return a.sessionStats;
}
function streaks(a) {
  const list = [];
  let start = null;
  for (let i = 0; i <= a.daily.length; i++) {
    if (a.daily[i]?.[0]) {
      start ??= i;
      continue;
    }
    if (start != null) {
      list.push([a.lo + start, a.lo + i - 1, i - start]);
      start = null;
    }
  }
  return list.sort((a, b) => b[2] - a[2] || a[0] - b[0]);
}
function renderHabits(a) {
  const m = state.habitsMetric,
    nd = Array(7).fill(0);
  for (let i = a.lo; i <= a.hi; i++) nd[calendar[i].wd]++;
  const heat = a.heat.map((row, j) => row.map((v) => (nd[j] ? value(v, m) / nd[j] : null)));
  const weekday = heat.map((row, j) => (nd[j] ? row.reduce((x, y) => x + y, 0) : null));
  const hours = Array.from(
    { length: 24 },
    (_, h) => a.heat.reduce((sum, row) => sum + value(row[h], m), 0) / a.daily.length,
  );
  const unit = metrics[m] + ' / giorno',
    hourLabels = hours.map((_, i) => String(i).padStart(2, '0'));
  const print = f2;
  const activity = streaks(a),
    s = sessionSummary(a);
  const grid = card(
    'Ascolti per giorno e ora',
    controls(choose('habitsMetric', 'Indicatore', metricOptions, m)) +
      plotBox('heat') +
      dataTable(
        'giorni_ore',
        ['Ora', ...days],
        hourLabels.map((h, i) => [h + ':00', ...heat.map((r) => print(r[i]))]),
        unit,
      ),
    true,
  );
  const marginal =
    card(
      'Giorni della settimana',
      plotBox('weekday') +
        dataTable(
          'giorni_settimana',
          ['Giorno', 'Occorrenze', unit],
          days.map((d, i) => [d, nd[i], print(weekday[i])]),
          unit,
        ),
      false,
      'Media sulle occorrenze di ciascun giorno.',
    ) +
    card(
      'Ora del giorno',
      plotBox('hours') +
        dataTable(
          'ore',
          ['Ora', unit],
          hours.map((v, i) => [hourLabels[i] + ':00', print(v)]),
          unit,
        ),
      false,
      'Media per fascia oraria su tutti i giorni.',
    );
  const continuous = card(
    'Continuità di ascolto',
    kpis([
      activeDayCard(a.daily.filter((v) => v[0]).length, a.daily.length),
      ['Sequenza massima', fmt(activity[0]?.[2] || 0), 'giorni consecutivi'],
      ['Alla fine del periodo', fmt(activity.find((x) => x[1] === a.hi)?.[2] || 0), 'giorni consecutivi'],
      ['Sessioni di ascolto', fmt(s.items.length), 'separate da una pausa di almeno 30 min'],
    ]) +
      table(
        'streak',
        ['Inizio', 'Fine', 'Giorni'],
        activity.slice(0, 20).map(([l, h, n]) => [iso(l), iso(h), n]),
        { summary: 'Sequenze più lunghe' },
      ),
    true,
    'Qui contano tutte le riproduzioni positive, indipendentemente dall’indicatore dei grafici.',
  );
  const cutNote = s.cut
    ? `<p class="note">${s.cut === 1 ? 'Una sessione si estende' : 'Due sessioni si estendono'} oltre le date selezionate. Contano solo le riproduzioni nel periodo.</p>`
    : '';
  const sessions = card(
    'Minuti e riproduzioni per sessione',
    cutNote +
      table(
        'statistiche_sessioni',
        ['Statistica', 'Minuti ascoltati', 'Riproduzioni'],
        s.stats.map(([name, time, n]) => [
          name,
          time < 0.005 ? '< 0,01' : f2(time),
          Number.isInteger(n) ? fmt(n) : f2(n),
        ]),
        { title: 'Statistiche per sessione' },
      ) +
      dataTable(
        'sessioni',
        [
          'Sessione',
          'Primo giorno incluso',
          'Ultimo giorno incluso',
          'Riproduzioni',
          'Minuti',
          'In parte fuori periodo',
        ],
        s.items.map((x) => [x.id + 1, iso(x.start), iso(x.end), x.n, f2(x.ms / 60000), x.cut ? 'Sì' : 'No']),
        'Sessioni di ascolto',
      ),
    true,
  );
  mount('<div class="grid">' + grid + marginal + continuous + sessions + '</div>');
  bind('habitsMetric', 'habitsMetric', Number);
  const narrow = $('heat').clientWidth < 620;
  const hover = '%{z:' + metricHoverFormat(m, true) + '} ' + unit;
  renderPlot(
    'heat',
    [
      {
        type: 'heatmap',
        x: narrow ? days : hourLabels,
        y: narrow ? hourLabels : days,
        z: narrow ? hourLabels.map((_, i) => heat.map((r) => r[i])) : heat,
        zmin: 0,
        zmax: Math.max(...heat.flat()) || 1,
        colorscale: [
          [0, '#e6f4ea'],
          [0.46, '#69cc8d'],
          [1, '#085d31'],
        ],
        xgap: 1,
        ygap: 1,
        hoverongaps: false,
        colorbar: {
          orientation: 'h',
          len: narrow ? 0.87 : 0.5,
          thickness: 10,
          x: 0.5,
          xanchor: 'center',
          yanchor: 'top',
          y: narrow ? -0.03 : -0.155,
          ypad: 4,
          outlinewidth: 0,
          ticklen: 0,
          tickfont: { size: 11 },
          nticks: 5,
        },
        hovertemplate: (narrow ? '%{x}, ore %{y}' : '%{y}, ore %{x}') + ':00<br>' + hover + '<extra></extra>',
      },
    ],
    {
      height: narrow ? 555 : 352,
      margin: { l: narrow ? 33 : 45, b: narrow ? 62 : 92, r: 12, t: narrow ? 32 : 12 },
      xaxis: {
        side: narrow ? 'top' : 'bottom',
        type: 'category',
        dtick: 1,
        tickangle: 0,
        tickfont: { size: narrow ? 11 : 12 },
      },
      yaxis: { type: 'category', autorange: 'reversed', dtick: 1, tickformat: '' },
    },
  );
  for (const [id, x, y] of [
    ['weekday', days, weekday],
    ['hours', hourLabels, hours],
  ])
    renderPlot(
      id,
      [
        {
          ...bar(x, y, unit),
          hovertemplate: '%{x} · %{y:' + metricHoverFormat(m, true) + '}<extra>' + unit + '</extra>',
        },
      ],
      {
        xaxis: { dtick: id === 'hours' ? ($('hours').clientWidth < 420 ? 4 : 2) : 1 },
        yaxis: { rangemode: 'tozero' },
      },
    );
}
