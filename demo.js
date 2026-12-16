/*
 * Snapshot dimostrativo, generato attorno alla data corrente.
 * Contenuti generici: non contiene dati personali reali.
 * Stesso formato prodotto dal backend Apps Script (vedi docs/SNAPSHOT.md).
 */
(function (root) {
  'use strict';

  function p(n) { return n < 10 ? '0' + n : String(n); }
  function iso(day, h, m) {
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m || 0).toISOString();
  }
  function ymd(d) { return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  function plus(day, n) { return new Date(day.getFullYear(), day.getMonth(), day.getDate() + n); }

  function weather(t) {
    var hourly = [], daily = [];
    for (var h = 0; h < 24; h++) {
      var at = new Date(t.getFullYear(), t.getMonth(), t.getDate(), h);
      hourly.push({ t: ymd(at) + 'T' + p(h) + ':00', temp: 8 + Math.round(5 * Math.sin((h - 8) / 24 * Math.PI * 2)), pop: h >= 17 && h <= 21 ? 65 : 10, code: h >= 17 && h <= 21 ? 61 : (h < 12 ? 1 : 3) });
    }
    var codes = [3, 61, 1, 0, 2, 80, 0];
    for (var i = 0; i < 7; i++) {
      var d = plus(t, i);
      daily.push({ date: ymd(d), code: codes[i], max: 13 + (i % 3), min: 5 + (i % 2), pop: codes[i] >= 61 ? 70 : 10, sunrise: ymd(d) + 'T07:18', sunset: ymd(d) + 'T16:34' });
    }
    return { place: 'Demo', current: { temp: 12, code: 1, day: true }, hourly: hourly, daily: daily };
  }

  function demoSnapshot(now) {
    now = now || new Date();
    var t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var tm = plus(t, 1);
    var ev = [
      { id: 'd1', title: 'Studio — Elettronica', start: iso(t, 9, 30), end: iso(t, 11, 30), note: 'Un task completo a tempo: specifica → ASM → tabella → mappe → circuito' },
      { id: 'd2', title: 'Lezione · Dinamica', start: iso(t, 11, 30), end: iso(t, 13, 30), note: '' },
      { id: 'd3', title: 'Cane — passeggiata', start: iso(t, 13, 45), end: iso(t, 14, 15), note: '' },
      { id: 'd4', title: 'Focus magistrale', start: iso(t, 15, 30), end: iso(t, 17, 30), note: 'Rifare da solo la catena della lezione 14' },
      { id: 'd5', title: 'Calcio', start: iso(t, 20, 0), end: iso(t, 21, 30), note: '' },
      { id: 'd6', title: 'Studio — Impianti', start: iso(tm, 9, 30), end: iso(tm, 11, 30), note: 'Un problema di bilancio a libro chiuso' },
      { id: 'd7', title: 'Casa — pulizie', start: iso(tm, 12, 0), end: iso(tm, 12, 45), note: '' },
      { id: 'd8', title: 'Lezione · Dinamica', start: iso(plus(t, 2), 15, 30), end: iso(plus(t, 2), 18, 30), note: '' },
      { id: 'd9', title: 'Studio — Elettronica', start: iso(plus(t, 3), 9, 30), end: iso(plus(t, 3), 12, 0), note: '' },
      { id: 'e1', title: 'Elettronica — Esame (appello)', start: ymd(plus(t, 26)), end: ymd(plus(t, 27)), allDay: true },
      { id: 'e2', title: 'Dinamica — Esame (appello)', start: ymd(plus(t, 42)), end: ymd(plus(t, 43)), allDay: true },
      { id: 'e3', title: 'Impianti — Esame (appello)', start: ymd(plus(t, 57)), end: ymd(plus(t, 58)), allDay: true }
    ];
    for (var i = 4; i < 7; i++) {
      ev.push({ id: 'w' + i, title: 'Studio — Dinamica', start: iso(plus(t, i), 9, 30), end: iso(plus(t, i), 11, 30), note: '' });
      ev.push({ id: 'x' + i, title: 'Cane — passeggiata', start: iso(plus(t, i), 17, 0), end: iso(plus(t, i), 18, 0), note: '' });
    }
    return {
      demo: true,
      version: 1,
      generatedAt: now.toISOString(),
      events: ev,
      tasks: [],
      lifeos: {
        updated: ymd(plus(t, -1)),
        active: [
          { n: 1, title: 'Magistrale', short: 'Magistrale', next: ['Esami: Elettronica → Dinamica → Impianti; progetto di Elettronica in corso'] },
          { n: 2, title: 'Salute + stabilità', short: 'Salute', next: ['Recupero sotto il carico di studio e sport'] }
        ],
        targets: [
          { course: 'Elettronica', text: 'un task completo a tempo ogni settimana. Entro l\'esame in 3 ore, da solo.' },
          { course: 'Dinamica', text: 'la catena della lezione 14 rifatta da solo; teoria spiegata ad alta voce in 2 minuti per argomento.' }
        ],
        upgrade: 'Learning System',
        waiting: []
      },
      weather: weather(t),
      errors: {}
    };
  }

  root.StationDemo = { snapshot: demoSnapshot };
})(typeof self !== 'undefined' ? self : this);
