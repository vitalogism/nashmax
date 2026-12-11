/* NashMax Tutor: the end-of-game recap.

   One finished game at a time, read from the public Twitch stream by the CV pipeline and published by the
   feed (NASHMAX_CONFIG.feedBase; ?feed= / ?api= may point at another feed, see feedConfig):
     GET {feed}/api/summaries[?channel=&limit=]      { summaries: [Summary] }
     GET {feed}/api/channels                          { channels: [{ channel, games, latest_*, streamer, recent_placements }] }
     GET {feed}/api/channels/<login>/summaries        { channel, summaries: [Summary] }
     GET {feed}/api/summaries/<id>                    Summary, or 404
   Summary is nashmax-game-summary-v1. Every game keeps its own id and URL, so a recap stays put after the
   streamer requeues. When the feed can't be reached (disk, localhost, CORS) or has no full games yet, the
   page shows the labelled samples in assets/tutor-samples.js instead.

   Trust: the payload is untrusted. clean() copies an explicit allowlist of fields into fresh objects, clamps
   every number, drops malformed rows, keeps one reading per round and at most MAX_ROUNDS rounds, so a hostile
   or broken summary can neither pollute a prototype nor wedge the renderer. Boards and solver links (#f=)
   appear only when the feed says solver_unlocked: true (it holds them for five minutes after an unconfirmed
   exit) or for the page's own local samples.

   Routes: tutor/?c=<login>&g=<id>, tutor/?g=<id>, tutor/?c=<login>, and /channel/<login>[/games/<id>]
   (vercel.json rewrites to this page; 404.html forwards them on GitHub Pages). ?src=sample opens the samples.
   A URL naming both a channel and a game shows that game only when it belongs to that channel.

   The page is post-game only. It shows odds and what the stream showed, never what to play, and no augment
   data of any kind. */
