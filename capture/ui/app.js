/* NashMax Capture deck: replays the sample Set 19 game round by round, talks to the native host through
   window.webkit.messageHandlers.nm (macOS) or window.__TAURI__.core.invoke (Windows), and falls back to
   browser behaviour when opened from disk. */
(function () {
  "use strict";

  var G = window.NMGame, R = G.ROUNDS;
  var $ = function (id) { return document.getElementById(id); };
  var body = document.body;
  var WEBKIT = !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.nm);
  var TAURI = !!(window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke);
  var NATIVE = WEBKIT || TAURI;
  var IS_WINDOWS = (window.NM_NATIVE && window.NM_NATIVE.platform === "windows") ||
    /Windows/i.test(navigator.userAgent || "");
  if (IS_WINDOWS) body.classList.add("is-windows");
  var ROUND_MS = 1500;

  /* ------------------------------------------------------------ bridge */
  function bridge(cmd, arg) {
    if (WEBKIT) {
      try { return Promise.resolve(window.webkit.messageHandlers.nm.postMessage({ cmd: cmd, arg: arg === undefined ? null : arg })); }
      catch (e) { return Promise.reject(e); }
    }
    if (TAURI) {
      try { return window.__TAURI__.core.invoke("nm_bridge", { cmd: cmd, arg: arg === undefined ? null : arg }); }
      catch (e) { return Promise.reject(e); }
    }
    return Promise.resolve(browserBridge(cmd, arg));
  }
  function browserBridge(cmd, arg) {
    switch (cmd) {
      case "checkTftWindow": return { found: false, status: "Browser preview — open the app to scan" };
      case "captureTestFrame": return { granted: false, browser: true, message: "Test frames need the NashMax Capture app; a browser tab cannot read the screen." };
      case "openDaily": window.open("http://127.0.0.1:8765/daily/", "_blank", "noopener"); return { ok: true, url: "http://127.0.0.1:8765/daily/" };
      case "setCompactMode": body.classList.toggle("is-forced-compact", !!arg); return { ok: true };
      case "authStatus": return { signedIn: false, storage: "", native: false, message: "" };
      case "authStartBrowser": case "authLogin": case "authRegister": case "authForgotPassword": case "authExchangeCode":
        return { ok: false, message: "Sign-in runs in the NashMax Capture app. In a browser, use nashmax.com/account." };
      case "openAccountWeb": window.open("http://127.0.0.1:8765/account/", "_blank", "noopener"); return { ok: true };
      case "saveTraceJson": {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([arg], { type: "application/json" }));
        a.download = "set19-dummy-trace.json"; a.click();
        return { ok: true, path: "Downloads/set19-dummy-trace.json" };
      }
      default: return { ok: true };
    }
  }

  /* ------------------------------------------------------------ helpers */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function dotNum(t) { return esc(t).replace(/\./g, '<span class="pt"><span class="sr">.</span></span>'); }
  function champ(api) { var c = G.CHAMPS[api]; return { api: api, name: c[0], cost: c[1], traits: c[2] }; }
  function portrait(api) { return "icons/champs/" + api + ".webp"; }
  function itemSrc(k) { return "icons/items/" + k + ".webp"; }
  function clock(sec) { sec = Math.round(sec); return String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0"); }
  function ordinal(n) { return n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"); }
  function signed(v, digits) { return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(digits); }
  function hex(tier) {
    return '<svg viewBox="0 0 40 44" aria-hidden="true"><polygon class="hex--' + tier + '" points="20,2 38,12.5 38,31.5 20,42 2,31.5 2,12.5"/></svg>';
  }
  var seed = 7;
  function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

  /* ------------------------------------------------------------ static pieces */
  (function wordmark() {
    var sym = document.getElementById("wordmark");
    document.querySelectorAll("[data-wordmark]").forEach(function (svg) {
      svg.innerHTML = '<circle class="halo" cx="385" cy="35" r="5"/>' + sym.innerHTML;
      svg.setAttribute("fill", "currentColor");
    });
  })();

  var SQ3 = Math.sqrt(3), HW = SQ3 * 10, BW = HW * 7.5, BH = 66;
  function centre(slot) { var r = Math.floor(slot / 7), c = slot % 7; return [HW / 2 + c * HW + (r % 2 ? HW / 2 : 0), 10.5 + r * 15]; }
  (function hexes() {
    var s = '<svg class="board__hex" viewBox="0 0 ' + BW.toFixed(1) + " " + BH + '" aria-hidden="true">';
    for (var slot = 0; slot < 28; slot++) {
      var c = centre(slot), p = [];
      for (var k = 0; k < 6; k++) { var a = Math.PI / 180 * (60 * k - 90); p.push((c[0] + 9.1 * Math.cos(a)).toFixed(2) + "," + (c[1] + 9.1 * Math.sin(a)).toFixed(2)); }
      s += '<polygon class="' + (slot < 7 ? "is-front" : "") + '" points="' + p.join(" ") + '"/>';
    }
    $("board").innerHTML = s + "</svg>";
  })();

  // placement distribution: eight plain bars, 1st to 8th, scaled to the likeliest place
  function distCols(el) {
    var html = "";
    for (var i = 0; i < 8; i++) html += '<div class="nmo__col"><span class="nmo__bar"><i></i></span><b>' + (i + 1) + "</b></div>";
    el.innerHTML = html;
  }
  function lightDist(el, probs) {
    var max = Math.max.apply(null, probs.concat([1]));
    Array.prototype.forEach.call(el.children, function (col, i) {
      var p = probs[i] || 0;
      col.querySelector("i").style.height = (p > 0 ? Math.max(5, p / max * 100) : 0).toFixed(1) + "%";
      col.title = ordinal(i + 1) + " · " + Math.round(p) + "%";
    });
  }
  distCols($("oDist"));
  for (var b = 0; b < 9; b++) $("bench").appendChild(document.createElement("li"));

  /* ------------------------------------------------------------ state */
  var S = { idx: -1, state: "standby", speed: 1, timers: [], rr: 0, buy: 0, units: {} };

  function setState(st) {
    S.state = st;
    body.dataset.state = st;
    $("recLabel").textContent = { standby: "Standby", live: "Recording · Set 19", paused: "Paused · " + (R[S.idx] ? R[S.idx].s : "1-1"), done: "Game complete" }[st];
    var o = $("odds");
    o.dataset.state = st;
    o.classList.toggle("nmo--wait", st === "standby");
    $("oState").textContent = { standby: "Standby", live: "Live · sample", paused: "Paused · sample", done: "Final read · sample" }[st];
    var go = $("goBtn");
    go.disabled = st === "live";
    $("goLabel").textContent = st === "live" ? "Recording " + (R[S.idx] ? R[S.idx].s : "1-1") : st === "paused" ? "Resume recording" : st === "done" ? "Simulate another game" : "Simulate live Set 19 game";
    var pause = $("pauseBtn");
    pause.disabled = st === "standby" || st === "done";
    pause.setAttribute("aria-label", st === "paused" ? "Resume" : "Pause");
    pause.querySelector("use").setAttribute("href", st === "paused" ? "#i-play" : "#i-pause");
    $("stepBtn").disabled = st === "done";
    $("resetBtn").disabled = st === "standby";
    bridge("stateChanged", { recording: st === "live", state: st, stage: R[S.idx] ? R[S.idx].s : null }).catch(function () {});
  }

  function clearTimers() { S.timers.forEach(clearTimeout); S.timers = []; }

  /* ------------------------------------------------------------ rendering a round */
  function renderHud(r) {
    function put(id, html, cls) { var el = $(id); if (el.innerHTML !== html) { el.innerHTML = html; el.classList.remove("is-tick"); void el.offsetWidth; el.classList.add("is-tick"); } el.classList.toggle("is-hot", !!cls); el.classList.remove("is-none"); }
    if (!r) { ["hStage", "hHp", "hGold", "hLvl", "hStreak"].forEach(function (id) { $(id).textContent = "–"; $(id).className = "num is-none"; }); return; }
    put("hStage", esc(r.s));
    put("hHp", esc(String(r.hp)), r.hp <= 50);
    put("hGold", esc(String(r.gold)));
    put("hLvl", esc(String(r.lvl)));
    put("hStreak", r.streak === 0 ? "0" : (r.streak > 0 ? "+" : "−") + Math.abs(r.streak), r.streak <= -3);
  }

  function renderBoard(r, instant) {
    var grid = $("board"), seen = {};
    $("boardEmpty").hidden = !!(r && r.board.length);
    (r ? r.board : []).forEach(function (u) {
      var api = u[0], c = champ(api), p = centre(u[1]), el = S.units[api];
      seen[api] = true;
      if (!el) {
        el = document.createElement("div");
        el.className = "u";
        el.dataset.cost = c.cost;
        el.title = c.name + " · " + c.traits;
        el.innerHTML = '<span class="u__ring"><img src="' + portrait(api) + '" alt="' + esc(c.name) + '" width="64" height="64"></span><span class="u__stars"></span><span class="u__items"></span>';
        if (instant) el.style.animation = "none";
        grid.appendChild(el);
        S.units[api] = el;
      }
      el.style.setProperty("--x", (p[0] / BW * 100).toFixed(2));
      el.style.setProperty("--y", (p[1] / BH * 100).toFixed(2));
      var star = String(u[2]);
      if (el.dataset.star && el.dataset.star !== star && !instant) { el.classList.remove("is-up"); void el.offsetWidth; el.classList.add("is-up"); }
      if (el.dataset.star !== star) { el.dataset.star = star; el.querySelector(".u__stars").innerHTML = new Array(u[2] + 1).join("<i></i>"); }
      var key = u[3].join(",");
      if (el.dataset.items !== key) {
        var had = el.dataset.items ? el.dataset.items.split(",") : [];
        el.dataset.items = key;
        el.querySelector(".u__items").innerHTML = u[3].map(function (k) {
          return '<img src="' + itemSrc(k) + '" alt="' + esc(G.ITEMS[k]) + '" title="' + esc(G.ITEMS[k]) + '"' + (had.indexOf(k) >= 0 || instant ? ' style="animation:none"' : "") + ">";
        }).join("");
      }
    });
    Object.keys(S.units).forEach(function (api) { if (!seen[api]) { S.units[api].remove(); delete S.units[api]; } });
  }

  function renderBench(r) {
    var bench = r ? r.bench : [];
    Array.prototype.forEach.call($("bench").children, function (li, i) {
      var api = bench[i];
      if ((li.dataset.api || "") === (api || "")) return;
      li.dataset.api = api || "";
      li.className = api ? "has" : "";
      if (api) { var c = champ(api); li.dataset.cost = c.cost; li.title = c.name; li.innerHTML = '<img src="' + portrait(api) + '" alt="' + esc(c.name) + '">'; }
      else { li.removeAttribute("data-cost"); li.removeAttribute("title"); li.innerHTML = ""; }
    });
    var rack = r ? r.rack : [], key = rack.join(",");
    if ($("rack").dataset.key !== key) {
      $("rack").dataset.key = key;
      $("rack").innerHTML = rack.map(function (k) { return '<li><img src="' + itemSrc(k) + '" alt="' + esc(G.ITEMS[k]) + '" title="' + esc(G.ITEMS[k]) + '"></li>'; }).join("");
    }
    var augs = R.slice(0, S.idx + 1).filter(function (x) { return x.aug; });
    var line = S.idx >= 0 ? ['<span>' + hex("enc") + esc(G.ENCOUNTER) + "</span>"] : [];
    augs.forEach(function (x) { line.push("<span>" + hex(x.aug.tier) + esc(x.aug.pick) + "</span>"); });
    var html = line.join("");
    if ($("augline").dataset.html !== html) { $("augline").dataset.html = html; $("augline").innerHTML = html; }
  }

  function renderOdds(r, prev) {
    if (!r) {
      $("oAvp").textContent = "–"; $("oTop4").innerHTML = "–%"; $("oFirst").innerHTML = "–%";
      $("oDelta").textContent = ""; $("oDelta").className = "nmo__delta";
      $("oStage").textContent = "Stage –";
      lightDist($("oDist"), [0, 0, 0, 0, 0, 0, 0, 0]);
      return;
    }
    $("oStage").textContent = "Stage " + r.s;
    $("oAvp").innerHTML = dotNum(r.avp.toFixed(2));
    $("oTop4").textContent = Math.round(r.top4) + "%";
    $("oFirst").textContent = Math.round(r.first) + "%";
    var d = prev ? r.avp - prev.avp : 0, el = $("oDelta");
    if (Math.abs(d) < 0.005) { el.textContent = ""; el.className = "nmo__delta"; }
    else { el.textContent = signed(d, 2); el.className = "nmo__delta " + (d < 0 ? "good" : "bad"); }
    lightDist($("oDist"), r.probs);
    $("odds").setAttribute("aria-label", "Sample odds at " + r.s + ". Average placement " + r.avp.toFixed(2) + ". Top 4 " + Math.round(r.top4) + " percent. First " + Math.round(r.first) + " percent.");
  }

  /* ------------------------------------------------------------ pipeline cells */
  var BASE = { enc: 2.4, shop: 0.65, arm: 1.7, item: 6.9, car: 3.2 };
  function cell(k) { return document.querySelector('.cell[data-cell="' + k + '"]'); }
  function hit(k, r, instant) {
    var el = cell(k);
    if (!el) return;
    var ms = k === "enc" ? BASE.enc : BASE[k] * (0.86 + rand() * 0.28);
    el.querySelector("[data-v]").textContent = (k === "shop" ? ms.toFixed(2) : ms.toFixed(1)) + " ms";
    cellSub(k, r);
    if (instant) return;
    el.classList.remove("is-hit"); void el.offsetWidth; el.classList.add("is-hit");
    clearTimeout(el._t); el._t = setTimeout(function () { el.classList.remove("is-hit"); }, 900);
  }
  function cellSub(k, r) {
    var s = cell(k).querySelector("[data-s]");
    if (k === "enc") { s.textContent = r ? G.ENCOUNTER + " · 1-1 locked" : "Waiting for 1-1"; cell(k).toggleAttribute("data-locked", !!r); }
    if (k === "shop") s.textContent = "99.9% · R" + S.rr + " B" + S.buy;
    if (k === "arm") {
      var last = R.slice(0, S.idx + 1).filter(function (x) { return x.aug; }).pop();
      s.textContent = last ? "100% · " + last.s + " · " + last.aug.offers.length + " offers" + (last.aug.rerolled.length ? " + " + last.aug.rerolled.length + " RR" : "") : "100% · 2-1 3-2 4-2";
    }
    if (k === "item") s.textContent = "98.2% local · sticky lock";
    if (k === "car") s.textContent = "9-slot + rack" + (r ? " · " + r.bench.length + "/9" : "");
  }
  function resetCells() {
    Object.keys(BASE).forEach(function (k) {
      var el = cell(k);
      el.classList.remove("is-hit");
      el.querySelector("[data-v]").textContent = (k === "shop" ? BASE[k].toFixed(2) : BASE[k].toFixed(1)) + " ms";
      cellSub(k, null);
    });
  }

  /* ------------------------------------------------------------ feed */
  var feedN = 0;
  function feed(r, k, ev, instant) {
    var li = document.createElement("li");
    li.dataset.cell = ev[0] || "fight";
    if (r.final && k === r.ev.length - 1) li.className = "is-final";
    var t = r.clock + Math.round((k + 1) / (r.ev.length + 1) * 30);
    li.innerHTML = '<span class="st">' + esc(r.s) + "</span><span>" + esc(ev[1]) + '</span><time datetime="PT' + t + 'S">' + clock(t) + "</time>";
    if (!instant) li.classList.add("is-new");
    var list = $("feed");
    list.insertBefore(li, list.firstChild);
    feedN++;
    $("feedCount").textContent = feedN + (feedN === 1 ? " event" : " events");
    $("feedEmpty").hidden = true;
  }

  /* ------------------------------------------------------------ the replay */
  function applyRound(i, instant) {
    var r = R[i], prev = R[i - 1];
    S.idx = i;
    S.rr += r.shop.rr; S.buy += r.shop.buy;
    renderHud(r); renderBoard(r, instant); renderBench(r); renderOdds(r, prev);
    if (S.state === "live") $("goLabel").textContent = "Recording " + r.s;
    if (S.state === "paused") $("recLabel").textContent = "Paused · " + r.s;
    if (r.kind !== "carousel") hit("shop", r, instant);
    var span = ROUND_MS / S.speed;
    r.ev.forEach(function (ev, k) {
      var fire = function () { if (ev[0]) hit(ev[0], r, instant); feed(r, k, ev, instant); };
      if (instant) fire();
      else S.timers.push(setTimeout(fire, Math.round((k + 0.4) / (r.ev.length + 0.6) * span)));
    });
    bridge("stateChanged", { recording: S.state === "live", state: S.state, stage: r.s }).catch(function () {});
  }
  function flush() {
    // finish the current round's pending feed lines at once, so a pause never leaves a round half-told
    var t = S.timers; S.timers = [];
    t.forEach(clearTimeout);
    if (S.idx < 0) return;
    var r = R[S.idx], have = document.querySelectorAll('#feed li').length;
    var expected = R.slice(0, S.idx + 1).reduce(function (n, x) { return n + x.ev.length; }, 0);
    for (var k = r.ev.length - (expected - have); k < r.ev.length; k++) { if (r.ev[k][0]) hit(r.ev[k][0], r, true); feed(r, k, r.ev[k], true); }
  }
  function tick() {
    if (S.idx >= R.length - 1) { complete(); return; }
    applyRound(S.idx + 1, false);
    if (S.idx >= R.length - 1) S.timers.push(setTimeout(complete, ROUND_MS / S.speed * 0.95));
    else S.timers.push(setTimeout(tick, ROUND_MS / S.speed));
  }
  function start() {
    if (S.state === "done") reset();
    if (S.state === "live") return;
    setState("live");
    tick();
  }
  function pause() { if (S.state !== "live") return; flush(); setState("paused"); }
  function resume() { if (S.state !== "paused") return; setState("live"); tick(); }
  function step() {
    if (S.state === "done") return;
    flush();
    if (S.state !== "paused") setState("paused");
    if (S.idx >= R.length - 1) { complete(); return; }
    applyRound(S.idx + 1, false);
    if (S.idx >= R.length - 1) S.timers.push(setTimeout(complete, 900));
  }
  function reset() {
    clearTimers();
    S.idx = -1; S.rr = 0; S.buy = 0; seed = 7;
    Object.keys(S.units).forEach(function (k) { S.units[k].remove(); }); S.units = {};
    $("feed").innerHTML = ""; feedN = 0; $("feedCount").textContent = "0 events"; $("feedEmpty").hidden = false;
    renderHud(null); renderBoard(null); renderBench(null); renderOdds(null); resetCells();
    $("augline").innerHTML = ""; $("augline").dataset.html = "";
    $("actMsg").textContent = ""; $("actMsg").className = "acts__msg";
    setState("standby");
    if (body.dataset.view === "review") showView("deck");
  }
  function complete() {
    flush();
    if (S.state === "done") return;
    setState("done");
    renderReview();
    S.timers.push(setTimeout(function () { if (S.state === "done" && body.dataset.view === "deck") showView("review"); }, 1300));
  }
  function finishNow() {
    flush();
    for (var i = S.idx + 1; i < R.length; i++) applyRound(i, true);
    complete();
  }

  /* ------------------------------------------------------------ views */
  function showView(v) {
    if (body.dataset.view === v) return;
    var from = v === "review" ? $("deck") : $("review"), to = v === "review" ? $("review") : $("deck");
    $("tabDeck").setAttribute("aria-selected", String(v === "deck"));
    $("tabReview").setAttribute("aria-selected", String(v === "review"));
    body.dataset.view = v;
    from.classList.add("is-out");
    setTimeout(function () {
      from.hidden = true; from.classList.remove("is-out");
      to.hidden = false; to.classList.remove("is-in"); void to.offsetWidth; to.classList.add("is-in");
      if (v === "review") to.scrollTop = 0;
    }, 190);
  }

  /* ------------------------------------------------------------ review */
  function renderReview() {
    var rv = G.review();
    $("rMeta").textContent = rv.rounds + " rounds · " + clock(rv.clock);
    $("rFinish").innerHTML = dotNum(ordinal(rv.finish));
    $("rFinish").parentNode.classList.toggle("is-first", rv.finish === 1);
    $("rPlan").textContent = rv.planAvp.toFixed(2);
    $("rPlanLbl").textContent = "Plan AVP, read at " + rv.planStage;
    var gain = rv.planAvp - rv.finish, d = $("rDelta");
    d.textContent = Math.abs(gain).toFixed(2) + (gain >= 0 ? " better than plan" : " worse than plan");
    d.className = "plan__d " + (gain >= 0 ? "good" : "bad");
    distCols($("rDist"));
    lightDist($("rDist"), rv.planProbs);
    $("rDist").children[rv.finish - 1].classList.add("is-fin");
    $("rDist").setAttribute("aria-label", "Plan distribution at " + rv.planStage + "; finished " + ordinal(rv.finish));

    // average placement by round: one line on a 1st-to-8th axis, top-4 cut dashed, augment picks and
    // turning points marked. Drawn in a fixed 420-unit box; strokes stay 1px at any width.
    var W = 420, H = 156, PL = 20, PR = 4, PT = 8, PB = 24, cols = R.length, turn = { "4-1": 1, "5-4": 1 };
    var X = function (i) { return PL + i / (cols - 1) * (W - PL - PR); };
    var Y = function (v) { return PT + (v - 1) / 7 * (H - PT - PB); };
    var svg = "", k;
    for (k = 1; k <= 8; k++) svg += '<line class="g" x1="' + PL + '" x2="' + (W - PR) + '" y1="' + Y(k) + '" y2="' + Y(k) + '"/>';
    svg += '<line class="cut" x1="' + PL + '" x2="' + (W - PR) + '" y1="' + Y(4.5) + '" y2="' + Y(4.5) + '"/>';
    svg += '<text class="cut__t" x="' + (W - PR) + '" y="' + (Y(4.5) - 4) + '" text-anchor="end">Top 4</text>';
    [1, 4, 8].forEach(function (v) { svg += '<text x="' + (PL - 8) + '" y="' + (Y(v) + 3.5) + '" text-anchor="end">' + v + "</text>"; });
    svg += '<polyline class="ln" points="' + R.map(function (r, i) { return X(i).toFixed(1) + "," + Y(r.avp).toFixed(1); }).join(" ") + '"/>';
    R.forEach(function (r, i) {
      if (r.aug) svg += '<circle class="m m--aug" cx="' + X(i).toFixed(1) + '" cy="' + Y(r.avp).toFixed(1) + '" r="3.6"><title>' + esc(r.s + " · " + r.aug.pick) + "</title></circle>";
      if (turn[r.s]) svg += '<circle class="m m--turn" cx="' + X(i).toFixed(1) + '" cy="' + Y(r.avp).toFixed(1) + '" r="4"><title>' + esc(r.s) + " · turning point</title></circle>";
      if (/-1$/.test(r.s)) svg += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (i === 0 ? "start" : i === cols - 1 ? "end" : "middle") + '">' + r.s + "</text>";
    });
    var t = $("rTrend");
    t.setAttribute("viewBox", "0 0 " + W + " " + H);
    t.setAttribute("aria-label", "Average placement moved from " + R[0].avp.toFixed(2) + " at 1-1 to " + R[R.length - 1].avp.toFixed(2) + " at " + R[R.length - 1].s + ". Hollow markers are augment picks, pink markers the turning points.");
    t.innerHTML = svg;

    $("rBoard").innerHTML = rv.board.map(function (u) {
      var c = champ(u[0]);
      return '<li data-cost="' + c.cost + '" title="' + esc(c.name) + '"><img src="' + portrait(u[0]) + '" alt="' + esc(c.name) + '"><span class="u__stars">' + new Array(u[2] + 1).join("<i></i>") + "</span></li>";
    }).join("");

    $("rEnc").textContent = rv.encounter;
    $("rAugs").innerHTML = rv.augments.map(function (a) {
      var x = a.aug, passed = x.offers.filter(function (o) { return o !== x.pick; }).map(function (o) { return esc(o) + " " + x.avp[o].toFixed(2); });
      var rr = x.rerolled.length ? " · rerolled away <s>" + x.rerolled.map(esc).join(", ") + "</s>" : "";
      return '<li><span class="st">' + a.s + "</span><b>" + hex(x.tier) + esc(x.pick) + '</b><span class="avp">' + x.avp[x.pick].toFixed(2) + '</span><span class="passed">Passed ' + passed.join(" · ") + rr + "</span></li>";
    }).join("");
    var sh = rv.shop;
    $("rShop").innerHTML = [["Rerolls", sh.rr], ["Buys", sh.buy], ["Gold spent", sh.spent], ["Fastest roll", sh.fast ? sh.fast.secs.toFixed(1) + " s" : "–"]]
      .map(function (p) { return '<div><dt class="lbl">' + p[0] + "</dt><dd>" + p[1] + "</dd></div>"; }).join("");
    $("rMoves").innerHTML = rv.turning.map(function (m) {
      var good = m.unit === "avp" ? m.d < 0 : m.d > 0;
      var txt = m.unit === "avp" ? signed(m.d, 2) + " AVP" : signed(m.d, 0) + "% top 4";
      return '<li><span class="st">' + esc(m.s) + "</span><span>" + esc(m.what) + '</span><span class="d ' + (good ? "good" : "bad") + '">' + txt + "</span></li>";
    }).join("");
  }

  function trace() {
    var upto = R.slice(0, S.idx + 1), rv = G.review();
    return {
      schema: "nashmax.capture.trace/0", dummy: true, sample: true, set: 19,
      note: "Hand-authored Set 19 sample game replayed by NashMax Capture. Not a recorded match, not model output.",
      capturedAt: new Date().toISOString(), encounter: G.ENCOUNTER,
      finish: S.state === "done" ? rv.finish : null,
      rounds: upto.map(function (r) {
        return { stage: r.s, kind: r.kind, hp: r.hp, gold: r.gold, level: r.lvl, streak: r.streak, result: r.res || null,
          board: r.board.map(function (u) { return { champion: u[0], slot: u[1], star: u[2], items: u[3] }; }),
          bench: r.bench, rack: r.rack, augment: r.aug ? { pick: r.aug.pick, offers: r.aug.offers, rerolled: r.aug.rerolled } : null,
          shop: { rerolls: r.shop.rr, buys: r.shop.buy, goldSpent: r.shop.spent },
          odds: { avp: +r.avp.toFixed(3), top4: +r.top4.toFixed(1), first: +r.first.toFixed(1), dist: r.probs.map(function (p) { return +p.toFixed(1); }) },
          events: r.ev.map(function (e) { return { cell: e[0] || "fight", text: e[1] }; }) };
      }),
    };
  }

  /* ------------------------------------------------------------ window scan + test frame */
  function scan(manual) {
    var el = $("scan");
    if (manual) { el.dataset.busy = "true"; $("scanBtn").classList.add("is-busy"); }
    return bridge("checkTftWindow").then(function (res) {
      el.dataset.found = String(!!res.found);
      $("tftStatus").textContent = res.status;
      $("tftStatus").title = res.found ? "Found " + res.status : "Scanned " + (res.scanned || 0) + " windows";
    }).catch(function () {
      $("tftStatus").textContent = "Window scan unavailable";
    }).then(function () {
      setTimeout(function () { el.dataset.busy = "false"; $("scanBtn").classList.remove("is-busy"); }, manual ? 450 : 0);
    });
  }
  var CLOSE = '<button type="button" class="key" data-close aria-label="Dismiss" title="Dismiss"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button>';
  $("frame").addEventListener("click", function (e) { if (e.target.closest("[data-close]")) { $("frame").hidden = true; $("frame").innerHTML = ""; } });
  function testFrame() {
    var btn = $("frameBtn"), box = $("frame");
    btn.classList.add("is-busy"); btn.disabled = true;
    bridge("captureTestFrame").then(function (res) {
      box.hidden = false;
      if (res.granted && res.ok) {
        box.className = "frame";
        var via = res.backend ? esc(res.backend) : (IS_WINDOWS ? "Windows Graphics Capture" : "ScreenCaptureKit");
        box.innerHTML = '<img src="' + res.dataUrl + '" alt="Test frame of the main display"><p><span class="lbl">Test frame · ' + res.width + "×" + res.height + "</span>Display " + esc(res.display) + " read through " + via + ". Shown here only, never saved.</p>" + CLOSE;
      } else {
        box.className = "frame frame--note";
        box.innerHTML = '<p><span class="lbl">' + (IS_WINDOWS ? "Capture" : "Screen Recording") + "</span>" + esc(res.message) + "</p>" + (res.browser || IS_WINDOWS ? "" : '<button type="button" class="btn" id="privBtn">Open Settings</button>') + CLOSE;
        var pb = $("privBtn");
        if (pb) pb.addEventListener("click", function () { bridge("openPrivacySettings"); });
      }
    }).catch(function (e) {
      box.hidden = false; box.className = "frame frame--note";
      box.innerHTML = '<p><span class="lbl">Test frame</span>Capture failed: ' + esc(e && e.message || e) + "</p>" + CLOSE;
    }).then(function () { btn.classList.remove("is-busy"); btn.disabled = false; });
  }

  /* ------------------------------------------------------------ layout */
  function isCompact() { return window.innerWidth < 760; }
  function syncSize() {
    var c = isCompact();
    $("sizeBtn").setAttribute("aria-label", c ? "Switch to full studio" : "Switch to compact companion");
  }
  window.addEventListener("resize", syncSize);
  syncSize();

  /* ------------------------------------------------------------ wiring */
  $("goBtn").addEventListener("click", function () { if (S.state === "paused") resume(); else start(); });
  $("pauseBtn").addEventListener("click", function () { if (S.state === "live") pause(); else resume(); });
  $("stepBtn").addEventListener("click", step);
  $("resetBtn").addEventListener("click", reset);
  document.querySelectorAll(".speed button").forEach(function (b) {
    b.addEventListener("click", function () {
      S.speed = +b.dataset.speed;
      document.querySelectorAll(".speed button").forEach(function (x) { x.setAttribute("aria-checked", String(x === b)); });
      if (S.state === "live") { flush(); tick(); }
    });
  });
  $("scanBtn").addEventListener("click", function () { scan(true); });
  $("frameBtn").addEventListener("click", testFrame);
  $("sizeBtn").addEventListener("click", function () { bridge("setCompactMode", !isCompact()); });
  $("tabDeck").addEventListener("click", function () { showView("deck"); });
  $("tabReview").addEventListener("click", function () {
    if (S.state !== "done") finishNow();
    showView("review");
  });
  $("saveBtn").addEventListener("click", function () {
    var msg = $("actMsg");
    bridge("saveTraceJson", JSON.stringify(trace(), null, 2)).then(function (res) {
      msg.className = "acts__msg " + (res && res.ok ? "ok" : "err");
      msg.textContent = res && res.ok ? "Saved " + res.path.split(/[\\/]/).pop() + (NATIVE ? (IS_WINDOWS ? " · shown in Explorer" : " · shown in Finder") : "") : (res && res.message) || "The trace was not saved.";
      msg.title = res && res.path ? res.path : "";
    }).catch(function (e) { msg.className = "acts__msg err"; msg.textContent = "The trace was not saved: " + (e && e.message || e); });
  });
  $("dailyBtn").addEventListener("click", function () {
    var msg = $("actMsg");
    bridge("openDaily").then(function (res) {
      msg.className = "acts__msg " + (res && res.ok ? "ok" : "err");
      msg.textContent = res && res.ok ? "Opened " + res.url : "Daily 5 did not open.";
    });
  });
  $("againBtn").addEventListener("click", function () { reset(); showView("deck"); setTimeout(start, 220); });

  // the strip moves the window, as a title bar would
  document.querySelector("[data-drag]").addEventListener("mousedown", function (e) {
    if (e.button !== 0 || e.target.closest("button")) return;
    if (e.detail === 2) { bridge("zoomWindow"); return; }
    bridge("dragWindow");
  });
  var winMin = $("winMinBtn"), winMax = $("winMaxBtn"), winClose = $("winCloseBtn");
  if (winMin) winMin.addEventListener("click", function () { bridge("minimizeWindow"); });
  if (winMax) winMax.addEventListener("click", function () { bridge("zoomWindow"); });
  if (winClose) winClose.addEventListener("click", function () { bridge("closeWindow"); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !pop.hidden) { closePop(); $("acctBtn").focus(); return; }
    if (IS_WINDOWS && e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "1") { e.preventDefault(); bridge("setCompactMode", !isCompact()); return; }
    if (e.target.closest && e.target.closest("input, select, textarea, #acctPop")) return;   // typing in the account sheet
    if (e.target.closest && e.target.closest("button") && (e.key === " " || e.key === "Enter")) return;
    if (e.key === " ") { e.preventDefault(); if (S.state === "live") pause(); else if (S.state === "paused") resume(); else start(); }
    else if (e.key === "ArrowRight") { e.preventDefault(); step(); }
  });

  /* ------------------------------------------------------------ account (NashMax sign-in; native side in Auth.swift) */
  var ACC = { signedIn: false, storage: "", pending: false, message: "" };
  var pop = $("acctPop"), popView = null;
  var REGIONS = ["NA", "EUW", "EUNE", "KR", "JP", "BR", "LAN", "LAS", "OCE", "TR", "RU", "ME", "SEA", "TW", "VN"];
  var PNAMES = { google: "Google", discord: "Discord", twitch: "Twitch", apple: "Apple" };
  var X = '<button type="button" class="key key--xs" data-pop-close aria-label="Close"><svg class="ico" aria-hidden="true"><use href="#i-x"/></svg></button>';

  function tone(u) { return String((u && u.avatar_hue || 0) % 5); }
  function renderAcctBtn() {
    var b = $("acctBtn"), u = ACC.user;
    if (ACC.signedIn && u) {
      b.className = "acct__btn is-in";
      b.innerHTML = '<span class="av" data-tone="' + tone(u) + '" aria-hidden="true">' + esc(u.initials || "?") + '</span><span class="acct__name">' + esc(u.display_name) + "</span>";
      b.setAttribute("aria-label", "Account: " + u.display_name);
      b.title = u.email || u.display_name;
    } else {
      b.className = "acct__btn";
      b.innerHTML = ACC.pending ? '<i class="acct__wait" aria-hidden="true"></i>Finish in browser' : "Sign in";
      b.removeAttribute("aria-label");
      b.title = "";
    }
  }

  function head(title) { return '<div class="pop__head"><h2 class="h" id="popTitle">' + title + "</h2>" + X + "</div>"; }
  function note() { return ACC.message ? '<p class="pop__msg">' + esc(ACC.message) + "</p>" : ""; }
  function browserKey() {
    return '<button type="button" class="go go--wide" data-act="browser"><svg class="ico" aria-hidden="true"><use href="#i-out"/></svg><span>Continue in browser</span></button>' +
      '<p class="pop__note">Google, Discord, Twitch, Apple, an email code or your password, on nashmax.com. You come straight back here. <button type="button" class="lnk" data-act="default-browser">Use my default browser</button></p>';
  }
  function tabs(which) {
    return '<div class="seg seg--wide" role="tablist" aria-label="Email sign-in">' +
      '<button type="button" role="tab" data-view="signin" aria-selected="' + (which === "signin") + '">Sign in</button>' +
      '<button type="button" role="tab" data-view="signup" aria-selected="' + (which === "signup") + '">Create account</button></div>';
  }
  var VIEWS = {
    signin: function () {
      return head("Sign in to NashMax") + note() + browserKey() + '<p class="pop__or"><span>or with email</span></p>' + tabs("signin") +
        '<form class="pop__form" data-form="login" novalidate>' +
        '<label class="fld"><span>Email</span><input name="email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false"></label>' +
        '<label class="fld"><span>Password</span><input name="password" type="password" autocomplete="current-password"></label>' +
        '<p class="pop__err" role="alert"></p>' +
        '<div class="pop__row"><button type="button" class="lnk" data-view="forgot">Forgot password?</button><button type="submit" class="go">Sign in</button></div></form>';
    },
    signup: function () {
      return head("Create a NashMax account") + browserKey() + '<p class="pop__or"><span>or with email</span></p>' + tabs("signup") +
        '<form class="pop__form" data-form="register" novalidate>' +
        '<label class="fld"><span>Display name</span><input name="display_name" maxlength="40" autocomplete="nickname"></label>' +
        '<label class="fld"><span>Email</span><input name="email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false"></label>' +
        '<label class="fld"><span>Password <small>10 or more characters</small></span><input name="password" type="password" autocomplete="new-password"></label>' +
        '<div class="fld__pair"><label class="fld"><span>Riot ID <small>optional</small></span><input name="riot_id" placeholder="Name#TAG" autocapitalize="off" spellcheck="false" maxlength="22"></label>' +
        '<label class="fld"><span>Region</span><select name="riot_region"><option value="">Choose</option>' + REGIONS.map(function (r) { return '<option value="' + r + '">' + r + "</option>"; }).join("") + "</select></label></div>" +
        '<p class="pop__err" role="alert"></p>' +
        '<div class="pop__row"><span></span><button type="submit" class="go">Create account</button></div></form>';
    },
    forgot: function () {
      return head("Reset your password") +
        '<form class="pop__form" data-form="forgot" novalidate><p class="pop__note" style="margin:0">We’ll email a code and a link. Choose the new password on nashmax.com, then sign in here.</p>' +
        '<label class="fld"><span>Email</span><input name="email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false"></label>' +
        '<p class="pop__err" role="alert"></p><div data-sent></div>' +
        '<div class="pop__row"><button type="button" class="lnk" data-view="signin">Back to sign in</button><button type="submit" class="go">Send reset email</button></div></form>';
    },
    waiting: function () {
      return head("Finish in your browser") + note() +
        '<p class="wait"><i aria-hidden="true"></i><span>Approve NashMax Capture on the page that opened. This window signs in on its own when you do.</span></p>' +
        '<form class="pop__form" data-form="code" novalidate><div class="fld__go"><label class="fld fld--code"><span>Or paste the code from the page</span>' +
        '<input name="code" placeholder="NMX-XXXX-XXXX-XXXX" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="24"></label>' +
        '<button type="submit" class="go">Pair</button></div><p class="pop__err" role="alert"></p></form>' +
        '<div class="pop__row"><button type="button" class="lnk" data-act="browser">Open the page again</button><button type="button" class="btn" data-act="cancel">Cancel</button></div>';
    },
    account: function () {
      var u = ACC.user || {};
      var conns = (u.connections || []).map(function (c) { return PNAMES[c.provider] || c.provider; });
      var sync = ACC.storage === "keychain"
        ? '<span class="ok">Saved in this Mac’s Keychain</span>'
        : ACC.storage === "credential_manager"
          ? '<span class="ok">Saved in Windows Credential Manager</span>'
          : '<span class="warn">This session only</span>' + (ACC.storageNote ? ' <span class="quiet">· ' + esc(ACC.storageNote) + "</span>" : "");
      if (ACC.offline) sync += ' <span class="warn">· offline, will refresh when the server answers</span>';
      return '<div class="pop__head"><div class="pop__who"><span class="av" data-tone="' + tone(u) + '" aria-hidden="true">' + esc(u.initials || "?") + "</span>" +
        '<div><b id="popTitle">' + esc(u.display_name || "") + "</b><span>" + esc(u.email || "No email") + "</span></div></div>" + X + "</div>" + note() +
        '<dl class="facts">' +
        "<div><dt>Email</dt><dd>" + (!u.email ? '<span class="quiet">None</span>' : u.email_verified ? '<span class="ok">Confirmed</span>' : '<span class="warn">Not confirmed. Use the code we emailed, or confirm on the web.</span>') + "</dd></div>" +
        "<div><dt>Riot ID</dt><dd>" + (u.riot ? esc(u.riot.riot_id) + ' <span class="quiet">· ' + esc(u.riot.region) + "</span>" : '<span class="quiet">Not set</span>') + "</dd></div>" +
        "<div><dt>Plan</dt><dd>" + esc((u.plan && u.plan.name) || "Free") + "</dd></div>" +
        "<div><dt>Connected</dt><dd>" + (conns.length ? esc(conns.join(", ")) : '<span class="quiet">None yet</span>') + "</dd></div>" +
        "<div><dt>Sync</dt><dd>" + sync + "</dd></div>" +
        (ACC.server ? '<div><dt>Server</dt><dd class="mono">' + esc(ACC.server) + "</dd></div>" : "") +
        "</dl>" +
        '<div class="pop__acts"><button type="button" class="btn" data-act="web"><svg class="ico" aria-hidden="true"><use href="#i-out"/></svg><span>Manage account</span></button>' +
        '<button type="button" class="btn" data-act="signout"><span>Sign out</span></button></div>';
    },
  };

  function placePop() {
    var bottom = document.querySelector(".strip").getBoundingClientRect().bottom;
    pop.style.top = Math.round(bottom + 6) + "px";
  }
  function openPop(view) {
    popView = view || (ACC.signedIn ? "account" : ACC.pending ? "waiting" : "signin");
    renderPop();
    pop.hidden = false;
    placePop();
    $("acctBtn").setAttribute("aria-expanded", "true");
    var first = pop.querySelector("input:not([type=hidden]), .go");
    if (first && !document.documentElement.dataset.snapshot) first.focus({ preventScroll: true });
  }
  function closePop() {
    if (pop.hidden) return;
    pop.hidden = true; popView = null;
    $("acctBtn").setAttribute("aria-expanded", "false");
  }
  function renderPop() {
    var keep = {};
    pop.querySelectorAll("input, select").forEach(function (i) { if (i.name && i.type !== "password") keep[i.name] = i.value; });
    pop.innerHTML = VIEWS[popView]();
    pop.querySelectorAll("input, select").forEach(function (i) { if (keep[i.name]) i.value = keep[i.name]; });
  }
  function setBusy(btn, on) { if (!btn) return; btn.disabled = on; if (on) btn.setAttribute("aria-busy", "true"); else btn.removeAttribute("aria-busy"); }
  function formError(form, res) {
    form.querySelectorAll(".fld.is-bad").forEach(function (f) { f.classList.remove("is-bad"); });
    var field = res && res.field && form.querySelector('[name="' + res.field + '"]');
    if (field) { field.closest(".fld").classList.add("is-bad"); field.focus(); }
    form.querySelector(".pop__err").textContent = (res && res.message) || "Something went wrong. Try again.";
  }
  function applyAuth(a) {
    if (!a) return;
    var was = ACC.signedIn;
    ACC = a;
    renderAcctBtn();
    if (!pop.hidden) {
      // move the sheet along with the account: signed in shows the account, a finished hand-off closes the wait
      if (a.signedIn && popView !== "account") { popView = "account"; renderPop(); if (!was) flashActs("Signed in as " + (a.user && a.user.display_name)); }
      else if (!a.signedIn && popView === "account") { popView = "signin"; renderPop(); }
      else if (!a.pending && popView === "waiting" && !a.signedIn) { popView = "signin"; renderPop(); }
      else if (popView === "account" || popView === "waiting") renderPop();
    } else if (a.signedIn && !was && a.user) flashActs("Signed in as " + a.user.display_name);
  }
  function flashActs(text) {
    var m = $("recLabel");
    if (!m || S.state !== "standby") return;
    m.textContent = text;
    clearTimeout(flashActs.t);
    flashActs.t = setTimeout(function () { if (S.state === "standby") m.textContent = "Standby"; }, 2600);
  }
  function authCall(cmd, arg, btn, form) {
    setBusy(btn, true);
    return bridge(cmd, arg).then(function (res) {
      if (res && res.auth) applyAuth(res.auth);
      if (res && res.ok === false && form) formError(form, res);
      return res;
    }, function (e) {
      if (form) formError(form, { message: String(e && e.message || e) });
    }).then(function (res) { setBusy(btn, false); return res; });
  }

  pop.addEventListener("click", function (e) {
    var t = e.target.closest("button");
    if (!t) return;
    if (t.hasAttribute("data-pop-close")) { closePop(); $("acctBtn").focus(); return; }
    if (t.dataset.view) { popView = t.dataset.view; renderPop(); var f = pop.querySelector("input"); if (f) f.focus(); return; }
    var act = t.dataset.act;
    if (act === "browser" || act === "default-browser") {
      authCall("authStartBrowser", { mode: act === "browser" ? "sheet" : "browser" }, t).then(function (res) {
        if (res && res.ok) { popView = "waiting"; ACC.pending = true; renderPop(); renderAcctBtn(); var c = pop.querySelector("[name=code]"); if (c) c.focus(); }
        else if (res && res.message) { ACC.message = res.message; renderPop(); }
      });
    } else if (act === "cancel") {
      authCall("authCancelBrowser", null, t).then(function () { popView = "signin"; renderPop(); });
    } else if (act === "web") {
      authCall("openAccountWeb", null, t);
    } else if (act === "signout") {
      authCall("authSignOut", null, t).then(function () { closePop(); });
    }
  });
  pop.addEventListener("input", function (e) {
    var f = e.target.closest(".fld");
    if (f) f.classList.remove("is-bad");
    var form = e.target.closest("form"), err = form && form.querySelector(".pop__err");
    if (err) err.textContent = "";
  });
  pop.addEventListener("submit", function (e) {
    e.preventDefault();
    var form = e.target, btn = form.querySelector('button[type="submit"]'), v = {};
    form.querySelectorAll("input, select").forEach(function (i) { v[i.name] = i.value.trim ? (i.type === "password" ? i.value : i.value.trim()) : i.value; });
    var kind = form.dataset.form;
    if (kind === "login") {
      if (!v.email) return formError(form, { field: "email", message: "Enter your email." });
      if (!v.password) return formError(form, { field: "password", message: "Enter your password." });
      authCall("authLogin", { email: v.email, password: v.password }, btn, form);
    } else if (kind === "register") {
      if (!v.display_name) return formError(form, { field: "display_name", message: "Enter a display name." });
      if (!v.email) return formError(form, { field: "email", message: "Enter your email." });
      if ((v.password || "").length < 10) return formError(form, { field: "password", message: "Use at least 10 characters." });
      if (v.riot_id && !v.riot_region) return formError(form, { field: "riot_region", message: "Choose your Riot region." });
      authCall("authRegister", v, btn, form).then(function (res) {
        if (res && res.ok) ACC.message = "Account created. Check " + (res.user && res.user.email) + " for a code to confirm your email." + (res.dev && res.dev.code ? " Dev server code: " + res.dev.code + "." : "");
        if (res && res.ok) renderPop();
      });
    } else if (kind === "forgot") {
      if (!v.email) return formError(form, { field: "email", message: "Enter your email." });
      authCall("authForgotPassword", { email: v.email }, btn, form).then(function (res) {
        if (!res || !res.ok) return;
        form.querySelector("[data-sent]").innerHTML = '<p class="pop__msg is-ok">' + esc(res.message) +
          (res.dev && res.dev.code ? '<span class="dev">Dev server · email not sent · code ' + esc(res.dev.code) + "</span>" : "") + "</p>";
      });
    } else if (kind === "code") {
      if (!v.code) return formError(form, { field: "code", message: "Paste the code the page shows." });
      authCall("authExchangeCode", v.code, btn, form);
    }
  });
  $("acctBtn").addEventListener("click", function () { if (pop.hidden) openPop(); else closePop(); });
  document.addEventListener("mousedown", function (e) {
    if (!pop.hidden && !e.target.closest("#acctPop") && !e.target.closest("#acctBtn")) closePop();
  });
  window.addEventListener("resize", function () { if (!pop.hidden) placePop(); });
  renderAcctBtn();
  bridge("authStatus", false).then(applyAuth, function () {});

  /* ------------------------------------------------------------ native + debug hooks */
  window.NM = {
    native: {
      layout: function () { syncSize(); },
      toggleRecording: function () { if (S.state === "live") pause(); else if (S.state === "paused") resume(); else start(); },
      auth: applyAuth,
      openAccount: function () { openPop(); },
    },
    debug: {
      reset: reset,
      seek: function (n) { reset(); setState("live"); for (var i = 0; i <= n && i < R.length; i++) applyRound(i, true); },
      finish: function () { if (S.idx < 0) setState("live"); finishNow(); if (body.dataset.view !== "review") showView("review"); },
      // account states for the snapshot run: signin | signup | waiting | signedin (sample) | signedin-live | close
      account: function (state) {
        document.documentElement.dataset.snapshot = "1";
        if (state === "close") { closePop(); return; }
        if (state === "signedin") {
          applyAuth({ signedIn: true, storage: "keychain", server: "http://127.0.0.1:8788", pending: false, message: "",
            user: { display_name: "Ada Lovelace", email: "ada@example.com", email_verified: true, initials: "AL", avatar_hue: 2,
              riot: { riot_id: "Ada#NA1", region: "NA" }, plan: { name: "Free" }, connections: [{ provider: "twitch" }, { provider: "google" }] } });
          openPop("account"); return;
        }
        if (state === "signedin-live") { openPop(ACC.signedIn ? "account" : "signin"); return; }
        if (state === "waiting") { ACC.pending = true; ACC.message = ""; renderAcctBtn(); openPop("waiting"); return; }
        ACC.pending = false; ACC.message = ""; renderAcctBtn();
        openPop(state);
      },
    },
  };

  window.__nmHost = function (ev) {
    if (!ev || !window.NM || !NM.native) return;
    switch (ev.type) {
      case "authChanged": if (NM.native.auth) NM.native.auth(ev.auth || ev.payload); break;
      case "compactChanged": if (NM.native.layout) NM.native.layout(!!ev.compact); break;
      case "toggleRecording": if (NM.native.toggleRecording) NM.native.toggleRecording(); break;
      case "openAccount": if (NM.native.openAccount) NM.native.openAccount(); break;
    }
  };
  if (TAURI && window.__TAURI__.event && window.__TAURI__.event.listen) {
    window.__TAURI__.event.listen("nm-host", function (event) {
      window.__nmHost(event && event.payload);
    }).catch(function () {});
  }

  reset();
  scan(false);
  // browser checks: index.html#seek=19 or #finish (the app's snapshot mode calls the same hooks)
  var h = location.hash.match(/^#(seek=(\d+)|finish)/);
  if (h) setTimeout(function () { if (h[2]) NM.debug.seek(+h[2]); else NM.debug.finish(); }, 50);
  setInterval(function () { if (!document.hidden) scan(false); }, 5000);
})();
