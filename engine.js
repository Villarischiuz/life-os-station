/*
 * LIFE OS Station — motore di contesto.
 *
 * Funzioni pure: dato uno snapshot (calendario, attività, LIFE OS), l'ora corrente
 * e lo stato locale del timer, decide modalità, prossima azione e messaggi.
 * Nessuna AI: solo regole deterministiche, leggibili e testabili.
 *
 * Volutamente ES2017 (niente optional chaining) per le WebView più vecchie.
 * Funziona sia nel browser (window.StationEngine) sia in Node (module.exports).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StationEngine = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Soglie predefinite. Quelle marcate LIFE OS riprendono decisioni già registrate
  // in life-os (STUDY_PLAN §8, 23/11/2026): qui sono solo impostazioni di visualizzazione.
  var DEFAULTS = {
    nightStart: '23:30',
    nightEnd: '06:30',
    morningEnd: '10:00',
    workCutoff: '18:30',     // LIFE OS: mai lavoro concentrato dopo le 18:30
    focusCapMin: 240,        // LIFE OS: tetto ~4 h/giorno di lavoro concentrato
    minFocusMin: 25,
    longFocusMin: 50,
    prepEvening: '21:00',
    railStart: '07:00',
    railEnd: '23:00',
    examPattern: '\\b(esame|appello|exam)\\b',
    examUrgentDays: 14,
    examHorizonDays: 90,
    overloadEventMin: 360,   // più di 6 h di impegni prima dello stop
    overloadTasks: 5,        // più di 5 attività aperte oggi
    staleSnapshotMin: 30,
    staleLifeOsDays: 21
  };

  var DAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  var MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio',
    'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

  // ---------- utilità di tempo ----------

  function hm(str) {
    var p = String(str).split(':');
    return Number(p[0]) * 60 + Number(p[1] || 0);
  }
  function minuteOfDay(d) { return d.getHours() * 60 + d.getMinutes(); }
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function atMinute(day, min) {
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(min / 60), min % 60);
  }
  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }
  function diffMin(a, b) { return Math.round((b.getTime() - a.getTime()) / 60000); }
  function dayDiff(from, to) { return Math.round((startOfDay(to) - startOfDay(from)) / 86400000); }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function fmtTime(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtDate(d) { return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()]; }
  function fmtShortDate(d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1); }

  function fmtDur(min) {
    min = Math.max(0, Math.round(min));
    if (min < 60) return min + ' min';
    var h = Math.floor(min / 60), m = min % 60;
    return m ? h + ' h ' + pad(m) : h + ' h';
  }

  function inDays(n) {
    if (n === 0) return 'oggi';
    if (n === 1) return 'domani';
    return 'tra ' + n + ' giorni';
  }

  // 'YYYY-MM-DD' → mezzanotte locale; ISO con orario → Date.
  function parseWhen(v) {
    if (!v) return null;
    if (v instanceof Date) return v;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    var d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  // ---------- normalizzazione ----------

  function normEvents(list) {
    return (list || []).map(function (e) {
      return {
        id: e.id,
        title: String(e.title || '(senza titolo)').trim(),
        start: parseWhen(e.start),
        end: parseWhen(e.end),
        allDay: !!e.allDay,
        calendar: e.calendar || ''
      };
    }).filter(function (e) { return e.start && e.end; })
      .sort(function (a, b) { return a.start - b.start; });
  }

  function normTasks(list) {
    return (list || []).map(function (t, i) {
      return {
        id: t.id,
        title: String(t.title || '').trim(),
        due: parseWhen(t.due),
        done: t.status === 'completed',
        completed: parseWhen(t.completed),
        list: t.list || '',
        listIndex: typeof t.listIndex === 'number' ? t.listIndex : 0,
        position: t.position || pad(i),
        parent: t.parent || null
      };
    }).filter(function (t) { return t.title; });
  }

  function byListThenPosition(a, b) {
    if (a.listIndex !== b.listIndex) return a.listIndex - b.listIndex;
    return a.position < b.position ? -1 : a.position > b.position ? 1 : 0;
  }

  // ---------- regole ----------

  function classifyTasks(tasks, now) {
    var today = startOfDay(now);
    var out = { overdue: [], dueToday: [], dueTomorrow: [], undated: [], doneToday: [] };
    tasks.forEach(function (t) {
      if (t.done) {
        if (t.completed && sameDay(t.completed, now)) out.doneToday.push(t);
        return;
      }
      if (t.parent) return; // le sotto-attività non competono per "adesso"
      if (!t.due) out.undated.push(t);
      else if (t.due < today) out.overdue.push(t);
      else if (sameDay(t.due, today)) out.dueToday.push(t);
      else if (sameDay(t.due, addDays(today, 1))) out.dueTomorrow.push(t);
    });
    out.overdue.sort(function (a, b) { return a.due - b.due || byListThenPosition(a, b); });
    out.dueToday.sort(byListThenPosition);
    out.dueTomorrow.sort(byListThenPosition);
    out.undated.sort(byListThenPosition);
    return out;
  }

  function findExams(events, now, cfg) {
    var re = new RegExp(cfg.examPattern, 'i');
    var seen = {};
    return events.filter(function (e) {
      var d = dayDiff(now, e.start);
      return re.test(e.title) && d >= 0 && d <= cfg.examHorizonDays;
    }).map(function (e) {
      return { title: e.title, course: courseName(e.title, re), date: e.start, days: dayDiff(now, e.start) };
    }).filter(function (x) {
      if (seen[x.course]) return false;
      seen[x.course] = true;
      return true;
    });
  }

  function courseName(title, re) {
    var c = title.replace(re, '').replace(/^[\s·:—–-]+|[\s·:—–-]+$/g, '').trim();
    return c || title;
  }

  function shorten(text, max) {
    var t = String(text).replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    var cut = t.slice(0, max);
    var sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:.]$/, '') + '…';
  }

  // Prossima azione consigliata. L'ordine è deliberato e documentato in docs/REGOLE.md.
  function pickAction(tk, exams, lifeos, now, cfg) {
    var urgentExam = exams.filter(function (x) { return x.days <= cfg.examUrgentDays; })[0];
    var veryUrgent = urgentExam && urgentExam.days <= 3;

    if (veryUrgent) return examAction(urgentExam);
    if (tk.overdue.length) {
      var o = tk.overdue[0];
      return { kind: 'task', title: o.title, reason: 'Scaduta il ' + fmtShortDate(o.due) + (o.list ? ' · ' + o.list : '') };
    }
    if (tk.dueToday.length) {
      var t = tk.dueToday[0];
      return { kind: 'task', title: t.title, reason: 'In scadenza oggi' + (t.list ? ' · ' + t.list : '') };
    }
    if (urgentExam) return examAction(urgentExam);
    if (tk.undated.length) {
      var u = tk.undated[0];
      return { kind: 'task', title: u.title, reason: 'Prima in lista' + (u.list ? ' · ' + u.list : '') };
    }
    var a1 = lifeos && lifeos.active && lifeos.active[0];
    if (a1 && a1.next && a1.next.length) {
      var txt = shorten(a1.next[0], 90);
      return { kind: 'lifeos', title: txt.charAt(0).toUpperCase() + txt.slice(1), reason: 'LIFE OS · ' + (a1.short || a1.title) };
    }
    return { kind: 'none', title: 'Scegli un solo obiettivo per questo blocco', reason: 'Nessuna attività in coda' };
  }

  function examAction(x) {
    return {
      kind: 'exam',
      title: 'Esercizi di ' + x.course + ' a libro chiuso',
      reason: 'Esame ' + inDays(x.days) + ' · ' + fmtShortDate(x.date)
    };
  }

  function suggestedMinutes(gapMin, focusLeft, cfg) {
    var room = Math.min(gapMin - 5, focusLeft);
    if (room >= cfg.longFocusMin + 10) return cfg.longFocusMin;
    if (room >= cfg.minFocusMin) return cfg.minFocusMin;
    return 0;
  }

  function buildRail(events, now, cfg) {
    var day = startOfDay(now);
    var s = hm(cfg.railStart), e = hm(cfg.railEnd), span = e - s;
    var blocks = events.filter(function (ev) {
      return !ev.allDay && ev.end > atMinute(day, s) && ev.start < atMinute(day, e);
    }).map(function (ev) {
      var a = Math.max(s, sameDay(ev.start, now) ? minuteOfDay(ev.start) : s);
      var b = Math.min(e, sameDay(ev.end, now) ? minuteOfDay(ev.end) : e);
      return {
        left: (a - s) / span * 100,
        width: Math.max(0.6, (b - a) / span * 100),
        title: ev.title,
        past: ev.end <= now,
        current: ev.start <= now && ev.end > now
      };
    });
    var n = minuteOfDay(now);
    var ticks = [];
    for (var h = Math.ceil(s / 60); h * 60 <= e; h += 3) ticks.push({ label: pad(h), left: (h * 60 - s) / span * 100 });
    return {
      blocks: blocks,
      ticks: ticks,
      cutoff: (hm(cfg.workCutoff) - s) / span * 100,
      now: n < s || n > e ? null : (n - s) / span * 100
    };
  }

  // ---------- costruzione del contesto ----------

  function buildContext(snapshot, now, options) {
    options = options || {};
    var cfg = Object.assign({}, DEFAULTS, options.config || {});
    var focus = options.focus || { running: false, minutesToday: 0 };
    snapshot = snapshot || {};

    var events = normEvents(snapshot.events);
    var tasks = normTasks(snapshot.tasks);
    var lifeos = snapshot.lifeos || null;
    var today = startOfDay(now);
    var tomorrow = addDays(today, 1);
    var nowMin = minuteOfDay(now);
    var cutoff = atMinute(today, hm(cfg.workCutoff));

    var timed = events.filter(function (e) { return !e.allDay; });
    var todayTimed = timed.filter(function (e) { return sameDay(e.start, now) || (e.start < now && e.end > now); });
    var current = todayTimed.filter(function (e) { return e.start <= now && e.end > now; })[0] || null;
    var upcoming = timed.filter(function (e) { return e.start > now; });
    var next = upcoming[0] || null;
    var nextToday = next && sameDay(next.start, now) ? next : null;
    var allDayToday = events.filter(function (e) { return e.allDay && e.start <= now && e.end > now; });

    var tk = classifyTasks(tasks, now);
    var exams = findExams(events, now, cfg);
    var focusLeft = Math.max(0, cfg.focusCapMin - (focus.minutesToday || 0));

    var freeUntil = nextToday && nextToday.start < cutoff ? nextToday.start : cutoff;
    var gapMin = Math.max(0, diffMin(now, freeUntil));

    // modalità
    var ns = hm(cfg.nightStart), ne = hm(cfg.nightEnd);
    var isNight = ns > ne ? (nowMin >= ns || nowMin < ne) : (nowMin >= ns && nowMin < ne);
    var mode;
    if (focus.running) mode = 'focus';
    else if (isNight && !current) mode = 'notte';
    else if (current) mode = 'impegno';
    else if (now >= cutoff) mode = 'sera';
    else if (nowMin < hm(cfg.morningEnd)) mode = 'mattina';
    else if (gapMin >= cfg.minFocusMin) mode = 'focus'; // a tetto raggiunto lo dice describe()
    else mode = 'transizione';

    var action = pickAction(tk, exams, lifeos, now, cfg);
    var minutes = now < cutoff ? suggestedMinutes(gapMin, focusLeft, cfg) : 0;

    var ctx = {
      mode: mode,
      clock: fmtTime(now),
      dateLabel: fmtDate(now),
      current: current,
      next: next,
      gapMin: gapMin,
      freeUntil: freeUntil,
      action: action,
      focusMinutes: minutes,
      canStartFocus: !focus.running && minutes > 0 && (mode === 'focus' || mode === 'mattina'),
      tasks: tk,
      exams: exams,
      allDay: allDayToday,
      priorities: lifeos && lifeos.active ? lifeos.active.map(function (a) { return { n: a.n, title: a.short || a.title }; }) : [],
      rail: buildRail(todayTimed, now, cfg),
      progress: {
        done: tk.doneToday.length,
        open: tk.overdue.length + tk.dueToday.length,
        focusMin: focus.minutesToday || 0,
        focusCap: cfg.focusCapMin
      },
      notes: [],
      status: statusOf(snapshot, now, cfg)
    };

    describe(ctx, { now: now, today: today, tomorrow: tomorrow, cutoff: cutoff, cfg: cfg, focus: focus, events: timed, focusLeft: focusLeft });
    ctx.notes = notesFor(ctx, { now: now, cutoff: cutoff, cfg: cfg, todayTimed: todayTimed });
    return ctx;
  }

  function describe(ctx, k) {
    var now = k.now, cfg = k.cfg;
    var next = ctx.next;
    var nextLabel = next ? next.title + ' alle ' + fmtTime(next.start) : '';

    switch (ctx.mode) {
      case 'notte': {
        var day = minuteOfDay(now) >= hm(cfg.nightStart) ? k.tomorrow : k.today;
        var first = k.events.filter(function (e) { return sameDay(e.start, day) && e.start > now; })[0];
        ctx.eyebrow = 'Notte';
        ctx.headline = ctx.clock;
        ctx.sub = first ? (sameDay(day, now) ? 'Oggi: ' : 'Domani: ') + first.title + ' alle ' + fmtTime(first.start) : 'Domani nessun impegno in calendario';
        ctx.reason = '';
        break;
      }
      case 'impegno': {
        var c = ctx.current;
        ctx.eyebrow = 'In corso';
        ctx.headline = c.title;
        ctx.sub = 'fino alle ' + fmtTime(c.end) + ' · ancora ' + fmtDur(diffMin(now, c.end));
        ctx.reason = next && sameDay(next.start, now)
          ? 'Poi: ' + nextLabel
          : (c.end < k.cutoff ? 'Poi: libero fino alle ' + cfg.workCutoff : 'Poi: serata libera');
        break;
      }
      case 'focus': {
        if (k.focus.running) {
          ctx.eyebrow = 'Focus in corso';
          ctx.headline = k.focus.title || ctx.action.title;
          ctx.sub = 'fino alle ' + fmtTime(new Date(k.focus.endsAt)) + (next && sameDay(next.start, now) ? ' · poi ' + nextLabel : '');
          ctx.reason = 'Un solo compito. Il resto aspetta.';
        } else if (k.focusLeft < cfg.minFocusMin) {
          ctx.eyebrow = 'Tetto raggiunto';
          ctx.headline = fmtDur(cfg.focusCapMin) + ' di focus fatte: basta così';
          ctx.sub = 'Il resto della giornata è recupero o attività leggere';
          ctx.reason = next && sameDay(next.start, now) ? 'Prossimo: ' + nextLabel : '';
        } else {
          ctx.eyebrow = 'Adesso';
          ctx.headline = ctx.action.title;
          ctx.sub = 'Hai ' + fmtDur(ctx.gapMin) + ' libere ' +
            (ctx.next && ctx.next.start.getTime() === ctx.freeUntil.getTime()
              ? 'prima di ' + ctx.next.title + ' (' + fmtTime(ctx.next.start) + ')'
              : 'prima dello stop delle ' + cfg.workCutoff);
          ctx.reason = ctx.action.reason;
        }
        break;
      }
      case 'mattina': {
        var todays = k.events.filter(function (e) { return sameDay(e.start, now) && e.end > now; });
        ctx.eyebrow = 'Buongiorno';
        if (todays.length) {
          ctx.headline = todays.length === 1
            ? 'Oggi un impegno: ' + todays[0].title + ' alle ' + fmtTime(todays[0].start)
            : 'Oggi ' + todays.length + ' impegni, il primo alle ' + fmtTime(todays[0].start);
        } else {
          ctx.headline = 'Oggi nessun impegno in calendario';
        }
        ctx.sub = 'Prima cosa: ' + ctx.action.title;
        ctx.reason = ctx.action.reason;
        break;
      }
      case 'transizione': {
        if (next && sameDay(next.start, now) && next.start <= k.cutoff) {
          ctx.eyebrow = 'Tra poco';
          ctx.headline = 'Preparati: ' + next.title;
          ctx.sub = 'inizia alle ' + fmtTime(next.start) + ' · tra ' + fmtDur(diffMin(now, next.start));
        } else {
          ctx.eyebrow = 'Chiusura';
          ctx.headline = 'Chiudi il blocco e annota dove sei arrivato';
          ctx.sub = 'Stop lavoro concentrato alle ' + cfg.workCutoff;
        }
        ctx.reason = '';
        break;
      }
      case 'sera': {
        var tomorrowFirst = k.events.filter(function (e) { return sameDay(e.start, k.tomorrow); })[0];
        var tonight = next && sameDay(next.start, now) ? next : null;
        if (minuteOfDay(now) >= hm(cfg.prepEvening)) {
          ctx.eyebrow = 'Prepara domani';
          ctx.headline = tomorrowFirst
            ? 'Domani: ' + tomorrowFirst.title + ' alle ' + fmtTime(tomorrowFirst.start)
            : 'Domani nessun impegno in calendario';
          var dueTomorrow = ctx.tasks.dueTomorrow.length;
          ctx.sub = dueTomorrow
            ? dueTomorrow + (dueTomorrow === 1 ? ' attività scade' : ' attività scadono') + ' domani: ' + ctx.tasks.dueTomorrow[0].title
            : 'Nessuna attività in scadenza domani';
          ctx.reason = 'Prepara ora quello che serve, poi stacca.';
        } else {
          ctx.eyebrow = 'Sera';
          ctx.headline = tonight ? 'Stasera: ' + tonight.title + ' alle ' + fmtTime(tonight.start) : 'Lavoro concentrato chiuso per oggi';
          ctx.sub = summaryLine(ctx);
          ctx.reason = tonight ? 'Lavoro concentrato chiuso alle ' + cfg.workCutoff : 'Recupero, persone, sport: il tempo libero vale quanto lo studio.';
        }
        break;
      }
    }
  }

  function summaryLine(ctx) {
    var p = ctx.progress;
    var parts = [];
    parts.push(p.done === 1 ? '1 attività completata' : p.done + ' attività completate');
    if (p.focusMin) parts.push('focus ' + fmtDur(p.focusMin));
    return 'Oggi: ' + parts.join(' · ');
  }

  function notesFor(ctx, k) {
    var notes = [];
    var cfg = k.cfg, now = k.now;
    if (ctx.mode === 'notte') return notes;

    var exam = ctx.exams[0];
    if (exam && exam.days <= cfg.examUrgentDays && ctx.action.kind !== 'exam') {
      notes.push('Esame di ' + exam.course + ' ' + inDays(exam.days) + ': dai priorità agli esercizi.');
    }

    var busyMin = k.todayTimed.reduce(function (sum, e) {
      var a = e.start > now ? e.start : now;
      var b = e.end < k.cutoff ? e.end : k.cutoff;
      return sum + Math.max(0, diffMin(a, b));
    }, 0);
    if (now < k.cutoff && (busyMin > cfg.overloadEventMin || ctx.progress.open > cfg.overloadTasks)) {
      notes.push('Giornata carica: chiudi solo la prima cosa, il resto può slittare.');
    } else if (ctx.progress.done > 0 && ctx.progress.open === 0 && now < k.cutoff) {
      notes.push('Attività di oggi completate: spazio a un progetto secondario o al recupero.');
    }

    if (ctx.allDay.length) notes.push('Oggi: ' + ctx.allDay.map(function (e) { return e.title; }).join(', '));
    return notes.slice(0, 2);
  }

  function statusOf(snapshot, now, cfg) {
    var gen = parseWhen(snapshot.generatedAt);
    var age = gen ? diffMin(gen, now) : null;
    var lifeosUpdated = snapshot.lifeos && parseWhen(snapshot.lifeos.updated);
    var errors = snapshot.errors || {};
    return {
      demo: !!snapshot.demo,
      // orologio del telefono palesemente sbagliato (es. batteria scarica → data 2018, nessuna rete)
      clockWrong: now.getFullYear() < 2026 || (age !== null && age < -10),
      ageMin: age,
      stale: age === null || age > cfg.staleSnapshotMin,
      lifeosAgeDays: lifeosUpdated ? dayDiff(lifeosUpdated, now) : null,
      lifeosStale: lifeosUpdated ? dayDiff(lifeosUpdated, now) > cfg.staleLifeOsDays : false,
      errors: Object.keys(errors).filter(function (key) { return errors[key]; })
    };
  }

  return {
    DEFAULTS: DEFAULTS,
    buildContext: buildContext,
    fmtTime: fmtTime,
    fmtDur: fmtDur,
    fmtDate: fmtDate,
    parseWhen: parseWhen,
    _internal: { classifyTasks: classifyTasks, findExams: findExams, pickAction: pickAction, shorten: shorten, hm: hm }
  };
});
