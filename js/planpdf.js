/* The PDF of step 5: a map of all routes, a table, and one page for each route. Maps are drawn from the tool's own
   road, water and station data, so they stay sharp when enlarged and need no internet map. */
(function () {
  "use strict";
  const App = window.App, { E, S, stations, fmt, ord } = App, KD = window.KD, $ = (id) => document.getElementById(id);
  const KX = 111.32 * Math.cos((10.03 * Math.PI) / 180), KY = 110.6, INK = "#262230", SOFT = "#5d566b", DEEP = "#2f1a57", LINE = "#d3c9e3", WATER = "#cfe3ee", W = 210, H = 297, M = 14;
  const load = (src, ready) => ready() ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("a file could not be loaded. Check the internet connection.")); document.head.append(s); });
  const latin = (t) => String(t).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[^\x20-\x7e\u00a0-\u00ff\u2013]/g, "");
  let doc, roads = null, waters = null;
  const around = (pts) => { let s = 99, w = 99, n = 0, e = 0; for (const [a, b] of pts) { if (a < s) s = a; if (a > n) n = a; if (b < w) w = b; if (b > e) e = b; } return { s, w, n, e }; };

  function text(t, x, y, o = {}) { doc.setFont("helvetica", o.bold ? "bold" : "normal"); doc.setFontSize(o.size || 9); doc.setTextColor(o.colour || INK); doc.text(o.width ? doc.splitTextToSize(latin(t), o.width) : latin(t), x, y, { align: o.align || "left", lineHeightFactor: 1.25 }); }
  function halo(t, x, y, o = {}) { doc.setDrawColor("#ffffff"); doc.setLineWidth(0.7); doc.setLineJoin("round"); doc.setFont("helvetica", o.bold ? "bold" : "normal"); doc.setFontSize(o.size || 7); doc.setTextColor("#ffffff"); doc.text(latin(t), x, y, { align: o.align || "left", renderingMode: "stroke" }); text(t, x, y, o); }

  /* box: [x, y, width, height] in mm. bounds: [south, west, north, east], widened to fill the box. */
  function drawMap(box, bounds, list, opt = {}) {
    const [bx, by, bw, bh] = box, mid = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2], k = Math.min(bw / Math.max((bounds[3] - bounds[1]) * KX, 0.8), bh / Math.max((bounds[2] - bounds[0]) * KY, 0.8)); // mm per km
    const X = (lon) => bx + bw / 2 + (lon - mid[1]) * KX * k, Y = (lat) => by + bh / 2 - (lat - mid[0]) * KY * k, half = [bh / 2 / k / KY, bw / 2 / k / KX], see = [mid[0] - half[0], mid[1] - half[1], mid[0] + half[0], mid[1] + half[1]];
    const seen = (p) => p[0] >= see[0] && p[0] <= see[2] && p[1] >= see[1] && p[1] <= see[3];
    const path = (pts, close) => { doc.moveTo(X(pts[0][1]), Y(pts[0][0])); for (let i = 1; i < pts.length; i++) doc.lineTo(X(pts[i][1]), Y(pts[i][0])); if (close) doc.close(); };
    const stroke = (pts, colour, width) => { doc.setDrawColor(colour); doc.setLineWidth(width); path(pts); doc.stroke(); };
    doc.saveGraphicsState(); doc.setLineJoin("round"); doc.setLineCap("round");
    doc.rect(bx, by, bw, bh, null); doc.clip(); doc.discardPath();
    doc.setFillColor("#fafafa"); doc.rect(bx, by, bw, bh, "F");
    doc.setFillColor(WATER);
    const near = (r) => r.n >= see[0] && r.s <= see[2] && r.e >= see[1] && r.w <= see[3]; // only what the map shows is drawn
    if (!waters) waters = KD.waterareas.map((rings) => rings.map((r) => { const p = []; for (let i = 0; i < r.length; i += 2) p.push([r[i] / 1e5, r[i + 1] / 1e5]); return { p, ...around(p) }; }));
    waters.forEach((rings) => { const on = rings.filter(near); if (!on.length) return; on.forEach((r) => path(r.p, true)); doc.fillEvenOdd(); });
    if (!roads) roads = App.net.edges.map((e) => ({ line: e.line, ...around(e.line) }));
    doc.setDrawColor(opt.detail ? "#c9c5d0" : "#d8d5de"); doc.setLineWidth(opt.detail ? 0.35 : 0.13);
    roads.forEach((r) => { if (near(r)) path(r.line); }); doc.stroke();
    if (opt.nodes) opt.nodes.forEach(([p, size]) => { if (!seen(p)) return; doc.setFillColor("#d9c8ef"); doc.circle(X(p[1]), Y(p[0]), size, "F"); });
    stroke(KD.metroline, "#ffffff", opt.detail ? 2 : 1.5); stroke(KD.metroline, "#1c1c1c", opt.detail ? 1.1 : 0.8);
    list.forEach((r) => stroke(r.c.line, "#ffffff", opt.detail ? 2 : 1.25)); list.forEach((r) => stroke(r.c.line, r.colour, opt.detail ? 1.2 : 0.75));
    doc.setLineDashPattern([0.9, 1.1], 0); list.forEach((r) => stroke([[r.P.station.lat, r.P.station.lon], r.c.line[0]], r.colour, opt.detail ? 0.7 : 0.45)); doc.setLineDashPattern([], 0); // from the station to the nearest main road
    if (opt.detail) list.forEach((r) => opt.stopsOf(r.c).forEach((s) => { doc.setDrawColor(r.colour); doc.setFillColor("#ffffff"); doc.setLineWidth(0.4); doc.circle(X(s.p[1]), Y(s.p[0]), 0.9, "FD"); }));
    stations.forEach((s) => { if (!seen([s.lat, s.lon])) return; doc.setDrawColor("#1c1c1c"); doc.setFillColor("#ffffff"); doc.setLineWidth(0.4); doc.circle(X(s.lon), Y(s.lat), opt.detail ? 1.2 : 0.85, "FD"); });
    KD.water.metro.forEach(([, a, b]) => { if (!seen([a, b])) return; doc.setDrawColor("#ffffff"); doc.setFillColor("#0a63b0"); doc.setLineWidth(0.25); doc.rect(X(b) - 0.8, Y(a) - 0.8, 1.6, 1.6, "FD"); });
    /* names, most important first; a name that would cover another one is left out */
    const taken = [[bx, by + bh - 11, bx + 54, by + bh], [bx + bw - 11, by, bx + bw, by + 14]], put = (t, p, o) => {
      if (!seen(p)) return false; const size = o.size || 6.5, w = doc.setFont("helvetica", o.bold ? "bold" : "normal").setFontSize(size).getTextWidth(latin(t)), hh = size * 0.36, gap = o.gap || 1.7;
      for (const [x, y] of [[X(p[1]) + gap, Y(p[0]) + hh / 2 - 0.2], [X(p[1]) - gap - w, Y(p[0]) + hh / 2 - 0.2], [X(p[1]) - w / 2, Y(p[0]) - gap], [X(p[1]) - w / 2, Y(p[0]) + gap + hh]]) {
        const b = [x - 0.3, y - hh, x + w + 0.3, y + 0.5]; if (b[0] < bx + 1 || b[2] > bx + bw - 1 || b[1] < by + 1 || b[3] > by + bh - 1 || taken.some((q) => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) continue;
        taken.push(b); halo(t, x, y, o); return true;
      } return false;
    };
    list.forEach((r) => { // route number at the far end, moved a little if another number is there
      const e = r.c.line[r.c.line.length - 1]; let x = X(e[1]), y = Y(e[0]); const q = opt.detail ? 2.4 : 1.9;
      for (let i = 0; i < 12 && taken.some((b) => x - q < b[2] && x + q > b[0] && y - q < b[3] && y + q > b[1]); i++) { x = X(e[1]) + Math.cos(i * 0.9) * q * (1.6 + i * 0.25); y = Y(e[0]) + Math.sin(i * 0.9) * q * (1.6 + i * 0.25); }
      doc.setDrawColor("#ffffff"); doc.setFillColor(r.colour); doc.setLineWidth(0.35); doc.circle(x, y, q, "FD"); text(r.no, x, y + (opt.detail ? 1.1 : 0.85), { bold: true, size: opt.detail ? 8.5 : 6.5, colour: "#ffffff", align: "center" }); taken.push([x - q, y - q, x + q, y + q]);
    });
    if (opt.detail) { const r = list[0]; put(r.P.station.name + " Metro", [r.P.station.lat, r.P.station.lon], { bold: true, size: 9, gap: 2 }); put(r.c.end.name, r.c.line[r.c.line.length - 1], { bold: true, size: 9, gap: 3 }); opt.stopsOf(r.c).forEach((s) => put(s.name, s.p, { size: 7 })); }
    stations.filter((s) => !opt.detail || s !== list[0].P.station).forEach((s) => put(s.name, [s.lat, s.lon], { size: opt.detail ? 7.5 : 6.3, bold: !opt.detail, colour: opt.detail ? SOFT : INK }));
    doc.restoreGraphicsState();
    /* frame, scale and north */
    doc.setDrawColor("#8d8799"); doc.setLineWidth(0.25); doc.rect(bx, by, bw, bh, "S");
    const km = [0.2, 0.5, 1, 2, 5].filter((d) => d * k <= 42).pop() || 0.2, len = km * k; doc.setFillColor("#ffffff"); doc.rect(bx + 2, by + bh - 9.5, len + 8, 7.5, "F"); doc.setDrawColor(INK); doc.setLineWidth(0.5); doc.line(bx + 4, by + bh - 4, bx + 4 + len, by + bh - 4); doc.line(bx + 4, by + bh - 5, bx + 4, by + bh - 3); doc.line(bx + 4 + len, by + bh - 5, bx + 4 + len, by + bh - 3); text(`${km < 1 ? km * 1000 + " m" : km + " km"}`, bx + 4 + len / 2, by + bh - 5.4, { size: 7, align: "center" });
    const nx = bx + bw - 6, ny = by + 4; doc.setFillColor(INK); doc.triangle(nx, ny, nx - 1.6, ny + 4.5, nx + 1.6, ny + 4.5, "F"); halo("N", nx, ny + 8, { bold: true, size: 9, align: "center" });
  }
  const extent = (lines, pad) => { const P = lines.flat(), a = P.map((p) => p[0]), b = P.map((p) => p[1]), s = Math.min(...a), n = Math.max(...a), w = Math.min(...b), e = Math.max(...b); return [s - (n - s) * pad, w - (e - w) * pad, n + (n - s) * pad, e + (e - w) * pad]; };
  function heading(title, sub) { doc.setFillColor(DEEP); doc.rect(0, 0, W, 21, "F"); text(title, M, 10.5, { bold: true, size: 15, colour: "#ffffff" }); text(sub, M, 16.8, { size: 9, colour: "#d9cdec" }); }
  function grid(x, y, cols, rows, opt = {}) { // cols: [title, width, align]; returns the y below the table
    const rh = opt.rh || 5.2, size = opt.size || 8, top = () => { doc.setFillColor("#ece6f5"); const w = cols.reduce((s, c) => s + c[1], 0), hh = Math.max(...cols.map((c) => c[0].split("\n").length)) * 3.4 + 2; doc.rect(x, y, w, hh, "F"); let cx = x; cols.forEach(([t, cw, al]) => { t.split("\n").forEach((q, i) => text(q, al === "right" ? cx + cw - 1.2 : cx + 1.2, y + 3.7 + i * 3.4, { bold: true, size, colour: DEEP, align: al })); cx += cw; }); y += hh; };
    top();
    rows.forEach((r) => {
      if (y + rh > H - 16) { doc.addPage(); if (opt.onPage) opt.onPage(); y = 28; top(); }
      let cx = x; cols.forEach(([, cw, al], i) => { let t = latin(r[i] ?? ""); doc.setFont("helvetica", "normal").setFontSize(size); while (t.length > 3 && doc.getTextWidth(t) > cw - 2.2) t = t.slice(0, -2); if (t !== latin(r[i] ?? "")) t += "."; text(t, al === "right" ? cx + cw - 1.2 : cx + 1.2, y + rh - 1.6, { size, bold: i === 0, colour: i === 0 && r.colour ? r.colour : INK, align: al }); cx += cw; });
      y += rh; doc.setDrawColor(LINE); doc.setLineWidth(0.12); doc.line(x, y, cx, y);
    });
    return y;
  }

  App.planPDF = async ({ on, F, ride, stopsOf, pages, status }) => {
    await load("vendor/jspdf.umd.min.js", () => window.jspdf); await load("data/waterareas.js", () => KD.waterareas);
    doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4", compress: true, floatPrecision: 2 }); doc.setProperties({ title: "Kochi Metro feeder plan", subject: "Feeder routes and timetables", creator: "Kochi Metro Feeder Service Planning tool by Devesh Vinayak" });
    const src = { potential: "Estimated demand from open data. It is not a passenger count.", sample: "MADE-UP SAMPLE DATA. Do not use these results.", survey: `Survey data: ${S.fileName}` }[S.source], day = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
    const ok = on.filter((r) => r.tt && r.tt.best), served = (100 * on.reduce((s, r) => s + r.share.demand, 0)) / F.all, from = new Set(on.map((r) => r.P)).size;
    /* page 1: every route in the study area */
    heading("Kochi Metro feeder plan", `${on.length} routes from ${from} stations. ${src}`);
    const big = Math.max(...on.flatMap((r) => r.P.usable.map((n) => n.demand)));
    drawMap([M, 26, W - 2 * M, 233], extent([...on.map((r) => r.c.line), KD.metroline], 0.03), on, { nodes: [...new Set(on.map((r) => r.P))].flatMap((P) => P.usable.map((n) => [n.p, 0.4 + 2.2 * Math.sqrt(n.demand / big)])) });
    let x = M; const key = (draw, t, w) => { draw(x, 264.5); text(t, x + 9, 265.5, { size: 8 }); x += w; };
    key((a, b) => { ["#c22f2f", "#1f5fb4", "#00786c"].forEach((c, i) => { doc.setDrawColor(c); doc.setLineWidth(1); doc.line(a + i * 2.4, b, a + 2.2 + i * 2.4, b); }); }, "Feeder route, number at far end", 53);
    key((a, b) => { doc.setDrawColor("#1c1c1c"); doc.setLineWidth(0.9); doc.line(a, b, a + 7, b); doc.setFillColor("#ffffff"); doc.setLineWidth(0.4); doc.circle(a + 3.5, b, 0.9, "FD"); }, "Kochi Metro", 31);
    key((a, b) => { doc.setFillColor("#0a63b0"); doc.rect(a + 2.6, b - 0.9, 1.8, 1.8, "F"); }, "Water Metro", 30);
    key((a, b) => { doc.setFillColor("#d9c8ef"); doc.circle(a + 3.5, b, 1.9, "F"); }, "Demand area, size = demand", 48);
    text(`These routes serve ${fmt(served, 0)}% of the feeder demand in the study area. Total length ${fmt(on.reduce((s, r) => s + r.c.km, 0), 0)} km, ${ok.reduce((s, r) => s + r.tt.fleet, 0)} buses, ${fmt(ok.reduce((s, r) => s + r.tt.best.trips, 0), 0)} trips a day.`, M, 273, { bold: true, size: 9.5 });
    text("Roads, water: \u00a9 OpenStreetMap contributors. Stations: Kochi Metro Rail Limited.", M, 279, { size: 7.5, colour: SOFT });
    /* page 2: table of routes */
    doc.addPage(); const top = () => heading("Routes", "Demand is the share of all feeder demand in the study area. Waits are averages in minutes."); top();
    grid(M, 28, [["No.", 9, "right"], ["From", 32], ["To", 40], ["Path", 19], ["Km", 10, "right"], ["Ride\n(min)", 11, "right"], ["Demand", 14, "right"], ["Buses", 11, "right"], ["Trips\na day", 11, "right"], ["Train to\nfeeder", 13, "right"], ["Feeder\nto train", 12, "right"]],
      on.map((r) => { const b = r.tt && r.tt.best; return Object.assign([r.no, r.P.station.name, r.c.end.name, ord(r.c.rank) + (r.c === r.best ? " (best)" : ""), r.c.km.toFixed(1), fmt(ride(r), 0), ((100 * r.share.demand) / F.all).toFixed(1) + "%", b ? r.tt.fleet : "-", b ? b.trips : "-", b ? b.waitToBus.toFixed(1) : "-", b ? b.waitToTrain.toFixed(1) : "-"], { colour: r.colour }); }), { onPage: top, size: 7.8, rh: on.length > 45 && on.length < 52 ? 4.75 : 5.2 });
    /* one page for each route */
    if (pages) for (const [i, r] of on.entries()) {
      if (i % 4 === 0) { status(`Drawing route ${i + 1} of ${on.length}\u2026`); await new Promise((q) => setTimeout(q, 0)); }
      const t = r.tt, b = t && t.best, stops = stopsOf(r.c); doc.addPage();
      heading(`Route ${r.no}: ${r.P.station.name} Metro to ${r.c.end.name}`, `${ord(r.c.rank)} shortest path${r.c === r.best ? ", the best one" : ""}. ${src}`);
      const facts = [["Length", r.c.km.toFixed(1) + " km"], ["Ride", fmt(ride(r), 0) + " min"], ["Demand served", fmt((100 * r.share.demand) / F.all) + "%"], ...(b ? [["Buses", t.fleet], ["Trips a day", b.trips], ["First bus", E.hhmm(b.rows[0].depart)], ["Last bus", E.hhmm(b.rows[b.trips - 1].depart)]] : [])], cw = (W - 2 * M) / facts.length;
      facts.forEach(([n, v], j) => { text(n, M + j * cw, 27.5, { size: 8, colour: SOFT }); text(v, M + j * cw, 33, { bold: true, size: 11.5 }); });
      drawMap([M, 37, W - 2 * M, 118], extent([r.c.line, [[r.P.station.lat, r.P.station.lon]]], 0.09), [r], { detail: true, stopsOf });
      let y = 163; text("Stops, with minutes from the metro station", M, y, { bold: true, size: 10.5, colour: DEEP }); y += 5;
      const all = [[0, r.P.station.name + " Metro"], ...stops.map((s) => [(s.km / r.P.o.speed) * 60, s.name])], per = Math.ceil(all.length / 3), sw = (W - 2 * M) / 3;
      all.forEach(([m, n], j) => { const cx = M + Math.floor(j / per) * sw, cy = y + (j % per) * 4.5; text(fmt(m, 0), cx + 5, cy, { size: 8.5, bold: true, align: "right" }); text(n, cx + 7.5, cy, { size: 8.5 }); });
      y += per * 4.5 + 5; text(`Buses leave ${r.P.station.name} Metro at`, M, y, { bold: true, size: 10.5, colour: DEEP }); y += 2.5;
      if (!b) { text(t ? "No timetable: " + t.error : "No timetable", M, y + 5); continue; }
      const hours = new Map(); b.rows.forEach((q) => { const u = Math.floor(q.depart / 60); (hours.get(u) || hours.set(u, []).get(u)).push(q); });
      const cells = [...hours].flatMap(([u, q]) => { const out = []; for (let j = 0; j < q.length; j += 10) out.push([u, q.slice(j, j + 10), j]); return out; }), rows = Math.ceil(cells.length / 2), colw = (W - 2 * M) / 2;
      cells.forEach(([u, q, more], j) => { const cx = M + Math.floor(j / rows) * colw, cy = y + (j % rows) * 5.4; doc.setFillColor(j % rows % 2 ? "#ffffff" : "#f8f6fb"); doc.rect(cx, cy, colw - 3, 5.4, "F"); if (!more) text(String(u).padStart(2, "0"), cx + 2, cy + 3.9, { bold: true, size: 9.5, colour: DEEP }); q.forEach((z, g) => text(String(Math.round(z.depart) % 60).padStart(2, "0"), cx + 12 + g * 7.4, cy + 3.9, { size: 9.5 })); });
      y += rows * 5.4 + 5;
      text(`Round trip ${t.o.run} min, layover ${t.o.cycle - t.o.run} min. Average wait: train to feeder ${fmt(b.waitToBus)} min, feeder to train ${fmt(b.waitToTrain)} min. With equal gaps: ${fmt(t.even.waitToBus)} and ${fmt(t.even.waitToTrain)} min.${t.use.breaks.length ? " Charging: " + t.use.breaks.map((q) => `bus ${q.bus} ${E.hhmm(q.from)} to ${E.hhmm(q.to)}`).join(", ") + "." : ""}`, M, y, { size: 8.5, width: W - 2 * M });
    }
    /* notes */
    doc.addPage(); heading("Notes", "How to read this plan"); let y = 32;
    [["Data", `${src} ${$("ttsource").textContent}`], ["Routes", "Each station's demand areas are matched to the road network. The set of routes with the least riding time and unserved demand is chosen, with at most one route to each place (Verma and Dhingra, 2005). A station gets another route only if it serves enough extra demand."],
      ["Timetables", "Train times stay fixed. Feeder departures are chosen to reduce waiting between train and bus, within the buses, capacity and charging breaks (model based on Dou, Gong, Guo and Tao, 2017)."],
      ["Passengers", `An average of ${$("friders").value} passengers a day each way on a route in the full plan is assumed, shared out by demand. Buses and trips change with this number.`],
      ["Check on the ground", "One-way streets, narrow roads and turning restrictions are not included. Bus stops come from open data (Jungle Bus, 2022) and are suggestions. One average bus speed is used. Travel by boat and Water Metro is not included."],
      ["Status", "An academic prototype. It is not an official plan of Kochi Metro Rail Limited or the Indian Institute of Science."]].forEach(([a, b]) => { text(a, M, y, { bold: true, size: 10.5, colour: DEEP }); y += 5; const l = doc.setFont("helvetica", "normal").setFontSize(9.5).splitTextToSize(latin(b), W - 2 * M); text(b, M, y, { size: 9.5, width: W - 2 * M }); y += l.length * 4.2 + 5; });
    if (F.skipped.length) { text("Stations without a route", M, y, { bold: true, size: 10.5, colour: DEEP }); text(F.skipped.map(([s, w]) => `${s}: ${w}`).join(" "), M, y + 5, { size: 9.5, width: W - 2 * M }); }
    const n = doc.getNumberOfPages(); for (let p = 1; p <= n; p++) { doc.setPage(p); text(`Made on ${day} with the Kochi Metro Feeder Service Planning tool by Devesh Vinayak`, M, H - 7, { size: 7.5, colour: SOFT }); text(`${p} / ${n}`, W - M, H - 7, { size: 7.5, colour: SOFT, align: "right" }); }
    return doc;
  };
})();
