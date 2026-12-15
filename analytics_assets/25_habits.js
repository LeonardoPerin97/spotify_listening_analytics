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
  const activity = streaks(a);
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
  mount('<div class="grid">' + grid + marginal + continuous + '</div>');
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
