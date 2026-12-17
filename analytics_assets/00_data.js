/* =====================================================================
   DASHBOARD SPOTIFY — logica interattiva locale
   Tutti i calcoli derivano dagli eventi incorporati dal generatore Python.
   Le sezioni sono renderizzate su richiesta per mantenere l'interfaccia rapida.
   ===================================================================== */
'use strict';
const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0, useGrouping: 'always' });
const dec = new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  useGrouping: 'always',
});
const dec2 = new Intl.NumberFormat('it-IT', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
});
const fmt = (n) => (n == null || !Number.isFinite(n) ? '—' : nf.format(n));
const f1 = (n) => (n == null || !Number.isFinite(n) ? '—' : dec.format(n));
const f2 = (n) => (n == null || !Number.isFinite(n) ? '—' : dec2.format(n));
const pct = (n) => (n == null || !Number.isFinite(n) ? '—' : f1(n * 100) + '%');
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const days = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const monthNames = [
  'Gennaio',
  'Febbraio',
  'Marzo',
  'Aprile',
  'Maggio',
  'Giugno',
  'Luglio',
  'Agosto',
  'Settembre',
  'Ottobre',
  'Novembre',
  'Dicembre',
];
const months = monthNames.map((name) => name.slice(0, 3));
const metrics = ['Riproduzioni', 'Riproduzioni > 30 s', 'Minuti ascoltati'];
const entities = ['Artisti', 'Brani', 'Album'];
const defaultColors = [
  '#168443',
  '#6754d8',
  '#df794c',
  '#396fc2',
  '#ad487f',
  '#187e91',
  '#a8781c',
  '#815492',
  '#48849b',
  '#8b5e46',
];
const colors =
  typeof getComputedStyle === 'function'
    ? getComputedStyle(document.documentElement).getPropertyValue('--plot-colors').trim().split(/\s+/)
    : defaultColors;
const dayms = 86400000;
const origin = Date.parse(DATA.first + 'T00:00:00Z');
// Le date sono già state convertite in ora locale in Python. UTC è usato
// qui solo per l'aritmetica sui giorni di calendario, evitando effetti DST.
const dayIndex = (s) => Math.round((Date.parse(s + 'T00:00:00Z') - origin) / dayms);
const dateOf = (i) => new Date(origin + i * dayms);
const iso = (i) => dateOf(i).toISOString().slice(0, 10);
const lastIndex = dayIndex(DATA.last);
const calendar = Array.from({ length: lastIndex + 1 }, (_, i) => {
  const d = dateOf(i),
    wd = (d.getUTCDay() + 6) % 7,
    year = d.getUTCFullYear(),
    month = d.getUTCMonth();
  return { date: iso(i), year, month, wd, week: iso(i - wd) };
});
const fullYears = [...new Set(calendar.map((d) => d.year))];
const firstTrack = new Int32Array(DATA.tracks.length).fill(-1);
const firstArtist = new Int32Array(DATA.artists.length).fill(-1);
const firstAlbum = new Int32Array(DATA.albums.length).fill(-1);
const firstTrackEvent = new Int32Array(DATA.tracks.length).fill(-1);
const artistRows = Array.from({ length: DATA.artists.length }, () => []);
// Indici di prima comparsa nell'intera cronologia, non nel periodo filtrato.
DATA.events.forEach((r, i) => {
  const [d, h, ms, t, a, l] = r;
  if (firstTrack[t] === -1) {
    firstTrack[t] = d;
    firstTrackEvent[t] = i;
  }
  if (firstArtist[a] === -1) firstArtist[a] = d;
  if (firstAlbum[l] === -1) firstAlbum[l] = d;
  artistRows[a].push(r);
});
const artistMs = artistRows.map((rows) => rows.reduce((sum, r) => sum + r[2], 0));
const allArtistOrder = DATA.artists
  .map((_, i) => i)
  .sort((a, b) => artistMs[b] - artistMs[a] || DATA.artists[a].localeCompare(DATA.artists[b], 'it'));
