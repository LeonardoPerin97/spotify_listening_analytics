"""Verifica offline sul file generato da tests/make_demo.py oppure su uno storico esteso."""
import csv
import io
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright


def check_legend(page, chart):
    # Le misure sono in pixel CSS. Lo zoom e la legenda devono essere cliccabili separatamente.
    assert page.evaluate('''id => {
        const node = document.getElementById(id);
        const box = node.getBoundingClientRect();
        const legend = node.querySelector('.legend .bg').getBoundingClientRect();
        const slider = node.querySelector('.rangeslider-bg')?.getBoundingClientRect();
        const ticks = [...node.querySelectorAll('.xtick text')].map(t=>t.getBoundingClientRect());
        return legend.top >= box.top-1 && legend.left >= box.left-1 && legend.right <= box.right+1
          && legend.bottom <= box.top+node._fullLayout._size.t
          && (!slider || (slider.top>legend.bottom && ticks.every(t=>t.bottom<slider.top)));
    }''', chart), chart


def verify(page, demo):
    c, e, select = page.click, page.evaluate, page.select_option
    def check_controls():
        assert e("""[...document.querySelectorAll(
            '#panel select, #panel .step-buttons button, #panel [data-download], #panel [data-png], ' +
            '#panel .selected .controls button, #panel input:not([type=checkbox])'
        )].filter(n=>n.getClientRects().length).every(n=>{
            const style=getComputedStyle(n);
            return style.fontWeight==='400' && parseFloat(style.height)>=40 && style.borderRadius==='8px'
              && (!n.matches('select') || style.fontSize==='14px');
        })""")

    page.set_default_timeout(6000)
    check_controls()
    assert e("document.querySelectorAll('.headline .kpi').length") == 6
    assert page.locator('.overview-summary .entity-icon').count()==3
    assert page.locator('.artist-link svg').count()==0
    assert page.locator('.leaders .artist-link').count() > 0
    assert 'undefined' not in page.inner_text('#panel')
    assert e("[...document.querySelectorAll('.entity-kpi b')].every((el,i)=>el.textContent===fmt(analyse(0,lastIndex).maps[i].size))")
    count = e('DATA.events.filter(r=>r[2]>30000).length')
    assert e('analyse(0,lastIndex).total[1]') == count
    assert e('''() => {
        const a = analyse(0, lastIndex);
        const codes = DATA.tracks.flatMap((t, i) => DATA.trackUris[i] || [t[0]]);
        return a.repeat === DATA.events.length - DATA.tracks.length &&
          new Set(codes).size === DATA.identity.uris && codes.length === DATA.identity.uris &&
          DATA.events.every(r => !DATA.trackUris[r[3]] || !!DATA.trackUris[r[3]][r[7]]);
    }''')
    assert page.locator('.headline .kpi:nth-child(2) small').count() == 1
    assert e("""document.querySelector('.headline .kpi:nth-child(2) small').innerText===
             'di cui > 30 s: '+fmt(analyse(0,lastIndex).total[1])+' · '+pct(analyse(0,lastIndex).total[1]/DATA.events.length)""")
    assert e("metrics[1]==='Riproduzioni > 30 s'")
    assert e("['.headline .kpi:nth-child(2) small','.leader-minutes'].every(s=>getComputedStyle(document.querySelector(s)).fontWeight==='400')")
    c('#definitions > summary')
    assert page.locator('#definitions li').count()==7
    assert e('''['#definitions li','#definitions p'].every(s=>{
      const note=getComputedStyle(document.querySelector('.home-grid .note'));
      const style=getComputedStyle(document.querySelector(s));
      return style.fontSize===note.fontSize && style.fontFamily===note.fontFamily
    })''')
    assert page.locator('#definitions table, #definitions [data-download]').count() == 0
    assert 'più di 30 secondi' in page.inner_text('#definitions')
    assert e('DATA.zone') in page.inner_text('#definitions')
    c('#definitions > summary')
    if demo:
        assert e('DATA.totalMs') == 27010000
        assert e('DATA.events.length') == 361
    assert e("getComputedStyle($('preset')).fontWeight==='600' && getComputedStyle($('periodTitle')).fontWeight==='700'")
    assert e("document.querySelector('#durations + #sessionDetails') !== null")
    c('#sessionDetails > summary')
    page.wait_for_selector('#statistiche_sessioni')
    assert e("datasets.get('sessioni').rows.length===DATA.sessionCounts[30]")
    assert page.locator('#statistiche_sessioni tbody tr').count()==8
    for metric, label in [('minutes', 'Minuti ascoltati'), ('plays', 'Riproduzioni')]:
        c('#sessionMetric-' + metric)
        page.wait_for_selector('#sessionFrequencies.js-plotly-plot')
        assert e("sessionFrequencies.data[0].y.reduce((a,b)=>a+b)===DATA.sessionCounts[30]")
        assert e("datasets.get('frequenze_sessioni').headers[0]") == label + ' per sessione'
        assert page.locator('#sessionDetails[open]').count() == 1
        assert page.locator('#sessionDetails .plot').count() == 1
        assert e("sessionFrequencies.data[0].y.length") == 15
        if metric == 'plays':
            assert e("sessionFrequencies.data[0].y.slice(8).reduce((a,b)=>a+b) === datasets.get('sessioni').rows.filter(r=>r[3]>50).length")
        else:
            assert e("sessionFrequencies.data[0].y.slice(8).reduce((a,b)=>a+b) === sessionSummary(analyse(0,lastIndex)).items.filter(s=>s.ms>=7200000).length")
    c('#data-frequenze_sessioni > summary')
    page.wait_for_selector('#frequenze_sessioni tbody tr')
    assert page.locator('#frequenze_sessioni tbody tr').count() == 15
    c('#data-frequenze_sessioni > summary')
    assert 'Sessioni tagliate' not in page.inner_text('#panel')
    c('#data-sessioni > summary')
    page.wait_for_selector('#sessioni tbody tr')
    assert page.locator('#sessioni th').nth(4).inner_text() == 'Artisti distinti'
    assert e("""() => {
        const artists = new Map();
        for (const row of DATA.events) {
            if (!artists.has(row[6])) artists.set(row[6], new Set());
            artists.get(row[6]).add(row[4]);
        }
        return datasets.get('sessioni').rows.every(r => r[4] === artists.get(r[0]-1).size);
    }""")
    with page.expect_download() as download:
        c('[data-download=sessioni]')
    with download.value.path().open(encoding='utf-8-sig', newline='') as stream:
        rows = csv.reader(stream, delimiter=';')
        col = next(rows).index('Artisti distinti')
        assert [int(r[col]) for r in rows] == e("datasets.get('sessioni').rows.map(r=>r[4])")
    c('#sessionDetails > summary')
    assert not page.is_visible('#durations .mini-stats')
    assert 'Durata media per riproduzione' not in page.inner_text('#panel')
    c('#durations > summary')
    assert page.is_visible('#durations .mini-stats')
    assert e('''() => {
        const a=analyse(0,lastIndex);
        const values=[...document.querySelectorAll('#durations .mini-stats b')].map(n=>n.textContent);
        return values.length===2 && values[0]===duration(a.total[2]/1000/a.total[0]) &&
          values[1]===duration(quantile(a.sortedDurations,0.5)) && glance.data[0].marker.color===barFill;
    }''')
    page.wait_for_selector('#durationClasses.js-plotly-plot')
    assert e("durationClasses.data[0].y.reduce((a,b)=>a+b)===DATA.events.length")
    assert e('durationClasses.data[0].y.slice(1).reduce((a,b)=>a+b)') == count
    for selector, signature in [('[data-download=fasce_durata]', b'\xef\xbb\xbf'),
                                ('[data-png=durationClasses]', b'\x89PNG')]:
        with page.expect_download() as download:
            c(selector)
        payload = download.value.path().read_bytes()
        assert payload.startswith(signature)
    c('#durationMode-hist')
    assert e("hist.data[0].y.reduce((a,b)=>a+b)===DATA.events.length")
    page.focus('#tab-0')
    page.keyboard.press('ArrowDown')
    assert e("document.activeElement.id==='tab-1'")
    assert e('''[...document.querySelectorAll('nav button, #panel .controls label, #panel select, #panel button:not(.artist-link)')]
             .every(n=>getComputedStyle(n).fontWeight==='400')''')
    assert e("rolling.data.map(t=>t.name).join()==='Serie giornaliera,7 giorni,30 giorni,365 giorni'")
    assert e("datasets.get('medie_mobili').headers.length===5")
    assert page.locator('#rollingWindow, .compare').count()==0
    assert page.is_visible('#seasonality') and not page.locator('#rawLine,#season').count()
    check_controls()
    check_legend(page, 'rolling')
    c('#rolling .legendtoggle')
    page.wait_for_function("rolling.data[0].visible==='legendonly'")
    c('#rolling .legendtoggle')
    page.wait_for_function("rolling.data[0].visible===true")
    for scale in ('total', 'daily'):
        select('#timelineScale', scale)
        for grain in ('day', 'week', 'month', 'quarter', 'year'):
            select('#timelineAggregation', grain)
            assert e("timeTrend.data.length===1 && timeTrend.data[0].type==='bar'"), (scale,grain)
            assert e("timeTrend.data[0].y.length===datasets.get('serie_temporale').rows.length")
            assert e("!timeTrend.data[0].marker.pattern && state.detailIndex===timeTrend.data[0].y.length-1")
            assert e("rolling.data.every(t=>t.mode.includes('lines'))")
    assert e("timeTrend.data[0].marker.color===barFill && detailPlot.data[0].marker.color===barFill")
    c('#intervalPrev')
    c('#detailEntity-2')
    assert e("state.detailEntity===2 && state.detailIndex===timeTrend.data[0].y.length-2")
    assert e("state.lo===0 && state.hi===lastIndex")
    assert e("timeTrend.data[0].marker.line.width.indexOf(2)===state.detailIndex")
    with page.expect_download() as download:
        c('[data-download=dettaglio_intervallo]')
    detail=list(csv.reader(io.StringIO(download.value.path().read_text(encoding='utf-8-sig')),delimiter=';'))
    assert detail[1][:2]==e("['lo','hi'].map(k=>iso(datasets.get('dettaglio_intervallo').opts[k]))")
    c('#annualShortcut')
    e("Plotly.relayout(timeTrend,{'xaxis.range':[0,1]})")
    c('.reset-zoom:visible')
    assert e('timeTrend._fullLayout.xaxis.autorange')
    assert not page.is_visible('.reset-zoom')
    assert e("timeTrend._fullLayout.xaxis.type==='category'")
    c('#data-serie_temporale > summary')
    select('#timelineMetric', '0')
    assert page.is_visible('#serie_temporale')
    select('#preset', 'custom')
    first = e("DATA.first")
    page.fill('#end', first)
    assert page.is_visible('#draftInfo')
    c('#cancelDates')
    assert not page.is_visible('#draftInfo')
    page.fill('#start', e('DATA.last'))
    page.fill('#end', first)
    c('#apply')
    assert page.inner_text('#globalError')
    page.fill('#start', first)
    page.press('#start', 'Enter')
    assert page.inner_text('#rangeDays') == '1 giorno'
    assert e("rolling.data[0].mode.includes('markers')")
    select('#preset', 'month')
    assert e('state.lo===0 && +year.value===calendar[0].year && +month.value===calendar[0].month')
    c('#nextPeriod')
    c('#prevPeriod')
    assert e('state.lo===0')
    if demo:
        c('#tab-4')
        select('#preset', 'custom')
        for day in ['02','03']:
            page.fill('#end', '2023-01-'+day)
            page.fill('#start', '2023-01-'+day)
            c('#apply')
            if day == '02':
                assert page.is_visible('.empty') and 'Top 0' not in page.inner_text('#panel')
            else:
                select('#rankingMetric','1')
                assert '30 secondi' in page.inner_text('.empty')
    c('#reset')
    c('#tab-2')
    for w in [390,320,1024,1440]:
        resize(page,w)
        assert e("heat.querySelectorAll('rect title').length===168")
        assert e("heat.clientWidth>180 && heat.clientWidth===heat.querySelector('svg').width.baseVal.value")
        assert e("heat.querySelector('svg').height.baseVal.value>600") == (w<500)
        assert e('''() => {
            const labels=Array.from(heat.querySelectorAll('text'));
            const legend=heat.querySelector('rect:last-of-type').getBoundingClientRect();
            return Math.max(...labels.slice(0,-2).map(n=>n.getBoundingClientRect().bottom)) < legend.top;
        }''')
    with page.expect_download() as download:
        c('[data-png=heat]')
    assert download.value.path().read_bytes().startswith(b'\x89PNG')
    check_controls()
    assert page.locator('#inspectHour,#hourRow,#habitsScale').count()==0
    assert page.inner_text('#panel .card h3')=='Ascolti per giorno e ora'
    assert e('''Math.abs(hours.data[0].y.reduce((a,b)=>a+b)-DATA.totalMs/60000/calendar.length)<1e-6''')
    c('#data-giorni_ore > summary')
    page.wait_for_selector('#giorni_ore tbody tr')
    assert page.locator('#giorni_ore tbody tr').count() == 24
    assert page.locator('.part-row').count()==4
    assert e("hours.data[0].marker.color===barFill")
    assert e("datasets.get('giorni_settimana').rows.length===7 && !$('weekday') && !datasets.has('streak')")
    assert not page.locator('#sessionDetails, #data-sessioni, #statistiche_sessioni').count()
    assert not e("datasets.has('sessioni') || datasets.has('statistiche_sessioni')")
    c('#tab-3')
    page.wait_for_selector('#sessionArtistDistribution.js-plotly-plot')
    assert page.locator('.session-variety .kpi').count() == 5
    assert e("sessionArtistDistribution.data[0].y.reduce((a,b)=>a+b)===DATA.sessionCounts[30]")
    c('#data-distribuzione_artisti_sessione > summary')
    page.wait_for_selector('#distribuzione_artisti_sessione tbody tr')
    assert e("datasets.get('distribuzione_artisti_sessione').rows.length===sessionArtistDistribution.data[0].y.length")
    c('#data-distribuzione_artisti_sessione > summary')
    for _ in range(2):
        gap = e('''() => {const a=$('annualData');
          return a.getBoundingClientRect().top-a.previousElementSibling.getBoundingClientRect().bottom}''')
        assert abs(gap-16)<0.01, gap  # Firefox restituisce coordinate frazionarie.
        c('#annualData > summary')
    select('#discoveryEntity','1')
    select('#discoveryGrain','month')
    assert not page.locator('#frequency,#divView-weights,#gini').count()
    page.wait_for_selector('#trackPlayDistribution.js-plotly-plot')
    assert e("trackPlayDistribution.data[0].y.reduce((a,b)=>a+b)===DATA.tracks.length")
    for w in [390,320,1024,1440]:
        resize(page,w)
        assert e("""() => {
            const t = sessionArtistDistribution.data[0];
            return (t.orientation === 'h' ? t.x : t.y).reduce((a,b)=>a+b)===DATA.sessionCounts[30];
        }""")
        assert e('''Math.max(...Array.from($('jaccard').querySelectorAll(".xtick text"),n=>n.getBoundingClientRect().bottom))
                    < $('jaccard').querySelector(".cbfill").getBoundingClientRect().top''')
    for entity in ['1','2','0']:
        select('#jaccardEntity',entity)
        assert e("$('jaccard').data[0].z.every((r,i)=>r[i]===1 || r[i]===null) && $('jaccard').data[0].z[0][0]===1")
    check_legend(page, 'discovery')
    check_controls()
    assert e("Number($('findsYear').value)===calendar[lastIndex].year")
    select('#findsYear','all')
    assert e("state.findsEntity===2 && datasets.get('scoperte').rows.length===DATA.albums.length")
    c('#findsEntity-0')
    assert e("datasets.get('scoperte').rows.length===DATA.artists.length")
    c('#findsNext')
    assert e("state.findsPage===1")
    c('#findsEntity-1')
    assert e("state.findsPage===0 && datasets.get('scoperte').rows.length===DATA.tracks.length")
    select('#findsScope','history')
    assert e("state.findsScope==='history' && state.findsEntity===1")
    c('#quotaDetail > summary')
    select('#shareEntity','1')
    select('#diversityMetric','1')
    c('#shares > summary')
    page.wait_for_selector('#topShare.js-plotly-plot')
    select('#shareGrain','month')
    assert e("topShare.data.length===11 && topRatio.data[0].y.every((r,i)=>r==null || Math.abs(1-r-topShare.data[10].y[i])<1e-8)")
    with page.expect_download() as download:
        c('[data-download=top10_per_periodo]')
    rows=list(csv.reader(io.StringIO(download.value.path().read_text(encoding='utf-8-sig')),delimiter=';'))
    assert len(rows)==1+e("datasets.get('top10_per_periodo').rows.length")
    assert rows[1][:3]==e("[DATA.first, DATA.last, DATA.zone]")
    if demo:
        assert len(rows)==325 and 'È; "eco"' in rows[1][7]
    c('#tab-4')
    check_controls()
    assert page.locator('#rankingForm button[type=submit],#applyRankingSize').count()==0
    for invalid in ['0','1001']:
        page.fill('#rankingSize',invalid)
        assert e('!rankingSize.validity.valid')
    page.fill('#rankingSize','25')
    assert page.locator('#rankingChart li').count()==25
    c('#rankingEntity-1')
    assert e('state.rankingEntity===1')
    for entity in ('1','2'):
        c('#rankingEntity-' + entity)
        assert page.locator('#rankingChart .album-art').count()==25
        assert page.locator('#rankingChart .album-sub .artist-link').count()==25
        assert e('''[...document.querySelectorAll('#rankingChart img')].every(im =>
            im.src.startsWith('data:image/webp;base64,'))''')
        assert 'undefined' not in page.inner_text('#rankingChart')
        with page.expect_download() as download:
            c('#rankingPng')
        assert download.value.path().read_bytes().startswith(b'\x89PNG')
    page.locator('#rankingChart .artist-link').first.click()
    assert page.is_visible('#profileQuery')
    c('#backToSource')
    assert e('state.rankingEntity===2')
    c('#rankingEntity-1')
    assert page.input_value('#rankingSize')=='25'
    page.press('#rankingSize','Enter')
    assert page.locator('#rankingChart li').count()==25
    resize(page,390)
    assert e("document.querySelector('.leader-track').clientWidth>190")
    resize(page,1440)
    c('#rankingEntity-0')
    select('#rankingMetric','0')
    page.fill('#rankingSize','200')
    page.press('#rankingSize','Tab')
    assert e("state.rankingSize===200")
    c('#data-classifica > summary')
    page.wait_for_selector('#classifica')
    assert page.locator('#classifica tbody tr').count()==200
    assert not page.locator('[data-page],[data-ranking-view],.leader-minutes b').count()

    target = page.locator('#classifica .artist-link').nth(103)
    assert page.locator('#rankingChart .artist-link svg,#classifica .artist-link svg').count()==0
    assert page.locator('#rankingEntity-0 svg').count()==1
    target.focus()
    identity = target.get_attribute('data-profile')
    target.press('Enter')
    assert e('state.profileArtist')==int(identity)
    assert page.get_by_label('Cerca artista', exact=True).count()==1
    page.fill('#profileQuery','???!!!___inesistente')
    page.press('#profileQuery','Enter')
    assert page.inner_text('#profileError') and e('state.profileArtist')==int(identity)
    c('#backToSource')
    assert e("document.activeElement.dataset.profile") == identity
    assert e("state.rankingSize===200 && state.rankingMetric===0")
    c('#tab-0')
    c('#homeEntity-2')
    select('#homeMetric','0')
    c('#openArtistRanking')
    assert e("state.rankingEntity===2 && state.rankingMetric===0")
    c('#backToSource')
    c('#tab-4')
    assert e("state.rankingSize===200")
    c('#rankingEntity-1')
    select('#rankingMetric','1')
    c('#tab-5')
    assert not page.locator('[data-artist-view],.profile-grid .leader-track,.profile-grid .green-bar').count()
    assert page.locator('#profilo tbody tr').count()==3
    assert e("""() => {
        const a=analyse(0,lastIndex), p=profileStats(a,state.profileArtist);
        const cells=[...document.querySelectorAll('.profile-head .kpi')];
        return cells[1].querySelector('b').textContent===fmt(p.total[0]) &&
          !cells[1].querySelector('small') &&
          cells[2].querySelector('b').textContent===fmt(p.total[1]) &&
          cells[2].querySelector('small').textContent===pct(p.total[1]/p.total[0])+' del totale' &&
          cells[4].querySelector('b').textContent===humanDate.format(dateOf(p.firstDay)) &&
          !document.querySelector('.profile-name').innerText.includes('Primo ascolto') &&
          $('profileForm').getBoundingClientRect().top<=document.querySelector('.profile-heading').getBoundingClientRect().top;
    }""")
    assert e("!!document.querySelector('.profile-distribution ~ .profile-grid')")
    check_controls()
    assert page.is_visible('#profileMetric') and page.locator('.headline .kpi').count()==8
    assert e('''() => {
        const controls = $('profileMetric').closest('.controls');
        const above = document.querySelector('.profile-head').getBoundingClientRect();
        const field = controls.getBoundingClientRect();
        const below = controls.nextElementSibling.getBoundingClientRect();
        return field.top-above.bottom>=14 && Math.abs(below.top-field.bottom)<0.01;
    }''')
    assert page.input_value('#profileTimeMetric') == '2'
    select('#profileAggregation', 'month')
    for metric in ['0', '1', '2']:
        select('#profileTimeMetric', metric)
        assert page.input_value('#profileMetric') == '0'
        assert page.input_value('#profileAggregation') == 'month'
        assert e("""() => {
            const m = state.profileTimeMetric, trace = $('profileTime').data[0];
            const rows = artistRows[state.profileArtist].filter(r => state.lo <= r[0] && r[0] <= state.hi);
            const expected = rows.reduce((a, r) => a + (m === 2 ? r[2] / 3600000 : +(m === 0 || r[2] > 30000)), 0);
            const data = datasets.get('ascolti_artista');
            return trace.name === (m === 2 ? 'Ore' : metrics[m]) &&
                Math.abs(trace.y.reduce((a, b) => a + b, 0) - expected) < 1e-7 &&
                data.headers.at(-1) === (m === 2 ? 'Minuti' : metrics[m]) &&
                data.rows.length === trace.y.length &&
                (m === 2 || data.rows.every((row, i) => row.at(-1) === trace.y[i]));
        }""")
    select('#profileAggregation', 'year')
    assert not page.locator('#profileSongs, #peerDetails').count()
    for metric in ['1', '2', '0']:
        select('#profileMetric', metric)
        assert e("""() => {
            const rows = [...document.querySelectorAll('.record-songs .album-item')];
            const width = calendar[state.hi].year - calendar[state.lo].year + 1;
            return rows.length <= 5 && rows.every(el =>
                el.querySelectorAll('.year-col').length === width &&
                el.querySelector('.album-art') &&
                el.querySelector('.album-line span').style.width
            ) && [...document.querySelectorAll('.album-art img')].every(im => im.src.startsWith('data:image/webp;base64,'));
        }""")
    assert page.locator('.record-songs .album-item').count() > 0
    assert e('''() => {
        const bars=[...document.querySelectorAll('.year-count:not(:empty) + .year-bar, .album-line span')];
        return bars.length>1 && new Set(bars.map(n=>getComputedStyle(n).backgroundColor)).size===1;
    }''')
    first_date=page.inner_text('.profile-head .kpi:nth-child(5) b')
    # Per un anno, anche parziale, restano album e totali e si recupera la larghezza.
    year = e('String(calendar[artistRows[state.profileArtist][0][0]].year)')
    select('#preset','year')
    select('#year',year)
    assert page.locator('#profilo tbody tr').count()==11
    assert first_date==page.inner_text('.profile-head .kpi:nth-child(5) b')
    assert page.locator('.record-songs .album-sub').count() > 0
    assert page.locator('.by-year, .year-strip, .year-col').count() == 0
    assert e("""Math.abs(document.querySelector('.record-songs').clientWidth -
        document.querySelector('.record-albums').clientWidth) <= 1""")
    c('#reset')
    assert page.locator('.year-strip').count() > 0
    for w in [320, 390, 768, 1024, 1280, 1440]:
        resize(page,w)
        assert e("new Set([...document.querySelectorAll('.profile-head .kpi')].map(n=>n.offsetLeft)).size")== (2 if w<640 else 4)
        assert e("""[...document.querySelectorAll('.album-item, .album-caption')].every(
            el => el.scrollWidth <= el.clientWidth + 1)""")
    assert page.is_visible('#data-artisti_stesse_sessioni')
    c('#data-artisti_stesse_sessioni > summary')
    page.wait_for_selector('#artisti_stesse_sessioni .artist-link')
    assert page.locator('.artist-link svg').count()==0
    peer = page.locator('.profile-grid .leaders .artist-link').first
    peer_id = int(peer.get_attribute('data-profile'))
    peer.click()
    assert e('state.profileArtist')==peer_id
    c('#backToSource')
    c('#data-artista_brani > summary')
    page.wait_for_selector('#artista_brani')
    assert e("document.querySelectorAll('#artista_brani tbody tr').length===datasets.get('artista_brani').rows.length")
    c('#tab-1')
    c('#timelineView-comparison')
    check_controls()
    assert page.is_visible('#artistList') and page.is_visible('#artistSearch')
    assert page.locator('#artisti_selezionati .artist-link').count()>0
    assert page.locator('.artist-link svg').count()==0
    for _ in range(4):
        page.locator('#artistList input:not(:checked)').first.check()
    assert e('artistTrend.data.length===7 && artistTrend.layout.xaxis.rangeslider.visible')
    for w in [390,320,1024,1440]:
        resize(page,w)
        check_legend(page, 'artistTrend')
    page.locator('#artistTrend .legendtoggle').first.dblclick()
    page.wait_for_function("artistTrend.data.filter(t=>t.visible==='legendonly').length===6")
    page.locator('#artistTrend .legendtoggle').first.dblclick()
    page.wait_for_function("artistTrend.data.every(t=>t.visible!=='legendonly')")
    e("Plotly.relayout(artistTrend,{'xaxis.range':[0,10]})")
    c('#artistResults .reset-zoom:visible')
    assert e('artistTrend._fullLayout.xaxis.autorange')
    check_legend(page, 'artistTrend')
    c('#defaultArtists')
    select('#highlightArtist',index=1)
    assert e('artistTrend.data[1].opacity < 1 && artistTrend.data[0].opacity===1')
    select('#highlightArtist',index=0)
    assert e('artistTrend.data.every(t=>t.opacity===1)')
    select('#artistMetric','0')
    assert e('[...state.selectedArtists].join()===artistLeaders().ids.slice(0,3).join()')
    c('#artistChips button')
    manual = e('[...state.selectedArtists]')
    select('#preset','year')
    assert e('[...state.selectedArtists]')==manual
    c('#defaultArtists')
    assert e('[...state.selectedArtists].join()===artistLeaders().ids.slice(0,3).join()')
    c('#reset')
    c('#tab-2')
    assert e("artistPatterns instanceof Function && $('artistPatterns')._fullLayout.xaxis.type==='linear'")
    check_legend(page, 'artistPatterns')
    assert page.locator('#patterns .plot').count()==1
    assert e("$('artistPatterns').data.every(t=>t.marker.symbol==='circle')")
    assert e("$('artistPatterns').data.flatMap(t=>t.x).length===Math.min(50,analyse(0,lastIndex).maps[0].size)")
    with page.expect_download() as download:
        c('[data-download=intensita_costanza_artisti]')
    rows=list(csv.reader(io.StringIO(download.value.path().read_text(encoding='utf-8-sig')),delimiter=';'))
    assert len(rows)==51
    for field in ['Minuti totali','Giorni di ascolto']:
        i=rows[0].index(field)
        assert [r[i] for r in rows[1:]]==e("datasets.get('intensita_costanza_artisti').rows.map(r=>r[%d])" % (i-4))
    c('#data-intensita_costanza_artisti > summary')
    page.wait_for_selector('#intensita_costanza_artisti .artist-link')
    assert page.locator('.artist-link svg').count()==0
    c('#intensita_costanza_artisti .artist-link')
    c('#backToSource')
    assert e('state.tab===2 && !!document.getElementById("artistPatterns")')
    c('#tab-0')
    c('#tab-5')
    assert e('state.tab===5 && !!document.getElementById("profileQuery")')
    assert 'NaN' not in page.inner_text('#panel')


def resize(page,width):
    page.set_viewport_size(dict(width=width,height=900))
    page.wait_for_function('lastWidth===innerWidth && document.documentElement.scrollWidth<=innerWidth')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')


if __name__ == '__main__':
    demo = len(sys.argv)==1
    source = Path(__file__).resolve().parents[1]/'reports/demo.html' if demo else Path(sys.argv[1])
    with sync_playwright() as pw:
        engine = os.getenv('BROWSER', 'chromium')
        browser = getattr(pw, engine).launch(executable_path=os.getenv('CHROMIUM_PATH') if engine == 'chromium' else None)
        page = browser.new_page(offline=True, viewport=dict(width=1440,height=900))
        errors=[]
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('console', lambda msg: errors.append(msg.text) if msg.type=='error' else None)
        page.on('request', lambda req: errors.append(req.url[:80]) if req.url.startswith(('http:', 'https:')) else None)
        page.goto(source.resolve().as_uri())
        try:
            verify(page,demo)
        finally:
            print(engine, browser.version, 'Errori', errors[:3])
            browser.close()
        assert not errors, errors[:3]
        print('Verifica offline superata')
