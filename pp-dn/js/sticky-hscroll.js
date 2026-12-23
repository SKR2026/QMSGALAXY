/**
 * Keeps a horizontal scrollbar on screen for wide tables.
 * When a table's own scrollbar is below the visible window, a mirror bar is
 * pinned to the bottom of the window and stays in sync with the table.
 */
(function () {
  "use strict";

  var bar = document.createElement("div");
  bar.className = "sticky-hscroll";
  bar.setAttribute("aria-hidden", "true");
  var spacer = document.createElement("div");
  bar.appendChild(spacer);

  var style = document.createElement("style");
  style.textContent =
    ".sticky-hscroll{position:fixed;bottom:0;height:18px;overflow-x:scroll;overflow-y:hidden;" +
    "background:#f1f5f9;border-top:1px solid #cbd5e1;z-index:1020;display:none;}" +
    ".sticky-hscroll>div{height:1px;}" +
    ".sticky-hscroll::-webkit-scrollbar{height:14px;}" +
    ".sticky-hscroll::-webkit-scrollbar-thumb{background:#64748b;border-radius:7px;}" +
    ".sticky-hscroll::-webkit-scrollbar-track{background:#e2e8f0;}";
  document.head.appendChild(style);
  document.body.appendChild(bar);

  var target = null;
  var queued = false;

  /* The first wide table on screen whose own scrollbar is out of view */
  function findTarget() {
    var list = document.querySelectorAll(".view.active .table-responsive");
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      var r = el.getBoundingClientRect();
      if (el.scrollWidth > el.clientWidth + 1 && r.top < window.innerHeight - 60 && r.bottom > window.innerHeight) {
        return el;
      }
    }
    return null;
  }

  function update() {
    queued = false;
    target = findTarget();
    if (!target) { bar.style.display = "none"; return; }
    var r = target.getBoundingClientRect();
    bar.style.display = "block";
    bar.style.left = r.left + "px";
    bar.style.width = r.width + "px";
    spacer.style.width = target.scrollWidth + "px";
    if (Math.abs(bar.scrollLeft - target.scrollLeft) > 1) bar.scrollLeft = target.scrollLeft;
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  }

  bar.addEventListener("scroll", function () {
    if (target && Math.abs(target.scrollLeft - bar.scrollLeft) > 1) target.scrollLeft = bar.scrollLeft;
  });

  /* capture: also hears scrolling inside .page-content and the tables themselves */
  document.addEventListener("scroll", function (e) { if (e.target !== bar) schedule(); }, true);
  window.addEventListener("resize", schedule);
  document.addEventListener("transitionend", schedule);   /* sidebar collapse */
  new MutationObserver(function (changes) {
    if (changes.some(function (c) { return !bar.contains(c.target); })) schedule();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style"] });
  schedule();
})();
