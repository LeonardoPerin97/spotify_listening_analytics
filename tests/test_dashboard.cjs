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
check('Due giorni', () => {
  assert.equal(a.total.join(), '2,1,100000');
  near(value(a.total, 2) / a.daily.length, 5 / 6);
  assert.equal(a.daily[1][0], 0);
  assert.equal(quantile([10, 90], 0.25), 30);
  assert.equal(quantile([], 0), null);
});
check('Quote per posizione', () => {
  const { periods, tops } = topPeriods(analyse(0, 367), 0, 2, 'year');
  const traces = shareTraces(
    periods,
    tops,
    2,
    0,
    periods.map((p) => p.label),
  );
  near(traces[0].y[0], 0.9);
  near(traces[1].y[0], 0.1);
  near(traces.at(-1).y[0], 0);
  for (const i of [0, 1])
    near(
      traces.reduce((sum, t) => sum + t.y[i], 0),
      1,
    );
});
check('Periodo senza riproduzioni', () => {
  const b = analyse(1, 2);
  assert.equal(diversity(b.maps, b.total, b.repeat, 1, 2).repeatShare, null);
  const { periods, tops } = topPeriods(b, 0, 2, 'year');
  assert.ok(shareTraces(periods, tops, 2, 0, ['2023']).every((t) => t.y[0] === null));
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
  assert.equal(plot.marker.pattern.shape[0], '/');
  assert.equal(plot.marker.pattern.shape.at(-1), '');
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
  assert.equal(streaks(analyse(0, 367))[0].join(), '365,367,3');
});
check('Posizioni e parità', () => {
  assert.equal(
    ranking(a.maps[0], 0, 0, 2)
      .map((x) => x[0])
      .join(),
    '0,1',
  );
  const t = topPeriods(analyse(0, 367), 0, 1, 'year');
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
console.log(count + ' gruppi superati');
