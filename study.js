/* Sessione di studio: N blocchi di focus con pause in sequenza, e schermata senza distrazioni.
   Usa l'API di app.js (window.Station). Stato solo su questo dispositivo. */
(function () {
  'use strict';
  var S = window.Station; if (!S) return;
  var KEY = 'station.session.v1', COUNTS = 45;   // da 45 minuti il blocco conta, come nei minimi del giorno
  var PLAN = { blocks: 3, focus: 50, pause: 10, tasks: ['', '', '', '', '', ''] };
  var $ = function (id) { return document.getElementById(id); };
  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  var st = load();
  st.plan = Object.assign({}, PLAN, st.plan || {});
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* in memoria */ } }
  function run() { if (st.run && st.run.day !== S.dayKey()) { st.run = null; save(); } return st.run; }
  function task(n) { return (st.plan.tasks[n] || '').trim(); }
  function title(n) { return task(n) || 'Un compito alla volta'; }

  function startBlock() { var r = run(); S.startTimer(st.plan.focus, title(r.done), '', 'focus'); S.goTo(0); draw(); }
  function start() { st.run = { day: S.dayKey(), total: st.plan.blocks, done: 0, last: 0 }; save(); startBlock(); }
  function end() { st.run = null; save(); draw(); }

  // agganci chiamati da app.js: true = ci pensa la sessione
  function focusEnded(minutes) { var r = run(); if (r) { r.last = minutes; if (minutes >= COUNTS) r.done += 1; save(); } }
  function afterFocus() {
    var r = run(); if (!r) return false;
    if (r.done >= r.total) {
      var n = r.total; end();
      S.alert('Hai finito', n + (n === 1 ? ' blocco completato.' : ' blocchi completati.') + ' Adesso stacca davvero.', [{ label: 'Chiudi', primary: true }]);
    } else if (r.last < COUNTS) {
      S.alert('Blocco interrotto', 'Sotto i ' + COUNTS + ' minuti non conta. Vuoi rifarlo?', [{ label: 'Chiudi la sessione', run: end }, { label: 'Rifai il blocco', primary: true, run: startBlock }]);
    } else { S.startTimer(st.plan.pause, 'Pausa', '', 'pausa'); draw(); }
    return true;
  }
  function afterPause() {
    var r = run(); if (!r) return false;
    S.alert('Blocco ' + (r.done + 1) + ' di ' + r.total, task(r.done), [{ label: 'Chiudi la sessione', run: end }, { label: 'Inizia', primary: true, run: startBlock }]);
    return true;
  }

  // ---------- schermata ----------
  var LEN = 2 * Math.PI * 46, box = document.createElement('div');
  box.className = 'study'; box.id = 'study'; box.hidden = true;
  box.innerHTML = '<div class="st-ring"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="46"/><circle class="fg" cx="50" cy="50" r="46"/></svg><div class="st-time"></div></div>' +
    '<div class="st-side"><div class="st-kind"></div><div class="st-task"></div><div class="st-dots"></div><div class="st-act"><button type="button" class="btn btn-quiet st-stop">Ferma</button><button type="button" class="btn btn-quiet st-sound">Suono: spento</button></div></div>';
  document.body.appendChild(box);
  var q = function (c) { return box.querySelector(c); }, ring = q('.fg'); ring.style.strokeDasharray = LEN;
  function put(c, t) { var e = q(c); if (e.textContent !== t) e.textContent = t; }
  function draw() {
    var f = S.timer(), r = run(), on = f.running && (f.kind === 'focus' || f.kind === 'prova' || f.kind === 'pausa');
    box.hidden = !on;
    var b = $('session-start'); if (b) { b.hidden = !!f.running; b.textContent = r ? 'Continua la sessione · ' + (r.done + 1) + ' di ' + r.total : 'Sessione · ' + st.plan.blocks + ' × ' + st.plan.focus + '′'; }
    if (!on) return;
    var left = Math.max(0, Math.round((f.endsAt - S.now().getTime()) / 1000)), tot = (f.endsAt - f.startedAt) / 1000, pause = f.kind === 'pausa';
    var m = Math.floor(left / 60), h = Math.floor(m / 60);
    box.className = 'study' + (pause ? ' pause' : '');
    put('.st-time', (h ? h + ':' + ('0' + m % 60).slice(-2) : m) + ':' + ('0' + left % 60).slice(-2));
    ring.style.strokeDashoffset = LEN * (1 - left / tot);
    put('.st-kind', pause ? 'Pausa' : r ? 'Blocco ' + (r.done + 1) + ' di ' + r.total : f.kind === 'prova' ? 'Prova a tempo' : 'Focus');
    put('.st-task', pause ? 'Alzati, bevi, niente telefono' : f.title || 'Focus');
    q('.st-sound').hidden = pause; put('.st-sound', window.StationTools && window.StationTools.playing() ? 'Suono: acceso' : 'Suono: spento');
    var d = ''; if (r) for (var i = 0; i < r.total; i++) d += '<i class="' + (i < r.done ? 'done' : i === r.done && !pause ? 'cur' : '') + '"></i>';
    if (q('.st-dots').innerHTML !== d) q('.st-dots').innerHTML = d;
  }
  // fermare richiede due tocchi: uno per sbaglio non interrompe il blocco.
  // (niente pressione lunga: sul telefono apre le impostazioni di kiFOSSk)
  var stop = q('.st-stop'), armed = null;
  function disarm() { clearTimeout(armed); armed = null; stop.classList.remove('hold'); stop.textContent = 'Ferma'; }
  stop.addEventListener('click', function () {
    if (!armed) { stop.classList.add('hold'); stop.textContent = 'Tocca ancora per fermare'; armed = setTimeout(disarm, 4000); return; }
    disarm();
    var pause = S.timer().kind === 'pausa';
    S.stopTimer(); draw();
    if (pause) afterPause(); else if ($('sheet').hidden) afterFocus();
  });
  q('.st-sound').addEventListener('click', function () { window.StationTools.toggleSound(); draw(); });
  box.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ---------- pannello in Strumenti ----------
  function panel(p, ui) {
    var pl = st.plan;
    p.appendChild(ui.head('Sessione', 'Blocchi e pause in sequenza: durante lo studio vedi solo il compito.'));
    var opt = ui.el('div', 'se-opt'); p.appendChild(opt);
    opt.appendChild(ui.chips([2, 3, 4].map(function (n) { return { label: n + ' blocchi', value: n }; }), pl.blocks, function (v) { pl.blocks = v; save(); draw(); ui.open('sessione'); }));
    opt.appendChild(ui.chips([25, 50].map(function (n) { return { label: n + '′ + ' + (n === 50 ? 10 : 5) + '′', value: n }; }), pl.focus, function (v) { pl.focus = v; pl.pause = v === 50 ? 10 : 5; save(); draw(); }));
    for (var i = 0; i < pl.blocks; i++) (function (i) {
      var row = ui.el('div', 'se-row'), inp = ui.el('input', 'tl-input'); inp.type = 'text'; inp.maxLength = 60; inp.placeholder = 'Che cosa fai'; inp.value = pl.tasks[i] || '';
      inp.addEventListener('input', function () { pl.tasks[i] = inp.value; save(); });
      row.appendChild(ui.el('span', '', 'Blocco ' + (i + 1))); row.appendChild(inp); p.appendChild(row);
    })(i);
    var a = ui.el('div', 'tl-actions'), r = run();
    a.appendChild(ui.button(r ? 'Ricomincia' : 'Inizia', true, start)); if (r) a.appendChild(ui.button('Chiudi la sessione', false, function () { end(); ui.open('sessione'); }));
    p.appendChild(a);
  }
  $('session-start').addEventListener('click', function () { if (run()) startBlock(); else start(); });
  document.addEventListener('station:timer', function () { setTimeout(draw, 0); });
  setInterval(draw, 1000);
  window.StationStudy = { focusEnded: focusEnded, afterFocus: afterFocus, afterPause: afterPause, active: function () { return !!run(); }, panel: panel };
  draw();
})();
