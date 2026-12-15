function rankBars(entries, e, m, total) {
  if (!entries.length) return empty('Nessuna riproduzione per questa misura.');
  return (
    '<ol class="leaders">' +
    entries
      .map(
        ([id, v]) =>
          `<li><div class="leader-row"><span class="leader-name">${e ? esc(getLabel(e, id)) : artistLink(id)}</span><span class="leader-minutes">${labelValue(value(v, m), m)} ${unitFor(m)} · ${pct(v[m] / total)}</span></div><div class="leader-track" aria-hidden="true"><i style="width:${(100 * v[m]) / entries[0][1][m]}%"></i></div></li>`,
      )
      .join('') +
    '</ol>'
  );
}
function renderRankings(a) {
  const form = `<form id="rankingForm" class="controls">${rankingEntityPicker('rankingEntity')}${choose('rankingMetric', 'Indicatore', metricOptions, state.rankingMetric)}${control('Top N', `<input id="rankingSize" type="number" min="1" max="1000" step="1" required value="${esc(state.rankingSize)}">`)}</form>`;
  mount(backControl() + form + '<div id="rankingResults"></div>');
  bind('rankingMetric', 'rankingMetric', Number);
  const input = $('rankingSize');
  function updateSize() {
    if (!input.validity.valid || input.valueAsNumber === state.rankingSize) return;
    state.rankingSize = input.valueAsNumber;
    renderRankingResults(a);
  }
  input.oninput = updateSize;
  input.onblur = () => {
    updateSize();
    input.value = String(state.rankingSize);
  };
  $('rankingForm').onsubmit = (ev) => {
    ev.preventDefault();
    updateSize();
  };
  renderRankingResults(a);
}
function renderRankingResults(a) {
  const e = state.rankingEntity,
    m = state.rankingMetric,
    n = state.rankingSize,
    r = ranking(a.maps[e], e, m, n),
    total = a.total[m];
  const headers = [
    'Pos.',
    'Nome',
    metrics[m],
    'Quota',
    ...metrics.filter((_, i) => i !== m),
    ...(e === 1 ? ['URI del brano · intero storico'] : []),
  ];
  const rows = r.map(([id, v], i) => [
    i + 1,
    getLabel(e, id),
    labelValue(value(v, m), m),
    pct(v[m] / total),
    ...displayVec(v).filter((_, j) => j !== m),
    ...(e === 1 ? [trackCodes(id)] : []),
  ]);
  const title = 'Top ' + fmt(r.length) + ' · ' + entities[e] + ' per ' + metrics[m].toLowerCase();
  const results = $('rankingResults');
  results.innerHTML = r.length
    ? card(
        title,
        '<div id="rankingChart" class="plot-scroll">' +
          rankBars(r.slice(0, 100), e, m, total) +
          '</div>' +
          dataTable('classifica', headers, rows, title, {
            left: [1],
            wrap: [1],
            artists: e === 0 ? r.map((r) => r[0]) : null,
            artistCol: 1,
          }),
        true,
        (r.length > 100 ? '100 posizioni mostrate su ' + fmt(r.length) + '. ' : '') +
          'Barre rispetto al primo posto. Quote sul totale del periodo.',
      )
    : empty(
        m === 1 && a.total[0]
          ? 'Nessun ascolto supera i 30 secondi. Cambia indicatore.'
          : 'Nessun ascolto in queste date.',
      );
  results.querySelectorAll('[data-table]').forEach(fillTable);
  if (r.length) {
    const tools = $('rankingChart').nextElementSibling.querySelector('.actions');
    tools.insertAdjacentHTML('beforeend', '<button id="rankingPng">PNG ↓</button>');
    $('rankingPng').onclick = () => rankImage(r.slice(0, 100), e, m, total, title);
  }
}
function rankImage(r, e, m, total, title) {
  const c = document.createElement('canvas'),
    ctx = c.getContext('2d');
  c.width = 1500;
  c.height = 140 + r.length * 62;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#192e21';
  ctx.font = 'bold 34px system-ui';
  ctx.fillText(title, 40, 52);
  ctx.font = '23px system-ui';
  ctx.fillText(periodName(state.lo, state.hi) + ' · ' + DATA.zone, 40, 95);
  r.forEach(([id, v], i) => {
    const y = 151 + i * 62;
    ctx.fillStyle = '#17291f';
    ctx.textAlign = 'left';
    ctx.fillText(i + 1 + '. ' + getLabel(e, id), 40, y, 990);
    ctx.textAlign = 'right';
    ctx.fillText(labelValue(value(v, m), m) + ' ' + unitFor(m) + ' · ' + pct(v[m] / total), 1450, y);
    ctx.fillStyle = colors[0];
    ctx.fillRect(40, y + 11, (1410 * v[m]) / r[0][1][m], 8);
  });
  const link = document.createElement('a');
  link.download = 'classifica.png';
  link.href = c.toDataURL();
  link.click();
}