const artistAlpha = DATA.artists
  .map((_, i) => i)
  .sort((a, b) => DATA.artists[a].localeCompare(DATA.artists[b], 'it'));
const state = {
  lo: 0,
  hi: lastIndex,
  tab: 0,
  timelineMetric: 2,
  timelineAggregation: 'month',
  timelineScale: 'total',
  habitsMetric: 2,
  rankingEntity: 0,
  rankingMetric: 2,
  rankingSize: 10,
  diversityMetric: 2,
  jaccardEntity: 0,
  discoveryEntity: 0,
  discoveryGrain: 'year',
  discoveryScale: 'share',
  highlight: '',
  timelineView: 'general',
  homeEntity: 0,
  homeMetric: 2,
  detailEntity: 0,
  detailIndex: null,
  findsEntity: 2,
  findsYear: '',
  findsScope: 'period',
  findsMetric: 0,
  findsExpanded: false,
  patternLimit: 50,
  intensityThreshold: 20,
  consistencyThreshold: 50,
  profileArtist: allArtistOrder[0],
  profileMetric: 0,
  profileTimeMetric: 2,
  profileAggregation: 'year',
  artistMetric: 2,
  artistAggregation: 'month',
  selectedArtists: new Set(allArtistOrder.slice(0, 3)),
  artistSearchQuery: '',
  artistListScope: 'top',
  manualArtists: false,
  durationMode: 'bands',
  sessionMetric: 'minutes',
  distributionFull: false,
  timelineAuto: true,
};
const vec = () => [0, 0, 0];
const over30 = (ms) => ms > 30000;
// Durate espresse in millisecondi fino alla visualizzazione dei totali.
function eventAmount(ms, metric) {
  return metric === 2 ? ms : metric === 1 ? Number(over30(ms)) : 1;
}
function add(v, ms) {
  v[0]++;
  if (over30(ms)) v[1]++;
  v[2] += ms;
}
function addVec(v, b) {
  for (let i = 0; i < 3; i++) v[i] += b[i];
}
function value(v, m) {
  return m === 2 ? v[2] / 60000 : v[m];
}
function labelValue(n, m) {
  return m === 2 ? f1(n) : fmt(n);
}
function metricHoverFormat(metric, average = false) {
  return metric === 2 || average ? ',.2f' : ',.0f';
}
// I codici delle edizioni sono disponibili nelle tabelle e nei CSV.
function trackName(id) {
  const detail = DATA.trackDetails?.[id];
  return DATA.tracks[id][1] + (detail ? ' · ' + detail : '');
}
function trackCodes(id) {
  return DATA.trackUris?.[id]?.join(' | ') || DATA.tracks[id][0];
}
const trackLabels = DATA.tracks.map((t, id) => trackName(id) + ' — ' + t[2]);
function getLabel(e, id) {
  if (e === 0) return DATA.artists[id];
  if (e === 1) return trackLabels[id];
  return DATA.albums[id][0] + ' — ' + DATA.albums[id][1];
}
function addMap(map, key, ms) {
  if (!map.has(key)) map.set(key, vec());
  add(map.get(key), ms);
}
function buckets(lo, hi, grain) {
  const out = new Map();
  for (let i = lo; i <= hi; i++) {
    const k = bucket(i, grain);
    if (!out.has(k)) out.set(k, { v: vec(), days: 0, lo: i });
    out.get(k).days++;
    out.get(k).hi = i;
  }
  return out;
}
function bucket(i, grain) {
  const c = calendar[i];
  return grain === 'day'
    ? c.date
    : grain === 'week'
      ? c.week
      : grain === 'month'
        ? c.date.slice(0, 7)
        : grain === 'quarter'
          ? c.year + ' · T' + (Math.floor(c.month / 3) + 1)
          : String(c.year);
}
function aggregateDays(daily, lo, hi, grain) {
  const out = buckets(lo, hi, grain);
  for (let i = lo; i <= hi; i++) addVec(out.get(bucket(i, grain)).v, daily[i - lo]);
  return out;
}
function boundYear(y, lo, hi) {
  return [Math.max(lo, dayIndex(y + '-01-01')), Math.min(hi, dayIndex(y + '-12-31'))];
}
function fullYear(y, lo, hi) {
  return lo <= dayIndex(y + '-01-01') && hi >= dayIndex(y + '-12-31');
}
const humanDate = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const longDate = new Intl.DateTimeFormat('it-IT', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const longMonth = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' });
function periodName(lo, hi) {
  return humanDate.format(dateOf(lo)) + ' – ' + humanDate.format(dateOf(hi));
}
function compactPeriodName(lo, hi) {
  return longDate
    .formatRangeToParts(dateOf(lo), dateOf(hi))
    .map((part) => (part.type === 'day' ? String(Number(part.value)) : part.value))
    .join('');
}
function lowerBoundDay(rows, day) {
  let l = 0,
    h = rows.length;
  while (l < h) {
    let m = (l + h) >> 1;
    if (rows[m][0] < day) l = m + 1;
    else h = m;
  }
  return l;
}
let cache = null;
// Un'unica scansione del periodo costruisce le tabelle riusate dalle sezioni della dashboard.
function analyse(lo, hi, keepMain = false) {
  if (cache && cache.lo === lo && cache.hi === hi) return cache;
  const total = vec(),
    daily = Array.from({ length: hi - lo + 1 }, vec),
    heat = Array.from({ length: 7 }, () => Array.from({ length: 24 }, vec));
  const maps = [new Map(), new Map(), new Map()],
    annual = new Map(),
    durations = [];
  const start = lowerBoundDay(DATA.events, lo),
    end = lowerBoundDay(DATA.events, hi + 1);
  for (let i = lo; i <= hi; i++) {
    let y = calendar[i].year;
    if (!annual.has(y)) annual.set(y, { total: vec(), maps: [new Map(), new Map(), new Map()], repeat: 0 });
  }
  let repeat = 0;
  for (let i = start; i < end; i++) {
    const [d, h, ms, t, a, l] = DATA.events[i],
      year = annual.get(calendar[d].year);
    add(total, ms);
    add(daily[d - lo], ms);
    add(heat[calendar[d].wd][h], ms);
    add(year.total, ms);
    durations.push(ms / 1000);
    [a, t, l].forEach((id, j) => {
      addMap(maps[j], id, ms);
      addMap(year.maps[j], id, ms);
    });
    if (firstTrackEvent[t] !== i) {
      repeat++;
      year.repeat++;
    }
  }
  const result = { lo, hi, total, daily, heat, maps, annual, durations, repeat };
  if (!keepMain) cache = result;
  return result;
}
// Serie contigue entro il filtro, compresi mesi vuoti ed estremi parziali.
function entityPeriods(a, entity, grain) {
  a.periodCache ??= new Map();
  const key = grain + entity;
  if (a.periodCache.has(key)) return a.periodCache.get(key);
  const periods = new Map();
  for (let day = a.lo; day <= a.hi; day++) {
    const label = bucket(day, grain);
    if (!periods.has(label)) {
      const annual = grain === 'year' ? a.annual.get(calendar[day].year) : null;
      periods.set(label, {
        label,
        lo: day,
        hi: day,
        map: annual?.maps[entity] ?? new Map(),
        total: annual?.total ?? vec(),
      });
    }
    periods.get(label).hi = day;
  }
  if (grain === 'month') {
    const field = [4, 3, 5][entity];
    const end = lowerBoundDay(DATA.events, a.hi + 1);
    for (let i = lowerBoundDay(DATA.events, a.lo); i < end; i++) {
      const row = DATA.events[i],
        period = periods.get(bucket(row[0], grain));
      addMap(period.map, row[field], row[2]);
      add(period.total, row[2]);
    }
  }
  const result = [...periods.values()];
  a.periodCache.set(key, result);
  return result;
}
function isCompletePeriod(period, grain) {
  const { year, month } = calendar[period.lo];
  if (grain === 'year') return fullYear(year, period.lo, period.hi);
  return (
    dateOf(period.lo).getUTCDate() === 1 &&
    dateOf(period.hi).getUTCDate() === new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  );
}
function quantile(sorted, p) {
  if (!sorted.length) return null;
  const idx = (sorted.length - 1) * p,
    i = Math.floor(idx);
  return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (idx - i);
}
function duration(s) {
  if (s == null) return '—';
  const n = Math.round(s);
  return `${Math.floor(n / 60)} min ${String(n % 60).padStart(2, '0')} s`;
}
function displayVec(v) {
  return [fmt(v[0]), fmt(v[1]), f1(v[2] / 60000)];
}
function ranking(map, e, m, n) {
  return [...map]
    .filter(([, v]) => v[m] > 0)
    .sort(
      (x, y) => y[1][m] - x[1][m] || getLabel(e, x[0]).localeCompare(getLabel(e, y[0]), 'it') || x[0] - y[0],
    )
    .slice(0, n);
}
function diversity(maps, total, repeat, lo, hi) {
  const newCount = (map, first) => [...map.keys()].filter((id) => first[id] >= lo && first[id] <= hi).length;
  return {
    artists: maps[0].size,
    tracks: maps[1].size,
    albums: maps[2].size,
    newArtists: newCount(maps[0], firstArtist),
    newTracks: newCount(maps[1], firstTrack),
    newAlbums: newCount(maps[2], firstAlbum),
    repeat,
    repeatShare: total[0] ? repeat / total[0] : null,
  };
}
function jaccard(a, b) {
  if (!a.size && !b.size) return null;
  let small = a.size <= b.size ? a : b,
    big = small === a ? b : a,
    inter = 0;
  for (let k of small.keys()) if (big.has(k)) inter++;
  return inter / (a.size + b.size - inter);
}
function discoveryBreakdown(period, entity) {
  const first = [firstArtist, firstTrack, firstAlbum][entity];
  // Brani nuovi: l'artista è quello registrato al primo evento del brano.
  const counts = entity === 1 ? [0, 0, 0] : [0, 0];
  for (const id of period.map.keys()) {
    if (first[id] < period.lo) counts[0]++;
    else if (entity === 1 && firstArtist[DATA.events[firstTrackEvent[id]][4]] >= period.lo) counts[2]++;
    else counts[1]++;
  }
  return counts;
}
/* Confronto degli artisti sul periodo generale. */
// Ordinamento sul periodo comune e sulla metrica scelta nella scheda Artisti.
let artistRankCache = null;
function artistLeaders() {
  const { lo, hi, artistMetric: m } = state,
    key = [lo, hi, m].join(':');
  if (artistRankCache?.key !== key) {
    const weights = new Float64Array(DATA.artists.length);
    const stop = lowerBoundDay(DATA.events, hi + 1);
    for (let i = lowerBoundDay(DATA.events, lo); i < stop; i++) {
      const r = DATA.events[i];
      weights[r[4]] += m === 2 ? r[2] : m === 1 ? Number(over30(r[2])) : 1;
    }
    const ids = artistAlpha
      .filter((i) => weights[i] > 0)
      .sort(
        (a, b) => weights[b] - weights[a] || DATA.artists[a].localeCompare(DATA.artists[b], 'it') || a - b,
      );
    artistRankCache = { key, ids, weights };
  }
  return artistRankCache;
}
const normalizeSearch = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('it');
function validateRange(start, end) {
  const l = dayIndex(start),
    h = dayIndex(end);
  return Number.isInteger(l) && Number.isInteger(h) && l >= 0 && h <= lastIndex && l <= h ? [l, h] : null;
}
/* Intensità e costanza: i mesi del denominatore appartengono all'ascoltatore. */
const listeningGroups = [
  { name: 'Ascolti occasionali', color: '#647e90', fill: '#f3f6f8' },
  { name: 'Passioni concentrate', color: '#c76e3f', fill: '#fff6ef' },
  { name: 'Presenze costanti', color: '#7459a8', fill: '#f6f2fb' },
  { name: 'Artisti del cuore', color: '#17783c', fill: '#eef8ef' },
];
function artistPatterns(a) {
  if (a.artistPatterns) return a.artistPatterns;
  const weeks = new Set();
  a.daily.forEach((v, i) => {
    if (v[0]) weeks.add(calendar[a.lo + i].week);
  });
  const weekCount = weeks.size;
  const artists = ranking(a.maps[0], 0, 2, a.maps[0].size).map(([id, total]) => {
    const rows = artistRows[id],
      end = lowerBoundDay(rows, a.hi + 1);
    let lastDay = -1,
      lastWeek = null,
      days = 0,
      activeWeeks = 0;
    for (let i = lowerBoundDay(rows, a.lo); i < end; i++) {
      const day = rows[i][0];
      if (day === lastDay) continue;
      days++;
      lastDay = day;
      const week = calendar[day].week;
      if (week !== lastWeek) {
        activeWeeks++;
        lastWeek = week;
      }
    }
    const minutes = value(total, 2);
    return {
      id,
      days,
      activeWeeks,
      minutes,
      intensity: minutes / days,
      consistency: activeWeeks / weekCount,
    };
  });
  a.artistPatterns = { artists, weekCount };
  return a.artistPatterns;
}
function listeningGroup(artist, minutes, fraction) {
  const intense = artist.intensity >= minutes;
  const consistent = artist.consistency >= fraction;
  return Number(intense) + 2 * Number(consistent);
}
function profileStats(a, id) {
  const history = artistRows[id];
  const rows = history.slice(lowerBoundDay(history, a.lo), lowerBoundDay(history, a.hi + 1));
  const days = new Set(),
    months = new Map(),
    years = new Map(),
    sessions = new Set();
  const tracks = new Map(),
    albums = new Map(),
    total = vec();
  for (const [day, , ms, track, , album, session] of rows) {
    add(total, ms);
    days.add(day);
    sessions.add(session);
    addMap(tracks, track, ms);
    addMap(albums, album, ms);
    addMap(months, bucket(day, 'month'), ms);
    addMap(years, bucket(day, 'year'), ms);
  }
  let peak = null;
  for (const [month, counts] of months) if (!peak || counts[2] > peak[1]) peak = [month, counts[2]];
  const companions = new Map();
  if (sessions.size) {
    const end = lowerBoundDay(DATA.events, a.hi + 1);
    let lastSession = null;
    const seen = new Set();
    for (let i = lowerBoundDay(DATA.events, a.lo); i < end; i++) {
      const row = DATA.events[i],
        other = row[4],
        session = row[6];
      if (!sessions.has(session) || other === id) continue;
      if (session !== lastSession) {
        seen.clear();
        lastSession = session;
      }
      if (!seen.has(other)) {
        seen.add(other);
        companions.set(other, (companions.get(other) ?? 0) + 1);
      }
    }
  }
  const peers = [...companions].sort(
    ([ia, na], [ib, nb]) => nb - na || DATA.artists[ia].localeCompare(DATA.artists[ib], 'it') || ia - ib,
  );
  return {
    total,
    days,
    months,
    years,
    tracks,
    albums,
    rows,
    peak,
    peers,
    sessions,
    firstDay: rows[0]?.[0],
    lastDay: rows.at(-1)?.[0],
  };
}
