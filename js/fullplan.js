/* Step 5: routes and timetables for all stations together, the user's choice of routes, and the Excel file.
   The PDF is drawn in planpdf.js. Route and timetable calculations are in engine.js. */
(function () {
  "use strict";
  const { S, E, net, map, stations, routes, full, h, fill, table, fmt, val, mins, say, save, settings, ord, stopsOf, walkable, routeOptions, planFor, trainTimes, drawLegend } = window.App;
  const $ = (id) => document.getElementById(id), KD = window.KD;
  const COLOURS = ["#c22f2f", "#1f5fb4", "#00786c", "#a35a00", "#7a3fa0", "#1b7a2f", "#b0246b", "#3d4f9f", "#7a5c00", "#00708f", "#8b3a1d", "#4d4d4d"];
  let F = null, turn = 0; // F: the current plan; turn: stops an old calculation when a new one starts
  const pause = () => new Promise((r) => setTimeout(r, 0)), name = (r) => `${r.P.station.name} Metro to ${r.c.end.name}`, ride = (r) => (r.c.km / r.P.o.speed) * 60;
  /* Stops of a route, with the far end added when no bus stop lies there. */
  const stopsTo = (c) => { const s = stopsOf(c), z = s[s.length - 1]; return z && (z.name === c.end.name || c.km - z.km < 0.15) ? s : [...s, { name: c.end.name, km: c.km, p: c.line[c.line.length - 1] }]; };
  const chosen = () => F.list.filter((r) => r.on), working = (on) => ["fplan", "fpdf", "fexcel"].forEach((id) => ($(id).disabled = on));

  /* ---------- routes for every station ---------- */
  $("fplan").onclick = async () => {
    const me = ++turn; working(true); $("fchoose").hidden = true;
    try {
      const o = routeOptions(val("fmost")), rule = { most: val("fmost"), minGain: val("fgain") / 100, maxUnserved: o.maxUnserved }, list = [], skipped = [];
      for (const [i, st] of stations.entries()) {
        $("fout").replaceChildren(h("p", { textContent: `Finding routes: ${st.name} (${i + 1} of ${stations.length})\u2026` })); await pause(); if (me !== turn) return;
        let P; try { P = planFor(st, o); } catch (err) { skipped.push([st.name, err.message.replace(" Choose another station.", "")]); continue; }
        const set = P.results[E.routeCount(P.results, rule) - 1].sel.map((j) => P.cands[j]), share = E.shareDemand(P.usable, set);
        set.map((c, j) => ({ P, c, best: c, paths: P.cands.filter((q) => q.place === c.place), first: share[j].demand, on: true })).sort((a, b) => b.first - a.first).forEach((r) => list.push(r));
      }
      if (!list.length) throw new Error("No station has demand outside the walking area. Check step 1.");
      list.forEach((r, i) => { r.no = i + 1; r.colour = COLOURS[i % COLOURS.length]; });
      list.slice().sort((a, b) => b.first - a.first || a.c.km - b.c.km).forEach((r, i) => (r.rank = i + 1));
      const all = S.points.filter((q) => !walkable(q.p)).reduce((s, q) => s + q.w, 0);
      F = { list, skipped, all, mean: list.reduce((s, r) => s + r.first, 0) / list.length }; $("fbest").value = "0"; $("fpath").value = "0"; $("fchoose").hidden = false;
      await update(true);
    } catch (err) { if (me === turn) { F = null; say("fout", err); } }
    if (me === turn) working(false);
  };

  /* Demand of each chosen route, then a timetable for each. Passengers follow demand: a route with average demand in the
     full plan gets the number typed in, whichever routes are chosen later. */
  async function update(zoom) {
    const me = ++turn, on = chosen(); working(true);
    new Set(F.list.map((r) => r.P)).forEach((P) => { const mine = on.filter((r) => r.P === P), share = E.shareDemand(P.usable, mine.map((r) => r.c)); mine.forEach((r, i) => (r.share = share[i])); });
    F.list.forEach((r) => { r.tt = null; if (!r.on) r.share = { demand: 0, access: 0, egress: 0 }; });
    show(); draw(zoom);
    try {
      const riders = (2 * val("friders")) / F.mean, fixed = val("fbuses"), first = mins("first"), last = mins("last"), charge = val("charge");
      if (last - first < 60) throw new Error("The last feeder must be at least an hour after the first. See step 3.");
      const base = { first, last, change: val("change"), maxGap: val("maxgap"), peak: E.C.peakFactor, tripCost: val("tripcost"), seats: val("seats"), charge: charge > 0 ? { from: mins("chargefrom"), minutes: charge } : null }, layover = val("layover");
      for (const [i, r] of on.entries()) {
        if (i % 3 === 0) { $("fstatus").textContent = `Making timetables: ${i + 1} of ${on.length}\u2026`; await pause(); if (me !== turn) return; }
        r.tt = timetable(r, { ...base, egress: riders * r.share.egress, access: riders * r.share.access }, layover, fixed);
      }
      F.error = null;
    } catch (err) { F.error = err.message; }
    if (me !== turn) return;
    show(); working(false); $("fpdf").disabled = $("fexcel").disabled = !on.length || !!F.error;
  }
  function timetable(r, base, layover, fixed) {
    try {
      if (base.egress + base.access <= 0) return { error: "Another route serves the same places" };
      const tr = trainTimes(r.P.station), run = Math.max(5, Math.round(2 * ride(r))), o = { ...base, trains: tr.arrivals, departs: tr.departs, run, cycle: run + layover };
      let fleet = fixed || E.busesNeeded(o), best = null;
      for (let k = 0; k < 8; k++) { // one more bus while passengers are left behind
        o.fleet = fleet; best = E.timetable(o); if (fixed || best.leftBehind <= 0.5 || k === 7) break; fleet++;
      }
      return { o: { ...o }, best, even: E.evenTimetable(best, o), use: E.assignBuses(best.rows, o), fleet, riders: o.egress + o.access };
    } catch (err) { return { error: err.message }; }
  }

  /* ---------- list and map ---------- */
  function show() {
    const on = chosen(), served = on.reduce((s, r) => s + r.share.demand, 0), ok = on.filter((r) => r.tt && r.tt.best), sum = (f) => ok.reduce((s, r) => s + f(r), 0), body = [];
    const tick = (state, half, label, act) => { const e = h("input", { type: "checkbox", checked: state, title: label, ariaLabel: label, onclick: (ev) => ev.stopPropagation(), onchange: () => act(e.checked) }); e.indeterminate = half; return e; };
    const mine = () => { $("fbest").value = "-1"; update(); };
    let last = null;
    F.list.forEach((r) => {
      if (r.P !== last) {
        last = r.P; const g = F.list.filter((q) => q.P === last), n = g.filter((q) => q.on).length;
        body.push(h("tr", { className: "group" }, h("td", null, tick(n === g.length, n > 0 && n < g.length, `All routes from ${last.station.name}`, (v) => { g.forEach((q) => (q.on = v)); mine(); })), h("td", { colSpan: 5, textContent: last.station.name + " Metro" })));
      }
      const pick = h("select", { ariaLabel: `Path of route ${r.no}`, onclick: (e) => e.stopPropagation(), onchange: () => { r.c = r.paths[pick.selectedIndex]; $("fpath").value = "-1"; update(); } }, r.paths.map((c) => h("option", { textContent: `${ord(c.rank)}, ${fmt(c.km)} km${c === r.best ? " (best)" : ""}`, selected: c === r.c })));
      const t = r.tt, row = h("tr", { className: "pick" + (r.on ? "" : " off"), tabIndex: 0, onclick: () => focus(r), onkeydown: (e) => { if (e.key === "Enter" && e.target === row) focus(r); } },
        h("td", null, tick(r.on, false, `Route ${r.no}`, (v) => { r.on = v; mine(); })), h("td", { className: "n" }, h("b", { textContent: r.no, style: "color:" + r.colour })), h("td", null, "To " + r.c.end.name, h("br"), pick),
        h("td", { className: "n", textContent: r.on ? fmt((100 * r.share.demand) / F.all) + "%" : "" }), h("td", { className: "n", textContent: t && t.best ? t.fleet : "" }), h("td", { className: "n", textContent: t && t.best ? t.best.trips : t && t.error ? "none" : "" }));
      body.push(row);
    });
    const bad = on.filter((r) => r.tt && r.tt.error), over = ok.filter((r) => r.tt.best.leftBehind > 0.5 || r.tt.best.peakLoad > r.tt.o.seats || r.tt.use.late);
    fill($("fout"),
      h("p", null, h("b", { textContent: `${on.length} routes from ${new Set(on.map((r) => r.P)).size} stations, ${fmt(on.reduce((s, r) => s + r.c.km, 0), 0)} km. ` }), `They serve ${fmt((100 * served) / F.all, 0)}% of the feeder demand in the study area.`),
      h("p", { id: "fstatus", role: "status", textContent: F.error || (ok.length + bad.length === on.length && on.length ? `Timetables: ${sum((r) => r.tt.fleet)} buses and ${fmt(sum((r) => r.tt.best.trips), 0)} trips a day.` : "") , className: F.error ? "error" : "" }),
      bad.length ? h("p", { className: "error", textContent: `No timetable for route ${bad.map((r) => r.no).join(", ")}: ${bad[0].tt.error}.` }) : null,
      over.length ? h("p", { className: "error", textContent: "At the busiest time: " + over.map((r) => `route ${r.no}, ` + (r.tt.use.late ? "too few buses" : r.tt.best.leftBehind > 0.5 ? `about ${fmt(r.tt.best.leftBehind, 0)} passengers left behind` : `about ${fmt(r.tt.best.peakLoad, 0)} passengers for ${r.tt.o.seats} places`)).join("; ") + ". Use a larger bus or more buses." }) : null,
      h("div", { className: "table" }, h("table", null, h("thead", null, h("tr", null, [["", ""], ["", "n"], ["Route and path", ""], ["Demand", "n"], ["Buses", "n"], ["Trips", "n"]].map(([t, c]) => h("th", { className: c, textContent: t })))), h("tbody", null, body))),
      F.skipped.length ? h("details", null, h("summary", { textContent: `Stations without a route (${F.skipped.length})` }), h("p", { textContent: F.skipped.map(([s, why]) => `${s}: ${why}`).join(" ") })) : null);
  }
  function draw(zoom) {
    full.clearLayers(); const on = chosen();
    on.forEach((r) => L.polyline(r.c.line, { color: "#fff", weight: 6.5, interactive: false }).addTo(full));
    on.forEach((r) => L.polyline(r.c.line, { color: r.colour, weight: 3.5 }).bindTooltip(`Route ${r.no}: ${name(r)}, ${fmt(r.c.km)} km`).on("click", () => focus(r)).addTo(full));
    on.forEach((r) => L.marker(r.c.line[r.c.line.length - 1], { keyboard: false, icon: L.divIcon({ className: "num", iconSize: [20, 18], html: `<span style="background:${r.colour}">${r.no}</span>` }) }).bindTooltip(`Route ${r.no}: ${name(r)}`).on("click", () => focus(r)).addTo(full));
    if (zoom && on.length) map.fitBounds(L.latLngBounds(on.flatMap((r) => r.c.line)).pad(0.03));
  }
  let ring = null; function focus(r) { if (ring) full.removeLayer(ring); ring = L.polyline(r.c.line, { color: "#111", weight: 8, opacity: 0.35, interactive: false }).addTo(full); map.fitBounds(L.latLngBounds(r.c.line).pad(0.15)); }

  $("fbest").onchange = () => { const n = +$("fbest").value; if (n < 0) return; F.list.forEach((r) => (r.on = !n || r.rank <= n)); update(true); };
  $("fpath").onchange = () => { const n = +$("fpath").value; if (n < 0) return; F.list.forEach((r) => (r.c = n ? r.paths.find((c) => c.rank === n) || r.paths[r.paths.length - 1] : r.best)); update(); };
  ["friders", "fbuses"].forEach((id) => ($(id).onchange = () => F && update()));
  ["fmost", "fgain"].forEach((id) => ($(id).onchange = () => F && $("fplan").click()));
  App.onData = () => { turn++; F = null; full.clearLayers(); working(false); $("fchoose").hidden = true; $("fout").replaceChildren(); };
  App.onTab = (here) => { // this step shows its own routes on the map; steps 1 to 4 show those of step 2
    if (here === map.hasLayer(full)) return;
    if (here) { map.removeLayer(routes); full.addTo(map); if (F) update(); } else { map.removeLayer(full); routes.addTo(map); }
    drawLegend();
  };

  /* ---------- Excel ---------- */
  const r1 = (x, d = 1) => (x === null || x === undefined ? "" : +x.toFixed(d));
  $("fexcel").onclick = () => {
    const on = chosen(), id = (r) => ({ Route: r.no, From: r.P.station.name + " Metro", To: r.c.end.name }), ok = on.filter((r) => r.tt.best);
    const stops = (r) => [{ name: r.P.station.name + " Metro", km: 0, p: [r.P.station.lat, r.P.station.lon] }, ...stopsTo(r.c)], at = (r, s) => (s.km / r.P.o.speed) * 60;
    save("Feeder_plan_all_stations.xlsx", [
      ["Routes", on.map((r) => { const t = r.tt, b = t.best; return { ...id(r), "Rank by demand": r.rank, Path: ord(r.c.rank) + " shortest", "Best path": r.c === r.best ? "Yes" : "", "Length (km)": r1(r.c.km, 2), "Ride time (min)": r1(ride(r)), Stops: stopsTo(r.c).length, "Share of feeder demand (%)": r1((100 * r.share.demand) / F.all), "Passengers a day (assumed)": b ? Math.round(t.riders) : "", Buses: b ? t.fleet : "", "Trips a day": b ? b.trips : "", "First bus": b ? E.hhmm(b.rows[0].depart) : "", "Last bus": b ? E.hhmm(b.rows[b.trips - 1].depart) : "", "Average gap (min)": b && b.trips > 1 ? r1((b.rows[b.trips - 1].depart - b.rows[0].depart) / (b.trips - 1)) : "", "Wait, train to feeder (min)": b ? r1(b.waitToBus) : "", "Wait, feeder to train (min)": b ? r1(b.waitToTrain) : "", "Same waits with equal gaps (min)": b ? `${fmt(t.even.waitToBus)} and ${fmt(t.even.waitToTrain)}` : "", Note: t.error || "" }; })],
      ["Timetable", ok.flatMap((r) => r.tt.best.rows.map((q, i) => ({ ...id(r), Trip: i + 1, Bus: q.bus, "Leaves metro": E.hhmm(q.depart), "Reaches far end": E.hhmm(q.depart + r.tt.o.run / 2), "Back at metro": E.hhmm(q.back), "Gap (min)": q.gap ?? "", "Trains met": q.trainsMet.map(E.hhmm).join(", "), "Average wait from train (min)": r1(q.wait), "Average wait for next train (min)": r1(q.trainWait), "Expected passengers from metro": r1(q.load) })))],
      ["Times at stops", ok.flatMap((r) => { const list = stops(r), half = r.tt.o.run / 2, scale = half / Math.max(ride(r), 1e-9); return r.tt.best.rows.flatMap((q, i) => list.map((s, j) => ({ Route: r.no, Trip: i + 1, Order: j, Stop: s.name, "Going from metro": E.hhmm(q.depart + at(r, s) * scale), "Coming back to metro": E.hhmm(q.back - at(r, s) * scale) }))); })],
      ["Stops", on.flatMap((r) => stops(r).map((s, j) => ({ ...id(r), Order: j, Stop: s.name, "Km from station": r1(s.km, 2), "Minutes from station": r1(at(r, s)), Latitude: s.p[0], Longitude: s.p[1] })))],
      ["Charging breaks", [["Route", "Bus", "From", "To"], ...ok.flatMap((r) => r.tt.use.breaks.map((b) => [r.no, b.bus, E.hhmm(b.from), E.hhmm(b.to)]))]],
      ["Other paths", F.list.flatMap((r) => r.paths.map((c) => ({ ...id(r), Path: ord(c.rank) + " shortest", "Length (km)": r1(c.km, 2), "Ride time (min)": r1((c.km / r.P.o.speed) * 60), "Demand near this path (% of station)": r1((100 * c.demand) / r.P.total), "Used in this plan": r.on && c === r.c ? "Yes" : "", Best: c === r.best ? "Yes" : "" })))],
      ["Stations", stations.map((st) => { const g = on.filter((r) => r.P.station === st), miss = F.skipped.find(([n]) => n === st.name); return { Station: st.name, Routes: g.length, "Route numbers": g.map((r) => r.no).join(", "), "Demand served (% of station)": g.length ? r1((100 * g.reduce((s, r) => s + r.share.demand, 0)) / g[0].P.total) : "", Note: miss ? miss[1] : "" }; })],
      ["Settings", [...settings(), ["Train times", $("ttsource").textContent], ["Return trips", "Assumed to take the same time as the outward trip"]], [48, 70]]]);
  };
  const pdfInput = () => ({ on: chosen(), F, ride, stopsOf: stopsTo, pages: $("fpages").checked, status: (t) => ($("fstatus").textContent = t) });
  $("fpdf").onclick = async () => {
    const text = $("fpdf").textContent; working(true); $("fpdf").textContent = "Making PDF\u2026"; await pause();
    try { (await App.planPDF(pdfInput())).save("Feeder_plan_all_stations.pdf"); $("fstatus").textContent = "PDF saved."; } catch (err) { $("fstatus").textContent = "The PDF could not be made: " + err.message; $("fstatus").className = "error"; }
    $("fpdf").textContent = text; working(false);
  };
  App.fullPlan = () => F; App.pdfInput = pdfInput; // for checking
  if (!$("s5").hidden) App.onTab(true);
})();
