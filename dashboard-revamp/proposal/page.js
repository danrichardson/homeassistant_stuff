/* Proposal page glue: puts a live Hearth mock in every device frame, scales frames to fit, and runs the
   toolbar (mockup theme, the moment shown, the full-size mock). ASCII only. */
(function () {
  "use strict";
  var state = { theme: "dark", scn: "sunday" };
  var frames = [], tryInst = null;

  /* a few staged moments for the music walkthrough */
  var PATCH = {
    quiet: function (s) { var m = s.music; m.rooms = []; m.title = ""; m.playing = false; m.other = null; },
    favs: function (s) { var m = s.music; m.title = "Favs Mix"; m.cover = 1; m.rooms = ["Kitchen"]; m.playing = true; m.other = null; },
    three: function (s) { var m = s.music; m.title = "Favs Mix"; m.cover = 1; m.rooms = ["Kitchen", "Dining room", "Living room"]; m.playing = true; m.other = null; },
    pressed: function (s) { s.hold = ["light:3"]; },
    noanswer: function (s) { s.fail = { tile: "house", act: "light:3", text: "Garage light did not respond" }; }
  };
  var SIDE = ["Hearth", "Essential", "Energy", "Activity", "History", "Power Measure"];

  function sidebar(theme) {
    return '<div class="ha-side" data-theme="' + theme + '"><b>Home Assistant</b>' + SIDE.map(function (n, i) {
      return '<span' + (i === 0 ? ' class="on"' : "") + "><i></i>" + n + "</span>";
    }).join("") + "</div>";
  }

  function build(el) {
    var d = el.dataset, w = Number(d.w), h = Number(d.h), side = el.hasAttribute("data-sidebar"), theme = d.theme || state.theme;
    el.innerHTML = (el.classList.contains("laptop") ? '<div class="dev-bar"><i></i><i></i><i></i></div>' : "") +
      '<div class="dev-clip"><div class="dev-screen">' + (side ? sidebar(theme) : "") + '<div class="dev-mount"></div></div></div>';
    var screen = el.querySelector(".dev-screen"), mount = el.querySelector(".dev-mount");
    screen.style.width = w + "px"; screen.style.height = h + "px";
    var inst = window.Hearth.mount(mount, { scale: d.scale, theme: theme, scn: d.scn || state.scn, focus: d.focus || null, all: d.all === "1" });
    if (d.patch) inst.mutate(PATCH[d.patch]);
    var f = { el: el, inst: inst, w: w, h: h, clip: el.querySelector(".dev-clip"), screen: screen, mount: mount,
      fixedTheme: !!d.theme, fixedScn: !!d.scn || !!d.patch, k: d.k ? Number(d.k) : 0, min: d.min ? Number(d.min) : 0, scroll: d.scroll };
    frames.push(f); size(f); scrollEnd(f);
  }

  function scrollEnd(f) {
    if (f.scroll !== "end") return;
    setTimeout(function () {
      var b = f.mount.querySelector('.tile[data-size="XL"] .t-body'); if (b) b.scrollTop = b.scrollHeight;
    }, 500);
  }

  function size(f) {
    var host = f.el.parentElement, cs = getComputedStyle(f.el);
    var extra = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    var avail = Math.max(120, host.clientWidth - extra);
    var k = Math.min(f.k || 1, avail / f.w);
    if (f.min && k < f.min) k = f.min;
    f.clip.style.width = Math.round(f.w * k) + "px"; f.clip.style.height = Math.round(f.h * k) + "px";
    f.screen.style.transform = "scale(" + k + ")";
  }

  function pressed() {
    var b = document.querySelectorAll("[data-set-theme],[data-set-scn]");
    for (var i = 0; i < b.length; i++) {
      var on = b[i].getAttribute("data-set-theme") === state.theme || b[i].getAttribute("data-set-scn") === state.scn;
      b[i].setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  function applyAll() {
    frames.forEach(function (f) {
      var o = {}; if (!f.fixedTheme) o.theme = state.theme; if (!f.fixedScn) o.scn = state.scn;
      f.inst.set(o);
      var side = f.el.querySelector(".ha-side"); if (side && !f.fixedTheme) side.setAttribute("data-theme", state.theme);
      scrollEnd(f);
    });
    if (tryInst) tryInst.set({ theme: state.theme, scn: state.scn });
    pressed();
  }

  /* the full-size mock: the real layout for whatever screen this is opened on */
  function tryScale() {
    var w = window.innerWidth, h = window.innerHeight, coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    if (w < 700) return "phone";
    return coarse && Math.min(w, h) >= 560 ? "tablet" : "laptop";
  }
  function openTry() {
    var ov = document.getElementById("try"); ov.hidden = false; document.body.classList.add("trying");
    var mount = ov.querySelector(".try-mount");
    if (!tryInst) tryInst = window.Hearth.mount(mount, { scale: tryScale(), theme: state.theme, scn: state.scn });
    else tryInst.set({ scale: tryScale(), theme: state.theme, scn: state.scn });
    if (location.hash !== "#try") { try { location.hash = "try"; } catch (e) { /* not allowed here */ } }
    pressed();
  }
  function closeTry() {
    document.getElementById("try").hidden = true; document.body.classList.remove("trying");
    if (location.hash === "#try") { try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { location.hash = ""; } }
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-set-theme],[data-set-scn],[data-try],[data-close]") : null;
    if (!t) return;
    if (t.hasAttribute("data-set-theme")) { state.theme = t.getAttribute("data-set-theme"); applyAll(); }
    else if (t.hasAttribute("data-set-scn")) { state.scn = t.getAttribute("data-set-scn"); applyAll(); }
    else if (t.hasAttribute("data-try")) openTry();
    else closeTry();
  });
  window.addEventListener("hashchange", function () { if (location.hash === "#try") openTry(); else closeTry(); });

  function start() {
    var devs = document.querySelectorAll(".dev");
    for (var i = 0; i < devs.length; i++) build(devs[i]);
    pressed();
    var timer = 0;
    window.addEventListener("resize", function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        frames.forEach(size);
        if (tryInst && !document.getElementById("try").hidden) tryInst.set({ scale: tryScale() });
      }, 60);
    });
    if (location.hash === "#try") openTry();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
