/* Gulf Coast Farm: coastal Alabama, Northwest Florida, and coastal Mississippi.
   Map-first. Plain JS, Leaflet (+ markercluster), one JSON file, no build step. */
(function () {
  'use strict';

  var CATS = [
    ['beef', 'Beef'], ['pork', 'Pork'], ['chicken', 'Chicken'], ['lamb', 'Lamb'], ['eggs', 'Eggs'], ['dairy', 'Dairy'],
    ['honey', 'Honey'], ['seafood', 'Seafood'], ['vegetables', 'Vegetables'], ['herbs', 'Herbs'], ['fruit', 'Fruit'], ['berries', 'Berries'],
    ['citrus', 'Satsumas & citrus'], ['nuts', 'Pecans & peanuts'], ['upick', 'U-pick'], ['flowers', 'Flowers'],
    ['baked', 'Baked goods'], ['pantry', 'Jams, sauces & pantry'], ['plants', 'Plants']
  ];
  var TYPES = [['farm', 'Farms'], ['market', 'Farmers markets'], ['seafood', 'Seafood docks'], ['store', 'Farm stores']];
  var TYPE_LABEL = { farm: 'Farm', market: 'Farmers market', seafood: 'Seafood dock', store: 'Farm store' };
  var STATE_LABEL = { AL: 'Alabama', FL: 'Florida', MS: 'Mississippi' };
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];
  var MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var DAYKEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAYNAME = { sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' };

  // Gulf Coast harvest windows by month number (1 = Jan). Estimates; edit in one place.
  var SEASON = {
    'Strawberries': [3, 4, 5], 'Blueberries': [5, 6, 7], 'Blackberries': [5, 6], 'Peaches': [5, 6], 'Plums': [5, 6],
    'Satsumas': [10, 11, 12], 'Pecans': [10, 11, 12, 1], 'Muscadine Grapes': [8, 9], 'Sweet Corn': [6, 7],
    'Tomatoes': [5, 6, 7, 10, 11], 'Watermelon': [6, 7, 8], 'Cantaloupe': [6, 7], 'Pumpkins': [10], 'Pumpkin Patch': [10],
    'Peas': [6, 7, 8], 'Okra': [6, 7, 8, 9], 'Squash': [5, 6, 7, 10], 'Cucumbers': [5, 6, 7], 'Greens': [10, 11, 12, 1, 2, 3],
    'Sweet Potatoes': [9, 10, 11, 12], 'Peppers': [6, 7, 8, 9, 10], 'Pears': [8, 9], 'Fresh Cut Flowers': [4, 5, 6, 7, 8, 9, 10],
    'Saltwater Shrimp': [6, 7, 8, 9, 10, 11, 12], 'Oysters': [10, 11, 12, 1, 2, 3], 'Lettuce': [10, 11, 12, 1, 2, 3, 4],
    'Roasted/Boiled Peanuts': [7, 8, 9, 10]
  };
  // Red means a short window that is open now. Products in season for more than
  // four months (shrimp, greens, flowers) are always "in season" somewhere, so a
  // red ring on them says nothing. They still show as season chips.
  var READY_MAX_MONTHS = 4;
  var TZ = 'America/Chicago'; // every covered county is on Central time

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var narrow = function () { return window.innerWidth <= 860; };
  function debounce(fn, ms) {
    var t;
    return function () {
      var self = this, args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  var state = {
    q: '', type: null, cats: [], season: null, near: null, openNow: false,
    hidePending: false, filtersOpen: false, active: null, hover: null, data: [], monthProducts: []
  };
  var map, cluster, markers = {}, hereMarker = null, PANEL_SHELL = '', viewBounds = null;

  /* ---------------------------------------------------------------- season */

  function inSeasonProducts() {
    var m = nowParts().month;
    return Object.keys(SEASON).filter(function (p) { return SEASON[p].indexOf(m) > -1; });
  }
  function readyAt(l) {
    var out = [];
    for (var i = 0; i < l.products.length; i++) {
      var p = l.products[i];
      if (state.monthProducts.indexOf(p) > -1 && SEASON[p].length <= READY_MAX_MONTHS) out.push(p);
    }
    return out;
  }
  function catLabel(c) {
    for (var i = 0; i < CATS.length; i++) if (CATS[i][0] === c) return CATS[i][1];
    return c;
  }

  /* ----------------------------------------------------------------- hours */

  // Current day, minutes and month on Gulf Coast time, whatever the device says.
  function nowParts() {
    var d = new Date();
    try {
      var f = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', minute: 'numeric',
                                                  month: 'numeric', hourCycle: 'h23' });
      var p = {}, parts = f.formatToParts(d);
      for (var i = 0; i < parts.length; i++) p[parts[i].type] = parts[i].value;
      var h = parseInt(p.hour, 10) % 24;
      return { day: DAYKEYS.indexOf(p.weekday.toLowerCase().slice(0, 3)), mins: h * 60 + parseInt(p.minute, 10),
               month: parseInt(p.month, 10) };
    } catch (e) {
      return { day: d.getDay(), mins: d.getHours() * 60 + d.getMinutes(), month: d.getMonth() + 1 };
    }
  }
  function toMins(s) { return parseInt(s.slice(0, 2), 10) * 60 + parseInt(s.slice(3, 5), 10); }
  function clock(s) {
    var h = parseInt(s.slice(0, 2), 10), m = s.slice(3, 5);
    var ap = h < 12 ? 'am' : 'pm';
    h = h % 12 || 12;
    return h + (m === '00' ? '' : ':' + m) + ' ' + ap;
  }
  function monthSpan(om) {
    return om.length === 1 ? MON3[om[0] - 1] : MON3[om[0] - 1] + ' to ' + MON3[om[om.length - 1] - 1];
  }

  // Open or closed from the posted weekly hours. Null when the listing has no
  // structured hours, so the card falls back to the posted text.
  function statusOf(l) {
    var h = l.hours_structured;
    if (!h || !h.weekly) return null;
    var n = nowParts();
    if (h.open_months && h.open_months.length && h.open_months.indexOf(n.month) === -1) {
      return { k: 'out', label: 'Out of season', more: 'Open ' + monthSpan(h.open_months) };
    }
    var today = h.weekly[DAYKEYS[n.day]] || [], i, r;
    for (i = 0; i < today.length; i++) {
      r = today[i];
      if (n.mins >= toMins(r[0]) && n.mins < toMins(r[1])) return { k: 'open', label: 'Open now', more: 'until ' + clock(r[1]) };
    }
    for (i = 0; i < today.length; i++) {
      r = today[i];
      if (n.mins < toMins(r[0])) return { k: 'later', label: 'Opens ' + clock(r[0]), more: 'today' };
    }
    for (var step = 1; step <= 7; step++) {
      var key = DAYKEYS[(n.day + step) % 7], next = h.weekly[key];
      if (next && next.length) {
        return { k: 'closed', label: 'Closed now', more: 'opens ' + (step === 1 ? 'tomorrow' : DAYNAME[key]) + ' ' + clock(next[0][0]) };
      }
    }
    return null;
  }
  function statusLine(st, cls) {
    return '<p class="' + (cls || 'ostat') + ' s-' + st.k + '"><b>' + esc(st.label) + '</b> ' + esc(st.more) + '</p>';
  }

  /* --------------------------------------------------------------- filters */

  function haversine(a, b, c, d) {
    var R = 3958.8, toR = function (x) { return (x * Math.PI) / 180; };
    var dLat = toR(c - a), dLng = toR(d - b);
    var h = Math.pow(Math.sin(dLat / 2), 2) +
            Math.cos(toR(a)) * Math.cos(toR(c)) * Math.pow(Math.sin(dLng / 2), 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  function matches(l) {
    if (state.type && l.type !== state.type) return false;
    if (state.hidePending && l.status !== 'live') return false;
    if (state.openNow) { var st = statusOf(l); if (!st || st.k !== 'open') return false; }
    // Categories are OR: a place matches if it has any one of the chosen kinds.
    if (state.cats.length) {
      var hit = false;
      for (var i = 0; i < state.cats.length; i++) {
        if (l.categories.indexOf(state.cats[i]) !== -1) { hit = true; break; }
      }
      if (!hit) return false;
    }
    if (state.season && l.products.indexOf(state.season) === -1) return false;
    if (state.q) {
      var hay = [l.name, l.city, l.county, l.state, STATE_LABEL[l.state], l.description, l.products.join(' '),
                 l.categories.join(' '), TYPE_LABEL[l.type]].join(' ').toLowerCase();
      var w = state.q.toLowerCase().split(/\s+/);
      for (var j = 0; j < w.length; j++) if (w[j] && hay.indexOf(w[j]) === -1) return false;
    }
    return true;
  }

  // Ranked by whether you can actually go: a name match on your search first,
  // then open now, then something ready this month, then confirmed, then
  // alphabetical. Distance wins when located.
  function filtered() {
    var out = state.data.filter(matches);
    if (state.near) {
      out.forEach(function (l) { l._d = haversine(state.near[0], state.near[1], l.lat, l.lng); });
      out.sort(function (a, b) { return a._d - b._d; });
      return out;
    }
    var ql = state.q ? state.q.toLowerCase() : '';
    out.forEach(function (l) {
      l._ready = readyAt(l);
      var st = statusOf(l);
      l._open = st && st.k === 'open' ? 1 : 0;
      if (ql) {
        var n = l.name.toLowerCase();
        l._nm = n.indexOf(ql) === 0 ? 2 : (n.indexOf(ql) > -1 ? 1 : 0);
      } else { l._nm = 0; }
    });
    out.sort(function (a, b) {
      if (ql && b._nm !== a._nm) return b._nm - a._nm;
      if (b._open !== a._open) return b._open - a._open;
      if ((b._ready.length > 0) !== (a._ready.length > 0)) return b._ready.length - a._ready.length;
      if ((a.status === 'live') !== (b.status === 'live')) return a.status === 'live' ? -1 : 1;
      return a.name.replace(/^\W+|^\d+\s*/, '').localeCompare(b.name.replace(/^\W+|^\d+\s*/, ''));
    });
    return out;
  }

  /* ------------------------------------------------------------------ map */

  function mapReady() {
    if (!map) return false;
    var s = map.getSize();
    return s.x > 0 && s.y > 0;
  }

  // Pad the fit so the floating panel never covers a pin.
  function fitTo(list, maxZoom) {
    if (!mapReady() || !list.length) return;
    var panel = $("#panel"), pad = 18;
    var opts = { maxZoom: maxZoom || 12 };
    if (narrow()) {
      opts.paddingTopLeft = [pad, pad];
      opts.paddingBottomRight = [pad, Math.min(panel ? panel.offsetHeight : 0, detentPx(1)) + 10];
    } else {
      opts.paddingTopLeft = [(panel ? panel.offsetWidth + 32 : pad), pad];
      opts.paddingBottomRight = [pad, pad];
    }
    map.fitBounds(L.latLngBounds(list.map(function (l) { return [l.lat, l.lng]; })), opts);
  }

  // The part of the map a visitor can actually see: not under the desktop panel,
  // and on phones not under the sheet (measured at most at the middle detent, so
  // pulling the sheet up to read does not shrink the list to a sliver).
  function visibleBounds() {
    if (!mapReady()) return null;
    var s = map.getSize(), p = $('#panel');
    var x0 = 0, y0 = 0, x1 = s.x, y1 = s.y;
    if (narrow()) {
      y1 = s.y - Math.min(p ? p.offsetHeight : 0, detentPx(1));
      if (y1 < 60) y1 = s.y;
    } else if (p) {
      x0 = Math.min(s.x - 60, p.offsetLeft + p.offsetWidth);
    }
    return L.latLngBounds(map.containerPointToLatLng([x0, y1]), map.containerPointToLatLng([x1, y0]));
  }

  function clusterIcon(c) {
    var n = c.getChildCount();
    var size = n < 10 ? 30 : (n < 50 ? 36 : 42);
    return L.divIcon({ className: '', html: '<div class="clus" style="width:' + size + 'px;height:' + size + 'px">' + n + '</div>',
                       iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  }

  function initMap() {
    map = L.map('map', { zoomControl: false, zoomSnap: 0.5 }).setView([30.62, -87.95], 9);
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    cluster = (L.markerClusterGroup ? L.markerClusterGroup({
      maxClusterRadius: 42, disableClusteringAtZoom: 12, showCoverageOnHover: false,
      spiderfyOnMaxZoom: true, iconCreateFunction: clusterIcon, chunkedLoading: true
    }) : L.layerGroup());
    cluster.addTo(map);

    state.data.forEach(function (l) {
      var cls = 'dot ' + l.type + (readyAt(l).length ? ' r' : '') + (l.status !== 'live' ? ' unconfirmed' : '');
      var m = L.marker([l.lat, l.lng], {
        icon: L.divIcon({ className: '', html: '<div class="' + cls + '"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }),
        title: l.name, keyboard: true
      });
      m.on('click', function () { openDetail(l.id); });
      m.on('mouseover', function () { if (!narrow()) markHover(l.id); });
      m.on('mouseout', function () { if (!narrow()) markHover(null); });
      markers[l.id] = m;
    });

    map.on('moveend', function () {
      if (state.active) return;
      viewBounds = visibleBounds();
      renderList(false);
    });
  }

  function syncMarkers(rows, refit) {
    if (!map) return;
    var visible = {}, id, add = [], drop = [];
    rows.forEach(function (l) { visible[l.id] = 1; });
    for (id in markers) {
      var on = !!visible[id], has = cluster.hasLayer(markers[id]);
      if (on && !has) add.push(markers[id]);
      if (!on && has) drop.push(markers[id]);
    }
    if (drop.length) { if (cluster.removeLayers) cluster.removeLayers(drop); else drop.forEach(function (m) { cluster.removeLayer(m); }); }
    if (add.length) { if (cluster.addLayers) cluster.addLayers(add); else add.forEach(function (m) { cluster.addLayer(m); }); }
    if (refit && rows.length) fitTo(rows);
  }

  function markActive(id) {
    for (var k in markers) {
      var el = markers[k].getElement();
      if (el && el.firstChild) el.firstChild.classList.toggle('active', k === id);
    }
  }

  function markHover(id) {
    state.hover = id;
    var list = $('#plist');
    if (!list) return;
    var cards = list.querySelectorAll('.card'), i, c;
    for (i = 0; i < cards.length; i++) {
      c = cards[i];
      c.classList.toggle('is-hover', c.dataset.id === id);
    }
    if (!id) return;
    var card = list.querySelector('.card[data-id="' + id + '"]');
    if (!card) return;
    var box = list.getBoundingClientRect(), r = card.getBoundingClientRect();
    if (r.top < box.top) list.scrollTop += r.top - box.top - 8;
    else if (r.bottom > box.bottom) list.scrollTop += r.bottom - box.bottom + 8;
  }

  /* ---------------------------------------------------------------- render */

  function exactAddr(l) {
    if (!(l.pin_precision === 'exact' && l.address)) return null;
    return l.address + ', ' + l.city + ', ' + (l.state || 'AL') + (l.zip ? ' ' + l.zip : '');
  }
  function dirsUrl(l) {
    var a = exactAddr(l);
    return a ? 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(a) : null;
  }
  function telUrl(l) { return l.phone ? 'tel:' + l.phone.replace(/[^\d+]/g, '') : null; }
  function noHoursText(l) { return l.phone ? 'Hours not posted. Call ahead.' : 'Hours not posted.'; }

  function cardMarkup(l) {
    var r = l._ready || readyAt(l);
    var tags = r.length
      ? r.slice(0, 2).map(function (p) { return '<span class="tag">' + esc(p) + '</span>'; }).join('')
      : l.categories.slice(0, 2).map(function (c) { return '<span class="tag muted">' + esc(catLabel(c)) + '</span>'; }).join('');
    var st = statusOf(l);
    var hours = st ? statusLine(st)
      : '<p class="hours' + (l.hours ? '' : ' callfirst') + '">' + esc(l.hours || noHoursText(l)) + '</p>';
    var dist = (state.near && l._d != null) ? ' &middot; <span class="dist">' + l._d.toFixed(1) + ' mi</span>' : '';
    var dirs = dirsUrl(l), tel = telUrl(l);
    var acts = (dirs ? '<a class="cact" href="' + esc(dirs) + '" target="_blank" rel="noopener">Directions</a>' : '') +
               (tel ? '<a class="cact" href="' + esc(tel) + '">Call</a>' : '');
    return '<article class="card t-' + l.type + (state.active === l.id ? ' is-active' : '') + '" data-id="' + esc(l.id) + '">' +
      '<button class="cardopen" type="button" aria-label="' + esc(l.name) + ', details"></button>' +
      '<span class="kind"><i class="sw"></i>' + esc(TYPE_LABEL[l.type]) + '</span>' +
      '<h3>' + esc(l.name) + '</h3>' +
      '<p class="where">' + esc(l.city) + ', ' + esc(l.county) + ' County, ' + esc(l.state || 'AL') + dist +
        (l.categories.indexOf('upick') > -1 ? '<span class="upick">U-pick</span>' : '') +
        (l.status !== 'live' ? '<span class="unconf">Unconfirmed</span>' : '') + '</p>' +
      (tags ? '<div class="tags">' + tags + '</div>' : '') +
      hours +
      (acts ? '<div class="cacts">' + acts + '</div>' : '') +
      '</article>';
  }

  function inView(rows) {
    if (!viewBounds) return rows;
    return rows.filter(function (l) { return viewBounds.contains([l.lat, l.lng]); });
  }

  function renderList(refit) {
    var all = filtered();
    if (refit) viewBounds = null;
    var rows = inView(all);
    var listEl = $('#plist'), countEl = $('#count');
    if (!listEl || !countEl) return;

    var partial = rows.length < all.length;
    countEl.innerHTML = '<span><b>' + rows.length + '</b> ' +
      (partial ? 'in view' : (all.length === state.data.length ? 'places' : 'of ' + state.data.length + ' places')) + '</span>' +
      (partial ? '<button class="showall" id="showAll" type="button">Show all ' + all.length + '</button>' : '');
    var sa = $('#showAll');
    if (sa) sa.addEventListener('click', function () { renderList(true); });

    if (!rows.length) {
      listEl.innerHTML = all.length
        ? '<div class="notice-row"><div class="big">Nothing in this part of the map</div>' +
          '<p>' + all.length + ' places match elsewhere.</p>' +
          '<button class="btn primary" id="showAll2" type="button">Show all ' + all.length + '</button></div>'
        : '<div class="notice-row"><div class="big">Nothing matches</div>' +
          '<p>No places fit those filters right now.</p>' +
          '<button class="btn primary" id="resetAll" type="button">Clear filters</button>' +
          '<p style="margin-top:12px">Or <a href="submit.html">add a place we are missing</a>.</p></div>';
      var ra = $('#resetAll'), s2 = $('#showAll2');
      if (ra) ra.addEventListener('click', resetAll);
      if (s2) s2.addEventListener('click', function () { renderList(true); });
      syncMarkers(all, refit && all.length > 0);
      return;
    }

    var html = '', i;
    for (i = 0; i < rows.length; i++) html += cardMarkup(rows[i]);
    listEl.innerHTML = html;
    listEl.querySelectorAll('.card').forEach(function (c) {
      var id = c.dataset.id;
      c.querySelector('.cardopen').addEventListener('click', function () { openDetail(id); });
      c.addEventListener('mouseenter', function () { if (!narrow()) markActive(id); });
      c.addEventListener('mouseleave', function () { if (!narrow()) markActive(state.active); });
    });
    listEl.scrollTop = 0;
    syncMarkers(all, refit);
  }

  /* ---------------------------------------------------------------- detail */

  function link(label, href, primary) {
    return href ? '<a class="btn ' + (primary ? 'primary' : '') + '" href="' + esc(href) +
      '" target="_blank" rel="noopener">' + label + '</a>' : '';
  }
  function cell(label, value, flag) {
    if (!value) return '';
    return '<div><dt>' + label + '</dt><dd' + (flag ? ' class="flag"' : '') + '>' + esc(value) + '</dd></div>';
  }

  function openDetail(id) {
    var l = null, i;
    for (i = 0; i < state.data.length; i++) if (state.data[i].id === id) l = state.data[i];
    if (!l) return;
    state.active = id;
    history.replaceState(null, '', '?id=' + encodeURIComponent(id));
    markActive(id);

    if (narrow() && sheetIndex() === 0) setDetent(1);
    if (mapReady()) {
      // Centre the pin in the part of the map that is not under the panel or sheet.
      var z = Math.max(map.getZoom(), 13), p = $('#panel'), shift = [0, 0];
      if (narrow()) shift = [0, Math.min(p ? p.offsetHeight : 0, detentPx(1)) / 2];
      else if (p) shift = [-(p.offsetLeft + p.offsetWidth) / 2, 0];
      var target = map.unproject(map.project([l.lat, l.lng], z).add(shift), z);
      map.flyTo(target, z, { duration: reduceMotion ? 0 : 0.6 });
    }

    var st = l.state || 'AL';
    var exact = exactAddr(l);
    var addr = exact || (l.city + ', ' + st);
    var ready = readyAt(l);
    var status = statusOf(l);
    var offers = l.products.length ? l.products.join(', ') : l.categories.map(catLabel).join(', ');
    var tel = telUrl(l);

    var panel = $('#panel');
    panel.innerHTML = (narrow() ? '<button class="grab" id="grab" aria-label="Resize the list"></button>' : '') +
      '<div class="detail t-' + l.type + '">' +
      '<button class="back" id="back" type="button">&larr; All places</button>' +
      '<span class="kind"><i class="sw"></i>' + esc(TYPE_LABEL[l.type]) + '</span>' +
      '<h2>' + esc(l.name) + '</h2>' +
      '<p class="where">' + esc(l.city) + ', ' + esc(l.county) + ' County, ' + esc(st) +
        (l.categories.indexOf('upick') > -1 ? '<span class="upick">U-pick</span>' : '') + '</p>' +
      (status ? statusLine(status, 'ostat big') : '<p class="hours big' + (l.hours ? '' : ' callfirst') + '">' +
        esc(l.hours || noHoursText(l)) + '</p>') +
      '<div class="actions">' +
        link('Directions', dirsUrl(l), true) +
        (tel ? '<a class="btn' + (dirsUrl(l) ? '' : ' primary') + '" href="' + esc(tel) + '">Call</a>' : '') +
        link('Website', l.website) + link('Facebook', l.facebook) +
        link('Instagram', l.instagram) + link('TikTok', l.tiktok) +
        (l.email ? '<a class="btn" href="mailto:' + esc(l.email) + '">Email</a>' : '') +
      '</div>' +
      (ready.length ? '<div class="notice ready"><b>Ready this month</b>' + esc(ready.join(', ')) + '</div>' : '') +
      (l.status !== 'live' ? '<div class="notice warn"><b>Unconfirmed</b>We have not confirmed this listing is current. Call or check their page before you drive out.</div>' : '') +
      (l.description ? '<p>' + esc(l.description) + '</p>' : '') +
      '<dl class="cells">' +
        cell('Offers', offers || 'Not listed') +
        cell('Posted hours', l.hours || noHoursText(l), !l.hours) +
        cell('How to buy', (l.how_to_buy || []).join(', ')) +
        cell('Sells at', l.sells_at) +
        cell('Address', exact ? addr : addr + ' (exact location not published)') +
        cell('Phone', l.phone) +
        (l.certified_organic ? cell('Certified', 'USDA Organic') : '') +
      '</dl>' +
      '<p style="font-size:13.5px"><a href="submit.html?id=' + encodeURIComponent(l.id) + '&mode=update">Own this listing or see an error? Send an update.</a></p>' +
      '<p class="fine"><a href="l/' + esc(l.id) + '/">Permanent link</a></p>' +
      '</div>';

    $('#back').addEventListener('click', backToList);
  }

  function backToList() {
    state.active = null;
    history.replaceState(null, '', location.pathname);
    markActive(null);
    $('#panel').innerHTML = PANEL_SHELL;
    wirePanel();
    buildSeason();
    buildFilters();
    viewBounds = visibleBounds();
    renderList(false);
  }

  function update(refit) {
    if (state.active) { backToList(); }
    renderList(refit !== false);
  }

  function resetAll() {
    state.q = ''; state.type = null; state.cats = [];
    state.season = null; state.hidePending = false; state.openNow = false;
    var q = $('#q');
    if (q) { q.value = ''; q.parentElement.classList.remove('has-text'); }
    buildSeason(); buildFilters(); updateFilterMeta(); renderList(true);
  }

  /* --------------------------------------------------------------- chrome */

  function plate(label, attr, val, pressed, cls) {
    return '<button class="plate ' + (cls || '') + '" type="button" ' + attr + '="' + esc(val) +
      '" aria-pressed="' + (pressed ? 'true' : 'false') + '">' + esc(label) + '</button>';
  }

  // Filters button badge (type, categories, show flags) and the Clear-all affordance.
  function updateFilterMeta() {
    var t = $('#filterToggle');
    if (t) {
      var n = (state.type ? 1 : 0) + state.cats.length + (state.openNow ? 1 : 0) + (state.hidePending ? 1 : 0);
      t.innerHTML = 'Filters' + (n ? '<span class="fbadge">' + n + '</span>' : '');
    }
    var c = $('#clearAll');
    if (c) c.hidden = !(state.type || state.cats.length || state.season || state.q || state.openNow || state.hidePending);
  }

  function buildSeason() {
    var el = $('#seasonPlates');
    if (!el) return;
    $('#seasonMonth').textContent = MONTHS[nowParts().month - 1];
    var have = state.monthProducts.filter(function (p) {
      return state.data.some(function (l) { return l.products.indexOf(p) > -1; });
    });
    if (!have.length) {
      el.innerHTML = '';
      $('#seasonLede').textContent = 'Every farm, market and seafood dock we can find.';
      updateFilterMeta();
      return;
    }
    $('#seasonLede').innerHTML = '<b>In season now.</b> Tap one to filter.';
    el.innerHTML = have.map(function (p) { return plate(p, 'data-season', p, state.season === p, 'season'); }).join('');
    el.querySelectorAll('[data-season]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.season = state.season === b.dataset.season ? null : b.dataset.season;
        buildSeason(); update();
      });
    });
    updateFilterMeta();
  }

  function buildFilters() {
    var f = $('#filters');
    if (!f) return;
    f.innerHTML = TYPES.map(function (p) {
      return plate(p[1], 'data-type', p[0], state.type === p[0]);
    }).join('');
    f.querySelectorAll('[data-type]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.type = state.type === b.dataset.type ? null : b.dataset.type;
        buildFilters(); update();
      });
    });
    var sf = $('#showFilters');
    if (sf) {
      var pendingN = state.data.filter(function (l) { return l.status !== 'live'; }).length;
      sf.innerHTML = plate('Open now', 'data-flag', 'open', state.openNow) +
        (pendingN ? plate('Hide ' + pendingN + ' unconfirmed', 'data-flag', 'hide', state.hidePending) : '');
      sf.querySelectorAll('[data-flag]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (b.dataset.flag === 'open') state.openNow = !state.openNow;
          else state.hidePending = !state.hidePending;
          buildFilters(); update();
        });
      });
    }
    buildCats();
  }

  function buildCats() {
    var c = $('#catFilters');
    if (!c) return;
    c.innerHTML = CATS.map(function (p) {
      return plate(p[1], 'data-cat', p[0], state.cats.indexOf(p[0]) > -1);
    }).join('');
    c.querySelectorAll('[data-cat]').forEach(function (b) {
      b.addEventListener('click', function () {
        var v = b.dataset.cat, i = state.cats.indexOf(v);
        if (i > -1) state.cats.splice(i, 1); else state.cats.push(v);
        buildFilters(); update();
      });
    });
    var ol = $('#offerLabel');
    if (ol) ol.textContent = 'What they offer' + (state.cats.length ? ' (' + state.cats.length + ')' : '');
    updateFilterMeta();
  }

  function wireNear() {
    var btn = $('#nearBtn');
    if (!btn) return;
    if (state.near) btn.setAttribute('aria-pressed', 'true');
    btn.addEventListener('click', function () {
      if (state.near) {
        state.near = null;
        btn.setAttribute('aria-pressed', 'false');
        btn.textContent = 'Near me';
        if (hereMarker && map) { map.removeLayer(hereMarker); hereMarker = null; }
        update(false); return;
      }
      if (!navigator.geolocation) { btn.disabled = true; btn.textContent = 'No GPS'; return; }
      btn.textContent = 'Locating';
      navigator.geolocation.getCurrentPosition(function (p) {
        state.near = [p.coords.latitude, p.coords.longitude];
        btn.textContent = 'Near me';
        btn.setAttribute('aria-pressed', 'true');
        hereMarker = L.circleMarker(state.near, {
          radius: 7, color: '#14603e', fillColor: '#14603e', fillOpacity: .9, weight: 2, className: 'here'
        }).addTo(map).bindPopup('You are here');
        if (state.active) backToList();
        if (mapReady()) map.setView(state.near, 11); // moveend re-renders the list in view
        else renderList(false);
      }, function () {
        btn.textContent = 'Location off';
        setTimeout(function () { btn.textContent = 'Near me'; }, 2600);
      }, { timeout: 8000 });
    });
  }

  /* ------------------------------------------------------- the phone sheet */

  // Peek shows search, the season row and the count; middle leaves most of the
  // map visible with a couple of cards; full is for reading.
  var di = 1;
  function detentPx(i) {
    var vh = window.innerHeight;
    return [Math.max(176, vh * 0.22), vh * 0.46, vh * 0.92][i];
  }
  function detentCss(i) { return ['max(176px, 22dvh)', '46dvh', '92dvh'][i]; }
  function sheetIndex() { return di; }
  function setDetent(i) {
    di = Math.max(0, Math.min(2, i));
    document.documentElement.style.setProperty('--sheet', detentCss(di));
    document.documentElement.classList.toggle('sheet-peek', di === 0);
    setTimeout(function () { if (map) map.invalidateSize(); }, 300);
  }

  // The sheet header drags: grab handle, count row, or any bare part of the
  // header. Controls inside it (search, buttons, chips) stay controls. Track the
  // finger live, then snap to the nearest detent. A tap on the grab cycles.
  function wireSheet() {
    var panel = $('#panel');
    if (!panel) return;
    var down = false, moved = false, onHandle = false, startY = 0, startH = 0, pid = null;
    function handle(t) { return !!(t && t.classList && t.classList.contains('grab')); }
    function zone(t) {
      if (!t || !t.closest) return false;
      if (handle(t)) return true;
      if (t.closest('input, button, a, label, select, .plates')) return false;
      return !!t.closest('.phead, .count');
    }
    panel.addEventListener('pointerdown', function (ev) {
      if (!narrow() || !zone(ev.target)) return;
      down = true; moved = false; onHandle = handle(ev.target);
      startY = ev.clientY; startH = panel.offsetHeight; pid = ev.pointerId;
      try { panel.setPointerCapture(pid); } catch (e) {}
    });
    panel.addEventListener('pointermove', function (ev) {
      if (!down) return;
      var dy = ev.clientY - startY;
      if (!moved) { if (Math.abs(dy) < 6) return; moved = true; panel.style.transition = 'none'; }
      ev.preventDefault();
      var h = Math.max(detentPx(0) - 24, Math.min(window.innerHeight * 0.94, startH - dy));
      panel.style.height = h + 'px';
    });
    function end() {
      if (!down) return;
      down = false;
      try { if (pid != null) panel.releasePointerCapture(pid); } catch (e) {}
      pid = null;
      if (!moved) { if (onHandle) setDetent(di >= 2 ? 0 : di + 1); return; }
      moved = false;
      panel.style.transition = '';
      var h = panel.offsetHeight, best = 0, bd = 1e9;
      for (var i = 0; i < 3; i++) {
        var d = Math.abs(detentPx(i) - h);
        if (d < bd) { bd = d; best = i; }
      }
      panel.style.height = '';
      setDetent(best);
    }
    panel.addEventListener('pointerup', end);
    panel.addEventListener('pointercancel', end);
    panel.addEventListener('keydown', function (ev) {
      if (!handle(ev.target)) return;
      if (ev.key === 'ArrowUp') { setDetent(di + 1); ev.preventDefault(); }
      if (ev.key === 'ArrowDown') { setDetent(di - 1); ev.preventDefault(); }
    });
  }

  function wireKey() {
    var b = $('#keyBtn'), stage = $('.stage');
    if (!b || !stage) return;
    b.addEventListener('click', function () {
      var open = !stage.classList.contains('key-open');
      stage.classList.toggle('key-open', open);
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  function wirePanel() {
    var q = $('#q');
    if (q) {
      if (state.q) { q.value = state.q; q.parentElement.classList.add('has-text'); }
      // Typing re-fits the map to the matches so the list and map agree.
      var runSearch = debounce(function () { renderList(true); }, 350);
      q.addEventListener('input', function () {
        state.q = q.value.trim();
        q.parentElement.classList.toggle('has-text', !!state.q);
        updateFilterMeta();
        runSearch();
      });
      q.addEventListener('focus', function () { if (narrow() && di < 2) setDetent(2); });
      $('#clearQ').addEventListener('click', function () {
        q.value = ''; state.q = '';
        q.parentElement.classList.remove('has-text');
        updateFilterMeta(); renderList(true); q.focus();
      });
    }
    var ft = $('#filterToggle');
    if (ft) {
      var fb = $('#filterBlock');
      ft.setAttribute('aria-expanded', state.filtersOpen ? 'true' : 'false');
      if (fb) fb.classList.toggle('open', state.filtersOpen);
      ft.addEventListener('click', function () {
        state.filtersOpen = !state.filtersOpen;
        ft.setAttribute('aria-expanded', state.filtersOpen ? 'true' : 'false');
        if (fb) fb.classList.toggle('open', state.filtersOpen);
        if (state.filtersOpen && narrow() && di < 2) setDetent(2);
      });
    }
    var ca = $('#clearAll');
    if (ca) ca.addEventListener('click', resetAll);
    updateFilterMeta();
    wireNear();
  }

  function showError() {
    $('#plist').innerHTML = '<div class="notice-row alarm"><div class="big">The listings did not load</div>' +
      '<p>Check your connection and reload.</p>' +
      '<button class="btn primary" type="button" onclick="location.reload()">Reload</button></div>';
    $('#count').textContent = 'Offline';
  }

  /* ----------------------------------------------------------------- boot */

  function boot() {
    PANEL_SHELL = $('#panel').innerHTML;
    state.monthProducts = inSeasonProducts();
    setDetent(1);
    wireSheet();
    wireKey();

    fetch('data/listings.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (json) {
        state.data = json.filter(function (l) { return l.lat && l.lng && l.status !== 'retired'; });
        state.data.forEach(function (l) { if (!l.products) l.products = []; if (!l.categories) l.categories = []; });
        initMap();
        buildSeason();
        buildFilters();
        wirePanel();
        renderList(false);
        fitTo(state.data, 11);
        window.addEventListener('resize', debounce(function () {
          if (state.active) return;
          var ae = document.activeElement;
          if (ae && ae.id === 'q') return;
          fitTo(filtered());
        }, 200));

        var id = new URLSearchParams(location.search).get('id');
        if (id) openDetail(id);
      })
      .catch(showError);
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
