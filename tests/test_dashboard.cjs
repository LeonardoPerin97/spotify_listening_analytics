// Calcoli puri. Per la parte visuale si usa il vero HTML in check_browser.py.
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const dir = path.join(__dirname, '../analytics_assets');
const src = fs
  .readdirSync(dir)
  .filter((n) => n.endsWith('.js') && !n.startsWith('90_'))
  .sort()
  .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
  .join('\n');
const data = {
  first: '2023-02-28',
  last: '2025-03-01',
  artists: ['A', 'B', 'C'],
  tracks: [
    ['a', 'Titolo', 'A'],
    ['b', 'Titolo', 'B'],
    ['c', 'Titolo', 'A'],
    ['d', 'Altro', 'C'],
  ],
  albums: [
    ['A', 'A'],
    ['B', 'B'],
    ['C', 'C'],
  ],
  events: [
    [0, 1, 90000, 0, 0, 0, 0],
    [0, 2, 10000, 1, 1, 1, 0],
    [365, 23, 30000, 0, 0, 0, 1],
    [366, 0, 60000, 2, 0, 0, 1],
    [366, 0, 20000, 1, 1, 1, 1],
    [366, 0, 20000, 1, 1, 1, 1],
    [367, 5, 120000, 3, 2, 2, 2],
    [731, 3, 90000, 3, 2, 2, 3],
    [732, 7, 29999, 1, 1, 1, 4],
  ],
};
let count = 0;
function check(name, test) {
  const ctx = vm.createContext({
    DATA: data,
    document: { getElementById: () => ({ addEventListener() {} }) },
    assert,
    near: (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + ' ≠ ' + b),
  });
  vm.runInContext(src + '\nconst a=analyse(0,1); (' + test.toString() + ')()', ctx, { filename: name });
  count++;
}
check('Durata oltre 30 secondi', () => {
  const v = vec();
  [29999, 30000, 30001].forEach((ms) => add(v, ms));
  assert.equal(v.join(), '3,1,90000');
  near(value(v, 2), 1.5);
  assert.equal(pct(v[1] / v[0]), '33,3%');
  state.lo = state.hi = 365;
  state.artistMetric = 1;
  assert.equal(artistLeaders().ids.length, 0);
  assert.equal(profileStats(analyse(365, 365), 0).total[1], 0);
});
check('Ascolti nel tempo nella scheda artista', () => {
  const p = profileStats({ lo: 0, hi: lastIndex }, 0);
  for (const [grain] of grainOptions) {
    for (const metric of [2, 0, 1]) {
      const { trace, groups } = profileTimeSeries(p.rows, 0, lastIndex, grain, metric);
      assert.equal(trace.y.length, groups.size);
      assert.equal(trace.y.at(-1), 0);
      near(trace.y.reduce((a, b) => a + b, 0), [3, 2, 0.05][metric]);
    }
  }
  const exact = profileStats({ lo: 365, hi: 365 }, 0);
  assert.equal(profileTimeSeries(exact.rows, 365, 365, 'month', 1).trace.y[0], 0);
  assert.equal(profileTimeSeries(exact.rows, 365, 365, 'month', 0).trace.y[0], 1);
});
check('Due giorni', () => {
  assert.equal(a.total.join(), '2,1,100000');
  near(value(a.total, 2) / a.daily.length, 5 / 6);
  assert.equal(a.daily[1][0], 0);
  assert.equal(quantile([10, 90], 0.25), 30);
  assert.equal(quantile([], 0), null);
});
check('Anno delle scoperte e riascolti hanno gli stessi estremi', () => {
  const b = analyse(0, lastIndex);
  const recent = discoveryWindow(b, '');
  assert.equal(recent.year, 2025);
  assert.equal(recent.previous, 2024);
  assert.equal(recent.next, undefined);
  assert.equal(recent.share, 1);
  const mid = discoveryWindow(b, '2024');
  assert.equal(mid.previous, 2023);
  assert.equal(mid.next, 2025);
  assert.equal(mid.plays, 5);
  assert.equal(mid.repeat, 3);
  near(mid.share, 3/5);
  const all = discoveryWindow(b, 'all');
  near(all.share, 5/9);
  assert.equal(all.previous, 2025);
  assert.equal(all.next, 2023);
  const partialYear = discoveryWindow(analyse(365, 366), '');
  assert.equal(partialYear.lo, 365);
  assert.equal(partialYear.hi, 366);
  near(partialYear.share, 3/4);
});
check('Copertina di From Zero solo per il brano dei Linkin Park', () => {
  const old = [DATA.tracks, DATA.albums, DATA.covers];
  DATA.tracks = [['a', 'The Emptiness Machine', 'Linkin Park'], ['b', 'Altro', 'Linkin Park'],
                 ['c', 'The Emptiness Machine', 'Altro']];
  DATA.albums = [['Singolo', 'Linkin Park'], ['From Zero', 'Altro'], ['From Zero', 'Linkin Park']];
  DATA.covers = {0:'single', 1:'other', 2:'album'};
  DATA.trackCoverAlbums = {0:2};
  assert.equal(trackCover(0, 0), 2);
  assert.ok(albumImage(trackCover(0, 0), 0).includes('base64,album'));
  DATA.trackCovers = {0:'personal'};
  assert.ok(albumImage(trackCover(0, 0), 0).includes('base64,personal'));
  assert.ok(albumImage(0).includes('base64,single'));
  delete DATA.trackCovers;
  assert.equal(trackCover(1, 0), 0);
  assert.equal(trackCover(2, 0), 0);
  delete DATA.covers[2];
  assert.equal(trackCover(0, 0), 0);
  DATA.trackBackupAlbums = {0:2};
  assert.equal(trackCover(0, 0), 0);
  delete DATA.covers[0];
  DATA.covers[2] = 'album';
  delete DATA.trackCoverAlbums;
  assert.equal(trackCover(0, 0), 2);
  delete DATA.trackBackupAlbums;
  [DATA.tracks, DATA.albums, DATA.covers] = old;
});
check('Album stabile, filtro temporale, immagine mancante e preferenze', () => {
  const p = profileStats({lo:0,hi:1},0);
  const html = () => profileDistribution(p, 1, 0, {lo:0, hi:1});
  DATA.trackReferenceAlbums = {0:2};
  DATA.covers = {0:'single', 2:'studio'};
  assert.ok(html().includes('class="album-sub">C</div>'));
  assert.ok(html().includes('base64,studio'));
  assert.equal(rankItems([[0,[1,1,1]]],1,0,1,0,1)[0].album,2);
  delete DATA.covers[2];
  assert.ok(html().includes('class="album-sub">C</div>'));
  assert.ok(html().includes('base64,single'));
  DATA.trackCoverAlbums = {0:0};
  DATA.covers[2] = 'studio';
  DATA.trackCovers = {0:'personal'};
  assert.equal(referenceAlbum(0,2),0);
  assert.ok(html().includes('class="album-sub">A</div>'));
  assert.ok(html().includes('base64,personal'));
  assert.equal(referenceAlbum(1,1),1);
  delete DATA.trackReferenceAlbums;
  delete DATA.trackCoverAlbums;
  delete DATA.trackCovers;
  delete DATA.covers;
});
check('Periodo senza riproduzioni', () => {
  const b = analyse(1, 2);
  assert.equal(diversity(b.maps, b.total, b.repeat, 1, 2).repeatShare, null);
  const blank = discoveryWindow(b, '');
  assert.equal(blank.share, null);
  assert.ok(topTenShares(blank, 2).every(q => q === null));
  assert.ok(repeatSummary(blank).includes('Nessuna riproduzione'));
});
check('Jaccard', () => {
  const x = new Set([1, 2]),
    y = new Set([1, 3]);
  near(jaccard(x, y), 1 / 3);
  near(jaccard(x, x), 1);
  assert.equal(jaccard(x, new Set()), 0);
  assert.equal(jaccard(new Set(), new Set()), null);
});
check('Riascolti e prime comparse', () => {
  const b = analyse(365, 367);
  assert.equal(b.repeat, 3);
  assert.equal(discoveryBreakdown(entityPeriods(b, 1, 'year')[0], 1).join(), '2,1,1');
  assert.equal(entityPeriods(b, 1, 'month').length, 2);
  assert.equal(getLabel(1, 0), 'Titolo — A');
  assert.equal(getLabel(1, 0), getLabel(1, 2));
  assert.notEqual(DATA.tracks[0][0], DATA.tracks[2][0]);
});
check('Calendario', () => {
  const b = analyse(0, lastIndex),
    q = aggregateDays(b.daily, 0, lastIndex, 'quarter');
  assert.equal(q.size, 9);
  assert.equal(q.get('2024 · T1').days, 91);
  assert.equal(q.get('2024 · T3').v.join(), '0,0,0');
  assert.ok(partial(q.get('2023 · T1'), 'quarter'));
  assert.equal(bucket(0, 'week'), '2023-02-27');
  assert.equal(validateRange('2024-03-01', '2024-01-01'), null);
});
check('Medie per mese e copertura parziale', () => {
  const b = analyse(0, 366);
  const groups = aggregateDays(b.daily, 0, 366, 'month');
  const feb = groups.get('2024-02');
  assert.equal(feb.days, 29);
  assert.equal(partial(feb, 'month'), false);
  const plot = seriesTrace(groups, 'month', 2, true);
  assert.equal(plot.type, 'bar');
  assert.equal(plot.marker.pattern, undefined);
  assert.ok(plot.customdata[0][2].includes('parziale'));
  assert.equal(plot.customdata.at(-1)[2], '');
  near(plot.y.at(-1), value(feb.v, 2) / 29);
});
check('Finestre intere', () => {
  for (const n of [7, 30, 365]) {
    const v = moving(Array(n).fill(1).concat(0), n);
    assert.equal(v[n - 2], null);
    near(v[n - 1], 1);
    near(v[n], (n - 1) / n);
  }
});
check('Fasce delle sessioni e limiti esatti', () => {
  const minutes = [0, 5, 10, 20, 30, 45, 60, 90, 120];
  const plays = [1, 2, 3, 6, 11, 16, 21, 31, 51];
  const items = minutes.map((m, i) => ({ ms: m * 60000 || 1, n: plays[i] }));
  items.push({ ms: 299999, n: 5 }, { ms: 7200001, n: 200 });
  assert.equal(groupSessions(items, 'minutes').counts.join(), '2,1,1,1,1,1,1,1,2,0,0,0,0,0,0');
  assert.equal(groupSessions(items, 'plays').counts.join(), '1,1,2,1,1,1,1,1,1,0,0,1,0,0,0');
  const cut = sessionSummary(analyse(365, 365));
  assert.equal(groupSessions(cut.items, 'plays').counts[0], 1);
  assert.equal(groupSessions(cut.items, 'minutes').shares[0], '100,0%');
});
check('Durate da 120 minuti in poi, senza arrotondare i millisecondi', () => {
  const limits = [120, 150, 180, 240, 300, 360, 480];
  const items = limits.flatMap(m => [{ ms: m * 60000 - 1 }, { ms: m * 60000 }]);
  items.push({ ms: 675 * 60000 });
  const full = groupSessions(items, 'minutes');
  assert.equal(full.labels.slice(8).join(), '120–<150,150–<180,180–<240,240–<300,300–<360,360–<480,≥ 480');
  assert.equal(full.counts.slice(7).join(), '1,2,2,2,2,2,2,2');
  assert.equal(full.shares.at(-1), pct(2 / items.length));
  assert.equal(full.counts.reduce((sum, n) => sum + n, 0), items.length);
});
check('Fasce oltre 50 riproduzioni nella distribuzione complessiva', () => {
  const items = [50, 51, 75, 76, 100, 101, 150, 151, 200, 201, 300, 301, 400, 401, 1302].map(n => ({ n }));
  const full = groupSessions(items, 'plays');
  assert.equal(full.labels.slice(8).join(), '51–75,76–100,101–150,151–200,201–300,301–400,≥ 401');
  assert.equal(full.counts.slice(7).join(), '1,2,2,2,2,2,2,2');
  assert.equal(full.shares.at(-1), pct(2 / items.length));
  assert.equal(full.counts.reduce((sum, n) => sum + n, 0), items.length);
});
check('Artisti distinti per sessione e per parte inclusa nel periodo', () => {
  const all = sessionSummary(analyse(0, 367)).items;
  assert.equal(all.map(x => x.artistCount).join(), '2,2,1');
  assert.equal(all[1].n, 4);
  const firstDay = sessionSummary(analyse(365, 365)).items[0];
  assert.equal(firstDay.cut, true);
  assert.equal(firstDay.artistCount, 1);
  assert.equal(sessionSummary(analyse(366, 366)).items[0].artistCount, 2);
});
check('Varietà per sessione e denominatori delle quote', () => {
  const stats = sessionVariety([
    { n: 1, artistCount: 1 }, { n: 5, artistCount: 1 },
    { n: 3, artistCount: 2 }, { n: 4, artistCount: 3 },
  ]);
  near(stats.mean, 1.75);
  near(stats.median, 1.5);
  assert.equal(stats.max, 3);
  assert.equal(stats.singleArtist, 2);
  assert.equal(stats.total, 4);
  assert.equal(stats.singleArtistMultiplePlays, 1);
  assert.equal(stats.multiplePlays, 3);
  assert.equal(stats.distribution.counts.join(), '2,1,1');
  const single = sessionVariety(sessionSummary(analyse(365, 365)).items);
  assert.equal(single.multiplePlays, 0);
  assert.equal(single.singleArtist, 1);
  assert.equal(single.distribution.labels.join(), '1');
});
check('Fasce per numero di artisti nelle sessioni', () => {
  const items = [1, 10, 11, 15, 16, 20, 21, 30, 31, 50, 51, 75, 76, 100, 101, 229]
    .map(artistCount => ({ artistCount, n: artistCount }));
  const stats = sessionVariety(items);
  assert.equal(stats.distribution.labels.slice(10).join(), '11–15,16–20,21–30,31–50,51–75,76–100,≥ 101');
  assert.equal(stats.distribution.counts.slice(10).join(), '2,2,2,2,2,2,2');
  assert.equal(stats.distribution.counts.reduce((sum, n) => sum + n, 0), items.length);
});
check('Sessioni e compresenze', () => {
  const b = analyse(366, 366),
    p = profileStats(b, 0);
  assert.equal(p.peers[0].join(), '1,1');
  assert.equal(sessionSummary(b).cut, 1);
  near(sessionSummary(b).stats[1][1], 100 / 60);
  const stats = sessionSummary(analyse(365, 367)).stats;
  near(stats[0][1], 125 / 60);
  near(stats[1][2], 2.5);
  near(stats[2][2], 1.75);
  near(stats[3][2], 3.25);
  near(stats[4][2], 3.7);
  near(stats[5][2], 3.85);
  assert.equal(sessionSummary(analyse(365, 367)).cut, 0);
});
check('Posizioni e parità', () => {
  assert.equal(
    ranking(a.maps[0], 0, 0, 2)
      .map((x) => x[0])
      .join(),
    '0,1',
  );
  const periods = entityPeriods(analyse(0, 367), 0, 'year');
  const t = {tops: periods.map(p=>ranking(p.map,0,1,10))};
  assert.equal(t.tops[0][0][0], 0);
  assert.equal(t.tops[1][1][0], 2);
});
check('Profilo e quadranti', () => {
  const b = analyse(365, 367),
    p = profileStats(b, 0);
  assert.equal(p.tracks.size, 2);
  assert.equal(p.sessions.size, 1);
  const x = artistPatterns(b).artists.find((a) => a.id === 0);
  near(x.consistency, 1);
  const result = artistPatterns(analyse(0, 732));
  assert.equal(result.weekCount, 3);
  near(result.artists.find((p) => p.id === 0).consistency, 2 / 3);
  near(result.artists.find((p) => p.id === 1).consistency, 1);
  assert.equal(result.artists.find((p) => p.id === 0).activeWeeks, 2);

  near(x.intensity, 0.75);
  assert.equal(listeningGroup(x, 0.75, 0.5), 3);
  assert.equal(listeningGroup(x, 1, 0.6), 2);
});
check('Selezione automatica', () => {
  state.lo = state.hi = 366;
  seedArtists();
  assert.equal([...state.selectedArtists].join(), '0,1');
  state.artistMetric = 0;
  seedArtists();
  assert.equal([...state.selectedArtists].join(), '1,0');
  state.manualArtists = true;
  state.artistMetric = 1;
  seedArtists();
  assert.equal([...state.selectedArtists].join(), '1,0');
  state.manualArtists = false;
  seedArtists();
  assert.equal([...state.selectedArtists].join(), '0');
});
check('Formati e CSV', () => {
  assert.equal(metricHoverFormat(0), ',.0f');
  assert.equal(metricHoverFormat(0, true), ',.2f');
  assert.equal(safeCsv('a";è'), '"a"";è"');
  assert.equal(safeCsv(' =1+1')[1], "'");
  assert.equal(fmt(null), '—');
});
check('Serie annuali, anni vuoti e minuti', () => {
  const p = profileStats({ lo: 0, hi: lastIndex }, 0);
  for (const metric of [0, 1, 2]) {
    const top = ranking(p.tracks, 1, metric, 5);
    const info = trackBreakdown(top, p.rows, 0, lastIndex, metric);
    assert.equal(info.years.join(), '2023,2024,2025');
    for (const [id, v] of top) {
      const row = info.series.get(id);
      assert.equal(row.counts.reduce((x, y) => x + y, 0), v[metric]);
      assert.equal(row.album, 0);
    }
    assert.equal(info.series.get(0).counts.join(), ['1,1,0', '1,0,0', '90000,30000,0'][metric]);
  }
});
check('Periodo filtrato, edizioni e aggregazione > 30 s', () => {
  const p = profileStats({ lo: 365, hi: 365 }, 0);
  assert.equal(trackBreakdown([...p.tracks], p.rows, 365, 365, 0).series.get(0).counts.join(), '1');
  const top = [[0, [3, 1, 105000]]];
  const events = [[0, 1, 10000, 0, 0, 2], [0, 2, 5000, 0, 0, 2], [365, 1, 90000, 0, 0, 1]];
  assert.equal(trackBreakdown(top, events, 0, 365, 0).series.get(0).album, 2);
  assert.equal(trackBreakdown(top, events, 0, 365, 1).series.get(0).album, 2);
  assert.equal(trackBreakdown(top, events, 0, 365, 2).series.get(0).album, 2);
});
check('Copertina per URI, parità, filtro e serie aggregate', () => {
  const top = [[0, [7, 0, 0]]];
  const events = [
    [0, 1, 2000, 0, 0, 2, 0, 0], [0, 1, 1000, 0, 0, 2, 0, 0],
    [0, 2, 1000, 0, 0, 1, 0, 0], [0, 3, 1000, 0, 0, 1, 0, 0],
    [365, 1, 90000, 0, 0, 0, 1, 1], [365, 2, 90000, 0, 0, 0, 1, 1],
    [365, 3, 90000, 0, 0, 0, 1, 1],
  ];
  const stats = (rows, lo=0) => trackBreakdown(top, rows, lo, 365, 2).series.get(0);
  assert.equal(stats(events).album, 2);
  assert.equal(stats(events).counts.join(), '5000,270000');
  assert.equal(stats(events, 365).album, 0);
  assert.equal(stats(events.slice(1)).album, 0);
  assert.equal(stats([events[1], events[2]]).album, 1);
  assert.equal(stats([events[1], [365, 0, 1000, 0, 0, 0, 0, 1]]).album, 0);
});
check('Classifiche con miniature e Panoramica', () => {
  const b = analyse(0, lastIndex);
  DATA.covers = {0: 'QUJD'};
  for (const e of [0,1,2]) {
    const rows = ranking(b.maps[e], e, 0, 5);
    const items = rankItems(rows, e, 0, b.total[0], b.lo, b.hi);
    const html = rankBars(items, e);
    assert.ok(!html.includes('undefined'));
    assert.equal(items[0].width, 1);
    assert.equal(items[0].artistId, DATA.artists.indexOf(items[0].artist));
    assert.ok(html.includes('data:image/webp;base64,QUJD'));
    assert.ok(html.includes('album-art'));
    assert.equal(html.includes('artist-art'), e === 0);
    assert.ok(html.includes('data-profile='));
  }
  delete DATA.covers;
});
check('Foto artista, copertina nel periodo e recupero dallo storico', () => {
  const saved = artistRows[0];
  artistRows[0] = [[0,0,500,0,0,0],[0,1,1000,0,0,0],[1,0,80000,0,0,1],
                   [2,0,5000,0,0,2],[2,1,5000,0,0,2],[2,2,5000,0,0,2]];
  DATA.covers = {0:'first', 1:'second'};
  assert.equal(rankingArtistImage(0,0,2),'first');
  assert.equal(rankingArtistImage(0,1,2),'second');
  assert.equal(rankingArtistImage(0,2,2),'first');
  DATA.artistPhotos = {0:'portrait'};
  assert.equal(rankingArtistImage(0,1,2),'portrait');
  delete DATA.covers;
  assert.equal(rankingArtistImage(0,0,1),'portrait');
  assert.equal(rankingArtistImage(1,0,1),undefined);
  delete DATA.artistPhotos;
  artistRows[0] = saved;
});
check('Intervalli parziali e totali del dettaglio', () => {
  const parent = analyse(360, 370);
  for (const [grain] of grainOptions) {
    const groups = aggregateDays(parent.daily, 360, 370, grain);
    for (const group of groups.values()) {
      for (const metric of [0, 1, 2]) {
        const { trace, step } = intervalData(group, grain, metric);
        near(trace.y.reduce((a, b) => a + b, 0), value(group.v, metric));
        if (step === 'hour') assert.equal(trace.x.length, 24);
        if (step === 'day') assert.equal(trace.x.length, group.days);
      }
    }
  }
  assert.equal(analyse(360, 370), parent);
});
check('Fasce orarie, giorni assenti e giorni senza ascolti', () => {
  for (const metric of [0, 1, 2]) {
    const { dayParts, weekday, hours } = habitStats(a, metric);
    near(dayParts.reduce((t, d) => t + d.share, 0), 1);
    near(dayParts.reduce((t, d) => t + d.avg, 0), value(a.total, metric) / 2);
    near(hours.reduce((x, y) => x + y, 0), value(a.total, metric) / 2);
    assert.equal(weekday.filter(d => d === null).length, 5);
    assert.equal(weekday[calendar[1].wd], 0);
  }
  assert.ok(habitStats(analyse(365, 365), 1).dayParts.every(d => d.share === null));
});
check('Scoperte nel periodo e ascolti successivi', () => {
  const list = discoveryList(365, 367, 1, 'period');
  assert.equal(list.sorted.length, 2);
  assert.equal(new Map(list.sorted).get(3), 1);
  assert.equal(new Map(discoveryList(365, 367, 1, 'history').sorted).get(3), 2);
  for (const entity of [0, 1, 2]) {
    for (const [lo, hi] of [[367, 367], [365, 367], [0, 367]]) {
      for (const scope of ['period', 'history']) {
        const result = discoveryList(lo, hi, entity, scope);
        const info = discoverySeries(result, entity);
        for (const [id, n] of result.sorted)
          assert.equal(info.series.get(id).values.reduce((a,b) => a+b, 0), n);
      }
    }
  }
});
check('Indicatore delle scoperte e soglia stretta', () => {
  assert.equal(eventAmount(30000, 1), 0);
  assert.equal(eventAmount(30001, 1), 1);
  assert.equal(discoveryList(0, 0, 1, 'period', 1).sorted.length, 1);
  assert.equal(discoveryList(0, 0, 1, 'period', 2).sorted[1][1], 10000);
  assert.equal(discoveryList(365, 367, 1, 'history', 2).sorted[0][1], 210000);
  for (const entity of [0, 1, 2]) for (const metric of [0, 1, 2]) {
    for (const [lo, hi] of [[0, 0], [365, 367], [0, 367], [0, 732]]) {
      for (const scope of ['period', 'history']) {
        const {sorted, ...list} = discoveryList(lo, hi, entity, scope, metric);
        const info = discoverySeries({...list, sorted}, entity);
        const first = new Map(), expected = new Map();
        for (const row of DATA.events) {
          const id = row[[4,3,5][entity]];
          if (!first.has(id)) first.set(id, row[0]);
          if (first.get(id) < lo || first.get(id) > hi || (scope === 'period' && row[0] > hi)) continue;
          const amount = [1, Number(row[2] > 30000), row[2]][metric];
          if (amount) expected.set(id, (expected.get(id) || 0) + amount);
        }
        assert.equal(sorted.length, expected.size);
        sorted.forEach(([id, n], i) => {
          assert.equal(expected.get(id), n);
          assert.equal(list.first[id], first.get(id));
          assert.ok(!i || n <= sorted[i-1][1]);
          assert.equal(info.series.get(id).values.reduce((a,b) => a+b, 0), n);
        });
      }
    }
  }
});
check('Copertine del profilo ordinate per riproduzioni, senza immagini doppie', () => {
  const period = { albums: new Map([[0, [1, 0, 1000]], [1, [2, 0, 400]]]) };
  const full = { albums: new Map([...period.albums, [2, [10, 0, 5000]]]) };
  assert.equal(profileCovers(period, full).length, 0);
  DATA.covers = {0: 'x', 1: 'y', 2: 'z'};
  assert.equal(profileCovers(period, full).join(), '1,0,2');
  DATA.covers[1] = 'x';
  assert.equal(profileCovers(period, full).join(), '1,2');
  delete DATA.covers;
});
console.log(count + ' gruppi superati');
