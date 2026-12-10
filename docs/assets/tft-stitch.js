/* NashMax Set 19 Real-TFT Board Stitcher (NMStitch) v2.
   Zero-dependency vanilla JS compositor that draws a Set 19 board onto the spotless full arena
   (arena_full.webp: 28 own hexes, 28 far-side hexes, 9 stone bench tiles) with 3D champion cutouts and the
   in-game overhead HUD: a bronze / silver / gold star crest, a thin HP bar with subtle 100 / 1000 HP
   segments (sized from Set 19 star and item HP), a mana strip at the champion's real starting mana, and the
   equipped items tucked under the bar. Friendly units read green, enemies red.

   state  { board: units on hexes 0-27, champBench: units on bench tiles 0-8, summons, opp: { board, summons } }
          A unit is { champ, slot, star, items } (NM_DAILY.derive), [ref, slot, star, [items]] or
          { champion_id, slot, star, items }. opp is drawn on the far half (red), as in a fight.
   opts   editable (drag between hexes and bench tiles, tap to swap, double-tap to cycle stars), enemy (the
          main side is an opponent: red bars), arena "full" | "own", atlasRoot, iconsRoot, catalog,
          ariaLabel, onReady, onChange, onSelect, onError.
   ui     NMStitch.ui: HTML builders for the in-game HUD around the arena (stage pill, augments + item rack +
          trait column, lobby scoreboard, control bar with level/XP, odds, gold, streak, Buy XP / Reroll and the
          shop) plus wireTips, shared by Daily 5 and the Sandbox; styled by the .tft rules in tft-stitch.css. */
