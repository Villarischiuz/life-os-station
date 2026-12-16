/*
 * Snapshot dimostrativo, generato attorno alla data corrente.
 * Contenuti generici: non contiene dati personali reali.
 * Stesso formato prodotto dal backend Apps Script (vedi docs/SNAPSHOT.md).
 */
(function (root) {
  'use strict';

  function iso(day, h, m) {
    var d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m || 0);
    return d.toISOString();
  }
  function ymd(d) {
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function plus(day, n) { return new Date(day.getFullYear(), day.getMonth(), day.getDate() + n); }

  function demoSnapshot(now) {
    now = now || new Date();
    var t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var tm = plus(t, 1);
    return {
      demo: true,
      version: 1,
      generatedAt: now.toISOString(),
      events: [
        { id: 'd1', title: 'Lezione · Elettronica', start: iso(t, 9, 30), end: iso(t, 11, 30) },
        { id: 'd2', title: 'Lezione · Dinamica', start: iso(t, 11, 30), end: iso(t, 13, 30) },
        { id: 'd3', title: 'Focus magistrale', start: iso(t, 15, 30), end: iso(t, 17, 30) },
        { id: 'd4', title: 'Calcio', start: iso(t, 20, 0), end: iso(t, 21, 30) },
        { id: 'd5', title: 'Lezione · Impianti', start: iso(tm, 9, 30), end: iso(tm, 11, 30) },
        { id: 'd6', title: 'Esame Elettronica', start: iso(plus(t, 12), 9, 0), end: iso(plus(t, 12), 13, 0) }
      ],
      tasks: [
        { id: 'k1', title: 'Rivedere il rilevatore di sequenza 1100', due: ymd(t), status: 'needsAction', list: 'Università', listIndex: 0, position: '001' },
        { id: 'k2', title: 'Pagare la rata PagoPA', due: ymd(tm), status: 'needsAction', list: 'Personale', listIndex: 1, position: '001' },
        { id: 'k3', title: 'Ripasso misto Dinamica', status: 'needsAction', list: 'Università', listIndex: 0, position: '002' },
        { id: 'k4', title: 'Esercizi capitolo 4', due: ymd(t), status: 'completed', completed: iso(t, 8, 40), list: 'Università', listIndex: 0, position: '000' }
      ],
      lifeos: {
        updated: ymd(plus(t, -3)),
        active: [
          { n: 1, title: 'Magistrale', next: ['Preparare l\'esame di Elettronica con prove a libro chiuso'] },
          { n: 2, title: 'Salute + stabilità', next: [] }
        ],
        upgrade: 'Learning System',
        waiting: []
      },
      errors: {}
    };
  }

  root.StationDemo = { snapshot: demoSnapshot };
})(typeof self !== 'undefined' ? self : this);
