/*
 * LIFE OS Station — pagina "Strumenti".
 * Timer libero, prova a tempo, cronometro, respiro guidato, suono di concentrazione,
 * promemoria rapidi, cattura in LIFE OS, "domani pronto" sul Calendar, PC (in arrivo).
 * Usa l'API esposta da app.js (window.Station). Stato solo locale, tranne cattura e domani pronto.
 */
(function () {
  'use strict';
  var S = window.Station;
  if (!S) return;
  var $ = function (id) { return document.getElementById(id); };
  var KEY = { tool: 'station.tool.v1', rem: 'station.reminders.v1', sound: 'station.sound.v2', timer: 'station.toolTimer.v1' };

  function load(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* in memoria */ } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function fmtMin(min) { var h = Math.floor(min / 60), m = min % 60; return h ? h + ':' + pad(m) + ':00' : m + ':00'; }

  function chips(items, selected, onPick) {
    var box = el('div', 'chips');
    items.forEach(function (it) {
      var b = el('button', 'chip' + (String(it.value) === String(selected) ? ' on' : ''), it.label);
      b.type = 'button';
      b.addEventListener('click', function () {
        var cs = box.children; for (var i = 0; i < cs.length; i++) cs[i].className = 'chip';
        b.className = 'chip on'; onPick(it.value);
      });
      box.appendChild(b);
    });
    return box;
  }
  function button(label, primary, onClick) {
    var b = el('button', 'btn' + (primary ? '' : ' btn-quiet'), label);
    b.type = 'button'; b.addEventListener('click', onClick); return b;
  }
  function head(title, line) {
    var f = document.createDocumentFragment();
    f.appendChild(el('div', 'tl-title', title));
    if (line) f.appendChild(el('p', 'tl-line', line));
    return f;
  }
  function runningNotice(panel) {
    var t = S.timer();
    if (!t.running) return false;
    panel.appendChild(el('p', 'tl-line', 'C\'è già un timer in corso: lo vedi nella pagina Adesso.'));
    var row = el('div', 'tl-actions');
    row.appendChild(button('Vai ad Adesso', true, function () { S.goTo(0); }));
    row.appendChild(button('Termina il timer', false, function () { S.stopTimer(); open(current); }));
    panel.appendChild(row);
    return true;
  }

  // ---------------- timer libero ----------------
  var tset = load(KEY.timer, { minutes: 25, kind: 'focus', label: '' });
  function panelTimer(p) {
    p.appendChild(head('Timer', 'Durata a scelta. Focus e prove finiscono nel registro, pausa e timer libero no.'));
    if (runningNotice(p)) return;
    var big = el('div', 'tl-big', fmtMin(tset.minutes));
    function set(m) { tset.minutes = Math.max(1, Math.min(240, m)); save(KEY.timer, tset); big.textContent = fmtMin(tset.minutes); }
    var row = el('div', 'tl-row');
    row.appendChild(big);
    var adj = el('div', 'tl-adj');
    [['−5', -5], ['−1', -1], ['+1', 1], ['+5', 5]].forEach(function (a) {
      adj.appendChild(button(a[0], false, function () { set(tset.minutes + a[1]); }));
    });
    row.appendChild(adj);
    p.appendChild(row);
    p.appendChild(chips([5, 10, 15, 25, 45, 50, 90].map(function (m) { return { label: m + '′', value: m }; }), tset.minutes, function (v) { set(v); }));
    var lab = el('input', 'tl-input'); lab.type = 'text'; lab.placeholder = 'Etichetta (facoltativa): es. pasta, lavatrice'; lab.value = tset.label || '';
    lab.hidden = tset.kind !== 'timer';
    lab.addEventListener('input', function () { tset.label = lab.value; save(KEY.timer, tset); });
    p.appendChild(chips([{ label: 'Focus', value: 'focus' }, { label: 'Pausa', value: 'pausa' }, { label: 'Timer libero', value: 'timer' }], tset.kind,
      function (v) { tset.kind = v; save(KEY.timer, tset); lab.hidden = v !== 'timer'; }));
    p.appendChild(lab);
    var act = el('div', 'tl-actions');
    act.appendChild(button('Avvia', true, function () {
      var ctx = S.context();
      var title = tset.kind === 'focus' ? (ctx && ctx.action && ctx.action.course ? ctx.action.course + ' · focus' : 'Focus')
        : tset.kind === 'pausa' ? 'Pausa' : (tset.label || 'Timer');
      S.startTimer(tset.minutes, title, ctx && ctx.action ? ctx.action.course : '', tset.kind);
      S.goTo(0);
    }));
    p.appendChild(act);
  }

  // ---------------- prova a tempo ----------------
  var pset = { course: '', minutes: 180 };
  function panelProva(p) {
    p.appendChild(head('Prova a tempo', 'Simula l\'esame: niente appunti né aiuti. Avvisi a metà, a 15 e a 5 minuti dalla fine; alla fine registri l\'esito.'));
    if (runningNotice(p)) return;
    var courses = S.examCourses();
    if (!pset.course) pset.course = courses[0];
    p.appendChild(el('div', 'label', 'Corso'));
    p.appendChild(chips(courses.map(function (c) { return { label: c, value: c }; }), pset.course, function (v) { pset.course = v; }));
    p.appendChild(el('div', 'label', 'Durata'));
    p.appendChild(chips([60, 90, 120, 180, 240].map(function (m) { return { label: m % 60 ? Math.floor(m / 60) + ' h ' + (m % 60) : m / 60 + ' h', value: m }; }), pset.minutes,
      function (v) { pset.minutes = v; }));
    var act = el('div', 'tl-actions');
    act.appendChild(button('Inizia la prova', true, function () {
      S.startTimer(pset.minutes, 'Prova a tempo · ' + pset.course, pset.course, 'prova');
      S.goTo(0);
    }));
    p.appendChild(act);
  }

  // ---------------- cronometro ----------------
  var crono = { start: 0, acc: 0, running: false, laps: [] };
  var cronoTick = null;
  function cronoMs() { return crono.acc + (crono.running ? Date.now() - crono.start : 0); }
  function fmtMs(ms) {
    var t = Math.floor(ms / 100), d = t % 10, s = Math.floor(t / 10) % 60, m = Math.floor(t / 600) % 60, h = Math.floor(t / 36000);
    return (h ? h + ':' + pad(m) : m) + ':' + pad(s) + '.' + d;
  }
  function panelCrono(p) {
    p.appendChild(head('Cronometro', 'Per misurare quanto ci metti davvero.'));
    var big = el('div', 'tl-big', fmtMs(cronoMs()));
    p.appendChild(big);
    var laps = el('ol', 'tl-laps');
    function drawLaps() {
      laps.innerHTML = crono.laps.slice(-4).map(function (l, i, a) {
        return '<li><span>Giro ' + (crono.laps.length - a.length + i + 1) + '</span><span>' + fmtMs(l) + '</span></li>';
      }).join('');
    }
    var act = el('div', 'tl-actions');
    var go = button(crono.running ? 'Pausa' : 'Avvia', true, function () {
      if (crono.running) { crono.acc = cronoMs(); crono.running = false; } else { crono.start = Date.now(); crono.running = true; }
      go.textContent = crono.running ? 'Pausa' : 'Avvia';
    });
    act.appendChild(go);
    act.appendChild(button('Giro', false, function () { if (crono.running) { crono.laps.push(cronoMs()); drawLaps(); } }));
    act.appendChild(button('Azzera', false, function () { crono = { start: 0, acc: 0, running: false, laps: [] }; go.textContent = 'Avvia'; big.textContent = fmtMs(0); drawLaps(); }));
    p.appendChild(act);
    p.appendChild(laps);
    drawLaps();
    clearInterval(cronoTick);
    cronoTick = setInterval(function () { if (current === 'crono') big.textContent = fmtMs(cronoMs()); else clearInterval(cronoTick); }, 100);
  }

  // ---------------- respiro guidato (respiro a scatola 4-4-4-4) ----------------
  var breathTimer = null;
  function breathe(minutes) {
    var box = $('breathe'), circle = $('br-circle'), word = $('br-word'), left = $('br-left');
    var phases = [['Inspira', 1], ['Trattieni', 1], ['Espira', 0], ['Trattieni', 0]];
    var end = Date.now() + minutes * 60000, i = 0;
    box.hidden = false;
    function step() {
      var rem = end - Date.now();
      if (rem <= 0) { stopBreath(); S.toast('Fatto. Si riparte con calma.'); return; }
      var ph = phases[i % 4]; i++;
      word.textContent = ph[0];
      circle.className = 'br-circle' + (ph[1] ? ' big' : '');
      left.textContent = Math.ceil(rem / 60000) + ' min';
      breathTimer = setTimeout(step, 4000);
    }
    step();
  }
  function stopBreath() { clearTimeout(breathTimer); $('breathe').hidden = true; }
  $('br-stop').addEventListener('click', stopBreath);
  function panelRespiro(p) {
    p.appendChild(head('Respiro', 'Respiro a scatola: 4 secondi inspira, 4 trattieni, 4 espira, 4 trattieni. Utile prima di un blocco difficile o dopo una distrazione.'));
    var mins = 2;
    p.appendChild(chips([1, 2, 3, 5].map(function (m) { return { label: m + ' min', value: m }; }), mins, function (v) { mins = v; }));
    var act = el('div', 'tl-actions');
    act.appendChild(button('Inizia', true, function () { breathe(mins); }));
    p.appendChild(act);
  }

  // ---------------- suono di concentrazione (generato, nessun download) ----------------
  var sound = load(KEY.sound, { type: 'brown', volume: 0.25, auto: false });
  var audio = { ctx: null, src: null, gain: null, playing: '' , byTimer: false };
  function noiseBuffer(ctx, type) {
    var len = ctx.sampleRate * 6, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    var last = 0, b0 = 0, b1 = 0, b2 = 0;
    for (var i = 0; i < len; i++) {
      var w = Math.random() * 2 - 1;
      if (type === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else { b0 = 0.997 * b0 + 0.029591 * w; b1 = 0.985 * b1 + 0.032534 * w; b2 = 0.95 * b2 + 0.048056 * w; d[i] = (b0 + b1 + b2 + w * 0.1) * 0.35; }
    }
    return buf;
  }
  function playSound(type) {
    stopSound();
    try {
      audio.ctx = audio.ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.ctx.state === 'suspended') audio.ctx.resume();
      var src = audio.ctx.createBufferSource();
      src.buffer = noiseBuffer(audio.ctx, type); src.loop = true;
      var gain = audio.ctx.createGain(); gain.gain.value = 0;
      var node = src;
      if (type === 'rain') {   // pioggia: rumore rosa filtrato, con un respiro lento di intensità
        var hp = audio.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
        var lp = audio.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
        src.connect(hp); hp.connect(lp); node = lp;
      }
      node.connect(gain); gain.connect(audio.ctx.destination);
      src.start();
      gain.gain.linearRampToValueAtTime(sound.volume * 0.6, audio.ctx.currentTime + 2);
      audio.src = src; audio.gain = gain; audio.playing = type;
    } catch (e) { S.toast('Audio non disponibile su questo dispositivo.'); }
  }
  function stopSound() {
    if (audio.src) { try { audio.src.stop(); } catch (e) { /* già fermo */ } }
    audio.src = null; audio.gain = null; audio.playing = ''; audio.byTimer = false;
  }
  document.addEventListener('station:timer', function (ev) {
    var k = ev.detail && ev.detail.kind;
    if (!sound.auto || (k !== 'focus' && k !== 'prova')) return;
    if (ev.detail.state === 'start' && !audio.playing) { playSound(sound.type); audio.byTimer = true; }
    if (ev.detail.state === 'stop' && audio.byTimer) stopSound();
  });
  // dalla schermata di studio: accende o spegne, e ricorda la scelta per i blocchi seguenti
  function toggleSound() {
    if (audio.playing) { sound.auto = false; stopSound(); } else { sound.auto = true; playSound(sound.type); audio.byTimer = true; }
    save(KEY.sound, sound); return !!audio.playing;
  }
  function panelSuono(p) {
    p.appendChild(head('Suono', 'Rumore di fondo generato dal telefono: copre i rumori e aiuta a restare sul compito.'));
    p.appendChild(chips([{ label: 'Spento', value: '' }, { label: 'Rumore marrone', value: 'brown' }, { label: 'Pioggia', value: 'rain' }], audio.playing,
      function (v) { if (v) { sound.type = v; save(KEY.sound, sound); playSound(v); } else stopSound(); }));
    p.appendChild(el('div', 'label', 'Volume'));
    p.appendChild(chips([{ label: 'Basso', value: 0.25 }, { label: 'Medio', value: 0.5 }, { label: 'Alto', value: 0.9 }], sound.volume, function (v) {
      sound.volume = v; save(KEY.sound, sound);
      if (audio.gain) audio.gain.gain.linearRampToValueAtTime(v * 0.6, audio.ctx.currentTime + 0.5);
    }));
    p.appendChild(el('div', 'label', 'Con focus e prove a tempo'));
    p.appendChild(chips([{ label: 'Parte da solo', value: true }, { label: 'Solo a mano', value: false }], sound.auto, function (v) { sound.auto = v; save(KEY.sound, sound); }));
  }

  // ---------------- promemoria rapidi (solo locali, nessun registro) ----------------
  var reminders = load(KEY.rem, []);
  function saveRem() { save(KEY.rem, reminders); badge(); }
  function badge() {
    var b = $('reminder-badge');
    b.hidden = !reminders.length;
    if (reminders.length) {
      var next = reminders.slice().sort(function (a, c) { return a.at - c.at; })[0];
      var m = Math.max(0, Math.ceil((next.at - S.now().getTime()) / 60000));
      b.textContent = (reminders.length > 1 ? reminders.length + ' promemoria · ' : '') + 'tra ' + m + '′';
    }
  }
  function addReminder(label, minutes) {
    reminders.push({ id: Date.now() + Math.random(), label: label || 'Promemoria', at: S.now().getTime() + minutes * 60000 });
    saveRem(); S.toast('Te lo ricordo tra ' + minutes + ' min.');
  }
  setInterval(function () {
    var t = S.now().getTime();
    var due = reminders.filter(function (r) { return r.at <= t; });
    if (due.length) {
      reminders = reminders.filter(function (r) { return r.at > t; });
      saveRem();
      due.forEach(function (r) {
        S.signal();
        S.alert(r.label, 'Promemoria delle ' + pad(new Date(r.at).getHours()) + ':' + pad(new Date(r.at).getMinutes()), [
          { label: 'Ancora 5 min', run: function () { addReminder(r.label, 5); } },
          { label: 'Fatto', primary: true }
        ]);
      });
    }
    badge();
    if (current === 'promemoria' && $('rem-list')) drawRem();
  }, 1000);
  function drawRem() {
    var ul = $('rem-list'); if (!ul) return;
    var t = S.now().getTime();
    var html = reminders.slice().sort(function (a, c) { return a.at - c.at; }).map(function (r) {
      return '<li><span>' + esc(r.label) + '</span><span class="tl-dim">tra ' + Math.max(0, Math.ceil((r.at - t) / 60000)) + '′</span>' +
        '<button type="button" class="chip" data-id="' + r.id + '">Annulla</button></li>';
    }).join('');
    if (ul.innerHTML !== html) ul.innerHTML = html;
  }
  function panelPromemoria(p) {
    p.appendChild(head('Promemoria', 'Un avviso a tutto schermo tra qualche minuto: forno, lavatrice, cane, chiamata. Resta solo qui.'));
    var inp = el('input', 'tl-input'); inp.type = 'text'; inp.placeholder = 'Cosa ti ricordo?';
    p.appendChild(inp);
    p.appendChild(chips([5, 10, 20, 30, 60].map(function (m) { return { label: m === 60 ? '1 h' : m + '′', value: m }; }), null, function (v) {
      addReminder(inp.value.trim(), v); inp.value = ''; drawRem();
    }));
    var ul = el('ol', 'tl-laps'); ul.id = 'rem-list'; p.appendChild(ul);
    ul.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('button[data-id]') : null; if (!b) return;
      reminders = reminders.filter(function (r) { return String(r.id) !== b.getAttribute('data-id'); }); saveRem(); drawRem();
    });
    drawRem();
  }

  // ---------------- cattura rapida in LIFE OS ----------------
  function panelCattura(p) {
    p.appendChild(head('Cattura', 'Un\'idea arriva mentre studi: scrivila qui e torna al compito. Finisce in LIFE OS, tra le note da smistare.'));
    var ta = el('textarea', 'tl-text'); ta.placeholder = 'Scrivi o detta…'; ta.rows = 3;
    p.appendChild(ta);
    var kind = 'idea';
    p.appendChild(chips([{ label: 'Idea', value: 'idea' }, { label: 'Fatto', value: 'fact' }, { label: 'Personale', value: 'personal' }, { label: 'Altro', value: 'other' }], kind,
      function (v) { kind = v; }));
    var act = el('div', 'tl-actions');
    act.appendChild(button('Salva in LIFE OS', true, function () {
      var text = ta.value.trim(); if (!text) return;
      S.enqueue({ type: 'note', day: S.dayKey(), kind: kind, text: text }, { type: 'note', source: 'station', day: S.dayKey() });
      ta.value = ''; ta.blur();
      S.toast(S.demo() ? 'Modalità demo: la nota non viene inviata.' : 'Salvata: la trovi in LIFE OS tra le note da smistare.');
    }));
    p.appendChild(act);
  }

  // ---------------- domani pronto: il compito del primo blocco di domani ----------------
  function tomorrowFirst() {
    var snap = S.snapshot(); if (!snap || !snap.events) return null;
    var n = S.now(), t = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1), t2 = new Date(t.getTime() + 86400000);
    return snap.events.filter(function (e) {
      if (e.allDay) return false;
      var d = new Date(e.start); return d >= t && d < t2;
    }).sort(function (a, b) { return new Date(a.start) - new Date(b.start); })[0] || null;
  }
  function panelDomani(p) {
    p.appendChild(head('Domani pronto', 'Scrivi il compito preciso del primo blocco di domani: finisce nella descrizione dell\'evento e domattina lo trovi già pronto.'));
    var ev = tomorrowFirst();
    if (!ev) { p.appendChild(el('p', 'tl-line', 'Domani non ci sono blocchi in calendario: prima pianificane uno nel Calendar.')); return; }
    var d = new Date(ev.start);
    p.appendChild(el('div', 'tl-event', 'Domani alle ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ' · ' + ev.title));
    var ta = el('textarea', 'tl-text'); ta.rows = 2; ta.value = ev.note || ''; ta.placeholder = 'Es. Rifare la catena della lezione 14 a libro chiuso';
    p.appendChild(ta);
    var act = el('div', 'tl-actions');
    act.appendChild(button('Salva nel Calendar', true, function () {
      var text = ta.value.trim(); if (!text) return;
      ev.note = text;   // subito visibile: "domani pronto" si spunta
      S.enqueue({ type: 'eventNote', day: S.dayKey(), eventId: ev.id, start: ev.start, text: text }, { type: 'event_note', source: 'station', day: S.dayKey() });
      ta.blur(); S.render();
      S.toast(S.demo() ? 'Modalità demo: il Calendar non viene modificato.' : 'Compito salvato nel Calendar.');
    }));
    p.appendChild(act);
  }


  // ---------------- Chiedi: IA open source sul telefono (wllama + Qwen 2.5 0.5B) o in cloud (backend) ----------------
  var AI = {
    lib: 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/index.js',
    wasm: 'https://cdn.jsdelivr.net/npm/@wllama/wllama@4.1.0/esm/wasm/wllama.wasm',
    model: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_0.gguf',
    sizeMB: 429
  };
  var ai = { engine: load('station.ai.engine', 'locale'), task: 'riformula', w: null, state: 'idle', progress: 0, busy: false, idle: null, last: null };
  var SYSTEM = 'Sei l\'assistente della LIFE OS Station di Francesco, studente della magistrale in Smart Industry Engineering. ' +
    'Rispondi in italiano, in modo breve e concreto, senza preamboli. Se non sei sicuro di un fatto, dillo.';
  var TASKS = {
    riformula: { label: 'Riformula', hint: 'Una nota confusa da rendere chiara', prompt: function (t) { return 'Riscrivi questa nota in modo chiaro e breve (al massimo 2 frasi), mantenendo il significato:\n\n' + t; } },
    compito: { label: 'Idea → compito', hint: 'Un\'idea da trasformare in un compito per il Calendar', prompt: function (t) { return 'Trasforma questa idea in UN compito concreto: inizia con un verbo, indica cosa produrre e una durata realistica tra 25 e 90 minuti. Una sola riga.\n\nIdea: ' + t; } },
    domande: { label: '3 domande', hint: 'Argomento, es. macchine a stati di Moore e Mealy', course: true, prompt: function (t, c) { return 'Scrivi 3 domande di ripasso a libro chiuso su questo argomento del corso ' + c + ': una di richiamo, una di applicazione, una sugli errori tipici. Solo le domande, numerate.\n\nArgomento: ' + t; } },
    riassunto: { label: 'Riassunto di oggi', hint: '', auto: true, prompt: function () { return dayDigest() + '\n\nScrivi un riassunto della giornata in 3 righe: cosa è andato, cosa manca, una sola cosa da preparare per domani. Tono asciutto e incoraggiante, senza giudizi.'; } },
    libera: { label: 'Libera', hint: 'Una domanda breve', prompt: function (t) { return t; } }
  };
  var aiCourse = '';

  function dayDigest() {
    var c = S.context(); if (!c) return 'Nessun dato sulla giornata.';
    var done = c.agenda.today.filter(function (i) { return i.past; }).map(function (i) { return i.title; });
    var m = c.minima, miss = m ? m.items.filter(function (i) { return !i.done; }).map(function (i) { return i.label; }) : [];
    return 'Dati di oggi (' + c.dateLabel + '):\n- blocchi conclusi: ' + (done.join('; ') || 'nessuno') +
      '\n- minimi: ' + (m ? m.done + ' di ' + m.total + (miss.length ? ' (mancano: ' + miss.join(', ') + ')' : ' (giornata vinta)') : 'n.d.') +
      '\n- focus registrato: ' + (m ? m.focusMinToday : 0) + ' minuti' +
      '\n- primo impegno di domani: ' + (c.agenda.tomorrow[0] ? c.agenda.tomorrow[0].time + ' ' + c.agenda.tomorrow[0].title : 'nessuno');
  }

  function loadLocal(onState) {
    if (ai.w || ai.state === 'loading') return Promise.resolve();
    ai.state = 'loading'; ai.progress = 0; onState();
    return import(AI.lib).then(function (mod) {
      ai.w = new mod.Wllama({ default: AI.wasm });
      return ai.w.loadModelFromUrl(AI.model, {
        n_ctx: 2048, n_threads: 1,
        progressCallback: function (p) { ai.progress = p.total ? Math.round(p.loaded / p.total * 100) : 0; onState(); }
      });
    }).then(function () { ai.state = 'ready'; onState(); })
      .catch(function (e) { ai.w = null; ai.state = 'error'; ai.error = String(e && e.message || e); onState(); });
  }
  // libera la memoria dopo 5 minuti senza domande (il modello resta salvato sul telefono)
  function touchIdle() {
    clearTimeout(ai.idle);
    ai.idle = setTimeout(function () { if (ai.w && !ai.busy) { try { ai.w.exit(); } catch (e) { /* già chiuso */ } ai.w = null; ai.state = 'idle'; } }, 300000);
  }

  function ask(prompt, done) {
    var msgs = [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }];
    var t0 = Date.now();
    ai.busy = true;
    if (ai.engine === 'cloud') {
      S.post({ type: 'ai', messages: msgs, max_tokens: 400 }).then(function (r) {
        ai.busy = false;
        done(r.error ? { error: r.error } : { text: r.text, ms: r.ms || Date.now() - t0, tokens: r.tokens, where: 'cloud · ' + r.model });
      }).catch(function (e) { ai.busy = false; done({ error: String(e && e.message || e) }); });
      return;
    }
    loadLocal(function () {}).then(function () {
      if (!ai.w) throw new Error(ai.error || 'modello non caricato');
      var t1 = Date.now();
      return ai.w.createChatCompletion({ messages: msgs, max_tokens: 160, temperature: 0.3, top_k: 40, top_p: 0.9 }).then(function (r) {
        var text = r.choices && r.choices[0] ? r.choices[0].message.content : '';
        var tok = r.usage && r.usage.completion_tokens ? r.usage.completion_tokens : Math.round(text.length / 3.6);
        ai.busy = false; touchIdle();
        done({ text: text, ms: Date.now() - t1, loadMs: t1 - t0, tokens: tok, where: 'sul telefono · Qwen 2.5 0.5B' });
      });
    }).catch(function (e) { ai.busy = false; done({ error: String(e && e.message || e) }); });
  }

  function panelChiedi(p) {
    p.appendChild(head('Chiedi', 'IA open source. Sul telefono: offline e privata, ma lenta e limitata. Cloud: veloce e più capace, i testi passano dal fornitore.'));
    p.appendChild(chips([{ label: 'Sul telefono', value: 'locale' }, { label: 'Cloud', value: 'cloud' }], ai.engine, function (v) { ai.engine = v; save('station.ai.engine', v); open('chiedi'); }));
    var status = el('p', 'tl-line');
    function drawStatus() {
      if (ai.engine === 'cloud') { status.textContent = 'Modello grande in cloud tramite il backend (serve la chiave Groq).'; return; }
      status.textContent = ai.state === 'loading' ? 'Preparo il modello… ' + ai.progress + '% (' + AI.sizeMB + ' MB la prima volta, poi resta sul telefono)'
        : ai.state === 'ready' ? 'Modello pronto sul telefono.'
        : ai.state === 'error' ? 'Errore: ' + ai.error
        : 'Modello sul telefono: ' + AI.sizeMB + ' MB, si scarica alla prima domanda e poi resta salvato.';
    }
    drawStatus(); p.appendChild(status);
    var taskBox = chips(Object.keys(TASKS).map(function (k) { return { label: TASKS[k].label, value: k }; }), ai.task, function (v) { ai.task = v; open('chiedi'); });
    p.appendChild(taskBox);
    var t = TASKS[ai.task];
    var ta = null;
    if (t.course) {
      var cs = S.examCourses(); if (!aiCourse) aiCourse = cs[0];
      p.appendChild(chips(cs.map(function (c) { return { label: c, value: c }; }), aiCourse, function (v) { aiCourse = v; }));
    }
    if (!t.auto) { ta = el('textarea', 'tl-text'); ta.rows = 2; ta.placeholder = t.hint; p.appendChild(ta); }
    var out = el('div', 'tl-out'); var stats = el('p', 'tl-dim tl-stats');
    var act = el('div', 'tl-actions');
    var go = button('Chiedi', true, function () {
      var text = ta ? ta.value.trim() : '';
      if (!t.auto && !text) return;
      if (ai.busy) return;
      go.disabled = true; out.textContent = ''; stats.textContent = ai.engine === 'locale' ? 'Sto pensando sul telefono…' : 'Chiedo al cloud…';
      var tick = setInterval(drawStatus, 500);
      ask(t.prompt(text, aiCourse), function (r) {
        clearInterval(tick); drawStatus(); go.disabled = false;
        if (r.error) { out.textContent = ''; stats.textContent = 'Errore: ' + r.error; return; }
        out.textContent = r.text.trim();
        setTimeout(function () { try { stats.scrollIntoView({ behavior: 'smooth', block: 'end' }); } catch (e) { /* vecchio browser */ } }, 50);
        var s = r.ms / 1000;
        stats.textContent = r.where + ' · ' + s.toFixed(1) + ' s' + (r.tokens ? ' · ' + r.tokens + ' token · ' + (r.tokens / Math.max(s, 0.1)).toFixed(1) + ' token/s' : '') +
          (r.loadMs > 1500 ? ' · caricamento ' + (r.loadMs / 1000).toFixed(0) + ' s' : '');
        ai.last = { task: ai.task, text: out.textContent };
      });
    });
    act.appendChild(go);
    if (ai.task === 'riformula' || ai.task === 'compito') {
      act.appendChild(button('Salva in LIFE OS', false, function () {
        if (!out.textContent) return;
        S.enqueue({ type: 'note', day: S.dayKey(), kind: 'idea', text: out.textContent }, { type: 'note', source: 'station', day: S.dayKey() });
        S.toast(S.demo() ? 'Modalità demo: la nota non viene inviata.' : 'Salvata in LIFE OS tra le note da smistare.');
      }));
    }
    p.appendChild(act); p.appendChild(out); p.appendChild(stats);
  }

  // ---------------- PC ----------------
  function panelPC(p) {
    p.appendChild(head('PC', 'In arrivo: aprire dalla station gli spazi di lavoro del Command Center (cartelle, VS Code, Claude) quando il PC è acceso.'));
    p.appendChild(el('p', 'tl-line', 'Il Command Center ascolta solo dal PC stesso, per sicurezza: serve un piccolo ponte con autenticazione sulla rete di casa. È il prossimo passo da progettare.'));
  }

  // ---------------- navigazione tra gli strumenti ----------------
  var panels = { piano: function (p) { window.StationPlan.panel(p, { head: head, el: el, open: open }); }, sessione: function (p) { window.StationStudy.panel(p, { head: head, chips: chips, button: button, el: el, open: open }); }, timer: panelTimer, prova: panelProva, crono: panelCrono, respiro: panelRespiro, suono: panelSuono,
    promemoria: panelPromemoria, cattura: panelCattura, domani: panelDomani, pc: panelPC, chiedi: panelChiedi };
  var current = new URLSearchParams(location.search).get('tool') || load(KEY.tool, 'piano');   // ?tool= per test e screenshot
  if (!panels[current]) current = 'timer';
  function open(tool) {
    current = tool; save(KEY.tool, tool);
    var bs = $('tool-list').querySelectorAll('button[data-tool]');
    for (var i = 0; i < bs.length; i++) bs[i].className = bs[i].getAttribute('data-tool') === tool ? 'on' : '';
    var p = $('tool-panel'); p.innerHTML = '';
    panels[tool](p);
  }
  $('tool-list').addEventListener('click', function (ev) {
    var b = ev.target.closest ? ev.target.closest('button[data-tool]') : null;
    if (b) open(b.getAttribute('data-tool'));
  });
  // quando un timer parte o finisce, il pannello si aggiorna
  document.addEventListener('station:timer', function () { if (current === 'timer' || current === 'prova') setTimeout(function () { open(current); }, 50); });

  open(current);
  // dati nuovi (spunte o piano dal Mac): ridisegna il pannello Piano
  document.addEventListener('station:data', function () { if (window.StationPlan.merge() && current === 'piano') open(current); });
  badge();
  window.StationTools = { toggleSound: toggleSound, playing: function () { return !!audio.playing; }, breathe: breathe, open: open, busy: function () { return ai.busy || ai.state === 'loading' || crono.running; } };
})();
