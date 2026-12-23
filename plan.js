/* Pannello "Piano": che cosa studiare oggi con le pagine, spunte condivise con il Mac, prossimo compito.
   Il piano arriva da LIFE OS (record study_plan scritto dal Mac); qui non c'è nessun contenuto personale. */
(function () {
  'use strict';
  var S = window.Station; if (!S) return;
  var KEY = 'station.plan.v1';
  function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  var st = load(); st.ticks = st.ticks || {};
  function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { /* in memoria */ } }

  // unisce quello che arriva da LIFE OS: per ogni argomento vale la spunta più recente
  function merge() {
    var caps = (S.snapshot() || {}).captures || [], before = JSON.stringify(st);
    caps.forEach(function (c) {
      var at = Date.parse(c.created); if (!at) return;
      if (c.type === 'study_plan' && !(st.planAt >= at)) {
        try { st.days = JSON.parse(c.plan); st.planAt = at; } catch (e) { return; }
        String(c.done || '').split(' ').forEach(function (k) { if (k && !st.ticks[k]) st.ticks[k] = { done: true, at: at }; });
      }
      var m = c.type === 'event' && /^topic-([EDP]\d{1,2})$/.exec(c.minimum || '');
      if (m && !(st.ticks[m[1]] && st.ticks[m[1]].at >= at)) st.ticks[m[1]] = { done: c.action === 'done', at: at };
    });
    if (JSON.stringify(st) === before) return false;
    save(); return true;
  }
  function done(code) { return !!(st.ticks[code] && st.ticks[code].done); }
  function toggle(code) {
    var d = S.now(), on = !done(code), day = S.dayKey();
    var rev = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds() + 1;   // cresce nella giornata: nessun doppione con il Mac
    st.ticks[code] = { done: on, at: Math.floor(d.getTime() / 1000) * 1000 }; save();
    S.enqueue({ type: 'minimum', id: 'topic-' + code, label: 'argomento ' + code, day: day, revision: rev, done: on },
      { type: 'event', source: 'station', day: day, minimum: 'topic-' + code, revision: String(rev), action: on ? 'done' : 'undo' });
  }

  // "E1 + E2: book 162–173" → "Libro 162–173"
  function text(t) {
    return t.replace(/^[EDP]\d{1,2}(\s*(\+|and|,|–)\s*[EDP]\d{1,2})*\s*:\s*/, '').replace(/^Free\.?$/, 'Libero').replace(/^Rest\.?$/, 'Riposo')
      .replace(/\bbook (?=\d)/gi, 'Libro ');
  }
  function when(l) { return /^Morning/.test(l) ? 'Mattina' : /^Afternoon/.test(l) ? 'Pomeriggio' : /^Evening/.test(l) ? 'Sera' : 'Oggi'; }
  function off(p) { return /^(Free|Rest)\.?$/.test(p.t); }

  function panel(p, ui) {
    merge();
    var today = S.dayKey(), days = st.days || [], i, now = null;
    for (i = 0; i < days.length; i++) if (days[i].d === today) now = days[i];
    p.appendChild(ui.head('Piano di oggi', st.days ? '' : 'Il piano arriva dal Mac: accendilo una volta con la rete attiva.'));
    if (st.days && !now) p.appendChild(ui.el('p', 'tl-line', 'Oggi non c\'è un blocco nel piano, oppure il Mac è spento da qualche giorno.'));
    (now ? now.p : []).forEach(function (b) {
      var box = ui.el('div', 'pl-part course-' + (b.c || '').split(' ')[0].toLowerCase());
      box.appendChild(ui.el('div', 'pl-when', when(b.l) + (off(b) ? '' : ' · ' + b.c)));
      box.appendChild(ui.el('div', 'pl-text', text(b.t)));
      b.k.forEach(function (k) {
        var on = done(k[0]), t = ui.el('button', 'pl-topic' + (on ? ' on' : ''));
        t.type = 'button'; t.setAttribute('aria-pressed', String(on));
        t.appendChild(ui.el('i', '', on ? '✓' : '')); t.appendChild(ui.el('span', '', k[1]));
        t.addEventListener('click', function () { toggle(k[0]); ui.open('piano'); });
        box.appendChild(t);
      });
      p.appendChild(box);
    });
    for (i = 0; i < days.length; i++) {
      var work = days[i].d > today && days[i].p.filter(function (b) { return !off(b); })[0];
      if (!work) continue;
      var d = new Date(days[i].d + 'T12:00:00');
      p.appendChild(ui.el('p', 'pl-next', 'Prossimo · ' + d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric' }) + ' · ' +
        (work.k.length ? work.k.map(function (k) { return k[1]; }).join(', ') + ' · ' : '') + text(work.t)));
      break;
    }
  }
  window.StationPlan = { panel: panel, merge: merge };
})();
