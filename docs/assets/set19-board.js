/* Set 19 board helpers shared by the Tutor recap, its samples and the Node checks. Needs NM_SET19
   (assets/set19-catalog.js). A unit is { champion_id, star, items: [item ids] }.

   traitCount(units)   the one trait counter, the same rule as daily-spots.js traitCount and the solver's
                       combat engine: each distinct champion (by champion_id) counts once per trait it has,
                       naturally or from an emblem's grants_trait on any of its copies (an emblem for a trait
                       the wearer already has adds nothing). A count_star_levels trait (K/DA) adds that
                       champion's best star level among its copies instead of 1.  -> { trait id: count }
   plannerCode(units)  Riot's Set 19 Team Planner code: "02", then up to ten distinct champions sorted by cost
                       and then champion id, each as its 3-hex-digit planner code, padded with "000" to ten
                       slots, then "TFTSet19". Empty string when no unit has a code. */
(function (root) {
  "use strict";

  var CAT = root.NM_SET19;
  if (!CAT) return;

  var STAR_TRAITS = Object.create(null);
  CAT.traits.forEach(function (t, i) { if (t[2] === 1) STAR_TRAITS[i] = 1; });

  function champRow(id) { return typeof id === "number" && id >= 0 && id % 1 === 0 && id < CAT.champs.length ? CAT.champs[id] : null; }
  function grants(itemId) {
    var row = typeof itemId === "number" && itemId >= 0 && itemId % 1 === 0 && itemId < CAT.items.length ? CAT.items[itemId] : null;
    var t = row && row.length > 3 ? row[3] : null;
    return typeof t === "number" && CAT.traits[t] ? t : null;
  }

  function traitCount(units) {
    var per = Object.create(null);
    (Array.isArray(units) ? units : []).forEach(function (u) {
      if (!u || typeof u !== "object") return;
      var c = champRow(u.champion_id);
      if (!c) return;
      var star = u.star === 2 || u.star === 3 ? u.star : 1;
      var m = per[u.champion_id] || (per[u.champion_id] = Object.create(null));
      var give = function (t) { if (!(t in m) || m[t] < star) m[t] = star; };
      c[3].forEach(give);
      (Array.isArray(u.items) ? u.items : []).forEach(function (it) { var t = grants(it); if (t != null) give(t); });
    });
    var count = Object.create(null);
    Object.keys(per).forEach(function (cid) {
      var m = per[cid];
      Object.keys(m).forEach(function (t) { count[t] = (count[t] || 0) + (STAR_TRAITS[t] ? m[t] : 1); });
    });
    return count;
  }

  function plannerCode(units) {
    var seen = Object.create(null), list = [];
    (Array.isArray(units) ? units : []).forEach(function (u) {
      var id = u && typeof u === "object" ? u.champion_id : null, c = champRow(id);
      if (!c || seen[id] || !/^[0-9a-f]{3}$/.test(c[4] || "")) return;
      seen[id] = 1;
      list.push({ id: id, cost: c[2], code: c[4] });
    });
    if (!list.length) return "";
    list.sort(function (a, b) { return a.cost - b.cost || a.id - b.id; });
    var slots = list.slice(0, 10).map(function (x) { return x.code; });
    while (slots.length < 10) slots.push("000");
    return "02" + slots.join("") + "TFTSet19";
  }

  var api = { traitCount: traitCount, plannerCode: plannerCode, STAR_TRAITS: STAR_TRAITS };
  root.NM_SET19_BOARD = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
