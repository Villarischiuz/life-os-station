/*
 * Icone meteo disegnate a tratto (SVG, colore = currentColor): niente emoji, che su Android
 * sarebbero a colori e romperebbero la direzione artistica. Codici WMO di Open-Meteo.
 */
(function (root) {
  'use strict';
  var S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var CLOUD = '<path d="M7 18h10.5a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7.3 9.6 4.2 4.2 0 0 0 7 18z"/>';
  var SMALL_CLOUD = '<path d="M9 19h8.5a3 3 0 0 0 .3-6 4.6 4.6 0 0 0-8.9-1.2A3.6 3.6 0 0 0 9 19z"/>';
  var RAYS = '<path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>';
  var ICONS = {
    sun: S + '<circle cx="12" cy="12" r="4"/>' + RAYS + '</svg>',
    moon: S + '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/></svg>',
    partly: S + '<circle cx="8.5" cy="8.5" r="3"/><path d="M8.5 2.5v1.3M2.5 8.5h1.3M4.3 4.3l.9.9M12.7 4.3l-.9.9"/>' + SMALL_CLOUD + '</svg>',
    cloud: S + CLOUD + '</svg>',
    fog: S + '<path d="M4 9h16M3 13h18M5 17h14"/></svg>',
    rain: S + '<path d="M7 15h10.5a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7.3 6.6 4.2 4.2 0 0 0 7 15z"/><path d="M9 18l-1 2.5M13 18l-1 2.5M17 18l-1 2.5"/></svg>',
    snow: S + '<path d="M7 15h10.5a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7.3 6.6 4.2 4.2 0 0 0 7 15z"/><path d="M9 19h.01M12 20.5h.01M15 19h.01"/></svg>',
    storm: S + '<path d="M7 15h10.5a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 7.3 6.6 4.2 4.2 0 0 0 7 15z"/><path d="M12.5 15l-2 3.5h3l-2 3.5"/></svg>'
  };

  function weather(code, day) {
    var c = Number(code);
    if (c === 0) return { label: 'sereno', icon: day === false ? ICONS.moon : ICONS.sun };
    if (c === 1 || c === 2) return { label: c === 1 ? 'quasi sereno' : 'poco nuvoloso', icon: day === false ? ICONS.moon : ICONS.partly };
    if (c === 3) return { label: 'nuvoloso', icon: ICONS.cloud };
    if (c === 45 || c === 48) return { label: 'nebbia', icon: ICONS.fog };
    if (c >= 51 && c <= 57) return { label: 'pioviggine', icon: ICONS.rain };
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return { label: c >= 80 ? 'rovesci' : 'pioggia', icon: ICONS.rain };
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { label: 'neve', icon: ICONS.snow };
    if (c >= 95) return { label: 'temporale', icon: ICONS.storm };
    return { label: '', icon: ICONS.cloud };
  }

  root.StationIcons = { weather: weather, raw: ICONS };
})(typeof self !== 'undefined' ? self : this);
