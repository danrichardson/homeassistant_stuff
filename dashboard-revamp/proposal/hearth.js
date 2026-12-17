/* Hearth mock dashboard: a clickable picture of the proposal, not the product.
   One class, no dependencies. Each instance renders the same four tiles and lets the shell choose an
   arrangement from the room it is given: stack (phone), rail + stage (tablet, half a laptop screen),
   overview (a laptop window that fits all four). Values come from the scenarios below. ASCII only:
   every special character is an HTML entity. */
(function () {
  "use strict";

  var ORDER = ["energy", "climate", "music", "house"];
  var NAMES = { energy: "Energy", climate: "Climate", music: "Music", house: "House" };
  var ICONS = { energy: "zap", climate: "thermo", music: "music", house: "home" };

  var I = {
    zap: '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    tower: '<path d="M12 2 7 22M12 2l5 20M5 9h14M8 15h8M9 9l7 6M15 9l-7 6"/>',
    battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 10v4M9.5 10v4M13 10v4"/>',
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    thermo: '<path d="M14 14.8V4.5a2.5 2.5 0 0 0-5 0v10.3a4.5 4.5 0 1 0 5 0z"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.8l-12-7.5A1 1 0 0 0 7 4.5z"/>',
    pause: '<rect x="6" y="4" width="4.5" height="16" rx="1.2"/><rect x="13.5" y="4" width="4.5" height="16" rx="1.2"/>',
    next: '<path d="M5 5v14l10-7z"/><path d="M19 5v14"/>',
    prev: '<path d="M19 5v14L9 12z"/><path d="M5 5v14"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.7-1.5"/>',
    door: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18M14.5 12v.01"/>',
    win: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M4 12h16"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.3 1.1 2.2h5c.1-.9.5-1.7 1.1-2.2A6 6 0 0 0 12 3z"/>',
    cloud: '<path d="M18 10h-1.3A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    rain: '<path d="M8 19v2M12 20v2M16 19v2"/><path d="M20 15.6A5 5 0 0 0 18 6h-1.3A8 8 0 1 0 4 14.3"/>',
    power: '<path d="M18.4 6.6a9 9 0 1 1-12.8 0M12 2v10"/>',
    vol: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    tv: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="m17 2-5 5-5-5"/>',
    ext: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>',
    snow: '<path d="M12 2v20M4.2 6.5l15.6 11M19.8 6.5l-15.6 11"/>',
    walk: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
    speaker: '<rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/>'
  };
  function ic(n, cls) {
    return '<svg class="ic' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" aria-hidden="true">' + I[n] + "</svg>";
  }

  /* ---------------- scenarios ---------------- */
  var FAVS = [["Favs Mix", 1], ["Lo-Fi Chill", 2], ["KMHD jazz", 3], ["NPR News", 4], ["Moodfood", 6], ["Meditation", 7],
    ["Journey", 5], ["Love Songs", 4], ["Exploration", 1], ["Lo-Fi Station", 7], ["TRON: Legacy", 3], ["Moodswings 3", 6]];
  var ROOMS = ["Kitchen", "Dining room", "Living room", "Entry", "Office", "TV room", "Bedroom"];
  var LIGHTS = ["Porch", "Back porch", "Side door", "Garage", "Upstairs", "Basement front", "Basement back", "Stairs"];
  var FC = [["Today", "rain", 49, 41], ["Mon", "rain", 51, 40], ["Tue", "rain", 47, 44], ["Wed", "rain", 54, 43], ["Thu", "rain", 56, 48]];

  function lights(on) { return LIGHTS.map(function (n) { return [n, on.indexOf(n) >= 0, 80]; }); }
  function windows(open) {
    return ["Dan's window", "Dining room window", "Living room left", "Living room right", "Office window", "TV room window"]
      .map(function (n) { return [n, open.indexOf(n) >= 0]; });
  }

  var SCN = {
    /* Values read from the live system on Sunday 22 Nov 2026, 3:45 PM, rounded. */
    sunday: {
      clock: "3:45", date: "Sunday, November 22", endH: 15.75,
      energy: {
        head: "On the grid, off-peak", sub: "Battery is kept for Monday 7 AM", attn: false, mode: "pv",
        gauge: 98, usable: "16.4", solar: 90, grid: 780, house: 780, sb: 1, bh: 0, gh: 1, gb: 0,
        next: [["9 PM", "Charge to full for Monday"], ["About 1 AM", "Hold until morning"], ["Mon 7 AM", "Mid-peak starts, on battery"]],
        cost: "4.39", gridKwh: "36.6", solarKwh: "0.0", solarNote: "solar, 0.3 still to come",
        plan: [[5.25, "batt", 0], [4, "charge", 0], [6, "hold", 0], [8.75, "batt", 1]],
        ticks: [[5.25, "9 PM"], [8.25, "12 AM"], [15.25, "7 AM"], [20.25, "12 PM"]],
        packs: [["AC500", 98, ""], ["Vatrer 1", 94, "5.1 kWh"], ["Vatrer 2", 80, "4.3 kWh"], ["Vatrer 3", 78, "4.2 kWh"], ["Vatrer 4", 76, "4.2 kWh"]],
        circuits: [["WiFi, TV, office", 271], ["Everything else", 252], ["Fridge", 161], ["Server", 80], ["Furnace", 12]],
        shape: "sunday"
      },
      climate: {
        inside: 66, out: 48, cond: "Cloudy", wicon: "cloud", feels: 43, set: 62, mode: "heat",
        acs: [["Dining room AC", false, 60, 74], ["Bedroom AC", false, 65, 76]],
        rooms: [["Dining room", 66.3], ["Dan", 65.4], ["Office", 64.4], ["Willa", 64.2], ["Zoe", 63.6], ["Server room", null]],
        co2: 500, hum: 50, aqi: 49, shape: "mild"
      },
      music: {
        playing: true, title: "Lo-Fi Chill", cover: 2, vol: 20, rooms: ["Kitchen", "Office"],
        other: { title: "No Role Modelz", by: "J. Cole", rooms: ["Bedroom", "Entry"], cover: 5 }, offline: [],
        rv: { Kitchen: 20, "Dining room": 12, "Living room": 15, Entry: 20, Office: 25, "TV room": 18, Bedroom: 10 }
      },
      house: {
        lock: true, doors: [["Front door", false, ""], ["Side door", false, ""], ["Back door", true, "8 min"]],
        windows: windows(["Dan's window"]), lights: lights(["Porch"]),
        motion: [["Dining room", "now"], ["Stairs", "1 min ago"], ["Garage", "2 h ago"]]
      }
    },
    /* Illustrative: a weekday evening with nothing wrong. */
    peak: {
      clock: "6:20", date: "Tuesday, November 24", endH: 18.33,
      energy: {
        head: "On battery through peak", sub: "Peak prices until 9 PM", attn: false, mode: "pv",
        gauge: 54, usable: "8.6", solar: 0, grid: 310, house: 1550, sb: 0, bh: 1, gh: 1, gb: 0,
        next: [["9 PM", "Peak ends, charge to full"], ["About 1 AM", "Hold until morning"], ["7 AM", "Mid-peak starts, on battery"]],
        cost: "2.70", gridKwh: "18.4", solarKwh: "2.8", solarNote: "solar, done for today",
        plan: [[2.67, "batt", 2], [4, "charge", 0], [6, "hold", 0], [10, "batt", 1], [1.33, "batt", 2]],
        ticks: [[2.67, "9 PM"], [5.67, "12 AM"], [12.67, "7 AM"], [17.67, "12 PM"], [22.67, "5 PM"]],
        packs: [["AC500", 54, ""], ["Vatrer 1", 58, "3.1 kWh"], ["Vatrer 2", 52, "2.8 kWh"], ["Vatrer 3", 51, "2.8 kWh"], ["Vatrer 4", 50, "2.7 kWh"]],
        circuits: [["Stove", 620], ["WiFi, TV, office", 390], ["Everything else", 290], ["Fridge", 170], ["Server", 80]],
        shape: "weekday"
      },
      climate: {
        inside: 66, out: 44, cond: "Light rain", wicon: "rain", feels: 40, set: 67, mode: "heat",
        acs: [["Dining room AC", false, 61, 74], ["Bedroom AC", false, 64, 76]],
        rooms: [["Dining room", 66.0], ["Dan", 65.1], ["Office", 65.8], ["Willa", 64.9], ["Zoe", 64.4], ["Server room", 71.2]],
        co2: 640, hum: 48, aqi: 44, shape: "cold"
      },
      music: {
        playing: true, title: "KMHD jazz", cover: 3, vol: 28, rooms: ["Kitchen", "Dining room"], other: null, offline: [],
        rv: { Kitchen: 28, "Dining room": 24, "Living room": 15, Entry: 20, Office: 25, "TV room": 18, Bedroom: 10 }
      },
      house: {
        lock: true, doors: [["Front door", false, ""], ["Side door", false, ""], ["Back door", false, ""]],
        windows: windows([]), lights: lights(["Porch"]),
        motion: [["Kitchen", "now"], ["Dining room", "4 min ago"], ["Stairs", "20 min ago"]]
      }
    },
    /* Illustrative: several things want attention at once. */
    needs: {
      clock: "2:30", date: "Wednesday, November 25", endH: 14.5,
      energy: {
        head: "Charging from the grid", sub: "Will still be 1.4 kWh short for the 5 PM peak.", attn: true, mode: "standard",
        gauge: 22, usable: "3.1", solar: 150, grid: 2900, house: 700, sb: 1, bh: 0, gh: 1, gb: 1,
        next: [["5 PM", "Peak starts, on battery"], ["9 PM", "Peak ends, charge to full"], ["About 1 AM", "Hold until morning"]],
        cost: "3.95", gridKwh: "24.8", solarKwh: "0.6", solarNote: "solar, 0.2 still to come",
        plan: [[2.5, "charge", 1], [4, "batt", 2], [4, "charge", 0], [6, "hold", 0], [7.5, "batt", 1]],
        ticks: [[2.5, "5 PM"], [6.5, "9 PM"], [9.5, "12 AM"], [16.5, "7 AM"], [21.5, "12 PM"]],
        packs: [["AC500", 22, ""], ["Vatrer 1", 26, "1.4 kWh"], ["Vatrer 2", 21, "1.1 kWh"], ["Vatrer 3", 20, "1.1 kWh"], ["Vatrer 4", 19, "1.0 kWh"]],
        circuits: [["Battery charging", 2200], ["WiFi, TV, office", 280], ["Everything else", 190], ["Fridge", 150], ["Server", 80]],
        shape: "short"
      },
      climate: {
        inside: 66, out: 41, cond: "Rain", wicon: "rain", feels: 36, set: 68, mode: "heat",
        acs: [["Dining room AC", false, 61, 74], ["Bedroom AC", false, 63, 76]],
        rooms: [["Dining room", 66.1], ["Dan", 62.8], ["Office", 65.0], ["Willa", 64.6], ["Zoe", 64.2], ["Server room", null]],
        co2: 560, hum: 52, aqi: 47, shape: "cold"
      },
      music: {
        playing: true, title: "Lo-Fi Chill", cover: 2, vol: 22, rooms: ["Office"], other: null, offline: ["Kitchen"],
        rv: { Kitchen: 20, "Dining room": 12, "Living room": 15, Entry: 20, Office: 22, "TV room": 18, Bedroom: 10 }
      },
      house: {
        lock: true, doors: [["Front door", false, ""], ["Side door", false, ""], ["Back door", true, "14 min"]],
        windows: windows(["Dan's window"]), lights: lights(["Garage"]),
        motion: [["Office", "now"], ["Back door", "14 min ago"], ["Garage", "1 h ago"]]
      }
    }
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* Illustrative: nothing is wrong with the house, but parts of it have stopped answering. */
  SCN.silent = clone(SCN.peak);
  (function (s) {
    s.energy.stale = "20 min";                 /* the battery has not reported */
    s.climate.gone = "5:40 PM";                /* the thermostat is unavailable */
    s.music.rooms = ["Dining room"]; s.music.offline = ["Kitchen"];
    s.dead = ["light:3"];                      /* the garage light takes the call and does nothing */
  })(SCN.silent);

  /* how long the mock house takes to answer a press, in ms */
  var WAIT = { lock: 1200, unlock: 1200, mode: 1500, fav: 700, room: 700, swap: 700, dead: 1800, other: 550 };
  var TILE_OF = { temp: "climate", tmode: "climate", ac: "climate", mode: "energy", play: "music", room: "music", fav: "music",
    swap: "music", light: "house", alloff: "house", lock: "house" };
  function watts(w) { return w >= 1000 ? (w / 1000).toFixed(1) + " kW" : w + " W"; }
  function list(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
  function plain(s) {
    return String(s).replace(/<[^>]*>/g, "").replace(/&deg;/g, " degrees").replace(/&middot;/g, ",").replace(/&[a-z]+;/g, " ");
  }

  /* ---------------- what each tile says at a glance ---------------- */
  var MODE = {
    pv: ["Solar first, then battery", "Solar first"],
    standard: ["Grid carries the house", "Grid and charge"],
    hold: ["Holding the battery", "Hold"]
  };
  var VIEW = {
    energy: function (s) {
      var e = s.energy, byHand = e.mode !== e.mode0;
      if (e.stale) return {
        head: "Battery silent for " + e.stale, sub: "Last seen at " + e.gauge + "%, " + e.head.charAt(0).toLowerCase() + e.head.slice(1) + ".", attn: true,
        aside: '<span class="meter stale"><i style="width:' + e.gauge + '%"></i></span><span class="dim">' + e.gauge + "%</span>"
      };
      return {
        head: byHand ? MODE[e.mode][0] : e.head,
        sub: byHand ? "Set by hand. Peak Shaver takes over at its next step." : e.sub,
        attn: byHand ? false : e.attn,
        aside: '<span class="meter' + (e.gauge < 25 ? " low" : "") + '"><i style="width:' + e.gauge + '%"></i></span>' + e.gauge + "%"
      };
    },
    climate: function (s) {
      var c = s.climate, heating = c.mode === "heat" && c.set > c.inside;
      var open = s.house.windows.filter(function (w) { return w[1]; }).map(function (w) { return w[0]; });
      var attn = heating && open.length > 0, shown = c.ask == null ? c.set : c.ask;
      var step = '<span class="stepper"><button data-act="temp:-1" aria-label="Cooler">' + ic("minus") +
        "</button><b>" + shown + '&deg;</b><button data-act="temp:1" aria-label="Warmer">' + ic("plus") + "</button></span>";
      /* a thermostat that is not answering has no setpoint to offer: the sentence gets the room */
      if (c.gone) return { head: "Thermostat not answering", sub: "Since " + c.gone + ". It last read " + c.inside + "&deg;.", attn: true,
        aside: ic(c.wicon) + c.out + "&deg;" };
      return {
        head: attn ? open[0] + " open" : c.inside + "&deg; inside",
        sub: attn ? "Heat is running. " + c.inside + "&deg; inside." :
          c.mode === "off" ? "Thermostat off" : c.mode === "cool" ? "Cooling set" : c.mode === "auto" ? "Auto" : heating ? "Heating" : "Heat, idle",
        attn: attn,
        aside: ic(c.wicon) + c.out + "&deg;",
        quick: c.mode === "off" ? "" : step
      };
    },
    music: function (s) {
      var m = s.music, rooms = m.rooms.join(", "), has = m.rooms.length > 0 && !!m.title;
      var btn = '<button class="btn ico on" data-act="play" aria-label="' + (m.playing && has ? "Pause" : "Play") + '">' +
        ic(m.playing && has ? "pause" : "play", "f") + "</button>";
      var v = { quick: btn, quickSlim: btn, attn: false, subX: true };
      var want = m.offline.filter(function (r) { return (m.asked || []).indexOf(r) >= 0; });
      if (want.length) {
        v.attn = true; v.head = want[0] + " speaker is offline";
        v.sub = has ? m.title + " in " + rooms : "Nothing playing";
      } else if (!has) {
        v.head = "Nothing playing"; v.sub = "";
      } else {
        v.head = m.title; v.sub = (m.playing ? "" : "Paused &middot; ") + rooms;
        v.art = '<span class="cov" data-c="' + m.cover + '"></span>';
      }
      return v;
    },
    house: function (s) {
      var h = s.house, issues = [], attn = false;
      var dur = "";
      h.doors.forEach(function (d) { if (d[1]) { issues.push(d[0] + " open"); attn = true; if (!dur && d[2]) dur = "For " + d[2]; } });
      if (!h.lock) { issues.push("Side door unlocked"); attn = true; }
      h.windows.forEach(function (w) { if (w[1]) issues.push(w[0] + " open"); });
      var on = h.lights.filter(function (l) { return l[1]; });
      var lt = on.length === 0 ? "" : on.length === 1 ? on[0][0] + " light on" : on.length + " lights on";
      var rest = issues.slice(1); if (dur) rest.unshift(dur); if (lt) rest.push(lt);
      return {
        head: issues.length ? issues[0] : "All closed",
        sub: rest.length ? rest.join(" &middot; ") : issues.length ? "" : "Lights off",
        attn: attn, subX: true,
        aside: '<span class="lockchip' + (h.lock ? "" : " bad") + '">' + ic(h.lock ? "lock" : "unlock") + (h.lock ? "Locked" : "Unlocked") + "</span>"
      };
    }
  };

  /* ---------------- small builders ---------------- */
  function stat(v, unit, label) {
    return '<div class="stat"><b>' + v + (unit ? "<small>" + unit + "</small>" : "") + "</b><span>" + label + "</span></div>";
  }
  function range(act, v, label) {
    return '<input type="range" min="0" max="100" value="' + v + '" data-in="' + act + '" aria-label="' + label + '" style="--v:' + v + '%">';
  }
  function tools(items) {
    return '<div class="blk tl" data-lv="XL"><div class="tools">' + items.map(function (t) {
      return '<button class="lnk" data-act="noop">' + t + ic("ext") + "</button>";
    }).join("") + "</div></div>";
  }
  function more(k, label) {
    return '<button class="blk more" data-act="all:' + k + '"><span>' + label + "</span>" + ic("chev") + "</button>";
  }

  function flowSVG(e) {
    function pill(x, y, cls, on, icon, txt, old) {
      return '<rect class="nd ' + cls + (on ? " on" : "") + '" x="' + x + '" y="' + y + '" width="96" height="34" rx="17"/>' +
        '<g class="gi" transform="translate(' + (x + 12) + " " + (y + 8) + ') scale(.75)">' + I[icon] + "</g>" +
        '<text x="' + (x + 38) + '" y="' + (y + 22) + '"><tspan class="v' + (old ? " old" : "") + '">' + txt + "</tspan></text>";
    }
    function edge(d, cls, on) { return '<path class="e ' + cls + (on ? " on" : "") + '" d="' + d + '"/>'; }
    var label = "Solar " + watts(e.solar) + ", grid " + watts(e.grid) + ", battery " + e.gauge + " percent, house " + watts(e.house);
    return '<svg viewBox="0 0 340 100" role="img" aria-label="' + label + '">' +
      edge("M97 23H122", "solar", e.sb) + edge("M218 23C232 23 230 44 243 44", "batt", e.bh) +
      edge("M97 77C170 77 190 56 243 56", "grid", e.gh) + edge("M97 71C128 71 150 62 160 40", "grid", e.gb) +
      pill(1, 6, "solar", e.sb, "sun", watts(e.solar)) + pill(1, 60, "grid", e.gh || e.gb, "tower", watts(e.grid)) +
      pill(122, 6, "batt", e.bh || e.sb || e.gb, "battery", e.gauge + "%", !!e.stale) + pill(243, 33, "house", 1, "home", watts(e.house)) + "</svg>";
  }

  function stripHTML(e) {
    var bar = "", price = "", t = '<span style="left:0">Now</span>';
    e.plan.forEach(function (p) {
      bar += '<i class="' + p[1] + '" style="flex:' + p[0] + ' 1 0"></i>';
      price += '<i class="p' + p[2] + '" style="flex:' + p[0] + ' 1 0"></i>';
    });
    var last = 0;
    e.ticks.forEach(function (k) {
      var at = k[0] / 24 * 100; if (at - last < 13 || at > 94) return; last = at;
      t += '<span style="left:' + at.toFixed(1) + '%">' + k[1] + "</span>";
    });
    return '<div class="strip"><div class="bar">' + bar + '</div><div class="price">' + price + '</div><div class="ticks">' + t + "</div></div>" +
      '<div class="key"><span><i style="background:var(--batt)"></i>On battery</span><span><i style="background:var(--grid)"></i>Charging</span>' +
      '<span><i style="background:var(--track)"></i>Holding</span><span class="sep"></span>' +
      '<span><i class="ln" style="background:var(--p0)"></i>Off-peak</span><span><i class="ln" style="background:var(--p1)"></i>Mid-peak</span>' +
      '<span><i class="ln" style="background:var(--p2)"></i>Peak</span></div>';
  }

  /* ---------------- charts ---------------- */
  function rng(seed) { var a = seed; return function () { a = (a * 1664525 + 1013904223) % 4294967296; return a / 4294967296; }; }
  function bump(h, c, w) { var d = (h - c) / w; return Math.exp(-d * d); }
  function powerSeries(shape, endH) {
    var r = rng(shape.length * 97 + 7), n = 97, g = [], so = [], inv = [];
    for (var i = 0; i < n; i++) {
      var hr = (endH + 24 * i / (n - 1)) % 24, j = (r() - 0.5);
      var night = hr >= 0 && hr < 4.2, eve = hr >= 16 || hr < 0.01;
      if (shape === "sunday") {
        g.push(Math.max(0.1, (night ? 4.9 : eve ? 1.9 : 1.55 - 0.75 * Math.min(1, Math.max(0, (hr - 4.2) / 11))) + j * (night ? 1.1 : 0.5)));
        so.push(Math.max(0, 0.34 * bump(hr, 12, 2.2) + j * 0.03));
        inv.push(Math.max(0, 0.03 + j * 0.02));
      } else if (shape === "weekday") {
        var charge = hr >= 21 || hr < 1;
        g.push(Math.max(0.1, (charge ? 4.6 : hr < 7 ? 0.9 : 0.35) + j * (charge ? 0.9 : 0.25)));
        so.push(Math.max(0, 2.4 * bump(hr, 12.2, 2.4) + j * 0.12));
        inv.push(Math.max(0, (hr >= 7 && hr < 21 ? 0.9 + 0.6 * bump(hr, 18, 1.5) : 0.05) + j * 0.3));
      } else {
        var ch = hr >= 21 || hr < 1, top = hr >= 13.6 && hr < 15;
        g.push(Math.max(0.1, (ch ? 4.6 : top ? 2.9 : hr < 7 ? 0.9 : 0.4) + j * (ch ? 0.9 : 0.25)));
        so.push(Math.max(0, 0.5 * bump(hr, 12, 2.2) + j * 0.05));
        inv.push(Math.max(0, (hr >= 7 && hr < 13.6 ? 0.8 : 0.04) + j * 0.25));
      }
    }
    return [{ name: "Grid", color: "var(--grid)", data: g }, { name: "Solar", color: "var(--solar)", data: so },
      { name: "Inverter out", color: "var(--batt)", data: inv }];
  }
  function tempSeries(shape, endH, inside, out) {
    var r = rng(shape.length * 31 + 3), n = 97, a = [], b = [];
    for (var i = 0; i < n; i++) {
      var hr = (endH + 24 * i / (n - 1)) % 24, last = i / (n - 1);
      a.push(inside - 1.4 + 1.6 * bump(hr, 17, 5) + (r() - 0.5) * 0.3 + (last > 0.96 ? (1 - last) * -4 + 0.2 : 0));
      b.push(out - 5 + 6 * bump(hr, 14.5, 4) + (r() - 0.5) * 0.5);
    }
    a[n - 1] = inside; b[n - 1] = out;
    return [{ name: "Inside", color: "var(--solar)", data: a }, { name: "Outside", color: "var(--grid)", data: b }];
  }
  function hourLabel(h) {
    h = ((h % 24) + 24) % 24; var hh = Math.floor(h), mm = Math.round((h - hh) * 60); if (mm === 60) { hh = (hh + 1) % 24; mm = 0; }
    var ap = hh >= 12 ? "PM" : "AM", h12 = hh % 12 === 0 ? 12 : hh % 12;
    return h12 + ":" + (mm < 10 ? "0" : "") + mm + " " + ap;
  }
  function chartHTML(cid, series, o) {
    var W = 420, H = 172, L = 34, R = 6, T = 8, B = 22, pw = W - L - R, ph = H - T - B, n = series[0].data.length;
    function X(i) { return L + pw * i / (n - 1); }
    function Y(v) { return T + ph * (1 - (v - o.min) / (o.max - o.min)); }
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + o.label + '">';
    o.ticks.forEach(function (t) {
      s += '<line class="gl" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '"/>' +
        '<text class="ax" x="' + (L - 7) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end">' + t + "</text>";
    });
    [18, 0, 6, 12].forEach(function (h) {
      var f = (((h - o.endH) % 24) + 24) % 24 / 24; if (f < 0.04 || f > 0.96) return;
      s += '<text class="ax" x="' + (L + pw * f).toFixed(1) + '" y="' + (H - 5) + '" text-anchor="middle">' +
        (h === 0 ? "12 AM" : h === 12 ? "12 PM" : h > 12 ? (h - 12) + " PM" : h + " AM") + "</text>";
    });
    series.forEach(function (se, k) {
      var d = se.data.map(function (v, i) { return (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1); }).join("");
      if (k === 0 && o.area) s += '<path class="ar" fill="' + se.color + '" d="' + d + "L" + X(n - 1) + " " + Y(o.min) + "L" + X(0) + " " + Y(o.min) + 'Z"/>';
      s += '<path class="ln" stroke="' + se.color + '" d="' + d + '"/>';
    });
    s += '<line class="xh" x1="0" x2="0" y1="' + T + '" y2="' + (T + ph) + '"/>';
    series.forEach(function (se) { s += '<circle class="pt" r="4.5" fill="' + se.color + '"/>'; });
    s += '<rect class="hitr" x="' + L + '" y="' + T + '" width="' + pw + '" height="' + ph + '"/></svg>';
    var key = '<div class="key">' + series.map(function (se) {
      return '<span><i class="ln" style="background:' + se.color + '"></i>' + se.name + "</span>";
    }).join("") + "</div>";
    return '<div class="chart" data-cid="' + cid + '">' + s + '<div class="tip"></div></div>' + key;
  }

  /* ---------------- tile bodies: what opening adds ---------------- */
  var BODY = {
    energy: function (s, self) {
      var e = s.energy, mx = e.circuits[0][1];
      var ps = powerSeries(e.shape, s.endH);
      self.charts.power = { series: ps, o: { min: 0, max: 6, ticks: [0, 2, 4, 6], unit: " kW", endH: s.endH, digits: 1 } };
      return '<div class="col">' +
        '<div class="blk flow">' + flowSVG(e) + "</div>" +
        '<div class="blk">' + e.next.map(function (n) {
          return '<div class="row slimrow"><span class="r-v when">' + n[0] + '</span><span class="r-n">' + n[1] + "</span></div>";
        }).join("") + "</div>" +
        '<div class="blk stats">' + stat("$" + e.cost, "", "today so far") + stat(e.gridKwh, "kWh", "from the grid") + stat(e.solarKwh, "kWh", e.solarNote) + "</div>" +
        '<div class="blk" data-lv="XL" data-x="4"><div class="b-ttl"><span>Next 24 hours</span></div>' + stripHTML(e) + "</div>" +
        '<div class="blk" data-lv="XL"><div class="b-ttl"><span>Inverter mode</span></div><div class="seg">' +
        ["pv", "standard", "hold"].map(function (m) {
          return '<button data-act="mode:' + m + '" class="' + (e.mode === m ? "on" : "") + '">' + MODE[m][1] + "</button>";
        }).join("") + "</div></div>" +
        '</div><div class="col">' +
        '<div class="blk" data-lv="XL" data-x="1"><div class="b-ttl"><span>Last 24 hours, kW</span></div>' +
        chartHTML("power", ps, { min: 0, max: 6, ticks: [0, 2, 4, 6], endH: s.endH, label: "Grid, solar and inverter power over the last 24 hours" }) + "</div>" +
        '<div class="blk" data-lv="XL" data-x="2"><div class="b-ttl"><span>Battery bank</span><b>' + e.usable + ' kWh usable</b></div><div class="mlist">' +
        e.packs.map(function (p) {
          return '<div class="n">' + p[0] + '</div><div class="t"><i style="width:' + p[1] + '%"></i></div><div class="v">' + p[1] + '%</div><div class="x">' + p[2] + "</div>";
        }).join("") + "</div></div>" +
        '<div class="blk" data-lv="XL" data-x="3"><div class="b-ttl"><span>Using now</span></div><div class="mlist use">' +
        e.circuits.map(function (c) {
          return '<div class="n">' + c[0] + '</div><div class="t"><i style="width:' + Math.max(2, c[1] / mx * 100).toFixed(0) + '%"></i></div><div class="v">' + watts(c[1]) + '</div><div class="x"></div>';
        }).join("") + "</div></div>" +
        "</div>" + tools(["Power Measure", "Energy dashboard", "Grafana"]) + more("energy", "All energy");
    },

    climate: function (s, self) {
      var c = s.climate, vals = c.rooms.filter(function (r) { return r[1] !== null; }).map(function (r) { return r[1]; });
      var lo = Math.round(Math.min.apply(null, vals)), hi = Math.round(Math.max.apply(null, vals));
      var dead = c.rooms.filter(function (r) { return r[1] === null; }).map(function (r) { return r[0]; });
      var ts = tempSeries(c.shape, s.endH, c.inside, c.out);
      self.charts.temp = { series: ts, o: { min: 30, max: 80, ticks: [40, 50, 60, 70], unit: "&deg;", endH: s.endH, digits: 0 } };
      return '<div class="col">' +
        '<div class="blk">' + c.acs.map(function (a, i) {
          return '<div class="row"><span class="r-ic">' + ic("snow") + '</span><span class="r-n">' + a[0] + '</span><span class="r-v">' +
            (a[1] ? "Cooling to " + a[3] + "&deg;" : "Off &middot; " + a[2] + "&deg;") + '</span><button class="btn ico' + (a[1] ? " on" : "") +
            '" data-act="ac:' + i + '" aria-label="' + a[0] + " power" + '">' + ic("power") + "</button></div>";
        }).join("") +
        '<div class="note' + (dead.length ? " bad" : "") + '">Rooms ' + lo + " to " + hi + "&deg;" +
        (dead.length ? ". " + dead[0] + " sensor is not reporting." : "") + "</div></div>" +
        '<div class="blk" data-lv="XL" data-x="2"><div class="b-ttl"><span>Rooms</span></div><div class="mlist temp">' +
        c.rooms.map(function (r) {
          return '<div class="n">' + r[0] + '</div><div class="t">' + (r[1] === null ? "" : '<i style="width:' + ((r[1] - 58) / 16 * 100).toFixed(0) + '%"></i>') +
            '</div><div class="v' + (r[1] === null ? " bad" : "") + '">' + (r[1] === null ? "no reading" : Math.round(r[1]) + "&deg;") + '</div><div class="x"></div>';
        }).join("") + "</div></div>" +
        '<div class="blk" data-lv="XL"><div class="b-ttl"><span>Thermostat</span></div><div class="seg' + (c.gone ? " gone" : "") + '">' +
        [["heat", "Heat"], ["cool", "Cool"], ["auto", "Auto"], ["off", "Off"]].map(function (m) {
          return '<button data-act="tmode:' + m[0] + '" class="' + (c.mode === m[0] ? "on" : "") + '">' + m[1] + "</button>";
        }).join("") + "</div></div>" +
        '</div><div class="col">' +
        '<div class="blk fc">' + FC.map(function (f) {
          return '<div><div class="d">' + f[0] + "</div>" + ic(f[1]) + '<div class="h">' + f[2] + '&deg;</div><div class="lo">' + f[3] + "&deg;</div></div>";
        }).join("") + "</div>" +
        '<div class="blk" data-lv="XL" data-x="1"><div class="b-ttl"><span>Last 24 hours, &deg;F</span></div>' +
        chartHTML("temp", ts, { min: 30, max: 80, ticks: [40, 50, 60, 70], endH: s.endH, label: "Inside and outside temperature over the last 24 hours" }) + "</div>" +
        '<div class="blk" data-lv="XL" data-x="3"><div class="air">' + stat(c.co2, "ppm", "CO2, dining room") + stat(c.hum, "%", "humidity") + stat(c.aqi, "", "air quality index") + "</div></div>" +
        "</div>" + tools(["Thermostat", "Forecast"]) + more("climate", "All climate");
    },

    music: function (s) {
      var m = s.music, has = m.rooms.length > 0 && !!m.title;
      var busy = m.other ? m.other.rooms : [];
      var want = m.offline.filter(function (r) { return (m.asked || []).indexOf(r) >= 0; });
      return '<div class="col">' +
        '<div class="blk np"><button class="btn ico" data-act="noop" aria-label="Previous">' + ic("prev", "f") + "</button>" +
        '<button class="btn ico" data-act="noop" aria-label="Next">' + ic("next", "f") + "</button>" +
        '<div class="vol">' + ic("vol") + range("vol", m.vol, "Volume") + "</div></div>" +
        '<div class="blk"><div class="chips">' + ROOMS.map(function (r) {
          var on = m.rooms.indexOf(r) >= 0, off = m.offline.indexOf(r) >= 0, b = busy.indexOf(r) >= 0;
          return '<button class="chip' + (off ? " off" : on ? " on" : b ? " busy" : "") + '" data-act="room:' + r + '"' + (off ? "" : ' data-hold="vol:' + r + '"') +
            ' aria-pressed="' + on + '">' + (off ? ic("alert", "s") : "") + r + "</button>";
        }).join("") + "</div>" + (want.length ? '<div class="note bad">' + want[0] + " speaker is offline. Check its power.</div>" : "") + "</div>" +
        (m.rooms.length ? '<div class="blk" data-lv="XL" data-x="2"><div class="b-ttl"><span>Volume by room</span></div><div class="vlist">' + m.rooms.map(function (r) {
          return '<div class="n">' + r + "</div>" + range("rv:" + r, m.rv[r], r + " volume") + '<div class="v">' + m.rv[r] + "</div>";
        }).join("") + "</div></div>" : "") +
        '</div><div class="col">' +
        '<div class="blk"><div class="b-ttl"><span>Play in ' + (m.rooms.length ? list(m.rooms) : "the kitchen") + '</span></div><div class="favs">' +
        FAVS.map(function (f, i) {
          return '<button class="fav' + (has && m.title === f[0] ? " on" : "") + '" data-act="fav:' + i + '"><span class="cov" data-c="' + f[1] + '"></span><span>' + f[0] + "</span></button>";
        }).join("") + "</div></div>" +
        (m.other ? '<div class="blk" data-lv="XL" data-x="1"><div class="other"><span class="cov" data-c="' + m.other.cover + '"></span><div><b>' + m.other.title +
          "</b><span>Paused &middot; " + m.other.rooms.join(", ") + '</span></div><button class="btn ico" data-act="swap" aria-label="Play ' + m.other.title + '">' +
          ic("play", "f") + "</button></div></div>" : "") +
        '<div class="blk" data-lv="XL"><div class="b-ttl"><span>TV room sound</span></div><div class="togs">' +
        '<button class="chip" data-act="tog" aria-pressed="false">Night sound</button><button class="chip" data-act="tog" aria-pressed="false">Speech boost</button></div></div>' +
        "</div>" + tools(["All 21 favorites", "Browse library", "Sonos expert view"]) + more("music", "All music");
    },

    house: function (s, self) {
      var h = s.house, rows = "", closed = [], wall = self.o.scale === "tablet", f = s.fail && s.fail.tile === "house" ? s.fail : null;
      var lit = h.lights.map(function (l, i) { return [l, i]; }).filter(function (p) { return p[0][1]; });
      h.doors.forEach(function (d) {
        if (d[1]) rows += '<div class="row bad plain"><span class="r-ic">' + ic("door") + '</span><span class="r-n">' + d[0] + '</span><span class="r-v">Open' + (d[2] ? " " + d[2] : "") + "</span><span></span></div>";
        else closed.push(d[0].toLowerCase());
      });
      h.windows.forEach(function (w) {
        if (w[1]) rows += '<div class="row plain"><span class="r-ic">' + ic("win") + '</span><span class="r-n">' + w[0] + '</span><span class="r-v">Open</span><span></span></div>';
      });
      var nw = h.windows.filter(function (w) { return !w[1]; }).length;
      rows += '<div class="row' + (h.lock ? "" : " bad") + '"><span class="r-ic">' + ic(h.lock ? "lock" : "unlock") + '</span><span class="r-n">Side door</span><span class="r-v">' +
        (h.lock ? (wall ? "Locked" : "") : "Unlocked") + "</span>" + (!h.lock ? '<button class="btn on" data-act="lock">Lock</button>' :
          wall ? "<span></span>" : self.pending.unlock ? '<button class="btn pend" disabled>Unlocking</button>' :
          '<button class="btn holdbtn" data-holdact="lock">Hold to unlock</button>') + "</div>";
      var anyOn = h.lights.some(function (l) { return l[1]; });
      return '<div class="col">' +
        '<div class="blk">' + rows + '<div class="note">' + cap(list(closed.concat(nw ? [nw + " windows"] : []))) + " closed.</div></div>" +
        '<div class="blk" data-lv="XL" data-x="3"><div class="b-ttl"><span>Batteries</span></div><div class="mlist">' +
        [["Side door lock", 52], ["Kitchen tablet", 72], ["Garage sensor", 100]].map(function (b) {
          return '<div class="n">' + b[0] + '</div><div class="t"><i style="width:' + b[1] + '%;background:var(--ink3)"></i></div><div class="v">' + b[1] + '%</div><div class="x"></div>';
        }).join("") + "</div></div>" +
        '</div><div class="col">' +
        '<div class="blk"><div class="b-ttl"><span>Lights</span>' + (anyOn ? '<button class="lnk" data-act="alloff">All off</button>' : "") + '</div><div class="chips">' +
        h.lights.map(function (l, i) {
          var bad = f && f.act === "light:" + i;
          return '<button class="chip' + (bad ? " off" : l[1] ? " on" : "") + '" data-act="light:' + i + '" data-hold="bri:' + i + '" aria-pressed="' + l[1] + '">' +
            (bad ? ic("alert", "s") : "") + l[0] + "</button>";
        }).join("") + "</div>" + (f ? '<div class="note bad">Tap ' + h.lights[Number(f.act.slice(6))][0] + " to try again.</div>" : "") + "</div>" +
        (lit.length ? '<div class="blk" data-lv="XL" data-x="1"><div class="b-ttl"><span>Brightness</span></div><div class="vlist pct">' + lit.map(function (p) {
          return '<div class="n">' + p[0][0] + "</div>" + range("lb:" + p[1], p[0][2], p[0][0] + " brightness") + '<div class="v">' + p[0][2] + "%</div>";
        }).join("") + "</div></div>" : "") +
        '<div class="blk" data-lv="XL" data-x="2"><div class="b-ttl"><span>Last movement</span></div>' + h.motion.map(function (m) {
          return '<div class="row slimrow"><span class="r-ic">' + ic("walk") + '</span><span class="r-n">' + m[0] + '</span><span class="r-v">' + m[1] + "</span><span></span></div>";
        }).join("") + "</div>" +
        "</div>" + tools(["Door log", "All sensors"]) + more("house", "All house");
    }
  };
  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

  function todayHTML(s) {
    var c = s.climate, m = s.music, has = m.rooms.length > 0 && !!m.title;
    return '<div><div class="clock">' + s.clock + '</div><div class="date">' + s.date + "</div></div>" +
      '<div class="rest-play"><div class="b-ttl"><span>Play in ' + (m.rooms.length ? list(m.rooms) : "the kitchen") + '</span></div><div class="favs">' +
      FAVS.slice(0, 6).map(function (f, i) {
        return '<button class="fav' + (has && m.title === f[0] ? " on" : "") + '" data-act="fav:' + i + '"><span class="cov" data-c="' + f[1] + '"></span><span>' + f[0] + "</span></button>";
      }).join("") + "</div></div>" +
      '<div class="now"><div class="wx">' + ic(c.wicon) + "<b>" + c.out + "&deg;</b><span>" + c.cond + "<br>Feels like " + c.feels + "&deg;</span></div>" +
      '<div class="fc">' + FC.map(function (f) {
        return '<div><div class="d">' + f[0] + "</div>" + ic(f[1]) + '<div class="h">' + f[2] + '&deg;</div><div class="lo">' + f[3] + "&deg;</div></div>";
      }).join("") + "</div></div>";
  }

  /* ---------------- the shell ---------------- */
  var uid = 0;
  function Hearth(el, opts) {
    this.el = el; this.id = ++uid;
    this.o = { scale: "phone", theme: "dark", scn: "sunday", focus: null, all: false, rest: "energy" };
    for (var k in opts) if (opts[k] !== undefined) this.o[k] = opts[k];
    this.focus = this.o.focus || null; this.all = !!this.o.all; this.arr = "";
    this.charts = {}; this.tiles = {}; this.pending = {};
    el.classList.add("hx");
    this.load(this.o.scn);
    var self = this;
    if (window.ResizeObserver) new ResizeObserver(function () { self.layout(false); }).observe(el);
    el.addEventListener("click", function (e) { self.onClick(e); });
    el.addEventListener("input", function (e) { self.onInput(e); });
    el.addEventListener("pointerdown", function (e) { self.onDown(e); });
    el.addEventListener("pointerup", function () { self.onUp(); });
    el.addEventListener("pointercancel", function () { self.onUp(); });
    el.addEventListener("pointerleave", function () { self.onUp(); self.hover(null); });
    el.addEventListener("pointermove", function (e) { self.hover(e); });
    el.addEventListener("contextmenu", function (e) { if (e.target.closest("[data-hold],[data-holdact]")) e.preventDefault(); });
    el.addEventListener("pointerdown", function () { Hearth.active = self; }, true);
    el.addEventListener("focusin", function () { Hearth.active = self; });
  }

  Hearth.prototype.load = function (name) {
    for (var p in this.pending) clearTimeout(this.pending[p]);
    this.pending = {};
    this.o.scn = name; this.s = clone(SCN[name]); this.s.energy.mode0 = this.s.energy.mode;
    var el = this.el, html = "", self = this;
    ORDER.forEach(function (k) { html += '<section class="tile" data-tile="' + k + '" aria-label="' + NAMES[k] + '"></section>'; });
    html += '<div class="today"></div>';
    el.innerHTML = html;
    ORDER.forEach(function (k) { self.tiles[k] = el.querySelector('[data-tile="' + k + '"]'); self.renderTile(k); });
    el.querySelector(".today").innerHTML = todayHTML(this.s);
    this.arr = ""; this.layout(false);
  };

  Hearth.prototype.renderTile = function (k) {
    var v = VIEW[k](this.s), t = this.tiles[k], open = this.el.getAttribute("data-focus") === k, f = this.s.fail;
    if (f && f.tile === k) { v.sub = v.head; v.head = f.text; v.attn = true; v.subX = false; }
    var hit = function (extra) {
      return '<button class="t-hit" data-act="open:' + k + '" aria-expanded="' + open + '" aria-label="' + NAMES[k] + ": " + plain(v.head) + '"' + extra + "></button>";
    };
    var dot = v.attn ? '<i class="dot"></i>' : "";
    t.innerHTML =
      '<div class="t-slim">' + hit(' tabindex="-1"') + '<div class="t-ttl">' + ic(ICONS[k]) + "<span>" + NAMES[k] + "</span></div>" +
      '<div class="s-txt">' + dot + v.head + '</div><div class="t-aside">' + (v.aside || "") + '</div><div class="t-quick">' + (v.quickSlim || "") + "</div></div>" +
      '<div class="t-top">' + hit("") + '<i class="grab"></i><div class="t-ttl">' + ic(ICONS[k]) + "<span>" + NAMES[k] + '</span><span class="go">' + ic("chev", "s") + "</span></div>" +
      '<div class="t-aside">' + (v.aside || "") + "</div>" + (v.art ? '<div class="t-art">' + v.art + "</div>" : "") +
      '<div class="t-head">' + dot + v.head + '</div><div class="t-sub' + (v.subX ? " x" : "") + '">' + (v.sub || "") + '</div><div class="t-quick">' + (v.quick || "") + "</div></div>" +
      '<div class="t-body"><div class="t-in">' + BODY[k](this.s, this) + "</div></div>";
  };

  Hearth.prototype.pick = function () {
    var el = this.el, w = el.clientWidth, h = el.clientHeight;
    if (w < 700) return "stack";
    if (this.o.scale === "tablet") return "rail";
    return (w >= 1000 && h >= 760 && !this.focus) ? "overview" : "rail";
  };

  Hearth.prototype.apply = function (arr) {
    var el = this.el, self = this, sel = this.focus;
    if (arr === "rail" && !sel && this.o.scale !== "tablet") sel = this.o.rest;
    this.arr = arr;
    el.setAttribute("data-arr", arr); el.setAttribute("data-theme", this.o.theme); el.setAttribute("data-scale", this.o.scale);
    el.setAttribute("data-focus", sel || "none");
    if (arr === "stack") {
      var cs = getComputedStyle(el), gap = parseFloat(cs.getPropertyValue("--gap")) || 10;
      el.style.setProperty("--mh", Math.max(0, (el.clientHeight - gap * 5) / 4) + "px");
    }
    ORDER.forEach(function (k) {
      var t = self.tiles[k], size = "M";
      if (arr === "stack") size = sel ? (k === sel ? (self.all ? "XL" : "L") : "S") : "M";
      else if (arr === "rail") size = k === sel ? "XL" : "M";
      else size = "L";
      t.setAttribute("data-size", size);
      if (arr === "rail" && k === sel) t.setAttribute("data-on", ""); else t.removeAttribute("data-on");
      var hits = t.querySelectorAll(".t-hit");
      for (var i = 0; i < hits.length; i++) hits[i].setAttribute("aria-expanded", k === sel ? "true" : "false");
    });
  };

  /* Show as many extra blocks as fit, most useful first; one that does not fit is skipped and the smaller ones still get
     their turn, so spare room is not left empty. Never scroll for an extra. */
  Hearth.prototype.fit = function () {
    var self = this;
    ORDER.forEach(function (k) {
      var t = self.tiles[k], body = t.querySelector(".t-body");
      var extras = Array.prototype.slice.call(t.querySelectorAll(".blk[data-x]"));
      extras.sort(function (a, b) { return Number(a.getAttribute("data-x")) - Number(b.getAttribute("data-x")); });
      extras.forEach(function (b) { b.classList.remove("show"); });
      if (t.getAttribute("data-size") !== "L" || !body) return;
      if (body.scrollHeight > body.clientHeight + 1) return;
      for (var i = 0; i < extras.length; i++) {
        extras[i].classList.add("show");
        if (body.scrollHeight > body.clientHeight + 1) extras[i].classList.remove("show");
      }
    });
  };
  /* The overview is kept only if every tile holds its own content, measured. A tile that spills first gives up
     spacing (the cheapest thing); if it still spills, the whole view falls back to rail + stage. Nothing is cut. */
  Hearth.prototype.place = function (arr) {
    var self = this, cut = false;
    function spills(k) { var b = self.tiles[k].querySelector(".t-body"); return !!b && b.scrollHeight > b.clientHeight + 1; }
    ORDER.forEach(function (k) { self.tiles[k].classList.remove("tight"); });
    this.apply(arr);
    if (arr !== "overview") return arr;
    var shown = this.el.querySelectorAll(".blk.show");
    for (var i = 0; i < shown.length; i++) shown[i].classList.remove("show");
    ORDER.forEach(function (k) {
      if (!spills(k)) return;
      self.tiles[k].classList.add("tight");
      if (spills(k)) cut = true;
    });
    if (!cut) return arr;
    ORDER.forEach(function (k) { self.tiles[k].classList.remove("tight"); });
    this.apply("rail");
    return "rail";
  };
  /* marks every control whose press the house has not answered yet */
  Hearth.prototype.mark = function () {
    var keys = Object.keys(this.pending).concat(this.s.hold || []), el = this.el;
    keys.forEach(function (key) {
      var q = key === "temp" ? ".stepper" : '[data-act="' + key + '"]', hit = el.querySelectorAll(q);
      for (var i = 0; i < hit.length; i++) hit[i].classList.add("pend");
    });
  };
  /* a press is shown as pending until the (mock) house answers; then done() makes the change */
  Hearth.prototype.wait = function (key, tile, ms, done) {
    var self = this; clearTimeout(this.pending[key]);
    this.pending[key] = setTimeout(function () { delete self.pending[key]; done(); self.refresh([tile]); }, ms);
    this.refresh([tile]);
  };
  Hearth.prototype.fitSoon = function (ms) {
    var self = this; clearTimeout(this.fitTimer);
    if (!ms) { this.fit(); return; }
    this.fitTimer = setTimeout(function () { self.fit(); }, ms);
  };

  Hearth.prototype.layout = function (animate) {
    var arr = this.pick(), self = this, el = this.el;
    this.closePop();
    var morph = animate && arr !== this.arr && this.arr && document.startViewTransition &&
      !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (!morph) { arr = this.place(arr); this.fitSoon(arr === "stack" ? 380 : 0); return; }
    var tops = ORDER.map(function (k) { return self.tiles[k].querySelector(".t-top"); });
    tops.forEach(function (t, i) { t.style.viewTransitionName = "hx" + self.id + "-" + i; });
    var tr = document.startViewTransition(function () { self.place(arr); self.fit(); });
    var done = function () { tops.forEach(function (t) { t.style.viewTransitionName = ""; }); };
    tr.finished.then(done, done);
    void el;
  };

  Hearth.prototype.set = function (o) {
    var reload = false;
    if (o.theme) this.o.theme = o.theme;
    if (o.scale) this.o.scale = o.scale;
    if (o.focus !== undefined) { this.focus = o.focus; this.all = !!o.all; }
    if (o.scn && o.scn !== this.o.scn) reload = true;
    if (reload) this.load(o.scn); else this.layout(false);
  };

  Hearth.prototype.open = function (k) {
    var cur = this.el.getAttribute("data-focus");
    if (this.arr === "stack") {
      if (this.focus === k) { if (this.all) this.all = false; else this.focus = null; }
      else { this.focus = k; this.all = false; }
    } else if (this.arr === "rail") {
      if (cur === k) { this.focus = null; if (this.o.scale !== "tablet") this.o.rest = k; } else this.focus = k;
    } else this.focus = k;
    this.layout(true);
    if (this.arr === "rail" || this.arr === "stack") {
      var b = this.tiles[k].querySelector(".t-body"); if (b) b.scrollTop = 0;
    }
  };

  Hearth.prototype.back = function () {
    if (this.pop) { this.closePop(); return; }
    if (this.all) { this.all = false; this.layout(true); return; }
    if (this.focus) { this.focus = null; this.layout(true); }
  };

  Hearth.prototype.onClick = function (e) {
    if (this.heldJustNow) { this.heldJustNow = false; e.preventDefault(); return; }
    if (this.pop && !e.target.closest(".pop")) { this.closePop(); }
    var a = e.target.closest("[data-act]"); if (!a || !this.el.contains(a) || a.disabled) return;
    var act = a.getAttribute("data-act"), i = act.indexOf(":"), name = i < 0 ? act : act.slice(0, i), arg = i < 0 ? "" : act.slice(i + 1);
    var self = this, s = this.s, m = s.music, c = s.climate, tile = TILE_OF[name];
    if (name === "open") { this.open(arg); return; }
    if (name === "all") { this.all = true; this.focus = arg; this.layout(true); return; }
    if (name === "tog") { var on = a.classList.toggle("on"); a.setAttribute("aria-pressed", on ? "true" : "false"); return; }
    if (!tile) return;
    if ((name === "temp" || name === "tmode") && c.gone) return;
    if (name === "room" && m.offline.indexOf(arg) >= 0) {
      /* an offline room cannot join; asking for it is what makes it trouble */
      m.asked = m.asked || []; var q = m.asked.indexOf(arg); if (q >= 0) m.asked.splice(q, 1); else m.asked.push(arg);
      this.refresh(["music"]); return;
    }
    var key = act;
    if (name === "temp") { key = "temp"; c.ask = Math.max(55, Math.min(80, (c.ask == null ? c.set : c.ask) + Number(arg))); }
    else if (this.pending[key]) return;
    if (s.fail && s.fail.tile === tile) s.fail = null;
    var dead = (s.dead || []).indexOf(act) >= 0;
    this.wait(key, tile, dead ? WAIT.dead : WAIT[name] || WAIT.other, function () {
      if (dead) s.fail = { tile: tile, act: act, text: s.house.lights[Number(arg)][0] + " light did not respond" };
      else self.commit(name, arg);
    });
  };

  /* the house answered: the state changes */
  Hearth.prototype.commit = function (name, arg) {
    var s = this.s, m = s.music, h = s.house, c = s.climate;
    if (name === "temp") { c.set = c.ask; c.ask = null; }
    else if (name === "tmode") c.mode = arg;
    else if (name === "ac") c.acs[Number(arg)][1] = !c.acs[Number(arg)][1];
    else if (name === "mode") s.energy.mode = arg;
    else if (name === "play") {
      if (!m.title) { m.title = FAVS[0][0]; m.cover = FAVS[0][1]; }
      if (!m.rooms.length) m.rooms = ["Kitchen"];
      m.playing = !m.playing;
    } else if (name === "room") {
      var at = m.rooms.indexOf(arg);
      if (at >= 0) m.rooms.splice(at, 1); else {
        m.rooms = ROOMS.filter(function (r) { return r === arg || m.rooms.indexOf(r) >= 0; });
        if (m.other) { m.other.rooms = m.other.rooms.filter(function (r) { return r !== arg; }); if (!m.other.rooms.length) m.other = null; }
      }
      if (!m.rooms.length) m.playing = false;
    } else if (name === "fav") {
      var f = FAVS[Number(arg)]; m.title = f[0]; m.cover = f[1]; m.playing = true;
      if (!m.rooms.length) m.rooms = ["Kitchen"];
    } else if (name === "swap") {
      var o = m.other; m.other = m.rooms.length && m.title ? { title: m.title, by: "", rooms: m.rooms, cover: m.cover } : null;
      m.title = o.title; m.cover = o.cover; m.rooms = o.rooms; m.playing = true;
    } else if (name === "light") h.lights[Number(arg)][1] = !h.lights[Number(arg)][1];
    else if (name === "alloff") h.lights.forEach(function (l) { l[1] = false; });
    else if (name === "lock") h.lock = true;
  };

  Hearth.prototype.refresh = function (keys) {
    var self = this;
    if (keys.indexOf("house") >= 0 && keys.indexOf("climate") < 0) keys.push("climate");
    keys.forEach(function (k) {
      var t = self.tiles[k], b = t.querySelector(".t-body"), top = b ? b.scrollTop : 0;
      var fa = t.contains(document.activeElement) ? document.activeElement.getAttribute("data-act") : null;
      self.renderTile(k);
      var nb = t.querySelector(".t-body"); if (nb) nb.scrollTop = top;
      if (fa) {
        var again = t.querySelectorAll('[data-act="' + fa + '"]');
        for (var i = 0; i < again.length; i++) if (again[i].offsetParent !== null) { try { again[i].focus({ preventScroll: true }); } catch (err) { /* older engines */ } break; }
      }
    });
    if (keys.indexOf("music") >= 0) this.el.querySelector(".today").innerHTML = todayHTML(this.s);
    this.apply(this.arr); this.fit(); this.mark();
  };

  Hearth.prototype.onInput = function (e) {
    var t = e.target; if (!t.matches || !t.matches('input[type="range"]')) return;
    t.style.setProperty("--v", t.value + "%");
    var key = t.getAttribute("data-in") || "", m = this.s.music, v = Number(t.value);
    if (key === "vol") m.vol = v;
    else if (key.indexOf("rv:") === 0) { m.rv[key.slice(3)] = v; var n = t.nextElementSibling; if (n) n.textContent = v; }
    else if (key.indexOf("lb:") === 0) { this.s.house.lights[Number(key.slice(3))][2] = v; var nx = t.nextElementSibling; if (nx) nx.textContent = v + "%"; }
    else if (key.indexOf("pv:") === 0) { m.rv[key.slice(3)] = v; this.popValue(v); }
    else if (key.indexOf("pb:") === 0) { this.s.house.lights[Number(key.slice(3))][2] = v; this.popValue(v + "%"); }
  };
  Hearth.prototype.popValue = function (txt) { var s = this.pop && this.pop.querySelector(".p-t span"); if (s) s.textContent = txt; };

  /* hold: detail floats up where the finger is; holding the lock button unlocks */
  Hearth.prototype.onDown = function (e) {
    var self = this, t = e.target.closest("[data-hold],[data-holdact]");
    this.heldJustNow = false; /* a new touch: the last hold is over, whether or not its click arrived */
    if (this.pop && !e.target.closest(".pop")) this.closePop();
    if (!t) return;
    this.onUp();
    if (t.hasAttribute("data-holdact")) {
      t.classList.add("holding");
      this.timer = setTimeout(function () { self.timer = 0; self.heldJustNow = true; self.holdEl = null;
        self.wait("unlock", "house", WAIT.unlock, function () { self.s.house.lock = false; }); }, 800);
      this.holdEl = t; return;
    }
    this.timer = setTimeout(function () { self.timer = 0; self.heldJustNow = true; self.openPop(t); }, 450);
  };
  Hearth.prototype.onUp = function () {
    if (this.timer) { clearTimeout(this.timer); this.timer = 0; }
    if (this.holdEl) { this.holdEl.classList.remove("holding"); this.holdEl = null; }
  };
  Hearth.prototype.openPop = function (t) {
    this.closePop();
    var spec = t.getAttribute("data-hold"), kind = spec.slice(0, 3), arg = spec.slice(4), label, val, key;
    if (kind === "vol") { label = arg + " volume"; val = this.s.music.rv[arg]; key = "pv:" + arg; if (val === undefined) val = 15; }
    else { var l = this.s.house.lights[Number(arg)]; label = l[0] + " brightness"; val = l[2]; key = "pb:" + arg; }
    var el = this.el, r = t.getBoundingClientRect(), R = el.getBoundingClientRect(), k = R.width / el.clientWidth || 1;
    var p = document.createElement("div"); p.className = "pop";
    p.innerHTML = '<div class="p-t"><b>' + label + "</b><span>" + val + (kind === "vol" ? "" : "%") + "</span></div>" + range(key, val, label);
    el.appendChild(p);
    var x = (r.left - R.left) / k + (r.width / k) / 2 - 114, y = (r.top - R.top) / k - p.offsetHeight - 10;
    x = Math.max(8, Math.min(el.clientWidth - 236, x)); if (y < 8) y = (r.bottom - R.top) / k + 10;
    p.style.left = x + "px"; p.style.top = y + "px";
    this.pop = p;
  };
  Hearth.prototype.closePop = function () { if (this.pop) { this.pop.remove(); this.pop = null; } };

  /* chart hover: crosshair, a dot per series, one tooltip */
  Hearth.prototype.hover = function (e) {
    var ch = e && e.target.closest ? e.target.closest(".chart") : null;
    if (this.hov && this.hov !== ch) { this.hov.classList.remove("hov"); this.hov = null; }
    if (!ch || !e.target.classList.contains("hitr")) { if (ch) ch.classList.remove("hov"); return; }
    var c = this.charts[ch.getAttribute("data-cid")]; if (!c) return;
    var svg = ch.querySelector("svg"), b = svg.getBoundingClientRect(), W = 420, H = 172, L = 34, R = 6, T = 8, B = 22;
    var px = (e.clientX - b.left) / b.width * W, n = c.series[0].data.length, pw = W - L - R, ph = H - T - B;
    var i = Math.max(0, Math.min(n - 1, Math.round((px - L) / pw * (n - 1)))), x = L + pw * i / (n - 1);
    var xh = svg.querySelector(".xh"); xh.setAttribute("x1", x); xh.setAttribute("x2", x);
    var pts = svg.querySelectorAll(".pt"), rows = "";
    c.series.forEach(function (se, k) {
      var v = se.data[i]; pts[k].setAttribute("cx", x); pts[k].setAttribute("cy", T + ph * (1 - (v - c.o.min) / (c.o.max - c.o.min)));
      rows += '<span><i style="background:' + se.color + '"></i>' + se.name + " " + v.toFixed(c.o.digits) + c.o.unit + "</span>";
    });
    var tip = ch.querySelector(".tip"); tip.innerHTML = "<b>" + hourLabel(c.o.endH + 24 * i / (n - 1)) + "</b>" + rows;
    var left = x / W * ch.clientWidth, tw = tip.offsetWidth;
    tip.style.left = (left + 12 + tw > ch.clientWidth ? left - tw - 12 : left + 12) + "px"; tip.style.top = "6px";
    ch.classList.add("hov"); this.hov = ch;
  };

  /* change the example state from outside (the proposal page stages a few moments this way) */
  Hearth.prototype.mutate = function (fn) {
    var self = this; fn(this.s);
    ORDER.forEach(function (k) { self.renderTile(k); });
    this.el.querySelector(".today").innerHTML = todayHTML(this.s);
    this.apply(this.arr); this.fitSoon(0); this.mark();
  };

  /* Escape steps back one rung in whichever mock was touched last */
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && Hearth.active && document.body.contains(Hearth.active.el)) Hearth.active.back();
  });

  Hearth.mount = function (el, opts) { return new Hearth(el, opts); };
  Hearth.SCENARIOS = { sunday: "Sunday, 3:45 PM", peak: "Weekday peak", needs: "Things need you", silent: "Not answering" };
  window.Hearth = Hearth;
})();