(function (root) {
  "use strict";

  var NM = root.NM || {};
  var CFG = NM.CFG || root.NASHMAX_CONFIG || {};
  var CAT = root.NM_SET19 || { champs: [], traits: [], items: [] };
  var BOARD = root.NM_SET19_BOARD || { traitCount: function () { return {}; }, plannerCode: function () { return ""; } };
  var MAX_ROUNDS = 60, MAX_INDEX = 60;
  var STAGE_RE = /^[1-9]-[1-9]$/;
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  /* ================================ pure: address & feed ================================ */

  function slugOk(s) { return typeof s === "string" && /^[A-Za-z0-9_.:-]{1,120}$/.test(s); }
  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return null; } }

  /* A feed address the page will talk to: https anywhere, plain http only on this machine or a tailnet. */
  function feedOk(raw) {
    if (typeof raw !== "string" || !raw.trim()) return "";
    var u;
    try { u = new URL(raw.trim()); } catch (e) { return ""; }
    if (u.username || u.password) return "";
    var host = u.hostname.toLowerCase();
    var local = host === "localhost" || host === "127.0.0.1" || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(host);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return "";
    return (u.origin + u.pathname).replace(/\/+$/, "");
  }
  /* -> { base, custom, rejected, keep: [key, raw] | null }. A custom feed is labelled as such and never makes
     official claims (Riot match checks); an address that fails feedOk is ignored. */
  function feedConfig(search, cfg) {
    var q = new URLSearchParams(search || ""), key = q.get("feed") ? "feed" : q.get("api") ? "api" : "";
    var raw = key ? q.get(key) : "", base = feedOk((cfg && cfg.feedBase) || "");
    var over = raw ? feedOk(raw) : "";
    return { base: over || base, custom: !!over && over !== base, rejected: !!raw && !over, keep: over ? [key, raw] : null };
  }

  function parseRoute(pathname, search, parseChannel) {
    var q = new URLSearchParams(search || ""), out = { c: "", g: "", src: q.get("src") === "sample" ? "sample" : "", bad: false };
    var m = String(pathname || "").match(/\/channel\/([^/]+)(?:\/games\/([^/]+))?\/?$/);
    var c = m ? safeDecode(m[1]) : q.get("c"), g = m && m[2] ? safeDecode(m[2]) : q.get("g");
    if (m && (c == null || (m[2] && g == null))) out.bad = true;          // a malformed % escape
    if (c && parseChannel) c = parseChannel(c);
    out.c = c && /^[a-z0-9_]{3,25}$/i.test(c) ? c.toLowerCase() : "";
    out.g = slugOk(g) ? g : "";
    if (g && !out.g) out.bad = true;
    if (/^sample-/.test(out.g)) out.src = "sample";
    return out;
  }

  /* ================================ pure: the Set 19 catalog ================================ */

  var champByName = Object.create(null), itemByName = Object.create(null), traitByName = Object.create(null);
  CAT.champs.forEach(function (c, i) { var k = c[1].toLowerCase(); if (!(k in champByName)) champByName[k] = i; });
  CAT.items.forEach(function (it, i) { itemByName[it[1].toLowerCase()] = i; });
  CAT.traits.forEach(function (t, i) { traitByName[t[0].toLowerCase()] = i; });
  function pad(n, w) { var s = String(n); while (s.length < w) s = "0" + s; return s; }
  function isId(id, list) { return typeof id === "number" && id >= 0 && id % 1 === 0 && id < list.length; }

  /* A unit resolves by id; if the feed's name disagrees with the catalog, by name; else it keeps its own
     name and draws as a monogram rather than the wrong portrait. */
  function champ(id, name) {
    var c = isId(id, CAT.champs) ? CAT.champs[id] : null;
    if (c && (!name || c[1].toLowerCase() === String(name).toLowerCase())) return { id: id, name: c[1], cost: c[2], traits: c[3], icon: "champs/" + pad(id, 2) + "_" + c[0] + ".webp" };
    var j = name ? champByName[String(name).toLowerCase()] : undefined;
    if (j != null) return champ(j);
    return { id: null, name: String(name || "Unknown").slice(0, 40), cost: 1, traits: [], icon: null };
  }
  function item(ref) {
    var o = ref && typeof ref === "object" && !Array.isArray(ref) ? ref : null;
    var id = o ? o.id : ref, name = o && typeof o.name === "string" ? o.name.slice(0, 60) : null;
    var it = isId(id, CAT.items) ? CAT.items[id] : null;
    if (it && (!name || it[1].toLowerCase() === name.toLowerCase())) return { id: id, name: it[1], icon: "items/" + pad(id, 3) + "_" + it[0] + ".webp" };
    var j = name ? itemByName[name.toLowerCase()] : undefined;
    if (j != null) return item(j);
    return name ? { id: null, name: name, icon: null } : null;
  }

  /* ================================ pure: cleaning the payload ================================ */

  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function intIn(v, lo, hi) { v = num(v); return v == null || v % 1 !== 0 || v < lo || v > hi ? null : v; }
  function clamp(v, lo, hi) { v = num(v); return v == null ? null : Math.max(lo, Math.min(hi, v)); }
  function obj(x) { return x && typeof x === "object" && !Array.isArray(x) ? x : null; }
  function str(v, max) { return typeof v === "string" ? v.slice(0, max) : ""; }
  function r2(x) { return Math.round(x * 100) / 100; }

  function units(list) {
    var taken = Object.create(null), out = [];
    (Array.isArray(list) ? list : []).slice(0, 40).forEach(function (u) {
      u = obj(u);
      if (!u) return;
      var slot = intIn(u.slot, 0, 27);
      if (slot == null && intIn(u.row, 0, 3) != null && intIn(u.col, 0, 6) != null) slot = u.row * 7 + u.col;
      if (slot == null || taken[slot]) return;
      taken[slot] = 1;
      var c = champ(intIn(u.champion_id, 0, 9999), typeof u.name === "string" ? u.name.slice(0, 40) : null);
      out.push({ c: c, slot: slot, star: intIn(u.star, 1, 3) || 1, items: (Array.isArray(u.items) ? u.items.slice(0, 6) : []).map(item).filter(Boolean).slice(0, 3) });
    });
    return out;
  }
  function givenTraits(list) {
    var out = [];
    (Array.isArray(list) ? list : []).slice(0, 60).forEach(function (t) {
      t = obj(t);
      if (!t) return;
      var n = intIn(t.count, 1, 30), name = str(t.name, 40);
      var id = isId(t.id, CAT.traits) && (!name || CAT.traits[t.id][0].toLowerCase() === name.toLowerCase()) ? t.id
        : name && traitByName[name.toLowerCase()] != null ? traitByName[name.toLowerCase()] : null;
      if (n == null || (id == null && !name)) return;
      out.push({ id: id, name: id != null ? CAT.traits[id][0] : name, count: n });
    });
    return out;
  }
  /* round_index as the feed counts it: 2-1 is 1, carousels (x-4) are skipped, six rounds a stage */
  function stageIndex(stage) {
    var m = /^(\d)-(\d)$/.exec(stage || "");
    if (!m) return null;
    var s = +m[1], r = +m[2];
    if (s < 2) return 0;
    if (r === 4) return null;
    var ri = 1 + (s - 2) * 6 + (r < 4 ? r - 1 : r - 2);
    return ri <= MAX_INDEX ? ri : null;
  }
  function stageName(ri) {
    if (ri < 1) return "1-1";
    var s = 2 + Math.floor((ri - 1) / 6), r = ((ri - 1) % 6) + 1;
    return s + "-" + (r >= 4 ? r + 1 : r);
  }
  /* Rounds sorted by round, one reading per round (the latest: by ts, then by position in the feed), capped
     at MAX_ROUNDS, and only then each round's change from the round before. */
  function history(list) {
    var rows = [];
    (Array.isArray(list) ? list : []).slice(0, 400).forEach(function (e, pos) {
      e = obj(e);
      if (!e) return;
      var avp = num(e.avp);
      if (avp == null || avp < 1 || avp > 8) return;
      var stage = STAGE_RE.test(e.stage || "") ? e.stage : "";
      var ri = intIn(e.round_index, 0, MAX_INDEX);
      if (ri == null) ri = stageIndex(stage);
      if (ri == null) return;
      var opp = obj(e.opponent);
      rows.push({
        stage: stage || stageName(ri), round_index: ri, ts: num(e.ts), pos: pos, slug: slugOk(e.slug) ? e.slug : "",
        avp: avp, top4_pct: clamp(e.top4_pct, 0, 100), win_pct: clamp(e.win_pct, 0, 100),
        hp: intIn(e.hp, 0, 100), level: intIn(e.level, 1, 10), gold: intIn(e.gold, 0, 999), board: units(e.board),
        opponent: opp && Array.isArray(opp.board) ? { name: str(opp.name, 24) || "Opponent", board: units(opp.board) } : null,
      });
    });
    var by = Object.create(null);
    rows.forEach(function (e) {
      var cur = by[e.round_index];
      if (!cur || (e.ts != null && cur.ts != null && e.ts !== cur.ts ? e.ts > cur.ts : e.pos > cur.pos)) by[e.round_index] = e;
    });
    var hist = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.round_index - b.round_index; });
    if (hist.length > MAX_ROUNDS) hist = hist.slice(-MAX_ROUNDS);
    hist.forEach(function (e, i) { var p = hist[i - 1] || null; e.prev = p; e.delta = p ? r2(e.avp - p.avp) : null; });
    return hist;
  }
  var SV_LABELS = ["Highroll", "Above average", "Average", "Below average", "Lowroll"];
  /* shop_variance, or null when it is missing, malformed or under four clean shops */
  function shopVar(v) {
    v = obj(v);
    if (!v) return null;
    var o = {
      shops: intIn(v.shops_sampled, 0, 1000), rerolls: intIn(v.rerolls_seen, 0, 5000), buys: intIn(v.buys_seen, 0, 5000),
      high: intIn(v.high_cost_seen, 0, 5000), highExp: clamp(v.high_cost_expected, 0, 5000), tierZ: clamp(v.tier_z, -9, 9),
      hits: intIn(v.hits_seen, 0, 5000), hitsExp: clamp(v.hits_expected, 0, 5000), hitZ: clamp(v.hit_z, -9, 9),
      z: clamp(v.composite_z, -9, 9), pct: intIn(v.percentile, 0, 100), label: SV_LABELS.indexOf(v.label) >= 0 ? v.label : null,
    };
    return o.shops == null || o.shops < 4 || o.z == null || !o.label ? null : o;
  }
  var CONF_KEYS = ["end_banner", "end_banner_victory", "exact_elim", "winner_last_alive", "hp_rank_on_exit", "incomplete"];
  /* local: the page's own samples, the only records whose `sample` flag is believed */
  function cleanOne(s, local) {
    s = obj(s);
    if (!s || !slugOk(s.summary_id)) return null;
    var st = obj(s.streamer), riot = obj(s.riot_reconciliation);
    var ch = (str(s.channel, 40) || (st ? str(st.login, 40) : "")).toLowerCase();
    var out = {
      summary_id: s.summary_id,
      channel: /^[a-z0-9_]{1,25}$/.test(ch) ? ch : "unknown",
      streamer: st ? { region: /^[A-Za-z]{2,4}[0-9]?$/.test(st.region || "") ? st.region.toUpperCase() : "", is_challenger: st.is_challenger === true } : null,
      local_game_id: intIn(s.local_game_id, 1, 9999),
      ended_at: num(s.ended_at),
      duration_sec: clamp(s.duration_sec, 0, 6 * 3600),
      inferred_placement: intIn(s.inferred_placement, 1, 8),
      placement_confidence: CONF_KEYS.indexOf(s.placement_confidence) >= 0 ? s.placement_confidence : "incomplete",
      final_stage: STAGE_RE.test(s.final_stage || "") ? s.final_stage : "",
      final_round_index: intIn(s.final_round_index, 0, MAX_INDEX),
      final_hp: intIn(s.final_hp, 0, 100),
      final_level: intIn(s.final_level, 1, 10),
      avp_history: history(s.avp_history),
      final_board: units(s.final_board),
      final_traits: givenTraits(s.final_traits),
      riot_reconciliation: riot && riot.status === "verified" && slugOk(riot.match_id) ? { status: "verified", match_id: riot.match_id } : { status: "pending", match_id: null },
      shop_variance: s.shop_variance === undefined ? undefined : shopVar(s.shop_variance),
      solver_unlocked: s.solver_unlocked === true,
      solver_unlock_at: num(s.solver_unlock_at),
      sample: !!local && s.sample === true,
    };
    out.unlocked = out.sample || out.solver_unlocked;
    return out;
  }
  function clean(list, local) {
    return (Array.isArray(list) ? list : []).slice(0, 200).map(function (s) {
      try { return cleanOne(s, local); } catch (e) { return null; }
    }).filter(Boolean).sort(function (a, b) { return (b.ended_at || 0) - (a.ended_at || 0); });
  }

  /* ================================ pure: traits, turning points, the solver ================================ */

  /* traits counted from the board by the shared counter (K/DA star levels, emblems), else the summary's own */
  function traitRows(given, board) {
    var rows = [];
    var count = BOARD.traitCount((board || []).filter(function (u) { return u.c.id != null; }).map(function (u) {
      return { champion_id: u.c.id, star: u.star, items: u.items.filter(function (it) { return it.id != null; }).map(function (it) { return it.id; }) };
    }));
    Object.keys(count).forEach(function (t) { if (CAT.traits[t]) rows.push({ name: CAT.traits[t][0], n: count[t], bp: CAT.traits[t][1] }); });
    if (!rows.length) (given || []).forEach(function (t) { rows.push({ name: t.name, n: t.count, bp: t.id != null ? CAT.traits[t.id][1] : [] }); });
    rows.forEach(function (r) {
      r.tier = r.bp.filter(function (b) { return r.n >= b; }).length;
      r.style = !r.tier ? "off" : r.bp.length === 1 || r.tier === r.bp.length ? "gold" : r.tier === 1 ? "bronze" : "silver";
    });
    return rows.sort(function (a, b) { return (b.tier ? 1 : 0) - (a.tier ? 1 : 0) || (b.style === "gold") - (a.style === "gold") || b.n - a.n || a.name.localeCompare(b.name); });
  }

  /* The biggest gain, the biggest loss, then the next biggest swing either way, shown in game order. Labels
     follow the numbers: the most negative change is the biggest climb, the most positive the biggest drop. */
  function turningPoints(h) {
    var c = h.map(function (e, i) { return { e: e, i: i }; }).filter(function (x) { return x.e.delta != null && Math.abs(x.e.delta) >= 0.1; });
    if (!c.length) return [];
    var pick = [];
    var gain = c.slice().sort(function (a, b) { return a.e.delta - b.e.delta || a.i - b.i; })[0];
    var loss = c.slice().sort(function (a, b) { return b.e.delta - a.e.delta || a.i - b.i; })[0];
    if (gain.e.delta < 0) { gain.label = "Biggest climb"; pick.push(gain); }
    if (loss.e.delta > 0) { loss.label = "Biggest drop"; pick.push(loss); }
    c.slice().sort(function (a, b) { return Math.abs(b.e.delta) - Math.abs(a.e.delta) || a.i - b.i; }).forEach(function (x) {
      if (pick.length < 3 && pick.indexOf(x) < 0 && Math.abs(x.e.delta) >= 0.25) { x.label = x.e.delta < 0 ? "Climb" : "Drop"; pick.push(x); }
    });
    pick.sort(function (a, b) { return a.i - b.i; }).forEach(function (t, n) { t.n = n + 1; });
    return pick;
  }

  /* The positioning solver opens a fight from #f=<board pair>: the same varint + base64url encoding as
     daily.js shareHash (version 1, stage number, board A, board B). With no opponent read, board B goes in
     empty and the solver opens with the player's board. */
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
    return "f=" + btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function solverBoard(list, level) {
    return { level: Math.max(1, Math.min(10, level || list.length || 1)), augments: [], trait_summon_slots: [], choices: {},
      units: list.filter(function (u) { return u.c.id != null; }).map(function (u) {
        return { champion_id: u.c.id, slot: u.slot, star: u.star, items: u.items.filter(function (it) { return it.id != null; }).map(function (it) { return it.id; }) };
      }) };
  }
  /* entry { stage, level, board, opponent }; null unless the game is unlocked and the board has a known unit */
  function solverHash(game, entry) {
    if (!game || !game.unlocked || !entry || !entry.board || !entry.board.length) return null;
    var a = solverBoard(entry.board, entry.level);
    if (!a.units.length) return null;
    var opp = entry.opponent && entry.opponent.board.length ? solverBoard(entry.opponent.board, entry.level) : null;
    if (opp && !opp.units.length) opp = null;
    var m = /^(\d)-/.exec(entry.stage || "");
    try {
      return shareHash({ stage_num: m ? +m[1] : 4, board_a: a, board_b: opp || { level: a.level, units: [], augments: [], trait_summon_slots: [], choices: {} } });
    } catch (e) { return null; }
  }
  function plannerFor(list) {
    return BOARD.plannerCode((list || []).filter(function (u) { return u.c.id != null; }).map(function (u) { return { champion_id: u.c.id }; }));
  }

  var core = { feedOk: feedOk, feedConfig: feedConfig, parseRoute: parseRoute, safeDecode: safeDecode, clean: clean, history: history,
    shopVar: shopVar, traitRows: traitRows, turningPoints: turningPoints, solverHash: solverHash, plannerFor: plannerFor, stageIndex: stageIndex,
    MAX_ROUNDS: MAX_ROUNDS, MAX_INDEX: MAX_INDEX };
  root.NM_TUTOR = core;
  if (typeof module !== "undefined" && module.exports) module.exports = core;

  /* ================================ the page ================================ */

  if (typeof document === "undefined") return;
  var $ = function (sel, scope) { return (scope || document).querySelector(sel); };
  var el = { rail: $("[data-rail]"), channel: $("[data-channel]"), src: $("[data-src]"), note: $("[data-note]"), tapes: $("[data-tapes]"), recap: $("[data-recap]") };
  if (!el.recap) return;

  var ROOT = NM.ROOT || "../";
  var esc = NM.escapeHtml || function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var dotNum = NM.dotNum || esc;
  var ICONS = ROOT + "solvers/icons/";
  var SVGNS = "http://www.w3.org/2000/svg";
  var REDUCED = root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var FILE = location.protocol === "file:";
  var FEEDC = feedConfig(location.search, CFG), FEED = FEEDC.base, CUSTOM = FEEDC.custom;
  var CLEAN = /^https?:$/.test(location.protocol) && !NM.LOCAL;           // clean /channel/ URLs only where a host rewrites them

  function pageUrl(st) {
    var keep = new URLSearchParams();
    if (FEEDC.keep) keep.set(FEEDC.keep[0], FEEDC.keep[1]);
    if (st.src === "sample" || !CLEAN || !st.c) {
      var q = new URLSearchParams();
      if (st.c) q.set("c", st.c);
      if (st.g) q.set("g", st.g);
      if (st.src === "sample" && !/^sample-/.test(st.g || "")) q.set("src", "sample");
      keep.forEach(function (v, k) { q.set(k, v); });
      var s = q.toString();
      return ROOT + "tutor/" + (FILE ? "index.html" : "") + (s ? "?" + s : "");
    }
    var tail = keep.toString();
    return ROOT + "channel/" + encodeURIComponent(st.c) + (st.g ? "/games/" + encodeURIComponent(st.g) : "") + (tail ? "?" + tail : "");
  }
  /* the link someone else opens: the public address, even when this page runs from disk or localhost */
  function shareUrl(game) {
    var base = CLEAN ? ROOT : "https://" + (CFG.displayHost || "nashmax.com") + "/";
    if (game.sample) return base + "tutor/?g=" + encodeURIComponent(game.summary_id);
    return base + "channel/" + encodeURIComponent(game.channel) + "/games/" + encodeURIComponent(game.summary_id);
  }

  function getJson(path) {
    var ctl = root.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 7000);
    return fetch(FEED + path, { signal: ctl ? ctl.signal : undefined, headers: { Accept: "application/json" }, credentials: "omit" })
      .then(function (r) {
        clearTimeout(timer);
        if (r.status === 404) { var e = new Error("not found"); e.notFound = true; throw e; }
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json().catch(function () { var e2 = new Error("invalid"); e2.invalid = true; throw e2; });
      }, function (err) { clearTimeout(timer); throw err; });
  }
  function invalid() { var e = new Error("invalid"); e.invalid = true; return e; }

  var Live = {
    channels: function () {
      return getJson("/api/channels").then(function (j) {
        return (obj(j) && Array.isArray(j.channels) ? j.channels : []).slice(0, 200).map(function (c) {
          c = obj(c);
          var ch = c && str(c.channel, 40).toLowerCase();
          return ch && /^[a-z0-9_]{1,25}$/.test(ch) ? { channel: ch, games: intIn(c.games, 0, 100000) } : null;
        }).filter(Boolean);
      });
    },
    list: function (ch) {
      var p = ch ? "/api/channels/" + encodeURIComponent(ch) + "/summaries" : "/api/summaries?limit=40";
      return getJson(p).then(function (j) { return clean(obj(j) ? j.summaries : null, false); });
    },
    one: function (id) { return getJson("/api/summaries/" + encodeURIComponent(id)).then(function (s) { var c = clean([s], false); if (!c.length) throw invalid(); return c[0]; }); },
  };
  var sampleData = null;
  function samples() { if (!sampleData) sampleData = root.NM_TUTOR_SAMPLES ? root.NM_TUTOR_SAMPLES.build() : { summaries: [], channels: [] }; return sampleData; }
  var Sample = {
    channels: function () { return Promise.resolve(samples().channels.map(function (c) { return { channel: c.channel, games: c.games, live_game: c.live_game || null }; })); },
    list: function (ch) { return Promise.resolve(clean(samples().summaries.filter(function (s) { return !ch || s.channel === ch; }), true)); },
    one: function (id) {
      var s = samples().summaries.filter(function (x) { return x.summary_id === id; })[0];
      if (!s) { var e = new Error("not found"); e.notFound = true; return Promise.reject(e); }
      return Promise.resolve(clean([s], true)[0]);
    },
  };

  /* ================================ words ================================ */

  function ordinal(n) { return n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"); }
  var CONF = {
    end_banner: { tier: "exact", t: "Placement banner read", d: "The end-of-game placement banner was read from the stream." },
    end_banner_victory: { tier: "exact", t: "Victory screen read", d: "The victory screen was read from the stream." },
    exact_elim: { tier: "exact", t: "Elimination seen", d: "The elimination was seen on stream, along with how many players were left." },
    winner_last_alive: { tier: "exact", t: "Last one standing", d: "Every other player was seen eliminated on stream." },
    hp_rank_on_exit: { tier: "estimate", t: "Estimated from HP", d: "The stream left the game before the end. The placement is the HP rank at the moment it left." },
    incomplete: { tier: "none", t: "Unconfirmed", d: "The game left the screen before a result appeared, so no placement is claimed." },
  };
  function place(g) {
    var p = g.inferred_placement, conf = has(CONF, g.placement_confidence) ? CONF[g.placement_confidence] : null;
    if (p == null || g.placement_confidence === "incomplete" || !conf) return { tone: "unk", word: "Unconfirmed", conf: CONF.incomplete, n: null };
    return { tone: p === 1 ? "first" : p <= 4 ? "top" : "low", word: ordinal(p), conf: conf, n: p, est: conf.tier === "estimate" };
  }
  function ago(ts) {
    if (num(ts) == null) return "";
    var s = Math.max(0, Date.now() / 1000 - ts);
    if (s < 90) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    if (s < 6 * 86400) return Math.round(s / 86400) + " d ago";
    try { return new Date(ts * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" }); } catch (e) { return ""; }
  }
  function mins(sec) { return num(sec) == null ? "—" : String(Math.max(1, Math.round(sec / 60))); }
  function f2(x) { return (Math.round(x * 100) / 100).toFixed(2); }
  function pct(x) { return x == null ? "—" : (x >= 10 || x === 0 ? Math.round(x) : Math.round(x * 10) / 10) + "%"; }
  function signed(d) { return (d > 0 ? "+" : d < 0 ? "−" : "±") + f2(Math.abs(d)); }
  function sigma(z) { return (z > 0 ? "+" : z < 0 ? "−" : "±") + Math.abs(z).toFixed(2) + "σ"; }
  function lockWait(g) {
    var at = num(g.solver_unlock_at);
    if (at == null) return "";
    var m = Math.ceil((at - Date.now() / 1000) / 60);
    return m > 0 ? " in about " + m + (m === 1 ? " minute" : " minutes") : "";
  }

  /* ================================ glyphs ================================ */

  function ico(id, cls) { return '<svg class="ico' + (cls ? " " + cls : "") + '" aria-hidden="true"><use href="#' + id + '"/></svg>'; }
  function initials(name) {
    var w = String(name || "?").replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || "?").slice(0, 2)).toUpperCase();
  }
  function img(src, name, cls) {
    if (!src) return '<span class="mono' + (cls ? " " + cls : "") + '" aria-hidden="true">' + esc(initials(name)) + "</span>";
    return '<img' + (cls ? ' class="' + cls + '"' : "") + ' src="' + esc(ICONS + src) + '" alt="" width="64" height="64" decoding="async" loading="lazy" data-fb="' + esc(initials(name)) + '">';
  }
  /* a portrait that fails to load becomes the monogram it would have been */
  document.addEventListener("error", function (e) {
    var t = e.target;
    if (!t || t.tagName !== "IMG" || !t.dataset.fb) return;
    var s = document.createElement("span");
    s.className = "mono" + (t.className ? " " + t.className : "");
    s.setAttribute("aria-hidden", "true");
    s.textContent = t.dataset.fb;
    t.replaceWith(s);
  }, true);

  /* ================================ the hex board ================================ */

  var SQ3 = Math.sqrt(3), HW = SQ3 * 10, BW = HW * 7.5, BH = 66;
  function centre(slot) { var r = Math.floor(slot / 7), c = slot % 7; return [HW / 2 + c * HW + (r % 2 ? HW / 2 : 0), 10.5 + r * 15]; }
  var HEXES = (function () {
    var s = '<svg class="hb__hex" viewBox="0 0 ' + BW.toFixed(1) + " " + BH + '" aria-hidden="true" focusable="false">';
    for (var slot = 0; slot < 28; slot++) {
      var c = centre(slot), p = [];
      for (var k = 0; k < 6; k++) { var a = Math.PI / 180 * (60 * k - 90); p.push((c[0] + 9.1 * Math.cos(a)).toFixed(2) + "," + (c[1] + 9.1 * Math.sin(a)).toFixed(2)); }
      s += '<polygon' + (slot < 7 ? ' class="is-front"' : "") + ' points="' + p.join(" ") + '"/>';
    }
    return s + "</svg>";
  })();
  function unitLabel(u) {
    return u.c.name + ", " + u.star + "-star" + (u.c.id != null ? ", " + u.c.cost + "-cost" : "") +
      (u.items.length ? ", holding " + u.items.map(function (it) { return it.name; }).join(", ") : "");
  }
  function boardHtml(list, label) {
    var us = list.map(function (u, i) {
      var p = centre(u.slot), stars = "";
      for (var k = 0; k < u.star; k++) stars += "<i></i>";
      return '<button type="button" class="hb__u" data-i="' + i + '" data-cost="' + u.c.cost + '" data-star="' + u.star + '" aria-label="' + esc(unitLabel(u)) + '" aria-expanded="false"' +
        ' style="--x:' + (p[0] / BW * 100).toFixed(2) + ";--y:" + (p[1] / BH * 100).toFixed(2) + '">' +
        '<span class="hb__ring">' + img(u.c.icon, u.c.name) + '</span><span class="hb__stars" aria-hidden="true">' + stars + "</span>" +
        (u.items.length ? '<span class="hb__items" aria-hidden="true">' + u.items.map(function (it) { return img(it.icon, it.name); }).join("") + "</span>" : "") + "</button>";
    }).join("");
    return '<div class="hb" role="group" aria-label="' + esc(label) + '">' + HEXES + us + "</div>";
  }
  var boardUnits = new WeakMap();
  function wireBoard(host, list) { var b = host && host.querySelector(".hb"); if (b) boardUnits.set(b, list); }

  /* Unit readout. One path per input: a mouse shows it on hover; a keyboard on focus; touch (and pen) toggles it
     on tap. A tap's own focus never opens it, so a tap can't open and close it in one go. */
  var tipEl = null, tipFor = null, lastPointer = "";
  function hideTip() { if (tipEl) { tipEl.remove(); tipEl = null; } if (tipFor) tipFor.setAttribute("aria-expanded", "false"); tipFor = null; }
  function showTip(btn) {
    var b = btn.closest(".hb"), list = b && boardUnits.get(b), u = list && list[+btn.dataset.i];
    if (!u) return;
    if (tipFor === btn) return;
    hideTip();
    tipEl = document.createElement("div");
    tipEl.className = "hb__tip";
    tipEl.setAttribute("role", "tooltip");
    var stars = u.star === 1 ? "1-star" : u.star + "-star";
    tipEl.innerHTML = "<b>" + esc(u.c.name) + '</b><span class="lbl">' + stars + (u.c.id != null ? " · " + u.c.cost + "-cost" : "") + "</span>" +
      (u.c.traits.length ? '<span class="hb__tip-tr">' + u.c.traits.map(function (t) { return esc(CAT.traits[t] ? CAT.traits[t][0] : ""); }).join(" · ") + "</span>" : "") +
      (u.items.length ? "<ul>" + u.items.map(function (it) { return "<li>" + img(it.icon, it.name) + esc(it.name) + "</li>"; }).join("") + "</ul>" : "");
    b.appendChild(tipEl);
    var y = parseFloat(btn.style.getPropertyValue("--y")), x = parseFloat(btn.style.getPropertyValue("--x"));
    tipEl.style.left = Math.max(16, Math.min(84, x)) + "%";
    tipEl.style.top = y + "%";
    if (y < 40) tipEl.classList.add("is-below");
    tipFor = btn;
    btn.setAttribute("aria-expanded", "true");
  }
  function unitAt(t) { return t && t.closest ? t.closest(".hb__u") : null; }
  document.addEventListener("pointerdown", function (e) { lastPointer = e.pointerType || "mouse"; }, true);
  document.addEventListener("keydown", function () { lastPointer = ""; }, true);
  document.addEventListener("pointerover", function (e) {
    if (e.pointerType !== "mouse") return;
    var btn = unitAt(e.target);
    if (btn) showTip(btn); else if (tipFor && !(e.target.closest && e.target.closest(".hb__tip"))) hideTip();
  });
  document.addEventListener("focusin", function (e) {
    var btn = unitAt(e.target);
    if (btn) { if (btn.matches(":focus-visible")) showTip(btn); }
    else if (tipFor) hideTip();
  });
  document.addEventListener("click", function (e) {
    var btn = unitAt(e.target);
    if (!btn) { if (!(e.target.closest && e.target.closest(".hb__tip"))) hideTip(); return; }
    if (e.detail && lastPointer === "mouse") { showTip(btn); return; }
    if (tipFor === btn) hideTip(); else showTip(btn);
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && tipEl) { var f = tipFor; hideTip(); if (f) f.focus(); } });

  function traitList(all) {
    var rows = all.filter(function (t) { return t.tier; }), off = all.filter(function (t) { return !t.tier; });
    return (rows.length ? '<ul class="trs" aria-label="Active traits">' + rows.map(function (t) {
      var bp = t.bp.length > 1 ? t.bp.map(function (n, j) { return j + 1 === t.tier ? "<b>" + n + "</b>" : String(n); }).join('<i aria-hidden="true">›</i>') : "";
      return '<li class="tr" data-style="' + t.style + '"><span class="tr__hex" aria-hidden="true"><svg viewBox="0 0 24 26"><polygon points="12,1.5 22.5,7.5 22.5,18.5 12,24.5 1.5,18.5 1.5,7.5"/></svg><b>' + t.n + "</b></span>" +
        '<span class="tr__name">' + esc(t.name) + '<span class="sr">: ' + t.n + ", active</span></span>" +
        (bp ? '<span class="tr__bp" aria-hidden="true">' + bp + "</span>" : "") + "</li>";
    }).join("") + "</ul>" : "") +
      (off.length ? '<p class="trs__off"><span class="lbl">Not active</span> ' + off.map(function (t) { return esc(t.name) + " " + t.n + (t.bp.length ? "/" + t.bp[0] : ""); }).join(" · ") + "</p>" : "");
  }
  function itemList(list) {
    var all = [];
    list.forEach(function (u) { u.items.forEach(function (it) { all.push({ it: it, u: u }); }); });
    if (!all.length) return "";
    return '<ul class="kit" aria-label="Items on the board">' + all.map(function (x) {
      return "<li>" + img(x.it.icon, x.it.name) + "<span>" + esc(x.it.name) + '</span><span class="kit__on">' + esc(x.u.c.name) + "</span></li>";
    }).join("") + "</ul>";
  }

  /* ================================ state ================================ */

  var S = { src: "live", channel: "", games: [], channels: [], game: null, sel: -1, reason: "", missing: "", liveCount: 0 };
  var seq = 0;

  function boot() {
    var r = parseRoute(location.pathname, location.search, NM.parseChannel), my = ++seq;
    S.channel = r.c;
    setBusy(true);
    var want = r.src === "sample" ? "sample" : "live";
    var go = want === "live" && FEED ? loadFrom(Live, r) : Promise.reject(new Error(FEED ? "sample" : "no feed"));
    go.then(function (res) {
      if (my !== seq) return;
      var explicit = r.c || r.g || r.bad;
      var rich = res.games.some(function (g) { return g.avp_history.length >= 6; });
      S.liveCount = res.total;
      if (!explicit && (!res.games.length || !rich)) {
        S.reason = res.games.length ? "sparse" : "empty";
        return loadFrom(Sample, { c: "", g: "" }).then(function (s) { if (my === seq) apply("sample", s, true); });
      }
      apply("live", res, false);
    }, function (err) {
      if (my !== seq) return;
      S.reason = want === "live" ? (err && err.notFound ? "missing" : "offline") : "";
      var sr = want === "live" ? { c: "", g: "" } : r;
      return loadFrom(Sample, sr).catch(function () { return loadFrom(Sample, { c: "", g: "" }); })
        .then(function (s) { if (my === seq) apply("sample", s, want === "live"); });
    }).catch(fail);
  }

  /* loads the channel list and the games for this route; resolves { channels, games, game, total, missing, invalid } */
  function loadFrom(src, r) {
    var chans = src.channels().catch(function () { return []; });
    var games = src.list(r.c);
    var missing = r.bad ? "link" : "", bad = false;
    var one = r.g ? src.one(r.g).catch(function (e) {
      if (e && e.notFound) { missing = r.g; return null; }
      if (e && e.invalid) { bad = true; return null; }
      throw e;
    }) : null;
    return Promise.all([chans, games, one]).then(function (x) {
      var list = x[1], game = x[2];
      // a game asked for under a channel must be that channel's game: otherwise it is missing, never shown
      if (game && r.c && game.channel !== r.c) { game = null; missing = r.g; }
      if (game && !list.some(function (g) { return g.summary_id === game.summary_id; })) list = [game].concat(list);
      var total = x[0].reduce(function (n, c) { return n + (c.games || 0); }, 0) || list.length;
      // a channel opens on its latest game; across channels, the latest full unlocked game with a curve & board
      var first = r.c ? list[0] :
        list.filter(function (g) { return g.avp_history.length >= 6 && g.solver_unlocked && g.final_board.length; })[0] ||
        list.filter(function (g) { return g.avp_history.length; })[0] || list[0];
      return { channels: x[0], games: list, game: missing || bad ? null : game || first || null, total: total, missing: missing, invalid: bad };
    });
  }

  function apply(src, res, fellBack) {
    try {
      S.src = src;
      S.missing = res.missing || "";
      S.invalid = !!res.invalid;
      S.channels = res.channels;
      S.games = res.games;
      if (src === "sample" && fellBack) S.channel = "";
      setGame(res.game, true);
      renderRail();
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }
  /* the recoverable error view: never a blank page, never a page stuck busy */
  function fail() {
    setBusy(false);
    S.game = null;
    el.recap.innerHTML = '<section class="res wrap"><h1 class="res__h" id="recap-title" tabindex="-1"><span class="res__who">Recap</span> <span class="res__line"><em data-tone="unk">unreadable</em></span></h1>' +
      '<p class="res__empty">This recap came back in a shape the page can’t read. Try again, or pick another game above.</p>' +
      '<button type="button" class="btn-line" data-retry>' + ico("i-arrow") + "Try again</button></section>";
    var b = el.recap.querySelector("[data-retry]");
    if (b) b.addEventListener("click", boot);
  }

  function setGame(game, initial) {
    S.game = game;
    var h = game ? game.avp_history : [];
    S.sel = h.length ? h.length - 1 : -1;
    try { renderRecap(initial); } catch (err) { fail(err); return; }
    document.title = game ? game.channel + " · " + place(game).word + " · Tutor · NashMax" : "Tutor · NashMax";
  }

  function nav(st, push) {
    try { history[push ? "pushState" : "replaceState"](st, "", pageUrl(st)); } catch (e) {}
  }

  function setBusy(on) { el.recap.classList.toggle("is-busy", !!on); el.recap.setAttribute("aria-busy", on ? "true" : "false"); }

  /* ================================ the rail ================================ */

  function renderRail() {
    Array.prototype.forEach.call(el.src.querySelectorAll("input"), function (i) { i.checked = i.value === S.src; });
    var opts = '<option value="">All channels</option>', seen = Object.create(null);
    S.channels.forEach(function (c) {
      if (!c || !c.channel || seen[c.channel]) return;
      seen[c.channel] = 1;
      opts += '<option value="' + esc(c.channel) + '">' + esc(c.channel) + (c.games ? " · " + c.games + (c.games === 1 ? " game" : " games") : "") + "</option>";
    });
    if (S.channel && !seen[S.channel]) opts += '<option value="' + esc(S.channel) + '">' + esc(S.channel) + "</option>";
    el.channel.innerHTML = opts;
    el.channel.value = S.channel || "";

    // one short line, only when it says something the switch doesn't
    var msg = "", dot = "y";
    if (S.src === "sample") {
      msg = S.reason === "offline" ? (CUSTOM ? "The custom feed can’t be reached" : "The live feed can’t be reached") + " · showing samples, not real games"
        : S.reason === "missing" ? "That game isn’t in the live feed · showing samples, not real games"
        : S.reason === "sparse" ? "Live recaps are still filling in (" + S.liveCount + " so far) · showing samples, not real games"
        : S.reason === "empty" ? "No finished live games yet · showing samples, not real games"
        : "Samples · hand-authored games, not real ones";
    } else if (CUSTOM) {
      dot = "o";
      msg = "Custom feed · " + FEED.replace(/^https?:\/\//, "") + " · not NashMax’s official feed";
    }
    el.note.hidden = !msg;
    el.note.innerHTML = msg ? '<i class="dot dot--' + dot + '" aria-hidden="true"></i>' + esc(msg) : "";

    var list = S.games.filter(function (g) { return !S.channel || g.channel === S.channel; });
    var html = "";
    var chRow = S.channel ? S.channels.filter(function (c) { return c.channel === S.channel; })[0] : null;
    if (S.src === "sample" && chRow && chRow.live_game) {
      html += '<li class="tape tape--live"><span class="tape__p"><i class="rec" aria-hidden="true"></i></span><span class="tape__t">Game ' + esc(chRow.live_game.local_game_id) +
        ' · live</span><span class="tape__m">Recap when it ends</span></li>';
    }
    list.forEach(function (g) {
      var p = place(g), on = S.game && g.summary_id === S.game.summary_id;
      html += '<li><a class="tape" href="' + esc(pageUrl({ c: S.channel, g: g.summary_id, src: S.src })) + '" data-g="' + esc(g.summary_id) + '"' + (on ? ' aria-current="true"' : "") + ">" +
        '<span class="tape__p dotnum" data-tone="' + p.tone + '">' + (p.n ? (p.est ? '<span class="tape__est">~</span>' : "") + p.n : "?") + "</span>" +
        '<span class="tape__t">' + esc(g.channel) + "</span>" +
        '<span class="tape__m">' + (g.local_game_id ? "Game " + g.local_game_id + " · " : "") + esc(ago(g.ended_at)) + "</span>" +
        '<span class="sr">, ' + esc(p.n ? (p.est ? "estimated " : "") + p.word : "placement unconfirmed") + (g.sample ? ", sample" : "") + "</span></a></li>";
    });
    if (!list.length) html += '<li class="tape tape--none"><span class="tape__t">No finished games' + (S.channel ? " for " + esc(S.channel) : "") + " yet</span></li>";
    el.tapes.innerHTML = html;
    var cur = el.tapes.querySelector('[aria-current="true"]');
    if (cur && el.tapes.scrollWidth > el.tapes.clientWidth) el.tapes.scrollLeft = Math.max(0, cur.offsetLeft - el.tapes.offsetLeft - 16);
  }

  el.tapes.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[data-g]");
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    var g = S.games.filter(function (x) { return x.summary_id === a.dataset.g; })[0];
    if (!g) return;
    S.missing = ""; S.invalid = false;
    setGame(g);
    renderRail();
    nav({ c: S.channel, g: g.summary_id, src: S.src }, true);
    var h = document.getElementById("recap-title");
    if (h) h.focus({ preventScroll: true });
  });
  el.channel.addEventListener("change", function () {
    var c = el.channel.value;
    nav({ c: c, g: "", src: S.src }, true);
    S.channel = c;
    switchTo(S.src, { c: c, g: "" });
  });
  el.src.addEventListener("change", function (e) {
    var v = e.target && e.target.value;
    if (v !== "live" && v !== "sample") return;
    S.reason = "";
    nav({ c: "", g: "", src: v }, true);
    S.channel = "";
    switchTo(v, { c: "", g: "" });
  });

  function switchTo(src, r) {
    var my = ++seq;
    setBusy(true);
    (src === "live" && !FEED ? Promise.reject(new Error("no feed")) : loadFrom(src === "live" ? Live : Sample, r)).then(function (res) {
      if (my === seq) apply(src, res, false);
    }, function () {
      if (my !== seq) return;
      S.reason = "offline";
      return loadFrom(Sample, { c: "", g: "" }).then(function (s) { if (my === seq) { apply("sample", s, true); nav({ c: "", g: "", src: "sample" }, false); } });
    }).catch(fail);
  }
  root.addEventListener("popstate", boot);

  /* ================================ the recap ================================ */

  function renderRecap(initial) {
    hideTip();
    chart = null;
    var g = S.game;
    if (!g && S.invalid) { fail(); return; }
    if (!g && S.missing) {
      el.recap.innerHTML = '<section class="res wrap"><h1 class="res__h" id="recap-title" tabindex="-1"><span class="res__who">Game not</span> <span class="res__line"><em data-tone="unk">found</em></span></h1>' +
        '<p class="res__empty">' + (S.missing === "link" ? "That recap link isn’t valid." : "No recap called “" + esc(S.missing) + "” is in " + (S.channel ? esc(S.channel) + "’s games in " : "") +
          "the " + (S.src === "sample" ? "samples" : CUSTOM ? "custom feed" : "live feed") + ".") +
        " The link may be mistyped, or the recap was removed at the channel’s request." + (S.games.length ? " The finished games above are still here." : "") + "</p></section>";
      return;
    }
    if (!g) {
      el.recap.innerHTML = '<section class="res wrap"><h1 class="res__h" id="recap-title" tabindex="-1"><span class="res__who">No games</span> <span class="res__line"><em data-tone="unk">yet</em></span></h1>' +
        '<p class="res__empty">Recaps appear here a few minutes after a game on a watched channel ends.</p>' +
        '<button type="button" class="btn-line" data-go-sample>' + ico("i-arrow") + "Open the sample recaps</button></section>";
      var b = el.recap.querySelector("[data-go-sample]");
      if (b) b.addEventListener("click", function () { nav({ c: "", g: "", src: "sample" }, true); S.channel = ""; S.reason = ""; switchTo("sample", { c: "", g: "" }); });
      return;
    }
    var p = place(g), h = g.avp_history, turns = turningPoints(h);
    var verified = !CUSTOM && g.riot_reconciliation.status === "verified";
    var who = '<span class="res__who" data-len="' + (g.channel.length > 16 ? "xl" : g.channel.length > 11 ? "l" : "") + '">' + esc(g.channel) + "</span>";
    var head = p.n && !p.est ? who + ' <span class="res__line">finished <em data-tone="' + p.tone + '">' + p.word + "</em></span>"
      : p.n ? who + ' <span class="res__line">left near <em data-tone="' + p.tone + '">' + p.word + "</em></span>"
      : who + ' <span class="res__line">placement <em data-tone="unk">unconfirmed</em></span>';
    var st = g.streamer || {};
    var meta = [g.local_game_id ? "Game " + g.local_game_id : "", st.region || "", st.is_challenger ? "Challenger" : "", g.ended_at != null ? "Ended " + ago(g.ended_at) : ""].filter(Boolean);
    var roundsTotal = g.final_round_index != null ? Math.max(g.final_round_index, h.length) : null;
    var sv = g.shop_variance;

    var html = "";
    /* ---- the result ---- */
    html += '<section class="res wrap" aria-labelledby="recap-title">' +
      '<div class="res__top"><p class="lbl res__meta">' + (g.sample ? '<span class="res__sample">Sample</span>' : "") + (CUSTOM ? '<span class="res__custom">Custom feed</span>' : "") + esc(meta.join(" · ")) + "</p>" +
      '<div class="res__acts"><input type="text" class="sr" id="share-url" value="' + esc(shareUrl(g)) + '" readonly tabindex="-1" aria-hidden="true">' +
      '<button type="button" class="btn-chip" data-copy="share-url">' + ico("i-copy") + '<span data-copy-label>Copy link</span></button>' +
      (g.sample ? "" : '<a class="btn-chip" href="https://www.twitch.tv/' + encodeURIComponent(g.channel) + '" target="_blank" rel="noopener">' + ico("i-twitch") + "Twitch" + ico("i-out", "sm") + "</a>") +
      "</div></div>" +
      '<div class="res__grid"><div class="res__main"><h1 class="res__h" id="recap-title" tabindex="-1">' + head + "</h1>" +
      '<p class="res__read lbl"><span data-tier="' + p.conf.tier + '"><i class="dot" aria-hidden="true"></i>' + esc(p.conf.t) + "</span>" +
      '<span data-riot="' + (verified ? "verified" : "pending") + '"><i class="dot" aria-hidden="true"></i>' + (verified ? "Matched to Riot" : CUSTOM ? "Custom feed · not checked" : "Riot check pending") + "</span>" +
      '<a href="#how">How it was read</a></p></div>' +
      '<dl class="facts">' +
      fact("Stage reached", g.final_stage || "—") + fact("Level", g.final_level != null ? String(g.final_level) : "—") +
      fact("HP left", g.final_hp != null ? String(g.final_hp) : "—") + fact("Minutes", mins(g.duration_sec)) +
      fact("Rounds read", String(h.length) + (roundsTotal ? '<span class="facts__of">/' + roundsTotal + "</span>" : ""), true) +
      fact("Shop luck", sv ? (sv.pct != null ? sv.pct + '<span class="facts__of">th</span>' : esc(sigma(sv.z))) : "—", !!sv, sv ? (sv.z >= 0.4 ? "good" : sv.z <= -0.4 ? "bad" : "") : "") +
      "</dl></div></section>";

    /* ---- the tape: chart and turning points on the left, the round on the right ---- */
    html += '<section class="scrub wrap" aria-label="Round by round"><div class="scrub__grid"><div class="scrub__main">';
    if (h.length) {
      html += '<div class="chart" data-chart><div class="chart__head"><h2 class="chart__t" id="scrub-title">Round by round</h2><div class="chart__keys" aria-hidden="true">' +
        '<span class="key key--avp">AVP</span><span class="key key--t4">Top 4</span><span class="key key--w">1st</span><span class="key key--hp">HP</span></div></div>' +
        '<div class="chart__plot" data-plot tabindex="0" role="slider" aria-labelledby="scrub-title" aria-valuemin="1" aria-valuemax="' + h.length + '"></div>' +
        '<p class="chart__hint lbl">' + (h.length > 1 ? "Hover to preview · click, tap or use the arrow keys to inspect a round" : "One round was read in this game") + "</p></div>";
    } else {
      html += '<div class="void"><p class="void__t">No rounds were read in this game.</p><p>The stream joined late or kept the board off screen, so there is no curve to show. The result above is still what the stream showed at the end.</p></div>';
    }
    if (turns.length) {
      html += '<section class="turns" aria-labelledby="turns-title"><h2 class="sub-t" id="turns-title">Turning points</h2><ol class="tps">' +
        turns.map(function (t) { return turnHtml(t, g); }).join("") + "</ol></section>";
    }
    if (sv !== undefined) html += luckHtml(sv);
    if (h.length) html += '<details class="tbl"><summary class="lbl">' + ico("i-table", "sm") + "All rounds as a table</summary>" + roundTable(h) + "</details>";
    html += "</div>" +
      '<aside class="round" data-round aria-labelledby="round-title">' +
      '<div class="round__top"><h2 class="round__st" id="round-title" tabindex="-1" data-round-title></h2><span class="round__tag" data-round-tag></span>' +
      (h.length > 1 ? '<span class="round__nav"><button type="button" class="nb" data-step="-1" aria-label="Previous round">' + ico("i-back") + "</button>" +
        '<button type="button" class="nb" data-step="1" aria-label="Next round">' + ico("i-arrow") + "</button></span>" : "") +
      '</div><div class="round__body" data-round-body aria-live="polite"></div></aside></div></section>';

    /* ---- how it was read ---- */
    html += '<section class="how" id="how" aria-labelledby="how-title"><div class="wrap"><h2 class="h2 sec-t" id="how-title">How this was read</h2><ul class="how__list">' +
      howItem("i-shield", p.conf.t, esc(p.conf.d) + (p.n ? "" : " Unconfirmed stays unconfirmed until Riot’s record says otherwise.")) +
      howItem("i-link", verified ? "Matched to Riot" : CUSTOM ? "Custom feed" : "Riot check pending", verified ? "This game is matched to Riot match " + esc(g.riot_reconciliation.match_id) + "."
        : CUSTOM ? "This recap comes from a feed other than NashMax’s, so it is shown as that feed sent it, with no official checks."
        : "When the official Riot match record is linked, this recap is checked against it and marked here.") +
      howItem("i-eye", "Public video only", "NashMax watches the public Twitch stream, the same pixels any viewer sees. It never touches the game client, its memory, or anyone’s inputs.") +
      howItem("i-clock", "After the game", "Recaps open once a game ends, and boards open in the solver only once the game is confirmed over. While a game is live NashMax shows placement odds and never a move.") +
      "</ul></div></section>";

    el.recap.innerHTML = html;
    if (NM.wireCopy) NM.wireCopy(el.recap);
    var round = el.recap.querySelector("[data-round]");
    round.querySelectorAll("[data-step]").forEach(function (b) {
      b.addEventListener("click", function () { if (b.getAttribute("aria-disabled") !== "true") select(S.sel + +b.dataset.step); });
    });
    el.recap.querySelectorAll("[data-turn]").forEach(function (b) {
      b.addEventListener("click", function () {
        select(+b.dataset.turn);
        var r = round.getBoundingClientRect();
        if (r.top < 0 || r.top > root.innerHeight * 0.66) round.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" });
      });
    });
    if (h.length) mountChart(h, turns); else renderRound();
    if (!initial && !REDUCED) { el.recap.classList.remove("is-in"); void el.recap.offsetWidth; el.recap.classList.add("is-in"); }
  }

  function fact(k, v, raw, tone) { return '<div><dt class="lbl">' + esc(k) + '</dt><dd class="dotnum"' + (tone ? ' data-tone="' + tone + '"' : "") + ">" + (raw ? v : esc(v)) + "</dd></div>"; }
  function howItem(icon, t, d) { return "<li>" + ico(icon) + "<p><b>" + esc(t) + "</b>" + d + "</p></li>"; }

  function roundTable(h) {
    return '<div class="tbl__scroll"><table><thead><tr><th scope="col">Round</th><th scope="col">AVP</th><th scope="col">Change</th><th scope="col">Top 4</th><th scope="col">1st</th><th scope="col">HP</th><th scope="col">Level</th><th scope="col">Gold</th></tr></thead><tbody>' +
      h.map(function (e) {
        return '<tr><th scope="row">' + esc(e.stage) + "</th><td>" + f2(e.avp) + "</td><td>" + (e.delta != null ? signed(e.delta) : "—") + "</td><td>" + pct(e.top4_pct) + "</td><td>" + pct(e.win_pct) +
          "</td><td>" + (e.hp != null ? e.hp : "—") + "</td><td>" + (e.level != null ? e.level : "—") + "</td><td>" + (e.gold != null ? e.gold : "—") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }

  /* ================================ shop luck ================================ */

  function luckHtml(sv) {
    if (!sv) {
      return '<section class="luck is-none" aria-labelledby="luck-title"><h2 class="sub-t" id="luck-title">Shop luck</h2>' +
        "<p>Not scored: fewer than four full shops were read cleanly in this game, too few to say whether the shops ran hot or cold.</p></section>";
    }
    var tone = sv.z >= 0.4 ? "good" : sv.z <= -0.4 ? "bad" : "even";
    var pos = Math.max(0, Math.min(100, (sv.z + 3) / 6 * 100));
    var dots = "";
    for (var k = 0; k <= 24; k++) dots += "<i" + (k % 4 === 0 ? ' class="is-tick"' : "") + "></i>";
    var row = function (t, seen, exp, z) {
      return "<div><dt>" + t + '</dt><dd><b class="dotnum">' + seen + "</b><span>vs " + (exp != null ? exp.toFixed(1) : "—") + " expected</span>" +
        (z != null ? '<span class="luck__z" data-tone="' + (z >= 0.4 ? "good" : z <= -0.4 ? "bad" : "even") + '">' + sigma(z) + "</span>" : "") + "</dd></div>";
    };
    return '<section class="luck" aria-labelledby="luck-title"><div class="luck__head"><h2 class="sub-t" id="luck-title">Shop luck</h2>' +
      '<p class="luck__verdict" data-tone="' + tone + '"><b>' + esc(sv.label) + "</b>" + (sv.pct != null ? '<span class="lbl">' + ordinal(sv.pct) + " percentile</span>" : "") + "</p></div>" +
      '<div class="luck__scale" role="img" aria-label="' + esc("Shop luck " + sigma(sv.z).replace("σ", " standard deviations") + (sv.pct != null ? ", " + ordinal(sv.pct) + " percentile" : "")) + '">' +
      '<div class="luck__dots">' + dots + '</div><span class="luck__mark" data-tone="' + tone + '" style="left:' + pos.toFixed(1) + '%"><b>' + esc(sigma(sv.z)) + "</b></span>" +
      '<span class="luck__ends lbl" aria-hidden="true"><span>Cold</span><span>Average</span><span>Hot</span></span></div>' +
      '<dl class="luck__rows">' + row("4- and 5-costs in the shop", sv.high, sv.highExp, sv.tierZ) + row("Copies of units you held", sv.hits, sv.hitsExp, sv.hitZ) + "</dl>" +
      '<p class="lbl luck__n">' + sv.shops + " shops read" + (sv.rerolls != null ? " · " + sv.rerolls + " rerolls" : "") + " · against the odds at each level</p></section>";
  }

  /* ================================ turning points ================================ */

  function changes(e, open) {
    var p = e.prev, out = [];
    if (!p) return out;
    if (p.hp != null && e.hp != null && p.hp !== e.hp) out.push("HP " + p.hp + " → " + e.hp);
    if (p.level != null && e.level != null && p.level !== e.level) out.push("Level " + p.level + " → " + e.level);
    if (p.gold != null && e.gold != null && Math.abs(p.gold - e.gold) >= 20) out.push("Gold " + p.gold + " → " + e.gold);
    if (open && p.board.length && e.board.length) {
      var before = Object.create(null);
      p.board.forEach(function (u) { if (u.c.id != null) before[u.c.id] = Math.max(before[u.c.id] || 0, u.star); });
      var joined = [], up = [];
      e.board.forEach(function (u) {
        if (u.c.id == null) return;
        if (!(u.c.id in before)) joined.push(u.c.name + (u.star > 1 ? " " + u.star + "★" : ""));
        else if (u.star > before[u.c.id]) up.push(u.c.name + " " + u.star + "★");
      });
      if (joined.length) out.push(joined.slice(0, 3).join(", ") + " joined");
      if (up.length) out.push(up.slice(0, 3).join(", "));
    }
    return out;
  }
  function turnHtml(t, g) {
    var e = t.e, good = e.delta < 0, ch = changes(e, g.unlocked);
    return '<li><button type="button" class="tp" data-turn="' + t.i + '" data-good="' + (good ? "1" : "0") + '" aria-label="' + esc(t.label + ", " + (e.prev ? e.prev.stage + " to " : "") + e.stage + ", average placement " + signed(e.delta) + ". Show this round") + '">' +
      '<span class="tp__n" aria-hidden="true">' + t.n + "</span>" +
      '<span class="tp__d dotnum" aria-hidden="true">' + dotNum(signed(e.delta)) + "</span>" +
      '<span class="tp__s" aria-hidden="true"><span class="tp__w">' + esc(t.label) + '</span><span class="lbl">' + esc((e.prev ? e.prev.stage + " → " : "") + e.stage) + " · AVP " + f2(e.prev ? e.prev.avp : e.avp) + " → " + f2(e.avp) + "</span></span>" +
      (ch.length ? '<span class="tp__c" aria-hidden="true">' + ch.map(function (c) { return "<span>" + esc(c) + "</span>"; }).join("") + "</span>" : "") +
      "</button></li>";
  }

  /* ================================ the round panel: the one board on the page ================================ */

  function renderRound() {
    var g = S.game, round = el.recap.querySelector("[data-round]");
    if (!g || !round) return;
    var body = round.querySelector("[data-round-body]"), title = round.querySelector("[data-round-title]"), tag = round.querySelector("[data-round-tag]");
    var h = g.avp_history, i = S.sel, e = h[i] || null, last = h.length - 1;
    var isFinal = !e || i === last;
    var useFinal = isFinal && g.unlocked && g.final_board.length > 0;
    var list = useFinal ? g.final_board : e ? e.board : [];
    var stage = useFinal ? g.final_stage || (e && e.stage) || "" : e ? e.stage : "";
    var level = useFinal ? (g.final_level != null ? g.final_level : e && e.level) : e && e.level;

    title.textContent = e ? e.stage : "Final";
    var turnN = -1;
    if (chart) chart.turns.forEach(function (t) { if (t.i === i) turnN = t.n; });
    tag.textContent = turnN > 0 ? "Turning point " + turnN : useFinal ? "Final board" : isFinal && e ? "Last round read" : "";
    tag.dataset.good = turnN > 0 ? (e.delta < 0 ? "1" : "0") : "";

    round.querySelectorAll("[data-step]").forEach(function (b) {
      var off = +b.dataset.step < 0 ? i <= 0 : i >= last;
      b.setAttribute("aria-disabled", off ? "true" : "false");
    });

    var html = "";
    if (e) {
      var d = e.delta;
      html += '<div class="round__read"><div class="round__avp"><span class="dotnum lit">' + dotNum(f2(e.avp)) + '</span><span class="lbl">Average placement</span>' +
        (d != null ? '<span class="round__d ' + (d < 0 ? "good" : d > 0 ? "bad" : "") + '">' + signed(d) + (e.prev ? " since " + esc(e.prev.stage) : "") + "</span>" : '<span class="round__d">First round read</span>') + "</div>" +
        '<dl class="round__odds"><div><dt class="lbl"><i class="k k--t4" aria-hidden="true"></i>Top 4</dt><dd class="dotnum">' + dotNum(pct(e.top4_pct)) + "</dd></div>" +
        '<div><dt class="lbl"><i class="k k--w" aria-hidden="true"></i>1st</dt><dd class="dotnum">' + dotNum(pct(e.win_pct)) + "</dd></div></dl></div>" +
        '<p class="round__hud lbl"><span>HP <b>' + (e.hp != null ? e.hp : "—") + "</b></span><span>Level <b>" + (e.level != null ? e.level : "—") + "</b></span><span>Gold <b>" + (e.gold != null ? e.gold : "—") + "</b></span></p>";
    }

    var boardLabel = (useFinal ? "Final board" : "Board at " + stage) + ", " + list.length + (list.length === 1 ? " unit" : " units");
    if (!g.unlocked) {
      html += '<div class="round__none is-locked"><p><b>Boards open once the game is confirmed over</b>The stream left this game before a result appeared, so boards and solver links wait' +
        (lockWait(g) || " a few minutes after it ends") + ".</p></div>";
    } else if (!list.length) {
      html += '<div class="round__none"><p><b>' + (isFinal && !e ? "Final board unavailable" : "Board unavailable for this round") + "</b>" +
        (isFinal && !e ? "The stream never showed a clean board in the last rounds." : "The stream didn’t show a clean board at " + esc(stage) + ".") + "</p></div>";
    } else {
      var hash = solverHash(g, { stage: stage, level: level, board: list, opponent: useFinal ? null : e && e.opponent });
      var code = plannerFor(list), traits = traitRows(useFinal ? g.final_traits : [], list);
      html += '<div class="round__board" data-rb>' + boardHtml(list, boardLabel) + "</div>" +
        '<p class="round__cap lbl">' + (useFinal ? "Final board · " : "") + list.length + (list.length === 1 ? " unit" : " units") + (level != null ? " · Level " + level : "") +
        (useFinal ? " · as last read at " + esc(stage || "the end") : "") + "</p>" +
        '<div class="round__acts">' +
        (code ? '<input type="text" class="sr" id="planner-code" value="' + esc(code) + '" readonly tabindex="-1" aria-hidden="true">' +
          '<button type="button" class="btn-chip" data-copy="planner-code" title="' + esc(code) + '">' + ico("i-copy") + '<span data-copy-label>Copy Team Planner</span></button>' : "") +
        (hash ? '<a class="solve" href="' + esc(ROOT + "solvers/#" + hash) + '">' + (!useFinal && e && e.opponent ? "Open this fight in the solver" : "Open in the solver") + ico("i-arrow", "sm") + "</a>" : "") +
        "</div>" +
        (traits.length ? traitList(traits) : "") + itemList(list);
    }
    if (!isFinal) html += '<button type="button" class="round__back" data-back>' + ico("i-back", "sm") + (g.final_board.length ? "Back to the final board" : "Back to the last round") + "</button>";
    body.innerHTML = html;
    wireBoard(body.querySelector("[data-rb]"), list);
    if (NM.wireCopy) NM.wireCopy(body);
    var back = body.querySelector("[data-back]");
    if (back) back.addEventListener("click", function () { select(last); title.focus({ preventScroll: true }); });
    el.recap.querySelectorAll("[data-turn]").forEach(function (b) { b.setAttribute("aria-current", +b.dataset.turn === i ? "true" : "false"); });
  }

  /* ================================ the chart ================================ */

  var chart = null;
  function mountChart(h, turns) {
    var host = el.recap.querySelector("[data-plot]");
    chart = { h: h, turns: turns, host: host, hover: -1, w: 0 };
    draw(!REDUCED);
    if (root.ResizeObserver) {
      var mine = chart;
      var ro = new ResizeObserver(function () { if (chart === mine && Math.abs(host.clientWidth - mine.w) > 2) draw(); });
      ro.observe(host);
    }
    host.addEventListener("pointermove", function (e) {
      if (e.pointerType !== "mouse") return;
      var i = nearest(e);
      if (i !== chart.hover) { chart.hover = i; paintCursor(); }
    });
    host.addEventListener("pointerleave", function () { chart.hover = -1; paintCursor(); });
    host.addEventListener("click", function (e) { var i = nearest(e); if (i >= 0) { chart.hover = -1; select(i); } });
    host.addEventListener("keydown", function (e) {
      var n = chart.h.length, i = S.sel;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") i = Math.min(n - 1, i + 1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") i = Math.max(0, i - 1);
      else if (e.key === "Home") i = 0;
      else if (e.key === "End") i = n - 1;
      else if (e.key === "PageUp") i = Math.min(n - 1, i + 5);
      else if (e.key === "PageDown") i = Math.max(0, i - 5);
      else return;
      e.preventDefault();
      select(i);
    });
    renderRound();
  }

  function select(i) {
    var n = S.game ? S.game.avp_history.length : 0;
    if (i < 0 || i >= n || i === S.sel) return;
    S.sel = i;
    hideTip();
    paintCursor();
    renderRound();
  }

  function nearest(e) {
    if (!chart || !chart.geo) return -1;
    var r = chart.host.getBoundingClientRect(), x = e.clientX - r.left, best = -1, bd = Infinity;
    chart.geo.xs.forEach(function (px, i) { var d = Math.abs(px - x); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  function svg(tag, attrs, parent) {
    var n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (parent) parent.appendChild(n);
    return n;
  }
  function txt(parent, x, y, s, cls, anchor) {
    var t = svg("text", { x: x, y: y, class: cls || "", "text-anchor": anchor || "start" }, parent);
    t.textContent = s;
    return t;
  }

  function draw(play) {
    var c = chart, h = c.h, W = Math.max(280, c.host.clientWidth || 600);
    c.w = W;
    var narrow = W < 560;
    var L = narrow ? 26 : 34, R = narrow ? 10 : 50;
    var gap = narrow ? 28 : 32;
    var A = { t: 20, h: narrow ? 156 : 222 };
    var O = { t: A.t + A.h + gap, h: narrow ? 84 : 104 };
    var P = { t: O.t + O.h + gap, h: narrow ? 42 : 52 };
    var H = P.t + P.h + 28;

    // indices are clamped to 0..MAX_INDEX by clean(), so the span is at most MAX_INDEX columns
    var fri = S.game && S.game.final_round_index != null ? S.game.final_round_index : 0;
    var lo = Math.min(h[0].round_index, 1), hi = Math.min(MAX_INDEX, Math.max(h[h.length - 1].round_index, fri));
    if (hi <= lo) { lo -= 1; hi += 1; }
    var x = function (ri) { return L + (ri - lo) / (hi - lo) * (W - L - R); };
    var ya = function (v) { return A.t + (Math.max(1, Math.min(8, v)) - 1) / 7 * A.h; };
    var yo = function (v) { return O.t + (1 - Math.max(0, Math.min(100, v)) / 100) * O.h; };

    c.host.innerHTML = "";
    var s = svg("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, class: "chart__svg" + (play ? " is-play" : ""), "aria-hidden": "true", focusable: "false" }, c.host);
    var defs = svg("defs", {}, s);
    var pat = svg("pattern", { id: "avp-dots", width: 6, height: 6, patternUnits: "userSpaceOnUse" }, defs);
    svg("circle", { cx: 3, cy: 3, r: 1.05, class: "c-area" }, pat);

    // stage columns and x labels: a faint rule at every x-1 round
    for (var ri = Math.max(1, Math.ceil(lo)); ri <= hi; ri++) {
      if ((ri - 1) % 6 !== 0) continue;
      var gx = x(ri), stn = 2 + Math.floor((ri - 1) / 6);
      svg("line", { x1: gx, x2: gx, y1: A.t - 6, y2: P.t + P.h, class: "c-stage" }, s);
      txt(s, gx, H - 8, stn + "-1", "c-x", gx < L + 20 ? "start" : "middle");
    }

    // panel 1: average placement, 1 at the top
    txt(s, L, A.t - 8, narrow ? "AVP · lower is better · dashed: 4.5" : "Average placement · lower is better · dashed line: the lobby average, 4.5", "c-cap");
    for (var v = 1; v <= 8; v++) {
      svg("line", { x1: L, x2: W - R, y1: ya(v), y2: ya(v), class: "c-grid" + (v === 1 || v === 8 ? " is-edge" : "") }, s);
      if (!narrow || (v !== 4 && v !== 5)) txt(s, L - 8, ya(v) + 4, String(v), "c-y", "end");
    }
    var mid = ya(4.5);
    svg("line", { x1: L, x2: W - R, y1: mid, y2: mid, class: "c-mid" }, s);
    txt(s, L - 8, mid + 3.5, "4.5", "c-midl", "end");

    var xs = h.map(function (e) { return x(e.round_index); });
    if (h.length > 1) {
      var area = "M" + xs[0] + "," + ya(8);
      h.forEach(function (e, i) { area += " L" + xs[i] + "," + ya(e.avp); });
      area += " L" + xs[xs.length - 1] + "," + ya(8) + " Z";
      svg("path", { d: area, fill: "url(#avp-dots)", class: "c-fill" }, s);
    }
    line(s, h, xs, function (e) { return ya(e.avp); }, "c-avp");

    // panel 2: Top 4 and 1st
    txt(s, L, O.t - 8, "Top 4 % · 1st %", "c-cap");
    [0, 50, 100].forEach(function (pv) {
      svg("line", { x1: L, x2: W - R, y1: yo(pv), y2: yo(pv), class: "c-grid" + (pv !== 50 ? " is-edge" : "") }, s);
      txt(s, L - 8, yo(pv) + 4, String(pv), "c-y", "end");
    });
    line(s, h, xs, function (e) { return e.top4_pct == null ? null : yo(e.top4_pct); }, "c-t4");
    line(s, h, xs, function (e) { return e.win_pct == null ? null : yo(e.win_pct); }, "c-w");
    if (!narrow) {
      var lastE = h[h.length - 1], ex = xs[xs.length - 1] + 9;
      var y4 = lastE.top4_pct != null ? yo(lastE.top4_pct) : null, y1 = lastE.win_pct != null ? yo(lastE.win_pct) : null;
      if (y4 != null && y1 != null && Math.abs(y4 - y1) < 13) { var m2 = (y4 + y1) / 2; y4 = m2 - 7; y1 = m2 + 7; if (lastE.win_pct > lastE.top4_pct) { var sw = y4; y4 = y1; y1 = sw; } }
      if (y4 != null) txt(s, ex, y4 + 3.5, "Top 4", "c-end");
      if (y1 != null) txt(s, ex, y1 + 3.5, "1st", "c-end");
      txt(s, ex, ya(lastE.avp) + 3.5, "AVP", "c-end");
    }

    // panel 3: HP as dot columns, a level number where it went up
    var hpCap = txt(s, L, P.t - 8, "HP · level", "c-cap"), capEnd = L + 96;
    try { capEnd = L + hpCap.getComputedTextLength() + 22; } catch (e) {}
    var dotsTall = narrow ? 5 : 6, step = P.h / dotsTall;
    var colW = Math.max(3, Math.min(9, (W - L - R) / Math.max(12, hi - lo + 1) * 0.42));
    var hpG = svg("g", { class: "c-hp" }, s), lastLvX = -Infinity;
    h.forEach(function (e, i) {
      if (e.hp == null) return;
      var lit = Math.ceil(e.hp / 100 * dotsTall);
      for (var k = 0; k < dotsTall; k++) svg("circle", { cx: xs[i], cy: P.t + P.h - step * (k + 0.5), r: Math.min(colW / 2, step * 0.36), class: k < lit ? "on" : "off", "data-i": i }, hpG);
      if (e.level != null && i > 0 && h[i - 1].level != null && e.level > h[i - 1].level && xs[i] > capEnd && xs[i] - lastLvX > 34) { txt(s, xs[i], P.t - 8, "Lv" + e.level, "c-lvl", "middle"); lastLvX = xs[i]; }
    });

    var dots = svg("g", { class: "c-pts" }, s);
    h.forEach(function (e, i) { svg("circle", { cx: xs[i], cy: ya(e.avp), r: 2.6 }, dots); });

    c.turns.forEach(function (t) {
      var cx = xs[t.i], cy = ya(t.e.avp);
      var g = svg("g", { class: "c-tp " + (t.e.delta < 0 ? "is-good" : "is-bad") }, s);
      svg("circle", { cx: cx, cy: cy, r: narrow ? 8.5 : 10 }, g);
      txt(g, cx, cy + (narrow ? 3.6 : 4), String(t.n), "", "middle");
    });

    c.hoverG = svg("g", { class: "c-cur is-hover" }, s);
    c.selG = svg("g", { class: "c-cur is-sel" }, s);
    c.geo = { xs: xs, ya: ya, yo: yo, A: A, O: O, P: P, W: W };
    paintCursor();
  }

  /* A series as solid runs between consecutive rounds and dotted bridges over rounds that weren't read. A reading
     with no neighbour to join (its rounds either side unread for this series) still gets a visible point. */
  function line(s, h, xs, yf, cls) {
    var solid = "", gap = "", prev = null, ys = h.map(yf);
    h.forEach(function (e, i) {
      var y = ys[i];
      if (y == null) { prev = null; return; }
      if (prev == null) solid += "M" + xs[i] + "," + y;
      else if (e.round_index - h[prev].round_index > 1) { gap += "M" + xs[prev] + "," + ys[prev] + " L" + xs[i] + "," + y; solid += " M" + xs[i] + "," + y; }
      else solid += " L" + xs[i] + "," + y;
      prev = i;
    });
    if (gap) svg("path", { d: gap, class: cls + " is-gap" }, s);
    if (solid) svg("path", { d: solid, class: cls, pathLength: 1 }, s);
    h.forEach(function (e, i) {
      if (ys[i] == null) return;
      var before = i > 0 && ys[i - 1] != null, after = i < h.length - 1 && ys[i + 1] != null;
      if (!before && !after) svg("circle", { cx: xs[i], cy: ys[i], r: 3.4, class: cls + "-pt" }, s);
    });
  }

  function cursorAt(g, i) {
    g.innerHTML = "";
    if (i < 0 || !chart.geo || !chart.h[i]) return;
    var G = chart.geo, e = chart.h[i], cx = G.xs[i];
    svg("line", { x1: cx, x2: cx, y1: G.A.t - 4, y2: G.P.t + G.P.h + 4, class: "c-cur__l" }, g);
    svg("circle", { cx: cx, cy: G.ya(e.avp), r: 5.5, class: "c-cur__avp" }, g);
    if (e.top4_pct != null) svg("circle", { cx: cx, cy: G.yo(e.top4_pct), r: 4, class: "c-cur__t4" }, g);
    if (e.win_pct != null) svg("circle", { cx: cx, cy: G.yo(e.win_pct), r: 4, class: "c-cur__w" }, g);
  }

  function paintCursor() {
    if (!chart || !chart.geo) return;
    cursorAt(chart.selG, S.sel);
    cursorAt(chart.hoverG, chart.hover !== S.sel ? chart.hover : -1);
    Array.prototype.forEach.call(chart.host.querySelectorAll(".c-hp circle"), function (d) { d.classList.toggle("is-sel", +d.getAttribute("data-i") === S.sel); });
    // the hover preview: a readout beside the pointer; the round panel changes only on click, tap or keys
    var tip = chart.host.querySelector(".chart__tip");
    if (chart.hover >= 0 && chart.hover !== S.sel) {
      var e = chart.h[chart.hover], G = chart.geo;
      if (!tip) { tip = document.createElement("div"); tip.className = "chart__tip"; tip.setAttribute("aria-hidden", "true"); chart.host.appendChild(tip); }
      tip.innerHTML = '<b class="lbl">' + esc(e.stage) + '</b><span><i class="k k--avp"></i><strong>' + f2(e.avp) + "</strong> AVP</span>" +
        (e.top4_pct != null ? '<span><i class="k k--t4"></i><strong>' + pct(e.top4_pct) + "</strong> Top 4</span>" : "") +
        (e.win_pct != null ? '<span><i class="k k--w"></i><strong>' + pct(e.win_pct) + "</strong> 1st</span>" : "") +
        (e.hp != null ? '<span><i class="k k--hp"></i><strong>' + e.hp + "</strong> HP</span>" : "") + '<em class="lbl">Click to inspect</em>';
      var left = G.xs[chart.hover];
      tip.style.left = left + "px";
      tip.style.top = Math.max(0, G.ya(e.avp) - 14) + "px";
      tip.classList.toggle("is-left", left > G.W * 0.62);
    } else if (tip) tip.remove();
    var cur = chart.h[S.sel];
    if (cur) {
      chart.host.setAttribute("aria-valuenow", String(S.sel + 1));
      chart.host.setAttribute("aria-valuetext", cur.stage + ": average placement " + f2(cur.avp) + (cur.top4_pct != null ? ", Top 4 " + pct(cur.top4_pct) : "") + (cur.win_pct != null ? ", 1st " + pct(cur.win_pct) : ""));
    }
  }

  /* ================================ start ================================ */

  // in-page anchors: this page sets <base> to the site root, so "#how" would leave the page
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    var t = document.getElementById(a.getAttribute("href").slice(1));
    if (!t) return;
    e.preventDefault();
    if (!t.hasAttribute("tabindex")) t.setAttribute("tabindex", "-1");
    t.focus({ preventScroll: true });
    t.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth" });
  });

  boot();
})(typeof window !== "undefined" ? window : globalThis);
