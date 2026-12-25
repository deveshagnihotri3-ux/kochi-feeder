/* Screen, map and Excel files. The calculations are in engine.js. */
(function () {
  "use strict";
  const E = window.Engine, $ = (id) => document.getElementById(id), KD = window.KD;
  const COLS = ["survey_no", "date", "start_time", "origin_place", "origin_lat", "origin_lon", "first_mile_mode", "entry_station", "exit_station", "last_mile_mode", "destination_place", "destination_lat", "destination_lon", "return_same", "purpose", "days_per_week", "weight"];
  const net = new E.Network(KD.network), gaz = new E.Gazetteer(KD.places), stations = KD.stations, byId = Object.fromEntries(stations.map((s) => [s.id, s]));
  const ROUTE_COLOURS = ["#c22f2f", "#1f5fb4", "#7a3fa0", "#a35a00", "#00786c", "#555555"];
  const S = { source: "potential", rows: [], legs: [], issues: [], points: [], nodes: [], plan: null, pickR: null, trains: null, table: null, fileName: "" };

  function h(tag, props, ...kids) { const e = Object.assign(document.createElement(tag), props || {}); kids.flat().forEach((c) => c !== null && c !== undefined && e.append(c)); return e; }
  const fmt = (x, d = 1) => (x === null || x === undefined || !isFinite(x) ? "" : Number(x).toLocaleString("en-IN", { maximumFractionDigits: d }));
  const val = (id) => { const e = $(id), v = Number(e.value); if (e.value === "" || !isFinite(v) || !e.checkValidity()) { const l = document.querySelector(`label[for="${id}"]`).textContent; throw new Error(`Check "${l}": ${e.validationMessage || "enter a number"}`); } return v; };
  const mins = (id) => { const t = E.clock($(id).value); if (t === null) throw new Error("Enter a valid time."); return t; };
  const say = (box, err) => $(box).replaceChildren(h("p", { className: "error", textContent: err.message || String(err) }));
  function table(heads, rows, opt = {}) {
    const t = h("table", null, h("thead", null, h("tr", null, heads.map(([n, c]) => h("th", { className: c || "", textContent: n })))));
    t.append(h("tbody", null, rows.map((r, i) => { const tr = h("tr", null, r.map((c, j) => h("td", { className: heads[j][1] || "" }, c instanceof Node ? c : String(c ?? "")))); if (opt.click) { tr.className = "pick" + (opt.on === i ? " on" : ""); tr.tabIndex = 0; tr.onclick = () => opt.click(i); tr.onkeydown = (e) => { if (e.key === "Enter") opt.click(i); }; } return tr; })));
    return h("div", { className: "table" }, t);
  }

  Object.entries((window.SETTINGS || {}).boxes || {}).forEach(([id, v]) => { if ($(id)) $(id).value = v; });

  /* ---------- map ---------- */
  const map = L.map("map", { zoomSnap: 0.5, preferCanvas: true }).setView([10.02, 76.32], 12);
  const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
  map.attributionControl.addAttribution("KMRL GTFS, Jungle Bus, WorldPop, Open Data Kerala");
  map.createPane("heat").style.zIndex = 350;
  const HEAT = [[255, 255, 178], [254, 204, 92], [253, 141, 60], [240, 59, 32], [189, 0, 38]];
  const line = L.layerGroup().addTo(map), heat = L.layerGroup().addTo(map), areas = L.layerGroup().addTo(map), old = L.layerGroup(), bus = L.layerGroup(), routes = L.layerGroup().addTo(map);
  L.polyline(KD.metroline, { color: "#fff", weight: 7, interactive: false }).addTo(line);
  L.polyline(KD.metroline, { color: "#1c1c1c", weight: 3.5, interactive: false }).addTo(line);
  stations.forEach((s) => L.circleMarker([s.lat, s.lon], { radius: 4.5, color: "#1c1c1c", weight: 2, fillColor: "#fff", fillOpacity: 1 }).bindTooltip(s.name).on("click", () => { if (!placing) { $("station").value = s.id; } }).addTo(line));
  KD.feeders.forEach((f) => L.polyline(f.line, { color: "#1f5fb4", weight: 3, dashArray: "7 5" }).bindTooltip(f.route + " (approximate)").addTo(old));
  KD.busstops.forEach((b) => L.circleMarker([b[1], b[2]], { radius: 2, stroke: false, fillColor: "#444", fillOpacity: 0.7 }).bindTooltip(b[0]).addTo(bus));
  L.control.layers({ "OpenStreetMap": osm, "No background": L.layerGroup() }, { "Demand heatmap": heat, "Demand areas": areas, "Selected feeder routes": routes, "Current KMRL feeders": old, "City bus stops": bus, "Kochi Metro": line }, { collapsed: true }).addTo(map);
  L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);
  const north = L.control({ position: "topleft" }); north.onAdd = () => h("div", { className: "north" }, "N", h("br"), "\u2191"); north.addTo(map);
  const legend = L.control({ position: "bottomright" }); legend.onAdd = () => (legend.box = h("div", { className: "legend" })); legend.addTo(map);
  function drawLegend(sel) {
    const item = (c, t, dot) => h("div", null, h("i", { className: dot ? "dot" : "", style: "background:" + c }), t);
    legend.box.replaceChildren(h("b", { textContent: S.source === "potential" ? "Potential demand (estimate)" : S.source === "sample" ? "Made-up demand" : "Survey demand" }),
      h("div", null, h("i", { style: "background:linear-gradient(90deg,#ffffb2,#fd8d3c,#bd0026);width:70px" }), "low to high"), item("#3b1f5b", "Demand area, size = demand", true), item("#1c1c1c", "Kochi Metro"),
      ...(sel || []).map((c, i) => item(ROUTE_COLOURS[i], `Route ${i + 1} to ${c.end.name}`)));
  }

  let placing = null;
  map.on("click", (ev) => { if (!placing) return; const { row, side } = placing; stopPlacing(); const r = S.rows[row - 2]; r[side + "_lat"] = +ev.latlng.lat.toFixed(6); r[side + "_lon"] = +ev.latlng.lng.toFixed(6); useRows(S.rows, S.source, S.fileName, true); });
  function startPlacing(row, side, text) { placing = { row, side }; document.body.classList.add("placing"); $("source").textContent = `Click the map where "${text}" is. Press Esc to cancel.`; }
  function stopPlacing() { placing = null; document.body.classList.remove("placing"); showSource(); }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && placing) stopPlacing(); });

  /* ---------- step 1 ---------- */
  const trees = {};
  const tree = (id) => trees[id] || (trees[id] = net.dijkstra(net.snap([byId[id].lat, byId[id].lon]).node));
  const nearestByRoad = (p) => { const s = net.snap(p).node; return stations.reduce((b, x) => (tree(x.id).d[s] < b[0] ? [tree(x.id).d[s], x.id] : b), [Infinity, null])[1]; };
  const walkable = (p) => stations.some((s) => E.dist(p, [s.lat, s.lon]) * 1000 <= val("demwalk"));

  function showSource() {
    const t = { potential: "Showing potential demand estimated from open data (population and destinations). It ranks places; it does not count passengers.", sample: "Made-up data for trying the tool. Do not use these results.", survey: `Survey data: ${S.fileName}` }[S.source];
    $("source").textContent = t; $("source").className = "source" + (S.source === "sample" ? " warn" : "");
  }
  function usePotential() {
    S.source = "potential"; S.rows = []; S.legs = []; S.issues = [];
    S.points = KD.potential.flatMap(([a, b, w]) => { const p = [a, b], station = nearestByRoad(p); return [{ p, w: w / 2, dir: "access", station }, { p, w: w / 2, dir: "egress", station }]; });
    refresh();
  }
  function useRows(rows, source, name, keepView) {
    const { legs, issues } = E.legsFromRows(rows, stations, gaz);
    legs.forEach((l) => { if (!l.stationGiven) l.station = nearestByRoad(l.p); });
    Object.assign(S, { rows, source, fileName: name, legs, issues, points: legs }); refresh(keepView);
  }
  function refresh(keepView) {
    S.plan = null; S.table = null; routes.clearLayers(); $("routeout").replaceChildren(); $("ttout").replaceChildren(); $("routeexport").disabled = $("ttexport").disabled = true; fillTimetableRoutes();
    try {
      const used = S.points.filter((q) => !walkable(q.p));
      S.nodes = used.length ? E.demandNodes(used, KD.busstops, { radius: val("demradius") / 1000 }) : [];
      S.nodes.forEach((n) => { n.station = nearestByRoad(n.p); });
      showSource(); drawDemand(used, keepView); listDemand(used);
    } catch (err) { say("odsummary", err); }
  }
  function drawDemand(used, keepView) {
    heat.clearLayers(); areas.clearLayers(); drawLegend();
    if (!S.nodes.length) return;
    const g = E.density(used), cv = h("canvas", { width: g.nx, height: g.ny }), cx = cv.getContext("2d"), im = cx.createImageData(g.nx, g.ny), sorted = Float64Array.from(g.z.filter((v) => v > 0)).sort(), full = sorted[Math.floor(sorted.length * 0.99)];
    for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) { const t = Math.min(1, g.z[y * g.nx + x] / full), q = ((g.ny - 1 - y) * g.nx + x) * 4, i = Math.min(HEAT.length - 2, Math.floor(t * (HEAT.length - 1))), f = t * (HEAT.length - 1) - i; for (let k = 0; k < 3; k++) im.data[q + k] = HEAT[i][k] + (HEAT[i + 1][k] - HEAT[i][k]) * f; im.data[q + 3] = 200 * Math.min(1, t / 0.18); }
    cx.putImageData(im, 0, 0); L.imageOverlay(cv.toDataURL(), g.bounds, { pane: "heat", interactive: false }).addTo(heat);
    const m = S.nodes[0].demand;
    S.nodes.slice(0, 40).reverse().forEach((n) => { const t = h("div", null, h("b", { textContent: `${n.id}. ${n.name}` }), h("br"), `Demand ${fmt(n.demand, 2)}, nearest station ${byId[n.station].name}`); L.circleMarker(n.p, { radius: 4 + 12 * Math.sqrt(n.demand / m), color: "#fff", weight: 1, fillColor: "#3b1f5b", fillOpacity: 0.8 }).bindTooltip(t).addTo(areas); });
    if (!keepView && S.source !== "potential") map.fitBounds(L.latLngBounds(S.nodes.map((n) => n.p)).pad(0.1));
  }
  function listDemand(used) {
    const out = S.legs.length, sum = $("odsummary");
    sum.replaceChildren(S.source === "potential" ? h("p", { textContent: `${S.nodes.length} demand areas. The 40 strongest are on the map.` })
      : h("p", { textContent: `${S.rows.length} survey rows gave ${out} feeder trips. ${out - used.length} start or end within walking distance of a station and are left out. ${S.nodes.length} demand areas remain.` }));
    const doubt = S.legs.filter((l) => l.check && !l.returned), box = $("issues"); box.replaceChildren();
    if (S.issues.length || doubt.length) {
      const btn = (row, side, text) => h("button", { textContent: "Set on map", onclick: () => startPlacing(row, side, text) });
      box.append(h("h3", { textContent: `Places to check (${S.issues.length + doubt.length})` }), h("div", { className: "issues" }, table([["Row", "n"], ["Survey answer"], ["Problem"], [""]], [
        ...S.issues.map((q) => [q.row, q.text, q.problem, q.fix ? btn(q.row, q.side, q.text) : ""]),
        ...doubt.map((l) => [l.row, l.place, `${l.why}; used ${l.how.replace("name: ", "")}`, btn(l.row, l.side, l.place)])])));
    }
    $("demtable").replaceChildren(table([["", "n"], ["Area (nearest bus stop)"], ["Nearest station"], ["Demand", "n"]], S.nodes.slice(0, 25).map((n) => [n.id, n.name, byId[n.station].name, fmt(n.demand, 2)]), { click: (i) => map.setView(S.nodes[i].p, 14) }));
  }

  /* ---------- Excel ---------- */
  function save(name, sheets) {
    const wb = XLSX.utils.book_new();
    for (const [n, rows, widths] of sheets) { const ws = Array.isArray(rows[0]) ? XLSX.utils.aoa_to_sheet(rows) : XLSX.utils.json_to_sheet(rows); const head = Array.isArray(rows[0]) ? rows[0] : Object.keys(rows[0] || {}); ws["!cols"] = widths ? widths.map((w) => ({ wch: w })) : head.map((k) => ({ wch: Math.max(11, String(k).length + 2) })); XLSX.utils.book_append_sheet(wb, ws, n); }
    XLSX.writeFile(wb, name);
  }
  async function readSheet(file, prefer) {
    const wb = XLSX.read(await file.arrayBuffer()), ws = wb.Sheets[wb.SheetNames.find((n) => norm(n) === prefer) || wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(ws, { defval: "" }).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [norm(k), v]))).filter((r) => Object.values(r).some((v) => v !== ""));
  }
  const norm = (k) => String(k).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const stationSheet = () => [["Station names to use"], ...stations.map((s) => [s.name])];
  const settings = () => [["Setting", "Value"], ["Demand source", $("source").textContent], ...[...document.querySelectorAll("#s1 .grid label, #s2 .grid label, #s3 .grid label")].map((l) => { const e = $(l.htmlFor); return [l.textContent, e.selectedOptions ? (e.selectedOptions[0] || {}).textContent || "" : e.value]; }), ["Made on", new Date().toLocaleString("en-IN")]];

  $("odtemplate").onclick = () => save("OD_template.xlsx", [
    ["OD", [COLS], COLS.map((c) => Math.max(12, c.length + 2))],
    ["How to fill", [["Column", "What to enter", "Survey question"],
      ["survey_no", "Survey number", "Top of form"], ["date", "Date of interview", "Top of form"], ["start_time", "Time the trip started, e.g. 08:15", "Not on the form yet: ask it"],
      ["origin_place", "Where the trip started: landmark and locality", "4.1 First mile, From"], ["origin_lat / origin_lon", "From the map pin. You may paste 'lat, lon' into origin_lat alone", "Map pin"],
      ["first_mile_mode", "Walk, Feeder bus, Auto, Two-wheeler ...", "4.1 First mile"], ["entry_station", "Metro station where they boarded", "4.1 Main mode, Kochi Metro, start"], ["exit_station", "Metro station where they got off", "4.1 Main mode, Kochi Metro, end"],
      ["last_mile_mode", "Walk, Feeder bus, Auto ...", "4.1 Last mile"], ["destination_place", "Where the trip ended: landmark and locality", "4.1 Last mile, To"], ["destination_lat / destination_lon", "From the map pin", "Map pin"],
      ["return_same", "Yes if the return trip uses the same route", "4.2"], ["purpose", "Work, Education ...", "Not on the form yet: ask it"], ["days_per_week", "How often this trip is made", "3.1"],
      ["weight", "Leave empty for 1. Later: passengers this interview stands for (station count divided by interviews)", "Calculated"],
      ["", "", ""], ["Privacy", "Do not enter names, phone numbers or exact house addresses. A landmark is enough.", ""]], [24, 70, 34]],
    ["Stations", stationSheet(), [24]]]);
  $("odfile").onchange = async (ev) => {
    const f = ev.target.files[0]; ev.target.value = ""; if (!f) return;
    try {
      const rows = await readSheet(f, "od"); if (!rows.length) throw new Error("The file has no data rows.");
      const need = ["origin_place", "destination_place", "origin_lat", "destination_lat"]; if (!need.some((c) => c in rows[0])) throw new Error("Column names were not recognised. Use the blank template, and keep its first row.");
      useRows(rows, "survey", f.name);
    } catch (err) { say("odsummary", err); }
  };
  $("odsample").onclick = () => {
    let a = 7; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; }, tot = KD.potential.reduce((s, q) => s + q[2], 0);
    const pick = () => { let r = rnd() * tot; for (const q of KD.potential) { r -= q[2]; if (r <= 0) return [+(q[0] + (rnd() - 0.5) * 0.004).toFixed(5), +(q[1] + (rnd() - 0.5) * 0.004).toFixed(5)]; } return [KD.potential[0][0], KD.potential[0][1]]; };
    const rows = Array.from({ length: 300 }, (_, i) => { const o = pick(), d = pick(), t = 420 + Math.floor(rnd() * 780); return { survey_no: "SAMPLE-" + (i + 1), start_time: E.hhmm(t), origin_place: "Made-up place", origin_lat: o[0], origin_lon: o[1], entry_station: byId[nearestByRoad(o)].name, exit_station: byId[nearestByRoad(d)].name, destination_place: "Made-up place", destination_lat: d[0], destination_lon: d[1], return_same: rnd() < 0.7 ? "Yes" : "No", weight: 1 }; });
    useRows(rows, "sample", "made-up data");
  };
  const nodeRows = (nodes) => nodes.map((n) => ({ Area: n.id, "Nearest bus stop": n.name, Latitude: +n.p[0].toFixed(5), Longitude: +n.p[1].toFixed(5), "Nearest station by road": byId[n.station || $("station").value].name, Demand: +n.demand.toFixed(3), "To metro": +n.access.toFixed(3), "From metro": +n.egress.toFixed(3), Records: n.records }));
  $("demexport").onclick = () => {
    if (!S.nodes.length) return say("odsummary", new Error("There is no demand to save."));
    const fixed = S.rows.map((r, i) => { const o = { ...r }; for (const side of ["origin", "destination"]) { const l = S.legs.find((x) => x.row === i + 2 && x.side === side && !x.returned); if (l) { o[side + "_lat"] = l.p[0]; o[side + "_lon"] = l.p[1]; } } return o; });
    save("Demand_areas.xlsx", [["Demand areas", nodeRows(S.nodes)], ...(fixed.length ? [["OD", fixed]] : []), ["Settings", settings(), [44, 60]]]);
  };
  ["demradius", "demwalk"].forEach((id) => ($(id).onchange = () => refresh(true)));

  /* ---------- step 2 ---------- */
  stations.forEach((s) => $("station").append(h("option", { value: s.id, textContent: s.name }))); $("station").value = "KLMT";
  const ord = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");
  $("plan").onclick = () => {
    $("plan").disabled = true; $("routeout").replaceChildren(h("p", { textContent: "Finding routes\u2026" }));
    setTimeout(() => {
      try {
        const st = byId[$("station").value], pts = S.points.filter((q) => q.station === st.id && !walkable(q.p));
        if (!pts.length) throw new Error(`No demand outside walking distance uses ${st.name}. Choose another station.`);
        const nodes = E.demandNodes(pts, KD.busstops, { radius: val("demradius") / 1000 });
        const o = { K: val("k"), maxRoutes: val("maxroutes"), minKm: val("minkm"), maxKm: val("maxkm"), walk: val("walk") / 1000, speed: val("speed"), maxUnserved: val("unserved") / 100, maxShare: val("share") / 100, maxStretch: 1.5, walkZone: val("demwalk") / 1000, maxEnds: E.C.maxRouteEnds };
        if (o.minKm >= o.maxKm) throw new Error("The shortest route must be below the longest route.");
        const t0 = performance.now(), plan = E.planRoutes(net, st, nodes, o); plan.ms = performance.now() - t0;
        if (!plan.cands.length) throw new Error(plan.reason || "No path met the length limits.");
        const total = plan.usable.reduce((s, n) => s + n.demand, 0), have = new Set();
        KD.feeders.forEach((f) => { const l = f.route.startsWith("F1") ? null : f.line; if (l) E.serve(l, plan.usable, o.walk).forEach((_, j) => have.add(j)); });
        Object.assign(plan, { station: st, o, total, now: [...have].reduce((s, j) => s + plan.usable[j].demand, 0) });
        plan.cands.forEach((c) => (c.stops = null)); S.plan = plan;
        // fewest routes that meet the demand limit, or else the fewest within 3% of the best score
        const ok = plan.results.findIndex((r) => r.unservedShare <= o.maxUnserved + 1e-9), best = Math.min(...plan.results.map((r) => r.value)); showRoutes(ok >= 0 ? ok : plan.results.findIndex((r) => r.value <= best * 1.03 + 1e-9)); $("routeexport").disabled = false;
      } catch (err) { S.plan = null; routes.clearLayers(); drawLegend(); fillTimetableRoutes(); $("routeexport").disabled = true; say("routeout", err); }
      $("plan").disabled = false;
    }, 30);
  };
  const stopsOf = (c) => c.stops || (c.stops = E.stopsAlong(c.line, KD.busstops));
  function showRoutes(i) {
    const P = S.plan, res = P.results[i], sel = res.sel.map((j) => P.cands[j]); S.pickR = i; P.sel = sel;
    const out = $("routeout"); out.replaceChildren(
      h("p", { textContent: `${P.usable.length} demand areas use ${P.station.name}. ${P.cands.length} candidate paths were compared. Click a row to see that set of routes.` }),
      table([["Routes", "n"], ["Demand served", "n"], ["Average ride (min)", "n"], ["Score (lower is better)", "n"]], P.results.map((r) => [r.R, fmt(100 * (1 - r.unservedShare), 0) + "%", fmt(r.avgTime), fmt(r.value, S.source === "potential" ? 1 : 0)]), { click: showRoutes, on: i }),
      h("p", { className: "note", textContent: `Current KMRL feeders pass within ${P.o.walk * 1000} m of ${fmt((100 * P.now) / P.total, 0)}% of this station's demand.` }),
      h("h3", { textContent: "Selected routes" }),
      table([[""], ["To"], ["Path"], ["Km", "n"], ["Ride (min)", "n"], ["Demand", "n"]], sel.map((c, j) => [h("b", { textContent: j + 1, style: "color:" + ROUTE_COLOURS[j] }), c.end.name, ord(c.rank) + " shortest", fmt(c.km), fmt((c.km / P.o.speed) * 60, 0), fmt((100 * c.demand) / P.total, 0) + "%"])),
      res.unservedShare > P.o.maxUnserved ? h("p", { className: "note", textContent: `${fmt(100 * res.unservedShare, 0)}% of demand is still unserved, above your ${fmt(100 * P.o.maxUnserved, 0)}% limit. Allow more routes, a longer route or more paths.` }) : null,
      ...sel.map((c, j) => h("details", null, h("summary", { textContent: `Route ${j + 1}: ${stopsOf(c).length} possible stops` }), h("p", { textContent: [P.station.name + " Metro", ...stopsOf(c).map((s) => s.name)].join(", ") }))),
      h("h3", { textContent: "All candidate paths" }),
      table([["To"], ["Path"], ["Km", "n"], ["Demand", "n"]], P.cands.map((c) => [c.end.name, ord(c.rank) + " shortest", fmt(c.km), fmt((100 * c.demand) / P.total, 0) + "%"]), { click: (j) => { preview(P.cands[j]); } }));
    routes.clearLayers();
    sel.forEach((c, j) => { L.polyline(c.line, { color: "#fff", weight: 8, interactive: false }).addTo(routes); });
    sel.forEach((c, j) => { L.polyline(c.line, { color: ROUTE_COLOURS[j], weight: 4.5 }).bindTooltip(`Route ${j + 1}: ${fmt(c.km)} km`).addTo(routes); stopsOf(c).forEach((s) => L.circleMarker(s.p, { radius: 3.5, color: ROUTE_COLOURS[j], weight: 1.5, fillColor: "#fff", fillOpacity: 1 }).bindTooltip(s.name).addTo(routes)); });
    if (!map.hasLayer(routes)) routes.addTo(map);
    map.fitBounds(L.latLngBounds(sel.flatMap((c) => c.line)).pad(0.12)); drawLegend(sel); fillTimetableRoutes();
  }
  let ghost = null; function preview(c) { if (ghost) routes.removeLayer(ghost); ghost = L.polyline(c.line, { color: "#111", weight: 3, dashArray: "3 6" }).addTo(routes); map.fitBounds(L.latLngBounds(c.line).pad(0.15)); }
  $("routeexport").onclick = () => {
    const P = S.plan, sel = P.sel;
    save(`Routes_${P.station.name.replace(/\W+/g, "_")}.xlsx`, [
      ["Selected routes", sel.map((c, j) => ({ Route: j + 1, From: P.station.name + " Metro", To: c.end.name, Path: ord(c.rank) + " shortest", "Length (km)": +c.km.toFixed(2), "Ride time (min)": +((c.km / P.o.speed) * 60).toFixed(1), "Demand served (%)": +((100 * c.demand) / P.total).toFixed(1) }))],
      ["Stops", sel.flatMap((c, j) => [{ Route: j + 1, Order: 0, Stop: P.station.name + " Metro", "Km from station": 0, "Minutes from station": 0, Latitude: P.station.lat, Longitude: P.station.lon }, ...stopsOf(c).map((s, q) => ({ Route: j + 1, Order: q + 1, Stop: s.name, "Km from station": +s.km.toFixed(2), "Minutes from station": +((s.km / P.o.speed) * 60).toFixed(1), Latitude: s.p[0], Longitude: s.p[1] }))])],
      ["All candidate paths", P.cands.map((c) => ({ To: c.end.name, Rank: c.rank, "Length (km)": +c.km.toFixed(2), "Ride time (min)": +((c.km / P.o.speed) * 60).toFixed(1), "Demand served (%)": +((100 * c.demand) / P.total).toFixed(1), Selected: sel.includes(c) ? "Yes" : "" }))],
      ["Number of routes", P.results.map((r) => ({ Routes: r.R, "Demand served (%)": +(100 * (1 - r.unservedShare)).toFixed(1), "Average ride (min)": +r.avgTime.toFixed(2), Score: +r.value.toFixed(3), Method: r.method, "Possible combinations": r.combinations }))],
      ["Demand areas", nodeRows(P.usable).map((r, j) => ({ ...r, "Road km": +P.usable[j].roadKm.toFixed(2), "Served by route": sel.map((c, q) => (c.at.has(j) ? q + 1 : null)).filter(Boolean).join(", ") }))],
      ["Settings", settings(), [44, 60]]]);
  };

  /* ---------- step 3 ---------- */
  function fillTimetableRoutes() {
    const s = $("ttroute"); s.replaceChildren(); $("ttout").replaceChildren(); $("ttexport").disabled = true; S.table = null;
    if (!S.plan || !S.plan.sel) { s.append(h("option", { value: "", textContent: "Find routes first" })); return; }
    S.plan.sel.forEach((c, i) => s.append(h("option", { value: i, textContent: `${i + 1}: ${S.plan.station.name} to ${c.end.name}` }))); setRun();
  }
  function setRun() { const c = S.plan && S.plan.sel && S.plan.sel[$("ttroute").value]; if (c) $("run").value = Math.max(5, Math.round((2 * c.km * 60) / S.plan.o.speed)); }
  $("ttroute").onchange = setRun;
  function trainTimes(st) {
    if (S.trains) {
      const mine = S.trains.rows.filter((r) => r.id === st.id), dep = new Map();
      mine.filter((r) => r.kind === "departure").forEach((r) => (dep.get(r.dir) || dep.set(r.dir, []).get(r.dir)).push(r.t));
      const arr = mine.filter((r) => r.kind === "arrival").map((r) => r.t);
      if (!arr.length) throw new Error(`Your timetable has no arrivals at ${st.name}.`);
      if (!dep.size) throw new Error(`Your timetable has no departures at ${st.name}.`);
      return { arrivals: arr, departs: [...dep.values()] };
    }
    const d = $("day").value, get = (o) => Object.entries(o).filter(([k]) => k.startsWith(d)).map(([, v]) => v); return { arrivals: get(st.arrivals).flat(), departs: get(st.departures) };
  }
  function showTrains() { $("ttsource").textContent = S.trains ? `Train times: ${S.trains.name}` : "Train times: KMRL public GTFS, which expired on 31 December 2025. Load the current timetable before using results."; $("day").disabled = !!S.trains; }
  $("tttemplate").onclick = () => save("Metro_timetable_template.xlsx", [["Timetable", [["station", "type", "direction", "time"], ["Kalamassery", "arrival", "from Aluva", "07:02"], ["Kalamassery", "departure", "towards Tripunithura", "07:02"]], [20, 14, 24, 10]], ["How to fill", [["One row per train at a station. Use one file per day type."], ["type is arrival or departure. direction can be any text, but use the same text for the same direction."], ["time as 07:02. For trains after midnight use 24:10."], ["Delete the two example rows."]], [100]], ["Stations", stationSheet(), [24]]]);
  $("ttfile").onchange = async (ev) => {
    const f = ev.target.files[0]; ev.target.value = ""; if (!f) return;
    try {
      const rows = await readSheet(f, "timetable"), bad = [];
      const out = rows.map((r, i) => { const s = stations.map((x) => [E.similarity(E.norm(r.station), E.norm(x.name)), x]).sort((a, b) => b[0] - a[0])[0], t = E.clock(r.time), kind = /^a/i.test(r.type) ? "arrival" : /^d/i.test(r.type) ? "departure" : null; if (s[0] < 0.6 || t === null || !kind) { bad.push(i + 2); return null; } return { id: s[1].id, t, kind, dir: String(r.direction || "") }; }).filter(Boolean);
      if (!out.length) throw new Error("No usable rows. Use the timetable template."); if (bad.length) throw new Error(`Could not read ${bad.length} rows (first: row ${bad[0]}). Fix them and open the file again.`);
      S.trains = { name: f.name, rows: out }; showTrains(); $("ttout").replaceChildren();
    } catch (err) { say("ttout", err); }
  };
  $("maketable").onclick = () => {
    try {
      const P = S.plan; if (!P || !P.sel) throw new Error("Find and select a route in step 2 first.");
      const route = P.sel[$("ttroute").value], tr = trainTimes(P.station), run = val("run"), mn = val("charge");
      const o = { trains: tr.arrivals, departs: tr.departs, first: mins("first"), last: mins("last"), run, cycle: run + val("layover"), fleet: val("fleet"), change: val("change"), maxGap: val("maxgap"), egress: val("egress"), access: val("access"), peak: E.C.peakFactor, tripCost: val("tripcost"), charge: mn > 0 ? { from: mins("chargefrom"), minutes: mn } : null };
      if (o.last - o.first < 60) throw new Error("The last feeder must be at least an hour after the first."); if (o.egress + o.access <= 0) throw new Error("Enter the number of passengers.");
      const best = E.timetable(o), even = E.evenTimetable(best, o), use = E.assignBuses(best.rows, o), seats = val("seats"); S.table = { best, even, use, o, route, station: P.station };
      const cut = (a, b) => (a > 0 ? `${fmt((100 * (a - b)) / a, 0)}%` : ""), warn = [];
      if (use.late) warn.push(`${use.late} trips have no free bus. Add a bus or lower the charging break.`);
      if (use.uncharged.length) warn.push(`Bus ${use.uncharged.join(", ")} gets no charging break in this period.`);
      if (best.peakLoad > seats) warn.push(`The fullest bus would carry about ${fmt(best.peakLoad, 0)} passengers, above its capacity of ${seats}.`);
      $("ttout").replaceChildren(
        table([[""], ["Equal gaps", "n"], ["Matched to trains", "n"], ["Wait saved", "n"]], [["Average wait, train to feeder (min)", fmt(even.waitToBus), fmt(best.waitToBus), cut(even.waitToBus, best.waitToBus)], ["Average wait, feeder to train (min)", fmt(even.waitToTrain), fmt(best.waitToTrain), cut(even.waitToTrain, best.waitToTrain)], ["Feeder trips", even.trips, best.trips, ""], ["Passengers on fullest bus", fmt(even.peakLoad, 0), fmt(best.peakLoad, 0), ""]]),
        h("p", { className: "note", textContent: "Both timetables use the same number of trips. Waiting at stops along the route is not included. A minus sign means the wait got longer." }),
        ...warn.map((w) => h("p", { className: "error", textContent: w })),
        use.breaks.length ? h("p", { textContent: "Charging: " + use.breaks.map((b) => `bus ${b.bus} ${E.hhmm(b.from)} to ${E.hhmm(b.to)}`).join(", ") }) : null,
        table([["Departs", "n"], ["Bus", "n"], ["Trains met", "n"], ["Average wait", "n"], ["Back", "n"]], best.rows.map((r) => [E.hhmm(r.depart), r.bus, r.trainsMet.map(E.hhmm).join(" "), fmt(r.wait), E.hhmm(r.back)])));
      $("ttexport").disabled = false;
    } catch (err) { S.table = null; $("ttexport").disabled = true; say("ttout", err); }
  };
  $("ttexport").onclick = () => {
    const { best, even, use, station, route } = S.table;
    save(`Feeder_timetable_${station.name.replace(/\W+/g, "_")}.xlsx`, [
      ["Timetable", best.rows.map((r, i) => ({ Trip: i + 1, [`Departs ${station.name}`]: E.hhmm(r.depart), Bus: r.bus, "Gap (min)": r.gap ?? "", "Trains met": r.trainsMet.map(E.hhmm).join(", "), "Average wait from train (min)": r.wait === null ? "" : +r.wait.toFixed(1), "Expected passengers": +r.load.toFixed(1), "Back at station": E.hhmm(r.back), "Average wait for next train (min)": +r.trainWait.toFixed(1) }))],
      ["Comparison", [["", "Equal gaps", "Matched to trains"], ["Route", `${station.name} to ${route.end.name}`, `${station.name} to ${route.end.name}`], ["Average wait, train to feeder (min)", +even.waitToBus.toFixed(2), +best.waitToBus.toFixed(2)], ["Average wait, feeder to train (min)", +even.waitToTrain.toFixed(2), +best.waitToTrain.toFixed(2)], ["Average wait, all passengers (min)", +even.avgWait.toFixed(2), +best.avgWait.toFixed(2)], ["Feeder trips", even.trips, best.trips], ["Equal-gap departures", even.rows.map((r) => E.hhmm(r.depart)).join(", "), ""]], [36, 30, 30]],
      ["Charging", [["Bus", "From", "To"], ...use.breaks.map((b) => [b.bus, E.hhmm(b.from), E.hhmm(b.to)])]], ["Settings", [...settings(), ["Train times", $("ttsource").textContent]], [44, 60]]]);
  };

  /* ---------- tabs ---------- */
  const tabs = [1, 2, 3, 4].map((i) => $("t" + i));
  const open = (i) => tabs.forEach((t, j) => { t.setAttribute("aria-selected", i === j); t.tabIndex = i === j ? 0 : -1; $("s" + (j + 1)).hidden = i !== j; $("source").hidden = i === 3; $("panel").scrollTop = 0; });
  tabs.forEach((t, i) => { t.onclick = () => open(i); t.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = (i + d + tabs.length) % tabs.length; open(n); tabs[n].focus(); } }; });
  open(0); showTrains(); usePotential(); window.AppState = S;
})();
