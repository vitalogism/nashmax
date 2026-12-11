/* Tutor sample recaps: four Set 19 games in the live feed's exact shape (nashmax-game-summary-v1).

   SAMPLE DATA. Every channel, game, board and number below is hand-authored to show the recap working.
   The page labels them "Sample" everywhere they appear. Champion and item ids are positions in
   solvers/data/set19_schema.json (the same ids the feed and the positioning solver use); names are filled
   from assets/set19-catalog.js so the two can never disagree. No augment data appears here, by design.

   The four games:
     hexwarden  game 1  2nd   a full 2-1 to 6-2 climb with one swing each way (exact elimination at 6-2)
     hexwarden  game 2  8th   out at 4-6, requeued at once: game 3 is on stream while game 2's recap stays
     lategamelux game 1 —     the stream left the game at 5-2: placement Unconfirmed
     benchwarmer game 1 ~5th  joined late, nothing read: an empty history and no final board

   One field goes beyond the feed: a round may carry `opponent` ({ name, board }), the board it fought,
   so the solver link opens the real fight. The feed omits it today; the page treats it as optional.
   Every round's AVP, Top 4 and 1st come from one 8-placement probability vector (dist), so the three always
   agree. Traits use the shared counter (assets/set19-board.js: K/DA counts star levels, emblems add their
   trait). Game 2 carries a duplicate 2-3 reading, as the stream reader sometimes emits one; the page keeps
   the later reading. shop_variance follows the feed's calibration: z = (seen - expected) / sqrt(n p (1 - p)),
   composite = the mean of the two, percentile = the normal CDF of the composite; null below four clean shops.
   Timestamps are set relative to page load so the requeue story reads in the present. */
