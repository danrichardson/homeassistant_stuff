/* Hearth directions study: three visual languages over the same four tiles, the same sentences and the same
   gestures. A picture you can touch, not the product. No dependencies. ASCII only: special characters are
   HTML entities. Directions: a = Instrument, b = Lamplight, c = Cluster. */
(function () {
  "use strict";

  var ORDER = ["energy", "climate", "music", "house"];
  var NAMES = { energy: "Energy", climate: "Climate", music: "Music", house: "House" };
  var ICONS = { energy: "zap", climate: "thermo", music: "music", house: "home" };
  var SIZE = { phone: [390, 844], tablet: [1280, 800] };
  var HOLD_MS = 500;   /* his default hold; a setting in the real thing */
  var REDUCE = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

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
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    cloud: '<path d="M18 10h-1.3A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    rain: '<path d="M8 19v2M12 20v2M16 19v2"/><path d="M20 15.6A5 5 0 0 0 18 6h-1.3A8 8 0 1 0 4 14.3"/>'
  };
  function ic(n, cls) {
    return '<svg class="ic' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" aria-hidden="true">' + I[n] + "</svg>";
  }

  /* ---------------- the same moments as the proposal ---------------- */
  var FAVS = [["Favs Mix", 1], ["Lo-Fi Chill", 2], ["KMHD jazz", 3], ["NPR News", 4], ["Moodfood", 6], ["Meditation", 7]];
  var FC = [["Today", "rain", 49, 41], ["Mon", "rain", 51, 40], ["Tue", "rain", 47, 44], ["Wed", "rain", 54, 43], ["Thu", "rain", 56, 48]];
  var COVC = { 1: "#E0A03A", 2: "#E58B6B", 3: "#F2C14E", 4: "#C7524C", 6: "#A9B86A", 7: "#7FA3B8" };

  var SCN = {
    /* Values read from the live system on Sunday 22 Nov 2026, 3:45 PM, rounded. */
    sunday: {
      clock: "3:45", date: "Sunday, November 22",
      energy: { head: 'On the grid, <span class="nb">off-peak</span>', sub: "Battery is kept for Monday 7 AM", attn: false, gauge: 98, solar: 90, grid: 780, house: 780,
        flow: { sb: 90, bh: 0, gh: 780, gb: 0 }, src: "grid",
        next: [["9 PM", "Charge to full for Monday"], ["About 1 AM", "Hold until morning"], ["Mon 7 AM", '<span class="nb">Mid-peak</span> starts, on battery']] },
      climate: { inside: 66, out: 48, cond: "Cloudy", wicon: "cloud", feels: 43, set: 62 },
      music: { playing: true, title: "Lo-Fi Chill", cover: 2, rooms: ["Kitchen", "Office"] },
      house: { lock: true, door: "Back door", doorFor: "8 min", window: "Dan's window", light: "Porch" }
    },
    /* Illustrative: a weekday evening with nothing wrong. */
    peak: {
      clock: "6:20", date: "Tuesday, November 24",
      energy: { head: "On battery through peak", sub: "Peak prices until 9 PM", attn: false, gauge: 54, solar: 0, grid: 310, house: 1550,
        flow: { sb: 0, bh: 1240, gh: 310, gb: 0 }, src: "batt",
        next: [["9 PM", "Peak ends, charge to full"], ["About 1 AM", "Hold until morning"], ["7 AM", '<span class="nb">Mid-peak</span> starts, on battery']] },
      climate: { inside: 66, out: 44, cond: "Light rain", wicon: "rain", feels: 40, set: 67 },
      music: { playing: true, title: "KMHD jazz", cover: 3, rooms: ["Kitchen", "Dining room"] },
      house: { lock: true, door: "", doorFor: "", window: "", light: "Porch" }
    },
    /* Illustrative: several things want attention at once. */
    needs: {
      clock: "2:30", date: "Wednesday, November 25",
      energy: { head: "Charging from the grid", sub: "Will still be 1.4 kWh short for the 5 PM peak.", attn: true, gauge: 22, solar: 150, grid: 2900, house: 700,
        flow: { sb: 150, bh: 0, gh: 700, gb: 2200 }, src: "grid",
        next: [["5 PM", "Peak starts, on battery"], ["9 PM", "Peak ends, charge to full"], ["About 1 AM", "Hold until morning"]] },
      climate: { inside: 66, out: 41, cond: "Rain", wicon: "rain", feels: 36, set: 68 },
      music: { playing: true, title: "Lo-Fi Chill", cover: 2, rooms: ["Office"] },
      house: { lock: true, door: "Back door", doorFor: "14 min", window: "Dan's window", light: "Garage" }
    }
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function watts(w) { return w >= 1000 ? (w / 1000).toFixed(1) + " kW" : w + " W"; }
  function list(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function each(l, f) { Array.prototype.forEach.call(l, f); }

  /* what every tile says: identical in all three directions */
  function view(s) {
    var e = s.energy, c = s.climate, m = s.music, h = s.house, heating = c.set > c.inside, cAttn = heating && !!h.window;
    var issues = [], rest;
    if (h.door) issues.push(h.door + " open");
    if (h.window) issues.push(h.window + " open");
    rest = issues.slice(1);
    if (h.door && h.doorFor) rest.unshift("For " + h.doorFor);
    if (h.light) rest.push(h.light + " light on");
    return {
      "energy.head": e.head, "energy.sub": e.sub, "energy.pct": e.gauge + "%",
      "climate.head": cAttn ? h.window + " open" : c.inside + "&deg; inside",
      "climate.sub": cAttn ? "Heat is running. " + c.inside + "&deg; inside." : heating ? "Heating" : "Heat, idle",
      "climate.set": c.set + "&deg;", "climate.out": c.out + "&deg;",
      "music.head": m.title, "music.sub": (m.playing ? "" : "Paused &middot; ") + m.rooms.join(", "),
      "house.head": issues.length ? issues[0] : "All closed", "house.sub": rest.join(" &middot; ") || "Lights off",
      "house.lock": h.lock ? "Locked" : "Unlocked",
      clock: s.clock, date: s.date, "wx.temp": c.out + "&deg;", "wx.cond": c.cond, "wx.feels": "Feels like " + c.feels + "&deg;",
      "play.in": "Play in " + list(m.rooms),
      attn: { energy: e.attn, climate: cAttn, music: false, house: !!h.door || !h.lock }
    };
  }

  /* ---------------- energy flow: one topology, three skins ---------------- */
  var FN = { solar: [50, 46, "sun"], batt: [170, 60, "battery"], house: [282, 112, "home"], grid: [50, 164, "tower"] };
  var FE = {
    sb: ["solar", "batt", "M50 46C92 24 132 34 170 60"],
    bh: ["batt", "house", "M170 60C214 62 240 84 282 112"],
    gh: ["grid", "house", "M50 164C130 192 222 164 282 112"],
    gb: ["grid", "batt", "M50 164C98 150 142 112 170 60"]
  };
  var FNAME = { solar: "solar", grid: "the grid", batt: "the battery", house: "the house" };
  var FLABEL = { solar: "Solar", grid: "Grid", batt: "Battery", house: "House" };

  function flowHTML() {
    var h = '<div class="flow"><svg viewBox="0 0 330 210" aria-hidden="true">';
    Object.keys(FE).forEach(function (k) {
      var e = FE[k];
      h += '<g class="edge" data-e="' + k + '" data-c="' + e[0] + '"><path class="trk" d="' + e[2] + '"/><path class="run" d="' + e[2] +
        '"/><circle class="bead" r="4.5"/></g>';
    });
    h += "</svg>";
    Object.keys(FN).forEach(function (k) {
      var n = FN[k];
      h += '<button type="button" class="nd" data-node="' + k + '" data-c="' + k + '" style="left:' + (n[0] / 3.3).toFixed(2) + "%;top:" +
        (n[1] / 2.1).toFixed(2) + '%">' + ic(n[2]) + '<b data-fv="' + k + '"></b></button>';
    });
    return h + '<div class="qty" role="status"></div></div>';
  }

  function Flow(el) {
    var self = this;
    this.el = el; this.qty = el.querySelector(".qty"); this.at = null; this.pt = null; this.pin = false; this.raf = 0; this.e = null;
    this.edges = {};
    each(el.querySelectorAll(".edge"), function (g) {
      self.edges[g.getAttribute("data-e")] = { g: g, run: g.querySelector(".run"), bead: g.querySelector(".bead"), len: 0 };
    });
  }
  Flow.prototype.sync = function (e) {
    var k, val = { solar: watts(e.solar), grid: watts(e.grid), batt: e.gauge + "%", house: watts(e.house) };
    this.e = e;
    each(this.el.querySelectorAll("[data-fv]"), function (b) {
      var n = b.getAttribute("data-fv");
      b.textContent = val[n]; b.parentNode.setAttribute("aria-label", FLABEL[n] + ", " + val[n]);
    });
    for (k in this.edges) this.edges[k].g.classList.toggle("on", e.flow[k] > 0);
    if (this.at) this.focus(this.at, this.pt, this.pin);
  };
  Flow.prototype.local = function (ev) {
    var r = this.el.getBoundingClientRect(), k = r.width / this.el.offsetWidth || 1;
    return [(ev.clientX - r.left) / k, (ev.clientY - r.top) / k];
  };
  /* touch a thing: its connections come forward, the rest recede, and what is moving is said beside the finger */
  Flow.prototype.focus = function (n, pt, pin) {
    var el = this.el, f = this.e.flow, lines = [], k, d, hit, q = this.qty, W, H, p, w, h, y;
    this.at = n; this.pt = pt; this.pin = !!pin;
    el.classList.add("touch");
    for (k in this.edges) {
      d = FE[k]; hit = d[0] === n || d[1] === n;
      this.edges[k].g.classList.toggle("fwd", hit);
      if (hit && f[k] > 0) lines.push(watts(f[k]) + (d[1] === n ? " from " + FNAME[d[0]] : " to " + FNAME[d[1]]));
    }
    each(el.querySelectorAll(".nd"), function (b) {
      var m = b.getAttribute("data-node"), near = m === n, j;
      for (j in FE) if ((FE[j][0] === n && FE[j][1] === m) || (FE[j][1] === n && FE[j][0] === m)) near = true;
      b.classList.toggle("src", m === n); b.classList.toggle("back", !near);
    });
    if (lines.length) {
      q.innerHTML = lines.join("<br>"); q.classList.add("show");
      W = el.offsetWidth; H = el.offsetHeight; p = pt || [FN[n][0] / 330 * W, FN[n][1] / 210 * H];
      w = q.offsetWidth; h = q.offsetHeight; y = p[1] - h - 44;
      if (y < -70) y = p[1] + 42;
      q.style.left = clamp(p[0] - w / 2, 0, W - w) + "px"; q.style.top = y + "px";
    } else q.classList.remove("show");
    if (!this.raf && !REDUCE) this.tick();
  };
  Flow.prototype.clear = function () {
    var k;
    if (!this.at) return;
    this.at = null; this.pin = false;
    this.el.classList.remove("touch"); this.qty.classList.remove("show");
    for (k in this.edges) { this.edges[k].g.classList.remove("fwd"); this.edges[k].bead.style.opacity = 0; }
    each(this.el.querySelectorAll(".nd"), function (b) { b.classList.remove("src", "back"); });
  };
  Flow.prototype.tick = function () {
    var self = this, t0 = performance.now();
    function step(now) {
      var k, ed, ph, p;
      if (!self.at) { self.raf = 0; return; }
      for (k in self.edges) {
        ed = self.edges[k];
        if (ed.g.classList.contains("fwd") && ed.g.classList.contains("on")) {
          if (!ed.len) ed.len = ed.run.getTotalLength();
          ph = ((now - t0) / 1100) % 1; p = ed.run.getPointAtLength(ph * ed.len);
          ed.bead.setAttribute("cx", p.x.toFixed(1)); ed.bead.setAttribute("cy", p.y.toFixed(1));
          ed.bead.style.opacity = Math.min(1, Math.sin(ph * Math.PI) * 2.4).toFixed(2);
        } else ed.bead.style.opacity = 0;
      }
      self.raf = requestAnimationFrame(step);
    }
    this.raf = requestAnimationFrame(step);
  };

  /* ---------------- shared pieces of a tile ---------------- */
  function head(k) {
    return '<h3><i class="dot"></i><span data-b="' + k + '.head"></span></h3><p data-b="' + k + '.sub"></p>';
  }
  function slim(k) {
    return '<div class="slim">' + ic(ICONS[k]) + '<span class="nm">' + NAMES[k] + '</span><span class="hd"><i class="dot"></i><span data-b="' + k +
      '.head"></span></span>' + (k === "music" ? '<button type="button" class="sp" data-act="play"></button>' : "") + "</div>";
  }
  function more() { return '<div class="more">' + flowHTML() + '<div class="plan" data-plan></div></div>'; }
  function stepBtn(d, cls) {
    return '<button type="button" class="' + cls + '" data-act="temp:' + d + '" aria-label="' + (d < 0 ? "Cooler" : "Warmer") + '">' +
      ic(d < 0 ? "minus" : "plus") + "</button>";
  }
  function ticks(cx, cy, r1, r2, a0, sweep, n) {
    var h = "", i, a, c, s;
    for (i = 0; i <= n; i++) {
      a = (a0 + sweep * i / n) * Math.PI / 180; c = Math.cos(a); s = Math.sin(a);
      h += '<line class="tk" x1="' + (cx + r1 * c).toFixed(1) + '" y1="' + (cy + r1 * s).toFixed(1) + '" x2="' + (cx + r2 * c).toFixed(1) +
        '" y2="' + (cy + r2 * s).toFixed(1) + '"/>';
    }
    return h;
  }
  function arc(cx, cy, r, a0, a1) {
    var p0 = a0 * Math.PI / 180, p1 = a1 * Math.PI / 180;
    return "M" + (cx + r * Math.cos(p0)).toFixed(1) + " " + (cy + r * Math.sin(p0)).toFixed(1) + "A" + r + " " + r + " 0 " + (a1 - a0 > 180 ? 1 : 0) +
      " 1 " + (cx + r * Math.cos(p1)).toFixed(1) + " " + (cy + r * Math.sin(p1)).toFixed(1);
  }

  /* what sits beside the sentence: the only part that differs between Instrument and Lamplight */
  var GADGET = {
    a: {
      energy: function () {
        return '<div class="well gauge"><svg viewBox="0 0 132 132" aria-hidden="true">' + ticks(66, 66, 58, 63, 135, 270, 10) +
          '<circle class="trk" cx="66" cy="66" r="50" transform="rotate(135 66 66)"/><circle class="val" cx="66" cy="66" r="50" transform="rotate(135 66 66)"/>' +
          '</svg><b data-b="energy.pct"></b></div>';
      },
      climate: function () {
        return '<div class="aside"><span data-wx></span><span data-b="climate.out"></span></div><div class="well dial"><svg viewBox="0 0 132 132" aria-hidden="true">' +
          ticks(66, 66, 56, 61, 150, 240, 8) + '<path class="trk" d="' + arc(66, 66, 47, 150, 390) + '"/>' +
          '<g class="setk"><circle cx="113" cy="66" r="6.5"/></g><g class="needle"><line x1="66" y1="66" x2="103" y2="66"/><circle cx="66" cy="66" r="5"/></g></svg>' +
          '<b class="setv" data-b="climate.set"></b>' + stepBtn(-1, "knob minus") + stepBtn(1, "knob plus") + "</div>";
      },
      music: function () {
        return '<div class="well platter"><span class="cov" data-cov></span><button type="button" class="knob play" data-act="play"></button></div>';
      },
      house: function () {
        return '<div class="well annun"><svg viewBox="0 0 132 132" aria-hidden="true"><rect class="gap" x="46" y="22" width="40" height="62" rx="3"/>' +
          '<g class="leaf"><rect x="46" y="22" width="40" height="62" rx="3"/><circle cx="78" cy="55" r="2.6"/></g>' +
          '<rect class="fr" x="46" y="22" width="40" height="62" rx="3"/></svg><span class="lk">' + ic("lock") + '<span data-b="house.lock"></span></span></div>';
      }
    },
    b: {
      energy: function () { return '<div class="aside"><span class="meter"><i></i></span><span data-b="energy.pct"></span></div>'; },
      climate: function () {
        return '<div class="aside"><span data-wx></span><span data-b="climate.out"></span></div><div class="ctl step">' + stepBtn(-1, "") +
          '<b data-b="climate.set"></b>' + stepBtn(1, "") + "</div>";
      },
      music: function () { return '<div class="ctl"><span class="cov" data-cov></span><button type="button" class="pb" data-act="play"></button></div>'; },
      house: function () { return '<div class="aside">' + ic("lock") + '<span data-b="house.lock"></span></div>'; }
    }
  };

  function tile(dir, k, dev) {
    return '<div class="t" data-t="' + k + '" data-tile="' + k + '" tabindex="0"><div class="full"><div class="lbl">' + ic(ICONS[k]) + "<span>" + NAMES[k] +
      '</span></div><div class="say">' + head(k) + "</div>" + GADGET[dir][k]() + (k === "energy" && dev === "phone" ? more() : "") + "</div>" +
      (dev === "phone" ? slim(k) : "") + "</div>";
  }
  function stage() {
    return '<div class="stage"><div class="clock"><b data-b="clock"></b><span data-b="date"></span></div>' +
      '<div class="favs"><p data-b="play.in"></p><div class="fl">' + FAVS.map(function (f, i) {
        return '<button type="button" class="fav" data-fav="' + i + '" data-act="fav:' + i + '"><span class="cov" data-c="' + f[1] + '"></span><span class="fn">' + f[0] + "</span></button>";
      }).join("") + '</div></div><div class="wx"><div class="now"><span data-wx></span><b data-b="wx.temp"></b><p><span data-b="wx.cond"></span><span data-b="wx.feels"></span></p></div>' +
      '<div class="fc">' + FC.map(function (d) {
        return '<div class="d"><span>' + d[0] + "</span>" + ic(d[1]) + "<b>" + d[2] + "&deg;</b><i>" + d[3] + "&deg;</i></div>";
      }).join("") + "</div></div></div>";
  }
  function buildAB(dir, dev) {
    var t = ORDER.map(function (k) { return tile(dir, k, dev); }).join("");
    return dev === "phone" ? t : '<div class="rail">' + t + "</div>" + stage();
  }

  /* ---------------- Cluster: every object is a bubble at a fixed home, tied by a string ---------------- */
  var CL = {
    phone: {
      main: { energy: [112, 190, 92], climate: [278, 330, 92], music: [112, 470, 92], house: [278, 610, 92] },
      sat: { batt: [236, 112, 31, "energy"], out: [338, 212, 27, "climate"], minus: [236, 452, 25, "climate"], setv: [290, 464, 27, "climate"],
        plus: [344, 452, 25, "climate"], pause: [58, 590, 29, "music"], cover: [126, 608, 31, "music"], lock: [330, 732, 27, "house"] },
      knot: [195, 806]
    },
    tablet: {
      main: { energy: [150, 160, 104], climate: [408, 236, 104], music: [150, 420, 104], house: [408, 540, 104] },
      sat: { batt: [290, 84, 34, "energy"], out: [494, 110, 30, "climate"], minus: [346, 372, 28, "climate"], setv: [408, 388, 30, "climate"],
        plus: [470, 372, 28, "climate"], pause: [88, 556, 32, "music"], cover: [164, 574, 34, "music"], lock: [474, 672, 30, "house"] },
      knot: [280, 762]
    }
  };
  var SATC = {
    batt: ["div", '<svg viewBox="0 0 64 64" aria-hidden="true"><circle class="trk" cx="32" cy="32" r="27"/><circle class="val" cx="32" cy="32" r="27"/></svg><b data-b="energy.pct"></b>', ""],
    out: ["div", '<span data-wx></span><b data-b="climate.out"></b>', ""],
    minus: ["button", ic("minus"), 'data-act="temp:-1" aria-label="Cooler"'],
    setv: ["div", '<b data-b="climate.set"></b>', ""],
    plus: ["button", ic("plus"), 'data-act="temp:1" aria-label="Warmer"'],
    pause: ["button", "", 'data-act="play"'],
    cover: ["div", '<span class="cov" data-cov></span>', ""],
    lock: ["div", ic("lock"), 'role="img" aria-label="Locked"']
  };
  function bub(tag, cls, name, p, attrs, inner) {
    return "<" + tag + (tag === "button" ? ' type="button"' : "") + ' class="bub ' + cls + '" data-bub="' + name + '" ' + (attrs || "") + ' style="left:' +
      (p[0] - p[2]) + "px;top:" + (p[1] - p[2]) + "px;width:" + p[2] * 2 + "px;height:" + p[2] * 2 + "px;border-radius:" + p[2] + 'px">' + inner + "</" + tag + ">";
  }
  function buildC(dev) {
    var L = CL[dev], h = '<svg class="strings" viewBox="0 0 ' + SIZE[dev][0] + " " + SIZE[dev][1] + '" aria-hidden="true"></svg><i class="knot" style="left:' +
      L.knot[0] + "px;top:" + L.knot[1] + 'px"></i>';
    Object.keys(L.sat).forEach(function (n) {
      var p = L.sat[n], c = SATC[n];
      h += bub(c[0], "sat s-" + n, n, p, 'data-par="' + p[3] + '" ' + c[2], c[1]);
    });
    ORDER.forEach(function (k) {
      h += bub("div", "main t", k, L.main[k], 'data-t="' + k + '" data-tile="' + k + '" tabindex="0"',
        '<div class="full"><div class="lbl">' + ic(ICONS[k]) + "<span>" + NAMES[k] + '</span></div><div class="say">' + head(k) + "</div>" +
        (k === "energy" && dev === "phone" ? more() : "") + "</div>" + (dev === "phone" ? slim(k) : ""));
    });
    if (dev === "tablet") {
      h += '<div class="clock"><b data-b="clock"></b><span data-b="date"></span></div><p class="pin" data-b="play.in"></p>';
      FAVS.forEach(function (f, i) {
        h += bub("button", "fav", "fav" + i, [668 + i * 106, 404 + (i % 2 ? 8 : -6), 48], 'data-fav="' + i + '" data-act="fav:' + i + '"',
          '<span class="cov" data-c="' + f[1] + '"></span><span class="fn">' + f[0] + "</span>");
      });
      h += bub("div", "wxb", "wx", [704, 652, 88], "", '<span data-wx></span><b data-b="wx.temp"></b><span data-b="wx.cond"></span><span data-b="wx.feels"></span>');
      FC.forEach(function (d, i) {
        h += bub("div", "fcb", "fc" + i, [838 + i * 96, 652 + (i % 2 ? 10 : -8), 44], 'data-par="' + (i ? "fc" + (i - 1) : "wx") + '"',
          "<span>" + d[0] + "</span>" + ic(d[1]) + "<b>" + d[2] + "&deg; <i>" + d[3] + "&deg;</i></b>");
      });
    }
    return h;
  }

  /* ---------------- one mock ---------------- */
  function Study(host, o) {
    var self = this, k, r;
    this.host = host;
    this.o = { dir: "a", dev: "phone", scn: "sunday", theme: "dark" };
    for (k in o) if (o[k] != null) this.o[k] = o[k];
    this.s = clone(SCN[this.o.scn]); this.isOpen = false; this.spin = 0; this.k = 1; this.skip = 0; this.sim = 0; this.grab = null;
    r = this.root = document.createElement("div");
    r.className = "hs hs-" + this.o.dir + " " + this.o.dev; r.setAttribute("data-theme", this.o.theme);
    r.innerHTML = (this.o.dir === "c" ? buildC(this.o.dev) : buildAB(this.o.dir, this.o.dev)) + '<div class="float">' + flowHTML() +
      '</div><div class="ring"><svg viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="28"/></svg></div>';
    host.classList.add("hs-host"); host.appendChild(r);
    this.flows = [];
    each(r.querySelectorAll(".flow"), function (el) { el._flow = new Flow(el); self.flows.push(el._flow); });
    this.float = r.querySelector(".float"); this.ring = r.querySelector(".ring");
    if (this.o.dir === "c") this.initSim();
    this.bind(); this.sync(); this.fit();
    if (window.ResizeObserver) new ResizeObserver(function () { self.fit(); }).observe(host);
  }

  Study.prototype.fit = function () {
    var sz = SIZE[this.o.dev], w = this.host.clientWidth;
    if (!w) return;
    this.k = w / sz[0];
    this.root.style.transform = "scale(" + this.k + ")";
    this.host.style.height = Math.round(sz[1] * this.k) + "px";
  };

  Study.prototype.set = function (o) {
    if (o.theme) { this.o.theme = o.theme; this.root.setAttribute("data-theme", o.theme); }
    if (o.scn && o.scn !== this.o.scn) { this.o.scn = o.scn; this.s = clone(SCN[o.scn]); this.sync(); }
  };

  /* values change in place, so a change of moment is seen as movement: needles swing, light shifts, the door opens */
  Study.prototype.sync = function () {
    var s = this.s, v = view(s), r = this.root, c = s.climate, m = s.music, e = s.energy, st = r.style;
    each(r.querySelectorAll("[data-b]"), function (el) {
      var t = v[el.getAttribute("data-b")];
      if (el._t !== t) { el._t = t; el.innerHTML = t; }
    });
    each(r.querySelectorAll("[data-t]"), function (el) { el.classList.toggle("attn", !!v.attn[el.getAttribute("data-t")]); });
    each(r.querySelectorAll("[data-cov]"), function (el) { el.setAttribute("data-c", m.cover); });
    each(r.querySelectorAll('[data-act="play"]'), function (el) {
      var k = m.playing ? "pause" : "play";
      if (el._k !== k) { el._k = k; el.innerHTML = ic(k, "f"); el.setAttribute("aria-label", m.playing ? "Pause" : "Play"); }
    });
    each(r.querySelectorAll("[data-fav]"), function (el) { el.classList.toggle("on", FAVS[+el.getAttribute("data-fav")][0] === m.title); });
    each(r.querySelectorAll("[data-wx]"), function (el) { if (el._k !== c.wicon) { el._k = c.wicon; el.innerHTML = ic(c.wicon); } });
    each(r.querySelectorAll("[data-plan]"), function (el) {
      el.innerHTML = e.next.map(function (n) { return '<div class="row"><span>' + n[0] + "</span><b>" + n[1] + "</b></div>"; }).join("");
    });
    st.setProperty("--g", e.gauge / 100); st.setProperty("--set", (c.set - 40) / 40); st.setProperty("--in", (c.inside - 40) / 40);
    st.setProperty("--spin", this.spin + "deg"); st.setProperty("--cv", COVC[m.cover]);
    r.setAttribute("data-src", e.src); r.setAttribute("data-sky", c.wicon);
    r.classList.toggle("low", e.gauge < 25); r.classList.toggle("heating", c.set > c.inside);
    r.classList.toggle("playing", m.playing); r.classList.toggle("door-open", !!s.house.door);
    this.flows.forEach(function (f) { f.sync(e); });
  };

  Study.prototype.act = function (a) {
    var s = this.s, p = a.split(":"), f, was = s.music.playing;
    if (p[0] === "temp") s.climate.set = clamp(s.climate.set + (+p[1]), 55, 78);
    else if (p[0] === "play") s.music.playing = !s.music.playing;
    else if (p[0] === "fav") { f = FAVS[+p[1]]; was = was && s.music.title === f[0]; s.music.title = f[0]; s.music.cover = f[1]; s.music.playing = true; }
    if (s.music.playing && !was) { this.spin += 120; this.nudge("music", 110); }
    this.sync();
  };

  Study.prototype.toggle = function () {
    var n;
    this.isOpen = !this.isOpen;
    this.root.classList.toggle("open", this.isOpen);
    this.root.querySelector('[data-tile="energy"]').classList.toggle("is-open", this.isOpen);
    this.flows.forEach(function (f) { f.clear(); });
    if (this.bubs) for (n in this.bubs) { this.bubs[n].tx = this.bubs[n].ty = 0; }
    this.kick();
  };

  Study.prototype.showFloat = function (p) {
    var f = this.float, sz = SIZE[this.o.dev], w = f.offsetWidth, h = f.offsetHeight, x = clamp(p[0] - w / 2, 8, sz[0] - w - 8), y = p[1] - h - 34;
    if (y < 8) y = Math.min(p[1] + 30, sz[1] - h - 8);
    f.style.left = x + "px"; f.style.top = y + "px";
    f.style.setProperty("--ox", (p[0] - x) + "px"); f.style.setProperty("--oy", (p[1] - y) + "px");
    f.classList.add("show");
  };

  /* ---------------- Cluster physics: springs that run only while something was touched ---------------- */
  Study.prototype.initSim = function () {
    var self = this, h = "";
    this.bubs = {}; this.knotAt = CL[this.o.dev].knot;
    each(this.root.querySelectorAll("[data-bub]"), function (el) {
      var n = el.getAttribute("data-bub"), w = parseFloat(el.style.width) / 2, main = el.classList.contains("main");
      self.bubs[n] = { el: el, n: n, r: w, x: parseFloat(el.style.left) + w, y: parseFloat(el.style.top) + w, par: el.getAttribute("data-par"), main: main,
        ox: 0, oy: 0, vx: 0, vy: 0, tx: 0, ty: 0 };
      if (main || el.getAttribute("data-par")) h += '<path data-s="' + n + '"/>';
    });
    this.strings = this.root.querySelector(".strings"); this.strings.innerHTML = h;
    each(this.strings.querySelectorAll("path"), function (p) { self.bubs[p.getAttribute("data-s")].str = p; });
    this.drawStrings();
  };
  Study.prototype.drawStrings = function () {
    var n, b, p, x, y, kx = this.knotAt[0], ky = this.knotAt[1];
    for (n in this.bubs) {
      b = this.bubs[n]; if (!b.str) continue;
      x = b.x + b.ox; y = b.y + b.oy;
      if (b.main) b.str.setAttribute("d", "M" + x.toFixed(1) + " " + y.toFixed(1) + "Q" + (kx + (x - kx) * 0.12).toFixed(1) + " " + (y + (ky - y) * 0.62).toFixed(1) + " " + kx + " " + ky);
      else { p = this.bubs[b.par]; b.str.setAttribute("d", "M" + x.toFixed(1) + " " + y.toFixed(1) + "L" + (p.x + p.ox).toFixed(1) + " " + (p.y + p.oy).toFixed(1)); }
    }
  };
  /* a touch pushes the neighbours away a little and sets the touched thing's own satellites swinging */
  Study.prototype.nudge = function (name, power) {
    var b = this.bubs && this.bubs[name], n, o, dx, dy, d, c;
    if (!b || REDUCE || this.isOpen) return;
    c = b.par && this.bubs[b.par] && !b.main ? this.bubs[b.par] : b;
    for (n in this.bubs) {
      o = this.bubs[n]; if (o === b) continue;
      dx = o.x - c.x; dy = o.y - c.y; d = Math.hypot(dx, dy) || 1;
      if (o.par === c.n || o === c) { o.vx += dx / d * power * 0.9; o.vy += dy / d * power * 0.9; }
      else if (o.main) { o.vx += dx / d * power * 150 / d; o.vy += dy / d * power * 150 / d; }
    }
    this.kick();
  };
  Study.prototype.kick = function () {
    var self = this, last;
    if (this.sim || !this.bubs) return;
    last = performance.now();
    function step(now) {
      var dt = Math.min(0.034, (now - last) / 1000), h = dt / 2, i, n, b, p, tx, ty, K, C, live = false;
      last = now;
      for (i = 0; i < 2; i++) for (n in self.bubs) {
        b = self.bubs[n]; p = b.par && self.bubs[b.par];
        tx = b.tx + (p ? p.ox : 0); ty = b.ty + (p ? p.oy : 0); K = b.main ? 170 : 95; C = b.main ? 12 : 8;
        if (self.isOpen || REDUCE) { b.ox = tx = 0; b.oy = ty = 0; b.vx = b.vy = 0; }
        b.vx += (-K * (b.ox - tx) - C * b.vx) * h; b.vy += (-K * (b.oy - ty) - C * b.vy) * h;
        b.ox += b.vx * h; b.oy += b.vy * h;
        if (Math.abs(b.vx) + Math.abs(b.vy) > 0.5 || Math.abs(b.ox - tx) + Math.abs(b.oy - ty) > 0.06) live = true;
      }
      for (n in self.bubs) { b = self.bubs[n]; b.el.style.translate = live || self.grab ? b.ox.toFixed(2) + "px " + b.oy.toFixed(2) + "px" : ""; }
      self.drawStrings();
      self.sim = live || self.grab ? requestAnimationFrame(step) : 0;
    }
    this.sim = requestAnimationFrame(step);
  };

  /* ---------------- touch ---------------- */
  Study.prototype.bind = function () {
    var self = this, r = this.root, press = null, hold = null, down = null;
    function pt(e) { var b = r.getBoundingClientRect(); return [(e.clientX - b.left) / self.k, (e.clientY - b.top) / self.k]; }
    function unpress() { if (press) press.classList.remove("press"); press = null; }
    function endHold() {
      var was;
      if (!hold) return false;
      clearTimeout(hold.timer); self.ring.classList.remove("go"); was = hold.on;
      if (was) { self.float.classList.remove("show"); self.float.firstChild._flow.clear(); }
      hold = null;
      return was;
    }

    r.addEventListener("pointerdown", function (e) {
      var t = e.target, node, act, tile, bb, p, tb, f;
      if (e.button) return;
      node = t.closest("[data-node]"); act = t.closest("[data-act]"); tile = t.closest("[data-tile]"); bb = t.closest(".bub"); p = pt(e);
      down = { x: e.clientX, y: e.clientY, at: performance.now(), node: node };
      unpress(); press = act || node || bb || tile;
      if (press) {
        press.classList.add("press");
        if (press === tile) { tb = tile.getBoundingClientRect(); tile.style.setProperty("--px", (e.clientX - tb.left) / self.k + "px"); tile.style.setProperty("--py", (e.clientY - tb.top) / self.k + "px"); }
      }
      self.flows.forEach(function (fl) { if (!node || fl.el !== node.parentNode) fl.clear(); });
      if (node) { f = node.parentNode._flow; f.focus(node.getAttribute("data-node"), f.local(e), false); }
      else if (tile && tile.getAttribute("data-tile") === "energy" && !act && !self.isOpen) {
        hold = { on: false };
        self.ring.style.left = p[0] + "px"; self.ring.style.top = p[1] + "px"; void self.ring.offsetWidth; self.ring.classList.add("go");
        hold.timer = setTimeout(function () { if (!hold) return; hold.on = true; self.ring.classList.remove("go"); unpress(); self.showFloat(p); }, HOLD_MS);
      }
      if (bb && self.bubs && !self.isOpen && !node) {
        self.grab = { b: self.bubs[bb.getAttribute("data-bub")] };
        self.nudge(self.grab.b.n, 55);
        self.kick();
      }
    });

    window.addEventListener("pointermove", function (e) {
      var moved, el, nd, f, g;
      if (!down) return;
      moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (hold && !hold.on && moved > 10) endHold();
      if (hold && hold.on) {
        el = document.elementFromPoint(e.clientX, e.clientY); nd = el && el.closest && el.closest("[data-node]"); f = self.float.firstChild._flow;
        if (nd && self.float.contains(nd)) f.focus(nd.getAttribute("data-node"), f.local(e), false); else if (f.at) f.clear();
      } else if (self.grab && moved > 4) {
        g = self.grab.b;
        g.tx = clamp((e.clientX - down.x) / self.k * 0.45, -28, 28); g.ty = clamp((e.clientY - down.y) / self.k * 0.45, -28, 28);
        self.grab.moved = true; self.kick();
      }
    });

    function up() {
      var f;
      if (!down) return;
      unpress();
      if (endHold()) self.skip = performance.now();
      else if (down.node) { f = down.node.parentNode._flow; if (performance.now() - down.at < 300) f.pin = true; else f.clear(); }
      if (self.grab) { if (self.grab.moved) self.skip = performance.now(); self.grab.b.tx = self.grab.b.ty = 0; self.grab = null; self.kick(); }
      down = null;
    }
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);

    r.addEventListener("touchmove", function (e) { if ((hold && hold.on) || (down && down.node)) e.preventDefault(); }, { passive: false });
    r.addEventListener("contextmenu", function (e) { e.preventDefault(); });

    r.addEventListener("click", function (e) {
      var t = e.target, act, tile;
      if (self.skip && performance.now() - self.skip < 450) { self.skip = 0; return; }
      act = t.closest("[data-act]");
      if (act) { self.act(act.getAttribute("data-act")); return; }
      if (t.closest("[data-node]") || t.closest(".more")) return;
      tile = t.closest("[data-tile]");
      if (tile && self.o.dev === "phone" && (self.isOpen || tile.getAttribute("data-tile") === "energy")) self.toggle();
    });

    r.addEventListener("keydown", function (e) {
      var t = e.target;
      if (e.key === "Escape") { if (self.isOpen) self.toggle(); self.flows.forEach(function (f) { f.clear(); }); return; }
      if ((e.key === "Enter" || e.key === " ") && t.hasAttribute("data-tile")) { e.preventDefault(); t.click(); }
    });
    r.addEventListener("focusin", function (e) {
      var t = e.target;
      if (t.hasAttribute("data-node") && t.matches(":focus-visible")) t.parentNode._flow.focus(t.getAttribute("data-node"), null, true);
    });
    r.addEventListener("focusout", function (e) {
      if (e.target.hasAttribute("data-node") && !down) e.target.parentNode._flow.clear();
    });
  };

  window.HearthStudy = {
    all: [],
    mount: function (host, o) { var s = new Study(host, o); this.all.push(s); return s; },
    set: function (o) { this.all.forEach(function (s) { s.set(o); }); },
    SIZE: SIZE
  };
})();