(function (root) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var atlasCache = Object.create(null);
  /* [starting mana, max mana] by Set 19 schema id, from solvers/data/set19_schema.json */
  var MANA = [[60,120],[0,3],[0,40],[0,30],[0,0],[40,90],[40,100],[0,40],[0,0],[30,90],[30,90],[30,70],[50,80],[0,50],[15,90],[20,80],[20,60],[0,40],[0,35],[30,80],[30,90],[0,30],[10,50],[0,20],[0,40],[0,40],[25,75],[0,40],[0,45],[60,110],[0,55],[0,50],[0,55],[60,120],[20,80],[75,135],[0,30],[0,60],[30,120],[0,40],[50,120],[70,140],[0,30],[0,55],[0,20],[70,120],[0,30],[40,100],[0,40],[0,30],[70,155],[20,65],[0,60],[30,100],[0,30],[4,4],[30,90],[0,50],[60,115],[0,25],[0,40],[40,100],[40,100],[0,50],[40,100],[0,60],[0,30],[0,50],[50,100],[0,20],[60,110],[0,45],[0,50],[50,180],[20,80],[0,100],[0,45],[0,50],[0,50],[0,60],[20,45],[20,75],[0,30],[40,100],[0,40],[0,100],[0,50],[0,50],[0,40],[0,150],[80,120],[0,55],[0,100],[0,240]];
  var BAR_CQW = 5.0;      // HP bar length, % of arena width, before the hex's perspective scale
  var BAR_MIN = 25;       // px: never shorter than this on a phone

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function pad(n, w) { var s = String(n); while (s.length < w) s = "0" + s; return s; }
  function initials(name) {
    var w = String(name || "?").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2)).toUpperCase();
  }
  function defaultRoot() {
    if (root.NM && root.NM.ROOT) return root.NM.ROOT;
    if (typeof root.NM_ROOT === "string") return root.NM_ROOT;
    return "../";
  }

  function loadAtlas(atlasRoot) {
    var base = (atlasRoot || (defaultRoot() + "assets/stitch/")).replace(/\/?$/, "/");
    if (!atlasCache[base]) {
      atlasCache[base] = fetch(base + "atlas.json")
        .then(function (res) { if (!res.ok) throw new Error("atlas HTTP " + res.status); return res.json(); })
        .catch(function (err) { delete atlasCache[base]; throw err; });
    }
    return atlasCache[base];
  }

  /* ---------------- the star crest: bronze diamond, silver with one wing, gold with two ---------------- */
  var CREST = {
    1: { vb: "9.6 0 15 16", r: 15 / 16, base: "#a4612f", top: "#e09a5c", core: "#f9cf9c", line: "#2a1406" },
    2: { vb: "4.2 0 20.4 16", r: 20.4 / 16, base: "#8492a8", top: "#e6edf7", core: "#ffffff", line: "#161b26" },
    3: { vb: "-0.4 0 25 16", r: 25 / 16, base: "#c08307", top: "#ffd95e", core: "#fff6c8", line: "#3a2500" },
  };
  function crest(star) {
    var c = CREST[star] || CREST[1], wings = "";
    var wing = function (x) {
      return '<polygon points="' + (x + 5.2) + ",2.6 " + x + ",8 " + (x + 5.2) + ",13.4 " + (x + 7.7) + ",13.4 " + (x + 2.5) + ",8 " + (x + 7.7) + ',2.6" fill="' + c.top + '" stroke="' + c.line + '" stroke-width="1.1" stroke-linejoin="round"/>';
    };
    if (star >= 2) wings += wing(4.6);
    if (star >= 3) wings += wing(0);
    return '<svg class="nms__crest" data-star="' + star + '" viewBox="' + c.vb + '" style="--er:' + c.r.toFixed(4) + '" aria-hidden="true" focusable="false">' + wings +
      '<polygon points="17,1.2 23.8,8 17,14.8 10.2,8" fill="' + c.base + '" stroke="' + c.line + '" stroke-width="1.2" stroke-linejoin="round"/>' +
      '<polygon points="17,2.4 22.6,8 11.4,8" fill="' + c.top + '" opacity=".85"/>' +
      '<polygon points="17,5.2 19.8,8 17,10.8 14.2,8" fill="' + c.core + '"/></svg>';
  }

  /* Resolve champion & item metadata from either NM_DAILY.CATALOG, an explicit catalog, or atlas.json. */
  function makeResolver(atlas, catalog) {
    var D = root.NM_DAILY;
    var cat = catalog || (D && D.CATALOG) || null;
    var champByApi = Object.create(null);
    Object.keys(atlas.champions || {}).forEach(function (k) {
      var m = atlas.champions[k];
      if (!m) return;
      champByApi[m.api] = m.id;
      champByApi[m.api.replace(/^DA_/, "")] = m.id;
    });
    function resolveChamp(u) {
      if (u && u.champ && typeof u.champ.id === "number") return u.champ;
      var ref = u && (u.champion_id != null ? u.champion_id : u.champ != null ? u.champ : u[0]);
      if (D && D.champ && ref != null) { var dc = D.champ(ref); if (dc) return dc; }
      var id = typeof ref === "number" ? ref : champByApi[String(ref || "")];
      var m = id != null ? atlas.champions[String(id)] : null;
      if (!m) return null;
      var traits = cat && cat.champs && cat.champs[m.id] ? cat.champs[m.id][3] : [];
      return { id: m.id, api: m.api, name: m.name, cost: m.cost, traits: traits, icon: "icons/champs/" + pad(m.id, 2) + "_" + m.api + ".webp" };
    }
    function resolveItem(it) {
      if (it && typeof it === "object" && typeof it.id === "number" && it.icon) return it;
      var ref = it && typeof it === "object" ? (it.id != null ? it.id : it.api) : it;
      if (D && D.item && ref != null) { var di = D.item(ref); if (di) return di; }
      if (cat && cat.items && typeof ref === "number" && cat.items[ref]) {
        var row = cat.items[ref];
        return { id: ref, api: row[0], name: row[1], kind: row[2], icon: "icons/items/" + pad(ref, 3) + "_" + row[0] + ".webp" };
      }
      return null;
    }
    function traitName(tid) {
      if (typeof tid === "string") return tid;
      if (cat && cat.traits && cat.traits[tid]) return cat.traits[tid][0];
      return "Trait";
    }
    return { champ: resolveChamp, item: resolveItem, traitName: traitName };
  }

  /* ---------------- state ---------------- */
  var LOC_MAX = { b: 27, n: 8, o: 27 };
  function normUnits(list, res, loc) {
    var out = [], taken = Object.create(null);
    (Array.isArray(list) ? list : []).forEach(function (u) {
      if (!u) return;
      var c = res.champ(u);
      if (!c) return;
      var slot = Array.isArray(u) ? +u[1] : +u.slot;
      var star = Array.isArray(u) ? +u[2] : +(u.star || 1);
      var rawItems = Array.isArray(u) ? (u[3] || []) : (u.items || []);
      if (!(slot >= 0 && slot <= LOC_MAX[loc]) || taken[slot]) return;
      taken[slot] = 1;
      var items = [];
      (Array.isArray(rawItems) ? rawItems : []).forEach(function (it) { var ri = res.item(it); if (ri) items.push(ri); });
      out.push({ champ: c, loc: loc, slot: slot, star: Math.max(1, Math.min(3, star || 1)), items: items.slice(0, 3) });
    });
    return out;
  }
  function normSummons(list, res) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (m) {
      if (!m) return;
      var name = Array.isArray(m) ? m[0] : m.name;
      var trait = Array.isArray(m) ? res.traitName(m[1]) : (m.trait || res.traitName(m.trait_id));
      var slot = Array.isArray(m) ? +m[2] : +m.slot;
      if (!name || !(slot >= 0 && slot < 28)) return;
      out.push({ name: String(name), trait: String(trait), slot: slot });
    });
    return out;
  }
  function normalizeState(raw, res, full) {
    raw = raw || {};
    var board = normUnits(raw.board || raw.units, res, "b");
    var bench = normUnits(raw.champBench || raw.bench_units, res, "n");
    var opp = full && raw.opp ? normUnits(raw.opp.board || raw.opp.units, res, "o") : [];
    // the preset's spotlight unit (choices.spotlight_slot), on either side
    var spot = function (list, slot) { if (slot != null) list.forEach(function (u) { if (u.slot === +slot) u.spot = true; }); };
    spot(board, raw.spotlight);
    if (raw.opp) spot(opp, raw.opp.spotlight);
    return {
      units: board.concat(bench, opp),
      summons: normSummons(raw.summons || raw.trait_summon_slots, res),
      oppSummons: full && raw.opp ? normSummons(raw.opp.summons, res) : [],
    };
  }

  function computeHp(atlas, champId, star, items) {
    var meta = atlas.champions[String(champId)];
    var base = meta && meta.hp ? meta.hp : 700;
    var mults = atlas.starHpMult || [1.0, 1.8, 3.24];
    var mult = mults[Math.max(0, Math.min(mults.length - 1, star - 1))] || 1.0;
    var flat = 0, pct = 0, ihMap = atlas.itemHp || {};
    (items || []).forEach(function (it) { var b = ihMap[String(it.id)]; if (b) { flat += b[0] || 0; pct += b[1] || 0; } });
    return Math.max(100, Math.round((base * mult + flat) * (1 + pct)));
  }

  /* Segment spacing for an HP bar barPx wide: the finest of 100/250/500/1000 HP whose ticks stay ≥ 3.2px
     apart, plus a bolder tick every 1000 HP when those are ≥ 7px apart. */
  function ticks(hp, barPx) {
    var steps = [100, 250, 500, 1000], minor = 0;
    for (var i = 0; i < steps.length; i++) if (steps[i] / hp * barPx >= 3.2) { minor = steps[i]; break; }
    var major = minor && minor < 1000 && hp > 1000 && 1000 / hp * barPx >= 7 ? 1000 : 0;
    // 200% = no tick inside the bar
    return { t1: minor && minor < hp ? (minor / hp * 100) : 200, t2: major ? (1000 / hp * 100) : 200 };
  }

  function render(container, initialState, opts) {
    opts = opts || {};
    var editable = !!opts.editable;
    var arenaKey = opts.arena === "own" ? "own" : "full";
    var enemy = !!opts.enemy;
    var atlasRoot = (opts.atlasRoot || (defaultRoot() + "assets/stitch/")).replace(/\/?$/, "/");
    var iconsRoot = (opts.iconsRoot || (defaultRoot() + "solvers/")).replace(/\/?$/, "/");
    var destroyed = false, atlas = null, resolver = null, curState = null;
    var selectedKey = "", tipEl = null, tipOwner = null, hoverKey = "", lastTapKey = "", lastTapAt = 0;
    var ro = null, lastW = 0;

    container.innerHTML = '<div class="nms' + (arenaKey === "full" ? " nms--full" : "") + (editable ? " nms--editable" : "") + (enemy ? " nms--enemy" : "") + '" role="group"' +
      (opts.ariaLabel ? ' aria-label="' + esc(opts.ariaLabel) + '"' : "") + '><div class="nms__loading">Loading arena…</div></div>';
    var rootEl = container.firstChild;
    var hexEls = Object.create(null);
    var layerEl = null;

    function key(loc, slot) { return loc + slot; }
    function parseKey(k) {
      if (typeof k === "number") return { loc: "b", slot: k };
      var m = /^([bno])(\d+)$/.exec(String(k || ""));
      return m ? { loc: m[1], slot: +m[2] } : null;
    }
    function coordsFor(loc) {
      if (loc === "n") return arenaKey === "full" ? atlas.full_bench_coords : atlas.bench_coords;
      if (loc === "o") return atlas.opp_hex_coords || [];
      return arenaKey === "full" ? atlas.full_hex_coords : atlas.hex_coords;
    }
    function coordOf(loc, slot) {
      var list = coordsFor(loc);
      for (var i = 0; i < list.length; i++) if (list[i].slot === slot) return list[i];
      return null;
    }
    function findUnit(k) {
      var p = parseKey(k);
      if (!p || !curState) return null;
      for (var i = 0; i < curState.units.length; i++) { var u = curState.units[i]; if (u.loc === p.loc && u.slot === p.slot) return u; }
      return null;
    }
    function findSummon(slot) {
      if (!curState) return null;
      for (var i = 0; i < curState.summons.length; i++) if (curState.summons[i].slot === slot) return curState.summons[i];
      return null;
    }

    function hideTip() {
      if (tipEl) tipEl.remove();
      tipEl = null;
      if (tipOwner) { tipOwner.setAttribute("aria-expanded", "false"); tipOwner = null; }
      setHover("");
    }
    function setHover(k) {
      if (hoverKey === k) return;
      if (hoverKey && hexEls[hoverKey]) hexEls[hoverKey].classList.remove("is-hover");
      hoverKey = k;
      if (hoverKey && hexEls[hoverKey]) hexEls[hoverKey].classList.add("is-hover");
    }
    function setDrop(k, prev) {
      if (prev && hexEls[prev]) hexEls[prev].classList.remove("is-drop");
      if (k && hexEls[k]) hexEls[k].classList.add("is-drop");
    }
    function syncSelected() {
      Object.keys(hexEls).forEach(function (k) { hexEls[k].classList.toggle("is-selected", k === selectedKey); });
      if (!layerEl) return;
      Array.prototype.forEach.call(layerEl.querySelectorAll(".nms__unit"), function (el) { el.classList.toggle("is-selected", el.dataset.key === selectedKey); });
    }
    function showTip(btn, html, xPct, yPct, k) {
      if (tipOwner === btn) return;
      hideTip();
      var tip = document.createElement("div");
      tip.className = "nms__tip";
      tip.setAttribute("role", "tooltip");
      tip.innerHTML = html;
      rootEl.appendChild(tip);
      placeTip(tip, xPct, yPct);
      tipEl = tip;
      tipOwner = btn;
      btn.setAttribute("aria-expanded", "true");
      if (k) setHover(k);
    }
    /* Put the readout above the unit (below it near the top), then clamp its measured box inside what is
       actually visible: the game screen clips its overflow, and the screen may be wider than the viewport. */
    function placeTip(tip, xPct, yPct) {
      var rr = rootEl.getBoundingClientRect();
      var host = (rootEl.closest && rootEl.closest(".tft")) || rootEl, hr = host.getBoundingClientRect();
      var vw = document.documentElement.clientWidth || window.innerWidth || hr.right;
      var vh = window.innerHeight || document.documentElement.clientHeight || hr.bottom;
      var w = tip.offsetWidth, h = tip.offsetHeight, pad = 4;
      var loX = Math.max(hr.left, 0) + pad, hiX = Math.min(hr.right, vw) - pad;
      var loY = Math.max(hr.top, 0) + pad, hiY = Math.min(hr.bottom, vh) - pad;
      var cx = rr.left + xPct / 100 * rr.width;
      var above = rr.top + Math.max(18, yPct - 12) / 100 * rr.height - 10 - h;
      var below = rr.top + Math.min(82, yPct + 6) / 100 * rr.height + 12;
      var top = yPct < 44 ? below : above;
      if (top < loY && below + h <= hiY) top = below;
      else if (top + h > hiY && above >= loY) top = above;
      var left = Math.max(loX, Math.min(hiX - w, cx - w / 2));
      top = Math.max(loY, Math.min(hiY - h, top));
      tip.classList.add("is-placed");
      tip.style.left = (left - rr.left).toFixed(1) + "px";
      tip.style.top = (top - rr.top).toFixed(1) + "px";
    }

    function unitOut(u) {
      return { champion_id: u.champ.id, champ: u.champ, slot: u.slot, loc: u.loc, key: key(u.loc, u.slot), bench: u.loc === "n", star: u.star,
        items: u.items.map(function (it) { return it.id; }), itemObjs: u.items.slice() };
    }
    function exportState() {
      if (!curState) return { units: [], board: [], bench: [], summons: [] };
      var board = curState.units.filter(function (u) { return u.loc === "b"; }).map(unitOut);
      return {
        units: board, board: board,
        bench: curState.units.filter(function (u) { return u.loc === "n"; }).map(unitOut).sort(function (a, b) { return a.slot - b.slot; }),
        summons: curState.summons.map(function (m) { return { name: m.name, trait: m.trait, slot: m.slot }; }),
      };
    }
    function emitChange() { if (typeof opts.onChange === "function") opts.onChange(exportState()); }
    function emitSelect(k) {
      if (typeof opts.onSelect !== "function" || !curState) return;
      var u = findUnit(k), p = parseKey(k);
      opts.onSelect(u ? Object.assign(unitOut(u), { items: u.items.slice(), hp: computeHp(atlas, u.champ.id, u.star, u.items) }) : null,
        p ? (p.loc === "b" ? p.slot : key(p.loc, p.slot)) : -1, p);
    }

    function moveOrSwap(fromKey, toKey) {
      var to = parseKey(toKey), uFrom = findUnit(fromKey);
      if (!curState || !uFrom || !to || to.loc === "o" || fromKey === toKey || to.slot < 0 || to.slot > LOC_MAX[to.loc]) return false;
      var uTo = findUnit(toKey), sTo = to.loc === "b" ? findSummon(to.slot) : null;
      var fromLoc = uFrom.loc, fromSlot = uFrom.slot;
      if (sTo && fromLoc !== "b") return false;          // a summon never leaves the board
      uFrom.loc = to.loc; uFrom.slot = to.slot;
      if (uTo) { uTo.loc = fromLoc; uTo.slot = fromSlot; }
      else if (sTo) sTo.slot = fromSlot;
      selectedKey = toKey;
      drawEntities(false);
      emitChange();
      emitSelect(selectedKey);
      return true;
    }
    function cycleStar(k) {
      var u = findUnit(k);
      if (!u) return;
      u.star = u.star >= 3 ? 1 : u.star + 1;
      drawEntities(false); emitChange(); emitSelect(k);
    }

    /* the board hex or bench tile under a client point (editable drops) */
    function targetFromClient(clientX, clientY) {
      var rect = rootEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return "";
      var nx = (clientX - rect.left) / rect.width, ny = (clientY - rect.top) / rect.height;
      var bench = coordsFor("n");
      for (var i = 0; i < bench.length; i++) {
        var bx = bench[i].box;
        if (bx && nx >= bx[0] && nx <= bx[2] && ny >= bx[1] - 0.04 && ny <= Math.min(1, bx[3] + 0.04)) return key("n", bench[i].slot);
      }
      var coords = coordsFor("b"), best = "", bestD = 0.011;
      for (var j = 0; j < coords.length; j++) {
        var dx = coords[j].x - nx, dy = (coords[j].y - ny) * (rect.height / rect.width), d2 = dx * dx + dy * dy;
        if (d2 < bestD) { bestD = d2; best = key("b", coords[j].slot); }
      }
      return best;
    }

    function buildShell() {
      var arenaInfo = atlas.arenas[arenaKey];
      rootEl.style.aspectRatio = arenaInfo.w + " / " + arenaInfo.h;
      rootEl.innerHTML = "";
      var clip = document.createElement("div");
      clip.className = "nms__clip";
      var bg = document.createElement("img");
      bg.className = "nms__bg";
      bg.src = atlasRoot + arenaInfo.file;
      bg.alt = "";
      bg.decoding = "async";
      bg.draggable = false;
      clip.appendChild(bg);

      var vh = 1000 * arenaInfo.h / arenaInfo.w;
      var svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("class", "nms__hexes");
      svg.setAttribute("viewBox", "0 0 1000 " + vh.toFixed(1));
      svg.setAttribute("preserveAspectRatio", "none");
      svg.setAttribute("aria-hidden", "true");
      hexEls = Object.create(null);
      coordsFor("b").forEach(function (hc) {
        var poly = document.createElementNS(SVG_NS, "polygon");
        poly.setAttribute("class", "nms__hex");
        poly.setAttribute("points", (hc.poly || []).map(function (p) { return (p[0] * 1000).toFixed(1) + "," + (p[1] * vh).toFixed(1); }).join(" "));
        if (editable) poly.addEventListener("click", function () { tapEmpty(key("b", hc.slot)); });
        svg.appendChild(poly);
        hexEls[key("b", hc.slot)] = poly;
      });
      coordsFor("n").forEach(function (bc) {
        if (!bc.box) return;
        var r = document.createElementNS(SVG_NS, "rect");
        r.setAttribute("class", "nms__hex nms__tile");
        r.setAttribute("x", (bc.box[0] * 1000 + 3).toFixed(1));
        r.setAttribute("y", (bc.box[1] * vh + 3).toFixed(1));
        r.setAttribute("width", ((bc.box[2] - bc.box[0]) * 1000 - 6).toFixed(1));
        r.setAttribute("height", ((bc.box[3] - bc.box[1]) * vh - 6).toFixed(1));
        r.setAttribute("rx", "6");
        if (editable) r.addEventListener("click", function () { tapEmpty(key("n", bc.slot)); });
        svg.appendChild(r);
        hexEls[key("n", bc.slot)] = r;
      });
      clip.appendChild(svg);
      rootEl.appendChild(clip);
      layerEl = document.createElement("div");
      layerEl.className = "nms__layer";
      rootEl.appendChild(layerEl);
    }
    /* Selecting and moving are separate: tapping any unit (or its hex) selects it for the inspector; a unit
       only moves by dragging it, or by tapping an empty hex or bench tile while it is selected, or through
       controller.move. */
    function selectKey(k) {
      selectedKey = k;
      syncSelected();
      emitSelect(k);
    }
    function tapEmpty(k) {
      if (findUnit(k)) { selectKey(k); return; }
      if (selectedKey && selectedKey !== k && findUnit(selectedKey)) { moveOrSwap(selectedKey, k); return; }
      selectedKey = "";
      syncSelected();
      emitSelect(k);                      // an empty hex or tile: the inspector offers to place a champion there
    }

    function width() { return rootEl.clientWidth || (container.clientWidth || 640); }

    function drawEntities(animate) {
      if (!atlas || !layerEl || !curState) return;
      hideTip();
      layerEl.innerHTML = "";
      var arenaInfo = atlas.arenas[arenaKey], aw = arenaInfo.w, ah = arenaInfo.h, W = width();
      lastW = W;

      var placed = [];
      curState.units.forEach(function (u) { var hc = coordOf(u.loc, u.slot); if (hc) placed.push({ u: u, hc: hc }); });
      placed.sort(function (a, b) { return a.hc.y - b.hc.y || a.hc.x - b.hc.x; });

      [["b", curState.summons], ["o", curState.oppSummons]].forEach(function (pair) {
        pair[1].forEach(function (m, idx) {
          var hc = coordOf(pair[0], m.slot);
          if (!hc) return;
          var btn = document.createElement("button");
          btn.type = "button";
          btn.className = "nms__summon" + (pair[0] === "o" || enemy ? " is-enemy" : "");
          btn.dataset.slot = String(m.slot);
          btn.setAttribute("aria-expanded", "false");
          btn.setAttribute("aria-label", m.name + ", " + m.trait + " summon" + (pair[0] === "o" ? ", opponent" : ""));
          btn.style.setProperty("--x", (hc.x * 100).toFixed(3));
          btn.style.setProperty("--y", (hc.y * 100).toFixed(3));
          btn.style.setProperty("--z", String(Math.round(hc.y * 100) + 10));
          btn.style.setProperty("--s", (hc.scale || 1).toFixed(3));
          btn.innerHTML = '<span class="nms__summon-gem" aria-hidden="true">' + esc(initials(m.name)) + '</span><span class="nms__summon-lbl" aria-hidden="true">' + esc(m.name) + "</span>";
          wireReadout(btn, "<b>" + esc(m.name) + '</b><span class="nms__tip-meta">' + esc(m.trait) + " summon</span>", hc.x * 100, hc.y * 100, key(pair[0], m.slot));
          layerEl.appendChild(btn);
        });
      });

      placed.forEach(function (p, orderIdx) {
        var u = p.u, hc = p.hc, c = u.champ, k = key(u.loc, u.slot);
        var meta = atlas.champions[String(c.id)] || null;
        var onBench = u.loc === "n", isOpp = u.loc === "o", red = isOpp || enemy;
        var xPct = hc.x * 100, yPct = hc.y * 100;
        var starScale = u.star === 3 ? 1.12 : u.star === 1 ? 0.96 : 1.0;
        var hs = hc.scale || 1.0;
        var baseScale = hs * ((meta && meta.scale) || 1.0) * starScale;
        var hasSprite = !!(meta && meta.sprite);
        var swPx = hasSprite ? meta.w * baseScale : 96 * hs * starScale;
        var shPx = hasSprite ? meta.h * baseScale : 96 * hs * starScale;
        var ax = hasSprite ? meta.anchorX : 0.5, ay = hasSprite ? meta.anchorY : 0.85;
        var swCqw = (swPx / aw) * 100, shCqw = (shPx / aw) * 100;
        var delayMs = animate ? Math.round(25 + orderIdx * 24) : 0;
        var z = Math.round(hc.y * 1000);

        var wrap = document.createElement("div");
        wrap.className = "nms__unit" + (k === selectedKey ? " is-selected" : "") + (onBench ? " is-bench" : "") + (isOpp ? " is-opp" : "");
        wrap.dataset.key = k;
        wrap.dataset.champ = String(c.id);
        wrap.style.setProperty("--x", xPct.toFixed(3));
        wrap.style.setProperty("--y", yPct.toFixed(3));
        wrap.style.setProperty("--z", String(z));
        wrap.style.setProperty("--d", delayMs + "ms");
        if (!animate) wrap.style.animation = "none";

        var shadow = document.createElement("span");
        shadow.className = "nms__shadow";
        shadow.setAttribute("aria-hidden", "true");
        shadow.style.setProperty("--shw", Math.max(3.6, Math.min(8.5, swCqw * 0.62)).toFixed(2));
        shadow.style.setProperty("--shh", Math.max(1.4, 2.0 * hs).toFixed(2));
        wrap.appendChild(shadow);

        var hit = document.createElement("button");
        hit.type = "button";
        hit.className = "nms__hit";
        hit.dataset.key = k;
        hit.setAttribute("aria-expanded", "false");
        var where = onBench ? "bench " + (u.slot + 1) : isOpp ? "opponent, hex " + (u.slot + 1) : "hex " + (u.slot + 1);
        hit.setAttribute("aria-label", c.name + ", " + u.star + "-star, " + c.cost + "-cost, " + where + (u.spot ? ", in the spotlight" : "") +
          (u.items.length ? ", holding " + u.items.map(function (it) { return it.name; }).join(", ") : "") +
          (editable && !isOpp ? ". Select to edit; drag to a hex or bench tile to move, or double-click to change star level." : ""));
        hit.style.setProperty("--sw", swCqw.toFixed(2));
        hit.style.setProperty("--sh", shCqw.toFixed(2));
        hit.style.setProperty("--ax", ax.toFixed(4));
        hit.style.setProperty("--ay", ay.toFixed(4));
        if (hasSprite) {
          var sp = document.createElement("img");
          sp.className = "nms__sprite";
          sp.src = atlasRoot + meta.sprite;
          sp.alt = "";
          sp.decoding = "async";
          sp.draggable = false;
          sp.addEventListener("error", function () { sp.replaceWith(makeFallbackToken(c)); });
          hit.appendChild(sp);
        } else hit.appendChild(makeFallbackToken(c));
        wrap.appendChild(hit);
        layerEl.appendChild(wrap);

        // the overhead HUD: crest, HP + mana, items; bench units carry only their crest
        var hpTotal = computeHp(atlas, c.id, u.star, u.items);
        var headY = (hc.y * ah - ay * shPx) / ah * 100;
        var hud = document.createElement("div");
        hud.className = "nms__hud" + (red ? " is-enemy" : "") + (onBench ? " is-bench" : "") + (u.spot && !onBench ? " is-spot" : "");
        hud.dataset.key = k;
        hud.setAttribute("aria-hidden", "true");
        hud.style.setProperty("--x", xPct.toFixed(3));
        hud.style.setProperty("--hy", Math.max(onBench ? 2 : 4.5, headY - 0.4).toFixed(3));
        hud.style.setProperty("--hz", String(2000 + z));
        hud.style.setProperty("--d", delayMs + "ms");
        hud.style.setProperty("--hs", hs.toFixed(3));
        if (!animate) hud.style.animation = "none";
        var itemHtml = u.items.length
          ? '<span class="nms__items">' + u.items.map(function (it) { return '<img class="nms__item" src="' + esc(iconsRoot + it.icon) + '" alt="" decoding="async">'; }).join("") + "</span>"
          : "";
        if (onBench) {
          hud.innerHTML = '<span class="nms__plate is-solo">' + crest(u.star) + "</span>" + itemHtml;
        } else {
          var mana = MANA[c.id] || [0, 100];
          var manaPct = mana[1] > 0 ? Math.min(100, mana[0] / mana[1] * 100) : 0;
          hud.dataset.hp = String(hpTotal);
          var tk = ticks(hpTotal, Math.max(BAR_MIN, BAR_CQW * hs / 100 * W));
          hud.innerHTML = '<span class="nms__plate">' + crest(u.star) +
            '<span class="nms__bars"><span class="nms__hp" style="--t1:' + tk.t1.toFixed(3) + "%;--t2:" + tk.t2.toFixed(3) + '%"></span>' +
            '<span class="nms__mana"><i style="width:' + manaPct.toFixed(1) + '%"></i></span></span></span>' + itemHtml;
        }
        layerEl.appendChild(hud);

        var traitsStr = (c.traits || []).map(function (tid) { return resolver.traitName(tid); }).join(", ");
        var tipHtml = "<b>" + esc(c.name) + "</b>" +
          '<span class="nms__tip-meta">' + u.star + "★ · " + c.cost + "-cost" + (traitsStr ? " · " + esc(traitsStr) : "") + "</span>" +
          '<span class="nms__tip-hp' + (red ? " is-enemy" : "") + '">' + hpTotal + " HP" + (onBench ? " · on the bench" : "") + (u.spot ? " · spotlight" : "") + "</span>" +
          (u.items.length ? "<ul>" + u.items.map(function (it) { return '<li><img src="' + esc(iconsRoot + it.icon) + '" alt="" width="18" height="18">' + esc(it.name) + "</li>"; }).join("") + "</ul>" : "");
        if (editable && !isOpp) wireEditableUnit(hit, wrap, hud, u, xPct, yPct, tipHtml);
        else wireReadout(hit, tipHtml, xPct, yPct, k);
      });
      syncSelected();
      clampHuds();
    }

    /* A far-row unit's head sits near the arena's top edge: nudge its HUD down just enough that the whole
       plate (crest, bars, items) stays inside the arena, clear of the stage strip above it. Uses layout
       sizes, so it is exact mid-animation too. */
    function clampHuds() {
      if (!layerEl) return;
      var H = layerEl.clientHeight;
      if (!H) return;
      Array.prototype.forEach.call(layerEl.querySelectorAll(".nms__hud"), function (h) {
        if (h.classList.contains("is-dragging")) return;
        var hy = parseFloat(h.dataset.hy || h.style.getPropertyValue("--hy"));
        if (!h.dataset.hy) h.dataset.hy = String(hy);
        var plate = h.querySelector(".nms__plate"), crest = h.querySelector(".nms__crest");
        var rise = plate && crest ? Math.max(0, ((parseFloat(getComputedStyle(crest).height) || 0) - plate.offsetHeight) / 2) : 0;
        var need = h.offsetHeight + rise + 2;                 // px the HUD needs above its anchor
        var y = Math.max(hy, need / H * 100);
        h.style.setProperty("--hy", y.toFixed(3));
      });
    }

    /* the bars are laid out in cqw, but their segment spacing depends on real pixels: refresh on resize */
    function refreshTicks() {
      if (!layerEl || !atlas) return;
      var W = width();
      if (Math.abs(W - lastW) < 8) return;
      lastW = W;
      clampHuds();
      Array.prototype.forEach.call(layerEl.querySelectorAll(".nms__hud[data-hp]"), function (h) {
        var hs = parseFloat(h.style.getPropertyValue("--hs")) || 1;
        var tk = ticks(+h.dataset.hp, Math.max(BAR_MIN, BAR_CQW * hs / 100 * W));
        var bar = h.querySelector(".nms__hp");
        if (bar) { bar.style.setProperty("--t1", tk.t1.toFixed(3) + "%"); bar.style.setProperty("--t2", tk.t2.toFixed(3) + "%"); }
      });
    }

    function makeFallbackToken(c) {
      var tok = document.createElement("span");
      tok.className = "nms__token";
      tok.dataset.cost = String(c.cost || 1);
      var im = document.createElement("img");
      im.src = iconsRoot + c.icon;
      im.alt = "";
      im.draggable = false;
      im.addEventListener("error", function () {
        var sp = document.createElement("span");
        sp.className = "nms__init";
        sp.textContent = initials(c.name);
        im.replaceWith(sp);
      });
      tok.appendChild(im);
      return tok;
    }

    /* Touch-safe readout: mouse hover & keyboard focus show; tap toggles without a focus race. */
    function wireReadout(btn, html, xPct, yPct, k) {
      var ptr = "";
      btn.addEventListener("pointerdown", function (e) { ptr = e.pointerType || "mouse"; });
      btn.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") showTip(btn, html, xPct, yPct, k); });
      btn.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hideTip(); });
      btn.addEventListener("focus", function () { if (!ptr) showTip(btn, html, xPct, yPct, k); });
      btn.addEventListener("blur", function () { ptr = ""; hideTip(); });
      btn.addEventListener("click", function () {
        var via = ptr;
        ptr = "";
        if (via === "mouse") showTip(btn, html, xPct, yPct, k);
        else if (tipOwner === btn) hideTip();
        else showTip(btn, html, xPct, yPct, k);
      });
    }

    /* Drag between hexes and bench tiles, tap-select then tap-target to swap, double-tap to cycle stars. */
    function wireEditableUnit(btn, wrap, hud, u, xPct, yPct, tipHtml) {
      var dragging = false, moved = false, startX = 0, startY = 0, pid = -1, drop = "";
      var k0 = key(u.loc, u.slot);
      var hudOffY = parseFloat(hud.style.getPropertyValue("--hy")) - yPct;
      btn.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse" && !dragging) showTip(btn, tipHtml, xPct, yPct, k0); });
      btn.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && !dragging) hideTip(); });
      btn.addEventListener("pointerdown", function (e) {
        if (e.button && e.button !== 0) return;
        e.preventDefault();
        dragging = true; moved = false; pid = e.pointerId; startX = e.clientX; startY = e.clientY; drop = k0;
        try { btn.setPointerCapture(pid); } catch (err) {}
      });
      btn.addEventListener("pointermove", function (e) {
        if (!dragging || e.pointerId !== pid) return;
        if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return;
        if (!moved) { moved = true; hideTip(); wrap.classList.add("is-dragging"); hud.classList.add("is-dragging"); }
        var rect = rootEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var nx = Math.max(3, Math.min(97, ((e.clientX - rect.left) / rect.width) * 100));
        var ny = Math.max(10, Math.min(98, ((e.clientY - rect.top) / rect.height) * 100));
        wrap.style.setProperty("--x", nx.toFixed(2));
        wrap.style.setProperty("--y", ny.toFixed(2));
        hud.style.setProperty("--x", nx.toFixed(2));
        hud.style.setProperty("--hy", Math.max(3, ny + hudOffY).toFixed(2));
        var t = targetFromClient(e.clientX, e.clientY);
        if (t !== drop) { setDrop(t, drop); drop = t; }
      });
      function finish(e, cancelled) {
        if (!dragging || e.pointerId !== pid) return;
        dragging = false;
        try { btn.releasePointerCapture(pid); } catch (err) {}
        setDrop("", drop);
        wrap.classList.remove("is-dragging");
        hud.classList.remove("is-dragging");
        if (moved && !cancelled) {
          if (drop && drop !== k0) { if (!moveOrSwap(k0, drop)) drawEntities(false); }
          else drawEntities(false);
          return;
        }
        if (cancelled) { drawEntities(false); return; }
        var now = Date.now();
        if (lastTapKey === k0 && now - lastTapAt < 340) { lastTapKey = ""; cycleStar(k0); return; }
        lastTapKey = k0;
        lastTapAt = now;
        selectKey(k0);                    // a tap on another unit selects it; it never swaps the two
      }
      btn.addEventListener("pointerup", function (e) { finish(e, false); });
      btn.addEventListener("pointercancel", function (e) { finish(e, true); });
      // Enter / Space (a click with no pointer behind it) selects the unit and reads it out
      btn.addEventListener("click", function (e) {
        if (e.detail !== 0) return;
        selectKey(k0);
        var again = layerEl && layerEl.querySelector('.nms__hit[data-key="' + k0 + '"]');
        if (again) { again.focus({ preventScroll: true }); showTip(again, tipHtml, xPct, yPct, k0); }
      });
      btn.addEventListener("blur", function () { if (tipOwner === btn) hideTip(); });
    }

    function onDocPointerDown(e) {
      if (!tipEl) return;
      var t = e.target;
      if (t && t.closest && t.closest(".nms__hit, .nms__summon, .nms__tip")) return;
      hideTip();
    }
    document.addEventListener("pointerdown", onDocPointerDown, { passive: true });

    var readyP = loadAtlas(atlasRoot).then(function (data) {
      if (destroyed) return;
      atlas = data;
      resolver = makeResolver(atlas, opts.catalog);
      curState = normalizeState(initialState, resolver, arenaKey === "full");
      buildShell();
      drawEntities(true);
      if (window.ResizeObserver) { ro = new ResizeObserver(refreshTicks); ro.observe(rootEl); }
      if (typeof opts.onReady === "function") opts.onReady(controller);
    }, function (err) {
      if (destroyed) return;
      if (typeof opts.onError === "function") opts.onError(err);
      else rootEl.innerHTML = '<div class="nms__loading">Arena unavailable</div>';
    });

    function own(k) { var p = parseKey(k); return p && p.loc !== "o" ? p : null; }
    var controller = {
      ready: readyP,
      update: function (nextState, animate) {
        initialState = nextState;
        if (!atlas || !resolver || destroyed) return;
        curState = normalizeState(nextState, resolver, arenaKey === "full");
        if (selectedKey && !findUnit(selectedKey)) selectedKey = "";
        drawEntities(!!animate);
      },
      select: function (k) {
        var p = k == null || k === -1 ? null : own(k);
        selectedKey = p ? key(p.loc, p.slot) : "";
        syncSelected();
        emitSelect(selectedKey);
      },
      setUnitStar: function (k, star) {
        var u = findUnit(k);
        if (!u) return;
        u.star = Math.max(1, Math.min(3, +star || 1));
        drawEntities(false); emitChange(); emitSelect(key(u.loc, u.slot));
      },
      setUnitItems: function (k, itemRefs) {
        var u = findUnit(k);
        if (!u || !resolver) return;
        u.items = (itemRefs || []).map(resolver.item).filter(Boolean).slice(0, 3);
        drawEntities(false); emitChange(); emitSelect(key(u.loc, u.slot));
      },
      setUnitChampion: function (k, champRef, star) {
        var p = own(k);
        if (!curState || !resolver || !p) return;
        var c = resolver.champ({ champion_id: champRef });
        if (!c) return;
        var u = findUnit(k);
        if (u) u.champ = c;
        else {
          if (p.loc === "b" && findSummon(p.slot)) return;
          curState.units.push({ champ: c, loc: p.loc, slot: p.slot, star: star || (p.loc === "n" ? 1 : 2), items: [] });
        }
        selectedKey = key(p.loc, p.slot);
        drawEntities(false); emitChange(); emitSelect(selectedKey);
      },
      removeUnit: function (k) {
        var u = findUnit(k);
        if (!curState || !u) return;
        curState.units = curState.units.filter(function (x) { return x !== u; });
        if (selectedKey === key(u.loc, u.slot)) selectedKey = "";
        drawEntities(false); emitChange(); emitSelect("");
      },
      /* move or swap a unit between hexes and bench tiles ("b3", "n0"); false when it can't */
      move: function (fromKey, toKey) { return !!(atlas && curState) && moveOrSwap(String(fromKey), String(toKey)); },
      isReady: function () { return !!(atlas && curState) && !destroyed; },
      getState: exportState,
      getAtlas: function () { return atlas; },
      hideTip: hideTip,
      destroy: function () {
        destroyed = true;
        hideTip();
        if (ro) ro.disconnect();
        document.removeEventListener("pointerdown", onDocPointerDown);
      },
    };
    return controller;
  }


  /* ================= the in-game HUD around the arena (Daily 5 and the Sandbox) =================
     Pure HTML builders plus one tooltip wire-up. Every number sits where the game client puts it: the
     stage pill top centre, augments + item rack + trait column down the left, the lobby scoreboard down the
     right, the board cap on the floor beside the bench, and the control bar (level, XP, odds, gold, streak,
     Buy XP / Reroll, five shop cards) along the bottom. Sizes come from CSS container units (.tft). */
  var COST_COL = { 1: "#a7b0bf", 2: "#1fbf7f", 3: "#2c8ae8", 4: "#c552e4", 5: "#f6b73c", 7: "#ffd6ec" };
  var AUG_TIER = { 1: "silver", 2: "gold", 3: "prism" };
  function xpCost(lvl, xp) {
    if (!(lvl < 10) || !xp) return null;
    var need = Math.max(0, xp[1] - xp[0]);
    return { need: need, gold: Math.ceil(need / 4) * 4 };          // Buy XP is 4 gold for 4 XP
  }
  function coin(cls) {
    return '<svg class="tcoin' + (cls ? " " + cls : "") + '" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.6" fill="#f4c34a" stroke="#7a5310" stroke-width="1.2"/><circle cx="8" cy="8" r="3.9" fill="none" stroke="#a8761c" stroke-width="1.1"/><path d="M5.6 5.4a3.6 3.6 0 0 1 3.4-1" stroke="#fff3c2" stroke-width="1.1" fill="none" stroke-linecap="round"/></svg>';
  }
  function glyph(kind) {
    if (kind === "pve") return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3.5 5.6 6M13 3.5 10.4 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M3.8 7.4C3.8 4.9 5.7 4 8 4s4.2.9 4.2 3.4c0 2.2-1.3 3-1.3 4.6H5.1c0-1.6-1.3-2.4-1.3-4.6Z" fill="currentColor"/></svg>';
    if (kind === "carousel") return '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="8" cy="8" r="1.7" fill="currentColor"/></svg>';
    if (kind === "flame") return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8.3 1.5c.4 2.3 3.9 3.6 3.9 7.4A4.2 4.2 0 0 1 8 13.1a4.2 4.2 0 0 1-4.2-4.2c0-1.9 1.1-3 1.8-3.7.1 1.3.7 2 1.4 2.3-.4-2.2.2-4.4 1.3-6Z" fill="currentColor"/><path d="M8 13.1a2 2 0 0 1-2-2c0-1.3 1.3-2 1.6-3.2.9.9 2.4 1.7 2.4 3.2a2 2 0 0 1-2 2Z" fill="#fff6d6" opacity=".85"/></svg>';
    if (kind === "xp") return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 9.5 8 4.5l5 5M3 13l5-5 5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    if (kind === "roll") return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12.6 6.2A5 5 0 1 0 13 9.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M13.4 2.6v4h-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    if (kind === "back") return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 8H3.5M7.5 4 3.5 8l4 4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2.5 9 9M13.5 2.5 7 9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M4 12l2.2-2.2M12 12 9.8 9.8M3 11l2 2M13 11l-2 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  }
  /* rounds of a stage: stage 1 is four PvE rounds; later stages are PvP with a carousel on 4 and PvE on 7 */
  function roundKinds(st) {
    if (st <= 1) return ["carousel", "pve", "pve", "pve"];
    return ["pvp", "pvp", "pvp", "carousel", "pvp", "pvp", "pve"];
  }
  /* vs: the opponent's name when this board is mid-fight (shown in place of the phase) */
  function stagePill(stage, phase, vs) {
    var m = /^(\d+)-(\d+)$/.exec(String(stage || "")), st = m ? +m[1] : 0, rd = m ? +m[2] : 0;
    var marks = m ? roundKinds(st).map(function (k, i) {
      var n = i + 1;
      return '<i class="tpill__r is-' + k + (n < rd ? " is-past" : n === rd ? " is-now" : "") + '">' + glyph(k) + "</i>";
    }).join("") : "";
    return '<div class="tpill tft__stage" role="group" aria-label="Stage ' + esc(stage) + (vs ? ", fighting " + esc(vs) : phase ? ", " + esc(phase) : "") + '">' +
      '<b class="tpill__st">' + esc(stage) + '</b><span class="tpill__rs" aria-hidden="true">' + marks + "</span>" +
      (vs ? '<span class="tpill__ph is-vs" aria-hidden="true">' + glyph("pvp") + "<b>" + esc(vs) + "</b></span>"
        : phase ? '<span class="tpill__ph">' + esc(phase) + "</span>" : "") + "</div>";
  }
  function traitStyle(t) {
    if (!t.tier) return "off";
    if (t.of === 1) return "unique";
    if (t.tier === t.of) return t.of >= 4 ? "prism" : "gold";
    if (t.of >= 4 && t.tier === t.of - 1) return "gold";
    return t.tier === 1 ? "bronze" : "silver";
  }
  function abbr(name) {
    var w = String(name || "?").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    return w.length > 1 ? (w[0][0] + w[1][0]).toUpperCase() : (w[0] || "?").slice(0, 2).replace(/^./, function (c) { return c.toUpperCase(); });
  }
  function hexBadge(text, style) {
    return '<svg class="thex" data-style="' + style + '" viewBox="0 0 24 26" aria-hidden="true" focusable="false"><polygon class="thex__o" points="12,1 23,7 23,19 12,25 1,19 1,7"/><polygon class="thex__i" points="12,4.2 20.2,8.8 20.2,17.2 12,21.8 3.8,17.2 3.8,8.8"/><text x="12" y="16.6" text-anchor="middle">' + esc(text) + "</text></svg>";
  }
  function traitRows(list) {
    if (!list || !list.length) return '<li class="ttr is-none"><span>No traits yet</span></li>';
    return list.map(function (t) {
      var style = traitStyle(t);
      var bp = t.of === 1 ? '<span class="ttr__bp"><b>' + t.n + "</b> / " + t.bp[0] + "</span>"
        : '<span class="ttr__bp">' + t.bp.map(function (n, j) { return j + 1 === t.tier ? "<b>" + n + "</b>" : String(n); }).join(" › ") + "</span>";
      var tip = t.name + " · " + t.n + (t.tier ? " active (" + t.bp[t.tier - 1] + ")" : "") + (t.next != null ? " · next at " + t.next : t.tier ? " · maxed" : "") +
        " · breakpoints " + t.bp.join(" / ");
      return '<li><button type="button" class="ttr" data-style="' + style + '" data-tip="' + esc(tip) + '" aria-label="' + esc(tip) + '">' +
        hexBadge(abbr(t.name), style) + '<span class="ttr__n">' + t.n + '</span><span class="ttr__txt"><span class="ttr__name">' + esc(t.name) + "</span>" + bp + "</span></button></li>";
    }).join("");
  }
  function augIcons(augs) {
    return (augs || []).map(function (a) {
      var tier = AUG_TIER[a.tier] || "silver";
      return '<button type="button" class="taug" data-tier="' + tier + '" data-tip="' + esc(a.name + " · " + tier.replace("prism", "prismatic") + " augment") + '" aria-label="' + esc(a.name + ", " + tier + " augment") + '">' +
        '<svg viewBox="0 0 24 26" aria-hidden="true"><polygon class="taug__o" points="12,1 23,7 23,19 12,25 1,19 1,7"/><polygon class="taug__i" points="12,4.5 20,9 20,17 12,21.5 4,17 4,9"/><text x="12" y="16.4" text-anchor="middle">' + esc(abbr(a.name)) + "</text></svg></button>";
    }).join("");
  }
  function itemRack(items, iconsRoot, slots) {
    var out = "", n = slots || 10;
    for (var i = 0; i < n; i++) {
      var it = items && items[i];
      out += it ? '<li><button type="button" class="trk is-full" data-tip="' + esc(it.name) + '" aria-label="' + esc(it.name) + '"><img src="' + esc(iconsRoot + it.icon) + '" alt="" decoding="async" draggable="false"></button></li>'
        : '<li><span class="trk" aria-hidden="true"></span></li>';
    }
    return out;
  }
  /* left column: augments, the 10-slot item rack, then the trait column */
  function leftRail(o) {
    var iconsRoot = (o.iconsRoot || "").replace(/\/?$/, "/");
    return '<div class="tleft">' +
      (o.augs && o.augs.length ? '<div class="tleft__augs" role="list" aria-label="Augments">' + augIcons(o.augs) + "</div>" : "") +
      '<div class="tleft__cols">' +
      (o.noRack ? "" : '<ol class="tleft__rack" aria-label="Item rack, ' + ((o.items || []).length) + ' of 10">' + itemRack(o.items, iconsRoot) + "</ol>") +
      '<ul class="tleft__traits" aria-label="Traits">' + traitRows(o.traits) + "</ul></div></div>";
  }
  /* right column: the 8-player scoreboard in standings order; each row scouts that player */
  function lobbyRail(players, o) {
    o = o || {};
    var iconsRoot = (o.iconsRoot || "").replace(/\/?$/, "/");
    return '<ol class="tlobby" aria-label="Lobby. Choose a player to scout their board">' + players.map(function (p, i) {
      var hp = p.out ? "0" : p.hp == null ? "–" : String(p.hp);
      var label = (p.you ? "Your board" : "Scout " + p.name) + ", place " + (i + 1) + (p.out ? ", eliminated" : p.hp != null ? ", " + p.hp + " HP" : "") + ", level " + p.lvl +
        (p.fight ? ", the opponent in this fight" : "") + (p.shared ? ", holds " + p.shared + " of your champions" : "");
      var av = p.icon ? '<img src="' + esc(iconsRoot + p.icon) + '" alt="" decoding="async" draggable="false">' : '<span class="tlp__ini">' + esc(abbr(p.name)) + "</span>";
      return '<li><button type="button" class="tlp' + (p.you ? " is-you" : "") + (p.on ? " is-on" : "") + (p.out ? " is-out" : "") + (p.fight ? " is-fight" : "") +
        (p.hp != null && p.hp <= 30 && !p.out ? " is-low" : "") + '" data-scout="' + i + '" aria-pressed="' + (p.on ? "true" : "false") + '" aria-label="' + esc(label) + '"' +
        (p.out || o.inert ? " disabled" : "") + ">" +
        '<span class="tlp__name" aria-hidden="true">' + esc(p.name) + "</span>" +
        '<span class="tlp__hp" aria-hidden="true">' + esc(hp) + "</span>" +
        '<span class="tlp__av" aria-hidden="true">' + av + '<span class="tlp__lv">' + p.lvl + "</span>" +
        (p.fight ? '<span class="tlp__vs">' + glyph("pvp") + "</span>" : "") +
        (p.shared ? '<span class="tlp__sh">' + p.shared + "</span>" : "") + "</span></button></li>";
    }).join("") + "</ol>";
  }
  function shopCard(c, o, i) {
    if (!c) return '<li class="tsc is-empty"' + (o.interactive ? ' data-slot="' + i + '"' : "") + '><span class="sr">Bought</span></li>';
    var iconsRoot = (o.iconsRoot || "").replace(/\/?$/, "/");
    var owned = (o.owned && o.owned[c.id]) || 0;
    var traits = (c.traits || []).slice(0, 3).map(function (t) { return '<span class="tsc__t">' + esc(o.traitName ? o.traitName(t) : t) + "</span>"; }).join("");
    var ups = owned % 3 === 2;                                   // one more copy combines a star level
    var label = c.name + ", " + c.cost + " gold" + (owned ? ", you own " + owned + (owned === 1 ? " copy" : " copies") + (ups ? ", buying it upgrades a star" : "") : "");
    var inner = '<span class="tsc__art"><img src="' + esc(iconsRoot + c.icon) + '" alt="" decoding="async" draggable="false"></span>' +
      '<span class="tsc__ts" aria-hidden="true">' + traits + "</span>" +
      (owned ? '<span class="tsc__own' + (ups ? " is-up" : "") + '" aria-hidden="true">' + (ups ? glyph("xp") : "") + "×" + owned + "</span>" : "") +
      '<span class="tsc__foot" aria-hidden="true"><b>' + esc(c.name) + '</b><span class="tsc__g">' + coin() + c.cost + "</span></span>";
    if (o.interactive) {
      var cant = o.gold != null && o.gold < c.cost;
      return '<li><button type="button" class="tsc' + (owned ? " is-owned" : "") + (cant ? " is-poor" : "") + '" data-cost="' + c.cost + '" data-buy-card="' + i + '" style="--cc:' + (COST_COL[c.cost] || COST_COL[1]) + '" aria-label="Buy ' + esc(label) + '"' + (cant ? " disabled" : "") + ">" + inner + "</button></li>";
    }
    return '<li class="tsc' + (owned ? " is-owned" : "") + '" data-cost="' + c.cost + '" style="--cc:' + (COST_COL[c.cost] || COST_COL[1]) + '" tabindex="0" data-tip="' + esc(label + (c.traits && c.traits.length && o.traitName ? " · " + c.traits.map(o.traitName).join(", ") : "")) + '" aria-label="' + esc(label) + '">' + inner + "</li>";
  }
  /* the bottom control bar */
  function controlBar(o) {
    var iconsRoot = (o.iconsRoot || "").replace(/\/?$/, "/");
    var lvl = o.lvl, max = lvl >= 10, xp = max ? null : o.xp, lc = xpCost(lvl, xp);
    var pct = max ? 100 : xp ? Math.round(xp[0] / xp[1] * 100) : 0;
    var xpTxt = max ? "Max" : xp ? xp[0] + "/" + xp[1] : "?/" + (o.xpMax || "?");
    // null is an unknown streak (a VOD board): shown as a dash, never as a 0 streak
    var st = o.streak, sk = st == null ? "unknown" : st === 0 ? "none" : st > 0 ? "win" : "loss";
    var gold = o.gold == null ? "?" : String(o.gold);
    var step = o.stepper ? function (d, dis) { return '<button type="button" class="tftb__step" data-lv="' + d + '" aria-label="Level ' + (d > 0 ? "up" : "down") + '"' + (dis ? " disabled" : "") + ">" + (d > 0 ? "+" : "−") + "</button>"; } : null;
    var lvlHtml = '<div class="tftb__lvl">' +
      '<span class="tftb__lvt">' + (step ? step(-1, lvl <= 1) : "") + "Lvl. <b>" + lvl + "</b>" + (step ? step(1, lvl >= 10) : "") + "</span>" +
      '<span class="tftb__xpn" aria-label="' + esc(max ? "Max level" : xp ? xp[0] + " of " + xp[1] + " XP" : "XP unknown") + '">' + esc(xpTxt) + "</span>" +
      '<span class="tftb__xp' + (xp || max ? "" : " is-none") + '" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' +
      '<span class="tftb__next">' + (lc ? lc.need + " XP · " + coin() + lc.gold + " to Lv " + (lvl + 1) : max ? "Level 10" : "XP unknown") + "</span></div>";
    var odds = '<ol class="tftb__odds" aria-label="Shop odds at level ' + lvl + '">' + (o.odds || []).map(function (p, i) {
      return '<li class="' + (p ? "" : "is-zero") + '" style="--cc:' + COST_COL[i + 1] + '"><i aria-hidden="true"></i><span class="sr">' + (i + 1) + "-cost </span>" + p + "%</li>";
    }).join("") + "</ol>";
    var goldHtml = '<div class="tftb__gold" aria-label="' + esc(o.gold == null ? "Gold unknown" : o.gold + " gold") + '">' + coin("is-big") + "<b" + (o.goldAttr || "") + ">" + gold + "</b></div>";
    var streakHtml = '<div class="tftb__streak" data-s="' + sk + '" aria-label="' + (sk === "unknown" ? "Streak unknown" : sk === "none" ? "No streak" : Math.abs(st) + (sk === "win" ? " win" : " loss") + " streak") + '">' +
      glyph("flame") + "<b>" + (sk === "unknown" ? "—" : sk === "none" ? "0" : Math.abs(st)) + "</b></div>";
    var btnTag = o.interactive ? "button" : "span";
    var btn = function (kind, label, cost, attr, dis) {
      return "<" + btnTag + (o.interactive ? ' type="button"' : "") + ' class="tftb__btn is-' + kind + '"' + (attr || "") + (o.interactive && dis ? " disabled" : "") +
        (o.interactive ? "" : ' aria-hidden="true"') + '><span class="tftb__bl">' + label + '<span class="tftb__bc">' + coin() + cost + "</span></span>" + glyph(kind) + "</" + btnTag + ">";
    };
    var poor = function (g) { return o.gold != null && o.gold < g; };
    var btns = '<div class="tftb__btns">' + btn("xp", "Buy XP", 4, " data-buy-xp", max || poor(4)) + btn("roll", "Reroll", 2, " data-reroll", poor(2)) + "</div>";
    var right;
    if (o.contested) {
      right = '<div class="tftb__shop is-scout"><span class="tftb__cap">' + (o.contested.length ? "Contesting your champions" : "Holds none of your champions") + "</span>" +
        '<ul class="tftb__cont">' + o.contested.map(function (c) { return '<li style="--cc:' + (COST_COL[c.cost] || COST_COL[1]) + '" data-tip="' + esc(c.name + " · you hold this one too") + '" tabindex="0" aria-label="' + esc(c.name) + '"><img src="' + esc(iconsRoot + c.icon) + '" alt="" decoding="async"><span>' + esc(c.name) + "</span></li>"; }).join("") + "</ul></div>";
    } else if (o.shop) {
      right = '<ul class="tftb__shop" aria-label="Shop">' + o.shop.map(function (c, i) { return shopCard(c, o, i); }).join("") + "</ul>";
    } else {
      var blank = "";
      for (var b = 0; b < 5; b++) blank += '<li class="tsc is-empty"></li>';
      right = '<ul class="tftb__shop is-unknown" aria-label="Shop not recorded">' + blank + "</ul>";
    }
    var kit = (o.augs && o.augs.length) || (o.items && o.items.length)
      ? '<div class="tftb__kit">' + (o.augs && o.augs.length ? '<span class="tftb__augs">' + augIcons(o.augs) + "</span>" : "") +
        (o.items && o.items.length ? '<ol class="tftb__rack" aria-label="Item rack">' + itemRack(o.items, iconsRoot, o.items.length) + "</ol>" : "") + "</div>"
      : "";
    return '<div class="tftb' + (o.contested ? " is-scout" : "") + '">' +
      '<div class="tftb__top">' + lvlHtml + odds + '<div class="tftb__purse">' + goldHtml + streakHtml + "</div></div>" + kit +
      '<div class="tftb__main">' + btns + right + "</div></div>";
  }
  /* a hover / focus / tap readout for every [data-tip] inside host */
  function wireTips(host) {
    var tip = null, owner = null, touch = false;
    function hide() { if (tip) tip.remove(); tip = null; owner = null; }
    function show(el) {
      if (owner === el) return;
      hide();
      var text = el.getAttribute("data-tip");
      if (!text) return;
      tip = document.createElement("div");
      tip.className = "tftip";
      tip.setAttribute("role", "tooltip");
      var parts = text.split(" · ");
      tip.innerHTML = "<b>" + esc(parts[0]) + "</b>" + (parts.length > 1 ? "<span>" + esc(parts.slice(1).join(" · ")) + "</span>" : "");
      host.appendChild(tip);
      owner = el;
      var hr = host.getBoundingClientRect(), r = el.getBoundingClientRect(), tw = tip.offsetWidth, th = tip.offsetHeight;
      var vw = document.documentElement.clientWidth || window.innerWidth || hr.right;
      // inside the host (it clips) and inside the viewport (the host can be wider than the screen)
      var lo = Math.max(0, -hr.left) + 4, hi = Math.min(hr.width, vw - hr.left) - tw - 4;
      var x = r.left - hr.left + r.width / 2 - tw / 2, y = r.top - hr.top - th - 8;
      if (y < 4) y = r.bottom - hr.top + 8;
      if (y + th > hr.height - 4) y = Math.max(4, hr.height - th - 4);
      tip.style.left = Math.max(lo, Math.min(hi, x)) + "px";
      tip.style.top = Math.max(4, y) + "px";
    }
    function target(e) { var el = e.target && e.target.closest ? e.target.closest("[data-tip]") : null; return el && host.contains(el) ? el : null; }
    host.addEventListener("pointerdown", function (e) { touch = e.pointerType !== "mouse"; }, { passive: true });
    host.addEventListener("mouseover", function (e) { var el = target(e); if (el && !touch) show(el); });
    host.addEventListener("mouseout", function (e) { var el = target(e); if (el && el === owner && !(e.relatedTarget && el.contains(e.relatedTarget))) hide(); });
    host.addEventListener("focusin", function (e) { var el = target(e); if (el && !touch) show(el); });
    host.addEventListener("focusout", function (e) { if (target(e) === owner) hide(); });
    host.addEventListener("click", function (e) {
      var el = target(e);
      if (!el) { hide(); return; }
      if (touch && owner === el) hide(); else if (touch) show(el);
      touch = false;
    });
    function outside(e) {
      if (!host.isConnected) { document.removeEventListener("pointerdown", outside); return; }
      if (tip && !host.contains(e.target)) hide();
    }
    document.addEventListener("pointerdown", outside, { passive: true });
    return { hide: hide };
  }
  /* The trait column scrolls when a late board has more traits than fit (Lv 10 boards can list a dozen):
     no row is ever cut off, focus scrolls a row into view, and a fade marks that more rows are below. */
  function fitRails(host) {
    if (!host || !host.querySelectorAll) return;
    Array.prototype.forEach.call(host.querySelectorAll(".tleft__traits"), function (ul) {
      var sync = function () {
        var more = ul.scrollHeight - ul.clientHeight > 1;
        ul.classList.toggle("is-scroll", more);
        ul.classList.toggle("is-more", more && ul.scrollTop + ul.clientHeight < ul.scrollHeight - 2);
      };
      if (!ul.hasAttribute("data-fit")) {
        ul.setAttribute("data-fit", "");
        ul.addEventListener("scroll", sync, { passive: true });
        if (window.ResizeObserver) new ResizeObserver(sync).observe(ul);
      }
      sync();
    });
  }
  var ui = { COST_COL: COST_COL, fitRails: fitRails, xpCost: xpCost, coin: coin, glyph: glyph, stagePill: stagePill, traitStyle: traitStyle, traitRows: traitRows,
    augIcons: augIcons, itemRack: itemRack, leftRail: leftRail, lobbyRail: lobbyRail, shopCard: shopCard, controlBar: controlBar, wireTips: wireTips, abbr: abbr };

  root.NMStitch = { loadAtlas: loadAtlas, render: render, computeHp: computeHp, crest: crest, ticks: ticks, ui: ui };
})(typeof window !== "undefined" ? window : globalThis);
