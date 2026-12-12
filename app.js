(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const COLORS = { high: '#c62828', medium: '#e07b00', low: '#8a7a00' };
  const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  let map = null, layer = null, roads = [], results = [], run = 0;
  let checks = {};
  try { checks = JSON.parse(localStorage.getItem('blindbend-checks')) || {}; } catch (e) { checks = {}; }
  const keyOf = r => [r.lat.toFixed(4), r.lon.toFixed(4), r.travel].join(',');
  const save = () => { try { localStorage.setItem('blindbend-checks', JSON.stringify(checks)); } catch (e) { status('Could not save on this phone. Download the CSV before closing.'); } };

  if (window.L) {
    map = L.map('map').setView([30.32, 78.03], 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    layer = L.layerGroup().addTo(map);
  } else {
    $('map').hidden = true; $('sketch').hidden = false; $('scan').disabled = true;
  }

  function status(text) { $('status').textContent = text; }

  function number(id, min, max, fallback) {
    const v = parseFloat($(id).value);
    return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  }

  function el(tag, text, cls) {
    const e = document.createElement(tag);
    if (text) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  const mapsLink = (lat, lon) => `https://www.google.com/maps?q=${lat.toFixed(6)},${lon.toFixed(6)}`;

  function show(list, fit) {
    roads = list;
    const opts = { cruise: number('cruise', 20, 120, 60), e: number('bank', 0, 10, 4) / 100 };
    if ($('wet').checked) Object.assign(opts, BlindBend.WET);
    run++;
    results = [];
    for (const road of roads) {
      for (const b of BlindBend.analyse(road.pts, opts).bends) results.push(Object.assign({ road: road.name }, b));
    }
    results = results.map(r => {
      const bankPct = (checks[keyOf(r)] || {}).bankPct;
      return Number.isFinite(bankPct) ? Object.assign(BlindBend.refine(r, { bankPct }, opts), { opts }) : Object.assign(r, { opts });
    });
    render(fit);
    if (roads.some(r => r.real)) addSlopes(run);
  }

  function render(fit) {
    results.sort((a, b) => b.drop - a.drop);
    draw(fit);
    const high = results.filter(r => r.level === 'high').length;
    status(results.length
      ? `${results.length} sign sites found (${high} high priority). Each direction is counted separately.`
      : 'No bend needs a sign at this speed.');
    $('csv').hidden = !results.length;
    $('list').replaceChildren(...results.slice(0, 50).map(card));
  }

  async function addSlopes(mine) {
    const top = results.slice(0, 50);
    if (!top.length) return;
    const pts = top.flatMap(r => [[r.lat, r.lon], [r.approachLat, r.approachLon]]);
    const q = i => pts.map(p => p[i].toFixed(5)).join(',');
    try {
      const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${q(0)}&longitude=${q(1)}`, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error();
      const h = (await res.json()).elevation;
      if (mine !== run) return;
      top.forEach((r, i) => {
        if (r.approachLength < 100) return;
        const grade = (h[2 * i] - h[2 * i + 1]) / r.approachLength;
        results[results.indexOf(r)] = BlindBend.refine(r, { grade, bankPct: (checks[keyOf(r)] || {}).bankPct }, r.opts);
      });
      render(false);
    } catch (e) {
      if (mine === run) status($('status').textContent + ' Slope data unavailable: distances assume a flat road.');
    }
  }

  function reading() {
    return new Promise((resolve, reject) => {
      const got = [];
      const on = e => { const a = e.accelerationIncludingGravity; if (a && a.z !== null) got.push([a.x, a.y, a.z]); };
      window.addEventListener('devicemotion', on);
      setTimeout(() => {
        window.removeEventListener('devicemotion', on);
        if (got.length < 10) return reject(new Error('This phone gave no sensor data.'));
        const m = [0, 1, 2].map(k => got.reduce((s, v) => s + v[k], 0) / got.length);
        if (got.some(v => Math.hypot(v[0] - m[0], v[1] - m[1], v[2] - m[2]) > 0.5)) return reject(new Error('The phone moved. Try again.'));
        if (Math.abs(m[2]) < 9) return reject(new Error('Lay the phone flat on the road surface.'));
        resolve({ x: m[0], y: m[1], z: m[2] });
      }, 2000);
    });
  }

  async function measure(r) {
    try {
      // Ask first: iPhones only allow this straight from the tap, before any dialog.
      if (window.DeviceMotionEvent && DeviceMotionEvent.requestPermission && await DeviceMotionEvent.requestPermission() !== 'granted') return alert('Sensor permission was not given.');
      if (!confirm('Never stand or crouch in traffic. Measure only if the road is closed or clear with a spotter watching. Continue?')) return;
      alert('Lay the phone flat with its TOP pointing along the road. Tap OK and do not touch it for 2 seconds.');
      const a = await reading();
      alert('Turn the phone half a turn (180°) on the same spot. Tap OK and do not touch it.');
      const b = await reading();
      const pct = BlindBend.bankFromReadings(a, b);
      const helps = confirm(`Cross slope ${pct.toFixed(1)}%. Is the INSIDE of the bend lower than the outside? OK = yes, Cancel = no.`);
      checks[keyOf(r)] = Object.assign({}, checks[keyOf(r)], { bankPct: Number((helps ? pct : -pct).toFixed(1)) });
      save();
      results[results.indexOf(r)] = BlindBend.refine(r, { grade: r.grade, bankPct: checks[keyOf(r)].bankPct }, r.opts);
      render(false);
    } catch (e) { alert(e.message); }
  }

  function card(r, i) {
    const c = el('div', '', 'card ' + r.level);
    c.append(el('b', `${i + 1}. ${r.arrive.toFixed(0)} → ${r.advisory} km/h, ${r.dir} bend`));
    c.append(el('small', `${r.road} · direction ${r.travel} · radius about ${r.radius.toFixed(0)} m · ${r.level} priority`));
    const check = checks[keyOf(r)] || {};
    if (r.grade <= -0.02) c.append(el('small', `Downhill approach, about ${(-r.grade * 100).toFixed(0)}% (coarse elevation data).`));
    if (Number.isFinite(check.bankPct)) c.append(el('small', `Measured banking ${check.bankPct}%.`));
    if (r.level === 'none') c.append(el('small', 'With measured banking this bend no longer needs a sign.'));
    c.append(el('div', `Put the sign ${Math.ceil(r.warn / 5) * 5} m before the bend.`));
    if (r.signBeforeRoad) c.append(el('small', 'The sign position is beyond the loaded road. Scan a wider area.'));
    if (r.lowData) c.append(el('small', 'Low map detail here: check the shape on site.'));
    const a = el('a', 'Open sign spot in Maps');
    a.href = mapsLink(r.signLat, r.signLon); a.target = '_blank'; a.rel = 'noopener';
    c.append(a);
    const pick = el('select');
    pick.setAttribute('aria-label', 'Site check result');
    for (const [v, t] of [['', 'Not checked on site'], ['confirmed', 'Checked: sign needed'], ['signed', 'Checked: already signed'], ['no', 'Checked: no problem']]) {
      const o = el('option', t); o.value = v; pick.append(o);
    }
    pick.value = check.status || '';
    pick.onchange = () => { checks[keyOf(r)] = Object.assign({}, checks[keyOf(r)], { status: pick.value }); save(); };
    const btn = el('button', 'Measure banking');
    btn.onclick = () => measure(r);
    c.append(pick, btn);
    return c;
  }

  function draw(fit) {
    if (!map) return sketch();
    layer.clearLayers();
    const bounds = [];
    for (const road of roads) {
      L.polyline(road.pts, { color: '#14201c', weight: 3, opacity: .6 }).addTo(layer);
      bounds.push(...road.pts);
    }
    for (const r of results) {
      L.circleMarker([r.lat, r.lon], { radius: 8, color: COLORS[r.level], fillOpacity: .7 })
        .bindPopup(`${r.arrive.toFixed(0)} → ${r.advisory} km/h`).addTo(layer);
      L.circleMarker([r.signLat, r.signLon], { radius: 4, color: '#14201c', fillColor: '#f4b400', fillOpacity: 1 }).addTo(layer);
    }
    if (fit && bounds.length) map.fitBounds(bounds, { padding: [20, 20] });
  }

  /* Used only when the map library cannot load (offline). */
  function sketch() {
    const svg = $('sketch'), all = roads.flatMap(r => r.pts);
    svg.replaceChildren();
    if (!all.length) return;
    const xy = BlindBend.project(all), xs = xy.map(p => p.x), ys = xy.map(p => p.y);
    const minX = Math.min(...xs), maxY = Math.max(...ys);
    const k = Math.min(370 / (Math.max(...xs) - minX || 1), 270 / (maxY - Math.min(...ys) || 1));
    const at = (lat, lon) => {
      const p = BlindBend.project([all[0], [lat, lon]])[1];
      return [15 + (p.x - minX) * k, 15 + (maxY - p.y) * k];
    };
    const add = (tag, attrs) => {
      const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const key in attrs) e.setAttribute(key, attrs[key]);
      svg.append(e);
    };
    for (const road of roads) add('polyline', { points: road.pts.map(p => at(...p).join(',')).join(' '), fill: 'none', stroke: '#14201c', 'stroke-width': 2 });
    for (const r of results) {
      const [cx, cy] = at(r.lat, r.lon), [sx, sy] = at(r.signLat, r.signLon);
      add('circle', { cx, cy, r: 6, fill: COLORS[r.level], opacity: .75 });
      add('rect', { x: sx - 3, y: sy - 3, width: 6, height: 6, fill: '#f4b400', stroke: '#14201c' });
    }
  }

  async function overpass(query) {
    let last;
    for (const url of SERVERS) {
      try {
        const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error('server answered ' + res.status);
        return await res.json();
      } catch (err) { last = err; }
    }
    throw last;
  }

  $('scan').onclick = async () => {
    if (map.getZoom() < 13) return status('Zoom in further first (a few kilometres across).');
    const b = map.getBounds();
    const box = [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(n => n.toFixed(5)).join(',');
    status('Loading roads from OpenStreetMap…');
    $('scan').disabled = true;
    try {
      const data = await overpass(`[out:json][timeout:25];way["highway"~"^(trunk|primary|secondary|tertiary)$"](${box});out body geom;`);
      const found = BlindBend.stitch(data.elements || []);
      if (!found.length) { status('No main roads in this view.'); return; }
      show(found.map(r => Object.assign(r, { real: true })), false);
    } catch (err) {
      status('Could not load roads (' + err.message + '). Wait a minute and try again.');
    } finally {
      $('scan').disabled = false;
    }
  };

  $('demo').onclick = () => show([{ name: 'Synthetic demo road', pts: demoRoad() }], true);

  $('locate').onclick = () => {
    if (!map || !navigator.geolocation) return status('Location is not available here.');
    navigator.geolocation.getCurrentPosition(
      p => map.setView([p.coords.latitude, p.coords.longitude], 15),
      () => status('Location permission was not given.'));
  };

  $('gpx').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    const pts = BlindBend.parseGPX(await file.text());
    if (pts.length < 5) return status('No track found in that file.');
    show([{ name: file.name, pts, real: true }], true);
    e.target.value = '';
  };

  for (const id of ['cruise', 'bank', 'wet']) $(id).onchange = () => { if (roads.length) show(roads, false); };

  $('csv').onclick = () => {
    const safe = s => '"' + String(s).replace(/^(?=[=+\-@])(?!-?[\d.]+$)/, "'").replace(/"/g, '""') + '"';
    const rows = [['rank', 'road', 'direction', 'bend', 'priority', 'radius_m', 'arrival_kmh', 'advisory_kmh', 'sign_distance_m', 'sign_lat', 'sign_lon', 'check_on_site', 'downhill_pct', 'measured_bank_pct', 'site_result', 'conditions']];
    results.forEach((r, i) => rows.push([i + 1, r.road, r.travel, r.dir, r.level, r.radius.toFixed(0), r.arrive.toFixed(0), r.advisory,
      Math.ceil(r.warn / 5) * 5, r.signLat.toFixed(6), r.signLon.toFixed(6), r.lowData || r.signBeforeRoad ? 'yes' : '',
      r.grade ? (-r.grade * 100).toFixed(1) : '', (checks[keyOf(r)] || {}).bankPct ?? '', (checks[keyOf(r)] || {}).status || '', $('wet').checked ? 'wet (assumed)' : 'dry']));
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(safe).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = 'blind-bend-sign-plan.csv';
    a.click();
  };
})();
