// Stessa scelta dell'edizione usata nella scheda artista, sul solo periodo attivo.
const rankingArtistIds = new Map(DATA.artists.map((name, i) => [name, i]));
function rankItems(entries, e, m, total, lo, hi) {
  const songs = e === 1 ? trackBreakdown(entries, DATA.events, lo, hi, m).series : null;
  return entries.map(([id, v]) => {
    const artist = e === 1 ? DATA.tracks[id][2] : e === 2 ? DATA.albums[id][1] : DATA.artists[id];
    return {
      title: e === 1 ? trackName(id) : e === 2 ? DATA.albums[id][0] : artist,
      artist, artistId: e === 0 ? id : rankingArtistIds.get(artist),
      album: e === 1 ? songs.get(id).album : e === 2 ? id : null,
      amount: labelValue(value(v, m), m) + ' ' + unitFor(m),
      share: pct(v[m] / total),
      width: v[m] / entries[0][1][m],
    };
  });
}
function rankBars(items, e) {
  const rows = items.map(({title, artist, artistId, album, amount, share, width}) => {
    const by = artistId === undefined ? esc(artist) : artistLink(artistId, artist);
    return `<li>${e ? albumImage(album) : ''}<div>
      <div class="leader-row"><span class="leader-name">${e ? esc(title) : by}</span>
      <span class="leader-minutes">${amount}${e ? '<span class="mid">·</span>' : ' · '}${share}</span></div>
      ${e ? '<div class="album-sub">' + by + '</div>' : ''}
      <div class="leader-track" aria-hidden="true"><i style="width:${100 * width}%"></i></div>
    </div></li>`;
  });
  return '<ol class="leaders' + (e ? ' with-art' : '') + '">' + rows.join('') + '</ol>';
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
  const items = rankItems(r.slice(0, 100), e, m, total, a.lo, a.hi);
  const results = $('rankingResults');
  results.innerHTML = r.length
    ? card(
        title,
        '<div id="rankingChart" class="plot-scroll">' +
          rankBars(items, e) +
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
    $('rankingPng').onclick = () => rankImage(items, e, title);
  }
}
async function rankImage(items, e, title) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  const step = e ? 106 : 62, start = e ? 194 : 92;
  const images = [...$('rankingChart').querySelectorAll('li')].map(li => li.querySelector('img'));
  const when = periodName(state.lo, state.hi) + ' · ' + DATA.zone;
  await Promise.all(images.map(img => img && img.decode().catch(() => null)));
  c.width = 1500;
  c.height = 144 + items.length * step;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#192e21';
  ctx.font = 'bold 34px system-ui';
  ctx.fillText(title, 40, 52);
  ctx.font = '23px system-ui';
  ctx.fillText(when, 40, 95);
  items.forEach((item, i) => {
    const y = 124 + i * step;
    ctx.fillStyle = '#17783c';
    ctx.font = 'bold 20px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(String(i + 1).padStart(2, '0'), 40, y + (e ? 51 : 28));
    if (e) {
      const img = images[i];
      ctx.save();
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(94, y + 6, 80, 80, 9);
      else ctx.rect(94, y + 6, 80, 80);
      ctx.clip();
      if (img?.naturalWidth) {
        const size = Math.min(img.naturalWidth, img.naturalHeight);
        ctx.drawImage(img, (img.naturalWidth-size)/2, (img.naturalHeight-size)/2, size, size, 94, y+6, 80, 80);
      } else {
        ctx.fillStyle = '#edf5ef';
        ctx.fillRect(94, y + 6, 80, 80);
        ctx.strokeStyle = '#72947b';
        ctx.lineWidth = 3;
        for (const radius of [18, 5]) {
          ctx.beginPath();
          ctx.arc(134, y + 46, radius, 0, 2 * Math.PI);
          ctx.stroke();
        }
      }
      ctx.restore();
      ctx.fillStyle = '#4d6054';
      ctx.font = '21px system-ui';
      ctx.fillText(item.artist, start, y + 60, 1256);
    }
    ctx.fillStyle = '#17291f';
    ctx.font = 'bold 24px system-ui';
    ctx.fillText(item.title, start, y + 28, 1110 - start);
    ctx.font = '22px system-ui';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#34473c';
    ctx.fillText(item.amount + ' · ' + item.share, 1450, y + 28, 325);
    const barTop = y + (e ? 77 : 40);
    ctx.fillStyle = '#e8efe9';
    ctx.fillRect(start, barTop, 1450 - start, 8);
    ctx.fillStyle = barFill;
    ctx.fillRect(start, barTop, (1450 - start) * item.width, 8);
  });
  const link = document.createElement('a');
  link.download = 'classifica.png';
  link.href = c.toDataURL();
  link.click();
}

// La categoria della Top 5 è locale alla vista. Il denominatore include l'intero intervallo mostrato.
function topFive(a, home) {
  const prop = home ? 'homeEntity' : 'detailEntity', e = state[prop],
    m = home ? state.homeMetric : state.timelineMetric;
  const items = rankItems(ranking(a.maps[e], e, m, 5), e, m, a.total[m], a.lo, a.hi);
  const title = home ? 'Top 5' : 'Top 5 · ' + (a.lo === a.hi ? humanDate.format(dateOf(a.lo)) : compactPeriodName(a.lo,a.hi));
  return `<div class="card short-ranking">
    <div class="heading-row"><h3>${title}</h3>${home ? '<button class="jump" id="openArtistRanking">Classifiche</button>' : ''}</div>
    <div class="compact-filters">${rankingEntityPicker(prop,prop,'')}
    ${home ? labelledSelect('homeMetric','Indicatore della Top 5',metricOptions,m) : ''}</div>
    <p class="note">${esc(metrics[m])} e quota sul totale ${home ? 'del periodo' : 'dell’intervallo'}.</p>
    ${items.length ? rankBars(items,e) : '<p class="note">'+(a.total[0] ? 'Nessun ascolto supera i 30 secondi.' : 'Nessuna riproduzione in queste date.')+'</p>'}
  </div>`;
}