(function (root) {
  "use strict";

  var CAT = root.NM_SET19, BOARD = root.NM_SET19_BOARD;
  if (!CAT || !BOARD) return;

  function champName(id) { var c = CAT.champs[id]; return c ? c[1] : "Unknown"; }
  function itemName(id) { var it = CAT.items[id]; return it ? it[1] : "Item"; }

  /* a board is [[champion id, slot 0-27 (row 0 is the front row), star, [item ids]], ...] */
  function board(spec) {
    return spec.map(function (u) {
      return { champion_id: u[0], name: champName(u[0]), star: u[2], slot: u[1], row: Math.floor(u[1] / 7), col: u[1] % 7,
        items: (u[3] || []).map(function (id) { return { id: id, name: itemName(id) }; }) };
    });
  }
  function traits(spec) {
    var count = BOARD.traitCount(spec.map(function (u) { return { champion_id: u[0], star: u[2], items: u[3] || [] }; }));
    return Object.keys(count).map(function (t) { return { id: +t, name: CAT.traits[t][0], count: count[t] }; })
      .sort(function (a, b) { return b.count - a.count || a.id - b.id; });
  }
  /* round_index as the feed counts it: 2-1 is 1, carousels (x-4) are skipped, six rounds a stage */
  function roundIndex(stage) {
    var p = stage.split("-"), s = +p[0], r = +p[1];
    return 1 + (s - 2) * 6 + (r < 4 ? r - 1 : r - 2);
  }
  function r2(x) { return Math.round(x * 100) / 100; }
  /* The placement distribution behind a sample round: 1st..8th probabilities summing to 1 with the given
     average placement, p_k proportional to exp(theta * k) (the flattest vector with that mean). Sample
     shaping, not a model; Top 4 and 1st are read off the same vector. */
  function dist(avp) {
    var target = Math.max(1.05, Math.min(7.95, avp)), lo = -30, hi = 30, p = null;
    var at = function (th) { var w = [], z = 0; for (var k = 1; k <= 8; k++) { w.push(Math.exp(th * (k - 4.5))); z += w[k - 1]; } return w.map(function (x) { return x / z; }); };
    var mean = function (v) { return v.reduce(function (m, x, k) { return m + x * (k + 1); }, 0); };
    for (var i = 0; i < 80; i++) { var mid = (lo + hi) / 2; p = at(mid); if (mean(p) < target) lo = mid; else hi = mid; }
    return p;
  }
  function odds(avp) {
    var p = dist(avp);
    return { top4: r2((p[0] + p[1] + p[2] + p[3]) * 100), first: r2(p[0] * 100) };
  }
  /* shop luck from what the reader saw, calibrated as the feed does it */
  function erf(x) {
    var t = 1 / (1 + 0.3275911 * Math.abs(x)), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
    return x < 0 ? -y : y;
  }
  function shopVariance(o) {
    if (!o) return null;
    var n = o.shops * 5;
    var z = function (seen, exp) { var p = exp / n; return r2((seen - exp) / Math.sqrt(n * p * (1 - p))); };
    var tz = z(o.high, o.highExp), hz = z(o.hits, o.hitsExp), comp = r2((tz + hz) / 2);
    var pct = Math.round(50 * (1 + erf(comp / Math.SQRT2)));
    return { shops_sampled: o.shops, slots_sampled: n, rerolls_seen: o.rerolls, buys_seen: o.buys, high_cost_seen: o.high, high_cost_expected: o.highExp,
      tier_z: tz, hits_seen: o.hits, hits_expected: o.hitsExp, hit_z: hz, composite_z: comp, percentile: pct,
      label: comp >= 1 ? "Highroll" : comp >= 0.4 ? "Above average" : comp > -0.4 ? "Average" : comp > -1 ? "Below average" : "Lowroll" };
  }

  /* rows: [stage, avp, hp, level, gold, board key, opponent key?] */
  function history(rows, boards, opps, t0, t1) {
    var prev = null, n = rows.length;
    return rows.map(function (row, i) {
      var b = boards[row[5]] || [], od = odds(row[1]);
      var e = {
        stage: row[0], round_index: roundIndex(row[0]), ts: Math.round((t0 + (t1 - t0) * (i + 0.5) / n) * 1000) / 1000,
        avp: row[1], top4_pct: od.top4, win_pct: od.first, delta_avp: prev == null ? null : r2(row[1] - prev),
        slug: "s" + row[0].replace("-", "") + row[5], hp: row[2], level: row[3], gold: row[4], board: board(b), traits: traits(b),
      };
      if (row[6] && opps[row[6]]) e.opponent = { name: opps[row[6]].name, board: board(opps[row[6]].board) };
      prev = row[1];
      return e;
    });
  }

  function summary(o, now) {
    var ended = now - o.endedAgo, started = ended - o.duration;
    var h = o.rows ? history(o.rows, o.boards, o.opps || {}, started, ended) : [];
    var fb = o.finalBoard ? o.boards[o.finalBoard] : [];
    var last = h.length ? h[h.length - 1] : null;
    return {
      schema_version: "nashmax-game-summary-v1",
      summary_id: o.id,
      channel: o.channel,
      streamer: o.streamer,
      local_game_id: o.game,
      patch: "pbe",
      started_at: Math.round(started * 1000) / 1000,
      ended_at: Math.round(ended * 1000) / 1000,
      duration_sec: o.duration,
      end_reason: o.endReason,
      inferred_placement: o.placement,
      placement_confidence: o.confidence,
      final_stage: o.finalStage,
      final_round_index: roundIndex(o.finalStage),
      final_hp: o.finalHp,
      final_level: o.finalLevel != null ? o.finalLevel : last ? last.level : null,
      rounds_recorded: o.recorded,
      accepted_planning_rounds: o.accepted != null ? o.accepted : h.length,
      avp_history: h,
      final_board: board(fb),
      final_traits: traits(fb),
      riot_reconciliation: { status: "pending", match_id: null },
      shop_variance: shopVariance(o.shops),
      solver_unlocked: true,
      solver_unlock_at: Math.round((ended + 300) * 1000) / 1000,
      sample: true,
    };
  }

  /* ---------------- hexwarden, game 1: K/DA into 2nd ---------------- */
  var KDA = {
    e2: [[19, 2, 1, [4]], [6, 3, 1, []], [4, 4, 1, []], [7, 23, 1, [2]]],
    e5: [[19, 2, 2, [34]], [6, 3, 2, []], [4, 4, 1, []], [7, 23, 1, [2]], [24, 24, 1, []]],
    m6: [[19, 2, 2, [34]], [6, 3, 2, []], [4, 4, 2, []], [39, 21, 1, []], [7, 23, 2, [28]], [24, 24, 1, []]],
    m7: [[19, 2, 2, [34]], [6, 3, 2, []], [4, 4, 2, []], [39, 21, 1, []], [7, 23, 2, [28]], [24, 24, 1, []], [46, 25, 1, [11]]],
    r8: [[19, 2, 2, [34]], [58, 3, 1, [37]], [6, 4, 2, []], [4, 5, 2, []], [39, 21, 2, []], [7, 22, 2, []], [49, 24, 2, [28, 11]], [46, 25, 2, []]],
    r8b: [[19, 2, 2, [34]], [58, 3, 1, [37, 41]], [6, 4, 2, []], [4, 5, 2, []], [39, 21, 2, []], [7, 22, 2, []], [49, 24, 2, [28, 11, 23]], [46, 25, 2, []]],
    l9: [[19, 2, 2, [34]], [58, 3, 2, [37, 41]], [6, 4, 2, []], [4, 5, 2, []], [39, 21, 2, []], [7, 22, 2, []], [49, 24, 2, [28, 11, 23]], [46, 26, 2, []], [42, 27, 2, [17, 15]]],
    end: [[19, 2, 2, [34]], [58, 3, 2, [37, 41]], [6, 4, 2, []], [71, 5, 1, [22]], [39, 21, 2, []], [7, 22, 2, []], [49, 24, 2, [28, 11, 23]], [46, 26, 2, []], [42, 27, 2, [17, 15]]],
  };
  var KDA_OPP = {
    rock: { name: "Lobby opponent", board: [[17, 1, 2, []], [8, 2, 2, [34, 41]], [68, 3, 1, []], [45, 4, 2, [37]], [22, 23, 2, [21]], [63, 24, 1, [9, 22]], [1, 25, 2, []], [11, 26, 2, [17]]] },
    beach: { name: "Lobby opponent", board: [[10, 2, 2, []], [70, 3, 2, [30, 41]], [29, 4, 2, []], [40, 5, 2, [36]], [84, 22, 1, [29]], [16, 24, 2, [17, 15]], [54, 25, 1, [12]], [14, 26, 2, []]] },
  };
  var KDA_ROWS = [
    ["2-1", 4.48, 100, 4, 4, "e2"], ["2-2", 4.31, 100, 4, 9, "e2"], ["2-3", 4.12, 98, 4, 15, "e2"],
    ["2-5", 3.96, 96, 5, 22, "e5"], ["2-6", 4.05, 94, 5, 27, "e5"], ["2-7", 4.19, 92, 5, 33, "e5"],
    ["3-1", 4.02, 90, 6, 30, "m6"], ["3-2", 4.73, 79, 6, 36, "m6"],
    ["3-5", 4.88, 72, 7, 31, "m7"], ["3-6", 5.04, 64, 7, 40, "m7"], ["3-7", 4.91, 58, 7, 48, "m7"],
    ["4-1", 5.12, 50, 7, 56, "m7"], ["4-2", 4.18, 50, 8, 8, "r8", "rock"], ["4-3", 3.86, 50, 8, 14, "r8"],
    ["4-5", 3.41, 47, 8, 22, "r8b"], ["4-6", 3.30, 47, 8, 30, "r8b"], ["4-7", 3.12, 47, 8, 38, "r8b"],
    ["5-1", 2.60, 47, 9, 6, "l9", "beach"], ["5-2", 2.48, 41, 9, 12, "l9"], ["5-3", 2.29, 41, 9, 20, "l9"],
    ["5-5", 2.37, 35, 9, 26, "l9"], ["5-7", 2.21, 35, 9, 30, "l9"],
    ["6-1", 2.05, 24, 9, 18, "end"], ["6-2", 2.02, 24, 9, 24, "end"],
  ];

  /* ---------------- hexwarden, game 2: Rock into 8th ---------------- */
  var ROCK = {
    e3: [[8, 2, 1, [4]], [17, 3, 1, []], [11, 24, 1, [1]]],
    e5: [[8, 2, 1, [34]], [17, 3, 1, []], [45, 4, 1, []], [11, 24, 2, [1]], [1, 25, 1, []]],
    m6: [[8, 2, 2, [34]], [17, 3, 2, []], [45, 4, 1, []], [11, 24, 2, [17]], [1, 25, 2, []], [63, 26, 1, [9]]],
    r7: [[8, 2, 2, [34]], [17, 3, 2, []], [45, 4, 1, [37]], [59, 5, 1, []], [11, 24, 2, [17]], [1, 25, 2, []], [63, 26, 1, [9, 22, 15]]],
  };
  var ROCK_OPP = {
    kda: { name: "Lobby opponent", board: [[19, 2, 2, [34]], [58, 3, 1, [37]], [6, 4, 2, []], [39, 21, 2, []], [7, 22, 2, []], [49, 24, 2, [28, 11]], [46, 25, 2, []]] },
  };
  var ROCK_ROWS = [
    ["2-1", 4.21, 100, 4, 6, "e3"], ["2-2", 4.35, 96, 4, 10, "e3"], ["2-3", 4.57, 92, 4, 16, "e3"], ["2-3", 4.60, 92, 4, 16, "e3"],
    ["2-5", 4.92, 86, 5, 20, "e5"], ["2-6", 5.10, 80, 5, 24, "e5"], ["2-7", 5.28, 74, 5, 28, "e5"],
    ["3-1", 5.40, 66, 6, 22, "m6"], ["3-2", 5.86, 58, 6, 26, "m6"], ["3-3", 6.05, 49, 6, 30, "m6"],
    ["3-5", 6.32, 40, 6, 34, "m6"], ["3-6", 6.20, 33, 6, 38, "m6"], ["3-7", 6.41, 27, 6, 42, "m6"],
    ["4-1", 6.12, 21, 7, 4, "r7"], ["4-2", 7.05, 13, 7, 8, "r7", "kda"], ["4-3", 7.22, 9, 7, 2, "r7"],
    ["4-5", 7.61, 4, 7, 6, "r7"], ["4-6", 7.93, 4, 7, 10, "r7"],
  ];

  /* ---------------- lategamelux, game 1: Hyperpop, off screen at 5-2 ---------------- */
  var POP = {
    e5: [[5, 2, 1, [4]], [24, 24, 1, []], [13, 23, 1, [2]], [32, 25, 1, [1]], [15, 3, 1, []]],
    m6: [[5, 2, 2, [34]], [24, 24, 2, []], [13, 23, 2, [28]], [32, 25, 1, [17]], [15, 3, 1, []], [14, 26, 1, []]],
    m7: [[5, 2, 2, [34]], [24, 24, 2, []], [13, 23, 2, [28]], [32, 25, 2, [17]], [15, 3, 2, []], [14, 26, 2, []], [45, 4, 1, [37]]],
    r8: [[5, 2, 2, [34, 37]], [24, 24, 2, []], [13, 23, 2, [28, 21]], [32, 25, 2, [17, 15]], [15, 3, 2, []], [14, 26, 2, []], [45, 4, 2, [41]], [60, 22, 1, [11]]],
  };
  var POP_ROWS = [
    ["2-5", 4.62, 92, 5, 18, "e5"], ["2-6", 4.40, 90, 5, 24, "e5"], ["2-7", 4.21, 90, 5, 30, "e5"],
    ["3-1", 4.33, 85, 6, 26, "m6"], ["3-2", 3.81, 85, 6, 32, "m6"], ["3-3", 3.70, 85, 6, 38, "m6"],
    ["3-5", 3.92, 79, 7, 30, "m7"], ["3-6", 4.30, 71, 7, 36, "m7"], ["3-7", 4.25, 71, 7, 44, "m7"],
    ["4-1", 4.11, 66, 7, 50, "m7"], ["4-2", 3.62, 66, 8, 12, "r8"], ["4-3", 3.70, 61, 8, 18, "r8"],
    ["4-5", 3.55, 61, 8, 26, "r8"], ["4-6", 3.88, 52, 8, 30, "r8"], ["4-7", 3.73, 47, 8, 36, "r8"],
    ["5-1", 3.58, 38, 8, 40, "r8"],
  ];

  var STREAMERS = {
    hexwarden: { login: "hexwarden", tier: 1, role: "pro", region: "NA", viewers: 2400, is_challenger: true },
    lategamelux: { login: "lategamelux", tier: 2, role: "streamer", region: "EUW", viewers: 610, is_challenger: false },
    benchwarmer: { login: "benchwarmer", tier: 3, role: "streamer", region: "OCE", viewers: 95, is_challenger: false },
  };

  function build() {
    var now = Date.now() / 1000;
    var games = [
      summary({ id: "sample-hexwarden-g2", channel: "hexwarden", streamer: STREAMERS.hexwarden, game: 2, endedAgo: 190, duration: 1428.4,
        endReason: "eliminated", placement: 8, confidence: "exact_elim", finalStage: "4-6", finalHp: 0,
        recorded: 18, rows: ROCK_ROWS, boards: ROCK, opps: ROCK_OPP, finalBoard: "r7",
        shops: { shops: 12, rerolls: 9, buys: 13, high: 4, highExp: 8.6, hits: 3, hitsExp: 6.9 } }, now),
      summary({ id: "sample-hexwarden-g1", channel: "hexwarden", streamer: STREAMERS.hexwarden, game: 1, endedAgo: 190 + 1428.4 + 74, duration: 1878.3,
        endReason: "eliminated", placement: 2, confidence: "exact_elim", finalStage: "6-2", finalHp: 0,
        recorded: 26, rows: KDA_ROWS, boards: KDA, opps: KDA_OPP, finalBoard: "end",
        shops: { shops: 14, rerolls: 11, buys: 16, high: 17, highExp: 13.4, hits: 11, hitsExp: 7.8 } }, now),
      summary({ id: "sample-lategamelux-g1", channel: "lategamelux", streamer: STREAMERS.lategamelux, game: 1, endedAgo: 2 * 3600 + 540, duration: 1502.6,
        endReason: "left_game", placement: null, confidence: "incomplete", finalStage: "5-2", finalHp: 38,
        recorded: 16, rows: POP_ROWS, boards: POP, finalBoard: "r8",
        shops: { shops: 9, rerolls: 5, buys: 10, high: 6, highExp: 5.8, hits: 5, hitsExp: 5.4 } }, now),
      summary({ id: "sample-benchwarmer-g1", channel: "benchwarmer", streamer: STREAMERS.benchwarmer, game: 1, endedAgo: 5 * 3600 + 1260, duration: 2040,
        endReason: "left_game", placement: 5, confidence: "hp_rank_on_exit", finalStage: "5-5", finalHp: 12, finalLevel: 8,
        recorded: 3, accepted: 0, rows: null, boards: {}, finalBoard: null }, now),
    ];
    /* the channel list, as /api/channels returns it; live_game is sample-only (game 3 under way) */
    var channels = ["hexwarden", "lategamelux", "benchwarmer"].map(function (ch) {
      var mine = games.filter(function (g) { return g.channel === ch; });
      var latest = mine[0];
      var row = { channel: ch, games: mine.length, latest_ended_at: latest.ended_at, latest_placement: latest.inferred_placement,
        latest_stage: latest.final_stage, latest_summary_id: latest.summary_id, streamer: latest.streamer,
        recent_placements: mine.map(function (g) { return g.inferred_placement; }) };
      if (ch === "hexwarden") row.live_game = { local_game_id: 3, started_at: Math.round((now - 112) * 1000) / 1000 };
      return row;
    });
    return { summaries: games, channels: channels };
  }

  root.NM_TUTOR_SAMPLES = { build: build, dist: dist };
})(window);
