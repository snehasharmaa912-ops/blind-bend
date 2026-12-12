/* Blind Bend analysis engine. No dependencies; runs in the browser and in Node. */
(function (root) {
  'use strict';
  const DEFAULTS = {
    cruise: 60,      // km/h riders travel on open stretches (measure locally if you can)
    e: 0.04,         // superelevation (banking). ASSUMED: maps do not record it
    f: 0.15,         // side friction, IRC design value
    fBrake: 0.35,    // longitudinal friction
    reaction: 2.5,   // s
    accel: 1.0,      // m/s^2, speed regained after a bend. Assumption
    step: 10,        // m, resampling interval
    window: 2,       // samples each side used to fit a circle
    minDrop: 5       // km/h, smaller speed drops are ignored
  };
  const RAD = Math.PI / 180, EARTH = 6371000;

  function project(pts) {
    const lat0 = pts[0][0], lon0 = pts[0][1], k = Math.cos(lat0 * RAD);
    return pts.map(p => ({ x: (p[1] - lon0) * RAD * EARTH * k, y: (p[0] - lat0) * RAD * EARTH }));
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function cumulative(xy) {
    const s = [0];
    for (let i = 1; i < xy.length; i++) s.push(s[i - 1] + dist(xy[i - 1], xy[i]));
    return s;
  }

  function resample(pts, step) {
    const xy = project(pts), s = cumulative(xy), total = s[s.length - 1], out = [];
    let j = 0;
    for (let d = 0; d <= total; d += step) {
      while (j < s.length - 2 && s[j + 1] < d) j++;
      const len = s[j + 1] - s[j] || 1, t = (d - s[j]) / len;
      out.push({
        s: d,
        x: xy[j].x + t * (xy[j + 1].x - xy[j].x),
        y: xy[j].y + t * (xy[j + 1].y - xy[j].y),
        lat: pts[j][0] + t * (pts[j + 1][0] - pts[j][0]),
        lon: pts[j][1] + t * (pts[j + 1][1] - pts[j][1])
      });
    }
    return out;
  }

  /* Signed radius of the circle through a, b, c. Positive = left turn. */
  function radius(a, b, c) {
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(cross) < 1e-6) return Infinity;
    return (dist(a, b) * dist(b, c) * dist(a, c)) / (2 * cross);
  }

  const safeSpeed = (R, o) => Math.sqrt(127 * R * (o.e + o.f));

  function warningDistance(v1, v2, o) {
    const a = v1 / 3.6, b = v2 / 3.6;
    return a * o.reaction + Math.max(0, a * a - b * b) / (2 * 9.81 * o.fBrake);
  }

  const median = a => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };

  function findBends(samples, o) {
    const w = o.window, bends = [];
    let cur = null;
    for (let i = w; i < samples.length - w; i++) {
      const R = radius(samples[i - w], samples[i], samples[i + w]);
      const tight = safeSpeed(Math.abs(R), o) < o.cruise - o.minDrop;
      const dir = R > 0 ? 'left' : 'right';
      if (tight && cur && cur.dir === dir && samples[i].s - cur.end <= 3 * o.step) {
        cur.end = samples[i].s; cur.radii.push(Math.abs(R));
      } else if (tight) {
        cur = { dir, start: samples[i].s, end: samples[i].s, radii: [Math.abs(R)] };
        bends.push(cur);
      }
    }
    return bends
      .filter(b => b.radii.length >= 2)
      .map(b => {
        const sharp = [...b.radii].sort((x, y) => x - y).slice(0, Math.max(2, Math.ceil(b.radii.length / 2)));
        const R = median(sharp);
        return { dir: b.dir, start: b.start, end: b.end, radius: R, safe: safeSpeed(R, o) };
      });
  }

  const at = (samples, s, o) => samples[Math.max(0, Math.min(samples.length - 1, Math.round(s / o.step)))];

  const levelOf = (drop, o) => drop >= 25 ? 'high' : drop >= 12 ? 'medium' : drop >= o.minDrop ? 'low' : 'none';

  /* Walk the road in one direction, tracking the speed a rider can have on arrival. */
  function plan(pts, o) {
    const samples = resample(pts, o.step);
    if (samples.length < 2 * o.window + 1) return { samples, bends: [] };
    const original = cumulative(project(pts));
    let prev = null;
    const out = [];
    for (const b of findBends(samples, o)) {
      let arrive = o.cruise;
      if (prev) {
        const gap = Math.max(0, b.start - prev.end), v = prev.exit / 3.6;
        arrive = Math.min(o.cruise, Math.sqrt(v * v + 2 * o.accel * gap) * 3.6);
      }
      prev = { end: b.end, exit: Math.min(arrive, b.safe) };
      const drop = arrive - b.safe;
      if (drop < o.minDrop) continue;
      const advisory = Math.max(10, Math.floor(b.safe / 5) * 5);
      const warn = warningDistance(arrive, advisory, o);
      const nodes = original.filter(s => s >= b.start - o.step && s <= b.end + o.step).length;
      const p = at(samples, b.start, o), sign = at(samples, b.start - warn, o);
      const before = Math.min(200, b.start), ap = at(samples, b.start - before, o);
      out.push({
        approachLat: ap.lat, approachLon: ap.lon, approachLength: before,
        pointBefore: d => at(samples, b.start - d, o),
        dir: b.dir, start: b.start, end: b.end, radius: b.radius,
        arrive, safe: b.safe, advisory, drop, warn,
        level: levelOf(drop, o),
        lowData: nodes < 3,
        signBeforeRoad: b.start - warn < 0,
        lat: p.lat, lon: p.lon, signLat: sign.lat, signLon: sign.lon
      });
    }
    return { samples, bends: out };
  }

  const WET = { f: 0.10, fBrake: 0.25 }; // ASSUMED wet-road friction, not measured

  /* Recompute one bend with a measured banking (%) and/or an approach grade (negative = downhill). */
  function refine(bend, extra, opts) {
    const o = Object.assign({}, DEFAULTS, opts);
    const e = Number.isFinite(extra.bankPct) ? extra.bankPct / 100 : o.e;
    // Only downhill is applied: an uphill estimate must never shorten a warning.
    const grade = Number.isFinite(extra.grade) ? Math.max(-0.12, Math.min(0, extra.grade)) : 0;
    const safe = safeSpeed(bend.radius, { e: Math.max(e, 0.02 - o.f), f: o.f });
    const advisory = Math.max(10, Math.floor(safe / 5) * 5);
    const drop = bend.arrive - safe;
    const warn = warningDistance(bend.arrive, advisory, Object.assign({}, o, { fBrake: o.fBrake + grade }));
    const sign = bend.pointBefore(warn);
    return Object.assign({}, bend, {
      safe, advisory, drop, warn, grade, level: levelOf(drop, o),
      signBeforeRoad: bend.start - warn < 0, signLat: sign.lat, signLon: sign.lon
    });
  }

  /* Banking from two gravity readings with the phone flat, turned 180 degrees between them.
     Turning the phone cancels sensor bias and camera-bump tilt. */
  function bankFromReadings(a, b) {
    const g = (Math.hypot(a.x, a.y, a.z) + Math.hypot(b.x, b.y, b.z)) / 2;
    // x only (phone's top points along the road), so the road's up/down slope is ignored.
    const s = Math.min(0.99, Math.abs(a.x - b.x) / 2 / g);
    return 100 * s / Math.sqrt(1 - s * s);
  }

  /* Both directions of travel, worst first. */
  function analyse(pts, opts) {
    const o = Object.assign({}, DEFAULTS, opts);
    const clean = pts.filter((p, i) => Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
      (i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]));
    if (clean.length < 2) return { length: 0, bends: [] };
    const a = plan(clean, o), b = plan([...clean].reverse(), o);
    const tag = (r, travel) => r.bends.map(x => Object.assign({ travel }, x));
    return {
      length: cumulative(project(clean)).pop(),
      bends: tag(a, 'A to B').concat(tag(b, 'B to A')).sort((x, y) => y.drop - x.drop)
    };
  }

  /* Join OSM ways that share an end node and the same road number or name. */
  function stitch(elements) {
    const groups = new Map();
    for (const w of elements) {
      if (w.type !== 'way' || !w.geometry || !w.nodes || (w.tags || {}).junction === 'roundabout') continue;
      const t = w.tags || {}, key = t.ref || t.name || 'way ' + w.id;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ ids: [...w.nodes], pts: w.geometry.map(g => [g.lat, g.lon]) });
    }
    const roads = [];
    for (const [name, ways] of groups) {
      while (ways.length) {
        const c = ways.pop();
        let joined = true;
        while (joined) {
          joined = false;
          for (let i = 0; i < ways.length; i++) {
            const w = ways[i], head = c.ids[0], tail = c.ids[c.ids.length - 1];
            const first = w.ids[0], last = w.ids[w.ids.length - 1];
            const flip = () => { w.ids.reverse(); w.pts.reverse(); };
            if (first === tail || last === tail) {
              if (last === tail) flip();
              c.ids = c.ids.concat(w.ids.slice(1)); c.pts = c.pts.concat(w.pts.slice(1));
            } else if (last === head || first === head) {
              if (first === head) flip();
              c.ids = w.ids.slice(0, -1).concat(c.ids); c.pts = w.pts.slice(0, -1).concat(c.pts);
            } else continue;
            ways.splice(i, 1); joined = true; break;
          }
        }
        roads.push({ name, pts: c.pts });
      }
    }
    return roads;
  }

  function parseGPX(text) {
    const out = [], re = /<(?:trkpt|rtept)\b([^>]*)>/g;
    let m;
    while ((m = re.exec(text))) {
      const lat = /\blat\s*=\s*["']([^"']+)/.exec(m[1]), lon = /\blon\s*=\s*["']([^"']+)/.exec(m[1]);
      if (lat && lon) out.push([Number(lat[1]), Number(lon[1])]);
    }
    return out;
  }

  const api = { refine, bankFromReadings, WET, DEFAULTS, analyse, safeSpeed, warningDistance, stitch, parseGPX, radius, project };
  if (typeof module !== 'undefined') module.exports = api; else root.BlindBend = api;
})(this);
