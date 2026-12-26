/* Screen, map and Excel files. The calculations are in engine.js. */
(function () {
  "use strict";
  const E = window.Engine, $ = (id) => document.getElementById(id), KD = window.KD;
  const COLS = ["survey_no", "date", "start_time", "origin_place", "origin_lat", "origin_lon", "first_mile_mode", "entry_station", "exit_station", "last_mile_mode", "destination_place", "destination_lat", "destination_lon", "return_same", "purpose", "days_per_week", "weight"];
  const net = new E.Network(KD.network), gaz = new E.Gazetteer(KD.places), stations = KD.stations, byId = Object.fromEntries(stations.map((s) => [s.id, s]));
  const ROUTE_COLOURS = ["#c22f2f", "#1f5fb4", "#7a3fa0", "#a35a00", "#00786c", "#555555"];
  const S = { source: "potential", rows: [], legs: [], issues: [], points: [], nodes: [], plan: null, pickR: null, trains: null, table: null, fileName: "" };

  function h(tag, props, ...kids) { const e = Object.assign(document.createElement(tag), props || {}); kids.flat().forEach((c) => c !== null && c !== undefined && e.append(c)); return e; }
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined)); // skips parts that do not apply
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
  const line = L.layerGroup().addTo(map), heat = L.layerGroup().addTo(map), areas = L.layerGroup().addTo(map), old = L.layerGroup(), bus = L.layerGroup(), jetty = L.layerGroup(), water = L.layerGroup().addTo(map), routes = L.layerGroup().addTo(map), full = L.layerGroup();
  L.polyline(KD.metroline, { color: "#fff", weight: 7, interactive: false }).addTo(line);
  L.polyline(KD.metroline, { color: "#1c1c1c", weight: 3.5, interactive: false }).addTo(line);
  stations.forEach((s) => L.circleMarker([s.lat, s.lon], { radius: 4.5, color: "#1c1c1c", weight: 2, fillColor: "#fff", fillOpacity: 1 }).bindTooltip(s.name).on("click", () => { if (!placing) { $("station").value = s.id; } }).addTo(line));
  KD.feeders.forEach((f) => L.polyline(f.line, { color: "#1f5fb4", weight: 3, dashArray: "7 5" }).bindTooltip(f.route + " (approximate)").addTo(old));
  // boat jetties are in the stop list too, but get their own layer and symbol
  const SIGN = { // own drawings: a boat for Water Metro, an anchor for other jetties
    water: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#0a63b0" stroke="#fff" stroke-width="2"/><path d="M7 8.2h8.2l2 3.3H7z" fill="#fff"/><path d="M5 12.6h14l-2.3 3.4H7z" fill="#fff"/><path d="M5.5 18.2q1.6-1.3 3.2 0t3.3 0 3.3 0 3.2 0" fill="none" stroke="#fff" stroke-width="1.3"/></svg>',
    jetty: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff" stroke="#0b5d66" stroke-width="2"/><path d="M12 8.6v9M8.8 11h6.4M6.6 13.6c.5 2.7 2.6 4.2 5.4 4.2s4.9-1.5 5.4-4.2" fill="none" stroke="#0b5d66" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="6.9" r="1.7" fill="none" stroke="#0b5d66" stroke-width="1.6"/></svg>' };
  const sign = (kind, size) => L.divIcon({ className: "sign", html: SIGN[kind], iconSize: [size, size] }), byBoat = new Set(KD.water.jetties.map((j) => j.join()));
  KD.water.metro.forEach(([n, a, b, sure]) => L.marker([a, b], { icon: sign("water", 24), zIndexOffset: 1000, keyboard: false, bubblingMouseEvents: true }).bindTooltip(`${n} Water Metro${sure ? "" : " (check if open)"}`).addTo(water));
  KD.water.jetties.forEach(([n, a, b]) => L.marker([a, b], { icon: sign("jetty", 19), keyboard: false, bubblingMouseEvents: true }).bindTooltip(`${n} (boat jetty)`).addTo(jetty));
  KD.busstops.filter((b) => !byBoat.has(b.join())).forEach((b) => L.circleMarker([b[1], b[2]], { radius: 2, stroke: false, fillColor: "#444", fillOpacity: 0.7 }).bindTooltip(b[0]).addTo(bus));
  L.control.layers({ "OpenStreetMap": osm, "No background": L.layerGroup() }, null, { collapsed: true }).addTo(map);
  L.control.scale({ imperial: false, position: "bottomleft" }).addTo(map);
  const north = L.control({ position: "topleft" }); north.onAdd = () => h("div", { className: "north" }, "N", h("br"), "\u2191"); north.addTo(map);
  /* Legend: each line has a tick box that shows or hides that layer. */
  const legend = L.control({ position: "bottomright" });
  legend.onAdd = () => { const list = h("div"), box = h("details", { className: "legend", open: innerWidth > 800 }, h("summary", { textContent: "Legend" }), list); legend.list = list; L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box); return box; };
  legend.addTo(map);
  const swatch = (css, cls) => h("i", { className: cls || "", style: css }), LAYERS = [
    [heat, "Demand, low to high", () => swatch("background:linear-gradient(90deg,#ffffb2,#fd8d3c,#bd0026)")],
    [areas, "Demand area, size = demand", () => swatch("background:#3b1f5b", "dot")],
    [routes, "Selected feeder routes", () => swatch("background:linear-gradient(90deg,#c22f2f 33%,#1f5fb4 33% 66%,#7a3fa0 66%)", "bar")],
    [full, "All planned routes", () => swatch("background:linear-gradient(90deg,#c22f2f 33%,#1f5fb4 33% 66%,#00786c 66%)", "bar")],
    [line, "Kochi Metro", () => swatch("background:#1c1c1c", "bar")],
    [water, "Water Metro", () => h("i", { className: "sign", innerHTML: SIGN.water })],
    [jetty, "Boat jetties", () => h("i", { className: "sign", innerHTML: SIGN.jetty })],
    [bus, "City bus stops", () => swatch("background:#444", "stop")],
    [old, "Current KMRL feeders", () => swatch("background:repeating-linear-gradient(90deg,#1f5fb4 0 7px,transparent 7px 11px)", "bar")]];
  let shown = null; // routes of step 2, listed in the legend
  function drawLegend(sel) {
    shown = sel; const all = map.hasLayer(full);
    legend.list.replaceChildren(h("b", { textContent: S.source === "potential" ? "Potential demand (estimate)" : S.source === "sample" ? "Made-up demand" : "Survey demand" }),
      ...LAYERS.flatMap(([layer, name, mark]) => {
        if ((layer === routes && (!sel || all)) || (layer === full && !all)) return [];
        const tick = h("input", { type: "checkbox", checked: map.hasLayer(layer), onchange: () => (tick.checked ? layer.addTo(map) : map.removeLayer(layer)) });
        return [h("label", null, tick, mark(), name), ...(layer === routes ? sel.map((c, i) => h("div", { className: "sub" }, swatch("background:" + ROUTE_COLOURS[i], "bar"), `Route ${i + 1} to ${c.end.name}`)) : [])];
      }));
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
    const t = { potential: "Showing potential demand estimated from open data (population and destinations). It ranks places; it does not count passengers.", sample: `Made-up sample data: ${S.fileName}. Do not use these results.`, survey: `Survey data: ${S.fileName}` }[S.source];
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
    if (window.App && App.onData) App.onData(); // the full plan of step 5 no longer fits the data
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
  const settings = () => [["Setting", "Value"], ["Demand source", $("source").textContent], ...[...document.querySelectorAll("#s1 .grid label, #s2 .grid label, #s3 .grid label, #s4 .grid label, #s5 .grid label")].map((l) => { const e = $(l.htmlFor); return [l.textContent, e.selectedOptions ? (e.selectedOptions[0] || {}).textContent || "" : e.value]; }), ["Made on", new Date().toLocaleString("en-IN")]];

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
  async function openOD(file, name) { // file: a chosen file, or a downloaded sample
    try {
      const rows = await readSheet(file, "od"); if (!rows.length) throw new Error("The file has no data rows.");
      const need = ["origin_place", "destination_place", "origin_lat", "destination_lat"]; if (!need.some((c) => c in rows[0])) throw new Error("Column names were not recognised. Use the blank template, and keep its first row.");
      useRows(rows, rows.some((r) => /^sample/i.test(r.survey_no)) ? "sample" : "survey", name); // sample rows are always labelled as made-up
    } catch (err) { say("odsummary", err); }
  }
  $("odfile").onchange = (ev) => { const f = ev.target.files[0]; ev.target.value = ""; if (f) openOD(f, f.name); };
  $("odsample").onclick = async () => {
    try { const r = await fetch("samples/Sample_OD_data.xlsx"); if (!r.ok) throw new Error(); await openOD(r, "Sample_OD_data.xlsx"); } catch (err) { say("odsummary", new Error("The sample file could not be loaded. Check the internet connection.")); }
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
  function routeOptions(maxRoutes) {
    const o = { K: val("k"), maxRoutes, minKm: val("minkm"), maxKm: val("maxkm"), walk: val("walk") / 1000, speed: val("speed"), maxUnserved: val("unserved") / 100, maxShare: val("share") / 100, maxStretch: 1.5, walkZone: val("demwalk") / 1000, maxEnds: E.C.maxRouteEnds };
    if (o.minKm >= o.maxKm) throw new Error("The shortest route must be below the longest route.");
    return o;
  }
  function planFor(st, o) { // routes for one station; used by steps 2 and 5
    const pts = S.points.filter((q) => q.station === st.id && !walkable(q.p));
    if (!pts.length) throw new Error(`No demand outside walking distance uses ${st.name}. Choose another station.`);
    const plan = E.planRoutes(net, st, E.demandNodes(pts, KD.busstops, { radius: val("demradius") / 1000 }), o);
    if (!plan.cands.length) throw new Error(plan.reason || "No path met the length limits.");
    return Object.assign(plan, { station: st, o, total: plan.usable.reduce((s, n) => s + n.demand, 0) });
  }
  $("plan").onclick = () => {
    $("plan").disabled = true; $("routeout").replaceChildren(h("p", { textContent: "Finding routes\u2026" }));
    setTimeout(() => {
      try {
        const plan = planFor(byId[$("station").value], routeOptions(6)), have = new Set(), o = plan.o;
        KD.feeders.forEach((f) => { const l = f.route.startsWith("F1") ? null : f.line; if (l) E.serve(l, plan.usable, o.walk).forEach((_, j) => have.add(j)); });
        plan.now = [...have].reduce((s, j) => s + plan.usable[j].demand, 0);
        plan.cands.forEach((c) => (c.stops = null)); S.plan = plan;
        showRoutes(Math.min(val("maxroutes"), plan.results.length) - 1); $("routeexport").disabled = false;
      } catch (err) { S.plan = null; routes.clearLayers(); drawLegend(); fillTimetableRoutes(); $("routeexport").disabled = true; say("routeout", err); }
      $("plan").disabled = false;
    }, 30);
  };
  // any change in step 2 updates the routes; the number of routes only switches the view
  let timer = null; const later = (f, ms) => { clearTimeout(timer); timer = setTimeout(f, ms); };
  $("maxroutes").addEventListener("change", () => { if (!S.plan) return; try { showRoutes(Math.min(val("maxroutes"), S.plan.results.length) - 1); } catch (err) { say("routeout", err); } });
  document.querySelectorAll("#s2 input, #s2 select").forEach((el) => { if (el.id !== "maxroutes") el.addEventListener("change", () => { if ($("routeout").childNodes.length) later(() => $("plan").click(), 50); }); });
  const stopsOf = (c) => c.stops || (c.stops = E.stopsAlong(c.line, KD.busstops));
  function showRoutes(i) {
    const P = S.plan, res = P.results[i], sel = res.sel.map((j) => P.cands[j]), asked = val("maxroutes"); S.pickR = i; P.sel = sel;
    const gain = i ? P.results[i - 1].unservedShare - res.unservedShare : 1;
    const out = $("routeout"); fill(out,
      h("p", { textContent: `${P.usable.length} demand areas use ${P.station.name}. ${P.cands.length} candidate paths to ${new Set(P.cands.map((c) => c.place)).size} place${new Set(P.cands.map((c) => c.place)).size > 1 ? "s" : ""} were compared, with at most one route to each place. Click a row, or change the number of routes above.` }),
      asked > P.results.length ? h("p", { className: "error", textContent: P.results.length === 1 ? "One route is enough here. No other place needs its own route with these settings." : `Only ${P.results.length} routes are needed here. No other place needs its own route with these settings.` }) : null,
      table([["Routes", "n"], ["Demand served", "n"], ["Average ride (min)", "n"], ["Score (lower is better)", "n"]], P.results.map((r) => [r.R, fmt(100 * (1 - r.unservedShare), 0) + "%", fmt(r.avgTime), fmt(r.value, S.source === "potential" ? 1 : 0)]), { click: (j) => { $("maxroutes").value = j + 1; showRoutes(j); }, on: i }),
      h("p", { className: "note", textContent: `Current KMRL feeders pass within ${P.o.walk * 1000} m of ${fmt((100 * P.now) / P.total, 0)}% of this station's demand.` }),
      gain < 0.01 ? h("p", { className: "note", textContent: `The last route adds almost no demand. ${i} route${i > 1 ? "s" : ""} would serve nearly as much.` }) : null,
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
    const s = $("ttroute"); s.replaceChildren(); $("ttout").replaceChildren(); clearBunching(); $("ttexport").disabled = true; S.table = null;
    if (!S.plan || !S.plan.sel) { s.append(h("option", { value: "", textContent: "Find routes first" })); return; }
    S.plan.sel.forEach((c, i) => s.append(h("option", { value: i, textContent: `${i + 1}: ${S.plan.station.name} to ${c.end.name}` }))); setRun();
  }
  function setRun() { const c = S.plan && S.plan.sel && S.plan.sel[$("ttroute").value]; if (c) $("run").value = $("travel").value = Math.max(5, Math.round((2 * c.km * 60) / S.plan.o.speed)); }
  $("ttroute").onchange = () => { setRun(); if ($("ttout").childNodes.length) $("maketable").click(); };
  document.querySelectorAll("#s3 .grid input, #day").forEach((el) => el.addEventListener("change", () => { if ($("ttout").childNodes.length) $("maketable").click(); }));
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
      const o = { trains: tr.arrivals, departs: tr.departs, first: mins("first"), last: mins("last"), run, cycle: run + val("layover"), fleet: val("fleet"), change: val("change"), maxGap: val("maxgap"), egress: val("egress"), access: val("access"), peak: E.C.peakFactor, tripCost: val("tripcost"), seats: val("seats"), charge: mn > 0 ? { from: mins("chargefrom"), minutes: mn } : null };
      if (o.last - o.first < 60) throw new Error("The last feeder must be at least an hour after the first."); if (o.egress + o.access <= 0) throw new Error("Enter the number of passengers.");
      const best = E.timetable(o), even = E.evenTimetable(best, o), use = E.assignBuses(best.rows, o), seats = val("seats"); S.table = { best, even, use, o, route, station: P.station }; clearBunching();
      const cut = (a, b) => (a > 0 ? `${fmt((100 * (a - b)) / a, 0)}%` : ""), warn = [];
      if (use.late) warn.push(`${use.late} trips have no free bus. Add a bus or lower the charging break.`);
      if (use.uncharged.length) warn.push(`Bus ${use.uncharged.join(", ")} gets no charging break in this period.`);
      if (best.leftBehind > 0.5) warn.push(`At the busiest time about ${fmt(best.leftBehind, 0)} passengers cannot board the first bus. Add a bus or use a larger one.`);
      if (best.peakLoad > seats) warn.push(`Buses to the metro would carry up to ${fmt(best.peakLoad, 0)} passengers, above the capacity of ${seats}.`);
      fill($("ttout"),
        table([[""], ["Equal gaps", "n"], ["Matched to trains", "n"], ["Wait saved", "n"]], [["Average wait, train to feeder (min)", fmt(even.waitToBus), fmt(best.waitToBus), cut(even.waitToBus, best.waitToBus)], ["Average wait, feeder to train (min)", fmt(even.waitToTrain), fmt(best.waitToTrain), cut(even.waitToTrain, best.waitToTrain)], ["Feeder trips", even.trips, best.trips, ""], ["Passengers on fullest bus", fmt(even.peakLoad, 0), fmt(best.peakLoad, 0), ""]]),
        h("p", { className: "note", textContent: "Both timetables use the same number of trips. Waiting at stops along the route is not included. A minus sign means the wait got longer." }),
        ...warn.map((w) => h("p", { className: "error", textContent: w })),
        use.breaks.length ? h("p", { textContent: "Charging: " + use.breaks.map((b) => `bus ${b.bus} ${E.hhmm(b.from)} to ${E.hhmm(b.to)}`).join(", ") }) : null,
        table([["Departs", "n"], ["Bus", "n"], ["Trains met", "n"], ["Average wait", "n"], ["Back", "n"]], best.rows.map((r) => [E.hhmm(r.depart), r.bus, r.trainsMet.map(E.hhmm).join(" "), fmt(r.wait), E.hhmm(r.back)])));
      $("ttexport").disabled = false;
    } catch (err) { S.table = null; clearBunching(); $("ttexport").disabled = true; say("ttout", err); }
  };
  $("ttexport").onclick = () => {
    const { best, even, use, station, route } = S.table;
    save(`Feeder_timetable_${station.name.replace(/\W+/g, "_")}.xlsx`, [
      ["Timetable", best.rows.map((r, i) => ({ Trip: i + 1, [`Departs ${station.name}`]: E.hhmm(r.depart), Bus: r.bus, "Gap (min)": r.gap ?? "", "Trains met": r.trainsMet.map(E.hhmm).join(", "), "Average wait from train (min)": r.wait === null ? "" : +r.wait.toFixed(1), "Expected passengers": +r.load.toFixed(1), "Back at station": E.hhmm(r.back), "Average wait for next train (min)": +r.trainWait.toFixed(1) }))],
      ["Comparison", [["", "Equal gaps", "Matched to trains"], ["Route", `${station.name} to ${route.end.name}`, `${station.name} to ${route.end.name}`], ["Average wait, train to feeder (min)", +even.waitToBus.toFixed(2), +best.waitToBus.toFixed(2)], ["Average wait, feeder to train (min)", +even.waitToTrain.toFixed(2), +best.waitToTrain.toFixed(2)], ["Average wait, all passengers (min)", +even.avgWait.toFixed(2), +best.avgWait.toFixed(2)], ["Feeder trips", even.trips, best.trips], ["Equal-gap departures", even.rows.map((r) => E.hhmm(r.depart)).join(", "), ""]], [36, 30, 30]],
      ["Charging", [["Bus", "From", "To"], ...use.breaks.map((b) => [b.bus, E.hhmm(b.from), E.hhmm(b.to)])]], ["Settings", [...settings(), ["Train times", $("ttsource").textContent]], [44, 60]]]);
  };

  /* ---------- step 4 ---------- */
  const RULES = { none: ["Timetable at station only", "Buses follow the timetable when leaving the metro station. Nobody holds them along the route."],
    schedule: ["Hold to the timetable", "At a holding stop, an early bus waits until its planned time."],
    headway: ["Hold by gap", "At a holding stop, a bus that is too close to the one ahead waits."],
    simple: ["Win back part of delay", "At a holding stop, a late bus wins back only part of its delay, so it waits less often."] };
  function clearBunching() { S.bunch = null; $("buout").replaceChildren(); $("buexport").disabled = true; }
  $("checkbunch").onclick = () => {
    $("checkbunch").disabled = true; $("buout").replaceChildren(h("p", { textContent: "Simulating\u2026" }));
    setTimeout(() => {
      try {
        const t = S.table; if (!t) throw new Error("Make a timetable in step 3 first.");
        const L = E.loop({ rows: t.best.rows, breaks: t.use.breaks, ready: t.best.gapCost.ready, nextTrain: t.best.gapCost.nextTrain, stopsKm: stopsOf(t.route).map((s) => s.km), km: t.route.km, travel: val("travel"), access: t.o.access, peak: t.o.peak, first: t.o.first, last: t.o.last, change: t.o.change, boardSec: val("boardsec"), alightSec: val("alightsec"), cv: val("variation") / 100, cvTrip: val("tripvariation") / 100 });
        const b = E.bunching(L); S.bunch = { ...b, L, t }; showBunching(); $("buexport").disabled = false;
      } catch (err) { S.bunch = null; $("buexport").disabled = true; say("buout", err); }
      $("checkbunch").disabled = false;
    }, 30);
  };
  document.querySelectorAll("#s4 .grid input").forEach((el) => el.addEventListener("change", () => { if ($("buout").childNodes.length) $("checkbunch").click(); }));
  const stopNames = (B) => { const n = stopsOf(B.t.route).map((s) => s.name); return n.length ? n : [B.t.route.end.name]; };
  const holdStops = (B) => { const c = B.results[B.pick].ctl, names = stopNames(B), n = names.length; return c.on.map((on, i) => (on ? { i, stop: i < n ? names[i] : names[2 * n - 2 - i], way: i < n - 1 ? "from metro" : i === n - 1 ? "far end" : "to metro", slack: c.slack[i] } : null)).filter(Boolean); };
  function driverRule(c) {
    if (c.rule === "schedule") return "If the bus is early, wait until the planned leaving time. If it is late, leave as soon as passengers are on.";
    if (c.rule === "simple") return `Work out how many minutes late the bus arrived. Leave at the planned leaving time plus ${fmt(c.x, 1)} times that delay. If that time has already passed, leave at once.`;
    if (c.rule === "headway") return `Compare the gap to the bus ahead with the planned gap. For each minute it is too short, wait ${fmt(c.x, 1)} minutes, plus the slack shown.`;
    return "";
  }
  function showBunching() {
    const B = S.bunch, R = B.results, base = R[0], best = R[B.pick], c = best.ctl, o = B.t.o, plan85 = Math.ceil(best.run85), slow = base.late >= 0.05 && plan85 + E.C.minTurn > o.cycle, bad = base.bunched >= 0.05, out = $("buout");
    const now = `With the current timetable, ${fmt(100 * base.bunched)}% of bus arrivals at stops are bunched and ${fmt(100 * base.late)}% of trips leave the station more than 2 minutes late.`;
    const advice = B.pick === 0 ? (bad ? "Holding buses along the route does not help here. The causes are a short round trip time or too few buses." : "Holding buses along the route is not needed. It would save passengers less than " + fmt(100 * E.C.minSaving, 0) + "% of their time.")
      : `Best option: ${RULES[c.rule][0].toLowerCase()}. It brings bunching to ${fmt(100 * best.bunched)}% and saves ${fmt(base.score - best.score)} weighted minutes a passenger.`;
    out.replaceChildren(h("h3", { textContent: "Result" }), h("p", { textContent: now }), h("p", null, h("b", { textContent: advice })));
    if (slow) out.append(h("p", { textContent: `The timetable allows ${o.cycle} minutes for a round trip with layover. On 85% of trips the bus is back within ${plan85} minutes. Plan ${plan85} minutes of running time so that delays do not pass to the next trip.` }),
      h("button", { textContent: `Remake timetable with ${plan85} min`, onclick: () => { $("run").value = plan85; $("maketable").click(); if (S.table) $("checkbunch").click(); else open(2); } }));
    out.append(table([["Rule"], ["Bunched", "n"], ["Late starts", "n"], ["Wait at stops (min)", "n"], ["Wait for train (min)", "n"], ["Ride (min)", "n"], ["Score", "n"]], R.map((q) => [RULES[q.ctl.rule][0], fmt(100 * q.bunched) + "%", fmt(100 * q.late) + "%", fmt(q.waitStop), fmt(q.waitTrain), fmt(q.ride), fmt(q.score)]), { on: B.pick }),
      h("p", { className: "note", textContent: `Averages of ${E.C.simDays} simulated days. Bunched means the gap is under ${fmt(100 * E.C.bunchShare, 0)}% of the planned gap. Score is ${E.C.waitWeight} times waiting plus riding, in minutes a passenger; lower is better. Waiting at stops assumes passengers arrive at random; those who know the timetable wait less.` }));
    if (B.pick) out.append(h("h3", { textContent: "What drivers do" }), h("p", { textContent: driverRule(c) }), table([["Holding stop"], ["Direction"], ["Slack (min)", "n"]], holdStops(B).map((x) => [x.stop, x.way, fmt(x.slack)])));
    out.append(h("h3", { textContent: "One simulated day" }), chart(B));
  }
  /* Time-distance chart: each line is one bus trip out and back; lines that touch are bunched buses. */
  function chart(B) {
    const NS = "http://www.w3.org/2000/svg", el = (t, p, x) => { const e = document.createElementNS(NS, t); for (const k in p) e.setAttribute(k, p[k]); if (x !== undefined) e.textContent = x; return e; };
    const L = B.L, seeds = [...B.results[0].perDay].sort((a, b) => a[0] - b[0]), seed = seeds[Math.floor(seeds.length * 0.8)][1], list = B.pick ? [0, B.pick] : [0], W = 400, H = 170, x0 = 40, trips = L.trips, mid = Math.max(0, trips.findIndex((t) => t.depart >= E.C.peakHours[0][0] * 60)), from = trips[mid].depart, span = Math.min(240, Math.max(90, 6 * trips[Math.min(trips.length - 1, mid + 1)].gap)), to = from + span, km = [0, ...L.km, 2 * B.t.route.km], end = km[km.length - 1];
    const X = (t) => x0 + ((t - from) / span) * (W - x0 - 6), Y = (d) => H - 24 - (d / end) * (H - 44), box = h("div"), pts = (v) => v.map((q) => q.map((z) => z.toFixed(1)).join()).join(" ");
    list.forEach((r) => {
      const q = B.results[r], days = E.runDay(L, q.ctl, E.noiseFor(L, seed)), svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", width: "100%", "aria-label": `${RULES[q.ctl.rule][0]}: bus positions over time` }), id = "clip" + r, defs = el("defs", {}), cp = el("clipPath", { id });
      cp.append(el("rect", { x: x0, y: 14, width: W - x0 - 6, height: H - 38 })); defs.append(cp); svg.append(defs, el("text", { x: x0, y: 10, "font-size": 11, "font-weight": 600, fill: "#222" }, RULES[q.ctl.rule][0]));
      for (let t = Math.ceil(from / 30) * 30; t <= to; t += 30) svg.append(el("line", { x1: X(t), x2: X(t), y1: 14, y2: H - 24, stroke: "#e3e3e3" }), el("text", { x: X(t), y: H - 12, "font-size": 10, "text-anchor": "middle", fill: "#5c5c5c" }, E.hhmm(t)));
      [[0, "Metro"], [end / 2, "Far end"], [end, "Metro"]].forEach(([d, n]) => svg.append(el("line", { x1: x0, x2: W - 6, y1: Y(d), y2: Y(d), stroke: "#c8c8c8" }), el("text", { x: x0 - 3, y: Y(d) + 3, "font-size": 10, "text-anchor": "end", fill: "#5c5c5c" }, n)));
      const g = el("g", { "clip-path": `url(#${id})`, fill: "none" });
      days.forEach((d) => { if (d.end < from || d.dep[0] > to) return; const p = []; d.arr.forEach((a, i) => { if (i) p.push([X(a), Y(km[i])]); p.push([X(d.dep[i]), Y(km[i])]); }); p.push([X(d.end), Y(end)]); g.append(el("polyline", { points: pts([...d.plan, d.planEnd].map((t, i) => [X(t), Y(km[i])])), stroke: "#a0a0a0", "stroke-width": 1, "stroke-dasharray": "3 3" }), el("polyline", { points: pts(p), stroke: "#1f5fb4", "stroke-width": 2 })); });
      svg.append(g, el("text", { x: (W + x0) / 2, y: H - 1, "font-size": 10, "text-anchor": "middle", fill: "#5c5c5c" }, "Time of day. Blue: actual buses. Grey dashes: plan.")); box.append(svg);
    });
    return box;
  }
  $("buexport").onclick = () => {
    const B = S.bunch, best = B.results[B.pick], names = stopNames(B), n = names.length, label = (i) => (i < n ? names[i] : names[2 * n - 2 - i]) + (i < n - 1 ? " (from metro)" : i > n - 1 ? " (to metro)" : ""), hold = holdStops(B);
    // planned times: the same day with no traffic variation and every bus free on time
    const calm = E.runDay({ ...B.L, minTurn: -1e6, trips: B.L.trips.map((t, k) => ({ ...t, bus: k })) }, best.ctl, (q, i, mean) => mean);
    save(`Bunching_${B.t.station.name.replace(/\W+/g, "_")}.xlsx`, [
      ["Comparison", B.results.map((q, i) => ({ Rule: RULES[q.ctl.rule][0], Best: i === B.pick ? "Yes" : "", "Bunched arrivals (%)": +(100 * q.bunched).toFixed(2), "Late starts (%)": +(100 * q.late).toFixed(2), "Gap variation (CV)": +q.cv.toFixed(3), "Wait at stops (min)": +q.waitStop.toFixed(2), "Wait, train to feeder (min)": +q.waitBus.toFixed(2), "Wait, feeder to train (min)": +q.waitTrain.toFixed(2), "Ride (min)": +q.ride.toFixed(2), "Holding a trip (min)": +q.hold.toFixed(2), "Average round trip (min)": +q.run.toFixed(1), "85% of round trips within (min)": +q.run85.toFixed(1), "Score (min a passenger)": +q.score.toFixed(2), "Holding every N stops": q.ctl.N || "", "Control strength": q.ctl.x || "", "Slack (min)": +Math.max(...q.ctl.slack).toFixed(2) }))],
      ["Holding stops", hold.length ? hold.map((x) => ({ Stop: x.stop, Direction: x.way, "Slack (min)": +x.slack.toFixed(2), "Driver rule": driverRule(best.ctl) })) : [["Holding along the route is not recommended"]]],
      ["Planned leaving times", B.L.trips.map((t, k) => { const q = calm[k], o = { Trip: k + 1, Bus: t.bus, [B.t.station.name + " Metro"]: E.hhmm(t.depart) }; B.L.stops.forEach((_, i) => { if (!hold.length || best.ctl.on[i]) o[label(i)] = E.hhmm(q.dep[i + 1]); }); o["Back at metro"] = E.hhmm(q.end); return o; })],
      ["Settings", [...settings(), ["Random variation of one link, sigma (min)", +B.sigma.toFixed(3)], ["Demand parameter, beta", +B.beta.toFixed(5)], ["Simulated days", E.C.simDays]], [44, 60]]]);
  };

  /* ---------- tabs ---------- */
  const tabs = [1, 2, 3, 4, 5, 6].map((i) => $("t" + i));
  const open = (i) => { tabs.forEach((t, j) => { t.setAttribute("aria-selected", i === j); t.tabIndex = i === j ? 0 : -1; $("s" + (j + 1)).hidden = i !== j; }); $("source").hidden = i === 5; $("panel").scrollTop = 0; if (App.onTab) App.onTab(i === 4); };
  tabs.forEach((t, i) => { t.onclick = () => open(i); t.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const n = (i + d + tabs.length) % tabs.length; open(n); tabs[n].focus(); } }; });
  // tools shared with step 5 (fullplan.js)
  window.App = { S, E, net, map, stations, routes, full, h, fill, table, fmt, val, mins, say, save, settings, ord, stopsOf, walkable, routeOptions, planFor, trainTimes, drawLegend: () => drawLegend(shown) };
  open(Math.max(0, ["#demand", "#routes", "#timetable", "#bunching", "#plan", "#about"].indexOf(location.hash))); showTrains(); usePotential(); window.AppState = S;
})();
