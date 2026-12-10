/* NashMax Daily 5: five Set 19 calls, the equilibrium after each, a receipt to share.

   Runs:   today's Daily (seed "d<n>", #001 on the epoch), a practice run (seed "p…", one free a day,
           unlimited in Pro preview), or a friend's seed from ?seed=… (&vs=… carries their result, &p=… the
           model pack they played when it wasn't the sample pool).
   Data:   NM_DAILY (daily-spots.js). With NASHMAX_CONFIG.dailyUrl set, today's five spots come from
           that JSON instead ({ version: 1, spots: [...] }, "{n}" in the URL is the daily number); a
           pack that fails validation is ignored and the sample pool plays. A run keeps the pack it
           started on: a model run saves its five spots, so a later outage never swaps in samples.
   State:  "nm.daily.v1", parsed defensively (NM_DAILY.parseStore). Every change is one serialized
           read-modify-write (see mutate): a Web Lock shared by every tab, around an IndexedDB transaction
           that holds the authoritative copy, mirrored to localStorage for the "storage" event that keeps
           open tabs in step. The screen re-renders from what the write committed, so two tabs never spend
           the free practice twice, overwrite an earlier answer, or replace a run already under way. */
(function () {
  "use strict";
  var D = window.NM_DAILY, NM = window.NM, UI = window.NMStitch && window.NMStitch.ui;
  if (!D || !NM || !UI) return;
  var CFG = NM.CFG || {};
  var REDUCED = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  var ICONS = NM.ROOT + "solvers/";
  var KEY = "nm.daily.v1", LOCK = "nm.daily.store", MODE_KEY = "nm.daily.boardMode";
  var SAMPLE = D.SAMPLE_PK;

  var stage = document.querySelector("[data-stage]");
  var titleEl = document.querySelector("[data-title]");
  var pipsEl = document.querySelector("[data-pips]");
  var liveEl = document.querySelector("[data-live]");
  var proDlg = document.querySelector("[data-pro]");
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

  /* ---- state: the calendar day is read fresh every time, never frozen at load ---- */
  function today() { return D.dayNumber(); }
  /* The localStorage mirror, for synchronous reads that only draw. With storage blocked or empty, the
     copy in memory is the truth. */
  function load() { var raw = NM.get("local", KEY); return raw == null && store ? store : D.parseStore(raw); }
  function persist(s) { NM.put("local", KEY, JSON.stringify(s)); }
  function own(map, k) { return map && Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; }

  /* Apply one change to the saved state, serialized against every other tab, and resolve with what fn
     returned once it is committed; `store` is then the committed state, which the caller renders from.
     fn reads and changes only the state it is handed, synchronously, and may be called again if the first
     backend fails. Order of preference:
       Web Lock "nm.daily.store" (one holder across all tabs) around
         an IndexedDB readwrite transaction: the authoritative copy, mirrored to localStorage afterwards;
         or, where IndexedDB won't open, a localStorage read-modify-write;
       no Web Locks (old browsers, some file: pages): the same steps, unlocked.
     Each copy carries a revision, and the newer of the two is the one changed. */
  function mutate(fn) {
    var go = function () {
      return idb().then(function (db) { return db ? viaIdb(db, fn).catch(function () { return viaLocal(fn); }) : viaLocal(fn); });
    };
    var p = null;
    try { if (navigator.locks && navigator.locks.request) p = navigator.locks.request(LOCK, go); } catch (e) { p = null; }
    return (p || go()).then(function (r) { store = r.store; return r.out; });
  }
  /* the authoritative state, read the same serialized way */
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
        // the first write here starts from the mirror; later, a mirror written by an unlocked fallback is newer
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
        var rq = indexedDB.open("nashmax-daily", 1);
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

  /* Doto text: each word holding a full stop keeps a round dot and never breaks */
  function dot(text) {
    return String(text).split(" ").map(function (w) { return /[.\-]/.test(w) ? '<span class="nw">' + NM.dotNum(w) + "</span>" : esc(w); }).join(" ");
  }
  /* σ stays lower case inside upper-case labels */
  function sig(text) { return esc(text).replace(/σ/g, '<span class="sig">σ</span>'); }
  function signed(x100) { return (x100 > 0 ? "+" : "") + (x100 / 100).toFixed(2); }
  function initials(name) {
    var w = String(name).replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2)).toUpperCase();
  }
  /* every glyph is a symbol inlined in the page, so icons draw even from disk (file:) */
  function use(id) { return '<svg class="ico" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  /* this page without its query: today's Daily (index.html when opened from disk) */
  function todayHref() { return location.pathname; }

  /* ================================ runs ================================ */

  function boot() {
    var q = new URLSearchParams(location.search);
    var seed = D.parseSeed(q.get("seed"));
    // a friend's result only means something next to the seed it was played on
    var vs = seed ? D.parseVs(q.get("vs")) : null;
    start(seed || "d" + today(), vs, vs ? D.parsePk(q.get("p")) || SAMPLE : null, !!seed);
  }

  /* notice: one line shown above the first spot, when this run replaced the one the player was looking at */
  function start(seed, vs, vsPk, pinned, notice) {
    clearTimers();
    var token = ++epoch, now = today();
    shownDay = now;
    store = load();
    var r = D.runFor(seed), saved = own(store.runs, seed);
    var mode = r.mode === "daily" ? (r.n === now ? "daily" : "past") : saved && saved.mode === "practice" ? "practice" : "seed";
    run = { seed: seed, mode: mode, n: r.n, ids: r.ids, vs: vs || null, vsPk: vsPk || null, pinned: !!pinned, notice: notice || "",
      source: "sample", pk: SAMPLE, pack: null, spots: Object.create(null), raw: Object.create(null), picks: [], at: null, end: false, start: 0, ready: false };
    var title = mode === "daily" || mode === "past" ? "Spot Check #" + pad3(r.n) : mode === "practice" ? "Practice" : "Challenge";
    titleEl.textContent = title;
    document.title = title + " · NashMax";
    // a run already under way keeps the spots it started on (its saved model pack, or the sample pool),
    // judged from the authoritative copy, not the mirror
    readStore().catch(function () { return load(); }).then(function () {
      if (token !== epoch) return null;
      var underway = own(store.runs, seed);
      return underway && underway.picks.length ? underway.raw || null : loadPack(run);
    }).then(function (pack) {
      if (token !== epoch) return;
      if (pack) { run.source = "model"; run.pack = pack; run.pk = D.packDigest(pack); run.ids = pack.map(function (s) { return s.id; }); }
      (pack || D.POOL).forEach(function (s) { if (run.ids.indexOf(s.id) >= 0 && !D.validateSpot(s).length) { run.raw[s.id] = s; run.spots[s.id] = D.derive(s); } });
      if (!run.ids.every(function (id) { return run.spots[id]; })) {
        stage.innerHTML = '<p class="stage__msg">These five spots could not be loaded. <a class="lnk" href="' + esc(todayHref()) + '" data-today>Play today’s Spot Check</a></p>';
        return;
      }
      var rec = own(store.runs, seed);
      if (matches(rec)) adopt(rec);
      run.ready = true;
      if (!dune) startDunes();
      resume();
      if (run.notice) say(run.notice);
      else if (mismatch()) say(mismatchText());
      // the solver link on a VOD spot needs pro_presets.json; fetch it now, off the critical path
      if (run.ids.some(function (id) { return run.spots[id].pro; })) presets();
    });
  }

  /* The solver's pro presets, fetched once in the background. null when missing, malformed or slower than
     15 s; a failed fetch is retried the next time it's asked for. */
  var presetsP = null;
  function presets() {
    if (!presetsP) {
      presetsP = new Promise(function (ok) {
        if (!window.fetch) { ok(null); return; }
        var ctl = window.AbortController ? new AbortController() : null;
        var t = setTimeout(function () { if (ctl) ctl.abort(); ok(null); }, 15000);
        fetch(NM.ROOT + "solvers/data/pro_presets.json", ctl ? { signal: ctl.signal } : {})
          .then(function (res) { return res.ok ? res.json() : null; })
          .then(function (j) { clearTimeout(t); ok(Array.isArray(j) ? j : null); }, function () { clearTimeout(t); ok(null); });
      });
      presetsP.then(function (list) { if (!list) presetsP = null; });
    }
    return presetsP;
  }
  /* p, or null once ms have passed */
  function within(p, ms) { return Promise.race([p, new Promise(function (ok) { setTimeout(function () { ok(null); }, ms); })]); }

  /* Live policy spots, when the training run publishes them. Anything malformed, late or unverifiable is
     ignored and the sample pool plays; a feed that fails never waits on the presets. */
  function loadPack(r) {
    if (!CFG.dailyUrl || !(r.mode === "daily" || r.mode === "past") || !window.fetch) return Promise.resolve(null);
    var url;
    try { url = new URL(String(CFG.dailyUrl).replace("{n}", r.n), NM.ROOT).href; } catch (e) { return Promise.resolve(null); }
    var ctl = window.AbortController ? new AbortController() : null;
    if (ctl) setTimeout(function () { ctl.abort(); }, 5000);
    var got = within(fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (res) { return res.ok ? res.json() : null; }).catch(function () { return null; }), 6000);
    return got.then(function (j) {
      if (!j) return null;
      // every pack has a VOD spot, and its preset must exist for "Inspect in Solvers" to open the right fight
      return within(presets(), 5000).then(function (list) {
        var errs = list ? D.validatePack(j, { presets: list }) : ["pro_presets.json unavailable within 5 s, so the VOD spot can't be checked"];
        if (errs.length) { console.warn("Spot Check: live pack rejected", errs); return null; }
        return j.spots;
      });
    });
  }

  /* ---- the saved run ---- */
  function matches(rec, r) { r = r || run; return !!rec && rec.pk === r.pk && rec.ids.join() === r.ids.join(); }
  function sizes(r) { r = r || run; return r.ids.map(function (id) { return r.spots[id].choices.length; }); }
  function adopt(rec) {
    run.picks = D.pickPrefix(rec.picks, sizes());
    run.at = rec.at != null && rec.at <= run.picks.length ? rec.at : null;
    run.end = rec.end && run.picks.length >= 5;
    run.start = rec.start || 0;
  }
  /* Save one answer, inside one serialized write, and resolve with what was committed:
       "ok"     saved; r.picks now ends with it
       "taken"  another tab answered this spot first (or the saved answers ran ahead); r.picks is what's saved
       "stale"  this seed already has a run under way on other spots (another tab's model pack, or the
                sample pool): that run is the real one, nothing was written, and the caller reopens it
     The fifth answer saves completion and, when it's due, the streak. */
  function answer(r, i, ci) {
    var day = today();
    return mutate(function (s) {
      var rec = own(s.runs, r.seed);
      if (rec && !matches(rec, r)) {
        if (D.pickPrefix(rec.picks).length) return { status: "stale" };
        rec = null;                                     // nothing answered on it yet: replace it
      }
      if (!rec) {
        rec = { ids: r.ids.slice(), picks: [], mode: r.mode === "past" ? "daily" : r.mode, n: r.n, pk: r.pk, at: null, end: false, credit: 0, start: 0 };
        if (r.pack) rec.raw = r.pack;
        s.runs[r.seed] = rec;
      }
      var have = D.pickPrefix(rec.picks, sizes(r)), base;
      if (have.length > i) return { status: "taken", picks: have, start: rec.start };
      if (have.length === i) base = have;
      // the saved copy is behind this tab (its storage was cleared): restore this tab's answers if they agree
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
  /* A Daily earns its own streak day when its first answer came on that day (D.streakEligible), however
     and whenever it is finished; bumpStreak ignores repeats. */
  function creditDaily(s, rec) {
    if (!D.streakEligible(rec) || D.pickPrefix(rec.picks).length < 5) return;
    rec.credit = rec.n;
    s.streak = D.bumpStreak(s.streak, rec.n);
  }
  /* A finished Daily restored from an earlier visit (say, reloaded before "See results") gets its credit now. */
  function reconcile() {
    var r = run;
    if (r.picks.length < 5 || !(r.mode === "daily" || r.mode === "past")) return Promise.resolve();
    return mutate(function (s) { var rec = own(s.runs, r.seed); if (matches(rec, r)) creditDaily(s, rec); }).catch(function () {});
  }
  /* The streak count to show for this run: only a Daily that counts toward it shows one. */
  function streakShown() { var rec = own(store.runs, run.seed); return matches(rec) && D.streakEligible(rec) ? store.streak.count : null; }
  /* Where the player is: the spot on screen, and whether the receipt has been seen. */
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
  /* yesterday's Daily, untouched, in a tab that isn't pinned to it: today's replaces it */
  function expired() {
    if (!run || !run.ready || run.mode !== "daily" || run.pinned || run.picks.length || run.n >= today()) return false;
    var rec = own(store.runs, run.seed);
    return !(rec && rec.picks.length);
  }
  function rollover() {
    var d = today();
    start("d" + d, null, null, false, "A new day began: today’s Spot Check #" + pad3(d) + " is live, so this is its first spot.");
  }
  function mismatch() { return !!run.vs && run.vsPk !== run.pk; }
  function mismatchText() {
    var name = function (pk) { return pk === SAMPLE ? "the sample spots" : "model pack " + pk; };
    return "Your friend played " + name(run.vsPk) + "; you have " + name(run.pk) + ". Their result is shown, but it isn't a like-for-like comparison.";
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
  function augGlyph(a) {
    return '<svg class="ag ag--' + a.tier + '" viewBox="0 0 40 44" aria-hidden="true"><polygon class="ag__core" points="20,8 33,15.5 33,28.5 20,36 7,28.5 7,15.5"/>' +
      '<polygon class="ag__edge" points="20,2 38,12.5 38,31.5 20,42 2,31.5 2,12.5"/><text x="20" y="26.4" text-anchor="middle">' + esc(initials(a.name)) + "</text></svg>";
  }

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
  /* a trait summon (Beach Pop's instruments, Rock's Infernal Idol…) where the VOD board had it */
  function summonHtml(m, i) {
    return '<button type="button" class="u u--summon" data-summon="' + i + '" aria-expanded="false" aria-label="' + esc(m.name + ", " + m.trait + " summon") + '"' + at(m.slot) + ">" +
      '<span class="u__ring"><span class="mono" aria-hidden="true">' + esc(initials(m.name)) + "</span></span></button>";
  }

  /* ---- whose board is on screen: yours, or the lobby opponent being scouted ---- */
  function subject(d) { return d.lobby && view.scout >= 0 && d.lobby[view.scout] ? d.lobby[view.scout] : d.me; }
  function ownedIds(p) { var o = {}; p.board.concat(p.champBench).forEach(function (u) { o[u.champ.id] = 1; }); return o; }
  /* copies held of each champion (a 2★ is three copies, a 3★ nine), for the shop's owned-copy pips */
  function ownedCopies(p) {
    var o = {};
    p.board.concat(p.champBench).forEach(function (u) { o[u.champ.id] = (o[u.champ.id] || 0) + (u.star === 3 ? 9 : u.star === 2 ? 3 : 1); });
    return o;
  }
  /* champions this player holds that you hold too: the contested ones */
  function shared(d, p) {
    if (p.you) return [];
    var mine = ownedIds(d.me), seen = {}, out = [];
    p.board.concat(p.champBench).forEach(function (u) { if (mine[u.champ.id] && !seen[u.champ.id]) { seen[u.champ.id] = 1; out.push(u.champ); } });
    return out;
  }
  function traitName(t) { var row = D.CATALOG.traits[t]; return row ? row[0] : ""; }
  /* a player's scoreboard portrait: their carry (most stars, then cost, then items) */
  function carryIcon(p) {
    var best = null, score = -1;
    p.board.forEach(function (u) { var v = u.star * 100 + Math.min(u.champ.cost, 6) * 10 + u.items.length; if (v > score) { score = v; best = u; } });
    return best ? best.champ.icon : null;
  }
  function lobbyPlayers(d) {
    var s = subject(d);
    return (d.lobby || [d.me]).map(function (p) {
      // your own row is a copy of d.me under the lobby name, so match it by p.you, not by identity
      return { name: p.name, hp: p.hp, lvl: p.lvl, you: p.you, fight: p.fight, out: p.out, on: s.you ? !!p.you : p === s, shared: shared(d, p).length, icon: carryIcon(p) };
    });
  }

  /* Everything drawn over the arena, where the game client puts it: the stage pill, who you're scouting
     (or fighting), the board cap on the floor, augments + item rack + traits down the left, the lobby
     scoreboard down the right. */
  function overlayHtml(d) {
    var s = subject(d), useStitch = boardMode === "stitch" && !!window.NMStitch, banner = "";
    if (!s.you) {
      banner = '<div class="tscout" role="status"><span class="tscout__dot" aria-hidden="true"></span><span class="tscout__t">Scouting <b>' + esc(s.name) + "</b>" +
        '<span class="tscout__m"> · Lv ' + s.lvl + (s.hp != null ? " · " + s.hp + " HP" : "") + (s.fight ? " · this fight" : "") + "</span></span>" +
        '<button type="button" class="tscout__home" data-home>' + UI.glyph("back") + "Your board</button></div>";
    }
    var cap = s.cap != null ? s.cap : s.lvl, over = s.board.length > cap;
    // a VOD fight names the opponent across the arena in the stage pill, where the client shows it
    return UI.stagePill(d.stage, "Planning", s.you && d.fight && useStitch ? d.fight.name : "") + banner +
      '<div class="tcap' + (over ? " is-over" : "") + '" role="img" aria-label="' + esc("Board " + s.board.length + " of " + cap + " units" + (cap > s.lvl ? ", team size " + s.lvl + " plus " + (cap - s.lvl) : "")) + '"><b>' + s.board.length + "</b>/" + cap + "</div>" +
      UI.leftRail({ augs: s.augs, items: s.bench, traits: s.strip, iconsRoot: ICONS }) +
      '<div class="tright">' + UI.lobbyRail(lobbyPlayers(d), { iconsRoot: ICONS, inert: !d.lobby }) + "</div>";
  }
  /* the bottom control bar: level and XP, shop odds, gold, streak, Buy XP / Reroll and the shop
     (scouting an opponent, the shop's place shows the champions you both hold) */
  function barHtml(d) {
    var s = subject(d);
    return UI.controlBar({ lvl: s.lvl, xp: s.xp, xpMax: D.XP_TO_NEXT[s.lvl], gold: s.gold, streak: s.streak, odds: s.odds, iconsRoot: ICONS,
      shop: s.you ? d.shop : null, contested: s.you ? null : shared(d, s), owned: s.you ? ownedCopies(d.me) : null, traitName: traitName,
      augs: s.augs, items: s.bench });
  }

  function chip(u, cls) {
    var stars = "";
    for (var k = 0; k < u.star; k++) stars += "<i></i>";
    return '<span class="bslot is-full' + (cls || "") + '" data-cost="' + u.champ.cost + '" title="' + esc(u.champ.name + " " + u.star + "★") + '">' + img(u.champ.icon, u.champ.name) +
      '<span class="bslot__st" data-star="' + u.star + '" aria-hidden="true">' + stars + '</span><span class="sr">' + esc(u.champ.name + ", " + u.star + "-star") + "</span></span>";
  }
  /* Arcade Hex: the dotted board and the nine bench tiles, inside the same game screen */
  function arcadeHtml(d, s) {
    var mine = s.you ? null : ownedIds(d.me), slots = [];
    for (var b = 0; b < 9; b++) slots.push('<span class="bslot" aria-hidden="true"></span>');
    s.champBench.forEach(function (u) { slots[u.slot] = chip(u, mine && mine[u.champ.id] ? " is-shared" : ""); });
    return '<div class="arc"><div class="board__grid" data-board>' + HEXES + s.board.map(unitHtml).join("") + s.summons.map(summonHtml).join("") + "</div></div>" +
      '<div class="arc__bench" role="list" aria-label="Champion bench, ' + s.champBench.length + ' of 9">' + slots.map(function (x) { return '<span role="listitem">' + x + "</span>"; }).join("") + "</div>";
  }

  /* what the stitched arena draws: the subject's hexes and bench, plus (on your own board in a VOD spot)
     the opponent you're fighting on the far half */
  function stitchState(d, s) {
    return { board: s.board, champBench: s.champBench, summons: s.summons, spotlight: s.spotlight,
      opp: s.you && d.fight ? { board: d.fight.board, summons: d.fight.summons, spotlight: d.fight.spotlight } : null };
  }

  function panelHtml(d) {
    var useStitch = boardMode === "stitch" && !!window.NMStitch;
    var s = subject(d);
    var src = run.source === "model" ? '<span class="lbl is-src is-model">Model · Set 19</span>' : '<span class="lbl is-src">Sample · Set 19</span>';
    var who = d.pro ? '<span class="lbl">Board from the VOD · ' + esc(d.pro.player) + " · " + esc(d.stage) + (d.lobby ? " · bench, shop and lobby are sample" : "") + "</span>" : '<span class="lbl">Patch 19.1c</span>';
    var toggle = window.NMStitch
      ? '<div class="bmode" role="group" aria-label="Board view">' +
          '<button type="button" class="bmode__btn" data-bmode="stitch" aria-pressed="' + (useStitch ? "true" : "false") + '">TFT Board</button>' +
          '<button type="button" class="bmode__btn" data-bmode="arcade" aria-pressed="' + (useStitch ? "false" : "true") + '">Arcade Hex</button></div>'
      : "";
    var keys = d.lobby ? '<span class="lbl tftp__keys" aria-hidden="true"><kbd>[</kbd><kbd>]</kbd> scout · <kbd>⇧1–8</kbd> player · <kbd>Esc</kbd> back</span>' : "";
    var sand = window.NMStitch ? '<a class="lnk panel__sand" href="./sandbox.html">Board sandbox</a>' : "";
    return '<section class="panel tftp' + (s.you ? "" : " is-scout") + '" aria-label="Board" data-panel>' +
      '<div class="tft' + (s.you ? "" : " is-scout") + '" data-tft>' +
        '<div class="tft__view"><div class="tft__arena ' + (useStitch ? "is-stitch" : "is-arcade") + '" data-board-wrap></div>' +
        '<div class="tft__hud" data-hud>' + overlayHtml(d) + "</div></div>" +
        '<div class="tft__bar" data-bar>' + barHtml(d) + "</div>" +
      "</div>" +
      '<div class="panel__foot"><span class="panel__meta">' + src + who + '</span><span class="panel__meta">' + keys + toggle + sand + "</span></div></section>";
  }

  function destroyStitch() {
    if (stitchCtl) { stitchCtl.destroy(); stitchCtl = null; }
  }

  function mountBoard(scope, d) {
    destroyStitch();
    if (hideTip) { hideTip(); hideTip = null; }
    var wrap = scope.querySelector("[data-board-wrap]");
    if (!wrap) return;
    var s = subject(d);
    var useStitch = boardMode === "stitch" && !!window.NMStitch;
    wrap.className = "tft__arena " + (useStitch ? "is-stitch" : "is-arcade");
    Array.prototype.forEach.call(scope.querySelectorAll("[data-bmode]"), function (btn) {
      btn.setAttribute("aria-pressed", btn.dataset.bmode === (useStitch ? "stitch" : "arcade") ? "true" : "false");
    });
    if (useStitch) {
      wrap.innerHTML = '<div class="board__stitch" data-stitch></div>';
      var label = (s.you ? "Your board" : s.name + "'s board") + ": " + s.board.length + " units, bench " + s.champBench.length + " of 9" +
        (s.you && d.fight ? ". Across the arena: " + d.fight.name + "'s board" : "");
      stitchCtl = window.NMStitch.render(wrap.querySelector("[data-stitch]"), stitchState(d, s), {
        editable: false,
        enemy: !s.you,
        ariaLabel: label,
        onError: function () {
          // Graceful fallback to Arcade Hex (e.g. when opened directly via file: URL)
          if (view.mode !== "spot" || view.d !== d) return;
          boardMode = "arcade";
          paintScreen(scope, d);
        },
      });
    } else {
      wrap.innerHTML = arcadeHtml(d, s);
      wireBoard(wrap.querySelector("[data-board]"), s);
    }
  }
  /* redraw the whole game screen for the current subject */
  function paintScreen(scope, d) {
    var s = subject(d);
    var panel = scope.querySelector("[data-panel]"), tft = scope.querySelector("[data-tft]");
    if (!panel || !tft) return;
    if (tipsCtl) tipsCtl.hide();
    panel.classList.toggle("is-scout", !s.you);
    tft.classList.toggle("is-scout", !s.you);
    scope.querySelector("[data-hud]").innerHTML = overlayHtml(d);
    scope.querySelector("[data-bar]").innerHTML = barHtml(d);
    if (UI.fitRails) UI.fitRails(tft);
    mountBoard(scope, d);
  }

  /* Switch the screen to lobby player i (-1 or yourself: your own board). */
  function scout(i, focusHome) {
    var d = view.d;
    if (view.mode !== "spot" || !d || !d.lobby) return;
    var p = d.lobby[i];
    if (p && p.out) return;                 // an eliminated player has no board to scout
    var next = !p || p.you ? -1 : i;
    if (next === view.scout) return;
    var inLobby = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest(".tlobby"));
    view.scout = next;
    var s = subject(d), el = view.el;
    paintScreen(el, d);
    var focusEl = focusHome ? el.querySelector(".tlp.is-you") : inLobby ? el.querySelector('.tlp[data-scout="' + (next >= 0 ? next : youAt(d)) + '"]') || el.querySelector(".tlp.is-you") : null;
    if (!focusEl && !s.you && document.activeElement === document.body) focusEl = el.querySelector("[data-home]");
    if (focusEl) focusEl.focus({ preventScroll: true });
    say(s.you ? "Back on your board." : "Scouting " + s.name + ": level " + s.lvl + (s.hp != null ? ", " + s.hp + " HP" : "") + ", " + s.board.length + " units, " + s.champBench.length + " on the bench.");
  }
  function youAt(d) { for (var i = 0; i < d.lobby.length; i++) if (d.lobby[i].you) return i; return -1; }
  /* [ and ]: the previous or next player still in the game, wrapping through your own board */
  function cycleScout(dir) {
    var d = view.d;
    if (!d || !d.lobby) return;
    var n = d.lobby.length, cur = view.scout >= 0 ? view.scout : youAt(d);
    for (var k = 1; k <= n; k++) {
      var j = ((cur + dir * k) % n + n) % n;
      if (!d.lobby[j].out) { scout(j); return; }
    }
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
    tft.addEventListener("click", function (e) {
      var t = e.target && e.target.closest ? e.target : null;
      if (!t) return;
      var home = t.closest("[data-home]"), row = t.closest("[data-scout]");
      if (home) scout(-1, true);
      else if (row && !row.disabled) scout(+row.dataset.scout);
    });
  }

  /* ================================ choices ================================ */

  function icoHtml(ic) {
    if (!ic) return '<span class="g">' + use("g-position") + "</span>";
    if (ic.t === "aug") return augGlyph(D.aug(ic.k));
    if (ic.t === "item") return ic.k.map(function (k) { var it = D.item(k); return img(it.icon, it.name, "it"); }).join("");
    if (ic.t === "champ") { var c = D.champ(ic.k); return '<span class="pc" data-cost="' + c.cost + '">' + img(c.icon, c.name) + "</span>"; }
    return '<span class="g">' + use("g-" + ic.k) + "</span>";
  }

  function choicesHtml(d, order) {
    return '<div class="choices" role="group" aria-labelledby="spot-q">' + order.map(function (ci, pos) {
      var c = d.choices[ci];
      return '<button type="button" class="ch" data-ch="' + ci + '" style="--i:' + pos + '">' +
        '<span class="ch__key" aria-hidden="true">' + (pos + 1) + "</span>" +
        '<span class="ch__ico" aria-hidden="true">' + icoHtml(c.icon) + "</span>" +
        '<span class="ch__txt"><span class="ch__label">' + esc(c.label) + '</span><span class="ch__detail">' + esc(c.detail) + "</span></span>" +
        '<span class="ch__res" aria-hidden="true"><span class="ch__resin"><span class="ch__bar" style="--p:' + c.nash + '"><i></i></span>' +
        '<span class="ch__pct dotnum"></span><span class="ch__tags"></span></span></span></button>';
    }).join("") + "</div>";
  }

  function renderSpot(i, review) {
    clearTimers();
    destroyStitch();
    var id = run.ids[i], d = run.spots[id];
    var order = D.choiceOrder(run.seed, run.raw[id]);
    view = { mode: "spot", at: i, review: review ? i : -1, locked: run.picks[i] != null, revealed: false, d: d, order: order, inspect: -1, scout: -1 };
    if (!review) place({ at: i });
    var note = (run.notice ? '<p class="note lbl" role="status">' + esc(run.notice) + "</p>" : "") +
      (mismatch() ? '<p class="note lbl" role="status">' + esc(mismatchText()) + "</p>" : "");
    run.notice = "";
    stage.innerHTML = note + '<article class="spot" data-spot><h2 class="spot__q" id="spot-q" tabindex="-1">' + dot(d.q) + "</h2>" + panelHtml(d) + choicesHtml(d, order) + "</article>";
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
    if (view.revealed) { inspect(ci, true); return; }
    if (view.locked) return;
    // a tab left open on yesterday's untouched Daily across midnight: answer today's, not that one
    if (expired()) { rollover(); return; }
    var i = view.at, r = run, v = view, t0 = Date.now();
    v.locked = true;
    card.classList.add("is-picked");
    v.el.classList.add("is-locking");
    answer(r, i, ci).then(function (status) {
      if (run !== r || view !== v) return;            // the player has moved on; the answer still saved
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
    var d = view.d, i = view.at, pick = run.picks[i], c = d.choices[pick], v = D.verdict(d, pick);
    view.revealed = true;
    view.el.classList.remove("is-locking");
    view.el.classList.add("is-revealed");
    view.cards.forEach(function (card) {
      var ch = d.choices[+card.dataset.ch], tags = "";
      card.classList.toggle("is-opt", ch.isOptimal);
      card.classList.toggle("is-alt", ch.isOptimal && !ch.isTop);
      card.classList.toggle("is-picked", ch.i === pick);
      card.setAttribute("aria-pressed", ch.i === pick ? "true" : "false");
      card.setAttribute("aria-label", ch.label + ". σ* plays it " + ch.nash + " percent. Average placement " + ch.avp.toFixed(2) + ". Show its placement odds.");
      if (ch.i === pick) tags += '<span class="ch__stamp" data-v="' + v + '">' + D.VERDICTS[v].word + '</span><span class="ch__delta' + (ch.delta100 === 0 ? " is-zero" : "") + '">' + signed(ch.delta100) + " AVP vs best line</span>";
      if (ch.isOptimal) tags += '<span class="ch__mark lbl' + (ch.isTop ? "" : " is-mix") + '">' + sig(d.mixed ? "σ* mixed" : "σ* best") + "</span>";
      card.querySelector(".ch__tags").innerHTML = tags;
      count(card.querySelector(".ch__pct"), 0, ch.nash, { suffix: "%", dur: 900, delay: 80 + (+card.style.getPropertyValue("--i")) * 70 });
    });
    renderPips();
    ignite(i);

    var last = view.review < 0 && run.picks.length >= 5 && i === 4;
    var nextLabel = view.review >= 0 ? "Back to results" : run.picks.length >= 5 ? "See results" : "Next spot";
    var acts = '<button type="button" class="btn btn--go" data-next>' + nextLabel + '<kbd aria-hidden="true">↵</kbd></button>';
    if (d.pro) {
      // no href until the exact fight is encoded, so an early tap can't open the solver's default board
      acts += '<a class="btn btn--ghost" data-solve aria-disabled="true">Inspect in Solvers' + use("i-arrow") + "</a>";
      if (d.pro.vod) acts += '<a class="lnk" href="' + esc(d.pro.vod) + '" target="_blank" rel="noopener">Watch the VOD' + use("i-out") + "</a>";
    }
    var cols = "";
    for (var k = 0; k < 8; k++) {
      var dots = "";
      for (var r = 0; r < 10; r++) dots += '<i style="--r:' + r + '"></i>';
      cols += '<div class="dcol" style="--c:' + k + '"><span class="dcol__dots">' + dots + '<b class="dcol__tick" style="--h:0"></b></span><span class="dcol__n">' + (k + 1) + '</span><span class="dcol__p">0%</span></div>';
    }
    var src = run.source === "model" ? "Model odds" : "Sample odds";
    var panel = document.createElement("section");
    panel.className = "reveal";
    panel.setAttribute("aria-label", "Result");
    panel.innerHTML =
      '<div class="rv__head"><span class="lbl rv__which" data-which></span><span class="lbl rv__key"><i aria-hidden="true"></i>' + sig("σ* top line") + '</span></div>' +
      '<div class="dist" data-dist role="img">' + cols + "</div>" +
      '<dl class="rv__odds"><div><dt class="lbl">AVP</dt><dd class="dotnum" data-o="avp">–</dd></div><div><dt class="lbl">Top 4</dt><dd class="dotnum" data-o="top4">–</dd></div><div><dt class="lbl">1st</dt><dd class="dotnum" data-o="first">–</dd></div></dl>' +
      '<p class="rv__why"><span class="lbl" data-why-h></span><span data-why></span></p>' +
      '<p class="lbl">' + src + " · Set 19 · 1st to 8th</p>" +
      '<div class="rv__act">' + acts + "</div>";
    view.el.appendChild(panel);
    view.panel = panel;
    panel.querySelector("[data-next]").addEventListener("click", next);
    if (d.pro) solverLink(d.pro.preset, panel.querySelector("[data-solve]"));
    inspect(pick, false);
    if (dune) dune.set({ probs: c.probs });

    say(D.VERDICTS[v].word + ". " + (c.delta100 === 0 ? "No average placement lost against the best line." : signed(c.delta100) + " average placement against the best line.") + " σ* plays " + c.label + " " + c.nash + " percent.");
    var nextBtn = panel.querySelector("[data-next]");
    later(function () {
      nextBtn.focus({ preventScroll: true });
      var rr = panel.getBoundingClientRect();
      if (rr.top > innerHeight - 120) panel.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "nearest" });
    }, REDUCED ? 0 : 750);
    if (last) say("Last spot done. " + D.VERDICTS[v].word + ".");
  }

  /* Show one line's 1st-8th odds; the top σ* line stays marked as ticks for comparison. */
  function inspect(ci, fromTap) {
    var d = view.d, c = d.choices[ci], top = d.choices[d.top], p = view.panel;
    if (!p) return;
    view.inspect = ci;
    view.cards.forEach(function (card) { card.setAttribute("aria-pressed", +card.dataset.ch === ci ? "true" : "false"); });
    var mine = ci === run.picks[view.at];
    p.querySelector("[data-which]").textContent = (mine ? "Your line" : "Line") + " · " + c.label;
    var scale = Math.max.apply(null, c.probs.concat(top.probs));
    Array.prototype.forEach.call(p.querySelectorAll(".dcol"), function (col, k) {
      var n = c.probs[k] > 0 ? Math.max(1, Math.round(c.probs[k] / scale * 10)) : 0;
      Array.prototype.forEach.call(col.querySelectorAll("i"), function (dotEl, r) { dotEl.classList.toggle("on", 9 - r < n); });
      var tk = col.querySelector(".dcol__tick");
      // a placement σ*'s top line never reaches gets no tick, rather than one parked on the first row
      tk.hidden = top.probs[k] === 0;
      if (!tk.hidden) tk.style.setProperty("--h", Math.max(1, Math.round(top.probs[k] / scale * 10)));
      col.querySelector(".dcol__p").textContent = c.probs[k] + "%";
    });
    p.querySelector("[data-dist]").setAttribute("aria-label", "Placement odds for " + c.label + ": " + c.probs.map(function (x, k) { return ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"][k] + " " + x + "%"; }).join(", "));
    var o = function (k) { return p.querySelector('[data-o="' + k + '"]'); };
    count(o("avp"), fromTap && view.lastAvp != null ? view.lastAvp : 0, c.avp, { dec: 2, dur: 700 });
    view.lastAvp = c.avp;
    count(o("top4"), 0, c.top4, { suffix: "%", dur: 700 });
    count(o("first"), 0, c.first, { suffix: "%", dur: 700 });
    p.querySelector("[data-why-h]").innerHTML = sig(c.nash > 0 ? "Why σ* plays it " + c.nash + "%" : "Why σ* never plays it");
    p.querySelector("[data-why]").textContent = c.why;
    if (fromTap && dune) dune.set({ probs: c.probs });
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

  /* numbers that roll: Doto, round dots, tabular */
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

  /* unit readouts: mouse hover and keyboard focus show; a tap or click toggles. A tap also focuses the
     button, so focus that comes from a pointer is ignored, or the tap would open it and close it at once. */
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
        if (via === "mouse") show(btn);                   // the hover already opened it; a click keeps it open
        else if (owner === btn) hide(); else show(btn);   // a tap, or Enter and Space, toggles
      });
    });
  }
  document.addEventListener("pointerdown", function (e) { if (hideTip && !(e.target.closest && e.target.closest(".u, .tip"))) hideTip(); }, { passive: true });

  /* a portrait or item that fails to load becomes a disc of cost-coloured dots with initials */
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
    var verdicts = [], loss100 = 0;
    run.picks.forEach(function (p, i) { var d = run.spots[run.ids[i]]; verdicts.push(D.verdict(d, p)); loss100 += d.choices[p].delta100; });
    var score = verdicts.filter(function (v) { return v === "opt" || v === "mix"; }).length;
    return { verdicts: verdicts, loss100: loss100, score: score };
  }
  function runTitle() { return run.mode === "daily" || run.mode === "past" ? "SPOT CHECK #" + pad3(run.n) : run.mode === "practice" ? "PRACTICE" : "CHALLENGE"; }
  /* Where shared links point. A friend can't open a file on this disk, a localhost, LAN or tailnet
     address, so those use the public site; a real deployment uses its own root, which carries any GitHub
     Pages project path (owner.github.io/project/). */
  var BRAND = CFG.displayHost || "nashmax.com";
  function privateHost(h) {
    return h.indexOf(".") < 0 || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0$|\[)/.test(h) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) || /\.(local|localhost|internal|ts\.net)$/.test(h);
  }
  function siteBase() {
    var root = new URL(NM.ROOT);
    return !/^https?:$/.test(root.protocol) || privateHost(root.hostname) ? "https://" + BRAND + "/" : root.href;
  }
  /* The same place without the scheme, for the text receipt and the card: the brand host for a root
     deployment (or a stand-in public address), the real host and path for a project-path deployment. */
  function displayBase() {
    var b = new URL(siteBase());
    return b.pathname === "/" ? BRAND + "/" : b.host + b.pathname;
  }
  /* The link a friend opens. */
  function shareUrl(withVs) {
    var res = results(), u = new URL("spot-check/", siteBase());
    u.searchParams.set("seed", run.seed);
    if (withVs) u.searchParams.set("vs", D.encodeVs(res.verdicts, res.loss100));
    if (run.pk !== SAMPLE) u.searchParams.set("p", run.pk);
    return u.href;
  }
  /* The address printed in the text receipt. */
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
    var stats = '<div style="--i:0"><dt class="lbl">AVP lost vs best line</dt><dd class="dotnum" data-loss>' + dot(signed(res.loss100)) + "</dd></div>";
    if (daily || run.mode === "past") stats += '<div style="--i:1"><dt class="lbl">Day streak</dt><dd class="dotnum" data-streak>' + (st == null ? "–" : st) + "</dd></div>";
    var duel = "";
    if (run.vs) {
      var them = run.vs.loss100, mine = res.loss100, fair = !mismatch();
      stats += '<div style="--i:2" class="' + (!fair ? "" : mine < them ? "is-win" : mine > them ? "is-loss" : "") + '"><dt class="lbl">Your friend vs best line</dt><dd class="dotnum">' + dot(signed(them)) + "</dd></div>";
      duel = '<p class="lbl" role="status">' + (!fair ? esc(mismatchText())
        : (mine < them ? "You win by " + ((them - mine) / 100).toFixed(2) + " AVP" : mine > them ? "Your friend wins by " + ((mine - them) / 100).toFixed(2) + " AVP" : "Dead even") +
          " · " + run.vs.verdicts.map(function (v) { return D.VERDICTS[v].word; }).join(", ")) + "</p>";
    }
    var orbs = run.ids.map(function (id, i) {
      var v = res.verdicts[i], d = run.spots[id];
      return '<li><button type="button" class="orb" data-orb="' + i + '" data-v="' + v + '" style="--i:' + i + '" aria-label="Review spot ' + (i + 1) + ", " + esc(d.stage) + ": " + D.VERDICTS[v].word + '">' +
        '<span class="orb__dot">' + (i + 1) + '</span><span class="lbl">' + esc(d.stage) + "</span></button></li>";
    }).join("");
    stage.innerHTML =
      '<article class="end" aria-labelledby="end-score">' +
      '<h2 class="end__score" id="end-score" tabindex="-1"><span class="end__n" data-roll>' + (fresh && !REDUCED ? 0 : res.score) + '/5</span><span class="end__w">Optimal</span></h2>' +
      '<dl class="end__stats">' + stats + "</dl>" + duel +
      '<ol class="orbs" aria-label="Your five spots">' + orbs + "</ol>" +
      '<p class="lbl">' + (run.source === "model" ? "Model" : "Sample") + " · Set 19 · tap a spot to review it</p>" +
      '<div class="end__act">' +
      '<button type="button" class="btn btn--go" data-act="copy">' + use("i-copy") + "<span>Copy result</span></button>" +
      '<button type="button" class="btn btn--ghost" data-act="save">' + use("i-save") + "<span>Save card</span></button>" +
      '<button type="button" class="btn btn--ghost" data-act="duel">' + use("i-duel") + "<span>Challenge a friend</span></button></div>" +
      '<button type="button" class="lnk end__wide" data-act="wide">Save the wide card, 1200 × 630</button>' +
      '<div class="end__out" data-out hidden><p data-out-msg></p><textarea readonly rows="4" data-out-text aria-label="Text to copy"></textarea></div>' +
      (daily ? '<p class="lbl end__next" data-next-daily>Next Spot Check in <b data-countdown>–</b></p>' : '<a class="lnk" href="' + esc(todayHref()) + '" data-today>Play today’s Spot Check' + use("i-arrow") + "</a>") +
      practiceHtml() + "</article>";
    renderPips();
    var el = stage.firstChild;
    if (fresh) {
      count(el.querySelector("[data-roll]"), 0, res.score, { suffix: "/5", dur: 900, delay: 120 });
      count(el.querySelector("[data-loss]"), 0, res.loss100 / 100, { dec: 2, signed: true, dur: 1100, delay: 260 });
      say("Five of five complete. " + res.score + " of 5 in σ*. " + signed(res.loss100) + " average placement lost against the best line.");
    }
    el.querySelector(".end__score").focus({ preventScroll: true });
    Array.prototype.forEach.call(el.querySelectorAll("[data-orb]"), function (b) {
      b.addEventListener("click", function () { var i = +b.dataset.orb; glide(function () { renderSpot(i, true); }); });
    });
    Array.prototype.forEach.call(el.querySelectorAll("[data-act]"), function (b) { b.addEventListener("click", function () { act(b.dataset.act, b); }); });
    wirePractice(el);
    if (daily) startCountdown(el.querySelector("[data-countdown]"));
    if (dune) {
      var avg = [0, 0, 0, 0, 0, 0, 0, 0];
      run.picks.forEach(function (p, i) { run.spots[run.ids[i]].choices[p].probs.forEach(function (x, k) { avg[k] += x / 5; }); });
      dune.set({ probs: avg, swell: 0.2 });
    }
  }

  /* Counts down to the midnight that ends the Daily on screen, not to "now + 1 day", so a tab left
     open overnight shows that today's new Daily is ready. */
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
        if (row) row.outerHTML = '<a class="btn btn--go end__ready" href="' + esc(todayHref()) + '" data-today>Today’s new Spot Check is ready' + use("i-arrow") + "</a>";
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

  /* ---- the three actions ---- */
  function act(kind, btn) {
    var res = results();
    if (kind === "copy") {
      copy(D.receiptText({ title: runTitle(), source: run.source, verdicts: res.verdicts, loss100: res.loss100, url: textUrl() }), btn, "Copied", "Copy is blocked in this browser. Select the result below and copy it.");
    } else if (kind === "duel") {
      var url = shareUrl(true);
      var text = "Same five Set 19 spots (" + (run.source === "model" ? "model" : "sample") + " odds). I lost " + signed(res.loss100) + " AVP vs the best line. Beat it:";
      if (navigator.share && matchMedia("(pointer: coarse)").matches) {
        navigator.share({ title: "NashMax Spot Check", text: text, url: url }).then(function () { flash(btn, "Sent"); }).catch(function () {});
      } else {
        copy(text + " " + url, btn, "Link copied", "Send this. Your friend plays the same five spots and sees your score against theirs.", true);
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

  /* ---- practice and the Pro preview ---- */
  function canPractice(s) { var d = today(); return s.pro || s.practice.day !== d || s.practice.used < 1; }
  function practiceHtml() {
    var free = canPractice(store);
    var copyTxt = store.pro ? "Pro preview is on: play as many practice runs as you like, each with its own seed."
      : free ? "Five more Set 19 spots, none from today’s Spot Check. One free run a day."
      : "Today’s free run is used. The next one comes with tomorrow’s Spot Check.";
    return '<div class="tile tile--s practice"><div><p class="practice__t">Practice run</p><p class="practice__d">' + copyTxt + "</p></div>" +
      '<div class="practice__go">' + (store.pro || free ? '<button type="button" class="btn btn--go" data-practice>Play a practice run</button>' : "") + "</div>" +
      '<div class="practice__mode"><span class="lbl">Mode · <b>' + (store.pro ? "Pro preview" : "Free") + '</b></span><button type="button" class="lnk" data-pro-open>' +
      (store.pro ? "Switch back to Free" : "Unlimited practice · Pro preview") + "</button></div></div>";
  }
  function wirePractice(scope) {
    var go = scope.querySelector("[data-practice]"), open = scope.querySelector("[data-pro-open]");
    if (go) go.addEventListener("click", startPractice);
    if (open) open.addEventListener("click", openPro);
  }
  function refreshPractice() {
    var old = stage.querySelector(".practice");
    if (!old) return;
    var wrap = document.createElement("div");
    wrap.innerHTML = practiceHtml();
    var fresh = wrap.firstChild;
    var had = old.contains(document.activeElement) && document.activeElement.hasAttribute("data-pro-open");
    old.replaceWith(fresh);
    wirePractice(fresh);
    if (had) fresh.querySelector("[data-pro-open]").focus({ preventScroll: true });
  }
  /* The free run is claimed against the quota as saved right now, so a second tab can't claim it again. */
  function startPractice(e) {
    var btn = e && e.currentTarget, r = run;
    if (btn) btn.disabled = true;
    mutate(function (s) {
      if (!canPractice(s)) return null;
      var d = today(), sd = D.practiceSeed(D.dailyIds(d));
      if (!s.pro) s.practice = { day: d, used: (s.practice.day === d ? s.practice.used : 0) + 1 };
      s.runs[sd] = { ids: D.seedIds(sd), picks: [], mode: "practice", n: 0, t: Date.now(), pk: SAMPLE, at: null, end: false, credit: 0, start: 0 };
      return sd;
    }).then(function (seed) {
      if (run !== r) return;
      if (!seed) { refreshPractice(); openPro(); return; }
      history.pushState(null, "", "?seed=" + seed);
      glide(function () { start(seed, null, null, true); });
    }, function () { if (btn) btn.disabled = false; });
  }

  var opener = null, openerSel = "", bodyOverflow = "";
  function openPro() {
    if (!proDlg || proDlg.open) return;
    opener = document.activeElement;
    openerSel = opener && opener.hasAttribute && opener.hasAttribute("data-practice") ? "[data-practice]" : "[data-pro-open]";
    store = load();
    syncPlan();
    bodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (proDlg.showModal) proDlg.showModal(); else proDlg.setAttribute("open", "");
  }
  function syncPlan() {
    Array.prototype.forEach.call(proDlg.querySelectorAll('input[name="plan"]'), function (r) { r.checked = (r.value === "pro") === store.pro; });
    Array.prototype.forEach.call(proDlg.querySelectorAll("[data-for]"), function (row) { row.classList.toggle("is-on", (row.dataset.for === "pro") === store.pro); });
  }
  if (proDlg) {
    proDlg.addEventListener("change", function (e) {
      if (e.target.name !== "plan") return;
      var on = e.target.value === "pro";
      var redraw = function () { syncPlan(); refreshPractice(); };
      mutate(function (s) { s.pro = on; }).then(redraw, redraw);
    });
    proDlg.addEventListener("click", function (e) { if (e.target === proDlg) proDlg.close(); });
    // Done, the close button and Escape all land here. Switching plans re-renders the practice tile,
    // so focus goes back to the same control in the new tile when the one that opened this is gone.
    proDlg.addEventListener("close", function () {
      document.body.style.overflow = bodyOverflow;
      var back = opener && opener.isConnected && opener !== document.body ? opener : stage.querySelector(openerSel) || stage.querySelector("[data-pro-open]");
      opener = null;
      if (back && back.focus) back.focus({ preventScroll: true });
    });
  }

  /* ---- other tabs, and the calendar ---- */
  window.addEventListener("storage", function (e) {
    if (e.key !== KEY && e.key !== null) return;
    store = D.parseStore(NM.get("local", KEY));
    if (proDlg && proDlg.open) syncPlan();
    if (!run || !run.ready) return;
    var rec = own(store.runs, run.seed);
    // another tab started this seed on other spots: its run is the real one, unless this tab is mid-answer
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
    refreshPractice();
    showStreak();
  });
  function wake() {
    var d = today();
    if (d === shownDay) return;
    shownDay = d;
    store = load();
    // yesterday's Daily, untouched: today's replaces it. Anything under way stays on screen.
    if (expired()) { rollover(); return; }
    refreshPractice();
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) wake(); });
  window.addEventListener("focus", wake);

  /* ================================ the PNG card ================================ */

  /* A 5 × 7 dot-matrix face for the card, drawn as round dots like the site's Doto readouts. */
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
    "-": [0, 0, 0, 31, 0, 0, 0], "%": [24, 25, 2, 4, 8, 19, 3], "*": [0, 21, 14, 31, 14, 21, 0], "σ": [0, 0, 15, 18, 17, 17, 14],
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

  /* the wordmark's dots, read from the symbol inlined in the page */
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
    var COLORS = { opt: "#ffd23f", mix: "#4fe3f0", inacc: "#ff7a2f", blunder: "#ff3d8b" };
    var fonts = document.fonts && document.fonts.load ? document.fonts.load('600 28px "Geist Mono"').catch(function () {}) : Promise.resolve();
    return Promise.all([wordmark(), fonts]).then(function (got) {
      var pts = got[0], cv = document.createElement("canvas");
      cv.width = W; cv.height = H;
      var ctx = cv.getContext("2d");
      ctx.fillStyle = "#140c2e"; ctx.fillRect(0, 0, W, H);
      var avg = [0, 0, 0, 0, 0, 0, 0, 0];
      run.picks.forEach(function (p, i) { run.spots[run.ids[i]].choices[p].probs.forEach(function (x, k) { avg[k] += x / 5; }); });
      if (window.Dune) Dune.terrain(ctx, W, H, 1.7, { horizon: wide ? 0.9 : 0.79, bottom: wide ? 1.04 : 0.95, ridges: wide ? 30 : 40, step: 4, amp: 0.1, lift: 0.6,
        probs: avg, dot: 1.7, grain: 0.3, ground: Dune.arcade.ground, crest: Dune.arcade.crest });
      var L = wide ? 64 : 88, score = res.score + "/5", loss = signed(res.loss100) + " AVP";
      var mono = function (txt, x, y, px, color, align) { ctx.font = "600 " + px + 'px "Geist Mono", ui-monospace, monospace'; ctx.fillStyle = color; ctx.textAlign = align || "left"; ctx.textBaseline = "alphabetic"; ctx.fillText(txt, x, y); };
      var src = (run.source === "model" ? "MODEL" : "SAMPLE") + " · SET 19";
      if (!wide) {
        if (pts.length) drawMark(ctx, pts, L, 96, 380); else dotText(ctx, "NASHMAX", L, 96, 9, "#fff4f9");
        dotText(ctx, runTitle(), L, 212, 8, "#4fe3f0", { glow: 18 });
        mono(src, L, 336, 26, "#b6abe8");
        dotText(ctx, score, L, 392, 34, "#ffd23f", { glow: 40 });
        dotText(ctx, "OPTIMAL", L, 662, 13, "#fff4f9");
        dotText(ctx, loss, L, 776, 9, "#4fe3f0", { glow: 14 });
        mono("LOST VS BEST LINE", L, 878, 24, "#b6abe8");
        orbs(ctx, res.verdicts, COLORS, L + 52, W - L - 52, 960, 50, 26);
        mono(displayBase() + "spot-check", L, H - 64, 30, "#fff4f9");
        if (streakShown() != null) mono(streakShown() + "-DAY STREAK", W - L, H - 64, 26, "#ffd23f", "right");
      } else {
        if (pts.length) drawMark(ctx, pts, L, 60, 300); else dotText(ctx, "NASHMAX", L, 60, 7, "#fff4f9");
        mono(displayBase() + "spot-check", W - L, 84, 22, "#dcd3ff", "right");
        dotText(ctx, runTitle(), L, 150, 6, "#4fe3f0", { glow: 14 });
        var sw = dotText(ctx, score, L, 236, 24, "#ffd23f", { glow: 30 });
        dotText(ctx, "OPTIMAL", L + sw + 44, 262, 9, "#fff4f9");
        dotText(ctx, loss, L + sw + 44, 334, 6, "#4fe3f0", { glow: 10 });
        mono("LOST VS BEST LINE", L + sw + 44, 406, 17, "#b6abe8");
        mono(src, L, 444, 20, "#b6abe8");
        orbs(ctx, res.verdicts, COLORS, L + sw + 44 + 34, W - L - 34, 470, 32, 18);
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
      ctx.fillText(run.spots[run.ids[i]].stage, x, y + r + 26 + label * 0.6);
    });
  }

  /* ================================ the solver link ================================ */

  /* The solver opens a fight from #f=<board pair>&p=<preset id>; this writes the same encoding. The
     button stays inert until that hash exists, and goes away if the preset can't be found. */
  function solverLink(id, a) {
    if (!a) return;
    presets().then(function (list) {
      var p = D.presetById(list, id), href = null;
      if (p) { try { href = NM.ROOT + "solvers/#" + shareHash(p); } catch (e) {} }
      if (!a.isConnected) return;
      if (!href) { a.remove(); return; }
      a.href = href;
      a.removeAttribute("aria-disabled");
    });
  }

  function shareHash(p) {
    var b = [];
    var vi = function (n) { n = Math.max(0, Math.floor(n)); while (n >= 128) { b.push((n & 127) | 128); n = Math.floor(n / 128); } b.push(n); };
    var tx = function (s) { var t = new TextEncoder().encode(s); vi(t.length); for (var i = 0; i < t.length; i++) b.push(t[i]); };
    var board = function (bd) {
      vi(bd.level || 0); vi(bd.units.length);
      bd.units.forEach(function (u) { vi(u.champion_id); vi(u.slot * 4 + (u.star - 1)); vi(u.items.length); u.items.forEach(vi); });
      vi(bd.augments.length); bd.augments.forEach(vi);
      var ts = bd.trait_summon_slots || [];
      vi(ts.length); ts.forEach(function (t) { vi(t.trait_id); vi(t.slot); tx(t.name); });
      tx(bd.choices && Object.keys(bd.choices).length ? JSON.stringify(bd.choices) : "");
    };
    vi(1); vi(p.stage_num); board(p.board_a); board(p.board_b);
    var s = ""; b.forEach(function (x) { s += String.fromCharCode(x); });
    return "f=" + btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") + "&p=" + encodeURIComponent(p.id);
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
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || (proDlg && proDlg.open)) return;
    var t = e.target, tag = t && t.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable)) return;
    var dig = /^Digit([1-8])$/.exec(e.code || "");
    if (view.mode === "spot" && view.d && view.d.lobby && dig && (e.shiftKey || (t && t.closest && t.closest(".tlobby")))) {
      // Shift+1-8 (or a digit while the scoreboard has focus) scouts that place in the standings
      // an eliminated player (or an empty place) is skipped: the key does nothing rather than jump home
      e.preventDefault(); var pl = view.d.lobby[+dig[1] - 1]; if (pl && !pl.out) scout(+dig[1] - 1);
    } else if (view.mode === "spot" && view.d && view.d.lobby && (e.key === "[" || e.key === "]")) {
      e.preventDefault(); cycleScout(e.key === "]" ? 1 : -1);
    } else if (view.mode === "spot" && view.scout >= 0 && e.key === "Escape") {
      e.preventDefault(); scout(-1, true);
    } else if (view.mode === "spot" && /^[1-4]$/.test(e.key)) {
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
