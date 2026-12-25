/* NashMax ProGuess ("What did the Pro do?"): five real Challenger/Pro Set 19 spots a day.
   Make your call blind, then reveal the pro, their actual decision, final placement, and the exact
   Twitch VOD timestamp.

   Runs:   today's ProGuess (seed "d<n>", #001 on the epoch), a practice run (seed "p…", free and
           unlimited, five real pro spots that avoid today's daily), or a friend's seed from ?seed=…
           (&vs=… carries their match grid, &p=… the pack digest).
   Data:   NM_DAILY (daily-spots.js). With NASHMAX_CONFIG.dailyUrl set, today's five spots load from
           that version-2 JSON ({ version: 2, date: "YYYY-MM-DD", spots: [...] }, supporting {date}
           and {n} placeholders); any unreachable or invalid pack falls back cleanly to the built-in
           real Challenger pool in daily-spots.js.
   State:  "nm.proguess.v1", serialized across tabs via Web Locks + IndexedDB + localStorage mirror. */
(function () {
  "use strict";
  var D = window.NM_DAILY, NM = window.NM, UI = window.NMStitch && window.NMStitch.ui;
  if (!D || !NM || !UI) return;
  var CFG = NM.CFG || {};
  var REDUCED = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var ICONS = NM.ROOT + "solvers/";
  var KEY = "nm.proguess.v1", LOCK = "nm.proguess.store", MODE_KEY = "nm.daily.boardMode";
  var SAMPLE = D.SAMPLE_PK;

  var stage = document.querySelector("[data-stage]");
  var titleEl = document.querySelector("[data-title]");
  var pipsEl = document.querySelector("[data-pips]");
  var liveEl = document.querySelector("[data-live]");
  if (!stage) return;

  var esc = NM.escapeHtml;
  var store = null;
  store = load();
  var run = null, view = { mode: "idle" }, dune = null, tick = 0, timers = [], focusOk = false, hideTip = null, stitchCtl = null, epoch = 0;
  var boardMode = (function () {
    var saved = NM.get("local", MODE_KEY);
    if (saved === "arcade" || saved === "stitch") return saved;
    return window.NMStitch ? "stitch" : "arcade";
  })();
  if (window.NMStitch) window.NMStitch.loadAtlas().catch(function () {});
  var shownDay = today();

  /* ---- state ---- */
  function today() { return D.dayNumber(); }
  function load() { var raw = NM.get("local", KEY); return raw == null && store ? store : D.parseStore(raw); }
  function persist(s) { NM.put("local", KEY, JSON.stringify(s)); }
  function own(map, k) { return map && Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; }

  function mutate(fn) {
    var go = function () {
      return idb().then(function (db) { return db ? viaIdb(db, fn).catch(function () { return viaLocal(fn); }) : viaLocal(fn); });
    };
    var p = null;
    try { if (navigator.locks && navigator.locks.request) p = navigator.locks.request(LOCK, go); } catch (e) { p = null; }
    return (p || go()).then(function (r) { store = r.store; return r.out; });
  }
  function readStore() { return mutate(function () {}).then(function () { return store; }); }
  function apply(s, fn) {
    var before = JSON.stringify(s), out = fn(s), changed = JSON.stringify(s) !== before;
    if (changed) s.rev = (s.rev || 0) + 1;
    return { out: out, store: s, changed: changed };
  }
  function viaLocal(fn) {
    var r = apply(load(), fn);
    if (r.changed) persist(r.store);
    return r;
  }
  function viaIdb(db, fn) {
    return new Promise(function (ok, fail) {
      var tx = db.transaction("kv", "readwrite"), os = tx.objectStore("kv"), r = null;
      var got = os.get(KEY);
      got.onsuccess = function () {
        var mine = typeof got.result === "string" ? D.parseStore(got.result) : null, mirror = load();
        var s = !mine || mirror.rev > mine.rev ? mirror : mine;
        try { r = apply(s, fn); } catch (e) { try { tx.abort(); } catch (e2) {} fail(e); return; }
        if (r.changed) os.put(JSON.stringify(r.store), KEY);
      };
      tx.oncomplete = function () { if (r && r.changed) persist(r.store); if (r) ok(r); else fail(new Error("no read")); };
      tx.onabort = tx.onerror = function () { fail(tx.error || new Error("IndexedDB")); };
    });
  }
  var dbP = null;
  function idb() {
    if (!dbP) dbP = new Promise(function (ok) {
      var settled = false, done = function (db) { if (!settled) { settled = true; ok(db); } else if (db) db.close(); };
      setTimeout(function () { done(null); }, 3000);
      try {
        if (!window.indexedDB) { done(null); return; }
        var rq = indexedDB.open("nashmax-proguess", 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore("kv"); };
        rq.onsuccess = function () { var db = rq.result; db.onversionchange = function () { db.close(); dbP = null; }; done(db); };
        rq.onerror = rq.onblocked = function () { done(null); };
      } catch (e) { done(null); }
    });
    return dbP;
  }

  function later(fn, ms) { var t = setTimeout(fn, ms); timers.push(t); return t; }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; clearInterval(tick); tick = 0; }
  function pad3(n) { return ("00" + n).slice(-3); }
  function say(text) { if (liveEl) { liveEl.textContent = ""; setTimeout(function () { liveEl.textContent = text; }, 30); } }

  function dot(text) {
    return String(text).split(" ").map(function (w) { return /[.\-]/.test(w) ? '<span class="nw">' + NM.dotNum(w) + "</span>" : esc(w); }).join(" ");
  }
  function initials(name) {
    var w = String(name).replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2)).toUpperCase();
  }
  function use(id) { return '<svg class="ico" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  function todayHref() { return location.pathname; }
  function placeTone(n) { return n === 1 ? "first" : n <= 4 ? "top4" : "bot4"; }
  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    if (!m) return iso || "";
    var mo = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+m[2] - 1] || m[2];
    return mo + " " + (+m[3]) + ", " + m[1];
  }

  /* ================================ runs ================================ */

  function boot() {
    var q = new URLSearchParams(location.search);
    var seed = D.parseSeed(q.get("seed"));
    var vs = seed ? D.parseVs(q.get("vs")) : null;
    start(seed || "d" + today(), vs, vs ? D.parsePk(q.get("p")) || SAMPLE : null, !!seed);
  }

  function start(seed, vs, vsPk, pinned, notice) {
    clearTimers();
    var token = ++epoch, now = today();
    shownDay = now;
    store = load();
    var r = D.runFor(seed), saved = own(store.runs, seed);
    var mode = r.mode === "daily" ? (r.n === now ? "daily" : "past") : saved && saved.mode === "practice" ? "practice" : "seed";
    run = { seed: seed, mode: mode, n: r.n, ids: r.ids, vs: vs || null, vsPk: vsPk || null, pinned: !!pinned, notice: notice || "",
      source: "pool", pk: SAMPLE, pack: null, packDate: D.POOL_DATE || "", spots: Object.create(null), raw: Object.create(null), picks: [], at: null, end: false, start: 0, ready: false };
    var title = mode === "daily" || mode === "past" ? "ProGuess #" + pad3(r.n) : mode === "practice" ? "Practice" : "Challenge";
    titleEl.textContent = title;
    document.title = title + " · NashMax";
    readStore().catch(function () { return load(); }).then(function () {
      if (token !== epoch) return null;
      var underway = own(store.runs, seed);
      return underway && underway.picks.length ? (underway.raw ? { spots: underway.raw, date: "" } : null) : loadPack(run);
    }).then(function (loaded) {
      if (token !== epoch) return;
      var pack = loaded && loaded.spots ? loaded.spots : null;
      if (pack) { run.source = "live"; run.pack = pack; run.packDate = loaded.date || ""; run.pk = D.packDigest(pack); run.ids = pack.map(function (s) { return s.id; }); }
      (pack || D.POOL).forEach(function (s) { if (run.ids.indexOf(s.id) >= 0 && !D.validateSpot(s).length) { run.raw[s.id] = s; run.spots[s.id] = D.derive(s); } });
      if (!run.ids.every(function (id) { return run.spots[id]; })) {
        stage.innerHTML = '<p class="stage__msg">These five spots could not be loaded. <a class="lnk" href="' + esc(todayHref()) + '" data-today>Play today’s ProGuess</a></p>';
        return;
      }
      var rec = own(store.runs, seed);
      if (matches(rec)) adopt(rec);
      run.ready = true;
      if (!dune) startDunes();
      resume();
      if (run.notice) say(run.notice);
      else if (mismatch()) say(mismatchText());
    });
  }

  function within(p, ms) { return Promise.race([p, new Promise(function (ok) { setTimeout(function () { ok(null); }, ms); })]); }

  /* Live daily pack loader: supports {date} (YYYY-MM-DD), {n} (daily #), or direct latest.json. */
  function loadPack(r) {
    if (!CFG.dailyUrl || !(r.mode === "daily" || r.mode === "past") || !window.fetch) return Promise.resolve(null);
    var rawUrl = String(CFG.dailyUrl).replace("{n}", String(r.n)).replace("{date}", D.dayIso(r.n));
    var url;
    try { url = new URL(rawUrl, NM.ROOT).href; } catch (e) { return Promise.resolve(null); }
    var ctl = window.AbortController ? new AbortController() : null;
    if (ctl) setTimeout(function () { ctl.abort(); }, 4500);
    return within(
      fetch(url, ctl ? { signal: ctl.signal } : {})
        .then(function (res) { return res.ok ? res.json() : null; })
        .catch(function () { return null; }),
      5000
    ).then(function (j) {
      if (!j) return null;
      var errs = D.validatePack(j);
      if (errs.length) { console.warn("ProGuess: live pack rejected", errs); return null; }
      return { spots: j.spots, date: j.date || "" };
    });
  }

  /* ---- saved run ---- */
  function matches(rec, r) { r = r || run; return !!rec && rec.pk === r.pk && rec.ids.join() === r.ids.join(); }
  function sizes(r) { r = r || run; return r.ids.map(function (id) { return r.spots[id].choices.length; }); }
  function adopt(rec) {
    run.picks = D.pickPrefix(rec.picks, sizes());
    run.at = rec.at != null && rec.at <= run.picks.length ? rec.at : null;
    run.end = rec.end && run.picks.length >= 5;
    run.start = rec.start || 0;
  }
  function answer(r, i, ci) {
    var day = today();
    return mutate(function (s) {
      var rec = own(s.runs, r.seed);
      if (rec && !matches(rec, r)) {
        if (D.pickPrefix(rec.picks).length) return { status: "stale" };
        rec = null;
      }
      if (!rec) {
        rec = { ids: r.ids.slice(), picks: [], mode: r.mode === "past" ? "daily" : r.mode, n: r.n, pk: r.pk, at: null, end: false, credit: 0, start: 0 };
        if (r.pack) rec.raw = r.pack;
        s.runs[r.seed] = rec;
      }
      var have = D.pickPrefix(rec.picks, sizes(r)), base;
      if (have.length > i) return { status: "taken", picks: have, start: rec.start };
      if (have.length === i) base = have;
      else if (r.picks.length >= i && have.join() === r.picks.slice(0, have.length).join()) base = r.picks.slice(0, i);
      else return { status: "taken", picks: have, start: rec.start };
      if (!rec.start) rec.start = i === 0 ? day : r.start;
      rec.picks = base.concat([ci]);
      rec.at = i;
      rec.t = Date.now();
      if (rec.picks.length >= 5) creditDaily(s, rec);
      return { status: "ok", picks: rec.picks.slice(), start: rec.start };
    }).then(function (res) {
      if (res.picks) { r.picks = res.picks; r.start = res.start || 0; if (res.status === "ok") r.at = i; }
      return res.status;
    });
  }
  function creditDaily(s, rec) {
    if (!D.streakEligible(rec) || D.pickPrefix(rec.picks).length < 5) return;
    rec.credit = rec.n;
    s.streak = D.bumpStreak(s.streak, rec.n);
  }
  function reconcile() {
    var r = run;
    if (r.picks.length < 5 || !(r.mode === "daily" || r.mode === "past")) return Promise.resolve();
    return mutate(function (s) { var rec = own(s.runs, r.seed); if (matches(rec, r)) creditDaily(s, rec); }).catch(function () {});
  }
  function streakShown() { var rec = own(store.runs, run.seed); return matches(rec) && D.streakEligible(rec) ? store.streak.count : null; }
  function place(patch) {
    if (!run || !run.ready) return;
    var r = run;
    if (patch.at != null) r.at = patch.at;
    if (patch.end != null) r.end = patch.end;
    mutate(function (s) {
      var rec = own(s.runs, r.seed);
      if (!matches(rec, r)) return;
      if (patch.at != null) rec.at = patch.at;
      if (patch.end != null) rec.end = patch.end;
    }).catch(function () {});
  }
  function resume() {
    if (run.picks.length >= 5 && run.end) { renderEnd(false); return; }
    renderSpot(Math.min(run.at != null ? run.at : run.picks.length, 4));
  }
  function expired() {
    if (!run || !run.ready || run.mode !== "daily" || run.pinned || run.picks.length || run.n >= today()) return false;
    var rec = own(store.runs, run.seed);
    return !(rec && rec.picks.length);
  }
  function rollover() {
    var d = today();
    start("d" + d, null, null, false, "A new day began: today’s ProGuess #" + pad3(d) + " is live.");
  }
  function mismatch() { return !!run.vs && run.vsPk !== run.pk; }
  function mismatchText() {
    return "Your friend played a different daily pack than the one loaded here. Their score is shown, but the five spots differ.";
  }

  function verdictAt(i) { return D.verdict(run.spots[run.ids[i]], run.picks[i]); }

  function renderPips() {
    Array.prototype.forEach.call(pipsEl.children, function (li, i) {
      var v = run.picks[i] != null ? verdictAt(i) : null;
      if (v) li.dataset.v = v; else li.removeAttribute("data-v");
      li.classList.toggle("is-now", view.mode === "spot" && view.at === i && !v);
      li.querySelector(".sr").textContent = "Spot " + (i + 1) + (v ? ": " + D.VERDICTS[v].word : "");
    });
  }
  function ignite(i) {
    var li = pipsEl.children[i];
    if (!li) return;
    li.classList.remove("is-lit"); void li.offsetWidth; li.classList.add("is-lit");
  }

  /* ================================ the board ================================ */

  var SQ3 = Math.sqrt(3), HW = SQ3 * 10, BW = HW * 7.5, BH = 66;
  function centre(slot) { var r = Math.floor(slot / 7), c = slot % 7; return [HW / 2 + c * HW + (r % 2 ? HW / 2 : 0), 10.5 + r * 15]; }
  function hexPts(cx, cy, rr) {
    var p = [];
    for (var k = 0; k < 6; k++) { var a = Math.PI / 180 * (60 * k - 90); p.push((cx + rr * Math.cos(a)).toFixed(2) + "," + (cy + rr * Math.sin(a)).toFixed(2)); }
    return p.join(" ");
  }
  var HEXES = (function () {
    var s = '<svg class="board__hex" viewBox="0 0 ' + BW.toFixed(1) + " " + BH + '" aria-hidden="true">';
    for (var slot = 0; slot < 28; slot++) { var c = centre(slot); s += '<polygon class="' + (slot < 7 ? "is-front" : "") + '" points="' + hexPts(c[0], c[1], 9.1) + '"/>'; }
    return s + "</svg>";
  })();

  function img(src, name, cls) { return '<img' + (cls ? ' class="' + cls + '"' : "") + ' src="' + esc(ICONS + src) + '" alt="" width="64" height="64" decoding="async" data-fb="' + esc(initials(name)) + '">'; }

  function at(slot) {
    var p = centre(slot), dist = Math.hypot(p[0] - BW / 2, (p[1] - BH / 2) * 1.6) / (BW / 2);
    return ' style="--x:' + (p[0] / BW * 100).toFixed(2) + ";--y:" + (p[1] / BH * 100).toFixed(2) + ";--d:" + Math.round(30 + dist * 190) + 'ms"';
  }
  function unitHtml(u, i) {
    var c = u.champ;
    var stars = "", items = u.items.map(function (it) { return img(it.icon, it.name); }).join("");
    for (var k = 0; k < u.star; k++) stars += "<i></i>";
    var label = c.name + ", " + u.star + "-star, " + c.cost + "-cost" + (u.items.length ? ", holding " + u.items.map(function (it) { return it.name; }).join(", ") : "");
    return '<button type="button" class="u" data-unit="' + i + '" data-cost="' + c.cost + '" data-star="' + u.star + '" aria-expanded="false" aria-label="' + esc(label) + '"' + at(u.slot) + ">" +
      '<span class="u__ring">' + img(c.icon, c.name) + '</span><span class="u__stars" aria-hidden="true">' + stars + "</span>" +
      (items ? '<span class="u__items" aria-hidden="true">' + items + "</span>" : "") + "</button>";
  }
  function summonHtml(m, i) {
    return '<button type="button" class="u u--summon" data-summon="' + i + '" aria-expanded="false" aria-label="' + esc(m.name + ", " + m.trait + " summon") + '"' + at(m.slot) + ">" +
      '<span class="u__ring"><span class="mono" aria-hidden="true">' + esc(initials(m.name)) + "</span></span></button>";
  }
  function ownedCopies(p) {
    var o = {};
    p.board.concat(p.champBench).forEach(function (u) { o[u.champ.id] = (o[u.champ.id] || 0) + (u.star === 3 ? 9 : u.star === 2 ? 3 : 1); });
    return o;
  }
  function traitName(t) { var row = D.CATALOG.traits[t]; return row ? row[0] : ""; }
  function carryIcon(p) {
    var best = null, score = -1;
    p.board.forEach(function (u) { var v = u.star * 100 + Math.min(u.champ.cost, 6) * 10 + u.items.length; if (v > score) { score = v; best = u; } });
    return best ? best.champ.icon : null;
  }

  /* Real 8-player HP standings rail: shows "Pro ???" pre-reveal and unlocks the pro's real name after! */
  function standingsRows(d, revealed) {
    var selfName = revealed ? d.pro.name : "Pro ???";
    var icon = carryIcon(d.me);
    if (d.standings && d.standings.length) {
      return d.standings.map(function (row) {
        var you = !!row.you;
        return {
          name: you ? selfName : row.name,
          hp: row.hp,
          lvl: you ? d.me.lvl : "",
          you: you,
          out: row.hp === 0,
          on: you,
          icon: you ? icon : null,
        };
      });
    }
    return [{ name: selfName, hp: d.me.hp, lvl: d.me.lvl, you: true, out: false, on: true, icon: icon }];
  }

  function overlayHtml(d, revealed) {
    var s = d.me;
    var cap = s.cap != null ? s.cap : s.lvl, over = s.board.length > cap;
    return UI.stagePill(d.stage, d.phase || "Planning", "") +
      '<div class="tcap' + (over ? " is-over" : "") + '" role="img" aria-label="' + esc("Board " + s.board.length + " of " + cap + " units") + '"><b>' + s.board.length + "</b>/" + cap + "</div>" +
      UI.leftRail({ augs: s.augs, items: s.bench, traits: s.strip, iconsRoot: ICONS }) +
      '<div class="tright">' + UI.lobbyRail(standingsRows(d, revealed), { iconsRoot: ICONS, inert: true }) + "</div>";
  }

  function barHtml(d) {
    var s = d.me;
    return UI.controlBar({
      lvl: s.lvl, xp: s.xp, xpMax: D.XP_TO_NEXT[s.lvl], gold: s.gold, streak: s.streak, odds: s.odds, iconsRoot: ICONS,
      shop: d.shop, owned: ownedCopies(s), traitName: traitName, augs: s.augs, items: s.bench,
    });
  }

  function chip(u) {
    var stars = "";
    for (var k = 0; k < u.star; k++) stars += "<i></i>";
    return '<span class="bslot is-full" data-cost="' + u.champ.cost + '" title="' + esc(u.champ.name + " " + u.star + "★") + '">' + img(u.champ.icon, u.champ.name) +
      '<span class="bslot__st" data-star="' + u.star + '" aria-hidden="true">' + stars + '</span><span class="sr">' + esc(u.champ.name + ", " + u.star + "-star") + "</span></span>";
  }
  function arcadeHtml(s) {
    var slots = [];
    for (var b = 0; b < 9; b++) slots.push('<span class="bslot" aria-hidden="true"></span>');
    s.champBench.forEach(function (u) { slots[u.slot] = chip(u); });
    return '<div class="arc"><div class="board__grid" data-board>' + HEXES + s.board.map(unitHtml).join("") + s.summons.map(summonHtml).join("") + "</div></div>" +
      '<div class="arc__bench" role="list" aria-label="Champion bench, ' + s.champBench.length + ' of 9">' + slots.map(function (x) { return '<span role="listitem">' + x + "</span>"; }).join("") + "</div>";
  }

  /* Blind footer before answering; unlocks the pro's real identity & placement on reveal. */
  function metaHtml(d, revealed) {
    var enc = d.encounter ? '<span class="lbl">Encounter: ' + esc(d.encounter.name) + "</span>" : "";
    if (!revealed) {
      return '<span class="lbl is-src is-live">Recorded from a live Challenger stream · Pro hidden</span>' + enc +
        '<span class="lbl">Set 19 · Patch ' + esc(d.pro.patch || "19.2b") + "</span>";
    }
    return '<span class="lbl is-src is-pro">' + esc(d.pro.name) + " · " + esc(d.pro.tierLabel) + " · Finished " + esc(D.ordinal(d.pro.placement)) + "</span>" + enc;
  }

  function badgeHtml(d, revealed) {
    if (!revealed) {
      return use("i-twitch") + "<span>Real Pro Stream · ??? · Guess the call</span>";
    }
    return use("i-twitch") + "<span>Real Pro Stream · " + esc(d.pro.name) + " · Finished " + esc(D.ordinal(d.pro.placement)) + "</span>";
  }

  function panelHtml(d, revealed) {
    var useStitch = boardMode === "stitch" && !!window.NMStitch;
    var toggle = window.NMStitch
      ? '<div class="bmode" role="group" aria-label="Board view">' +
          '<button type="button" class="bmode__btn" data-bmode="stitch" aria-pressed="' + (useStitch ? "true" : "false") + '">TFT Board</button>' +
          '<button type="button" class="bmode__btn" data-bmode="arcade" aria-pressed="' + (useStitch ? "false" : "true") + '">Arcade Hex</button></div>'
      : "";
    var sand = window.NMStitch ? '<a class="lnk panel__sand" href="./sandbox.html">Board sandbox</a>' : "";
    return '<section class="panel tftp" aria-label="Board" data-panel>' +
      '<div class="tft" data-tft>' +
        '<div class="tft__view"><div class="tft__arena ' + (useStitch ? "is-stitch" : "is-arcade") + '" data-board-wrap></div>' +
        '<div class="tft__hud" data-hud>' + overlayHtml(d, revealed) + "</div></div>" +
        '<div class="tft__bar" data-bar>' + barHtml(d) + "</div>" +
      "</div>" +
      '<div class="panel__foot"><span class="panel__meta" data-meta>' + metaHtml(d, revealed) + '</span><span class="panel__meta">' + toggle + sand + "</span></div></section>";
  }

  function destroyStitch() {
    if (stitchCtl) { stitchCtl.destroy(); stitchCtl = null; }
  }

  function mountBoard(scope, d) {
    destroyStitch();
    if (hideTip) { hideTip(); hideTip = null; }
    var wrap = scope.querySelector("[data-board-wrap]");
    if (!wrap) return;
    var s = d.me;
    var useStitch = boardMode === "stitch" && !!window.NMStitch;
    wrap.className = "tft__arena " + (useStitch ? "is-stitch" : "is-arcade");
    Array.prototype.forEach.call(scope.querySelectorAll("[data-bmode]"), function (btn) {
      btn.setAttribute("aria-pressed", btn.dataset.bmode === (useStitch ? "stitch" : "arcade") ? "true" : "false");
    });
    if (useStitch) {
      wrap.innerHTML = '<div class="board__stitch" data-stitch></div>';
      var label = "Recorded board: " + s.board.length + " units, bench " + s.champBench.length + " of 9";
      stitchCtl = window.NMStitch.render(wrap.querySelector("[data-stitch]"), { board: s.board, champBench: s.champBench, summons: s.summons }, {
        editable: false,
        enemy: false,
        ariaLabel: label,
        onError: function () {
          if (view.mode !== "spot" || view.d !== d) return;
          boardMode = "arcade";
          paintScreen(scope, d);
        },
      });
    } else {
      wrap.innerHTML = arcadeHtml(s);
      wireBoard(wrap.querySelector("[data-board]"), s);
    }
  }

  function paintScreen(scope, d) {
    var tft = scope.querySelector("[data-tft]");
    if (!tft) return;
    if (tipsCtl) tipsCtl.hide();
    scope.querySelector("[data-hud]").innerHTML = overlayHtml(d, view.revealed);
    scope.querySelector("[data-bar]").innerHTML = barHtml(d);
    if (UI.fitRails) UI.fitRails(tft);
    mountBoard(scope, d);
  }

  var tipsCtl = null;
  function wireScreen(scope, d) {
    Array.prototype.forEach.call(scope.querySelectorAll("[data-bmode]"), function (btn) {
      btn.addEventListener("click", function () {
        var nextMode = btn.dataset.bmode === "arcade" ? "arcade" : "stitch";
        if (nextMode === boardMode) return;
        boardMode = nextMode;
        NM.put("local", MODE_KEY, boardMode);
        paintScreen(scope, d);
      });
    });
    var tft = scope.querySelector("[data-tft]");
    if (!tft) return;
    tipsCtl = UI.wireTips(tft);
    if (UI.fitRails) UI.fitRails(tft);
  }

  /* ================================ choices ================================ */

  var AUG_TIER = { 1: "silver", 2: "gold", 3: "prism" };
  function icoHtml(ic) {
    if (!ic) return '<span class="g">' + use("g-position") + "</span>";
    if (ic.t === "item") return ic.k.map(function (k) { var it = D.item(k); return img(it.icon, it.name, "it"); }).join("");
    if (ic.t === "champ") { var c = D.champ(ic.k); return '<span class="pc" data-cost="' + c.cost + '">' + img(c.icon, c.name) + "</span>"; }
    if (ic.t === "aug") {
      var a = D.aug(ic.k), tier = AUG_TIER[a && a.tier] || "gold";
      return '<span class="aughex" data-tier="' + tier + '"><svg viewBox="0 0 24 26" aria-hidden="true">' +
        '<polygon class="aughex__o" points="12,1 23,7 23,19 12,25 1,19 1,7"/>' +
        '<polygon class="aughex__i" points="12,4.5 20,9 20,17 12,21.5 4,17 4,9"/>' +
        '<text x="12" y="16.4" text-anchor="middle">' + esc(UI.abbr ? UI.abbr(a ? a.name : "?") : initials(a ? a.name : "?")) + "</text></svg></span>";
    }
    return '<span class="g">' + use("g-" + ic.k) + "</span>";
  }

  function choicesHtml(d, order) {
    return '<div class="choices" role="group" aria-labelledby="spot-q">' + order.map(function (ci, pos) {
      var c = d.choices[ci];
      return '<button type="button" class="ch" data-ch="' + ci + '" style="--i:' + pos + '">' +
        '<span class="ch__key" aria-hidden="true">' + (pos + 1) + "</span>" +
        '<span class="ch__ico" aria-hidden="true">' + icoHtml(c.icon) + "</span>" +
        '<span class="ch__txt"><span class="ch__label">' + esc(c.label) + '</span><span class="ch__detail">' + esc(c.detail) + "</span></span>" +
        '<span class="ch__res" aria-hidden="true"><span class="ch__resin"><span class="ch__tags"></span></span></span></button>';
    }).join("") + "</div>";
  }

  function renderSpot(i, review) {
    clearTimers();
    destroyStitch();
    var id = run.ids[i], d = run.spots[id];
    var order = D.choiceOrder(run.seed, run.raw[id]);
    view = { mode: "spot", at: i, review: review ? i : -1, locked: run.picks[i] != null, revealed: false, d: d, order: order };
    if (!review) place({ at: i });
    var note = (run.notice ? '<p class="note lbl" role="status">' + esc(run.notice) + "</p>" : "") +
      (mismatch() ? '<p class="note lbl" role="status">' + esc(mismatchText()) + "</p>" : "");
    run.notice = "";
    stage.innerHTML = note + '<article class="spot" data-spot><header class="spot__head">' +
      '<div class="spot__badge" data-badge>' + badgeHtml(d, false) + "</div>" +
      '<h2 class="spot__q" id="spot-q" tabindex="-1">' + dot(d.q) + "</h2>" +
      '<p class="spot__sub" data-sub>A Challenger streamer faced this exact board live on Twitch. Guess their call to reveal who &amp; watch the VOD.</p>' +
      "</header>" + panelHtml(d, false) + choicesHtml(d, order) + "</article>";
    view.el = stage.querySelector("[data-spot]");
    view.cards = Array.prototype.slice.call(view.el.querySelectorAll(".ch"));
    view.cards.forEach(function (card) { card.addEventListener("click", function () { onCard(card); }); });
    mountBoard(view.el, d);
    wireScreen(view.el, d);
    renderPips();
    if (dune) dune.set({ probs: d.mix, swell: 0.1 });
    var q = view.el.querySelector(".spot__q");
    if (q && focusOk) q.focus({ preventScroll: true });
    focusOk = true;
    say("Spot " + (i + 1) + " of 5, stage " + d.stage + ". " + d.q);
    if (run.picks[i] != null) requestAnimationFrame(function () { requestAnimationFrame(function () { if (view.at === i && view.mode === "spot" && !view.revealed) reveal(); }); });
  }

  function onCard(card) {
    var ci = +card.dataset.ch;
    if (view.revealed || view.locked) return;
    if (expired()) { rollover(); return; }
    var i = view.at, r = run, v = view, t0 = Date.now();
    v.locked = true;
    card.classList.add("is-picked");
    v.el.classList.add("is-locking");
    answer(r, i, ci).then(function (status) {
      if (run !== r || view !== v) return;
      if (status === "ok") { later(reveal, Math.max(0, (REDUCED ? 0 : 170) - (Date.now() - t0))); return; }
      if (status === "stale") {
        start(r.seed, r.vs, r.vsPk, r.pinned, "This run was already started in another tab on different spots, so that run is the one shown.");
        return;
      }
      say("This spot was already answered in another tab.");
      renderSpot(Math.min(r.picks.length > i ? i : r.picks.length, 4));
    }, function () {
      if (run !== r || view !== v) return;
      v.locked = false;
      card.classList.remove("is-picked");
      v.el.classList.remove("is-locking");
      say("That answer couldn't be saved. Try again.");
    });
  }

  /* ================================ the reveal ================================ */

  function reveal() {
    var d = view.d, i = view.at, pick = run.picks[i], v = D.verdict(d, pick);
    var matched = v === "match", p = d.pro;
    view.revealed = true;
    view.el.classList.remove("is-locking");
    view.el.classList.add("is-revealed");

    // Unlock pro identity in the header badge, board footer, and standings rail without redrawing the arena canvas
    var badgeEl = view.el.querySelector("[data-badge]");
    if (badgeEl) { badgeEl.innerHTML = badgeHtml(d, true); badgeEl.classList.add("is-revealed"); }
    var subEl = view.el.querySelector("[data-sub]");
    if (subEl) subEl.hidden = true;
    var metaEl = view.el.querySelector("[data-meta]");
    if (metaEl) metaEl.innerHTML = metaHtml(d, true);
    var selfRowName = view.el.querySelector(".tlp.is-you .tlp__name");
    if (selfRowName) selfRowName.textContent = p.name;

    view.cards.forEach(function (card) {
      var ch = d.choices[+card.dataset.ch], tags = "";
      card.classList.toggle("is-opt", ch.isPro);
      card.classList.toggle("is-picked", ch.i === pick);
      card.disabled = true;
      card.setAttribute("aria-pressed", ch.i === pick ? "true" : "false");
      if (ch.i === pick) {
        tags += '<span class="ch__stamp" data-v="' + v + '">' + (matched ? "Matched Pro" : "Your Call") + "</span>";
      }
      if (ch.isPro) {
        tags += '<span class="ch__mark lbl">' + esc(p.name + "’s call") + "</span>";
      }
      card.querySelector(".ch__tags").innerHTML = tags;
    });
    renderPips();
    ignite(i);

    var last = view.review < 0 && run.picks.length >= 5 && i === 4;
    var nextLabel = view.review >= 0 ? "Back to results" : run.picks.length >= 5 ? "See results" : "Next spot";
    var vodLabel = p.vodOffset ? "Watch " + p.name + " at " + d.stage : "Watch " + p.name + " VODs";
    var acts = '<button type="button" class="btn btn--go" data-next>' + nextLabel + '<kbd aria-hidden="true">↵</kbd></button>' +
      '<a class="btn btn--ghost rv__vod" href="' + esc(p.vod) + '" target="_blank" rel="noopener">' + use("i-twitch") + "<span>" + esc(vodLabel) + "</span>" + use("i-out") + "</a>";

    var metaBits = ["@" + p.login, p.tierLabel];
    if (p.region) metaBits.push(p.region);
    if (p.date) metaBits.push(fmtDate(p.date));

    // Real recorded NashMax board read (strictly omitted on augment spots per Riot Red Lines)
    var evalBlock = "";
    var evBefore = d.kind !== "augment" ? p.evalBefore : null;
    var evAfter = d.kind !== "augment" ? p.evalAfter : null;
    if (evBefore || evAfter) {
      var evShow = evAfter || evBefore;
      var avpStr = evBefore && evAfter ? evBefore.avp.toFixed(2) + " → " + evAfter.avp.toFixed(2) : evShow.avp.toFixed(2);
      var deltaHtml = "";
      if (evBefore && evAfter) {
        var delta = evAfter.avp - evBefore.avp;
        var cls = delta <= -0.05 ? "is-good" : delta >= 0.05 ? "is-bad" : "";
        deltaHtml = '<span class="rv__delta ' + cls + '">' + (delta > 0 ? "+" : "") + delta.toFixed(2) + "</span>";
      }
      var distHtml = "";
      if (evShow.probs && evShow.probs.length === 8) {
        var refProbs = evBefore && evBefore.probs ? evBefore.probs : evShow.probs;
        var scale = Math.max.apply(null, evShow.probs.concat(refProbs).concat([1]));
        var cols = "";
        for (var k = 0; k < 8; k++) {
          var lit = evShow.probs[k] > 0 ? Math.max(1, Math.round(evShow.probs[k] / scale * 10)) : 0;
          var dots = "";
          for (var r = 0; r < 10; r++) dots += '<i style="--r:' + r + '"' + (9 - r < lit ? ' class="on"' : "") + "></i>";
          var tickH = evBefore && evAfter && refProbs[k] > 0 ? Math.max(1, Math.round(refProbs[k] / scale * 10)) : 0;
          cols += '<div class="dcol" style="--c:' + k + '"><span class="dcol__dots">' + dots +
            '<b class="dcol__tick" style="--h:' + tickH + '"' + (tickH ? "" : " hidden") + '></b></span><span class="dcol__n">' + (k + 1) +
            '</span><span class="dcol__p">' + evShow.probs[k] + "%</span></div>";
        }
        distHtml = '<div class="dist" role="img" aria-label="Recorded board placement odds">' + cols + "</div>";
      }
      evalBlock =
        '<div class="rv__eval">' +
          '<div class="rv__head"><span class="lbl rv__which">Recorded board read · ' + esc(d.stage) + (p.nextStage ? " → " + esc(p.nextStage) : "") + "</span>" +
            (evBefore && evAfter && evBefore.probs ? '<span class="lbl rv__key"><i aria-hidden="true"></i>Before ' + esc(d.stage) + "</span>" : "") + "</div>" +
          distHtml +
          '<dl class="rv__odds">' +
            '<div><dt class="lbl">Board AVP</dt><dd class="dotnum rv__avp">' + dot(avpStr) + deltaHtml + "</dd></div>" +
            '<div><dt class="lbl">Top 4</dt><dd class="dotnum">' + esc(evShow.top4 + "%") + "</dd></div>" +
            '<div><dt class="lbl">1st</dt><dd class="dotnum">' + esc(evShow.first + "%") + "</dd></div>" +
          "</dl>" +
        "</div>";
    } else if (p.nextHud) {
      var nh = p.nextHud;
      evalBlock =
        '<dl class="rv__snap">' +
          '<div><dt class="lbl">' + esc(p.nextStage || d.stage) + ' Level</dt><dd class="dotnum">Lv ' + esc(nh.lvl) + "</dd></div>" +
          '<div><dt class="lbl">Gold</dt><dd class="dotnum">' + esc(nh.gold) + "g</dd></div>" +
          (nh.hp != null ? '<div><dt class="lbl">HP</dt><dd class="dotnum">' + esc(nh.hp) + "</dd></div>" : "") +
          (p.thinkSec != null ? '<div><dt class="lbl">Think time</dt><dd class="dotnum">' + dot(p.thinkSec.toFixed(0) + "s") + "</dd></div>" : "") +
        "</dl>";
    }

    var panel = document.createElement("section");
    panel.className = "reveal";
    panel.setAttribute("aria-label", "Pro reveal");
    panel.innerHTML =
      '<div class="rv__pro">' +
        '<div class="rv__who">' +
          '<h3 class="rv__name dotnum">' + dot(p.name) + "</h3>" +
          '<p class="lbl rv__meta">' + esc(metaBits.join(" · ")) + "</p>" +
        "</div>" +
        '<div class="rv__place" data-place="' + placeTone(p.placement) + '"><span class="lbl">Finished</span><b class="dotnum">' + esc(D.ordinal(p.placement)) + "</b></div>" +
      "</div>" +
      '<p class="rv__why"><span class="lbl">' + (matched ? "Matched " + esc(p.name) : esc(p.name) + "’s actual call") + "</span><span>" + esc(p.outcome) + "</span></p>" +
      evalBlock +
      '<div class="rv__act">' + acts + "</div>";
    view.el.appendChild(panel);
    view.panel = panel;
    panel.querySelector("[data-next]").addEventListener("click", next);

    if (dune && evAfter && evAfter.probs) dune.set({ probs: evAfter.probs });

    say((matched ? "Matched " : "Different call from ") + p.name + ", finished " + D.ordinal(p.placement) + ". " + p.outcome);
    var nextBtn = panel.querySelector("[data-next]");
    later(function () {
      nextBtn.focus({ preventScroll: true });
      var rr = panel.getBoundingClientRect();
      if (rr.top > innerHeight - 120) panel.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "nearest" });
    }, REDUCED ? 0 : 450);
    if (last) say("Last spot done. " + (matched ? "Matched " + p.name + "." : "Different call from " + p.name + "."));
  }

  function next() {
    var fresh = view.review < 0 && !run.end;
    if (run.picks.length >= 5) { glide(function () { renderEnd(fresh); }); return; }
    glide(function () { renderSpot(run.picks.length); });
  }

  function glide(fn) {
    if (REDUCED) { fn(); toTop(); return; }
    stage.classList.add("is-out");
    later(function () { fn(); stage.classList.remove("is-out"); toTop(); }, 200);
  }
  function toTop() {
    var rail = document.querySelector(".rail");
    var y = rail.getBoundingClientRect().top + scrollY - 80;
    if (scrollY > y + 4) scrollTo({ top: Math.max(0, y), behavior: REDUCED ? "auto" : "smooth" });
  }

  function count(el, from, to, o) {
    if (!el) return;
    o = o || {};
    var dec = o.dec || 0, pre = o.prefix || "", suf = o.suffix || "";
    var put = function (v) { var s = (dec ? v.toFixed(dec) : String(Math.round(v))); el.innerHTML = '<span class="nw">' + NM.dotNum(pre + (o.signed && v > 0 ? "+" : "") + s + suf) + "</span>"; };
    if (REDUCED || from === to) { put(to); return; }
    var dur = o.dur || 600, t0 = 0;
    put(from);
    var step = function (now) {
      if (!t0) t0 = now + (o.delay || 0);
      var p = Math.max(0, Math.min(1, (now - t0) / dur)), e = 1 - Math.pow(1 - p, 3);
      put(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step); else put(to);
    };
    requestAnimationFrame(step);
  }

  /* unit tooltips for Arcade Hex */
  function wireBoard(grid, d) {
    var tip = null, owner = null;
    hideTip = hide;
    function hide() { if (tip) tip.remove(); tip = null; if (owner) owner.setAttribute("aria-expanded", "false"); owner = null; }
    function show(btn) {
      if (owner === btn) return;
      hide();
      var html;
      if (btn.dataset.summon != null) {
        var m = d.summons[+btn.dataset.summon];
        html = "<b>" + esc(m.name) + '</b><span class="lbl">' + esc(m.trait) + " summon</span>";
      } else {
        var u = d.board[+btn.dataset.unit], c = u.champ;
        var tr = c.traits.map(function (t) { return D.CATALOG.traits[t][0]; }).join(", ");
        html = "<b>" + esc(c.name) + '</b><span class="lbl">' + u.star + "-star · " + c.cost + "-cost · " + esc(tr) + "</span>" +
          (u.items.length ? "<ul>" + u.items.map(function (it) { return "<li>" + img(it.icon, it.name) + esc(it.name) + "</li>"; }).join("") + "</ul>" : "");
      }
      tip = document.createElement("div");
      tip.className = "tip";
      tip.setAttribute("role", "tooltip");
      tip.innerHTML = html;
      var y = parseFloat(btn.style.getPropertyValue("--y")), x = parseFloat(btn.style.getPropertyValue("--x"));
      tip.style.left = Math.max(18, Math.min(82, x)) + "%";
      tip.style.top = y + (y < 40 ? 9 : -9) + "%";
      if (y < 40) tip.classList.add("is-below");
      grid.appendChild(tip);
      owner = btn; btn.setAttribute("aria-expanded", "true");
    }
    Array.prototype.forEach.call(grid.querySelectorAll(".u"), function (btn) {
      var ptr = "";
      btn.addEventListener("pointerdown", function (e) { ptr = e.pointerType || "mouse"; });
      btn.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") show(btn); });
      btn.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hide(); });
      btn.addEventListener("focus", function () { if (!ptr) show(btn); });
      btn.addEventListener("blur", function () { ptr = ""; hide(); });
      btn.addEventListener("click", function () {
        var via = ptr; ptr = "";
        if (via === "mouse") show(btn);
        else if (owner === btn) hide(); else show(btn);
      });
    });
  }
  document.addEventListener("pointerdown", function (e) { if (hideTip && !(e.target.closest && e.target.closest(".u, .tip"))) hideTip(); }, { passive: true });

  document.addEventListener("error", function (e) {
    var t = e.target;
    if (!t || t.tagName !== "IMG" || t.dataset.fb == null) return;
    var m = document.createElement("span");
    m.className = "mono" + (t.className ? " " + t.className : "");
    m.textContent = t.dataset.fb;
    m.setAttribute("aria-hidden", "true");
    t.replaceWith(m);
  }, true);

  /* ================================ the receipt ================================ */

  function results() {
    var verdicts = [], pros = [];
    run.picks.forEach(function (p, i) {
      var d = run.spots[run.ids[i]];
      verdicts.push(D.verdict(d, p));
      pros.push(d.pro.name);
    });
    var score = verdicts.filter(function (v) { return v === "match"; }).length;
    return { verdicts: verdicts, score: score, pct: Math.round(score * 20), pros: pros };
  }
  function runTitle() { return run.mode === "daily" || run.mode === "past" ? "PROGUESS #" + pad3(run.n) : run.mode === "practice" ? "PRACTICE" : "CHALLENGE"; }
  var BRAND = CFG.displayHost || "nashmax.com";
  function privateHost(h) {
    return h.indexOf(".") < 0 || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0$|\[)/.test(h) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) || /\.(local|localhost|internal|ts\.net)$/.test(h);
  }
  function siteBase() {
    var root = new URL(NM.ROOT);
    return !/^https?:$/.test(root.protocol) || privateHost(root.hostname) ? "https://" + BRAND + "/" : root.href;
  }
  function displayBase() {
    var b = new URL(siteBase());
    return b.pathname === "/" ? BRAND + "/" : b.host + b.pathname;
  }
  function shareUrl(withVs) {
    var res = results(), u = new URL("spot-check/", siteBase());
    u.searchParams.set("seed", run.seed);
    if (withVs) u.searchParams.set("vs", D.encodeVs(res.verdicts, res.score));
    if (run.pk !== SAMPLE) u.searchParams.set("p", run.pk);
    return u.href;
  }
  function textUrl() {
    var s = displayBase() + "spot-check/";
    return run.mode === "daily" ? s : s + "?seed=" + encodeURIComponent(run.seed);
  }

  function renderEnd(fresh) {
    clearTimers();
    destroyStitch();
    view = { mode: "end", review: -1 };
    place({ end: true });
    var r = run;
    reconcile().then(function () { if (run === r) showStreak(); });
    var res = results(), daily = run.mode === "daily", st = streakShown();
    var stats = '<div style="--i:0"><dt class="lbl">Pro match rate</dt><dd class="dotnum" data-pct>' + res.pct + "%</dd></div>";
    if (daily || run.mode === "past") stats += '<div style="--i:1"><dt class="lbl">Day streak</dt><dd class="dotnum" data-streak>' + (st == null ? "–" : st) + "</dd></div>";
    var duel = "";
    if (run.vs) {
      var them = run.vs.score, mine = res.score, fair = !mismatch();
      stats += '<div style="--i:2" class="' + (!fair ? "" : mine > them ? "is-win" : mine < them ? "is-loss" : "") + '"><dt class="lbl">Friend’s score</dt><dd class="dotnum">' + them + "/5</dd></div>";
      duel = '<p class="lbl" role="status">' + (!fair ? esc(mismatchText())
        : (mine > them ? "You beat your friend " + mine + "/5 to " + them + "/5" : mine < them ? "Your friend beat you " + them + "/5 to " + mine + "/5" : "Dead even at " + mine + "/5")) + "</p>";
    }
    var orbs = run.ids.map(function (id, i) {
      var v = res.verdicts[i], d = run.spots[id];
      return '<li><button type="button" class="orb" data-orb="' + i + '" data-v="' + v + '" style="--i:' + i + '" aria-label="Review spot ' + (i + 1) + ", " + esc(d.stage) + " " + esc(d.pro.name) + ": " + D.VERDICTS[v].word + '">' +
        '<span class="orb__dot">' + (i + 1) + '</span><span class="lbl">' + esc(d.stage) + '</span><span class="orb__pro">' + esc(d.pro.name) + "</span></button></li>";
    }).join("");

    var recap = run.ids.map(function (id, i) {
      var d = run.spots[id], v = res.verdicts[i], proChoice = d.choices[d.proIndex];
      return '<li class="recap__row" data-v="' + v + '">' +
        '<button type="button" class="recap__go" data-orb="' + i + '">' +
          '<span class="recap__n">' + (i + 1) + "</span>" +
          '<span class="recap__info"><b>' + esc(d.pro.name) + ' <span class="recap__pl" data-place="' + placeTone(d.pro.placement) + '">' + esc(D.ordinal(d.pro.placement)) + "</span></b>" +
          '<span class="lbl">' + esc(d.stage) + " · " + esc(proChoice.label) + "</span></span>" +
          '<span class="recap__v lbl">' + (v === "match" ? "Matched" : "Missed") + "</span>" +
        "</button>" +
        '<a class="recap__vod lnk" href="' + esc(d.pro.vod) + '" target="_blank" rel="noopener" aria-label="Watch ' + esc(d.pro.name) + ' at ' + esc(d.stage) + ' on Twitch">Clip' + use("i-out") + "</a></li>";
    }).join("");

    stage.innerHTML =
      '<article class="end" aria-labelledby="end-score">' +
      '<h2 class="end__score" id="end-score" tabindex="-1"><span class="end__n" data-roll>' + (fresh && !REDUCED ? 0 : res.score) + '/5</span><span class="end__w">Pro Calls Matched</span></h2>' +
      '<dl class="end__stats">' + stats + "</dl>" + duel +
      '<ol class="orbs" aria-label="Your five spots">' + orbs + "</ol>" +
      '<ol class="recap tile tile--s" aria-label="Pro lineup and VOD clips">' + recap + "</ol>" +
      '<p class="lbl">Real Challenger Games · Set 19 · tap any spot to review</p>' +
      '<div class="end__act">' +
      '<button type="button" class="btn btn--go" data-act="copy">' + use("i-copy") + "<span>Copy result</span></button>" +
      '<button type="button" class="btn btn--ghost" data-act="save">' + use("i-save") + "<span>Save card</span></button>" +
      '<button type="button" class="btn btn--ghost" data-act="duel">' + use("i-duel") + "<span>Challenge a friend</span></button></div>" +
      '<button type="button" class="lnk end__wide" data-act="wide">Save the wide card, 1200 × 630</button>' +
      '<div class="end__out" data-out hidden><p data-out-msg></p><textarea readonly rows="4" data-out-text aria-label="Text to copy"></textarea></div>' +
      (daily ? '<p class="lbl end__next" data-next-daily>Next ProGuess in <b data-countdown>–</b></p>' : '<a class="lnk" href="' + esc(todayHref()) + '" data-today>Play today’s ProGuess' + use("i-arrow") + "</a>") +
      practiceHtml() + "</article>";
    renderPips();
    var el = stage.firstChild;
    if (fresh) {
      count(el.querySelector("[data-roll]"), 0, res.score, { suffix: "/5", dur: 850, delay: 120 });
      count(el.querySelector("[data-pct]"), 0, res.pct, { suffix: "%", dur: 950, delay: 220 });
      say("Five of five complete. You matched " + res.score + " of 5 Challenger pro calls.");
    }
    el.querySelector(".end__score").focus({ preventScroll: true });
    Array.prototype.forEach.call(el.querySelectorAll("[data-orb]"), function (b) {
      b.addEventListener("click", function () { var i = +b.dataset.orb; glide(function () { renderSpot(i, true); }); });
    });
    Array.prototype.forEach.call(el.querySelectorAll("[data-act]"), function (b) { b.addEventListener("click", function () { act(b.dataset.act, b); }); });
    wirePractice(el);
    if (daily) startCountdown(el.querySelector("[data-countdown]"));
    if (dune) dune.set({ probs: [16, 18, 18, 16, 12, 9, 6, 5], swell: 0.2 });
  }

  function showStreak() {
    var el = stage.querySelector("[data-streak]"), st = streakShown();
    if (el) el.textContent = st == null ? "–" : st;
  }
  function deadline(n) { var E = D.EPOCH; return new Date(E[0], E[1], E[2] + n); }
  function startCountdown(out) {
    if (!out) return;
    var due = deadline(run.n);
    var tickFn = function () {
      var s = Math.max(0, Math.floor((due - new Date()) / 1000));
      if (s === 0) {
        clearInterval(tick); tick = 0;
        var row = out.closest("[data-next-daily]");
        if (row) row.outerHTML = '<a class="btn btn--go end__ready" href="' + esc(todayHref()) + '" data-today>Today’s new ProGuess is ready' + use("i-arrow") + "</a>";
        return;
      }
      out.textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(function (n) { return ("0" + n).slice(-2); }).join(":");
    };
    tickFn();
    if (out.isConnected) tick = setInterval(tickFn, 1000);
  }
  function playToday() {
    history.pushState(null, "", todayHref());
    glide(function () { start("d" + today(), null, null, false); });
  }
  stage.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-today]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    playToday();
  });

  /* ---- actions ---- */
  function act(kind, btn) {
    var res = results();
    if (kind === "copy") {
      copy(D.receiptText({ title: runTitle(), verdicts: res.verdicts, score: res.score, pros: res.pros, url: textUrl() }), btn, "Copied", "Copy is blocked in this browser. Select the result below and copy it.");
    } else if (kind === "duel") {
      var url = shareUrl(true);
      var text = "I matched " + res.score + "/5 Challenger pro calls on NashMax " + runTitle() + ". Beat it:";
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        navigator.share({ title: "NashMax ProGuess", text: text, url: url }).then(function () { flash(btn, "Sent"); }).catch(function () {});
      } else {
        copy(text + " " + url, btn, "Link copied", "Send this. Your friend plays the exact same five Challenger pro spots.", true);
      }
    } else if (kind === "save" || kind === "wide") {
      card(kind === "wide" ? [1200, 630] : [1080, 1350]).then(function (blob) {
        if (!blob) return;
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "nashmax-" + runTitle().toLowerCase().replace(/[^a-z0-9]+/g, "-") + (kind === "wide" ? "-wide" : "") + ".png";
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        if (kind === "save") flash(btn, "Saved");
      });
    }
  }
  function copy(text, btn, done, blocked, alsoShow) {
    var out = stage.querySelector("[data-out]");
    var showOut = function (msg) {
      if (!out) return;
      out.hidden = false;
      out.querySelector("[data-out-msg]").textContent = msg;
      var ta = out.querySelector("[data-out-text]");
      ta.value = text; ta.focus(); ta.select();
    };
    var ok = function () { flash(btn, done); if (alsoShow) showOut(blocked); };
    var legacy = function () {
      var t = document.createElement("textarea"), good = false;
      t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select();
      try { good = document.execCommand("copy"); } catch (e) {}
      t.remove();
      return good;
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, function () { if (legacy()) ok(); else showOut(blocked); });
    else if (legacy()) ok(); else showOut(blocked);
  }
  function flash(btn, word) {
    var span = btn.querySelector("span"), svg = btn.querySelector("svg"), prevT = span.textContent, prevS = svg.outerHTML;
    btn.classList.add("is-done");
    span.textContent = word;
    svg.outerHTML = use("i-ok");
    setTimeout(function () { btn.classList.remove("is-done"); span.textContent = prevT; var s = btn.querySelector("svg"); if (s) s.outerHTML = prevS; }, 1900);
  }

  /* ---- practice ---- */
  function practiceHtml() {
    return '<div class="tile tile--s practice"><div><p class="practice__t">Practice run</p><p class="practice__d">Five more real Challenger pro spots, none from today’s ProGuess. Play as many as you like.</p></div>' +
      '<div class="practice__go"><button type="button" class="btn btn--go" data-practice>Play a practice run</button></div></div>';
  }
  function wirePractice(scope) {
    var go = scope.querySelector("[data-practice]");
    if (go) go.addEventListener("click", startPractice);
  }
  function startPractice(e) {
    var btn = e && e.currentTarget, r = run;
    if (btn) btn.disabled = true;
    mutate(function (s) {
      var sd = D.practiceSeed(D.dailyIds(today()));
      s.runs[sd] = { ids: D.seedIds(sd), picks: [], mode: "practice", n: 0, t: Date.now(), pk: SAMPLE, at: null, end: false, credit: 0, start: 0 };
      return sd;
    }).then(function (seed) {
      if (run !== r) return;
      if (!seed) { if (btn) btn.disabled = false; return; }
      history.pushState(null, "", "?seed=" + seed);
      glide(function () { start(seed, null, null, true); });
    }, function () { if (btn) btn.disabled = false; });
  }

  /* ---- cross-tab sync & midnight rollover ---- */
  window.addEventListener("storage", function (e) {
    if (e.key !== KEY && e.key !== null) return;
    store = D.parseStore(NM.get("local", KEY));
    if (!run || !run.ready) return;
    var rec = own(store.runs, run.seed);
    if (rec && !matches(rec) && rec.picks.length && !(view.mode === "spot" && view.locked && !view.revealed)) {
      start(run.seed, run.vs, run.vsPk, run.pinned, "This run was started in another tab on different spots, so that run is the one shown.");
      return;
    }
    if (matches(rec)) {
      var have = D.pickPrefix(rec.picks, sizes());
      if (have.length > run.picks.length) {
        run.picks = have;
        if (view.mode === "spot" && !view.revealed && !view.locked && have[view.at] != null) { say("This spot was answered in another tab."); renderSpot(view.at); }
        else renderPips();
      }
    }
    showStreak();
  });
  function wake() {
    var d = today();
    if (d === shownDay) return;
    shownDay = d;
    store = load();
    if (expired()) rollover();
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) wake(); });
  window.addEventListener("focus", wake);

  /* ================================ the PNG share card ================================ */

  var FONT = {
    "0": [14, 17, 19, 21, 25, 17, 14], "1": [4, 12, 4, 4, 4, 4, 14], "2": [14, 17, 1, 2, 4, 8, 31], "3": [31, 2, 4, 2, 1, 17, 14],
    "4": [2, 6, 10, 18, 31, 2, 2], "5": [31, 16, 30, 1, 1, 17, 14], "6": [6, 8, 16, 30, 17, 17, 14], "7": [31, 1, 2, 4, 8, 8, 8],
    "8": [14, 17, 17, 14, 17, 17, 14], "9": [14, 17, 17, 15, 1, 2, 12],
    A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14], D: [28, 18, 17, 17, 17, 18, 28],
    E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
    I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
    M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
    Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
    U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 10, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
    Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
    " ": [0, 0, 0, 0, 0, 0, 0], "#": [10, 10, 31, 10, 31, 10, 10], "/": [0, 1, 2, 4, 8, 16, 0], "+": [0, 4, 4, 31, 4, 4, 0],
    "-": [0, 0, 0, 31, 0, 0, 0], "%": [24, 25, 2, 4, 8, 19, 3],
  };
  var NARROW = { ".": [0, 0, 0, 0, 0, 0, 1], ":": [0, 1, 0, 0, 0, 1, 0], "·": [0, 0, 0, 1, 0, 0, 0] };
  function glyph(ch) { return NARROW[ch] ? { w: 1, rows: NARROW[ch] } : { w: 5, rows: FONT[ch] || FONT[ch.toUpperCase()] || FONT[" "] }; }
  function dotWidth(str, cell) { var w = 0; for (var i = 0; i < str.length; i++) w += glyph(str[i]).w * cell + (i ? cell : 0); return w; }
  function dotText(ctx, str, x, y, cell, color, o) {
    o = o || {};
    var w = dotWidth(str, cell), cx = o.align === "center" ? x - w / 2 : o.align === "right" ? x - w : x;
    ctx.save();
    ctx.fillStyle = color;
    if (o.glow) { ctx.shadowColor = color; ctx.shadowBlur = o.glow; }
    for (var i = 0; i < str.length; i++) {
      var g = glyph(str[i]);
      for (var r = 0; r < 7; r++) for (var c = 0; c < g.w; c++) {
        if (!((g.rows[r] >> (g.w - 1 - c)) & 1)) continue;
        ctx.beginPath(); ctx.arc(cx + (c + 0.5) * cell, y + (r + 0.5) * cell, cell * 0.38, 0, Math.PI * 2); ctx.fill();
      }
      cx += g.w * cell + cell;
    }
    ctx.restore();
    return w;
  }
  function wordmark() {
    var sym = document.getElementById("wordmark"), out = [];
    if (sym) Array.prototype.forEach.call(sym.querySelectorAll("circle"), function (c) { out.push([+c.getAttribute("cx"), +c.getAttribute("cy")]); });
    return Promise.resolve(out);
  }
  function drawMark(ctx, pts, x, y, w) {
    var s = w / 410;
    ctx.save();
    ctx.fillStyle = "#fff4f9";
    pts.forEach(function (p) { if (p[0] === 385 && p[1] === 35) return; ctx.beginPath(); ctx.arc(x + p[0] * s, y + p[1] * s, 3.7 * s, 0, Math.PI * 2); ctx.fill(); });
    ctx.fillStyle = "#ffd23f"; ctx.shadowColor = "#ffd23f"; ctx.shadowBlur = 22 * s * 2;
    ctx.beginPath(); ctx.arc(x + 385 * s, y + 35 * s, 3.9 * s, 0, Math.PI * 2); ctx.fill(); ctx.fill();
    ctx.restore();
  }

  function card(size) {
    var W = size[0], H = size[1], wide = W > H, res = results();
    var COLORS = { match: "#ffd23f", miss: "#ff3d8b" };
    var fonts = document.fonts && document.fonts.load ? document.fonts.load('600 28px "Geist Mono"').catch(function () {}) : Promise.resolve();
    return Promise.all([wordmark(), fonts]).then(function (got) {
      var pts = got[0], cv = document.createElement("canvas");
      cv.width = W; cv.height = H;
      var ctx = cv.getContext("2d");
      ctx.fillStyle = "#140c2e"; ctx.fillRect(0, 0, W, H);
      if (window.Dune) Dune.terrain(ctx, W, H, 1.7, { horizon: wide ? 0.9 : 0.79, bottom: wide ? 1.04 : 0.95, ridges: wide ? 30 : 40, step: 4, amp: 0.1, lift: 0.6,
        probs: [18, 18, 16, 14, 12, 9, 7, 6], dot: 1.7, grain: 0.3, ground: Dune.arcade.ground, crest: Dune.arcade.crest });
      var L = wide ? 64 : 88, score = res.score + "/5", rate = res.pct + "% MATCH";
      var mono = function (txt, x, y, px, color, align) { ctx.font = "600 " + px + 'px "Geist Mono", ui-monospace, monospace'; ctx.fillStyle = color; ctx.textAlign = align || "left"; ctx.textBaseline = "alphabetic"; ctx.fillText(txt, x, y); };
      var src = "CHALLENGER PROS · SET 19";
      if (!wide) {
        if (pts.length) drawMark(ctx, pts, L, 96, 380); else dotText(ctx, "NASHMAX", L, 96, 9, "#fff4f9");
        dotText(ctx, runTitle(), L, 212, 8, "#4fe3f0", { glow: 18 });
        mono(src, L, 336, 26, "#b6abe8");
        dotText(ctx, score, L, 392, 34, "#ffd23f", { glow: 40 });
        dotText(ctx, "PRO CALLS", L, 662, 13, "#fff4f9");
        dotText(ctx, rate, L, 776, 9, "#4fe3f0", { glow: 14 });
        mono(res.pros.join(" · ").toUpperCase(), L, 878, 22, "#b6abe8");
        orbs(ctx, res.verdicts, COLORS, L + 52, W - L - 52, 960, 50, 24);
        mono(displayBase() + "spot-check", L, H - 64, 30, "#fff4f9");
        if (streakShown() != null) mono(streakShown() + "-DAY STREAK", W - L, H - 64, 26, "#ffd23f", "right");
      } else {
        if (pts.length) drawMark(ctx, pts, L, 60, 300); else dotText(ctx, "NASHMAX", L, 60, 7, "#fff4f9");
        mono(displayBase() + "spot-check", W - L, 84, 22, "#dcd3ff", "right");
        dotText(ctx, runTitle(), L, 150, 6, "#4fe3f0", { glow: 14 });
        var sw = dotText(ctx, score, L, 236, 24, "#ffd23f", { glow: 30 });
        dotText(ctx, "PRO CALLS", L + sw + 44, 262, 9, "#fff4f9");
        dotText(ctx, rate, L + sw + 44, 334, 6, "#4fe3f0", { glow: 10 });
        mono(src, L, 444, 20, "#b6abe8");
        orbs(ctx, res.verdicts, COLORS, L + sw + 44 + 34, W - L - 34, 462, 32, 16);
      }
      return new Promise(function (ok) { cv.toBlob(ok, "image/png"); });
    });
  }
  function orbs(ctx, verdicts, COLORS, x0, x1, y, r, label) {
    var stepX = (x1 - x0) / 4;
    verdicts.forEach(function (v, i) {
      var x = x0 + stepX * i, c = COLORS[v];
      ctx.save();
      ctx.shadowColor = c; ctx.shadowBlur = r * 0.9;
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.strokeStyle = c; ctx.globalAlpha = 0.5; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r + 9, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.font = "700 " + Math.round(r * 0.62) + 'px "Geist Mono", ui-monospace, monospace';
      ctx.fillStyle = "#160b2c"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), x, y + 1);
      ctx.font = "600 " + label + 'px "Geist Mono", ui-monospace, monospace';
      ctx.fillStyle = "#b6abe8"; ctx.textBaseline = "alphabetic";
      ctx.fillText(run.spots[run.ids[i]].pro.name.slice(0, 10), x, y + r + 26 + label * 0.6);
    });
  }

  /* ================================ dunes, keys, start ================================ */

  function startDunes() {
    var cv = document.querySelector("[data-dunes]");
    if (!cv || !window.Dune) return;
    var first = run.spots[run.ids[Math.min(run.picks.length, 4)]];
    try { dune = Dune.field(cv, { preset: "arcade", horizon: 0.42, bottom: 1.06, ridges: 46, step: 3.4, amp: 0.15, lift: 0.62, speed: 0.26, swell: 0.1,
      dot: 1, grain: 0.25, probs: first.mix, tall: { horizon: 0.5, ridges: 34, step: 3, amp: 0.12 } }, 24); } catch (e) { dune = null; }
    if (dune && !dune.set) dune = null;
  }

  document.addEventListener("keydown", function (e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
    if (view.mode === "spot" && !view.revealed && /^[1-4]$/.test(e.key)) {
      var card = view.cards[+e.key - 1];
      if (!card) return;
      e.preventDefault();
      card.focus({ preventScroll: true });
      onCard(card);
    } else if (view.mode === "spot" && view.revealed && (e.key === "Enter" || e.key === " ")) {
      if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return;
      e.preventDefault(); next();
    } else if (view.mode === "spot" && view.review >= 0 && e.key === "Escape") {
      next();
    }
  });
  window.addEventListener("popstate", boot);

  boot();
})();
