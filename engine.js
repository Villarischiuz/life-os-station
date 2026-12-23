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
    workCutoff: '21:00',     // dal 23/12/2026 niente limite alle 18:30: si studia anche la sera; dalle 21 si prepara domani
    focusCapMin: 240,        // LIFE OS: tetto ~4 h/giorno di lavoro concentrato
    minFocusMin: 25,
    longFocusMin: 50,
    prepEvening: '21:00',
    railStart: '07:00',
    railEnd: '23:00',
    examPattern: '\\b(esame|appello|exam)\\b',
    examFirstDays: 3,        // esame così vicino da passare davanti a tutto
    examUrgentDays: 30,      // stagione esami: l'esame più vicino diventa l'azione nei tempi liberi
    examHorizonDays: 90,
    overloadEventMin: 360,   // più di 6 h di impegni prima dello stop
    overloadTasks: 5,        // più di 5 attività aperte oggi
    staleSnapshotMin: 30,
    staleLifeOsDays: 21,

    // "Giornata vinta" — regola decisa il 16/12/2026 (LIFE OS, areas/PERSONAL_SYSTEM.md)
    focusBlocksTarget: 2,          // almeno 2 blocchi di focus su materie d'esame…
    focusBlockMinMin: 45,          // …di almeno 45 minuti, registrati con l'esito
    tomorrowReadyBy: '22:30',      // entro le 22:30 il primo blocco di domani ha il compito scritto
    restDays: ['12-24', '12-25', '12-26', '12-31', '01-01'],  // riposo: valgono solo stabilità e domani pronto
    restPattern: '\\briposo\\b',

    // categorie degli eventi, dal titolo
    studyPattern: '\\b(studio|msc|python|focus|ripasso|review|esercizi|deeds|progetto|tesi|prova)\\b',
    lessonPattern: '\\b(lezione|lecture|lab|laboratorio|seminario)\\b',
    coursePattern: '\\b(electronics|electronic|dynamics|process plant|computer science|elettronica|dinamica|impianti)\\b',
    lifePattern: '\\b(cane|casa|calcio|palestra|sport|corsa|camminata|spesa|cena|pranzo|medico|chinesiologo|nutrizionista|movimento|allenamento|bucato|pulizie)\\b',
    carePattern: '\\b(cane|calcio|palestra|sport|corsa|camminata|movimento|allenamento)\\b',
    promptWindowMin: 30,           // il promemoria del blocco resta visibile per i primi 30 minuti

    // corsi riconosciuti nei titoli, con il loro colore (scelta del 17/12/2026)
    courses: [
      { key: 'electronics', match: '\\belectronic|\\belettronic', color: 'blu' },
      { key: 'dynamics', match: '\\bdynamic|\\bdinamic', color: 'verde' },
      { key: 'process', match: '\\bprocess plant|\\bprocess\\b|\\bimpiant', color: 'arancione' }
    ],

    // ore di studio settimanali per fase — STUDY_PLAN §8 (23/11/2026)
    weeklyStudyTargets: [
      { from: '2026-11-24', hours: 17 },   // A — lezioni in corso
      { from: '2026-12-19', hours: 24 },   // B — Natale
      { from: '2027-01-07', hours: 32 }    // C — sessione (30–35 h)
    ]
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
        calendar: e.calendar || '',
        note: e.note ? String(e.note).trim() : ''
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
      return { title: e.title, course: courseName(e.title, re), courses: coursesOf(e.title, cfg), date: e.start, days: dayDiff(now, e.start) };
    }).filter(function (x) {
      if (seen[x.course]) return false;
      seen[x.course] = true;
      return true;
    });
  }

  // "Electronics — Esame (appello obiettivo)" → "Electronics"; "Esame Dynamics" → "Dynamics"
  function courseName(title, re) {
    var parts = title.replace(/\([^)]*\)/g, '').split(/\s+[—–·|:-]\s+/).map(function (p) { return p.trim(); }).filter(String);
    var plain = parts.filter(function (p) { return !re.test(p); });
    var c = (plain.length ? plain[0] : parts.join(' ')).replace(re, '').replace(/^[\s·:—–-]+|[\s·:—–-]+$/g, '').trim();
    return c || title;
  }

  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function firstSentence(s) { var m = /^(.+?[.;])(\s|$)/.exec(s); return m ? m[1].replace(/[.;]$/, '') : s; }

  // target misurabile del corso, da STUDY_PLAN ("Measurable targets"), se LIFE OS lo fornisce
  function targetFor(course, lifeos) {
    var list = lifeos && lifeos.targets ? lifeos.targets : [];
    var c = course.toLowerCase();
    for (var i = 0; i < list.length; i++) {
      var t = list[i].course.toLowerCase();
      if (c.indexOf(t) >= 0 || t.indexOf(c) >= 0) return list[i].text;
    }
    return null;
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
    var veryUrgent = urgentExam && urgentExam.days <= cfg.examFirstDays;

    if (veryUrgent) return examAction(urgentExam, lifeos);
    if (tk.overdue.length) {
      var o = tk.overdue[0];
      return { kind: 'task', title: o.title, reason: 'Scaduta il ' + fmtShortDate(o.due) + (o.list ? ' · ' + o.list : '') };
    }
    if (tk.dueToday.length) {
      var t = tk.dueToday[0];
      return { kind: 'task', title: t.title, reason: 'In scadenza oggi' + (t.list ? ' · ' + t.list : '') };
    }
    if (urgentExam) return examAction(urgentExam, lifeos);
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

  function examAction(x, lifeos) {
    var target = targetFor(x.course, lifeos);
    return {
      kind: 'exam',
      course: x.course,
      title: target ? cap(shorten(firstSentence(target), 80)) : 'Esercizi di ' + x.course + ' a libro chiuso',
      reason: x.course + ' · esame ' + inDays(x.days) + ' · ' + fmtShortDate(x.date)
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
        cat: categoryOf(ev.title, cfg),
        courses: coursesOf(ev.title, cfg),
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

  // ---------- sole, agenda, settimana ----------

  // alba/tramonto di oggi dal meteo (ora locale "YYYY-MM-DDTHH:MM"); fase per la luce di fondo
  function sunFor(weather, now) {
    var d = weather && weather.daily ? weather.daily.filter(function (x) { return x.date === ymd(now); })[0] : null;
    if (!d || !d.sunrise || !d.sunset) return null;
    var rise = new Date(d.sunrise), set = new Date(d.sunset);
    if (isNaN(rise.getTime()) || isNaN(set.getTime())) return null;
    var phase;
    if (now < new Date(rise.getTime() - 45 * 60000) || now > new Date(set.getTime() + 60 * 60000)) phase = 'notte';
    else if (now < new Date(rise.getTime() + 60 * 60000)) phase = 'alba';
    else if (now > new Date(set.getTime() - 75 * 60000)) phase = 'tramonto';
    else phase = 'giorno';
    return { rise: rise, set: set, phase: phase };
  }

  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  function dayEvents(events, day) {
    return events.filter(function (e) {
      return e.allDay ? (e.start <= day && e.end > day) : sameDay(e.start, day);
    });
  }

  function agendaFor(events, now, re, cfg) {
    function item(e) {
      return {
        title: e.title, note: e.note, allDay: e.allDay, exam: re.test(e.title), cat: categoryOf(e.title, cfg), courses: coursesOf(e.title, cfg),
        time: e.allDay ? 'tutto il giorno' : fmtTime(e.start),
        end: e.allDay ? '' : fmtTime(e.end),
        minutes: e.allDay ? 0 : diffMin(e.start, e.end),
        past: !e.allDay && e.end <= now,
        current: !e.allDay && e.start <= now && e.end > now
      };
    }
    var today = startOfDay(now);
    return {
      today: dayEvents(events, today).map(item),
      tomorrow: dayEvents(events, addDays(today, 1)).map(item),
      pastCount: dayEvents(events, today).filter(function (e) { return !e.allDay && e.end <= now; }).length,
      pastMin: dayEvents(events, today).filter(function (e) { return !e.allDay && e.end <= now; })
        .reduce(function (s, e) { return s + diffMin(e.start, e.end); }, 0)
    };
  }

  var SHORT_DAYS = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

  function weekFor(events, now, cfg, re, weather) {
    var s = hm(cfg.railStart), e = hm(cfg.railEnd), span = e - s;
    var days = [];
    for (var i = 0; i < 7; i++) {
      var day = addDays(startOfDay(now), i);
      var evs = dayEvents(events, day);
      var w = weather && weather.daily ? weather.daily.filter(function (x) { return x.date === ymd(day); })[0] : null;
      days.push({
        label: i === 0 ? 'oggi' : i === 1 ? 'domani' : SHORT_DAYS[day.getDay()],
        num: day.getDate(),
        weekend: day.getDay() === 0 || day.getDay() === 6,
        exam: evs.filter(function (x) { return re.test(x.title); }).length > 0,
        allDay: evs.filter(function (x) { return x.allDay && !re.test(x.title); }).map(function (x) { return x.title; }),
        blocks: evs.filter(function (x) { return !x.allDay; }).map(function (x) {
          var a = Math.max(s, minuteOfDay(x.start)), b = Math.min(e, sameDay(x.end, day) ? minuteOfDay(x.end) : e);
          return { top: (a - s) / span * 100, height: Math.max(1.5, (b - a) / span * 100), title: x.title, past: x.end <= now, exam: re.test(x.title), cat: categoryOf(x.title, cfg), courses: coursesOf(x.title, cfg) };
        }),
        busyMin: evs.reduce(function (sum, x) { return sum + (x.allDay ? 0 : diffMin(x.start, x.end)); }, 0),
        studyMin: evs.reduce(function (sum, x) { return sum + (!x.allDay && categoryOf(x.title, cfg) === 'study' ? diffMin(x.start, x.end) : 0); }, 0),
        weather: w ? { code: w.code, max: w.max, min: w.min, pop: w.pop } : null
      });
    }
    return days;
  }

  // prima ora, nelle prossime 12, con probabilità di pioggia ≥ 50%
  function rainSoon(weather, now) {
    if (!weather || !weather.hourly) return null;
    var limit = now.getTime() + 12 * 3600000;
    for (var i = 0; i < weather.hourly.length; i++) {
      var h = weather.hourly[i], t = new Date(h.t);
      if (t.getTime() + 3600000 < now.getTime() || t.getTime() > limit) continue;
      if (h.pop >= 50) return { at: t, pop: h.pop, label: t <= now ? 'adesso' : 'dalle ' + pad(t.getHours()) };
    }
    return null;
  }

  // ---------- categorie, minimi del giorno, promemoria, studio settimanale ----------

  // corsi citati nel titolo, nell'ordine in cui compaiono (es. "Process Plant + Dynamics" → process, dynamics)
  function coursesOf(title, cfg) {
    var t = String(title || '');
    return cfg.courses.map(function (c) {
      var m = new RegExp(c.match, 'i').exec(t);
      return m ? { key: c.key, at: m.index } : null;
    }).filter(Boolean).sort(function (a, b) { return a.at - b.at; }).map(function (c) { return c.key; });
  }

  function categoryOf(title, cfg) {
    var t = String(title || '');
    if (new RegExp(cfg.examPattern, 'i').test(t)) return 'exam';
    if (new RegExp(cfg.lessonPattern, 'i').test(t)) return 'lesson';
    if (new RegExp(cfg.studyPattern, 'i').test(t)) return 'study';
    if (new RegExp(cfg.coursePattern, 'i').test(t)) return 'lesson';   // solo il nome del corso: è la lezione
    if (new RegExp(cfg.lifePattern, 'i').test(t)) return 'life';
    return 'other';
  }

  function isRestDay(day, events, cfg) {
    var md = pad(day.getMonth() + 1) + '-' + pad(day.getDate());
    if (cfg.restDays.indexOf(md) >= 0) return true;
    var re = new RegExp(cfg.restPattern, 'i');
    return events.some(function (e) { return e.allDay && re.test(e.title) && e.start <= day && e.end > day; });
  }

  // registrazioni della station (da LIFE OS captures + coda locale) per un giorno
  function capturesFor(captures, day) {
    var key = ymd(day);
    return (captures || []).filter(function (c) { return c && c.day === key; });
  }

  function minimumDone(caps, id) {
    var best = null;
    caps.forEach(function (c) {
      if (c.type !== 'event' || c.minimum !== id) return;
      var rev = Number(c.revision) || 0;
      if (!best || rev > best.rev) best = { rev: rev, done: c.action === 'done' };
    });
    return { done: !!(best && best.done), revision: best ? best.rev : 0 };
  }

  function minimaFor(events, captures, now, cfg) {
    var today = startOfDay(now), tomorrow = addDays(today, 1);
    var caps = capturesFor(captures, today);
    var logs = caps.filter(function (c) { return c.type === 'study_log'; });
    var counted = logs.filter(function (c) {
      return Number(c.minutes) >= cfg.focusBlockMinMin && String(c.course).toLowerCase() !== 'altro';
    });
    var tried = logs.some(function (c) { return c.closed_book && c.closed_book !== 'nessuna prova'; });
    var care = minimumDone(caps, 'stabilita');
    var careHint = events.filter(function (e) {
      return !e.allDay && sameDay(e.start, now) && new RegExp(cfg.carePattern, 'i').test(e.title);
    })[0];
    var firstTomorrow = events.filter(function (e) { return !e.allDay && sameDay(e.start, tomorrow); })[0];
    var tomorrowReady = !!(firstTomorrow && firstTomorrow.note);
    var rest = isRestDay(today, events, cfg);

    var items = [];
    if (!rest) {
      items.push({ id: 'focus', label: 'Focus', done: counted.length >= cfg.focusBlocksTarget,
        detail: Math.min(counted.length, cfg.focusBlocksTarget) + ' di ' + cfg.focusBlocksTarget + ' blocchi' });
      items.push({ id: 'prova', label: 'Prova a libro chiuso', done: tried, detail: tried ? 'tentata' : 'da tentare' });
    }
    items.push({ id: 'stabilita', label: 'Stabilità', done: care.done, manual: true, revision: care.revision,
      detail: care.done ? 'fatto' : (careHint ? careHint.title.split(/\s+[—–·-]\s+/)[0] + ' alle ' + fmtTime(careHint.start) : 'cane, calcio, movimento') });
    items.push({ id: 'domani', label: 'Domani pronto', done: tomorrowReady,
      detail: tomorrowReady ? 'compito scritto' : (firstTomorrow ? 'scrivi il compito del primo blocco' : 'pianifica il primo blocco') });

    var doneCount = items.filter(function (i) { return i.done; }).length;
    return {
      rest: rest, items: items, done: doneCount, total: items.length, won: doneCount === items.length,
      focusDone: counted.length, focusMinToday: logs.reduce(function (s, c) { return s + (Number(c.minutes) || 0); }, 0)
    };
  }

  // promemoria del blocco (decisione LIFE OS 06/10/2026): all'inizio di un blocco di studio, Accetta / Rifiuta
  function promptFor(events, captures, now, cfg, answered) {
    var caps = capturesFor(captures, now);
    var ev = events.filter(function (e) {
      if (e.allDay || categoryOf(e.title, cfg) !== 'study') return false;
      var since = diffMin(e.start, now);
      return since >= 0 && since < cfg.promptWindowMin && e.end > now;
    })[0];
    if (!ev) return null;
    var scheduled = ev.start.toISOString();
    var key = ev.id + '|' + scheduled;
    if (answered && answered[key]) return null;
    var done = caps.some(function (c) { return c.type === 'reminder_response' && c.scheduled === scheduled; });
    if (done) return null;
    return { key: key, eventId: ev.id, title: ev.title, note: ev.note, scheduled: scheduled,
      start: fmtTime(ev.start), end: fmtTime(ev.end), minutes: Math.max(5, diffMin(now, ev.end)) };
  }

  function mondayOf(d) { var s = startOfDay(d); return addDays(s, -((s.getDay() + 6) % 7)); }

  function weeklyStudy(events, captures, now, cfg) {
    var mon = mondayOf(now), sun = addDays(mon, 7);
    var logged = (captures || []).filter(function (c) {
      var d = parseWhen(c.day);
      return c.type === 'study_log' && d && d >= mon && d < sun;
    }).reduce(function (s, c) { return s + (Number(c.minutes) || 0); }, 0);
    var planned = events.filter(function (e) {
      return !e.allDay && e.start > now && e.start < sun && categoryOf(e.title, cfg) === 'study';
    }).reduce(function (s, e) { return s + diffMin(e.start, e.end); }, 0);
    var target = null;
    cfg.weeklyStudyTargets.forEach(function (t) { if (parseWhen(t.from) <= now) target = t.hours; });
    return { loggedMin: logged, plannedMin: planned, targetH: target };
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
    var examRe = new RegExp(cfg.examPattern, 'i');
    var weather = snapshot.weather || null;
    var sun = sunFor(weather, now);
    var rail = buildRail(todayTimed, now, cfg);
    if (sun) {
      var rs = hm(cfg.railStart), span = hm(cfg.railEnd) - rs;
      rail.sunrise = Math.max(0, Math.min(100, (minuteOfDay(sun.rise) - rs) / span * 100));
      rail.sunset = Math.max(0, Math.min(100, (minuteOfDay(sun.set) - rs) / span * 100));
    }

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
      rail: rail,
      agenda: agendaFor(events, now, examRe, cfg),
      week: weekFor(events, now, cfg, examRe, weather),
      sun: sun ? { rise: fmtTime(sun.rise), set: fmtTime(sun.set), phase: sun.phase } : null,
      weather: weather ? {
        place: weather.place, temp: weather.current.temp, code: weather.current.code, day: weather.current.day,
        today: weather.daily && weather.daily[0] ? { max: weather.daily[0].max, min: weather.daily[0].min, pop: weather.daily[0].pop } : null,
        rain: rainSoon(weather, now),
        hours: (weather.hourly || []).filter(function (h) { var t = new Date(h.t); return t.getTime() > now.getTime() - 3600000; }).slice(0, 6)
          .map(function (h) { var t = new Date(h.t); return { h: pad(t.getHours()), temp: h.temp, code: h.code, pop: h.pop }; })
      } : null,
      lifeosUpdated: lifeos ? lifeos.updated : null,
      minima: minimaFor(events, snapshot.captures, now, cfg),
      prompt: focus.running ? null : promptFor(events, snapshot.captures, now, cfg, options.answered),
      weekly: weeklyStudy(events, snapshot.captures, now, cfg),
      activeNext: lifeos && lifeos.active ? lifeos.active.map(function (a) {
        return { n: a.n, title: a.short || a.title, next: a.next && a.next[0] ? cap(shorten(a.next[0], 120)) : '' };
      }) : [],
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
    // corso "di adesso": dà il colore all'accento della pagina
    var src = focus.running ? (focus.title || '') : current ? current.title : (mode === 'focus' || mode === 'mattina') && action.course ? action.course : '';
    ctx.courseKey = coursesOf(src, cfg)[0] || '';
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
        var after = next && sameDay(next.start, now)
          ? 'Poi: ' + nextLabel
          : (c.end < k.cutoff ? 'Poi: libero fino alle ' + cfg.workCutoff : 'Poi: serata libera');
        ctx.eyebrow = 'In corso';
        ctx.headline = c.title;
        ctx.sub = 'fino alle ' + fmtTime(c.end) + ' · ancora ' + fmtDur(diffMin(now, c.end));
        // il compito del blocco (prima riga della descrizione) vale più di "cosa viene dopo"
        if (c.note) { ctx.reason = shorten(c.note, 120); ctx.after = after; }
        else ctx.reason = after;
        break;
      }
      case 'focus': {
        if (k.focus.running) {
          // il timer può essere un focus, una prova a tempo, una pausa o un timer libero
          var kind = k.focus.kind || 'focus';
          var until = 'fino alle ' + fmtTime(new Date(k.focus.endsAt));
          var then = next && sameDay(next.start, now) ? ' · poi ' + nextLabel : '';
          if (kind === 'pausa') {
            ctx.eyebrow = 'Pausa';
            ctx.headline = 'Stacca davvero';
            ctx.sub = until;
            ctx.reason = 'Alzati, bevi, guarda lontano. Niente telefono.';
          } else if (kind === 'timer') {
            ctx.eyebrow = 'Timer';
            ctx.headline = k.focus.title || 'Timer';
            ctx.sub = until + then;
            ctx.reason = '';
          } else if (kind === 'prova') {
            ctx.eyebrow = 'Prova a tempo';
            ctx.headline = k.focus.title || 'Prova a tempo';
            ctx.sub = until;
            ctx.reason = 'Come all\'esame: niente appunti, niente aiuti.';
          } else {
            ctx.eyebrow = 'Focus in corso';
            ctx.headline = k.focus.title || ctx.action.title;
            ctx.sub = until + then;
            ctx.reason = 'Un solo compito. Il resto aspetta.';
          }
        } else if (k.focusLeft < cfg.minFocusMin) {
          ctx.eyebrow = 'Tetto raggiunto';
          ctx.headline = fmtDur(cfg.focusCapMin) + ' di focus fatte: basta così';
          ctx.sub = 'Il resto della giornata è recupero o attività leggere';
          ctx.reason = next && sameDay(next.start, now) ? 'Prossimo: ' + nextLabel : '';
        } else {
          ctx.eyebrow = 'Adesso';
          ctx.headline = ctx.action.title;
          if (ctx.action.kind === 'exam' && ctx.minima && !ctx.minima.rest) {
            var fd = ctx.minima.focusDone, ft = cfg.focusBlocksTarget;
            ctx.headline = ctx.action.course + (fd < ft ? ' · blocco ' + (fd + 1) + ' di ' + ft : ' · oltre il minimo');
          }
          ctx.sub = 'Hai ' + fmtDur(ctx.gapMin) + ' libere ' +
            (ctx.next && ctx.next.start.getTime() === ctx.freeUntil.getTime()
              ? 'prima di ' + ctx.next.title + ' (' + fmtTime(ctx.next.start) + ')'
              : 'prima dello stop delle ' + cfg.workCutoff);
          ctx.reason = ctx.action.kind === 'exam' && ctx.headline !== ctx.action.title ? ctx.action.title : ctx.action.reason;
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
        // giornata vinta: i minimi decidono la sera (regola LIFE OS del 16/12/2026)
        if (ctx.minima) {
          var missing = ctx.minima.items.filter(function (i) { return !i.done; }).map(function (i) { return i.label.toLowerCase(); });
          if (ctx.minima.won) {
            ctx.eyebrow = 'Giornata vinta';
            if (!tonight && minuteOfDay(now) < hm(cfg.prepEvening)) ctx.headline = 'Giornata vinta. Il resto è tempo tuo.';
          } else {
            ctx.reason = 'Manca: ' + missing.join(', ') + '.';
          }
        }
        break;
      }
    }
  }

  function summaryLine(ctx) {
    var p = ctx.progress, m = ctx.minima;
    var parts = [];
    if (m) parts.push('minimi ' + m.done + ' di ' + m.total);
    if (m && m.focusMinToday) parts.push('focus registrato ' + fmtDur(m.focusMinToday));
    else if (p.focusMin) parts.push('focus ' + fmtDur(p.focusMin));
    if (p.done) parts.push(p.done === 1 ? '1 attività completata' : p.done + ' attività completate');
    return 'Oggi: ' + parts.join(' · ');
  }

  function notesFor(ctx, k) {
    var notes = [];
    var cfg = k.cfg, now = k.now;
    if (ctx.mode === 'notte') return notes;
    if (ctx.after) notes.push(ctx.after);
    if (ctx.action.kind === 'exam' && ctx.mode === 'focus' && ctx.reason === ctx.action.title) notes.push(cap(ctx.action.reason));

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
    _internal: { classifyTasks: classifyTasks, findExams: findExams, pickAction: pickAction, shorten: shorten, hm: hm, categoryOf: categoryOf, coursesOf: coursesOf }
  };
});
