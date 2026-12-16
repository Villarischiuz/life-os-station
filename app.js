/*
 * LIFE OS Station — interfaccia.
 * Legge lo snapshot (Apps Script o demo), chiede al motore il contesto e lo disegna.
 * Stato locale (solo su questo dispositivo): configurazione, ultimo snapshot, timer focus.
 */
(function () {
  'use strict';

  var E = window.StationEngine;
  var KEYS = { cfg: 'station.cfg.v1', snap: 'station.snapshot.v1', focus: 'station.focus.v1',
    outbox: 'station.outbox.v1', answered: 'station.answered.v1' };
  var REFRESH_MS = 5 * 60 * 1000;
  var FETCH_TIMEOUT_MS = 20000;

  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);

  // ---------- tempo (simulabile con ?at=2026-12-16T15:10 per test e screenshot) ----------
  var offset = 0;
  if (params.get('at')) {
    var at = new Date(params.get('at'));
    if (!isNaN(at.getTime())) offset = at.getTime() - Date.now();
  }
  function now() { return new Date(Date.now() + offset); }

  // ---------- storage sicuro ----------
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage bloccato: si lavora in memoria */ }
  }

  // ---------- configurazione ----------
  var cfg = load(KEYS.cfg, { endpoint: '', key: '' });
  // Primo avvio: ?endpoint=…&key=… viene salvato e subito tolto dall'indirizzo.
  if (params.get('endpoint') || params.get('key')) {
    cfg.endpoint = params.get('endpoint') || cfg.endpoint;
    cfg.key = params.get('key') || cfg.key;
    save(KEYS.cfg, cfg);
    params.delete('endpoint'); params.delete('key');
    var qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }
  var forceDemo = params.get('demo') === '1';
  function demoMode() { return forceDemo || !cfg.endpoint || !cfg.key; }

  // ---------- dati ----------
  var snapshot = load(KEYS.snap, null);
  var lastFetch = { ok: null, at: null, error: '' };

  function fetchSnapshot(fresh) {
    if (demoMode()) {
      snapshot = window.StationDemo.snapshot(now());
      lastFetch = { ok: true, at: new Date(), error: '' };
      render();
      return Promise.resolve();
    }
    var url = cfg.endpoint + (cfg.endpoint.indexOf('?') >= 0 ? '&' : '?') + 'k=' + encodeURIComponent(cfg.key) + (fresh ? '&fresh=1' : '');
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, FETCH_TIMEOUT_MS);
    return fetch(url, { cache: 'no-store', redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        if (!data || data.error) throw new Error(data && data.error ? data.error : 'risposta vuota');
        snapshot = data;
        save(KEYS.snap, data);
        lastFetch = { ok: true, at: new Date(), error: '' };
        flushOutbox();
      })
      .catch(function (err) {
        lastFetch = { ok: false, at: new Date(), error: String(err && err.message || err) };
      })
      .then(function () { clearTimeout(timer); render(); });
  }

  // ---------- focus timer ----------
  var focus = load(KEYS.focus, null);
  function todayKey() { var d = now(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function focusState() {
    if (!focus || focus.day !== todayKey()) {
      // nuovo giorno: il conteggio riparte (un timer ancora aperto viene chiuso)
      focus = { day: todayKey(), minutesToday: 0, running: false };
      save(KEYS.focus, focus);
    }
    return focus;
  }
  var audio = null;
  function startFocus(minutes, title, course) {
    var f = focusState();
    var t = now().getTime();
    f.running = true; f.startedAt = t; f.endsAt = t + minutes * 60000; f.title = title; f.minutes = minutes;
    f.course = course || guessCourse(title);
    save(KEYS.focus, f);
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; }
    render();
  }
  function stopFocus(completed) {
    var f = focusState();
    if (!f.running) return;
    var end = completed ? f.endsAt : now().getTime();
    var mins = Math.max(0, Math.round((end - f.startedAt) / 60000));
    f.minutesToday += mins;
    var done = { startedAt: new Date(f.startedAt), endedAt: new Date(end), minutes: mins, title: f.title, course: f.course };
    f.running = false; f.startedAt = null; f.endsAt = null; f.title = null; f.course = null;
    save(KEYS.focus, f);
    if (completed) signal();
    if (mins >= 5) openSheet(done);   // sotto i 5 minuti non c'è nulla da registrare
    render();
  }
  function signal() {
    try { if (navigator.vibrate) navigator.vibrate([250, 120, 250]); } catch (e) { /* niente vibrazione */ }
    if (!audio) return;
    try {
      [0, 0.35, 0.7].forEach(function (delay) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = 660; o.connect(g); g.connect(audio.destination);
        var t = audio.currentTime + delay;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        o.start(t); o.stop(t + 0.3);
      });
    } catch (e) { /* audio non disponibile: resta il segnale visivo */ }
  }

  // ---------- rendering ----------
  var lastCtx = null;
  var lastHeadline = '';

  function setText(id, text) {
    var el = $(id);
    if (el.textContent !== text) el.textContent = text;
  }

  function render() {
    var f = focusState();
    if (f.running && now().getTime() >= f.endsAt) { stopFocus(true); return; }
    var ctx;
    try {
      var snap = Object.assign({ events: [], tasks: [] }, snapshot || {});
      snap.captures = mergedCaptures();
      ctx = E.buildContext(snap, now(), {
        focus: { running: f.running, endsAt: f.endsAt, title: f.title, minutesToday: f.minutesToday },
        answered: answeredToday()
      });
    } catch (err) {
      setText('eyebrow', 'Errore');
      setText('headline', 'Non riesco a leggere i dati');
      setText('sub', String(err && err.message || err));
      return;
    }
    lastCtx = ctx;

    document.body.className = 'mode-' + ctx.mode + (ctx.sun ? ' sky-' + ctx.sun.phase : '');
    if (ctx.mode === 'notte' && page !== 0) goTo(0);
    setText('clock', ctx.clock);
    setText('date', ctx.mode === 'notte' ? ctx.sub : ctx.dateLabel);

    setText('eyebrow', ctx.eyebrow || '');
    var h = $('headline');
    if (ctx.headline !== lastHeadline) {
      h.textContent = ctx.headline;
      h.classList.toggle('long', ctx.headline.length > 46);
      h.classList.remove('swap'); void h.offsetWidth; h.classList.add('swap');
      lastHeadline = ctx.headline;
    }
    setText('sub', ctx.mode === 'notte' ? '' : (ctx.sub || ''));
    setText('reason', ctx.reason || '');

    // bottoni focus
    var start = $('focus-start'), stop = $('focus-stop');
    start.hidden = !ctx.canStartFocus;
    if (ctx.canStartFocus) start.textContent = 'Avvia focus · ' + ctx.focusMinutes + '′';
    stop.hidden = !f.running;

    renderTimer(f);
    renderRail(ctx.rail);
    renderLedger(ctx);
    renderStatus(ctx);
    renderWeatherMini(ctx);
    renderAgenda(ctx);
    renderWeek(ctx);
    renderMinima(ctx);
    renderPrompt(ctx);
    applyBrightness(ctx.mode);
  }

  // ---------- pagina 2 · agenda ----------
  var WD = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  var MO = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

  function setHtml(id, html) { var el = $(id); if (el.innerHTML !== html) el.innerHTML = html; }

  function agendaRows(items, max, withNotes, summary) {
    if (!items.length) return '<li class="empty">Nessun impegno in calendario</li>';
    var html = '';
    if (summary) {   // oggi: i blocchi passati diventano una riga sola
      items = items.filter(function (it) { return !it.past; });
      if (summary.pastCount) html += '<li class="summary"><span>Fatto: ' + summary.pastCount + (summary.pastCount === 1 ? ' blocco' : ' blocchi') +
        '</span><span class="ag-dur">' + E.fmtDur(summary.pastMin) + '</span></li>';
      if (!items.length) return html + '<li class="free"><span>' + escapeHtml(summary.free) + '</span><span></span></li>';
    }
    return html + items.slice(0, max).map(function (it) {
      var cls = 'cat-' + it.cat + ' ' + (it.past ? 'past ' : '') + (it.current ? 'current ' : '') + (it.exam ? 'exam' : '');
      var dur = it.minutes ? E.fmtDur(it.minutes) : '';
      var note = it.note && ((withNotes && it.current) || withNotes === 'first' && it === items[0]) ? '<span class="ag-note">' + escapeHtml(it.note) + '</span>' : '';
      return '<li class="' + cls + '"><span class="ag-time">' + escapeHtml(it.time) + '</span>' +
        '<span class="ag-title">' + escapeHtml(it.title) + '</span><span class="ag-dur">' + dur + '</span>' + note + '</li>';
    }).join('');
  }

  function renderAgenda(ctx) {
    var d = now();
    setText('ag-weekday', WD[d.getDay()]);
    setText('ag-daynum', String(d.getDate()));
    setText('ag-month', MO[d.getMonth()]);
    var free = ctx.mode === 'sera' || ctx.mode === 'notte' ? 'Nessun altro impegno oggi'
      : 'Libero fino alle ' + E.fmtTime(ctx.freeUntil) + ' · ' + E.fmtDur(ctx.gapMin);
    setHtml('ag-today', agendaRows(ctx.agenda.today, 4, true, { pastCount: ctx.agenda.pastCount, pastMin: ctx.agenda.pastMin, free: free }));
    setHtml('ag-tomorrow', agendaRows(ctx.agenda.tomorrow, 3, 'first'));

    var w = ctx.weather, html = '';
    if (w) {
      var wi = window.StationIcons.weather(w.code, w.day);
      html = '<div class="wx-now">' + wi.icon + '<span class="wx-temp">' + w.temp + '°</span></div>' +
        '<div class="wx-line">' + escapeHtml(wi.label) + (w.today ? ' · ' + w.today.min + '° / ' + w.today.max + '°' : '') + '</div>';
      if (w.rain) html += '<div class="wx-line rain">Pioggia ' + w.rain.label + ' (' + w.rain.pop + '%)</div>';
      if (ctx.sun) html += '<div class="wx-line">alba ' + ctx.sun.rise + ' · tramonto ' + ctx.sun.set + '</div>';
    }
    setHtml('wx', html);
    setHtml('wx-hours', w && w.hours ? w.hours.map(function (h) {
      return '<div class="wx-h"><span>' + h.h + '</span>' + window.StationIcons.weather(h.code, true).icon +
        '<span>' + h.temp + '°</span>' + (h.pop >= 30 ? '<span class="pop">' + h.pop + '%</span>' : '') + '</div>';
    }).join('') : '');
  }

  function renderWeatherMini(ctx) {
    var w = ctx.weather;
    if (!w) { setHtml('wx-mini', ''); return; }
    var wi = window.StationIcons.weather(w.code, w.day);
    setHtml('wx-mini', wi.icon + '<span>' + w.temp + '°</span>');
  }

  // ---------- pagina 3 · settimana, esami, LIFE OS ----------
  function renderWeek(ctx) {
    var cut = ((E._internal.hm(E.DEFAULTS.workCutoff) - E._internal.hm(E.DEFAULTS.railStart)) /
      (E._internal.hm(E.DEFAULTS.railEnd) - E._internal.hm(E.DEFAULTS.railStart)) * 100).toFixed(1);
    setHtml('week', ctx.week.map(function (d, i) {
      var wx = d.weather ? window.StationIcons.weather(d.weather.code, true).icon + '<span>' + d.weather.max + '°</span>' : '';
      var blocks = d.blocks.map(function (b) {
        return '<div class="wk-block cat-' + b.cat + (b.past ? ' past' : '') + '" style="top:' + b.top.toFixed(1) + '%;height:' + b.height.toFixed(1) + '%"></div>';
      }).join('');
      return '<div class="wk-day' + (i === 0 ? ' today' : '') + (d.weekend ? ' weekend' : '') + '">' +
        '<div class="wk-label">' + d.label + '</div><div class="wk-num">' + d.num + '</div>' +
        '<div class="wk-wx">' + wx + '</div>' +
        '<div class="wk-track"><div class="wk-cut" style="top:' + cut + '%"></div>' + blocks +
        (d.exam ? '<div class="wk-exam">esame</div>' : '') + '</div>' +
        '<div class="wk-busy">' + (d.studyMin ? '<span class="st">' + E.fmtDur(d.studyMin) + '</span>' : (d.busyMin ? E.fmtDur(d.busyMin) : '—')) + '</div></div>';
    }).join(''));

    setHtml('exams', ctx.exams.length ? ctx.exams.slice(0, 3).map(function (x) {
      var dt = x.date;
      return '<li><span class="ex-days">' + x.days + '</span><span class="ex-what">' + escapeHtml(x.course) +
        '<span class="ex-when">' + (x.days === 1 ? 'giorno' : 'giorni') + ' · ' + dt.getDate() + ' ' + MO[dt.getMonth()].slice(0, 3) + '</span></span></li>';
    }).join('') : '<li class="empty">Nessun esame in calendario</li>');

    var wk = ctx.weekly, tgt = wk.targetH ? wk.targetH * 60 : 0;
    var pct = function (m) { return tgt ? Math.min(100, m / tgt * 100).toFixed(1) : 0; };
    setHtml('study-week', '<div class="label">Studio · settimana</div>' +
      '<div>registrato <b>' + E.fmtDur(wk.loggedMin) + '</b> · in programma ' + E.fmtDur(wk.plannedMin) +
      (wk.targetH ? ' · obiettivo ' + wk.targetH + ' h' : '') + '</div>' +
      (tgt ? '<div class="study-bar"><i class="plan" style="width:' + pct(wk.loggedMin + wk.plannedMin) + '%"></i><i class="done" style="width:' + pct(wk.loggedMin) + '%"></i></div>' : ''));
    setHtml('prios', ctx.activeNext.length ? ctx.activeNext.map(function (p) {
      return '<li><span class="prio-n">' + p.n + '</span>' + escapeHtml(p.title) +
        (p.next ? '<span class="prio-next">' + escapeHtml(p.next) + '</span>' : '') + '</li>';
    }).join('') : '<li class="empty">LIFE OS non collegato</li>');
  }

  // ---------- pagine e swipe ----------
  var page = 0, PAGES = 3;
  var pinned = params.get('page');
  if (pinned) page = Math.max(0, Math.min(PAGES - 1, Number(pinned) || 0));
  function goTo(i) {
    page = Math.max(0, Math.min(PAGES - 1, i));
    $('pages').style.transform = 'translateX(' + (-100 * page) + '%)';
    var dots = $('dots').children;
    for (var k = 0; k < dots.length; k++) dots[k].className = k === page ? 'on' : '';
  }
  (function swipe() {
    var el = $('pages'), x0 = null, y0 = 0, dx = 0, moved = false;
    el.addEventListener('pointerdown', function (ev) { x0 = ev.clientX; y0 = ev.clientY; dx = 0; moved = false; });
    el.addEventListener('pointermove', function (ev) {
      if (x0 === null || (lastCtx && lastCtx.mode === 'notte')) return;
      dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(ev.clientY - y0)) { moved = true; el.classList.add('dragging'); }
      if (moved) el.style.transform = 'translateX(calc(' + (-100 * page) + '% + ' + dx + 'px))';
    });
    function end() {
      if (x0 === null) return;
      el.classList.remove('dragging');
      if (moved && Math.abs(dx) > 60) goTo(page + (dx < 0 ? 1 : -1)); else goTo(page);
      x0 = null;
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowRight') goTo(page + 1);
      if (ev.key === 'ArrowLeft') goTo(page - 1);
    });
  })();
  // dopo 45 s senza tocchi si torna su "Adesso"
  setInterval(function () { if (page !== 0 && !pinned && Date.now() - lastTouch > 45000) goTo(0); }, 5000);

  // ---------- registro in LIFE OS: coda locale che sopravvive a rete assente e riavvii ----------
  var outbox = load(KEYS.outbox, []);
  function dayKey(d) { d = d || now(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  // ciò che LIFE OS ha già + ciò che è in coda o appena inviato (finché lo snapshot non lo contiene)
  function mergedCaptures() {
    var remote = (snapshot && snapshot.captures) || [];
    var gen = snapshot && snapshot.generatedAt ? new Date(snapshot.generatedAt).getTime() : 0;
    return remote.concat(outbox.filter(function (o) { return !o.sentAt || o.sentAt > gen - 120000; }).map(function (o) { return o.cap; }));
  }

  function enqueue(body, cap) {
    outbox.push({ body: body, cap: cap, at: Date.now(), sentAt: null, error: '' });
    save(KEYS.outbox, outbox);
    render();
    flushOutbox();
  }

  var flushing = false;
  function flushOutbox() {
    if (flushing || demoMode()) return;
    var item = outbox.filter(function (o) { return !o.sentAt; })[0];
    if (!item) return pruneOutbox();
    flushing = true;
    fetch(cfg.endpoint, {
      method: 'POST', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ k: cfg.key }, item.body))
    }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && d.ok) { item.sentAt = Date.now(); item.error = ''; }
      else item.error = (d && d.error) || 'errore';
    }).catch(function (e) { item.error = String(e && e.message || e); })
      .then(function () {
        flushing = false; save(KEYS.outbox, outbox); render();
        if (item.sentAt) flushOutbox();
      });
  }
  function pruneOutbox() {
    var gen = snapshot && snapshot.generatedAt ? new Date(snapshot.generatedAt).getTime() : 0;
    var keep = outbox.filter(function (o) { return !o.sentAt || o.sentAt > gen - 120000; });
    if (keep.length !== outbox.length) { outbox = keep; save(KEYS.outbox, outbox); }
  }
  function pendingCount() { return demoMode() ? 0 : outbox.filter(function (o) { return !o.sentAt; }).length; }
  function outboxError() { var e = outbox.filter(function (o) { return !o.sentAt && o.error; })[0]; return e ? e.error : ''; }

  // ---------- corso di un blocco: dal titolo, confrontato con gli esami in calendario ----------
  function examCourses() {
    var list = lastCtx ? lastCtx.exams.map(function (x) { return x.course; }) : [];
    return list.length ? list : ['Electronics', 'Dynamics', 'Process Plant'];
  }
  function guessCourse(title) {
    var t = String(title || '').toLowerCase();
    var hit = examCourses().filter(function (c) { return t.indexOf(c.toLowerCase()) >= 0; })[0];
    if (!hit && lastCtx && lastCtx.action && lastCtx.action.course) hit = lastCtx.action.course;
    return hit || '';
  }

  // ---------- minimi del giorno ----------
  function renderMinima(ctx) {
    var m = ctx.minima;
    if (!m) { setHtml('minima', ''); return; }
    var head = m.won ? '<li class="head won">Giornata vinta</li>'
      : '<li class="head">Minimi · ' + m.done + ' di ' + m.total + (m.rest ? ' · riposo' : '') + '</li>';
    setHtml('minima', head + m.items.map(function (i) {
      return '<li class="' + (i.done ? 'done ' : '') + (i.manual ? 'manual' : '') + '" data-id="' + i.id + '">' +
        '<span class="dot"></span><span class="m-label">' + escapeHtml(i.label) +
        '<span class="m-detail">' + escapeHtml(i.detail) + '</span></span></li>';
    }).join(''));
  }
  $('minima').addEventListener('click', function (ev) {
    var li = ev.target.closest ? ev.target.closest('li.manual') : null;
    if (!li || !lastCtx) return;
    var item = lastCtx.minima.items.filter(function (i) { return i.id === li.getAttribute('data-id'); })[0];
    if (!item) return;
    var rev = (item.revision || 0) + 1, done = !item.done, day = dayKey();
    enqueue({ type: 'minimum', id: item.id, label: item.label, day: day, revision: rev, done: done },
      { type: 'event', source: 'station', day: day, minimum: item.id, revision: String(rev), action: done ? 'done' : 'undo' });
  });

  // ---------- promemoria all'inizio del blocco: Accetta / Rifiuta ----------
  var shownPrompt = null;
  function answeredToday() {
    var a = load(KEYS.answered, {});
    if (a.day !== dayKey()) a = { day: dayKey() };
    return a;
  }
  function markAnswered(key) { var a = answeredToday(); a[key] = true; save(KEYS.answered, a); }
  function renderPrompt(ctx) {
    var p = ctx.prompt, box = $('prompt');
    if (!p || !$('sheet').hidden) { box.hidden = true; shownPrompt = null; return; }
    if (!shownPrompt || shownPrompt.key !== p.key) {
      shownPrompt = { key: p.key, data: p, shownAt: new Date() };
      setText('prompt-time', p.start + '–' + p.end);
      setText('prompt-title', p.title);
      setText('prompt-note', p.note || '');
      if (box.hidden) signal();
    }
    box.hidden = false;
  }
  function answerPrompt(response) {
    if (!shownPrompt) return;
    var p = shownPrompt.data, day = dayKey(), resp = new Date();
    markAnswered(p.key);
    enqueue({ type: 'prompt', day: day, eventId: p.eventId, title: p.title, scheduled: p.scheduled,
      shownAt: shownPrompt.shownAt.toISOString(), respondedAt: resp.toISOString(), response: response },
      { type: 'reminder_response', source: 'station', day: day, scheduled: p.scheduled, response: response === 'accept' ? 'accetta' : 'rifiuta' });
    $('prompt').hidden = true; shownPrompt = null;
    if (response === 'accept') startFocus(Math.min(p.minutes, 120), p.title, guessCourse(p.title));
    else render();
  }
  $('prompt-accept').addEventListener('click', function () { answerPrompt('accept'); });
  $('prompt-reject').addEventListener('click', function () { answerPrompt('reject'); });

  // ---------- fine del focus: corso ed esito, poi una riga in LIFE OS ----------
  var sheetData = null, sheetCourse = '', sheetResult = '';
  var RESULT_LABEL = { ok: 'riuscita', partial: 'parziale', failed: 'non riuscita', none: 'nessuna prova' };
  function openSheet(done) {
    sheetData = done; sheetCourse = done.course || ''; sheetResult = '';
    setText('sheet-min', E.fmtDur(done.minutes) + (done.minutes < E.DEFAULTS.focusBlockMinMin ? ' · sotto i ' + E.DEFAULTS.focusBlockMinMin + ' min, non conta per i minimi' : ''));
    var courses = examCourses().concat(['Altro']);
    setHtml('sheet-courses', courses.map(function (c) {
      return '<button type="button" class="chip' + (c === sheetCourse ? ' on' : '') + '" data-c="' + escapeHtml(c) + '">' + escapeHtml(c) + '</button>';
    }).join(''));
    var rs = $('sheet-results').children;
    for (var i = 0; i < rs.length; i++) rs[i].className = 'chip';
    $('sheet-save').disabled = true;
    $('prompt').hidden = true;
    $('sheet').hidden = false;
  }
  function sheetReady() { $('sheet-save').disabled = !(sheetCourse && sheetResult); }
  $('sheet-courses').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('.chip') : null; if (!b) return;
    sheetCourse = b.getAttribute('data-c');
    var cs = this.children; for (var i = 0; i < cs.length; i++) cs[i].className = 'chip' + (cs[i] === b ? ' on' : '');
    sheetReady();
  });
  $('sheet-results').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('.chip') : null; if (!b) return;
    sheetResult = b.getAttribute('data-r');
    var cs = this.children; for (var i = 0; i < cs.length; i++) cs[i].className = 'chip' + (cs[i] === b ? ' on' : '');
    sheetReady();
  });
  $('sheet-save').addEventListener('click', function () {
    if (!sheetData) return;
    var d = sheetData, day = dayKey(d.startedAt);
    enqueue({ type: 'focus', day: day, course: sheetCourse, minutes: d.minutes, startedAt: d.startedAt.toISOString(),
      endedAt: d.endedAt.toISOString(), result: sheetResult, block: d.title || '' },
      { type: 'study_log', source: 'station', day: day, course: sheetCourse, minutes: String(d.minutes),
        started: d.startedAt.toISOString(), closed_book: RESULT_LABEL[sheetResult] });
    $('sheet').hidden = true; sheetData = null;
  });
  $('sheet-skip').addEventListener('click', function () { $('sheet').hidden = true; sheetData = null; render(); });

  // ---------- batteria: la station deve stare in carica ----------
  var battery = null;
  if (navigator.getBattery) {
    navigator.getBattery().then(function (b) {
      battery = b;
      b.addEventListener('chargingchange', render);
      b.addEventListener('levelchange', render);
      render();
    }).catch(function () {});
  }

  function renderTimer(f) {
    var box = $('timer');
    if (!f.running) { box.hidden = true; return; }
    box.hidden = false;
    var left = Math.max(0, Math.round((f.endsAt - now().getTime()) / 1000));
    var m = Math.floor(left / 60), s = left % 60;
    setText('timer-left', m + ':' + (s < 10 ? '0' : '') + s);
    var total = (f.endsAt - f.startedAt) / 1000;
    $('timer-bar').style.width = (total > 0 ? Math.min(100, (1 - left / total) * 100) : 0).toFixed(1) + '%';
  }

  function renderRail(rail) {
    var blocks = $('rail-blocks');
    var html = rail.blocks.map(function (b) {
      return '<div class="rail-block cat-' + b.cat + (b.past ? ' past' : '') + (b.current ? ' current' : '') +
        '" style="left:' + b.left.toFixed(2) + '%;width:' + b.width.toFixed(2) + '%"></div>';
    }).join('');
    if (blocks.innerHTML !== html) blocks.innerHTML = html;
    var ticks = rail.ticks.map(function (t) {
      return '<span class="rail-tick" style="left:' + t.left.toFixed(2) + '%">' + t.label + '</span>';
    }).join('');
    var tk = $('rail-ticks');
    if (tk.innerHTML !== ticks) tk.innerHTML = ticks;
    var n = $('rail-now');
    n.hidden = rail.now === null;
    if (rail.now !== null) n.style.left = rail.now.toFixed(2) + '%';
    $('rail-cutoff').style.left = rail.cutoff.toFixed(2) + '%';
    // notte sulla rotaia: prima dell'alba e dopo il tramonto
    var a = $('rail-night-a'), b = $('rail-night-b');
    a.hidden = b.hidden = rail.sunrise === undefined;
    if (rail.sunrise !== undefined) {
      a.style.left = '0%'; a.style.width = rail.sunrise.toFixed(2) + '%';
      b.style.left = rail.sunset.toFixed(2) + '%'; b.style.width = (100 - rail.sunset).toFixed(2) + '%';
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; });
  }

  function renderLedger(ctx) {
    var pr = ctx.priorities.map(function (p) {
      return '<span class="prio"><span class="prio-n">' + p.n + '</span>' + escapeHtml(p.title) + '</span>';
    }).join('');
    var el = $('priorities');
    if (el.innerHTML !== pr) el.innerHTML = pr;

    // nota: regole del motore → pioggia in arrivo → esame più vicino (se non è già l'azione)
    var note = ctx.notes[0] || '';
    if (!note && ctx.weather && ctx.weather.rain && ctx.mode !== 'sera') {
      note = 'Pioggia ' + ctx.weather.rain.label + ' (' + ctx.weather.rain.pop + '%)';
    }
    if (!note && ctx.exams[0] && ctx.action.kind !== 'exam') {
      var x = ctx.exams[0];
      note = x.course + ' · ' + (x.days === 0 ? 'oggi' : x.days === 1 ? 'domani' : 'tra ' + x.days + ' giorni');
    }
    setText('notes', note);

    var p = ctx.progress, parts = [];
    if (p.done) parts.push('✓ ' + p.done);
    if (p.open) parts.push(p.open + (p.open === 1 ? ' aperta' : ' aperte'));
    if (p.focusMin) parts.push('focus ' + E.fmtDur(p.focusMin) + ' / ' + E.fmtDur(p.focusCap));
    setText('progress', parts.join('  ·  '));
  }

  function renderStatus(ctx) {
    var st = ctx.status, el = $('status'), text = '', cls = '';
    if (st.demo) text = 'demo';
    if (lastFetch.ok === false) {
      text = snapshot ? 'offline · dati di ' + ageLabel(st.ageMin) : 'offline';
      cls = 'warn';
    } else if (!st.demo && st.stale) {
      text = 'dati di ' + ageLabel(st.ageMin); cls = 'warn';
    }
    if (st.errors.length) { text = (text ? text + ' · ' : '') + st.errors.join(', ') + ' n.d.'; cls = 'err'; }
    if (!text && st.lifeosStale) text = 'NOW.md di ' + st.lifeosAgeDays + ' g fa';
    if (battery && !battery.charging && !st.demo) {
      text = 'non in carica · ' + Math.round(battery.level * 100) + '%'; cls = 'warn';
    }
    if (pendingCount()) { text = pendingCount() + ' da inviare' + (outboxError() ? ' · ' + outboxError() : ''); cls = 'warn'; }
    if (st.clockWrong) { text = 'ora del telefono errata · collega il Wi-Fi'; cls = 'err'; }
    el.textContent = text || '·';
    el.className = 'status' + (cls ? ' ' + cls : '');
  }

  function ageLabel(min) {
    if (min === null || min === undefined) return '?';
    if (min < 60) return min + ' min fa';
    if (min < 48 * 60) return Math.round(min / 60) + ' h fa';
    return Math.round(min / 1440) + ' g fa';
  }

  // ---------- luminosità (solo se il browser kiosk espone un'API: Fully Kiosk) ----------
  var BRIGHTNESS = { notte: 1, sera: 25, impegno: 60, focus: 70, mattina: 80, transizione: 60 };
  var lastMode = '';
  function applyBrightness(mode) {
    if (mode === lastMode) return;
    lastMode = mode;
    try {
      if (window.fully && typeof window.fully.setScreenBrightness === 'function') {
        window.fully.setScreenBrightness(Math.round(BRIGHTNESS[mode] * 2.55));
      }
    } catch (e) { /* API kiosk assente */ }
  }

  // ---------- anti ritenzione: piccolo spostamento periodico ----------
  var shifts = [[0, 0], [3, 2], [-2, 3], [2, -3], [-3, -1], [1, 3], [-1, -2]];
  var shiftIdx = 0;
  function shift() {
    shiftIdx = (shiftIdx + 1) % shifts.length;
    var k = lastCtx && lastCtx.mode === 'notte' ? 6 : 1;
    var st = $('stage').style;
    st.setProperty('--shift-x', shifts[shiftIdx][0] * k + 'px');
    st.setProperty('--shift-y', shifts[shiftIdx][1] * k + 'px');
  }

  // ---------- schermo sempre acceso ----------
  var wakeLock = null;
  function keepAwake() {
    if (!('wakeLock' in navigator) || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (l) {
      wakeLock = l;
      l.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { /* non concesso: ci pensa il browser kiosk */ });
  }

  // ---------- impostazioni ----------
  function openSettings() {
    var form = $('settings-form');
    form.endpoint.value = cfg.endpoint || '';
    form.key.value = cfg.key || '';
    var info = [];
    info.push('Origine dati: ' + (demoMode() ? 'demo' : 'Apps Script'));
    if (snapshot && snapshot.generatedAt) info.push('Snapshot: ' + new Date(snapshot.generatedAt).toLocaleString('it-IT'));
    if (lastFetch.at) info.push('Ultimo tentativo: ' + lastFetch.at.toLocaleTimeString('it-IT') + (lastFetch.ok ? ' ok' : ' errore: ' + lastFetch.error));
    if (snapshot && snapshot.lifeos && snapshot.lifeos.updated) info.push('NOW.md aggiornato: ' + snapshot.lifeos.updated);
    $('settings-info').textContent = info.join('\n');
    $('settings').hidden = false;
  }
  function closeSettings() { $('settings').hidden = true; }

  $('status').addEventListener('click', openSettings);
  $('settings-close').addEventListener('click', closeSettings);
  $('settings-refresh').addEventListener('click', function () { fetchSnapshot(true).then(openSettings); });
  $('settings-demo').addEventListener('click', function () {
    cfg = { endpoint: '', key: '' }; save(KEYS.cfg, cfg); snapshot = null; closeSettings(); fetchSnapshot();
  });
  $('settings-form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    cfg = { endpoint: ev.target.endpoint.value.trim(), key: ev.target.key.value.trim() };
    save(KEYS.cfg, cfg);
    closeSettings();
    fetchSnapshot(true);
  });

  $('focus-start').addEventListener('click', function () {
    if (lastCtx && lastCtx.canStartFocus) startFocus(lastCtx.focusMinutes, lastCtx.headline, lastCtx.action.course || guessCourse(lastCtx.headline));
  });
  $('focus-stop').addEventListener('click', function () { stopFocus(false); });

  // ---------- autoriparazione dello zoom ----------
  // Se la WebView è rimasta ingrandita (zoom forzato per accessibilità, doppio tocco) e nessuno
  // tocca lo schermo da un minuto, si ricarica: il service worker la serve anche offline.
  var lastTouch = Date.now();
  document.addEventListener('pointerdown', function () { lastTouch = Date.now(); }, true);
  function healZoom() {
    var vv = window.visualViewport;
    if (!vv || vv.scale <= 1.05) return;
    if (Date.now() - lastTouch < 60000 || focusState().running || !$('settings').hidden) return;
    location.reload();
  }

  // ---------- cicli ----------
  function scheduleMinuteTick() {
    var d = now();
    setTimeout(function () { render(); healZoom(); scheduleMinuteTick(); }, (60 - d.getSeconds()) * 1000 - d.getMilliseconds() + 50);
  }
  setInterval(function () { var f = focusState(); if (f.running) { renderTimer(f); if (now().getTime() >= f.endsAt) render(); } }, 1000);
  setInterval(function () { fetchSnapshot(false); }, REFRESH_MS);
  setInterval(shift, 4 * 60 * 1000);

  // ricarica quotidiana alle 04:00 (memoria pulita, nuova versione) se non c'è un focus in corso
  setInterval(function () {
    var d = new Date();
    if (d.getHours() === 4 && d.getMinutes() === 0 && !focusState().running) location.reload();
  }, 60 * 1000);

  window.addEventListener('online', function () { fetchSnapshot(false); });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { keepAwake(); fetchSnapshot(false); render(); }
  });
  document.addEventListener('click', keepAwake, { once: true });

  // ---------- service worker: offline e aggiornamenti automatici ----------
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      setInterval(function () { reg.update().catch(function () {}); }, 60 * 60 * 1000);
    }).catch(function () { /* senza SW si perde solo l'avvio offline */ });
    var reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (reloading || focusState().running) return;
      reloading = true;
      location.reload();
    });
  }

  // ---------- compensazione dello zoom del testo di sistema ----------
  // Android applica alla WebView la "dimensione carattere" di sistema (sul P20 lite: 130%).
  // Il layout è in vh, quindi il testo ingrandito sborderebbe: si misura e si compensa.
  function compensateTextZoom() {
    var probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;font:100px/1 monospace;white-space:nowrap';
    probe.textContent = 'M';
    document.body.appendChild(probe);
    var zoom = probe.getBoundingClientRect().height / 100;
    document.body.removeChild(probe);
    if (zoom > 0.5 && zoom < 3 && Math.abs(zoom - 1) > 0.03) {
      document.documentElement.style.setProperty('--k', (1 / zoom).toFixed(4));
    }
  }
  compensateTextZoom();

  goTo(page);
  render();
  keepAwake();
  scheduleMinuteTick();
  fetchSnapshot(false);

  window.Station = { render: render, context: function () { return lastCtx; }, refresh: fetchSnapshot };
})();
