/* ORR viewer: draws an Open Race Record (ORR) file as a race page.
 *
 *   ORRView.renderHTML(doc, options) -> HTML text   (no browser needed: runs at build time for static pages)
 *   ORRView.enhance(element)                        (optional, in a browser: class tabs show one class at a time)
 *
 * The page: per class, the finish order and the speed order side by side (a time board alone, full width, when the
 * race has no finish order), then how the result was decided, final first: finals, mains and bracket rounds, the
 * organizer's own qualifying ranking (kept apart from the speed order: it is a different list), qualifying rounds
 * and practice. Heats are <details>, so the page works without JavaScript.
 *
 * Options (all optional):
 *   classId      draw this class only (no tabs)
 *   omit         parts to leave out: "header", "results" (the finish/speed tables, for a site that draws its own),
 *                "ratings"
 *   name(p)      HTML for a participant (default: callsign, then name, escaped)
 *   href(p)      a link for a participant, or null
 *   open         session kinds open by default (default: final, main, bracket-round)
 *   idPrefix     prefix for element ids (default "orr")
 *
 * Plain script: works as a CommonJS module (require), a <script> tag (window.ORRView) or inlined in a page.
 */
(function (root) {
  "use strict";
  var VERSION = "0.4.2";
  var ORDER = {"race": 0, "final": 0, "main": 1, "bracket-round": 2, "heat-round": 3, "stage": 3, "qualifying": 5, "practice": 6};
  var KIND_LABEL = {"race": "Race", "final": "Final", "main": "Mains", "bracket-round": "Bracket", "heat-round": "Heat rounds",
    "stage": "Stage", "qualifying": "Qualifying", "practice": "Practice"};
  var CLASS_LABEL = {grid: "Starting grid", qualifying: "Qualifying"};
  var CONTROL = {"safety-car": "Safety car", "virtual-safety-car": "Virtual safety car", "full-course-yellow": "Full-course yellow", "false-start": "False start",
    "yellow": "Yellow flag", "red-flag": "Red flag", "restart": "Restart", "rerun": "Run again", "shortened": "Shortened",
    "abandoned": "Abandoned", "other": ""};
  var STATUS = {dns: "DNS", dnf: "DNF", dq: "DQ", nc: "NC"};
  /* measures:begin (made by tools/sync.py from schema/measures.json) */
  var MEASURES = [
    ["best_lap", "fastest lap"],
    ["best_{n}_consecutive", "best {n} consecutive laps"],
    ["best_{n}_consecutive_avg", "best {n} consecutive laps, average"],
    ["best_{n}_laps", "best {n} laps"],
    ["best_{n}_laps_avg", "average of the best {n} laps"],
    ["time_{n}_laps", "time for {n} laps"],
    ["total_time", "total time"],
    ["avg_lap", "average lap"],
    ["laps", "laps"],
    ["laps_then_time", "laps, then time"],
    ["first_to_laps", "first to the line"],
    ["points", "points"],
    ["published_time", "time"],
    ["corrected_time", "corrected time"],
    ["elimination", "order of elimination"]];
  /* measures:end */
  function measureText(name) {  // "best_3_consecutive" -> "best 3 consecutive laps"
    for (var i = 0; i < MEASURES.length; i++) {
      var rx = new RegExp("^" + MEASURES[i][0].replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace("{n}", "([0-9]+)") + "$");
      var m = rx.exec(name || "");
      if (m) return MEASURES[i][1].replace("{n}", m[1] || "");
    }
    return "";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return {"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]; });
  }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function secs(s) {
    s = num(s); if (s == null) return "";
    if (s < 60) return s.toFixed(3);
    var hr = Math.floor(s / 3600), m = Math.floor((s - hr * 3600) / 60), r = s - hr * 3600 - m * 60;
    return (hr ? hr + ":" + (m < 10 ? "0" : "") : "") + m + ":" + (r < 10 ? "0" : "") + r.toFixed(3);
  }
  function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

  function inClass(x, cid, single) {
    if (single) return true;
    if (x["class"]) return x["class"] === cid;
    return typeof x.id === "string" && x.id.slice(-(cid.length + 1)) === "-" + cid;
  }

  function roles(cls) {
    var r = {finish: null, speed: null, official: null, other: []};
    cls.forEach(function (c) {
      if (c.kind === "finish" && !r.finish) r.finish = c;
      else if (c.kind === "official" && !r.official) r.official = c;
      else if (c.kind === "speed" && !r.speed && /^speed(-|$)/.test(c.id || "")) r.speed = c;
      else r.other.push(c);
    });
    if (!r.speed) for (var i = 0; i < r.other.length; i++) if (r.other[i].kind === "speed" && !r.other[i].published) { r.speed = r.other.splice(i, 1)[0]; break; }
    return r;
  }

  function sameOrder(a, b) {
    if (!a || !b || a.entries.length !== b.entries.length) return false;
    for (var i = 0; i < a.entries.length; i++) if (a.entries[i].participant !== b.entries[i].participant) return false;
    return true;
  }

  function makeWho(doc, o) {
    var parts = Object.create(null);
    (doc.participants || []).forEach(function (p) { parts[p.id] = p; });
    (doc.participants || []).forEach(function (p) {
      if (p.ref && !parts[p.ref]) parts[p.ref] = p;
    });
    var orgs = Object.create(null);
    (doc.organizations || []).forEach(function (g) { orgs[g.id] = g; });
    function label(p) {
      return esc(p.callsign || p.name || ("Unknown participant (" + p.id + ")"));
    }
    var who = function (pid) {
      var p = parts[pid] || {id: pid};
      var h = o.name ? o.name(p) : null;
      if (h == null) {
        h = label(p);
        if (p.callsign && p.name && p.name !== p.callsign) h += ' <span class="orr-sub">' + esc(p.name) + "</span>";
      }
      var u = o.href ? o.href(p) : null;
      return u ? '<a href="' + esc(u) + '">' + h + "</a>" : h;
    };
    who.org = function (id) { var g = orgs[id] || {}; return esc(g.name || id); };
    who.short = function (pid) { var p = parts[pid] || {id: pid}; return label(p); };
    who.members = function (pid) { var p = parts[pid]; return p && p.members ? p.members : null; };
    who.label = function (E) {  // "Team" when every entry is a team, else "Racer"
      return E.length && E.every(function (e) { var p = parts[e.participant]; return p && p.type === "team"; }) ? "Team" : "Racer";
    };
    return who;
  }

  var SCOPE = {team: ["Team", "Teams"], manufacturer: ["Maker", "Makers"], nation: ["Nation", "Nations"], club: ["Club", "Clubs"]};

  function table(head, rows, cls) {
    return '<div class="orr-tw"><table class="orr-t' + (cls ? " " + cls : "") + '"><thead><tr>' +
      head.map(function (c) { return "<th" + (c[1] ? ' class="orr-n"' : "") + ">" + esc(c[0]) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + rows.map(function (r) {
        return "<tr>" + r.map(function (v, i) { return "<td" + (head[i][1] ? ' class="orr-n"' : "") + ">" + (v == null ? "" : v) + "</td>"; }).join("") + "</tr>";
      }).join("") + "</tbody></table></div>";
  }

  function pos(e) {
    var st = e.status && STATUS[e.status];
    if (e.position == null) return st ? '<span class="orr-st">' + st + "</span>" : "";
    return esc(e.position) + (st ? ' <span class="orr-st">' + st + "</span>" : "");
  }

  function markOf(e, c) {
    if (num(e.mark) != null) return secs(e.mark);
    if (e.marks) for (var k in e.marks) if (num(e.marks[k]) != null) return secs(e.marks[k]);
    if (e.result != null) return esc(e.result);
    return "";
  }

  function measureLabel(c) {
    return c.measure_label || (c.measure && measureText(c.measure)) || "";
  }

  function classTable(c, who, timeLabel) {
    var hasMark = c.entries.some(function (e) { return markOf(e, c) !== ""; });
    var hasLaps = c.entries.some(function (e) { return e.lap_count != null; });
    var hasPoints = !hasMark && c.entries.some(function (e) { return num(e.points) != null; });
    var hasTime = !hasMark && c.entries.some(function (e) { return num(e.total_time) != null; });
    var head = [["#", 1], [SCOPE[c.scope] ? SCOPE[c.scope][0] : who.label(c.entries), 0]];
    if (hasLaps) head.push(["Laps", 1]);
    if (hasMark) head.push([timeLabel || "Time", 1]);
    if (hasTime) head.push(["Time", 1]);
    if (hasPoints) head.push(["Points", 1]);
    return table(head, c.entries.map(function (e) {
      var name = e.org != null && who.org ? who.org(e.org) : who(e.participant);
      if (e.org != null && e.members && e.members.length) name += ' <span class="orr-sub">' + e.members.map(function (m) { return who(m); }).join(", ") + "</span>";
      else if (e.participant != null && who.members && who.members(e.participant)) name += ' <span class="orr-sub">' + who.members(e.participant).map(who.short).join(", ") + "</span>";
      var r = [pos(e), name + penaltyNote(e) + (e.note ? '<span class="orr-note">' + esc(e.note) + "</span>" : "")];
      if (hasLaps) r.push(e.lap_count == null ? "" : esc(e.lap_count));
      if (hasMark) r.push(markOf(e, c));
      if (hasTime) r.push(secs(e.total_time));
      if (hasPoints) r.push(num(e.points) == null ? "" : esc(e.points));
      return r;
    }));
  }

  function penaltyNote(e) {
    return (e.penalties || []).length ? '<span class="orr-note">' + e.penalties.map(function (p) {
      return esc([p.effect, p.what && "(" + p.what + ")"].filter(Boolean).join(" "));
    }).join("; ") + "</span>" : "";
  }

  function lapRange(a, b) { return a == null ? "" : a === b || b == null ? "lap " + a : "laps " + a + "–" + b; }

  function stintText(st, who, showEq) {
    var eq = showEq && st.equipment ? Object.keys(st.equipment).map(function (k) {
      var v = st.equipment[k]; return v && typeof v === "object" ? (v.spec || v.model || v.brand || "") : v;
    }).filter(Boolean).join(", ") : "";
    var label = [st.member != null ? (who.short ? who.short(st.member) : who(st.member)) : "", esc(eq)].filter(Boolean).join(" ");
    var range = st.lap_from == null ? "" : st.lap_from + (st.lap_to != null && st.lap_to !== st.lap_from ? "–" + st.lap_to : "");
    return label + (range ? ' <span class="orr-m">' + range + "</span>" : "");
  }

  function controlLine(h) {
    return (h.race_control || []).length ? '<p class="orr-note orr-rc">' + h.race_control.map(function (c) {
      var what = CONTROL[c.kind] != null ? CONTROL[c.kind] : c.kind;
      return esc([what, lapRange(c.lap_from, c.lap_to)].filter(Boolean).join(", ")) + (c.what ? " (" + esc(c.what) + ")" : "");
    }).join(" · ") + "</p>" : "";
  }

  function heatTable(h, who, s) {
    var E = h.entries || [];
    var best = function (e) {
      if (e.marks && num(e.marks.best_lap) != null) return e.marks.best_lap;
      var l = (e.laps || []).filter(function (x) { return num(x) != null && x > 0; });
      return l.length ? Math.min.apply(null, l) : null;
    };
    var has = function (f) { return E.some(function (e) { return f(e) != null && f(e) !== ""; }); };
    var cols = [["#", 1, pos], [who.label(E), 0, function (e) { return who(e.participant); }]];
    if (has(function (e) { return e.lap_count; })) cols.push(["Laps", 1, function (e) { return e.lap_count == null ? "" : esc(e.lap_count); }]);
    if (has(function (e) { return num(e.total_time); })) cols.push(["Time", 1, function (e) { return secs(e.total_time); }]);
    if (has(best)) cols.push(["Best lap", 1, function (e) { return secs(best(e)); }]);
    if (has(function (e) { return e.points; })) cols.push(["Pts", 1, function (e) { return e.points == null ? "" : esc(e.points); }]);
    if (E.some(function (e) { return (e.pit_stops || []).length; })) cols.push(["Stops", 1, function (e) { return (e.pit_stops || []).length || ""; }]);
    if (E.some(function (e) { return (e.stints || []).length > 1 || (e.stints || []).some(function (st) { return st.member != null; }); }))
      cols.push([s && s.format && s.format.legs ? "Legs" : "Stints", 0, function (e) {
        var S = e.stints || [], eqs = S.map(function (st) { return JSON.stringify(st.equipment || null); });
        var showEq = eqs.some(function (x) { return x !== eqs[0]; }) || S.every(function (st) { return st.member == null; });
        return '<span class="orr-laps">' + S.map(function (st) { return stintText(st, who, showEq); }).join(" · ") + "</span>"; }]);
    if (E.some(function (e) { return (e.laps || []).length > 1; })) cols.push(["Laps", 0, function (e) {
      var L = e.laps || [];
      if (!L.length) return "";
      var txt = '<span class="orr-laps">' + L.map(function (x) { var v = typeof x === "object" && x ? x.time : x; return num(v) == null ? "–" : v.toFixed(2); }).join(" · ") + "</span>";
      return L.length > 20 ? '<details class="orr-lapx"><summary>' + L.length + " laps</summary>" + txt + "</details>" : txt; }]);
    return table(cols.map(function (c) { return [c[0], c[1]]; }), E.map(function (e) { return cols.map(function (c) { return c[2](e); }); }), "orr-heat");
  }

  function sessionBlock(s, who, o) {
    var heats = s.heats || [];
    var open = (o.open || ["race", "final", "main", "bracket-round"]).indexOf(s.kind) >= 0;
    var n = heats.length, fmt = s.format && s.format.type ? s.format.type.replace(/-/g, " ") : "";
    var h = '<details class="orr-s orr-k-' + esc(s.kind || "x") + '"' + (open ? " open" : "") + "><summary><b>" + esc((s.group && s.name && s.name.indexOf(s.group) < 0 ? s.group + " · " : "") + (s.name || KIND_LABEL[s.kind] || s.id)) +
      "</b> <span class=\"orr-m\">" + [n > 1 ? n + " heats" : "", fmt && fmt !== "heats" ? esc(fmt) : "", s.date ? esc(s.date) : ""]
        .filter(Boolean).map(function (x) { return "· " + x; }).join(" ") + "</span></summary>";
    if (s.note) h += '<p class="orr-note">' + esc(s.note) + "</p>";
    heats.forEach(function (ht) {
      if (n > 1 || ht.name && (s.name || "").indexOf(ht.name) < 0) h += '<p class="orr-hn">' + esc(ht.name || ht.id) + "</p>";
      h += heatTable(ht, who, s) + controlLine(ht);
    });
    return h + "</details>";
  }

  function classSection(doc, cid, single, o, who) {
    var C = (doc.classifications || []).filter(function (c) { return inClass(c, cid, single) && (c.entries || []).length; });
    var S = (doc.sessions || []).filter(function (s) { return inClass(s, cid, single) && (s.heats || []).length; });
    var R = roles(C), h = "";
    var omit = o.omit || [];
    if (omit.indexOf("results") < 0) {
      var fin = R.finish || R.official, spd = R.speed;
      if (fin && spd) {
        h += '<div class="orr-two"><div><h3>Final result</h3>' + classTable(fin, who) + "</div><div><h3>Fastest</h3>" +
          classTable(spd, who, measureLabel(spd) ? cap(measureLabel(spd)) : "Time") + "</div></div>";
      } else if (fin) {
        h += "<h3>Final result</h3>" + classTable(fin, who);
      } else if (spd) {
        h += '<div class="orr-board"><h3>Time board</h3>' + classTable(spd, who, measureLabel(spd) ? cap(measureLabel(spd)) : "Time") + "</div>";
      }
    }
    var decided = "";
    if (R.official && R.finish && !sameOrder(R.official, R.finish))
      decided += "<h4>Organizer's classification</h4>" + (R.official.method ? '<p class="orr-m">' + esc(R.official.method) + "</p>" : "") + classTable(R.official, who);
    var sorted = S.map(function (s, i) { return [s, i]; }).sort(function (a, b) {
      var ka = ORDER[a[0].kind] != null ? ORDER[a[0].kind] : 4, kb = ORDER[b[0].kind] != null ? ORDER[b[0].kind] : 4;
      if (ka === 1 && kb === 1) return String(a[0].name || "").localeCompare(String(b[0].name || ""), "en", {numeric: true});  // mains: A before B before C, legs in order
      return ka - kb || (ka < 5 ? b[1] - a[1] : a[1] - b[1]);  // finals and brackets latest round first; qualifying and practice in order
    }).map(function (x) { return x[0]; });
    var before = sorted.filter(function (s) { return (ORDER[s.kind] != null ? ORDER[s.kind] : 4) < 5; });
    var after = sorted.filter(function (s) { return (ORDER[s.kind] != null ? ORDER[s.kind] : 4) >= 5; });
    decided += before.map(function (s) { return sessionBlock(s, who, o); }).join("");
    R.other.forEach(function (c) {
      var ml = measureLabel(c);
      decided += '<div class="orr-q"><h4>' + (/qualif|organizer/i.test(c.id + " " + (c.name || "")) || c.kind === "speed" ? "Qualifying ranking" : esc(c.name || CLASS_LABEL[c.kind] || (SCOPE[c.scope] ? SCOPE[c.scope][1] : cap(c.kind)))) +
        (ml ? ' <span class="orr-m">· ' + esc(ml) + "</span>" : "") + "</h4>" +
        (c.method && (!ml || c.method.indexOf(ml) < 0) ? '<p class="orr-m">' + esc(c.method) + "</p>" : "") + classTable(c, who, ml ? cap(ml.replace(/\s*\(.*\)$/, "")) : "Result") + "</div>";
    });
    decided += after.map(function (s) { return sessionBlock(s, who, o); }).join("");
    if (decided) h += '<div class="orr-decided"><h3>How the result was decided</h3>' + decided + "</div>";
    return h;
  }

  function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

  function ratingNum(v) {
    if (typeof v !== "number") return v == null ? "" : esc(v);
    return esc(Math.round(v) === v ? String(v) : String(Math.round(v * 100) / 100));
  }

  function className(doc, id) {
    var c = (doc.classes || []).find(function (item) { return item.id === id; });
    return esc(c && c.name || id);
  }

  function seasonHTML(doc, who, o) {
    var series = doc.series || {}, season = doc.season || {};
    var h = '<div class="orr" data-orr-version="' + VERSION + '">';
    if (!(o.omit || []).includes("header")) {
      h += '<header class="orr-head"><h2>' + [series.name || series.id, season.name || season.id]
        .filter(Boolean).map(esc).join(" · ") + "</h2></header>";
    }
    if (!(o.omit || []).includes("ratings")) h += ratingsSection(doc, who, o);
    (doc.standings || []).forEach(function (s) {
      if (o.classId && s.class && o.classId !== s.class) return;
      h += "<h3>Standings" + (s.class ? " · " + className(doc, s.class) : "") +
        (s.after_round ? " · after " + esc(s.after_round) : "") + "</h3>";
      h += table([["Place",1],["Entrant",0],["Points",1]], (s.entries || []).map(function (e) {
        return [esc(e.position), e.org ? who.org(e.org) : who(e.participant), esc(e.points)];
      }));
    });
    if ((doc.rounds || []).length) {
      h += "<h3>Rounds</h3>" + table([["Round",0],["Date",0],["Event",0],["Status",0]],
        doc.rounds.map(function (r) { return [esc(r.name || r.id), esc(r.date), esc(r.event), esc(r.status)]; }));
    }
    return h + "</div>";
  }

  function ratingsSection(doc, who, o) {
    var R = (doc.ratings || []).filter(function (r) {
      return (r.entries || []).length && (!o.classId || !r.class || r.class === o.classId);
    });
    if (!R.length) return "";
    return '<div class="orr-ratings"><h3>Ratings</h3>' + R.map(function (r) {
      var dims = (r.dimensions || []).slice();
      if (!dims.length) {  // no dimensions declared: take them from the values, in order seen
        var seen = {};
        r.entries.forEach(function (e) { Object.keys(e.values || {}).forEach(function (k) { if (!seen[k]) { seen[k] = 1; dims.push({key: k}); } }); });
      }
      var prim = dims.filter(function (d) { return d.key === r.primary; })[0] || dims[0];
      var val = function (e, d) { var v = (e.values || {})[d.key]; return v != null && typeof v === "object" ? v : {value: v}; };
      var E = r.entries.slice();
      if (prim) E.sort(function (a, b) {
        var x = val(a, prim).value, y = val(b, prim).value;
        if (typeof x !== "number") return 1; if (typeof y !== "number") return -1;
        return prim.higher_is_better === false ? x - y : y - x;
      });
      var when = {before: "before the race", after: "after the race"}[r.when];
      var h = "<h4>" + esc(r.system) + ' <span class="orr-m">' +
        [r.class ? className(doc, r.class) : "", r.after_round ? "after " + esc(r.after_round) : "", r.version ? "version " + esc(r.version) : "", when, r.as_of ? "as of " + esc(r.as_of) : ""].filter(Boolean).map(function (x) { return "· " + x; }).join(" ") + "</span></h4>";
      if (r.method) h += '<p class="orr-m">' + esc(r.method) + "</p>";
      if ((r.field || []).length) h += '<p class="orr-m">Field: ' + r.field.map(function (f) {
        var d = dims.filter(function (x) { return x.key === f.dimension; })[0];
        return (d ? esc(d.name || d.key) + " " : "") + ratingNum(f.value) + (f.method ? " (" + esc(f.method) + ")" : "");
      }).join(" · ") + "</p>";
      var head = [["Racer", 0]].concat(dims.map(function (d) { return [d.name || cap(d.key), 1]; }));
      return h + table(head, E.map(function (e) {
        return [who(e.participant)].concat(dims.map(function (d) {
          var v = val(e, d);
          if (v.value == null && v.grade == null) return "";
          var extra = [];
          if (v.rank != null) extra.push("#" + esc(v.rank) + (v.of ? " of " + esc(v.of) : ""));
          if (typeof v.uncertainty === "number") extra.push("uncertainty " + ratingNum(v.uncertainty));
          if (typeof v.change === "number" && v.change) extra.push((v.change > 0 ? "+" : "\u2212") + ratingNum(Math.abs(v.change)));
          if (v.provisional) extra.push("provisional");
          return (v.grade != null ? esc(v.grade) + (v.value != null ? " " : "") : "") + (v.value != null ? ratingNum(v.value) : "") +
            (extra.length ? ' <span class="orr-sub">' + extra.join(" · ") + "</span>" : "");
        }));
      }));
    }).join("") + "</div>";
  }

  function renderHTML(doc, options) {
    var o = options || {}, P = o.idPrefix || "orr", who = makeWho(doc, o);
    if (doc.kind === "season") return seasonHTML(doc, who, o);
    var classes = (doc.classes || []).slice();
    if (!classes.length) classes = [{id: "_", name: ""}];
    var single = classes.length === 1;
    if (o.classId) {
      var only = classes.filter(function (c) { return c.id === o.classId; });
      if (only.length) { classes = only; } else { single = true; classes = [classes[0]]; }
    }
    var h = '<div class="orr" data-orr-version="' + VERSION + '">';
    if (!o.omit || o.omit.indexOf("header") < 0) {
      var ev = doc.event || {};
      if (!o.classId && (ev.name || ev.id || ev.date || ev.date_end)) h += '<header class="orr-head"><h2>' + esc(ev.name || ev.id || "") + '</h2><p class="orr-m">' +
        [ev.date_end && ev.date_end !== ev.date ? (ev.date ? ev.date + " to " : "Ended ") + ev.date_end : ev.date, ev.venue && (ev.venue.name || ev.venue), ev.country,
         ev.sim && [ev.sim.title, ev.sim.version].filter(Boolean).join(" ") + (ev.sim.track ? ", " + ev.sim.track : "")]
          .filter(Boolean).map(esc).join(" · ") + "</p></header>";
    }
    if (classes.length > 1) {
      h += '<nav class="orr-tabs" role="tablist">' + classes.map(function (c, i) {
        return '<a role="tab" href="#' + P + "-c-" + slug(c.id) + '"' + (i ? "" : ' aria-selected="true"') + ">" + esc(c.name || c.id) + "</a>";
      }).join("") + "</nav>";
    }
    classes.forEach(function (c) {
      var body = classSection(doc, c.id, single || !!o.classId && classes.length === 1 && (doc.classes || []).length <= 1, o, who);
      h += '<section class="orr-class" id="' + P + "-c-" + slug(c.id) + '">' + (classes.length > 1 ? "<h2 class=\"orr-cn\">" + esc(c.name || c.id) + "</h2>" : "") + body + "</section>";
    });
    if (!o.omit || o.omit.indexOf("ratings") < 0) h += ratingsSection(doc, who, o);
    return h + "</div>";
  }

  function enhance(el) {
    if (!el || !el.querySelectorAll) return;
    el.querySelectorAll(".orr").forEach(function (box) {
      var tabs = box.querySelectorAll(".orr-tabs a"), secs_ = box.querySelectorAll(".orr-class");
      if (!tabs.length) return;
      var show = function (id) {
        secs_.forEach(function (s) { s.hidden = "#" + s.id !== id; });
        tabs.forEach(function (t) { t.setAttribute("aria-selected", t.getAttribute("href") === id ? "true" : "false"); });
      };
      tabs.forEach(function (t) { t.addEventListener("click", function (ev) { ev.preventDefault(); show(t.getAttribute("href")); }); });
      box.classList.add("orr-js");
      show(tabs[0].getAttribute("href"));
    });
  }

  var api = {renderHTML: renderHTML, enhance: enhance, measureText: measureText, version: VERSION, _secs: secs};
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ORRView = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
