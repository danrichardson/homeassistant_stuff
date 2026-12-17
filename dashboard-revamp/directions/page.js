/* Page glue for the directions study: mount every mock, wire the bar, open one mock full size. ASCII only. */
(function () {
  "use strict";
  var state = { theme: "dark", scn: "sunday" }, over = document.getElementById("over"), mount = over.querySelector(".over-mount"), big = null, bigAt = null;
  function each(l, f) { Array.prototype.forEach.call(l, f); }

  each(document.querySelectorAll(".dev[data-dir]"), function (el) {
    HearthStudy.mount(el, { dir: el.getAttribute("data-dir"), dev: el.getAttribute("data-dev"), theme: state.theme, scn: state.scn });
  });

  function paint() {
    each(document.querySelectorAll("[data-set-theme]"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-set-theme") === state.theme)); });
    each(document.querySelectorAll("[data-set-scn]"), function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-set-scn") === state.scn)); });
  }
  function sizeBig() {
    var sz, k;
    if (!bigAt) return;
    sz = HearthStudy.SIZE[bigAt[1]];
    k = Math.min(1, (window.innerWidth - 24) / sz[0], (window.innerHeight - 76) / sz[1]);
    mount.style.width = Math.floor(sz[0] * k) + "px";
  }
  function close() {
    var i;
    if (!big) return;
    i = HearthStudy.all.indexOf(big); if (i >= 0) HearthStudy.all.splice(i, 1);
    big = null; bigAt = null; mount.innerHTML = ""; over.hidden = true;
  }

  document.addEventListener("click", function (e) {
    var t = e.target.closest ? e.target.closest("[data-set-theme],[data-set-scn],[data-full],[data-close]") : null;
    if (!t) { if (e.target === over) close(); return; }
    if (t.hasAttribute("data-set-theme")) { state.theme = t.getAttribute("data-set-theme"); HearthStudy.set({ theme: state.theme }); paint(); }
    else if (t.hasAttribute("data-set-scn")) { state.scn = t.getAttribute("data-set-scn"); HearthStudy.set({ scn: state.scn }); paint(); }
    else if (t.hasAttribute("data-full")) {
      bigAt = t.getAttribute("data-full").split(":"); over.hidden = false; sizeBig();
      big = HearthStudy.mount(mount, { dir: bigAt[0], dev: bigAt[1], theme: state.theme, scn: state.scn });
      over.querySelector("[data-close]").focus();
    } else close();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && big && !big.isOpen) close(); });
  window.addEventListener("resize", sizeBig);
  paint();
})();
