function select(id, options, current) {
  return `<select id="${id}">${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(current) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
}
const metricOptions = metrics.map((v, i) => [i, v]);
const entityOptions = entities.map((v, i) => [i, v]);
const periodOptions = [
  ['year', 'Anno'],
  ['month', 'Mese'],
];
const grainOptions = [
  ['day', 'Giorno'],
  ['week', 'Settimana (lun–dom)'],
  ['month', 'Mese'],
  ['quarter', 'Trimestre'],
  ['year', 'Anno'],
];
function control(name, html) {
  return `<label>${esc(name)}${html}</label>`;
}
// Le stesse icone identificano artisti, brani e album nella sintesi e nelle classifiche.
const entitySymbols = [
  '<circle cx="10" cy="7.5" r="4"/><path d="M2.5 20v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1M17 4.5a3.4 3.4 0 0 1 0 6.4M19 13.6c1.7.9 2.5 2.3 2.5 4.4v1"/>',
  '<path d="M8.5 17.5V6L21 3.5V15M8.5 9.5L21 7"/><ellipse cx="5.5" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="15.5" rx="3" ry="2.5"/>',
  '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2.5"/><path d="M5.7 12A6.3 6.3 0 0 1 12 5.7M18.3 12a6.3 6.3 0 0 1-6.3 6.3"/>',
];
function entityIcon(index) {
  return `<svg class="entity-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${entitySymbols[index]}</svg>`;
}
function rankingEntityPicker(id, field = "rankingEntity", caption = "Classifica") {
  return `<div class="ranking-entity-control">${caption ? `<span class="control-label">${caption}</span>` : ""}<div class="entity-picker" role="group" aria-label="Categoria">${entities
    .map(
      (name, entity) =>
        `<button id="${id}-${entity}" type="button" data-entity-field="${field}" value="${entity}" aria-pressed="${state[field] === entity}">${entityIcon(entity)}${name}</button>`,
    )
    .join('')}</div></div>`;
}
function card(title, body, wide = false, note = '') {
  return `<div class="card ${wide ? 'wide' : ''}"><h3>${esc(title)}</h3>${note ? `<p class="note">${esc(note)}</p>` : ''}${body}</div>`;
}
function plotBox(id) {
  return `<div class="plot" id="${id}"></div>`;
}
function kpis(items) {
  return `<div class="kpis">${items
    .map(
      ([l, v, s, icon]) =>
        `<div class="kpi${icon != null ? ' entity-kpi' : ''}">${icon != null ? entityIcon(icon) : ''}<span>${esc(l)}</span><b>${esc(v)}</b>${
          s
            ? [s]
                .flat()
                .map((note) => `<small>${esc(note)}</small>`)
                .join('')
            : ''
        }</div>`,
    )
    .join('')}</div>`;
}
function safeCsv(s) {
  s = String(s ?? '');
  if (/^[\s]*[=+@-]/.test(s) && !/^[-+]?\d+(?:[.,]\d+)?%?$/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function downloadCsv(name, rows) {
  const csv = '\ufeff' + rows.map((r) => r.map(safeCsv).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function line(x, y, name, color) {
  return { type: 'scatter', mode: 'lines', x, y, name, line: { color, width: 2 }, connectgaps: false };
}
// Un solo riempimento per le barre. Le serie multiple possono indicare il proprio colore.
const barFill = typeof getComputedStyle === 'function'
  ? getComputedStyle(document.documentElement).getPropertyValue('--bar-fill').trim()
  : '#35a261';
function bar(x, y, name, color) {
  return { type: 'bar', x, y, name, marker: { color: color || barFill } };
}
function bind(id, prop, cast = (value) => value) {
  $(id).onchange = (event) => {
    state[prop] = cast(event.target.value);
    render();
    $(id).focus({ preventScroll: true });
  };
}

const datasets = new Map(),
  expanded = new Set();
const artistLink = (id, label = DATA.artists[id]) =>
  `<button class="artist-link" data-profile="${id}" title="Apri scheda artista">${esc(label)}</button>`;
const choose = (id, label, options, selected) => control(label, select(id, options, selected));
const controls = (body) => '<div class="controls">' + body + '</div>';
function segmented(prop, options, label) {
  return `<div class="switch" role="group" aria-label="${esc(label)}">${options.map(([key, title]) => `<button type="button" id="${prop}-${key}" data-choice="${prop}" value="${key}" aria-pressed="${state[prop] === key}">${esc(title)}</button>`).join('')}</div>`;
}
function fold(id, title, content, isOpen = false) {
  return `<details id="${id}" class="fold" ${expanded.has(id) || isOpen ? 'open' : ''}><summary>${esc(title)}</summary>${content}</details>`;
}
function table(id, headers, rows, opts = {}) {
  const { summary = '', title = summary || 'Dati', open = false } = opts;
  datasets.set(id, { headers, rows, opts });
  const content = `<div id="rows-${id}" data-table="${id}"></div>`;
  const download = `<button type="button" data-download="${id}" aria-label="Scarica CSV · ${esc(title)}">CSV ↓</button>`;
  if (!summary) return `<div class="tabletools">${download}</div>` + content;
  return `<div class="data-tools"><details class="table-details" id="data-${id}" ${open || expanded.has('data-' + id) ? 'open' : ''}><summary>${esc(summary)} · ${fmt(rows.length)} ${rows.length === 1 ? 'riga' : 'righe'}</summary>${content}</details><div class="actions">${download}</div></div>`;
}
function fillTable(node) {
  const id = node.dataset.table,
    d = datasets.get(id);
  if (!d || node.closest('details:not([open])') || !node.getClientRects().length) return;
  const { headers, rows, opts } = d,
    { left = [0], wrap = [], artists, artistCol = 0 } = opts;
  const cls = (i) => `class="${left.includes(i) ? 'left' : ''} ${wrap.includes(i) ? 'long' : ''}"`;
  node.innerHTML = `<div class="tablewrap" tabindex="0" role="region" aria-label="${esc(opts.title || id.replaceAll('_', ' '))}"><table id="${id}" aria-rowcount="${rows.length + 1}"><thead><tr>${headers.map((v, i) => `<th scope="col" ${cls(i)}>${esc(v)}</th>`).join('')}</tr></thead><tbody></tbody></table></div>`;
  const wrapNode = node.firstElementChild,
    body = wrapNode.querySelector('tbody');
  // Le tabelle molto lunghe crescono allo scorrimento. Il CSV comprende sempre tutte le righe.
  let loaded = 0;
  const appendRows = (limit) => {
    if (limit <= loaded) return;
    const end = Math.min(rows.length, limit);
    const html = rows
      .slice(loaded, end)
      .map(
        (r, j) =>
          '<tr>' +
          r
            .map(
              (v, i) =>
                `<td ${cls(i)}>${artists && i === artistCol ? artistLink(artists[loaded + j], v) : esc(v)}</td>`,
            )
            .join('') +
          '</tr>',
      )
      .join('');
    body.insertAdjacentHTML('beforeend', html);
    loaded = end;
    if (loaded >= rows.length) wrapNode.onscroll = null;
  };
  wrapNode.ensureRows = appendRows;
  wrapNode.onscroll = () => {
    if (wrapNode.scrollTop + wrapNode.clientHeight >= wrapNode.scrollHeight - 650) appendRows(loaded + 500);
  };
  appendRows(rows.length <= 5000 ? rows.length : 1000);
}
function exportRows(id) {
  const { headers, rows, opts } = datasets.get(id);
  const meta = [iso(opts.lo ?? state.lo), iso(opts.hi ?? state.hi), DATA.zone, opts.title || id.replaceAll('_', ' ')];
  downloadCsv(id + '_' + meta[0] + '_' + meta[1], [
    ['Dal', 'Al', 'Fuso', 'Analisi', ...headers],
    ...rows.map((r) => [...meta, ...r]),
  ]);
}
function mount(html) {
  for (const el of $('panel').querySelectorAll('.js-plotly-plot')) Plotly.purge(el);
  $('panel').innerHTML = html;
  $('panel').querySelectorAll('[data-table]').forEach(fillTable);
}
$('panel').addEventListener(
  'toggle',
  (event) => {
    const d = event.target;
    if (!d.id || !d.isConnected) return;
    if (d.open) {
      expanded.add(d.id);
      d.querySelectorAll('[data-table]:empty').forEach(fillTable);
      d.querySelectorAll('.plot').forEach((p) => {
        if (p.drawLater && p.clientWidth) p.drawLater();
      });
    } else expanded.delete(d.id);
  },
  true,
);
function renderPlot(id, traces, extra = {}) {
  const node = $(id);
  if (!node) return;
  if (node.closest('details:not([open])') || !node.clientWidth) {
    node.drawLater = () => renderPlot(id, traces, extra);
    return;
  }
  node.drawLater = null;
  const small = node.clientWidth < 500,
    title =
      node.closest('.card')?.querySelector('h3')?.textContent ||
      node.closest('details')?.querySelector('summary')?.textContent ||
      id;
  node.setAttribute('aria-label', title);
  const palette = getComputedStyle(document.documentElement);
  const font = {
    family: palette.fontFamily,
    size: small ? 12 : 13,
    color: palette.getPropertyValue('--muted').trim(),
  };
  const layout = {
    height: small ? 295 : 320,
    autosize: true,
    paper_bgcolor: '#fff',
    plot_bgcolor: '#fff',
    font,
    hoverlabel: { bgcolor: '#1b2520', bordercolor: '#1b2520', font: { color: '#fff', size: 13 } },
    separators: ',.',
    colorway: colors,
    hovermode: 'closest',
    barcornerradius: 4,
    ...extra,
    margin: { l: small ? 43 : 58, r: 16, t: 16, b: 48, ...extra.margin },
    // Lascia lo spazio sotto l'asse orizzontale alle etichette e al selettore di zoom.
    legend: {
      orientation: 'h',
      x: 0,
      xanchor: 'left',
      y: 1.04,
      yanchor: 'bottom',
      font: { size: 12 },
      ...extra.legend,
    },
    xaxis: {
      automargin: true,
      showgrid: false,
      zeroline: false,
      type: 'category',
      nticks: small ? 6 : 12,
      ...extra.xaxis,
    },
    yaxis: { automargin: true, gridcolor: '#e4ece6', zeroline: false, tickformat: ',~f', ...extra.yaxis },
  };
  for (const axis of [layout.xaxis, layout.yaxis]) {
    if (typeof axis.title === 'string') axis.title = { text: axis.title, standoff: 9 };
  }
  for (const t of traces) {
    if (t.mode === 'lines' && t.y?.filter((v) => v != null).length === 1) t.mode = 'lines+markers';
    if (!t.hovertemplate && ['bar', 'scatter'].includes(t.type))
      t.hovertemplate = '%{x}<br>%{y}<extra>%{fullData.name}</extra>';
  }
  const config = {
    responsive: true,
    displaylogo: false,
    displayModeBar: false,
    scrollZoom: false,
    doubleClick: 'reset',
  };
  Plotly.newPlot(node, traces, layout, config);
  const tools =
    node.parentNode.querySelector('.data-tools .actions') || node.parentNode.querySelector('.tabletools');
  if (tools && !tools.querySelector('[data-png]')) {
    tools.insertAdjacentHTML(
      'beforeend',
      `<button data-png="${id}" aria-label="Scarica PNG · ${esc(title)}">PNG ↓</button>`,
    );
    const reset = document.createElement('button');
    reset.className = 'reset-zoom';
    reset.hidden = true;
    reset.textContent = 'Ripristina zoom';
    const originalAxes = Object.fromEntries(
      ['xaxis', 'yaxis'].flatMap((axis) => {
        const settings = extra[axis] || {};
        return [
          [axis + '.autorange', settings.range ? false : (settings.autorange ?? true)],
          ...(settings.range ? [[axis + '.range', [...settings.range]]] : []),
        ];
      }),
    );
    let restoring = false;
    reset.onclick = async () => {
      restoring = true;
      try {
        await Plotly.relayout(node, structuredClone(originalAxes));
        reset.hidden = true;
      } finally {
        restoring = false;
      }
    };
    node.before(reset);
    node.on('plotly_relayout', (d) => {
      if (!restoring && Object.keys(d).some((k) => k.includes('.range'))) reset.hidden = false;
    });
  }
}
async function exportImage(id) {
  const n = $(id),
    canvas = document.createElement('canvas'),
    ctx = canvas.getContext('2d');
  const frame = n.closest('.card'),
    heading = n.getAttribute('aria-label') || id;
  const descriptor = frame?.querySelector('[data-download]')?.dataset.download;
  const context = datasets.get(descriptor)?.opts.title;
  const title =
    context && !heading.toLowerCase().includes(context.toLowerCase()) ? heading + ' · ' + context : heading;
  const scope = datasets.get(descriptor)?.opts;
  const when = periodName(scope?.lo ?? state.lo, scope?.hi ?? state.hi) + ' · ' + DATA.zone;
  const img = new Image();
  img.src = n.exportSvg ? n.exportSvg() :
    id === 'artistTrend'
      ? await artistTrendForExport(n)
      : await Plotly.toImage(n, { format: 'png', scale: 2 });
  await img.decode();
  canvas.width = Math.max(img.width, 1050);
  canvas.height = img.height + 126;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#182a20';
  ctx.font = 'bold 34px system-ui';
  ctx.fillText(title, 34, 50, canvas.width - 68);
  ctx.font = '25px system-ui';
  ctx.fillText(when, 34, 94);
  ctx.drawImage(img, (canvas.width - img.width) / 2, 118);
  const link = document.createElement('a');
  link.download = id + '.png';
  link.href = canvas.toDataURL();
  link.click();
}
const dataTable = (id, h, r, title, opts = {}) => table(id, h, r, { summary: 'Mostra dati', title, ...opts });
function empty(msg) {
  return `<div class="empty">${esc(msg)} <button data-all>Intero storico</button></div>`;
}
function periodText(k) {
  if (/^\d{4}-\d\d$/.test(k)) return months[Number(k.slice(5)) - 1].toLowerCase() + ' ' + k.slice(0, 4);
  if (/^\d{4}-\d\d-\d\d$/.test(k)) return humanDate.format(new Date(k + 'T00:00:00Z'));
  return k;
}
function partial(p, grain) {
  if (grain === 'day') return false;
  if (grain === 'week') return p.hi - p.lo !== 6;
  if (grain === 'quarter')
    return (
      dateOf(p.lo).getUTCDate() !== 1 ||
      calendar[p.lo].month % 3 !== 0 ||
      dateOf(p.hi + 1).getUTCDate() !== 1 ||
      dateOf(p.hi + 1).getUTCMonth() % 3 !== 0
    );
  return !isCompletePeriod(p, grain);
}
function seriesTrace(groups, grain, m, daily = false, type = 'bar') {
  const x = [],
    y = [],
    customdata = [];
  for (const [k, g] of groups) {
    const part = partial(g, grain);
    x.push(periodText(k));
    y.push(value(g.v, m) / (daily ? g.days : 1));
    customdata.push([compactPeriodName(g.lo, g.hi), g.days, part ? ' · parziale' : '']);
  }
  const unit = metrics[m] + (daily ? ' / giorno' : '');
  const t = type === 'line' ? line(x, y, unit, colors[0]) : bar(x, y, unit);
  return {
    ...t,
    customdata,
    hovertemplate:
      '%{customdata[0]}%{customdata[2]}<br>%{y:' +
      metricHoverFormat(m, daily) +
      '} ' +
      unit +
      '<extra></extra>',
  };
}
function coverage(p, g) {
  return partial(p, g) ? 'Parziale' : 'Completo';
}
function unitFor(m) {
  return m === 2 ? 'min' : 'ripr.';
}
function backControl() {
  return returnPoint
    ? `<button class="back" id="backToSource">‹ Torna a ${esc(returnPoint.label)}</button>`
    : '';
}

// Simboli e barre condivisi dalle schede di sintesi.
const outlinePaths = {
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  play: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M10 8l6 4-6 4Z',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M9 15l2 2 4-4',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  rise: 'M2 18h20M4 21h16M6 15a6 6 0 1 1 12 0M12 6V2m-3 3 3-3 3 3M2 14h1m18 0h1M4 8l1 1m14 0 1-1',
  set: 'M2 18h20M4 21h16M6 15a6 6 0 1 1 12 0M12 2v4m-3-3 3 3 3-3M2 14h1m18 0h1M4 8l1 1m14 0 1-1',
  moon: 'M21 13a9.5 9.5 0 1 1-10-10 7.8 7.8 0 0 0 10 10ZM18 2v5m-2.5-2.5h5',
  peak: 'M2 19l7-12 5 8 3-5 5 9z',
  rank: 'M4 9h16M4 15h16M10 3L7 21M17 3l-3 18',
  spark: 'M11 3l2.2 6.7L20 12l-6.8 2.3L11 21l-2.3-6.7L2 12l6.7-2.3ZM20 2v5m-2.5-2.5h5',
};
function outlineIcon(name) {
  return typeof name === 'number' ? entityIcon(name) :
    `<svg class="outline-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${outlinePaths[name]}"/></svg>`;
}
function greenBar(ratio) {
  return `<span class="green-bar" aria-hidden="true"><i style="width:${100 * (ratio ?? 0)}%"></i></span>`;
}
function smallStats(items) {
  return '<div class="mini-stats">' + items.map(([l,v]) =>
    `<div><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('') + '</div>';
}
function labelledSelect(id, label, options, current) {
  return `<label><span class="visually-hidden">${esc(label)}</span>${select(id,options,current)}</label>`;
}
function stepButtons(id, label, index, length) {
  return `<div class="step-buttons"><button id="${id}Prev" aria-label="${label} precedente" ${index === 0 ? 'disabled' : ''}>‹</button><button id="${id}Next" aria-label="${label} successivo" ${index + 1 >= length ? 'disabled' : ''}>›</button></div>`;
}
