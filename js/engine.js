/* Calculations for the feeder planning tool. No screen code here, so every
   function can be tested on its own (see tests.html).
   Distances are in km, times in minutes. */
(function (root) {
  "use strict";
  // Values from settings.js, or these if it is missing (tests.html always uses these)
  const C = Object.assign({ peakHours: [[8, 11], [17, 20]], peakFactor: 2, unservedPenalty: 60, heatRadiusKm: 1, maxRouteEnds: 8, stopGapKm: 0.35, firstBusWithin: 10, waitWeight: 2, minTurn: 1, bunchShare: 0.25, simDays: 300, minSaving: 0.02 }, root.SETTINGS);
  const KX = 111.32 * Math.cos((10.03 * Math.PI) / 180), KY = 110.6;
  const dist = (a, b) => Math.hypot((a[0] - b[0]) * KY, (a[1] - b[1]) * KX); // points are [lat, lon]

  /* ---------- road network ---------- */
  class Heap {
    constructor() { this.k = []; this.v = []; }
    get size() { return this.k.length; }
    push(k, v) {
      const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v);
      while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; }
      K[i] = k; V[i] = v;
    }
    pop() {
      const K = this.k, V = this.v, top = [K[0], V[0]], k = K.pop(), v = V.pop(), n = K.length;
      if (n) {
        let i = 0;
        for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; V[i] = V[c]; i = c; }
        K[i] = k; V[i] = v;
      }
      return top;
    }
  }

  class Network {
    constructor(data) {
      const n = data.nodes.length / 2;
      this.pt = Array.from({ length: n }, (_, i) => [data.nodes[2 * i] / 1e5, data.nodes[2 * i + 1] / 1e5]);
      this.adj = Array.from({ length: n }, () => []);
      this.edges = data.edges.map(([a, b, m, g]) => {
        const mid = []; for (let i = 0; i < g.length; i += 2) mid.push([g[i] / 1e5, g[i + 1] / 1e5]);
        return { a, b, km: m / 1000, line: [this.pt[a], ...mid, this.pt[b]] };
      });
      this.edges.forEach((e, i) => { this.adj[e.a].push([e.b, e.km, i]); this.adj[e.b].push([e.a, e.km, i]); });
    }
    snap(p) {
      let best = 0, bd = Infinity;
      for (let i = 0; i < this.pt.length; i++) { const d = dist(p, this.pt[i]); if (d < bd) { bd = d; best = i; } }
      return { node: best, off: bd };
    }
    dijkstra(src) {
      const n = this.pt.length, d = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), via = new Int32Array(n).fill(-1), h = new Heap();
      d[src] = 0; h.push(0, src);
      while (h.size) {
        const [k, u] = h.pop(); if (k > d[u]) continue;
        for (const [v, w, e] of this.adj[u]) if (k + w < d[v]) { d[v] = k + w; prev[v] = u; via[v] = e; h.push(d[v], v); }
      }
      return { d, prev, via };
    }
    trace(tree, t) { // nodes and edges from the tree's source to t
      const nodes = [t], edges = [];
      while (tree.prev[t] >= 0) { edges.push(tree.via[t]); t = tree.prev[t]; nodes.push(t); }
      return { nodes: nodes.reverse(), edges: edges.reverse() };
    }
    line(nodes, edges) {
      const out = [this.pt[nodes[0]]];
      edges.forEach((ei, i) => { const e = this.edges[ei], l = e.a === nodes[i] ? e.line : e.line.slice().reverse(); for (let j = 1; j < l.length; j++) out.push(l[j]); });
      return out;
    }
  }

  function resample(line, step) {
    const out = [line[0]]; let km = 0; const at = [0];
    for (let i = 1; i < line.length; i++) {
      const L = dist(line[i - 1], line[i]), n = Math.max(1, Math.ceil(L / step));
      for (let j = 1; j <= n; j++) { const f = j / n; out.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f]); at.push(km + L * f); }
      km += L;
    }
    return { pts: out, at, km };
  }

  /* Share of path A that runs within ~80 m of path B. Both sides of a divided road count as the same road. */
  const cellKey = (p) => Math.round((p[0] * KY) / 0.06) * 100000 + Math.round((p[1] * KX) / 0.06) % 100000;
  function cover(line) {
    const s = new Set();
    for (const p of resample(line, 0.03).pts) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) s.add(cellKey([p[0] + (i * 0.06) / KY, p[1] + (j * 0.06) / KX]));
    return s;
  }
  function overlap(lineA, coverB) { const P = resample(lineA, 0.03).pts; let n = 0; for (const p of P) if (coverB.has(cellKey(p))) n++; return n / P.length; }

  /* The K shortest clearly different paths from s to t.
     Path 1 is the true shortest path. The others are the shortest paths forced through some other
     junction, kept only if they do not loop and share at most maxShare of their length with each path
     already kept. Without that rule the 2nd to 10th paths differ only by a side street. */
  function kShortest(net, s, t, K, opt = {}) {
    const maxShare = opt.maxShare ?? 0.8, maxStretch = opt.maxStretch ?? 1.5;
    const A = opt.treeS || net.dijkstra(s), B = net.dijkstra(t), best = A.d[t];
    if (!isFinite(best) || s === t) return [];
    const order = [];
    for (let v = 0; v < net.pt.length; v++) { const L = A.d[v] + B.d[v]; if (L <= best * maxStretch + 1e-9) order.push([L, v]); }
    order.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const kept = [], seen = new Set();
    for (const [L, v] of order) {
      if (kept.length >= K) break;
      const a = net.trace(A, v), b = net.trace(B, v), nodes = a.nodes.concat(b.nodes.slice(0, -1).reverse()), edges = a.edges.concat(b.edges.slice().reverse());
      if (new Set(nodes).size !== nodes.length) continue;
      const id = edges.join(); if (seen.has(id)) continue; seen.add(id);
      const line = net.line(nodes, edges);
      if (kept.some((q) => overlap(line, q.cover) > maxShare)) continue;
      kept.push({ km: L, nodes, edges, line, cover: cover(line) });
    }
    return kept;
  }

  /* ---------- step 1: demand from OD rows ---------- */
  const norm = (s) => String(s ?? "").toLowerCase().replace(/\bjn\b\.?|\bjunction\b/g, " junction ").replace(/[^a-z0-9]+/g, " ").trim();
  function similarity(a, b) { // shared letter pairs, 0 to 1
    const g = (s) => { const t = s.replace(/ /g, ""), m = new Map(); for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return [m, Math.max(t.length - 1, 0)]; };
    const [x, nx] = g(a), [y, ny] = g(b); let c = 0; for (const [k, v] of x) c += Math.min(v, y.get(k) || 0); return nx + ny ? (2 * c) / (nx + ny) : 0;
  }
  class Gazetteer {
    constructor(rows) { this.rows = rows.map((r) => ({ name: r[0], p: [r[1], r[2]], n: norm(r[0]) })).filter((r) => r.n); }
    /* near: point used to choose between places that share a name (usually the station on that trip) */
    find(text, near) {
      const q = norm(text); if (!q) return null;
      let c = this.rows.filter((r) => r.n === q), exact = c.length > 0;
      if (!exact) {
        const s = this.rows.map((r) => [similarity(q, r.n), r]).filter((x) => x[0] >= 0.72).sort((x, y) => y[0] - x[0]);
        if (!s.length) return null;
        c = s.filter((x) => x[0] >= s[0][0] - 0.02).map((x) => x[1]);
      }
      if (near) c = c.slice().sort((x, y) => dist(x.p, near) - dist(y.p, near));
      const spread = Math.max(...c.map((r) => dist(r.p, c[0].p)));
      return { p: c[0].p, name: c[0].name, check: !exact || spread > 1.5, why: !exact ? "similar name" : spread > 1.5 ? "several places share this name" : "" };
    }
  }

  const num = (v) => { if (v === "" || v === null || v === undefined) return null; const x = Number(String(v).trim()); return isFinite(x) ? x : null; };
  function readPoint(lat, lon) { // accepts separate columns or "lat, lon" pasted into the first
    let a = num(lat), b = num(lon);
    if (a === null && /^\s*-?\d+(\.\d+)?\s*[, ]\s*-?\d+(\.\d+)?\s*$/.test(String(lat ?? ""))) [a, b] = String(lat).trim().split(/[,\s]+/).map(Number);
    return a === null || b === null ? null : [a, b];
  }
  const inKochi = (p) => p[0] > 9.6 && p[0] < 10.45 && p[1] > 76.0 && p[1] < 76.7;
  function clock(v) { // Excel time fraction, Date or "8:15" to minutes after midnight
    if (v === "" || v === null || v === undefined) return null;
    if (v instanceof Date) return v.getHours() * 60 + v.getMinutes();
    if (typeof v === "number") return v < 2 ? Math.round(v * 1440) : null;
    const m = /^\s*(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?/i.exec(String(v)); if (!m) return null;
    let h = +m[1]; const pm = (m[3] || "").toLowerCase(); if (pm === "pm" && h < 12) h += 12; if (pm === "am" && h === 12) h = 0;
    return h < 28 && +m[2] < 60 ? h * 60 + +m[2] : null;
  }

  /* One survey row gives up to two feeder legs: start place to entry station, and exit station to end place. */
  function legsFromRows(rows, stations, gaz) {
    const st = (name) => { const q = norm(name).replace(/ (metro )?station$| metro$/, ""); if (!q) return null; const s = stations.map((x) => [norm(x.name) === q ? 1 : similarity(q, norm(x.name)), x]).sort((a, b) => b[0] - a[0])[0]; return s[0] >= 0.6 ? s[1] : null; };
    const near = (p) => stations.reduce((b, s) => { const d = dist(p, [s.lat, s.lon]); return d < b[0] ? [d, s] : b; }, [Infinity, null])[1];
    const legs = [], issues = [];
    rows.forEach((r, i) => {
      const row = i + 2, w = num(r.weight) ?? 1, back = /^y/i.test(String(r.return_same ?? ""));
      if (!(w > 0)) { issues.push({ row, field: "weight", text: String(r.weight), problem: "weight must be above 0; row skipped" }); return; }
      const one = (side, dir) => {
        const text = r[side + "_place"], sName = r[dir === "access" ? "entry_station" : "exit_station"], s = st(sName);
        if (sName && !s) issues.push({ row, field: dir === "access" ? "entry_station" : "exit_station", text: String(sName), problem: "station name not recognised" });
        let p = readPoint(r[side + "_lat"], r[side + "_lon"]), how = "coordinates", check = false, why = "";
        if (p && !inKochi(p)) { issues.push({ row, field: side, text: p.join(", "), problem: "coordinates are outside Kochi (are lat and lon swapped?)" }); p = null; }
        if (!p && text) { const g = gaz.find(text, s && [s.lat, s.lon]); if (g) { p = g.p; how = "name: " + g.name; check = g.check; why = g.why; } }
        if (!p) { if (text || sName) issues.push({ row, field: side, text: String(text ?? ""), problem: "place not found", side, dir, fix: true }); return; }
        const base = { row, side, place: String(text ?? ""), p, how, check, why, station: (s || near(p)).id, stationGiven: !!s, w, time: clock(r.start_time), mode: String(r[dir === "access" ? "first_mile_mode" : "last_mile_mode"] ?? "") };
        legs.push({ ...base, dir }); if (back) legs.push({ ...base, dir: dir === "access" ? "egress" : "access", time: null, returned: true });
      };
      one("origin", "access"); one("destination", "egress");
    });
    return { legs, issues };
  }

  /* Merge nearby leg ends into demand nodes, strongest first, and place each node at the nearest bus stop. */
  function demandNodes(points, stops, opt = {}) {
    const R = opt.radius ?? 0.5, cell = 0.5, g = new Map();
    for (const q of points) { const k = Math.floor((q.p[0] * KY) / cell) + "," + Math.floor((q.p[1] * KX) / cell); (g.get(k) || g.set(k, []).get(k)).push(q); }
    const seeds = [...g.values()].map((v) => { const w = v.reduce((s, q) => s + q.w, 0); return { w, p: [v.reduce((s, q) => s + q.p[0] * q.w, 0) / w, v.reduce((s, q) => s + q.p[1] * q.w, 0) / w] }; }).sort((a, b) => b.w - a.w);
    const centres = []; for (const s of seeds) if (!centres.some((c) => dist(c.p, s.p) < R)) centres.push({ p: s.p, members: [] });
    for (const q of points) { let b = null, bd = Infinity; for (const c of centres) { const d = dist(c.p, q.p); if (d < bd) { bd = d; b = c; } } b.members.push(q); }
    return centres.filter((c) => c.members.length).map((c) => {
      const sum = (f) => c.members.filter(f).reduce((s, q) => s + q.w, 0), w = sum(() => true);
      const p = [c.members.reduce((s, q) => s + q.p[0] * q.w, 0) / w, c.members.reduce((s, q) => s + q.p[1] * q.w, 0) / w];
      let name = "", sd = Infinity, sp = p; for (const s of stops) { const d = dist(p, [s[1], s[2]]); if (d < sd) { sd = d; name = s[0]; sp = [s[1], s[2]]; } }
      const useStop = sd <= 0.5;
      return { name: useStop ? name : "near " + name, p: useStop ? sp : p, demand: w, access: sum((q) => q.dir === "access"), egress: sum((q) => q.dir === "egress"), records: c.members.length };
    }).sort((a, b) => b.demand - a.demand).map((n, i) => ({ id: i + 1, ...n }));
  }

  /* Kernel density with a quartic kernel: demand per square km on a regular grid. */
  function density(points, radius = C.heatRadiusKm, step = 0.1) {
    const X = points.map((q) => q.p[1] * KX), Y = points.map((q) => q.p[0] * KY), lo = (a) => a.reduce((m, v) => Math.min(m, v), Infinity) - radius - step, hi = (a) => a.reduce((m, v) => Math.max(m, v), -Infinity) + radius + step;
    const x0 = lo(X), y0 = lo(Y), nx = Math.ceil((hi(X) - x0) / step), ny = Math.ceil((hi(Y) - y0) / step), z = new Float64Array(nx * ny), c = 3 / (Math.PI * radius * radius), n = Math.ceil(radius / step);
    points.forEach((q, i) => {
      const cx = Math.floor((X[i] - x0) / step), cy = Math.floor((Y[i] - y0) / step);
      for (let r = Math.max(0, cy - n); r <= Math.min(ny - 1, cy + n); r++) for (let k = Math.max(0, cx - n); k <= Math.min(nx - 1, cx + n); k++) { const d = ((x0 + (k + 0.5) * step - X[i]) ** 2 + (y0 + (r + 0.5) * step - Y[i]) ** 2) / (radius * radius); if (d < 1) z[r * nx + k] += q.w * c * (1 - d) ** 2; }
    });
    return { z, nx, ny, step, bounds: [[y0 / KY, x0 / KX], [(y0 + ny * step) / KY, (x0 + nx * step) / KX]], max: z.reduce((m, v) => Math.max(m, v), 0) };
  }

  /* ---------- step 2: routes ---------- */
  function serve(line, nodes, walk) { // node index -> km along the route where riders get on or off
    const r = resample(line, 0.05), out = new Map();
    nodes.forEach((n, i) => { let bd = Infinity, at = 0; r.pts.forEach((p, j) => { const d = dist(p, n.p); if (d < bd - 1e-9) { bd = d; at = r.at[j]; } }); if (bd <= walk) out.set(i, at); });
    return out;
  }

  /* Verma & Dhingra (2005): minimise total in-vehicle time, with a 60-minute penalty for each passenger
     left unserved beyond the allowed share. Each node uses its quickest selected route. */
  function objective(sel, cands, nodes, o) {
    let time = 0, served = 0, total = 0;
    nodes.forEach((n, j) => { total += n.demand; let t = Infinity; for (const i of sel) { const x = cands[i].time.get(j); if (x !== undefined && x < t) t = x; } if (t < Infinity) { time += n.demand * t; served += n.demand; } });
    const unserved = total - served, excess = Math.max(0, unserved - o.maxUnserved * total);
    return { value: time + C.unservedPenalty * excess, time, served, total, unservedShare: total ? unserved / total : 0, avgTime: served ? time / served : 0 };
  }
  /* One route per destination: the "selective search" (Case 1) of Verma & Dhingra (2005). A set never holds two paths to the same place. */
  const byEnd = (cands) => { const g = new Map(); cands.forEach((c, i) => (g.get(c.place) || g.set(c.place, []).get(c.place)).push(i)); return [...g.values()]; };
  const countSets = (groups, R) => { const n = [1, ...Array(R).fill(0)]; for (const g of groups) for (let r = R; r > 0; r--) n[r] += n[r - 1] * g.length; return n[R]; }; // number of possible sets of R routes
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function exhaustive(cands, nodes, R, o) {
    const G = byEnd(cands), sel = []; let best = null;
    (function go(k) { if (sel.length === R) { const v = objective(sel, cands, nodes, o); if (!best || v.value < best.value - 1e-9) best = { ...v, sel: sel.slice().sort((x, y) => x - y) }; return; } for (let e = k; e <= G.length - (R - sel.length); e++) for (const i of G[e]) { sel.push(i); go(e + 1); sel.pop(); } })(0);
    return best;
  }
  /* Genetic algorithm with the paper's operators: roulette selection, uniform crossover (0.9), mutation (0.1). */
  function genetic(cands, nodes, R, o) {
    const N = cands.length, rnd = rng(o.seed ?? 1), P = o.pool ?? 120, G = o.generations ?? 150, memo = new Map();
    const fix = (g) => { const s = new Map(), add = (i) => { if (s.size < R && !s.has(cands[i].place)) s.set(cands[i].place, i); }; g.forEach(add); while (s.size < R) add(Math.floor(rnd() * N)); return [...s.values()].sort((a, b) => a - b); };
    const val = (g) => { const k = g.join(); if (!memo.has(k)) memo.set(k, objective(g, cands, nodes, o)); return memo.get(k); };
    let pool = Array.from({ length: P }, () => fix([])), best = null;
    for (let it = 0; it < G; it++) {
      const v = pool.map((g) => val(g).value); pool.forEach((g, i) => { if (!best || v[i] < best.value - 1e-9) best = { ...val(g), sel: g }; });
      const worst = Math.max(...v), fit = v.map((x) => worst - x + 1e-6 + 0.02 * worst), sum = fit.reduce((a, b) => a + b, 0);
      const pick = () => { let r = rnd() * sum; for (let i = 0; i < P; i++) { r -= fit[i]; if (r <= 0) return pool[i]; } return pool[P - 1]; };
      const next = [best.sel];
      while (next.length < P) { const a = pick(), b = pick(); let c = rnd() < 0.9 ? a.map((x, i) => (rnd() < 0.5 ? x : b[i])) : a.slice(); c = c.map((x) => (rnd() < 0.1 ? Math.floor(rnd() * N) : x)); next.push(fix(c)); }
      pool = next;
    }
    return best;
  }

  function planRoutes(net, station, nodes, o) {
    const src = net.snap([station.lat, station.lon]), tree = net.dijkstra(src.node), info = [];
    nodes.forEach((n, j) => { const s = net.snap(n.p); n.roadKm = tree.d[s.node] + src.off + s.off; info[j] = s; });
    const usable = nodes.filter((n) => isFinite(n.roadKm) && n.roadKm <= o.maxKm && dist(n.p, [station.lat, station.lon]) > o.walkZone);
    if (!usable.length) return { usable, cands: [], results: [], reason: "No demand node lies between the walking area and the maximum route length." };
    const mean = usable.reduce((s, n) => s + n.demand, 0) / usable.length;
    let ends = usable.filter((n) => n.demand >= mean && n.roadKm >= o.minKm); // nodes with at least average demand become route ends (Shrivastav & Dhingra 2001)
    if (!ends.length) ends = usable.filter((n) => n.roadKm >= o.minKm);
    if (!ends.length) return { usable, cands: [], results: [], reason: "Every demand node is closer than the minimum route length." };
    ends = ends.slice(0, o.maxEnds);
    const cands = [], onPath = new Set(), total = usable.reduce((s, n) => s + n.demand, 0); // onPath: places on the shortest path to some route end
    const addEnd = (e) => {
      let ok = false; const twin = cands.find((c) => c.place.name === e.name && dist(c.place.p, e.p) < 1), place = twin ? twin.place : e; // two areas with the same stop name within 1 km count as one place
      kShortest(net, src.node, info[nodes.indexOf(e)].node, o.K, { treeS: tree, maxShare: o.maxShare, maxStretch: o.maxStretch }).forEach((p, r) => {
        if (p.km > o.maxKm) return;
        const at = serve(p.line, usable, o.walk), time = new Map([...at].map(([j, km]) => [j, (km / o.speed) * 60]));
        cands.push({ end: e, place, rank: r + 1, km: p.km, line: p.line, at, time, demand: [...at.keys()].reduce((s, j) => s + usable[j].demand, 0) });
        ok = true; if (!r) at.forEach((_, j) => onPath.add(j));
      });
      return ok;
    };
    let count = ends.filter(addEnd).length;
    /* If too much demand is still off every path, the places left out become route ends too, highest demand first.
       Shrivastav & Dhingra (2001) take the remaining places in the same order, but insert them into existing routes. */
    for (const n of usable.filter((q) => q.roadKm >= o.minKm && !ends.includes(q)).sort((x, y) => y.demand - x.demand)) {
      const left = usable.reduce((s, q, j) => s + (onPath.has(j) ? 0 : q.demand), 0);
      if (count >= o.maxEnds || left <= o.maxUnserved * total) break;
      if (!onPath.has(usable.indexOf(n)) && addEnd(n)) count++;
    }
    const results = [], groups = byEnd(cands);
    for (let R = 1; R <= Math.min(o.maxRoutes, groups.length); R++) {
      const all = countSets(groups, R), ex = all <= 60000, b = ex ? exhaustive(cands, usable, R, o) : genetic(cands, usable, R, o);
      results.push({ R, method: ex ? "all combinations checked" : "genetic algorithm", combinations: all, ...b });
    }
    return { usable, cands, results, src };
  }

  /* How many routes one station needs: stop when enough demand is served, or when one more route adds less than minGain of it. */
  function routeCount(results, o) {
    let i = 0; const most = Math.min(o.most, results.length);
    while (i + 1 < most && results[i].unservedShare > o.maxUnserved && results[i].unservedShare - results[i + 1].unservedShare >= o.minGain) i++;
    return i + 1;
  }
  /* Demand carried by each route when several run together. Every place uses its quickest route, so nobody is counted twice. */
  function shareDemand(nodes, sel) {
    const out = sel.map(() => ({ demand: 0, access: 0, egress: 0 }));
    nodes.forEach((n, j) => { let b = -1, t = Infinity; sel.forEach((c, i) => { const x = c.time.get(j); if (x !== undefined && x < t - 1e-9) { t = x; b = i; } }); if (b >= 0) { out[b].demand += n.demand; out[b].access += n.access; out[b].egress += n.egress; } });
    return out;
  }
  /* Fewest buses that keep the longest gap and have room for the passengers of the busy hours. */
  function busesNeeded(o) {
    let w = 0; for (let t = o.first; t < o.last; t++) w += level(t, o.peak);
    const busiest = (Math.max(o.egress, o.access) * o.peak) / w; // passengers a minute in one direction
    return Math.max(o.charge ? 2 : 1, Math.ceil(o.cycle / o.maxGap - 1e-9), Math.ceil((o.cycle * busiest) / o.seats - 1e-9));
  }

  /* Bus stops along a route, in order, at least minGap km apart. */
  function stopsAlong(line, stops, minGap = C.stopGapKm, off = 0.05) {
    const r = resample(line, 0.03), hit = [];
    for (const s of stops) { const p = [s[1], s[2]]; let bd = Infinity, at = 0; for (let i = 0; i < r.pts.length; i++) { const d = dist(r.pts[i], p); if (d < bd) { bd = d; at = r.at[i]; } } if (bd <= off) hit.push({ name: s[0], p, km: at }); }
    hit.sort((a, b) => a.km - b.km); const out = [];
    for (const h of hit) if (h.km >= 0.2 && (!out.length || h.km - out[out.length - 1].km >= minGap)) out.push(h);
    return out;
  }

  /* ---------- step 3: timetable ---------- */
  /* Demand level by time of day; peaks 8 to 11 and 17 to 20 as in the metro DPR. */
  const level = (t, peak) => (C.peakHours.some(([a, b]) => t >= a * 60 && t < b * 60) ? peak : 1);

  const FIRST_SLACK = C.firstBusWithin; // the first bus leaves within this many minutes of the start of service

  /* o: trains (arrival minutes, both directions), departs (one list of departure minutes per direction), first, last, cycle (round trip + layover), run (round trip),
     fleet, change, maxGap, egress, access (passengers a day), peak, tripCost (passenger-minutes), charge {from, minutes} or null */
  function timetable(o) {
    const trains = o.trains.filter((t) => t + o.change >= o.first && t + o.change <= o.last).sort((a, b) => a - b), Lv = (t) => level(t, o.peak);
    if (!trains.length) throw new Error("No trains arrive in this service period.");
    const W = trains.reduce((s, t) => s + Lv(t), 0), ready = trains.map((t) => ({ t, r: t + o.change, w: (o.egress * Lv(t)) / W }));
    let M = 0; for (let t = o.first; t < o.last; t++) M += Lv(t);
    const dirs = o.departs.map((d) => d.slice().sort((a, b) => a - b));
    // average wait for the next train in the rider's own direction, riders split equally between directions
    const nextTrain = (t) => { const w = dirs.map((d) => d.find((q) => q >= t)).filter((q) => q !== undefined).map((q) => q - t); return w.length ? w.reduce((a, b) => a + b, 0) / w.length : 0; };
    // buses charge one after another; each change-over can take up to one gap between buses
    const chargeEnd = o.charge ? o.charge.from + o.fleet * (o.charge.minutes + Math.ceil(o.cycle / Math.max(1, o.fleet - 1))) : 0;
    const busesAt = (t) => (o.charge && t >= o.charge.from - o.cycle && t < chargeEnd ? o.fleet - 1 : o.fleet);
    if (o.charge && o.fleet < 2) throw new Error("Charging during service needs at least 2 buses.");
    const minGap = (t) => Math.max(1, Math.ceil(o.cycle / busesAt(t)));
    const maxGap = Math.max(o.maxGap, ...[o.first, o.charge ? o.charge.from : o.first].map(minGap));
    // running totals by minute, so the cost of any gap is a simple difference
    const top = Math.ceil(o.last) + 1, cn = new Float64Array(top + 1), cs = new Float64Array(top + 1), ca = new Float64Array(top + 1), wt = new Map();
    for (let t = 0, i = 0, n = 0, s = 0, a = 0; t <= top; t++) { for (; i < ready.length && ready[i].r <= t; i++) { n += ready[i].w; s += ready[i].w * ready[i].r; } if (t >= o.first) a += (o.access * Lv(t)) / M; cn[t] = n; cs[t] = s; ca[t] = a; }
    const trainWait = (t) => { if (!wt.has(t)) wt.set(t, nextTrain(t + o.run + o.change)); return wt.get(t); };
    // cost of the passengers who board the bus leaving at t when the previous bus left at u
    const gapCost = (u, t) => {
      const n = cn[t] - cn[u], c = t * n - (cs[t] - cs[u]), acc = ca[t] - ca[u], a = acc * trainWait(t);
      return { egress: c, egressN: n, access: a, accessN: acc, total: c + a };
    };
    gapCost.nextTrain = nextTrain;
    const T = []; for (let t = o.first; t <= o.last; t++) T.push(t);
    const f = new Map(), from = new Map();
    for (const t of T) {
      let b = Infinity, bu = null;
      if (t - o.first <= FIRST_SLACK) { b = gapCost(o.first - 1, t).total + o.tripCost; }
      for (let u = t - maxGap; u <= t - 1; u++) { if (!f.has(u) || t - u < minGap(u)) continue; const c = f.get(u) + gapCost(u, t).total + o.tripCost; if (c < b - 1e-9) { b = c; bu = u; } }
      if (b < Infinity) { f.set(t, b); from.set(t, bu); }
    }
    const lastReady = ready[ready.length - 1].r; let end = null;
    for (const t of T) if (t >= lastReady && f.has(t) && (end === null || f.get(t) < f.get(end))) end = t;
    if (end === null) throw new Error("No feasible timetable. Add a bus, or allow a longer gap between buses.");
    const dep = []; for (let t = end; t !== null; t = from.get(t)) dep.unshift(t);
    gapCost.ready = ready;
    // The search above ignores bus capacity. If riders would be left behind, adjust the departures with capacity included.
    const cap = o.seats || Infinity, full = (d) => { const b = boardRiders(ready, d, cap); let c = b.wait + 60 * b.unserved + d.length * o.tripCost; d.forEach((t, i) => { c += gapCost(i ? d[i - 1] : o.first - 1, t).access; }); return c; };
    const allowed = (d) => d[0] >= o.first && d[0] - o.first <= FIRST_SLACK && d[d.length - 1] >= lastReady && d[d.length - 1] <= o.last && d.every((t, i) => !i || (t - d[i - 1] >= minGap(d[i - 1]) && t - d[i - 1] <= maxGap));
    let plan = dep, adjusted = false;
    if (boardRiders(ready, dep, cap).queued.some((q) => q > 0.5)) { plan = improve(dep, full, allowed, o); adjusted = true; }
    return { ...assess(plan, o, gapCost, trains), minGap: minGap(o.first), maxGap, gapCost, trains, adjusted };
  }

  /* Dou et al. (2017), equations 4 to 9: riders board in order of arrival, up to the bus capacity; the rest wait for the next bus.
     groups: [{ r: minute they reach the bus stop, w: number of riders }] in time order */
  function boardRiders(groups, dep, cap) {
    const left = groups.map((g) => g.w), load = [], waits = [], queued = [];
    for (const d of dep) {
      let v = 0, c = 0, q = 0;
      for (let i = 0; i < groups.length && groups[i].r <= d; i++) { const n = Math.min(left[i], cap - v); if (n > 0) { left[i] -= n; v += n; c += n * (d - groups[i].r); } q += left[i]; }
      load.push(v); waits.push(c); queued.push(q);
    }
    return { load, waits, queued, wait: waits.reduce((a, b) => a + b, 0), unserved: left.reduce((a, b) => a + b, 0) };
  }
  /* Local search: move, add or remove one departure at a time while the cost falls. */
  function improve(dep, cost, allowed, o) {
    let best = dep.slice(), z = cost(best);
    for (let round = 0, better = true; better && round < 25; round++) {
      better = false; const take = (d) => { if (!allowed(d)) return; const c = cost(d); if (c < z - 1e-6) { z = c; best = d; better = true; } };
      for (let i = 0; i < best.length; i++) { for (let s = -6; s <= 6; s++) if (s) { const d = best.slice(); d[i] += s; take(d); } take(best.filter((_, j) => j !== i)); }
      for (let t = o.first; t <= o.last; t++) take([...best, t].sort((a, b) => a - b));
    }
    return best;
  }

  function assess(dep, o, gapCost, trains) {
    const B = boardRiders(gapCost.ready, dep, o.seats || Infinity);
    let eg = 0, egN = 0, ac = 0, acN = 0, peakLoad = 0, prev = o.first - 1; const rows = [];
    dep.forEach((t, i) => {
      const g = gapCost(prev, t), on = B.load[i], w = B.waits[i]; eg += w; egN += on; ac += g.access; acN += g.accessN; peakLoad = Math.max(peakLoad, on, g.accessN);
      const met = trains.filter((q) => q + o.change > prev && q + o.change <= t);
      rows.push({ depart: t, gap: prev < o.first ? null : t - prev, trainsMet: met, lastTrain: met.length ? met[met.length - 1] : null, wait: on > 1e-9 ? w / on : null, load: on, left: B.queued[i], back: t + o.run });
      rows[rows.length - 1].trainWait = gapCost.nextTrain(t + o.run + o.change); prev = t;
    });
    return { rows, leftBehind: Math.max(0, ...B.queued), unserved: B.unserved, trips: dep.length, waitToBus: egN ? eg / egN : 0, waitToTrain: acN ? ac / acN : 0, avgWait: egN + acN ? (eg + ac) / (egN + acN) : 0, peakLoad };
  }
  /* Same number of buses a day at equal gaps: the fair "before" case. */
  function evenTimetable(res, o) {
    const n = res.trips, a = res.rows[0].depart, b = res.rows[n - 1].depart;
    return assess(Array.from({ length: n }, (_, i) => Math.round(a + ((b - a) * i) / Math.max(1, n - 1))), o, res.gapCost, res.trains);
  }
  /* Give every trip a bus; each bus also gets one charging break if charging is on. */
  function assignBuses(rows, o) {
    const bus = Array.from({ length: o.fleet }, (_, i) => ({ id: i + 1, free: -Infinity, charged: !o.charge, trips: 0 })), breaks = []; let late = 0, plug = o.charge ? o.charge.from : 0;
    for (const r of rows) {
      if (o.charge) for (const b of bus.filter((x) => !x.charged).sort((x, y) => x.free - y.free)) {
        const s = Math.max(plug, b.free === -Infinity ? plug : b.free);
        if (r.depart >= s && breaks.length < o.fleet) { b.charged = true; breaks.push({ bus: b.id, from: s, to: s + o.charge.minutes }); b.free = s + o.charge.minutes; plug = b.free; break; }
      }
      const b = bus.slice().sort((x, y) => x.free - y.free || x.id - y.id).filter((x) => x.free <= r.depart).sort((x, y) => x.free - y.free)[0] || bus.slice().sort((x, y) => x.free - y.free)[0];
      if (b.free > r.depart) late++; r.bus = b.id; b.trips++; b.free = Math.max(b.free, r.depart) + o.cycle;
    }
    return { breaks, late, uncharged: bus.filter((b) => !b.charged).map((b) => b.id) };
  }

  /* ---------- step 4: bus bunching ---------- */
  /* Notation follows Xuan, Argote & Daganzo (2011), Transportation Research Part B 45, 1831-1845.
     e = minutes a bus is behind its planned arrival, h = gap to the bus ahead, H = planned gap, d = slack,
     beta = extra stop time caused by each extra minute of gap, sigma = random variation of one link. */

  /* Kernel of each rule, eqs 5, 6, 7 and 15: e(next stop) = f0 e(this bus) + f1 e(bus ahead) + noise */
  const kernel = (rule, x, beta) => ({ none: [1 + beta, -beta], schedule: [0, 0], headway: [1 - x, x], simple: [x, 0] })[rule];
  /* Spread of lateness, gaps and holding after many stops, eqs 11, 13 and 14 (sums over j self-convolutions). */
  function spread(rule, x, beta, sigma, stops = 300) {
    const [f0, f1] = kernel(rule, x, beta); let k = [1], e2 = 0, h2 = 0, d2 = 0; const at = (a, i) => a[i] || 0;
    for (let j = 0; j < stops; j++) {
      const n = Array.from({ length: k.length + 1 }, (_, i) => f0 * at(k, i) + f1 * at(k, i - 1));
      for (let i = 0; i <= k.length; i++) { e2 += at(k, i) ** 2; h2 += (at(k, i) - at(k, i - 1)) ** 2; d2 += ((1 + beta) * at(k, i) - beta * at(k, i - 1) - at(n, i)) ** 2; }
      k = n; if (f1 === 0 && Math.abs(k[0]) < 1e-9) break;
    }
    return { late: sigma * Math.sqrt(e2), gap: sigma * Math.sqrt(h2), hold: sigma * Math.sqrt(d2) };
  }
  /* Smallest slack that keeps the spread of lateness at or below se, eqs 15g and 15h. */
  function simpleControl(se, beta, sigma) { const f0 = Math.sqrt(1 - (sigma / se) ** 2); return { f0, slack: 3 * se * Math.sqrt((1 + beta - f0) ** 2 + beta ** 2) }; }

  /* One day. L.stops[i]: { link: minutes from the previous point, board: riders per minute at time t, alight: share of riders getting off }
     ctl: { rule, x, on: [true if buses can be held at stop i], slack: [minutes] }; noise(n, i, mean) gives the actual link time. */
  function runDay(L, ctl, noise) {
    const S = L.stops.length, days = [], back = {}; let before = null, planBefore = null;
    for (let n = 0; n < L.trips.length; n++) {
      const T = L.trips[n], prevBus = back[T.bus];
      let dep = T.depart; if (prevBus !== undefined) dep = Math.max(dep, prevBus + L.minTurn + (T.charge || 0)); if (before) dep = Math.max(dep, before.dep[0]);
      const riders = L.riders(before ? before.dep[0] : T.depart - T.gap, dep), plannedRiders = L.riders(T.depart - T.gap, T.depart);
      const day = { arr: [dep], dep: [dep], hold: [0], gap: [before ? dep - before.dep[0] : T.gap], riders, boarded: [0] }, plan = [T.depart]; let p = T.depart, a = dep;
      for (let i = 0; i < S; i++) {
        const s = L.stops[i]; a = day.dep[i] + noise(n, i, s.link); p += s.link; if (before) a = Math.max(a, before.arr[i + 1]); plan.push(p);
        const rate = s.board(p), beta = rate * L.boardTime, H = T.gap, h = before ? a - before.arr[i + 1] : H, e = a - p, eb = before ? before.arr[i + 1] - planBefore[i + 1] : e;
        let D = 0; const d = ctl.on[i] ? ctl.slack[i] : 0;
        if (ctl.on[i]) { if (ctl.rule === "headway") D = d - (ctl.x + beta) * (h - H); else D = d - ((1 + beta - (ctl.rule === "simple" ? ctl.x : 0)) * e - beta * eb); D = Math.max(0, D); }
        day.arr.push(a); day.hold.push(D); day.gap.push(h); day.boarded.push(rate * h); day.dep.push(a + beta * h + riders * s.alight * L.alightTime + D);
        p += beta * H + plannedRiders * s.alight * L.alightTime + d;
      }
      day.end = day.dep[S] + noise(n, S, L.lastLink); if (before) day.end = Math.max(day.end, before.end); day.planEnd = p + L.lastLink; day.plan = plan; back[T.bus] = day.end; days.push(day); before = day; planBefore = plan;
    }
    return days;
  }

  /* Average results over many simulated days. */
  function measure(L, ctl, seeds) {
    const m = { bunched: 0, seen: 0, late: 0, trips: 0, wStop: 0, nStop: 0, wBus: 0, nBus: 0, wTrain: 0, ride: 0, g1: 0, g2: 0, hold: 0 }, runs = [], perDay = [];
    for (const seed of seeds) {
      const D = runDay(L, ctl, noiseFor(L, seed)); let b = 0, c = 0;
      D.forEach((q, n) => {
        const T = L.trips[n]; m.trips++; if (q.dep[0] - T.depart > 2) m.late++; runs.push(q.end - q.dep[0]); q.hold.forEach((x) => (m.hold += x));
        L.groups(n ? D[n - 1].dep[0] : T.depart - T.gap, q.dep[0], (r, w) => { m.wBus += w * (q.dep[0] - r); m.nBus += w; });
        let on = 0; L.stops.forEach((s, i) => { const k = i + 1, w = q.boarded[k]; m.wStop += (w * q.gap[k]) / 2; m.nStop += w; m.ride += w * (q.end - q.arr[k]) + q.riders * s.alight * (q.arr[k] - q.dep[0]); on += w; if (n) { c++; m.g1 += q.gap[k] / T.gap; m.g2 += (q.gap[k] / T.gap) ** 2; if (q.gap[k] < C.bunchShare * T.gap) b++; } });
        m.wTrain += on * L.trainWait(q.end);
      });
      m.bunched += b; m.seen += c; perDay.push([c ? b / c : 0, seed]);
    }
    runs.sort((a, b) => a - b); const pct = (p) => runs[Math.min(runs.length - 1, Math.floor(p * runs.length))], pax = m.nStop + m.nBus, g = m.seen ? m.g1 / m.seen : 1;
    return { bunched: m.seen ? m.bunched / m.seen : 0, late: m.late / m.trips, waitStop: m.nStop ? m.wStop / m.nStop : 0, waitBus: m.nBus ? m.wBus / m.nBus : 0, waitTrain: m.nStop ? m.wTrain / m.nStop : 0, ride: pax ? m.ride / pax : 0,
      cv: m.seen ? Math.sqrt(Math.max(0, m.g2 / m.seen - g * g)) / g : 0, hold: m.hold / m.trips, run: runs.reduce((a, b) => a + b, 0) / runs.length, run85: pct(0.85), score: pax ? (C.waitWeight * (m.wStop + m.wBus + m.wTrain) + m.ride) / pax : 0, perDay };
  }
  const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  /* Log-normal link times, as in Shen et al. (2024). cvTrip is an addition to the papers: a jam that slows a whole trip.
     The same seed gives the same traffic to every rule, so the comparison is fair. */
  function noiseFor(L, seed) { const r = rng(seed * 7919 + 13), s = Math.sqrt(Math.log(1 + L.cv * L.cv)), W = L.stops.length + 1, z = Array.from({ length: L.trips.length * W }, () => gauss(r)); const q = Math.sqrt(Math.log(1 + (L.cvTrip || 0) ** 2)), trip = L.trips.map(() => Math.exp(q * gauss(r) - (q * q) / 2)); return (n, i, mean) => mean * trip[n] * Math.exp(s * z[n * W + i] - (s * s) / 2); }

  /* Build the route loop from a timetable. o: rows, breaks, ready (metro riders), stopsKm, km, travel (average round trip, minutes),
     access, peak, first, last, change, nextTrain, boardSec, alightSec, cv */
  function loop(o) {
    const out = o.stopsKm.length ? o.stopsKm : [o.km], m = out.length, at = [...out, ...out.slice(0, -1).reverse().map((k) => 2 * o.km - k)], S = at.length, nBack = m;
    let M = 0; for (let t = o.first; t < o.last; t++) M += level(t, o.peak);
    const riders = (u, t) => { let n = 0; for (const q of o.ready) if (q.r > u && q.r <= t) n += q.w; return n; }, daily = o.ready.reduce((a, q) => a + q.w, 0);
    const dwell = (o.access * o.boardSec + daily * o.alightSec) / 60 / Math.max(1, o.rows.length), drive = o.travel - dwell; if (drive <= 0) throw new Error("The round trip time is too short for this many passengers.");
    const link = (i) => (drive * (at[i] - (i ? at[i - 1] : 0))) / (2 * o.km), gap0 = o.rows.length > 1 ? o.rows[1].depart - o.rows[0].depart : 30, last = {};
    const trips = o.rows.map((r, i) => { const b = o.breaks.find((x) => x.bus === r.bus && x.to <= r.depart && (last[r.bus] === undefined || last[r.bus] < x.from)); last[r.bus] = r.depart; return { depart: r.depart, bus: r.bus, gap: i ? r.depart - o.rows[i - 1].depart : gap0, charge: b ? b.to - b.from : 0 }; });
    return { trips, km: at, stops: at.map((_, i) => ({ link: link(i), board: i >= m - 1 ? (t) => (o.access * level(t, o.peak)) / M / nBack : () => 0, alight: i < m ? 1 / m : 0 })), lastLink: (drive * (2 * o.km - at[S - 1])) / (2 * o.km), far: m - 1,
      riders, groups: (u, t, f) => { for (const q of o.ready) if (q.r > u && q.r <= t) f(q.r, q.w); }, trainWait: (t) => o.nextTrain(t + o.change), boardTime: o.boardSec / 60, alightTime: o.alightSec / 60, minTurn: C.minTurn, cv: o.cv, cvTrip: o.cvTrip || 0, beta: ((o.access / M / nBack) * o.boardSec) / 60 };
  }

  /* Try each rule with different slack, strength and spacing of holding stops; keep the best of each on test days, then judge them on new days. */
  function bunching(L) {
    const S = L.stops.length, sigma = (L.cv * L.stops.reduce((a, s) => a + s.link, 0)) / S, seeds = (from, n) => Array.from({ length: n }, (_, i) => from + i), test = seeds(1, 40), fresh = seeds(100001, C.simDays);
    const make = (rule, x, N, z) => { const b = N * L.beta, s = sigma * Math.sqrt(N + N * (N - 1) * L.beta), slack = z * spread(rule, x, b, s, 120).hold; return { rule, x, N, z, on: L.stops.map((_, i) => (i + 1) % N === 0), slack: L.stops.map((_, i) => ((i + 1) % N === 0 ? slack : 0)) }; };
    const none = { rule: "none", x: 0, N: 0, z: 0, on: L.stops.map(() => false), slack: L.stops.map(() => 0) }, every = [...new Set([1, 2, 3, L.far + 1])].filter((n) => n >= 1 && n <= S), out = [{ ctl: none, ...measure(L, none, fresh) }];
    for (const [rule, xs] of [["schedule", [0]], ["headway", [0.2, 0.5]], ["simple", [0.3, 0.6, 0.8]]]) {
      let best = null; for (const x of xs) for (const N of every) for (const z of [0, 0.5, 1, 2, 3]) { const c = make(rule, x, N, z), v = measure(L, c, test).score; if (!best || v < best.v - 1e-9) best = { v, c }; }
      out.push({ ctl: best.c, ...measure(L, best.c, fresh) });
    }
    let pick = 0; out.forEach((q, i) => { if (i && q.score < out[0].score * (1 - C.minSaving) && q.score < out[pick].score) pick = i; }); // holding must be worth the trouble
    return { results: out, pick, sigma, beta: L.beta };
  }

  const hhmm = (t) => { if (t === null || t === undefined) return ""; t = Math.round(t); return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"); };
  root.Engine = { C, dist, Network, resample, overlap, cover, kShortest, norm, similarity, Gazetteer, readPoint, clock, legsFromRows, demandNodes, density, serve, objective, exhaustive, genetic, planRoutes, routeCount, shareDemand, busesNeeded, stopsAlong, timetable, evenTimetable, assignBuses, boardRiders, spread, simpleControl, runDay, measure, noiseFor, loop, bunching, rng, gauss, hhmm, level, byEnd, countSets };
})(typeof window !== "undefined" ? window : globalThis);
