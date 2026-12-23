/**
 * Keeps every dropdown in alphabetical order, including lists that are filled
 * after login. "All …", "Select…" and "None" entries stay at the top.
 * Month, year and time lists keep their calendar / clock order.
 */
(function () {
  "use strict";

  var KEEP_ORDER = ["filterMonth", "filterFY", "digestHour"];

  function isPinned(option) {
    return option.value === "" || option.value === "all" || option.value === "pending";
  }

  function compare(a, b) {
    return a.textContent.trim().localeCompare(b.textContent.trim(), undefined,
      { numeric: true, sensitivity: "base" });
  }

  /* Re-append only when the order is wrong, so the observer does not loop */
  function reorder(parent, items, sorted) {
    var changed = sorted.some(function (item, i) { return item !== items[i]; });
    if (changed) sorted.forEach(function (item) { parent.appendChild(item); });
    return changed;
  }

  function sortSelect(select) {
    if (KEEP_ORDER.indexOf(select.id) !== -1) return;
    var items = Array.prototype.slice.call(select.options);
    var sorted = items.filter(isPinned).concat(
      items.filter(function (o) { return !isPinned(o); }).sort(compare));
    var chosen = select.value;
    if (reorder(select, items, sorted)) select.value = chosen;
  }

  /* The multi-plant dropdown on the Submit form is a list of checkboxes */
  function sortChecklist() {
    var list = document.getElementById("plantCheckList");
    if (!list) return;
    var items = Array.prototype.filter.call(list.children, function (el) { return el.tagName === "LABEL"; });
    reorder(list, items, items.slice().sort(compare));
  }

  function sortAll() {
    Array.prototype.forEach.call(document.querySelectorAll("select"), sortSelect);
    sortChecklist();
  }

  new MutationObserver(sortAll).observe(document.body, { childList: true, subtree: true });
  sortAll();
})();
