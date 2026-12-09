/* The NashMax overlay readout and its data feed.

   Markup: an element with [data-nmo]; NMOverlay.mount(el) fills it.
   Feed:   NMOverlay.feed({ channel, api, onFrame, onState })
           - with an api address: WebSocket <api>/ws/overlay/<channel>, polling /api/overlay/<channel>
             as a fallback; the message contract is the bot's Keyframe message.
           - without one: plays the labelled sample game (preview), never presented as this stream. */
(function (root) {
  "use strict";

  var STATES = {
    live: "Live",
    sample: "Preview",
    connecting: "Connecting",
    waiting: "Reading the board",
    offline: "Model offline",
  };

  /* opts.compact: the small readout used over a live stream and in OBS */
  function mount(el, opts) {
    var compact = !!(opts && opts.compact), rows = compact ? 5 : 8;
    el.classList.add("nmo");
    if (compact) el.classList.add("nmo--compact");
    el.innerHTML =
      '<div class="nmo__top"><span class="nmo__state lbl"><i></i><b data-k="state">Connecting</b></span><span class="lbl" data-k="stage">Stage –</span></div>' +
      '<div class="nmo__avp"><span class="dotnum lit" data-k="avp">–</span><span class="nmo__delta" data-k="delta"></span></div>' +
      '<span class="lbl">Average placement</span>' +
      '<div class="nmo__odds"><div><span class="dotnum" data-k="top4">–</span><span class="lbl">Top 4</span></div>' +
      '<div><span class="dotnum" data-k="first">–</span><span class="lbl">1st</span></div></div>' +
      '<div class="nmo__dist" data-k="dist" aria-hidden="true"></div>' +
      '<div class="nmo__foot"><svg viewBox="0 0 410 70" aria-hidden="true"><use href="' + NM.ROOT + 'assets/brand/sprite.svg#wordmark"/></svg></div>';
    var dist = el.querySelector('[data-k="dist"]'), cols = "";
    for (var i = 0; i < 8; i++) {
      var dots = "";
      for (var j = 0; j < rows; j++) dots += "<i></i>";
      cols += '<div class="nmo__col">' + dots + "<b>" + (i + 1) + "</b></div>";
    }
    dist.innerHTML = cols;
    var q = function (k) { return el.querySelector('[data-k="' + k + '"]'); };
    var api = {
      el: el,
      state: function (s) {
        el.dataset.state = s;
        el.classList.toggle("nmo--wait", s === "connecting" || s === "waiting" || s === "offline");
        q("state").textContent = STATES[s] || s;
      },
      render: function (f) {
        q("stage").textContent = (el.dataset.state === "sample" ? "Sample · " : "Stage ") + f.stage;
        q("avp").innerHTML = NM.dotNum(f.avp.toFixed(2));
        q("top4").innerHTML = NM.dotNum(Math.round(f.top4) + "%");
        q("first").innerHTML = NM.dotNum(Math.round(f.first) + "%");
        var d = q("delta");
        if (f.delta == null || Math.abs(f.delta) < 0.005) { d.textContent = ""; d.className = "nmo__delta"; }
        else {
          d.textContent = (f.delta > 0 ? "+" : "−") + Math.abs(f.delta).toFixed(2);
          d.className = "nmo__delta " + (f.delta < 0 ? "good" : "bad");      // lower placement is better
          d.title = f.delta < 0 ? "Expected placement improved" : "Expected placement got worse";
        }
        var max = Math.max.apply(null, f.probs.concat([1]));
        Array.prototype.forEach.call(dist.children, function (col, i) {
          var n = Math.max(f.probs[i] > 0 ? 1 : 0, Math.round((f.probs[i] / max) * rows));
          Array.prototype.forEach.call(col.querySelectorAll("i"), function (dot, j) { dot.classList.toggle("on", rows - 1 - j < n); });
        });
        el.setAttribute("aria-label", "Stage " + f.stage + ". Average placement " + f.avp.toFixed(2) + ". Top 4 " + Math.round(f.top4) + " percent. First " + Math.round(f.first) + " percent.");
      },
    };
    api.state("connecting");
    return api;
  }

  /* bot Keyframe message -> frame */
  function fromKeyframe(msg) {
    var k = msg && (msg.keyframe || msg);
    if (!k || typeof k.avp !== "number") return null;
    var probs = (k.placement_probs || []).slice(0, 8);
    var sum = probs.reduce(function (a, b) { return a + b; }, 0);
    if (sum > 0 && sum <= 1.5) probs = probs.map(function (p) { return p * 100; });
    while (probs.length < 8) probs.push(0);
    return { stage: k.stage || "–", avp: k.avp, top4: k.top4_pct, first: k.win_pct, probs: probs, delta: k.delta_avp == null ? null : k.delta_avp };
  }

  function feed(o) {
    var stopped = false, ws = null, timer = 0, poll = 0, got = false;
    if (!o.api) {
      var S = root.NM_SAMPLE, i = 1;
      o.onState("sample");
      o.onFrame(S[i]);
      if (!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
        timer = setInterval(function () { i = (i + 1) % S.length; o.onFrame(S[i]); }, o.every || 5200);
      }
      return { stop: function () { clearInterval(timer); } };
    }
    var base = o.api.replace(/\/+$/, "");
    var wsBase = base.replace(/^http/, "ws");
    var delay = 1000;
    function take(data) {
      var f = fromKeyframe(data);
      if (f) { got = true; o.onState("live"); o.onFrame(f); }
    }
    function pollOnce() {
      fetch(base + "/api/overlay/" + encodeURIComponent(o.channel)).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { if (j) take(j); else if (!got) o.onState("waiting"); })
        .catch(function () { if (!got) o.onState("offline"); });
    }
    function connect() {
      if (stopped) return;
      o.onState(got ? "live" : "connecting");
      try { ws = new WebSocket(wsBase + "/ws/overlay/" + encodeURIComponent(o.channel)); } catch (e) { ws = null; }
      if (!ws) { o.onState("offline"); return; }
      ws.onopen = function () { delay = 1000; if (!got) o.onState("waiting"); clearInterval(poll); };
      ws.onmessage = function (e) { try { take(JSON.parse(e.data)); } catch (err) {} };
      ws.onclose = function () {
        if (stopped) return;
        if (!got) o.onState("offline");
        clearInterval(poll); poll = setInterval(pollOnce, 6000);
        setTimeout(connect, delay); delay = Math.min(delay * 2, 30000);
      };
    }
    pollOnce();
    connect();
    return { stop: function () { stopped = true; clearInterval(poll); if (ws) ws.close(); } };
  }

  root.NMOverlay = { mount: mount, feed: feed, fromKeyframe: fromKeyframe };
})(window);
